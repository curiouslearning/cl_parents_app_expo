import type { ManifestListingEntry } from './manifest';
import type { WebApp } from './types';
import type { BucketSource } from './bakerConfig';
import { t } from './i18n';

export type ManifestDelivery = 'preloaded' | 'remote';

export type ManifestSlotSelection = {
  manifestId: string;
  type: 'language' | 'other';
  displayName: string;
  langCode: string;
  /** Language choice restored if an alternate becomes unavailable/disabled. */
  language: string;
  /** Whether this slot is pinned to the APK snapshot or follows live content. */
  delivery: ManifestDelivery;
  /** Exact bucket provenance for both preloaded and remote selections. */
  source: BucketSource;
};

/**
 * The three language slots (DEVSPEC §14.1). Primary is required; the second
 * and third are optional. A deep link may fill all three on first open
 * (§5.4, issue #52); Settings sets each one.
 */
export type ManifestSlotKind = 'primary' | 'secondary' | 'tertiary';
export const MANIFEST_SLOT_KINDS: readonly ManifestSlotKind[] = [
  'primary',
  'secondary',
  'tertiary',
];

export function isManifestSlotKind(value: unknown): value is ManifestSlotKind {
  return value === 'primary' || value === 'secondary' || value === 'tertiary';
}

export type ManifestSlotsSnapshot = {
  version: 5;
  primary: ManifestSlotSelection;
  secondary: ManifestSlotSelection | null;
  tertiary: ManifestSlotSelection | null;
  childSlot: ManifestSlotKind;
};

export type SlotReplacementJournal = {
  version: 1;
  state: 'acquiring' | 'ready';
  kind: ManifestSlotKind;
  nextSelection: ManifestSlotSelection | null;
};

type LegacyManifestSlotSelection = Omit<
  ManifestSlotSelection,
  'delivery' | 'source'
>;

/**
 * Add delivery provenance to an old selection. A manifest baked from exactly
 * one source can be pinned safely. A same-id bake in both buckets is
 * ambiguous, so preserve live intent for the active source instead of
 * arbitrarily choosing one APK snapshot.
 */
export function migrateLegacyManifestDelivery(
  selection: LegacyManifestSlotSelection,
  fallbackSource: BucketSource,
  preloadedSources: BucketSource[],
): ManifestSlotSelection {
  const uniqueSources = Array.from(new Set(preloadedSources));
  const preloadedSource =
    uniqueSources.length === 1 ? uniqueSources[0] : null;
  return {
    ...selection,
    delivery: preloadedSource ? 'preloaded' : 'remote',
    source: preloadedSource ?? fallbackSource,
  };
}

function isLegacyManifestSlotSelection(
  value: unknown,
): value is LegacyManifestSlotSelection {
  if (!value || typeof value !== 'object') return false;
  const selection = value as Partial<LegacyManifestSlotSelection>;
  return (
    typeof selection.manifestId === 'string' &&
    (selection.type === 'language' || selection.type === 'other') &&
    typeof selection.displayName === 'string' &&
    typeof selection.langCode === 'string' &&
    typeof selection.language === 'string'
  );
}

function isManifestSlotSelection(value: unknown): value is ManifestSlotSelection {
  if (!isLegacyManifestSlotSelection(value)) return false;
  const selection = value as Partial<ManifestSlotSelection>;
  return (
    (selection.delivery === 'preloaded' || selection.delivery === 'remote') &&
    (selection.source === 'PUBLIC' || selection.source === 'CMS')
  );
}

function defaultLegacySelectionMigration(
  selection: LegacyManifestSlotSelection,
): ManifestSlotSelection {
  return {
    ...selection,
    delivery: 'remote',
    source: 'PUBLIC',
  };
}

/**
 * Read one crash-consistent slot snapshot. Version 3 snapshots are upgraded
 * through the supplied resolver so AppContext can recognize APK-backed ids;
 * version 3 and 4 snapshots (two slots) come back as version 5 with no third
 * language.
 */
