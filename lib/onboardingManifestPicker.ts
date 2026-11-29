import type { BucketSource } from './bakerConfig';
import type { ManifestListingEntry } from './manifest';
import {
  alternativesForActiveListing,
  buildManifestPickerModel,
  type ManifestListingReadiness,
  type ManifestPickerModel,
  type PreloadedManifestChoice,
} from './manifestPicker';
import {
  alternateManifestChoices,
  type ManifestSlotSelection,
} from './manifestSlots';

export interface OnboardingManifestReadiness {
  availableManifests: ManifestListingEntry[];
  alternatesEnabled: boolean;
  serverFreeMode: boolean;
  listing: ManifestListingReadiness;
  activeSource: BucketSource;
}

export function buildOnboardingManifestPickerModel({
  preloaded,
  suggestedLanguages,
  remainingLanguages,
  availableManifests,
  alternatesEnabled,
  serverFreeMode,
  showAllLanguages,
  listing,
  activeSource,
}: {
  preloaded: PreloadedManifestChoice[];
  suggestedLanguages: string[];
  remainingLanguages: string[];
  availableManifests: ManifestListingEntry[];
  alternatesEnabled: boolean;
  serverFreeMode: boolean;
  showAllLanguages: boolean;
  listing: ManifestListingReadiness;
  activeSource: BucketSource;
}): ManifestPickerModel {
  return buildManifestPickerModel({
    preloaded,
    suggestedLanguages,
    remainingLanguages,
    alternatives: alternativesForActiveListing({
      alternatives: alternateManifestChoices(
        alternatesEnabled,
        availableManifests,
      ),
      listing,
      activeSource,
    }),
    alternatesEnabled,
    serverFreeMode,
    showAllLanguages,
  });
}

/**
 * A remote onboarding alternate remains actionable only while its successful
 * listing still belongs to the active bucket. Preloaded and language choices
 * do not depend on the live alternative listing.
 */
export function isOnboardingSelectionReady({
  selection,
  availableManifests,
  alternatesEnabled,
  serverFreeMode,
  listing,
  activeSource,
}: OnboardingManifestReadiness & {
  selection: ManifestSlotSelection | null;
}): boolean {
  if (!selection) return false;
  if (selection.type !== 'other' || selection.delivery === 'preloaded') {
    return true;
  }
  if (!alternatesEnabled || serverFreeMode) return false;
  return (
    listing.status === 'ready' &&
    listing.source === activeSource &&
    selection.source === activeSource &&
    availableManifests.some(
      (entry) => entry.type === 'other' && entry.id === selection.manifestId,
    )
  );
}

/**
 * Build the final confirmation callback around a live readiness getter. Alert
 * actions may run several renders after they were created, so capturing the
 * listing state here would reintroduce the stale-source race.
 */
export function createOnboardingSelectionCommit({
  selection,
  getReadiness,
  onReady,
  onStale,
}: {
  selection: ManifestSlotSelection;
  getReadiness: () => OnboardingManifestReadiness;
  onReady: (selection: ManifestSlotSelection) => void;
  onStale: (selection: ManifestSlotSelection) => void;
}): () => boolean {
  return () => {
    if (
      !isOnboardingSelectionReady({
        selection,
        ...getReadiness(),
      })
    ) {
      onStale(selection);
      return false;
    }
    onReady(selection);
    return true;
  };
}