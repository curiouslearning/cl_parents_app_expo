/**
 * Unit tests for bundled-content index metadata:
 * - getBundledManifests / getBundledManifestSource / getBundledAppsForManifest
 *   helpers in lib/bundledContent.ts
 * - BundledApp.manifestId / BundledApp.source provenance fields
 * - Duplicate appId across PUBLIC and CMS manifests
 * - The shipped (Google Play) build: empty index, empty preload config
 * - CR_PRELOAD_CONFIG selects another build's preload config
 *
 * Both the baked index and the platform gate are module-eval-time constants,
 * so each case re-imports the module with mocks (jest.isolateModules).
 */

import { emptyBundledIndex, preloadConfigFile } from '../bakerConfig';

type BundledMod = typeof import('../bundledContent');
type BucketSource = import('../bakerConfig').BucketSource;

// ─── Module loader helper ──────────────────────────────────────────────────────

function loadBundledModule(opts: {
  android: boolean;
  index?: Record<string, unknown>;
}): BundledMod {
  let mod!: BundledMod;
  jest.isolateModules(() => {
    jest.doMock('react-native', () => ({ Platform: { OS: opts.android ? 'android' : 'ios' } }));
    jest.doMock('expo-constants', () => ({ executionEnvironment: 'standalone' }));
    jest.doMock('../serverFreeMode', () => ({ isServerFreeMode: () => false }));
    jest.doMock('../../assets/bundled-content/index.json', () => opts.index ?? FULL_INDEX);
    mod = require('../bundledContent') as BundledMod;
  });
  return mod;
}

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const FULL_INDEX = {
  generatedAt: '2026-08-09T00:00:00.000Z',
  baseUrl: 'https://public.cdn.example.com',
  languages: ['English - US'],
  manifests: [
    {
      id: 'eng-us-001',
      name: 'English - US',
      displayName: 'English (US)',
      langCode: 'english',
      type: 'language',
      source: 'PUBLIC',
      roles: ['PRIMARY'],
    },
  ],
  engines: { ftm: { corePackId: 'core-1' } },
  apps: [
    {
      appId: 1,
      engine: 'ftm',
      langCode: 'english',
      bookSlug: null,
      language: 'English - US',
      title: 'FTM EN',
      packIds: ['core-1', 'lang-1'],
      zips: [
        { name: 'core', packId: 'core-1' },
        { name: 'lang', packId: 'lang-1' },
      ],
      manifestId: 'eng-us-001',
      source: 'PUBLIC',
    },
  ],
};

/** Index with two manifests — one PUBLIC, one CMS — each contributing apps.
 *  Crucially, appId 1 appears in BOTH (duplicate appId across sources). */
const DUAL_SOURCE_INDEX = {
  generatedAt: '2026-08-09T00:00:00.000Z',
  baseUrl: 'https://cms.example.com',
  languages: ['English - US', 'Kiswahili'],
  manifests: [
    { id: 'eng-us-001', name: 'English - US', type: 'language', source: 'PUBLIC', roles: ['PRIMARY'] },
    { id: 'swahili-001', name: 'Kiswahili', type: 'language', source: 'CMS', roles: ['SECONDARY', 'ADDITIONAL'] },
  ],
  engines: {
    ftm: { corePackId: 'core-pub' },
    crwp: { corePackId: 'core-cms' },
  },
  apps: [
    // appId 1 from PUBLIC
    {
      appId: 1,
      engine: 'ftm',
      langCode: 'english',
      bookSlug: null,
      language: 'English - US',
      title: 'FTM EN (PUBLIC)',
      packIds: ['core-pub', 'lang-pub'],
      manifestId: 'eng-us-001',
      source: 'PUBLIC',
    },
    // appId 1 again from CMS — duplicate appId across sources
    {
      appId: 1,
      engine: 'ftm',
      // Deliberately the same layout as the PUBLIC entry: provenance, not
      // layout/appId, must choose the correct baked copy.
      langCode: 'english',
      bookSlug: null,
      language: 'Kiswahili',
      title: 'FTM SW (CMS)',
      packIds: ['core-cms', 'lang-cms'],
      manifestId: 'swahili-001',
      source: 'CMS',
    },
    // Distinct appId from CMS
    {
      appId: 42,
      engine: 'crwp',
      langCode: 'swahili',
      bookSlug: 'story-one',
      language: 'Kiswahili',
      title: 'CRWP SW story-one (CMS)',
      packIds: ['core-cms', 'book-cms'],
      manifestId: 'swahili-001',
      source: 'CMS',
    },
  ],
};

