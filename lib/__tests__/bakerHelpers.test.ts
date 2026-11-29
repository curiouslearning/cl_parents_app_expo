/**
 * Unit tests for the pure planning/resolution helpers in lib/bakerConfig.ts.
 *
 * All helpers are imported from the real production module — no inline copies.
 * Regressions in the helpers will cause these tests to fail directly.
 */

import {
  validatePreloadedEntry,
  resolveManifestEntry,
  baseUrlForSource,
  harvestBakeableApps,
  buildPackFetchPlan,
  assertNoBakeOutputCollisions,
  flattenPreloadedManifestConfig,
  parsePreloadedManifestConfig,
  unionResolvedManifestEntries,
  type ListingManifestEntry,
  type PreloadedManifestEntry,
  type HarvestedApp,
  bundledIconAssetPath,
} from '../bakerConfig';

describe('bundledIconAssetPath', () => {
  const icon = {
    identity: 'item-123:0123456789abcdef0123456789abcdef',
    url: 'https://example.test/static/icons/item-123.png',
    size: 42,
    md5: '0123456789abcdef0123456789abcdef',
  };

  it('scopes identical app icon identity by source and manifest', () => {
    expect(bundledIconAssetPath('PUBLIC', 'manifest-a', icon)).toBe(
      'icons/PUBLIC/manifest-a/item-123-0123456789abcdef0123456789abcdef.png',
    );
    expect(bundledIconAssetPath('CMS', 'manifest-a', icon)).not.toBe(
      bundledIconAssetPath('PUBLIC', 'manifest-a', icon),
    );
    expect(bundledIconAssetPath('PUBLIC', 'manifest-b', icon)).not.toBe(
      bundledIconAssetPath('PUBLIC', 'manifest-a', icon),
    );
  });

  it('rejects digest or static identity drift', () => {
    expect(() => bundledIconAssetPath('PUBLIC', 'manifest-a', {
      ...icon,
      md5: 'bad',
    })).toThrow('invalid size/digest');
    expect(() => bundledIconAssetPath('PUBLIC', 'manifest-a', {
      ...icon,
      identity: 'item-123:ffffffffffffffffffffffffffffffff',
    })).toThrow('inconsistent static identity');
  });
});

// ─── Sample listing ────────────────────────────────────────────────────────────

const LISTING: ListingManifestEntry[] = [
  { id: 'eng-us-001', type: 'language', name: 'English - US', displayName: 'English (US)' },
  { id: 'swahili-001', type: 'language', name: 'Kiswahili' },
  { id: 'cms-special-001', type: 'special', name: 'CMS Special', displayName: 'CMS Special' },
];

// ─── validatePreloadedEntry ────────────────────────────────────────────────────

describe('validatePreloadedEntry', () => {
  it('accepts a valid PUBLIC entry', () => {
    const entry = { manifest: 'English - US', source: 'PUBLIC' } as const;
    expect(validatePreloadedEntry(entry)).toEqual(entry);
  });

  it('accepts a valid CMS entry', () => {
    const entry = { manifest: 'cms-special-001', source: 'CMS' } as const;
    expect(validatePreloadedEntry(entry)).toEqual(entry);
  });

  it('throws on missing manifest field', () => {
    expect(() => validatePreloadedEntry({ source: 'PUBLIC' })).toThrow(/manifest/);
  });

  it('throws when manifest is not a string', () => {
    expect(() => validatePreloadedEntry({ manifest: 42, source: 'PUBLIC' })).toThrow(/manifest/);
  });

  it('throws on invalid source value', () => {
    expect(() => validatePreloadedEntry({ manifest: 'foo', source: 'PRIVATE' })).toThrow(
      /PUBLIC or CMS/,
    );
  });

  it('throws on null', () => {
    expect(() => validatePreloadedEntry(null)).toThrow();
  });

  it('throws on empty object', () => {
    expect(() => validatePreloadedEntry({})).toThrow();
  });

  it('throws on blank selectors and unknown entry fields', () => {
    expect(() => validatePreloadedEntry({ manifest: ' ', source: 'PUBLIC' })).toThrow(/non-empty/);
    expect(() =>
      validatePreloadedEntry({ manifest: 'English', source: 'PUBLIC', typo: true }),
    ).toThrow(/only/);
  });
});

