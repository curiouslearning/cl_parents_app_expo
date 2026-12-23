import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  CHILD_LANGUAGES_KEY,
  childLanguageChoice,
  loadChildLanguages,
  parseChildLanguages,
  saveChildLanguages,
  seedChildLanguages,
  slotForChildLanguage,
} from '../childLanguages';
import type { ManifestSlotSelection } from '../manifestSlots';

const store = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: jest.fn(), setItem: jest.fn() },
}));

beforeEach(() => {
  store.clear();
  (AsyncStorage.getItem as jest.Mock).mockImplementation(async (k: string) => store.get(k) ?? null);
  (AsyncStorage.setItem as jest.Mock).mockImplementation(async (k: string, v: string) => {
    store.set(k, v);
  });
});

const sel = (
  id: string,
  source: 'PUBLIC' | 'CMS' = 'PUBLIC',
  displayName = id,
): ManifestSlotSelection => ({
  manifestId: id,
  type: 'language',
  displayName,
  langCode: id,
  language: id,
  delivery: 'remote',
  source,
});
const slots = (
  primary: ManifestSlotSelection | null,
  secondary: ManifestSlotSelection | null = null,
  tertiary: ManifestSlotSelection | null = null,
) => ({ primary, secondary, tertiary });

const english = sel('english');
const tamil = sel('tamil');
const telugu = sel('telugu');

describe('the slot a child plays in', () => {
  test('four children can play in three different languages', () => {
    const now = slots(english, tamil, telugu);
    const chosen = [tamil, english, telugu, tamil].map(childLanguageChoice);
    expect(chosen.map((c) => slotForChildLanguage(c, now))).toEqual([
      'secondary',
      'primary',
      'tertiary',
      'secondary',
    ]);
  });

  test('a child with no choice plays in the first language', () => {
    expect(slotForChildLanguage(undefined, slots(english, tamil))).toBe('primary');
  });

  test('the choice follows a language that moves to another slot', () => {
    const choice = childLanguageChoice(telugu);
    expect(slotForChildLanguage(choice, slots(english, tamil, telugu))).toBe('tertiary');
    expect(slotForChildLanguage(choice, slots(english, telugu))).toBe('secondary');
    expect(slotForChildLanguage(choice, slots(telugu))).toBe('primary');
  });

  test('a removed language falls back to the first one', () => {
    expect(slotForChildLanguage(childLanguageChoice(tamil), slots(english, telugu))).toBe('primary');
  });

  test('the same manifest in the same bucket wins over the other bucket', () => {
    const cms = sel('tamil', 'CMS');
    expect(slotForChildLanguage(childLanguageChoice(cms), slots(tamil, cms))).toBe('secondary');
    expect(slotForChildLanguage(childLanguageChoice(cms), slots(english, tamil))).toBe('secondary');
  });

  test('a republished language with a new manifest id is found by name', () => {
    const old = childLanguageChoice(sel('tamil-1', 'PUBLIC', 'Tamil'));
    expect(slotForChildLanguage(old, slots(english, sel('tamil-2', 'PUBLIC', 'Tamil')))).toBe(
      'secondary',
    );
  });
});

describe('first start with per-child languages', () => {
  test("every child keeps the phone's one language", () => {
    const now = slots(english, tamil);
    const seeded = seedChildLanguages(['a', 'b'], 'secondary', now);
    expect(slotForChildLanguage(seeded.a, now)).toBe('secondary');
    expect(slotForChildLanguage(seeded.b, now)).toBe('secondary');
  });

  test('nothing is stored for the first language', () => {
    expect(seedChildLanguages(['a'], 'primary', slots(english, tamil))).toEqual({});
    expect(seedChildLanguages(['a'], 'tertiary', slots(english, tamil))).toEqual({});
  });
});

describe('storage', () => {
  test('choices survive a restart; quick changes keep the last one', async () => {
    void saveChildLanguages({ a: childLanguageChoice(english) });
    await saveChildLanguages({ a: childLanguageChoice(tamil), b: childLanguageChoice(telugu) });
    expect(await loadChildLanguages()).toEqual({
      a: childLanguageChoice(tamil),
      b: childLanguageChoice(telugu),
    });
  });

  test('nothing stored is not the same as an empty list', async () => {
    expect(await loadChildLanguages()).toBeNull();
    store.set(CHILD_LANGUAGES_KEY, '{}');
    expect(await loadChildLanguages()).toEqual({});
  });

  test('unreadable text and bad entries are ignored', () => {
    expect(parseChildLanguages('not json')).toBeNull();
    expect(parseChildLanguages('[]')).toBeNull();
    expect(parseChildLanguages('{"a":null,"b":{"displayName":"Tamil"}}')).toEqual({
      b: { manifestId: null, source: 'PUBLIC', displayName: 'Tamil' },
    });
  });
});
