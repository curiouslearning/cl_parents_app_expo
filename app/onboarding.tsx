import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  Pressable,
  Platform,
  ActivityIndicator,
  Alert,
  AppState,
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
  MANIFEST_SLOT_KINDS,
  type ManifestSlotSelection,
} from '@/lib/manifestSlots';
import {
  MAX_CHOSEN_LANGUAGES,
  toggleLanguageChoice,
  type LanguageChoice,
} from '@/lib/languageChoices';
import {
  INSTALL_REFERRER_WAIT_MS,
  hasPreloadedPrimary,
  isPreloadedManifestSelection,
  shouldAutoEnterJourneyFromPreload,
  shouldWaitForInstallReferrer,
} from '@/lib/manifestPicker';
import {
  isOnboardingSelectionReady,
  type OnboardingManifestReadiness,
} from '@/lib/onboardingManifestPicker';
import { isPackDownloadAbortError } from '@/lib/packDownload';
import {
  FIRST_OPEN_CONNECT_POLL_MS,
  shouldPollFirstOpenConnection,
} from '@/lib/listingRetry';
import {
  decideDeepLinkManifests,
  onboardingManifestIds,
  parseDeepLinkManifestIds,
  type DeepLinkSlotPlan,
} from '@/lib/deepLinkManifests';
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
    languageInstallStep,
    setLanguageInstallStep,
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

  // Record the onboarding screen the user is on (the journey's one screen is
  // recorded by OnboardingJourney as 'avatar'; 'all' is set at completion by
  // markOnboarded).
  useEffect(() => {
    // Don't persist until the mount-time resume has decided the step — else
    // the initial default overwrites the level we need to read back to
    // resume the user where they left off.
    if (!didResumeStepRef.current) return;
    if (step !== 'journey') setOnboardingLevel(step);
  }, [step, setOnboardingLevel]);

  const [primary, setPrimary] = useState<string | null>(null);
  // The ticked languages, in the order they were ticked (up to three). The
  // first becomes the first language, the one the child starts in.
  const [chosen, setChosen] = useState<LanguageChoice[]>([]);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [isStarting, setIsStarting] = useState(false);
  const [didFail, setDidFail] = useState(false);
  // Set true once the mount-time resume logic has decided the starting step,
  // so the write-back effect below doesn't clobber the persisted level
  // before we've had a chance to read it.
  const didResumeStepRef = useRef(false);
  // True when we resumed straight into the journey via the persisted level
  // (not via a language pick). Cleared once hydration confirms a committed
  // Primary; without one the wizard returns to the language screen.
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

  // ── Default or deep-link language? ───────────────────────────────────────
  // A deep link can name the onboarding languages in two ways (DEVSPEC §5.4):
  // - `?manifests=<id1>,<id2>,<id3>` (issue #52): one to three language
  //   manifest IDs, installed on first open with no language screen and no
  //   confirmation (primary, secondary, tertiary slot in that order). After a
  //   Play Store install they come from the install referrer (issue #89).
  // - `?lang=<name>`: preselects one row on the language screen; the parent
  //   still taps to confirm the download.
  // Either wins over the build-time preload. `?secondary=` is parsed and
  // ignored. Only a committed baked Primary, with no deep link, skips the
  // language screen (no download).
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
    const none = {
      primary: null as string | null,
      secondary: null as string | null,
      manifestIds: [] as string[],
    };
    if (!incomingUrl) return none;
    try {
      const { queryParams } = Linking.parse(incomingUrl);
      const first = (v: unknown): string | null =>
        typeof v === 'string' ? v : Array.isArray(v) && typeof v[0] === 'string' ? v[0] : null;
      return {
        primary: first(queryParams?.lang),
        secondary: first(queryParams?.secondary),
        manifestIds: parseDeepLinkManifestIds(queryParams),
      };
    } catch {
      return none;
    }
  }, [incomingUrl]);
  const bakedPrimary = hasPreloadedPrimary(preloadedManifestChoices);
  const referrerParams = useMemo(
    () => (installReferrer?.raw ? parseReferrerParams(installReferrer.raw) : null),
    [installReferrer],
  );
  // Set by the parent's first tap on a language: a late referrer must not
  // start a download over the parent's own choice.
  const [parentHasChosen, setParentHasChosen] = useState(false);
  const linkManifestIds = useMemo(
    () =>
      onboardingManifestIds({
        urlIds: deepLinkLangs.manifestIds,
        urlLanguage: deepLinkLangs.primary,
        referrerParams,
        bakedPrimary,
        parentHasChosen,
      }),
    [bakedPrimary, deepLinkLangs, parentHasChosen, referrerParams],
  );
  const deepLinkManifestDecision = useMemo(
    () =>
      decideDeepLinkManifests({
        ids: linkManifestIds,
        listingStatus: manifestListing.status,
        listingSource: manifestListing.source,
        activeSource: activeContentSource,
        listing: availableManifests,
        preloaded: preloadedManifestChoices,
      }),
    [
      activeContentSource,
      availableManifests,
      linkManifestIds,
      manifestListing.source,
      manifestListing.status,
      preloadedManifestChoices,
    ],
  );

  // A coach link that led to this install can also name the language
  // (DEVSPEC §7D.6). It arrives through the Play install referrer, as a
  // language code or a language name, and only applies here, on first run,
  // and only on a build with no first language baked in: a baked language
  // rules, so the app starts the same way online and offline.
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
    if (bakedPrimary || !referrerParams) return null;
    // The link's manifest IDs come first; `l` is used when none is known.
    const { action } = deepLinkManifestDecision;
    if (action === 'wait' || action === 'install') return null;
    const wanted = coachLinkFromParams(referrerParams)?.language;
    if (!wanted) return null;
    const byCode = availableManifests.find(
      (entry) => entry.type === 'language' && (entry.langCode ?? '').toLowerCase() === wanted,
    );
    return matchAvailableLanguage(byCode?.displayName ?? byCode?.name ?? wanted, languages);
  }, [availableManifests, bakedPrimary, deepLinkManifestDecision, languages, referrerParams]);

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
    const selection = fallbackLanguageSelection(
      deepLinkedPrimary,
      availableManifests,
      manifest?.langCode,
      activeContentSource,
    );
    setChosen((list) => (list.length > 0 ? list : [{ label: deepLinkedPrimary, selection }]));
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

  // ── Deep-link install (issue #52) ─────────────────────────────────────────
  // Install the languages a `?manifests=` link names, one slot after another,
  // behind the "Getting ready" overlay, then go on to the journey. A failed
  // or cancelled primary download returns to the language screen with the
  // error, as a tapped language does. A failed second or third language does
  // not stop onboarding: the parent can add it later in Settings.
  const [deepLinkInstalling, setDeepLinkInstalling] = useState(false);
  const [deepLinkInstallStarted, setDeepLinkInstallStarted] = useState(false);
  const installLanguagePlan = useCallback(
    async (plan: DeepLinkSlotPlan[]) => {
      setDeepLinkInstallStarted(true);
      setDeepLinkInstalling(true);
      setIsStarting(true);
      setDownloadError(null);
      setDidFail(false);
      try {
        for (const [index, { kind, selection }] of plan.entries()) {
          setLanguageInstallStep({
            index: index + 1,
            total: plan.length,
            name: selection.displayName || selection.language,
          });
          try {
            await replaceManifestSlot(kind, selection);
          } catch (error) {
            if (kind === 'primary') throw error;
            console.warn(
              `[onboarding] ${kind} language "${selection.displayName}" failed`,
              error,
            );
          }
        }
        enterJourney();
      } catch (error) {
        if (!isPackDownloadAbortError(error)) {
          setDownloadError(error instanceof Error ? error.message : String(error));
          setDidFail(true);
        }
        setStep('primary');
      } finally {
        setLanguageInstallStep(null);
        setIsStarting(false);
        setDeepLinkInstalling(false);
      }
    },
    [enterJourney, replaceManifestSlot, setLanguageInstallStep],
  );
  useEffect(() => {
    if (deepLinkInstallStarted) return;
    if (isOnboarded || step !== 'primary' || isLoading || !initialUrlChecked) return;
    if (isStarting || deepLinkManifestDecision.action !== 'install') return;
    void installLanguagePlan(deepLinkManifestDecision.plan);
  }, [
    deepLinkInstallStarted,
    deepLinkManifestDecision,
    initialUrlChecked,
    installLanguagePlan,
    isLoading,
    isOnboarded,
    isStarting,
    step,
  ]);
  // While a `?manifests=` link waits for the listing, or its install is about
  // to start, keep the language screen back.
  const deepLinkPending =
    !isOnboarded &&
    !deepLinkInstallStarted &&
    (deepLinkManifestDecision.action === 'wait' ||
      deepLinkManifestDecision.action === 'install');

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
        deepLinkedLanguage:
          deepLinkedPrimary ?? linkManifestIds[0] ?? null,
      })
    ) return;
    autoStartedRef.current = true;
    enterJourney();
  }, [
    enterJourney,
    deepLinkedPrimary,
    linkManifestIds,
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

  // ── Offline first open (issue #56) ────────────────────────────────────────
  // The "Connect to the internet" pause below is shown when loading has
  // settled and there is nothing to choose from that works offline. While it
  // is up, ask the content server again every few seconds; once the listing
  // arrives `isOfflineFallback` clears and the language screen appears, with
  // no tap and no restart.
  const offlinePauseShown =
    !isOnboarded &&
    step !== 'journey' &&
    !isLoading &&
    !deepLinkInstalling &&
    ((languages.length === 0 && preloadedManifestChoices.length === 0) ||
      (isOfflineFallback && preloadedManifestChoices.length === 0) ||
      // A `?manifests=` link cannot be installed until the listing loads.
      (deepLinkPending && manifestListing.status === 'error'));
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) =>
      setAppActive(next === 'active'),
    );
    return () => sub.remove();
  }, []);
  const pollForConnection = shouldPollFirstOpenConnection({
    pauseShown: offlinePauseShown,
    appActive,
    serverFreeMode: effectiveServerFreeMode,
    listingStatus: manifestListing.status,
  });
  useEffect(() => {
    if (!pollForConnection) return;
    const timer = setInterval(retryManifestListing, FIRST_OPEN_CONNECT_POLL_MS);
    return () => clearInterval(timer);
  }, [pollForConnection, retryManifestListing]);

  // ── Online? check — loading / no-network gate ─────────────────────────────
  // The journey is excluded from this check: it is entered only after a
  // Primary selection is committed (content already in place).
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
  // A `?manifests=` deep link is being installed: no language screen, only
  // the "Getting ready" progress (issue #52).
  if (step !== 'journey' && deepLinkInstalling) {
    return (
      <View style={styles.container} testID="onboarding-deep-link-install">
        <StatusBar style="dark" />
        <OfflineSetup
          visible
          title={t('lang.gettingReady')}
          subtitle={t('lang.gettingReadyBody')}
          progress={offlineProgress}
          languageStep={languageInstallStep}
          onAbort={cancelManifestSlotReplacement}
        />
      </View>
    );
  }

  if (
    step !== 'journey' &&
    (isLoading ||
      waitingForReferrer ||
      deepLinkPending ||
      offlinePauseShown ||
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
        {error || offlinePauseShown ? (
          <>
            <Ionicons name="cloud-offline-outline" size={56} color={Colors.textMuted} />
            <Text style={[styles.title, styles.centerText]} testID="onboarding-offline-title">
              {t('offline.title')}
            </Text>
            <Text style={[styles.body, styles.centerText]}>{t('offline.body')}</Text>
            <Text style={[styles.body, styles.centerText]}>{t('offline.waiting')}</Text>
            <Pressable
              onPress={refresh}
              testID="onboarding-offline-retry"
              style={({ pressed }) => [styles.btn, styles.pauseBtn, pressed && styles.btnPressed]}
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
    // A tap ticks or unticks a language (up to three). Nothing downloads
    // until Continue.
    const choose = (label: string, selection: ManifestSlotSelection) => {
      if (isStarting) return;
      setParentHasChosen(true);
      setChosen((list) => toggleLanguageChoice(list, { label, selection }));
    };
    // Continue: languages already on the phone need no internet; any other
    // needs it, and with it they download at once, with no question.
    const onContinue = () => {
      if (isStarting || chosen.length === 0) return;
      const needsDownload = chosen.some(
        (c) => !isPreloadedManifestSelection(c.selection, preloadedManifestChoices),
      );
      if (needsDownload && (isOfflineFallback || effectiveServerFreeMode)) {
        Alert.alert(t('common.noInternet'), t('common.connect'));
        return;
      }
      const stale = chosen.find(
        (c) =>
          !isOnboardingSelectionReady({
            selection: c.selection,
            ...manifestReadinessRef.current,
          }),
      );
      if (stale) {
        setChosen((list) => list.filter((c) => c !== stale));
        Alert.alert(
          'Alternative manifest changed',
          'That alternative is no longer available from the active content bucket. Refresh the list and choose again.',
        );
        return;
      }
      setPrimary(chosen[0].label);
      void installLanguagePlan(
        chosen.map((c, i) => ({ kind: MANIFEST_SLOT_KINDS[i], selection: c.selection })),
      );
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
          selectedLanguage=""
          chosen={chosen.map((c) => ({
            label: c.label,
            manifestId: c.selection.manifestId,
            delivery: c.selection.delivery,
            source: c.selection.source,
          }))}
          maxChosen={MAX_CHOSEN_LANGUAGES}
          footer={
            <Pressable
              onPress={onContinue}
              disabled={chosen.length === 0 || isStarting}
              testID="onboarding-language-continue"
              style={({ pressed }) => [
                styles.btn,
                (chosen.length === 0 || isStarting) && styles.btnDisabled,
                pressed && styles.btnPressed,
              ]}
            >
              <Text style={styles.btnText}>{t('lang.continue')}</Text>
            </Pressable>
          }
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
          languageStep={languageInstallStep}
          onAbort={cancelManifestSlotReplacement}
        />
      </View>
    );
  }

  // ── Journey: the first child's avatar ─────────────────────────────────────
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
  centerText: { textAlign: 'center' },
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
  // The pause screen centres its button, so it needs its own side padding.
  pauseBtn: { paddingHorizontal: 28, minWidth: 160 },
  btnPressed: { opacity: 0.85 },
  btnText: { fontFamily: Fonts.bodySemibold, fontSize: 16, color: Colors.white },
  errorText: {
    flex: 1,
    fontFamily: Fonts.body,
    fontSize: 12,
    color: Colors.error,
  },
});