describe('role-aware preload config', () => {
  const entry = { manifest: 'English', source: 'PUBLIC' } as const;

  it('strictly parses and flattens all three fields with roles', () => {
    const parsed = parsePreloadedManifestConfig({
      primaryPreloadedManifest: entry,
      secondaryPreloadedManifest: null,
      additionalPreloadedManifests: [entry],
    });
    expect(flattenPreloadedManifestConfig(parsed)).toEqual([
      { ...entry, roles: ['PRIMARY', 'ADDITIONAL'] },
    ]);
  });

  it('rejects missing, malformed, and legacy role config', () => {
    expect(() =>
      parsePreloadedManifestConfig({
        primaryPreloadedManifest: entry,
        secondaryPreloadedManifest: null,
      }),
    ).toThrow(/additionalPreloadedManifests/);
    expect(() =>
      parsePreloadedManifestConfig({
        primaryPreloadedManifest: entry,
        secondaryPreloadedManifest: [],
        additionalPreloadedManifests: [],
      }),
    ).toThrow();
    expect(() =>
      parsePreloadedManifestConfig({
        primaryPreloadedManifest: entry,
        secondaryPreloadedManifest: null,
        additionalPreloadedManifests: [],
        preloadedManifests: [entry],
      }),
    ).toThrow(/unsupported field/);
  });

  it('rejects one configured selector from conflicting sources', () => {
    expect(() =>
      flattenPreloadedManifestConfig({
        primaryPreloadedManifest: entry,
        secondaryPreloadedManifest: { manifest: 'English', source: 'CMS' },
        additionalPreloadedManifests: [],
      }),
    ).toThrow(/both PUBLIC and CMS/);
  });

  it('rejects one selector assigned to both initial slots', () => {
    expect(() =>
      flattenPreloadedManifestConfig({
        primaryPreloadedManifest: entry,
        secondaryPreloadedManifest: entry,
        additionalPreloadedManifests: [],
      }),
    ).toThrow(/both primary and secondary/);
  });

  it('unions aliases after resolution and rejects resolved source conflicts', () => {
    const manifest = LISTING[0];
    expect(
      unionResolvedManifestEntries([
        { manifest, source: 'PUBLIC', roles: ['PRIMARY'] },
        { manifest, source: 'PUBLIC', roles: ['ADDITIONAL'] },
      ]),
    ).toEqual([{ manifest, source: 'PUBLIC', roles: ['PRIMARY', 'ADDITIONAL'] }]);
    expect(() =>
      unionResolvedManifestEntries([
        { manifest, source: 'PUBLIC', roles: ['PRIMARY'] },
        { manifest, source: 'CMS', roles: ['SECONDARY'] },
      ]),
    ).toThrow(/both PUBLIC and CMS/);
    expect(() =>
      unionResolvedManifestEntries([
        { manifest, source: 'PUBLIC', roles: ['PRIMARY'] },
        { manifest, source: 'PUBLIC', roles: ['SECONDARY'] },
      ]),
    ).toThrow(/both primary and secondary/);
  });
});

// ─── resolveManifestEntry ──────────────────────────────────────────────────────

