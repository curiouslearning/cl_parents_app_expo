# Curious Reader parent app

The Curious Reader parent app for Android (Expo / React Native). A parent
installs it, picks a language and an avatar for each child, and the children
play Curious Learning's reading games and books inside it, online or offline.

This repository holds the app only. It was started on 2026-11-29 from
`tinsleygalyean/Curious-Learning-Deploy` at commit `bf968ca` (app version
2.0.0, Android versionCode 6), which held the app and its content management
server together. The files were copied without their git history.
`docs/parent-app-extraction.md` is the hand-over guide that lists what was
taken, what was left, and what must not change.

The content server is a separate system. The app reads content from it over
plain HTTP; the full list of URLs and fields is in `docs/specs/DEVSPEC.md`
section 14.4.

## Quick start

Once the prerequisites below are installed:

```bash
git clone https://github.com/curiouslearning/cl_parents_app_expo.git
cd cl_parents_app_expo
npm ci
# put google-services.json in the repository root (ask the team for it)
npm run android        # build, install on the USB phone and start Metro
```

For a quick look without building, `npm run go` and the Expo Go app (see
"Run the app" below).

## Set up

### Prerequisites

| Tool | Version | Notes |
|---|---|---|
| Git | any recent | |
| Node | 22.23.5 exactly | through nvm: https://github.com/nvm-sh/nvm on macOS and Linux, https://github.com/coreybutler/nvm-windows on Windows |
| JDK | 17 | for Android builds |
| Android Studio | current | for the Android SDK and `adb` |
| Expo Go (optional) | the build for SDK 58 | from https://expo.dev/go, not the newest store version |

Install Node and the dependencies:

```bash
nvm install 22.23.5     # nvm on macOS/Linux reads .nvmrc, so `nvm install` is enough
nvm use 22.23.5
npm ci
npm run verify:lockfile
npm run verify:install
```

`npm ci` applies the patches in `patches/` through `patch-package`. Keep
`npm ci` (not `npm install`) unless you are changing dependencies; the
lockfile must resolve only from `registry.npmjs.org`.

### Firebase config

`google-services.json` (Android) and `GoogleService-Info.plist` (iOS) are
not in git (the repository is public). Ask the team for the file and put it
in the repository root. Local native builds need it; EAS builds write it from
an environment variable (see "Builds").

### Android SDK and phone

1. In Android Studio's SDK Manager install Android SDK Platform 37,
   Build-Tools 37.0.0, NDK 27.1.12297006, CMake and Platform-Tools.
2. Set `ANDROID_HOME` to the SDK folder (shown in the SDK Manager; on Windows
   usually `%LOCALAPPDATA%\Android\Sdk`) and add its `platform-tools` folder
   to `PATH`. Open a new terminal (and restart your editor) afterwards.
3. On the phone, turn on Developer options and USB debugging, connect it,
   and accept the prompt. `adb devices` must list it as `device`.

### Windows notes

- Keep the repository at a short path such as `C:\cl\app`. The native
  (CMake/ninja) build writes object files whose paths contain the project
  path twice, and the ninja shipped with the SDK's CMake 3.22.1 fails on
  paths over 260 characters ("Filename longer than 260 characters"), even
  with Windows long paths turned on. After moving the repository, run
  `npm run android:prebuild` before building.
- `npm test`, `npm run typecheck` and the `verify:*` scripts use
  `scripts/ensure-node.sh`, which needs bash. Run them from Git Bash, or run
  the tools directly from PowerShell with Node 22.23.5 active:

  ```powershell
  node ./node_modules/jest/bin/jest.js --config jest.config.js --runInBand
  node ./node_modules/typescript/bin/tsc --noEmit
  ```

- Every other script in the table below works in PowerShell, cmd and bash.

## Commands

| Task | Command |
|---|---|
| Unit tests | `npm test` |
| Typecheck | `npm run typecheck` |
| Lint | `npm run lint` |
| Preview in Expo Go (reduced features) | `npm run go` |
| Start Metro against the live content server | `npm run expo:dev:local` (LAN), `npm run expo:dev:device` (USB phone, after `adb reverse tcp:8081 tcp:8081`) |
| Start Metro against a content server on this computer, port 5000 | `npm run expo:dev:device:server`, or `npm run expo:dev:device:server:isolated` to take all content from it |
| Build a debug app, install it on a USB phone and start Metro | `npm run android` |
| Start Metro again for the debug app already on the phone | `npm run dev` (or `npm start`) |
| Build a release APK and install it on a USB phone | `npm run android:release` |
| Regenerate `android/` after `app.json`, plugin or native package changes | `npm run android:prebuild` |
| iOS equivalents (macOS with Xcode; see `docs/ios-build.md`) | `npm run ios`, `npm run ios:release`, `npm run ios:prebuild` |
| EAS build: Android APK for testers | `npm run eas:android:preview` |
| EAS build: Android App Bundle for Google Play | `npm run eas:android:production` |
| Send the production build to Google Play | `npm run eas:android:submit` |
| EAS builds for iOS | `npm run eas:ios:preview`, `npm run eas:ios:production` |
| Send the iOS production build to TestFlight | `npm run eas:ios:submit` |