const INDEX_NO_MANIFESTS = {
  generatedAt: '2025-01-01T00:00:00.000Z',
  baseUrl: 'http://localhost:5000',
  languages: ['English - US'],
  engines: { ftm: { corePackId: 'core-old' } },
  apps: [
    {
      appId: 1,
      engine: 'ftm',
      langCode: 'english',
      bookSlug: null,
      language: 'English - US',
      title: 'FTM EN',
      packIds: ['core-old', 'lang-old'],
      // No manifestId / source — older bake
    },
  ],
};

afterEach(() => {
  jest.resetModules();
});

// ─── getBundledManifests ───────────────────────────────────────────────────────

describe('getBundledManifests', () => {
  it('returns the manifests array from the baked index', () => {
    const { getBundledManifests } = loadBundledModule({ android: true });
    const manifests = getBundledManifests();
    expect(manifests).toHaveLength(1);
    expect(manifests[0]).toEqual({
      id: 'eng-us-001',
      name: 'English - US',
      displayName: 'English (US)',
      langCode: 'english',
      type: 'language',
      source: 'PUBLIC',
      roles: ['PRIMARY'],
    });
  });

  it('returns an empty array when the index has no manifests field (older index)', () => {
    const { getBundledManifests } = loadBundledModule({
      android: true,
      index: INDEX_NO_MANIFESTS,
    });
    expect(getBundledManifests()).toEqual([]);
  });

  it('returns an empty array when manifests is explicitly empty', () => {
    const { getBundledManifests } = loadBundledModule({
      android: true,
      index: { ...FULL_INDEX, manifests: [] },
    });
    expect(getBundledManifests()).toEqual([]);
  });

  it('returns all entries when multiple manifests are present', () => {
    const { getBundledManifests } = loadBundledModule({
      android: true,
      index: DUAL_SOURCE_INDEX,
    });
    const manifests = getBundledManifests();
    expect(manifests).toHaveLength(2);
    expect(manifests.map((m) => m.source)).toEqual(['PUBLIC', 'CMS']);
  });
});

// ─── getBundledManifestSource ──────────────────────────────────────────────────

describe('getBundledManifestSource', () => {
  it('returns PUBLIC for a manifest baked from the PUBLIC bucket', () => {
    const { getBundledManifestSource } = loadBundledModule({ android: true });
    expect(getBundledManifestSource('eng-us-001')).toBe('PUBLIC');
  });

  it('returns CMS for a manifest baked from the CMS bucket', () => {
    const { getBundledManifestSource } = loadBundledModule({
      android: true,
      index: DUAL_SOURCE_INDEX,
    });
    expect(getBundledManifestSource('swahili-001')).toBe('CMS');
  });

  it('returns null for an unknown manifest id', () => {
    const { getBundledManifestSource } = loadBundledModule({ android: true });
    expect(getBundledManifestSource('does-not-exist')).toBeNull();
  });

  it('returns null when the index has no manifests field (older index)', () => {
    const { getBundledManifestSource } = loadBundledModule({
      android: true,
      index: INDEX_NO_MANIFESTS,
    });
    expect(getBundledManifestSource('eng-us-001')).toBeNull();
  });

  it('works the same on non-Android (metadata is always readable regardless of platform)', () => {
    const { getBundledManifestSource } = loadBundledModule({ android: false });
    expect(getBundledManifestSource('eng-us-001')).toBe('PUBLIC');
  });
});

// ─── getBundledAppsForManifest ─────────────────────────────────────────────────

