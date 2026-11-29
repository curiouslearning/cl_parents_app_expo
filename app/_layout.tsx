import {
  FiraSans_400Regular,
  FiraSans_500Medium,
  FiraSans_600SemiBold,
  FiraSans_700Bold,
  useFonts,
} from "@expo-google-fonts/fira-sans";
import { Montserrat_700Bold } from "@expo-google-fonts/montserrat";
import { Ionicons } from "@expo/vector-icons";
import { QueryClientProvider } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import { Stack, router, useSegments } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import React, { useEffect, useRef, useState } from "react";
import { AppState, AppStateStatus } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import {
  crashRecordError,
  installGlobalJsErrorHandler,
} from "@/lib/crashReporting";
import { queryClient } from "@/lib/query-client";
import { AppProvider, useAppContext } from "@/lib/AppContext";
import { parseCoachLink } from "@/lib/litCoach";
import { isScreenLockResetHeld } from "@/lib/screenLockHold";
import { useCoachArrival } from "@/hooks/useCoachArrival";
import OfflineSetup from "@/components/OfflineSetup";

SplashScreen.preventAutoHideAsync();

// Capture uncaught fatal JS errors in Crashlytics (no-op on web / Expo Go).
installGlobalJsErrorHandler();

// Report render errors caught by the root ErrorBoundary as non-fatal
// Crashlytics records, with the component stack attached for context.
function handleBoundaryError(error: Error, stackTrace: string) {
  crashRecordError(error, "ErrorBoundary", stackTrace);
}

/**
 * Monitors AppState. When the device screen locks (app goes to background)
 * and the user later wakes the device (app returns to active), we reset to
 * the profile-selection screen so a new profile must be chosen.
 */
// Known top-level routes a deep link may target directly.
const DEEP_LINKABLE_ROUTES = new Set([
  'home',
  'settings',
  'parent-home',
  'onboarding',
]);

// When a deep link arrives, ScreenLockGuard's foreground reset must not
// clobber the just-requested route (opening a link backgrounds/foregrounds
// the app, so both fire in the same activation).
let lastDeepLinkAt = 0;

/**
 * Routes custom-scheme deep links like `curiouslearningparent://settings`.
 * For a bare scheme URL the target lands in the HOST component
 * (`hostname === 'settings'`, empty path), which expo-router does not map to
 * a route on its own — so resolve host+path to a known route explicitly.
 */
function DeepLinkRouter() {
  useEffect(() => {
    const handleUrl = (url: string | null) => {
      if (!url) return;
      try {
        const parsed = Linking.parse(url);
        const target = [parsed.hostname, parsed.path]
          .filter((part): part is string => !!part && part !== '/')
          .join('/')
          .replace(/^\/+|\/+$/g, '');
        const root = target.split('/')[0];
        if (root && DEEP_LINKABLE_ROUTES.has(root)) {
          lastDeepLinkAt = Date.now();
          router.navigate(('/' + target) as never);
        }
      } catch {}
    };
    Linking.getInitialURL().then(handleUrl).catch(() => {});
    const sub = Linking.addEventListener('url', (event) => handleUrl(event.url));
    return () => sub.remove();
  }, []);
  return null;
}

function ScreenLockGuard() {
  const segments = useSegments();
  const wasInBackgroundRef = useRef(false);
  // Mirror the onboarding-route flag for the same reason. While onboarding is
  // in progress we must NOT reset to the profile picker on foreground: a
  // system permission dialog (e.g. "Turn on reminders") backgrounds the
  // activity, and resetting + navigate('/') here would remount the onboarding
  // screen — bouncing the user back a step instead of advancing.
  const onOnboardingRef = useRef(segments[0] === 'onboarding');
  useEffect(() => {
    onOnboardingRef.current = segments[0] === 'onboarding';
  }, [segments]);

  useEffect(() => {
    const handleChange = (nextState: AppStateStatus) => {
      if (nextState === 'background' || nextState === 'inactive') {
        wasInBackgroundRef.current = true;
      } else if (nextState === 'active' && wasInBackgroundRef.current) {
        wasInBackgroundRef.current = false;
        // Onboarding isn't a "profile" context yet — never yank the user to
        // the profile picker mid-onboarding (this is what made the reminder
        // permission dialog bounce the user back a screen).
        if (onOnboardingRef.current) return;
        // A deep link foregrounds the app too — honor its route instead of
        // yanking the user to the profile picker it just navigated away from.
        if (Date.now() - lastDeepLinkAt < 3000) return;
        // A permission dialog the app itself opened (the coach scanner's
        // camera prompt) is not the phone being locked.
        if (isScreenLockResetHeld()) return;
        router.navigate('/');
      }
    };

    const sub = AppState.addEventListener('change', handleChange);
    return () => sub.remove();
  }, []);

  return null;
}

