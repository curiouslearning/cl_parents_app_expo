import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
  ReactNode,
} from 'react';
import { AppState, AppStateStatus, Platform, Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { WebApp } from './types';
import {
  fetchManifest,
  fetchManifestForLanguage,
  fetchStaticManifest,
  listManifests,
  refreshStaticManifest,
  filterByLanguage,
  getLanguages,
  getSavedLanguage,
  saveLanguage,
  type ManifestListingEntry,
} from './manifest';
import {
  combineManifestSlotApps,
  fallbackForUnavailableSelection,
  fallbackLanguageSelection,
  areRequiredManifestAppsAvailable,
  createLatestManifestPersistenceWriter,
  languageSelection,
  migrateSlotSelection,
  manifestAppsToReleaseByProvenance,
  manifestAppStorageIdentity,
  manifestSlotKindsForRefresh,
  matchingManifestSlotKind,
  migrateLegacyManifestDelivery,
  parseManifestSlotsSnapshot,
  sameManifestSlotSelection,
  shouldRestoreInterruptedReplacement,
  runAtomicSlotReplacement,
  selectionLabel,
  sharesRetainedLanguageFiles,
  stampSlotApps,
  isManifestSlotKind,
  MANIFEST_SLOT_KINDS,
  type ManifestSlotKind,
  type ManifestSlotSelection,
  type VersionedManifestPersistence,
  type SlotReplacementJournal,
} from './manifestSlots';
import * as FileSystem from 'expo-file-system/legacy';
import { getOrCreateCrUserId } from './userId';
import { getDeviceCountryCode } from './deviceLocale';
import { appLog } from './appLog';
import { t } from './i18n';
import { crashSetUserId } from './crashReporting';
import { setDataSyncDebugMode } from './crEvents/ingest';
import { emitContainerEvent } from './crEvents/containerEvents';
import { drainOutbox, getDroppedEvents, peekOutbox } from './crEvents/outbox';
import {
  isReportingAvailable,
  getReportingDisabledReason,
  shouldWarnReportingDisabled,
  ensureSignedIn,
  getLastServerAckAt,
} from './crEvents/firestore';
import { appVersion, updateStampContext } from './crEvents/stamps';
import { bookSecondsByLanguage } from './bookMinutes';
import { getFtmProgress, ftmLevelsCompleted } from './ftmProgress';
import { buildCoachSnapshot, encodeCoachQr } from './coachQr';
import {
  EMPTY_COACH_STORE,
  COACH_REFERRER_DONE_KEY,
  LIT_COACH_KEY,
  coachLinkFromParams,
  parseCoachStore,
  serializeCoachStore,
  withCoach,
  withoutCoach,
  type CoachDetails,
  type LitCoach,
  type LitCoachStore,
} from './litCoach';
import {
  flushContainerProfile,
  flushContainerProfileIfStale,
  type ProfileFlushContext,
  type AppUsageTotal,
  type UsageByDateEntry,
  registerChildFlushHooks,
  type ChildFlushEntry,
} from './crEvents/emit';
import {
  loadChildState,
  subscribeChildState,
  liveChildren,
  removedChildren,
  firstChildId,
  statsFor,
  moodFor,
  addChild as addChildToStore,
  removeChild as removeChildFromStore,
  setActiveChild as setActiveChildInStore,
  setChildAvatar as setChildAvatarInStore,
  setChildName as setChildNameInStore,
  childName,
  recordChildPlaySeconds,
  recordChildSession,
  recordChildAppUsage,
  recordParentAppUsage,
  PARENT_STATS_ID,
  markRemovedFlushed,
  setChildDailyEmitted,
  setChildLongestHabit,
  type ChildState,
  type ChildProfile,
  type ChildStats,
  type ChildMood,
} from './childProfiles';
import {
  childLanguageChoice,
  loadChildLanguages,
  saveChildLanguages,
  seedChildLanguages,
  slotForChildLanguage,
  type ChildLanguages,
} from './childLanguages';
import { habitStatus } from './habit';
import {
  OfflineProgress,
  type LanguageInstallStep,
  scanCurrentLocalApps,
  isGameCachedCurrent,
  packSignatureFor,
  appLayoutFor,
  deleteCachedApp,
  registerAppLayouts,
  unregisterAppLayout,
  unregisterAppLayouts,
  type AppLayout,
  type ContentPhase,
  getInstallRootsForApp,
} from './offlineGames';
import {
  createContentReplacementBackup,
  discardContentReplacementBackup,
  restoreContentReplacementBackup,
  type ContentReplacementBackup,
} from './contentReplacementBackup';
import {
  atReplacementCheckpoint,
  consumeSimulatedDiskFull,
  logReplacementEvent,
} from './replacementTestHooks';
import {
  downloadGamePackFiles,
  throwIfPackDownloadAborted,
  type PackDownloadAbortSignal,
} from './packDownload';
import {
  getBundledManifests,
  getBundledManifestsForSource,
  getBundledWebAppsForManifest,
  isBundledCurrentForApp,
} from './bundledContent';
import type {
  BucketSource,
  PreloadedManifestRole,
} from './bakerConfig';
import {
  buildPreloadedManifestChoices,
  type PreloadedManifestChoice,
} from './manifestPicker';
import {
  isServerFreeMode,
  loadServerFreeMode,
  persistServerFreeMode,
} from './serverFreeMode';
import {
  createListingRetryController,
  manifestListingRetryDecision,
} from './listingRetry';
import {
  isUseCmsBucket,
  loadUseCmsBucket,
  persistUseCmsBucket,
} from './contentBucket';
import { getInstallSource, InstallSource } from '../modules/installed-app';
import {
  captureInstallReferrerOnce,
  parseReferrerParams,
  type InstallReferrerRecord,
} from './installReferrer';
import { checkMilestones } from './milestones';
import { initAdTracking } from './adAttribution';

// ─── AsyncStorage keys ────────────────────────────────────────────────────────

const CACHED_APPS_KEY = '@curious_reader_cached_apps';
const TOTAL_USAGE_KEY = '@curious_reader_total_usage';
const TOTAL_SESSIONS_KEY = '@cr_total_sessions_v1';
// Child-only play aggregates (ad-conversion milestones). Time accrues only
// while the child home screen or a game WebView is focused; a session is
// counted each time the child area is entered (avatar tap / foreground into it).
const CHILD_PLAY_SECONDS_KEY = '@cr_child_play_seconds_v1';
const CHILD_SESSIONS_KEY = '@cr_child_sessions_v1';
const CHILD_USAGE_BY_DAY_KEY = '@cr_child_usage_by_day_v1';
const APP_USAGE_KEY = '@curious_reader_app_usage';
// v1 was Record<date, seconds>; v2 is Record<date, { seconds, sessions }> and
// keeps the FULL since-install history (no rolling-window prune).
const USAGE_BY_DAY_KEY = '@cr_usage_by_day_v2';
const USAGE_BY_DAY_KEY_V1 = '@cr_usage_by_day_v1';
const DATE_OF_INSTALL_KEY = '@cr_date_of_install_v1';
const COUNTRY_INSTALLED_KEY = '@cr_country_installed_v1';
const ONBOARDING_LEVEL_KEY = '@cr_onboarding_level_v1';
const DATA_SYNC_DEBUG_KEY = '@cr_data_sync_debug_v1';

// Weekly learning goal target (minutes). Centralised so the parent screen and
// any future settings UI agree on the same number.
export const WEEKLY_GOAL_MINUTES = 60;

// ─── Date helpers (local timezone) ────────────────────────────────────────────

function formatLocalDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// Returns 0..6 with Monday=0, Sunday=6 (matches the M T W T F S S column order).
function getMondayBasedIndex(d: Date): number {
  const js = d.getDay(); // 0=Sun..6=Sat
  return js === 0 ? 6 : js - 1;
}

// Human-readable per-app identity for the profile's app_usage_totals list.
// app_name is a slug (the engine, plus book slug when present) — never a
// numeric appId; language is the langCode ('english', 'zulu', …).
interface AppIdentity {
  app_name: string;
  language: string;
  /** A book (three-tier engine tile with a book slug), not a game. */
  isBook: boolean;
}

function buildAppIdentity(apps: WebApp[]): Record<number, AppIdentity> {
  const out: Record<number, AppIdentity> = {};
  for (const a of apps) {
    const book = a.bookSlug ? `-${a.bookSlug}` : '';
    out[a.appId] = {
      app_name: (a.engine ?? 'app') + book,
      language: a.langCode ?? '',
      isBook: !!a.bookSlug,
    };
  }
  return out;
}
const BLOCK_OUTSIDE_TRAFFIC_KEY = '@cr_block_outside_traffic_v1';
const OFFLINE_LANGS_KEY = '@cr_offline_langs_v1';
const PRIMARY_LANG_KEY = '@cr_primary_language';
const SECONDARY_LANG_KEY = '@cr_secondary_language';
const PRIMARY_MANIFEST_SLOT_KEY = '@cr_primary_manifest_slot_v2';
const SECONDARY_MANIFEST_SLOT_KEY = '@cr_secondary_manifest_slot_v2';
const CHILD_LANG_SLOT_KEY = '@cr_child_lang_slot'; // 'primary' | 'secondary'
export const MANIFEST_SLOTS_SNAPSHOT_KEY = '@cr_manifest_slots_v3';
export const SLOT_REPLACEMENT_JOURNAL_KEY = '@cr_slot_replacement_journal_v1';
// One-time cleanup marker for the removed face-recognition feature. When the
// cleanup has run, this key holds 'true' and we never touch the legacy keys
// or the faces/ directory again.
const FACE_CLEANUP_DONE_KEY = '@cr_face_cleanup_done_v1';
const LEGACY_FACE_PROFILES_KEY = '@curious_reader_face_profiles';
const LEGACY_FACE_RECOGNITION_KEY = '@cr_face_recognition_enabled';
const ONBOARDED_KEY = '@cr_onboarded_v1';
const PRIMARY_SELECTION_COMMITTED_KEY = '@cr_primary_selection_committed_v1';
// Developer-only "Alternate manifests" flag: when ON, `other`-type static
// manifests become selectable independently in either language slot.
const ALT_MANIFESTS_KEY = '@cr_alt_manifests_v1';
const CHILD_AVATAR_KEY = '@cr_child_avatar_v1';
// Longest per-phone habit run ever seen (never decreases; DEVSPEC §7B).
const HABIT_LONGEST_KEY = '@cr_habit_longest_v1';
const REMINDERS_ENABLED_KEY = '@cr_reminders_enabled_v1';
// Onboarding engagement signals (flushed into the consolidated user profile).
const ONBOARDING_VIDEO_PCT_KEY = '@cr_onboarding_video_pct_v1';

type PersistedSlotReplacementJournal = SlotReplacementJournal & {
  backup: ContentReplacementBackup;
};

function parseSlotReplacementJournal(
  raw: string | null,
): PersistedSlotReplacementJournal | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<PersistedSlotReplacementJournal>;
    if (
      value.version !== 1 ||
      (value.state !== 'acquiring' && value.state !== 'ready') ||
      !isManifestSlotKind(value.kind) ||
      !value.backup ||
      typeof value.backup.rootPath !== 'string' ||
      !Array.isArray(value.backup.entries)
    ) {
      return null;
    }
    return value as PersistedSlotReplacementJournal;
  } catch {
    return null;
  }
}
const ONBOARDING_COMMIT_KEY = '@cr_onboarding_commit_v1';

function activeContentSource(): BucketSource {
  return isUseCmsBucket() ? 'CMS' : 'PUBLIC';
}

function inferLegacyManifestDelivery(
  selection: Omit<ManifestSlotSelection, 'delivery' | 'source'>,
  fallbackSource: BucketSource,
): ManifestSlotSelection {
  const preloadedSources = (['PUBLIC', 'CMS'] as const).filter(
    (source) =>
      getBundledManifestsForSource(source).some(
        (manifest) =>
          manifest.id === selection.manifestId &&
          (manifest.type === 'other' ? 'other' : 'language') === selection.type,
      ) &&
      getBundledWebAppsForManifest(selection.manifestId, source).length > 0,
  );
  return migrateLegacyManifestDelivery(
    selection,
    fallbackSource,
    preloadedSources,
  );
}

function bundledChoiceForRole(
  role: PreloadedManifestRole,
): { selection: ManifestSlotSelection; apps: WebApp[] } | null {
  const choice = buildPreloadedManifestChoices(
    getBundledManifests().filter((manifest) => manifest.roles?.includes(role)),
    getBundledWebAppsForManifest,
  )[0];
  if (!choice) return null;
  return {
    selection: choice.selection,
    apps: getBundledWebAppsForManifest(
      choice.selection.manifestId,
      choice.source,
    ),
  };
}

function mergeBundledManifestListing(
  remote: ManifestListingEntry[],
  source: BucketSource,
): ManifestListingEntry[] {
  const byId = new Map(remote.map((entry) => [entry.id, entry]));
  for (const manifest of getBundledManifestsForSource(source)) {
    if (byId.has(manifest.id)) continue;
    byId.set(manifest.id, {
      id: manifest.id,
      type: manifest.type === 'other' ? 'other' : 'language',
      name: manifest.name,
      langCode: manifest.langCode ?? '',
      displayName: manifest.displayName || manifest.name,
      displayNameNative: manifest.displayName || manifest.name,
      devOnly: manifest.type === 'other',
      hasDevelopmentContent: false,
      entryCount: getBundledWebAppsForManifest(manifest.id, source).length,
      updatedAt: '',
    });
  }
  return [...byId.values()];
}

// ─── Types ────────────────────────────────────────────────────────────────────

interface AppUsageEntry {
  appId: number;
  title: string;
  totalSeconds: number;
  sessions: number; // game-level sessions (one per game open)
  lastUsed: number;
}

// Per-day usage bucket: seconds played and app-level sessions that day.
interface DayBucket {
  seconds: number;
  sessions: number;
}

type ManifestListingStatus = 'loading' | 'ready' | 'error';

interface ManifestListingState {
  source: BucketSource | null;
  status: ManifestListingStatus;
  error: string | null;
}

interface AppContextValue {
  webApps: WebApp[];
  filteredApps: WebApp[];
  languages: string[];
  selectedLanguage: string;
  isLoading: boolean;
  error: string | null;
  isOfflineFallback: boolean;
  lastSyncedAt: number | null;
  primaryLanguage: string;
  setPrimaryLanguage: (lang: string) => void;
  secondaryLanguage: string | null;
  setSecondaryLanguage: (lang: string | null) => void;
  /** The third language (DEVSPEC §14.1), or null. */
  tertiaryLanguage: string | null;
  selectedLanguageSlot: ManifestSlotKind;
  /** The slot each live child plays in, by child id (DEVSPEC §7A.5). */
  childLanguageSlots: Record<string, ManifestSlotKind>;
  /** Set the language one child plays in; nothing downloads. */
  setChildLanguageSlot: (childId: string, slot: ManifestSlotKind) => void;
  refresh: () => Promise<void>;
  manifestVersion: string;
  cachedAppIds: Set<number>;
  markAppCached: (appId: number) => void;
  totalUsageSeconds: number;
  totalUsageSessions: number;
  appUsageMap: Record<number, AppUsageEntry>;
  // `forParent`: a parent-targeted app opened from Parent home — its time is
  // the parent's, never a child's.
  startActivityTimer: (appId: number, title: string, forParent?: boolean) => void;
  stopActivityTimer: () => void;
  // Child-only play tracking (ad-conversion milestones). Called by the child
  // home screen and the game WebView on focus/blur.
  enterChildArea: () => void;
  exitChildArea: () => void;
  // Weekly learning goal (Mon..Sun, local timezone)
  weekTotalSeconds: number;
  weekDailySeconds: number[]; // length 7, index 0=Mon..6=Sun
  weekTodayIndex: number; // 0..6 (Mon..Sun); future days have no bar
  // Mood for the animated home-screen avatar, derived from recent daily play.
  avatarMood: 'excited' | 'impatient' | 'sleepy';
  weeklyGoalMinutes: number;
  crUserId: string;
  dataSyncDebug: boolean;
  setDataSyncDebug: (enabled: boolean) => void;
  blockOutsideTraffic: boolean;
  setBlockOutsideTraffic: (enabled: boolean) => void;
  availableManifests: ManifestListingEntry[];
  manifestListing: ManifestListingState;
  retryManifestListing: () => void;
  primaryManifest: ManifestSlotSelection | null;
  secondaryManifest: ManifestSlotSelection | null;
  tertiaryManifest: ManifestSlotSelection | null;
  primaryManifestApps: WebApp[];
  secondaryManifestApps: WebApp[];
  tertiaryManifestApps: WebApp[];
  setPrimaryManifest: (selection: ManifestSlotSelection) => Promise<void>;
  setSecondaryManifest: (selection: ManifestSlotSelection | null) => Promise<void>;
  replaceManifestSlot: (
    kind: ManifestSlotKind,
    selection: ManifestSlotSelection | null,
  ) => Promise<void>;
  cancelManifestSlotReplacement: () => void;
  preloadedManifestChoices: PreloadedManifestChoice[];
  hasCommittedPrimarySelection: boolean;
  isManifestSlotReplacementActive: boolean;
  /** Which language of a multi-language save is downloading, for the
   *  "Language 2 of 3: Zulu" line (UISPEC S1.1); null when not in one. */
  languageInstallStep: LanguageInstallStep | null;
  setLanguageInstallStep: (step: LanguageInstallStep | null) => void;
  downloadForManifestSlot: (
    kind: ManifestSlotKind,
    phase?: ContentPhase,
  ) => Promise<void>;
  // Developer-only reveal flag; alternate manifests still replace one slot.
  altManifestsEnabled: boolean;
  setAltManifestsEnabled: (enabled: boolean) => void;
  serverFreeMode: boolean;
  /** Platform-gated mode actually suppressing remote content access. */
  effectiveServerFreeMode: boolean;
  setServerFreeMode: (enabled: boolean) => void;
  // Developer-only "Use CMS bucket" switch (default OFF): selects which bucket
  // base URL all runtime content fetches resolve against — CMS bucket (ON) or
  // PUBLIC bucket (OFF). Mirrors lib/contentBucket.ts.
  useCmsBucket: boolean;
  setUseCmsBucket: (enabled: boolean) => void;
  // Offline / local game state
  isSettingUpOffline: boolean;
  offlineProgress: OfflineProgress | null;
  locallyAvailableAppIds: Set<number>;
  clearCachedAppsForLanguage: (lang: string) => Promise<void>;
  // Onboarding
  isOnboarded: boolean;
  markOnboarded: () => Promise<void>;
  // Last onboarding screen the user reached (stable slug), or 'all' once done.
  onboardingLevel: string;
  setOnboardingLevel: (level: string) => void;
  /**
   * Persist the onboarding level WITHOUT triggering a provider re-render.
   * Use this for the high-frequency journey sub-step writes so advancing a
   * screen doesn't re-render every AppContext consumer app-wide while the
   * background download/unzip is already contending for the JS thread.
   */
  persistOnboardingLevel: (level: string) => void;
  installSource: InstallSource;
  // Captured Play Install Referrer (campaign attribution); null until the
  // one-time capture resolves. Display-only in Settings → Debug.
  installReferrer: InstallReferrerRecord | null;
  installReferrerChecked: boolean;
  downloadForLanguage: (lang: string, phase?: ContentPhase) => Promise<void>;
  // Chosen child avatar (from onboarding). Persisted; null until picked.
  childAvatarId: string | null;
  setChildAvatar: (id: string) => Promise<void>;
  // Child profiles (DEVSPEC §7A, PRD R-22): one to four children per device.
  childProfiles: ChildProfile[]; // live children, creation order
  removedChildProfiles: ChildProfile[];
  activeChildId: string | null;
  /** The oldest profile ever created: owner of pre-R-22 game save data. */
  legacyOwnerChildId: string | null;
  childStatsById: Record<string, ChildStats>;
  childMoodById: Record<string, ChildMood>;
  selectChild: (childId: string) => Promise<void>;
  addChildProfile: (avatarId: string) => Promise<ChildProfile | null>;
  removeChildProfile: (childId: string) => Promise<boolean>;
  /** Set a child's name; an empty name restores the default "Child N" (DEVSPEC §7A.4). */
  renameChildProfile: (childId: string, name: string | null) => Promise<void>;
  /** Text for the visit code a Lit Coach scans (DEVSPEC §7C); null until the device id exists. */
  getCoachQrText: (options?: { shareNames?: boolean }) => Promise<string | null>;
  /** The family's Lit Coach (DEVSPEC §7D), or null: none set. */
  litCoach: LitCoach | null;
  /** False until the stored coach has been read; do not act on a coach link before then. */
  litCoachLoaded: boolean;
  /** Add a coach to a phone that has none; does nothing when a coach is set. */
  setLitCoach: (details: CoachDetails) => Promise<void>;
  removeLitCoach: () => Promise<void>;
  // Whether the parent opted into daily reminders during onboarding.
}