export function parseManifestSlotsSnapshot(
  raw: string | null,
  migrateLegacySelection: (
    selection: LegacyManifestSlotSelection,
  ) => ManifestSlotSelection = defaultLegacySelectionMigration,
): ManifestSlotsSnapshot | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as {
      version?: number;
      primary?: unknown;
      secondary?: unknown;
      tertiary?: unknown;
      childSlot?: unknown;
    };
    const childSlot =
      value.childSlot === 'primary' || value.childSlot === 'secondary'
        ? value.childSlot
        : value.version === 5 && value.childSlot === 'tertiary'
          ? 'tertiary'
          : null;
    if (!childSlot) return null;
    if (
      value.version === 3 &&
      isLegacyManifestSlotSelection(value.primary) &&
      (value.secondary == null ||
        isLegacyManifestSlotSelection(value.secondary))
    ) {
      return {
        version: 5,
        primary: migrateLegacySelection(value.primary),
        secondary: value.secondary
          ? migrateLegacySelection(value.secondary)
          : null,
        tertiary: null,
        childSlot,
      };
    }
    if (
      (value.version !== 4 && value.version !== 5) ||
      !isManifestSlotSelection(value.primary) ||
      (value.secondary != null && !isManifestSlotSelection(value.secondary)) ||
      (value.version === 5 &&
        value.tertiary != null &&
        !isManifestSlotSelection(value.tertiary)) ||
      !childSlot
    ) {
      return null;
    }
    const tertiary =
      value.version === 5 && value.tertiary != null
        ? (value.tertiary as ManifestSlotSelection)
        : null;
    return {
      version: 5,
      primary: value.primary,
      secondary: value.secondary ?? null,
      tertiary,
      // A third-language child slot with no third language falls back.
      childSlot: childSlot === 'tertiary' && !tertiary ? 'primary' : childSlot,
    };
  } catch {
    return null;
  }
}

/**
 * An app update can take a pre-loaded language out of the APK (a build that
 * carries its own languages, then the Play build, which has none). A saved
 * pre-loaded choice the APK no longer holds becomes a live choice of the same
 * manifest and bucket, so its content is downloaded instead of the language
 * coming up empty. Returns the same object when nothing changed.
 */
export function releaseMissingPreloads(
  snapshot: ManifestSlotsSnapshot,
  isInApk: (selection: ManifestSlotSelection) => boolean,
): ManifestSlotsSnapshot {
  const missing = (selection: ManifestSlotSelection | null) =>
    selection?.delivery === 'preloaded' && !isInApk(selection);
  if (!MANIFEST_SLOT_KINDS.some((kind) => missing(snapshot[kind]))) return snapshot;
  const release = <T extends ManifestSlotSelection | null>(selection: T): T =>
    missing(selection) ? { ...selection, delivery: 'remote' as const } : selection;
  return {
    ...snapshot,
    primary: release(snapshot.primary),
    secondary: release(snapshot.secondary),
    tertiary: release(snapshot.tertiary),
  };
}

export function sameManifestSlotSelection(
  left: ManifestSlotSelection | null | undefined,
  right: ManifestSlotSelection | null | undefined,
): boolean {
  if (!left || !right) return left == null && right == null;
  return (
    left.manifestId === right.manifestId &&
    left.type === right.type &&
    left.displayName === right.displayName &&
    left.langCode === right.langCode &&
    left.language === right.language &&
    left.delivery === right.delivery &&
    left.source === right.source
  );
}

/** Only live selections may participate in automatic staleness refresh. */
export function shouldRefreshManifestSelection(
  selection: ManifestSlotSelection | null | undefined,
): boolean {
  return selection?.delivery === 'remote';
}

export function manifestSlotKindsForRefresh(
  slots: {
    primary: ManifestSlotSelection | null | undefined;
    secondary: ManifestSlotSelection | null | undefined;
    tertiary?: ManifestSlotSelection | null | undefined;
  },
  activeSource: BucketSource,
  onlyKind?: ManifestSlotKind,
): ManifestSlotKind[] {
  return MANIFEST_SLOT_KINDS.filter(
    (kind) =>
      (!onlyKind || kind === onlyKind) &&
      shouldRefreshManifestSelection(slots[kind]) &&
      slots[kind]?.source === activeSource,
  );
}

/**
 * A ready journal keeps new bytes only when the one-key slot snapshot proves
 * the matching selection committed. Every earlier interruption restores old.
 */
