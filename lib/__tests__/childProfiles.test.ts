/** Child profiles (DEVSPEC §7A, §10.4; TESTSPEC §3.21). */
import {
  MAX_CHILDREN,
  CHILDREN_KEY,
  CHILD_STATS_KEY,
  addChildTo,
  removeChildFrom,
  addPlaySecondsTo,
  addSessionTo,
  addAppUsageTo,
  availableAvatarIds,
  childName,
  childNumber,
  cleanChildName,
  renameChildIn,
  MAX_CHILD_NAME_LENGTH,
  emptyStats,
  firstChildId,
  liveChildren,
  moodFor,
  removedChildren,
  statsFor,
  weekSecondsFor,
  type ChildState,
} from '../childProfiles';
import { withChildLaunchParams } from '../childLaunch';
import { buildFtmProgressScript, ftmProgressKey } from '../ftmProgress';

const NOW = new Date(2026, 10, 16, 12, 0, 0); // Monday 2026-11-16
const day = (offset: number): string => {
  const d = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() - offset);
  return `${d.getFullYear()}-${`${d.getMonth() + 1}`.padStart(2, '0')}-${`${d.getDate()}`.padStart(2, '0')}`;
};

function oneChild(): ChildState {
  return {
    children: [{ id: 'A', avatarId: 'a01', createdAt: '2026-01-01T00:00:00.000Z' }],
    activeChildId: 'A',
    stats: { A: emptyStats() },
  };
}

function withChildren(n: number): ChildState {
  let s = oneChild();
  const ids = ['B', 'C', 'D', 'E'];
  for (let i = 0; i < n - 1; i += 1) {
    const r = addChildTo(s, `a0${i + 2}`, ids[i], NOW);
    if (!r.ok) throw new Error('setup');
    s = r.state;
  }
  return s;
}

describe('add child', () => {
  it('adds up to the cap and rejects a fifth', () => {
    const four = withChildren(MAX_CHILDREN);
    expect(liveChildren(four)).toHaveLength(4);
    expect(addChildTo(four, 'a09', 'Z', NOW)).toEqual({ ok: false, reason: 'cap' });
  });

  it('rejects an avatar a live child already uses', () => {
    expect(addChildTo(oneChild(), 'a01', 'B', NOW)).toEqual({ ok: false, reason: 'avatar-taken' });
  });

  it('starts the new child with empty stats and leaves the active child alone', () => {
    const r = addChildTo(oneChild(), 'a02', 'B', NOW);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.activeChildId).toBe('A');
    expect(statsFor(r.state, 'B')).toEqual(emptyStats());
    expect(r.child.createdAt).toBe(NOW.toISOString());
  });

  it('offers only avatars no live child holds, and frees a removed child\'s avatar', () => {
    const two = withChildren(2); // a01, a02
    const all = ['a01', 'a02', 'a03'];
    expect(availableAvatarIds(two, all)).toEqual(['a03']);
    const removed = removeChildFrom(two, 'B', NOW);
    if (!removed.ok) throw new Error('remove');
    expect(availableAvatarIds(removed.state, all)).toEqual(['a02', 'a03']);
    expect(addChildTo(removed.state, 'a02', 'F', NOW).ok).toBe(true);
  });
});

describe('remove child', () => {
  it('refuses to remove the last live child', () => {
    expect(removeChildFrom(oneChild(), 'A', NOW)).toEqual({ ok: false, reason: 'last-child' });
  });

  it('stamps removedAt, keeps the profile and its stats, and does not count toward the cap', () => {
    let s = addPlaySecondsTo(withChildren(4), 'B', 300, day(1));
    const r = removeChildFrom(s, 'B', NOW);
    if (!r.ok) throw new Error('remove');
    s = r.state;
    expect(liveChildren(s).map((c) => c.id)).toEqual(['A', 'C', 'D']);
    expect(removedChildren(s)).toHaveLength(1);
    expect(removedChildren(s)[0].removedAt).toBe(NOW.toISOString());
    expect(statsFor(s, 'B').playSeconds).toBe(300); // kept on the device
    expect(addChildTo(s, 'a09', 'Z', NOW).ok).toBe(true); // a slot opened up
    expect(removeChildFrom(s, 'B', NOW)).toEqual({ ok: false, reason: 'not-found' });
  });

  it('activates the first remaining child when the active one is removed', () => {
    const s = { ...withChildren(3), activeChildId: 'B' };
    const r = removeChildFrom(s, 'B', NOW);
    expect(r.ok && r.state.activeChildId).toBe('A');
    const first = removeChildFrom({ ...withChildren(3), activeChildId: 'A' }, 'A', NOW);
    expect(first.ok && first.state.activeChildId).toBe('B');
  });

  it('the legacy owner stays the oldest profile even after it is removed', () => {
    const r = removeChildFrom(withChildren(2), 'A', NOW);
    if (!r.ok) throw new Error('remove');
    expect(firstChildId(r.state)).toBe('A');
  });
});

