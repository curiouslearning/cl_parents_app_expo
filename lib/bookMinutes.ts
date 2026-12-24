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

/**
 * Lifetime seconds in books for each of the phone's up to three languages: what
 * the visit code carries (docs/coach-qr-format.md, child fields 10 and 13). An app
 * counts when it is a book in the loaded manifests and its language is that
 * slot's; a slot with no language is null.
 */
export function bookSecondsByLanguage(
  usage: Iterable<{ appId: number | string; totalSeconds: number }>,
  identity: Record<string, { language: string; isBook: boolean } | undefined>,
  primaryLang: string | null | undefined,
  secondaryLang: string | null | undefined,
  tertiaryLang: string | null | undefined,
): { primary: number | null; secondary: number | null; tertiary: number | null } {
  let primary = 0;
  let secondary = 0;
  let tertiary = 0;
  for (const u of usage) {
    const ident = identity[String(u.appId)];
    if (!ident?.isBook) continue;
    const seconds = Math.max(0, u.totalSeconds || 0);
    if (primaryLang && ident.language === primaryLang) primary += seconds;
    else if (secondaryLang && ident.language === secondaryLang) secondary += seconds;
    else if (tertiaryLang && ident.language === tertiaryLang) tertiary += seconds;
  }
  return {
    primary: primaryLang ? Math.floor(primary) : null,
    secondary: secondaryLang ? Math.floor(secondary) : null,
    tertiary: tertiaryLang ? Math.floor(tertiary) : null,
  };
}

/** How much of the bar is filled, 0 to 1. */
export function bookBarFraction(minutes: number): number {
  if (!(minutes > 0)) return 0;
  return Math.min(minutes / BOOK_MINUTES_GOAL, 1);
}
