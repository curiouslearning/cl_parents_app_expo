// Ad-platform conversion reporting WITHOUT advertising identifiers.
//
// The app declares "appeals to children" on both stores, so no persistent
// advertising identifier (IDFA / AAID) is ever collected or transmitted:
//  - No ATT prompt anywhere on iOS; the Facebook SDK runs with
//    AdvertiserTrackingEnabled=false and AdvertiserIDCollectionEnabled=false
//    unconditionally, and every Meta event carries the Limited Data Use flag.
//  - Android blocks com.google.android.gms.permission.AD_ID at build time
//    (app.json android.blockedPermissions), so the AAID is never readable.
//  - Campaign measurement instead uses Firebase Analytics → Google Ads
//    modeled conversions and, on iOS, SKAdNetwork conversion values
//    (aggregated, identifier-free postbacks) via the local `skan` module.
//
// Mirrors the platform-gating pattern of lib/crEvents/firestore.ts: the native
// modules are absent on web and in Expo Go, so every entry point funnels
// through availability checks and lazy require()s. When unavailable the
// helpers are silent no-ops (logged to the in-app App Log) and never throw.
//
// Both SDKs queue events on-device and deliver when online, so callers can
// fire-and-forget without connectivity checks.

import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';
import { appLog } from './appLog';

// Set to the real Meta App ID in app.json (react-native-fbsdk-next plugin
// config). While it is still the placeholder we skip FB SDK initialisation so
// a build without campaign credentials never talks to Meta.
const FB_PLACEHOLDER_APP_ID = '0000000000000000';

let _nativeOk: boolean | null = null;

/** True only when native ad-SDK modules can actually be used. */
export function isAdTrackingAvailable(): boolean {
  if (_nativeOk !== null) return _nativeOk;
  let ok = true;
  if (Platform.OS === 'web') {
    ok = false;
  } else if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) {
    ok = false; // Expo Go
  } else {
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      require('@react-native-firebase/analytics');
    } catch {
      ok = false;
    }
  }
  _nativeOk = ok;
  return ok;
}

// ---- Facebook SDK ------------------------------------------------------------

function getFbConfiguredAppId(): string | null {
  try {
    const plugins = (Constants.expoConfig?.plugins ?? []) as unknown[];
    for (const p of plugins) {
      if (Array.isArray(p) && p[0] === 'react-native-fbsdk-next') {
        const opts = p[1] as { appID?: string } | undefined;
        return opts?.appID ?? null;
      }
    }
  } catch {}
  return null;
}

/** True when a real (non-placeholder) Meta App ID is configured. */
export function isFacebookConfigured(): boolean {
  const id = getFbConfiguredAppId();
  return !!id && id !== FB_PLACEHOLDER_APP_ID;
}

let _fbInitPromise: Promise<boolean> | null = null;

/**
 * One-time Facebook SDK initialisation in Limited Data Use mode with
 * advertiser-identifier collection permanently OFF. There is no code path
 * that enables IDFA/AAID collection: the LDU data-processing flag is set
 * before init, and both AdvertiserTrackingEnabled and
 * AdvertiserIDCollectionEnabled are forced false unconditionally.
 * Idempotent, never throws.
 */
export async function initAdTracking(): Promise<boolean> {
  if (!isAdTrackingAvailable()) return false;
  if (_fbInitPromise) return _fbInitPromise;
  _fbInitPromise = (async () => {
    if (!isFacebookConfigured()) {
      appLog('AD_TRACK', 'FB SDK skipped (placeholder app id)');
      return false;
    }
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { Settings } = require('react-native-fbsdk-next');
      // Limited Data Use, geolocation-agnostic form: every App Event this
      // install ever sends is processed by Meta under the LDU restrictions.
      Settings.setDataProcessingOptions(['LDU']);
      if (Platform.OS === 'ios') {
        try {
          await Settings.setAdvertiserTrackingEnabled(false);
        } catch {}
      }
      Settings.setAdvertiserIDCollectionEnabled(false);
      Settings.initializeSDK();
      appLog('AD_TRACK', 'FB SDK initialised (LDU, no advertiser IDs)');
      return true;
    } catch (e) {
      appLog('AD_TRACK', `FB SDK init error: ${String(e).slice(0, 160)}`);
      return false;
    }
  })();
  return _fbInitPromise;
}

