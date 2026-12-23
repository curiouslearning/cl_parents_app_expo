// The container's own summary flush — the device-authoritative side of the v2
// model. Each flush assembles the full summary_data document set and writes
// idempotent full-replace docs (no transactions, no pre-reads — offline-safe):
//
// - ONE `install` record per install (doc id = cr_user_id): who the install
//   is, how it was acquired and onboarded, parent usage, read-aloud counters,
//   dropped-event counters.
// - ONE `child` record per child profile (doc id = cr_user_id__child_id):
//   languages, avatar, child usage totals. Written for every live child on each
//   flush, and once more for a removed child (with removed_at).
// - ONE `app_summary` record per (child, app, language) (doc id =
//   cr_user_id__child_id__app_id__lang): container-measured usage plus the
//   sub-app-reported aggregates applied by ingest.ts. Primary AND secondary
//   language each get their own record.
//
// Daily usage history is NOT kept in summary (it would grow without bound):
// each closed calendar day is emitted exactly once as a `daily_usage` session
// event through the normal outbox path.

import { appLog } from '../appLog';
import { getFtmProgress, ftmLevelsCompleted } from '../ftmProgress';
import type { InstallReferrerRecord } from '../installReferrer';
import { getOrCreateCrUserId } from '../userId';
import {
  getAppAggregates,
  getDailyUsageHighWater,
  getOrCreateChildId,
  PARENT_AUDIENCE_ID,
  getReadAloudCounts,
  setDailyUsageHighWater,
} from './deviceState';
import { serverTimestamp, writeSummaryDoc } from './firestore';
import { ingestCrEvent, registerSummaryFlushRequester } from './ingest';
import { getDroppedEvents, scheduleDrain } from './outbox';
import { buildAttribution, buildMetadata, updateStampContext } from './stamps';
import { CrEventPayload } from './types';

// Human-readable container identity (never a numeric app id).
const CONTAINER_APP_ID = 'cr-parent-container';

// UUID v4 using Math.random — crypto.getRandomValues is unreliable on RN.
export function genUuid(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

// YYYY-MM-DD in local time — same format the in-app weekly chart already uses.
export function formatLocalDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// Retained for backward compatibility with existing unit tests. Derives the
// rolling window of today + previous 6 days present in the source map.
export function lastSevenDays(
  map: Record<string, number>,
  now: Date = new Date(),
): Record<string, number> {
  const out: Record<string, number> = {};
  for (let i = 0; i < 7; i += 1) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    const key = formatLocalDateKey(d);
    if (typeof map[key] === 'number') out[key] = map[key];
  }
  return out;
}

// ---- profile payload shapes ------------------------------------------------

export interface AppUsageTotal {
  app_name: string; // human-readable slug (engine, optionally with book), never a number
  language: string; // langCode, e.g. 'english', 'zulu'
  /** A book (a manifest tile with a book slug), not a game. */
  isBook?: boolean;
  seconds: number;
  sessions: number;
}

export interface UsageByDateEntry {
  date: string; // YYYY-MM-DD (local)
  seconds: number;
  sessions: number;
}