describe('resolveManifestEntry', () => {
  it('resolves by id', () => {
    const result = resolveManifestEntry('eng-us-001', 'PUBLIC', LISTING);
    expect(result.id).toBe('eng-us-001');
  });

  it('resolves by name', () => {
    const result = resolveManifestEntry('English - US', 'PUBLIC', LISTING);
    expect(result.id).toBe('eng-us-001');
  });

  it('resolves by displayName', () => {
    const result = resolveManifestEntry('English (US)', 'PUBLIC', LISTING);
    expect(result.id).toBe('eng-us-001');
  });

  it('resolves a CMS entry by name', () => {
    const result = resolveManifestEntry('Kiswahili', 'CMS', LISTING);
    expect(result.id).toBe('swahili-001');
  });

  it('throws "missing" for an unknown selector', () => {
    expect(() => resolveManifestEntry('Nonexistent', 'PUBLIC', LISTING)).toThrow(
      /missing in PUBLIC/,
    );
  });

  it('throws "missing" for a CMS selector not in listing', () => {
    expect(() => resolveManifestEntry('ghost', 'CMS', LISTING)).toThrow(/missing in CMS/);
  });

  it('throws "ambiguous" when displayName matches two entries', () => {
    const degenerate: ListingManifestEntry[] = [
      { id: 'a', type: 'language', name: 'Dup', displayName: 'Shared' },
      { id: 'b', type: 'language', name: 'Other', displayName: 'Shared' },
    ];
    expect(() => resolveManifestEntry('Shared', 'PUBLIC', degenerate)).toThrow(
      /ambiguous in PUBLIC/,
    );
  });

  it('throws "ambiguous" when selector matches id of one and name of another', () => {
    const degenerate: ListingManifestEntry[] = [
      { id: 'clash', type: 'language', name: 'Something Else' },
      { id: 'different', type: 'language', name: 'clash' },
    ];
    expect(() => resolveManifestEntry('clash', 'CMS', degenerate)).toThrow(/ambiguous in CMS/);
  });
});

// ─── baseUrlForSource ──────────────────────────────────────────────────────────

describe('baseUrlForSource', () => {
  const PUBLIC = 'https://public.cdn.example.com';
  const CMS = 'https://cms.internal.example.com';

  it('returns the PUBLIC URL for PUBLIC source', () => {
    expect(baseUrlForSource('PUBLIC', PUBLIC, CMS)).toBe(PUBLIC);
  });

  it('returns the CMS URL for CMS source', () => {
    expect(baseUrlForSource('CMS', PUBLIC, CMS)).toBe(CMS);
  });

  it('returns the same URL when both are identical (single-bucket setup)', () => {
    const same = 'http://localhost:5000';
    expect(baseUrlForSource('PUBLIC', same, same)).toBe(same);
    expect(baseUrlForSource('CMS', same, same)).toBe(same);
  });
});

// ─── harvestBakeableApps ───────────────────────────────────────────────────────