Extra Expo arguments go after `--`, for example `npm run android -- --device`
or `npm run dev -- --clear`.

The `start`, `go`, `dev`, `android*` and `ios*` scripts run through
`scripts/expo-env.mjs`. It takes the content-server values from the
`preview` profile in `eas.json` and turns usage reporting off
(`EXPO_PUBLIC_FIRESTORE_SYNC=off`) so test sessions stay out of the
production data. A variable already set in the shell wins, so set
`EXPO_PUBLIC_FIRESTORE_SYNC=on` to report. Always start Metro through these
scripts: a plain `npx expo start` bundles without the content-server values
and the app stops with "EXPO_PUBLIC_DOMAIN is not set".

All automated tests are unit tests of `lib/`. Screens are checked by hand on
a device; the checklist is `docs/specs/TESTSPEC.md` section 10.

## Run the app

### On an Android phone (full app)

```bash
npm run android            # debug build with live reload through Metro
npm run android:release    # release APK, runs without the computer
```

- `npm run android` builds a debug app, installs it and starts Metro. Saved
  changes to the JavaScript reload on the phone. Later, `npm run dev` starts
  Metro again without rebuilding. If the app cannot reach Metro, run
  `adb reverse tcp:8081 tcp:8081`.
- `npm run android:release` builds a release APK and installs it. Use it to
  check the app as users get it before publishing. The file is
  `android/app/build/outputs/apk/release/app-release.apk`; install it on
  another phone with `adb install -r <file>`.
- The first build takes 15 minutes or more; later builds reuse the cache.
- `android/` is generated and not in git. Run `npm run android:prebuild`
  after changing `app.json`, a config plugin or a native package; never edit
  `android/` by hand.
- Local builds are signed with a debug key. Android refuses to install one
  over the Play Store version, so uninstall that first (which deletes its
  children, progress and downloads) or use another phone.

### In Expo Go (quick preview)

`npm run go` starts Metro for Expo Go. Put the phone and computer on the
same Wi-Fi and scan the QR code with Expo Go. Expo Go must be the build for
SDK 58: if it says "Project is incompatible with this version of Expo Go",
connect the phone by USB and press `a` in the terminal to install the right
version, or install it from
https://expo.dev/go?sdkVersion=58&platform=android&device=true.

The app detects Expo Go and turns off what needs native code: no usage
reporting, Firebase sign-in or Crashlytics, still avatars instead of Rive
animations, no ad attribution, and no pre-loaded content baked into the
APK, so games and books load differently. Check those on a phone build.

### Troubleshooting

| Message | Fix |
|---|---|
| `SDK location not found` | `ANDROID_HOME` is not set in this terminal. Set it, open a new terminal, run `cd android; ./gradlew --stop; cd ..`, and build again. |
| `Filename longer than 260 characters` | Move the repository to a short path (Windows notes above). |
| `EXPO_PUBLIC_DOMAIN is not set` | Metro was started without the scripts, or reused an old bundle. Stop it and run `npm run dev -- --clear` (or `npm run go -- --clear`). |
| `Project is incompatible with this version of Expo Go` | Install Expo Go for SDK 58 (above). Do not upgrade the project's SDK. |
| `Could not parse Expo config: ios.googleServicesFile` | Expected when `GoogleService-Info.plist` is not in the repository root. It does not affect Android. |
| `INSTALL_FAILED_UPDATE_INCOMPATIBLE` | The Play Store version is installed. Uninstall it, or use another phone. |

## Builds

Release builds are made with EAS from the `curiouslearning` Expo account,
using the project id in `app.json`. That project holds the Android upload
signing key, so a build from any other project cannot update the app already
on phones. iOS builds, Firebase setup on iOS and TestFlight are described in
`docs/ios-build.md`.

- Sign in once with `npx eas-cli login`, using an Expo account that belongs
  to the `curiouslearning` organisation.
