import type { ManifestListingEntry } from '../manifest';
import {
  alternateManifestChoices,
  areRequiredManifestAppsAvailable,
  alternateSelection,
  combineManifestSlotApps,
  createLatestManifestPersistenceWriter,
  fallbackForUnavailableSelection,
  manifestAppsToRelease,
  matchingManifestSlotKind,
  runAtomicSlotReplacement,
  slotReplacementConfirmation,
  sharesRetainedLanguageFiles,
  parseManifestSlotsSnapshot,
  releaseMissingPreloads,
  manifestAppsToReleaseByProvenance,
  manifestAppStorageIdentity,
  manifestSlotKindsForRefresh,
  migrateLegacyManifestDelivery,
  sameManifestSlotSelection,
  shouldRefreshManifestSelection,
  shouldRestoreInterruptedReplacement,
  presentSlotReplacementConfirmation,
  slotHasCachedApps,
  stampSlotApps,
  fallbackLanguageSelection,
  migrateSlotSelection,
} from '../manifestSlots';

const manifests: ManifestListingEntry[] = [
  {
    id: 'lang-en',
    type: 'language',
    name: 'English - US',
    langCode: 'english',
    displayName: 'English - US',
    displayNameNative: 'English',
    devOnly: false,
    hasDevelopmentContent: false,
    entryCount: 2,
    updatedAt: '',
  },
  {
    id: 'lang-es',
    type: 'language',
    name: 'Spanish - Mexico',
    langCode: 'spanish',
    displayName: 'Spanish - Mexico',
    displayNameNative: 'Español',
    devOnly: false,
    hasDevelopmentContent: false,
    entryCount: 2,
    updatedAt: '',
  },
  {
    id: 'pilot-a',
    type: 'other',
    name: 'Pilot A',
    langCode: '',
    displayName: '',
    displayNameNative: '',
    devOnly: false,
    hasDevelopmentContent: true,
    entryCount: 1,
    updatedAt: '',
  },
];

test('legacy saved language strings migrate to stable language manifest ids', () => {
  expect(migrateSlotSelection('English - US', manifests)).toEqual({
    manifestId: 'lang-en',
    type: 'language',
    displayName: 'English - US',
    langCode: 'english',
    language: 'English - US',
    delivery: 'remote',
    source: 'PUBLIC',
  });
  expect(migrateSlotSelection('english', manifests)?.manifestId).toBe('lang-en');
});

test('current persisted alternate retains identity and its language fallback', () => {
  const stored = JSON.stringify(alternateSelection(manifests[2], 'Spanish - Mexico'));
  expect(migrateSlotSelection(stored, manifests)).toEqual({
    manifestId: 'pilot-a',
    type: 'other',
    displayName: 'Pilot A',
    langCode: '',
    language: 'Spanish - Mexico',
    delivery: 'remote',
    source: 'PUBLIC',
  });
});

test('missing alternate recovers through its saved language instead of stranding the slot', () => {
  const stale = JSON.stringify({
    manifestId: 'deleted-pilot',
    type: 'other',
    displayName: 'Deleted Pilot',
    langCode: '',
    language: 'Spanish - Mexico',
  });
  expect(migrateSlotSelection(stale, manifests)?.manifestId).toBe('lang-es');
});

test('listed alternate with an unavailable document falls back to its remembered language', () => {
  const selected = alternateSelection(manifests[2], 'Spanish - Mexico');
  expect(fallbackForUnavailableSelection(selected, manifests)?.manifestId).toBe('lang-es');
});

test('cross-bucket slot keeps its persisted identity instead of relabeling', () => {
  // A CMS slot loaded while the active bucket is PUBLIC must not be matched
  // against the PUBLIC listing (ids collide across buckets) nor fall back to
  // the PUBLIC same-language entry — its source is part of its identity.
  const stored = JSON.stringify({
    manifestId: 'cms-en-63b08dc1',
    type: 'language',
    displayName: 'English - US',
    langCode: 'en',
    language: 'English - US',
    delivery: 'remote',
    source: 'CMS',
  });
  expect(migrateSlotSelection(stored, manifests, 'PUBLIC')).toEqual({
    manifestId: 'cms-en-63b08dc1',
    type: 'language',
    displayName: 'English - US',
    langCode: 'en',
    language: 'English - US',
    delivery: 'remote',
    source: 'CMS',
  });
});

