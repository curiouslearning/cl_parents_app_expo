import { useMemo } from 'react';
import { Platform } from 'react-native';
import localeMap from './localeLanguages.json';
import languagesJson from '../assets/standalone-games/languages.json';
import { getDeviceLocale, getDeviceLocation, getRegionDisplayName } from './deviceLocale';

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

/** Room for the longest country list (South Africa, 11 languages) plus a phone
 *  language from outside it, so no language of the place is cut off (#91). */
export const MAX_SUGGESTED = 12;

export interface SuggestedLanguagesResult {
  /** Language names (in the available list's own spelling) to feature at
   *  the top of the picker, in priority order: the phone's UI language when
   *  the app offers it, then the languages of the phone's region (or, when
   *  the region is unknown, its country). Empty on web, or when neither the
   *  UI language nor a country list matches anything offered — the picker
   *  then shows only the full alphabetical list. Capped at MAX_SUGGESTED. */
  suggested: string[];
  /** The remaining languages, sorted alphabetically. When `suggested`
   *  is empty this contains every available language. */
  others: string[];
  /** The phone's country (e.g. "ZA"), or null when unknown. */
  country: string | null;
  /** Human-readable country name (e.g. "South Africa") or null. */
  countryDisplayName: string | null;
  /** The region inside the country whose list was used (e.g. "ZA-KZN"),
   *  or null when the country list was used. */
  region: string | null;
  /** Internal language codes derived from the device's preferred
   *  locales, in priority order. Empty when no signal. */
  deviceLanguageCodes: string[];
  /** True when the picker should hide the "Suggested for you" section
   *  entirely (nothing to suggest). */
  hideSuggestions: boolean;
}

/**
 * Pure function so it can be unit-tested without React/Localization
 * (DEVSPEC §6A.2, issue #53).
 *
 * The short list is:
 * 1. the phone's UI language (the first device locale), when the app offers
 *    it. Where the UI language is English and the country has a regional
 *    English pack (`regionalEnglishByCountry`), that pack stands in for it;
 * 2. the languages of the phone's region inside the country (`regions`)
 *    when the region is known, otherwise those of the country (`countries`),
 *    in their listed order, without repeating the UI language;
 * capped at MAX_SUGGESTED. "See all languages" (drawn by the picker) opens
 * the rest.
 */
export function computeSuggestedLanguages(
  availableTagIds: string[],
  country: string | null,
  deviceLanguageCodes: string[],
  options?: { isWeb?: boolean; region?: string | null },
): SuggestedLanguagesResult {
  const internalToTagId = availableNameResolver(availableTagIds);
  const map = localeMap as {
    countries: Record<string, string[]>;
    regions: Record<string, Record<string, string[]>>;
    regionalEnglishByCountry: Record<string, string>;
  };
  const countryDisplayName = getRegionDisplayName(country);
  const allSorted = () =>
    availableTagIds.slice().sort((a, b) => a.localeCompare(b));

  if (options?.isWeb) {
    return {
      suggested: [],
      others: allSorted(),
      country,
      countryDisplayName,
      region: null,
      deviceLanguageCodes,
      hideSuggestions: true,
    };
  }

  let suggestedTagIds: string[] = [];
  const add = (tagId: string | null) => {
    if (tagId && !suggestedTagIds.includes(tagId)) suggestedTagIds.push(tagId);
  };

  // 1) The phone's UI language.
  const uiLanguage = deviceLanguageCodes[0] ?? null;
  if (uiLanguage) {
    const regional =
      uiLanguage === 'english' && country
        ? map.regionalEnglishByCountry[country]
        : undefined;
    add((regional ? internalToTagId(regional) : null) ?? internalToTagId(uiLanguage));
  }

  // 2) The region's list when the region is known, else the country's.
  const regionList =
    country && options?.region
      ? map.regions[country]?.[options.region]
      : undefined;
  const region = regionList ? options!.region! : null;
  const placeList = regionList ?? (country ? map.countries[country] : undefined) ?? [];
  for (const code of placeList) add(internalToTagId(code));

  // 3) Keep it a short list.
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
    country,
    countryDisplayName,
    region,
    deviceLanguageCodes,
    hideSuggestions: suggestedTagIds.length === 0,
  };
}

/**
 * React hook variant — reads the device locale and location once per
 * render (cheap, synchronous) and memoises the result by inputs.
 *
 * On `Platform.OS === 'web'` the short list is hidden: the web build is a
 * preview / debug surface, not a real onboarding target.
 */
export function useSuggestedLanguages(availableTagIds: string[]): SuggestedLanguagesResult {
  return useMemo(() => {
    const info = getDeviceLocale();
    const { country, region } = getDeviceLocation(info);
    return computeSuggestedLanguages(availableTagIds, country, info.languageCodes, {
      isWeb: Platform.OS === 'web',
      region,
    });
  }, [availableTagIds]);
}
