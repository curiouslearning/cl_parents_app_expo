import { deepLinkRoute } from '../deepLinkRoutes';

// DEVSPEC §4, issue #102. The pieces are what expo-linking's parse() returns.
describe('deepLinkRoute', () => {
  it('reads the screen from the host or from the path', () => {
    expect(deepLinkRoute({ hostname: 'settings', path: null })).toBe('/settings');
    expect(deepLinkRoute({ hostname: 'settings', path: '' })).toBe('/settings');
    expect(deepLinkRoute({ hostname: null, path: 'settings' })).toBe('/settings');
    expect(deepLinkRoute({ hostname: '', path: '/parent-home/' })).toBe('/parent-home');
  });

  it('knows home, settings, parent-home and onboarding', () => {
    for (const screen of ['home', 'settings', 'parent-home', 'onboarding']) {
      expect(deepLinkRoute({ hostname: screen, path: null })).toBe(`/${screen}`);
    }
  });

  it('leaves every other link alone, coach links included', () => {
    expect(deepLinkRoute({ hostname: 'coach', path: null })).toBeNull();
    expect(
      deepLinkRoute({ hostname: 'crparentcontent.curiouslearning.net', path: 'coach' }),
    ).toBeNull();
    expect(deepLinkRoute({ hostname: 'webview', path: null })).toBeNull();
    expect(deepLinkRoute({ hostname: null, path: null })).toBeNull();
    expect(deepLinkRoute({ hostname: null, path: '/' })).toBeNull();
  });
});
