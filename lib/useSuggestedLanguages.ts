import { useMemo } from 'react';
import { Platform } from 'react-native';
import localeMap from './localeLanguages.json';
import languagesJson from '../assets/standalone-games/languages.json';
import { getDeviceLocale, getRegionDisplayName } from './deviceLocale';

interface LanguageEntry {
  tagId: string;
  displayName: string;
  displayNameNative: string;
  languageInEnglishName: string;
}

const LANGUAGES = (languagesJson as { languages: Record<string, LanguageEntry> }).languages;

const normName = (name: string): string => name.trim().toLowerCase();

// Every name a language may be listed under, per internal code. The picker's
// list comes from the content server's manifest listing ("English", "Zulu",
// "Setswana"), which often differs from the bundled tagId ("English - US",
// "isiZulu", "Tswana"), so a code must match on any of its known names.
const CODE_TO_NAMES: Record<string, string[]> = {};
for (const [code, entry] of Object.entries(LANGUAGES)) {
  CODE_TO_NAMES[code] = [
    entry.tagId,
    entry.displayName,
    entry.displayNameNative,
    entry.languageInEnglishName,
  ]
    .filter((n): n is string => typeof n === 'string' && n.trim().length > 0)
    .map(normName);
}

/**
 * Build a lookup from an internal language code to the spelling the available
 * list actually uses, or null when that language is not in the list.
 */
function availableNameResolver(
  available: string[],
): (code: string) => string | null {
  const byNorm = new Map<string, string>();
  for (const name of available) {
    const key = normName(name);
    if (!byNorm.has(key)) byNorm.set(key, name);
  }
  return (code) => {
    for (const candidate of CODE_TO_NAMES[code] ?? []) {
      const hit = byNorm.get(candidate);
      if (hit) return hit;
    }
    return null;
  };
}

export const MAX_SUGGESTED = 10;

export interface SuggestedLanguagesResult {
  /** Language names (in the available list's own spelling) to feature at
   *  the top of the picker, in priority order.
   *  Empty when there are no locale/region signals to act on (web,
   *  simulator with no locale, missing API) — the picker should then
   *  show only the full alphabetical list. Capped at MAX_SUGGESTED. */
  suggested: string[];
  /** TagIds for the remainder (sorted alphabetically). When `suggested`
   *  is empty this contains every available language. */
  others: string[];
  /** Device region (e.g. "US"), or null when unknown. */
  region: string | null;
  /** Human-readable region name (e.g. "South Africa") or null. */
  regionDisplayName: string | null;
  /** Internal language codes derived from the device's preferred
   *  locales, in priority order. Empty when no signal. */
  deviceLanguageCodes: string[];
  /** True when the picker should hide the "Suggested for you" section
   *  entirely (no locale signal AND no region signal). */
  hideSuggestions: boolean;
}

/**
 * Pure function so it can be unit-tested without React/Localization.
 *
 * Per spec (Step 6 of task #21): when the region code is unavailable
 * (web, simulator, unknown country) the picker must hide the suggested
 * section entirely and show the full alphabetical list — even if we
 * know the device's language. This avoids surprising users with a
 * partial heuristic when we don't have enough signal to be confident.
 *
 * When region IS known: suggested = country list union device-language
 * matches, with the English-regional rule applied, capped at
 * MAX_SUGGESTED entries.
 */
export function computeSuggestedLanguages(
  availableTagIds: string[],
  region: string | null,
  deviceLanguageCodes: string[],
  options?: { isWeb?: boolean },
): SuggestedLanguagesResult {
  const internalToTagId = availableNameResolver(availableTagIds);
  const map = localeMap as any;
  const regionDisplayName = getRegionDisplayName(region);

  const hasRegionMap = !!(region && map.countries[region]);
  const onWeb = !!options?.isWeb;

  // No region signal (or on web) → hide the section entirely and show
  // the full alphabetical list. Matches Step 6 of the task spec.
  if (onWeb || !hasRegionMap) {
    const others = availableTagIds.slice().sort((a, b) => a.localeCompare(b));
    return {
      suggested: [],
      others,
      region,
      regionDisplayName,
      deviceLanguageCodes,
      hideSuggestions: true,
    };
  }

  // 1) Country-driven list of internal codes.
  const countryCodes: string[] = map.countries[region!].slice();

  let suggestedTagIds: string[] = [];
  for (const code of countryCodes) {
    const tagId = internalToTagId(code);
    if (tagId && !suggestedTagIds.includes(tagId)) {
      suggestedTagIds.push(tagId);
    }
  }

  // 2) English-locale + regional-English rule. If ANY device locale is
  //    English AND the country has a regional English pack, promote
  //    that pack to position 0.
  const deviceSpeaksEnglish = deviceLanguageCodes.includes('english');
  const regional = region ? (map.regionalEnglishByCountry[region] as string | undefined) : undefined;
  const regionalApplied = deviceSpeaksEnglish && !!regional;
  if (regionalApplied) {
    const regionalTagId = internalToTagId(regional!);
    if (regionalTagId) {
      suggestedTagIds = [
        regionalTagId,
        ...suggestedTagIds.filter((t) => t !== regionalTagId),
      ];
    }
  }

  // 3) For each device-preferred language (in order), prepend its pack
  //    if it isn't already in the list. Skip plain English when a
  //    regional English pack was just promoted (otherwise generic
  //    English would jump above the regional one we just placed).
  //    Walk in reverse so earlier languages end up higher in the list
  //    after the unshift chain.
  for (let i = deviceLanguageCodes.length - 1; i >= 0; i--) {
    const internal = deviceLanguageCodes[i];
    if (regionalApplied && internal === 'english') continue;
    const tagId = internalToTagId(internal);
    if (tagId && !suggestedTagIds.includes(tagId)) {
      suggestedTagIds = [tagId, ...suggestedTagIds];
    }
  }

  // 4) Cap the shortlist at MAX_SUGGESTED so the picker stays a
  //    "short list" even for very multilingual regions (e.g. ZA has 11
  //    languages, but we only surface the top 10).
  if (suggestedTagIds.length > MAX_SUGGESTED) {
    suggestedTagIds = suggestedTagIds.slice(0, MAX_SUGGESTED);
  }

  const suggestedSet = new Set(suggestedTagIds);
  const others = availableTagIds
    .filter((t) => !suggestedSet.has(t))
    .sort((a, b) => a.localeCompare(b));

  return {
    suggested: suggestedTagIds,
    others,
    region,
    regionDisplayName,
    deviceLanguageCodes,
    hideSuggestions: suggestedTagIds.length === 0,
  };
}

/**
 * React hook variant — reads the device locale once per render (cheap,
 * synchronous) and memoises the result by inputs.
 *
 * On `Platform.OS === 'web'` we force `hideSuggestions=true` per spec:
 * the web build is shipped as a preview / debug surface, not a real
 * onboarding target, and we don't want to guess a region from the
 * browser. Native users always go through the country-driven path.
 */
export function useSuggestedLanguages(availableTagIds: string[]): SuggestedLanguagesResult {
  return useMemo(() => {
    const { languageCodes, regionCode } = getDeviceLocale();
    return computeSuggestedLanguages(availableTagIds, regionCode, languageCodes, {
      isWeb: Platform.OS === 'web',
    });
  }, [availableTagIds]);
}
