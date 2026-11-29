// Fallback-contract tests for the static-manifest language resolution
// (task: language downloads must still work offline when manifests were
// never cached).
//
// runDownloadForLanguage (AppContext) starts from the global-manifest filter
// and only upgrades to the static language manifest when
// fetchManifestForLanguage resolves non-null. The contract under test:
//
//   1. Older server without /api/manifests  → null, no throw (legacy filter).
//   2. Fresh install, fully offline         → null, no throw, no crash.
//   3. Server-Free Mode, no cache           → null, ZERO network attempts.
//   4. Server-Free Mode, cached listing+doc → resolves from cache, ZERO network.
//   5. Online once, then offline            → per-id cache serves the manifest.
//   6. fetchManifest offline w/ no cache    → bundled games-index fallback.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { setUseCmsBucketFlag } from '../contentBucket';

// Controllable Server-Free Mode flag (the real module gates on Platform).
let serverFree = false;
jest.mock('../serverFreeMode', () => ({
  isServerFreeMode: () => serverFree,
  loadServerFreeMode: async () => serverFree,
  persistServerFreeMode: async () => {},
  serverFreeModeFlag: () => serverFree,
  setServerFreeModeFlag: (v: boolean) => {
    serverFree = v;
  },
  SERVER_FREE_MODE_KEY: '@cr_server_free_mode_v1',
}));

jest.mock('../query-client', () => ({
  getApiUrl: () => 'https://example.test/',
  contentUrl: (rel: string, source?: 'PUBLIC' | 'CMS') =>
    `https://${(source ?? 'PUBLIC').toLowerCase()}.example.test/${rel.replace(/^\//, '')}`,
  resolveContentUrl: (u: string) => u,
}));

import {
  fetchManifest,
  fetchManifestForLanguage,
  fetchStaticManifest,
  listManifests,
  refreshStaticManifest,
  refreshStaticManifestForLanguage,
} from '../manifest';

const fetchMock = jest.fn();
(global as any).fetch = fetchMock;

function jsonResponse(body: unknown, ok = true, status = 200) {
  return Promise.resolve({
    ok,
    status,
    json: async () => body,
  });
}

function isListingRequest(url: string): boolean {
  return (
    url.includes('/static/manifests/index.json') ||
    url.endsWith('/api/manifests')
  );
}

function isManifestDocumentRequest(url: string, id = 'lang-en-us'): boolean {
  return (
    url.includes(`/static/manifests/${id}.json`) ||
    url.includes(`/api/manifests/${id}`)
  );
}

const LISTING = {
  manifests: [
    {
      id: 'lang-en-us',
      type: 'language',
      name: 'English - US',
      langCode: 'english',
      displayName: 'English - US',
      displayNameNative: 'English',
      devOnly: false,
      hasDevelopmentContent: false,
      entryCount: 2,
      updatedAt: '2026-08-01',
    },
  ],
};

const STATIC_DOC = {
  manifestId: 'lang-en-us',
  name: 'English - US',
  type: 'language',
  version: '42',
  web_apps: [
    {
      appId: 999001,
      title: 'FTM English',
      appUrl: 'https://cdn.test/ftm',
      language: 'English - US',
      langCode: 'english',
      zips: [],
    },
  ],
};

const ALL_DEVELOPMENT = {
  id: 'all-development',
  type: 'other',
  name: 'all-development',
  langCode: '',
  displayName: 'all-development',
  displayNameNative: 'all-development',
  devOnly: true,
  hasDevelopmentContent: true,
  entryCount: 1,
  updatedAt: '2026-08-24',
};

const TINSLEY_TESTING = {
  ...ALL_DEVELOPMENT,
  id: 'tinsley-testing',
  name: 'Tinsley Testing',
  displayName: 'Tinsley Testing',
  displayNameNative: 'Tinsley Testing',
};

const PUBLIC_LISTING = { manifests: [ALL_DEVELOPMENT] };
const CMS_LISTING = { manifests: [TINSLEY_TESTING, ALL_DEVELOPMENT] };

beforeEach(async () => {
  serverFree = false;
  setUseCmsBucketFlag(false);
  fetchMock.mockReset();
  await (AsyncStorage as any).clear();
});

describe('older server without /api/manifests', () => {
  it('returns null (legacy global-manifest filter) without throwing', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (String(url).includes('/api/manifests')) {
        return jsonResponse({ message: 'Not found' }, false, 404);
      }
      return jsonResponse({}, false, 404);
    });
    const result = await fetchManifestForLanguage('English - US', 'english');
    expect(result).toBeNull();
  });

  it('listManifests returns empty list on 404 with no cache', async () => {
    fetchMock.mockImplementation(() => jsonResponse({}, false, 404));
    const { manifests, isFromCache } = await listManifests();
    expect(manifests).toEqual([]);
    expect(isFromCache).toBe(true);
  });
});