// Everything the container knows at flush time. Assembled in AppContext (the
// only caller) and passed in so this module stays free of React state.
export interface ProfileFlushContext {
  primaryLang: string | null; // langCode
  secondaryLang: string | null; // langCode
  tertiaryLang: string | null; // langCode
  countryCurrent: string | null; // read fresh at flush time
  dateOfInstall: string | null; // ISO-8601
  countryInstalled: string | null;
  onboardingLevel: string; // last onboarding screen, or 'all' when finished
  // Legacy onboarding answers (those screens were removed; nothing sets them):
  // null on new installs, the stored value on installs that answered earlier.
  // Intro-video max percent watched (0–100).
  onboardingVideoPct: number | null;
  // Commitment answer: 'yes'|'maybe'|'hard'.
  onboardingCommitChoice: string | null;
  // Reminders answer.
  remindersOptIn: boolean | null;
  // Split usage: child = time/entries in the child area (child home + games);
  // parent = everything else in the container. Total = parent + child.
  parentUsageSeconds: number;
  parentUsageSessions: number;
  childUsageSeconds: number;
  childUsageSessions: number;
  appUsageTotals: AppUsageTotal[];
  usageByDate: UsageByDateEntry[];
  // Install attribution: how this APK got onto the device and (when a Play
  // Store install came from an ad) which campaign drove it.
  installSource: string; // 'play' | 'sideload' | 'unknown'
  installReferrer: InstallReferrerRecord | null; // null until captured
  // The family's Lit Coach (DEVSPEC §7D.5). Ids and times only: the coach's
  // name and number never leave the phone. Absent = older callers/tests.
  litCoach?: {
    id: string | null;
    setAt: string | null;
    previousId: string | null; // the coach before the last removal
    changedAt: string | null; // when the coach last changed
  };
  // Per-child shares. Absent = child profiles have not loaded yet: the flush
  // then writes no child record and no child app_summary record
  // (DEVSPEC §15.5, issue 32).
  children?: ChildFlushEntry[];
  // The first (oldest) child profile, which owns FTM progress saved before
  // child profiles existed (DEVSPEC §3.1 `@ftm_progress_<lang>`).
  legacyFtmOwnerId?: string | null;
  // The parent's own use of parent-targeted apps (never counted for a child).
  parentAppUsageTotals?: AppUsageTotal[];
  // Per-phone habit: the rule applied to all children's play on this device.
  habit?: HabitFlush | null;
}

// Habit status as reported (PRD R-23, DEVSPEC §7B): lib/habit.ts `HabitStatus`.
export interface HabitFlush {
  inHabit: boolean;
  daysInHabit: number;
  longestHabitDays: number;
  asOf: string; // YYYY-MM-DD (local) the status was calculated for
}

function habitFields(h: HabitFlush | null | undefined): Record<string, unknown> {
  if (!h) return {};
  return {
    in_habit: h.inHabit,
    days_in_habit: h.daysInHabit,
    longest_habit_days: h.longestHabitDays,
    habit_as_of: h.asOf,
  };
}

// How many days `recent_play_dates` covers, today included. The same window
// as the visit code's activity map (COACH_QR_ACTIVITY_DAYS in lib/coachQr.ts).
export const RECENT_PLAY_DAYS = 28;

/**
 * The child record's recent play list (DEVSPEC §15.3): the phone-local dates
 * in the last RECENT_PLAY_DAYS days, today included, on which the child has
 * play time (seconds > 0, the visit code's rule), newest first.
 */
export function recentPlayFields(
  usageByDate: UsageByDateEntry[],
  now: Date = new Date(),
): { recent_play_dates: string[]; recent_play_as_of: string } {
  const played = new Set(usageByDate.filter((e) => e.seconds > 0).map((e) => e.date));
  const dates: string[] = [];
  for (let i = 0; i < RECENT_PLAY_DAYS; i += 1) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const key = formatLocalDateKey(d);
    if (played.has(key)) dates.push(key);
  }
  return { recent_play_dates: dates, recent_play_as_of: formatLocalDateKey(now) };
}

// One child profile's share of the flush (DEVSPEC §7A, §15.3). Every live
// child is flushed each time, plus a removed child exactly once so its record
// carries `removed_at`.
export interface ChildFlushEntry {
  childId: string;
  avatar: string | null;
  createdAt: string | null;
  removedAt: string | null;
  usageSeconds: number;
  usageSessions: number;
  appUsageTotals: AppUsageTotal[];
  usageByDate: UsageByDateEntry[];
  /** High-water date of this child's `child_daily_usage` events. */
  dailyEmitted: string | null;
  /** This child's habit status; omitted for a removed child (frozen record). */
  habit?: HabitFlush | null;
}

// Callbacks into lib/childProfiles (registered by AppContext) so this module
// stays free of that store.
let _onRemovedFlushed: ((childId: string) => void) | null = null;
let _onChildDailyEmitted: ((childId: string, date: string) => void) | null = null;
export function registerChildFlushHooks(hooks: {
  onRemovedFlushed: (childId: string) => void;
  onChildDailyEmitted: (childId: string, date: string) => void;
}): void {
  _onRemovedFlushed = hooks.onRemovedFlushed;
  _onChildDailyEmitted = hooks.onChildDailyEmitted;
}

