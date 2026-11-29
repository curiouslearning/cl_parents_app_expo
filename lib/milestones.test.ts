import { everInHabit } from './milestones';

// habit_4_days_week now follows the per-phone habit rule (PRD R-18/R-23,
// DEVSPEC §7B): >= 5 minutes of child play on 4 of some 7 consecutive days.
const TODAY = new Date(2026, 10, 20);
const day = (offset: number): string => {
  const d = new Date(TODAY.getFullYear(), TODAY.getMonth(), TODAY.getDate() - offset);
  return `${d.getFullYear()}-${`${d.getMonth() + 1}`.padStart(2, '0')}-${`${d.getDate()}`.padStart(2, '0')}`;
};
const played = (offsets: number[], seconds = 300) =>
  Object.fromEntries(offsets.map((o) => [day(o), { seconds, sessions: 1 }]));

describe('everInHabit (habit_4_days_week)', () => {
  it('is false with fewer than 4 qualifying days', () => {
    expect(everInHabit(played([0, 1, 2]), TODAY)).toBe(false);
  });

  it('is true with 4 qualifying days inside 7 consecutive days', () => {
    expect(everInHabit(played([0, 2, 4, 6]), TODAY)).toBe(true);
  });

  it('is false when the 4 days span more than 7 days', () => {
    expect(everInHabit(played([0, 3, 6, 9]), TODAY)).toBe(false);
  });

  it('does not count days with under 5 minutes of play', () => {
    expect(everInHabit(played([0, 1, 2, 3], 240), TODAY)).toBe(false);
    // sessions alone no longer count either
    expect(
      everInHabit(
        Object.fromEntries([0, 1, 2, 3].map((o) => [day(o), { seconds: 0, sessions: 3 }])),
        TODAY,
      ),
    ).toBe(false);
  });

  it('stays true for a habit met in the past (the milestone latches)', () => {
    expect(everInHabit(played([60, 59, 58, 57]), TODAY)).toBe(true);
  });
});
