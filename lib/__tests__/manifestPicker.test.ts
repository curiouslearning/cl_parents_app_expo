import type { ManifestListingEntry } from '../manifest';
import {
  alternativesForActiveListing,
  buildPreloadedManifestChoices,
  buildManifestPickerModel,
  isPreloadedManifestSelection,
  shouldAutoEnterJourneyFromPreload,
  shouldWaitForInstallReferrer,
  hasPreloadedPrimary,
  type PreloadedManifestChoice,
} from '../manifestPicker';

const preloaded: PreloadedManifestChoice = {
  source: 'PUBLIC',
  roles: ['PRIMARY'],
  selection: {
    manifestId: 'english-public',
    type: 'language',
    displayName: 'English',
    language: 'English - US',
    langCode: 'english',
    delivery: 'preloaded',
    source: 'PUBLIC',
  },
};

const alternative: ManifestListingEntry = {
  id: 'all-development',
  type: 'other',
  name: 'all-development',
  displayName: 'all-development',
  displayNameNative: 'all-development',
  langCode: '',
  devOnly: true,
  hasDevelopmentContent: true,
  entryCount: 1,
  updatedAt: '',
};

const tinsleyAlternative: ManifestListingEntry = {
  ...alternative,
  id: 'tinsley-testing',
  name: 'Tinsley Testing',
  displayName: 'Tinsley Testing',
  displayNameNative: 'Tinsley Testing',
};

describe('shared manifest picker sections', () => {
  it('keeps all baked choices pinned to their bake source across live bucket switches', () => {
    const choices = buildPreloadedManifestChoices(
      [
        {
          id: 'english-public',
          type: 'language',
          name: 'English',
          source: 'PUBLIC',
          roles: ['PRIMARY'],
        },
        {
          id: 'tinsley-cms',
          type: 'other',
          name: 'Tinsley Testing',
          source: 'CMS',
          roles: ['ADDITIONAL'],
        },
      ],
      (manifestId, source) => [
        {
          appId: source === 'PUBLIC' ? 1 : 2,
          title: manifestId,
          language: source === 'PUBLIC' ? 'English - US' : 'English - Testing',
          languageInEnglishName: 'English',
          appUrl: '',
          appIconUrl: '',
          langCode: 'english',
        },
      ],
    );

    expect(choices.map((choice) => [
      choice.selection.manifestId,
      choice.selection.delivery,
      choice.selection.source,
      choice.source,
    ])).toEqual([
      ['english-public', 'preloaded', 'PUBLIC', 'PUBLIC'],
      ['tinsley-cms', 'preloaded', 'CMS', 'CMS'],
    ]);

    for (const activeSource of ['PUBLIC', 'CMS'] as const) {
      const model = buildManifestPickerModel({
        preloaded: choices,
        suggestedLanguages: [],
        remainingLanguages: [],
        alternatives: [],
        alternatesEnabled: activeSource === 'CMS',
        serverFreeMode: false,
        showAllLanguages: false,
      });
      expect(model.preloaded).toEqual(choices);
    }
  });

  it('never presents PUBLIC rows as CMS during the reported toggle sequence', () => {
    const publicAlternatives = [alternative];
    const cmsAlternatives = [alternative, tinsleyAlternative];

    // Initial state: Server-Free off, PUBLIC selected, alternatives enabled.
    expect(
      alternativesForActiveListing({
        alternatives: publicAlternatives,
        listing: { source: 'PUBLIC', status: 'ready' },
        activeSource: 'PUBLIC',
      }).map((entry) => entry.name),
    ).toEqual(['all-development']);

    // The label changes to CMS immediately, while the old PUBLIC response is
    // still the only data in memory. It must not be exposed under the CMS label.
    expect(
      alternativesForActiveListing({
        alternatives: publicAlternatives,
        listing: { source: 'PUBLIC', status: 'ready' },
        activeSource: 'CMS',
      }),
    ).toEqual([]);
    expect(
      alternativesForActiveListing({
        alternatives: publicAlternatives,
        listing: { source: 'CMS', status: 'loading' },
        activeSource: 'CMS',
      }),
    ).toEqual([]);

    // The confirmed CMS response exposes both CMS alternatives.
    expect(
      alternativesForActiveListing({
        alternatives: cmsAlternatives,
        listing: { source: 'CMS', status: 'ready' },
        activeSource: 'CMS',
      }).map((entry) => entry.name),
    ).toEqual(['all-development', 'Tinsley Testing']);
  });

  it('hides alternatives for failed refreshes and superseded rapid toggles', () => {
    const cmsAlternatives = [alternative, tinsleyAlternative];
    expect(
      alternativesForActiveListing({
        alternatives: cmsAlternatives,
        listing: { source: 'CMS', status: 'error' },
        activeSource: 'CMS',
      }),
    ).toEqual([]);

    // PUBLIC → CMS → PUBLIC rapidly; the late CMS completion is superseded.
    expect(
      alternativesForActiveListing({
        alternatives: cmsAlternatives,
        listing: { source: 'CMS', status: 'ready' },
        activeSource: 'PUBLIC',
      }),
    ).toEqual([]);
  });

  it('shows only pre-loaded choices in Server-Free Mode', () => {
    expect(
      buildManifestPickerModel({
        preloaded: [preloaded],
        suggestedLanguages: ['French'],
        remainingLanguages: ['Spanish'],
        alternatives: [alternative],
        alternatesEnabled: true,
        serverFreeMode: true,
        showAllLanguages: true,
      }),
    ).toEqual({
      preloaded: [preloaded],
      suggestedLanguages: [],
      remainingLanguages: [],
      alternatives: [],
    });
  });

  it('keeps remaining languages collapsed and developer alternatives gated', () => {
    const collapsed = buildManifestPickerModel({
      preloaded: [preloaded],
      suggestedLanguages: ['French'],
      remainingLanguages: ['Spanish'],
      alternatives: [alternative],
      alternatesEnabled: false,
      serverFreeMode: false,
      showAllLanguages: false,
    });
    expect(collapsed.remainingLanguages).toEqual([]);
    expect(collapsed.alternatives).toEqual([]);

    const expanded = buildManifestPickerModel({
      preloaded: [preloaded],
      suggestedLanguages: ['French'],
      remainingLanguages: ['Spanish'],
      alternatives: [alternative],
      alternatesEnabled: true,
      serverFreeMode: false,
      showAllLanguages: true,
    });
    expect(expanded.remainingLanguages).toEqual(['Spanish']);
    expect(expanded.alternatives).toEqual([alternative]);
  });

  it('shows the full language list when no country suggestion is available', () => {
    const model = buildManifestPickerModel({
      preloaded: [],
      suggestedLanguages: [],
      remainingLanguages: ['French', 'Spanish'],
      alternatives: [],
      alternatesEnabled: false,
      serverFreeMode: false,
      showAllLanguages: false,
    });
    expect(model.remainingLanguages).toEqual(['French', 'Spanish']);
  });

  it('recognises exact active-bucket preloaded selections', () => {
    expect(isPreloadedManifestSelection(preloaded.selection, [preloaded])).toBe(true);
    expect(
      isPreloadedManifestSelection(
        { ...preloaded.selection, delivery: 'remote' },
        [preloaded],
      ),
    ).toBe(false);
    expect(
      isPreloadedManifestSelection(
        { ...preloaded.selection, manifestId: 'another-manifest' },
        [preloaded],
      ),
    ).toBe(false);
  });

  it('keeps a same-id live choice separate from the preloaded snapshot', () => {
    const sameIdLiveAlternative = {
      ...alternative,
      id: preloaded.selection.manifestId,
    };
    const model = buildManifestPickerModel({
      preloaded: [preloaded],
      suggestedLanguages: ['English'],
      remainingLanguages: [],
      alternatives: [sameIdLiveAlternative],
      alternatesEnabled: true,
      serverFreeMode: false,
      showAllLanguages: false,
    });
    expect(model.preloaded).toEqual([preloaded]);
    expect(model.suggestedLanguages).toEqual(['English']);
    expect(model.alternatives).toEqual([sameIdLiveAlternative]);
  });

  it('does not auto-enter the configured preload when a deep link chose another language', () => {
    expect(
      shouldAutoEnterJourneyFromPreload({
        hasCommittedPrimary: true,
        currentPrimary: preloaded.selection,
        preloaded: [preloaded],
        deepLinkedLanguage: 'Spanish',
      }),
    ).toBe(false);
    expect(
      shouldAutoEnterJourneyFromPreload({
        hasCommittedPrimary: true,
        currentPrimary: preloaded.selection,
        preloaded: [preloaded],
        deepLinkedLanguage: null,
      }),
    ).toBe(true);
  });
});

