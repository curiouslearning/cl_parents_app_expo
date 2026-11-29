import config from '../../defaultLanguages.config.json';
import {
  matchAvailableLanguage,
  preloadedManifestConfig,
} from '../defaultLanguages';

describe('manifest-first shipped preload configuration', () => {
  it('uses English from PUBLIC as the only initially assigned manifest', () => {
    expect(preloadedManifestConfig).toEqual({
      primaryPreloadedManifest: {
        manifest: 'English',
        source: 'PUBLIC',
      },
      secondaryPreloadedManifest: null,
      additionalPreloadedManifests: [],
    });
    expect(config).not.toHaveProperty('defaultPrimaryLanguage');
    expect(config).not.toHaveProperty('defaultSecondaryLanguage');
    expect(config).not.toHaveProperty('preloadedManifests');
  });
});

describe('deep-link language matching', () => {
  const available = ['English - US', 'French', 'Portuguese - Brazil'];

  it('matches exact labels case-insensitively', () => {
    expect(matchAvailableLanguage('French', available)).toBe('French');
    expect(matchAvailableLanguage('english - us', available)).toBe('English - US');
    expect(matchAvailableLanguage('PORTUGUESE - BRAZIL', available)).toBe(
      'Portuguese - Brazil',
    );
  });

  it('returns null for missing and ambiguous values', () => {
    expect(matchAvailableLanguage(null, available)).toBeNull();
    expect(matchAvailableLanguage('', available)).toBeNull();
    expect(matchAvailableLanguage('Spanish', available)).toBeNull();
  });
});