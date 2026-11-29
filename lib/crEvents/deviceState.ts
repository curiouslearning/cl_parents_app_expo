// Device-authoritative summary state. The v2 model has NO server-side merges:
// the device holds the canonical value of everything in summary_data and
// flushes idempotent full-replace documents (emit.ts). This module owns the
// pieces of that state that are not already tracked elsewhere in the app:
//
// - child_id      : random per profile, like cr_user_id ('default' profile is
//                   generated on first use so future multi-child profiles slot
//                   in with no migration — the existing child simply becomes
//                   profile #1).
// - app aggregates: sub-app summary_data payloads (add/replace ops) applied
//                   locally per (child, app, language).
// - read-aloud    : play counts per context (onboarding narration clips,
//                   notification-card TTS).
// - daily usage   : high-water date for the daily_usage session events, so
//                   each closed day is emitted exactly once.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { CrOp } from './types';
import { isFiniteNumber } from './validate';

const CHILD_ID_KEY = '@cr_child_id_v1';
const APP_AGG_KEY = '@cr_app_summary_state_v1';
const READ_ALOUD_KEY = '@cr_read_aloud_counts_v1';
const DAILY_HWM_KEY = '@cr_daily_usage_emitted_v1';

// UUID v4 using Math.random — crypto.getRandomValues is unreliable on RN.
// (Same generator as emit.genUuid; duplicated here to keep this module
// dependency-light for tests.)
function uuid(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

// ---- child id ----------------------------------------------------------------

let _childId: string | null = null;

/**
 * The active child profile's id — random per profile and persisted, never
 * regenerated. Today there is exactly one implicit child; when multi-profile
 * ships, profile switching sets the active id and per-child records key off it.
 */
export async function getOrCreateChildId(): Promise<string> {
  if (_childId) return _childId;
  try {
    const stored = await AsyncStorage.getItem(CHILD_ID_KEY);
    if (stored) {
      _childId = stored;
      return stored;
    }
    const id = uuid();
    await AsyncStorage.setItem(CHILD_ID_KEY, id);
    _childId = id;
    return id;
  } catch {
    // Storage unavailable: session-only id (won't persist).
    _childId = _childId ?? uuid();
    return _childId;
  }
}

/**
 * Switch the active child profile (lib/childProfiles.ts, DEVSPEC §7A). Every
 * session event and sub-app summary ingested afterwards is stamped with it.
 */
export async function setActiveChildId(id: string): Promise<void> {
  _childId = id;
  try {
    await AsyncStorage.setItem(CHILD_ID_KEY, id);
  } catch {}
}

// ---- parent sessions -----------------------------------------------------------

/** Pseudo child id for a parent's own play (parent-targeted apps, PRD R-22). */
export const PARENT_AUDIENCE_ID = 'parent';

let _parentSession = false;

/**
 * Mark that the game WebView now open was launched for the PARENT (a
 * parent-targeted app opened from Parent home). While set, events and
 * summaries it reports are attributed to the parent, never to a child.
 */
export function setParentSessionActive(active: boolean): void {
  _parentSession = active;
}

/** Who the currently running game reports for: the active child, or the parent. */
export async function getEventAudienceId(): Promise<string> {
  return _parentSession ? PARENT_AUDIENCE_ID : getOrCreateChildId();
}

// ---- sub-app aggregates -------------------------------------------------------

// Keyed `${childId}|${appId}|${lang}` → the accumulated `data` map for that
// app_summary document. `lang` may be '' when a sub-app payload carries no
// language and none is known.
export type AppAggregates = Record<string, Record<string, unknown>>;

export function appAggKey(childId: string, appId: string, lang: string): string {
  return `${childId}|${appId}|${lang}`;
}

export async function getAppAggregates(): Promise<AppAggregates> {
  try {
    const raw = await AsyncStorage.getItem(APP_AGG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return {};
}

// Pure merge, exported for tests: apply incoming fields per op onto existing.
// Unknown existing fields are preserved (forward compatibility).
export function applySummaryOps(
  existing: Record<string, unknown>,
  incoming: Record<string, unknown>,
  options: Record<string, CrOp> | undefined,
): Record<string, unknown> {
  const result: Record<string, unknown> = { ...existing };
  for (const [key, value] of Object.entries(incoming)) {
    const op: CrOp = options?.[key] ?? 'replace';
    if (op === 'add') {
      if (!isFiniteNumber(value)) continue; // defensive; validate already strips these
      const cur = result[key];
      result[key] = (isFiniteNumber(cur) ? cur : 0) + value;
    } else {
      result[key] = value;
    }
  }
  return result;
}

/**
 * Apply one sub-app summary payload to the local aggregate for
 * (child, app, language). Resolves once the state is durably stored — the
 * caller (ingest.ts) marks the payload_id as processed only after this
 * succeeds, so a storage failure is retried on replay rather than lost.
 */
export async function applyAppSummary(
  childId: string,
  appId: string,
  lang: string,
  incoming: Record<string, unknown>,
  options: Record<string, CrOp> | undefined,
): Promise<void> {
  const all = await getAppAggregates();
  const key = appAggKey(childId, appId, lang);
  all[key] = applySummaryOps(all[key] ?? {}, incoming, options);
  await AsyncStorage.setItem(APP_AGG_KEY, JSON.stringify(all));
}

// ---- read-aloud counters ------------------------------------------------------

export type ReadAloudContext = 'onboarding' | 'notification';

export interface ReadAloudCounts {
  onboarding_plays: number;
  notification_plays: number;
}

export async function getReadAloudCounts(): Promise<ReadAloudCounts> {
  try {
    const raw = await AsyncStorage.getItem(READ_ALOUD_KEY);
    if (raw) return { onboarding_plays: 0, notification_plays: 0, ...JSON.parse(raw) };
  } catch {}
  return { onboarding_plays: 0, notification_plays: 0 };
}

/** Count one read-aloud play. Fire-and-forget safe; never throws. */
export async function recordReadAloudPlay(context: ReadAloudContext): Promise<void> {
  try {
    const counts = await getReadAloudCounts();
    if (context === 'onboarding') counts.onboarding_plays += 1;
    else counts.notification_plays += 1;
    await AsyncStorage.setItem(READ_ALOUD_KEY, JSON.stringify(counts));
  } catch {}
}

// ---- daily usage high-water mark ---------------------------------------------

/** Latest 'YYYY-MM-DD' already emitted as a daily_usage event, or null. */
export async function getDailyUsageHighWater(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(DAILY_HWM_KEY);
  } catch {
    return null;
  }
}

export async function setDailyUsageHighWater(date: string): Promise<void> {
  try {
    await AsyncStorage.setItem(DAILY_HWM_KEY, date);
  } catch {}
}
