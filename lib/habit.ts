// Habit tracking (PRD R-23, DEVSPEC §7B).
//
// A day QUALIFIES when there were at least 5 minutes of child play on it.
// On any given day a learner is IN HABIT when at least 4 of the 7 days ending
// that day qualify. "Days in habit" is the length of the current unbroken run
// of in-habit days ending today; "longest habit" is the longest such run ever.
//
// The same rule is applied to each child's own daily map (per-child habit)
// and to the device-wide child-play map (per-phone habit: is the app being
// made available regularly, whichever child plays).
//
// Pure: everything is a function of (daily map, today).

export const HABIT_MIN_SECONDS_PER_DAY = 5 * 60;
export const HABIT_WINDOW_DAYS = 7;
export const HABIT_MIN_QUALIFYING_DAYS = 4;

export interface HabitStatus {
  /** In habit today. */
  inHabit: boolean;
  /** Current unbroken run of in-habit days ending today (0 when not in habit). */
  daysInHabit: number;
  /** Longest run of in-habit days ever; never less than `priorLongest`. */
  longestHabitDays: number;
  /** Local date (YYYY-MM-DD) the status was calculated for. */
  asOf: string;
}

type DayMap = Record<string, { seconds: number; sessions?: number } | undefined>;

function keyOf(d: Date): string {
  const m = `${d.getMonth() + 1}`.padStart(2, '0');
  const day = `${d.getDate()}`.padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

function parseKey(key: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export function habitStatus(
  usageByDay: DayMap | null | undefined,
  today: Date = new Date(),
  priorLongest = 0,
): HabitStatus {
  const map = usageByDay ?? {};
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const asOf = keyOf(end);
  const prior = Number.isFinite(priorLongest) && priorLongest > 0 ? Math.floor(priorLongest) : 0;

  // Earliest qualifying day on or before today; nothing before it can matter.
  let start: Date | null = null;
  for (const key of Object.keys(map)) {
    if ((map[key]?.seconds ?? 0) < HABIT_MIN_SECONDS_PER_DAY) continue;
    const d = parseKey(key);
    if (!d || d > end) continue; // ignore malformed keys and clock-skew future days
    if (!start || d < start) start = d;
  }
  if (!start) return { inHabit: false, daysInHabit: 0, longestHabitDays: prior, asOf };

  // Walk day by day with a sliding count of qualifying days in the last 7.
  const window: boolean[] = [];
  let inWindow = 0;
  let run = 0;
  let longest = 0;
  for (
    let d = start;
    d <= end;
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)
  ) {
    const qualifies = (map[keyOf(d)]?.seconds ?? 0) >= HABIT_MIN_SECONDS_PER_DAY;
    window.push(qualifies);
    if (qualifies) inWindow += 1;
    if (window.length > HABIT_WINDOW_DAYS && window.shift()) inWindow -= 1;
    if (inWindow >= HABIT_MIN_QUALIFYING_DAYS) {
      run += 1;
      if (run > longest) longest = run;
    } else {
      run = 0;
    }
  }
  return {
    inHabit: run > 0,
    daysInHabit: run,
    longestHabitDays: Math.max(longest, prior),
    asOf,
  };
}