let lastFlushAt = 0;
// markSummaryDue() counts up; a finished flush records the count it started
// with, so a mark made while a flush is running still asks for the next one.
let dueMarks = 0;
let flushedMarks = 0;
// Serialises the daily_usage / child_daily_usage emission across concurrent
// flushes, and remembers each child's emitted day for flushes whose context
// was built before the child store caught up.
let dailyEmitChain: Promise<void> = Promise.resolve();
const childDailyEmitted = new Map<string, string>();
export function lastContainerFlushAt(): number {
  return lastFlushAt;
}

// Read FTM's stored progress for a language, keyed by langCode, and convert it
// to a 1-based "levels completed" count (FTM's levelNumber is 0-indexed).
// Returns 0 when there is no stored progress for that language yet.
async function ftmMaxLevel(
  langCode: string | null,
  childId: string,
  legacyOwnerId: string | null,
): Promise<number> {
  if (!langCode) return 0;
  try {
    const own = ftmLevelsCompleted(await getFtmProgress(langCode, childId));
    if (own > 0 || childId !== legacyOwnerId) return own;
    // Progress saved before child profiles existed belongs to the first child.
    return ftmLevelsCompleted(await getFtmProgress(langCode));
  } catch {
    return 0;
  }
}

// Skip rewriting a doc whose content (minus updated_at/synced_at) is unchanged
// since the last write THIS LAUNCH — keeps the 15-min cadence from stacking
// identical mutations in the offline queue and from spamming the BigQuery
// changelog. In-memory on purpose: a fresh launch re-flushes everything once.
const _lastDocHash = new Map<string, string>();
function writeIfChanged(docId: string, body: Record<string, unknown>): void {
  let hash = '';
  try {
    hash = JSON.stringify(body);
  } catch {
    hash = String(Date.now()); // unserializable → always write, let Firestore complain
  }
  if (_lastDocHash.get(docId) === hash) return;
  _lastDocHash.set(docId, hash);
  writeSummaryDoc(docId, {
    ...body,
    updated_at: new Date().toISOString(),
    synced_at: serverTimestamp(),
  });
}

