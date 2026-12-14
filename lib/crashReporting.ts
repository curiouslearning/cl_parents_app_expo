// Platform-guarded wrapper around @react-native-firebase/crashlytics.
//
// Crashlytics' native module is absent on web and in Expo Go, so every entry
// point funnels through isCrashReportingAvailable() — when unavailable all
// helpers are silent no-ops that never throw. Mirrors the probe pattern used
// by lib/crEvents/firestore.ts for the native Firestore module.

import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';

let _available: boolean | null = null;

/** True only when the native Crashlytics module can actually be used. */
export function isCrashReportingAvailable(): boolean {
  if (_available !== null) return _available;
  let ok = true;
  if (Platform.OS === 'web') {
    ok = false;
  } else if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) {
    // Expo Go reports StoreClient; dev-client / standalone report Bare/Standalone.
    ok = false;
  } else {
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      require('@react-native-firebase/crashlytics');
    } catch {
      ok = false;
    }
  }
  _available = ok;
  return ok;
}

// Adapter over the modular Crashlytics API (React Native Firebase v26+ has no
// namespaced `crashlytics()`), exposing the instance-style calls used below.
interface CrashlyticsHandle {
  log(message: string): void;
  recordError(error: Error, jsErrorName?: string): void;
  setUserId(userId: string): Promise<unknown>;
  crash(): void;
}

let _crashlytics: CrashlyticsHandle | null = null;

function getCrashlytics(): CrashlyticsHandle | null {
  if (!isCrashReportingAvailable()) return null;
  try {
    if (!_crashlytics) {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const m = require('@react-native-firebase/crashlytics');
      const instance = m.getCrashlytics();
      _crashlytics = {
        log: (message) => m.log(instance, message),
        recordError: (error, jsErrorName) => m.recordError(instance, error, jsErrorName),
        setUserId: (userId) => m.setUserId(instance, userId),
        crash: () => m.crash(instance),
      };
    }
    return _crashlytics;
  } catch {
    return null;
  }
}

/**
 * Record a caught (non-fatal) JS error. `jsErrorName` groups the report in the
 * Crashlytics console (e.g. 'ErrorBoundary'); `context` (e.g. a component
 * stack) is attached as a log line right before the record so it shows up in
 * the report's breadcrumbs.
 */
export function crashRecordError(error: unknown, jsErrorName?: string, context?: string): void {
  const c = getCrashlytics();
  if (!c) return;
  try {
    if (context) c.log(String(context).slice(0, 4000));
    const err = error instanceof Error ? error : new Error(String(error));
    c.recordError(err, jsErrorName);
  } catch {}
}

// Crashlytics keeps only the most recent ~64KB of log lines per session, so we
// trim each forwarded line and drop the rest — breadcrumbs are context, not a
// full log upload.
const MAX_LOG_LINE = 300;

/** Attach a breadcrumb log line to the current Crashlytics session. */
export function crashLog(line: string): void {
  const c = getCrashlytics();
  if (!c) return;
  try {
    c.log(line.length > MAX_LOG_LINE ? line.slice(0, MAX_LOG_LINE) + '…' : line);
  } catch {}
}

/** Tag crash reports with the install's cr_user_id so they match its reporting records. */
export function crashSetUserId(crUserId: string): void {
  const c = getCrashlytics();
  if (!c) return;
  try {
    c.setUserId(crUserId).catch(() => {});
  } catch {}
}

/** Force a native test crash (Developer settings only; kills the app). */
export function crashTestCrash(): void {
  const c = getCrashlytics();
  if (!c) return;
  try {
    c.crash();
  } catch {}
}

// ---- Global fatal JS error capture -----------------------------------------
// React Native routes uncaught JS errors through ErrorUtils. We chain onto the
// default handler (which shows the redbox in dev / crashes in release) after
// recording the error so fatal JS errors reach the Crashlytics console even
// when the underlying native crash handler doesn't fire.
let _globalHandlerInstalled = false;

export function installGlobalJsErrorHandler(): void {
  if (_globalHandlerInstalled) return;
  _globalHandlerInstalled = true;
  if (!isCrashReportingAvailable()) return;
  try {
    const errorUtils = (global as any)?.ErrorUtils;
    if (!errorUtils?.setGlobalHandler) return;
    const previous = errorUtils.getGlobalHandler?.();
    errorUtils.setGlobalHandler((error: any, isFatal?: boolean) => {
      try {
        crashRecordError(error, isFatal ? 'FatalJsError' : 'UncaughtJsError');
      } catch {}
      if (typeof previous === 'function') previous(error, isFatal);
    });
  } catch {}
}