export function shouldRestoreInterruptedReplacement(
  journal: SlotReplacementJournal,
  snapshot: ManifestSlotsSnapshot | null,
): boolean {
  if (journal.state !== 'ready' || !snapshot) return true;
  const committed = snapshot[journal.kind];
  return !sameManifestSlotSelection(committed, journal.nextSelection);
}

export function languageSelection(
  language: string,
  manifests: ManifestListingEntry[],
  source: BucketSource = 'PUBLIC',
): ManifestSlotSelection | null {
  const entry = manifests.find(
    (m) => m.type === 'language' &&
      (m.displayName === language || m.name === language || m.langCode === language),
  );
  return entry
    ? {
        manifestId: entry.id,
        type: 'language',
        displayName: entry.displayName || entry.name,
        langCode: entry.langCode,
        language: entry.displayName || entry.name || language,
        delivery: 'remote',
        source,
      }
    : null;
}

export function fallbackLanguageSelection(
  language: string,
  manifests: ManifestListingEntry[],
  langCode = '',
  source: BucketSource = 'PUBLIC',
): ManifestSlotSelection {
  return (
    languageSelection(language, manifests, source) ?? {
      manifestId: '',
      type: 'language',
      displayName: language,
      langCode,
      language,
      delivery: 'remote',
      source,
    }
  );
}

export function alternateSelection(
  entry: ManifestListingEntry,
  fallbackLanguage: string,
  source: BucketSource = 'PUBLIC',
): ManifestSlotSelection {
  return {
    manifestId: entry.id,
    type: 'other',
    displayName: entry.name || entry.displayName || entry.id,
    langCode: entry.langCode,
    language: fallbackLanguage,
    delivery: 'remote',
    source,
  };
}

/** Parse persisted slot data, including the former plain-language storage value. */
export function migrateSlotSelection(
  raw: string | null,
  manifests: ManifestListingEntry[],
  source: BucketSource = 'PUBLIC',
): ManifestSlotSelection | null {
  if (!raw || raw === 'null') return null;
  try {
    const value = JSON.parse(raw) as Partial<ManifestSlotSelection>;
    if (typeof value.manifestId === 'string') {
      const delivery =
        value.delivery === 'preloaded' || value.delivery === 'remote'
          ? value.delivery
          : 'remote';
      const savedSource =
        value.source === 'PUBLIC' || value.source === 'CMS'
          ? value.source
          : source;
      // A slot pinned to the other bucket cannot be validated against this
      // bucket's listing (ids collide or differ across buckets). Keep the
      // persisted identity intact instead of relabeling or falling back.
      if (
        savedSource !== source &&
        value.manifestId &&
        isLegacyManifestSlotSelection(value)
      ) {
        return {
          manifestId: value.manifestId,
          type: value.type,
          displayName: value.displayName,
          langCode: value.langCode,
          language: value.language,
          delivery,
          source: savedSource,
        };
      }
      const entry = manifests.find((m) => m.id === value.manifestId);
      if (entry) {
        return {
          manifestId: entry.id,
          type: entry.type,
          displayName: entry.name || entry.displayName,
          langCode: entry.langCode,
          language:
            entry.type === 'language'
              ? entry.displayName || entry.name
              : value.language || entry.displayName || entry.name,
          delivery,
          source: savedSource,
        };
      }
      const fallback =
        typeof value.language === 'string'
          ? value.language
          : typeof value.displayName === 'string'
            ? value.displayName
            : null;
      if (fallback) return languageSelection(fallback, manifests, source);
    }
  } catch {}
  return languageSelection(raw, manifests, source);
}

export function selectionLabel(selection: ManifestSlotSelection | null): string | null {
  return selection?.displayName ?? null;
}

/**
 * Display names are not stable identities. If both slots share one, use the
 * active slot rather than silently preferring primary.
 */
export function matchingManifestSlotKind(
  label: string,
  primary: ManifestSlotSelection | null,
  secondary: ManifestSlotSelection | null,
  active: ManifestSlotKind,
  tertiary: ManifestSlotSelection | null = null,
): ManifestSlotKind | null {
  const slots = { primary, secondary, tertiary };
  const matches = MANIFEST_SLOT_KINDS.filter(
    (kind) => label === selectionLabel(slots[kind]),
  );
  if (matches.length === 0) return null;
  if (matches.length > 1 && matches.includes(active)) return active;
  return matches[0];
}

