// Suggested languages on the language screen: the list a parent picks from
// uses the content server's display names ("English", "Zulu", "Setswana"),
// which often differ from the bundled tagIds ("English - US", "isiZulu",
// "Tswana"). Suggestions must match on any known name and come back in the
// list's own spelling.

// deviceLocale imports expo-localization (ESM, native-only); the pure function
// under test takes the locale as arguments, so a stub is enough.
jest.mock('expo-localization', () => ({ getLocales: () => [] }), { virtual: true });

import { computeSuggestedLanguages } from '../useSuggestedLanguages';

const LISTED = ['Afrikaans', 'English', 'SAenglish', 'Setswana', 'Swahili', 'Zulu', 'isiXhosa'];

test('a language listed under its display name is still suggested', () => {
  const r = computeSuggestedLanguages(LISTED, 'ZA', ['swahili']);
  expect(r.hideSuggestions).toBe(false);
  // The phone's UI language, not in the country list, goes first.
  expect(r.suggested[0]).toBe('Swahili');
  expect(r.suggested).toEqual(expect.arrayContaining(['Zulu', 'Setswana', 'isiXhosa', 'Afrikaans']));
});

test('suggested and remaining lists never overlap and together cover the list', () => {
  const r = computeSuggestedLanguages(LISTED, 'ZA', ['english']);
  expect(r.suggested.filter((l) => r.others.includes(l))).toEqual([]);
  expect([...r.suggested, ...r.others].sort()).toEqual([...LISTED].sort());
});

test('a list using tagIds keeps working', () => {
  const r = computeSuggestedLanguages(['English - US', 'isiZulu', 'Kiswahili'], 'KE', ['swahili']);
  expect(r.suggested[0]).toBe('Kiswahili');
});

test('unknown country: only the supported UI language is suggested', () => {
  const r = computeSuggestedLanguages(LISTED, null, ['english']);
  expect(r.suggested).toEqual(['English']);
  expect(r.hideSuggestions).toBe(false);
  expect([...r.suggested, ...r.others].sort()).toEqual([...LISTED].sort());
});

test('unknown country and no supported UI language: no suggestions, every language once', () => {
  const r = computeSuggestedLanguages(LISTED, null, ['georgian']);
  expect(r.suggested).toEqual([]);
  expect(r.hideSuggestions).toBe(true);
  expect(r.others).toEqual([...LISTED].sort((a, b) => a.localeCompare(b)));
});

// Issue #53: the short list is the phone's UI language (when supported), then
// the country's — or the region's — languages, then "See all languages".
describe('first-open short list (issue #53)', () => {
  const ZA_LISTED = [
    'Afrikaans', 'English', 'SAenglish', 'Setswana', 'Swahili', 'Zulu', 'isiXhosa',
    'Sesotho', 'Sepedi', 'Xitsonga', 'Tshivenda', 'siSwati', 'isiNdebele', 'Hindi',
  ];

  test('supported UI language comes first, then the country list', () => {
    const r = computeSuggestedLanguages(ZA_LISTED, 'ZA', ['zulu', 'english']);
    expect(r.suggested[0]).toBe('Zulu');
    expect(r.suggested).toEqual(expect.arrayContaining(['Afrikaans', 'isiXhosa', 'Setswana']));
    expect(r.suggested.filter((l) => l === 'Zulu')).toHaveLength(1);
    expect(r.region).toBeNull();
  });

  test('an English UI in South Africa leads with the South African English pack', () => {
    const r = computeSuggestedLanguages(ZA_LISTED, 'ZA', ['english']);
    expect(r.suggested[0]).toBe('SAenglish');
    expect(r.suggested).not.toContain('English');
  });

  test('unsupported UI language: only the country list (then See all)', () => {
    const r = computeSuggestedLanguages(ZA_LISTED, 'ZA', ['georgian']);
    expect(r.suggested[0]).toBe('SAenglish');
    expect(r.suggested).not.toContain('Hindi');
    expect(r.others).toContain('Hindi');
    expect(r.others).toContain('English');
  });

  test('a country with a region-level list uses the region list', () => {
    const r = computeSuggestedLanguages(ZA_LISTED, 'ZA', ['isixhosa'], { region: 'ZA-EC' });
    expect(r.region).toBe('ZA-EC');
    expect(r.suggested).toEqual(['isiXhosa', 'SAenglish', 'Afrikaans', 'Sesotho']);
  });

  test('an unknown region falls back to the country list', () => {
    const r = computeSuggestedLanguages(ZA_LISTED, 'ZA', ['isixhosa'], { region: 'ZA-XX' });
    expect(r.region).toBeNull();
    expect(r.suggested.length).toBeGreaterThan(4);
  });

  test('"See all languages" content: suggested and others cover every language', () => {
    const r = computeSuggestedLanguages(ZA_LISTED, 'ZA', ['zulu'], { region: 'ZA-KZN' });
    expect([...r.suggested, ...r.others].sort()).toEqual([...ZA_LISTED].sort());
  });

  test('web hides the short list', () => {
    const r = computeSuggestedLanguages(ZA_LISTED, 'ZA', ['zulu'], { isWeb: true });
    expect(r.hideSuggestions).toBe(true);
    expect(r.suggested).toEqual([]);
  });
});
