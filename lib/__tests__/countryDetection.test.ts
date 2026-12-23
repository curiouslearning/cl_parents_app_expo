// Issues #54/#55: the phone's country from a chosen locale region, else its
// time zone, and the region inside the country from the phone's languages.
// Issue #54: every list in lib/localeLanguages.json names only languages the
// app can offer.
import localeMap from '../localeLanguages.json';
import languagesJson from '../../assets/standalone-games/languages.json';
import timeZoneTable from '../timeZoneCountries.json';
import {
  countryForTimeZone,
  guessCountry,
  guessRegion,
  localeRegionOf,
} from '../countryDetection';

const OFFERED = new Set(
  Object.keys((languagesJson as { languages: Record<string, unknown> }).languages),
);
const map = localeMap as unknown as {
  countries: Record<string, string[]>;
  regions: Record<string, Record<string, string[]>>;
  regionByLanguage: Record<string, Record<string, string>>;
  regionalEnglishByCountry: Record<string, string>;
  bcp47ToInternal: Record<string, string>;
};

describe('country from the time zone (issue #55)', () => {
  test.each([
    ['Africa/Johannesburg', 'ZA'],
    ['Africa/Lagos', 'NG'],
    ['Asia/Kolkata', 'IN'],
    ['Asia/Calcutta', 'IN'], // legacy name older Android phones report
    ['Africa/Nairobi', 'KE'],
    ['America/New_York', 'US'],
  ])('%s → %s', (zone, country) => {
    expect(countryForTimeZone(zone)).toBe(country);
  });

  test('an unknown or missing zone gives no country', () => {
    expect(countryForTimeZone('GMT+1')).toBeNull();
    expect(countryForTimeZone(null)).toBeNull();
  });

  test('the time zone wins over the locale region (often a factory "US")', () => {
    expect(guessCountry({ timeZone: 'Africa/Johannesburg', localeRegion: 'US' })).toEqual({
      country: 'ZA',
      source: 'timezone',
    });
  });

  test('a region the owner chose wins over the time zone (#54)', () => {
    expect(
      guessCountry({ timeZone: 'Asia/Calcutta', localeRegion: 'ZA', localeLanguage: 'en-ZA' }),
    ).toEqual({ country: 'ZA', source: 'locale' });
    expect(
      guessCountry({ timeZone: 'Africa/Johannesburg', localeRegion: 'IN', localeLanguage: 'ta-IN' }),
    ).toEqual({ country: 'IN', source: 'locale' });
  });

  test("a language's home region is treated as a factory default", () => {
    expect(
      guessCountry({ timeZone: 'Africa/Dakar', localeRegion: 'FR', localeLanguage: 'fr-FR' }),
    ).toEqual({ country: 'SN', source: 'timezone' });
    expect(
      guessCountry({ timeZone: 'Africa/Lagos', localeRegion: 'GB', localeLanguage: 'en-GB' }),
    ).toEqual({ country: 'NG', source: 'timezone' });
  });

  test('a factory region is still used when the time zone names no country', () => {
    expect(guessCountry({ timeZone: 'UTC', localeRegion: 'US' })).toEqual({
      country: 'US',
      source: 'locale',
    });
  });

  test('the locale region is used when the time zone names no country', () => {
    expect(guessCountry({ timeZone: 'UTC', localeRegion: 'ng' })).toEqual({
      country: 'NG',
      source: 'locale',
    });
  });

  test('nothing known gives null', () => {
    expect(guessCountry({ timeZone: null, localeRegion: null })).toEqual({
      country: null,
      source: null,
    });
  });

  test('the Region comes from the language the parent picked, not the MIUI region', () => {
    // Redmi sold in India, language set to English (South Africa).
    expect(localeRegionOf({ languageTag: 'en-ZA', languageRegionCode: 'ZA', regionCode: 'IN' })).toBe('ZA');
    expect(localeRegionOf({ languageTag: 'zu-ZA', regionCode: 'IN' })).toBe('ZA');
    // Script subtag is skipped; region still found.
    expect(localeRegionOf({ languageTag: 'zh-Hans-CN', regionCode: 'SG' })).toBe('CN');
    // A language with no Region falls back to the phone's region.
    expect(localeRegionOf({ languageTag: 'en', languageRegionCode: 'IN', regionCode: 'IN' })).toBe('IN');
    expect(localeRegionOf({ languageTag: 'hi', regionCode: 'in' })).toBe('IN');
    expect(localeRegionOf({ languageTag: null, regionCode: null })).toBeNull();
    expect(localeRegionOf(null)).toBeNull();
    // With guessCountry: en-ZA on an IN-region Redmi in Asia/Kolkata gives ZA.
    expect(
      guessCountry({
        timeZone: 'Asia/Kolkata',
        localeRegion: localeRegionOf({ languageTag: 'en-ZA', regionCode: 'IN' }),
        localeLanguage: 'en-ZA',
      }).country,
    ).toBe('ZA');
  });

  test('every zone in the table maps to a two-letter country', () => {
    for (const country of Object.values((timeZoneTable as { zones: Record<string, string> }).zones)) {
      expect(country).toMatch(/^[A-Z]{2}$/);
    }
  });
});

