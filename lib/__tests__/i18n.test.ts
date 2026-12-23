import { t, tn, setLocaleOverride, getLocale, allKeys, missingKeys, SUPPORTED_LOCALES } from '../i18n';
import { __setStudyVariantForTests, isStudyBuild } from '../study';

afterEach(() => {
  setLocaleOverride(null);
  __setStudyVariantForTests(undefined);
});

describe('i18n', () => {
  it('defaults to English outside a study build', () => {
    expect(isStudyBuild()).toBe(false);
    expect(getLocale()).toBe('en');
    expect(t('app.title')).toBe('Curious Reader');
  });

  it('interpolates params and pluralises', () => {
    expect(t('download.appOf', { x: 2, n: 7 })).toBe('Games and books: 2 of 7');
    expect(t('coach.added', { name: 'Amina' })).toBe('Amina is now your coach.');
    // No string needs a plural today; tn() falls back to the plain key.
    expect(tn('children.childN', 1)).toBe('Child 1');
    expect(tn('children.childN', 3)).toBe('Child 3');
  });

  it('falls back to English, then to the key', () => {
    setLocaleOverride('hausa');
    expect(getLocale()).toBe('hausa');
    // Every key resolves to *something* non-empty in every locale.
    for (const k of allKeys()) expect(t(k).length).toBeGreaterThan(0);
    expect(t('no.such.key')).toBe('no.such.key');
  });

  it('uses the study variant langCode as the locale', () => {
    __setStudyVariantForTests({
      lang: 'french',
      package: 'org.curiouslearningparent.study.french',
      appName: 'x',
      manifest: 'French',
      country: 'SN',
      dialCode: '+221',
      bcp47: 'fr-SN',
      studyId: 'wb2026',
    });
    expect(isStudyBuild()).toBe(true);
    expect(getLocale()).toBe('french');
  });

  // The English table is what translators work from (features doc P4). These
  // are our own words, which a parent does not use and which translate badly.
  it('keeps the agreed plain wording in English', () => {
    setLocaleOverride(null);
    const banned =
      /Lit Coach|pre-?loaded|\bcontent\b|\bapps\b|avatar|onboarding|synced|\bprimary\b|\bsecondary\b|\bmin\b|Are you sure\?.+|Retry|Abort/i;
    const offenders = allKeys().filter((k) => banned.test(t(k)));
    expect(offenders).toEqual([]);
  });

  // UISPEC S8.8: short strings translate better and leave room for languages
  // that run longer than English. These limits apply to every new string.
  it('keeps every English string short', () => {
    setLocaleOverride(null);
    const tooLong = allKeys().filter((k) => {
      const text = t(k).trim();
      const sentences = text.split(/(?<=[.?!])\s+/).filter(Boolean);
      const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
      if (sentences.length > 2) return true;
      if (sentences.some((s) => words(s) > 15)) return true;
      const isLabel = !/[.?!]$/.test(text);
      return isLabel && words(text) > 6;
    });
    expect(tooLong).toEqual([]);
  });

  it('every study locale table is complete', () => {
    for (const loc of SUPPORTED_LOCALES) {
      if (loc === 'en') continue;
      expect({ locale: loc, missing: missingKeys(loc) }).toEqual({ locale: loc, missing: [] });
    }
  });
});