/** Alternate choices stay entirely absent until the developer reveal is on. */
export function alternateManifestChoices(
  enabled: boolean,
  manifests: ManifestListingEntry[],
): ManifestListingEntry[] {
  return enabled ? manifests.filter((manifest) => manifest.type === 'other') : [];
}

/** Restore an unavailable alternate document to its remembered language slot. */
export function fallbackForUnavailableSelection(
  selection: ManifestSlotSelection,
  manifests: ManifestListingEntry[],
): ManifestSlotSelection | null {
  if (selection.type !== 'other') return selection;
  return languageSelection(selection.language, manifests, selection.source);
}

export function slotHasCachedApps(
  apps: Pick<WebApp, 'appId'>[],
  locallyAvailableAppIds: ReadonlySet<number>,
): boolean {
  return apps.some((app) => locallyAvailableAppIds.has(app.appId));
}

/**
 * Combine exact app membership without collapsing source/manifest copies that
 * happen to reuse the same numeric appId.
 */
export function combineManifestSlotApps(...slots: WebApp[][]): WebApp[] {
  const byIdentity = new Map<string, WebApp>();
  for (const apps of slots) {
    for (const app of apps) {
      byIdentity.set(manifestAppProvenanceIdentity(app), app);
    }
  }
  return [...byIdentity.values()];
}

export function stampSlotApps(
  apps: WebApp[],
  selection: ManifestSlotSelection,
  contentSource: 'PUBLIC' | 'CMS',
): WebApp[] {
  return apps.map((app) => ({
    ...app,
    manifestId: selection.manifestId || undefined,
    contentSource,
  }));
}

/** Apps owned only by the replaced manifest and safe to release afterward. */
export function manifestAppsToRelease(
  previous: Pick<WebApp, 'appId'>[],
  retained: Pick<WebApp, 'appId'>[],
): number[] {
  const retainedIds = new Set(retained.map((app) => app.appId));
  return previous
    .map((app) => app.appId)
    .filter((appId, index, ids) => !retainedIds.has(appId) && ids.indexOf(appId) === index);
}

export function manifestAppProvenanceIdentity(
  app: Pick<WebApp, 'appId' | 'manifestId' | 'contentSource' | 'zips'>,
): string {
  const packs = (app.zips ?? [])
    .map((zip) => zip.packId ?? '')
    .filter(Boolean)
    .sort()
    .join('+');
  return [
    app.contentSource ?? '',
    app.manifestId ?? '',
    String(app.appId),
    packs,
  ].join('|');
}

export function manifestAppStorageIdentity(
  app: Pick<
    WebApp,
    | 'appId'
    | 'engine'
    | 'langCode'
    | 'bookSlug'
    | 'manifestId'
    | 'contentSource'
  >,
): string {
  const scope = [app.contentSource ?? '', app.manifestId ?? ''];
  return app.engine && app.langCode
    ? [...scope, 'engine', app.engine, app.langCode, app.bookSlug ?? ''].join('|')
    : [...scope, 'app', String(app.appId)].join('|');
}

/** Source/manifest-aware obsolete entries, including reused numeric app IDs. */
export function manifestAppsToReleaseByProvenance(
  previous: Pick<
    WebApp,
    'appId' | 'manifestId' | 'contentSource' | 'zips' | 'engine' | 'langCode' | 'bookSlug'
  >[],
  retained: Pick<
    WebApp,
    'appId' | 'manifestId' | 'contentSource' | 'zips' | 'engine' | 'langCode' | 'bookSlug'
  >[],
): typeof previous {
  const retainedIdentities = new Set(retained.map(manifestAppProvenanceIdentity));
  const seen = new Set<string>();
  return previous.filter((app) => {
    const identity = manifestAppProvenanceIdentity(app);
    if (retainedIdentities.has(identity) || seen.has(identity)) return false;
    seen.add(identity);
    return true;
  });
}

export function sharesRetainedLanguageFiles(
  obsolete:
    | Pick<
        WebApp,
        'engine' | 'langCode' | 'manifestId' | 'contentSource'
      >
    | undefined,
  retained: Pick<
    WebApp,
    'engine' | 'langCode' | 'manifestId' | 'contentSource'
  >[],
): boolean {
  return (
    !!obsolete?.engine &&
    !!obsolete.langCode &&
    retained.some(
      (app) =>
        app.engine === obsolete.engine &&
        app.langCode === obsolete.langCode &&
        app.contentSource === obsolete.contentSource &&
        app.manifestId === obsolete.manifestId,
    )
  );
}

