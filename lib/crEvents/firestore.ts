// Thin, platform-gated wrapper around @react-native-firebase/firestore, bound
// to this build's reporting target (telemetryConfig.ts getReportingTarget):
// main builds use the DEFAULT Firebase app (project curious-reader-parent);
// study builds use the SECONDARY "telemetry" app (project crparent-cms). A
// build only ever writes to one of the two.
//
// The native Firestore module is absent on web (react-native-web) and in the
// Expo Go client. firestore.web.ts is the web counterpart (Metro picks it for
// web automatically). All Firestore access funnels through isReportingAvailable()
// so the rest of the app can call these helpers unconditionally — when reporting
// is unavailable they are silent no-ops and never throw.
//
// Build-time kill switch: EXPO_PUBLIC_FIRESTORE_SYNC=off (inlined by Expo at
// bundle time, set per profile in eas.json) disables all Firestore access and
// anonymous sign-in even in a native build; everything else runs normally and
// session events are validated and logged but never queued (sub-app summaries
// still apply locally). Kept as an operational kill switch (DEVSPEC §15.6).
//
// v2 write model — NO TRANSACTIONS. The device is the source of truth for all
// summary state, so every write is either an idempotent full-replace `set()`
// (summary docs) or an append-only `set()` keyed by payload_id (session docs).
// Both are served by Firestore's offline write queue, so data captured fully
// offline is delivered when connectivity returns — the property transactions
// could not provide (runTransaction requires a server round trip and fails
// offline).

import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { appLog } from '../appLog';
import {
  TELEMETRY_APP_NAME,
  TELEMETRY_FIREBASE_CONFIG,
  getReportingTarget,
  isTelemetryConfigured,
} from './telemetryConfig';

// Extract a concise "code: message" string from a thrown Firebase error so the
// real failure reason (e.g. firestore/permission-denied, auth/operation-not-
// allowed, firestore/unavailable) surfaces in the in-app log instead of being
// silently swallowed. Kept short so it fits the log line.
function errInfo(e: any): string {
  const code = e?.code ? String(e.code) : '';
  const msg = e?.message ? String(e.message) : String(e);
  return `${code}${code ? ': ' : ''}${msg}`.slice(0, 180);
}

/** Why reporting is off. `null` means it is available. */
export type ReportingDisabledReason =
  | 'build-flag'
  | 'unconfigured'
  | 'web'
  | 'expo-go'
  | 'native-module-missing';

/** True when the build was made with EXPO_PUBLIC_FIRESTORE_SYNC=off. */
export function isFirestoreSyncDisabledByFlag(): boolean {
  return String(process.env.EXPO_PUBLIC_FIRESTORE_SYNC ?? '').trim().toLowerCase() === 'off';
}

let _reason: ReportingDisabledReason | null | undefined;

/**
 * Resolve (once) whether reporting can run and, if not, why. The build flag
 * is checked first so a flagged build never touches the native module;
 * `unconfigured` (placeholder telemetryConfig.ts, study builds only) next, so
 * a study build without real config never writes anywhere.
 */
export function getReportingDisabledReason(): ReportingDisabledReason | null {
  if (_reason !== undefined) return _reason;
  let reason: ReportingDisabledReason | null = null;
  if (isFirestoreSyncDisabledByFlag()) {
    reason = 'build-flag';
  } else if (!getReportingTarget().useDefaultApp && !isTelemetryConfigured()) {
    // Only the secondary (study) app needs the JS config; the default app is
    // configured natively from google-services.json.
    reason = 'unconfigured';
  } else if (Platform.OS === 'web') {
    reason = 'web';
  } else if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) {
    // Expo Go reports StoreClient; dev-client / standalone report Bare/Standalone.
    reason = 'expo-go';
  } else {
    // Belt-and-braces: the require itself can fail if the native module is
    // missing for any other reason.
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      require('@react-native-firebase/firestore');
    } catch {
      reason = 'native-module-missing';
    }
  }
  _reason = reason;
  return reason;
}

/** True only when the flag allows it, the study config is real (study builds
 * only), and the native Firestore module can actually be used. */
export function isReportingAvailable(): boolean {
  return getReportingDisabledReason() === null;
}

/** Test-only: forget the cached availability decision. */
export function __resetReportingAvailabilityForTests(): void {
  _reason = undefined;
}

// Once-per-launch warning guard (consumed by AppContext to alert the user that
// reporting is disabled in Expo Go / web).
let _warned = false;
export function shouldWarnReportingDisabled(): boolean {
  if (_warned) return false;
  _warned = true;
  return true;
}

let _db: any = null;
let _initializationPromise: Promise<any | null> | null = null;

