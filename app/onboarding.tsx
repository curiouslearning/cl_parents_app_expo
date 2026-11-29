import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  Pressable,
  Platform,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import * as Linking from 'expo-linking';
import { t } from '@/lib/i18n';
import { coachLinkFromParams } from '@/lib/litCoach';
import { parseReferrerParams } from '@/lib/installReferrer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Colors from '@/constants/colors';
import { useAppContext } from '@/lib/AppContext';
import { matchAvailableLanguage } from '@/lib/defaultLanguages';
import {
  alternateManifestChoices,
  alternateSelection,
  fallbackLanguageSelection,
  type ManifestSlotSelection,
} from '@/lib/manifestSlots';
import {
  INSTALL_REFERRER_WAIT_MS,
  hasPreloadedPrimary,
  isPreloadedManifestSelection,
  shouldAutoEnterJourneyFromPreload,
  shouldWaitForInstallReferrer,
} from '@/lib/manifestPicker';
import {
  createOnboardingSelectionCommit,
  isOnboardingSelectionReady,
  type OnboardingManifestReadiness,
} from '@/lib/onboardingManifestPicker';
import { isPackDownloadAbortError } from '@/lib/packDownload';
import OnboardingJourney from '@/components/OnboardingJourney';
import LanguageSelect from '@/components/LanguageSelect';
import {
  stepForLevel,
  type OnboardingStep,
} from '@/lib/onboardingLevels';
import OfflineSetup from '@/components/OfflineSetup';
import { Fonts } from '@/constants/theme';

// Mirror of AppContext's ONBOARDING_LEVEL_KEY — the persisted "how far did the
// user get" slug. Kept in sync manually (AppContext owns writes via
// setOnboardingLevel); read here on mount to resume an interrupted journey.
const ONBOARDING_LEVEL_KEY = '@cr_onboarding_level_v1';

type Step = OnboardingStep;

