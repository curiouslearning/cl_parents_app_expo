// Fresh-install PUBLIC-bucket contract: with a real PUBLIC bucket URL baked
// into the build (EXPO_PUBLIC_PUBLIC_BUCKET_BASE_URL) and NOTHING persisted
// (never-toggled device), the default is Use CMS bucket = OFF and every fetch
// of the first-download sequence — manifest index → language manifest → pack
// manifest → pack files → icon → intro video MP4 — resolves against the PUBLIC
// (R2/CDN) origin, never the Express API origin. This is the automated stand-in
// for the on-device network-inspector check in the R2 verification task.

process.env.EXPO_PUBLIC_DOMAIN = 'api.example.test';
process.env.EXPO_PUBLIC_CMS_BUCKET_BASE_URL = 'https://cms.example.test/cdn';
process.env.EXPO_PUBLIC_PUBLIC_BUCKET_BASE_URL = 'https://public-r2.example.test';
delete process.env.EXPO_PUBLIC_CONTENT_BASE_URL;

// query-client imports expo/fetch (ESM, native-only) at module top — stub it.
jest.mock('expo/fetch', () => ({ fetch: global.fetch }), { virtual: true });

import AsyncStorage from '@react-native-async-storage/async-storage';
import { loadUseCmsBucket, isUseCmsBucket, setUseCmsBucketFlag, USE_CMS_BUCKET_KEY } from '../contentBucket';
import { contentUrl, resolveContentUrl } from '../query-client';

const PUB = 'https://public-r2.example.test/';
const API_HOST = 'api.example.test';

beforeEach(async () => {
  await AsyncStorage.clear();
});

test('fresh install defaults to the PUBLIC bucket when the R2 URL is configured', async () => {
  // Nothing persisted → build-time default applies.
  const useCms = await loadUseCmsBucket();
  expect(useCms).toBe(false);
  expect(isUseCmsBucket()).toBe(false);
});

test('the full first-download URL sequence stays on the PUBLIC origin', async () => {
  await loadUseCmsBucket();

  // 1. manifest index the onboarding language list is built from
  const indexUrl = contentUrl('static/manifests/index.json');
  // 2. the chosen language manifest
  const manifestUrl = contentUrl('static/manifests/lang-1.json');
  // 3. pack manifest + files exactly as lib/packDownload.ts builds them
  //    (static-first, non-legacy path)
  const packId = 'pack-abc';
  const packManifestUrl = contentUrl(
    `static/packs/${encodeURIComponent(packId)}/manifest.json`,
  );
  const packFileUrl = contentUrl(
    `static/packs/${encodeURIComponent(packId)}/files/${['lang', 'en', 'audio.mp3']
      .map(encodeURIComponent)
      .join('/')}`,
  );
  // 4. icon URL baked into static JSON with the CMS base must be re-rooted
  const iconUrl = resolveContentUrl(
    'https://cms.example.test/cdn/static/icons/item-42.png',
  );
  // 5. self-hosted intro video (hand-managed media/ prefix, outside static/)
  const videoUrl = contentUrl('media/onboarding/intro-v1.mp4', 'PUBLIC');

  const urls = [indexUrl, manifestUrl, packManifestUrl, packFileUrl, iconUrl, videoUrl];
  for (const u of urls) {
    expect(u.startsWith(PUB)).toBe(true);
    expect(new URL(u).hostname).not.toBe(API_HOST);
  }
  expect(packManifestUrl).toBe(`${PUB}static/packs/pack-abc/manifest.json`);
  expect(packFileUrl).toBe(`${PUB}static/packs/pack-abc/files/lang/en/audio.mp3`);
  expect(iconUrl).toBe(`${PUB}static/icons/item-42.png`);
});

test('the installed-app intro video stays PUBLIC when staff selects CMS', () => {
  setUseCmsBucketFlag(true);
  const videoUrl = contentUrl('media/onboarding/intro-v1.mp4', 'PUBLIC');
  expect(videoUrl).toBe(`${PUB}media/onboarding/intro-v1.mp4`);
  expect(new URL(videoUrl).hostname).not.toBe(API_HOST);
});

test('legacy /api pack fallback also resolves against the active content base', async () => {
  await loadUseCmsBucket();
  // Root-relative legacy paths resolve against the active bucket base (see
  // resolveContentUrl) — never silently back to the Express API origin.
  const legacy = resolveContentUrl('/api/content/pack/pack-abc/manifest');
  expect(new URL(legacy).hostname).toBe(new URL(PUB).hostname);
  expect(new URL(legacy).hostname).not.toBe(API_HOST);
});

test('persisted staff toggle flips the whole sequence to the CMS bucket and back', async () => {
  await AsyncStorage.setItem(USE_CMS_BUCKET_KEY, 'true');
  const useCms = await loadUseCmsBucket();
  expect(useCms).toBe(true);
  expect(contentUrl('static/manifests/index.json')).toBe(
    'https://cms.example.test/cdn/static/manifests/index.json',
  );
  setUseCmsBucketFlag(false);
  expect(contentUrl('static/manifests/index.json')).toBe(
    `${PUB}static/manifests/index.json`,
  );
});
