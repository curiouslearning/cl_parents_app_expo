/** Habit tracking (PRD R-23, DEVSPEC §7B; TESTSPEC §3.22). */
import { habitStatus } from '../habit';

const TODAY = new Date(2026, 10, 20, 15, 0, 0); // 2026-11-20
const day = (offset: number): string => {
  const d = new Date(TODAY.getFullYear(), TODAY.getMonth(), TODAY.getDate() - offset);
  return `${d.getFullYear()}-${`${d.getMonth() + 1}`.padStart(2, '0')}-${`${d.getDate()}`.padStart(2, '0')}`;
};
/** Map with `seconds` of play on each of the given days-ago offsets. */
const played = (offsets: number[], seconds = 300) =>
  Object.fromEntries(offsets.map((o) => [day(o), { seconds, sessions: 1 }]));

describe('habitStatus', () => {
  it('is not in habit with no play, and reports the date', () => {
    expect(habitStatus({}, TODAY)).toEqual({
      inHabit: false,
      daysInHabit: 0,
      longestHabitDays: 0,
      asOf: '2026-11-20',
    });
    expect(habitStatus(undefined, TODAY).inHabit).toBe(false);
  });

  it('needs 4 qualifying days in the last 7: 3 is not enough', () => {
    expect(habitStatus(played([0, 2, 4]), TODAY).inHabit).toBe(false);
    expect(habitStatus(played([0, 2, 4, 6]), TODAY)).toMatchObject({
      inHabit: true,
      daysInHabit: 1,
      longestHabitDays: 1,
    });
  });

  it('a day under 5 minutes does not qualify; exactly 5 minutes does', () => {
    expect(habitStatus(played([0, 1, 2, 3], 299), TODAY).inHabit).toBe(false);
    expect(habitStatus(played([0, 1, 2, 3], 300), TODAY).inHabit).toBe(true);
  });

  it('the window is the 7 days ending today: an 8-day-old day is outside it', () => {
    expect(habitStatus(played([0, 1, 2, 7]), TODAY).inHabit).toBe(false);
    expect(habitStatus(played([0, 1, 2, 6]), TODAY).inHabit).toBe(true);
  });

  it('stays in habit today without play yet, while 4 of the last 7 still qualify', () => {
    // Qualified on the previous four days; nothing today.
    const s = habitStatus(played([1, 2, 3, 4]), TODAY);
    expect(s.inHabit).toBe(true);
    // In habit from the 4th qualifying day (1 day ago) through today.
    expect(s.daysInHabit).toBe(2);
  });

  it('counts the current unbroken run of in-habit days', () => {
    // Played every day for 10 days: in habit from the 4th day on = 7 days.
    const s = habitStatus(played([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]), TODAY);
    expect(s).toMatchObject({ inHabit: true, daysInHabit: 7, longestHabitDays: 7 });
  });

  it('a lapse ends the run; the longest run is remembered', () => {
    // Old streak: days 30..21 ago (10 days of play) then nothing, then 4 recent days.
    const old = [30, 29, 28, 27, 26, 25, 24, 23, 22, 21];
    const s = habitStatus(played([...old, 3, 2, 1, 0]), TODAY);
    expect(s.inHabit).toBe(true);
    expect(s.daysInHabit).toBe(1);
    // In habit from day 27 ago; after the last play (21 ago) 4 of 7 still
    // qualify through day 18 ago → 27..18 = 10 in-habit days.
    expect(s.longestHabitDays).toBe(10);
  });

  it('lapsed: not in habit now, longest kept', () => {
    const s = habitStatus(played([20, 19, 18, 17]), TODAY);
    expect(s).toMatchObject({ inHabit: false, daysInHabit: 0 });
    expect(s.longestHabitDays).toBe(4); // days 17..14 ago
  });

  it('longest never drops below the stored value', () => {
    expect(habitStatus(played([0, 1, 2, 3]), TODAY, 42).longestHabitDays).toBe(42);
    expect(habitStatus({}, TODAY, 5).longestHabitDays).toBe(5);
  });

  it('ignores future-dated and malformed day keys', () => {
    const map = { ...played([0, 1, 2]), [day(-3)]: { seconds: 900 }, garbage: { seconds: 900 } };
    expect(habitStatus(map, TODAY).inHabit).toBe(false);
  });
});
