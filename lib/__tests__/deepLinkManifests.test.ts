// Issue #52: a deep link carrying 1–3 language manifest IDs installs those
// languages on first open, without the language screen (DEVSPEC §5.4).
import type { ManifestListingEntry } from '../manifest';
import type { PreloadedManifestChoice } from '../manifestPicker';
import type { ManifestSlotSelection } from '../manifestSlots';
import {
  MAX_DEEP_LINK_MANIFESTS,
  decideDeepLinkManifests,
  decideLinkOnSetUpPhone,
  onboardingManifestIds,
  parseDeepLinkManifestIds,
  planDeepLinkManifestSlots,
} from '../deepLinkManifests';

const entry = (id: string, displayName: string, type: 'language' | 'other' = 'language'): ManifestListingEntry => ({
  id,
  type,
  name: displayName,
  langCode: displayName.toLowerCase(),
  displayName,
  displayNameNative: displayName,
  devOnly: false,
  hasDevelopmentContent: false,
  entryCount: 3,
  updatedAt: '2026-12-01',
});

const LISTING = [
  entry('m-zu', 'Zulu'),
  entry('m-en', 'English'),
  entry('m-xh', 'isiXhosa'),
  entry('m-af', 'Afrikaans'),
  entry('m-pilot', 'Pilot', 'other'),
];

describe('parseDeepLinkManifestIds', () => {
  test('reads one, two and three comma-separated IDs in order', () => {
    expect(parseDeepLinkManifestIds({ manifests: 'm-zu' })).toEqual(['m-zu']);
    expect(parseDeepLinkManifestIds({ manifests: 'm-zu,m-en' })).toEqual(['m-zu', 'm-en']);
    expect(parseDeepLinkManifestIds({ manifests: 'm-zu, m-en ,m-xh' })).toEqual([
      'm-zu',
      'm-en',
      'm-xh',
    ]);
  });

  test('keeps at most three, drops empty and repeated IDs', () => {
    expect(MAX_DEEP_LINK_MANIFESTS).toBe(3);
    expect(parseDeepLinkManifestIds({ manifests: 'a,,b,a,c,d' })).toEqual(['a', 'b', 'c']);
  });

  test('a repeated parameter is read like a list', () => {
    expect(parseDeepLinkManifestIds({ manifests: ['m-zu', 'm-en'] })).toEqual(['m-zu', 'm-en']);
  });

  test('no parameter, or only ?lang=, gives no IDs', () => {
    expect(parseDeepLinkManifestIds({ lang: 'English' })).toEqual([]);
    expect(parseDeepLinkManifestIds(null)).toEqual([]);
  });
});

describe('planDeepLinkManifestSlots', () => {
  const plan = (ids: string[], preloaded?: PreloadedManifestChoice[]) =>
    planDeepLinkManifestSlots({ ids, listing: LISTING, source: 'PUBLIC', preloaded });

  test('1 ID fills the primary slot', () => {
    const p = plan(['m-zu']);
    expect(p.map((s) => [s.kind, s.selection.manifestId])).toEqual([['primary', 'm-zu']]);
    expect(p[0].selection).toMatchObject({
      type: 'language',
      displayName: 'Zulu',
      delivery: 'remote',
      source: 'PUBLIC',
    });
  });

  test('2 IDs fill primary then secondary', () => {
    expect(plan(['m-zu', 'm-en']).map((s) => [s.kind, s.selection.manifestId])).toEqual([
      ['primary', 'm-zu'],
      ['secondary', 'm-en'],
    ]);
  });

  test('3 IDs fill primary, secondary and tertiary', () => {
    expect(plan(['m-zu', 'm-en', 'm-xh']).map((s) => [s.kind, s.selection.manifestId])).toEqual([
      ['primary', 'm-zu'],
      ['secondary', 'm-en'],
      ['tertiary', 'm-xh'],
    ]);
  });

  test('an unknown ID is skipped and the later ones move up', () => {
    expect(plan(['m-nope', 'm-en', 'm-xh']).map((s) => [s.kind, s.selection.manifestId])).toEqual([
      ['primary', 'm-en'],
      ['secondary', 'm-xh'],
    ]);
  });

  test('a non-language manifest ID counts as unknown', () => {
    expect(plan(['m-pilot'])).toEqual([]);
  });

  test('all IDs unknown gives an empty plan', () => {
    expect(plan(['x', 'y', 'z'])).toEqual([]);
  });

  test('a manifest baked into the APK from the same bucket uses the baked copy', () => {
    const baked: PreloadedManifestChoice = {
      selection: {
        manifestId: 'm-zu',
        type: 'language',
        displayName: 'Zulu',
        langCode: 'zulu',
        language: 'Zulu',
        delivery: 'preloaded',
        source: 'PUBLIC',
      },
      source: 'PUBLIC',
      roles: [],
    };
    expect(plan(['m-zu'], [baked])[0].selection.delivery).toBe('preloaded');
    expect(
      planDeepLinkManifestSlots({
        ids: ['m-zu'],
        listing: LISTING,
        source: 'CMS',
        preloaded: [baked],
      })[0].selection.delivery,
    ).toBe('remote');
  });
});