describe('per-child stats', () => {
  it('records play, sessions and app usage on one child only', () => {
    let s = withChildren(2);
    s = addPlaySecondsTo(s, 'B', 120, day(0));
    s = addSessionTo(s, 'B', day(0));
    s = addAppUsageTo(s, 'B', 7, 'FTM', 90, 0, 1000);
    s = addAppUsageTo(s, 'B', 7, 'FTM', 0, 1, 2000);
    expect(statsFor(s, 'B')).toEqual({
      playSeconds: 120,
      sessions: 1,
      usageByDay: { [day(0)]: { seconds: 120, sessions: 1 } },
      appUsage: { 7: { appId: 7, title: 'FTM', totalSeconds: 90, sessions: 1, lastUsed: 2000 } },
    });
    expect(statsFor(s, 'A')).toEqual(emptyStats());
  });

  it('derives mood per child from that child\'s own play', () => {
    let s = withChildren(3);
    s = addPlaySecondsTo(s, 'A', 60, day(0));
    s = addPlaySecondsTo(s, 'B', 60, day(2));
    s = addPlaySecondsTo(s, 'C', 60, day(3));
    expect(moodFor(s.stats.A, NOW)).toBe('excited');
    expect(moodFor(s.stats.B, NOW)).toBe('impatient');
    expect(moodFor(s.stats.C, NOW)).toBe('sleepy');
    expect(moodFor(undefined, NOW)).toBe('sleepy');
  });

  it('builds a Monday-based week for one child', () => {
    // NOW is a Monday: today is index 0, yesterday is last week.
    let s = addPlaySecondsTo(oneChild(), 'A', 600, day(0));
    s = addPlaySecondsTo(s, 'A', 999, day(1));
    expect(weekSecondsFor(s.stats.A, NOW)).toEqual({
      total: 600,
      perDay: [600, 0, 0, 0, 0, 0, 0],
      todayIndex: 0,
    });
  });
});

describe('launch URL', () => {
  const child = { childId: 'abc-123', legacyOwner: false };

  it('adds cr_child_id to remote, local and bundled URLs and keeps cr_user_id', () => {
    expect(withChildLaunchParams('https://x.org/?cr_lang=en&cr_user_id=DEV', child)).toBe(
      'https://x.org/?cr_lang=en&cr_user_id=DEV&cr_child_id=abc-123',
    );
    expect(
      withChildLaunchParams('file:///data/cr-offline/engines/ftm/index.html?cr_lang=en&cr_user_id=DEV', child),
    ).toBe('file:///data/cr-offline/engines/ftm/index.html?cr_lang=en&cr_user_id=DEV&cr_child_id=abc-123');
    expect(withChildLaunchParams('file:///android_asset/bundled/ftm/index.html', child)).toBe(
      'file:///android_asset/bundled/ftm/index.html?cr_child_id=abc-123',
    );
  });

  it('adds cr_legacy_owner=1 only for the first child, and replaces stale values', () => {
    const owner = { childId: 'first', legacyOwner: true };
    expect(withChildLaunchParams('https://x.org/?a=1', owner)).toBe(
      'https://x.org/?a=1&cr_child_id=first&cr_legacy_owner=1',
    );
    expect(
      withChildLaunchParams('https://x.org/?cr_child_id=old&cr_legacy_owner=1&a=1#h', child),
    ).toBe('https://x.org/?a=1&cr_child_id=abc-123#h');
  });

  it('leaves the URL alone with no child', () => {
    expect(withChildLaunchParams('https://x.org/?a=1', null)).toBe('https://x.org/?a=1');
  });
});

describe('FTM progress per child', () => {
  it('keys saved progress by child, legacy key without one', () => {
    expect(ftmProgressKey('english')).toBe('@ftm_progress_english');
    expect(ftmProgressKey('english', 'A')).toBe('@ftm_progress_A_english');
  });

  it('scrapes the namespaced key; the legacy key only for the legacy owner', () => {
    const owner = buildFtmProgressScript('english', { childId: 'A', legacyOwner: true });
    const other = buildFtmProgressScript('english', { childId: 'B', legacyOwner: false });
    expect(owner).toContain('"cr:A:englishgamePlayedInfo"');
    expect(owner).toContain(`legacyKey = "english" + 'gamePlayedInfo'`);
    expect(other).toContain('"cr:B:englishgamePlayedInfo"');
    expect(other).toContain('legacyKey = null');
    expect(buildFtmProgressScript('english')).toContain(`legacyKey = "english" + 'gamePlayedInfo'`);
  });
});