const AppContext = createContext<AppContextValue | null>(null);

// ─── Provider ─────────────────────────────────────────────────────────────────

export function AppProvider({ children }: { children: ReactNode }) {
  const [webApps, setWebApps] = useState<WebApp[]>([]);
  const [selectedLanguage, setSelectedLanguageState] = useState<string>('English - US');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [manifestVersion, setManifestVersion] = useState('');
  const [isOfflineFallback, setIsOfflineFallback] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [cachedAppIds, setCachedAppIds] = useState<Set<number>>(new Set());
  const [totalUsageSeconds, setTotalUsageSeconds] = useState(0);
  const [totalUsageSessions, setTotalUsageSessions] = useState(0);
  const [appUsageMap, setAppUsageMap] = useState<Record<number, AppUsageEntry>>({});
  // Per-day usage, keyed by 'YYYY-MM-DD' (local). Full since-install history.
  const [usageByDayMap, setUsageByDayMap] = useState<Record<string, DayBucket>>({});
  // Tracks "today" so the weekly chart recomputes when the app stays open across
  // midnight or a week boundary. Refreshed on AppState 'active' and on the 10s tick.
  const [currentDayKey, setCurrentDayKey] = useState<string>(() =>
    formatLocalDateKey(new Date()),
  );
  const [crUserId, setCrUserId] = useState<string>('');
  const [dataSyncDebug, setDataSyncDebugState] = useState<boolean>(false);
  // Default OFF (diagnostic tool): when ON, blocks ALL outgoing traffic from
  // cached game WebViews via the in-page CR-NetGuard JS shim and the native
  // onShouldStartLoadWithRequest fail-closed gate. Developers turn it ON in
  // Settings → Debug to verify a game makes no outside requests. (The CSP
  // baked in at extract time by patchGameHtml is unaffected by this toggle.)
  const [blockOutsideTraffic, setBlockOutsideTrafficState] = useState<boolean>(false);
  const [altManifestsEnabled, setAltManifestsEnabledState] = useState<boolean>(false);
  const [availableManifests, setAvailableManifests] = useState<ManifestListingEntry[]>([]);
  const [manifestListing, setManifestListing] = useState<ManifestListingState>({
    source: null,
    status: 'loading',
    error: null,
  });
  const [primaryManifest, setPrimaryManifestState] = useState<ManifestSlotSelection | null>(null);
  const [secondaryManifest, setSecondaryManifestState] = useState<ManifestSlotSelection | null>(null);
  const [primaryManifestApps, setPrimaryManifestApps] = useState<WebApp[]>([]);
  const [secondaryManifestApps, setSecondaryManifestApps] = useState<WebApp[]>([]);
  const [tertiaryManifest, setTertiaryManifestState] = useState<ManifestSlotSelection | null>(null);
  const [tertiaryManifestApps, setTertiaryManifestApps] = useState<WebApp[]>([]);
  // Server-Free Mode (default OFF): when on, suppress every call to the
  // content server and run entirely from cache / bundled (APK-baked) content. Mirrors the
  // module-level flag in lib/serverFreeMode.ts so non-React code can read it.
  const [serverFreeMode, setServerFreeModeState] = useState<boolean>(false);
  // Fresh installs always target PUBLIC; an explicit staff choice hydrates
  // from storage before the first manifest fetch.
  const [useCmsBucket, setUseCmsBucketState] = useState<boolean>(false);
  const [primaryLanguage, setPrimaryLanguageState] = useState<string>('English - US');
  const [secondaryLanguage, setSecondaryLanguageState] = useState<string | null>(null);
  const [tertiaryLanguage, setTertiaryLanguageState] = useState<string | null>(null);
  const [selectedLanguageSlot, setSelectedLanguageSlotState] =
    useState<ManifestSlotKind>('primary');
  const [isOnboarded, setIsOnboarded] = useState<boolean>(false);
  const [hasCommittedPrimarySelection, setHasCommittedPrimarySelection] =
    useState(false);
  const [
    isManifestSlotReplacementActive,
    setIsManifestSlotReplacementActive,
  ] = useState(false);
  const [onboardingLevel, setOnboardingLevelState] = useState<string>('');
  const [childAvatarId, setChildAvatarId] = useState<string | null>(null);
  const [childState, setChildState] = useState<ChildState | null>(null);
  const childStateRef = useRef<ChildState | null>(null);
  // The language each child plays in (DEVSPEC §7A.5). Null until read.
  const [childLanguages, setChildLanguages] = useState<ChildLanguages>({});
  const childLanguagesRef = useRef<ChildLanguages | null>(null);
  const activeForParentRef = useRef(false);
  const deviceLongestHabitRef = useRef(0);
  useEffect(() => {
    registerChildFlushHooks({
      onRemovedFlushed: markRemovedFlushed,
      onChildDailyEmitted: setChildDailyEmitted,
    });
    return subscribeChildState((next) => {
      childStateRef.current = next;
      setChildState(next);
      // The single-avatar surfaces (profile screen with one child) follow the
      // active child.
      const active = next.children.find((c) => c.id === next.activeChildId);
      setChildAvatarId(active?.avatarId ?? null);
    });
  }, []);
  // Install source. Read once at boot — cheap, but no need to repeat.
  // Always 'unknown' on iOS / web. On Android, 'play' for Play Store
  // installs, 'sideload' for everything else (QuickShare, Files, browser, adb).
  const [installSource] = useState<InstallSource>(() => getInstallSource());
  // Install referrer (campaign attribution). Captured once per install,
  // fire-and-forget; the ref mirrors state so profile flushes from timers /
  // AppState handlers see the freshest value without stale closures.
  const [installReferrer, setInstallReferrer] = useState<InstallReferrerRecord | null>(null);
  // True once the one-time Play install referrer read has answered (or
  // failed). Onboarding waits briefly for this when no language is baked in.
  const [installReferrerChecked, setInstallReferrerChecked] = useState(false);
  const installReferrerRef = useRef<InstallReferrerRecord | null>(null);
  // The family's Lit Coach (DEVSPEC §7D). The ref mirrors state for the same
  // reason as the referrer: flushes and the visit code read it without waiting
  // for a render.
  const [litCoachStore, setLitCoachStore] = useState<LitCoachStore>(EMPTY_COACH_STORE);
  const litCoachStoreRef = useRef<LitCoachStore>(EMPTY_COACH_STORE);
  const [litCoachLoaded, setLitCoachLoaded] = useState(false);

  // Offline / local game state
  const [isSettingUpOffline, setIsSettingUpOffline] = useState(false);
  const [offlineProgress, setOfflineProgress] = useState<OfflineProgress | null>(null);
  const [languageInstallStep, setLanguageInstallStep] =
    useState<LanguageInstallStep | null>(null);
  const [locallyAvailableAppIds, setLocallyAvailableAppIds] = useState<Set<number>>(new Set());

  const setupInProgressRef = useRef(false);
  const childLangSlotRef = useRef<ManifestSlotKind>('primary');
  const sessionStartRef = useRef<number>(Date.now());
  const activeAppIdRef = useRef<number | null>(null);
  const activeAppTitleRef = useRef<string>('');
  const activityStartRef = useRef<number | null>(null);
  const hydratedRef = useRef(false);
  const hasCommittedPrimarySelectionRef = useRef(false);

  // ─── Profile-flush freshness refs ─────────────────────────────────────────
  // The container profile is flushed fire-and-forget from timers / AppState
  // handlers. Reading React state there would capture stale closures, so we
  // mirror everything the flush needs into refs (aggregates are written inside
  // their setState updaters for background-flush freshness; read-mostly values
  // are synced by an effect below).
  const totalUsageSecondsRef = useRef(0);
  const totalUsageSessionsRef = useRef(0);
  const appUsageMapRef = useRef<Record<number, AppUsageEntry>>({});
  const usageByDayMapRef = useRef<Record<string, DayBucket>>({});
  const primaryLanguageRef = useRef<string>('English - US');
  const secondaryLanguageRef = useRef<string | null>(null);
  const webAppsRef = useRef<WebApp[]>([]);
  const onboardingLevelRef = useRef<string>('');
  const appIdentityRef = useRef<Record<number, AppIdentity>>({});
  const dateOfInstallRef = useRef<string | null>(null);
  const countryInstalledRef = useRef<string | null>(null);
  // Debounce app-level session starts so a quick background→foreground bounce
  // (or launch immediately followed by an 'active' event) is not over-counted.
  const lastSessionAtRef = useRef(0);
  // ─── Child-only play tracking (ad-conversion milestones) ─────────────────
  // Active while the child home screen or a game WebView is focused. Seconds
  // and sessions are persisted separately from the container-wide totals.
  const childPlaySecondsRef = useRef(0);
  const childSessionsRef = useRef(0);
  const childUsageByDayRef = useRef<Record<string, DayBucket>>({});
  const childActiveRef = useRef(false);
  const childPlayStartRef = useRef<number | null>(null);
  const childExitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastChildSessionAtRef = useRef(0);
  // Child screen focused before hydration finished — replayed once hydrated so
  // pre-hydration time is never counted and the session is not missed.
  const childPendingEnterRef = useRef(false);
  // Onboarding engagement signals — null until the user reaches that step.
  // The intro video and the commitment question were removed from onboarding
  // (PRD R-17, v1.29). Installs that answered them keep reporting the stored
  // values; new installs report null.
  const onboardingVideoPctRef = useRef<number | null>(null);
  const onboardingCommitRef = useRef<string | null>(null);
  const remindersChoiceRef = useRef<boolean | null>(null);

  useEffect(() => {
    primaryLanguageRef.current = primaryLanguage;
    secondaryLanguageRef.current = secondaryLanguage;
    webAppsRef.current = webApps;
    // NOTE: onboardingLevelRef is intentionally NOT synced here. It is the
    // canonical source for the level (setOnboardingLevel, persistOnboardingLevel
    // and loadData all write it directly). Re-syncing it from `onboardingLevel`
    // state on every render would clobber the ref-only writes made by
    // persistOnboardingLevel (used for the high-frequency journey step writes),
    // reverting analytics to a stale level.
  });

  // ─── Usage tracking ───────────────────────────────────────────────────────

  const persistTotalUsage = useCallback(async (seconds: number) => {
    try {
      await AsyncStorage.setItem(TOTAL_USAGE_KEY, String(seconds));
    } catch {}
  }, []);

  const persistAppUsage = useCallback(async (map: Record<number, AppUsageEntry>) => {
    try {
      await AsyncStorage.setItem(APP_USAGE_KEY, JSON.stringify(map));
    } catch {}
  }, []);

  const persistUsageByDay = useCallback(async (map: Record<string, DayBucket>) => {
    try {
      await AsyncStorage.setItem(USAGE_BY_DAY_KEY, JSON.stringify(map));
    } catch {}
  }, []);

  const persistTotalSessions = useCallback(async (sessions: number) => {
    try {
      await AsyncStorage.setItem(TOTAL_SESSIONS_KEY, String(sessions));
    } catch {}
  }, []);

  const flushTotalTime = useCallback(() => {
    if (!hydratedRef.current) return;
    const now = Date.now();
    const elapsed = Math.floor((now - sessionStartRef.current) / 1000);
    if (elapsed > 0) {
      setTotalUsageSeconds((prev) => {
        const next = prev + elapsed;
        totalUsageSecondsRef.current = next;
        persistTotalUsage(next);
        return next;
      });
      sessionStartRef.current = now;
    }
  }, [persistTotalUsage]);

  const flushActivityTime = useCallback(() => {
    if (!hydratedRef.current) return;
    if (activeAppIdRef.current !== null && activityStartRef.current !== null) {
      const now = Date.now();
      const elapsed = Math.floor((now - activityStartRef.current) / 1000);
      if (elapsed > 0) {
        const appId = activeAppIdRef.current;
        const title = activeAppTitleRef.current;
        setAppUsageMap((prev) => {
          const existing =
            prev[appId] || { appId, title, totalSeconds: 0, sessions: 0, lastUsed: 0 };
          const next = {
            ...prev,
            [appId]: {
              ...existing,
              title,
              totalSeconds: existing.totalSeconds + elapsed,
              lastUsed: now,
            },
          };
          appUsageMapRef.current = next;
          persistAppUsage(next);
          return next;
        });
        if (activeForParentRef.current) recordParentAppUsage(appId, title, elapsed, 0);
        else recordChildAppUsage(appId, title, elapsed, 0);
        // Also bucket the elapsed seconds into today's day total. We attribute
        // the entire chunk to the current local day; chunks that span midnight
        // are rare in practice (flushes happen on every backgrounding) and the
        // small mis-attribution is acceptable.
        const todayKey = formatLocalDateKey(new Date(now));
        setUsageByDayMap((prev) => {
          const bucket = prev[todayKey] ?? { seconds: 0, sessions: 0 };
          const next = {
            ...prev,
            [todayKey]: { ...bucket, seconds: bucket.seconds + elapsed },
          };
          usageByDayMapRef.current = next;
          persistUsageByDay(next);
          return next;
        });
        activityStartRef.current = now;
      }
    }
  }, [persistAppUsage, persistUsageByDay]);

  // Count one app-level "session": +1 total_usage_sessions and +1 to today's
  // usage_by_date sessions. Called once per launch (after hydration) and on
  // each foreground transition, debounced so a launch-then-'active' bounce or a
  // rapid background↔foreground toggle is not double-counted.
  const noteAppSessionStart = useCallback(() => {
    if (!hydratedRef.current) return;
    const now = Date.now();
    if (now - lastSessionAtRef.current < 1500) return;
    lastSessionAtRef.current = now;
    setTotalUsageSessions((prev) => {
      const next = prev + 1;
      totalUsageSessionsRef.current = next;
      persistTotalSessions(next);
      return next;
    });
    const todayKey = formatLocalDateKey(new Date(now));
    setUsageByDayMap((prev) => {
      const bucket = prev[todayKey] ?? { seconds: 0, sessions: 0 };
      const next = {
        ...prev,
        [todayKey]: { ...bucket, sessions: bucket.sessions + 1 },
      };
      usageByDayMapRef.current = next;
      persistUsageByDay(next);
      return next;
    });
  }, [persistTotalSessions, persistUsageByDay]);

  // ─── Child-only play tracking ─────────────────────────────────────────────
  // Milestone signals (play_10_min, play_sessions_3, …) must count only real
  // child play: time on the child home screen or inside a game WebView, and
  // sessions only when the child area is entered (avatar tap / foreground).

  const flushChildPlayTime = useCallback(() => {
    if (!hydratedRef.current) return;
    if (!childActiveRef.current || childPlayStartRef.current === null) return;
    const now = Date.now();
    const elapsed = Math.floor((now - childPlayStartRef.current) / 1000);
    if (elapsed > 0) {
      childPlaySecondsRef.current += elapsed;
      childPlayStartRef.current = now;
      AsyncStorage.setItem(CHILD_PLAY_SECONDS_KEY, String(childPlaySecondsRef.current)).catch(() => {});
      // Bucket into the child-only day map (drives habit_4_days_week).
      const todayKey = formatLocalDateKey(new Date(now));
      const bucket = childUsageByDayRef.current[todayKey] ?? { seconds: 0, sessions: 0 };
      childUsageByDayRef.current = {
        ...childUsageByDayRef.current,
        [todayKey]: { ...bucket, seconds: bucket.seconds + elapsed },
      };
      AsyncStorage.setItem(CHILD_USAGE_BY_DAY_KEY, JSON.stringify(childUsageByDayRef.current)).catch(() => {});
      // Same seconds onto the active child's own stats (§7A.3); the keys
      // above stay the device-wide totals that feed milestones/notifications.
      recordChildPlaySeconds(elapsed, todayKey);
    }
  }, []);

  const noteChildSessionStart = useCallback(() => {
    const now = Date.now();
    if (now - lastChildSessionAtRef.current < 1500) return;
    lastChildSessionAtRef.current = now;
    childSessionsRef.current += 1;
    AsyncStorage.setItem(CHILD_SESSIONS_KEY, String(childSessionsRef.current)).catch(() => {});
    const todayKey = formatLocalDateKey(new Date(now));
    const bucket = childUsageByDayRef.current[todayKey] ?? { seconds: 0, sessions: 0 };
    childUsageByDayRef.current = {
      ...childUsageByDayRef.current,
      [todayKey]: { ...bucket, sessions: bucket.sessions + 1 },
    };
    AsyncStorage.setItem(CHILD_USAGE_BY_DAY_KEY, JSON.stringify(childUsageByDayRef.current)).catch(() => {});
    recordChildSession(todayKey);
    void checkMilestones({
      totalSessions: childSessionsRef.current,
      totalPlaySeconds: childPlaySecondsRef.current,
      usageByDay: childUsageByDayRef.current,
    });
  }, []);

  // Called by the child home screen and the game WebView on focus. A brief
  // blur while navigating between the two must not end the play session, so
  // exits are applied on a short delay that a following focus cancels.
  const enterChildArea = useCallback(() => {
    if (childExitTimerRef.current) {
      clearTimeout(childExitTimerRef.current);
      childExitTimerRef.current = null;
    }
    if (!hydratedRef.current) {
      // Too early: defer until hydration completes (replayed in loadData) so
      // pre-hydration time never accrues and the session is still counted.
      childPendingEnterRef.current = true;
      return;
    }
    if (!childActiveRef.current) {
      childActiveRef.current = true;
      childPlayStartRef.current = Date.now();
      noteChildSessionStart();
    }
  }, [noteChildSessionStart]);

  const exitChildArea = useCallback(() => {
    childPendingEnterRef.current = false;
    if (childExitTimerRef.current) clearTimeout(childExitTimerRef.current);
    childExitTimerRef.current = setTimeout(() => {
      childExitTimerRef.current = null;
      flushChildPlayTime();
      childActiveRef.current = false;
      childPlayStartRef.current = null;
    }, 1000);
  }, [flushChildPlayTime]);

  // Assemble the consolidated per-install profile snapshot from the freshness
  // refs. Pure/synchronous so it can be called from fire-and-forget flushes.
  const buildProfileContext = useCallback((): ProfileFlushContext => {
    // Fold any in-progress child play into the ref before snapshotting, so a
    // flush that happens mid-session reports up-to-date child numbers.
    flushChildPlayTime();
    const apps = webAppsRef.current;
    const langCodeFor = (displayLang: string | null): string | null => {
      if (!displayLang) return null;
      const found = apps.find((a) => a.language === displayLang && a.langCode);
      return found?.langCode ?? null;
    };
    const identity = appIdentityRef.current;
    const toAppTotals = (
      usage: Record<number, { appId: number; totalSeconds: number; sessions?: number }>,
    ): AppUsageTotal[] =>
      Object.values(usage).map((e) => {
        const ident = identity[e.appId];
        return {
          app_name: ident?.app_name ?? String(e.appId),
          language: ident?.language ?? '',
          isBook: ident?.isBook ?? false,
          seconds: e.totalSeconds,
          sessions: e.sessions ?? 0,
        };
      });
    const appUsageTotals: AppUsageTotal[] = toAppTotals(appUsageMapRef.current);
    // Per-child shares (§7A, §15.3): every live child, plus a removed child
    // until its record carrying removed_at has been handed to the flush.
    const cs = childStateRef.current;
    const childEntries: ChildFlushEntry[] | undefined = cs
      ? cs.children
          .filter((c) => !c.removedAt || !c.removedFlushed)
          .map((c) => {
            const st = statsFor(cs, c.id);
            // Per-child habit (§7B); a removed child's record is frozen.
            const habit = c.removedAt
              ? null
              : habitStatus(st.usageByDay, new Date(), st.longestHabitDays ?? 0);
            if (habit && habit.longestHabitDays > (st.longestHabitDays ?? 0)) {
              setChildLongestHabit(c.id, habit.longestHabitDays);
            }
            return {
              habit,
              childId: c.id,
              avatar: c.avatarId,
              createdAt: c.createdAt ?? null,
              removedAt: c.removedAt ?? null,
              usageSeconds: st.playSeconds,
              usageSessions: st.sessions,
              appUsageTotals: toAppTotals(st.appUsage),
              usageByDate: Object.keys(st.usageByDay)
                .sort()
                .map((date) => ({
                  date,
                  seconds: st.usageByDay[date].seconds,
                  sessions: st.usageByDay[date].sessions,
                })),
              dailyEmitted: st.dailyEmitted ?? null,
            };
          })
      : undefined;
    // usage_by_date reports CHILD activity only (child home + games) — parent
    // screens (settings, parent home, onboarding) are excluded. Parent time is
    // still visible via parentUsageSeconds below.
    const dayMap = childUsageByDayRef.current;
    // Per-phone habit (§7B): the rule over ALL children's play on this device.
    const deviceHabit = habitStatus(dayMap, new Date(), deviceLongestHabitRef.current);
    if (deviceHabit.longestHabitDays > deviceLongestHabitRef.current) {
      deviceLongestHabitRef.current = deviceHabit.longestHabitDays;
      AsyncStorage.setItem(HABIT_LONGEST_KEY, String(deviceHabit.longestHabitDays)).catch(() => {});
    }
    const usageByDate: UsageByDateEntry[] = Object.keys(dayMap)
      .sort()
      .map((date) => ({
        date,
        seconds: dayMap[date].seconds,
        sessions: dayMap[date].sessions,
      }));
    return {
      // The manifest slot selection carries the authoritative langCode; the
      // display-name match is only a fallback. Matching display names alone
      // broke when the default primary label ('English - US') didn't equal the
      // manifest's display language ('English') — found on the first v2 device
      // pass as primary_lang: null (which in turn skipped the FTM
      // max_level_completed lookup).
      primaryLang:
        primaryManifestRef.current?.langCode || langCodeFor(primaryLanguageRef.current),
      secondaryLang:
        secondaryManifestRef.current?.langCode || langCodeFor(secondaryLanguageRef.current),
      tertiaryLang:
        tertiaryManifestRef.current?.langCode ||
        langCodeFor(tertiaryManifestRef.current?.displayName ?? null),
      countryCurrent: getDeviceCountryCode(),
      dateOfInstall: dateOfInstallRef.current,
      countryInstalled: countryInstalledRef.current,
      onboardingLevel: onboardingLevelRef.current,
      onboardingVideoPct: onboardingVideoPctRef.current,
      onboardingCommitChoice: onboardingCommitRef.current,
      remindersOptIn: remindersChoiceRef.current,
      // Parent = container total minus child-area share (clamped at 0 —
      // sessions use different triggers so the subtraction can undershoot).
      parentUsageSeconds: Math.max(
        0,
        totalUsageSecondsRef.current - childPlaySecondsRef.current,
      ),
      parentUsageSessions: Math.max(
        0,
        totalUsageSessionsRef.current - childSessionsRef.current,
      ),
      childUsageSeconds: childPlaySecondsRef.current,
      childUsageSessions: childSessionsRef.current,
      appUsageTotals,
      usageByDate,
      children: childEntries,
      legacyFtmOwnerId: cs ? firstChildId(cs) : null,
      habit: deviceHabit,
      parentAppUsageTotals: cs ? toAppTotals(statsFor(cs, PARENT_STATS_ID).appUsage) : [],
      installSource,
      installReferrer: installReferrerRef.current,
      litCoach: {
        id: litCoachStoreRef.current.coach?.id ?? null,
        setAt: litCoachStoreRef.current.coach?.setAt ?? null,
        previousId: litCoachStoreRef.current.previousId,
        changedAt: litCoachStoreRef.current.changedAt,
      },
    };
  }, [flushChildPlayTime, installSource]);

  // ---- Lit Coach (DEVSPEC §7D) ---------------------------------------------
  const saveLitCoachStore = useCallback(async (next: LitCoachStore) => {
    litCoachStoreRef.current = next;
    setLitCoachStore(next);
    try {
      await AsyncStorage.setItem(LIT_COACH_KEY, serializeCoachStore(next));
    } catch {}
  }, []);

  const setLitCoach = useCallback(
    async (details: CoachDetails) => {
      const before = litCoachStoreRef.current;
      const next = withCoach(before, details, new Date());
      if (next === before) return; // a coach is already set
      await saveLitCoachStore(next);
      // Reported at once; after a removal the old coach's id rides along so
      // the roster can tell that coach (DEVSPEC §7D.5).
      flushContainerProfile(buildProfileContext());
    },
    [buildProfileContext, saveLitCoachStore],
  );

  const removeLitCoach = useCallback(async () => {
    const next = withoutCoach(litCoachStoreRef.current, new Date());
    if (next === litCoachStoreRef.current) return;
    await saveLitCoachStore(next);
    flushContainerProfile(buildProfileContext());
  }, [buildProfileContext, saveLitCoachStore]);

  useEffect(() => {
    AsyncStorage.getItem(LIT_COACH_KEY)
      .then((text) => {
        const store = parseCoachStore(text);
        litCoachStoreRef.current = store;
        setLitCoachStore(store);
      })
      .catch(() => {})
      .finally(() => setLitCoachLoaded(true));
  }, []);

  // A coach link that led to this install (DEVSPEC §7D.6): its parameters
  // come through the Play install referrer. Taken once, silently, and only
  // onto a phone with no coach.
  useEffect(() => {
    if (!litCoachLoaded || !installReferrer?.raw) return;
    const link = coachLinkFromParams(parseReferrerParams(installReferrer.raw));
    if (!link) return;
    let cancelled = false;
    (async () => {
      try {
        if ((await AsyncStorage.getItem(COACH_REFERRER_DONE_KEY)) === '1') return;
        await AsyncStorage.setItem(COACH_REFERRER_DONE_KEY, '1');
      } catch {
        return;
      }
      if (cancelled || litCoachStoreRef.current.coach) return;
      appLog('COACH', `coach ${link.coach.id} taken from the install referrer`);
      await setLitCoach(link.coach);
    })();
    return () => {
      cancelled = true;
    };
  }, [installReferrer, litCoachLoaded, setLitCoach]);

  // Text for the Settings QR code a Lit Coach scans (DEVSPEC §7C): the phone's
  // id plus a snapshot of use and of each live child's progress, read from the
  // same refs the summary flush reports from so the two always agree.
  const getCoachQrText = useCallback(async (options?: { shareNames?: boolean }): Promise<string | null> => {
    const deviceId = crUserId;
    if (!deviceId) return null;
    const ctx = buildProfileContext();
    const cs = childStateRef.current;
    const legacyOwner = cs ? firstChildId(cs) : null;
    const identity = appIdentityRef.current;
    const ftmLevel = async (lang: string | null, childId: string): Promise<number | null> => {
      if (!lang) return null;
      try {
        const own = ftmLevelsCompleted(await getFtmProgress(lang, childId));
        if (own > 0 || childId !== legacyOwner) return own;
        // Progress saved before child profiles existed belongs to the first child.
        return ftmLevelsCompleted(await getFtmProgress(lang));
      } catch {
        return 0;
      }
    };
    const children = [];
    for (const c of cs ? liveChildren(cs) : []) {
      const st = statsFor(cs!, c.id);
      // Seconds in books per language slot: the Books rows of Parent home.
      const bookSeconds = bookSecondsByLanguage(
        Object.values(st.appUsage),
        identity,
        ctx.primaryLang,
        ctx.secondaryLang,
      );
      children.push({
        id: c.id,
        name: childName(c),
        avatar: c.avatarId,
        createdAt: c.createdAt ?? null,
        playSeconds: st.playSeconds,
        sessions: st.sessions,
        usageByDay: st.usageByDay,
        habit: habitStatus(st.usageByDay, new Date(), st.longestHabitDays ?? 0),
        bookSecondsPrimary: bookSeconds.primary,
        bookSecondsSecondary: bookSeconds.secondary,
        ftmLevelPrimary: await ftmLevel(ctx.primaryLang, c.id),
        ftmLevelSecondary: await ftmLevel(ctx.secondaryLang, c.id),
      });
    }
    const [waiting, dropped, lastUploadAt] = await Promise.all([
      peekOutbox().then((q) => q.length).catch(() => 0),
      getDroppedEvents().then((d) => d.total).catch(() => 0),
      getLastServerAckAt().catch(() => null),
    ]);
    return encodeCoachQr(
      buildCoachSnapshot({
        deviceId,
        now: new Date(),
        appVersion: appVersion(),
        dateOfInstall: ctx.dateOfInstall,
        primaryLang: ctx.primaryLang,
        secondaryLang: ctx.secondaryLang,
        lastUploadAt,
        eventsWaiting: waiting,
        eventsDropped: dropped,
        parentSeconds: ctx.parentUsageSeconds,
        parentSessions: ctx.parentUsageSessions,
        habit: ctx.habit ?? { inHabit: false, daysInHabit: 0, longestHabitDays: 0 },
        coachId: litCoachStoreRef.current.coach?.id ?? null,
        shareNames: options?.shareNames !== false,
        children,
      }),
    );
  }, [buildProfileContext, crUserId]);

  useEffect(() => {
    const handleAppState = (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        sessionStartRef.current = Date.now();
        if (activeAppIdRef.current !== null) {
          activityStartRef.current = Date.now();
        }
        // Foreground = a new app session (debounced inside noteAppSessionStart).
        noteAppSessionStart();
        // If the app foregrounds while a child screen is focused, resume the
        // child play clock and count a new child session (debounced).
        if (childActiveRef.current) {
          childPlayStartRef.current = Date.now();
          noteChildSessionStart();
        }
        // Date may have changed while we were backgrounded (or never been
        // updated). setState is a no-op if the key is unchanged.
        const todayKey = formatLocalDateKey(new Date());
        setCurrentDayKey((prev) => (prev === todayKey ? prev : todayKey));
        // Foreground is a delivery opportunity: try to drain the session-event
        // outbox (no-op offline; entries stay queued until server ack).
        void drainOutbox();
      } else if (nextState === 'background' || nextState === 'inactive') {
        flushTotalTime();
        flushActivityTime();
        // Stop the child play clock while backgrounded (the screen stays
        // focused, so childActiveRef stays true and resumes on 'active').
        flushChildPlayTime();
        childPlayStartRef.current = null;
        // Persist the latest usage aggregates before the process may be killed.
        // Coalesced so rapid foreground/background toggles don't spam writes.
        flushContainerProfileIfStale(buildProfileContext(), 60000);
      }
    };
    const sub = AppState.addEventListener('change', handleAppState);
    return () => {
      flushTotalTime();
      flushActivityTime();
      sub.remove();
    };
  }, [flushTotalTime, flushActivityTime, flushChildPlayTime, noteAppSessionStart, noteChildSessionStart, buildProfileContext]);

  // Periodic container-usage flush (~15 min) while foregrounded. These are
  // cumulative running totals flushed with `replace`, so an occasional cadence
  // is fine and keeps local/server/BigQuery write volume low.
  useEffect(() => {
    const interval = setInterval(() => {
      flushContainerProfile(buildProfileContext());
    }, 15 * 60 * 1000);
    return () => clearInterval(interval);
  }, [buildProfileContext]);

  // Day-rollover flush: when the local calendar day changes, re-flush so the
  // usage_by_date history in Firestore advances. Skip the initial mount (no
  // rollover has happened yet).
  const dayRolloverInitRef = useRef(false);
  useEffect(() => {
    if (!dayRolloverInitRef.current) {
      dayRolloverInitRef.current = true;
      return;
    }
    flushContainerProfile(buildProfileContext());
  }, [currentDayKey, buildProfileContext]);

  // Kick off anonymous Firebase sign-in as early as possible so an
  // authenticated identity exists before the first Firestore write (production
  // rules require request.auth != null). No-op on web / Expo Go and idempotent.
  useEffect(() => {
    void ensureSignedIn();
    // Initialise ad-conversion SDKs (Firebase Analytics is ready implicitly;
    // this boots the Facebook SDK in Limited Data Use mode, identifier-free —
    // no ATT prompt, ever). No-op on web / Expo Go.
    void initAdTracking();
    // One-time Play Install Referrer capture (fire-and-forget, never blocks
    // first launch). Resolves instantly from storage on later launches.
    captureInstallReferrerOnce()
      .then((rec) => {
        installReferrerRef.current = rec;
        setInstallReferrer(rec);
      })
      .catch(() => {})
      .finally(() => setInstallReferrerChecked(true));
  }, []);

  // Keep the reporting stamps (country, language, install source, campaign)
  // current from launch, so a session event recorded before the first summary
  // flush of a launch is stamped the same way as every later one. The flush
  // refreshes the same values again (and the child id) when it runs.
  useEffect(() => {
    const language =
      primaryManifest?.langCode ||
      webApps.find((a) => a.language === primaryLanguage && a.langCode)?.langCode ||
      null;
    updateStampContext({
      country: getDeviceCountryCode(),
      language,
      installSource,
      installReferrer,
    });
  }, [installReferrer, installSource, primaryLanguage, primaryManifest, webApps]);

  // One-time, per-launch warning when usage reporting is unavailable (Expo Go
  // or web). On native we alert; on web we only log (web is a dev convenience).
  // A build made with EXPO_PUBLIC_FIRESTORE_SYNC=off is intentional, so it only
  // logs — parents never see an alert for an operator decision.
  useEffect(() => {
    if (isReportingAvailable() || !shouldWarnReportingDisabled()) return;
    const reason = getReportingDisabledReason();
    if (reason === 'build-flag') {
      appLog('CR_EVENT', 'reporting disabled (EXPO_PUBLIC_FIRESTORE_SYNC=off) — usage data will not sync');
      return;
    }
    if (reason === 'unconfigured') {
      appLog('CR_EVENT', 'reporting disabled (telemetry config placeholders) — usage data will not sync');
      return;
    }
    if (Platform.OS === 'web') {
      appLog('CR_EVENT', 'reporting disabled (web) — usage data will not sync');
      return;
    }
    Alert.alert(
      'Usage reporting disabled',
      'Running in Expo Go — usage data reporting is disabled. Use a dev-client / production build to capture and sync data.',
    );
  }, []);

  useEffect(() => {
    const interval = setInterval(() => {
      flushTotalTime();
      flushActivityTime();
      // Cheap day-rollover detection: this is the only thing that keeps the
      // weekly chart fresh when the app is open across local midnight.
      const todayKey = formatLocalDateKey(new Date());
      setCurrentDayKey((prev) => (prev === todayKey ? prev : todayKey));
      // Ad-conversion milestones: evaluate the cumulative-time / session /
      // habit thresholds against the freshly-flushed CHILD-ONLY aggregates
      // (time on the child home screen or in a game; sessions = child-area
      // entries). Each milestone fires at most once per install (persisted
      // inside the engine), so calling on every tick is cheap and idempotent.
      flushChildPlayTime();
      if (hydratedRef.current) {
        void checkMilestones({
          totalPlaySeconds: childPlaySecondsRef.current,
          totalSessions: childSessionsRef.current,
          usageByDay: childUsageByDayRef.current,
        });
      }
    }, 10000);
    return () => clearInterval(interval);
  }, [flushTotalTime, flushActivityTime, flushChildPlayTime]);

  const startActivityTimer = useCallback(
    (appId: number, title: string, forParent = false) => {
      // First-ever game open crosses the begin_play ad-conversion milestone
      // (fires once per install; subsequent calls are no-ops). A parent
      // opening a parent app is not child play.
      if (!forParent) void checkMilestones({ gameOpened: true });
      flushActivityTime();
      activeForParentRef.current = forParent;
      activeAppIdRef.current = appId;
      activeAppTitleRef.current = title;
      activityStartRef.current = Date.now();
      // Opening a game counts as one game-level session for that app.
      setAppUsageMap((prev) => {
        const existing =
          prev[appId] || { appId, title, totalSeconds: 0, sessions: 0, lastUsed: 0 };
        const next = {
          ...prev,
          [appId]: {
            ...existing,
            title,
            sessions: (existing.sessions ?? 0) + 1,
            lastUsed: Date.now(),
          },
        };
        appUsageMapRef.current = next;
        persistAppUsage(next);
        return next;
      });
      if (forParent) recordParentAppUsage(appId, title, 0, 1);
      else recordChildAppUsage(appId, title, 0, 1);
    },
    [flushActivityTime, persistAppUsage],
  );

  const stopActivityTimer = useCallback(() => {
    flushActivityTime();
    activeAppIdRef.current = null;
    activeAppTitleRef.current = '';
    activityStartRef.current = null;
  }, [flushActivityTime]);

  const setDataSyncDebug = useCallback((enabled: boolean) => {
    setDataSyncDebugState(enabled);
    setDataSyncDebugMode(enabled);
    AsyncStorage.setItem(DATA_SYNC_DEBUG_KEY, enabled ? 'true' : 'false');
  }, []);

  const setBlockOutsideTraffic = useCallback((enabled: boolean) => {
    setBlockOutsideTrafficState(enabled);
    AsyncStorage.setItem(BLOCK_OUTSIDE_TRAFFIC_KEY, enabled ? 'true' : 'false');
  }, []);

  // Manifest-slot refs keep async refresh/download callbacks on the latest
  // exact manifest membership without depending on render timing.
  const altManifestsEnabledRef = useRef(false);
  const availableManifestsRef = useRef<ManifestListingEntry[]>([]);
  const manifestListingRequestRef = useRef(0);
  const primaryManifestRef = useRef<ManifestSlotSelection | null>(null);
  const secondaryManifestRef = useRef<ManifestSlotSelection | null>(null);
  const tertiaryManifestRef = useRef<ManifestSlotSelection | null>(null);
  const primaryManifestAppsRef = useRef<WebApp[]>([]);
  const secondaryManifestAppsRef = useRef<WebApp[]>([]);
  const tertiaryManifestAppsRef = useRef<WebApp[]>([]);
  // Slot lookups by kind (DEVSPEC §14.1: primary, secondary, tertiary).
  // Stable callbacks over the refs, so effects can read any slot by kind.
  const getSlotSelection = useCallback(
    (kind: ManifestSlotKind): ManifestSlotSelection | null =>
      kind === 'primary'
        ? primaryManifestRef.current
        : kind === 'secondary'
          ? secondaryManifestRef.current
          : tertiaryManifestRef.current,
    [],
  );
  /** The slot the active child plays in, given what the slots hold. */
  const activeChildSlot = useCallback(
    (slots: Record<ManifestSlotKind, ManifestSlotSelection | null>) => {
      const id = childStateRef.current?.activeChildId;
      return slotForChildLanguage(
        id ? childLanguagesRef.current?.[id] : undefined,
        slots,
      );
    },
    [],
  );
  const getSlotApps = useCallback(
    (kind: ManifestSlotKind): WebApp[] =>
      kind === 'primary'
        ? primaryManifestAppsRef.current
        : kind === 'secondary'
          ? secondaryManifestAppsRef.current
          : tertiaryManifestAppsRef.current,
    [],
  );
  const setSlotAppsRef = useCallback((kind: ManifestSlotKind, apps: WebApp[]) => {
    if (kind === 'primary') primaryManifestAppsRef.current = apps;
    else if (kind === 'secondary') secondaryManifestAppsRef.current = apps;
    else tertiaryManifestAppsRef.current = apps;
  }, []);
  /** Every slot's apps together. */
  const allSlotApps = useCallback(
    (): WebApp[] =>
      combineManifestSlotApps(
        primaryManifestAppsRef.current,
        secondaryManifestAppsRef.current,
        tertiaryManifestAppsRef.current,
      ),
    [],
  );
  /** The slot the child plays in, falling back to primary when it is empty. */
  const childSlotKind = useCallback((): ManifestSlotKind => {
    const kind = childLangSlotRef.current;
    return kind !== 'primary' && !getSlotSelection(kind) ? 'primary' : kind;
  }, [getSlotSelection]);
  const globalManifestAppsRef = useRef<WebApp[]>([]);
  const releaseReplacedManifestAppsRef = useRef<
    (previous: WebApp[], retained: WebApp[]) => Promise<void>
  >(async () => {});
  const replacementManifestIsReadyRef = useRef<
    (apps: WebApp[]) => Promise<boolean>
  >(async () => false);
  const pendingReplacedAppsRef = useRef<Record<ManifestSlotKind, WebApp[]>>({
    primary: [],
    secondary: [],
    tertiary: [],
  });
  // Keeps the global OfflineSetup modal open across the whole Settings
  // replacement transaction, including manifest resolution, verification,
  // persistence, and old-content cleanup.
  const blockingSlotReplacementRef = useRef(false);
  // Any operation that can change manifest membership increments this token.
  // Slower work must still own the latest token before committing state.
  const manifestResolutionGenerationRef = useRef(0);
  const availabilityResolutionGenerationRef = useRef(0);
  type PersistedManifestSlots = {
    primary: ManifestSlotSelection;
    secondary: ManifestSlotSelection | null;
    tertiary: ManifestSlotSelection | null;
    childSlot: ManifestSlotKind;
  };
  const manifestPersistenceWriterRef = useRef<
    ((snapshot: VersionedManifestPersistence<PersistedManifestSlots>) => Promise<void>) | null
  >(null);
  if (!manifestPersistenceWriterRef.current) {
    manifestPersistenceWriterRef.current = createLatestManifestPersistenceWriter({
      write: async ({ value }) => {
        await AsyncStorage.setItem(
          MANIFEST_SLOTS_SNAPSHOT_KEY,
          JSON.stringify({ version: 5, ...value }),
        );
      },
      current: () => ({
        generation: manifestResolutionGenerationRef.current,
        value: {
          primary:
            primaryManifestRef.current ??
            fallbackLanguageSelection(
              'English - US',
              availableManifestsRef.current,
              'english',
              activeContentSource(),
            ),
          secondary: secondaryManifestRef.current,
          tertiary: tertiaryManifestRef.current,
          childSlot: childLangSlotRef.current,
        },
      }),
    });
  }
  // `tertiary` defaults to the slot as it stands: callers that change only
  // the first two slots need not name it.
  const persistManifestSlots = useCallback(
    (
      generation: number,
      primary: ManifestSlotSelection,
      secondary: ManifestSlotSelection | null,
      childSlot: ManifestSlotKind = childLangSlotRef.current,
      tertiary: ManifestSlotSelection | null = tertiaryManifestRef.current,
    ) =>
      manifestPersistenceWriterRef.current!({
        generation,
        value: { primary, secondary, tertiary, childSlot },
      }),
    [],
  );

  const buildManifestSelectionApps = useCallback(
    async (
      selection: ManifestSlotSelection,
      selectedRawApps: WebApp[],
    ): Promise<WebApp[]> => {
      // Every selected manifest is a complete content contract. Alternate
      // manifests intentionally replace (rather than overlay) the remembered
      // language catalogue, and their development entries remain visible.
      return stampSlotApps(selectedRawApps, selection, selection.source);
    },
    [],
  );

  const resolveManifestSelectionApps = useCallback(
    async (selection: ManifestSlotSelection): Promise<WebApp[] | null> => {
      if (selection.manifestId) {
        if (selection.delivery === 'preloaded') {
          const bundledApps = getBundledWebAppsForManifest(
            selection.manifestId,
            selection.source,
          );
          // A pinned selection never falls through to the live copy with the
          // same id. Missing baked metadata is an unavailable preload, not
          // permission to silently change delivery intent.
          return bundledApps.length > 0 ? bundledApps : null;
        }
        const result = await fetchStaticManifest(
          selection.manifestId,
          selection.source,
        );
        // An empty curated manifest is still exact membership, not permission
        // to merge/fall back to a broader global document.
        if (result) {
          return buildManifestSelectionApps(selection, result.manifest.web_apps);
        }
        if (selection.type === 'other') return null;
      }
      return stampSlotApps(
        filterByLanguage(globalManifestAppsRef.current, selection.language),
        selection,
        selection.source,
      );
    },
    [buildManifestSelectionApps],
  );

  const resolveUsableSlot = useCallback(
    async (
      selection: ManifestSlotSelection | null,
      manifests: ManifestListingEntry[],
      required: boolean,
    ): Promise<{ selection: ManifestSlotSelection | null; apps: WebApp[] }> => {
      let current = selection;
      if (!current && required) {
        const firstLanguage = getLanguages(globalManifestAppsRef.current)[0] || 'English - US';
        const code = globalManifestAppsRef.current.find(
          (app) => app.language === firstLanguage,
        )?.langCode;
        current = fallbackLanguageSelection(
          firstLanguage,
          manifests,
          code,
          activeContentSource(),
        );
      }
      if (!current) return { selection: null, apps: [] };

      const exact = await resolveManifestSelectionApps(current);
      if (exact !== null) return { selection: current, apps: exact };
      if (current.delivery === 'preloaded') {
        return { selection: current, apps: [] };
      }

      const fallback = fallbackForUnavailableSelection(current, manifests);
      if (fallback) {
        return {
          selection: fallback,
          apps: (await resolveManifestSelectionApps(fallback)) ?? [],
        };
      }
      const globalLanguages = getLanguages(globalManifestAppsRef.current);
      if (globalLanguages.includes(current.language)) {
        const code = globalManifestAppsRef.current.find(
          (app) => app.language === current!.language,
        )?.langCode;
        const legacyFallback = fallbackLanguageSelection(
          current.language,
          manifests,
          code,
          current.source,
        );
        return {
          selection: legacyFallback,
          apps: (await resolveManifestSelectionApps(legacyFallback)) ?? [],
        };
      }
      if (required && globalLanguages[0]) {
        const safeFallback = fallbackLanguageSelection(
          globalLanguages[0],
          manifests,
          globalManifestAppsRef.current.find(
            (app) => app.language === globalLanguages[0],
          )?.langCode,
          current.source,
        );
        return {
          selection: safeFallback,
          apps: (await resolveManifestSelectionApps(safeFallback)) ?? [],
        };
      }
      return { selection: null, apps: [] };
    },
    [resolveManifestSelectionApps],
  );

  /** Bind layout + identity maps for a resolved app list. */
  const registerManifestApps = useCallback((apps: WebApp[]) => {
    const layouts: { appId: number; layout: AppLayout }[] = [];
    for (const a of apps) {
      if (a.engine && a.langCode) {
        layouts.push({
          appId: a.appId,
          layout: {
            engine: a.engine,
            langCode: a.langCode,
            ...(a.bookSlug ? { bookSlug: a.bookSlug } : {}),
            ...(a.manifestId ? { manifestId: a.manifestId } : {}),
            ...(a.contentSource ? { contentSource: a.contentSource } : {}),
            packSignature: packSignatureFor(a),
          },
        });
      }
    }
    registerAppLayouts(layouts);
    appIdentityRef.current = {
      ...appIdentityRef.current,
      ...buildAppIdentity(apps),
    };
  }, []);

  const activeManifestApps = useCallback(
    () => getSlotApps(childSlotKind()),
    [childSlotKind, getSlotApps],
  );

  const availabilityIdentity = useCallback(
    (apps: WebApp[]) =>
      apps
        .map(
          (app) =>
            `${app.appId}:${app.manifestId || ''}:${app.contentSource || ''}:${packSignatureFor(app)}`,
        )
        .sort()
        .join('|'),
    [],
  );

  const reconcileLocallyAvailableApps = useCallback(
    async (apps: WebApp[]) => {
      const expectedIdentity = availabilityIdentity(apps);
      if (expectedIdentity !== availabilityIdentity(activeManifestApps())) {
        return { available: new Set<number>(), downloaded: new Set<number>() };
      }
      const generation = ++availabilityResolutionGenerationRef.current;
      const appIds = new Set(apps.map((app) => app.appId));
      // Fail closed synchronously while marker/bundle provenance is checked.
      setLocallyAvailableAppIds((prev) => {
        const next = new Set(prev);
        appIds.forEach((id) => next.delete(id));
        return next;
      });
      const result = await scanCurrentLocalApps(apps);
      if (
        generation !== availabilityResolutionGenerationRef.current ||
        expectedIdentity !== availabilityIdentity(activeManifestApps())
      ) {
        return result;
      }
      setLocallyAvailableAppIds((prev) => {
        const next = new Set(prev);
        appIds.forEach((id) => next.delete(id));
        result.available.forEach((id) => next.add(id));
        return next;
      });
      return result;
    },
    [activeManifestApps, availabilityIdentity],
  );

  // Shared refresh for developer access controls. It reloads the global
  // fallback/listing and then resolves each configured slot independently.
  // `keepRows` (automatic listing retry, §14): the bucket has not changed, so
  // keep the rows on screen while the listing is requested again.
  const refreshManifestForToggles = useCallback(async (
    options?: { keepRows?: boolean },
  ) => {
    const generation = ++manifestResolutionGenerationRef.current;
    const contentSource = activeContentSource();
    const listingRequest = ++manifestListingRequestRef.current;

    // Remove the prior bucket's rows immediately. The selected slot apps stay
    // untouched until the requested bucket has a confirmed listing.
    if (!options?.keepRows) {
      availableManifestsRef.current = [];
      setAvailableManifests([]);
    }
    setManifestListing({
      source: contentSource,
      status: 'loading',
      error: null,
    });

    const { manifest, isFromCache, cachedAt } = await fetchManifest(contentSource);
    if (generation !== manifestResolutionGenerationRef.current) return;
    const listed = await listManifests(contentSource);
    const manifests = mergeBundledManifestListing(
      listed.manifests,
      contentSource,
    );
    if (
      generation !== manifestResolutionGenerationRef.current ||
      listingRequest !== manifestListingRequestRef.current ||
      listed.source !== contentSource
    ) {
      return;
    }
    globalManifestAppsRef.current = manifest.web_apps;
    availableManifestsRef.current = manifests;
    setAvailableManifests(manifests);
    if (listed.error) {
      // A same-bucket cache may still be present, but it is not proof that the
      // active bucket refreshed. Keep current playable slots and show retry.
      setManifestListing({
        source: contentSource,
        status: 'error',
        error: listed.error,
      });
      setManifestVersion(manifest.version);
      setIsOfflineFallback(isFromCache);
      setLastSyncedAt(cachedAt);
      return;
    }
    setManifestListing({
      source: contentSource,
      status: 'ready',
      error: null,
    });

    const globalLanguages = getLanguages(manifest.web_apps);
    const recoverSelection = (
      selection: ManifestSlotSelection | null,
      required: boolean,
    ): ManifestSlotSelection | null => {
      if (!selection) return required
        ? fallbackLanguageSelection(
            globalLanguages[0] || 'English - US',
            manifests,
            '',
            contentSource,
          )
        : null;
      // The APK snapshot remains selected even when a developer changes the
      // active live bucket. It may disappear from this bucket's picker, but it
      // must not silently become the live manifest with the same id.
      if (selection.delivery === 'preloaded') return selection;
      // A live slot's content source is part of its identity. Toggling the
      // active bucket must never silently relabel already-acquired content as
      // the other bucket's copy (same appIds, different provenance). The slot
      // stays pinned to its own source; moving it to this bucket requires an
      // explicit picker selection, which runs the replacement transaction.
      if (selection.source !== contentSource) return selection;
      const liveSelection = selection;
      const stillListed = manifests.some(
        (entry) =>
          entry.id === liveSelection.manifestId &&
          entry.type === liveSelection.type,
      );
      if (
        stillListed &&
        (liveSelection.type === 'language' || altManifestsEnabledRef.current)
      ) {
        return liveSelection;
      }
      const fallback = languageSelection(
        liveSelection.language,
        manifests,
        contentSource,
      );
      if (fallback) return fallback;
      if (globalLanguages.includes(liveSelection.language)) {
        const code = manifest.web_apps.find(
          (app) => app.language === liveSelection.language,
        )?.langCode;
        return fallbackLanguageSelection(
          liveSelection.language,
          manifests,
          code,
          contentSource,
        );
      }
      return required && globalLanguages[0]
        ? fallbackLanguageSelection(
            globalLanguages[0],
            manifests,
            manifest.web_apps.find((app) => app.language === globalLanguages[0])?.langCode,
            contentSource,
          )
        : null;
    };

    let recoveredPrimary = recoverSelection(primaryManifestRef.current, true)!;
    let recoveredSecondary = recoverSelection(secondaryManifestRef.current, false);
    let recoveredTertiary = recoverSelection(tertiaryManifestRef.current, false);
    const primaryResolved = await resolveUsableSlot(
      recoveredPrimary,
      manifests,
      true,
    );
    if (generation !== manifestResolutionGenerationRef.current) return;
    const secondaryResolved = await resolveUsableSlot(
      recoveredSecondary,
      manifests,
      false,
    );
    if (generation !== manifestResolutionGenerationRef.current) return;
    const tertiaryResolved = await resolveUsableSlot(
      recoveredTertiary,
      manifests,
      false,
    );
    if (generation !== manifestResolutionGenerationRef.current) return;
    recoveredPrimary = primaryResolved.selection!;
    recoveredSecondary = secondaryResolved.selection;
    recoveredTertiary = tertiaryResolved.selection;
    const primaryChanged = !sameManifestSlotSelection(
      recoveredPrimary,
      primaryManifestRef.current,
    );
    const secondaryChanged = !sameManifestSlotSelection(
      recoveredSecondary,
      secondaryManifestRef.current,
    );
    const tertiaryChanged = !sameManifestSlotSelection(
      recoveredTertiary,
      tertiaryManifestRef.current,
    );
    if (primaryChanged || secondaryChanged || tertiaryChanged) {
      await persistManifestSlots(
        generation,
        recoveredPrimary,
        recoveredSecondary,
        childLangSlotRef.current,
        recoveredTertiary,
      );
      if (generation !== manifestResolutionGenerationRef.current) return;
      primaryManifestRef.current = recoveredPrimary;
      secondaryManifestRef.current = recoveredSecondary;
      tertiaryManifestRef.current = recoveredTertiary;
      setPrimaryManifestState(recoveredPrimary);
      setSecondaryManifestState(recoveredSecondary);
      setTertiaryManifestState(recoveredTertiary);
      const primaryLabel = selectionLabel(recoveredPrimary)!;
      const secondaryLabel = selectionLabel(recoveredSecondary);
      const tertiaryLabel = selectionLabel(recoveredTertiary);
      setPrimaryLanguageState(primaryLabel);
      setSecondaryLanguageState(secondaryLabel);
      setTertiaryLanguageState(tertiaryLabel);
      setSelectedLanguageState(
        selectionLabel(getSlotSelection(childSlotKind())) ?? primaryLabel,
      );
    }
    if (generation !== manifestResolutionGenerationRef.current) return;
    const primary = primaryResolved.apps;
    const secondary = secondaryResolved.apps;
    const tertiary = tertiaryResolved.apps;
    primaryManifestAppsRef.current = primary;
    secondaryManifestAppsRef.current = secondary;
    tertiaryManifestAppsRef.current = tertiary;
    setPrimaryManifestApps(primary);
    setSecondaryManifestApps(secondary);
    setTertiaryManifestApps(tertiary);
    const apps = combineManifestSlotApps(primary, secondary, tertiary);
    setWebApps(apps);
    setManifestVersion(manifest.version);
    setIsOfflineFallback(isFromCache);
    setLastSyncedAt(cachedAt);
    registerManifestApps(apps);
    registerManifestApps(getSlotApps(childSlotKind()));
    await reconcileLocallyAvailableApps(getSlotApps(childSlotKind()));
  }, [
    childSlotKind,
    getSlotApps,
    getSlotSelection,
    persistManifestSlots,
    reconcileLocallyAvailableApps,
    registerManifestApps,
    resolveUsableSlot,
  ]);

  // Developer-only: Server-Free Mode. Applies the module flag synchronously
  // (so manifest/pack/query gates react immediately), persists it, and
  // re-resolves the manifest — turning it OFF restores live fetching without
  // an app restart; turning it ON re-resolves from cache/bundled.
  const setServerFreeMode = useCallback((enabled: boolean) => {
    setServerFreeModeState(enabled);
    void persistServerFreeMode(enabled);
    // Allow the backfill effect to re-evaluate downloads under the new mode.
    standardTriggeredKeyRef.current = '';
    refreshManifestForToggles().catch((e) =>
      console.warn('[serverFreeMode] manifest refresh failed', e),
    );
  }, [refreshManifestForToggles]);

  // Developer-only: "Use CMS bucket". Applies the module flag synchronously
  // (all content URL resolution reads it), persists it, and re-resolves the
  // manifest so the switch takes effect without an app restart.
  const setUseCmsBucket = useCallback((enabled: boolean) => {
    setUseCmsBucketState(enabled);
    void persistUseCmsBucket(enabled);
    refreshManifestForToggles().catch((e) =>
      console.warn('[useCmsBucket] manifest refresh failed', e),
    );
  }, [refreshManifestForToggles]);

  const retryManifestListing = useCallback(() => {
    refreshManifestForToggles().catch((e) =>
      console.warn('[manifestListing] refresh failed', e),
    );
  }, [refreshManifestForToggles]);

  // Turning the reveal off also recovers any alternate slot to its remembered
  // language manifest, so no hidden/unavailable manifest can strand a slot.
  const setAltManifestsEnabled = useCallback((enabled: boolean) => {
    setAltManifestsEnabledState(enabled);
    altManifestsEnabledRef.current = enabled;
    AsyncStorage.setItem(ALT_MANIFESTS_KEY, enabled ? 'true' : 'false');
    standardTriggeredKeyRef.current = '';
    // Re-resolve immediately so hiding the switch restores its remembered
    // production language without waiting for a restart or foreground event.
    refreshManifestForToggles().catch((e) =>
      console.warn('[altManifests] manifest refresh failed', e),
    );
  }, [refreshManifestForToggles]);

  // Persist the last onboarding screen the user reached (stable slug). Updates
  // the ref synchronously so a flush that follows immediately (e.g. completion)
  // captures the new level.
  // Session event per onboarding step transition (funnel analysis in
  // BigQuery). Emitted only when the level actually changes, so restore-on-
  // load and repeated writes of the same step stay silent.
  const emitOnboardingStep = useCallback((level: string, previous: string) => {
    if (level === previous) return;
    void emitContainerEvent('cr-onboarding', { type: 'onboarding_step', level });
  }, []);

  const setOnboardingLevel = useCallback((level: string) => {
    emitOnboardingStep(level, onboardingLevelRef.current);
    onboardingLevelRef.current = level;
    setOnboardingLevelState(level);
    AsyncStorage.setItem(ONBOARDING_LEVEL_KEY, level).catch(() => {});
  }, [emitOnboardingStep]);

  // Ref + storage only — no setState, so it never re-renders the provider.
  // Analytics reads the level from onboardingLevelRef at flush time, and the
  // onboarding wizard reads it back from AsyncStorage on mount to resume, so
  // skipping the state update is safe for the fast journey sub-step writes.
  const persistOnboardingLevel = useCallback((level: string) => {
    emitOnboardingStep(level, onboardingLevelRef.current);
    onboardingLevelRef.current = level;
    AsyncStorage.setItem(ONBOARDING_LEVEL_KEY, level).catch(() => {});
  }, [emitOnboardingStep]);

  const markOnboarded = useCallback(async () => {
    if (!hasCommittedPrimarySelectionRef.current) {
      throw new Error('Choose and finish setting up a primary language first.');
    }
    setIsOnboarded(true);
    try {
      await AsyncStorage.setItem(ONBOARDED_KEY, 'true');
    } catch {}
    // Onboarding fully completed → level 'all'. Flush the consolidated profile
    // so the completion state (and any onboarding-time usage) syncs.
    setOnboardingLevel('all');
    flushContainerProfile(buildProfileContext());
  }, [setOnboardingLevel, buildProfileContext]);

  const setChildAvatar = useCallback(async (id: string) => {
    setChildAvatarId(id);
    try {
      await AsyncStorage.setItem(CHILD_AVATAR_KEY, id);
    } catch {}
    // Onboarding's Choose Avatar screen sets the first (active) child's avatar.
    const cs = childStateRef.current ?? (await loadChildState());
    await setChildAvatarInStore(cs.activeChildId, id);
  }, []);

  // ─── Child profiles (DEVSPEC §7A) ────────────────────────────────────────
  const selectChild = useCallback(
    async (childId: string) => {
      // Close out the previous child's in-progress play before switching.
      flushChildPlayTime();
      await setActiveChildInStore(childId);
    },
    [flushChildPlayTime],
  );

  const addChildProfile = useCallback(
    async (avatarId: string): Promise<ChildProfile | null> => {
      const result = await addChildToStore(avatarId);
      if (!result.ok) {
        appLog('CHILD', `add refused: ${result.reason}`);
        return null;
      }
      flushContainerProfile(buildProfileContext());
      return result.child;
    },
    [buildProfileContext],
  );

  // The name stays on the phone: it is not part of any flushed record.
  const renameChildProfile = useCallback(async (childId: string, name: string | null) => {
    await setChildNameInStore(childId, name);
  }, []);

  const removeChildProfile = useCallback(
    async (childId: string): Promise<boolean> => {
      flushChildPlayTime();
      const result = await removeChildFromStore(childId);
      if (!result.ok) {
        appLog('CHILD', `remove refused: ${result.reason}`);
        return false;
      }
      // Send the child record carrying removed_at (§15.3).
      flushContainerProfile(buildProfileContext());
      return true;
    },
    [buildProfileContext, flushChildPlayTime],
  );

  // Delete all locally-cached files for a given language and purge it from the
  // downloaded-langs list so it will be re-downloaded if turned back on.
  const clearCachedAppsForLanguage = useCallback(async (lang: string) => {
    const kind = MANIFEST_SLOT_KINDS.find(
      (k) => lang === selectionLabel(getSlotSelection(k)),
    );
    const appsForLang = kind
      ? getSlotApps(kind)
      : filterByLanguage(webApps, lang);
    const retained = combineManifestSlotApps(
      ...MANIFEST_SLOT_KINDS.filter((k) => k !== (kind ?? 'primary')).map(
        (k) => getSlotApps(k),
      ),
    );
    const stillOwned = new Set(retained.map(manifestAppStorageIdentity));
    const deletable = appsForLang.filter(
      (app) => !stillOwned.has(manifestAppStorageIdentity(app)),
    );
    for (const app of deletable) {
      await deleteCachedApp(app.appId, {
        preserveSharedLanguageFiles: sharesRetainedLanguageFiles(app, retained),
        layoutOverride: appLayoutFor(app),
        scopeOverride: {
          source: app.contentSource,
          manifestId: app.manifestId,
        },
      });
      unregisterAppLayout(app.appId, {
        source: app.contentSource,
        manifestId: app.manifestId,
      });
    }
    const retainedIds = new Set(retained.map((app) => app.appId));
    const deletedIds = new Set(
      deletable.map((app) => app.appId).filter((appId) => !retainedIds.has(appId)),
    );
    setLocallyAvailableAppIds((prev) => {
      const next = new Set(prev);
      deletedIds.forEach((id) => next.delete(id));
      return next;
    });
    try {
      const stored = await AsyncStorage.getItem(OFFLINE_LANGS_KEY);
      const langs: string[] = JSON.parse(stored ?? '[]');
      const updated = langs.filter((l) => l !== lang);
      await AsyncStorage.setItem(OFFLINE_LANGS_KEY, JSON.stringify(updated));
    } catch {}
  }, [getSlotApps, getSlotSelection, webApps]);

  // ─── Mid-session language-slot correction ─────────────────────────────────
  //
  // When the parent changes primary or secondary while the child session is live,
  // selectedLanguage can become stale (pointing to a language no longer in the pair).
  // This effect snaps selectedLanguage to the slot's new language automatically.
  useEffect(() => {
    if (isLoading) return;
    const bySlot: Record<ManifestSlotKind, string | null> = {
      primary: primaryLanguage,
      secondary: secondaryLanguage,
      tertiary: tertiaryLanguage,
    };
    const validSet = Object.values(bySlot).filter(Boolean) as string[];
    setSelectedLanguageState((current) => {
      if (validSet.length > 0 && !validSet.includes(current)) {
        const slot = childLangSlotRef.current;
        const newActive = bySlot[slot] ?? primaryLanguage;
        // If the child's slot is now empty, move them to the primary slot.
        if (slot !== 'primary' && !bySlot[slot]) {
          childLangSlotRef.current = 'primary';
          setSelectedLanguageSlotState('primary');
          AsyncStorage.setItem(CHILD_LANG_SLOT_KEY, 'primary');
        }
        saveLanguage(newActive);
        return newActive;
      }
      return current;
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [primaryLanguage, secondaryLanguage, tertiaryLanguage]);

  // ─── Offline download (single path: paced per-file cloud delivery) ───────

  /**
   * Download every cacheable app for `language` from the container backend.
   * Reusable: used both by the onboarding wizard (with the OfflineSetup
   * progress modal showing) and by the silent mid-session auto-trigger
   * effect below.
   *
   * `withProgress=true` flips the modal on for the duration of the call.
   * Idempotent: apps already on disk are skipped via `isGameCachedCurrent`.
   *
   * Concurrency: callers can safely await this even if another download for
   * the same (or different) language is already in flight. We serialise on
   * a per-language promise map — a duplicate call returns the existing
   * promise rather than no-oping, so callers always learn the real outcome
   * (success or thrown error).
   */
  const inflightDownloadsRef = useRef<Map<string, Promise<void>>>(new Map());

  const runDownloadForLanguage = useCallback(
    async (
      language: string,
      withProgress: boolean,
      phase: ContentPhase = 'both',
      exactSlot?: {
        kind: ManifestSlotKind;
        selection: ManifestSlotSelection;
        apps: WebApp[];
        signal?: PackDownloadAbortSignal;
      },
    ): Promise<void> => {
      // Key the in-flight map by (language, phase) so a deferred 'extract' run
      // does NOT get deduped into a still-running 'download' run for the same
      // language — it must wait for that download (via `others` below) and then
      // do the CPU-heavy decompression itself.
      const inflightIdentity =
        exactSlot?.selection.manifestId ||
        (exactSlot ? `${exactSlot.kind}:${language}` : language);
      const inflightKey = `${inflightIdentity}::${phase}`;
      const existing = inflightDownloadsRef.current.get(inflightKey);
      if (existing) return existing;

      const job = (async () => {
      throwIfPackDownloadAborted(exactSlot?.signal);
      // Wait for any other in-flight language download to finish before we
      // start, so the OfflineSetup modal doesn't fight over progress state.
      const others = Array.from(inflightDownloadsRef.current.values());
      if (others.length > 0) {
        await Promise.allSettled(others);
      }
      setupInProgressRef.current = true;

      try {
        // The language's static manifest is the source of truth for what to
        // download: fetch it (per-manifest cache handles offline) and install
        // exactly what it lists. Fall back to filtering the global manifest
        // when no language manifest exists (older server, bundled fallback) —
        // that keeps offline and Server-Free behavior unchanged.
        const selectedKind = matchingManifestSlotKind(
          language,
          primaryManifestRef.current,
          secondaryManifestRef.current,
          childLangSlotRef.current,
          tertiaryManifestRef.current,
        );
        const slotSelection =
          exactSlot?.selection ??
          (selectedKind ? getSlotSelection(selectedKind) : null);
        let appsForLang =
          exactSlot?.apps ??
          (selectedKind
            ? getSlotApps(selectedKind)
            : filterByLanguage(webApps, language));
        try {
          if (exactSlot) {
            // A refresh or explicit slot switch already resolved this exact
            // manifest ID. Never map it back through a non-unique display name.
            appsForLang = exactSlot.apps;
          } else if (slotSelection) {
            const refreshed = await resolveManifestSelectionApps(slotSelection);
            if (refreshed === null) {
              throw new Error(`Manifest "${slotSelection.displayName}" is unavailable`);
            }
            appsForLang = refreshed;
          } else {
            const langCode = appsForLang.find((a) => a.langCode)?.langCode;
            const staticResult = await fetchManifestForLanguage(
              language,
              langCode,
              activeContentSource(),
            );
            if (staticResult) appsForLang = staticResult.manifest.web_apps;
          }
          // Exact-slot replacements are staged before the configured slot is
          // committed. Do not let their layout/identity maps replace the
          // currently playable slot while acquisition is still in progress.
          if (!exactSlot) registerManifestApps(appsForLang);
        } catch (e) {
          console.warn(`[Download] static manifest lookup failed for "${language}"`, e);
        }
        const cacheableApps = appsForLang.filter((a) => a.cacheable !== false);
        const appsTotal = cacheableApps.length;

        if (withProgress) {
          setIsSettingUpOffline(true);
          setOfflineProgress({
            appsTotal,
            appsDone: 0,
            filesTotal: 0,
            filesDone: 0,
            currentLabel: 'Preparing…',
          });
        }

        let appsDone = 0;
        let skippedForServerFree = 0;
        const failures: { appId: number; title: string; error: string }[] = [];

        for (const app of cacheableApps) {
          throwIfPackDownloadAborted(exactSlot?.signal);
          // Done when the downloaded cr-offline/ copy is complete AND its
          // pack signature matches the manifest (a CMS pack update with the
          // same appId makes it stale → re-download), OR when the APK-bundled
          // copy is current (packIds match the manifest). A newer pack on the
          // server makes either copy stale → normal download runs and takes
          // precedence over the stale assets.
          const alreadyDone =
            (await isGameCachedCurrent(app)) ||
            isBundledCurrentForApp(
              app,
              app.manifestId || slotSelection?.manifestId || null,
              app.contentSource || null,
            );
          if (alreadyDone) {
            setLocallyAvailableAppIds((prev) => new Set([...prev, app.appId]));
            appsDone++;
            continue;
          }

          // Server-Free Mode: never attempt a pack download. Apps that are
          // neither cached nor bundled are skipped silently (no failure, no
          // retry spinner) — they become downloadable again when the
          // developer turns the mode off.
          if (isServerFreeMode()) {
            skippedForServerFree++;
            appsDone++;
            continue;
          }

          try {
            if (!app.zips || app.zips.length === 0) {
              const msg = `App ${app.appId} (${app.title}) has no zips[] in manifest`;
              console.warn(`[Download] ${msg} — skipping`);
              failures.push({ appId: app.appId, title: app.title, error: msg });
            } else {
              // Per-file pack delivery (no on-device unzip). Server/CDN
              // content is ALWAYS delivered per-file — manifests without
              // packId (stale cached blobs) fail loudly here and are retried
              // after the next manifest refresh.
              await downloadGamePackFiles(
                app,
                (p) => {
                  if (withProgress) setOfflineProgress(p);
                },
                appsTotal,
                appsDone,
                phase,
                exactSlot?.signal,
              );
              // A pure 'download' pass hasn't extracted anything yet, so the
              // app is NOT locally playable — leave it out of the available
              // set (the later 'extract' pass adds it).
              if (phase !== 'download') {
                setLocallyAvailableAppIds((prev) => new Set([...prev, app.appId]));
              }
            }
          } catch (e: any) {
            const msg = e?.message ?? String(e);
            console.warn(`Download failed for app ${app.appId}:`, e);
            failures.push({ appId: app.appId, title: app.title, error: msg });
          }

          appsDone++;
        }

        // Server-Free Mode blocked apps a USER-INITIATED download needed
        // (withProgress = settings/onboarding flows). The progress modal
        // otherwise runs through happily while nothing lands on disk —
        // fail loudly so the caller can tell the user why.
        if (withProgress && skippedForServerFree > 0) {
          throw new Error(
            `Server-Free Mode is on — ${skippedForServerFree} app(s) for ${language} were not downloaded. Turn off Server-Free Mode in Developer settings and try again.`,
          );
        }

        if (failures.length > 0) {
          // Fail fast — onboarding (and any retry UX) needs to know that the
          // language pack is NOT ready. Do NOT add the language to
          // OFFLINE_LANGS_KEY when any required app failed.
          const summary = failures
            .map((f) => `• ${f.title}: ${f.error}`)
            .join('\n');
          appLog(
            'DOWNLOAD',
            `could not download ${failures.length} of ${cacheableApps.length} apps for ${language}\n${summary}`,
          );
          throw new Error(t('download.someFailed'));
        }

        // A pure 'download' pass leaves ZIPs on disk but nothing extracted, so
        // the language is NOT yet ready — skip the "extracted" bookkeeping.
        // The later 'extract' (or a 'both') pass records it.
        if (phase !== 'download' && skippedForServerFree === 0) {
          // Record this language as fully downloaded only when every cacheable
          // app succeeded, so retries are still possible on the next switch.
          // Apps skipped by Server-Free Mode keep the language OUT of the
          // downloaded list so turning the mode off re-triggers the backfill.
          try {
            const stored = await AsyncStorage.getItem(OFFLINE_LANGS_KEY);
            const langs: string[] = JSON.parse(stored ?? '[]');
            if (!langs.includes(language)) {
              langs.push(language);
              await AsyncStorage.setItem(OFFLINE_LANGS_KEY, JSON.stringify(langs));
            }
          } catch {}
        }
      } finally {
        if (withProgress && !blockingSlotReplacementRef.current) {
          setIsSettingUpOffline(false);
          setOfflineProgress(null);
        }
        setupInProgressRef.current = false;
      }
      })();

      inflightDownloadsRef.current.set(inflightKey, job);
      try {
        await job;
      } finally {
        inflightDownloadsRef.current.delete(inflightKey);
      }
    },
    [getSlotApps, getSlotSelection, registerManifestApps, resolveManifestSelectionApps, webApps],
  );

  /**
   * Public API exposed to the onboarding wizard. Always shows the
   * OfflineSetup progress modal for the duration of the download.
   */
  const downloadForLanguage = useCallback(
    async (lang: string, phase: ContentPhase = 'both') => {
      await runDownloadForLanguage(lang, true, phase);
    },
    [runDownloadForLanguage],
  );

  // ─── Static-manifest staleness refresh ───────────────────────────────────
  // Refresh each selected manifest id and rebuild the slot. Alternate
  // selections are replaced with the exact refreshed document membership.
  const refreshActiveStaticManifests = useCallback(async (
    onlyKind?: ManifestSlotKind,
  ) => {
    if (!hydratedRef.current || isServerFreeMode()) return;
    const generation = manifestResolutionGenerationRef.current;
    const previousApps: Record<ManifestSlotKind, WebApp[]> = {
      primary: primaryManifestAppsRef.current,
      secondary: secondaryManifestAppsRef.current,
      tertiary: tertiaryManifestAppsRef.current,
    };
    const currentSlots = {
      primary: primaryManifestRef.current,
      secondary: secondaryManifestRef.current,
      tertiary: tertiaryManifestRef.current,
    };
    const slots = manifestSlotKindsForRefresh(
      currentSlots,
      activeContentSource(),
      onlyKind,
    ).map((kind) => ({
      kind,
      selection: currentSlots[kind]!,
    }));
    const freshAppsBySlot = new Map<ManifestSlotKind, WebApp[]>();
    const changedSlots = new Set<ManifestSlotKind>();
    for (const slot of slots) {
      try {
        if (!slot.selection.manifestId) {
          continue;
        }
        const { refreshed, changed, apps: freshApps } = await refreshStaticManifest(
          slot.selection.manifestId,
          slot.selection.source,
        );
        if (generation !== manifestResolutionGenerationRef.current) return;
        if (refreshed && Array.isArray(freshApps)) {
          const scopedFreshApps = await buildManifestSelectionApps(
            slot.selection,
            freshApps,
          );
          if (generation !== manifestResolutionGenerationRef.current) return;
          freshAppsBySlot.set(slot.kind, scopedFreshApps);
          if (changed) {
            changedSlots.add(slot.kind);
          }
        }
      } catch (e) {
        console.warn(
          `[ManifestRefresh] refresh failed for "${selectionLabel(slot.selection)}"`,
          e,
        );
      }
    }

    if (generation !== manifestResolutionGenerationRef.current) return;
    for (const kind of MANIFEST_SLOT_KINDS) {
      if (changedSlots.has(kind)) {
        pendingReplacedAppsRef.current[kind] = combineManifestSlotApps(
          pendingReplacedAppsRef.current[kind],
          previousApps[kind],
        );
      }
      const fresh = freshAppsBySlot.get(kind);
      if (fresh) setSlotAppsRef(kind, fresh);
    }
    setPrimaryManifestApps(primaryManifestAppsRef.current);
    setSecondaryManifestApps(secondaryManifestAppsRef.current);
    setTertiaryManifestApps(tertiaryManifestAppsRef.current);
    const combined = allSlotApps();
    setWebApps(combined);
    registerManifestApps(combined);
    registerManifestApps(getSlotApps(childSlotKind()));
    await reconcileLocallyAvailableApps(getSlotApps(childSlotKind()));
    if (generation !== manifestResolutionGenerationRef.current) return;

    const slotsToReconcile = new Set(changedSlots);
    for (const kind of MANIFEST_SLOT_KINDS) {
      if (
        (!onlyKind || onlyKind === kind) &&
        pendingReplacedAppsRef.current[kind].length > 0
      ) {
        slotsToReconcile.add(kind);
      }
    }
    for (const kind of slotsToReconcile) {
      if (generation !== manifestResolutionGenerationRef.current) return;
      const selection = getSlotSelection(kind);
      if (!selection) continue;
      const label = selectionLabel(selection)!;
      const changedApps = getSlotApps(kind);
      console.log(`[ManifestRefresh] "${label}" changed → silent download`);
      try {
        await runDownloadForLanguage(label, false, 'both', {
          kind,
          selection,
          apps: changedApps,
        });
        if (
          await replacementManifestIsReadyRef.current(changedApps) &&
          generation === manifestResolutionGenerationRef.current
        ) {
          await releaseReplacedManifestAppsRef.current(
            pendingReplacedAppsRef.current[kind],
            combined,
          );
          pendingReplacedAppsRef.current[kind] = [];
        }
      } catch (e) {
        console.warn(`[ManifestRefresh] silent download failed for "${label}"`, e);
      }
    }
  }, [
    allSlotApps,
    buildManifestSelectionApps,
    childSlotKind,
    getSlotApps,
    getSlotSelection,
    reconcileLocallyAvailableApps,
    registerManifestApps,
    runDownloadForLanguage,
    setSlotAppsRef,
  ]);
  const refreshActiveStaticManifestsRef = useRef(refreshActiveStaticManifests);
  useEffect(() => {
    refreshActiveStaticManifestsRef.current = refreshActiveStaticManifests;
  }, [refreshActiveStaticManifests]);

  // Trigger 1: app foreground (only re-registered on mount — reads via ref).
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next: AppStateStatus) => {
      if (next === 'active') {
        refreshActiveStaticManifestsRef.current().catch(() => {});
      }
    });
    return () => sub.remove();
  }, []);

  // Trigger 2: language switch (also covers initial load once onboarded).
  useEffect(() => {
    if (isLoading || !isOnboarded) return;
    refreshActiveStaticManifests(childLangSlotRef.current).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoading, isOnboarded, selectedLanguage]);

  // Mid-session trigger: when the active language changes (e.g. parent
  // switches secondary in Settings) OR when the manifest grows (a new
  // engine / book / language tile appears for the current language),
  // silently start downloading any apps for it that aren't on disk yet.
  // Onboarding handles the first-launch case.
  //
  // The guard is keyed by `<lang>|<cacheable-app-ids>` so the effect re-runs
  // when the set of apps for the active language changes — otherwise a
  // freshly-added tile (e.g. CRWP after FTM was already cached) would be
  // skipped until the next cold start.
  const standardTriggeredKeyRef = useRef('');
  useEffect(() => {
    if (isLoading || webApps.length === 0) return;
    if (!isOnboarded) {
      console.log('[Backfill] skipped — not onboarded');
      return;
    }

    const activeKind = MANIFEST_SLOT_KINDS.find(
      (k) => selectedLanguage === selectionLabel(getSlotSelection(k)),
    );
    const appsForLang = activeKind
      ? getSlotApps(activeKind)
      : filterByLanguage(webApps, selectedLanguage);
    if (appsForLang.length === 0) {
      console.log(`[Backfill] skipped — no apps for "${selectedLanguage}"`);
      return;
    }

    const cacheableApps = appsForLang.filter((a) => a.cacheable !== false);
    const cacheableIds = cacheableApps.map((a) => a.appId);
    // Key includes each app's packIds so a CMS pack update (same app ids,
    // new pack ids) re-triggers evaluation — otherwise a pre-loaded (bundled)
    // language would never notice that newer packs shipped.
    const packSig = cacheableApps
      .map((a) => `${a.appId}:${(a.zips ?? []).map((z) => z.packId ?? '').join('+')}`)
      .sort()
      .join(',');
    const activeManifestId = activeKind
      ? getSlotSelection(activeKind)?.manifestId
      : '';
    const triggerKey = `${activeManifestId ?? ''}|${selectedLanguage}|${cacheableIds.sort((a, b) => a - b).join(',')}|${packSig}`;
    if (standardTriggeredKeyRef.current === triggerKey) {
      console.log(`[Backfill] skipped — already evaluated key ${triggerKey}`);
      return;
    }
    standardTriggeredKeyRef.current = triggerKey;
    console.log(`[Backfill] evaluating key ${triggerKey}`);

    AsyncStorage.getItem(OFFLINE_LANGS_KEY).then(async (stored) => {
      const downloaded: string[] = JSON.parse(stored ?? '[]');
      if (!downloaded.includes(selectedLanguage)) {
        console.log(`[Backfill] "${selectedLanguage}" not in OFFLINE_LANGS_KEY → full download`);
        runDownloadForLanguage(selectedLanguage, false);
        return;
      }
      // Language is marked downloaded — refresh the in-memory set and check
      // whether any cacheable apps are missing on disk (e.g. a new engine /
      // book was added to the manifest after this language was first
      // installed). If so, backfill silently so the home grid tile and the
      // WebView don't fall through to the live-URL "Failed to Load" state.
      const { available, downloaded: downloadedIds } =
        await reconcileLocallyAvailableApps(appsForLang);
      // "Missing" means an update download is needed: neither downloaded into
      // cr-offline/ NOR covered by a CURRENT bundled (APK-baked) copy. A stale
      // bundled copy stays playable via `available` but must still trigger the
      // download so newer packs land in cr-offline/ and take precedence.
      const missing = cacheableApps
        .filter(
          (a) =>
            !downloadedIds.has(a.appId) &&
            !isBundledCurrentForApp(
              a,
              a.manifestId || activeManifestId || null,
            ),
        )
        .map((a) => a.appId);
      console.log(`[Backfill] "${selectedLanguage}" downloaded. available=[${[...available].join(',')}] downloaded=[${[...downloadedIds].join(',')}] missing=[${missing.join(',')}]`);
      if (missing.length > 0) {
        // Drop the language from OFFLINE_LANGS_KEY so runDownloadForLanguage
        // will re-add it after every cacheable app (old + new) is on disk.
        try {
          const next = downloaded.filter((l) => l !== selectedLanguage);
          await AsyncStorage.setItem(OFFLINE_LANGS_KEY, JSON.stringify(next));
        } catch {}
        runDownloadForLanguage(selectedLanguage, false);
      }
    });
  }, [
    getSlotApps,
    getSlotSelection,
    isOnboarded,
    isLoading,
    reconcileLocallyAvailableApps,
    runDownloadForLanguage,
    selectedLanguage,
    webApps,
  ]);

  // ─── Manifest + hydration ─────────────────────────────────────────────────

  const loadData = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);

      const id = await getOrCreateCrUserId();
      setCrUserId(id);
      // Tag Crashlytics reports with the install's cr_user_id so crashes can
      // be correlated with user_profiles (no-op on web / Expo Go).
      crashSetUserId(id);

      const debugStored = await AsyncStorage.getItem(DATA_SYNC_DEBUG_KEY);
      const debugEnabled = debugStored === 'true';
      setDataSyncDebugState(debugEnabled);
      setDataSyncDebugMode(debugEnabled);

      // Default OFF: only treat the toggle as ON when explicitly stored 'true'.
      // It's a diagnostic tool — developers turn it on when they need it.
      const blockStored = await AsyncStorage.getItem(BLOCK_OUTSIDE_TRAFFIC_KEY);
      setBlockOutsideTrafficState(blockStored === 'true');

      // One-time cleanup of the removed face-recognition feature: delete any
      // previously stored face photos and legacy storage keys. Fire-and-forget
      // so boot is never delayed; the marker prevents repeat work.
      AsyncStorage.getItem(FACE_CLEANUP_DONE_KEY)
        .then(async (done) => {
          if (done === 'true') return;
          try {
            await AsyncStorage.multiRemove([
              LEGACY_FACE_PROFILES_KEY,
              LEGACY_FACE_RECOGNITION_KEY,
            ]);
            if (Platform.OS !== 'web' && FileSystem.documentDirectory) {
              await FileSystem.deleteAsync(`${FileSystem.documentDirectory}faces`, {
                idempotent: true,
              });
            }
            await AsyncStorage.setItem(FACE_CLEANUP_DONE_KEY, 'true');
          } catch (e) {
            console.warn('[faceCleanup] failed (will retry next launch):', e);
          }
        })
        .catch(() => {});

      // Developer alternate-manifest reveal. Slot selections are hydrated
      // below after the active bucket's manifest listing is available.
      const altStored = await AsyncStorage.getItem(ALT_MANIFESTS_KEY);
      const altEnabled = altStored === 'true';
      setAltManifestsEnabledState(altEnabled);
      altManifestsEnabledRef.current = altEnabled;

      // Server-Free Mode (default OFF when never set). MUST hydrate the
      // module flag BEFORE fetchManifest below so the very first manifest
      // resolution already honours it (zero network attempts when on).
      const serverFree = await loadServerFreeMode();
      setServerFreeModeState(serverFree);

      // "Use CMS bucket" — hydrated before fetchManifest so the very first
      // manifest resolution already targets the selected bucket.
      const cmsBucket = await loadUseCmsBucket();
      setUseCmsBucketState(cmsBucket);

      const onboardedStored = await AsyncStorage.getItem(ONBOARDED_KEY);
      const wasOnboarded = onboardedStored === 'true';

      const avatarStored = await AsyncStorage.getItem(CHILD_AVATAR_KEY);
      if (avatarStored) setChildAvatarId(avatarStored);
      // Child profiles: migrates the pre-R-22 implicit child on first run
      // (reads the legacy keys straight from storage, so order here is free).
      const loadedChildren = await loadChildState();
      childStateRef.current = loadedChildren;
      setChildState(loadedChildren);
      {
        const active = loadedChildren.children.find(
          (c) => c.id === loadedChildren.activeChildId,
        );
        if (active?.avatarId) setChildAvatarId(active.avatarId);
      }

      // Push notifications were removed (P36); the answer an older version
      // stored is still reported as reminders_opt_in. null = never answered.
      const remindersStored = await AsyncStorage.getItem(REMINDERS_ENABLED_KEY);
      remindersChoiceRef.current =
        remindersStored === null ? null : remindersStored === 'true';
      const videoPctStored = await AsyncStorage.getItem(ONBOARDING_VIDEO_PCT_KEY);
      if (videoPctStored !== null) {
        const n = Number(videoPctStored);
        if (Number.isFinite(n)) onboardingVideoPctRef.current = n;
      }
      onboardingCommitRef.current = await AsyncStorage.getItem(ONBOARDING_COMMIT_KEY);

      const savedLang = await getSavedLanguage(); // 'English - US' if never set

      const contentSource: BucketSource = cmsBucket ? 'CMS' : 'PUBLIC';
      const listingRequest = ++manifestListingRequestRef.current;
      setManifestListing({
        source: contentSource,
        status: 'loading',
        error: null,
      });
      const { manifest, isFromCache, cachedAt } = await fetchManifest(contentSource);
      globalManifestAppsRef.current = manifest.web_apps;
      const listed = await listManifests(contentSource);
      const manifests = mergeBundledManifestListing(
        listed.manifests,
        contentSource,
      );
      if (
        listingRequest === manifestListingRequestRef.current &&
        listed.source === contentSource
      ) {
        availableManifestsRef.current = manifests;
        setAvailableManifests(manifests);
        setManifestListing({
          source: contentSource,
          status: listed.error ? 'error' : 'ready',
          error: listed.error,
        });
      }
      setManifestVersion(manifest.version);
      setIsOfflineFallback(isFromCache);
      setLastSyncedAt(cachedAt);

      // ── Language initialisation ──────────────────────────────────────────────
      const [
        savedManifestSlotsSnapshot,
        savedSlotReplacementJournal,
        savedPrimary,
        savedSecondary,
        savedSlot,
        savedPrimaryManifest,
        savedSecondaryManifest,
        savedPrimaryCommitted,
      ] = await Promise.all([
        AsyncStorage.getItem(MANIFEST_SLOTS_SNAPSHOT_KEY),
        AsyncStorage.getItem(SLOT_REPLACEMENT_JOURNAL_KEY),
        AsyncStorage.getItem(PRIMARY_LANG_KEY),
        AsyncStorage.getItem(SECONDARY_LANG_KEY),
        AsyncStorage.getItem(CHILD_LANG_SLOT_KEY),
        AsyncStorage.getItem(PRIMARY_MANIFEST_SLOT_KEY),
        AsyncStorage.getItem(SECONDARY_MANIFEST_SLOT_KEY),
        AsyncStorage.getItem(PRIMARY_SELECTION_COMMITTED_KEY),
      ]);
      const savedSnapshot = parseManifestSlotsSnapshot(
        savedManifestSlotsSnapshot,
        (selection) =>
          inferLegacyManifestDelivery(selection, contentSource),
      );
      const interruptedReplacement = parseSlotReplacementJournal(
        savedSlotReplacementJournal,
      );
      if (interruptedReplacement) {
        logReplacementEvent('startup-journal-found', {
          state: interruptedReplacement.state,
          kind: interruptedReplacement.kind,
        });
        if (
          shouldRestoreInterruptedReplacement(
            interruptedReplacement,
            savedSnapshot,
          )
        ) {
          logReplacementEvent('startup-recovery-restore');
          await restoreContentReplacementBackup(interruptedReplacement.backup);
          logReplacementEvent('startup-recovery-restore-complete');
        } else {
          logReplacementEvent('startup-recovery-finalize');
          await discardContentReplacementBackup(interruptedReplacement.backup);
          logReplacementEvent('startup-recovery-finalize-complete');
        }
        await AsyncStorage.removeItem(SLOT_REPLACEMENT_JOURNAL_KEY);
        logReplacementEvent('startup-journal-removed');
      } else if (savedSlotReplacementJournal) {
        await AsyncStorage.removeItem(SLOT_REPLACEMENT_JOURNAL_KEY);
      }
      const effectiveSavedPrimary = savedSnapshot?.primary.language ?? savedPrimary;
      const effectiveSavedSecondary =
        savedSnapshot?.secondary?.language ??
        (savedSnapshot ? 'null' : savedSecondary);
      const effectiveSavedSlot = savedSnapshot?.childSlot ?? savedSlot;
      const effectiveSavedPrimaryManifest = savedSnapshot
        ? JSON.stringify(savedSnapshot.primary)
        : savedPrimaryManifest;
      const effectiveSavedSecondaryManifest = savedSnapshot
        ? savedSnapshot.secondary
          ? JSON.stringify(savedSnapshot.secondary)
          : 'null'
        : savedSecondaryManifest;
      const freshSlotInstall =
        !savedSnapshot &&
        savedPrimaryManifest === null &&
        savedSecondaryManifest === null &&
        savedPrimary === null &&
        savedSecondary === null;
      const configuredPrimary = freshSlotInstall
        ? bundledChoiceForRole('PRIMARY')
        : null;
      const configuredSecondary = freshSlotInstall
        ? bundledChoiceForRole('SECONDARY')
        : null;

      const globalLanguages = getLanguages(manifest.web_apps);
      const legacyPrimary =
        effectiveSavedPrimary || savedLang || globalLanguages[0] || 'English - US';
      const legacySecondary =
        effectiveSavedSecondary &&
        effectiveSavedSecondary !== 'null' &&
        effectiveSavedSecondary !== legacyPrimary
          ? effectiveSavedSecondary
          : null;

      const legacyPrimarySelection = migrateSlotSelection(
        effectiveSavedPrimaryManifest,
        manifests,
        contentSource,
      );
      let resolvedPrimary =
        configuredPrimary?.selection ??
        savedSnapshot?.primary ??
        (legacyPrimarySelection
          ? inferLegacyManifestDelivery(
              legacyPrimarySelection,
              contentSource,
            )
          : null);
      if (
        resolvedPrimary?.type === 'other' &&
        resolvedPrimary.delivery === 'remote' &&
        !altEnabled
      ) {
        resolvedPrimary = languageSelection(
          resolvedPrimary.language,
          manifests,
          contentSource,
        );
      }
      if (!resolvedPrimary) {
        const langCode = manifest.web_apps.find((a) => a.language === legacyPrimary)?.langCode;
        resolvedPrimary = fallbackLanguageSelection(
          legacyPrimary,
          manifests,
          langCode,
          contentSource,
        );
      }
      // If a removed language no longer exists, recover to the first valid
      // language instead of leaving an empty primary slot.
      if (
        resolvedPrimary.type === 'language' &&
        resolvedPrimary.delivery === 'remote' &&
        // Only clobber same-bucket slots against an authoritative listing.
        // A cross-source slot or an errored/stale listing proves nothing
        // about whether the language still exists in the slot's own bucket.
        resolvedPrimary.source === contentSource &&
        !listed.error &&
        !globalLanguages.includes(resolvedPrimary.language) &&
        !manifests.some((m) => m.id === resolvedPrimary!.manifestId)
      ) {
        const fallback = globalLanguages[0] || 'English - US';
        const langCode = manifest.web_apps.find((a) => a.language === fallback)?.langCode;
        resolvedPrimary = fallbackLanguageSelection(
          fallback,
          manifests,
          langCode,
          contentSource,
        );
      }

      const legacySecondarySelection = migrateSlotSelection(
        effectiveSavedSecondaryManifest,
        manifests,
        contentSource,
      );
      let resolvedSecondary =
        configuredSecondary?.selection ??
        savedSnapshot?.secondary ??
        (legacySecondarySelection
          ? inferLegacyManifestDelivery(
              legacySecondarySelection,
              contentSource,
            )
          : null);
      if (
        resolvedSecondary?.type === 'other' &&
        resolvedSecondary.delivery === 'remote' &&
        !altEnabled
      ) {
        resolvedSecondary = languageSelection(
          resolvedSecondary.language,
          manifests,
          contentSource,
        );
      }
      if (!resolvedSecondary && legacySecondary) {
        const langCode = manifest.web_apps.find((a) => a.language === legacySecondary)?.langCode;
        resolvedSecondary = fallbackLanguageSelection(
          legacySecondary,
          manifests,
          langCode,
          contentSource,
        );
      }
      if (
        resolvedSecondary?.type === 'language' &&
        resolvedSecondary.delivery === 'remote' &&
        resolvedSecondary.source === contentSource &&
        !listed.error &&
        !globalLanguages.includes(resolvedSecondary.language) &&
        !manifests.some((m) => m.id === resolvedSecondary!.manifestId)
      ) {
        resolvedSecondary = null;
      }
      if (sameManifestSlotSelection(resolvedSecondary, resolvedPrimary)) {
        resolvedSecondary = null;
      }

      // The third slot exists only in version 5 snapshots (DEVSPEC §14.1);
      // there is no legacy key or baked role for it.
      let resolvedTertiary: ManifestSlotSelection | null =
        savedSnapshot?.tertiary ?? null;
      if (
        resolvedTertiary?.type === 'other' &&
        resolvedTertiary.delivery === 'remote' &&
        !altEnabled
      ) {
        resolvedTertiary = languageSelection(
          resolvedTertiary.language,
          manifests,
          contentSource,
        );
      }
      if (
        resolvedTertiary?.type === 'language' &&
        resolvedTertiary.delivery === 'remote' &&
        resolvedTertiary.source === contentSource &&
        !listed.error &&
        !globalLanguages.includes(resolvedTertiary.language) &&
        !manifests.some((m) => m.id === resolvedTertiary!.manifestId)
      ) {
        resolvedTertiary = null;
      }
      if (
        sameManifestSlotSelection(resolvedTertiary, resolvedPrimary) ||
        sameManifestSlotSelection(resolvedTertiary, resolvedSecondary)
      ) {
        resolvedTertiary = null;
      }

      const primaryResolved = configuredPrimary
        ? configuredPrimary
        : await resolveUsableSlot(resolvedPrimary, manifests, true);
      const secondaryResolved = configuredSecondary
        ? configuredSecondary
        : await resolveUsableSlot(resolvedSecondary, manifests, false);
      const tertiaryResolved = await resolveUsableSlot(
        resolvedTertiary,
        manifests,
        false,
      );
      resolvedPrimary = primaryResolved.selection!;
      resolvedSecondary = secondaryResolved.selection;
      resolvedTertiary = tertiaryResolved.selection;
      const resolvedPrimaryApps = primaryResolved.apps;
      const resolvedSecondaryApps = secondaryResolved.apps;
      const resolvedTertiaryApps = tertiaryResolved.apps;
      primaryManifestRef.current = resolvedPrimary;
      secondaryManifestRef.current = resolvedSecondary;
      tertiaryManifestRef.current = resolvedTertiary;
      primaryManifestAppsRef.current = resolvedPrimaryApps;
      secondaryManifestAppsRef.current = resolvedSecondaryApps;
      tertiaryManifestAppsRef.current = resolvedTertiaryApps;
      setPrimaryManifestState(resolvedPrimary);
      setSecondaryManifestState(resolvedSecondary);
      setTertiaryManifestState(resolvedTertiary);
      setPrimaryManifestApps(resolvedPrimaryApps);
      setSecondaryManifestApps(resolvedSecondaryApps);
      setTertiaryManifestApps(resolvedTertiaryApps);
      const primaryCommitted =
        savedPrimaryCommitted === 'true' ||
        wasOnboarded ||
        !!configuredPrimary;
      hasCommittedPrimarySelectionRef.current = primaryCommitted;
      setHasCommittedPrimarySelection(primaryCommitted);
      if (configuredPrimary) {
        await AsyncStorage.setItem(PRIMARY_SELECTION_COMMITTED_KEY, 'true');
      }
      const resolvedApps = combineManifestSlotApps(
        resolvedPrimaryApps,
        resolvedSecondaryApps,
        resolvedTertiaryApps,
      );
      setWebApps(resolvedApps);
      registerManifestApps(resolvedApps);

      const effectivePrimary = selectionLabel(resolvedPrimary) || legacyPrimary;
      const effectiveSecondary = selectionLabel(resolvedSecondary);
      const effectiveTertiary = selectionLabel(resolvedTertiary);
      // Use saved slot so the child returns to the same position (primary,
      // secondary or tertiary) even if the parent has since changed which
      // language occupies that slot.
      const savedActiveSlot: ManifestSlotKind =
        effectiveSavedSlot === 'secondary' && !!effectiveSecondary
          ? 'secondary'
          : effectiveSavedSlot === 'tertiary' && !!effectiveTertiary
            ? 'tertiary'
            : 'primary';
      // Each child has their own language (DEVSPEC §7A.5). On the first start
      // with this version every child keeps the phone's one saved language.
      const resolvedSlots = {
        primary: resolvedPrimary,
        secondary: resolvedSecondary,
        tertiary: resolvedTertiary,
      };
      if (!childLanguagesRef.current) {
        const seed = () =>
          seedChildLanguages(
            childStateRef.current ? liveChildren(childStateRef.current).map((c) => c.id) : [],
            savedActiveSlot,
            resolvedSlots,
          );
        let languagesByChild: ChildLanguages;
        try {
          const stored = await loadChildLanguages();
          languagesByChild = stored ?? seed();
          if (!stored) await saveChildLanguages(languagesByChild);
        } catch {
          // Unreadable storage: use the phone's language for this session and
          // leave whatever is stored alone.
          languagesByChild = seed();
        }
        childLanguagesRef.current = languagesByChild;
        setChildLanguages(languagesByChild);
      }
      const resolvedSlot = activeChildSlot(resolvedSlots);
      childLangSlotRef.current = resolvedSlot;
      setSelectedLanguageSlotState(resolvedSlot);
      registerManifestApps(
        resolvedSlot === 'secondary'
          ? resolvedSecondaryApps
          : resolvedSlot === 'tertiary'
            ? resolvedTertiaryApps
            : resolvedPrimaryApps,
      );
      const effectiveActive =
        resolvedSlot === 'secondary'
          ? effectiveSecondary!
          : resolvedSlot === 'tertiary'
            ? effectiveTertiary!
            : effectivePrimary;

      setPrimaryLanguageState(effectivePrimary);
      setSecondaryLanguageState(effectiveSecondary);
      setTertiaryLanguageState(effectiveTertiary);
      setSelectedLanguageState(effectiveActive);
      await persistManifestSlots(
        manifestResolutionGenerationRef.current,
        resolvedPrimary,
        resolvedSecondary,
        resolvedSlot,
        resolvedTertiary,
      );

      const stored = await AsyncStorage.getItem(CACHED_APPS_KEY);
      if (stored) {
        const ids: number[] = JSON.parse(stored);
        setCachedAppIds(new Set(ids));
      }

      const storedUsage = await AsyncStorage.getItem(TOTAL_USAGE_KEY);
      if (storedUsage) {
        const secs = Number(storedUsage);
        setTotalUsageSeconds(secs);
        totalUsageSecondsRef.current = secs;
      }

      const storedSessions = await AsyncStorage.getItem(TOTAL_SESSIONS_KEY);
      if (storedSessions) {
        const n = Number(storedSessions);
        setTotalUsageSessions(n);
        totalUsageSessionsRef.current = n;
      }

      // Child-only play aggregates (ad-conversion milestone signals).
      const storedChildPlay = await AsyncStorage.getItem(CHILD_PLAY_SECONDS_KEY);
      if (storedChildPlay) {
        const n = Number(storedChildPlay);
        if (Number.isFinite(n)) childPlaySecondsRef.current = n;
      }
      const storedChildSessions = await AsyncStorage.getItem(CHILD_SESSIONS_KEY);
      if (storedChildSessions) {
        const n = Number(storedChildSessions);
        if (Number.isFinite(n)) childSessionsRef.current = n;
      }
      const storedHabitLongest = Number(await AsyncStorage.getItem(HABIT_LONGEST_KEY));
      if (Number.isFinite(storedHabitLongest) && storedHabitLongest > 0) {
        deviceLongestHabitRef.current = storedHabitLongest;
      }
      const storedChildDayMap = await AsyncStorage.getItem(CHILD_USAGE_BY_DAY_KEY);
      if (storedChildDayMap) {
        try {
          childUsageByDayRef.current = JSON.parse(storedChildDayMap) as Record<string, DayBucket>;
        } catch {}
      }

      const storedAppUsage = await AsyncStorage.getItem(APP_USAGE_KEY);
      if (storedAppUsage) {
        try {
          const parsedApp: Record<number, AppUsageEntry> = JSON.parse(storedAppUsage);
          // Backfill sessions for entries persisted before the field existed.
          for (const k of Object.keys(parsedApp)) {
            const e = parsedApp[Number(k)];
            if (typeof e.sessions !== 'number') e.sessions = 0;
          }
          setAppUsageMap(parsedApp);
          appUsageMapRef.current = parsedApp;
        } catch {}
      }

      // usage_by_day: read v2 ({seconds,sessions}); if absent, migrate the
      // legacy v1 (Record<date, seconds>) shape once. Full history — no prune.
      let dayMap: Record<string, DayBucket> = {};
      const storedDayUsageV2 = await AsyncStorage.getItem(USAGE_BY_DAY_KEY);
      if (storedDayUsageV2) {
        try {
          dayMap = JSON.parse(storedDayUsageV2) as Record<string, DayBucket>;
        } catch {}
      } else {
        const storedDayUsageV1 = await AsyncStorage.getItem(USAGE_BY_DAY_KEY_V1);
        if (storedDayUsageV1) {
          try {
            const v1: Record<string, number> = JSON.parse(storedDayUsageV1);
            for (const k of Object.keys(v1)) {
              dayMap[k] = { seconds: v1[k] ?? 0, sessions: 0 };
            }
            await persistUsageByDay(dayMap);
          } catch {}
        }
      }
      setUsageByDayMap(dayMap);
      usageByDayMapRef.current = dayMap;

      // date_of_install & country_installed: set-once on first launch.
      let dateOfInstall = await AsyncStorage.getItem(DATE_OF_INSTALL_KEY);
      if (!dateOfInstall) {
        dateOfInstall = new Date().toISOString();
        try {
          await AsyncStorage.setItem(DATE_OF_INSTALL_KEY, dateOfInstall);
        } catch {}
      }
      dateOfInstallRef.current = dateOfInstall;

      let countryInstalled = await AsyncStorage.getItem(COUNTRY_INSTALLED_KEY);
      if (!countryInstalled) {
        countryInstalled = getDeviceCountryCode();
        if (countryInstalled) {
          try {
            await AsyncStorage.setItem(COUNTRY_INSTALLED_KEY, countryInstalled);
          } catch {}
        }
      }
      countryInstalledRef.current = countryInstalled;

      const storedLevel = await AsyncStorage.getItem(ONBOARDING_LEVEL_KEY);
      if (storedLevel) {
        setOnboardingLevelState(storedLevel);
        onboardingLevelRef.current = storedLevel;
      }

      // Scan which games are already stored in the local FileSystem so the
      // WebView can load them immediately without waiting for re-setup.
      const { available: localIds } = await scanCurrentLocalApps(resolvedApps);
      setLocallyAvailableAppIds(localIds);

      // Cache-presence boot gate: even if @cr_onboarded_v1 is true, verify
      // that the primary language actually has its content on disk. If the
      // user wiped app storage / re-installed, force the wizard back open so
      // they get a clean re-download instead of a broken home screen.
      let stillOnboarded = wasOnboarded;
      if (wasOnboarded) {
        const primaryAppIds = resolvedPrimaryApps
          .filter((a) => a.cacheable !== false)
          .map((a) => a.appId);
        const primaryHasContent =
          primaryAppIds.length === 0 ||
          primaryAppIds.some((id) => localIds.has(id));
        if (!primaryHasContent) {
          stillOnboarded = false;
          try {
            await AsyncStorage.removeItem(ONBOARDED_KEY);
          } catch {}
        }
      }
      setIsOnboarded(stillOnboarded);

      sessionStartRef.current = Date.now();
      hydratedRef.current = true;
      // Count this launch as one app session (debounced so a near-immediate
      // AppState 'active' bounce doesn't double it).
      noteAppSessionStart();
      // A child screen gained focus before hydration finished (e.g. cold
      // launch straight into the child home) — replay the deferred entry now.
      if (childPendingEnterRef.current) {
        childPendingEnterRef.current = false;
        enterChildArea();
      }
    } catch {
      setError(t('common.connect'));
    } finally {
      setIsLoading(false);
    }
  }, [
    enterChildArea,
    noteAppSessionStart,
    persistManifestSlots,
    persistUsageByDay,
    registerManifestApps,
    resolveUsableSlot,
  ]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const markAppCached = useCallback((appId: number) => {
    setCachedAppIds((prev) => {
      if (prev.has(appId)) return prev;
      const next = new Set(prev);
      next.add(appId);
      AsyncStorage.setItem(CACHED_APPS_KEY, JSON.stringify(Array.from(next)));
      return next;
    });
  }, []);

  // Makes a slot the ACTIVE one: what child home and Parent home show. Which
  // slot that is follows the active child's language (DEVSPEC §7A.5).
  const applySelectedLanguageSlot = useCallback((slot: ManifestSlotKind) => {
    const lang = selectionLabel(getSlotSelection(slot));
    if (!lang) return;
    setSelectedLanguageState(lang);
    saveLanguage(lang);
    childLangSlotRef.current = slot;
    setSelectedLanguageSlotState(slot);
    const activeApps = getSlotApps(slot);
    registerManifestApps(activeApps);
    void reconcileLocallyAvailableApps(
      activeApps,
    );
    const primary = primaryManifestRef.current;
    if (primary) {
      void persistManifestSlots(
        manifestResolutionGenerationRef.current,
        primary,
        secondaryManifestRef.current,
        slot,
      );
    }
  }, [
    getSlotApps,
    getSlotSelection,
    persistManifestSlots,
    reconcileLocallyAvailableApps,
    registerManifestApps,
  ]);

  const setChildLanguageSlot = useCallback(
    (childId: string, slot: ManifestSlotKind) => {
      const selection = getSlotSelection(slot);
      if (!selection) return;
      const next = {
        ...childLanguagesRef.current,
        [childId]: childLanguageChoice(selection),
      };
      childLanguagesRef.current = next;
      setChildLanguages(next);
      void saveChildLanguages(next);
      if (childId === childStateRef.current?.activeChildId) {
        applySelectedLanguageSlot(slot);
      }
    },
    [applySelectedLanguageSlot, getSlotSelection],
  );

  // Follow the active child: a different child, or languages moved between
  // slots, can mean a different active slot.
  const activeChildIdForLanguage = childState?.activeChildId;
  useEffect(() => {
    if (isLoading || isManifestSlotReplacementActive || !childLanguagesRef.current) return;
    const slot = activeChildSlot({
      primary: primaryManifestRef.current,
      secondary: secondaryManifestRef.current,
      tertiary: tertiaryManifestRef.current,
    });
    if (slot !== selectedLanguageSlot) applySelectedLanguageSlot(slot);
  }, [
    activeChildIdForLanguage,
    activeChildSlot,
    applySelectedLanguageSlot,
    isLoading,
    isManifestSlotReplacementActive,
    primaryManifest,
    secondaryManifest,
    selectedLanguageSlot,
    tertiaryManifest,
  ]);

  const releaseReplacedManifestApps = useCallback(async (
    previous: WebApp[],
    retained: WebApp[],
  ) => {
    // Run only after the replacement download completes. Provenance, not the
    // numeric id alone, decides ownership because PUBLIC/CMS manifests may
    // reuse the same appId for different layouts or pack revisions.
    const obsoleteApps = manifestAppsToReleaseByProvenance(previous, retained);
    const retainedStorage = new Set(retained.map(manifestAppStorageIdentity));
    for (const obsolete of obsoleteApps) {
      // A replacement written into the same physical layout already replaced
      // the old bytes in place. Deleting that path would delete the new copy.
      if (retainedStorage.has(manifestAppStorageIdentity(obsolete))) continue;
      await deleteCachedApp(obsolete.appId, {
        preserveSharedLanguageFiles: sharesRetainedLanguageFiles(obsolete, retained),
        layoutOverride: appLayoutFor(obsolete),
        scopeOverride: {
          source: obsolete.contentSource,
          manifestId: obsolete.manifestId,
        },
      });
      unregisterAppLayout(obsolete.appId, {
        source: obsolete.contentSource,
        manifestId: obsolete.manifestId,
      });
    }
    const retainedIds = new Set(retained.map((app) => app.appId));
    const obsoleteIds = Array.from(
      new Set(
        obsoleteApps
          .map((app) => app.appId)
          .filter((appId) => !retainedIds.has(appId)),
      ),
    );
    unregisterAppLayouts(obsoleteIds);
    if (obsoleteIds.length) {
      setLocallyAvailableAppIds((prev) => {
        const next = new Set(prev);
        obsoleteIds.forEach((appId) => next.delete(appId));
        return next;
      });
    }
  }, []);

  const replacementManifestIsReady = useCallback(async (apps: WebApp[]) => {
    const { available } = await scanCurrentLocalApps(apps);
    return areRequiredManifestAppsAvailable(apps, available);
  }, []);
  releaseReplacedManifestAppsRef.current = releaseReplacedManifestApps;
  replacementManifestIsReadyRef.current = replacementManifestIsReady;

  const releasePendingSlotApps = useCallback(async (
    kind: ManifestSlotKind,
  ) => {
    const previous = pendingReplacedAppsRef.current[kind];
    if (previous.length === 0) return;
    const currentApps = getSlotApps(kind);
    if (!(await replacementManifestIsReady(currentApps))) return;
    await releaseReplacedManifestApps(previous, allSlotApps());
    pendingReplacedAppsRef.current[kind] = [];
  }, [allSlotApps, getSlotApps, releaseReplacedManifestApps, replacementManifestIsReady]);

  const downloadForManifestSlot = useCallback(async (
    kind: ManifestSlotKind,
    phase: ContentPhase = 'both',
  ) => {
    const selection = getSlotSelection(kind);
    if (!selection) return;
    const apps = getSlotApps(kind);
    await runDownloadForLanguage(selectionLabel(selection)!, true, phase, {
      kind,
      selection,
      apps,
    });
    if (
      phase !== 'download' &&
      getSlotSelection(kind)?.manifestId === selection.manifestId
    ) {
      await releasePendingSlotApps(kind);
    }
  }, [getSlotApps, getSlotSelection, releasePendingSlotApps, runDownloadForLanguage]);

  type PreparedSlotReplacement = {
    kind: ManifestSlotKind;
    generation: number;
    selection: ManifestSlotSelection | null;
    apps: WebApp[];
    previousApps: WebApp[];
    backup: ContentReplacementBackup | null;
  };
  const slotReplacementInFlightRef = useRef<Promise<void> | null>(null);
  const slotReplacementAbortControllerRef = useRef<AbortController | null>(null);
  const cancelManifestSlotReplacement = useCallback(() => {
    slotReplacementAbortControllerRef.current?.abort();
  }, []);

  /**
   * Settings-only atomic replacement path. Resolve and acquire the requested
   * manifest without changing the configured slot, verify every required app,
   * then persist/commit the new slot and finally release old slot-only files.
   */
  const replaceManifestSlot = useCallback(
    async (
      kind: ManifestSlotKind,
      selection: ManifestSlotSelection | null,
    ): Promise<void> => {
      if (kind === 'primary' && !selection) {
        throw new Error('A primary language is required.');
      }
      if (slotReplacementInFlightRef.current) {
        throw new Error('Another language replacement is already in progress.');
      }

      const job = (async () => {
        const abortController = new AbortController();
        slotReplacementAbortControllerRef.current = abortController;
        setIsManifestSlotReplacementActive(true);
        let preparedBackup: ContentReplacementBackup | null = null;
        let snapshotCommitted = false;
        blockingSlotReplacementRef.current = true;
        setIsSettingUpOffline(true);
        setOfflineProgress({
          appsTotal: 0,
          appsDone: 0,
          filesTotal: 0,
          filesDone: 0,
          currentLabel: t('lang.preparing'),
        });
        try {
          await runAtomicSlotReplacement<PreparedSlotReplacement>({
            prepare: async () => {
              throwIfPackDownloadAborted(abortController.signal);
              const generation = ++manifestResolutionGenerationRef.current;
              logReplacementEvent('prepare-start', {
                kind,
                to: selection?.manifestId ?? null,
              });
              const apps = selection
                ? await resolveManifestSelectionApps(selection)
                : [];
              if (generation !== manifestResolutionGenerationRef.current) {
                throw new Error(t('lang.changeFailed'));
              }
              if (apps === null) {
                throw new Error(
                  `Manifest "${selection!.displayName}" is unavailable.`,
                );
              }
              throwIfPackDownloadAborted(abortController.signal);
              return {
                kind,
                generation,
                selection,
                apps,
                previousApps: getSlotApps(kind),
                backup: null,
              };
            },
            acquire: async (prepared) => {
              if (!prepared.selection) return;
              throwIfPackDownloadAborted(abortController.signal);
              const roots = prepared.apps
                .filter((app) => app.cacheable !== false)
                .flatMap(getInstallRootsForApp);
              prepared.backup = await createContentReplacementBackup(
                roots,
                `${prepared.generation}-${prepared.kind}`,
              );
              preparedBackup = prepared.backup;
              logReplacementEvent('backup-created', {
                roots: roots.length,
                backedUp: prepared.backup?.entries.length ?? 0,
              });
              throwIfPackDownloadAborted(abortController.signal);
              if (prepared.backup) {
                const journal: PersistedSlotReplacementJournal = {
                  version: 1,
                  state: 'acquiring',
                  kind: prepared.kind,
                  nextSelection: prepared.selection,
                  backup: prepared.backup,
                };
                await AsyncStorage.setItem(
                  SLOT_REPLACEMENT_JOURNAL_KEY,
                  JSON.stringify(journal),
                );
                logReplacementEvent('journal-acquiring-written');
              }
              await atReplacementCheckpoint('after-journal-acquiring');
              await consumeSimulatedDiskFull();
              await runDownloadForLanguage(
                selectionLabel(prepared.selection)!,
                true,
                'both',
                {
                  kind: prepared.kind,
                  selection: prepared.selection,
                  apps: prepared.apps,
                  signal: abortController.signal,
                },
              );
              throwIfPackDownloadAborted(abortController.signal);
              if (prepared.generation !== manifestResolutionGenerationRef.current) {
                throw new Error(t('lang.changeFailed'));
              }
              logReplacementEvent('acquire-complete');
            },
            verify: async (prepared) => {
              let ok = true;
              if (prepared.selection) {
                throwIfPackDownloadAborted(abortController.signal);
                ok = await replacementManifestIsReady(prepared.apps);
              }
              logReplacementEvent('verify-result', { ok });
              return ok;
            },
            commit: async (prepared) => {
              throwIfPackDownloadAborted(abortController.signal);
              if (prepared.generation !== manifestResolutionGenerationRef.current) {
                throw new Error(t('lang.changeFailed'));
              }
              const requiredCount = prepared.apps.filter(
                (app) => app.cacheable !== false,
              ).length;
              setOfflineProgress({
                appsTotal: requiredCount,
                appsDone: requiredCount,
                filesTotal: 1,
                filesDone: 1,
                currentLabel: t('lang.finishing'),
              });

              const nextPrimary =
                prepared.kind === 'primary'
                  ? prepared.selection!
                  : primaryManifestRef.current!;
              const nextSecondary =
                prepared.kind === 'secondary'
                  ? prepared.selection
                  : secondaryManifestRef.current;
              const nextTertiary =
                prepared.kind === 'tertiary'
                  ? prepared.selection
                  : tertiaryManifestRef.current;
              // The child stays in their language when it moves to another
              // slot, and goes to the first one when it is removed.
              const nextChildSlot = activeChildSlot({
                primary: nextPrimary,
                secondary: nextSecondary,
                tertiary: nextTertiary,
              });

              if (prepared.backup) {
                const readyJournal: PersistedSlotReplacementJournal = {
                  version: 1,
                  state: 'ready',
                  kind: prepared.kind,
                  nextSelection: prepared.selection,
                  backup: prepared.backup,
                };
                await AsyncStorage.setItem(
                  SLOT_REPLACEMENT_JOURNAL_KEY,
                  JSON.stringify(readyJournal),
                );
                logReplacementEvent('journal-ready-written');
              }
              // Persist the complete slot snapshot before making it visible.
              // A storage failure therefore leaves the old in-memory contract
              // intact and retryable.
              await persistManifestSlots(
                prepared.generation,
                nextPrimary,
                nextSecondary,
                nextChildSlot,
                nextTertiary,
              );
              if (
                prepared.generation !==
                manifestResolutionGenerationRef.current
              ) {
                throw new Error(
                  t('lang.changeFailed'),
                );
              }
              snapshotCommitted = true;
              logReplacementEvent('slots-persisted', { kind: prepared.kind });
              await atReplacementCheckpoint('after-persist-slots');

              if (prepared.kind === 'primary') {
                primaryManifestRef.current = prepared.selection!;
                primaryManifestAppsRef.current = prepared.apps;
                setPrimaryManifestState(prepared.selection!);
                setPrimaryManifestApps(prepared.apps);
                setPrimaryLanguageState(selectionLabel(prepared.selection)!);
                hasCommittedPrimarySelectionRef.current = true;
                setHasCommittedPrimarySelection(true);
                await AsyncStorage.setItem(
                  PRIMARY_SELECTION_COMMITTED_KEY,
                  'true',
                );
              } else if (prepared.kind === 'secondary') {
                secondaryManifestRef.current = prepared.selection;
                secondaryManifestAppsRef.current = prepared.apps;
                setSecondaryManifestState(prepared.selection);
                setSecondaryManifestApps(prepared.apps);
                setSecondaryLanguageState(selectionLabel(prepared.selection));
              } else {
                tertiaryManifestRef.current = prepared.selection;
                tertiaryManifestAppsRef.current = prepared.apps;
                setTertiaryManifestState(prepared.selection);
                setTertiaryManifestApps(prepared.apps);
                setTertiaryLanguageState(selectionLabel(prepared.selection));
              }

              childLangSlotRef.current = nextChildSlot;
              setSelectedLanguageSlotState(nextChildSlot);
              const activeSelection = getSlotSelection(nextChildSlot);
              const activeApps = getSlotApps(nextChildSlot);
              const activeLabel = selectionLabel(activeSelection) ?? '';
              setSelectedLanguageState(activeLabel);
              saveLanguage(activeLabel);

              const combined = allSlotApps();
              setWebApps(combined);
              registerManifestApps(combined);
              registerManifestApps(activeApps);
              await reconcileLocallyAvailableApps(activeApps).catch((error) => {
                console.warn(
                  '[ManifestSwitch] post-commit availability refresh failed',
                  error,
                );
              });
              standardTriggeredKeyRef.current = '';
              logReplacementEvent('commit-complete');
            },
            cleanup: async (prepared) => {
              logReplacementEvent('cleanup-start');
              await atReplacementCheckpoint('before-cleanup');
              try {
                await releaseReplacedManifestApps(
                  prepared.previousApps,
                  allSlotApps(),
                );
              } catch (error) {
                // The new slot is already durable and playable. Cleanup is
                // best-effort here; never misreport a committed replacement
                // as failed or roll it back because stale files could not be
                // reclaimed on this pass.
                console.warn('[ManifestSwitch] old content cleanup failed', error);
              }
              await discardContentReplacementBackup(prepared.backup);
              await AsyncStorage.removeItem(SLOT_REPLACEMENT_JOURNAL_KEY).catch(
                () => {},
              );
              preparedBackup = null;
              logReplacementEvent('cleanup-complete');
            },
          });
        } catch (error) {
          logReplacementEvent('replacement-failed', {
            committed: snapshotCommitted,
            message: error instanceof Error ? error.message : String(error),
          });
          if (!snapshotCommitted) {
            logReplacementEvent('restore-start');
            await restoreContentReplacementBackup(preparedBackup).catch(
              (restoreError) => {
                console.error(
                  '[ManifestSwitch] failed to restore previous content',
                  restoreError,
                );
                throw restoreError;
              },
            );
            await AsyncStorage.removeItem(SLOT_REPLACEMENT_JOURNAL_KEY).catch(
              () => {},
            );
            preparedBackup = null;
            logReplacementEvent('restore-complete');
          }
          // Acquisition can register transient availability. Restore the old
          // active slot's exact view on failure; its selection and files were
          // never committed or released.
          const activeApps = activeManifestApps();
          registerManifestApps(activeApps);
          await reconcileLocallyAvailableApps(activeApps);
          throw error;
        } finally {
          if (slotReplacementAbortControllerRef.current === abortController) {
            slotReplacementAbortControllerRef.current = null;
          }
          setIsManifestSlotReplacementActive(false);
          blockingSlotReplacementRef.current = false;
          setIsSettingUpOffline(false);
          setOfflineProgress(null);
        }
      })();

      slotReplacementInFlightRef.current = job;
      try {
        await job;
      } finally {
        if (slotReplacementInFlightRef.current === job) {
          slotReplacementInFlightRef.current = null;
        }
      }
    },
    [
      activeManifestApps,
      allSlotApps,
      getSlotApps,
      getSlotSelection,
      persistManifestSlots,
      reconcileLocallyAvailableApps,
      registerManifestApps,
      releaseReplacedManifestApps,
      replacementManifestIsReady,
      resolveManifestSelectionApps,
      runDownloadForLanguage,
    ],
  );

  // ── Automatic listing retry (issue #4, DEVSPEC §14 "Listing retry") ──────
  // A start with no internet leaves the listing in `error` (and the global
  // manifest on its fallback). Nothing else asks again, so the pickers would
  // stay empty until a restart. Retry on a back-off timer while needed, and at
  // once on foreground. The rule is `manifestListingRetryDecision`.
  const listingRetryStateRef = useRef({
    manifestListing,
    isOfflineFallback,
    isLoading,
    appActive: AppState.currentState === 'active',
  });
  const refreshManifestForTogglesRef = useRef(refreshManifestForToggles);
  useEffect(() => {
    refreshManifestForTogglesRef.current = refreshManifestForToggles;
  }, [refreshManifestForToggles]);
  const listingRetryRef = useRef<ReturnType<typeof createListingRetryController> | null>(null);

  useEffect(() => {
    const decide = () => {
      const st = listingRetryStateRef.current;
      return manifestListingRetryDecision({
        listingStatus: st.manifestListing.status,
        listingSource: st.manifestListing.source,
        activeSource: activeContentSource(),
        isOfflineFallback: st.isOfflineFallback,
        serverFreeMode: isServerFreeMode(),
        appActive: st.appActive,
        isLoading: st.isLoading,
        replacementInFlight: slotReplacementInFlightRef.current !== null,
      });
    };
    const controller = createListingRetryController({
      decide,
      retry: () => {
        console.log('[manifestListing] automatic retry');
        return refreshManifestForTogglesRef.current({ keepRows: true });
      },
    });
    listingRetryRef.current = controller;
    const sub = AppState.addEventListener('change', (next: AppStateStatus) => {
      const wasActive = listingRetryStateRef.current.appActive;
      listingRetryStateRef.current = {
        ...listingRetryStateRef.current,
        appActive: next === 'active',
      };
      if (next === 'active' && !wasActive) controller.retryNow();
      else controller.sync();
    });
    controller.sync();
    return () => {
      sub.remove();
      controller.stop();
      listingRetryRef.current = null;
    };
  }, []);

  useEffect(() => {
    listingRetryStateRef.current = {
      ...listingRetryStateRef.current,
      manifestListing,
      isOfflineFallback,
      isLoading,
    };
    listingRetryRef.current?.sync();
  }, [
    manifestListing,
    isOfflineFallback,
    isLoading,
    serverFreeMode,
    isManifestSlotReplacementActive,
  ]);

  const setPrimaryManifest = useCallback(async (selection: ManifestSlotSelection) => {
    const generation = ++manifestResolutionGenerationRef.current;
    const previousApps = primaryManifestAppsRef.current;
    const apps = await resolveManifestSelectionApps(selection);
    if (generation !== manifestResolutionGenerationRef.current) return;
    if (apps === null) {
      throw new Error(`Alternate manifest "${selection.displayName}" is unavailable.`);
    }
    pendingReplacedAppsRef.current.primary = combineManifestSlotApps(
      pendingReplacedAppsRef.current.primary,
      previousApps,
    );
    primaryManifestRef.current = selection;
    primaryManifestAppsRef.current = apps;
    setPrimaryManifestState(selection);
    setPrimaryManifestApps(apps);
    const combined = combineManifestSlotApps(
      apps,
      secondaryManifestAppsRef.current,
      tertiaryManifestAppsRef.current,
    );
    setWebApps(combined);
    registerManifestApps(combined);
    registerManifestApps(apps);
    await reconcileLocallyAvailableApps(apps);
    if (generation !== manifestResolutionGenerationRef.current) return;
    const label = selectionLabel(selection)!;
    setPrimaryLanguageState(label);
    setSelectedLanguageState(label);
    childLangSlotRef.current = 'primary';
    setSelectedLanguageSlotState('primary');
    saveLanguage(label);
    try {
      await persistManifestSlots(
        generation,
        selection,
        secondaryManifestRef.current,
        'primary',
      );
    } catch {}
    if (generation === manifestResolutionGenerationRef.current) {
      standardTriggeredKeyRef.current = '';
    }
    // Acquire the exact replacement before releasing content exclusively owned
    // by the previous manifest. The UI already reflects the new contract.
    try {
      await runDownloadForLanguage(label, false, 'both', {
        kind: 'primary',
        selection,
        apps,
      });
      if (
        generation === manifestResolutionGenerationRef.current &&
        await replacementManifestIsReady(primaryManifestAppsRef.current)
      ) {
        await releasePendingSlotApps('primary');
      }
    } catch (e) {
      console.warn(`[ManifestSwitch] replacement download failed for "${label}"`, e);
    }
  }, [
    persistManifestSlots,
    reconcileLocallyAvailableApps,
    registerManifestApps,
    releasePendingSlotApps,
    replacementManifestIsReady,
    resolveManifestSelectionApps,
    runDownloadForLanguage,
  ]);

  const setSecondaryManifest = useCallback(
    async (selection: ManifestSlotSelection | null) => {
      const generation = ++manifestResolutionGenerationRef.current;
      const previousApps = secondaryManifestAppsRef.current;
      const apps = selection ? await resolveManifestSelectionApps(selection) : [];
      if (generation !== manifestResolutionGenerationRef.current) return;
      if (apps === null) {
        throw new Error(`Alternate manifest "${selection!.displayName}" is unavailable.`);
      }
      pendingReplacedAppsRef.current.secondary = combineManifestSlotApps(
        pendingReplacedAppsRef.current.secondary,
        previousApps,
      );
      secondaryManifestRef.current = selection;
      secondaryManifestAppsRef.current = apps;
      setSecondaryManifestState(selection);
      setSecondaryManifestApps(apps);
      const combined = combineManifestSlotApps(
        primaryManifestAppsRef.current,
        apps,
        tertiaryManifestAppsRef.current,
      );
      setWebApps(combined);
      registerManifestApps(combined);
      const label = selectionLabel(selection);
      setSecondaryLanguageState(label);
      if (childLangSlotRef.current === 'secondary') {
        if (label) {
          registerManifestApps(apps);
          setSelectedLanguageState(label);
          saveLanguage(label);
        } else {
          childLangSlotRef.current = 'primary';
          setSelectedLanguageSlotState('primary');
          setSelectedLanguageState(selectionLabel(primaryManifestRef.current) ?? '');
        }
      }
      const activeApps =
        childLangSlotRef.current === 'secondary'
          ? apps
          : primaryManifestAppsRef.current;
      registerManifestApps(activeApps);
      await reconcileLocallyAvailableApps(activeApps);
      if (generation !== manifestResolutionGenerationRef.current) return;
      try {
        await persistManifestSlots(
          generation,
          primaryManifestRef.current!,
          selection,
          childLangSlotRef.current,
        );
      } catch {}
      if (generation === manifestResolutionGenerationRef.current) {
        standardTriggeredKeyRef.current = '';
      }
      if (selection) {
        try {
          const nextLabel = selectionLabel(selection)!;
          await runDownloadForLanguage(nextLabel, false, 'both', {
            kind: 'secondary',
            selection,
            apps,
          });
          if (
            generation === manifestResolutionGenerationRef.current &&
            await replacementManifestIsReady(secondaryManifestAppsRef.current)
          ) {
            await releasePendingSlotApps('secondary');
          }
        } catch (e) {
          console.warn(`[ManifestSwitch] replacement download failed for "${selection.displayName}"`, e);
        }
      } else {
        await releaseReplacedManifestApps(
          pendingReplacedAppsRef.current.secondary,
          combineManifestSlotApps(
            primaryManifestAppsRef.current,
            tertiaryManifestAppsRef.current,
          ),
        );
        pendingReplacedAppsRef.current.secondary = [];
      }
    },
    [
      persistManifestSlots,
      reconcileLocallyAvailableApps,
      registerManifestApps,
      releaseReplacedManifestApps,
      releasePendingSlotApps,
      replacementManifestIsReady,
      resolveManifestSelectionApps,
      runDownloadForLanguage,
    ],
  );

  // Compatibility language setters used by onboarding. They translate the
  // display string into a stable language-manifest selection.
  const setPrimaryLanguage = useCallback(async (lang: string) => {
    const langCode = globalManifestAppsRef.current.find((a) => a.language === lang)?.langCode;
    await setPrimaryManifest(
      fallbackLanguageSelection(
        lang,
        availableManifestsRef.current,
        langCode,
        activeContentSource(),
      ),
    );
  }, [setPrimaryManifest]);

  // Changes the CONFIGURED secondary language.
  // Persists 'null' as the string 'null' so we know the user explicitly cleared it.
  // Pure setter — does NOT trigger a download. Settings/onboarding call
  // downloadForLanguage themselves so they can await the result and react
  // to errors (vs a fire-and-forget background job racing onboarding).
  const setSecondaryLanguage = useCallback(async (lang: string | null) => {
    if (!lang) {
      await setSecondaryManifest(null);
      return;
    }
    const langCode = globalManifestAppsRef.current.find((a) => a.language === lang)?.langCode;
    await setSecondaryManifest(
      fallbackLanguageSelection(
        lang,
        availableManifestsRef.current,
        langCode,
        activeContentSource(),
      ),
    );
  }, [setSecondaryManifest]);

  useEffect(() => {
    if (altManifestsEnabled) return;
    const primaryFallback =
      primaryManifestRef.current?.type === 'other' &&
      primaryManifestRef.current.delivery === 'remote'
        ? primaryManifestRef.current.language
        : null;
    const secondaryFallback =
      secondaryManifestRef.current?.type === 'other' &&
      secondaryManifestRef.current.delivery === 'remote'
        ? secondaryManifestRef.current.language
        : null;
    const tertiaryFallback =
      tertiaryManifestRef.current?.type === 'other' &&
      tertiaryManifestRef.current.delivery === 'remote'
        ? languageSelection(
            tertiaryManifestRef.current.language,
            availableManifestsRef.current,
            activeContentSource(),
          )
        : null;
    const tertiaryIsAlternate =
      tertiaryManifestRef.current?.type === 'other' &&
      tertiaryManifestRef.current.delivery === 'remote';
    if (!primaryFallback && !secondaryFallback && !tertiaryIsAlternate) return;
    (async () => {
      if (primaryFallback) await setPrimaryLanguage(primaryFallback);
      if (secondaryFallback) await setSecondaryLanguage(secondaryFallback);
      // The third slot returns to its remembered language, or is emptied
      // when that language is not listed.
      if (tertiaryIsAlternate) await replaceManifestSlot('tertiary', tertiaryFallback);
    })().catch((e) => console.warn('[altManifests] fallback failed', e));
  }, [altManifestsEnabled, replaceManifestSlot, setPrimaryLanguage, setSecondaryLanguage]);

  const languages = useMemo(
    () => {
      const listed = availableManifests
        .filter((m) => m.type === 'language')
        .map((m) => m.displayName || m.name)
        .filter(Boolean);
      return listed.length > 0 ? Array.from(new Set(listed)).sort() : getLanguages(globalManifestAppsRef.current);
    },
    [availableManifests],
  );

  const preloadedManifestChoices = useMemo<PreloadedManifestChoice[]>(() => {
    return buildPreloadedManifestChoices(
      getBundledManifests(),
      getBundledWebAppsForManifest,
    );
  }, []);

  const filteredApps = useMemo(() => {
    const kind = matchingManifestSlotKind(
      selectedLanguage,
      primaryManifest,
      secondaryManifest,
      selectedLanguageSlot,
      tertiaryManifest,
    );
    if (kind === 'primary') return primaryManifestApps;
    if (kind === 'secondary') return secondaryManifestApps;
    if (kind === 'tertiary') return tertiaryManifestApps;
    return filterByLanguage(webApps, selectedLanguage);
  }, [
    primaryManifest,
    primaryManifestApps,
    secondaryManifest,
    secondaryManifestApps,
    tertiaryManifest,
    tertiaryManifestApps,
    selectedLanguage,
    selectedLanguageSlot,
    webApps,
  ]);

  // Compute current-week (Mon..Sun, local) totals from the day buckets.
  // Depends on currentDayKey so the chart recomputes at midnight / week rollover
  // even when no new activity has been flushed yet.
  const { weekTotalSeconds, weekDailySeconds, weekTodayIndex } = useMemo(() => {
    const today = new Date();
    const todayIdx = getMondayBasedIndex(today);
    // Monday of the current week, midnight local.
    const monday = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() - todayIdx,
    );
    const perDay: number[] = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(
        monday.getFullYear(),
        monday.getMonth(),
        monday.getDate() + i,
      );
      perDay.push(usageByDayMap[formatLocalDateKey(d)]?.seconds ?? 0);
    }
    return {
      weekTotalSeconds: perDay.reduce((a, b) => a + b, 0),
      weekDailySeconds: perDay,
      weekTodayIndex: todayIdx,
    };
    // currentDayKey intentionally listed: it forces re-derivation when the
    // local day changes (Date.now() advances but state otherwise wouldn't).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usageByDayMap, currentDayKey]);

  // Avatar mood from recent play (game seconds only — `sessions` also counts
  // container opens, which would make "played today" always true on launch):
  //   played today            → excited
  //   played in the last 3 days (but not today) → impatient
  //   no play for 3+ days     → sleepy
  const avatarMood = useMemo<'excited' | 'impatient' | 'sleepy'>(() => {
    const today = new Date();
    if ((usageByDayMap[formatLocalDateKey(today)]?.seconds ?? 0) > 0) return 'excited';
    for (let i = 1; i < 3; i++) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
      if ((usageByDayMap[formatLocalDateKey(d)]?.seconds ?? 0) > 0) return 'impatient';
    }
    return 'sleepy';
    // currentDayKey forces re-derivation when the local day changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usageByDayMap, currentDayKey]);

  const childProfiles = useMemo(
    () => (childState ? liveChildren(childState) : []),
    [childState],
  );
  const removedChildProfiles = useMemo(
    () => (childState ? removedChildren(childState) : []),
    [childState],
  );
  const activeChildId = childState?.activeChildId ?? null;
  const childLanguageSlots = useMemo(() => {
    const slots = {
      primary: primaryManifest,
      secondary: secondaryManifest,
      tertiary: tertiaryManifest,
    };
    return Object.fromEntries(
      childProfiles.map((c) => [c.id, slotForChildLanguage(childLanguages[c.id], slots)]),
    );
  }, [childLanguages, childProfiles, primaryManifest, secondaryManifest, tertiaryManifest]);
  const legacyOwnerChildId = childState ? firstChildId(childState) : null;
  const childStatsById = useMemo(() => childState?.stats ?? {}, [childState]);
  const childMoodById = useMemo(() => {
    const out: Record<string, ChildMood> = {};
    if (childState) {
      for (const c of childState.children) out[c.id] = moodFor(childState.stats[c.id]);
    }
    return out;
    // currentDayKey forces re-derivation when the local day changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [childState, currentDayKey]);

  const effectiveServerFreeMode = isServerFreeMode();

  const value = useMemo(
    () => ({
      webApps,
      filteredApps,
      languages,
      selectedLanguage,
      isLoading,
      error,
      isOfflineFallback,
      lastSyncedAt,
      primaryLanguage,
      setPrimaryLanguage,
      secondaryLanguage,
      setSecondaryLanguage,
      tertiaryLanguage,
      selectedLanguageSlot,
      childLanguageSlots,
      setChildLanguageSlot,
      refresh: loadData,
      manifestVersion,
      cachedAppIds,
      markAppCached,
      totalUsageSeconds,
      totalUsageSessions,
      appUsageMap,
      startActivityTimer,
      stopActivityTimer,
      enterChildArea,
      exitChildArea,
      weekTotalSeconds,
      weekDailySeconds,
      weekTodayIndex,
      avatarMood,
      weeklyGoalMinutes: WEEKLY_GOAL_MINUTES,
      crUserId,
      dataSyncDebug,
      setDataSyncDebug,
      blockOutsideTraffic,
      setBlockOutsideTraffic,
      availableManifests,
      manifestListing,
      retryManifestListing,
      primaryManifest,
      secondaryManifest,
      tertiaryManifest,
      primaryManifestApps,
      secondaryManifestApps,
      tertiaryManifestApps,
      setPrimaryManifest,
      setSecondaryManifest,
      replaceManifestSlot,
      cancelManifestSlotReplacement,
      preloadedManifestChoices,
      hasCommittedPrimarySelection,
      isManifestSlotReplacementActive,
      languageInstallStep,
      setLanguageInstallStep,
      downloadForManifestSlot,
      altManifestsEnabled,
      setAltManifestsEnabled,
      serverFreeMode,
      effectiveServerFreeMode,
      setServerFreeMode,
      useCmsBucket,
      setUseCmsBucket,
      isSettingUpOffline,
      offlineProgress,
      locallyAvailableAppIds,
      clearCachedAppsForLanguage,
      childAvatarId,
      setChildAvatar,
      childProfiles,
      removedChildProfiles,
      activeChildId,
      legacyOwnerChildId,
      childStatsById,
      childMoodById,
      selectChild,
      addChildProfile,
      removeChildProfile,
      renameChildProfile,
      getCoachQrText,
      litCoach: litCoachStore.coach,
      litCoachLoaded,
      setLitCoach,
      removeLitCoach,
      isOnboarded,
      markOnboarded,
      onboardingLevel,
      setOnboardingLevel,
      persistOnboardingLevel,
      installSource,
      installReferrer,
      installReferrerChecked,
      downloadForLanguage,
    }),
    [
      webApps,
      filteredApps,
      languages,
      selectedLanguage,
      isLoading,
      error,
      isOfflineFallback,
      lastSyncedAt,
      primaryLanguage,
      setPrimaryLanguage,
      secondaryLanguage,
      setSecondaryLanguage,
      tertiaryLanguage,
      selectedLanguageSlot,
      childLanguageSlots,
      setChildLanguageSlot,
      loadData,
      manifestVersion,
      cachedAppIds,
      markAppCached,
      totalUsageSeconds,
      totalUsageSessions,
      appUsageMap,
      startActivityTimer,
      stopActivityTimer,
      enterChildArea,
      exitChildArea,
      weekTotalSeconds,
      weekDailySeconds,
      weekTodayIndex,
      avatarMood,
      crUserId,
      dataSyncDebug,
      setDataSyncDebug,
      blockOutsideTraffic,
      setBlockOutsideTraffic,
      availableManifests,
      manifestListing,
      retryManifestListing,
      primaryManifest,
      secondaryManifest,
      tertiaryManifest,
      primaryManifestApps,
      secondaryManifestApps,
      tertiaryManifestApps,
      setPrimaryManifest,
      setSecondaryManifest,
      replaceManifestSlot,
      cancelManifestSlotReplacement,
      preloadedManifestChoices,
      hasCommittedPrimarySelection,
      isManifestSlotReplacementActive,
      languageInstallStep,
      setLanguageInstallStep,
      downloadForManifestSlot,
      altManifestsEnabled,
      setAltManifestsEnabled,
      serverFreeMode,
      effectiveServerFreeMode,
      setServerFreeMode,
      useCmsBucket,
      setUseCmsBucket,
      isSettingUpOffline,
      offlineProgress,
      locallyAvailableAppIds,
      clearCachedAppsForLanguage,
      childAvatarId,
      setChildAvatar,
      childProfiles,
      removedChildProfiles,
      activeChildId,
      legacyOwnerChildId,
      childStatsById,
      childMoodById,
      selectChild,
      addChildProfile,
      removeChildProfile,
      renameChildProfile,
      getCoachQrText,
      litCoachStore,
      litCoachLoaded,
      setLitCoach,
      removeLitCoach,
      isOnboarded,
      markOnboarded,
      onboardingLevel,
      setOnboardingLevel,
      persistOnboardingLevel,
      installSource,
      installReferrer,
      installReferrerChecked,
      downloadForLanguage,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useAppContext() {
  const context = useContext(AppContext);
  if (!context) throw new Error('useAppContext must be used within AppProvider');
  return context;
}