describe('decideDeepLinkManifests', () => {
  const base = {
    listingStatus: 'ready' as const,
    listingSource: 'PUBLIC' as const,
    activeSource: 'PUBLIC' as const,
    listing: LISTING,
  };

  test('no IDs: onboarding runs as usual', () => {
    expect(decideDeepLinkManifests({ ...base, ids: [] })).toEqual({ action: 'none' });
  });

  test('waits until the active bucket listing is ready', () => {
    expect(decideDeepLinkManifests({ ...base, ids: ['m-zu'], listingStatus: 'loading' })).toEqual({
      action: 'wait',
    });
    expect(decideDeepLinkManifests({ ...base, ids: ['m-zu'], listingStatus: 'error' })).toEqual({
      action: 'wait',
    });
    expect(decideDeepLinkManifests({ ...base, ids: ['m-zu'], listingSource: 'CMS' })).toEqual({
      action: 'wait',
    });
  });

  test('installs the known IDs', () => {
    const d = decideDeepLinkManifests({ ...base, ids: ['m-zu', 'm-en', 'm-xh'] });
    expect(d.action).toBe('install');
    if (d.action === 'install') expect(d.plan).toHaveLength(3);
  });

  test('all IDs unknown falls back to the short list', () => {
    expect(decideDeepLinkManifests({ ...base, ids: ['x', 'y'] })).toEqual({ action: 'fallback' });
  });
});

describe('onboardingManifestIds (issue #89)', () => {
  const base = {
    urlIds: [] as string[],
    urlLanguage: null,
    referrerParams: { manifests: 'm-zu,m-en,m-xh', utm_source: 'litcoach' } as Record<string, string>,
    bakedPrimary: false,
    parentHasChosen: false,
  };

  test('after a Play Store install the referrer names one to three languages', () => {
    expect(onboardingManifestIds(base)).toEqual(['m-zu', 'm-en', 'm-xh']);
    expect(onboardingManifestIds({ ...base, referrerParams: { manifests: 'm-zu' } })).toEqual(['m-zu']);
    expect(onboardingManifestIds({ ...base, referrerParams: { manifests: 'a,b,c,d' } })).toHaveLength(3);
  });

  test('the link that opened the app wins over the referrer', () => {
    expect(onboardingManifestIds({ ...base, urlIds: ['m-af'] })).toEqual(['m-af']);
    expect(onboardingManifestIds({ ...base, urlLanguage: 'English' })).toEqual([]);
  });

  test('the referrer is not used over a baked language or the parent own choice', () => {
    expect(onboardingManifestIds({ ...base, bakedPrimary: true })).toEqual([]);
    expect(onboardingManifestIds({ ...base, parentHasChosen: true })).toEqual([]);
  });

  test('an install with no referrer, or one with no languages, names none', () => {
    expect(onboardingManifestIds({ ...base, referrerParams: null })).toEqual([]);
    expect(onboardingManifestIds({ ...base, referrerParams: { utm_source: 'google-play' } })).toEqual([]);
  });
});

