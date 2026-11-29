// Books bar on the Parent screen (UISPEC S5.2): how many minutes a child has
// spent in books, all books of one language together, against a fixed scale.
// Pure and unit-tested.

/** The bar is full at this many minutes. */
export const BOOK_MINUTES_GOAL = 240;

/** Whole minutes spent in the given book apps (lifetime). */
export function bookMinutes(
  usage: Iterable<{ appId: number | string; totalSeconds: number }>,
  bookAppIds: Iterable<number | string>,
): number {
  const books = new Set<string>();
  for (const id of bookAppIds) books.add(String(id));
  let seconds = 0;
  for (const u of usage) {
    if (books.has(String(u.appId))) seconds += Math.max(0, u.totalSeconds || 0);
  }
  return Math.floor(seconds / 60);
}

/** How much of the bar is filled, 0 to 1. */
export function bookBarFraction(minutes: number): number {
  if (!(minutes > 0)) return 0;
  return Math.min(minutes / BOOK_MINUTES_GOAL, 1);
}