- The Firebase files are not in git. The `eas-build-pre-install` script
  (`scripts/eas-build-pre-install.mjs`) writes `google-services.json` from
  the `GOOGLE_SERVICES_JSON` environment variable on an Android build, and
  `GoogleService-Info.plist` from `GOOGLE_SERVICE_INFO_PLIST` on an iOS
  build, so those variables must be set in the project's EAS environments.
  An iOS build fails if the plist's `BUNDLE_ID` is not the bundle ID in
  `app.json`.
- The three content-server addresses are set per profile in `eas.json`.

| Profile | Output | Use |
|---|---|---|
| `preview` | APK | testers; installs directly on a phone |
| `preview-debuggable` | APK, debuggable | device checks that read the app's files with `adb shell run-as` |
| `production` | Android App Bundle (AAB); iOS App Store build | Google Play; App Store Connect and TestFlight. Cannot be installed directly |

### Languages inside the APK

The Google Play build and the tester builds have no language in them; the
app downloads the languages a parent chooses. That is what the empty
`defaultLanguages.config.json` means; do not edit it to make another build.

To make an APK that carries its own languages and works with no internet,
write a config file of the same shape, for example `preload/my-build.json`:

```json
{
  "primaryPreloadedManifest": { "manifest": "English", "source": "PUBLIC" },
  "secondaryPreloadedManifest": null,
  "additionalPreloadedManifests": []
}
```

Then name it in `CR_PRELOAD_CONFIG`, either in the `env` of a separate
`eas.json` profile or for one local build:

```bash
node scripts/expo-env.mjs preview CR_PRELOAD_CONFIG=preload/my-build.json prebuild --platform android --clean
npm run android:release
```

The content is downloaded during prebuild. That also changes
`assets/bundled-content/index.json`; do not commit it. The next
`npm run android:prebuild` empties it again.

### Publish a release

To publish a release:

1. Check it locally with `npm run android:release`.
2. Raise `android.versionCode` in `app.json` (the next release must be above
   6) and `version` if needed.
3. Optionally build `npm run eas:android:preview` and test that APK, which
   is signed with the real key.
4. Build the bundle with `npm run eas:android:production`.
5. Send it to the Play beta track with `npm run eas:android:submit`. This
   reads the Play service-account key from
   `../../secure/play-service-account.json`, outside the repository. Without
   that key, download the AAB from expo.dev and upload it in Play Console.

## What must not change

A phone with version 2.0.0 keeps its children, progress, downloaded content
and reporting identity through an update only if these stay as they are.
(Version 1.2.0 had another package, so 2.0.0 installs beside it as a new app
and takes over none of its data.)

- Android package `org.curiouslearning.parent` and the signing key.
- The storage keys and value shapes in `docs/specs/DEVSPEC.md` section 3.
- The on-disk layout under `cr-offline/`.
- The Firebase projects, collections and document ids in DEVSPEC section 15.
- The coach code format (`CRP1`) and the coach link format.
- The deep-link scheme `curiouslearningparent`.

## Documentation

`CLAUDE.md` holds the working rules for contributors and coding agents:
conventions, build handling, git and the spec workflow.

`docs/specs/` holds the four specifications (`PRD.md`, `DEVSPEC.md`,
`UISPEC.md`, `TESTSPEC.md`). They are the source of truth for how the app
behaves, and a change to behaviour updates them in the same pull request.
The sections that described the CMS server of the source repository were
removed on 2026-11-30; each heading remains with a one-line note, so section
numbers cited elsewhere still resolve. What the app needs from a content
server is DEVSPEC §14.4.

## Differences from the source repository

- The game and book pack ZIPs (466 MB) were not copied. The test that read
  them, `lib/__tests__/crwpPackImageRefs.test.ts`, was removed with them; that
  check belongs where the packs are built. `npm run crwp:image-baseline`,
  `scripts/build-manifest.js` and `scripts/extract-ftm-level-caps.py` need the
  ZIPs in `assets/standalone-games/` to run.
- The reporting backend (`scripts/telemetry/`, `firestore.rules`,
  `firestore.main.rules`, `scripts/verify-firestore.mjs`,
  `scripts/check-reported-data.mjs`) was copied. The two scripts are run
  directly with `node`; they use your gcloud login.

## Known gaps

- The Facebook SDK `appID` and `clientToken` in `app.json` are placeholders,
  so that SDK does not start.
- `EXPO_PUBLIC_META_INSTALL_REFERRER_DECRYPTION_KEY` is set in no `eas.json`
  profile, so Meta install referrers are recorded undecrypted.
- No iOS build has been made from this code yet; the steps and the iOS-only
  gaps are in `docs/ios-build.md`.
- `eas.json` reads the Play service-account key for `eas submit` from
  `../../secure/play-service-account.json`, outside the repository.

## Licence

MIT. See `LICENSE`.