describe('getBundledAppsForManifest', () => {
  it('returns all apps tagged with the given manifestId', () => {
    const { getBundledAppsForManifest } = loadBundledModule({
      android: true,
      index: DUAL_SOURCE_INDEX,
    });
    const swApps = getBundledAppsForManifest('swahili-001');
    expect(swApps).toHaveLength(2);
    expect(swApps.every((a) => a.manifestId === 'swahili-001')).toBe(true);
    expect(swApps.every((a) => a.source === 'CMS')).toBe(true);
  });

  it('returns only the PUBLIC apps when filtering by the PUBLIC manifest', () => {
    const { getBundledAppsForManifest } = loadBundledModule({
      android: true,
      index: DUAL_SOURCE_INDEX,
    });
    const enApps = getBundledAppsForManifest('eng-us-001');
    expect(enApps).toHaveLength(1);
    expect(enApps[0].source).toBe('PUBLIC');
    expect(enApps[0].appId).toBe(1);
  });

  it('returns an empty array for an unknown manifestId', () => {
    const { getBundledAppsForManifest } = loadBundledModule({ android: true });
    expect(getBundledAppsForManifest('ghost-manifest')).toEqual([]);
  });

  it('returns an empty array when apps have no manifestId (older index)', () => {
    const { getBundledAppsForManifest } = loadBundledModule({
      android: true,
      index: INDEX_NO_MANIFESTS,
    });
    expect(getBundledAppsForManifest('eng-us-001')).toEqual([]);
  });
});

// ─── BundledApp.manifestId / .source provenance fields ────────────────────────

describe('BundledApp manifestId and source provenance', () => {
  it('apps in the baked index carry manifestId and source', () => {
    const { getBundledAppsForManifest } = loadBundledModule({ android: true });
    const apps = getBundledAppsForManifest('eng-us-001');
    expect(apps[0].manifestId).toBe('eng-us-001');
    expect(apps[0].source).toBe('PUBLIC');
  });

  it('older apps without provenance fields have undefined manifestId and source', () => {
    const { getBundledAppsForManifest } = loadBundledModule({
      android: true,
      index: INDEX_NO_MANIFESTS,
    });
    // No app has manifestId set, so result is empty.
    expect(getBundledAppsForManifest('eng-us-001')).toHaveLength(0);
  });
});

// ─── Duplicate appId across PUBLIC and CMS ────────────────────────────────────