/** Cleanup may proceed only after every cacheable replacement tile is current. */
export function areRequiredManifestAppsAvailable(
  apps: Pick<WebApp, 'appId' | 'cacheable'>[],
  availableIds: ReadonlySet<number>,
): boolean {
  return apps.every(
    (app) => app.cacheable === false || availableIds.has(app.appId),
  );
}

export function slotReplacementConfirmation(
  kind: ManifestSlotKind,
  fromLabel: string,
  toLabel: string | null,
): {
  title: string;
  message: string;
  confirmLabel: string;
  destructive: boolean;
} {
  // The wording names no language (features doc P4): the popup may be shown
  // in one language while changing to another, and a named language would
  // have to be inflected in every translation. `fromLabel` is kept in the
  // signature for callers and logs.
  void fromLabel;
  const clearingSecondary = kind !== 'primary' && !toLabel;
  const removeTitle =
    kind === 'tertiary' ? t('lang.removeThirdTitle') : t('lang.removeSecondTitle');
  return {
    title: clearingSecondary ? removeTitle : t('lang.changeTitle'),
    message: clearingSecondary ? t('lang.removeSecondBody') : t('lang.changeBody'),
    confirmLabel: clearingSecondary ? t('common.remove') : t('common.change'),
    destructive: clearingSecondary,
  };
}

export function presentSlotReplacementConfirmation({
  kind,
  fromLabel,
  toLabel,
  present,
  onConfirm,
  onCancel,
}: {
  kind: ManifestSlotKind;
  fromLabel: string;
  toLabel: string | null;
  present: (
    copy: ReturnType<typeof slotReplacementConfirmation>,
    actions: { confirm: () => void; cancel: () => void },
  ) => void;
  onConfirm: () => void;
  onCancel: () => void;
}): void {
  present(slotReplacementConfirmation(kind, fromLabel, toLabel), {
    confirm: onConfirm,
    cancel: onCancel,
  });
}

/**
 * Run a slot replacement as an acquire → verify → commit → cleanup transaction.
 * The configured slot remains untouched unless acquisition and verification
 * both succeed. Cleanup is deliberately last so the previous slot stays
 * playable throughout preparation and on any failure.
 */
export async function runAtomicSlotReplacement<T>({
  prepare,
  acquire,
  verify,
  commit,
  cleanup,
}: {
  prepare: () => Promise<T>;
  acquire: (prepared: T) => Promise<void>;
  verify: (prepared: T) => Promise<boolean>;
  commit: (prepared: T) => Promise<void>;
  cleanup: (prepared: T) => Promise<void>;
}): Promise<T> {
  const prepared = await prepare();
  await acquire(prepared);
  if (!(await verify(prepared))) {
    throw new Error('Replacement content could not be verified as playable.');
  }
  await commit(prepared);
  await cleanup(prepared);
  return prepared;
}

export interface VersionedManifestPersistence<T> {
  generation: number;
  value: T;
}

/**
 * Serialize persisted manifest selections and repair an old write if a newer
 * generation starts while storage is still busy. Without this, the screen can
 * show the newest pilot while a restart hydrates an older selection.
 */
export function createLatestManifestPersistenceWriter<T>({
  write,
  current,
}: {
  write: (snapshot: VersionedManifestPersistence<T>) => Promise<void>;
  current: () => VersionedManifestPersistence<T>;
}): (snapshot: VersionedManifestPersistence<T>) => Promise<void> {
  let queue: Promise<void> = Promise.resolve();

  return (snapshot) => {
    const run = queue.then(async () => {
      // This request became stale before it touched storage.
      if (snapshot.generation !== current().generation) return;

      let pending = snapshot;
      while (true) {
        await write(pending);
        const latest = current();
        if (pending.generation === latest.generation) return;
        // The just-completed write is stale. Repair it before allowing the
        // next queued writer to run.
        pending = latest;
      }
    });
    // A failed write must not permanently poison later persistence attempts.
    queue = run.catch(() => {});
    return run;
  };
}
