import { logOfflineQaLoadEnd } from '../offlineQaLog';

describe('offline QA log', () => {
  afterEach(() => jest.restoreAllMocks());

  it('emits the complete bundled local URI to logcat', () => {
    const log = jest.spyOn(console, 'log').mockImplementation();
    const uri = 'file:///android_asset/cr-bundled/engines/ftm/index.html?cr_lang=english';

    logOfflineQaLoadEnd('12', uri);

    expect(log).toHaveBeenCalledWith(
      `[OfflineQA] event=local-load-end ${JSON.stringify({ appId: '12', uri })}`,
    );
  });

  it('emits the complete source-scoped local URI', () => {
    const log = jest.spyOn(console, 'log').mockImplementation();
    const uri =
      'file:///data/user/0/org.curiouslearningparent.app/files/cr-offline/apps/_scoped/CMS/manifest/app/index.html';

    logOfflineQaLoadEnd('187', uri);

    expect(log).toHaveBeenCalledWith(expect.stringContaining(uri));
  });

  it.each([
    'https://example.com/game?token=secret',
    'file:///data/user/0/org.curiouslearningparent.app/files/unrelated/private.txt',
    undefined,
  ])('does not emit non-content URI %s', (uri) => {
    const log = jest.spyOn(console, 'log').mockImplementation();

    logOfflineQaLoadEnd('187', uri);

    expect(log).not.toHaveBeenCalled();
  });
});