// ---- SKAdNetwork conversion values (iOS) ---------------------------------------
//
// SKAdNetwork postbacks are Apple's aggregated attribution channel: the ad
// network learns "an install from campaign X reached conversion value N"
// with no device identifier attached. The fine value encodes the deepest
// milestone this install has reached in the engagement funnel below; the
// coarse value buckets the same information for low-volume campaigns.
//
// Schema (fine value = funnel depth, monotonically non-decreasing):
//
// | Fine | Milestone id           | Coarse  |
// | ---- | ---------------------- | ------- |
// | 1    | begin_play             | low     |
// | 2    | ftm_level_1_complete   | low     |
// | 3    | play_10_min            | low     |
// | 4    | play_sessions_3        | medium  |
// | 5    | play_1_hour            | medium  |
// | 6    | habit_4_days_week      | medium  |
// | 7    | play_3_hours           | high    |
// | 8    | play_10_hours          | high    |
// | 9    | ftm_level_25           | high    |
//
// The last-sent fine value persists in AsyncStorage so we only ever call
// updatePostbackConversionValue with a HIGHER value (SKAdNetwork ignores
// decreases; skipping them avoids pointless native calls after restarts).

const SKAN_VALUE_KEY = '@cr_skan_value_v1';

export const SKAN_FINE_VALUES: Record<string, number> = {
  begin_play: 1,
  ftm_level_1_complete: 2,
  play_10_min: 3,
  play_sessions_3: 4,
  play_1_hour: 5,
  habit_4_days_week: 6,
  play_3_hours: 7,
  play_10_hours: 8,
  ftm_level_25: 9,
};

function skanCoarseFor(fine: number): 'low' | 'medium' | 'high' {
  if (fine >= 7) return 'high';
  if (fine >= 4) return 'medium';
  return 'low';
}

// Serialise SKAN updates so two milestones firing in the same tick can't
// interleave their read-compare-write of the persisted high-water mark.
let _skanQueue: Promise<unknown> = Promise.resolve();

function updateSkanConversionValue(eventName: string): Promise<void> {
  const run = _skanQueue.then(async () => {
    if (Platform.OS !== 'ios') return;
    const fine = SKAN_FINE_VALUES[eventName];
    if (fine === undefined) return; // not a milestone event
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const Skan = require('../modules/skan') as typeof import('../modules/skan');
      if (!Skan.isAvailable) return; // Expo Go / module missing
      let last = 0;
      try {
        const raw = await AsyncStorage.getItem(SKAN_VALUE_KEY);
        last = raw ? Number(raw) || 0 : 0;
      } catch {}
      if (fine <= last) return; // SKAN values only ever increase
      const ok = await Skan.updateConversionValue(fine, skanCoarseFor(fine), false);
      if (ok) {
        try {
          await AsyncStorage.setItem(SKAN_VALUE_KEY, String(fine));
        } catch {}
        appLog('AD_TRACK', `SKAN OK value=${fine} (${eventName})`);
      }
    } catch (e) {
      appLog('AD_TRACK', `SKAN ERR ${eventName}: ${String(e).slice(0, 120)}`);
    }
  });
  _skanQueue = run;
  return run;
}

// ---- Event logging -----------------------------------------------------------

/**
 * Log one conversion event to BOTH platforms, and (on iOS, for milestone
 * events) advance the SKAdNetwork postback conversion value. Fire-and-forget:
 * each SDK queues on-device and uploads when online. Never throws.
 */
export async function logConversionEvent(
  name: string,
  params?: Record<string, string | number>,
): Promise<void> {
  if (!isAdTrackingAvailable()) {
    appLog('AD_TRACK', `SKIP ${name} (native SDKs unavailable)`);
    return;
  }
  // Firebase Analytics → imported as modeled conversions in Google Ads.
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { getAnalytics, logEvent } = require('@react-native-firebase/analytics');
    await logEvent(getAnalytics(), name, params ?? {});
    appLog('AD_TRACK', `GA OK ${name}`);
  } catch (e) {
    appLog('AD_TRACK', `GA ERR ${name}: ${String(e).slice(0, 120)}`);
  }
  // Facebook App Events (LDU, identifier-free) → Meta campaign optimisation.
  if (isFacebookConfigured()) {
    try {
      await initAdTracking();
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { AppEventsLogger } = require('react-native-fbsdk-next');
      AppEventsLogger.logEvent(name, params ?? {});
      appLog('AD_TRACK', `FB OK ${name}`);
    } catch (e) {
      appLog('AD_TRACK', `FB ERR ${name}: ${String(e).slice(0, 120)}`);
    }
  }
  // iOS SKAdNetwork conversion value (identifier-free attribution channel).
  void updateSkanConversionValue(name);
}
