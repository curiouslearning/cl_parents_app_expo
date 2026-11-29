import type {
  BucketSource,
  BundledManifestMeta,
  PreloadedManifestRole,
} from './bakerConfig';
import type { ManifestListingEntry } from './manifest';
import type { ManifestSlotSelection } from './manifestSlots';
import type { WebApp } from './types';

export interface PreloadedManifestChoice {
  selection: ManifestSlotSelection;
  source: BucketSource;
  roles: PreloadedManifestRole[];
}

export interface ManifestPickerModel {
  preloaded: PreloadedManifestChoice[];
  suggestedLanguages: string[];
  remainingLanguages: string[];
  alternatives: ManifestListingEntry[];
}

export interface ManifestListingReadiness {
  source: BucketSource | null;
  status: 'loading' | 'ready' | 'error';
}

/**
 * Build picker choices from every APK-baked manifest, preserving the source
 * recorded at bake time. The active live bucket must not filter or relabel APK
 * snapshots: PUBLIC and CMS copies are separate delivery identities.
 */
export function buildPreloadedManifestChoices(
  manifests: BundledManifestMeta[],
  appsForManifest: (manifestId: string, source: BucketSource) => WebApp[],
): PreloadedManifestChoice[] {
  return manifests
    .map((manifest) => {
      const apps = appsForManifest(manifest.id, manifest.source);
      if (apps.length === 0) return null;
      const displayName = manifest.displayName || manifest.name;
      const selection: ManifestSlotSelection = {
        manifestId: manifest.id,
        type: manifest.type === 'other' ? 'other' : 'language',
        displayName,
        langCode:
          manifest.langCode ||
          apps.find((app) => app.langCode)?.langCode ||
          '',
        language:
          apps.find((app) => app.language)?.language || displayName,
        delivery: 'preloaded',
        source: manifest.source,
      };
      return {
        selection,
        source: manifest.source,
        roles: manifest.roles ?? [],
      };
    })
    .filter((choice): choice is PreloadedManifestChoice => choice !== null);
}

/**
 * A listing is eligible for presentation only after the exact active bucket
 * has completed successfully. This deliberately rejects stale rows retained
 * during a bucket transition and same-bucket cache rows after a failed refresh.
 */
export function alternativesForActiveListing({
  alternatives,
  listing,
  activeSource,
}: {
  alternatives: ManifestListingEntry[];
  listing: ManifestListingReadiness;
  activeSource: BucketSource;
}): ManifestListingEntry[] {
  return listing.status === 'ready' && listing.source === activeSource
    ? alternatives
    : [];
}

/** Shared section-visibility rules for Settings and onboarding. */
export function buildManifestPickerModel({
  preloaded,
  suggestedLanguages,
  remainingLanguages,
  alternatives,
  alternatesEnabled,
  serverFreeMode,
  showAllLanguages,
}: {
  preloaded: PreloadedManifestChoice[];
  suggestedLanguages: string[];
  remainingLanguages: string[];
  alternatives: ManifestListingEntry[];
  alternatesEnabled: boolean;
  serverFreeMode: boolean;
  showAllLanguages: boolean;
}): ManifestPickerModel {
  if (serverFreeMode) {
    return {
      preloaded,
      suggestedLanguages: [],
      remainingLanguages: [],
      alternatives: [],
    };
  }
  return {
    preloaded,
    suggestedLanguages,
    remainingLanguages:
      suggestedLanguages.length === 0 || showAllLanguages
        ? remainingLanguages
        : [],
    // A live manifest remains an explicit choice even when its id matches an
    // APK snapshot. Delivery intent, not id alone, distinguishes the rows.
    alternatives: alternatesEnabled ? alternatives : [],
  };
}

export function isPreloadedManifestSelection(
  selection: ManifestSlotSelection | null,
  choices: PreloadedManifestChoice[],
): boolean {
  return selection?.delivery === 'preloaded' && choices.some(
    (choice) =>
      choice.selection.manifestId === selection.manifestId &&
      choice.selection.type === selection.type &&
      choice.source === selection.source,
  );
}

/**
 * Does this build ship a first language inside the APK? When it does, that
 * language rules on a first run: the app starts with it, online or offline,
 * and a coach link's language (read from the Play install referrer) is not
 * applied. When it does not, onboarding waits briefly for the referrer and
 * then asks for the language.
 */
export function hasPreloadedPrimary(choices: PreloadedManifestChoice[]): boolean {
  return choices.some((choice) => choice.roles.includes('PRIMARY'));
}

/** How long onboarding waits for the Play install referrer (no baked language). */
export const INSTALL_REFERRER_WAIT_MS = 2000;

/**
 * Should the language screen be held back while the Play install referrer is
 * still unanswered? Only when nothing is baked in, and never past the wait.
 */
export function shouldWaitForInstallReferrer({
  preloaded,
  referrerChecked,
  waitElapsed,
}: {
  preloaded: PreloadedManifestChoice[];
  referrerChecked: boolean;
  waitElapsed: boolean;
}): boolean {
  return !hasPreloadedPrimary(preloaded) && !referrerChecked && !waitElapsed;
}

/** A direct `?lang=` link must win over the build's configured primary role. */
export function shouldAutoEnterJourneyFromPreload({
  hasCommittedPrimary,
  currentPrimary,
  preloaded,
  deepLinkedLanguage,
}: {
  hasCommittedPrimary: boolean;
  currentPrimary: ManifestSlotSelection | null;
  preloaded: PreloadedManifestChoice[];
  deepLinkedLanguage: string | null;
}): boolean {
  return (
    hasCommittedPrimary &&
    !deepLinkedLanguage &&
    isPreloadedManifestSelection(currentPrimary, preloaded)
  );
}