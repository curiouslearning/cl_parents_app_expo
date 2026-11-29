import type { ManifestListingEntry } from '../manifest';
import {
  buildOnboardingManifestPickerModel,
  createOnboardingSelectionCommit,
  isOnboardingSelectionReady,
  type OnboardingManifestReadiness,
} from '../onboardingManifestPicker';
import type { ManifestSlotSelection } from '../manifestSlots';

const allDevelopment: ManifestListingEntry = {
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

const tinsleyTesting: ManifestListingEntry = {
  ...allDevelopment,
  id: 'tinsley-testing',
  name: 'Tinsley Testing',
  displayName: 'Tinsley Testing',
  displayNameNative: 'Tinsley Testing',
};

const cachedCmsAlternatives = [allDevelopment, tinsleyTesting];

function onboardingModel(
  listing: {
    source: 'PUBLIC' | 'CMS' | null;
    status: 'loading' | 'ready' | 'error';
  },
  activeSource: 'PUBLIC' | 'CMS' = 'CMS',
) {
  return buildOnboardingManifestPickerModel({
    preloaded: [],
    suggestedLanguages: ['English - US'],
    remainingLanguages: [],
    availableManifests: cachedCmsAlternatives,
    alternatesEnabled: true,
    serverFreeMode: false,
    showAllLanguages: false,
    listing,
    activeSource,
  });
}

describe('onboarding alternative manifest readiness', () => {
  it('does not expose cached CMS alternatives after a failed CMS refresh', () => {
    expect(
      onboardingModel({ source: 'CMS', status: 'error' }).alternatives,
    ).toEqual([]);
  });

  it('does not expose a superseded source during a PUBLIC to CMS transition', () => {
    expect(
      onboardingModel(
        { source: 'PUBLIC', status: 'ready' },
        'CMS',
      ).alternatives,
    ).toEqual([]);
    expect(
      onboardingModel(
        { source: 'CMS', status: 'loading' },
        'CMS',
      ).alternatives,
    ).toEqual([]);
  });

  it('exposes both alternatives only after the matching CMS listing succeeds', () => {
    expect(
      onboardingModel({ source: 'CMS', status: 'ready' }).alternatives.map(
        (entry) => entry.name,
      ),
    ).toEqual(['all-development', 'Tinsley Testing']);
  });

  it('prevents a previously pending remote alternate from continuing after failure', () => {
    const selection: ManifestSlotSelection = {
      manifestId: 'tinsley-testing',
      type: 'other',
      displayName: 'Tinsley Testing',
      langCode: '',
      language: 'English - US',
      delivery: 'remote',
      source: 'CMS',
    };
    const common = {
      selection,
      availableManifests: cachedCmsAlternatives,
      alternatesEnabled: true,
      serverFreeMode: false,
      activeSource: 'CMS' as const,
    };
    expect(
      isOnboardingSelectionReady({
        ...common,
        listing: { source: 'CMS', status: 'error' },
      }),
    ).toBe(false);
    expect(
      isOnboardingSelectionReady({
        ...common,
        listing: { source: 'CMS', status: 'ready' },
      }),
    ).toBe(true);
  });

  it.each([
    [
      'failed refresh',
      { source: 'CMS' as const, status: 'error' as const },
      'CMS' as const,
    ],
    [
      'source transition',
      { source: 'CMS' as const, status: 'ready' as const },
      'PUBLIC' as const,
    ],
  ])(
    'rechecks a confirmation-time %s before starting replacement',
    (_label, listing, activeSource) => {
      const selection: ManifestSlotSelection = {
        manifestId: 'tinsley-testing',
        type: 'other',
        displayName: 'Tinsley Testing',
        langCode: '',
        language: 'English - US',
        delivery: 'remote',
        source: 'CMS',
      };
      let readiness: OnboardingManifestReadiness = {
        availableManifests: cachedCmsAlternatives,
        alternatesEnabled: true,
        serverFreeMode: false,
        listing: { source: 'CMS', status: 'ready' },
        activeSource: 'CMS',
      };
      const startReplacement = jest.fn();
      const rejectStale = jest.fn();
      const acceptDownload = createOnboardingSelectionCommit({
        selection,
        getReadiness: () => readiness,
        onReady: startReplacement,
        onStale: rejectStale,
      });

      // The confirmation opened while CMS was ready. Before the user accepts,
      // the listing fails or the active bucket changes.
      readiness = {
        ...readiness,
        listing,
        activeSource,
      };

      expect(acceptDownload()).toBe(false);
      expect(startReplacement).not.toHaveBeenCalled();
      expect(rejectStale).toHaveBeenCalledWith(selection);
    },
  );
});