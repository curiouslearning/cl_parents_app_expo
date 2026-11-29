const storage = {
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
};

async function loadFor(
  os: 'android' | 'ios' | 'web',
  executionEnvironment: 'storeClient' | 'standalone',
) {
  jest.resetModules();
  jest.doMock('@react-native-async-storage/async-storage', () => ({
    __esModule: true,
    default: storage,
  }));
  jest.doMock('react-native', () => ({ Platform: { OS: os } }));
  jest.doMock('expo-constants', () => ({
    __esModule: true,
    default: { executionEnvironment },
  }));
  return import('../serverFreeMode');
}

describe('effective Server-Free Mode platform gate', () => {
  it.each([
    ['web', 'standalone'],
    ['ios', 'standalone'],
    ['android', 'storeClient'],
  ] as const)('keeps networking available on %s/%s', async (os, environment) => {
    const mode = await loadFor(os, environment);
    mode.setServerFreeModeFlag(true);
    expect(mode.serverFreeModeFlag()).toBe(true);
    expect(mode.isServerFreeMode()).toBe(false);
  });

  it('suppresses networking only in a bundled-capable Android build', async () => {
    const mode = await loadFor('android', 'standalone');
    mode.setServerFreeModeFlag(true);
    expect(mode.isServerFreeMode()).toBe(true);
  });

  it('is off on a phone where the switch was never set', async () => {
    const mode = await loadFor('android', 'standalone');
    expect(mode.serverFreeModeFlag()).toBe(false);
    expect(await mode.loadServerFreeMode()).toBe(false);
    expect(mode.isServerFreeMode()).toBe(false);
  });

  it('keeps a stored staff choice', async () => {
    storage.getItem.mockResolvedValueOnce('true' as never);
    const mode = await loadFor('android', 'standalone');
    expect(await mode.loadServerFreeMode()).toBe(true);
    expect(mode.isServerFreeMode()).toBe(true);
  });
});
