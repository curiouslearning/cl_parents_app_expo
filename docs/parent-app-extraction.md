# Starting an app-only repo from this one

Written 2026-11-29 for the team creating a repo that holds only the Curious
Reader parent app (Expo / React Native). It lists what to take from
`tinsleygalyean/Curious-Learning-Deploy`, what to leave, what to change on the
way, and what must not change if phones that already have the app are to
upgrade cleanly.

Checked against `main` at commit `f771c82` (app version 2.0.0, Android
versionCode 6), plus the nine fixes in section 9. The client test suite
with those fixes: 50 suites, 572 tests, all passing; typecheck clean.

## 1. Read these first

| Document | Use |
|---|---|
| `docs/specs/PRD.md`, `DEVSPEC.md`, `UISPEC.md`, `TESTSPEC.md` | Source of truth for behaviour. Sections that describe the content management server carry a "**Scope: CMS server**" line; everything else is the app. |
| `DEVSPEC.md` §14.4 | Everything the app requests from the content server and every field it reads. A replacement CMS must reproduce this for the app to work unchanged. |
| `DEVSPEC.md` §3 | Every storage key and on-disk path. See section 6 below. |
| `DEVSPEC.md` §15 | Usage reporting: Firebase projects, collections, event shapes. |
| `docs/coach-qr-format.md`, `docs/coach-link-format.md` | Contracts with the Literacy Coach app. |
| `docs/standalone-game-spec.md`, `docs/standalone-game-spec-data.md` | Contracts with the games and books the app hosts. |

## 2. What to take

| Path | What it is |
|---|---|
| `app/`, `components/`, `constants/`, `hooks/`, `lib/` | The app. `lib/` includes its unit tests (`lib/__tests__/`, `lib/crEvents/__tests__/`, `lib/milestones.test.ts`). |
| `modules/installed-app/` (Android, Kotlin), `modules/skan/` (iOS, Swift) | Local native modules: install source and referrer; SKAdNetwork. |
| `plugins/withBundledContent.js`, `plugins/withDebuggableAndroid.js` | Expo config plugins: copy pre-loaded content into the APK; the debuggable preview build. |
| `patches/` | One `patch-package` patch (`react-native-webview`, a TypeScript-only fix for 14.0.1). Applied by the `postinstall` script. The `expo`, `expo-asset` and `@react-native-firebase/firestore` patches were dropped with the Expo SDK 58 upgrade (issue 44). |
| `test/mocks/`, `jest.config.js`, `tsconfig.jest.json` | Client test setup. |
| `assets/avatars/`, `assets/images/`, `assets/standalone-icons/`, `assets/bundled-content/index.json` | Bundled into the app. |
| `assets/standalone-games/games-index.json`, `languages.json`, `crwp-image-ref-baseline.json` | Imported by app code or tests. See section 5 for the ZIPs beside them. |
| `bundled-content/` (55 MB) | The pre-loaded English content baked into every Android build. Removed from git with issue 60: the Play build preloads no language, and other builds download theirs at prebuild (DEVSPEC §12). |
| `defaultLanguages.config.json`, `standalone.config.json` | Which manifest is pre-loaded; a deprecated stub still read by `scripts/build-manifest.js`. |
| `app.json`, `eas.json`, `babel.config.js`, `metro.config.js`, `eslint.config.js`, `tsconfig.json`, `expo-env.d.ts`, `.nvmrc`, `.node-version`, `.npmrc` | Build and tool configuration. |
| `firebase.json` (repo root) | Read by React Native Firebase at build time: turns off advertising-ID collection and sets analytics consent defaults. |
| `scripts/bake-bundled-content.ts`, `build-manifest.js`, `fetch-book-icons.js`, `update-crwp-image-baseline.ts`, `extract-ftm-level-caps.py`, `test-suggested-languages.js`, `verify-install.mjs`, `verify-lockfile.mjs`, `ensure-node.sh` | App build and check scripts. |
| `.github/workflows/portable-test.yml` | CI: `npm ci`, lockfile and install checks, client tests, typecheck, on Node 22.23.5. Runs on every pull request and on pushes to `main`. |
| `docs/specs/`, `docs/coach-*.md`, `docs/coach-link-site/`, `docs/standalone-game-spec*.md`, `docs/ad-conversions-setup.md`, `docs/architecture/{features,offline,onboarding,security-lockdown,manifest-pipeline}.md`, `docs/release/`, `docs/release-notes/` | App documentation. |

