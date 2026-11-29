import { ftmLevelsCompleted } from '../ftmProgress';

describe('ftmLevelsCompleted', () => {
  it('returns 0 for missing progress', () => {
    expect(ftmLevelsCompleted(null)).toBe(0);
    expect(ftmLevelsCompleted(undefined)).toBe(0);
  });

  it('returns 0 for a stored record with zero plays', () => {
    expect(ftmLevelsCompleted({ maxLevel: 0, levelCount: 0 })).toBe(0);
  });

  it('returns 1 after completing level 1 (0-indexed maxLevel 0)', () => {
    expect(ftmLevelsCompleted({ maxLevel: 0, levelCount: 1 })).toBe(1);
  });

  it('returns maxLevel + 1 when there are plays', () => {
    expect(ftmLevelsCompleted({ maxLevel: 24, levelCount: 30 })).toBe(25);
  });

  it('tolerates malformed values', () => {
    expect(ftmLevelsCompleted({ maxLevel: NaN, levelCount: 2 })).toBe(1);
    expect(ftmLevelsCompleted({ levelCount: 3 })).toBe(1);
    expect(ftmLevelsCompleted({ maxLevel: 5 })).toBe(0);
  });
});
