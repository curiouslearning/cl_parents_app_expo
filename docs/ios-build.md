# iOS build (issue 43)

The parent app is one Expo codebase for Android and iOS. This page lists what
the repository already does for iOS, the steps that happen outside it, and the
iOS-only gaps still open. Android release steps are in `README.md` ("Builds").

## What the repository sets up

| Item | Where | Value |
|---|---|---|
| Bundle ID | `app.json` → `expo.ios.bundleIdentifier` | `org.curiouslearningparent.app` (same as the Android package; PRD C3) |
| Build number | `app.json` → `expo.ios.buildNumber` | `"1"`; raise it for every upload to App Store Connect (`appVersionSource: local` in `eas.json`) |
| Version | `app.json` → `expo.version` | shared with Android |
| Export compliance | `app.json` → `expo.ios.infoPlist.ITSAppUsesNonExemptEncryption` | `false`: the app only uses HTTPS and the encryption built into iOS, so TestFlight does not ask the export-compliance question for each build |
| Firebase config | `app.json` → `expo.ios.googleServicesFile` | `./GoogleService-Info.plist`, not in git; written on the EAS builder (below) |
| Static frameworks | `expo-build-properties` → `ios.useFrameworks: "static"` | needed by React Native Firebase |
| SKAdNetwork | `app.json` → `expo.ios.infoPlist.SKAdNetworkItems`, `modules/skan` | DEVSPEC §15A.3 |
| Camera text | `expo-camera` plugin → `cameraPermission` | shown by iOS the first time the coach code scanner opens |
| Scripts | `package.json` | `npm run eas:ios:preview`, `npm run eas:ios:production`, `npm run eas:ios:submit`; on a Mac with Xcode, `npm run ios`, `ios:release`, `ios:prebuild` |

### Firebase file on the EAS builder

`npm run eas-build-pre-install` (run by EAS before `npm ci`) calls
`scripts/eas-build-pre-install.mjs`. EAS sets `EAS_BUILD_PLATFORM`:

- `android`: writes `google-services.json` from `GOOGLE_SERVICES_JSON`.
- `ios`: writes `GoogleService-Info.plist` from `GOOGLE_SERVICE_INFO_PLIST`,
  then fails the build unless the plist's `BUNDLE_ID` equals
  `expo.ios.bundleIdentifier` in `app.json`.

A variable holding a file path (an EAS "file" variable) is copied; any other
value is written out as the file's contents. With the variable unset, an
existing non-empty file in the project root is used; otherwise the build
fails. An iOS build does not need the Android file, and the other way round.

## Steps outside the repository

1. **Expo Go on a test iPhone** (no Apple account, no IPA). Install Expo Go
   for SDK 58 from the App Store, run `npm run go` on a computer on the same
   Wi-Fi, and scan the QR code with the iPhone camera. Expo Go runs with the
   native features off (Firebase, Crashlytics, Rive, ad attribution), as on
   Android.
2. **Apple Developer account.** Find the Curious Learning account login
   (Tinsley: "might be in 1Password") and make sure the person building is
   an Admin or App Manager in App Store Connect.
3. **Firebase iOS app.** In Firebase project `curious-reader-parent`
   ("Curious Reader Parent"), open the existing iOS app and check that its
   bundle ID is `org.curiouslearningparent.app`. If it is not, add an iOS
   app with that bundle ID: the bundle ID is permanent (PRD C3) and the
   build fails on a mismatch. Download its `GoogleService-Info.plist`.
4. **EAS variable.** On expo.dev, project `@curiouslearning/curious-reader`
   → Environment variables, add `GOOGLE_SERVICE_INFO_PLIST` as a **file**
   variable with the plist, visibility "Secret", in the `preview` and
   `production` environments (the ones `eas.json` uses).
5. **App Store Connect app.** Create the app record with bundle ID
   `org.curiouslearningparent.app`. The first `eas build` for iOS can
   register the bundle ID and create the distribution certificate and
   provisioning profile when signed in with the Apple account.
6. **Build:** `npm run eas:ios:production` (EAS:
   `eas build --platform ios --profile production`).
7. **TestFlight:** `npm run eas:ios:submit` uploads the build to App Store
   Connect. `submit.production.ios` in `eas.json` is empty, so the first run
   asks for the Apple ID and the App Store Connect app; add `ascAppId` and
   `appleTeamId` there afterwards so later runs do not ask. Add the internal
   testers in App Store Connect → TestFlight. Nothing goes to App Store
   review from this step.
8. Before each later upload, raise `expo.ios.buildNumber` in `app.json`.

`npm run eas:ios:preview` makes an ad hoc build for registered devices
(`eas device:create`); TestFlight is the simpler route for testers.

## iOS-only gaps (for follow-up issues)

Each item below is a known difference or an unverified area on iOS. None
blocks a TestFlight build.

1. **No preloaded content.** APK-preloaded content and Server-Free Mode are
   Android-only (PRD NG5, DEVSPEC §12); an iPhone needs the internet during
   onboarding.
2. **Coach links from messages.** Android opens
   `https://crparentcontent.curiouslearning.net/coach…` in the app through
   an intent filter. iOS has no `associatedDomains` in `app.json` and the
   host has no `apple-app-site-association` file (`docs/coach-link-site/`
   has only the Android `assetlinks` template), so on an iPhone such a link
   opens the browser. The `curiouslearningparent://` scheme works.
3. **Games stored on the phone (fixed, check on a device).** Found in
   Expo Go on an iPhone: games and books did not load properly. The iOS
   WebView gave a downloaded game's `index.html` read access to that one
   file, so its scripts, images and audio were blocked. `app/webview.tsx`
   now passes `allowingReadAccessToURL` = the `cr-offline/` folder for
   local loads (DEVSPEC §10).
4. **Study builds.** `lib/crEvents/telemetryConfig.ts` holds only the
   Android app id for `crparent-cms`; a study build for iOS needs an iOS
   app registered there and its id. Main builds are not affected.
5. **Install attribution.** `modules/installed-app` is Android-only, so iOS
   records install source and referrer as `unavailable` (DEVSPEC §15A.4);
   iOS attribution relies on SKAdNetwork only.
6. **Camera permission text** still says "Lit Coach" (PRD R-26, R-27); iOS
   shows it the first time the scanner opens.
7. **Not yet checked on an iPhone:** Rive avatars, games in the WebView,
   orientation changes per title, the coach code scanner, Firebase reporting
   and Crashlytics (TESTSPEC §10.20).
8. **Export compliance.** `ITSAppUsesNonExemptEncryption: false` assumes
   only HTTPS and iOS-provided encryption; confirm before the App Store
   submission.

## Open questions from issue 43

- Apple Developer account login.
- Whether the Firebase iOS app's bundle ID is `org.curiouslearningparent.app`
  (step 3; the build now checks it).
- Target date and the App Store listing (PRD M4).
