/**
 * Per-language total level counts for Feed The Monster.
 *
 * Source of truth: each `assets/standalone-games/ftm-lang-<code>.zip` contains
 * a `lang/<code>/ftm_<code>.json` whose `Levels` array length is the total
 * number of playable levels in that language pack. These values are extracted
 * at content-update time and recorded here so the parent-home progress card
 * can render "level X / Y" without unzipping at runtime.
 *
 * To regenerate after updating a language ZIP, run:
 *   python3 scripts/extract-ftm-level-caps.py
 *
 * If a language is missing from this map, callers fall back to FTM_DEFAULT_TOTAL_LEVELS.
 */

export const FTM_TOTAL_LEVELS_BY_LANG: Record<string, number> = {
  english: 150,
  zulu: 80,
};

// Conservative fallback for languages we haven't measured yet. Picked so the
// 3-tier reader scale (0-25 / 25-75 / 75+) still renders sensibly.
export const FTM_DEFAULT_TOTAL_LEVELS = 100;

export function getFtmTotalLevels(crLang: string | null | undefined): number {
  if (!crLang) return FTM_DEFAULT_TOTAL_LEVELS;
  const key = crLang.toLowerCase();
  return FTM_TOTAL_LEVELS_BY_LANG[key] ?? FTM_DEFAULT_TOTAL_LEVELS;
}

// Reader-stage thresholds (1-based level numbers). Player's *displayed* level
// is compared against these.
//   Beginning Reader: levels 1..25
//   Emergent Reader:  levels 26..75
//   Early Reader:     levels 76..end
export const FTM_STAGE_BEGINNING_END = 25;
export const FTM_STAGE_EMERGENT_END = 75;