describe('harvestBakeableApps', () => {
  const BASE_APP = {
    appId: 1,
    title: 'FTM EN',
    language: 'English - US',
    engine: 'ftm',
    langCode: 'english',
    bookSlug: null as null,
    zips: [
      { name: 'core', url: '/c.zip', packId: 'core-1' },
      { name: 'lang', url: '/l.zip', packId: 'lang-1' },
    ],
  };

  it('tags every returned app with manifestId and source', () => {
    const results = harvestBakeableApps(
      [{
        ...BASE_APP,
        appUrl: 'https://example.test/game',
        appIconUrl: 'https://example.test/icon.png',
        languageInEnglishName: 'English',
        user_type: 'child',
        orientation: 'portrait',
        cacheable: true,
        development: false,
      }],
      'eng-us-001',
      'PUBLIC',
    );
    expect(results).toHaveLength(1);
    expect(results[0].manifestId).toBe('eng-us-001');
    expect(results[0].source).toBe('PUBLIC');
    expect(results[0]).toMatchObject({
      appUrl: 'https://example.test/game',
      appIconUrl: 'https://example.test/icon.png',
      languageInEnglishName: 'English',
      user_type: 'child',
      orientation: 'portrait',
      cacheable: true,
      development: false,
    });
  });

  it('excludes apps where cacheable is false', () => {
    const results = harvestBakeableApps(
      [{ ...BASE_APP, cacheable: false }],
      'eng-us-001',
      'PUBLIC',
    );
    expect(results).toHaveLength(0);
  });

  it('excludes apps with no engine', () => {
    const { engine: _e, ...noEngine } = BASE_APP;
    const results = harvestBakeableApps([noEngine as typeof BASE_APP], 'eng-us-001', 'PUBLIC');
    expect(results).toHaveLength(0);
  });

  it('excludes apps with no langCode', () => {
    const { langCode: _l, ...noLang } = BASE_APP;
    const results = harvestBakeableApps([noLang as typeof BASE_APP], 'eng-us-001', 'PUBLIC');
    expect(results).toHaveLength(0);
  });

  it('excludes apps with empty zips array', () => {
    const results = harvestBakeableApps(
      [{ ...BASE_APP, zips: [] }],
      'eng-us-001',
      'PUBLIC',
    );
    expect(results).toHaveLength(0);
  });

  it('excludes apps where any zip is missing a packId', () => {
    const results = harvestBakeableApps(
      [{ ...BASE_APP, zips: [{ name: 'core', url: '/c.zip', packId: undefined }] }],
      'eng-us-001',
      'PUBLIC',
    );
    expect(results).toHaveLength(0);
  });

  it('uses CMS source when specified', () => {
    const results = harvestBakeableApps([BASE_APP], 'cms-001', 'CMS');
    expect(results[0].source).toBe('CMS');
    expect(results[0].manifestId).toBe('cms-001');
  });

  it('handles duplicate appIds across different manifests as distinct entries', () => {
    // Same appId harvested from two different manifests (PUBLIC then CMS).
    const publicBatch = harvestBakeableApps([BASE_APP], 'eng-us-001', 'PUBLIC');
    const cmsBatch = harvestBakeableApps(
      [{ ...BASE_APP, title: 'FTM EN (CMS)' }],
      'cms-001',
      'CMS',
    );
    const all = [...publicBatch, ...cmsBatch];
    // Two entries for the same appId — each carries its own source.
    expect(all).toHaveLength(2);
    expect(all[0].source).toBe('PUBLIC');
    expect(all[0].manifestId).toBe('eng-us-001');
    expect(all[1].source).toBe('CMS');
    expect(all[1].manifestId).toBe('cms-001');
    // Both have the same appId — confirmed duplicate.
    expect(all[0].appId).toBe(all[1].appId);
  });
});

// ─── buildPackFetchPlan ────────────────────────────────────────────────────────