describe('duplicate appId across PUBLIC and CMS manifests', () => {
  it('runtime current checks use manifest provenance, not the duplicate appId alone', () => {
    const { isBundledCurrentForApp } = loadBundledModule({
      android: true,
      index: DUAL_SOURCE_INDEX,
    });
    const app = {
      appId: 1,
      title: 'Shared app',
      appUrl: 'https://example.test',
      appIconUrl: '',
      language: 'English - US',
      languageInEnglishName: 'English',
      engine: 'ftm',
      langCode: 'english',
      zips: [{ name: 'lang', url: '', packId: 'lang-pub' }],
    };
    expect(isBundledCurrentForApp(app, 'eng-us-001')).toBe(true);
    expect(isBundledCurrentForApp({ ...app, contentSource: 'CMS' }, 'eng-us-001')).toBe(false);
    expect(isBundledCurrentForApp(app, 'swahili-001')).toBe(false);
    expect(isBundledCurrentForApp(app, 'not-baked')).toBe(false);
  });

  it('both entries are present in the index apps array', () => {
    const { getBundledAppsForManifest } = loadBundledModule({
      android: true,
      index: DUAL_SOURCE_INDEX,
    });
    const pubApps = getBundledAppsForManifest('eng-us-001');
    const cmsApps = getBundledAppsForManifest('swahili-001');
    // appId 1 appears in both.
    expect(pubApps.some((a) => a.appId === 1)).toBe(true);
    expect(cmsApps.some((a) => a.appId === 1)).toBe(true);
  });

  it('each duplicate appId entry carries the correct source', () => {
    const { getBundledAppsForManifest } = loadBundledModule({
      android: true,
      index: DUAL_SOURCE_INDEX,
    });
    const pubEntry = getBundledAppsForManifest('eng-us-001').find((a) => a.appId === 1)!;
    const cmsEntry = getBundledAppsForManifest('swahili-001').find((a) => a.appId === 1)!;
    expect(pubEntry.source).toBe('PUBLIC');
    expect(cmsEntry.source).toBe('CMS');
  });

  it('each duplicate appId entry carries the correct manifestId', () => {
    const { getBundledAppsForManifest } = loadBundledModule({
      android: true,
      index: DUAL_SOURCE_INDEX,
    });
    const pubEntry = getBundledAppsForManifest('eng-us-001').find((a) => a.appId === 1)!;
    const cmsEntry = getBundledAppsForManifest('swahili-001').find((a) => a.appId === 1)!;
    expect(pubEntry.manifestId).toBe('eng-us-001');
    expect(cmsEntry.manifestId).toBe('swahili-001');
  });

  it('each duplicate appId entry carries distinct packIds (different content per source)', () => {
    const { getBundledAppsForManifest } = loadBundledModule({
      android: true,
      index: DUAL_SOURCE_INDEX,
    });
    const pubEntry = getBundledAppsForManifest('eng-us-001').find((a) => a.appId === 1)!;
    const cmsEntry = getBundledAppsForManifest('swahili-001').find((a) => a.appId === 1)!;
    // PUBLIC packs differ from CMS packs.
    expect(pubEntry.packIds).toContain('lang-pub');
    expect(cmsEntry.packIds).toContain('lang-cms');
    expect(pubEntry.packIds).not.toEqual(cmsEntry.packIds);
  });

  it('getBundledManifestSource returns the correct source for each manifest independently', () => {
    const { getBundledManifestSource } = loadBundledModule({
      android: true,
      index: DUAL_SOURCE_INDEX,
    });
    expect(getBundledManifestSource('eng-us-001')).toBe('PUBLIC');
    expect(getBundledManifestSource('swahili-001')).toBe('CMS');
  });
});

// ─── Shipped (Google Play) build regression guard ─────────────────────────────

describe('shipped build has no language baked in', () => {
  const shippedIndex = () =>
    jest.requireActual('../../assets/bundled-content/index.json') as Record<string, unknown>;

  it('commits exactly the empty index the baker writes', () => {
    expect(shippedIndex()).toEqual(emptyBundledIndex());
  });

  it('offers the runtime no pre-loaded manifest from either bucket', () => {
    const mod = loadBundledModule({ android: true, index: shippedIndex() });
    expect(mod.getBundledManifestsForSource('PUBLIC')).toEqual([]);
    expect(mod.getBundledManifestsForSource('CMS')).toEqual([]);
  });

  it('defaultLanguages.config.json has three empty roles and no old fields', () => {
    expect(jest.requireActual('../../defaultLanguages.config.json')).toEqual({
      primaryPreloadedManifest: null,
      secondaryPreloadedManifest: null,
      additionalPreloadedManifests: [],
    });
  });

  it('no Play or tester profile in eas.json selects another preload config', () => {
    const { build } = jest.requireActual('../../eas.json') as {
      build: Record<string, { env?: Record<string, string> }>;
    };
    for (const profile of ['production', 'preview', 'preview-debuggable']) {
      expect(build[profile]).toBeDefined();
      expect(preloadConfigFile(build[profile].env ?? {})).toBe('defaultLanguages.config.json');
    }
  });
});

describe('preloadConfigFile', () => {
  it('uses the Play config when CR_PRELOAD_CONFIG is unset or blank', () => {
    expect(preloadConfigFile({})).toBe('defaultLanguages.config.json');
    expect(preloadConfigFile({ CR_PRELOAD_CONFIG: ' ' })).toBe('defaultLanguages.config.json');
  });

  it('uses the file a sideloadable build names', () => {
    expect(preloadConfigFile({ CR_PRELOAD_CONFIG: 'preload/zulu-english.json' })).toBe(
      'preload/zulu-english.json',
    );
  });
});