test('same-bucket slot still validates against the active listing', () => {
  const stored = JSON.stringify({
    manifestId: 'gone-id',
    type: 'language',
    displayName: 'English - US',
    langCode: 'en',
    language: 'English - US',
    delivery: 'remote',
    source: 'PUBLIC',
  });
  expect(migrateSlotSelection(stored, manifests, 'PUBLIC')?.manifestId).toBe(
    'lang-en',
  );
});

test('malformed, empty, and explicit null selections are safely ignored', () => {
  expect(migrateSlotSelection('', manifests)).toBeNull();
  expect(migrateSlotSelection('null', manifests)).toBeNull();
  expect(migrateSlotSelection('{broken', manifests)).toBeNull();
});

test('language fallback remains usable when a listing is unavailable offline', () => {
  expect(fallbackLanguageSelection('English - US', [], 'english')).toEqual({
    manifestId: '',
    type: 'language',
    displayName: 'English - US',
    langCode: 'english',
    language: 'English - US',
    delivery: 'remote',
    source: 'PUBLIC',
  });
});

test('alternate choices are hidden until the developer reveal is enabled', () => {
  expect(alternateManifestChoices(false, manifests)).toEqual([]);
  expect(alternateManifestChoices(true, manifests).map((entry) => entry.id)).toEqual([
    'pilot-a',
  ]);
});

test('cache checks use exact slot membership even when alternate label differs from app language', () => {
  const alternateApps = [
    {
      appId: 44,
      language: 'Spanish - Mexico',
    },
  ];
  expect(slotHasCachedApps(alternateApps, new Set([44]))).toBe(true);
  expect(slotHasCachedApps(alternateApps, new Set([99]))).toBe(false);
});

test('an alternate manifest contributes only its exact selected membership', () => {
  const normalApps = [
    { appId: 1, title: 'Normal app', language: 'English - US' },
    { appId: 2, title: 'Normal-only app', language: 'English - US' },
  ];
  const pilotApps = [
    { appId: 1, title: 'Pilot override', language: 'English - US' },
    { appId: 3, title: 'Pilot Spanish app', language: 'Spanish - Mexico' },
  ];
  const scopedApps = combineManifestSlotApps(pilotApps as any);

  expect(scopedApps).toEqual([
    { appId: 1, title: 'Pilot override', language: 'English - US' },
    { appId: 3, title: 'Pilot Spanish app', language: 'Spanish - Mexico' },
  ]);
  expect(scopedApps.some((app) => app.appId === normalApps[1].appId)).toBe(false);
  expect([...new Set(scopedApps.map((app) => app.language))]).toEqual([
    'English - US',
    'Spanish - Mexico',
  ]);
});

test('cache scope preserves normal primary and secondary app counts', () => {
  const primary = [
    { appId: 1, title: 'Primary one', language: 'English - US' },
    { appId: 2, title: 'Primary two', language: 'English - US' },
  ];
  const secondary = [
    { appId: 3, title: 'Secondary one', language: 'Spanish - Mexico' },
  ];

  expect(combineManifestSlotApps(primary as any, secondary as any)).toHaveLength(3);
});

test('foreground-refreshed slot apps retain manifest and bucket provenance', () => {
  const selection = alternateSelection(manifests[2], 'English - US');
  const [app] = stampSlotApps(
    [
      {
        appId: 44,
        title: 'Pilot app',
        language: 'English - US',
        appUrl: '',
        appIconUrl: '',
        languageInEnglishName: 'English',
      },
    ],
    selection,
    'CMS',
  );
  expect(app.manifestId).toBe('pilot-a');
  expect(app.contentSource).toBe('CMS');
});

test('a one-entry pilot does not retain unrelated language-catalogue tiles', () => {
  const production = [
    { appId: 1, title: 'Production', language: 'English - US' },
    { appId: 2, title: 'Production-only', language: 'English - US' },
  ];
  const pilot = [{ appId: 3, title: 'Wordsmash pilot', language: 'English - US' }];
  expect(combineManifestSlotApps(pilot as any)).toEqual(pilot);
  expect(manifestAppsToRelease(production as any, pilot as any)).toEqual([1, 2]);
});