test('a response for a different manifest id is never accepted or cached', async () => {
  fetchMock.mockImplementation(() =>
    jsonResponse({ ...STATIC_DOC, manifestId: 'different-manifest' }),
  );
  await expect(fetchStaticManifest('lang-en-us')).resolves.toBeNull();
  expect(
    await AsyncStorage.getItem('@cr_static_manifest_v1:public:lang-en-us'),
  ).toBeNull();
});

test('a mismatched cached document is ignored', async () => {
  serverFree = true;
  await AsyncStorage.setItem(
    '@cr_static_manifest_v1:public:lang-en-us',
    JSON.stringify({ ...STATIC_DOC, manifestId: 'different-manifest' }),
  );
  await expect(fetchStaticManifest('lang-en-us')).resolves.toBeNull();
  expect(fetchMock).not.toHaveBeenCalled();
});

describe('fresh install, fully offline (network rejects, nothing cached)', () => {
  it('fetchManifestForLanguage resolves null without throwing', async () => {
    fetchMock.mockImplementation(() => Promise.reject(new Error('offline')));
    await expect(
      fetchManifestForLanguage('English - US', 'english'),
    ).resolves.toBeNull();
  });

  it('fetchStaticManifest resolves null without throwing', async () => {
    fetchMock.mockImplementation(() => Promise.reject(new Error('offline')));
    await expect(fetchStaticManifest('lang-en-us')).resolves.toBeNull();
  });

  it('fetchManifest falls back to the bundled games-index', async () => {
    fetchMock.mockImplementation(() => Promise.reject(new Error('offline')));
    const { manifest, isFromCache } = await fetchManifest();
    expect(isFromCache).toBe(true);
    expect(Array.isArray(manifest.web_apps)).toBe(true);
    // Bundled fallback must expose at least one language for onboarding.
    expect(manifest.web_apps.length).toBeGreaterThan(0);
  });
});