describe('buildPackFetchPlan', () => {
  function makeApp(
    appId: number,
    packIds: string[],
    source: 'PUBLIC' | 'CMS',
    manifestId = 'mfst-1',
  ): HarvestedApp {
    return {
      appId,
      title: `App ${appId}`,
      language: 'English - US',
      engine: 'ftm',
      langCode: 'english',
      bookSlug: null,
      manifestId,
      source,
      zips: packIds.map((p, i) => ({
        name: i === 0 ? 'core' : 'lang',
        url: `/p${i}.zip`,
        packId: p,
      })),
    };
  }

  it('dedupes pack IDs within the same source bucket', () => {
    const apps = [makeApp(1, ['core', 'lang-en'], 'PUBLIC'), makeApp(2, ['core', 'lang-en-2'], 'PUBLIC')];
    const plan = buildPackFetchPlan(apps);
    // core once, lang-en once, lang-en-2 once
    expect(plan).toHaveLength(3);
    expect(plan.filter((op) => op.packId === 'core')).toHaveLength(1);
  });

  it('does NOT dedupe equal pack IDs across different source buckets', () => {
    const apps = [
      makeApp(1, ['shared-pack'], 'PUBLIC'),
      makeApp(2, ['shared-pack'], 'CMS'),
    ];
    const plan = buildPackFetchPlan(apps);
    // shared-pack must be downloaded from both PUBLIC and CMS independently
    expect(plan).toHaveLength(2);
    expect(plan.find((op) => op.source === 'PUBLIC' && op.packId === 'shared-pack')).toBeTruthy();
    expect(plan.find((op) => op.source === 'CMS' && op.packId === 'shared-pack')).toBeTruthy();
  });

  it('marks the first zip of each app as isCore=true (name=core)', () => {
    const apps = [makeApp(1, ['core-pack', 'lang-pack'], 'PUBLIC')];
    const plan = buildPackFetchPlan(apps);
    expect(plan.find((op) => op.packId === 'core-pack')?.isCore).toBe(true);
    expect(plan.find((op) => op.packId === 'lang-pack')?.isCore).toBe(false);
  });

  it('handles all-CMS apps correctly', () => {
    const apps = [makeApp(10, ['p1', 'p2'], 'CMS'), makeApp(11, ['p1', 'p3'], 'CMS')];
    const plan = buildPackFetchPlan(apps);
    expect(plan).toHaveLength(3); // p1 (once), p2, p3
    expect(plan.every((op) => op.source === 'CMS')).toBe(true);
  });

  it('handles duplicate appId from PUBLIC + CMS — both sources get their packs fetched', () => {
    // Same appId 1 baked from PUBLIC and CMS (two manifests covering the same game).
    const publicApp = makeApp(1, ['core', 'lang-en'], 'PUBLIC', 'public-manifest');
    const cmsApp = makeApp(1, ['core', 'lang-en'], 'CMS', 'cms-manifest');
    const plan = buildPackFetchPlan([publicApp, cmsApp]);
    // 'core' from PUBLIC + 'core' from CMS = 2 ops; same for 'lang-en'
    expect(plan).toHaveLength(4);
    expect(plan.filter((op) => op.packId === 'core')).toHaveLength(2);
    expect(plan.find((op) => op.packId === 'core' && op.source === 'PUBLIC')).toBeTruthy();
    expect(plan.find((op) => op.packId === 'core' && op.source === 'CMS')).toBeTruthy();
  });

  it('returns an empty plan for an empty app list', () => {
    expect(buildPackFetchPlan([])).toEqual([]);
  });

  it('preserves source on each op, not just the engine', () => {
    const apps = [
      makeApp(1, ['p-pub'], 'PUBLIC', 'm1'),
      makeApp(2, ['p-cms'], 'CMS', 'm2'),
    ];
    const plan = buildPackFetchPlan(apps);
    expect(plan.find((op) => op.packId === 'p-pub')?.source).toBe('PUBLIC');
    expect(plan.find((op) => op.packId === 'p-cms')?.source).toBe('CMS');
  });
});

describe('assertNoBakeOutputCollisions', () => {
  const app = (
    engine: string,
    langCode: string,
    source: 'PUBLIC' | 'CMS',
    manifestId: string,
    core = `${engine}-core`,
    lang = `${engine}-${langCode}`,
  ): HarvestedApp => ({
    appId: manifestId.length + langCode.length,
    title: `${engine} ${langCode}`,
    language: langCode,
    engine,
    langCode,
    bookSlug: null,
    manifestId,
    source,
    zips: [
      { name: 'core', url: '', packId: core },
      { name: 'lang', url: '', packId: lang },
    ],
  });

  it('supports a mixed PUBLIC/CMS configuration when engine output paths are distinct', () => {
    expect(() =>
      assertNoBakeOutputCollisions([
        app('ftm', 'english', 'PUBLIC', 'public-en'),
        app('crwp', 'swahili', 'CMS', 'cms-sw'),
      ]),
    ).not.toThrow();
  });

  it('rejects the same engine from PUBLIC and CMS before either source can overwrite the other', () => {
    expect(() =>
      assertNoBakeOutputCollisions([
        app('ftm', 'english', 'PUBLIC', 'public-en'),
        app('ftm', 'swahili', 'CMS', 'cms-sw'),
      ]),
    ).toThrow(/both PUBLIC and CMS/);
  });

  it('allows multiple same-source languages that share one core pack', () => {
    expect(() =>
      assertNoBakeOutputCollisions([
        app('ftm', 'english', 'PUBLIC', 'public-en', 'shared-core'),
        app('ftm', 'swahili', 'PUBLIC', 'public-sw', 'shared-core'),
      ]),
    ).not.toThrow();
  });
});
