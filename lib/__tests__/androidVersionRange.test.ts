import { readFileSync } from 'fs';
import { join } from 'path';

// DEVSPEC §1: Android 7 (API 24) is the oldest supported version and there is
// no upper limit, so the app installs on the newest Android.
const root = join(__dirname, '..', '..');
const { expo } = JSON.parse(readFileSync(join(root, 'app.json'), 'utf8'));
const buildProperties = expo.plugins.find(
  (p: unknown) => Array.isArray(p) && p[0] === 'expo-build-properties',
)[1].android;

describe('supported Android versions', () => {
  it('installs on Android 7 (API 24) and newer', () => {
    expect(buildProperties.minSdkVersion).toBe(24);
  });

  it('is built with the Android 17 SDK and meets the Google Play target', () => {
    expect(buildProperties.compileSdkVersion).toBe(37);
    expect(buildProperties.targetSdkVersion).toBe(36);
  });

  it('sets no maximum Android version', () => {
    expect(JSON.stringify(expo)).not.toContain('maxSdkVersion');
  });
});