## 3. What to leave

| Path | Why |
|---|---|
| `server/`, `shared/schema.ts`, `drizzle.config.ts`, `Dockerfile`, `docker-compose.yml`, `.dockerignore`, `.gcloudignore`, `.env.defaults`, `jest.server.config.js` | The CMS server and its tests. |
| `scripts/deploy-cms.sh`, `with-secrets.sh`, `secrets.manifest`, `cms-mcp-*.mjs`, `seed-*`, `migrate-content-to-db.ts`, `rebuild-static.ts`, `configure-public-cors.ts`, `smoke-public-content-cors.ts`, `upload-public-media.ts`, `test-cdn-invalidation.ts`, `test-manifest-resolution.ts`, `build.js` | CMS operation. Every secret in `secrets.manifest` belongs to the CMS; the app needs none of them. |
| `docs/handoff/`, `handoff/`, `docs/architecture/cms-overview.md`, `docs/cms-hosting-migration-assessment.md`, `docs/third-party-game-spec.md` (upload sections), `docs/qa-public-cms-collision-fixture.md` | CMS and hosting documentation. |
| `.agents/`, `.canvas/` | Notes left by the earlier Replit agent. |
| `server_dist/`, `dist/`, `artifacts/`, `build-*.apk`, `evidence-*`, `task-*-evidence*` | Local build output and test evidence; none of it is tracked. |

Decide case by case:

- `scripts/telemetry/`, `firestore.rules`, `firestore.main.rules`,
  `scripts/verify-firestore.mjs`, `scripts/check-reported-data.mjs`: the
  reporting backend (Firestore rules, BigQuery tables and schedules). It is
  not app code, but it is the other half of DEVSPEC §15 and of TESTSPEC
  §10.8. It has to live with whoever owns reporting.
- `CLAUDE.md` and `.claude/skills/`: written for this combined repo. The
  spec-driven workflow section at the end of `CLAUDE.md` is worth carrying
  over; the hosting and server sections are not.
- The `study/world-bank` branch stays in this repo.

## 4. Changes to make on the way

The app and the server share almost nothing. No file under `app/`,
`components/`, `lib/`, `constants/`, `hooks/`, `modules/` or `plugins/`
imports from `server/` or `shared/`. The only links run the other way:

- `server/packStore.ts` and `server/previewStore.ts` import
  `lib/htmlPatch.ts`. The CMS needs its own copy of that file once the app
  leaves.

`package.json`:

- Rename the package (it is still `expo-app`, version `1.0.0`; the app
  version lives in `app.json`).
- Dependencies used only by the server or its scripts, safe to drop:
  `@aws-sdk/client-s3`, `@google-cloud/storage`, `@modelcontextprotocol/sdk`,
  `@replit/object-storage`, `drizzle-orm`, `drizzle-zod`, `drizzle-kit`,
  `express`, `express-session`, `google-auth-library`, `multer`, `pg`, `zod`,
  `esbuild`, and the matching `@types/*`.
- Dependencies with no import anywhere in the repo. Some are peers of other
  packages, so check each with `npx expo-doctor` before removing:
  `@stardazed/streams-text-encoding`, `@ungap/structured-clone`, `cookie`,
  `expo-asset` (patched, so probably needed), `expo-blur`,
  `expo-glass-effect`, `expo-symbols`, `expo-system-ui`,
  `http-proxy-middleware`, `react-dom`, `react-native-screens`,
  `react-native-svg`, `react-native-web`, `react-native-worklets`, `ws`,
  `zod-validation-error`, `@expo/ngrok`.
  Done 2026-11-30 (issue 2): eleven removed; `expo-asset`, `expo-system-ui`,
  `react-dom`, `react-native-screens`, `react-native-svg` and
  `react-native-worklets` kept because other packages or the build need them
  (DEVSPEC §1).
