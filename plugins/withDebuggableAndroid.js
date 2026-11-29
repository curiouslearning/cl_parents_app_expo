// Makes the Android *release* build type debuggable when (and only when) the
// build profile sets CR_ANDROID_DEBUGGABLE=1 (see the "preview-debuggable"
// profile in eas.json). A debuggable-release APK lets `adb shell run-as
// org.curiouslearningparent.app` read the app's private files directory, so
// device validation can directly observe cr-offline/replacement-backup/ and
// the replacement journal instead of inferring cleanup from UI cache sizes.
//
// Normal `preview` and `production` builds do not set the variable, so this
// plugin is a no-op for every shipping build.
const { withAppBuildGradle } = require('expo/config-plugins');

const MARKER = '// cr-debuggable-release (device validation builds only)';

module.exports = function withDebuggableAndroid(config) {
  if (process.env.CR_ANDROID_DEBUGGABLE !== '1') return config;
  return withAppBuildGradle(config, (mod) => {
    if (!mod.modResults.contents.includes(MARKER)) {
      mod.modResults.contents = mod.modResults.contents.replace(
        /(buildTypes\s*\{[\s\S]*?release\s*\{)/,
        `$1\n            ${MARKER}\n            debuggable true`,
      );
    }
    return mod;
  });
};