test('a valid explicitly empty alternate remains empty', () => {
  const production = [
    { appId: 1, title: 'Production', language: 'English - US' },
  ];
  expect(combineManifestSlotApps([])).toEqual([]);
  expect(manifestAppsToRelease(production as any, [])).toEqual([1]);
});

test('cache replacement preserves apps still owned by either selected slot', () => {
  const previous = [{ appId: 1 }, { appId: 2 }, { appId: 2 }];
  const retained = [{ appId: 2 }, { appId: 3 }];
  expect(manifestAppsToRelease(previous, retained)).toEqual([1]);
});

test('replacement cleanup preserves language files shared by another app', () => {
  const obsolete = { engine: 'crwp', langCode: 'english' };
  expect(
    sharesRetainedLanguageFiles(obsolete, [
      { engine: 'crwp', langCode: 'english' },
      { engine: 'ftm', langCode: 'spanish' },
    ]),
  ).toBe(true);
  expect(
    sharesRetainedLanguageFiles(obsolete, [
      { engine: 'crwp', langCode: 'spanish' },
    ]),
  ).toBe(false);
});

test('manifest slot persistence upgrades v3 and accepts complete v4 snapshots', () => {
  const legacyPrimary = {
    manifestId: 'english',
    type: 'language' as const,
    displayName: 'English',
    langCode: 'english',
    language: 'English',
  };
  const primary = {
    ...legacyPrimary,
    delivery: 'remote' as const,
    source: 'PUBLIC' as const,
  };
  expect(
    parseManifestSlotsSnapshot(
      JSON.stringify({
        version: 3,
        primary: legacyPrimary,
        secondary: null,
        childSlot: 'primary',
      }),
    ),
  ).toEqual({
    version: 5,
    primary,
    secondary: null,
    tertiary: null,
    childSlot: 'primary',
  });
  expect(
    parseManifestSlotsSnapshot(
      JSON.stringify({
        version: 4,
        primary,
        childSlot: 'secondary',
      }),
    ),
  ).toEqual({
    version: 5,
    primary,
    secondary: null,
    tertiary: null,
    childSlot: 'secondary',
  });
  expect(parseManifestSlotsSnapshot('{"version":3,"primary":')).toBeNull();
  expect(parseManifestSlotsSnapshot(JSON.stringify({ version: 2, primary }))).toBeNull();
});

test('legacy snapshot migration can pin an installed APK manifest', () => {
  const raw = JSON.stringify({
    version: 3,
    primary: {
      manifestId: 'lang-en',
      type: 'language',
      displayName: 'English - US',
      langCode: 'english',
      language: 'English - US',
    },
    secondary: null,
    childSlot: 'primary',
  });
  const parsed = parseManifestSlotsSnapshot(raw, (selection) => ({
    ...selection,
    delivery: selection.manifestId === 'lang-en' ? 'preloaded' : 'remote',
    source: 'PUBLIC',
  }));
  expect(parsed?.primary.delivery).toBe('preloaded');
  expect(parsed?.primary.source).toBe('PUBLIC');
  expect(parsed?.version).toBe(5);
});

test('delivery intent distinguishes a preloaded snapshot from its live manifest', () => {
  const preloaded = {
    manifestId: 'lang-en',
    type: 'language' as const,
    displayName: 'English',
    langCode: 'english',
    language: 'English - US',
    delivery: 'preloaded' as const,
    source: 'PUBLIC' as const,
  };
  const remote = { ...preloaded, delivery: 'remote' as const };
  expect(sameManifestSlotSelection(preloaded, remote)).toBe(false);
  expect(shouldRefreshManifestSelection(preloaded)).toBe(false);
  expect(shouldRefreshManifestSelection(remote)).toBe(true);
});

