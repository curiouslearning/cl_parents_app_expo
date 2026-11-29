/**
 * titles.ts
 *
 * Display helpers for game titles. The bundled titles look like
 * "Feed The Monster — English" / "Feed The Monster — Zulu", so anywhere we
 * already show the language elsewhere (e.g. as a section header) we strip
 * the engine prefix and just show the language portion.
 *
 * Tolerates the legacy format ("Feed The Monster English" — no em-dash)
 * for analytics rows logged by older builds.
 */

const ENGINE_PREFIXES = [
  // Match "Feed the Monster" / "Feed The Monster", optionally followed by an
  // em-dash, en-dash or hyphen and any whitespace. The trailing capture
  // group is the language portion we want to keep.
  /^Feed [Tt]he Monster\s*[—–-]?\s*/,
  /^Curious Reader\s*[—–-]?\s*/,
];

/**
 * Strip a known engine prefix and return just the language portion of a
 * bundled title. Returns the original title unchanged if no prefix matches
 * or if stripping leaves nothing.
 *
 *   "Feed The Monster — English" → "English"
 *   "Feed The Monster — Zulu"    → "Zulu"
 *   "Feed The Monster English"   → "English"   (legacy)
 *   "Feed The Monster"           → "Feed The Monster" (no language → unchanged)
 *   "Curious Reader — Hindi"     → "Hindi"
 */
export function formatLangShortTitle(title: string | undefined | null): string {
  if (!title) return '';
  for (const re of ENGINE_PREFIXES) {
    if (re.test(title)) {
      const stripped = title.replace(re, '').trim();
      if (stripped) return stripped;
    }
  }
  return title;
}

/**
 * The name a parent sees for one game or book in Settings (UISPEC S6.2).
 * Manifest titles read "Engine — slug — Language" for books and
 * "Engine — Language" for games; the parent only needs the middle part, or
 * the engine's name when there is no middle part.
 *
 *   "Curious Reader Web Player — the-lost-doll — English" → "The lost doll"
 *   "Web Player — friends — English"                      → "Friends"
 *   "Feed The Monster — English"                          → "Feed The Monster"
 *   "Feed The Monster"                                    → "Feed The Monster"
 */
export function contentTitle(title: string | undefined | null): string {
  if (!title) return '';
  const parts = title.split(/\s+[—–]\s+/).map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return title.trim();
  if (parts.length < 3) return parts[0];
  const words = parts[1].replace(/[-_]+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : parts[0];
}
