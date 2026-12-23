import React, { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import {
  StyleSheet,
  View,
  Text,
  Pressable,
  ScrollView,
  Platform,
  ActivityIndicator,
  Alert,
  Switch,
  Modal,
  Share,
  Image,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Colors from '@/constants/colors';
import { t } from '@/lib/i18n';
import { getAvatarSource } from '@/lib/avatars';
import {
  useAppContext,
  MANIFEST_SLOTS_SNAPSHOT_KEY,
  SLOT_REPLACEMENT_JOURNAL_KEY,
} from '@/lib/AppContext';
import {
  REPLACEMENT_CHECKPOINTS,
  armReplacementCheckpoint,
  disarmReplacementCheckpoint,
  readArmedReplacementCheckpoint,
  setSimulateDiskFull,
  isSimulateDiskFullArmed,
  setSimulateContentRateLimit,
  isSimulateContentRateLimitArmed,
  readReplacementDebugState,
  type ArmedReplacementCheckpoint,
  type ReplacementCheckpointAction,
  type ReplacementCheckpointName,
} from '@/lib/replacementTestHooks';
import { getAppLog, clearAppLog, formatLog } from '@/lib/appLog';
import {
  getRecentIngests,
  getPendingWritesCount,
  getReportingDisabledReason,
  getOutboxDepth,
  getDroppedEvents,
} from '@/lib/crEvents';
import type { RecentIngest } from '@/lib/crEvents';
import LanguagePicker from '@/components/LanguagePicker';
import { childName } from '@/lib/childProfiles';
import { COACH_SHARE_NAMES_KEY } from '@/lib/litCoach';
import OfflineSetup from '@/components/OfflineSetup';
import {
  alternateManifestChoices,
  alternateSelection,
  fallbackLanguageSelection,
  MANIFEST_SLOT_KINDS,
  type ManifestSlotKind,
  type ManifestSlotSelection,
} from '@/lib/manifestSlots';
import {
  MAX_CHOSEN_LANGUAGES,
  choicesFromSlots,
  planLanguageSave,
  toggleLanguageChoice,
  type LanguageChoice,
} from '@/lib/languageChoices';
import {
  isPreloadedManifestSelection,
  type PreloadedManifestChoice,
} from '@/lib/manifestPicker';
import { isPackDownloadAbortError } from '@/lib/packDownload';
import {
  getCachedAppSizeForApp,
  getEngineCoresSize,
  isGameCachedCurrent,
} from '@/lib/offlineGames';
import {
  getBundledAppsForManifest,
  getBundledManifests,
  isBundledCurrentForApp,
} from '@/lib/bundledContent';
import {
  buildCacheInventoryGroups,
  cacheInventoryIdentity,
  summarizeCacheInventory,
  type CacheAvailability,
} from '@/lib/cacheInventory';
import { MILESTONE_DEFS, getFiredMilestones, resetMilestonesForDebug } from '@/lib/milestones';
import { isCrashReportingAvailable, crashRecordError, crashTestCrash } from '@/lib/crashReporting';
import { contentTitle } from '@/lib/titles';
import { getInstallerPackageName } from '@/modules/installed-app';
import { describeCampaign } from '@/lib/installReferrer';
import { WebView } from 'react-native-webview';
import { Fonts } from '@/constants/theme';


function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 MB';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const {
    languages,
    primaryLanguage,
    secondaryLanguage,
    tertiaryLanguage,
    childLanguageSlots,
    setChildLanguageSlot,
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
    replaceManifestSlot,
    setLanguageInstallStep,
    preloadedManifestChoices,
    altManifestsEnabled,
    setAltManifestsEnabled,
    serverFreeMode,
    effectiveServerFreeMode,
    useCmsBucket,
    setUseCmsBucket,
    setServerFreeMode,
    locallyAvailableAppIds,
    installSource,
    installReferrer,
    isOfflineFallback,
    childProfiles,
    removedChildProfiles,
    childStatsById,
    removeChildProfile,
    litCoach,
    removeLitCoach,
  } = useAppContext();

  // Settings › Children (UISPEC S6.3): removal is confirmed, and the last
  // child can never be removed.
  const confirmRemoveChild = useCallback(
    (childId: string) => {
      if (childProfiles.length <= 1) return;
      Alert.alert(t('children.removeTitle'), t('children.removeBody'), [
        { text: t('children.cancel'), style: 'cancel' },
        {
          text: t('children.remove'),
          style: 'destructive',
          onPress: () => {
            void removeChildProfile(childId);
          },
        },
      ]);
    },
    [childProfiles.length, removeChildProfile],
  );

  // Settings › Languages (UISPEC S6.1): one tick list for up to three
  // languages. `draft` is what is ticked while the sheet is open;
  // `pendingSave` is the list being applied (kept for "Try again").
  const [showLanguagePicker, setShowLanguagePicker] = useState(false);
  const [draft, setDraft] = useState<LanguageChoice[]>([]);
  const [pendingSave, setPendingSave] = useState<ManifestSlotSelection[] | null>(null);
  const [replacementError, setReplacementError] = useState<string | null>(null);
  const [isReplacingLanguage, setIsReplacingLanguage] = useState(false);
  // Children's names go in the visit code unless the parent switches them off
  // (DEVSPEC §7C). The choice is remembered on this phone and read when the
  // code is built (components/LitCoachSection.tsx).
  const [shareNames, setShareNames] = useState(true);
  useEffect(() => {
    AsyncStorage.getItem(COACH_SHARE_NAMES_KEY)
      .then((v) => setShareNames(v !== '0'))
      .catch(() => {});
  }, []);
  const toggleShareNames = useCallback((share: boolean) => {
    setShareNames(share);
    AsyncStorage.setItem(COACH_SHARE_NAMES_KEY, share ? '1' : '0').catch(() => {});
  }, []);
  const confirmRemoveCoach = useCallback(() => {
    if (!litCoach) return;
    Alert.alert(t('coach.removeTitle', { name: litCoach.name }), t('coach.removeBody', { name: litCoach.name }), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('common.remove'), style: 'destructive', onPress: () => void removeLitCoach() },
    ]);
  }, [litCoach, removeLitCoach]);
  const [devUnlocked, setDevUnlocked] = useState(false);
  const [showPinModal, setShowPinModal] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState(false);

  // Read-only Data Pipeline visibility (Developer section). Polled while the
  // screen is mounted; getRecentIngests / getPendingWritesCount are cheap.
  const [pipelineRecent, setPipelineRecent] = useState<RecentIngest[]>([]);
  const [pipelinePending, setPipelinePending] = useState(0);
  const [outboxDepth, setOutboxDepth] = useState(0);
  const [droppedTotal, setDroppedTotal] = useState(0);
  const reportingStatusText = (() => {
    switch (getReportingDisabledReason()) {
      case null:
        return 'Available';
      case 'build-flag':
        return 'Disabled — turned off by build flag (EXPO_PUBLIC_FIRESTORE_SYNC=off)';
      case 'unconfigured':
        return 'Disabled — telemetry project not configured (telemetryConfig.ts placeholders)';
      case 'web':
        return 'Disabled — web';
      case 'expo-go':
        return 'Disabled — running in Expo Go';
      default:
        return 'Disabled — native Firestore module missing';
    }
  })();
  useEffect(() => {
    let alive = true;
    const tick = () => {
      setPipelineRecent(getRecentIngests());
      setPipelinePending(getPendingWritesCount());
      setOutboxDepth(getOutboxDepth());
      getDroppedEvents()
        .then((d) => {
          if (alive) setDroppedTotal(d.total);
        })
        .catch(() => {});
    };
    tick();
    const id = setInterval(tick, 3000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  // Ad-conversion milestone status (Developer → Debug). Polled cheaply while
  // the screen is mounted so QA can watch milestones latch in real time.
  const [firedMilestones, setFiredMilestones] = useState<Record<string, string>>({});
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      const fired = await getFiredMilestones();
      if (alive) setFiredMilestones(fired);
    };
    tick();
    const id = setInterval(tick, 3000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  // "Clear WebView cache" (Developer). Android WebView keeps its own HTTP
  // cache for remote (non-offline) game plays, which can make a game appear
  // to work in airplane mode even when nothing is in the app's offline
  // store. We clear it by mounting a hidden WebView and calling
  // clearCache(true) on it once it loads.
  // Replacement-recovery QA hooks (Task 208 device validation): read-only
  // journal/slot-snapshot inspector plus one-shot fault-injection controls.
  // Polled while the Developer section is unlocked so state changes made by a
  // running replacement show up live.
  const [armedCheckpoint, setArmedCheckpoint] =
    useState<ArmedReplacementCheckpoint | null>(null);
  const [diskFullArmed, setDiskFullArmed] = useState(false);
  const [content429Armed, setContent429Armed] = useState(false);
  const [replacementDebug, setReplacementDebug] = useState<{
    journal: string | null;
    snapshot: string | null;
  }>({ journal: null, snapshot: null });
  useEffect(() => {
    if (!devUnlocked) return;
    let alive = true;
    const tick = async () => {
      const [armed, diskFull, content429, debugState] = await Promise.all([
        readArmedReplacementCheckpoint(),
        isSimulateDiskFullArmed(),
        isSimulateContentRateLimitArmed(),
        readReplacementDebugState({
          journalKey: SLOT_REPLACEMENT_JOURNAL_KEY,
          snapshotKey: MANIFEST_SLOTS_SNAPSHOT_KEY,
        }),
      ]);
      if (!alive) return;
      setArmedCheckpoint(armed);
      setDiskFullArmed(diskFull);
      setContent429Armed(content429);
      setReplacementDebug(debugState);
    };
    tick();
    const id = setInterval(tick, 2000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [devUnlocked]);
  const handleArmCheckpoint = useCallback(
    async (checkpoint: ReplacementCheckpointName, action: ReplacementCheckpointAction) => {
      await armReplacementCheckpoint(checkpoint, action);
      setArmedCheckpoint({ checkpoint, action });
    },
    [],
  );
  const handleDisarmCheckpoint = useCallback(async () => {
    await disarmReplacementCheckpoint();
    setArmedCheckpoint(null);
  }, []);
  const handleToggleDiskFull = useCallback(async (enabled: boolean) => {
    await setSimulateDiskFull(enabled);
    setDiskFullArmed(enabled);
  }, []);
  const handleToggleContent429 = useCallback(async (enabled: boolean) => {
    await setSimulateContentRateLimit(enabled);
    setContent429Armed(enabled);
  }, []);

  const clearWvRef = useRef<any>(null);
  const [isClearingWvCache, setIsClearingWvCache] = useState(false);
  const handleClearWebViewCache = useCallback(() => {
    if (Platform.OS === 'web') {
      Alert.alert('Not available', 'WebView cache clearing is only available on the mobile app.');
      return;
    }
    setIsClearingWvCache(true);
  }, []);
  const onClearWvLoadEnd = useCallback(() => {
    try {
      clearWvRef.current?.clearCache?.(true);
      clearWvRef.current?.clearHistory?.();
    } catch {}
    setIsClearingWvCache(false);
    Alert.alert(
      'WebView cache cleared',
      'The WebView HTTP cache (used for remote game plays) has been cleared. Offline downloaded content is not affected.',
    );
  }, []);

  const otherManifests = alternateManifestChoices(
    altManifestsEnabled,
    availableManifests,
  );
  const activeContentSource = useCmsBucket ? 'CMS' : 'PUBLIC';

  const [showCacheDetails, setShowCacheDetails] = useState(false);
  const [cacheAppSizes, setCacheAppSizes] = useState<Record<string, number>>({});
  const [cacheAvailability, setCacheAvailability] = useState<
    Record<string, CacheAvailability>
  >({});
  // Sum of every standalone engine "core" on disk (the shared HTML+JS+assets
  // that lives once per engine and is reused by every language tile for that
  // engine). Tracked separately so the per-app rows can show just the
  // language-pack size and the core appears once as its own footer row.
  const [engineCoresSize, setEngineCoresSize] = useState(0);
  const [isLoadingCacheSizes, setIsLoadingCacheSizes] = useState(false);
  const cacheLoadGenerationRef = useRef(0);
  const bundledManifests = React.useMemo(() => getBundledManifests(), []);
  const bundledApps = React.useMemo(
    () =>
      bundledManifests.flatMap((manifest) =>
        getBundledAppsForManifest(manifest.id, manifest.source),
      ),
    [bundledManifests],
  );
  const cacheGroups = React.useMemo(
    () =>
      buildCacheInventoryGroups({
        primarySelection: primaryManifest,
        primaryApps: primaryManifestApps,
        secondarySelection: secondaryManifest,
        secondaryApps: secondaryManifestApps,
        tertiarySelection: tertiaryManifest,
        tertiaryApps: tertiaryManifestApps,
        bundledManifests,
        bundledApps,
        statusByIdentity: cacheAvailability,
      }),
    [
      bundledApps,
      bundledManifests,
      cacheAvailability,
      primaryManifest,
      primaryManifestApps,
      secondaryManifest,
      secondaryManifestApps,
      tertiaryManifest,
      tertiaryManifestApps,
    ],
  );

  const [appLogText, setAppLogText] = useState<string | null>(null);
  const [isLoadingAppLog, setIsLoadingAppLog] = useState(false);
  const [showAppLog, setShowAppLog] = useState(false);

  const DEV_PIN = '314159';

  const loadCacheSizes = useCallback(async () => {
    const generation = ++cacheLoadGenerationRef.current;
    setIsLoadingCacheSizes(true);
    const selectedApps = [
      ...primaryManifestApps,
      ...secondaryManifestApps,
      ...tertiaryManifestApps,
    ];
    const [statuses, coresSize] = await Promise.all([
      Promise.all(
        selectedApps.map(async (app) => {
          const identity = cacheInventoryIdentity({
            appId: app.appId,
            manifestId: app.manifestId,
            source: app.contentSource,
          });
          const downloaded = await isGameCachedCurrent(app);
          const availability: CacheAvailability = downloaded
            ? 'downloaded'
            : isBundledCurrentForApp(
                app,
                app.manifestId || null,
                app.contentSource || null,
              )
              ? 'bundled'
              : 'unavailable';
          const size = downloaded ? await getCachedAppSizeForApp(app) : 0;
          return { identity, availability, size };
        }),
      ),
      getEngineCoresSize(),
    ]);
    if (generation !== cacheLoadGenerationRef.current) return;
    setCacheAvailability(
      Object.fromEntries(statuses.map(({ identity, availability }) => [
        identity,
        availability,
      ])),
    );
    setCacheAppSizes(
      Object.fromEntries(
        statuses
          .filter(({ availability, size }) => availability === 'downloaded' && size > 0)
          .map(({ identity, size }) => [identity, size]),
      ),
    );
    setEngineCoresSize(coresSize);
    setIsLoadingCacheSizes(false);
  }, [primaryManifestApps, secondaryManifestApps, tertiaryManifestApps]);

  // Keep exact source-aware availability current whenever either slot changes.
  React.useEffect(() => {
    void loadCacheSizes();
  }, [loadCacheSizes, locallyAvailableAppIds]);

  const handleToggleCacheDetails = useCallback(async () => {
    const next = !showCacheDetails;
    setShowCacheDetails(next);
    if (next) {
      await loadCacheSizes();
    }
  }, [showCacheDetails, loadCacheSizes]);

  const loadAppLog = useCallback(async () => {
    setIsLoadingAppLog(true);
    try {
      const entries = await getAppLog();
      if (entries.length === 0) {
        setAppLogText('(No entries yet — open a game to start logging)');
      } else {
        // Show newest first
        const lines = [...entries].reverse();
        setAppLogText(`${entries.length} entries (newest first)\n${'─'.repeat(44)}\n` + formatLog(lines));
      }
    } catch (e: any) {
      setAppLogText(`Error: ${e?.message ?? String(e)}`);
    } finally {
      setIsLoadingAppLog(false);
    }
  }, []);

  const handleToggleAppLog = useCallback(async () => {
    const next = !showAppLog;
    setShowAppLog(next);
    if (next) await loadAppLog();
  }, [showAppLog, loadAppLog]);

  const handleClearAppLog = useCallback(async () => {
    await clearAppLog();
    setAppLogText('(Cleared)');
  }, []);

  const handleShareAppLog = useCallback(async () => {
    if (!appLogText) return;
    try {
      await Share.share({
        message: appLogText,
        title: 'CR App Log',
      });
    } catch {}
  }, [appLogText]);

  const webTopInset = Platform.OS === 'web' ? 67 : 0;
  const webBottomInset = Platform.OS === 'web' ? 34 : 0;

  const handleBack = useCallback(() => {
    if (Platform.OS !== 'web') {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    router.back();
  }, []);

  // ─── Atomic language replacement flow ────────────────────────────────────

  const currentSlots = useMemo(
    () => ({
      primary: primaryManifest,
      secondary: secondaryManifest,
      tertiary: tertiaryManifest,
    }),
    [primaryManifest, secondaryManifest, tertiaryManifest],
  );
  const slotLabels = useMemo(
    () => ({
      primary: primaryLanguage,
      secondary: secondaryLanguage,
      tertiary: tertiaryLanguage,
    }),
    [primaryLanguage, secondaryLanguage, tertiaryLanguage],
  );
  const chosenKinds = MANIFEST_SLOT_KINDS.filter((kind) => !!currentSlots[kind]);
  // The languages chosen now are listed first in the picker (UISPEC S1.1).
  const pinnedLanguages = useMemo(
    () =>
      MANIFEST_SLOT_KINDS.filter((kind) => !!currentSlots[kind])
        .map((kind) => slotLabels[kind])
        .filter((label): label is string => !!label),
    [currentSlots, slotLabels],
  );

  // Applies a saved list: each slot change runs the atomic replacement
  // (DEVSPEC §14.2), first slot first. Run again from the current slots on
  // "Try again", so changes that already finished are not repeated.
  const runLanguageSave = useCallback(
    async (target: ManifestSlotSelection[]) => {
      if (isReplacingLanguage) return;
      setReplacementError(null);
      setIsReplacingLanguage(true);
      try {
        const { changes } = planLanguageSave(currentSlots, target);
        // Number only the languages that download; a removal is quick.
        const downloads = changes.filter((change) => change.selection);
        for (const change of changes) {
          const at = change.selection ? downloads.indexOf(change) : -1;
          setLanguageInstallStep(
            change.selection && at >= 0
              ? {
                  index: at + 1,
                  total: downloads.length,
                  name: change.selection.displayName || change.selection.language,
                }
              : null,
          );
          await replaceManifestSlot(change.kind, change.selection);
        }
        setPendingSave(null);
        await loadCacheSizes();
      } catch (e) {
        if (isPackDownloadAbortError(e)) {
          setReplacementError(null);
          setPendingSave(null);
          return;
        }
        const message = e instanceof Error ? e.message : String(e);
        console.warn('[settings] language save failed:', e);
        setReplacementError(message);
      } finally {
        setLanguageInstallStep(null);
        setIsReplacingLanguage(false);
      }
    },
    [
      currentSlots,
      isReplacingLanguage,
      loadCacheSizes,
      replaceManifestSlot,
      setLanguageInstallStep,
    ],
  );

  const openLanguagePicker = useCallback(() => {
    setDraft(
      choicesFromSlots(currentSlots, (selection) => {
        const kind = MANIFEST_SLOT_KINDS.find((k) => currentSlots[k] === selection);
        return (kind && slotLabels[kind]) || selection.displayName;
      }),
    );
    setShowLanguagePicker(true);
  }, [currentSlots, slotLabels]);

  const tick = useCallback((label: string, selection: ManifestSlotSelection) => {
    setDraft((list) => toggleLanguageChoice(list, { label, selection }));
  }, []);

  // Save: nothing changed closes the sheet. A language to download needs
  // the internet; with it nothing is asked. Removing a language asks first.
  const saveLanguages = useCallback(() => {
    if (draft.length === 0) return;
    const target = draft.map((c) => c.selection);
    const plan = planLanguageSave(currentSlots, target);
    if (plan.changes.length === 0) {
      setShowLanguagePicker(false);
      return;
    }
    const needsDownload = plan.added.some(
      (selection) => !isPreloadedManifestSelection(selection, preloadedManifestChoices),
    );
    if (needsDownload && (isOfflineFallback || effectiveServerFreeMode)) {
      Alert.alert(t('common.noInternet'), t('common.connect'));
      return;
    }
    const start = () => {
      setShowLanguagePicker(false);
      setPendingSave(target);
      void runLanguageSave(target);
    };
    if (plan.removed.length === 0) {
      start();
      return;
    }
    Alert.alert(t('lang.removeTitle'), t('lang.removeBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('common.remove'), style: 'destructive', onPress: start },
    ]);
  }, [
    currentSlots,
    draft,
    effectiveServerFreeMode,
    isOfflineFallback,
    preloadedManifestChoices,
    runLanguageSave,
  ]);

  const chooseChildLanguage = useCallback(
    (childId: string, kind: ManifestSlotKind) => {
      if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      setChildLanguageSlot(childId, kind);
    },
    [setChildLanguageSlot],
  );

  return (
    <View style={[styles.container, { paddingTop: insets.top + webTopInset, paddingBottom: webBottomInset }]}>
      <StatusBar style="dark" />
      <View style={styles.toolbar}>
        <Pressable onPress={handleBack} style={styles.toolbarButton} testID="settings-back">
          <Ionicons name="arrow-back" size={24} color={Colors.text} />
        </Pressable>
        <Text style={styles.toolbarTitle}>{t('settings.title')}</Text>
        <View style={styles.toolbarButton} />
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Server-Free Mode keeps exact APK-backed choices available while the
            picker itself suppresses remote language and alternate sections. */}
        {(!effectiveServerFreeMode ||
          preloadedManifestChoices.length > 0 ||
          primaryManifest?.delivery === 'preloaded') && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{t('settings.language')}</Text>

          {/* One row for all chosen languages (up to three) */}
          <Text style={styles.languageLabel}>{t('settings.languages')}</Text>
          <Pressable
            onPress={openLanguagePicker}
            disabled={isReplacingLanguage}
            style={({ pressed }) => [
              styles.settingsRow,
              pressed && { opacity: 0.7 },
            ]}
            testID="language-select"
          >
            <Ionicons name="language-outline" size={22} color={Colors.primary} />
            <Text style={styles.settingsRowText}>
              {chosenKinds.map((kind) => slotLabels[kind]).join(', ')}
            </Text>
            <Ionicons name="chevron-forward" size={18} color={Colors.textMuted} />
          </Pressable>

          {/* The language each child plays in. The child can change it too,
              with the globe on child home (UISPEC S3.1). */}
          {chosenKinds.length >= 2 && (
            <>
              <Text style={[styles.languageLabel, { marginTop: 14 }]}>
                {t('settings.childLanguage')}
              </Text>
              {childProfiles.map((child, i) => {
                const source = getAvatarSource(child.avatarId);
                const name = childName(child) ?? t('children.childN', { n: i + 1 });
                return (
                  <View
                    key={child.id}
                    style={styles.childLanguageRow}
                    testID={`child-language-row-${i}`}
                  >
                    {childProfiles.length > 1 && (
                      <View style={styles.childLanguageHeader}>
                        {source ? (
                          <Image
                            source={source}
                            style={styles.childRowAvatar}
                            resizeMode="contain"
                          />
                        ) : (
                          <Ionicons name="happy" size={36} color={Colors.primary} />
                        )}
                        <Text style={styles.childRowLabel} numberOfLines={1}>
                          {name}
                        </Text>
                      </View>
                    )}
                    <View style={styles.childLanguageOptions} accessibilityRole="radiogroup">
                      {chosenKinds.map((kind) => {
                        const active = kind === childLanguageSlots[child.id];
                        return (
                          <Pressable
                            key={kind}
                            onPress={() => chooseChildLanguage(child.id, kind)}
                            disabled={isReplacingLanguage}
                            accessibilityRole="radio"
                            accessibilityState={{ selected: active }}
                            accessibilityLabel={`${name}, ${slotLabels[kind]}`}
                            style={({ pressed }) => [
                              styles.childLanguageOption,
                              active && styles.childLanguageActive,
                              pressed && { opacity: 0.7 },
                            ]}
                            testID={`child-language-${i}-${kind}`}
                          >
                            <Ionicons
                              name={active ? 'radio-button-on' : 'radio-button-off'}
                              size={20}
                              color={active ? Colors.primary : Colors.textMuted}
                            />
                            <Text style={styles.childLanguageText}>{slotLabels[kind]}</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                );
              })}
            </>
          )}

        </View>
        )}

        {/* ── Cached Apps section ──────────────────────────────────────── */}
        <View style={styles.section} testID="settings-children">
          <Text style={styles.sectionTitle}>{t('children.title')}</Text>
          {childProfiles.map((child, i) => {
            const source = getAvatarSource(child.avatarId);
            const canRemove = childProfiles.length > 1;
            return (
              <View key={child.id} style={styles.childRow} testID={`settings-child-${i}`}>
                {source ? (
                  <Image source={source} style={styles.childRowAvatar} resizeMode="contain" />
                ) : (
                  <Ionicons name="happy" size={36} color={Colors.primary} />
                )}
                <Text style={styles.childRowLabel} numberOfLines={1}>
                  {childName(child) ?? t('children.childN', { n: i + 1 })}
                </Text>
                <Pressable
                  onPress={() => confirmRemoveChild(child.id)}
                  disabled={!canRemove}
                  style={({ pressed }) => [
                    styles.childRemoveBtn,
                    !canRemove && styles.childRemoveBtnDisabled,
                    pressed && { opacity: 0.6 },
                  ]}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: !canRemove }}
                  testID={`settings-child-remove-${i}`}
                >
                  <Text
                    style={[
                      styles.childRemoveText,
                      !canRemove && styles.childRemoveTextDisabled,
                    ]}
                  >
                    {t('children.remove')}
                  </Text>
                </Pressable>
              </View>
            );
          })}
          {childProfiles.length <= 1 && (
            <Text style={styles.childHint}>{t('children.hint')}</Text>
          )}
          {removedChildProfiles.length > 0 && (
            <>
              <Text style={styles.childRemovedHeading}>{t('children.removed')}</Text>
              {removedChildProfiles.map((child) => {
                const source = getAvatarSource(child.avatarId);
                const seconds = childStatsById[child.id]?.playSeconds ?? 0;
                const minutes = Math.floor(seconds / 60);
                const time =
                  minutes >= 60
                    ? t('parent.hoursMinutes', { h: Math.floor(minutes / 60), m: minutes % 60 })
                    : minutes > 0
                      ? t('parent.minutes', { n: minutes })
                      : t('parent.seconds', { n: seconds });
                const date = child.removedAt
                  ? new Date(child.removedAt).toLocaleDateString()
                  : '';
                return (
                  <View
                    key={child.id}
                    style={[styles.childRow, styles.childRowRemoved]}
                    testID="settings-child-removed"
                  >
                    {source ? (
                      <Image source={source} style={styles.childRowAvatar} resizeMode="contain" />
                    ) : (
                      <Ionicons name="happy" size={36} color={Colors.textLight} />
                    )}
                    <View style={{ flex: 1 }}>
                      {childName(child) ? (
                        <Text style={styles.childRowLabel} numberOfLines={1}>
                          {childName(child)}
                        </Text>
                      ) : null}
                      <Text style={childName(child) ? styles.childRowSub : styles.childRowLabel}>
                        {t('children.removedOn', { date })}
                      </Text>
                      <Text style={styles.childRowSub}>{t('children.totalPlay', { time })}</Text>
                    </View>
                  </View>
                );
              })}
            </>
          )}
        </View>

        {(() => {
          const inventorySummary = summarizeCacheInventory(cacheGroups);
          // Per-app entries are now language-pack-only sizes, so add the
          // shared engine cores once for an accurate disk-usage total.
          const totalSize =
            Object.values(cacheAppSizes).reduce((s, n) => s + n, 0) + engineCoresSize;

          return (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>{t('settings.cachedApps')}</Text>

              {/* Summary card */}
              <View style={styles.cacheCard}>
                <View style={styles.cacheCardTop}>
                  <View style={styles.cacheCardLeft}>
                    <Ionicons name="save-outline" size={22} color={Colors.primary} />
                    <View>
                      <Text style={styles.cacheCardCount}>
                        {t('settings.appsAvailable', {
                          a: inventorySummary.available,
                          t: inventorySummary.total,
                        })}
                      </Text>
                      {totalSize > 0 && (
                        <Text style={styles.cacheCardSize}>
                          {t('settings.used', { size: formatBytes(totalSize) })}
                        </Text>
                      )}
                    </View>
                  </View>
                  <Pressable
                    onPress={handleToggleCacheDetails}
                    style={({ pressed }) => [styles.cacheDetailsBtn, pressed && { opacity: 0.7 }]}
                  >
                    {isLoadingCacheSizes ? (
                      <ActivityIndicator size="small" color={Colors.primary} />
                    ) : (
                      <>
                        <Text style={styles.cacheDetailsBtnText}>
                          {showCacheDetails ? t('common.hide') : t('common.details')}
                        </Text>
                        <Ionicons
                          name={showCacheDetails ? 'chevron-up' : 'chevron-down'}
                          size={16}
                          color={Colors.primary}
                        />
                      </>
                    )}
                  </Pressable>
                </View>
              </View>

              {/* Expanded detail list */}
              {showCacheDetails && (
                <View style={styles.cacheDetailList}>
                  {cacheGroups.map((group) => (
                    <View key={group.kind} style={styles.cacheLangGroup}>
                      <Text style={styles.cacheLangHeader}>{group.title}</Text>
                      {group.entries.length === 0 ? (
                        <Text style={styles.cacheEmptyText}>{group.emptyMessage}</Text>
                      ) : (
                        group.entries.map((entry) => {
                        const size = cacheAppSizes[entry.identity] ?? 0;
                        const shortTitle = contentTitle(entry.title);
                        const downloaded = entry.availability === 'downloaded';
                        const bundled = entry.availability === 'bundled';
                        return (
                          <View
                            key={entry.identity}
                            style={styles.cacheAppRow}
                            testID={`cache-row-${entry.identity
                              .toLowerCase()
                              .replace(/[^a-z0-9]+/g, '-')}`}
                          >
                            {downloaded ? (
                              <Ionicons name="checkmark-circle" size={18} color={Colors.success} />
                            ) : bundled ? (
                              <Ionicons name="archive-outline" size={18} color={Colors.primary} />
                            ) : (
                              <Ionicons name="wifi-outline" size={18} color={Colors.textMuted} />
                            )}
                            <View style={styles.cacheAppTextGroup}>
                              <Text style={styles.cacheAppTitle} numberOfLines={1}>
                                {shortTitle}
                              </Text>
                              <Text
                                style={[
                                  styles.cacheAvailability,
                                  downloaded && { color: Colors.success },
                                  bundled && { color: Colors.primary },
                                ]}
                              >
                                {downloaded
                                  ? t('settings.downloaded')
                                  : bundled
                                    ? t('settings.bundled')
                                    : t('settings.notYet')}
                              </Text>
                            </View>
                            {downloaded && size > 0 && (
                              <Text style={styles.cacheAppSize}>{formatBytes(size)}</Text>
                            )}
                          </View>
                        );
                      }))}
                    </View>
                  ))}

                </View>
              )}
            </View>
          );
        })()}

        {/* My Lit Coach: shown only once a coach is set or pending (UISPEC S6.4) */}
        {litCoach ? (
          <View style={styles.section} testID="settings-coach-section">
            <Text style={styles.sectionTitle}>{t('coach.title')}</Text>
            <Text style={styles.sectionDescription}>{litCoach.name}</Text>
            <View style={styles.toggleRow}>
              <View style={styles.toggleInfo}>
                <Ionicons name="people-outline" size={20} color={Colors.primary} />
                <View style={styles.toggleTextGroup}>
                  <Text style={styles.toggleLabel}>{t('coach.shareNames')}</Text>
                  <Text style={styles.toggleDescription}>{t('coach.shareNamesHint')}</Text>
                </View>
              </View>
              <Switch
                value={shareNames}
                onValueChange={toggleShareNames}
                trackColor={{ false: Colors.borderStrong, true: Colors.secondary }}
                testID="settings-coach-share-names"
              />
            </View>
            <Pressable
              onPress={confirmRemoveCoach}
              style={({ pressed }) => [
                styles.dangerButton,
                { alignSelf: 'flex-start', marginTop: 14 },
                pressed && { opacity: 0.7 },
              ]}
              accessibilityRole="button"
              testID="settings-coach-remove"
            >
              <Ionicons name="person-remove-outline" size={16} color={Colors.error} />
              <Text style={styles.dangerButtonText}>{t('coach.removeBtn')}</Text>
            </Pressable>
          </View>
        ) : null}

        {/* Developer: last on the screen (UISPEC S6.5) */}
        <View style={styles.section}>
          {/* Developer section header — tap to unlock or re-lock */}
          <Pressable
            onPress={() => {
              if (devUnlocked) {
                setDevUnlocked(false);
              } else {
                setPinError(false);
                setPinInput('');
                setShowPinModal(true);
              }
            }}
            style={({ pressed }) => [styles.devHeader, pressed && { opacity: 0.7 }]}
            testID="dev-section-toggle"
          >
            <Text style={styles.sectionTitle}>{t('settings.developer')}</Text>
            <Ionicons
              name={devUnlocked ? 'lock-open-outline' : 'lock-closed-outline'}
              size={20}
              color={devUnlocked ? Colors.primary : Colors.textMuted}
            />
          </Pressable>

          {devUnlocked && (
            <>
              <View style={styles.toggleRow}>
                <View style={styles.toggleInfo}>
                  <Ionicons name="cloud-offline-outline" size={20} color={Colors.primary} />
                  <View style={styles.toggleTextGroup}>
                    <Text style={styles.toggleLabel}>Server-Free</Text>
                    <Text style={styles.toggleDescription}>
                      Use only bundled and saved content. No update checks or downloads.
                    </Text>
                  </View>
                </View>
                <Switch
                  value={serverFreeMode}
                  onValueChange={setServerFreeMode}
                  trackColor={{ false: Colors.borderLight, true: Colors.primary }}
                  thumbColor={Colors.white}
                  testID="server-free-mode-toggle"
                />
              </View>
              <View style={styles.toggleRow}>
                <View style={styles.toggleInfo}>
                  <Ionicons name="server-outline" size={20} color={Colors.primary} />
                  <View style={styles.toggleTextGroup}>
                    <Text style={styles.toggleLabel}>Content Bucket</Text>
                    <Text style={styles.toggleDescription}>
                      Choose published PUBLIC content or unpublished CMS content.
                      {'\n'}Active: {useCmsBucket ? 'CMS' : 'PUBLIC'}
                    </Text>
                  </View>
                </View>
                <Switch
                  value={useCmsBucket}
                  onValueChange={setUseCmsBucket}
                  trackColor={{ false: Colors.borderLight, true: Colors.primary }}
                  thumbColor={Colors.white}
                  testID="use-cms-bucket-toggle"
                />
              </View>

              <View style={styles.toggleRow}>
                <View style={styles.toggleInfo}>
                  <Ionicons name="albums-outline" size={20} color={Colors.primary} />
                  <View style={styles.toggleTextGroup}>
                    <Text style={styles.toggleLabel}>Alternate Manifests</Text>
                    <Text style={styles.toggleDescription}>
                      Reveal special-purpose manifests in both language pickers.
                    </Text>
                  </View>
                </View>
                <Switch
                  value={altManifestsEnabled}
                  onValueChange={setAltManifestsEnabled}
                  trackColor={{ false: Colors.borderLight, true: Colors.primary }}
                  thumbColor={Colors.white}
                  testID="alt-manifests-toggle"
                />
              </View>

              {/* ── Debug toggles ─────────────────────────────────────────── */}
              <Text style={[styles.devSubsectionTitle, { marginTop: 16 }]}>Debug</Text>
              <View style={styles.toggleRow}>
                <View style={styles.toggleInfo}>
                  <Ionicons name="cloud-offline-outline" size={20} color={Colors.secondary} />
                  <View style={styles.toggleTextGroup}>
                    <Text style={styles.toggleLabel}>Simulate Content HTTP 429</Text>
                    <Text style={styles.toggleDescription}>
                      One-shot: the next cloud file request is rate-limited with
                      Retry-After 3s. All download lanes must pause together,
                      then resume the same per-file replacement.
                    </Text>
                  </View>
                </View>
                <Switch
                  value={content429Armed}
                  onValueChange={handleToggleContent429}
                  trackColor={{ false: Colors.borderLight, true: Colors.secondary }}
                  thumbColor={Colors.white}
                  testID="simulate-content-429-toggle"
                />
              </View>

              <View style={styles.toggleRow}>
                <View style={styles.toggleInfo}>
                  <Ionicons name="bug-outline" size={20} color={Colors.primary} />
                  <View style={styles.toggleTextGroup}>
                    <Text style={styles.toggleLabel}>Data Sync Debug</Text>
                    <Text style={styles.toggleDescription}>
                      Verbose-log every ingested data payload (full JSON) to the App Log and pop up an alert on ingest failures
                    </Text>
                  </View>
                </View>
                <Switch
                  value={dataSyncDebug}
                  onValueChange={setDataSyncDebug}
                  trackColor={{ false: Colors.borderLight, true: Colors.primary }}
                  thumbColor={Colors.white}
                />
              </View>

              <View style={styles.toggleRow}>
                <View style={styles.toggleInfo}>
                  <Ionicons name="shield-checkmark-outline" size={20} color={Colors.primary} />
                  <View style={styles.toggleTextGroup}>
                    <Text style={styles.toggleLabel}>Block Outside Traffic</Text>
                    <Text style={styles.toggleDescription}>
                      Prevent cached games from making any network requests (analytics, ads, fonts, navigation). Default OFF. Turn ON only for testing.
                    </Text>
                  </View>
                </View>
                <Switch
                  value={blockOutsideTraffic}
                  onValueChange={setBlockOutsideTraffic}
                  trackColor={{ false: Colors.borderLight, true: Colors.primary }}
                  thumbColor={Colors.white}
                />
              </View>

              {/* ── Replacement Recovery (Task 208 QA) ─────────────────────── */}
              <Text style={[styles.devSubsectionTitle, { marginTop: 16 }]}>
                Replacement Recovery (QA)
              </Text>
              <View style={styles.toggleRow}>
                <View style={styles.toggleInfo}>
                  <Ionicons name="warning-outline" size={20} color={Colors.error} />
                  <View style={styles.toggleTextGroup}>
                    <Text style={styles.toggleLabel}>Simulate Storage Full</Text>
                    <Text style={styles.toggleDescription}>
                      One-shot: the next language replacement fails with an
                      ENOSPC-style error right after its backup and journal are
                      written, without filling real storage.
                    </Text>
                  </View>
                </View>
                <Switch
                  value={diskFullArmed}
                  onValueChange={handleToggleDiskFull}
                  trackColor={{ false: Colors.borderLight, true: Colors.error }}
                  thumbColor={Colors.white}
                  testID="simulate-disk-full-toggle"
                />
              </View>
              <View style={styles.cacheCard}>
                <Text style={styles.pipelineRow}>
                  Arm a one-shot checkpoint in the next replacement. Abort =
                  throw at that point (in-run rollback). Pause = hang there so
                  you can force-stop the app deterministically (process-death
                  recovery). The arm clears itself when hit.
                </Text>
                <View style={styles.pipelineStatRow}>
                  <Text style={styles.pipelineStatLabel}>Armed</Text>
                  <Text style={styles.pipelineStatValue} testID="armed-checkpoint-value">
                    {armedCheckpoint
                      ? `${armedCheckpoint.checkpoint} → ${armedCheckpoint.action}`
                      : 'none'}
                  </Text>
                </View>
                {REPLACEMENT_CHECKPOINTS.map((cp) => (
                  <View key={cp} style={styles.pipelineStatRow}>
                    <Text style={styles.pipelineStatLabel} numberOfLines={1}>
                      {cp}
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 16 }}>
                      <Pressable
                        onPress={() => handleArmCheckpoint(cp, 'abort')}
                        style={({ pressed }) => [pressed && { opacity: 0.7 }]}
                        testID={`arm-${cp}-abort`}
                      >
                        <Text style={[styles.pipelineStatLabel, { color: Colors.error }]}>
                          Abort
                        </Text>
                      </Pressable>
                      <Pressable
                        onPress={() => handleArmCheckpoint(cp, 'pause')}
                        style={({ pressed }) => [pressed && { opacity: 0.7 }]}
                        testID={`arm-${cp}-pause`}
                      >
                        <Text style={[styles.pipelineStatLabel, { color: Colors.primary }]}>
                          Pause
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                ))}
                <Pressable
                  onPress={handleDisarmCheckpoint}
                  style={({ pressed }) => [{ marginTop: 10 }, pressed && { opacity: 0.7 }]}
                  testID="disarm-checkpoint"
                >
                  <Text style={[styles.pipelineStatLabel, { color: Colors.primary }]}>
                    Disarm checkpoint
                  </Text>
                </Pressable>
                <Text style={[styles.pipelineStatLabel, { marginTop: 12, marginBottom: 4 }]}>
                  Replacement journal ({SLOT_REPLACEMENT_JOURNAL_KEY})
                </Text>
                <Text style={styles.pipelineRow} selectable testID="replacement-journal-raw">
                  {replacementDebug.journal ?? '(not present)'}
                </Text>
                <Text style={[styles.pipelineStatLabel, { marginTop: 10, marginBottom: 4 }]}>
                  Slot snapshot ({MANIFEST_SLOTS_SNAPSHOT_KEY})
                </Text>
                <Text style={styles.pipelineRow} selectable testID="manifest-slots-raw">
                  {replacementDebug.snapshot ?? '(not present)'}
                </Text>
              </View>

              {/* ── Install Attribution (read-only) ───────────────────────── */}
              <Text style={[styles.devSubsectionTitle, { marginTop: 16 }]}>
                Install Attribution
              </Text>
              <View style={styles.cacheCard}>
                <View style={styles.pipelineStatRow}>
                  <Text style={styles.pipelineStatLabel}>Install source</Text>
                  <Text style={styles.pipelineStatValue}>{installSource}</Text>
                </View>
                <View style={styles.pipelineStatRow}>
                  <Text style={styles.pipelineStatLabel}>Installer package</Text>
                  <Text style={styles.pipelineStatValue}>
                    {getInstallerPackageName() ?? 'n/a'}
                  </Text>
                </View>
                <View style={styles.pipelineStatRow}>
                  <Text style={styles.pipelineStatLabel}>Referrer</Text>
                  <Text style={styles.pipelineStatValue}>
                    {installReferrer
                      ? `${installReferrer.status}${installReferrer.network ? ` (${installReferrer.network})` : ''}`
                      : 'capturing…'}
                  </Text>
                </View>
                <View style={styles.pipelineStatRow}>
                  <Text style={styles.pipelineStatLabel}>Campaign</Text>
                  <Text style={styles.pipelineStatValue} numberOfLines={2}>
                    {describeCampaign(installReferrer)}
                  </Text>
                </View>
                {installReferrer?.raw ? (
                  <Text style={[styles.pipelineRow, { marginTop: 6 }]} selectable>
                    raw: {installReferrer.raw}
                  </Text>
                ) : null}
              </View>

              {/* ── Crash Reporting (Crashlytics test actions) ─────────────── */}
              <Text style={[styles.devSubsectionTitle, { marginTop: 16 }]}>Crash Reporting</Text>
              <View style={styles.cacheCard}>
                <View style={styles.pipelineStatRow}>
                  <Text style={styles.pipelineStatLabel}>Crashlytics</Text>
                  <Text style={styles.pipelineStatValue}>
                    {isCrashReportingAvailable() ? 'Available' : 'Disabled (Expo Go / web)'}
                  </Text>
                </View>
                <Pressable
                  onPress={() => {
                    crashRecordError(
                      new Error('Test non-fatal error from Developer settings'),
                      'DevSettingsTest',
                    );
                    Alert.alert(
                      'Non-fatal sent',
                      isCrashReportingAvailable()
                        ? 'A test non-fatal error was recorded. It appears in the Crashlytics console after the next app relaunch (reports upload on startup).'
                        : 'Crashlytics is unavailable here (Expo Go / web) — this was a no-op.',
                    );
                  }}
                  style={({ pressed }) => [{ marginTop: 10 }, pressed && { opacity: 0.7 }]}
                  testID="crash-test-nonfatal"
                >
                  <Text style={[styles.pipelineStatLabel, { color: Colors.primary }]}>
                    Send test non-fatal error
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    Alert.alert(
                      'Force test crash?',
                      'This immediately crashes the app so the crash appears in the Crashlytics console on the next launch. Release builds only — no-op in Expo Go / web.',
                      [
                        { text: 'Cancel', style: 'cancel' },
                        { text: 'Crash now', style: 'destructive', onPress: () => crashTestCrash() },
                      ],
                    );
                  }}
                  style={({ pressed }) => [{ marginTop: 10 }, pressed && { opacity: 0.7 }]}
                  testID="crash-test-fatal"
                >
                  <Text style={[styles.pipelineStatLabel, { color: Colors.error }]}>
                    Force test crash (kills app)
                  </Text>
                </Pressable>
              </View>

              {/* ── WebView cache (Developer debugging) ────────────────────── */}
              <Text style={[styles.devSubsectionTitle, { marginTop: 16 }]}>WebView</Text>
              <View style={styles.cacheCard}>
                <Text style={styles.pipelineRow}>
                  Remote (non-offline) game plays go through the WebView, which keeps
                  its own HTTP cache — a game can appear to work in airplane mode
                  even when it is not in the offline store. Clear it before
                  offline-availability tests.
                </Text>
                <Pressable
                  onPress={handleClearWebViewCache}
                  disabled={isClearingWvCache}
                  style={({ pressed }) => [{ marginTop: 10 }, (pressed || isClearingWvCache) && { opacity: 0.7 }]}
                  testID="clear-webview-cache"
                >
                  <Text style={[styles.pipelineStatLabel, { color: Colors.primary }]}>
                    {isClearingWvCache ? 'Clearing…' : 'Clear WebView cache'}
                  </Text>
                </Pressable>
                {isClearingWvCache && Platform.OS !== 'web' && (
                  <View style={{ width: 1, height: 1, opacity: 0 }} pointerEvents="none">
                    <WebView
                      ref={clearWvRef}
                      source={{ uri: 'about:blank' }}
                      onLoadEnd={onClearWvLoadEnd}
                      onError={onClearWvLoadEnd}
                    />
                  </View>
                )}
              </View>

              {/* ── Ad Conversion Milestones (read-only + reset) ──────────── */}
              <Text style={[styles.devSubsectionTitle, { marginTop: 16 }]}>
                Ad Conversion Milestones
              </Text>
              <View style={styles.cacheCard}>
                {MILESTONE_DEFS.map((m) => {
                  const firedAt = firedMilestones[m.id];
                  return (
                    <View key={m.id} style={styles.pipelineStatRow}>
                      <Text style={styles.pipelineStatLabel}>{m.label}</Text>
                      <Text style={styles.pipelineStatValue}>
                        {firedAt
                          ? `Fired ${new Date(firedAt).toLocaleDateString()}`
                          : 'Not fired'}
                      </Text>
                    </View>
                  );
                })}
                <Pressable
                  onPress={() => {
                    Alert.alert(
                      'Reset milestones?',
                      'Clears the fired flags so milestones can fire again (dev/QA only — events already sent to Google/Meta are not recalled).',
                      [
                        { text: 'Cancel', style: 'cancel' },
                        {
                          text: 'Reset',
                          style: 'destructive',
                          onPress: async () => {
                            await resetMilestonesForDebug();
                            setFiredMilestones({});
                          },
                        },
                      ],
                    );
                  }}
                  style={({ pressed }) => [{ marginTop: 10 }, pressed && { opacity: 0.7 }]}
                >
                  <Text style={[styles.pipelineStatLabel, { color: Colors.primary }]}>
                    Reset fired milestones (QA)
                  </Text>
                </Pressable>
              </View>

              {/* ── Data Pipeline (read-only) ─────────────────────────────── */}
              <Text style={[styles.devSubsectionTitle, { marginTop: 16 }]}>Data Pipeline</Text>
              <View style={styles.cacheCard}>
                <View style={styles.pipelineStatRow}>
                  <Text style={styles.pipelineStatLabel}>Reporting</Text>
                  <Text style={styles.pipelineStatValue}>
                    {reportingStatusText}
                  </Text>
                </View>
                <View style={styles.pipelineStatRow}>
                  <Text style={styles.pipelineStatLabel}>Pending writes</Text>
                  <Text style={styles.pipelineStatValue}>{pipelinePending} (best-effort)</Text>
                </View>
                <View style={styles.pipelineStatRow}>
                  <Text style={styles.pipelineStatLabel}>Session outbox</Text>
                  <Text style={styles.pipelineStatValue}>{outboxDepth} queued</Text>
                </View>
                <View style={styles.pipelineStatRow}>
                  <Text style={styles.pipelineStatLabel}>Dropped events</Text>
                  <Text style={styles.pipelineStatValue}>{droppedTotal} (lifetime)</Text>
                </View>
                <Text style={[styles.pipelineStatLabel, { marginTop: 10, marginBottom: 4 }]}>
                  Last {pipelineRecent.length} ingested
                </Text>
                {pipelineRecent.length === 0 ? (
                  <Text style={styles.pipelineEmpty}>No payloads ingested yet</Text>
                ) : (
                  pipelineRecent.map((r, i) => (
                    <Text key={`${r.payloadIdPrefix}-${r.time}-${i}`} style={styles.pipelineRow}>
                      {new Date(r.time).toLocaleTimeString()} · {r.status} · {r.collection} · {r.subAppId} · {r.payloadIdPrefix}
                    </Text>
                  ))
                )}
              </View>

              {/* ── App Log ───────────────────────────────────────────────── */}
              <Text style={[styles.devSubsectionTitle, { marginTop: 16 }]}>App Log</Text>
              <Pressable
                onPress={handleToggleAppLog}
                style={({ pressed }) => [styles.cacheCard, pressed && { opacity: 0.7 }]}
              >
                <View style={styles.cacheCardTop}>
                  <View style={styles.cacheCardLeft}>
                    <Ionicons name="terminal-outline" size={20} color={Colors.primary} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.cacheCardCount}>
                        {showAppLog ? 'Hide' : 'Show'} app log
                      </Text>
                      <Text style={styles.cacheCardSize}>
                        WebView lifecycle events, timers, errors (newest first)
                      </Text>
                    </View>
                  </View>
                  {isLoadingAppLog ? (
                    <ActivityIndicator size="small" color={Colors.primary} />
                  ) : (
                    <Ionicons
                      name={showAppLog ? 'chevron-up' : 'chevron-down'}
                      size={18}
                      color={Colors.textMuted}
                    />
                  )}
                </View>

                {showAppLog && appLogText !== null && (
                  <ScrollView
                    style={{ maxHeight: 340, borderRadius: 4, backgroundColor: '#0d1117', marginTop: 8 }}
                    nestedScrollEnabled
                  >
                    <Text
                      selectable
                      style={{
                        fontFamily: Fonts.body,
                        fontSize: 10,
                        color: '#b0c0d0',
                        padding: 10,
                        lineHeight: 15,
                      }}
                    >
                      {appLogText}
                    </Text>
                  </ScrollView>
                )}
              </Pressable>

              {showAppLog && (
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
                  <Pressable
                    onPress={handleShareAppLog}
                    style={({ pressed }) => [
                      styles.dangerButton,
                      { flex: 1, borderColor: Colors.primary },
                      pressed && { opacity: 0.7 },
                    ]}
                  >
                    <Ionicons name="share-outline" size={16} color={Colors.primary} />
                    <Text style={[styles.dangerButtonText, { color: Colors.primary }]}>
                      Share / Copy
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={loadAppLog}
                    style={({ pressed }) => [
                      styles.dangerButton,
                      { flex: 1, borderColor: Colors.textMuted },
                      pressed && { opacity: 0.7 },
                    ]}
                  >
                    <Ionicons name="refresh-outline" size={16} color={Colors.textMuted} />
                    <Text style={[styles.dangerButtonText, { color: Colors.textMuted }]}>
                      Refresh
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={handleClearAppLog}
                    style={({ pressed }) => [
                      styles.dangerButton,
                      { flex: 1, borderColor: Colors.error },
                      pressed && { opacity: 0.7 },
                    ]}
                  >
                    <Ionicons name="trash-outline" size={16} color={Colors.error} />
                    <Text style={[styles.dangerButtonText, { color: Colors.error }]}>
                      Clear
                    </Text>
                  </Pressable>
                </View>
              )}

            </>
          )}
        </View>
      </ScrollView>


      {/* Developer PIN unlock modal — custom numeric keypad */}
      <Modal
        visible={showPinModal}
        transparent
        animationType="fade"
        onRequestClose={() => { setShowPinModal(false); setPinInput(''); setPinError(false); }}
      >
        <Pressable
          style={styles.pinBackdrop}
          onPress={() => { setShowPinModal(false); setPinInput(''); setPinError(false); }}
        >
          <Pressable style={styles.pinCard} onPress={() => {}}>
            <Ionicons name="lock-closed" size={32} color={Colors.primary} />
            <Text style={styles.pinTitle}>Developer Access</Text>
            <Text style={styles.pinSubtitle}>Enter the 6-digit access code</Text>

            {/* Dot display */}
            <View style={[styles.pinDotRow, pinError && styles.pinDotRowError]}>
              {Array.from({ length: 6 }).map((_, i) => (
                <View
                  key={i}
                  style={[
                    styles.pinDot,
                    i < pinInput.length && styles.pinDotFilled,
                    pinError && styles.pinDotError,
                  ]}
                />
              ))}
            </View>

            {pinError && (
              <Text style={styles.pinErrorText}>Incorrect code. Try again.</Text>
            )}

            {/* Numeric keypad */}
            <View style={styles.keypad}>
              {['1','2','3','4','5','6','7','8','9','','0','⌫'].map((key) => {
                if (key === '') return <View key="empty" style={styles.keypadKey} />;
                const isDelete = key === '⌫';
                return (
                  <Pressable
                    key={key}
                    style={({ pressed }) => [
                      styles.keypadKey,
                      isDelete ? styles.keypadKeyDelete : styles.keypadKeyNum,
                      pressed && styles.keypadKeyPressed,
                    ]}
                    onPress={() => {
                      if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                      setPinError(false);
                      if (isDelete) {
                        setPinInput((p) => p.slice(0, -1));
                      } else if (pinInput.length < 6) {
                        const next = pinInput + key;
                        setPinInput(next);
                        if (next.length === 6) {
                          setTimeout(() => {
                            if (next === DEV_PIN) {
                              setDevUnlocked(true);
                              setShowPinModal(false);
                              setPinInput('');
                            } else {
                              setPinError(true);
                              if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
                              setPinInput('');
                            }
                          }, 120);
                        }
                      }
                    }}
                  >
                    <Text style={isDelete ? styles.keypadDeleteText : styles.keypadNumText}>{key}</Text>
                  </Pressable>
                );
              })}
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <OfflineSetup
        visible={!!replacementError && !isReplacingLanguage}
        progress={null}
        errorMessage={replacementError}
        onRetry={
          pendingSave
            ? () => {
                void runLanguageSave(pendingSave);
              }
            : undefined
        }
        onDismissError={() => {
          setReplacementError(null);
          setPendingSave(null);
        }}
        dismissLabel={t('common.ok')}
      />

      {/* Languages: tick up to three, then Save */}
      <LanguagePicker
        title={t('settings.languages')}
        subtitle={t('lang.chooseUpTo')}
        languages={languages}
        selectedLanguage=""
        chosen={draft.map((c) => ({
          label: c.label,
          manifestId: c.selection.manifestId,
          delivery: c.selection.delivery,
          source: c.selection.source,
        }))}
        maxChosen={MAX_CHOSEN_LANGUAGES}
        pinnedFirst={pinnedLanguages}
        onSelect={(lang) => {
          const langCode = availableManifests.find(
            (manifest) =>
              manifest.type === 'language' &&
              (manifest.displayName === lang || manifest.name === lang),
          )?.langCode;
          tick(
            lang,
            fallbackLanguageSelection(lang, availableManifests, langCode, activeContentSource),
          );
        }}
        visible={showLanguagePicker}
        onClose={() => setShowLanguagePicker(false)}
        alternateManifests={otherManifests}
        alternatesEnabled={altManifestsEnabled}
        onSelectManifest={(manifest) =>
          tick(
            manifest.name || manifest.displayName,
            alternateSelection(
              manifest,
              primaryManifest?.language || primaryLanguage,
              activeContentSource,
            ),
          )
        }
        preloadedManifests={preloadedManifestChoices}
        onSelectPreloaded={(choice: PreloadedManifestChoice) =>
          tick(choice.selection.displayName, choice.selection)
        }
        serverFreeMode={effectiveServerFreeMode}
        contentSource={activeContentSource}
        manifestListingSource={manifestListing.source}
        manifestListingStatus={manifestListing.status}
        manifestListingError={manifestListing.error}
        onRetryManifestListing={retryManifestListing}
        footer={
          <Pressable
            onPress={saveLanguages}
            disabled={draft.length === 0}
            testID="language-save"
            style={({ pressed }) => [
              styles.saveButton,
              draft.length === 0 && styles.saveButtonDisabled,
              pressed && { opacity: 0.85 },
            ]}
          >
            <Text style={styles.saveButtonText}>{t('common.save')}</Text>
          </Pressable>
        }
      />

    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  childLanguageRow: { marginBottom: 14, gap: 8 },
  childLanguageHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  childLanguageOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  childLanguageOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.white,
  },
  childLanguageText: { fontFamily: Fonts.body, fontSize: 15, color: Colors.text, flexShrink: 1 },
  childLanguageActive: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primaryWash,
  },
  saveButton: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primary,
    paddingVertical: 16,
    borderRadius: 8,
  },
  saveButtonDisabled: { backgroundColor: Colors.borderLight },
  saveButtonText: { fontFamily: Fonts.bodySemibold, fontSize: 16, color: Colors.white },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 8,
    backgroundColor: Colors.white,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  toolbarButton: {
    width: 44,
    height: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  toolbarTitle: {
    flex: 1,
    fontFamily: Fonts.heading,
    fontSize: 18,
    color: Colors.text,
    textAlign: 'center',
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 20,
    paddingBottom: 40,
  },
  section: {
    marginBottom: 28,
  },
  standaloneNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: Colors.secondaryWash,
    borderRadius: 8,
    padding: 14,
    borderWidth: 1,
    borderColor: Colors.secondaryLight,
  },
  standaloneNoticeText: {
    flex: 1,
    fontFamily: Fonts.body,
    fontSize: 13,
    color: Colors.text,
    lineHeight: 19,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  sectionTitle: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 16,
    color: Colors.text,
    marginBottom: 12,
  },
  childRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.card,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Colors.borderLight,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 8,
  },
  childRowRemoved: { opacity: 0.55 },
  childRowAvatar: { width: 44, height: 44 },
  childRowLabel: {
    flex: 1,
    fontFamily: Fonts.bodyMedium,
    fontSize: 15,
    color: Colors.text,
  },
  childRowSub: {
    fontFamily: Fonts.body,
    fontSize: 13,
    color: Colors.textLight,
    marginTop: 2,
  },
  childRemoveBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Colors.error,
  },
  childRemoveBtnDisabled: { borderColor: Colors.borderLight },
  childRemoveText: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 14,
    color: Colors.error,
  },
  childRemoveTextDisabled: { color: Colors.textLight },
  childHint: {
    fontFamily: Fonts.body,
    fontSize: 13,
    color: Colors.textLight,
  },
  childRemovedHeading: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 13,
    color: Colors.textLight,
    marginTop: 8,
    marginBottom: 8,
  },
  clearAllButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Colors.error,
  },
  clearAllText: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 13,
    color: Colors.error,
  },
  devHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  devSubsectionTitle: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 13,
    color: Colors.textLight,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: 10,
    marginTop: 4,
  },
  pipelineStatRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 2,
  },
  pipelineStatLabel: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 13,
    color: Colors.textLight,
  },
  pipelineStatValue: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 13,
    color: Colors.text,
  },
  pipelineEmpty: {
    fontFamily: Fonts.body,
    fontSize: 12,
    color: Colors.textLight,
    fontStyle: 'italic',
  },
  pipelineRow: {
    fontFamily: Fonts.body,
    fontSize: 11,
    color: Colors.text,
    paddingVertical: 1,
  },
  dangerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Colors.error,
    alignSelf: 'flex-start',
  },
  dangerButtonText: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 14,
    color: Colors.error,
  },
  pinBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  pinCard: {
    backgroundColor: Colors.card,
    borderRadius: 16,
    padding: 28,
    width: 300,
    alignItems: 'center',
    gap: 10,
  },
  pinTitle: {
    fontFamily: Fonts.heading,
    fontSize: 18,
    color: Colors.text,
    marginTop: 4,
  },
  pinSubtitle: {
    fontFamily: Fonts.body,
    fontSize: 13,
    color: Colors.textLight,
    textAlign: 'center',
    lineHeight: 18,
  },
  pinErrorText: {
    fontFamily: Fonts.body,
    fontSize: 13,
    color: Colors.error,
    marginTop: -4,
  },
  pinDotRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 8,
    marginBottom: 4,
    paddingHorizontal: 8,
    paddingVertical: 12,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: Colors.borderLight,
    width: '100%',
    justifyContent: 'center',
  },
  pinDotRowError: {
    borderColor: Colors.error,
  },
  pinDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: Colors.textMuted,
    backgroundColor: 'transparent',
  },
  pinDotFilled: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  pinDotError: {
    borderColor: Colors.error,
    backgroundColor: Colors.error,
  },
  keypad: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    width: 240,
    gap: 10,
    marginTop: 8,
  },
  keypadKey: {
    width: 68,
    height: 52,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  keypadKeyNum: {
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  keypadKeyDelete: {
    backgroundColor: Colors.borderLight,
  },
  keypadKeyPressed: {
    opacity: 0.55,
    transform: [{ scale: 0.94 }],
  },
  keypadNumText: {
    fontFamily: Fonts.heading,
    fontSize: 22,
    color: Colors.text,
  },
  keypadDeleteText: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 20,
    color: Colors.text,
  },
  cacheCard: {
    backgroundColor: Colors.white,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 16,
    gap: 12,
  },
  cacheCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cacheCardLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  cacheCardCount: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 15,
    color: Colors.text,
  },
  cacheCardSize: {
    fontFamily: Fonts.body,
    fontSize: 12,
    color: Colors.textMuted,
    marginTop: 1,
  },
  cacheDetailsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: Colors.borderLight,
  },
  cacheDetailsBtnText: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 13,
    color: Colors.primary,
  },
  cacheProgressBg: {
    height: 6,
    backgroundColor: Colors.borderLight,
    borderRadius: 3,
    overflow: 'hidden',
  },
  cacheProgressFill: {
    height: 6,
    backgroundColor: Colors.primary,
    borderRadius: 3,
  },
  cacheDetailList: {
    marginTop: 10,
    backgroundColor: Colors.white,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: 'hidden',
  },
  cacheLangGroup: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderLight,
  },
  cacheLangHeader: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 12,
    color: Colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  cacheSelectionLabel: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 14,
    color: Colors.text,
    marginBottom: 6,
  },
  cacheEmptyText: {
    fontFamily: Fonts.body,
    fontSize: 13,
    color: Colors.textMuted,
    fontStyle: 'italic',
    paddingVertical: 4,
  },
  cacheAppRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 5,
  },
  cacheAppTextGroup: {
    flex: 1,
    minWidth: 0,
  },
  cacheAppTitle: {
    fontFamily: Fonts.body,
    fontSize: 14,
    color: Colors.text,
  },
  cacheAvailability: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 11,
    color: Colors.textMuted,
    marginTop: 2,
  },
  cacheAppSize: {
    fontFamily: Fonts.body,
    fontSize: 12,
    color: Colors.textMuted,
  },
  sectionDescription: {
    fontFamily: Fonts.body,
    fontSize: 13,
    color: Colors.textLight,
    marginBottom: 16,
    lineHeight: 18,
  },
  languageLabel: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 12,
    color: Colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 6,
    paddingLeft: 4,
  },
  settingsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.white,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 8,
    gap: 12,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  settingsRowText: {
    flex: 1,
    fontFamily: Fonts.bodyMedium,
    fontSize: 15,
    color: Colors.text,
  },
  usageCard: {
    backgroundColor: Colors.white,
    padding: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  usageRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  usageInfo: {
    flex: 1,
  },
  usageLabel: {
    fontFamily: Fonts.body,
    fontSize: 13,
    color: Colors.textLight,
  },
  usageValue: {
    fontFamily: Fonts.heading,
    fontSize: 20,
    color: Colors.text,
    marginTop: 2,
  },
  activityList: {
    marginTop: 12,
    backgroundColor: Colors.white,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 16,
  },
  activityHeader: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 13,
    color: Colors.textMuted,
    marginBottom: 12,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  activityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    gap: 10,
  },
  activityTitle: {
    flex: 1,
    fontFamily: Fonts.body,
    fontSize: 14,
    color: Colors.text,
  },
  activityTime: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 13,
    color: Colors.textLight,
  },
  emptyUsage: {
    alignItems: 'center',
    paddingVertical: 24,
    gap: 8,
  },
  emptyUsageText: {
    fontFamily: Fonts.body,
    fontSize: 13,
    color: Colors.textMuted,
    textAlign: 'center',
    maxWidth: 240,
  },
  cacheSummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
    gap: 12,
  },
  cacheSummaryBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.secondaryWash,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: Colors.secondaryLight,
  },
  cacheSummaryText: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 13,
    color: Colors.primary,
  },
  cacheActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  downloadButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.primary,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    gap: 6,
  },
  downloadButtonPressed: {
    opacity: 0.8,
    transform: [{ scale: 0.98 }],
  },
  downloadButtonText: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 13,
    color: Colors.white,
  },
  downloadProgress: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 13,
    color: Colors.text,
  },
  cancelButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: Colors.borderLight,
  },
  cancelButtonText: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 13,
    color: Colors.textLight,
  },
  downloadList: {
    gap: 6,
  },
  downloadItem: {
    backgroundColor: Colors.white,
    borderRadius: 8,
    padding: 12,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  downloadItemHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 0,
  },
  downloadItemTitle: {
    flex: 1,
    fontFamily: Fonts.body,
    fontSize: 13,
    color: Colors.text,
  },
  downloadItemStatus: {
    fontFamily: Fonts.body,
    fontSize: 12,
    color: Colors.textMuted,
  },
  progressBarContainer: {
    height: 3,
    backgroundColor: Colors.borderLight,
    borderRadius: 4,
    overflow: 'hidden',
    marginTop: 8,
  },
  progressBarFill: {
    height: '100%',
    borderRadius: 4,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.white,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 14,
    gap: 12,
  },
  toggleInfo: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  toggleTextGroup: {
    flex: 1,
  },
  toggleLabel: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 15,
    color: Colors.text,
  },
  toggleDescription: {
    fontFamily: Fonts.body,
    fontSize: 12,
    color: Colors.textMuted,
    marginTop: 3,
    lineHeight: 16,
  },
});