// Doc-id path segments must be non-empty and slash-free.
function seg(v: string): string {
  const cleaned = v.replace(/\//g, '_');
  return cleaned === '' ? 'none' : cleaned;
}

async function doFlush(ctx: ProfileFlushContext): Promise<void> {
  const marks = dueMarks;
  try {
    let crUserId = '';
    try {
      crUserId = await getOrCreateCrUserId();
    } catch {}
    if (!crUserId) return;

    const childId = await getOrCreateChildId();

    // Refresh the stamp context first so this flush's docs — and every session
    // event ingested afterwards — carry current country/attribution/child_id.
    updateStampContext({
      country: ctx.countryCurrent,
      language: ctx.primaryLang,
      childId,
      installSource: ctx.installSource,
      installReferrer: ctx.installReferrer,
    });

    const metadata = buildMetadata();
    const attribution = buildAttribution();
    const common = {
      cr_user_id: crUserId,
      collection: 'summary_data',
      schema_version: 2,
      metadata,
      attribution,
    };

    // ---- install record ----------------------------------------------------
    const readAloud = await getReadAloudCounts();
    const dropped = await getDroppedEvents();
    writeIfChanged(crUserId, {
      ...common,
      record_type: 'install',
      app_id: CONTAINER_APP_ID,
      date_of_install: ctx.dateOfInstall,
      country_installed: ctx.countryInstalled,
      country_current: ctx.countryCurrent,
      onboarding_level: ctx.onboardingLevel,
      onboarding_video_pct: ctx.onboardingVideoPct,
      onboarding_commit_choice: ctx.onboardingCommitChoice,
      reminders_opt_in: ctx.remindersOptIn,
      parent_usage_seconds: ctx.parentUsageSeconds,
      parent_usage_sessions: ctx.parentUsageSessions,
      ...habitFields(ctx.habit),
      read_aloud: readAloud,
      dropped_events: dropped,
      install_source: ctx.installSource,
      lit_coach_id: ctx.litCoach?.id ?? null,
      lit_coach_set_at: ctx.litCoach?.setAt ?? null,
      lit_coach_previous_id: ctx.litCoach?.previousId ?? null,
      lit_coach_changed_at: ctx.litCoach?.changedAt ?? null,
      install_referrer: ctx.installReferrer
        ? {
            status: ctx.installReferrer.status,
            raw: ctx.installReferrer.raw,
            network: ctx.installReferrer.network,
            utm_source: ctx.installReferrer.utm.source,
            utm_medium: ctx.installReferrer.utm.medium,
            utm_campaign: ctx.installReferrer.utm.campaign,
            utm_term: ctx.installReferrer.utm.term,
            utm_content: ctx.installReferrer.utm.content,
            meta_source: ctx.installReferrer.metaSource,
            meta_campaign: ctx.installReferrer.metaCampaign,
            meta_campaign_unavailable: ctx.installReferrer.metaCampaignUnavailable,
            captured_at: ctx.installReferrer.capturedAt,
          }
        : null,
    });

    // ---- child + app_summary records, per child -----------------------------
    const aggregates = await getAppAggregates();
    // No `children` means child profiles have not loaded yet (AppContext
    // builds the context before hydration finishes). Write no child or
    // app_summary record then: the id in hand may not be profile #1's yet,
    // and an early record would sit empty beside the real one (issue 32).
    // The next flush after load writes them.
    const children = ctx.children ?? [];
    const legacyOwnerId = ctx.legacyFtmOwnerId ?? null;

    for (const child of children) {
      const cid = child.childId;
      const childCommon = { ...common, metadata: buildMetadata({ child_id: cid }) };

      // child record
      const dates = child.usageByDate
        .filter((e) => e.seconds > 0 || e.sessions > 0)
        .map((e) => e.date)
        .sort();
      writeIfChanged(`${crUserId}__${seg(cid)}`, {
        ...childCommon,
        record_type: 'child',
        child_id: cid,
        avatar: child.avatar,
        primary_lang: ctx.primaryLang,
        secondary_lang: ctx.secondaryLang,
        tertiary_lang: ctx.tertiaryLang,
        child_usage_seconds: child.usageSeconds,
        child_usage_sessions: child.usageSessions,
        last_active_date: dates.length > 0 ? dates[dates.length - 1] : null,
        created_at: child.createdAt,
        removed_at: child.removedAt,
        ...(child.removedAt ? {} : habitFields(child.habit)),
        ...(child.removedAt ? {} : recentPlayFields(child.usageByDate)),
      });
      if (child.removedAt) {
        // A removed child's record is written this once, with removed_at; its
        // app_summary records stay as last written (§15.3).
        _onRemovedFlushed?.(cid);
        continue;
      }

      // app_summary records: one per (child, app, language). Container-measured
      // usage and the FTM level scrape land as typed top-level fields;
      // sub-app-reported aggregates (applied by ingest.ts) stay under `data`.
      type Entry = {
        appId: string;
        lang: string;
        isBook: boolean;
        usage?: { seconds: number; sessions: number };
        data?: Record<string, unknown>;
        ftmLevel?: number;
      };
      const entries = new Map<string, Entry>();
      const entryFor = (appId: string, lang: string): Entry => {
        const key = `${appId}|${lang}`;
        let e = entries.get(key);
        if (!e) {
          e = { appId, lang, isBook: false };
          entries.set(key, e);
        }
        return e;
      };
      for (const t of child.appUsageTotals) {
        const e = entryFor(t.app_name, t.language ?? '');
        if (t.isBook) e.isBook = true;
        // Several appIds can share one (app_name, language): sum them.
        e.usage = {
          seconds: (e.usage?.seconds ?? 0) + t.seconds,
          sessions: (e.usage?.sessions ?? 0) + t.sessions,
        };
      }
      for (const [key, data] of Object.entries(aggregates)) {
        const [aggChildId, appId, lang] = key.split('|');
        if (aggChildId !== cid) continue; // another profile's aggregates
        entryFor(appId ?? '', lang ?? '').data = data;
      }
      // FTM levels per language (scraped from the game's localStorage).
      for (const lang of [ctx.primaryLang, ctx.secondaryLang, ctx.tertiaryLang]) {
        if (!lang) continue;
        const level = await ftmMaxLevel(lang, cid, legacyOwnerId);
        if (level > 0) entryFor('ftm', lang).ftmLevel = level;
      }
      for (const e of entries.values()) {
        const docId = `${crUserId}__${seg(cid)}__${seg(e.appId)}__${seg(e.lang)}`;
        writeIfChanged(docId, {
          ...childCommon,
          record_type: 'app_summary',
          child_id: cid,
          app_id: e.appId,
          language: e.lang,
          is_book: e.isBook,
          usage_seconds: e.usage?.seconds ?? 0,
          usage_sessions: e.usage?.sessions ?? 0,
          ...(typeof e.ftmLevel === 'number' ? { max_level_completed: e.ftmLevel } : {}),
          data: e.data ?? {},
        });
      }
    }

    // ---- parent app_summary records -----------------------------------------
    // A parent's own play of parent-targeted apps: same record shape, keyed
    // and stamped with the pseudo child id 'parent' (audience: 'parent').
    {
      const parentCommon = { ...common, metadata: buildMetadata({ child_id: PARENT_AUDIENCE_ID }) };
      const pEntries = new Map<
        string,
        { appId: string; lang: string; seconds: number; sessions: number; data?: Record<string, unknown> }
      >();
      const pFor = (appId: string, lang: string) => {
        const key = `${appId}|${lang}`;
        let e = pEntries.get(key);
        if (!e) {
          e = { appId, lang, seconds: 0, sessions: 0 };
          pEntries.set(key, e);
        }
        return e;
      };
      for (const t of ctx.parentAppUsageTotals ?? []) {
        const e = pFor(t.app_name, t.language ?? '');
        e.seconds += t.seconds;
        e.sessions += t.sessions;
      }
      for (const [key, data] of Object.entries(aggregates)) {
        const [aggChildId, appId, lang] = key.split('|');
        if (aggChildId === PARENT_AUDIENCE_ID) pFor(appId ?? '', lang ?? '').data = data;
      }
      for (const e of pEntries.values()) {
        writeIfChanged(
          `${crUserId}__${PARENT_AUDIENCE_ID}__${seg(e.appId)}__${seg(e.lang)}`,
          {
            ...parentCommon,
            record_type: 'app_summary',
            audience: 'parent',
            child_id: PARENT_AUDIENCE_ID,
            app_id: e.appId,
            language: e.lang,
            usage_seconds: e.seconds,
            usage_sessions: e.sessions,
            data: e.data ?? {},
          },
        );
      }
    }

    // ---- daily usage events -------------------------------------------------
    // Flushes can overlap (two triggers close together each start one); run the
    // daily emission one flush at a time so a closed day is never sent twice.
    const emitDaily = async () => {
      await emitClosedDailyUsage(crUserId, ctx.usageByDate);
      if (ctx.children) {
        for (const child of ctx.children) {
          if (!child.removedAt) await emitClosedChildDailyUsage(crUserId, child);
        }
      }
    };
    const run = dailyEmitChain.then(emitDaily, emitDaily);
    dailyEmitChain = run.catch(() => {});
    await run;

    lastFlushAt = Date.now();
    flushedMarks = Math.max(flushedMarks, marks);
    // Give queued session events (including any daily_usage just emitted) a
    // delivery opportunity alongside the summary writes.
    scheduleDrain();
  } catch (e) {
    try {
      appLog('CR_EVENT', `container summary flush error: ${String(e)}`);
    } catch {}
  }
}

/**
 * Emit one `daily_usage` session event per CLOSED calendar day (date < today)
 * that has not been emitted before (high-water mark in deviceState). Closed
 * days never change, so each is emitted exactly once per install.
 */
async function emitClosedDailyUsage(
  crUserId: string,
  usageByDate: UsageByDateEntry[],
): Promise<void> {
  const today = formatLocalDateKey(new Date());
  const highWater = await getDailyUsageHighWater();
  const pending = usageByDate
    .filter((e) => e.date < today && (!highWater || e.date > highWater))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  for (const day of pending) {
    const payload: CrEventPayload = {
      payload_id: genUuid(),
      cr_user_id: crUserId,
      sub_app_id: CONTAINER_APP_ID,
      payload_version: 1,
      collection: 'user_sessions_data',
      timestamp: new Date().toISOString(),
      data: {
        type: 'daily_usage',
        date: day.date,
        seconds: day.seconds,
        sessions: day.sessions,
      },
    };
    const result = await ingestCrEvent(payload);
    if (result.status !== 'accepted') return; // retry this day on a later flush
    await setDailyUsageHighWater(day.date);
  }
}

/**
 * Per-child counterpart (§15.5a): one `child_daily_usage` event per (child,
 * closed day) on which that child played, with a per-child high-water mark.
 * The child it is about goes in `data.child_id`; ingest stamps the doc's
 * child_id from it for these events, not from the active child.
 */
async function emitClosedChildDailyUsage(
  crUserId: string,
  child: ChildFlushEntry,
): Promise<void> {
  const today = formatLocalDateKey(new Date());
  const seen = childDailyEmitted.get(child.childId);
  const highWater =
    child.dailyEmitted && (!seen || child.dailyEmitted > seen) ? child.dailyEmitted : seen;
  const pending = child.usageByDate
    .filter(
      (e) =>
        e.date < today &&
        (!highWater || e.date > highWater) &&
        (e.seconds > 0 || e.sessions > 0),
    )
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  for (const day of pending) {
    const result = await ingestCrEvent({
      payload_id: genUuid(),
      cr_user_id: crUserId,
      sub_app_id: CONTAINER_APP_ID,
      payload_version: 1,
      collection: 'user_sessions_data',
      timestamp: new Date().toISOString(),
      data: {
        type: 'child_daily_usage',
        child_id: child.childId,
        date: day.date,
        seconds: day.seconds,
        sessions: day.sessions,
      },
    });
    if (result.status !== 'accepted') return; // retry this day on a later flush
    childDailyEmitted.set(child.childId, day.date);
    _onChildDailyEmitted?.(child.childId, day.date);
  }
}

/** Flush the consolidated summary document set. Fire-and-forget. */
export function flushContainerProfile(ctx: ProfileFlushContext): void {
  _lastCtx = ctx;
  void doFlush(ctx);
}

/**
 * Something worth reporting changed (a Feed The Monster level was completed):
 * the next flushContainerProfileIfStale runs however recent the last flush was.
 */
export function markSummaryDue(): void {
  dueMarks += 1;
}

/**
 * Coalesced flush for rapid foreground/background toggles: skip if a flush
 * already happened within minIntervalMs (default 60s), unless markSummaryDue
 * was called since.
 */
export function flushContainerProfileIfStale(
  ctx: ProfileFlushContext,
  minIntervalMs = 60000,
): void {
  _lastCtx = ctx;
  if (dueMarks === flushedMarks && Date.now() - lastFlushAt < minIntervalMs) return;
  void doFlush(ctx);
}

// ---- flush-on-ingest ----------------------------------------------------------
// When ingest applies a sub-app summary payload it asks for a flush so the
// updated aggregate reaches Firestore promptly. Re-uses the last flush context
// (usage totals a few minutes stale are fine — the app aggregates themselves
// are read fresh from deviceState inside doFlush). Coalesced to 30s.
let _lastCtx: ProfileFlushContext | null = null;
registerSummaryFlushRequester(() => {
  if (!_lastCtx) return;
  flushContainerProfileIfStale(_lastCtx, 30000);
});
