import {
  MAX_CHOSEN_LANGUAGES,
  choicesFromSlots,
  planLanguageSave,
  runSlotChanges,
  sameSelection,
  toggleLanguageChoice,
  type LanguageChoice,
} from '../languageChoices';
import type { ManifestSlotSelection } from '../manifestSlots';

const sel = (
  id: string,
  delivery: 'remote' | 'preloaded' = 'remote',
): ManifestSlotSelection => ({
  manifestId: id,
  type: 'language',
  displayName: id,
  langCode: id,
  language: id,
  delivery,
  source: 'PUBLIC',
});
const choice = (id: string): LanguageChoice => ({ label: id, selection: sel(id) });
const ids = (list: LanguageChoice[]) => list.map((c) => c.label);

describe('ticking languages', () => {
  test('at most three', () => {
    expect(MAX_CHOSEN_LANGUAGES).toBe(3);
  });

  test('taps add in order, a second tap removes', () => {
    let list: LanguageChoice[] = [];
    list = toggleLanguageChoice(list, choice('zu'));
    list = toggleLanguageChoice(list, choice('xh'));
    expect(ids(list)).toEqual(['zu', 'xh']);
    list = toggleLanguageChoice(list, choice('zu'));
    expect(ids(list)).toEqual(['xh']);
  });

  test('a fourth language is ignored', () => {
    let list = ['a', 'b', 'c'].map(choice);
    list = toggleLanguageChoice(list, choice('d'));
    expect(ids(list)).toEqual(['a', 'b', 'c']);
  });

  test('the pre-loaded and the downloaded copy are different choices', () => {
    expect(sameSelection(sel('en', 'preloaded'), sel('en', 'remote'))).toBe(false);
    expect(sameSelection(sel('en'), sel('en'))).toBe(true);
    expect(sameSelection(null, sel('en'))).toBe(false);
  });

  test('the slots give the ticked list, first slot first', () => {
    const list = choicesFromSlots(
      { primary: sel('zu'), secondary: null, tertiary: sel('af') },
      (s) => s.displayName,
    );
    expect(ids(list)).toEqual(['zu', 'af']);
  });
});

describe('saving the ticked languages', () => {
  const slots = (p: string | null, s: string | null, t: string | null) => ({
    primary: p ? sel(p) : null,
    secondary: s ? sel(s) : null,
    tertiary: t ? sel(t) : null,
  });

  test('nothing changed: no steps', () => {
    expect(planLanguageSave(slots('zu', 'xh', null), [sel('zu'), sel('xh')])).toEqual({
      changes: [],
      added: [],
      removed: [],
    });
  });

  test('adding fills the next empty slot, with nothing removed', () => {
    const plan = planLanguageSave(slots('zu', null, null), [sel('zu'), sel('ta')]);
    expect(plan.changes).toEqual([{ kind: 'secondary', selection: sel('ta') }]);
    expect(plan.added).toEqual([sel('ta')]);
    expect(plan.removed).toEqual([]);
  });

  test('adding two at once fills both slots in tick order', () => {
    const plan = planLanguageSave(slots('zu', null, null), [sel('zu'), sel('af'), sel('xh')]);
    expect(plan.changes).toEqual([
      { kind: 'secondary', selection: sel('af') },
      { kind: 'tertiary', selection: sel('xh') },
    ]);
  });

  test('removing the second moves the third up, set before cleared', () => {
    const plan = planLanguageSave(slots('zu', 'xh', 'af'), [sel('zu'), sel('af')]);
    expect(plan.changes).toEqual([
      { kind: 'secondary', selection: sel('af') },
      { kind: 'tertiary', selection: null },
    ]);
    expect(plan.removed).toEqual([sel('xh')]);
  });

  test('removing the first moves the others up', () => {
    const plan = planLanguageSave(slots('zu', 'xh', null), [sel('xh')]);
    expect(plan.changes).toEqual([
      { kind: 'primary', selection: sel('xh') },
      { kind: 'secondary', selection: null },
    ]);
  });

  test('replacing the second: the third moves up, the new one goes last', () => {
    const plan = planLanguageSave(slots('zu', 'xh', 'af'), [sel('zu'), sel('ta'), sel('af')]);
    expect(plan.changes).toEqual([
      { kind: 'secondary', selection: sel('af') },
      { kind: 'tertiary', selection: sel('ta') },
    ]);
    expect(plan.added).toEqual([sel('ta')]);
    expect(plan.removed).toEqual([sel('xh')]);
  });

  test('an empty list changes nothing (at least one language stays)', () => {
    expect(planLanguageSave(slots('zu', null, null), []).changes).toEqual([]);
  });
});

describe('runSlotChanges', () => {
  const changes = [
    { kind: 'secondary' as const, selection: sel('zu') },
    { kind: 'tertiary' as const, selection: null },
  ];

  test('runs in order, numbers only the downloads and clears the step', async () => {
    const log: string[] = [];
    await runSlotChanges(
      changes,
      async (kind, selection) => void log.push(`${kind}:${selection?.manifestId ?? '-'}`),
      (step) => log.push(step ? `${step.index}/${step.total} ${step.name}` : 'no step'),
    );
    expect(log).toEqual(['1/1 zu', 'secondary:zu', 'no step', 'tertiary:-', 'no step']);
  });

  test('stops at the first failure and clears the step', async () => {
    const showStep = jest.fn();
    const replace = jest.fn().mockRejectedValue(new Error('no internet'));
    await expect(runSlotChanges(changes, replace, showStep)).rejects.toThrow('no internet');
    expect(replace).toHaveBeenCalledTimes(1);
    expect(showStep).toHaveBeenLastCalledWith(null);
  });
});
