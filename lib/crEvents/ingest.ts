// The ingestion component: validate → backfill cr_user_id → dedup → apply.
// Never throws into the WebView message handler; every rejection or per-field
// skip is logged to the in-app App Log (lib/appLog.ts).
//
// v2 routing:
// - user_sessions_data → a stamped, append-only event document queued in the
//   capped on-device outbox (outbox.ts); delivered to Firestore and deleted
//   locally on server ack.
// - summary_data (from sub-apps) → add/replace ops applied to the local
//   device-authoritative aggregate for (child, app, language); the aggregate
//   reaches Firestore on the next summary flush (emit.ts) as a full-replace
//   document. Payload-id dedup guards the local apply against replays.
// - user_profiles is retired; validate.ts rejects it.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert, Platform } from 'react-native';
import { appLog } from '../appLog';
import { getOrCreateCrUserId } from '../userId';
import { getEventAudienceId, applyAppSummary } from './deviceState';
import { isReportingAvailable } from './firestore';
import { appendToOutbox } from './outbox';
import { buildAttribution, buildMetadata, getStampContext } from './stamps';
import { CrEventPayload, IngestResult, RecentIngest } from './types';
import { validateEnvelope } from './validate';

const PROCESSED_IDS_KEY = '@cr_processed_payload_ids_v1';
const PROCESSED_CAP = 500;
const RECENT_CAP = 20;

// ---- Data Sync Debug toggle ------------------------------------------------
let debugMode = false;
export function setDataSyncDebugMode(enabled: boolean): void {
  debugMode = enabled;
}
export function isDataSyncDebugMode(): boolean {
  return debugMode;
}

// ---- last-20 in-memory ring (Settings → Developer) -------------------------
const recent: RecentIngest[] = [];
export function getRecentIngests(): RecentIngest[] {
  return recent.slice();
}
function pushRecent(r: RecentIngest): void {
  recent.unshift(r);
  if (recent.length > RECENT_CAP) recent.length = RECENT_CAP;
}

// ---- summary_data dedup ring (persisted) -----------------------------------
// Pure helper, exported for tests: append id, dropping the oldest beyond cap.
export function pushProcessedId(ids: string[], id: string, cap = PROCESSED_CAP): string[] {
  if (ids.includes(id)) return ids;
  const next = [...ids, id];
  return next.length > cap ? next.slice(next.length - cap) : next;
}

