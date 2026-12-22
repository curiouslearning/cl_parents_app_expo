import { Platform } from 'react-native';
import * as Localization from 'expo-localization';
import localeMap from './localeLanguages.json';
import { guessCountry, guessRegion, localeRegionOf, type CountrySource } from './countryDetection';

const BCP47_TO_INTERNAL = (localeMap as any).bcp47ToInternal as Record<string, string>;

function bcp47ToInternal(languageCode: string | null, languageTag: string | null): string | null {
  if (!languageCode && !languageTag) return null;
  if (languageTag) {
    const t = languageTag.toLowerCase();
    if (BCP47_TO_INTERNAL[t]) return BCP47_TO_INTERNAL[t];
    const tShort = t.split('-').slice(0, 2).join('-');
    if (BCP47_TO_INTERNAL[tShort]) return BCP47_TO_INTERNAL[tShort];
  }
  if (languageCode) {
    const lc = languageCode.toLowerCase();
    if (BCP47_TO_INTERNAL[lc]) return BCP47_TO_INTERNAL[lc];
  }
  return null;
}

export interface DeviceLocaleInfo {
  languageCodes: string[]; // internal codes (mapped, deduped, ordered)
  /** Region setting of the first locale (often a factory default). */
  regionCode: string | null;
  languageTags: string[]; // raw BCP-47 tags from device
}

export interface DeviceLocation {
  /** The phone's country (DEVSPEC §6A.1): a chosen locale region, then the time zone. */
  country: string | null;
  countrySource: CountrySource;
  /** Region inside the country (`regions` key, e.g. "ZA-KZN"), or null. */
  region: string | null;
  /** IANA time zone the country was read from, or null. */
  timeZone: string | null;
}

/** The phone's IANA time zone, or null when no API gives one. */
export function getDeviceTimeZone(): string | null {
  try {
    const cal = Localization.getCalendars?.()?.[0];
    if (cal?.timeZone) return cal.timeZone;
  } catch {
    // fall through to Intl
  }
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz || null;
  } catch {
    return null;
  }
}

/**
 * Where the phone is, as far as can be told offline and with no permission
 * (issue #55, docs/country-region-detection.md).
 */
export function getDeviceLocation(
  info: DeviceLocaleInfo = getDeviceLocale(),
): DeviceLocation {
  const timeZone = getDeviceTimeZone();
  const { country, source } = guessCountry({
    timeZone,
    localeRegion: info.regionCode,
    localeLanguage: info.languageTags[0] ?? null,
  });
  return {
    country,
    countrySource: source,
    region: guessRegion(country, info.languageCodes),
    timeZone,
  };
}

/**
 * Returns the device's preferred languages (mapped to our internal codes)
 * and the device's region. Returns empty arrays / null when locale info
 * is unavailable (web SSR, simulator with no locale, missing API).
 */
export function getDeviceLocale(): DeviceLocaleInfo {
  try {
    const locales = Localization.getLocales?.() ?? [];
    if (locales.length === 0) {
      return webNavigatorFallback();
    }
    const seen = new Set<string>();
    const languageCodes: string[] = [];
    const languageTags: string[] = [];
    for (const loc of locales) {
      const tag = (loc as any).languageTag ?? null;
      const code = (loc as any).languageCode ?? null;
      if (tag) languageTags.push(tag);
      const internal = bcp47ToInternal(code, tag);
      if (internal && !seen.has(internal)) {
        seen.add(internal);
        languageCodes.push(internal);
      }
    }
    const regionCode = localeRegionOf(locales[0] as any);
    return { languageCodes, regionCode, languageTags };
  } catch {
    return webNavigatorFallback();
  }
}

function webNavigatorFallback(): DeviceLocaleInfo {
  if (Platform.OS === 'web' && typeof navigator !== 'undefined') {
    const raw: string[] = (navigator as any).languages?.length
      ? (navigator as any).languages
      : (navigator as any).language
        ? [(navigator as any).language]
        : [];
    if (raw.length > 0) {
      const seen = new Set<string>();
      const languageCodes: string[] = [];
      for (const tag of raw) {
        const code = tag.split('-')[0]?.toLowerCase() ?? null;
        const internal = bcp47ToInternal(code, tag);
        if (internal && !seen.has(internal)) {
          seen.add(internal);
          languageCodes.push(internal);
        }
      }
      const firstParts = raw[0].split('-');
      const regionCode = firstParts.length > 1 ? firstParts[firstParts.length - 1].toUpperCase() : null;
      return { languageCodes, regionCode, languageTags: raw };
    }
  }
  return { languageCodes: [], regionCode: null, languageTags: [] };
}

/** Convenience: ordered list of device-preferred languages as internal codes. */
export function getDeviceLanguageCodes(): string[] {
  return getDeviceLocale().languageCodes;
}

/**
 * Convenience: the first locale's ISO 3166-1 alpha-2 region code, or null.
 * Usage reporting (§15) sends this value; the language shortlist uses
 * `getDeviceLocation().country` instead.
 */
export function getDeviceCountryCode(): string | null {
  return getDeviceLocale().regionCode;
}

/**
 * Human-readable region name (e.g. "ZA" → "South Africa") for use in the
 * "Based on your phone's language and region (South Africa)" header.
 * Falls back to the raw region code when Intl.DisplayNames is unavailable.
 */
export function getRegionDisplayName(regionCode: string | null): string | null {
  if (!regionCode) return null;
  try {
    if (typeof Intl !== 'undefined' && (Intl as any).DisplayNames) {
      const dn = new (Intl as any).DisplayNames(['en'], { type: 'region' });
      const name = dn.of(regionCode);
      if (name && typeof name === 'string') return name;
    }
  } catch {
    // ignore
  }
  return regionCode;
}