describe('first run: baked first language vs the Play install referrer', () => {
  const selection = {
    manifestId: 'm1',
    type: 'language' as const,
    displayName: 'English',
    langCode: 'english',
    language: 'English',
    delivery: 'preloaded' as const,
    source: 'PUBLIC' as const,
  };
  const baked = [{ selection, source: 'PUBLIC' as const, roles: ['PRIMARY' as const] }];
  const extraOnly = [{ selection, source: 'PUBLIC' as const, roles: ['ADDITIONAL' as const] }];

  it('a build with a baked first language never waits for the referrer', () => {
    expect(hasPreloadedPrimary(baked)).toBe(true);
    expect(
      shouldWaitForInstallReferrer({ preloaded: baked, referrerChecked: false, waitElapsed: false }),
    ).toBe(false);
  });

  it('a build with nothing baked as first language waits until the referrer answers', () => {
    for (const preloaded of [[], extraOnly]) {
      expect(hasPreloadedPrimary(preloaded)).toBe(false);
      expect(
        shouldWaitForInstallReferrer({ preloaded, referrerChecked: false, waitElapsed: false }),
      ).toBe(true);
      expect(
        shouldWaitForInstallReferrer({ preloaded, referrerChecked: true, waitElapsed: false }),
      ).toBe(false);
    }
  });

  it('the wait ends after the time limit even with no answer', () => {
    expect(
      shouldWaitForInstallReferrer({ preloaded: [], referrerChecked: false, waitElapsed: true }),
    ).toBe(false);
  });
});
