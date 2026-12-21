// Issue #52: a deep link carrying 1–3 language manifest IDs installs those
// languages on first open, without the language screen (DEVSPEC §5.4).
import type { ManifestListingEntry } from '../manifest';
import type { PreloadedManifestChoice } from '../manifestPicker';
import {
  MAX_DEEP_LINK_MANIFESTS,
  decideDeepLinkManifests,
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
