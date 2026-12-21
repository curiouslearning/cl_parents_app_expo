// Issue #54: every list in lib/localeLanguages.json names only languages the
// app can offer, and India, South Africa and Nigeria have region lists.
import localeMap from '../localeLanguages.json';
import languagesJson from '../../assets/standalone-games/languages.json';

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
