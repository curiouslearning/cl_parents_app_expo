/** Books bar on the Parent screen (UISPEC S5.2; TESTSPEC §3.28). */
import {
  BOOK_MINUTES_GOAL,
  bookBarFraction,
  bookMinutes,
  bookSecondsByLanguage,
} from '../bookMinutes';

describe('bookMinutes', () => {
  const usage = [
    { appId: 11, totalSeconds: 600 }, // a book
    { appId: 12, totalSeconds: 659 }, // a book
    { appId: 20, totalSeconds: 9000 }, // a game
    { appId: 13, totalSeconds: -5 }, // a book with a bad value
  ];
  it('adds every book together and ignores everything else', () => {
    expect(bookMinutes(usage, [11, 12, 13])).toBe(20);
    expect(bookMinutes(usage, ['11'])).toBe(10);
    expect(bookMinutes(usage, [])).toBe(0);
    expect(bookMinutes([], [11])).toBe(0);
  });
});

describe('bookSecondsByLanguage', () => {
  const identity = {
    11: { language: 'hausa', isBook: true },
    12: { language: 'hausa', isBook: true },
    13: { language: 'english', isBook: true },
    20: { language: 'hausa', isBook: false }, // a game
    14: { language: 'yoruba', isBook: true }, // the third language; not counted when that slot is empty
  };
  const usage = [
    { appId: 11, totalSeconds: 600 },
    { appId: 12, totalSeconds: 659.6 },
    { appId: 13, totalSeconds: 90 },
    { appId: 20, totalSeconds: 9000 },
    { appId: 14, totalSeconds: 500 },
    { appId: 99, totalSeconds: 700 }, // not in the loaded manifests
    { appId: 13, totalSeconds: -5 },
  ];
  it('adds each language slot\'s books and nothing else', () => {
    expect(bookSecondsByLanguage(usage, identity, 'hausa', 'english', 'yoruba')).toEqual({
      primary: 1259,
      secondary: 90,
      tertiary: 500,
    });
  });
  it('gives null for a slot with no language and 0 for a language with no book time', () => {
    expect(bookSecondsByLanguage(usage, identity, 'hausa', null, null)).toEqual({
      primary: 1259,
      secondary: null,
      tertiary: null,
    });
    expect(bookSecondsByLanguage([], identity, 'hausa', 'english', 'yoruba')).toEqual({
      primary: 0,
      secondary: 0,
      tertiary: 0,
    });
    expect(bookSecondsByLanguage(usage, identity, null, null, null)).toEqual({
      primary: null,
      secondary: null,
      tertiary: null,
    });
  });
  it('floors to the same whole minutes as the Parent screen\'s Books row', () => {
    const { primary } = bookSecondsByLanguage(usage, identity, 'hausa', 'english', null);
    expect(Math.floor((primary ?? 0) / 60)).toBe(bookMinutes(usage, [11, 12]));
  });
});

describe('bookBarFraction', () => {
  it('fills in proportion and stops at the goal', () => {
    expect(BOOK_MINUTES_GOAL).toBe(240);
    expect(bookBarFraction(0)).toBe(0);
    expect(bookBarFraction(60)).toBe(0.25);
    expect(bookBarFraction(240)).toBe(1);
    expect(bookBarFraction(900)).toBe(1);
    expect(bookBarFraction(-3)).toBe(0);
    expect(bookBarFraction(Number.NaN)).toBe(0);
  });
});