describe('region from the phone languages (issue #55)', () => {
  test('a language that belongs to one region names it', () => {
    expect(guessRegion('IN', ['tamil', 'english'])).toBe('IN-TN');
    expect(guessRegion('ZA', ['english', 'isixhosa'])).toBe('ZA-EC');
    expect(guessRegion('NG', ['hausa'])).toBe('NG-NORTH');
  });

  test('a language spoken across regions names none', () => {
    expect(guessRegion('IN', ['hindi', 'english'])).toBeNull();
    expect(guessRegion('ZA', ['english'])).toBeNull();
  });

  test('a country without region lists, or no country, gives no region', () => {
    expect(guessRegion('KE', ['swahili'])).toBeNull();
    expect(guessRegion(null, ['tamil'])).toBeNull();
  });
});

describe('localeLanguages.json data (issue #54)', () => {
  test('every country list names only languages the app can offer', () => {
    const unknown: string[] = [];
    for (const [country, codes] of Object.entries(map.countries)) {
      for (const code of codes) if (!OFFERED.has(code)) unknown.push(`${country}:${code}`);
    }
    expect(unknown).toEqual([]);
  });

  test('every region list names only languages the app can offer', () => {
    const unknown: string[] = [];
    for (const [country, regions] of Object.entries(map.regions)) {
      for (const [region, codes] of Object.entries(regions)) {
        for (const code of codes) if (!OFFERED.has(code)) unknown.push(`${country}/${region}:${code}`);
      }
    }
    expect(unknown).toEqual([]);
  });

  test('regional English packs and locale mappings name offered languages', () => {
    for (const code of Object.values(map.regionalEnglishByCountry)) expect(OFFERED.has(code)).toBe(true);
    for (const code of Object.values(map.bcp47ToInternal)) expect(OFFERED.has(code)).toBe(true);
  });

  test('India, South Africa and Nigeria have region-level lists', () => {
    for (const country of ['IN', 'ZA', 'NG']) {
      expect(Object.keys(map.regions[country] ?? {}).length).toBeGreaterThan(1);
    }
  });

  test('every region list belongs to a country that has a country list', () => {
    for (const country of Object.keys(map.regions)) expect(map.countries[country]).toBeDefined();
  });

  test('every regionByLanguage entry points at a region list and an offered language', () => {
    for (const [country, byLang] of Object.entries(map.regionByLanguage)) {
      for (const [code, region] of Object.entries(byLang)) {
        expect(OFFERED.has(code)).toBe(true);
        expect(map.regions[country]?.[region]).toBeDefined();
        expect(region.startsWith(`${country}-`)).toBe(true);
      }
    }
  });

  test('no list repeats a language', () => {
    const lists = [
      ...Object.values(map.countries),
      ...Object.values(map.regions).flatMap((r) => Object.values(r)),
    ];
    for (const list of lists) expect(new Set(list).size).toBe(list.length);
  });
});