test('ambiguous legacy ids remain live instead of choosing the wrong baked source', () => {
  const legacy = {
    manifestId: 'shared-id',
    type: 'language' as const,
    displayName: 'English',
    langCode: 'english',
    language: 'English - US',
  };
  expect(
    migrateLegacyManifestDelivery(legacy, 'CMS', ['PUBLIC', 'CMS']),
  ).toEqual({
    ...legacy,
    delivery: 'remote',
    source: 'CMS',
  });
  expect(
    migrateLegacyManifestDelivery(legacy, 'CMS', ['PUBLIC']),
  ).toEqual({
    ...legacy,
    delivery: 'preloaded',
    source: 'PUBLIC',
  });
});

test('a secondary language switch never schedules primary manifest refresh', () => {
  const remotePrimary = {
    manifestId: 'primary-live',
    type: 'language' as const,
    displayName: 'English',
    langCode: 'english',
    language: 'English - US',
    delivery: 'remote' as const,
    source: 'PUBLIC' as const,
  };
  const remoteSecondary = {
    ...remotePrimary,
    manifestId: 'secondary-live',
    displayName: 'Spanish',
    langCode: 'spanish',
    language: 'Spanish - Mexico',
  };
  expect(
    manifestSlotKindsForRefresh(
      { primary: remotePrimary, secondary: remoteSecondary },
      'PUBLIC',
      'secondary',
    ),
  ).toEqual(['secondary']);
  expect(
    manifestSlotKindsForRefresh(
      {
        primary: { ...remotePrimary, delivery: 'preloaded' },
        secondary: remoteSecondary,
      },
      'PUBLIC',
    ),
  ).toEqual(['secondary']);
});

test('v4 persistence retains same-id preloaded primary and live secondary', () => {
  const primary = {
    manifestId: 'shared-id',
    type: 'language' as const,
    displayName: 'English',
    langCode: 'english',
    language: 'English - US',
    delivery: 'preloaded' as const,
    source: 'PUBLIC' as const,
  };
  const secondary = {
    ...primary,
    delivery: 'remote' as const,
  };
  expect(
    parseManifestSlotsSnapshot(
      JSON.stringify({
        version: 4,
        primary,
        secondary,
        childSlot: 'secondary',
      }),
    ),
  ).toEqual({
    version: 5,
    primary,
    secondary,
    tertiary: null,
    childSlot: 'secondary',
  });
  expect(sameManifestSlotSelection(primary, secondary)).toBe(false);
});

test('v4 persistence retains same manifest id in PUBLIC and CMS as distinct slots', () => {
  const primary = {
    manifestId: 'shared-id',
    type: 'other' as const,
    displayName: 'Tinsley Testing',
    langCode: 'qa-collision-en',
    language: 'Tinsley Testing',
    delivery: 'remote' as const,
    source: 'PUBLIC' as const,
  };
  const secondary = { ...primary, source: 'CMS' as const };
  const snapshot = parseManifestSlotsSnapshot(
    JSON.stringify({
      version: 4,
      primary,
      secondary,
      childSlot: 'secondary',
    }),
  );

  expect(snapshot?.primary).toEqual(primary);
  expect(snapshot?.secondary).toEqual(secondary);
  expect(sameManifestSlotSelection(primary, secondary)).toBe(false);
});

test('replacement cleanup distinguishes duplicate app IDs from different sources', () => {
  const publicApp = {
    appId: 7,
    manifestId: 'english-public',
    contentSource: 'PUBLIC' as const,
    engine: 'old-engine',
    langCode: 'english',
    bookSlug: 'starter',
    zips: [{ name: 'book', url: '', packId: 'public-pack' }],
  };
  const cmsApp = {
    ...publicApp,
    manifestId: 'english-pilot',
    contentSource: 'CMS' as const,
    engine: 'new-engine',
    zips: [{ name: 'book', url: '', packId: 'cms-pack' }],
  };
  expect(manifestAppsToReleaseByProvenance([publicApp], [cmsApp])).toEqual([
    publicApp,
  ]);
  expect(manifestAppStorageIdentity(publicApp)).not.toBe(
    manifestAppStorageIdentity(cmsApp),
  );
});