describe('Server-Free Mode', () => {
  it('makes ZERO network attempts and returns null with no cache', async () => {
    serverFree = true;
    const result = await fetchManifestForLanguage('English - US', 'english');
    expect(result).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('resolves from cache with ZERO network attempts when cached', async () => {
    // Prime the cache while online.
    fetchMock.mockImplementation((url: string) => {
      const u = String(url);
      if (isListingRequest(u)) return jsonResponse(LISTING);
      if (isManifestDocumentRequest(u)) return jsonResponse(STATIC_DOC);
      return jsonResponse({}, false, 404);
    });
    const online = await fetchManifestForLanguage('English - US', 'english');
    expect(online?.manifest.web_apps[0].appId).toBe(999001);

    // Flip to Server-Free: same result, no further network.
    serverFree = true;
    fetchMock.mockClear();
    const offline = await fetchManifestForLanguage('English - US', 'english');
    expect(offline?.manifest.web_apps[0].appId).toBe(999001);
    expect(offline?.isFromCache).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('fetchManifest uses the bundled games-index with no cache and no network', async () => {
    serverFree = true;
    const { manifest, isFromCache } = await fetchManifest();
    expect(isFromCache).toBe(true);
    expect(manifest.web_apps.length).toBeGreaterThan(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('online-then-offline (per-id AsyncStorage cache)', () => {
  it('serves the static manifest from cache when the network later fails', async () => {
    fetchMock.mockImplementation((url: string) => {
      const u = String(url);
      if (isListingRequest(u)) return jsonResponse(LISTING);
      if (isManifestDocumentRequest(u)) return jsonResponse(STATIC_DOC);
      return jsonResponse({}, false, 404);
    });
    await fetchManifestForLanguage('English - US', 'english');

    fetchMock.mockImplementation(() => Promise.reject(new Error('offline')));
    const result = await fetchManifestForLanguage('English - US', 'english');
    expect(result).not.toBeNull();
    expect(result?.isFromCache).toBe(true);
    expect(result?.manifest.version).toBe('42');
    expect(result?.manifest.web_apps[0].appId).toBe(999001);
  });

  it('matches by langCode first, then by displayName', async () => {
    fetchMock.mockImplementation((url: string) => {
      const u = String(url);
      if (isListingRequest(u)) return jsonResponse(LISTING);
      if (isManifestDocumentRequest(u)) return jsonResponse(STATIC_DOC);
      return jsonResponse({}, false, 404);
    });
    // No langCode supplied → displayName match still resolves.
    const byName = await fetchManifestForLanguage('English - US');
    expect(byName?.manifestId).toBe('lang-en-us');
    // Unknown language → null, no throw.
    const miss = await fetchManifestForLanguage('Klingon', 'tlh');
    expect(miss).toBeNull();
  });
});

describe('bucket-specific manifest caches', () => {
  it('loads distinct PUBLIC and CMS listings from the explicitly requested source', async () => {
    fetchMock.mockImplementation((url: string) => {
      const u = String(url);
      if (u === 'https://public.example.test/static/manifests/index.json') {
        return jsonResponse(PUBLIC_LISTING);
      }
      if (u === 'https://cms.example.test/static/manifests/index.json') {
        return jsonResponse(CMS_LISTING);
      }
      return jsonResponse({}, false, 404);
    });

    // The mutable app flag points at CMS, but an explicit PUBLIC request must
    // still read and identify PUBLIC.
    setUseCmsBucketFlag(true);
    const publicResult = await listManifests('PUBLIC');
    expect(publicResult.source).toBe('PUBLIC');
    expect(publicResult.manifests.map((entry) => entry.name)).toEqual([
      'all-development',
    ]);

    setUseCmsBucketFlag(false);
    const cmsResult = await listManifests('CMS');
    expect(cmsResult.source).toBe('CMS');
    expect(cmsResult.manifests.map((entry) => entry.name)).toEqual([
      'Tinsley Testing',
      'all-development',
    ]);
  });

  it('keeps rapid PUBLIC and CMS requests isolated when responses finish out of order', async () => {
    let finishCms: (() => void) | null = null;
    fetchMock.mockImplementation((url: string) => {
      const u = String(url);
      if (u === 'https://cms.example.test/static/manifests/index.json') {
        return new Promise((resolve) => {
          finishCms = () => resolve({
            ok: true,
            status: 200,
            json: async () => CMS_LISTING,
          });
        });
      }
      if (u === 'https://public.example.test/static/manifests/index.json') {
        return jsonResponse(PUBLIC_LISTING);
      }
      return jsonResponse({}, false, 404);
    });

    const slowCms = listManifests('CMS');
    const fastPublic = await listManifests('PUBLIC');
    expect(fastPublic.source).toBe('PUBLIC');
    expect(fastPublic.manifests.map((entry) => entry.name)).toEqual([
      'all-development',
    ]);

    expect(finishCms).not.toBeNull();
    finishCms!();
    const cms = await slowCms;
    expect(cms.source).toBe('CMS');
    expect(cms.manifests.map((entry) => entry.name)).toEqual([
      'Tinsley Testing',
      'all-development',
    ]);
  });

  it('reports a failed CMS refresh while returning only the CMS cache', async () => {
    fetchMock.mockImplementation((url: string) => {
      const u = String(url);
      if (u === 'https://cms.example.test/static/manifests/index.json') {
        return jsonResponse(CMS_LISTING);
      }
      return jsonResponse({}, false, 404);
    });
    await listManifests('CMS');

    fetchMock.mockImplementation(() => Promise.reject(new Error('offline')));
    const failed = await listManifests('CMS');
    expect(failed).toMatchObject({
      source: 'CMS',
      isFromCache: true,
      error: 'offline',
    });
    expect(failed.manifests.map((entry) => entry.name)).toEqual([
      'Tinsley Testing',
      'all-development',
    ]);
    expect(
      await AsyncStorage.getItem('@cr_manifest_list_v1:public'),
    ).toBeNull();
  });

  it('never serves a PUBLIC static document from the CMS cache or vice versa', async () => {
    fetchMock.mockImplementation((url: string) => {
      const u = String(url);
      if (isListingRequest(u)) return jsonResponse(LISTING);
      if (isManifestDocumentRequest(u)) return jsonResponse(STATIC_DOC);
      return jsonResponse({}, false, 404);
    });
    const publicDoc = await fetchManifestForLanguage('English - US', 'english');
    expect(publicDoc?.manifest.version).toBe('42');

    const CMS_DOC = { ...STATIC_DOC, version: 'cms-7' };
    setUseCmsBucketFlag(true);
    fetchMock.mockImplementation((url: string) => {
      const u = String(url);
      if (isListingRequest(u)) return jsonResponse(LISTING);
      if (isManifestDocumentRequest(u)) return jsonResponse(CMS_DOC);
      return jsonResponse({}, false, 404);
    });
    const cmsDoc = await fetchManifestForLanguage('English - US', 'english');
    expect(cmsDoc?.manifest.version).toBe('cms-7');

    serverFree = true;
    fetchMock.mockClear();
    setUseCmsBucketFlag(false);
    expect(
      (await fetchManifestForLanguage('English - US', 'english'))?.manifest.version,
    ).toBe('42');
    setUseCmsBucketFlag(true);
    expect(
      (await fetchManifestForLanguage('English - US', 'english'))?.manifest.version,
    ).toBe('cms-7');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('refreshStaticManifest (manifest-id refresh)', () => {
  it('reports exact empty documents as a valid changed replacement', async () => {
    fetchMock.mockImplementation((url: string) => {
      const u = String(url);
      if (isManifestDocumentRequest(u)) return jsonResponse(STATIC_DOC);
      return jsonResponse({}, false, 404);
    });
    await fetchStaticManifest('lang-en-us');
    fetchMock.mockImplementation((url: string) => {
      const u = String(url);
      if (isManifestDocumentRequest(u)) {
        return jsonResponse({ ...STATIC_DOC, version: '43', web_apps: [] });
      }
      return jsonResponse({}, false, 404);
    });
    const result = await refreshStaticManifest('lang-en-us');
    expect(result).toEqual({ refreshed: true, changed: true, apps: [] });
  });
});

describe('refreshStaticManifestForLanguage (staleness refresh)', () => {
  const onlineMock = (doc: unknown) => (url: string) => {
    const u = String(url);
    if (isListingRequest(u)) return jsonResponse(LISTING);
    if (isManifestDocumentRequest(u)) return jsonResponse(doc);
    return jsonResponse({}, false, 404);
  };

  it('Server-Free Mode: zero network attempts, no change reported', async () => {
    serverFree = true;
    const result = await refreshStaticManifestForLanguage('English - US', 'english');
    expect(result).toEqual({ refreshed: false, changed: false, apps: null });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('offline: reports no refresh/change, cached manifest keeps working', async () => {
    // Prime cache online, then go offline.
    fetchMock.mockImplementation(onlineMock(STATIC_DOC));
    await fetchManifestForLanguage('English - US', 'english');
    fetchMock.mockImplementation(() => Promise.reject(new Error('offline')));
    const result = await refreshStaticManifestForLanguage('English - US', 'english');
    expect(result).toEqual({ refreshed: false, changed: false, apps: null });
    // Cached manifest still resolves.
    const cached = await fetchManifestForLanguage('English - US', 'english');
    expect(cached?.manifest.version).toBe('42');
  });

  it('online, unchanged server doc: refreshed but not changed', async () => {
    fetchMock.mockImplementation(onlineMock(STATIC_DOC));
    await fetchManifestForLanguage('English - US', 'english');
    const result = await refreshStaticManifestForLanguage('English - US', 'english');
    expect(result.refreshed).toBe(true);
    expect(result.changed).toBe(false);
    expect(result.apps?.map((a) => a.appId)).toEqual([999001]);
  });

  it('online, server doc grew: reports changed and updates the cache', async () => {
    fetchMock.mockImplementation(onlineMock(STATIC_DOC));
    await fetchManifestForLanguage('English - US', 'english');

    const GROWN_DOC = {
      ...STATIC_DOC,
      version: '43',
      web_apps: [
        ...STATIC_DOC.web_apps,
        {
          appId: 999002,
          title: 'CRWP English',
          appUrl: 'https://cdn.test/crwp',
          language: 'English - US',
          langCode: 'english',
          zips: [],
        },
      ],
    };
    fetchMock.mockImplementation(onlineMock(GROWN_DOC));
    const result = await refreshStaticManifestForLanguage('English - US', 'english');
    expect(result.refreshed).toBe(true);
    expect(result.changed).toBe(true);
    expect(result.apps?.map((a) => a.appId)).toEqual([999001, 999002]);

    // The per-id cache now serves the grown manifest, even offline.
    fetchMock.mockImplementation(() => Promise.reject(new Error('offline')));
    const cached = await fetchManifestForLanguage('English - US', 'english');
    expect(cached?.manifest.version).toBe('43');
    expect(cached?.manifest.web_apps.map((a) => a.appId)).toEqual([999001, 999002]);
  });

  it('online, server doc shrank (app pulled): reports changed with the fresh (smaller) list', async () => {
    const GROWN_DOC = {
      ...STATIC_DOC,
      version: '43',
      web_apps: [
        ...STATIC_DOC.web_apps,
        {
          appId: 999002,
          title: 'CRWP English',
          appUrl: 'https://cdn.test/crwp',
          language: 'English - US',
          langCode: 'english',
          zips: [],
        },
      ],
    };
    fetchMock.mockImplementation(onlineMock(GROWN_DOC));
    await fetchManifestForLanguage('English - US', 'english');

    // Server pulls 999002 from the manifest.
    fetchMock.mockImplementation(onlineMock({ ...STATIC_DOC, version: '44' }));
    const result = await refreshStaticManifestForLanguage('English - US', 'english');
    expect(result.refreshed).toBe(true);
    expect(result.changed).toBe(true);
    // Callers reconcile deletions against this fresh list.
    expect(result.apps?.map((a) => a.appId)).toEqual([999001]);
  });

  it('unknown language online: no refresh, no throw', async () => {
    fetchMock.mockImplementation(onlineMock(STATIC_DOC));
    const result = await refreshStaticManifestForLanguage('Klingon', 'tlh');
    expect(result).toEqual({ refreshed: false, changed: false, apps: null });
  });
});
