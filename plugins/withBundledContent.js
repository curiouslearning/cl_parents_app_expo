/**
 * Expo config plugin — puts the build's pre-loaded languages into the APK.
 *
 * At every Android prebuild it runs scripts/bake-bundled-content.ts, which
 * reads the preload config of this build (CR_PRELOAD_CONFIG, else
 * defaultLanguages.config.json) and writes bundled-content/ and
 * assets/bundled-content/index.json. The content is then copied to
 *
 *   android/app/src/main/assets/cr-bundled/{engines,icons}/…
 *
 * Baking here, not by hand beforehand, keeps the APK and its index in step
 * with the config: the Play build preloads nothing, and one made after a
 * sideloadable build cannot pick up that build's languages. A failed bake
 * stops the build.
 *
 * The runtime resolver (lib/bundledContent.ts) loads it zero-copy in the
 * WebView via file:///android_asset/cr-bundled/engines/<engine>/index.html.
 *
 * Android only — iOS is out of scope for pre-loaded content.
 */
const { withDangerousMod } = require('expo/config-plugins');
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

function bake(projectRoot) {
  const tsx = require.resolve('tsx/cli', { paths: [projectRoot] });
  const script = path.join(projectRoot, 'scripts', 'bake-bundled-content.ts');
  const result = spawnSync(process.execPath, [tsx, script], {
    cwd: projectRoot,
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error('[withBundledContent] baking the pre-loaded content failed (see above)');
  }
}

module.exports = function withBundledContent(config) {
  return withDangerousMod(config, [
    'android',
    async (cfg) => {
      const { projectRoot, platformProjectRoot } = cfg.modRequest;
      bake(projectRoot);

      const index = JSON.parse(
        fs.readFileSync(path.join(projectRoot, 'assets', 'bundled-content', 'index.json'), 'utf8'),
      );
      const dest = path.join(platformProjectRoot, 'app', 'src', 'main', 'assets', 'cr-bundled');
      fs.rmSync(dest, { recursive: true, force: true });
      if (index.apps.length === 0) {
        console.log('[withBundledContent] no pre-loaded language in this build');
        return cfg;
      }
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.cpSync(path.join(projectRoot, 'bundled-content'), dest, { recursive: true });
      const names = index.manifests.map((manifest) => manifest.name).join(', ');
      console.log(`[withBundledContent] pre-loaded ${names} → ${dest}`);
      return cfg;
    },
  ]);
};