test('same manifest and app ids retain source-specific icon metadata and storage identity', () => {
  const publicApp = {
    appId: 187,
    manifestId: 'shared-id',
    contentSource: 'PUBLIC' as const,
    appIconUrl: 'https://public.example/static/icons/187.png',
  };
  const cmsApp = {
    ...publicApp,
    contentSource: 'CMS' as const,
    appIconUrl: 'https://cms.example/static/icons/187.png',
  };

  expect(manifestAppStorageIdentity(publicApp)).not.toBe(
    manifestAppStorageIdentity(cmsApp),
  );
  expect(publicApp.appIconUrl).not.toBe(cmsApp.appIconUrl);
  expect(manifestAppsToReleaseByProvenance([publicApp], [cmsApp])).toEqual([
    publicApp,
  ]);
});

test('same engine/language remains physically isolated across provenance', () => {
  const oldApp = {
    appId: 7,
    manifestId: 'old',
    contentSource: 'PUBLIC' as const,
    engine: 'crwp',
    langCode: 'english',
    bookSlug: 'starter',
    zips: [{ name: 'book', url: '', packId: 'old-pack' }],
  };
  const replacement = {
    ...oldApp,
    manifestId: 'new',
    contentSource: 'CMS' as const,
    zips: [{ name: 'book', url: '', packId: 'new-pack' }],
  };
  expect(manifestAppsToReleaseByProvenance([oldApp], [replacement])).toEqual([
    oldApp,
  ]);
  expect(manifestAppStorageIdentity(oldApp)).not.toBe(
    manifestAppStorageIdentity(replacement),
  );
});

test('interrupted replacement recovery follows the durable slot snapshot', () => {
  const oldSelection = {
    manifestId: 'old',
    type: 'language' as const,
    displayName: 'Old',
    langCode: 'old',
    language: 'Old',
    delivery: 'remote' as const,
    source: 'PUBLIC' as const,
  };
  const nextSelection = {
    ...oldSelection,
    manifestId: 'next',
    displayName: 'Next',
    langCode: 'next',
    language: 'Next',
  };
  const snapshot = {
    version: 5 as const,
    primary: oldSelection,
    secondary: null,
    tertiary: null,
    childSlot: 'primary' as const,
  };
  expect(
    shouldRestoreInterruptedReplacement(
      {
        version: 1,
        state: 'acquiring',
        kind: 'primary',
        nextSelection,
      },
      snapshot,
    ),
  ).toBe(true);
  expect(
    shouldRestoreInterruptedReplacement(
      {
        version: 1,
        state: 'ready',
        kind: 'primary',
        nextSelection,
      },
      snapshot,
    ),
  ).toBe(true);
  expect(
    shouldRestoreInterruptedReplacement(
      {
        version: 1,
        state: 'ready',
        kind: 'primary',
        nextSelection,
      },
      { ...snapshot, primary: nextSelection },
    ),
  ).toBe(false);
});

test('cancelling the replacement confirmation does not start replacement', () => {
  let replacementStarted = false;
  let pending = true;
  presentSlotReplacementConfirmation({
    kind: 'secondary',
    fromLabel: 'English',
    toLabel: 'Spanish',
    onConfirm: () => {
      replacementStarted = true;
    },
    onCancel: () => {
      pending = false;
    },
    present: (_copy, actions) => actions.cancel(),
  });
  expect(replacementStarted).toBe(false);
  expect(pending).toBe(false);
});

test('confirming the replacement starts exactly one replacement', () => {
  let replacements = 0;
  presentSlotReplacementConfirmation({
    kind: 'primary',
    fromLabel: 'English',
    toLabel: 'Spanish',
    onConfirm: () => {
      replacements++;
    },
    onCancel: () => {},
    present: (_copy, actions) => actions.confirm(),
  });
  expect(replacements).toBe(1);
});

test('replacement cleanup waits for every cacheable selected app', () => {
  const replacement = [
    { appId: 1, cacheable: true },
    { appId: 2, cacheable: false },
  ];
  expect(areRequiredManifestAppsAvailable(replacement, new Set())).toBe(false);
  expect(areRequiredManifestAppsAvailable(replacement, new Set([1]))).toBe(true);
  expect(areRequiredManifestAppsAvailable([], new Set())).toBe(true);
});

