// Dual-bucket routing contract: with DISTINCT CMS and PUBLIC bucket bases,
// the "Use CMS bucket" developer switch decides which base EVERY runtime
// content URL resolves against — manifests, pack manifests, pack files,
// icons (including icon URLs baked into static JSON with the CMS base),
// and the video embed page.

process.env.EXPO_PUBLIC_CMS_BUCKET_BASE_URL = 'https://cms.example.test/cdn';
process.env.EXPO_PUBLIC_PUBLIC_BUCKET_BASE_URL = 'https://public.example.test';
delete process.env.EXPO_PUBLIC_CONTENT_BASE_URL;

// query-client imports expo/fetch (ESM, native-only) at module top — stub it.
jest.mock('expo/fetch', () => ({ fetch: global.fetch }), { virtual: true });

import { setUseCmsBucketFlag, isUseCmsBucket } from '../contentBucket';
import {
  contentUrl,
  getCmsBucketBaseUrl,
  getPublicBucketBaseUrl,
  getContentBaseUrl,
  resolveContentUrl,
} from '../query-client';

const CMS = 'https://cms.example.test/cdn/';
const PUB = 'https://public.example.test/';

// Read before any test touches the switch: the module's own default.
const DEFAULT_USE_CMS_BUCKET = isUseCmsBucket();

// Every test below starts from CMS and flips to PUBLIC where it needs to.
beforeEach(() => setUseCmsBucketFlag(true));

test('switch defaults OFF (PUBLIC bucket)', () => {
  expect(DEFAULT_USE_CMS_BUCKET).toBe(false);
  setUseCmsBucketFlag(DEFAULT_USE_CMS_BUCKET);
  expect(getContentBaseUrl()).toBe(PUB);
});

test('bucket base URLs come from their env vars', () => {
  expect(getCmsBucketBaseUrl()).toBe(CMS);
  expect(getPublicBucketBaseUrl()).toBe(PUB);
});

test('the switch selects the content base', () => {
  expect(isUseCmsBucket()).toBe(true);
  expect(getContentBaseUrl()).toBe(CMS);
  setUseCmsBucketFlag(false);
  expect(getContentBaseUrl()).toBe(PUB);
});

test('all static artifact URLs follow the toggle', () => {
  const paths = [
    'static/manifest.json',
    'static/manifests/index.json',
    'static/manifests/abc.json',
    'static/packs/item1/manifest.json',
    'static/packs/item1/files/index.html',
    'static/video-embed.html',
  ];
  for (const p of paths) {
    expect(contentUrl(p)).toBe(`${CMS}${p}`);
  }
  setUseCmsBucketFlag(false);
  for (const p of paths) {
    expect(contentUrl(p)).toBe(`${PUB}${p}`);
  }
});

test('an explicitly PUBLIC artifact ignores the CMS QA toggle', () => {
  setUseCmsBucketFlag(true);
  expect(contentUrl('static/video-embed.html', 'PUBLIC')).toBe(
    `${PUB}static/video-embed.html`,
  );
});

test('icon URLs baked with the CMS base are re-rooted onto the PUBLIC bucket', () => {
  // Absolute icon URL exactly as the static publisher bakes it (CMS base).
  const baked = 'https://cms.example.test/cdn/static/icons/item-42.png';
  expect(resolveContentUrl(baked)).toBe(`${CMS}static/icons/item-42.png`);
  setUseCmsBucketFlag(false);
  expect(resolveContentUrl(baked)).toBe(`${PUB}static/icons/item-42.png`);
  // Also for a foreign/dev origin baked in by another environment.
  expect(
    resolveContentUrl('https://old-dev.example.test:5000/static/icons/x.png'),
  ).toBe(`${PUB}static/icons/x.png`);
  // And bucket bases with a path prefix survive re-rooting.
  setUseCmsBucketFlag(true);
  expect(resolveContentUrl('/static/icons/x.png')).toBe(`${CMS}static/icons/x.png`);
});