/**
 * Redirects to /onboarding on first launch (before the user has picked
 * languages and downloaded content). Once `isOnboarded` flips true the
 * normal screens become reachable.
 */
function OnboardingGate() {
  const { isOnboarded, isLoading } = useAppContext();
  const segments = useSegments();
  const onboardingRoute = segments[0] === 'onboarding';

  useEffect(() => {
    if (isLoading) return;
    if (!isOnboarded && !onboardingRoute) {
      router.replace('/onboarding');
    } else if (isOnboarded && onboardingRoute) {
      router.replace('/');
    }
  }, [isOnboarded, isLoading, onboardingRoute]);

  return null;
}

/**
 * A tapped coach link (`curiouslearningparent://coach?...`, and the https
 * form once the app is registered for it) sets or switches the family's Lit
 * Coach (DEVSPEC §7D.3). It waits for the stored coach to be read first, so a
 * link that opens the app can never replace a coach without asking.
 */
function CoachLinkListener() {
  const { litCoachLoaded } = useAppContext();
  const receive = useCoachArrival();
  const [pendingUrl, setPendingUrl] = useState<string | null>(null);
  useEffect(() => {
    const note = (url: string | null) => {
      if (url && parseCoachLink(url)) setPendingUrl(url);
    };
    Linking.getInitialURL().then(note).catch(() => {});
    const sub = Linking.addEventListener('url', (event) => note(event.url));
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (!litCoachLoaded || !pendingUrl) return;
    setPendingUrl(null);
    receive(pendingUrl);
  }, [litCoachLoaded, pendingUrl, receive]);
  return null;
}

function RootLayoutNav() {
  const {
    isSettingUpOffline,
    offlineProgress,
    cancelManifestSlotReplacement,
    isManifestSlotReplacementActive,
  } = useAppContext();
  // During first-run onboarding the content download runs in the background
  // behind the new 5-screen journey, so we suppress the global OfflineSetup
  // progress modal while the user is on the onboarding route.
  const segments = useSegments();
  const onOnboarding = segments[0] === 'onboarding';

  return (
    <>
      <DeepLinkRouter />
      <CoachLinkListener />
      <ScreenLockGuard />
      <OnboardingGate />
      <OfflineSetup
        visible={isSettingUpOffline && !onOnboarding}
        progress={offlineProgress}
        onAbort={
          isManifestSlotReplacementActive
            ? cancelManifestSlotReplacement
            : undefined
        }
      />
      <Stack screenOptions={{ headerShown: false, headerBackTitle: "Back" }}>
        <Stack.Screen name="index" options={{ gestureEnabled: false }} />
        <Stack.Screen name="onboarding" options={{ gestureEnabled: false, animation: 'fade' }} />
        <Stack.Screen
          name="home"
          options={{
            animation: 'fade',
            gestureEnabled: false,
          }}
        />
        <Stack.Screen
          name="webview"
          options={{
            animation: 'slide_from_right',
            gestureEnabled: true,
          }}
        />
        <Stack.Screen
          name="parent-home"
          options={{
            animation: 'slide_from_right',
            gestureEnabled: true,
          }}
        />
        <Stack.Screen
          name="settings"
          options={{
            animation: 'slide_from_right',
            gestureEnabled: true,
          }}
        />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    // Stand-ins for the brand faces; the names are used only through
    // constants/theme.ts `Fonts`.
    FiraSans_400Regular,
    FiraSans_500Medium,
    FiraSans_600SemiBold,
    FiraSans_700Bold,
    Montserrat_700Bold,
    // Load the Ionicons glyph font up front so the very first screen painted
    // after the splash hides renders icons instead of tofu boxes.
    ...Ionicons.font,
  });

  useEffect(() => {
    if (fontsLoaded || fontError) {
      SplashScreen.hideAsync();
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) return null;

  return (
    <ErrorBoundary onError={handleBoundaryError}>
      <QueryClientProvider client={queryClient}>
        <GestureHandlerRootView>
          <KeyboardProvider>
            <AppProvider>
              <RootLayoutNav />
            </AppProvider>
          </KeyboardProvider>
        </GestureHandlerRootView>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