test('duplicate alternate display names resolve through stable active-slot identity', () => {
  const primary = {
    manifestId: 'pilot-primary',
    type: 'other' as const,
    displayName: 'Shared pilot name',
    langCode: '',
    language: 'English - US',
    delivery: 'remote' as const,
    source: 'PUBLIC' as const,
  };
  const secondary = {
    ...primary,
    manifestId: 'pilot-secondary',
    language: 'Spanish - Mexico',
  };
  expect(
    matchingManifestSlotKind('Shared pilot name', primary, secondary, 'secondary'),
  ).toBe('secondary');
  expect(
    matchingManifestSlotKind('Shared pilot name', primary, secondary, 'primary'),
  ).toBe('primary');
});

test('a stale storage completion is repaired with the newest manifest selection', async () => {
  let releaseOldWrite!: () => void;
  const oldWriteBlocked = new Promise<void>((resolve) => {
    releaseOldWrite = resolve;
  });
  let firstWrite = true;
  let stored = 'language';
  let current = { generation: 1, value: 'pilot-a' };
  const persist = createLatestManifestPersistenceWriter<string>({
    current: () => current,
    write: async (snapshot) => {
      if (firstWrite) {
        firstWrite = false;
        await oldWriteBlocked;
      }
      stored = snapshot.value;
    },
  });

  const old = persist({ generation: 1, value: 'pilot-a' });
  await Promise.resolve();
  current = { generation: 2, value: 'pilot-b' };
  releaseOldWrite();
  await old;

  expect(stored).toBe('pilot-b');
});

test('replacement confirmation says what will be removed, without naming a language', () => {
  const copy = slotReplacementConfirmation(
    'primary',
    'English - US',
    'Spanish - Mexico',
  );
  expect(copy.title).toBe('Change language?');
  expect(copy.message).toBe('Games and books in the old language will be removed from this phone.');
  expect(copy.message).not.toContain('English');
  expect(copy.message).not.toContain('Spanish');
  expect(copy.confirmLabel).toBe('Change');
  expect(copy.destructive).toBe(false);
});

test('secondary removal confirmation is explicit and destructive', () => {
  const copy = slotReplacementConfirmation('secondary', 'Kiswahili', null);
  expect(copy.title).toBe('Remove second language?');
  expect(copy.message).toBe('Its games and books will be removed from this phone.');
  expect(copy.confirmLabel).toBe('Remove');
  expect(copy.destructive).toBe(true);
});

test('atomic replacement commits only after acquisition and verification', async () => {
  const calls: string[] = [];
  await runAtomicSlotReplacement({
    prepare: async () => {
      calls.push('prepare');
      return { manifestId: 'lang-es' };
    },
    acquire: async () => {
      calls.push('acquire');
    },
    verify: async () => {
      calls.push('verify');
      return true;
    },
    commit: async () => {
      calls.push('commit');
    },
    cleanup: async () => {
      calls.push('cleanup');
    },
  });
  expect(calls).toEqual(['prepare', 'acquire', 'verify', 'commit', 'cleanup']);
});

test('failed acquisition leaves the previous selection and cleanup untouched', async () => {
  const commit = jest.fn();
  const cleanup = jest.fn();
  await expect(
    runAtomicSlotReplacement({
      prepare: async () => ({ manifestId: 'lang-es' }),
      acquire: async () => {
        throw new Error('network interrupted');
      },
      verify: async () => true,
      commit,
      cleanup,
    }),
  ).rejects.toThrow('network interrupted');
  expect(commit).not.toHaveBeenCalled();
  expect(cleanup).not.toHaveBeenCalled();
});

