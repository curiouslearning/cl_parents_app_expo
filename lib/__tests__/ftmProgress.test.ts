import { buildFtmProgressScript, ftmLevelsCompleted, saveFtmProgress } from '../ftmProgress';

describe('ftmLevelsCompleted', () => {
  it('returns 0 for missing progress', () => {
    expect(ftmLevelsCompleted(null)).toBe(0);
    expect(ftmLevelsCompleted(undefined)).toBe(0);
  });

  it('returns 0 for a stored record with zero plays', () => {
    expect(ftmLevelsCompleted({ maxLevel: 0, levelCount: 0 })).toBe(0);
  });

  it('returns 1 after completing level 1 (0-indexed maxLevel 0)', () => {
    expect(ftmLevelsCompleted({ maxLevel: 0, levelCount: 1 })).toBe(1);
  });

  it('returns maxLevel + 1 when there are plays', () => {
    expect(ftmLevelsCompleted({ maxLevel: 24, levelCount: 30 })).toBe(25);
  });

  it('tolerates malformed values', () => {
    expect(ftmLevelsCompleted({ maxLevel: NaN, levelCount: 2 })).toBe(1);
    expect(ftmLevelsCompleted({ levelCount: 3 })).toBe(1);
    expect(ftmLevelsCompleted({ maxLevel: 5 })).toBe(0);
  });
});

describe('saveFtmProgress', () => {
  it('says whether a new level was completed', async () => {
    expect(await saveFtmProgress('zulu', 0, 0, 'kid')).toBe(false); // nothing played
    expect(await saveFtmProgress('zulu', 0, 1, 'kid')).toBe(true); // level 1
    expect(await saveFtmProgress('zulu', 0, 1, 'kid')).toBe(false); // played again
    expect(await saveFtmProgress('zulu', 1, 2, 'kid')).toBe(true); // level 2
    expect(await saveFtmProgress('zulu', 0, 1, 'sibling')).toBe(true); // each child on their own
  });
});

describe('buildFtmProgressScript', () => {
  /** A game page: its own Storage, and the messages it posts to the app. */
  function gamePage() {
    class FakeStorage {
      data = new Map<string, string>();
      getItem(key: string) {
        return this.data.get(key) ?? null;
      }
      setItem(key: string, value: string) {
        this.data.set(key, value);
      }
    }
    const posted: { type: string; lang: string; maxLevel: number; levelCount: number }[] = [];
    const window: Record<string, unknown> = {
      ReactNativeWebView: { postMessage: (m: string) => posted.push(JSON.parse(m)) },
    };
    const localStorage = new FakeStorage();
    const run = (script: string) =>
      new Function('window', 'localStorage', 'Storage', script)(window, localStorage, FakeStorage);
    return { posted, localStorage, run, window };
  }
  const levels = (...n: number[]) => JSON.stringify(n.map((levelNumber) => ({ levelNumber })));
  const KEY = 'cr:kid:afrikaansgamePlayedInfo';

  it('posts a level as soon as the game saves it, with nothing else injected', () => {
    const page = gamePage();
    page.run(buildFtmProgressScript('afrikaans', { childId: 'kid', legacyOwner: false }));
    expect(page.posted).toEqual([{ type: 'ftm_progress', lang: 'afrikaans', maxLevel: 0, levelCount: 0 }]);
    page.localStorage.setItem(KEY, levels(0));
    expect(page.posted[1]).toEqual({ type: 'ftm_progress', lang: 'afrikaans', maxLevel: 0, levelCount: 1 });
    page.localStorage.setItem(KEY, levels(0, 1));
    expect(page.posted[2]).toMatchObject({ maxLevel: 1, levelCount: 2 });
    expect(page.localStorage.getItem(KEY)).toBe(levels(0, 1));
  });

  it('ignores other keys, a sibling and, except for the first child, the old shared key', () => {
    const page = gamePage();
    page.run(buildFtmProgressScript('afrikaans', { childId: 'kid', legacyOwner: false }));
    page.localStorage.setItem('cr:kid:totalStarCount', '5');
    page.localStorage.setItem('cr:sibling:afrikaansgamePlayedInfo', levels(0));
    page.localStorage.setItem('afrikaansgamePlayedInfo', levels(0));
    expect(page.posted).toHaveLength(1);

    const first = gamePage();
    first.run(buildFtmProgressScript('afrikaans', { childId: 'kid', legacyOwner: true }));
    first.localStorage.setItem('afrikaansgamePlayedInfo', levels(0));
    expect(first.posted[1]).toMatchObject({ levelCount: 1 });
  });

  it('reads the old shared key at the start only for the first child, whose own key wins', () => {
    const read = (legacyOwner: boolean, own?: string) => {
      const page = gamePage();
      page.localStorage.setItem('afrikaansgamePlayedInfo', levels(0, 1, 2));
      if (own) page.localStorage.setItem(KEY, own);
      page.run(buildFtmProgressScript('afrikaans', { childId: 'kid', legacyOwner }));
      return page.posted[0].levelCount;
    };
    expect(read(true)).toBe(3);
    expect(read(false)).toBe(0);
    expect(read(true, levels(0))).toBe(1);
  });

  it('watches once however often it is injected, and never breaks the save', () => {
    const page = gamePage();
    const script = buildFtmProgressScript('afrikaans', { childId: 'kid', legacyOwner: false });
    page.run(script);
    page.run(script);
    page.run(script);
    expect(page.posted).toHaveLength(3); // one read per injection
    page.localStorage.setItem(KEY, levels(0));
    expect(page.posted).toHaveLength(4); // one per save

    page.window.ReactNativeWebView = undefined;
    page.localStorage.setItem(KEY, levels(0, 1));
    expect(page.localStorage.getItem(KEY)).toBe(levels(0, 1));
  });
});
