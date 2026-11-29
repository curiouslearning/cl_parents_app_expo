const sizes = new Map<string, number>();
const downloadAsync = jest.fn(async (_url: string, dest: string) => {
  sizes.set(dest, 3);
  return { status: 200 };
});

jest.mock('expo-file-system/legacy', () => ({
  EncodingType: { UTF8: 'utf8' },
  makeDirectoryAsync: async () => {},
  getInfoAsync: async (path: string) => ({
    exists: sizes.has(path),
    size: sizes.get(path),
    md5: 'unused',
  }),
  deleteAsync: async (path: string) => {
    sizes.delete(path);
  },
  downloadAsync,
  readAsStringAsync: async () => {
    throw new Error('missing');
  },
  writeAsStringAsync: async () => {},
}));

// The legacy /api pack routes are tried only when the content base is the
// server origin itself; tests flip this to model a bucket/CDN host.
let mockApiUrl = 'https://content.test/';
jest.mock('../query-client', () => ({
  contentUrl: (path: string) => `https://content.test/${path}`,
  resolveContentUrl: (path: string) => `https://content.test${path}`,
  getContentBaseUrlForSource: () => 'https://content.test/',
  getApiUrl: () => mockApiUrl,
}));
jest.mock('../serverFreeMode', () => ({ isServerFreeMode: () => false }));
jest.mock('../htmlPatch', () => ({ patchGameHtml: (html: string) => html }));
jest.mock('../offlineGames', () => ({
  appLayoutFor: () => undefined,
  getLayout: () => undefined,
  getEngineDir: () => '/engine/',
  getAppDir: () => '/install/',
  coreMarkerPath: () => '/core-marker',
  writeCompleteMarker: async () => {},
  packSignatureFor: () => 'signature',
}));

import {
  downloadGamePackFiles,
  packFileDownloadFailure,
} from '../packDownload';
import { HttpStatusError } from '../downloadRateLimit';
import { setSimulateContentRateLimit } from '../replacementTestHooks';
import type { WebApp } from '../types';

const app = {
  appId: 210,
  zips: [{ name: 'content', url: '', packId: 'pack-210' }],
} as WebApp;

test('identifies a missing published object as an integrity failure', () => {
  const error = packFileDownloadFailure(
    'pack-210',
    'lang/english/audios/baby_slow.mp3',
    'lang',
    'CMS',
    new HttpStatusError(404),
  );

  expect(error.message).toContain('PublishedPackMissing/lang');
  expect(error.message).toContain('source="CMS"');
  expect(error.message).toContain('pack="pack-210"');
  expect(error.message).toContain(
    'file="lang/english/audios/baby_slow.mp3"',
  );
  expect(error.message).toContain('published pack manifest');
  expect(error.message).not.toContain('Internet connection');
});

function manifestResponse(paths = ['a.bin', 'b.bin', 'c.bin']): Response {
  return {
    ok: true,
    json: async () => ({
      itemId: 'pack-210',
      version: 1,
      patchVersion: '1',
      indexRel: '',
      files: paths.map((path) => ({
        path,
        size: 3,
        md5: 'unused',
        sha256: 'unused',
      })),
      totalBytes: paths.length * 3,
    }),
  } as Response;
}

test('three file lanes remain blocked for the shared simulated 429 cooldown', async () => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2026-08-25T18:00:00Z'));
  sizes.clear();
  downloadAsync.mockClear();
  jest.spyOn(global, 'fetch').mockResolvedValueOnce(manifestResponse());
  await setSimulateContentRateLimit(true);

  const acquisition = downloadGamePackFiles(app, () => {}, 1, 0, 'download');
  await jest.advanceTimersByTimeAsync(1_000);
  expect(downloadAsync).not.toHaveBeenCalled();

  await jest.advanceTimersByTimeAsync(5_000);
  await acquisition;
  expect(downloadAsync).toHaveBeenCalledTimes(3);
  jest.useRealTimers();
});

test('reports final static and legacy pack-manifest 404s as publication integrity failures', async () => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2026-08-26T18:00:00Z'));
  sizes.clear();
  downloadAsync.mockClear();
  const fetchMock = jest.spyOn(global, 'fetch');
  fetchMock.mockClear();
  fetchMock.mockResolvedValue({
    ok: false,
    status: 404,
    headers: { get: () => null },
  } as unknown as Response);

  const acquisition = downloadGamePackFiles(
    { ...app, contentSource: 'CMS' },
    () => {},
    1,
    0,
    'download',
  );
  const assertion = expect(acquisition).rejects.toThrow(
    /PublishedPackManifestMissing\/content.*source="CMS".*pack="pack-210".*HTTP 404.*published pack manifest/,
  );
  await jest.advanceTimersByTimeAsync(10_000);
  await assertion;
  expect(fetchMock).toHaveBeenCalledTimes(6);
  jest.useRealTimers();
});

test('on a bucket host a missing pack manifest is not retried on the legacy /api path', async () => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2026-08-26T18:00:00Z'));
  sizes.clear();
  downloadAsync.mockClear();
  mockApiUrl = 'https://api.test/';
  const fetchMock = jest.spyOn(global, 'fetch');
  fetchMock.mockClear();
  fetchMock.mockResolvedValue({
    ok: false,
    status: 404,
    headers: { get: () => null },
  } as unknown as Response);

  const acquisition = downloadGamePackFiles(
    { ...app, contentSource: 'PUBLIC' },
    () => {},
    1,
    0,
    'download',
  );
  const assertion = expect(acquisition).rejects.toThrow(
    /PublishedPackManifestMissing\/content.*source="PUBLIC".*pack="pack-210".*HTTP 404/,
  );
  await jest.advanceTimersByTimeAsync(10_000);
  await assertion;
  expect(fetchMock).toHaveBeenCalledTimes(3);
  for (const call of fetchMock.mock.calls) {
    expect(String(call[0])).toContain('static/packs/pack-210/manifest.json');
  }
  mockApiUrl = 'https://content.test/';
  jest.useRealTimers();
});

test('reports a pack-file 404 through the real downloader as a publication integrity failure', async () => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2026-08-27T18:00:00Z'));
  sizes.clear();
  downloadAsync.mockReset();
  downloadAsync.mockResolvedValue({ status: 404 });
  jest.spyOn(global, 'fetch').mockResolvedValueOnce(manifestResponse(['a.bin']));

  const acquisition = downloadGamePackFiles(
    { ...app, contentSource: 'CMS' },
    () => {},
    1,
    0,
    'download',
  );
  const assertion = expect(acquisition).rejects.toThrow(
    /PublishedPackMissing\/content.*source="CMS".*pack="pack-210".*file="a.bin".*HTTP 404.*published pack manifest/,
  );
  await jest.advanceTimersByTimeAsync(10_000);
  await assertion;
  expect(downloadAsync).toHaveBeenCalledTimes(3);
  jest.useRealTimers();
});