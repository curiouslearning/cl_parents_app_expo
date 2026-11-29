/**
 * Unit tests for bundled-content index metadata:
 * - getBundledManifests / getBundledManifestSource / getBundledAppsForManifest
 *   helpers in lib/bundledContent.ts
 * - BundledApp.manifestId / BundledApp.source provenance fields
 * - Duplicate appId across PUBLIC and CMS manifests
 * - The shipped assets/bundled-content/index.json has valid manifests + app
 *   provenance entries with the correct source for English - US (PUBLIC)
 * - preloadedManifests config in defaultLanguages.config.json is valid
 *
 * Both the baked index and the platform gate are module-eval-time constants,
 * so each case re-imports the module with mocks (jest.isolateModules).
 */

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

// ─── Shipped index.json regression guard ──────────────────────────────────────

describe('shipped assets/bundled-content/index.json (regression guard)', () => {
  it('records a non-local bake source', () => {
    const raw = jest.requireActual('../../assets/bundled-content/index.json') as {
      baseUrl?: string;
    };
    expect(raw.baseUrl).toMatch(/^https:\/\//);
    expect(raw.baseUrl).not.toMatch(/localhost|127\.0\.0\.1/i);
  });

  it('has a manifests array with at least one entry', () => {
    const raw = jest.requireActual(
      '../../assets/bundled-content/index.json',
    ) as typeof FULL_INDEX;
    const mod = loadBundledModule({ android: true, index: raw });
    const manifests = mod.getBundledManifests();
    expect(Array.isArray(manifests)).toBe(true);
    expect(manifests.length).toBeGreaterThan(0);
  });

  it('shipped English-US manifest entry uses PUBLIC source', () => {
    const raw = jest.requireActual(
      '../../assets/bundled-content/index.json',
    ) as typeof FULL_INDEX;
    const config = jest.requireActual('../../defaultLanguages.config.json') as {
      primaryPreloadedManifest: { manifest: string; source: string };
    };
    const selected = config.primaryPreloadedManifest;
    const mod = loadBundledModule({ android: true, index: raw });
    const enUS = mod.getBundledManifests().find(
      (m) => m.name === selected?.manifest || m.id === selected?.manifest,
    );
    expect(enUS).toBeDefined();
    expect(enUS!.source).toBe('PUBLIC');
  });

  it('runtime recognizes the shipped English-US app slice as fully preloaded', () => {
    const raw = jest.requireActual(
      '../../assets/bundled-content/index.json',
    ) as typeof FULL_INDEX;
    const mod = loadBundledModule({ android: true, index: raw });
    const apps = raw.apps.map((entry) => ({
      ...entry,
      appUrl: 'https://example.test/game',
      appIconUrl: '',
      languageInEnglishName: 'English',
      zips: entry.packIds.map((packId, index) => ({
        name: index === 0 ? 'core' : 'content',
        url: '',
        packId,
      })),
    }));
    expect(mod.isLanguageFullyBundled('English - US', apps)).toBe(true);
    expect(
      apps.every((app) =>
        mod.isBundledCurrentForApp(
          app,
          app.manifestId,
          app.source as BucketSource,
        ),
      ),
    ).toBe(true);
  });

  it('every app in the shipped index has manifestId and source set', () => {
    const raw = jest.requireActual('../../assets/bundled-content/index.json') as {
      manifests: Array<{ roles?: string[]; displayName?: string; langCode?: string }>;
      apps: Array<{
        appId: number;
        manifestId?: string;
        source?: string;
        appUrl?: string;
        appIconUrl?: string;
        languageInEnglishName?: string;
        user_type?: string;
        orientation?: string;
        cacheable?: boolean;
        development?: boolean;
        zips?: Array<{ name?: string; packId?: string }>;
      }>;
    };
    expect(raw.manifests[0].roles).toContain('PRIMARY');
    expect(typeof raw.manifests[0].displayName).toBe('string');
    expect(typeof raw.manifests[0].langCode).toBe('string');
    for (const app of raw.apps) {
      expect(typeof app.manifestId).toBe('string');
      expect(app.source === 'PUBLIC' || app.source === 'CMS').toBe(true);
      expect(typeof app.appUrl).toBe('string');
      expect(typeof app.appIconUrl).toBe('string');
      expect(typeof app.languageInEnglishName).toBe('string');
      expect(typeof app.user_type).toBe('string');
      expect(typeof app.orientation).toBe('string');
      expect(typeof app.cacheable).toBe('boolean');
      expect(typeof app.development).toBe('boolean');
      expect(app.zips?.length).toBeGreaterThan(0);
      expect(app.zips?.every((zip) => zip.name && zip.packId)).toBe(true);
    }
  });
});

// ─── defaultLanguages.config.json manifest-role validation ────────────────────

describe('defaultLanguages.config.json manifest roles (regression guard)', () => {
  it('has the three role fields with correct shapes', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const config = require('../../defaultLanguages.config.json') as Record<string, unknown>;
    expect(config.primaryPreloadedManifest).toEqual({ manifest: 'English', source: 'PUBLIC' });
    expect(config.secondaryPreloadedManifest).toBeNull();
    expect(config.additionalPreloadedManifests).toEqual([]);
  });

  it('the shipped English-US preload selector uses source PUBLIC', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const config = require('../../defaultLanguages.config.json') as {
      primaryPreloadedManifest: { manifest: string; source: string };
    };
    expect(config.primaryPreloadedManifest).toEqual({
      manifest: 'English',
      source: 'PUBLIC',
    });
  });

  it('does not have the old preloadedLanguages field', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const config = require('../../defaultLanguages.config.json') as Record<string, unknown>;
    expect(config.preloadedLanguages).toBeUndefined();
    expect(config.preloadedManifests).toBeUndefined();
    expect(config.defaultPrimaryLanguage).toBeUndefined();
    expect(config.defaultSecondaryLanguage).toBeUndefined();
    expect(Object.keys(config).sort()).toEqual([
      'additionalPreloadedManifests',
      'primaryPreloadedManifest',
      'secondaryPreloadedManifest',
    ]);
  });
});