/** The Firebase app this build reports through (see getReportingTarget). */
async function getReportingApp(): Promise<any> {
  // Modular API (React Native Firebase v26+ has no namespaced `firebase.app()`).
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { getApp, initializeApp } = require('@react-native-firebase/app');
  if (getReportingTarget().useDefaultApp) return getApp();
  try {
    return getApp(TELEMETRY_APP_NAME);
  } catch {
    return initializeApp(TELEMETRY_FIREBASE_CONFIG, TELEMETRY_APP_NAME);
  }
}

/**
 * Resolve (initialising on first use) this build's reporting Firebase app
 * and its Firestore instance. Firestore rejects settings changes after its
 * first operation, so callers must not receive the instance until cache
 * configuration has completed. Keeping this promise shared also prevents
 * concurrent first writes from racing to configure it.
 */
async function getDb(): Promise<any | null> {
  if (!isReportingAvailable()) return null;
  if (_initializationPromise) return _initializationPromise;

  _initializationPromise = (async () => {
    try {
      if (!_db) {
        const app = await getReportingApp();
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const { getFirestore, CACHE_SIZE_UNLIMITED } = require('@react-native-firebase/firestore');
        _db = getFirestore(app);
        try {
          // Persistence is ON by default on native; lift the cache cap so the
          // offline write queue is effectively unbounded for our volumes (the
          // session outbox caps event volume at the app level). The instance's
          // own settings() is awaited (not initializeFirestore(), which does
          // not wait) so no write can reach the SDK before settings apply.
          await _db.settings({ cacheSizeBytes: CACHE_SIZE_UNLIMITED });
        } catch (e: any) {
          // The native SDK can still use its default settings if configuration
          // fails. Do not retry: a retry after startup is exactly what triggers
          // "settings can no longer be changed" on Android.
          appLog('CR_EVENT', `FIRESTORE INIT ERR ${errInfo(e)}`);
        }
      }
      return _db;
    } catch (e: any) {
      appLog('CR_EVENT', `FIRESTORE INIT ERR ${errInfo(e)}`);
      return null;
    }
  })();

  return _initializationPromise;
}

// ---- Anonymous auth --------------------------------------------------------
// Production Firestore rules require request.auth != null, so every write must
// carry an authenticated identity. We use Firebase Anonymous Authentication on
// the reporting app: a throwaway uid that the SDK persists across launches
// (fast no-op after the first sign-in). The very first sign-in needs network;
// once cached, the credential is available offline so Firestore's offline
// write queue keeps working without connectivity.
let _signInPromise: Promise<boolean> | null = null;

/**
 * Ensure an anonymous Firebase user exists on the reporting app before any
 * write reaches the server. Resolves true once an anonymous user is present,
 * false if sign-in could not be established (offline first launch, or
 * anonymous auth disabled in the Firebase console). Idempotent and never
 * throws; on failure the cached promise is cleared so the next call retries
 * (e.g. once the device regains network).
 *
 * Callers intentionally still enqueue their write when this resolves false:
 * Firestore's offline queue persists the write and attaches the auth token at
 * SEND time, so a write enqueued before sign-in completes is delivered
 * authenticated once the (retried) sign-in succeeds. Dropping the write here
 * would defeat the pipeline's offline-first guarantee. The only unrecoverable
 * case is anonymous auth being disabled server-side — a config error no client
 * logic can paper over, which the security rules will (correctly) reject.
 */
export async function ensureSignedIn(): Promise<boolean> {
  if (!isReportingAvailable()) return false;
  if (_signInPromise) return _signInPromise;
  const p = (async () => {
    try {
      // Resolving the db first guarantees the reporting app exists before we
      // ask for its auth instance.
      const db = await getDb();
      if (!db) return false;
      // Without a signed-in user every device write is delivered
      // unauthenticated → permission-denied.
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { getAuth, signInAnonymously } = require('@react-native-firebase/auth');
      // On a main build this is the default app, the same one app version
      // 1.2.0 signed in on, so an upgraded install keeps its anonymous user.
      const auth = getAuth(await getReportingApp());
      if (!auth.currentUser) {
        await signInAnonymously(auth);
      }
      return !!auth.currentUser;
    } catch (e: any) {
      // Surface the real auth error (e.g. auth/operation-not-allowed when
      // Anonymous sign-in is disabled in the Firebase console) so write
      // failures are diagnosable instead of a silent no-op.
      appLog('CR_EVENT', `AUTH ERR ${errInfo(e)}`);
      _signInPromise = null; // allow a retry on the next call
      return false;
    }
  })();
  _signInPromise = p;
  return p;
}

// Best-effort count of locally-queued (server-unacknowledged) writes. Incremented
// when a write is issued, decremented when the SDK resolves it (server ack). It is
// an approximation: offline writes stay pending until reconnect. Documented as
// best-effort in DEVSPEC / UISPEC.
let _pendingWrites = 0;
export function getPendingWritesCount(): number {
  return _pendingWrites;
}

