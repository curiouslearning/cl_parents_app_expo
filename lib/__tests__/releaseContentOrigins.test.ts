import easConfig from '../../eas.json';

const API_HOST = 'curious-learning-parent.replit.app';
const EXPECTED_PUBLIC_CDN = 'https://crparentcontent.curiouslearning.net/';
const RELEASE_PROFILES = ['preview', 'preview-debuggable', 'production'] as const;

test.each(RELEASE_PROFILES)(
  'EAS %s reads PUBLIC artifacts directly from the Cloudflare CDN',
  (profileName) => {
    const profile = easConfig.build[profileName];
    const publicBase = profile.env.EXPO_PUBLIC_PUBLIC_BUCKET_BASE_URL;
    const manifestUrl = new URL('static/manifests/index.json', publicBase);

    expect(publicBase).toBe(EXPECTED_PUBLIC_CDN);
    expect(manifestUrl.hostname).toBe('crparentcontent.curiouslearning.net');
    expect(manifestUrl.hostname).not.toBe(API_HOST);
    expect(manifestUrl.pathname).not.toContain('/public-content/');
  },
);