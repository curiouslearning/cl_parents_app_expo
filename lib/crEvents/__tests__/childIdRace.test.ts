/**
 * Child id get-or-create at cold start (issue 32; DEVSPEC §3.1, §7A.2;
 * TESTSPEC §3.21). A sequential test passes with the race present, so these
 * call the function several times at once on an empty cache.
 */
/* eslint-disable @typescript-eslint/no-var-requires, @typescript-eslint/no-explicit-any */

const KEY = '@cr_child_id_v1';

// deviceState keeps the id in module scope: give every test a fresh copy that
// shares one registry with the AsyncStorage mock.
let AsyncStorage: any;
let ds: typeof import('../deviceState');
let profiles: typeof import('../../childProfiles');

beforeEach(() => {
  jest.resetModules();
  AsyncStorage = require('@react-native-async-storage/async-storage').default;
  ds = require('../deviceState');
  profiles = require('../../childProfiles');
  AsyncStorage.__reset();
});

afterEach(() => {
  jest.restoreAllMocks();
});

function writesTo(spy: jest.SpyInstance, key: string): number {
  return spy.mock.calls.filter((c) => c[0] === key).length;
}

describe('getOrCreateChildId — concurrent first calls', () => {
  it('three callers on a cold cache get one id and one storage write', async () => {
    const setSpy = jest.spyOn(AsyncStorage, 'setItem');
    const ids = await Promise.all([
      ds.getOrCreateChildId(),
      ds.getOrCreateChildId(),
      ds.getOrCreateChildId(),
    ]);
    expect(new Set(ids).size).toBe(1);
    expect(writesTo(setSpy, KEY)).toBe(1);
    expect(await AsyncStorage.getItem(KEY)).toBe(ids[0]);
  });

  it('child-profile load and the reporting callers agree on profile #1', async () => {
    const [state, a, b] = await Promise.all([
      profiles.loadChildState(),
      ds.getOrCreateChildId(),
      ds.getEventAudienceId(),
    ]);
    expect(state.children).toHaveLength(1);
    expect(state.children[0].id).toBe(a);
    expect(b).toBe(a);
    expect(state.activeChildId).toBe(a);
  });

  it('an existing phone keeps the child id it has', async () => {
    await AsyncStorage.setItem(KEY, 'existing-child');
    const ids = await Promise.all([ds.getOrCreateChildId(), ds.getOrCreateChildId()]);
    expect(ids).toEqual(['existing-child', 'existing-child']);
  });
});

describe('getOrCreateChildId — storage failure', () => {
  it('storage that throws once, then works, leaves the stored id unchanged', async () => {
    await AsyncStorage.setItem(KEY, 'existing-child');
    jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('io'));
    const first = await ds.getOrCreateChildId();
    const second = await ds.getOrCreateChildId();
    expect(first).toBe('existing-child');
    expect(second).toBe('existing-child');
    expect(await AsyncStorage.getItem(KEY)).toBe('existing-child');
  });

  it('a failed write on a new phone is retried, so the id handed out is the saved one', async () => {
    jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('io'));
    const id = await ds.getOrCreateChildId();
    expect(await AsyncStorage.getItem(KEY)).toBe(id);
    expect(await ds.getOrCreateChildId()).toBe(id);
  });

  it('storage that keeps failing gives no id at all, and the failure is not cached', async () => {
    const getSpy = jest.spyOn(AsyncStorage, 'getItem').mockRejectedValue(new Error('io'));
    await expect(ds.getOrCreateChildId()).rejects.toThrow('io');
    getSpy.mockRestore();
    await AsyncStorage.setItem(KEY, 'existing-child');
    expect(await ds.getOrCreateChildId()).toBe('existing-child');
  });
});

describe('setActiveChildId alongside the guard', () => {
  it('switching the active child while a first read is in flight keeps the new choice', async () => {
    const pending = ds.getOrCreateChildId();
    await ds.setActiveChildId('kid-b');
    expect(await pending).toBe('kid-b');
    expect(await ds.getOrCreateChildId()).toBe('kid-b');
    expect(await AsyncStorage.getItem(KEY)).toBe('kid-b');
  });

  it('switching after the id exists changes it for later callers', async () => {
    const first = await ds.getOrCreateChildId();
    await ds.setActiveChildId('kid-b');
    expect(first).not.toBe('kid-b');
    expect(await ds.getOrCreateChildId()).toBe('kid-b');
    expect(await AsyncStorage.getItem(KEY)).toBe('kid-b');
  });
});