- Scripts to keep: `postinstall`, `eas-build-pre-install`, `expo:dev:local`,
  `expo:dev:device*`, `start`, `test`, `test:client`, `typecheck`, `lint`,
  `lint:fix`, `verify:install`, `verify:lockfile`, `crwp:image-baseline`,
  `qa:android:offline*`. Drop the `server:*`, `db:*`, `test:server*`,
  `public:*`, `seed:*`, `firestore:*`, `secrets:*` and `verify:env` scripts.
- Replit leftovers to remove: the `expo:dev` script (it needs
  `$REPLIT_DEV_DOMAIN`); the first half of `eas-build-pre-install`, which
  rewrites a Replit registry URL in the lockfile on every build (keep the
  second half, which writes `google-services.json`); the Replit paragraph in
  `metro.config.js`; the "Replit Secrets" comment in `.gitignore`.

Configuration:

- `tsconfig.json`: remove the `@shared/*` path.
- `app.json`: `expo-router` `origin` is `https://cms.curiouslearning.net/`;
  the Android intent filter claims `https://crparentcontent.curiouslearning.net/coach`;
  the Facebook SDK `appID` and `clientToken` are placeholders (all zeros), so
  that SDK does not start; the camera permission text still says
  "Lit Coach" where the app now says "Reading Coach".
- `eas.json`: all three profiles point at today's hosts
  (`EXPO_PUBLIC_DOMAIN=cms.curiouslearning.net`,
  `EXPO_PUBLIC_CMS_BUCKET_BASE_URL=https://cms.curiouslearning.net/`,
  `EXPO_PUBLIC_PUBLIC_BUCKET_BASE_URL=https://crparentcontent.curiouslearning.net/`).
  Pointing the app at the new CMS is a change to these three values, provided
  the new CMS serves the paths in DEVSPEC §14.4. `submit.production` reads a
  Play service-account key from `../../secure/play-service-account.json`,
  outside the repo.
- `google-services.json` is not in git. On an EAS build the
  `eas-build-pre-install` script writes it from the `GOOGLE_SERVICES_JSON`
  environment variable. `app.json` also names `./GoogleService-Info.plist`
  for iOS; on an iOS EAS build the same script writes it from
  `GOOGLE_SERVICE_INFO_PLIST` (issue 43, `docs/ios-build.md`). No iOS build
  has been made from the current code yet.
- `EXPO_PUBLIC_META_INSTALL_REFERRER_DECRYPTION_KEY` is read by the app but
  set in no `eas.json` profile; without it Meta install referrers are
  recorded undecrypted.
- Node 22.23.5 everywhere (`.nvmrc`, `.node-version`, `package.json` engines, `eas.json`, CI).

## 5. Large files

- `assets/standalone-games/*.zip` is 466 MB of game and book packs and
  accounts for most of the 1.5 GB of git history. The ZIPs are not shipped in
  the app (they are outside `assetBundlePatterns`). They are read only by one
  test, `lib/__tests__/crwpPackImageRefs.test.ts` (129 of the 572 tests),
  which checks every book pack for missing images, and by
  `scripts/extract-ftm-level-caps.py` and `scripts/build-manifest.js`. A new
  repo can leave the ZIPs behind if that test moves to wherever the packs are
  built; the three JSON files in that folder must come along.
- Copying the files into a fresh repo instead of keeping history avoids
  carrying the 1.5 GB. If history is kept, filter it to the paths in
  section 2.

## 6. What must not change

For a phone with 2.0.0 installed to upgrade and keep its children, progress,
downloaded content and reporting identity (1.2.0 used the package
`org.curiouslearningparent.app`, so it cannot upgrade to 2.0.0; issue 58):

- Android package `org.curiouslearning.parent` and the upload signing key
  held in the EAS project (`owner: curiouslearning`, project id in
  `app.json`). Build from the same EAS project or move the credentials.
