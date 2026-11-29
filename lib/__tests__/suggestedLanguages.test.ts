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
  // The phone's own language, not in the country list, goes first.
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

test('unknown region: no suggestions, every language once in the remaining list', () => {
  const r = computeSuggestedLanguages(LISTED, null, ['english']);
  expect(r.suggested).toEqual([]);
  expect(r.hideSuggestions).toBe(true);
  expect(r.others).toEqual([...LISTED].sort((a, b) => a.localeCompare(b)));
});
