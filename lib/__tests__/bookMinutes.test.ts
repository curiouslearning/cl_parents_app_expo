/** Books bar on the Parent screen (UISPEC S5.2; TESTSPEC §3.28). */
import { BOOK_MINUTES_GOAL, bookBarFraction, bookMinutes } from '../bookMinutes';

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
