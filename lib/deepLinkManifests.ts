// Languages named by a deep link (DEVSPEC §5.4, issue #52).
//
// A link that opens the app may carry one to three language manifest IDs:
//
//   https://crparentcontent.curiouslearning.net/coach?manifests=<id1>,<id2>,<id3>
//   curiouslearningparent://onboarding?manifests=<id1>,<id2>,<id3>
//
// Share the https form. The app's own scheme is also claimed by 1.2.0 (another
// package), so on a phone with both apps Android asks which one to open.
//
// On first open the app installs those languages with no language screen and
// no confirmation: the first ID goes into the primary slot, the second into
// the secondary slot and the third into the tertiary slot (§14.1). An ID the
// live listing does not know is skipped and the later ones move up. When no ID
// is known the parent chooses from the short list as usual (§6A).
//
// Pure functions only; app/onboarding.tsx runs the installs.
import type { BucketSource } from './bakerConfig';
import type { ManifestListingEntry } from './manifest';
import type { PreloadedManifestChoice } from './manifestPicker';
import {
  MANIFEST_SLOT_KINDS,
  type ManifestSlotKind,
  type ManifestSlotSelection,
} from './manifestSlots';

/** Query parameter that carries the manifest IDs. */
export const DEEP_LINK_MANIFESTS_PARAM = 'manifests';
/** One ID per language slot. */
export const MAX_DEEP_LINK_MANIFESTS = MANIFEST_SLOT_KINDS.length;

/**
 * The manifest IDs a link carries, in order: comma-separated in one
 * `manifests` value (a repeated parameter is read the same way), trimmed,
 * empty and repeated IDs dropped, at most three.
 */
export function parseDeepLinkManifestIds(
  queryParams: Record<string, unknown> | null | undefined,
): string[] {
  const raw = queryParams?.[DEEP_LINK_MANIFESTS_PARAM];
  const values = Array.isArray(raw) ? raw : raw == null ? [] : [raw];
  const ids: string[] = [];
  for (const value of values) {
    if (typeof value !== 'string') continue;
    for (const part of value.split(',')) {
      const id = part.trim();
      if (id && !ids.includes(id)) ids.push(id);
    }
  }
  return ids.slice(0, MAX_DEEP_LINK_MANIFESTS);
}

export interface DeepLinkSlotPlan {
  kind: ManifestSlotKind;
  selection: ManifestSlotSelection;
}

/**
 * Which language goes into which slot. Each ID is looked up in the live
 * listing of the active bucket (language manifests only); unknown IDs are
 * skipped. When the APK carries the same manifest from the same bucket, the
 * baked copy is used (no download). Returns [] when no ID is known.
 */
export function planDeepLinkManifestSlots({
  ids,
  listing,
  source,
  preloaded = [],
}: {
  ids: string[];
  listing: ManifestListingEntry[];
  source: BucketSource;
  preloaded?: PreloadedManifestChoice[];
}): DeepLinkSlotPlan[] {
  const plan: DeepLinkSlotPlan[] = [];
  for (const id of ids) {
    if (plan.length >= MANIFEST_SLOT_KINDS.length) break;
    const entry = listing.find((m) => m.type === 'language' && m.id === id);
    if (!entry) continue;
    const baked = preloaded.find(
      (choice) =>
        choice.selection.manifestId === id &&
        choice.selection.type === 'language' &&
        choice.source === source,
    );
    const selection: ManifestSlotSelection = baked
      ? baked.selection
      : {
          manifestId: entry.id,
          type: 'language',
          displayName: entry.displayName || entry.name,
          langCode: entry.langCode,
          language: entry.displayName || entry.name || entry.id,
          delivery: 'remote',
          source,
        };
    plan.push({ kind: MANIFEST_SLOT_KINDS[plan.length], selection });
  }
  return plan;
}

/**
 * What onboarding does with a deep link's manifest IDs:
 * - `none`: the link names no manifest; onboarding runs as usual.
 * - `wait`: the listing for the active bucket is not ready yet; hold the
 *   language screen back (spinner, or the offline pause when there is no
 *   internet).
 * - `install`: install `plan` without asking.
 * - `fallback`: no ID is known; show the short list.
 */
export type DeepLinkManifestDecision =
  | { action: 'none' }
  | { action: 'wait' }
  | { action: 'install'; plan: DeepLinkSlotPlan[] }
  | { action: 'fallback' };

export function decideDeepLinkManifests({
  ids,
  listingStatus,
  listingSource,
  activeSource,
  listing,
  preloaded,
}: {
  ids: string[];
  listingStatus: 'loading' | 'ready' | 'error';
  listingSource: BucketSource | null;
  activeSource: BucketSource;
  listing: ManifestListingEntry[];
  preloaded?: PreloadedManifestChoice[];
}): DeepLinkManifestDecision {
  if (ids.length === 0) return { action: 'none' };
  if (listingStatus !== 'ready' || listingSource !== activeSource) {
    return { action: 'wait' };
  }
  const plan = planDeepLinkManifestSlots({
    ids,
    listing,
    source: activeSource,
    preloaded,
  });
  return plan.length > 0 ? { action: 'install', plan } : { action: 'fallback' };
}
