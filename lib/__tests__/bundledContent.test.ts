// Unit tests for the bundled-content stale-fallback pruning.
//
// `pruneStaleBundledFallbackApps` removes games-index fallback entries for
// APK-baked languages that are missing from the bundled-content index (they
// were demoted in the CMS after the games-index snapshot was taken). Both the
// bundled index and the platform gate are module-eval-time constants, so each
// case re-imports the module with mocks (jest.isolateModules + jest.doMock).

import type { WebApp } from '../types';

type Mod = typeof import('../bundledContent');

const BAKED_INDEX = {
  generatedAt: '2026-07-29T00:00:00.000Z',
  baseUrl: 'https://example.test',
  languages: ['English - US'],
  engines: { ftm: { corePackId: 'core-1' } },
  apps: [
    {
      appId: 1,
      engine: 'ftm',
      langCode: 'english',
      bookSlug: null,
      language: 'English - US',
      title: 'Feed The Monster — English',
      packIds: ['core-1', 'lang-en-1'],
    },
    {
      appId: 2,
      engine: 'crwp',
      langCode: 'english',
      bookSlug: 'lets-fly',
      language: 'English - US',
      title: 'CRWP — lets-fly — English',
      packIds: ['crwp-core-1', 'book-1', 'lang-en-2'],
    },
  ],
};

function app(partial: Partial<WebApp> & Pick<WebApp, 'appId' | 'title'>): WebApp {
  return {
    appUrl: 'https://example.test/game',
    appIconUrl: '',
    language: 'English - US',
    languageInEnglishName: 'English',
    ...partial,
  } as WebApp;
}

const BAKED_FTM = app({ appId: 1, title: 'FTM EN', engine: 'ftm', langCode: 'english', bookSlug: null });
const BAKED_BOOK = app({ appId: 2, title: 'lets-fly', engine: 'crwp', langCode: 'english', bookSlug: 'lets-fly' });
const STALE_BOOK = app({ appId: 3, title: 'demoted book', engine: 'crwp', langCode: 'english', bookSlug: 'colours-level-2' });
const NON_CACHEABLE = app({ appId: 4, title: 'online only', engine: 'crwp', langCode: 'english', bookSlug: 'live-thing', cacheable: false });
const OTHER_LANG = app({ appId: 5, title: 'FTM ES', engine: 'ftm', langCode: 'spanish', bookSlug: null, language: 'Español' });

function loadModule(opts: { android: boolean; index?: unknown }): Mod {
  let mod!: Mod;
  jest.isolateModules(() => {
    jest.doMock('react-native', () => ({ Platform: { OS: opts.android ? 'android' : 'ios' } }));
    jest.doMock('expo-constants', () => ({ executionEnvironment: 'standalone' }));
    jest.doMock('../serverFreeMode', () => ({ isServerFreeMode: () => true }));
    jest.doMock('../../assets/bundled-content/index.json', () => opts.index ?? BAKED_INDEX);
    mod = require('../bundledContent') as Mod;
  });
  return mod;
}

afterEach(() => {
  jest.resetModules();
});

describe('pruneStaleBundledFallbackApps', () => {
  const ALL = [BAKED_FTM, BAKED_BOOK, STALE_BOOK, NON_CACHEABLE, OTHER_LANG];

  it('drops cacheable apps of a baked language that are missing from the bake', () => {
    const { pruneStaleBundledFallbackApps } = loadModule({ android: true });
    const pruned = pruneStaleBundledFallbackApps(ALL);
    expect(pruned.map((a) => a.appId)).toEqual([1, 2, 4, 5]);
  });

  it('keeps non-cacheable apps and apps of non-baked languages', () => {
    const { pruneStaleBundledFallbackApps } = loadModule({ android: true });
    const pruned = pruneStaleBundledFallbackApps(ALL);
    expect(pruned).toContain(NON_CACHEABLE);
    expect(pruned).toContain(OTHER_LANG);
  });

  it('is a no-op on non-bundled platforms', () => {
    const { pruneStaleBundledFallbackApps } = loadModule({ android: false });
    expect(pruneStaleBundledFallbackApps(ALL)).toEqual(ALL);
  });

  it('is a no-op when no languages were baked', () => {
    const { pruneStaleBundledFallbackApps } = loadModule({
      android: true,
      index: { ...BAKED_INDEX, languages: [], apps: [] },
    });
    expect(pruneStaleBundledFallbackApps(ALL)).toEqual(ALL);
  });

  it('unblocks isLanguageFullyBundled after pruning stale entries', () => {
    const { pruneStaleBundledFallbackApps, isLanguageFullyBundled } = loadModule({ android: true });
    // Stale entry present → gate fails; after pruning → gate passes.
    expect(isLanguageFullyBundled('English - US', ALL)).toBe(false);
    const pruned = pruneStaleBundledFallbackApps(ALL);
    expect(isLanguageFullyBundled('English - US', pruned)).toBe(true);
  });
});
