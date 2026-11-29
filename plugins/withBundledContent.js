/**
 * Expo config plugin — copies the baked pre-loaded content
 * (bundled-content/engines/… and provenance-scoped icons/…, produced by
 * scripts/bake-bundled-content.ts)
 * into the Android APK's native assets at prebuild time:
 *
 *   android/app/src/main/assets/cr-bundled/{engines,icons}/…
 *
 * The runtime resolver (lib/bundledContent.ts) loads it zero-copy in the
 * WebView via file:///android_asset/cr-bundled/engines/<engine>/index.html.
 *
 * Android only — iOS is out of scope for pre-loaded content.
 */
const { withDangerousMod } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

module.exports = function withBundledContent(config) {
  return withDangerousMod(config, [
    'android',
    async (cfg) => {
      const src = path.join(cfg.modRequest.projectRoot, 'bundled-content');
      const dest = path.join(
        cfg.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'assets',
        'cr-bundled',
      );
      if (fs.existsSync(src)) {
        fs.rmSync(dest, { recursive: true, force: true });
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.cpSync(src, dest, { recursive: true });
        console.log(`[withBundledContent] copied ${src} → ${dest}`);
      } else {
        console.log('[withBundledContent] no bundled-content/engines dir — skipping');
      }
      return cfg;
    },
  ]);
};