export default function OnboardingScreen() {
  const insets = useSafeAreaInsets();
  const {
    languages,
    isLoading,
    error,
    refresh,
    markOnboarded,
    setOnboardingLevel,
    primaryLanguage,
    isOnboarded,
    isOfflineFallback,
    offlineProgress,
    availableManifests,
    primaryManifest,
    replaceManifestSlot,
    cancelManifestSlotReplacement,
    preloadedManifestChoices,
    hasCommittedPrimarySelection,
    altManifestsEnabled,
    effectiveServerFreeMode,
    useCmsBucket,
    manifestListing,
    retryManifestListing,
    installReferrer,
    installReferrerChecked,
  } = useAppContext();
  const activeContentSource = useCmsBucket ? 'CMS' : 'PUBLIC';

  const [step, setStep] = useState<Step>('primary');

  // Record the onboarding screen the user is on (the journey sub-steps are
  // tracked more granularly inside OnboardingJourney; 'all' is set at
  // completion by markOnboarded).
  useEffect(() => {
    // Don't persist until the mount-time resume has decided the step — else
    // the initial default overwrites the level we need to read back to
    // resume the user where they left off.
    if (!didResumeStepRef.current) return;
    if (step !== 'journey') setOnboardingLevel(step);
  }, [step, setOnboardingLevel]);

  const [primary, setPrimary] = useState<string | null>(null);
  const [pendingPrimarySelection, setPendingPrimarySelection] =
    useState<ManifestSlotSelection | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [isStarting, setIsStarting] = useState(false);
  const [didFail, setDidFail] = useState(false);
  // Journey screen to open on (1 = reminder, 2 = avatar). Restored from the persisted onboarding
  // level when we resume a journey that was interrupted by a remount.
  // Set true once the mount-time resume logic has decided the starting step,
  // so the write-back effect below doesn't clobber the persisted level
  // before we've had a chance to read it.
  const didResumeStepRef = useRef(false);
  // True when we resumed straight into the journey via the persisted level
  // (not via a language pick). Signals the resume effect to (re)start the
  // idempotent background download.
  const resumedIntoJourneyRef = useRef(false);
  const manifestReadinessRef = useRef<OnboardingManifestReadiness>({
    availableManifests,
    alternatesEnabled: altManifestsEnabled,
    serverFreeMode: effectiveServerFreeMode,
    listing: manifestListing,
    activeSource: activeContentSource,
  });
  manifestReadinessRef.current = {
    availableManifests,
    alternatesEnabled: altManifestsEnabled,
    serverFreeMode: effectiveServerFreeMode,
    listing: manifestListing,
    activeSource: activeContentSource,
  };

  // On mount, if a previous session left off part way through onboarding
  // (persisted level), resume there instead of restarting at the language
  // picker. This is what stops a screensaver-triggered remount from dumping
  // the user back on the first screen.
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    let cancelled = false;
    // Mark the resume decision made (and unblock the level write-back) no
    // matter which branch we take below, so we never strand the write-back
    // effect.
    const finishResume = () => {
      didResumeStepRef.current = true;
    };
    (async () => {
      try {
        if (cancelled || isOnboarded) return;
        const storedLevel = await AsyncStorage.getItem(ONBOARDING_LEVEL_KEY);
        const resumeStep = stepForLevel(storedLevel ?? '');
        if (!cancelled && resumeStep) {
          if (resumeStep === 'journey') {
            resumedIntoJourneyRef.current = true;
          }
          setStep(resumeStep);
        }
      } catch {
      } finally {
        finishResume();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isOnboarded]);

  const webTopInset = Platform.OS === 'web' ? 67 : 0;
  const webBottomInset = Platform.OS === 'web' ? 34 : 0;

  // ── Default or deep-link language? (flowchart silent check) ──────────────
  // A deep link can preselect the onboarding language via `?lang=` (and an
  // optional `?secondary=`) on the URL that opened the app, e.g.
  // `curiousreader://onboarding?lang=English` or a web URL with `?lang=…`.
  // Both are validated against the loaded manifest; a deep-link language
  // takes precedence over the build-time default. When either resolves, the
  // language picker is skipped and the download starts automatically.
  const liveIncomingUrl = Linking.useURL();
  const [initialIncomingUrl, setInitialIncomingUrl] = useState<string | null>(
    null,
  );
  const incomingUrl = liveIncomingUrl ?? initialIncomingUrl;
  // On native the initial URL is delivered asynchronously — hold off the
  // auto-start (build-default) path until we know whether a deep link is
  // present, so the deep-link language can't lose the race to the default.
  const [initialUrlChecked, setInitialUrlChecked] = useState(false);
  useEffect(() => {
    let cancelled = false;
    Linking.getInitialURL()
      .catch(() => null)
      .then((url) => {
        if (!cancelled) {
          setInitialIncomingUrl(url);
          setInitialUrlChecked(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const deepLinkLangs = useMemo(() => {
    if (!incomingUrl) return { primary: null as string | null, secondary: null as string | null };
    try {
      const { queryParams } = Linking.parse(incomingUrl);
      const first = (v: unknown): string | null =>
        typeof v === 'string' ? v : Array.isArray(v) && typeof v[0] === 'string' ? v[0] : null;
      return {
        primary: first(queryParams?.lang),
        secondary: first(queryParams?.secondary),
      };
    } catch {
      return { primary: null, secondary: null };
    }
  }, [incomingUrl]);

  // A coach link that led to this install can also name the language
  // (DEVSPEC §7D.6). It arrives through the Play install referrer, as a
  // language code or a language name, and only applies here, on first run,
  // and only on a build with no first language baked in: a baked language
  // rules, so the app starts the same way online and offline.
  const bakedPrimary = hasPreloadedPrimary(preloadedManifestChoices);
  // With nothing baked in, give the Play Store a moment to answer before the
  // language screen appears, so a link's language is already marked on it.
  const [referrerWaitElapsed, setReferrerWaitElapsed] = useState(false);
  useEffect(() => {
    const timer = setTimeout(
      () => setReferrerWaitElapsed(true),
      INSTALL_REFERRER_WAIT_MS,
    );
    return () => clearTimeout(timer);
  }, []);
  const waitingForReferrer =
    !isOnboarded &&
    shouldWaitForInstallReferrer({
      preloaded: preloadedManifestChoices,
      referrerChecked: installReferrerChecked,
      waitElapsed: referrerWaitElapsed,
    });
  const referrerPrimary = useMemo(() => {
    if (bakedPrimary) return null;
    if (!installReferrer?.raw) return null;
    const wanted = coachLinkFromParams(parseReferrerParams(installReferrer.raw))?.language;
    if (!wanted) return null;
    const byCode = availableManifests.find(
      (entry) => entry.type === 'language' && (entry.langCode ?? '').toLowerCase() === wanted,
    );
    return matchAvailableLanguage(byCode?.displayName ?? byCode?.name ?? wanted, languages);
  }, [availableManifests, bakedPrimary, installReferrer, languages]);

  const deepLinkedPrimary = useMemo(
    () => matchAvailableLanguage(deepLinkLangs.primary, languages) ?? referrerPrimary,
    [deepLinkLangs.primary, languages, referrerPrimary],
  );

  useEffect(() => {
    if (!deepLinkedPrimary || primary) return;
    const manifest = availableManifests.find(
      (entry) =>
        entry.type === 'language' &&
        (entry.displayName === deepLinkedPrimary || entry.name === deepLinkedPrimary),
    );
    setPrimary(deepLinkedPrimary);
    setPendingPrimarySelection(
      fallbackLanguageSelection(
        deepLinkedPrimary,
        availableManifests,
        manifest?.langCode,
        activeContentSource,
      ),
    );
  }, [
    activeContentSource,
    availableManifests,
    deepLinkedPrimary,
    primary,
  ]);

  const enterJourney = useCallback(() => {
    setDownloadError(null);
    setDidFail(false);
    setStep('journey');
  }, []);

  const acquirePrimary = useCallback(
    async (selection: ManifestSlotSelection) => {
      setIsStarting(true);
      setDownloadError(null);
      setDidFail(false);
      try {
        await replaceManifestSlot('primary', selection);
        enterJourney();
      } catch (error) {
        if (isPackDownloadAbortError(error)) {
          setDownloadError(null);
          setDidFail(false);
          setStep('primary');
          return;
        }
        setDownloadError(error instanceof Error ? error.message : String(error));
        setDidFail(true);
        setStep('primary');
      } finally {
        setIsStarting(false);
      }
    },
    [enterJourney, replaceManifestSlot],
  );

  const confirmAndAcquirePrimary = useCallback(
    (selection: ManifestSlotSelection) => {
      const commitSelection = createOnboardingSelectionCommit({
        selection,
        getReadiness: () => manifestReadinessRef.current,
        onReady: (currentSelection) => {
          void acquirePrimary(currentSelection);
        },
        onStale: () => {
          setPrimary(null);
          setPendingPrimarySelection(null);
          Alert.alert(
            'Alternative manifest changed',
            'That alternative is no longer available from the active content bucket. Refresh the list and choose again.',
          );
        },
      });
      if (isPreloadedManifestSelection(selection, preloadedManifestChoices)) {
        commitSelection();
        return;
      }
      if (isOfflineFallback || effectiveServerFreeMode) {
        Alert.alert(t('common.noInternet'), t('common.connect'));
        return;
      }
      Alert.alert(t('lang.downloadTitle'), t('lang.downloadBody'), [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('common.download'), onPress: commitSelection },
      ]);
    },
    [
      acquirePrimary,
      isOfflineFallback,
      preloadedManifestChoices,
      effectiveServerFreeMode,
    ],
  );

  const handleJourneyFinish = useCallback(async () => {
    if (!hasCommittedPrimarySelection) {
      setStep('primary');
      return;
    }
    await markOnboarded();
    router.replace('/');
  }, [hasCommittedPrimarySelection, markOnboarded]);

  // A valid configured primary is already committed from the role-aware baked
  // index during AppContext hydration. Skip the picker and make no network call.
  const autoStartedRef = useRef(false);
  useEffect(() => {
    if (autoStartedRef.current) return;
    if (isOnboarded) return;
    if (step !== 'primary') return;
    if (isLoading) return;
    if (!initialUrlChecked) return;
    if (
      !shouldAutoEnterJourneyFromPreload({
        hasCommittedPrimary: hasCommittedPrimarySelection,
        currentPrimary: primaryManifest,
        preloaded: preloadedManifestChoices,
        deepLinkedLanguage: deepLinkedPrimary,
      })
    ) return;
    autoStartedRef.current = true;
    enterJourney();
  }, [
    enterJourney,
    deepLinkedPrimary,
    hasCommittedPrimarySelection,
    initialUrlChecked,
    isLoading,
    isOnboarded,
    preloadedManifestChoices,
    primaryManifest,
    primaryLanguage,
    step,
  ]);

  useEffect(() => {
    if (step !== 'journey' || isLoading) return;
    if (!hasCommittedPrimarySelection) {
      setStep('primary');
      return;
    }
    resumedIntoJourneyRef.current = false;
  }, [
    hasCommittedPrimarySelection,
    isLoading,
    primaryLanguage,
    primaryManifest,
    step,
  ]);

  // ── Online? check (flowchart) — loading / no-network gate ────────────────
  // The journey is excluded from this check: once the user is in the journey
  // the content setup gates completion instead.
  //
  // The offline branch is a PAUSE, not a dead end: nothing is persisted,
  // no onboarded flag is written, and reopening the app restarts the flow
  // from Start and re-checks connectivity.
  // `isOfflineFallback` is the real connectivity signal: the manifest fetch
  // failed and we're serving cached/bundled data. Cached languages could
  // otherwise render the picker while offline, letting the user start a
  // download that can't succeed — the chart pauses here instead.
  // EXCEPTION: when the default primary language is fully baked into the
  // APK, onboarding proceeds fully offline (the auto-start effect above
  // handles it) — don't pause.
  if (
    step !== 'journey' &&
    (isLoading ||
      waitingForReferrer ||
      (languages.length === 0 && preloadedManifestChoices.length === 0) ||
      (isOfflineFallback && preloadedManifestChoices.length === 0))
  ) {
    return (
      <View
        style={[
          styles.container,
          styles.center,
          { paddingTop: insets.top + webTopInset, paddingBottom: insets.bottom + webBottomInset },
        ]}
      >
        <StatusBar style="dark" />
        {error ||
        (!isLoading &&
          ((languages.length === 0 && preloadedManifestChoices.length === 0) ||
            (isOfflineFallback && preloadedManifestChoices.length === 0))) ? (
          <>
            <Ionicons name="cloud-offline-outline" size={56} color={Colors.textMuted} />
            <Text style={styles.title}>{t('offline.title')}</Text>
            <Text style={styles.body}>{t('offline.body')}</Text>
            <Pressable
              onPress={refresh}
              style={({ pressed }) => [styles.btn, pressed && styles.btnPressed]}
            >
              <Ionicons name="refresh" size={18} color={Colors.white} />
              <Text style={styles.btnText}>{t('common.tryAgain')}</Text>
            </Pressable>
          </>
        ) : (
          <>
            <ActivityIndicator color={Colors.primary} size="large" />
            <Text style={styles.body}>{t('common.loading')}</Text>
          </>
        )}
      </View>
    );
  }

  // ── Language (only when the build presets no primary) ────────────────────
  // The same screen Settings uses. Onboarding asks for the primary language
  // only; a second language is set later in Settings.
  if (step === 'primary') {
    const choose = (label: string, selection: ManifestSlotSelection) => {
      if (isStarting) return;
      setPrimary(label);
      setPendingPrimarySelection(selection);
      if (
        !isOnboardingSelectionReady({
          selection,
          ...manifestReadinessRef.current,
        })
      ) {
        return;
      }
      confirmAndAcquirePrimary(selection);
    };
    return (
      <View style={styles.container}>
        <StatusBar style="dark" />
        <LanguageSelect
          testID="onboarding-language"
          kicker={t('lang.welcome')}
          title={t('lang.title')}
          subtitle={t('lang.subtitle')}
          notice={didFail ? downloadError : null}
          languages={languages}
          selectedLanguage={
            pendingPrimarySelection?.type === 'language' ? primary ?? '' : ''
          }
          selectedManifestId={pendingPrimarySelection?.manifestId ?? null}
          selectedDelivery={pendingPrimarySelection?.delivery ?? null}
          selectedSource={pendingPrimarySelection?.source ?? null}
          onSelect={(lang) =>
            choose(
              lang,
              fallbackLanguageSelection(lang, availableManifests, '', activeContentSource),
            )
          }
          preloadedManifests={preloadedManifestChoices}
          onSelectPreloaded={(choice) =>
            choose(choice.selection.displayName, choice.selection)
          }
          alternateManifests={alternateManifestChoices(altManifestsEnabled, availableManifests)}
          alternatesEnabled={altManifestsEnabled}
          onSelectManifest={(manifest) =>
            choose(
              manifest.name || manifest.displayName,
              alternateSelection(manifest, primary ?? primaryLanguage, activeContentSource),
            )
          }
          serverFreeMode={effectiveServerFreeMode}
          contentSource={activeContentSource}
          manifestListingSource={manifestListing.source}
          manifestListingStatus={manifestListing.status}
          manifestListingError={manifestListing.error}
          onRetryManifestListing={retryManifestListing}
        />
        <OfflineSetup
          visible={isStarting}
          title={t('lang.gettingReady')}
          subtitle={t('lang.gettingReadyBody')}
          progress={offlineProgress}
          onAbort={cancelManifestSlotReplacement}
        />
      </View>
    );
  }

  // ── Journey: reminders, then the first child's avatar ─────────────────────
  // Content is fully acquired and committed before this screen is entered.
  if (step === 'journey') {
    return (
      <OnboardingJourney
        onFinish={handleJourneyFinish}
      />
    );
  }

  // Unreachable — every step above returns. Keep TS happy.
  return null;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  center: { justifyContent: 'center', alignItems: 'center', padding: 32, gap: 12 },
  headerWrap: { paddingHorizontal: 24, paddingTop: 32, paddingBottom: 8 },
  backBtn: { position: 'absolute', top: 8, left: 12, padding: 6 },
  headerKicker: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 12,
    color: Colors.primary,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  title: {
    fontFamily: Fonts.heading,
    fontSize: 26,
    color: Colors.text,
    marginTop: 6,
  },
  body: {
    fontFamily: Fonts.body,
    fontSize: 15,
    color: Colors.textLight,
    marginTop: 6,
    lineHeight: 21,
  },
  listContent: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 24 },
  manifestStatus: {
    marginTop: 12,
    padding: 12,
    borderRadius: 8,
    backgroundColor: Colors.borderLight,
    gap: 8,
  },
  manifestStatusText: {
    fontFamily: Fonts.body,
    fontSize: 14,
    color: Colors.text,
  },
  manifestStatusDetail: {
    fontFamily: Fonts.body,
    fontSize: 12,
    color: Colors.textMuted,
  },
  retryButton: {
    alignSelf: 'flex-start',
    borderRadius: 8,
    backgroundColor: Colors.primary,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  retryButtonText: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 13,
    color: Colors.white,
  },
  langRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 16,
    paddingVertical: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.white,
    marginBottom: 10,
  },
  langRowSelected: { borderColor: Colors.primary, backgroundColor: Colors.primaryWash },
  langRowText: { flex: 1, fontFamily: Fonts.bodyMedium, fontSize: 16, color: Colors.text },
  langRowTextSelected: { fontFamily: Fonts.bodySemibold, color: Colors.primary },
  sectionHeader: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 12,
    color: Colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    paddingHorizontal: 4,
    paddingTop: 8,
    paddingBottom: 4,
  },
  sectionRationale: {
    fontFamily: Fonts.body,
    fontSize: 13,
    color: Colors.textMuted,
    paddingHorizontal: 4,
    paddingBottom: 8,
  },
  showAllRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 14,
    paddingHorizontal: 16,
    marginTop: 4,
    marginBottom: 6,
  },
  showAllText: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 14,
    color: Colors.primary,
  },
  footer: { paddingHorizontal: 24, paddingTop: 8, paddingBottom: 16, gap: 10 },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.primary,
    paddingVertical: 16,
    borderRadius: 8,
  },
  btnDisabled: { backgroundColor: Colors.borderLight },
  btnPressed: { opacity: 0.85 },
  btnText: { fontFamily: Fonts.bodySemibold, fontSize: 16, color: Colors.white },
  errorText: {
    flex: 1,
    fontFamily: Fonts.body,
    fontSize: 12,
    color: Colors.error,
  },
});