describe('decideLinkOnSetUpPhone (issue #89)', () => {
  const slot = (manifestId: string): ManifestSlotSelection => ({
    manifestId,
    type: 'language',
    displayName: manifestId,
    langCode: manifestId,
    language: manifestId,
    delivery: 'remote',
    source: 'PUBLIC',
  });
  const decide = (
    phone: string[],
    ids: string[],
    over: Partial<Parameters<typeof decideLinkOnSetUpPhone>[0]> = {},
  ) =>
    decideLinkOnSetUpPhone({
      ids,
      slots: {
        primary: phone[0] ? slot(phone[0]) : null,
        secondary: phone[1] ? slot(phone[1]) : null,
        tertiary: phone[2] ? slot(phone[2]) : null,
      },
      serverFreeMode: false,
      listingStatus: 'ready',
      listingSource: 'PUBLIC',
      activeSource: 'PUBLIC',
      listing: LISTING,
      ...over,
    });
  const summary = (decision: ReturnType<typeof decide>) => {
    if (decision.action !== 'add') return decision.action;
    return {
      changes: decision.plan.changes.map((c) => `${c.kind}:${c.selection?.manifestId ?? '-'}`),
      removed: decision.plan.removed.map((s) => s.manifestId),
    };
  };

  test('missing languages go into the free slots; nothing is removed', () => {
    expect(summary(decide(['m-en'], ['m-zu', 'm-xh']))).toEqual({
      changes: ['secondary:m-zu', 'tertiary:m-xh'],
      removed: [],
    });
    expect(summary(decide(['m-en', 'm-zu'], ['m-zu', 'm-xh']))).toEqual({
      changes: ['tertiary:m-xh'],
      removed: [],
    });
  });

  test('with no free slot, the last language the link does not name is removed', () => {
    expect(summary(decide(['m-en', 'm-zu', 'm-xh'], ['m-af']))).toEqual({
      changes: ['tertiary:m-af'],
      removed: ['m-xh'],
    });
    expect(summary(decide(['m-en', 'm-zu', 'm-xh'], ['m-xh', 'm-af']))).toEqual({
      changes: ['secondary:m-xh', 'tertiary:m-af'],
      removed: ['m-zu'],
    });
  });

  test('three other languages replace all three', () => {
    const listing = [...LISTING, entry('m-so', 'Sotho')];
    expect(summary(decide(['m-en', 'old-1', 'old-2'], ['m-zu', 'm-xh', 'm-so'], { listing }))).toEqual({
      changes: ['primary:m-zu', 'secondary:m-xh', 'tertiary:m-so'],
      removed: ['m-en', 'old-1', 'old-2'],
    });
  });

  test('nothing to add when all are on the phone, also offline', () => {
    expect(summary(decide(['m-en', 'm-zu'], ['m-zu', 'm-en']))).toBe('have');
    expect(summary(decide(['m-en'], ['m-en'], { listingStatus: 'error' }))).toBe('have');
  });

  test('waits for the active listing, and needs the internet', () => {
    expect(summary(decide(['m-en'], ['m-zu'], { listingStatus: 'loading' }))).toBe('wait');
    expect(summary(decide(['m-en'], ['m-zu'], { listingSource: 'CMS' }))).toBe('wait');
    expect(summary(decide(['m-en'], ['m-zu'], { listingStatus: 'error' }))).toBe('offline');
    expect(summary(decide(['m-en'], ['m-zu'], { serverFreeMode: true, listingSource: null }))).toBe('offline');
  });

  test('an unknown ID is skipped; all unknown adds nothing', () => {
    expect(summary(decide(['m-en'], ['nope', 'm-zu']))).toEqual({
      changes: ['secondary:m-zu'],
      removed: [],
    });
    expect(summary(decide(['m-en'], ['nope', 'm-pilot']))).toBe('unknown');
  });
});
