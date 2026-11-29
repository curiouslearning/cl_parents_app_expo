// Play-milestone engine for ad-campaign conversion tracking.
//
// Evaluates nine engagement milestones against signals the app already tracks
// (cumulative play seconds, total app sessions, per-day usage history, FTM max
// level) and fires each one EXACTLY ONCE per install: fired flags are
// persisted in AsyncStorage so they survive restarts and never re-fire.
// Firing delegates to lib/adAttribution.ts (Firebase Analytics + Facebook SDK),
// both of which queue offline — so a milestone crossed while offline is still
// delivered when the device reconnects.
//
// Never throws: evaluation errors are logged to the in-app App Log.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { appLog } from './appLog';
import { habitStatus } from './habit';
import { logConversionEvent } from './adAttribution';
import { emitContainerEvent } from './crEvents/containerEvents';

const FIRED_KEY = '@cr_ad_milestones_v1';

export type MilestoneId =
  | 'begin_play'
  | 'ftm_level_1_complete'
  | 'play_10_min'
  | 'play_sessions_3'
  | 'play_1_hour'
  | 'habit_4_days_week'
  | 'play_3_hours'
  | 'play_10_hours'
  | 'ftm_level_25';

export interface MilestoneDef {
  id: MilestoneId;
  label: string;
}

export const MILESTONE_DEFS: MilestoneDef[] = [
  { id: 'begin_play', label: 'First game opened' },
  { id: 'ftm_level_1_complete', label: 'FTM level 1 complete' },
  { id: 'play_10_min', label: '10 minutes played' },
  { id: 'play_sessions_3', label: '3 app sessions' },
  { id: 'play_1_hour', label: '1 hour played' },
  { id: 'habit_4_days_week', label: 'Habit: 5+ min on 4 of 7 days' },
  { id: 'play_3_hours', label: '3 hours played' },
  { id: 'play_10_hours', label: '10 hours played' },
  { id: 'ftm_level_25', label: 'FTM level 25 reached' },
];

// Signals the engine evaluates. All optional so call sites only pass what
// they know; milestones only ever latch ON, so missing signals are safe.
export interface MilestoneSignals {
  totalPlaySeconds?: number;
  totalSessions?: number;
  /** Per-day usage map keyed 'YYYY-MM-DD' (local). Values need seconds/sessions. */
  usageByDay?: Record<string, { seconds: number; sessions: number }>;
  /** Max FTM level reached (any language). */
  ftmMaxLevel?: number;
  /** True the moment a game is opened. */
  gameOpened?: boolean;
}

// ---- fired-state persistence -------------------------------------------------

// In-memory mirror of the persisted fired map. Loaded once; all checks are
// serialised through `_queue` so concurrent callers can never double-fire.
let _fired: Record<string, string> | null = null;
let _queue: Promise<unknown> = Promise.resolve();

async function loadFired(): Promise<Record<string, string>> {
  if (_fired) return _fired;
  try {
    const raw = await AsyncStorage.getItem(FIRED_KEY);
    _fired = raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    _fired = {};
  }
  return _fired;
}

async function persistFired(map: Record<string, string>): Promise<void> {
  try {
    await AsyncStorage.setItem(FIRED_KEY, JSON.stringify(map));
  } catch {}
}

/** Fired-milestone map (id → ISO timestamp) for the Settings debug view. */
export async function getFiredMilestones(): Promise<Record<string, string>> {
  return { ...(await loadFired()) };
}

/** Dev-only reset (Settings → Debug) so QA can re-test firing. */
export async function resetMilestonesForDebug(): Promise<void> {
  _fired = {};
  try {
    await AsyncStorage.removeItem(FIRED_KEY);
  } catch {}
}

// ---- evaluation ---------------------------------------------------------------

// True when the per-phone habit rule has ever been met: at least 5 minutes of
// child play on 4 of some 7 consecutive days (lib/habit.ts). `usageByDay` is
// the device-wide child-play map, so several children sharing the phone count
// together. Exported for tests.
export function everInHabit(
  usageByDay: Record<string, { seconds: number; sessions: number }>,
  today: Date = new Date(),
): boolean {
  return habitStatus(usageByDay, today).longestHabitDays >= 1;
}

function evaluate(signals: MilestoneSignals): MilestoneId[] {
  const due: MilestoneId[] = [];
  const secs = signals.totalPlaySeconds ?? 0;
  if (signals.gameOpened) due.push('begin_play');
  if ((signals.ftmMaxLevel ?? 0) >= 1) due.push('ftm_level_1_complete');
  if (secs >= 10 * 60) due.push('play_10_min');
  if ((signals.totalSessions ?? 0) >= 3) due.push('play_sessions_3');
  if (secs >= 60 * 60) due.push('play_1_hour');
  // The phone has been "in habit" at least once: >= 5 minutes of child play
  // on 4 of some 7 consecutive days, over all children (lib/habit.ts, §7B).
  if (signals.usageByDay && everInHabit(signals.usageByDay)) {
    due.push('habit_4_days_week');
  }
  if (secs >= 3 * 60 * 60) due.push('play_3_hours');
  if (secs >= 10 * 60 * 60) due.push('play_10_hours');
  if ((signals.ftmMaxLevel ?? 0) >= 25) due.push('ftm_level_25');
  return due;
}

/**
 * Evaluate all milestones against the given signals and fire any that are
 * newly crossed. Fire-and-forget safe; serialised internally; never throws.
 */
export function checkMilestones(signals: MilestoneSignals): Promise<void> {
  const run = _queue.then(async () => {
    try {
      const fired = await loadFired();
      const due = evaluate(signals).filter((id) => !fired[id]);
      if (due.length === 0) return;
      for (const id of due) {
        fired[id] = new Date().toISOString();
        appLog('AD_TRACK', `milestone ${id} crossed`);
        // Enqueue into both ad SDKs (they persist their own queues), then
        // persist the fired flag. Both SDK calls are local enqueues, so the
        // window for a crash between enqueue and persist is tiny; re-firing
        // after such a crash is preferable to silently never firing.
        void logConversionEvent(id);
        // Mirror the milestone into the telemetry pipeline so campaign
        // analysis in BigQuery does not depend on GA4.
        void emitContainerEvent('cr-milestones', { type: 'milestone', milestone: id });
      }
      await persistFired(fired);
    } catch (e) {
      try {
        appLog('AD_TRACK', `milestone check error: ${String(e).slice(0, 160)}`);
      } catch {}
    }
  });
  _queue = run;
  return run;
}
