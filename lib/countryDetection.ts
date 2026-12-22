// Finding the phone's country, and the region inside it, with no network and
// no permission (DEVSPEC §6A.1, issue #55; the method write-up is
// docs/country-region-detection.md).
//
// Pure functions only, so they can be unit-tested without expo-localization.
// lib/deviceLocale.ts feeds them the phone's values.
import timeZoneTable from './timeZoneCountries.json';
import localeMap from './localeLanguages.json';

const TIME_ZONE_COUNTRIES = (timeZoneTable as { zones: Record<string, string> }).zones;
const REGION_BY_LANGUAGE = (localeMap as {
  regionByLanguage: Record<string, Record<string, string>>;
}).regionByLanguage;
const REGIONS = (localeMap as {
  regions: Record<string, Record<string, string[]>>;
}).regions;

/** Which signal gave the country. */
export type CountrySource = 'timezone' | 'locale' | null;

export interface CountryGuess {
  /** ISO 3166-1 alpha-2, upper case, or null when nothing is known. */
  country: string | null;
  source: CountrySource;
}

/** ISO country for an IANA time zone ID ("Africa/Johannesburg" → "ZA"). */
export function countryForTimeZone(timeZone: string | null | undefined): string | null {
  if (!timeZone) return null;
  return TIME_ZONE_COUNTRIES[timeZone] ?? null;
}

function normCountry(code: string | null | undefined): string | null {
  if (!code) return null;
  const c = code.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(c) ? c : null;
}

/**
 * Region settings a phone often carries from the factory rather than by the
 * owner's choice: English (United States) and English (United Kingdom) for
 * any language, and a language's own home country ("fr-FR", "pt-PT"). These
 * say nothing about where the phone is, so the time zone is read first.
 */
const FACTORY_DEFAULT_REGIONS = new Set(['US', 'GB']);
const HOME_REGION_BY_LANGUAGE: Record<string, string[]> = {
  fr: ['FR'],
  pt: ['PT', 'BR'],
  es: ['ES'],
  de: ['DE'],
  it: ['IT'],
  ru: ['RU'],
  zh: ['CN'],
  ar: ['EG', 'SA'],
};

/**
 * The Region of the phone's first locale. The Region in the language the
 * parent picked ("English (South Africa)" gives `ZA`) comes first. On Xiaomi
 * phones expo-localization's `regionCode` is the MIUI region setting, which
 * stays at the country the phone was sold in (`IN`) whatever language is
 * picked, so it is used only when the language names no Region.
 */
export function localeRegionOf(locale: {
  languageTag?: string | null;
  languageRegionCode?: string | null;
  regionCode?: string | null;
} | null | undefined): string | null {
  if (!locale) return null;
  const fromTag = (locale.languageTag ?? '')
    .split(/[-_]/)
    .slice(1)
    .find((part) => /^[A-Za-z]{2}$/.test(part));
  const region = fromTag ?? locale.languageRegionCode ?? locale.regionCode ?? null;
  return region ? region.toUpperCase() : null;
}

/** True when the locale region looks set on purpose, not a factory default. */
export function isChosenLocaleRegion(
  region: string | null,
  localeLanguage: string | null | undefined,
): boolean {
  if (!region) return false;
  if (FACTORY_DEFAULT_REGIONS.has(region)) return false;
  const lang = (localeLanguage ?? '').trim().toLowerCase().split(/[-_]/)[0];
  if (lang && HOME_REGION_BY_LANGUAGE[lang]?.includes(region)) return false;
  return true;
}

/**
 * The phone's country.
 *
 * 1. The Region of the first locale, when it looks chosen by the owner
 *    ("English (South Africa)", "Tamil (India)") rather than a factory
 *    default (`isChosenLocaleRegion`). A parent who picked a region is
 *    telling us where the family is.
 * 2. Otherwise the time zone. Android sets it from the mobile network by
 *    default ("Use network-provided time zone"), so it follows where the
 *    phone is, works offline and needs no permission. A zone that belongs
 *    to one country gives that country.
 * 3. Otherwise any locale Region, even a factory default.
 */
export function guessCountry({
  timeZone,
  localeRegion,
  localeLanguage,
}: {
  timeZone: string | null | undefined;
  localeRegion: string | null | undefined;
  /** BCP-47 tag or language code of the first locale ("en-ZA", "fr"). */
  localeLanguage?: string | null;
}): CountryGuess {
  const byLocale = normCountry(localeRegion);
  if (byLocale && isChosenLocaleRegion(byLocale, localeLanguage)) {
    return { country: byLocale, source: 'locale' };
  }
  const byZone = countryForTimeZone(timeZone);
  if (byZone) return { country: byZone, source: 'timezone' };
  if (byLocale) return { country: byLocale, source: 'locale' };
  return { country: null, source: null };
}

/**
 * The region inside the country, where it can be told without a location
 * permission. No offline signal gives the province or state directly (India,
 * Nigeria and South Africa each have one time zone), so the region is read
 * from the phone's languages: the first one, in the phone's order, that
 * belongs to a single region of this country (`regionByLanguage`) names that
 * region. Otherwise the region is unknown (null) and the country list is used.
 */
export function guessRegion(
  country: string | null,
  deviceLanguageCodes: string[],
): string | null {
  if (!country) return null;
  const byLanguage = REGION_BY_LANGUAGE[country];
  const regions = REGIONS[country];
  if (!byLanguage || !regions) return null;
  for (const code of deviceLanguageCodes) {
    const region = byLanguage[code];
    if (region && regions[region]) return region;
  }
  return null;
}
