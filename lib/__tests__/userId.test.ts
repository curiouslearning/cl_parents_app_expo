/**
 * Device id (`cr_user_id`) get-or-create at cold start (issue 32; DEVSPEC
 * §3.1; TESTSPEC §3.21). A sequential test passes with the race present, so
 * these call the function several times at once on an empty cache.
 */
/* eslint-disable @typescript-eslint/no-var-requires, @typescript-eslint/no-explicit-any */

const KEY = '@curious_reader_cr_user_id';

let AsyncStorage: any;
let mod: typeof import('../userId');

beforeEach(() => {
  jest.resetModules();
  AsyncStorage = require('@react-native-async-storage/async-storage').default;
  mod = require('../userId');
  AsyncStorage.__reset();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('getOrCreateCrUserId', () => {
  it('three callers on a cold cache get one id and one storage write', async () => {
    const setSpy = jest.spyOn(AsyncStorage, 'setItem');
    const ids = await Promise.all([
      mod.getOrCreateCrUserId(),
      mod.getOrCreateCrUserId(),
      mod.getOrCreateCrUserId(),
    ]);
    expect(new Set(ids).size).toBe(1);
    expect(setSpy.mock.calls.filter((c) => c[0] === KEY)).toHaveLength(1);
    expect(await AsyncStorage.getItem(KEY)).toBe(ids[0]);
    // Shape unchanged: 26 base-32 characters, then the date-time stamp.
    expect(ids[0]).toMatch(/^[0-9a-v]{26}\d+$/);
  });

  it('an existing phone keeps the cr_user_id it has', async () => {
    await AsyncStorage.setItem(KEY, 'existingdevice');
    const ids = await Promise.all([mod.getOrCreateCrUserId(), mod.getOrCreateCrUserId()]);
    expect(ids).toEqual(['existingdevice', 'existingdevice']);
  });

  it('storage that throws once, then works, leaves the stored id unchanged', async () => {
    await AsyncStorage.setItem(KEY, 'existingdevice');
    jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('io'));
    expect(await mod.getOrCreateCrUserId()).toBe('existingdevice');
    expect(await mod.getOrCreateCrUserId()).toBe('existingdevice');
    expect(await AsyncStorage.getItem(KEY)).toBe('existingdevice');
  });

  it('a failed write on a new phone is retried, so the id handed out is the saved one', async () => {
    jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('io'));
    const id = await mod.getOrCreateCrUserId();
    expect(await AsyncStorage.getItem(KEY)).toBe(id);
    expect(await mod.getOrCreateCrUserId()).toBe(id);
  });

  it('storage that keeps failing gives no id at all, and the failure is not cached', async () => {
    const getSpy = jest.spyOn(AsyncStorage, 'getItem').mockRejectedValue(new Error('io'));
    await expect(mod.getOrCreateCrUserId()).rejects.toThrow('io');
    getSpy.mockRestore();
    await AsyncStorage.setItem(KEY, 'existingdevice');
    expect(await mod.getOrCreateCrUserId()).toBe('existingdevice');
  });
});