function trackWrite(p: Promise<unknown>): void {
  _pendingWrites += 1;
  const done = () => {
    _pendingWrites = Math.max(0, _pendingWrites - 1);
  };
  p.then(done, done);
}

// When the server last confirmed receiving a record from this phone (a set()
// promise resolves only on server acknowledgement). Shown to a Lit Coach in
// the Settings QR code (DEVSPEC §7C) so a phone whose records are not getting
// through can be told apart from one that is simply not being used.
// Persisted at most once a minute: a flush acknowledges many docs at once.
export const LAST_SERVER_ACK_KEY = '@cr_last_server_ack_v1';
const ACK_PERSIST_INTERVAL_MS = 60 * 1000;
let _lastAckAt: number | null = null;
let _lastAckPersistedAt = 0;

function noteServerAck(): void {
  const now = Date.now();
  _lastAckAt = now;
  if (now - _lastAckPersistedAt < ACK_PERSIST_INTERVAL_MS) return;
  _lastAckPersistedAt = now;
  AsyncStorage.setItem(LAST_SERVER_ACK_KEY, String(now)).catch(() => {});
}

/** Epoch ms of the last server-acknowledged write, or null if there has never been one. */
export async function getLastServerAckAt(): Promise<number | null> {
  if (_lastAckAt !== null) return _lastAckAt;
  try {
    const stored = Number(await AsyncStorage.getItem(LAST_SERVER_ACK_KEY));
    return Number.isFinite(stored) && stored > 0 ? stored : null;
  } catch {
    return null;
  }
}

// Server-side retention horizon for session events: IF the Firestore TTL
// policy on the sessions collection is switched on, it deletes docs once
// `expires_at` passes (BigQuery is the archive). The policy is OFF in both
// projects (off in crparent-cms since 2026-11-17, never on in
// curious-reader-parent), so nothing is deleted today; the stamp is
// kept so the policy can be switched on later. Stamped HERE — at write time, as a real Date (→ Firestore
// timestamp) — because the outbox persists docs through JSON, which would turn
// a pre-stamped Date into a TTL-ineligible ISO string.
const SESSION_TTL_DAYS = 180;

/**
 * Append-only session write: doc ID = payload_id (natural idempotency, a
 * retried payload overwrites itself with identical content). The returned
 * promise resolves ONLY on server acknowledgement — Firestore set() promises
 * do not resolve while offline — which is exactly the signal the session
 * outbox uses to delete an event from the device ("on device until delivered,
 * then tossed"). Rejects on a definitive server error (e.g. permission-denied).
 */
export async function writeSessionDocAcked(
  payloadId: string,
  doc: Record<string, unknown>,
): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error('reporting unavailable');
  // Attempt anonymous sign-in first, then enqueue the write. Firestore
  // attaches the auth token at send time, so a queued write is delivered
  // authenticated once sign-in succeeds (see ensureSignedIn).
  await ensureSignedIn();
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { doc: docRef, setDoc } = require('@react-native-firebase/firestore');
  const p: Promise<void> = setDoc(
    docRef(db, getReportingTarget().sessionsCollection, payloadId),
    {
      ...doc,
      expires_at: new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000),
      // Server receive time (DEVSPEC §15.3). Stamped here, not in the outbox,
      // for the same JSON-persistence reason as expires_at: the sentinel must
      // reach the SDK as the live FieldValue object.
      synced_at: serverTimestamp(),
    },
  );
  trackWrite(p);
  p.then(noteServerAck, () => {});
  return p;
}

/**
 * Fire-and-forget full-replace write of one summary document. The device is
 * authoritative for summary state, so a plain set() (no merge, no pre-read,
 * no transaction) is idempotent and safe to repeat; Firestore's offline queue
 * delivers it whenever connectivity returns. Never awaited by callers — an
 * offline set() promise does not resolve until reconnect.
 */
export function writeSummaryDoc(docId: string, doc: Record<string, unknown>): void {
  trackWrite(
    (async () => {
      const db = await getDb();
      if (!db) return;
      await ensureSignedIn();
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { doc: docRef, setDoc } = require('@react-native-firebase/firestore');
      await setDoc(docRef(db, getReportingTarget().summaryCollection, docId), doc);
      noteServerAck();
    })(),
  );
}

/**
 * FieldValue.serverTimestamp() sentinel for the reporting Firestore, or null
 * when the native module is unavailable. Stamped as `synced_at` on every
 * document so the warehouse has a time axis independent of device clocks.
 */
export function serverTimestamp(): unknown | null {
  if (!isReportingAvailable()) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require('@react-native-firebase/firestore').serverTimestamp();
  } catch {
    return null;
  }
}