describe('store: migration of the pre-R-22 implicit child', () => {
  // The AsyncStorage mock keeps its data in module scope, so the store module
  // and the test must share one module registry: reset, then require both.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let AsyncStorage: any;
  const fresh = (): typeof import('../childProfiles') => {
    jest.resetModules();
    AsyncStorage = require('@react-native-async-storage/async-storage').default;
    return require('../childProfiles') as typeof import('../childProfiles');
  };
  beforeEach(() => {
    fresh();
    AsyncStorage.__reset();
  });

  it('creates profile #1 with the existing id, avatar, stats and FTM progress — once', async () => {
    await AsyncStorage.multiSet([
      ['@cr_child_id_v1', 'existing-child'],
      ['@cr_child_avatar_v1', 'a03'],
      ['@cr_child_play_seconds_v1', '1234'],
      ['@cr_child_sessions_v1', '9'],
      ['@cr_child_usage_by_day_v1', JSON.stringify({ '2026-11-01': { seconds: 600, sessions: 2 } })],
      // The real key app versions up to 1.2.0 wrote (AppContext APP_USAGE_KEY).
      ['@curious_reader_app_usage', JSON.stringify({ 7: { appId: 7, title: 'FTM', totalSeconds: 500, sessions: 3, lastUsed: 1 } })],
      ['@cr_date_of_install_v1', '2026-09-01T10:00:00.000Z'],
      ['@ftm_progress_english', JSON.stringify({ maxLevel: 2, levelCount: 3 })],
    ]);
    const mod = require('../childProfiles') as typeof import('../childProfiles');
    const s = await mod.loadChildState();
    expect(s.children).toEqual([
      { id: 'existing-child', avatarId: 'a03', createdAt: '2026-09-01T10:00:00.000Z' },
    ]);
    expect(s.activeChildId).toBe('existing-child');
    expect(s.stats['existing-child'].playSeconds).toBe(1234);
    expect(s.stats['existing-child'].sessions).toBe(9);
    expect(s.stats['existing-child'].appUsage[7].totalSeconds).toBe(500);
    expect(await AsyncStorage.getItem('@ftm_progress_existing-child_english')).toBe(
      JSON.stringify({ maxLevel: 2, levelCount: 3 }),
    );

    // Second launch: loads what was stored, does not migrate again.
    await AsyncStorage.setItem('@cr_child_play_seconds_v1', '999999');
    const kept = JSON.stringify(await AsyncStorage.multiGet(await AsyncStorage.getAllKeys()));
    const again = fresh();
    await AsyncStorage.multiSet(JSON.parse(kept));
    const s2 = await again.loadChildState();
    expect(s2.children).toHaveLength(1);
    expect(s2.stats['existing-child'].playSeconds).toBe(1234);
  });

  it('gives a fresh install one child with a new id distinct from cr_user_id', async () => {
    await AsyncStorage.setItem('@curious_reader_cr_user_id', 'device-id');
    const mod = require('../childProfiles') as typeof import('../childProfiles');
    const s = await mod.loadChildState();
    expect(s.children).toHaveLength(1);
    expect(s.children[0].id).toMatch(/^[0-9a-f-]{36}$/);
    expect(s.children[0].id).not.toBe('device-id');
    expect(await AsyncStorage.getItem('@cr_child_id_v1')).toBe(s.children[0].id);
  });

  it('add / switch / remove persist, and stats follow the active child', async () => {
    const mod = require('../childProfiles') as typeof import('../childProfiles');
    const s0 = await mod.loadChildState();
    const first = s0.children[0].id;
    await mod.setChildAvatar(first, 'a01');
    const added = await mod.addChild('a02');
    if (!added.ok) throw new Error('add');
    expect((await mod.addChild('a02')).ok).toBe(false);

    await mod.setActiveChild(added.child.id);
    expect(await AsyncStorage.getItem('@cr_child_id_v1')).toBe(added.child.id);
    mod.recordChildPlaySeconds(60, '2026-11-16');
    mod.recordChildSession('2026-11-16');
    const st = mod.getChildState()!;
    expect(st.stats[added.child.id].playSeconds).toBe(60);
    expect(st.stats[first].playSeconds).toBe(0);

    const removed = await mod.removeChild(added.child.id);
    expect(removed.ok).toBe(true);
    expect(await AsyncStorage.getItem('@cr_child_id_v1')).toBe(first);
    expect((await mod.removeChild(first)).ok).toBe(false);

    const stored = JSON.parse(await AsyncStorage.getItem(CHILDREN_KEY));
    expect(stored.children).toHaveLength(2);
    expect(stored.children[1].removedAt).toBeTruthy();
    const stats = JSON.parse(await AsyncStorage.getItem(CHILD_STATS_KEY));
    expect(stats[added.child.id].playSeconds).toBe(60); // kept after removal
  });

  it('a game keeps counting for the child who opened it after another child is chosen', async () => {
    const mod = require('../childProfiles') as typeof import('../childProfiles');
    const first = (await mod.loadChildState()).children[0].id;
    await mod.setChildAvatar(first, 'a01');
    const added = await mod.addChild('a02');
    if (!added.ok) throw new Error('add');

    mod.recordChildAppUsage(first, 7, 'FTM', 0, 1);
    await mod.setActiveChild(added.child.id);
    mod.recordChildAppUsage(first, 7, 'FTM', 640, 0);
    let stats = mod.getChildState()!.stats;
    expect(stats[first].appUsage[7]).toMatchObject({ totalSeconds: 640, sessions: 1 });
    expect(stats[added.child.id]?.appUsage[7]).toBeUndefined();

    mod.recordParentAppUsage(9, 'Parent app', 30, 1);
    mod.recordChildAppUsage(null, 8, 'Book', 5, 1); // no opener known: the active child
    stats = mod.getChildState()!.stats;
    expect(stats[mod.PARENT_STATS_ID].appUsage[9].totalSeconds).toBe(30);
    expect(stats[added.child.id].appUsage[8].totalSeconds).toBe(5);
    expect(stats[added.child.id].appUsage[9]).toBeUndefined();
  });
});