test('failed verification remains retryable without committing or deleting', async () => {
  const commit = jest.fn();
  const cleanup = jest.fn();
  await expect(
    runAtomicSlotReplacement({
      prepare: async () => ({ manifestId: 'pilot-a' }),
      acquire: async () => {},
      verify: async () => false,
      commit,
      cleanup,
    }),
  ).rejects.toThrow('could not be verified');
  expect(commit).not.toHaveBeenCalled();
  expect(cleanup).not.toHaveBeenCalled();
});
// Issue #60: an update to a build without the language that was in the APK.
describe('releaseMissingPreloads', () => {
  const sel = (id: string, delivery: 'preloaded' | 'remote') => ({
    manifestId: id,
    type: 'language' as const,
    displayName: id,
    langCode: id,
    language: id,
    delivery,
    source: 'PUBLIC' as const,
  });
  const snapshot = {
    version: 5 as const,
    primary: sel('en', 'preloaded'),
    secondary: sel('zu', 'preloaded'),
    tertiary: sel('ta', 'remote'),
    childSlot: 'secondary' as const,
  };

  test('turns only the languages missing from the APK into live ones', () => {
    expect(releaseMissingPreloads(snapshot, (s) => s.manifestId === 'zu')).toEqual({
      ...snapshot,
      primary: sel('en', 'remote'),
    });
  });

  test('returns the same snapshot while the APK holds every preload', () => {
    expect(releaseMissingPreloads(snapshot, () => true)).toBe(snapshot);
  });

  test('leaves live and empty slots alone', () => {
    const live = { ...snapshot, primary: sel('en', 'remote'), secondary: null };
    expect(releaseMissingPreloads(live, () => false)).toBe(live);
  });
});

// Issue #52: a third language slot. Version 5 snapshots carry it; version 4
// snapshots (two slots) still parse, with no third language.
describe('third language slot (snapshot v5)', () => {
  const sel = (id: string) => ({
    manifestId: id,
    type: 'language' as const,
    displayName: id,
    langCode: id,
    language: id,
    delivery: 'remote' as const,
    source: 'PUBLIC' as const,
  });

  test('a v5 snapshot keeps the third language and a third-language child slot', () => {
    const raw = JSON.stringify({
      version: 5,
      primary: sel('zu'),
      secondary: sel('en'),
      tertiary: sel('xh'),
      childSlot: 'tertiary',
    });
    expect(parseManifestSlotsSnapshot(raw)).toEqual({
      version: 5,
      primary: sel('zu'),
      secondary: sel('en'),
      tertiary: sel('xh'),
      childSlot: 'tertiary',
    });
  });

  test('a third-language child slot with no third language falls back to primary', () => {
    const raw = JSON.stringify({
      version: 5,
      primary: sel('zu'),
      secondary: null,
      tertiary: null,
      childSlot: 'tertiary',
    });
    expect(parseManifestSlotsSnapshot(raw)?.childSlot).toBe('primary');
  });

  test('a v4 snapshot cannot name the third slot', () => {
    const raw = JSON.stringify({
      version: 4,
      primary: sel('zu'),
      secondary: null,
      childSlot: 'tertiary',
    });
    expect(parseManifestSlotsSnapshot(raw)).toBeNull();
  });

  test('a malformed third language rejects the snapshot', () => {
    const raw = JSON.stringify({
      version: 5,
      primary: sel('zu'),
      secondary: null,
      tertiary: { manifestId: 'x' },
      childSlot: 'primary',
    });
    expect(parseManifestSlotsSnapshot(raw)).toBeNull();
  });

  test('the third slot is refreshed like the others and matched by name', () => {
    expect(
      manifestSlotKindsForRefresh(
        { primary: sel('zu'), secondary: null, tertiary: sel('xh') },
        'PUBLIC',
      ),
    ).toEqual(['primary', 'tertiary']);
    expect(
      matchingManifestSlotKind('xh', sel('zu'), sel('en'), 'primary', sel('xh')),
    ).toBe('tertiary');
  });

  test('an interrupted third-slot replacement keeps new bytes only once committed', () => {
    const snapshot = {
      version: 5 as const,
      primary: sel('zu'),
      secondary: null,
      tertiary: sel('xh'),
      childSlot: 'primary' as const,
    };
    expect(
      shouldRestoreInterruptedReplacement(
        { version: 1, state: 'ready', kind: 'tertiary', nextSelection: sel('xh') },
        snapshot,
      ),
    ).toBe(false);
    expect(
      shouldRestoreInterruptedReplacement(
        { version: 1, state: 'ready', kind: 'tertiary', nextSelection: sel('st') },
        snapshot,
      ),
    ).toBe(true);
  });
});
