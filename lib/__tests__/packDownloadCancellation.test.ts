const sizes = new Map<string, number>();
const deleted: string[] = [];
let releaseDownload: (() => void) | undefined;
let downloadStarted: Promise<void>;
let markDownloadStarted: (() => void) | undefined;

jest.mock('expo-file-system/legacy', () => ({
  EncodingType: { UTF8: 'utf8' },
  makeDirectoryAsync: async () => {},
  getInfoAsync: async (path: string) => ({
    exists: sizes.has(path),
    size: sizes.get(path),
    md5: 'unused',
  }),
  deleteAsync: async (path: string) => {
    deleted.push(path);
    sizes.delete(path);
  },
  downloadAsync: async (_url: string, dest: string) => {
    sizes.set(dest, 3);
    markDownloadStarted?.();
    await new Promise<void>((resolve) => {
      releaseDownload = resolve;
    });
    return { status: 200 };
  },
  readAsStringAsync: async () => {
    throw new Error('missing');
  },
  writeAsStringAsync: async () => {},
}));

jest.mock('../query-client', () => ({
  contentUrl: (path: string) => `https://content.test/${path}`,
  resolveContentUrl: (path: string) => `https://content.test${path}`,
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
  PackDownloadAbortError,
  downloadGamePackFiles,
  throwIfPackDownloadAborted,
} from '../packDownload';
import type { WebApp } from '../types';

const app = {
  appId: 209,
  zips: [{ name: 'content', url: '', packId: 'pack-209' }],
} as WebApp;

function manifest(files: Array<{ path: string; size: number }>) {
  return {
    ok: true,
    json: async () => ({
      itemId: 'pack-209',
      version: 1,
      patchVersion: '1',
      indexRel: '',
      files: files.map((file) => ({
        ...file,
        md5: 'unused',
        sha256: 'unused',
      })),
      totalBytes: files.reduce((sum, file) => sum + file.size, 0),
    }),
  };
}

beforeEach(() => {
  sizes.clear();
  deleted.length = 0;
  releaseDownload = undefined;
  downloadStarted = new Promise<void>((resolve) => {
    markDownloadStarted = resolve;
  });
});

test('uses a stable AbortError for an already-aborted acquisition', async () => {
  const controller = new AbortController();
  controller.abort();

  expect(() => throwIfPackDownloadAborted(controller.signal)).toThrow(
    PackDownloadAbortError,
  );
  await expect(
    downloadGamePackFiles(app, () => {}, 1, 0, 'download', controller.signal),
  ).rejects.toMatchObject({
    name: 'AbortError',
    message: 'Pack download aborted',
  });
});

test('removes the partial in-flight destination but preserves resumed exact files', async () => {
  sizes.set('/install/already.bin', 10);
  jest.spyOn(global, 'fetch').mockResolvedValueOnce(
    manifest([
      { path: 'already.bin', size: 10 },
      { path: 'partial.bin', size: 10 },
    ]) as Response,
  );
  const controller = new AbortController();
  const acquisition = downloadGamePackFiles(
    app,
    () => {},
    1,
    0,
    'download',
    controller.signal,
  );

  await downloadStarted;
  controller.abort();
  releaseDownload?.();

  await expect(acquisition).rejects.toMatchObject({ name: 'AbortError' });
  expect(sizes.get('/install/already.bin')).toBe(10);
  expect(deleted).not.toContain('/install/already.bin');
  expect(sizes.has('/install/partial.bin')).toBe(false);
  expect(deleted).toContain('/install/partial.bin');
});