// Found by installing a new build over the v1.2.0 code on a phone: the
// migration read a key no app version ever wrote, so per-app totals were lost.
describe('legacy app-usage key', () => {
  it('is the key AppContext writes the per-device app-usage map under', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const fs = require('fs');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const path = require('path');
    const src: string = fs.readFileSync(path.join(__dirname, '..', 'AppContext.tsx'), 'utf8');
    const m = src.match(/const APP_USAGE_KEY = '([^']+)';/);
    expect(m).not.toBeNull();
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { LEGACY_APP_USAGE_KEY } = require('../childProfiles');
    expect(LEGACY_APP_USAGE_KEY).toBe(m![1]);
  });
});

describe('child names (DEVSPEC §7A.4)', () => {
  it('tidies what was typed', () => {
    expect(cleanChildName('  Ada   Lovelace ')).toBe('Ada Lovelace');
    expect(cleanChildName('')).toBeNull();
    expect(cleanChildName('   ')).toBeNull();
    expect(cleanChildName(null)).toBeNull();
  });

  it('cuts at 20 characters without splitting a character', () => {
    expect(MAX_CHILD_NAME_LENGTH).toBe(20);
    expect(cleanChildName('a'.repeat(30))).toBe('a'.repeat(20));
    const emoji = '😀'.repeat(25);
    expect(Array.from(cleanChildName(emoji) as string)).toHaveLength(20);
    expect(cleanChildName('আয়েশা সিদ্দিকা রহমান খাতুন')).toBe(
      Array.from('আয়েশা সিদ্দিকা রহমান খাতুন').slice(0, 20).join('').trim(),
    );
  });

  it('sets, changes and clears a name', () => {
    const start = oneChild();
    const id = start.children[0].id;
    expect(childName(start.children[0])).toBeNull();
    const named = renameChildIn(start, id, ' Ada ');
    expect(childName(named.children[0])).toBe('Ada');
    expect(childName(renameChildIn(named, id, 'Zoë').children[0])).toBe('Zoë');
    const cleared = renameChildIn(named, id, '  ');
    expect(childName(cleared.children[0])).toBeNull();
    expect('name' in cleared.children[0]).toBe(false);
    expect(renameChildIn(start, 'nobody', 'X')).toBe(start);
  });

  it('numbers live children in creation order and renumbers after a removal', () => {
    const one = oneChild();
    const firstId = one.children[0].id;
    const two = addChildTo(one, 'a09', 'second-child', NOW);
    if (!two.ok) throw new Error('add failed');
    expect(childNumber(two.state, firstId)).toBe(1);
    expect(childNumber(two.state, 'second-child')).toBe(2);
    const removed = removeChildFrom(two.state, firstId, NOW);
    if (!removed.ok) throw new Error('remove failed');
    expect(childNumber(removed.state, 'second-child')).toBe(1);
    expect(childNumber(removed.state, firstId)).toBe(0);
  });

  it('keeps the name on a removed child', () => {
    const one = renameChildIn(oneChild(), oneChild().children[0].id, 'Ada');
    const two = addChildTo(one, 'a09', 'second-child', NOW);
    if (!two.ok) throw new Error('add failed');
    const removed = removeChildFrom(two.state, one.children[0].id, NOW);
    if (!removed.ok) throw new Error('remove failed');
    expect(childName(removedChildren(removed.state)[0])).toBe('Ada');
  });
});