- `versionCode` above 6.
- The storage keys and their value shapes in DEVSPEC §3. Three keys do not
  follow the `@cr_` naming and are easy to get wrong:
  `@curious_reader_cr_user_id` (the device's reporting id),
  `@curious_reader_total_usage`, `@curious_reader_cached_apps`.
- The on-disk layout under `cr-offline/` (DEVSPEC §6.5, §12).
- The Firebase projects, collections and document ids in DEVSPEC §15, and
  the same `google-services.json`.
- The coach code format (`CRP1`) and coach link format.
- The deep-link scheme `curiouslearningparent`.

## 7. Behaviour worth knowing before changing anything

- **Server-Free Mode is off by default.** A fresh install, and a phone
  updated from an earlier version on which the switch was never set, reads
  the content server when it is online: the manifest is refreshed, updates
  are checked, content is downloaded, and the language screen and Settings
  list the published languages under "More languages". A phone on which
  staff set the switch keeps its stored value. With the switch on (PIN-gated
  Developer section of Settings, Android builds only) the app makes no
  content requests, a language that is not pre-loaded cannot be chosen and
  content does not update.
- **A build with a first language baked into the APK does not need the
  network to start.** The baked content is the fallback: onboarding does not
  pause offline, the games and books play, and the child home screen shows
  "No internet. Games and books still work." The pre-loaded selection stays
  the baked snapshot; only a live language selection refreshes. For a live
  selection, a baked copy of a game that lacks a pack the published manifest
  asks for is replaced by a download (`isBundledCurrentForApp` in
  `lib/bundledContent.ts`).
- **First run and coach links.** A baked first language rules: the app goes
  past the language screen to Choose Avatar, the same online and offline,
  without waiting for the Play Store, and a language carried by a coach
  link through the install is not applied (the coach is still added). With
  no first language baked in, onboarding waits up to 2 seconds for the Play
  Store, then shows the language screen with the link's language marked;
  the parent taps a language to confirm. A `?lang=` link that opens the app
  still wins over the baked language.
- The list of languages the app can suggest comes from the bundled
  `assets/standalone-games/languages.json`, not from the CMS. A language
  added in the CMS appears in the full list but is never suggested until that
  file is updated.
- The interface language is fixed at build time: English on main builds. Six
  other string tables exist (`lib/i18n/strings/`) and are complete by key, but
  about 70% of each is still English text.
- Usage reporting goes to Firebase project `curious-reader-parent` from main
  builds. `EXPO_PUBLIC_FIRESTORE_SYNC=off` in an `eas.json` profile turns it
  off for that build.
- iOS: pre-loaded content is Android-only, and there is no current iOS build;
  the build steps and the iOS-only gaps are in `docs/ios-build.md`.

## 8. Tests

- `npm test` runs the client suite (needs nvm; without it:
  `node ./node_modules/jest/bin/jest.js --config jest.config.js --runInBand`).
  `npm run typecheck`, `npm run lint`.
- All automated app tests are unit tests of `lib/`. There are no component,
  end-to-end or native-module tests; TESTSPEC marks those sections "not
  automated" and keeps the intended cases.
- Screen behaviour is verified by hand on a device; the checklist and
  recorded results are TESTSPEC §10.

## 9. Open items found while preparing this

The specs were checked line by line against the code on 2026-11-29 and
corrected. These are things in the code, not the specs, that the check turned
up.

Fixed the same day. Items 2, 6 and 8 have unit tests and item 9 has unit
tests for its rule helpers. A device pass on 2026-11-29 (TESTSPEC §10.18)
confirmed items 1, 2, 3 and 5 and the baked-language half of item 9, online
and offline; items 4, 6 and 7 could not be told apart or seen on the phone:

1. The language list showed each language twice when the phone had no
   suggested languages. `components/LanguageSelect.tsx` now lists each
   language once.
2. Most languages were never suggested, because suggestions matched only on
   the bundled `tagId` ("English - US", "isiZulu") while the list uses the
   content server's display name ("English", "Zulu"). Against the live
   listing 15 of 62 languages matched. `lib/useSuggestedLanguages.ts` now
   matches on any of the four bundled names and all 62 match.
3. The Developer caption for Block Outside Traffic said "Default ON"; it now
   says "Default OFF. Turn ON only for testing." (`app/settings.tsx`).
4. With one child, the avatar's mood followed the phone's total play,
   including parent-app time. It now follows that child's own play, as it
   already did with two to four children (`app/index.tsx`).
5. Early events in a launch carried `country: 'unknown'`, no language and
   empty attribution. `AppContext` now fills the reporting stamps at launch
   and whenever they change, not only at the first summary flush.
6. A pack missing from a bucket was retried at `/api/content/pack/...` on the
   bucket's host, where that path cannot exist. The retry now happens only
   when the app reads straight from the CMS server
   (`legacyPackRouteAvailable` in `lib/packDownload.ts`).
7. Each download fetched every app icon again, because the finalize step
   deleted the folder holding it. The step now keeps `icon.png`.
8. `lib/__tests__/contentBucket.test.ts` claimed to test the bucket default
   but passed only because of the test before it. It now asserts the real
   default (PUBLIC).
9. A coach link's language could be lost or applied by chance on a first
   install. The app reads the link from the Play install referrer, which
   arrives a moment after the first launch; a build with a first language
   in the APK skipped the language screen without waiting for it, and with
   Server-Free Mode on by default only languages already in the APK could
   match at all. The rule is now fixed. A build with a first language baked
   in (the standard build until issue 60: English) uses that language: it goes straight to
   Choose Avatar, online or offline, does not wait for the Play Store and
   does not apply the link's language. A build with no first language baked
   in shows the loading spinner until the Play Store answers, for at most 2
   seconds, and then the language screen with the link's language marked
   when it is in the list; the parent taps a language to confirm, and
   nothing downloads before that. The coach is added in both cases, and a
   `?lang=` link that opens the app still wins over the baked language.
   Server-Free Mode is now off by default (section 7), so the list holds the
   published languages. The rule lives in `hasPreloadedPrimary`,
   `shouldWaitForInstallReferrer` and `INSTALL_REFERRER_WAIT_MS` in
   `lib/manifestPicker.ts`, with unit tests in
   `lib/__tests__/manifestPicker.test.ts`; `app/onboarding.tsx` applies it.

Still open:

- The no-baked-language half of item 9 (the two-second wait and a coach
  link through a real Play Store install) has unit tests for its helpers
  only; it has not been run on a phone.
- After a launch with no network, the language listing stays empty when the
  network returns, until the app is restarted or the refresh on the
  child-home banner is tapped. With Server-Free Mode off by default this
  now affects every phone that first opens offline.

Dead code: `sweepOrphanedContent`, `isLanguageFullyBundled`,
`getBundledManifestForRole`, `handleBack` in `app/webview.tsx`,
`recordReadAloudPlay` and the `ReadAloudContext` type, the `enrol.*`,
`common.continue` and `common.skip` strings, and the tests that still check
the intro-video URL the app no longer loads.

Text a parent can reach that is still outside the string table: the camera
permission text in `app.json` ("Lit Coach"), the web fallback in
`app/webview.tsx` (it names the "Replit web preview"), the "Missing or broken
assets" alert, the "Alternative manifest changed" alert, and the status lines
for alternative manifests in `components/LanguageSelect.tsx`.

Design-rule deviations are listed in UISPEC S8.6 and S8.7 (corner radii of 18
and 20, tap targets under 48 dp, hard-coded colours in two screens, missing
accessibility labels). `constants/theme.ts` exports `Space`, `Radius` and
`Type`, but no screen uses them yet.

Stale comments that contradict the specs (the specs are right):
`lib/crEvents/types.ts`, `stamps.ts`, `deviceState.ts`, `emit.ts`,
`containerEvents.ts`, `firestore.ts` and `telemetryConfig.ts`;
`lib/crashReporting.ts`; `lib/i18n/index.ts`; `lib/study.ts`;
`lib/serverFreeMode.ts`; `lib/offlineGames.ts`; `app/onboarding.tsx` and
`app/_layout.tsx` (reminder screen); `firestore.rules` (retention).
