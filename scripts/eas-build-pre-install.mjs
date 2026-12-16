#!/usr/bin/env node
// EAS build hook (`eas-build-pre-install` in package.json): writes the Firebase
// config file for the platform being built. Neither file is in git (the
// repository is public), so EAS supplies it from an environment variable.
//
//   Android: google-services.json     from GOOGLE_SERVICES_JSON
//   iOS:     GoogleService-Info.plist from GOOGLE_SERVICE_INFO_PLIST
//
// EAS sets EAS_BUILD_PLATFORM to `android` or `ios`; when it is unset (a run
// by hand) the Android file is handled, as before this script existed.
// A variable holding the path of an existing file (an EAS "file" variable) is
// copied; any other value is written out as the file's contents. With the
// variable unset, an existing non-empty file in the project root is used;
// otherwise the build fails. On iOS the plist's BUNDLE_ID must match
// `expo.ios.bundleIdentifier` in app.json, or the build fails.
//
// Runs on the EAS builder before `npm ci`, so it uses Node built-ins only.
import { copyFileSync, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = process.cwd();
const platform = process.env.EAS_BUILD_PLATFORM || 'android';

const TARGETS = {
  android: {
    file: 'google-services.json',
    variable: 'GOOGLE_SERVICES_JSON',
    value: process.env.GOOGLE_SERVICES_JSON,
  },
  ios: {
    file: 'GoogleService-Info.plist',
    variable: 'GOOGLE_SERVICE_INFO_PLIST',
    value: process.env.GOOGLE_SERVICE_INFO_PLIST,
  },
};

function fail(message) {
  console.error(`ERROR: ${message}`);
  process.exit(1);
}

function writeConfig({ file, variable, value }) {
  const dest = resolve(root, file);
  if (value) {
    if (existsSync(value) && statSync(value).isFile()) {
      copyFileSync(value, dest);
      console.log(`Copied ${variable} to ./${file}`);
    } else {
      writeFileSync(dest, value);
      console.log(`Wrote ${variable} to ./${file}`);
    }
  } else if (existsSync(dest) && statSync(dest).size > 0) {
    console.log(`Using existing ./${file} (${variable} not set)`);
  } else {
    fail(`${variable} env var is not set and ./${file} is missing or empty`);
  }
  if (statSync(dest).size === 0) fail(`./${file} is empty`);
  return dest;
}

// The plist's BUNDLE_ID is the iOS app registered in Firebase. A mismatch
// would send reporting, Analytics and Crashlytics to the wrong app.
function checkIosBundleId(plistPath) {
  const bytes = readFileSync(plistPath);
  if (bytes.subarray(0, 6).toString('latin1') === 'bplist') {
    console.log('GoogleService-Info.plist is a binary plist; BUNDLE_ID not checked');
    return;
  }
  const text = bytes.toString('utf8');
  if (!text.includes('<plist')) fail('GoogleService-Info.plist is not a property list');
  const found = /<key>\s*BUNDLE_ID\s*<\/key>\s*<string>\s*([^<]*?)\s*<\/string>/.exec(text)?.[1];
  const expected = JSON.parse(readFileSync(resolve(root, 'app.json'), 'utf8')).expo?.ios?.bundleIdentifier;
  if (!found) fail('GoogleService-Info.plist has no BUNDLE_ID');
  if (found !== expected) {
    fail(`GoogleService-Info.plist is for bundle id "${found}", but app.json expo.ios.bundleIdentifier is "${expected}"`);
  }
  console.log(`GoogleService-Info.plist BUNDLE_ID matches app.json (${found})`);
}

const target = TARGETS[platform];
if (!target) fail(`unknown EAS_BUILD_PLATFORM "${platform}" (expected android or ios)`);
const written = writeConfig(target);
if (platform === 'ios') checkIosBundleId(written);