async function loadProcessedIds(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(PROCESSED_IDS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
}

export async function hasProcessedId(id: string): Promise<boolean> {
  return (await loadProcessedIds()).includes(id);
}

export async function markProcessedId(id: string): Promise<void> {
  try {
    const ids = await loadProcessedIds();
    await AsyncStorage.setItem(PROCESSED_IDS_KEY, JSON.stringify(pushProcessedId(ids, id)));
  } catch {}
}

// ---- helpers for logging rejected raw payloads -----------------------------
function safeJson(v: unknown): string {
  try {
    return JSON.stringify(v);
  } catch {
    return '[unserializable]';
  }
}
function strField(raw: unknown, key: string): string {
  if (raw && typeof raw === 'object' && key in (raw as any)) {
    return String((raw as any)[key]);
  }
  return '(none)';
}
function pidPrefix(raw: unknown): string {
  const v = strField(raw, 'payload_id');
  return v === '(none)' ? v : v.slice(0, 8);
}

function maybeAlertFailure(title: string, message: string): void {
  if (!debugMode) return;
  if (Platform.OS === 'web') return; // Alert is noisy/blocking on web; debug log suffices
  try {
    Alert.alert(title, message);
  } catch {}
}

export async function ingestCrEvent(raw: unknown): Promise<IngestResult> {
  try {
    const result = validateEnvelope(raw);

    if (!result.valid || !result.payload) {
      const reason = result.reason ?? 'invalid payload';
      appLog('CR_EVENT', `REJECT ${reason}`);
      if (debugMode) {
        appLog('CR_EVENT', `rejected payload: ${safeJson(raw)}`);
        maybeAlertFailure('Data Sync: payload rejected', reason);
      }
      pushRecent({
        collection: strField(raw, 'collection'),
        subAppId: strField(raw, 'sub_app_id'),
        time: Date.now(),
        status: 'rejected',
        payloadIdPrefix: pidPrefix(raw),
      });
      return { status: 'rejected', reason };
    }

    const payload = result.payload;
    for (const s of result.skippedFields) {
      appLog('CR_EVENT', `skip field "${s.field}": ${s.reason}`);
    }
    for (const w of result.warnings) {
      appLog('CR_EVENT', `warn: ${w}`);
    }

    // Backfill cr_user_id — the container is authoritative for user identity.
    // If the device id cannot be read or saved, getOrCreateCrUserId throws and
    // the payload is rejected below rather than queued with no device id
    // (issue 32); container emitters retry on a later flush.
    const crUserId = payload.cr_user_id || (await getOrCreateCrUserId());
    const filled: CrEventPayload = { ...payload, cr_user_id: crUserId };
    const pidShort = filled.payload_id.slice(0, 8);

    if (debugMode) {
      appLog('CR_EVENT', `payload: ${safeJson({ type: 'cr_event', payload: filled })}`);
    }

    // Deduplicate summary_data on payload_id (a replayed summary would
    // double-apply its `add` ops to the local aggregate; sessions are naturally
    // idempotent via doc id = payload_id).
    if (filled.collection === 'summary_data' && (await hasProcessedId(filled.payload_id))) {
      appLog('CR_EVENT', `DUPLICATE ${filled.sub_app_id} ${pidShort}`);
      pushRecent({
        collection: filled.collection,
        subAppId: filled.sub_app_id,
        time: Date.now(),
        status: 'duplicate',
        payloadIdPrefix: pidShort,
      });
      return { status: 'duplicate', payloadId: filled.payload_id };
    }

    if (filled.collection === 'user_sessions_data') {
      // Persistence gate: validate/log in every environment, but only queue for
      // delivery where the native Firestore module exists (not web, not Expo Go)
      // and the telemetry project is configured. Summary payloads are NOT gated
      // here — they apply to local device state regardless, and the state syncs
      // once a reporting-capable build flushes it.
      if (!isReportingAvailable()) {
        appLog(
          'CR_EVENT',
          `SKIP-WRITE ${filled.collection}/${filled.sub_app_id} ${pidShort} (reporting unavailable)`,
        );
        pushRecent({
          collection: filled.collection,
          subAppId: filled.sub_app_id,
          time: Date.now(),
          status: 'skipped',
          payloadIdPrefix: pidShort,
        });
        return {
          status: 'skipped',
          payloadId: filled.payload_id,
          collection: filled.collection,
          subAppId: filled.sub_app_id,
        };
      }

      // A container event that is ABOUT a specific child (child_daily_usage)
      // names that child itself; everything else belongs to whoever is playing.
      const aboutChild =
        filled.sub_app_id === 'cr-parent-container' && typeof filled.data.child_id === 'string'
          ? (filled.data.child_id as string)
          : null;
      const childId = aboutChild ?? (await getEventAudienceId());
      await appendToOutbox({
        payload_id: filled.payload_id,
        sub_app_id: filled.sub_app_id,
        doc: {
          cr_user_id: filled.cr_user_id,
          child_id: childId,
          app_id: filled.sub_app_id, // stored as app_id for BigQuery continuity
          collection: 'user_sessions_data',
          schema_version: 2,
          data: filled.data,
          timestamp: filled.timestamp, // device clock, from the emitter
          metadata: buildMetadata({ child_id: childId }),
          attribution: buildAttribution(),
        },
      });
    } else {
      // summary_data from a sub-app: apply ops to the local aggregate for
      // (child, app, language). Language comes from the payload's data.lang
      // when present, else the active content language, else '' (one unkeyed
      // bucket per app, merged forward once a language is known is NOT
      // attempted — '' is its own partition, matching CRcontainer's
      // absent-language fallback semantics).
      const childId = await getEventAudienceId();
      const lang =
        typeof filled.data.lang === 'string' && filled.data.lang
          ? filled.data.lang
          : getStampContext().language ?? '';
      try {
        await applyAppSummary(childId, filled.sub_app_id, lang, filled.data, filled.options);
      } catch (e) {
        appLog('CR_EVENT', `FAIL summary/${filled.sub_app_id} ${pidShort} (apply failed: ${String(e).slice(0, 80)})`);
        maybeAlertFailure('Data Sync: summary apply failed', `${filled.sub_app_id} ${pidShort}`);
        pushRecent({
          collection: filled.collection,
          subAppId: filled.sub_app_id,
          time: Date.now(),
          status: 'failed',
          payloadIdPrefix: pidShort,
        });
        return {
          status: 'failed',
          payloadId: filled.payload_id,
          collection: filled.collection,
          subAppId: filled.sub_app_id,
        };
      }
      // Only record the payload as processed once the local state write has
      // durably succeeded. Marking before it would permanently drop the payload
      // on replay if the apply later failed — losing the aggregate it carried.
      await markProcessedId(filled.payload_id);
      // The updated aggregate reaches Firestore on the next summary flush;
      // request one soon (fire-and-forget, coalesced inside emit).
      requestSummaryFlushSoon();
    }

    appLog('CR_EVENT', `OK ${filled.collection}/${filled.sub_app_id} ${pidShort}`);
    pushRecent({
      collection: filled.collection,
      subAppId: filled.sub_app_id,
      time: Date.now(),
      status: 'accepted',
      payloadIdPrefix: pidShort,
    });
    return {
      status: 'accepted',
      payloadId: filled.payload_id,
      collection: filled.collection,
      subAppId: filled.sub_app_id,
    };
  } catch (e) {
    try {
      appLog('CR_EVENT', `ingest exception: ${String(e)}`);
      maybeAlertFailure('Data Sync: ingest error', String(e));
    } catch {}
    return { status: 'rejected', reason: 'exception' };
  }
}

// ---- summary-flush request hook ---------------------------------------------
// emit.ts registers its coalesced flusher here; kept as a registration hook
// (instead of a direct import) to avoid an ingest ⇄ emit require cycle.
let _flushRequester: (() => void) | null = null;
export function registerSummaryFlushRequester(fn: () => void): void {
  _flushRequester = fn;
}
function requestSummaryFlushSoon(): void {
  try {
    _flushRequester?.();
  } catch {}
}
