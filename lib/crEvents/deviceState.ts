// Device-authoritative summary state. The v2 model has NO server-side merges:
// the device holds the canonical value of everything in summary_data and
// flushes idempotent full-replace documents (emit.ts). This module owns the
// pieces of that state that are not already tracked elsewhere in the app:
//
// - child_id      : the ACTIVE child profile's id (UUID v4, random like
//                   cr_user_id). Created on first use and rewritten by
//                   setActiveChildId when the active child changes.
// - app aggregates: sub-app summary_data payloads (add/replace ops) applied
//                   locally per (child, app, language).
// - read-aloud    : legacy play counts stored by older versions; read only, so
//                   the summary flush keeps reporting them (nothing writes them).
// - daily usage   : high-water date for the daily_usage session events, so
//                   each closed day is emitted exactly once.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { CrOp } from './types';
import { isFiniteNumber } from './validate';
import { readOrCreatePersistedId } from '../persistedId';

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
let _childIdLoading: Promise<string> | null = null;

/**
 * The active child profile's id — random per profile and persisted, never
 * regenerated. Profile switching (setActiveChildId) changes the active id;
 * per-child records key off it.
 *
 * Callers that arrive together at a cold launch (child-profile load, the
 * summary flush, ingest) share one read-or-create, so they all get the same
 * id. It never returns an id it did not save: on a storage failure it
 * retries, then throws, and the caller writes nothing (DEVSPEC §3.1, §7A.2).
 */
export function getOrCreateChildId(): Promise<string> {
  if (_childId) return Promise.resolve(_childId);
  if (!_childIdLoading) {
    const loading = readOrCreatePersistedId(CHILD_ID_KEY, uuid).then(
      (id) => {
        // setActiveChildId may have chosen a child while this was in flight;
        // that choice wins.
        if (!_childId) _childId = id;
        _childIdLoading = null;
        return _childId;
      },
      (e) => {
        // Not cached: the next caller tries storage again.
        _childIdLoading = null;
        throw e;
      },
    );
    _childIdLoading = loading;
  }
  return _childIdLoading;
}

/**
 * Switch the active child profile (lib/childProfiles.ts, DEVSPEC §7A). Every
 * session event and sub-app summary ingested afterwards is stamped with it.
 */
export async function setActiveChildId(id: string): Promise<void> {
  _childId = id;
  // A first read-or-create still in flight could save its own value after
  // ours; let it finish, then save the chosen id over it.
  const pending = _childIdLoading;
  if (pending) await pending.catch(() => undefined);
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
