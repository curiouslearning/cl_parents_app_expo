# DEVSPEC — Curious Reader

**Status:** v2.88 (§5.4: language links after a Play Store install and on a set-up phone) · **Last updated:** 2026-12-31
**Trace target:** PRD v1.51 (R-01…R-27, G1…G6) · UISPEC v1.53 · TESTSPEC v1.96

This document is the source of truth for **what the system does and how it
must behave**. UI presentation lives in the UISPEC; verification lives in
the TESTSPEC.

---

## 1. Stack and runtime

| Concern | Choice |
|---------|--------|
| App framework | Expo SDK 58 (React Native 0.88, New Architecture only, Hermes v1), Expo Router (file-based) |
| Language | TypeScript (strict), React 19.3, React Compiler enabled (`babel-plugin-react-compiler` 1.x) |
| Native modules (app) | From `package.json`, all imported by app code: `react-native-webview`, `expo-file-system` (imported as `expo-file-system/legacy`), `expo-screen-orientation`, `@react-native-async-storage/async-storage`, `expo-camera` (Reading Coach code scanner only, §7D.3), `rive-react-native` (animated avatars), `react-native-qrcode-svg` + `react-native-svg` (visit code, §7C), `expo-image`, `expo-linear-gradient`, `expo-haptics`, `expo-linking`, `expo-localization` (device locale and country), `expo-application` (app version), `expo-constants`, `expo-splash-screen`, `expo-status-bar`, `expo-font` with `@expo-google-fonts/fira-sans` and `@expo-google-fonts/montserrat`, `@expo/vector-icons`, `react-native-safe-area-context`, `react-native-gesture-handler`, `react-native-keyboard-controller`, `react-native-reanimated` (loading skeleton), `@tanstack/react-query`, `@react-native-firebase/{app,auth,firestore,analytics,crashlytics}` (v27, called only through the modular API: `getApp`, `getFirestore`, `getAuth`, `getAnalytics`, `getCrashlytics`; v26 removed the namespaced `firebase.app()` / `firestore()` API), `react-native-fbsdk-next`. Two local Expo modules: `modules/installed-app` (`InstalledApp`, Kotlin, Android only, §16) and `modules/skan` (`Skan`, Swift, iOS only, §16A). Config plugins: `plugins/withBundledContent.js` (§12.2), `plugins/withDebuggableAndroid.js` (only when `CR_ANDROID_DEBUGGABLE=1`), `expo-build-properties` (iOS static frameworks; Android `kotlinVersion: "2.4.0"`, because the Firebase Android SDK that React Native Firebase 27 uses is built with Kotlin 2.4 and the React Native 0.88 default of Kotlin 2.2 cannot read it, and `enableMinifyInReleaseBuilds: false`, which keeps R8 off in release builds as before SDK 58), `expo-splash-screen` (the splash image, 200 dp wide, on `#FFFFFF`; SDK 58 no longer builds the native splash from the top-level `splash` key). `patches/` holds one TypeScript-only patch for `react-native-webview` 14.0.1. `package.json` also lists five packages no app file imports, kept because something else needs them: `expo-asset` (a dependency of `expo`), `expo-system-ui` (applies `userInterfaceStyle` on Android when the native project is generated), `react-dom` (a required peer of the web parts of `expo-router`; pinned to the `react` version), `react-native-screens` (a required peer of `expo-router`) and `react-native-worklets` (a required peer of `react-native-reanimated`, used by its Babel plugin); `expo-web-browser` is present only as a config plugin. `fflate` is imported by `lib/crwpPackIntegrity.ts`, which only a test and a script use, not the running app |
| Data reporting | `@react-native-firebase/app` + `@react-native-firebase/firestore` with the destination chosen by build type (§15.0): **main builds use the default Firebase app → project `curious-reader-parent`**; **study builds use a secondary `telemetry` app → project `crparent-cms`** (JS-initialised from `lib/crEvents/telemetryConfig.ts`). The default app / `googleServicesFile` also serves §15A ads + Crashlytics. **Requires an EAS / dev-client build.** In Expo Go, on web, or while the telemetry config holds placeholders, reporting is disabled by the §15 capability gate and a one-time warning is shown; the rest of the app runs normally. A build made with `EXPO_PUBLIC_FIRESTORE_SYNC=off` disables Firestore reporting and anonymous sign-in on purpose, with no warning (§15.6; every `eas.json` profile sets it to `on`). |
| ZIP | `fflate` — Node-only, in `lib/crwpPackIntegrity.ts` and `scripts/update-crwp-image-baseline.ts` (§6.1); never imported by app code. The client has no ZIP pipeline: server content arrives per file (§6.5) and APK-preloaded content is baked in at build time (§12) |
| Content server | Not in this repository. The app reads the hosts set per profile in `eas.json` (today `https://cms.curiouslearning.net` for the CMS and `https://crparentcontent.curiouslearning.net` for the PUBLIC bucket on Cloudflare R2); what it requests is §14.4 |
| Client dev port | Expo packager on `8081` |
| Persistence | AsyncStorage for state; `FileSystem.documentDirectory/cr-offline/` for content |
| Bundle ID | `org.curiouslearning.parent` (iOS + Android) from 2.0 on, also for the sideloadable builds. Android 1.2.0 and earlier used `org.curiouslearningparent.app`, so Android treats 2.0 as another app: it installs beside 1.2.0, on a new Play listing, and there is no upgrade path (PRD C3) |
| App version | `2.0.0`, Android `versionCode` 6, iOS `buildNumber` `"1"`, set in `app.json` (`appVersionSource: local` in `eas.json`). The released Play version is 1.2.0 (versionCode 5); each Play upload needs a higher `versionCode`, and each App Store Connect upload a higher `buildNumber`. The version is sent on every record as `metadata.container_app_version` (§15.3) and reaches `analytics.device_summary.app_version` |
| Deep-link scheme | `curiouslearningparent` |
| Supported Android versions | Android 7 (API 24) and newer, with no upper limit: no `maxSdkVersion` is set, so the app installs on the latest Android. Set in `app.json` through `expo-build-properties`: `minSdkVersion` 24 (the lowest Expo SDK 58 supports), `compileSdkVersion` 37 (Android 17) with `buildToolsVersion` `"37.0.0"`, and `targetSdkVersion` 36, the level Expo SDK 58 supports and Google Play requires for updates since 2026-08-31. The target is not a maximum: Android 17 runs the app with Android 16 behaviour. Raising the target to 37 turns on Android 17 behaviour changes (the portrait lock is ignored on screens 600 dp and wider; local network access needs a permission), so it needs its own device pass. `androidVersionRange.test.ts` guards these values. The games and books run in the phone's WebView, which is updated separately from Android: on the WebView 52 of an un-updated Android 7 image neither engine starts (§10.25 of the TESTSPEC) |
| App name / orientation | `app.json`: name "Curious Learning Parent", slug `curious-reader`, portrait, new architecture on, typed routes on. The WebView player changes orientation per title (§10.2) |
| iOS | Same codebase and bundle ID; built with EAS (`production` profile) and sent to TestFlight with `npm run eas:ios:submit` (`docs/ios-build.md`). `app.json` sets `ios.buildNumber`, `ios.googleServicesFile` (`./GoogleService-Info.plist`, §15.9), `infoPlist.ITSAppUsesNonExemptEncryption: false` (HTTPS and iOS-provided encryption only) and `infoPlist.SKAdNetworkItems` (§15A.3); `expo-build-properties` sets static frameworks; the camera text comes from the `expo-camera` plugin. No preloaded content (§12) and no `InstalledApp` module (§16) on iOS. No universal links: the `/coach` https link opens the app on Android only (§7D.6) |
| Android permissions | Camera (through the `expo-camera` plugin, `recordAudioAndroid: false`). `app.json` blocks `AD_ID`, `RECORD_AUDIO` and the three `ACCESS_ADSERVICES_*` permissions. One intent filter: `https://crparentcontent.curiouslearning.net/coach…` (§7D.6) |

## 2. High-level architecture

**Scope: app** (the tree below). The content server is not in this
repository and is not needed to run the app; what the app requests from it
is §14.4.

```
┌──────────────────────────────────────────────────────────────────────────┐
│  EXPO APP (React Native)                                                 │
│                                                                          │
│  app/_layout.tsx ──► AppProvider (lib/AppContext.tsx)                    │
│       ├─ DeepLinkRouter     custom-scheme links to a known route (§4)    │
│       ├─ LinkListener       coach and language links (§7D.3, §5.4)       │
│       ├─ ScreenLockGuard    return from background → profile screen (§4) │
│       ├─ OnboardingGate     /onboarding until onboarded, then / (§4)     │
│       └─ OfflineSetup       global download progress modal               │
│                                                                          │
│  app/                                                                    │
│    onboarding.tsx     first run (§5)                                     │
│    index.tsx          profile screen: Parent / child avatars (§7)        │
│    home.tsx           child home (§8)                                    │
│    parent-home.tsx    parent home (§9)                                   │
│    settings.tsx       settings (§11)                                     │
│    webview.tsx        game / book player (§10)                           │
│    +native-intent.tsx every system path opens "/" (§7D.6)                │
│    +not-found.tsx                                                        │
│                                                                          │
│  components/                                                             │
│    AppCard, LoadingSkeleton                 child home                   │
│    LanguageSelect, LanguagePicker           the one language screen      │
│    OnboardingJourney, ChooseAvatarPanel,    avatar screen, add child     │
│      AddChildModal, AnimatedAvatar                                       │
│    LitCoachSection                          My Reading Coach, scanner    │
│    OfflineSetup                             download progress            │
│    ErrorBoundary, ErrorFallback,                                         │
│      KeyboardAwareScrollViewCompat                                       │
│                                                                          │
│  hooks/useCoachArrival                                                   │
│                                                                          │
│  constants/colors, constants/theme          design tokens (§4.1)         │
│                                                                          │
│  lib/                                                                    │
│    AppContext                  all shared state, boot, timers            │
│    State and identity          userId, childProfiles, childLaunch,       │
│                                habit, avatars, onboardingLevels, study   │
│    Manifests and selection     manifest, manifestSlots, manifestPicker,  │
│                                onboardingManifestPicker,                 │
│                                defaultLanguages, bakerConfig,            │
│                                bakerCommit, contentBucket,               │
│                                serverFreeMode, query-client              │
│    Content on the phone        offlineGames, packDownload,               │
│                                downloadRateLimit, bundledContent,        │
│                                htmlPatch, iconArtifacts, cacheInventory, │
│                                contentReplacementBackup,                 │
│                                replacementTestHooks, offlineQaLog,       │
│                                crwpPackIntegrity (test / script only)    │
│    Progress and display        ftmProgress, ftmLevelCaps, bookMinutes,   │
│                                titles, types                             │
│    Languages and text          deviceLocale, useSuggestedLanguages,      │
│                                localeLanguages.json, i18n/ (§17A)        │
│    Reading Coach               litCoach, coachQr, coachUpdate,           │
│                                screenLockHold                            │
│    Reporting                   crEvents/{ingest, validate, emit, outbox, │
│                                firestore, firestore.web, deviceState,    │
│                                stamps, containerEvents, telemetryConfig, │
│                                types}, milestones, adAttribution,        │
│                                installReferrer, crashReporting, appLog   │
│                                                                          │
│  defaultLanguages.config.json   Play preload roles, all empty (§12)      │
│  assets/avatars/*.png, riv/*.riv                child avatars            │
│  assets/bundled-content/index.json              APK-preload index (§12)  │
│  assets/standalone-games/games-index.json       bundled fallback manifest│
│  assets/standalone-icons/, assets/images/                                │
│                                                                          │
│  modules/installed-app   Android, Kotlin (§16)                           │
│       ├─ getInstallerPackageName()                                       │
│       ├─ getInstallReferrer()                                            │
│       └─ decryptMetaReferrer(dataHex, nonceHex, keyHex)                  │
│  modules/skan            iOS, Swift (§16A)                               │
│       └─ updateConversionValue(fine, coarse, lockWindow)                 │
│                                                                          │
│  plugins/withBundledContent.js     bakes content into the APK (§12.2)    │
│  plugins/withDebuggableAndroid.js  debuggable release, QA builds only    │
│  plugins/withLaunchLinkOnce.js     a coach link acts once (§7D.6)        │
└──────────────────────────────────────────────────────────────────────────┘
        │                          │                          │
        ▼                          ▼                          ▼
  APK assets                Content bucket (static      On-device Firestore
  file:///android_asset/    files, read only):          → online Firestore
  cr-bundled/ (§12)         static/manifest.json,       → BigQuery (§15)
  read with no network      static/manifests/…,
                            static/packs/<id>/…         Firebase Analytics,
                            PUBLIC bucket by default;   Facebook SDK (§15A),
                            not while Server-Free       Crashlytics (§15.10)
                            Mode is on (§14.4)
```

Content is **static-first**: the app reads pre-built files from the active
bucket. The PUBLIC bucket (Cloudflare R2,
`https://crparentcontent.curiouslearning.net/`) is the default and has no
API fallback. Only when the Developer "Content Bucket" switch selects the
CMS bucket does `lib/manifest.ts` fall back to the CMS's `/api/manifest` and
`/api/manifests` routes. Server-Free Mode is a Developer switch that is off
by default; while it is on, on an installed Android build, the app makes no
content request at all and runs from the APK assets and whatever is already
saved (§14.4).

The app is single-process. Native code outside what Expo and the listed
packages ship is the two local modules above: Android-only code in
`modules/installed-app/android/`, iOS-only code in `modules/skan/ios/`.

## 3. Persistent state

The storage keys and value shapes below must not change: an installed 2.0
depends on them. The Android package id is new in 2.0 (`org.curiouslearning.parent`,
§1), so a 2.0 install starts with empty storage and never reads the storage
of a 1.2.0 app on the same phone.

**Scope: app.** §3.0 described the CMS server of the source repository and
was removed on 2026-11-30.

### 3.0 CMS browser sessions

_Removed 2026-11-30. This section described the CMS server of the source repository `tinsleygalyean/Curious-Learning-Deploy`; the app's contract with a content server is DEVSPEC §14.4._

### 3.1 AsyncStorage keys

Every key the app code names is listed here; the list was checked against a
search of `app/`, `components/`, `lib/` and `hooks/` for key literals. A new
codebase that wants an upgraded install to keep its data must read these
exact names and shapes.

Three prefixes are in use: `@cr_…` (most keys), `@curious_reader_…` (the
oldest keys, kept under their original names) and `@ftm_progress_…`. A
`_v1` / `_v2` suffix changes when the stored shape changes. Unless a row
says otherwise, a flag is stored as the string `'true'` / `'false'` and a
number as its decimal string.

"Legacy" in the tables means: nothing in the current code writes the key,
but it is still read (to migrate or to report an old answer), so an upgraded
phone may hold it.

**Identity and install**

| Key | Value | Written by | Read by | Purpose |
|-----|-------|------------|---------|---------|
| `@curious_reader_cr_user_id` | string | `lib/userId.ts` `getOrCreateCrUserId` (once) | boot; every record and stamp (§15) | Device id `cr_user_id`: 26 base-32 characters followed by a date-time stamp. Never regenerated. See "Once-only ids" below |
| `@cr_date_of_install_v1` | ISO-8601 string | boot (once) | summary flush, visit code, child-profile migration (first child's `createdAt`) | First-launch time |
| `@cr_country_installed_v1` | string (country code) | boot (once, when the device reports one) | summary flush | Device country at install |
| `@cr_install_referrer_v1` | `InstallReferrerRecord` JSON | `lib/installReferrer.ts` (once; rewritten in place when a later build can decrypt a Meta payload) | boot, summary flush, Settings Install Attribution card, coach hand-over (§7D.6), onboarding language (§7D.6) | Play Install Referrer capture (§15A.4) |

**Once-only ids.** `getOrCreateCrUserId` (`lib/userId.ts`) and
`getOrCreateChildId` (`lib/crEvents/deviceState.ts`) both use
`readOrCreatePersistedId` (`lib/persistedId.ts`) and follow three rules:

- **One read per launch, shared.** The first call keeps its in-flight
  promise; calls that arrive while it runs (at a cold start: boot, child-profile
  load, the summary flush, ingest, onboarding events) wait for the same
  promise and get the same id. The id is then kept in memory for the launch.
- **Never an unsaved id.** Each attempt reads the key first and returns a
  stored value; only an empty key gets a new id, which is returned only once
  `setItem` has succeeded. A storage error is retried up to three times in
  all (50 ms, then 100 ms apart); if every attempt fails the call throws,
  and the caller writes nothing (§15.2, §15.5). Before 2026-12-01 a failure
  returned a fresh id that was never saved, so records were written under an
  id the next launch replaced.
- **A failure is not cached.** A rejected call clears the in-flight promise,
  so the next caller tries storage again. For the child id,
  `setActiveChildId` sets the in-memory id at once and, if a first
  read-or-create is still running, waits for it before saving, so the chosen
  child is the one that ends up stored.

`@cr_date_of_install_v1` and `@cr_country_installed_v1` have one writer,
`loadData` (§4), which runs its steps in order, so two callers never race
for them; if the write fails the value is used for that launch only and a
later launch records its own. They are not identities, so nothing splits.
`@cr_install_referrer_v1` is captured through one shared promise
(`captureInstallReferrerOnce`, which also clears it on failure) from the
Play Store's own data, so a retry records the same referrer.

**Onboarding**

| Key | Value | Written by | Read by | Purpose |
|-----|-------|------------|---------|---------|
| `@cr_onboarded_v1` | `'true'` or absent | `AppContext.markOnboarded`; removed by the boot gate (§4 step 6) | boot | Onboarding finished |
| `@cr_onboarding_level_v1` | string | `AppContext.setOnboardingLevel` / `persistOnboardingLevel` | boot, summary flush, `app/onboarding.tsx` on mount (§5.2) | Last onboarding screen reached (`primary`, `avatar`), or `all` once finished. Older versions also wrote `promise`, `social_proof`, `commitment`, `reminder`, `journey_<n>` |
| `@cr_primary_selection_committed_v1` | `'true'` or absent | boot (when a Primary selection is found committed) and `replaceManifestSlot` on a Primary commit | boot | A Primary manifest selection has been committed. `markOnboarded` refuses to run without it (§5) |
| `@cr_reminders_enabled_v1` | `'true'` / `'false'` | **Legacy** (the reminder screen of versions before v2.49) | boot | Reported as `reminders_opt_in` (§15.5); absent reports `null` |
| `@cr_onboarding_video_pct_v1` | number | **Legacy** (the intro-video screen of versions before v2.43) | boot | Reported as the onboarding video percentage (§15.5) |
| `@cr_onboarding_commit_v1` | string | **Legacy** (the commitment screen of versions before v2.43) | boot | Reported as the commitment answer (§15.5) |

**Language and manifest selection**

| Key | Value | Written by | Read by | Purpose |
|-----|-------|------------|---------|---------|
| `@cr_manifest_slots_v3` | JSON `{version: 5, primary, secondary, tertiary, childSlot}`; `primary` / `secondary` / `tertiary` are `ManifestSlotSelection` (secondary and tertiary may be `null`), `childSlot` is `'primary'`, `'secondary'` or `'tertiary'`. Version 4 (`{version: 4, primary, secondary, childSlot}`, app 1.x and earlier 2.0 builds) is still read and upgraded to 5 with `tertiary: null` | manifest-slot persistence in `AppContext` | boot, replacement recovery, Settings Developer (shown raw) | The committed Primary, Secondary and Tertiary selections and which one the child last used. The key suffix `_v3` is older than payload versions 4 and 5 |
| `@cr_slot_replacement_journal_v1` | JSON `{version: 1, state: 'acquiring' or 'ready', kind, nextSelection, backup: {rootPath, entries[]}}` | `replaceManifestSlot` | boot recovery, Settings Developer (shown raw) | A slot replacement in progress (§14.2); removed after commit, recovery or rollback |
| `@curious_reader_selected_language` | string (language display name) | `lib/manifest.ts` `saveLanguage`, called whenever the active language changes | boot (`getSavedLanguage`; `'English - US'` when absent) | Active language name. Used at boot only as a fallback for the Primary label when no slot data resolves |
| `@cr_child_lang_slot` | `'primary'` / `'secondary'` (`'tertiary'` is never written here) | Only one path today: set to `'primary'` when the Secondary language disappears while the child was on it. The live value is `childSlot` in the snapshot | boot, as a fallback when there is no snapshot | Which slot the child last used |
| `@cr_primary_language` | string | **Legacy** | boot, as a fallback when there is no snapshot and no legacy slot key | Primary language display name |
| `@cr_secondary_language` | string or `'null'` | **Legacy** | boot, same fallback | Secondary language display name |
| `@cr_primary_manifest_slot_v2` | `ManifestSlotSelection` JSON | **Legacy** | boot, when there is no v4 snapshot | Older per-slot Primary selection |
| `@cr_secondary_manifest_slot_v2` | `ManifestSlotSelection` JSON or `'null'` | **Legacy** | boot, when there is no v4 snapshot | Older per-slot Secondary selection |
| `@cr_offline_langs_v1` | JSON `string[]` | `runDownloadForLanguage`; trimmed by the cache-clearing and backfill paths | backfill check when the active language changes | Languages whose download completed |
| `@curious_reader_cached_apps` | JSON `number[]` | `AppContext.markAppCached` (a tile was opened) | boot, into `cachedAppIds` | App ids opened at least once. No screen reads `cachedAppIds` today |

**Manifest caches** (`lib/manifest.ts`; `<bucket>` is `public` or `cms`)

| Key | Value | Written by | Read by | Purpose |
|-----|-------|------------|---------|---------|
| `@curious_reader_manifest:<bucket>` | manifest JSON | `fetchManifest` after a successful fetch | `fetchManifest` when offline or in Server-Free Mode | Last global manifest for that bucket |
| `@curious_reader_manifest_version:<bucket>` | string | same | same | Its version |
| `@curious_reader_manifest_timestamp:<bucket>` | epoch ms | same | same (shown as last synced) | When it was fetched |
| `@cr_manifest_list_v1:<bucket>` | JSON `{manifests: ManifestListingEntry[]}` | `listManifests` | `listManifests` when offline or in Server-Free Mode | Last manifest listing |
| `@cr_static_manifest_v1:<bucket>:<manifestId>` | manifest-document JSON | the per-manifest fetch in `lib/manifest.ts` | same, when offline or in Server-Free Mode | Last copy of one manifest document |
| `@cr_static_manifest_ts_v1:<bucket>:<manifestId>` | epoch ms | same | same | When it was fetched |

The code never reads or writes the first three names without the
`:<bucket>` suffix.

**Children** (§7A)

| Key | Value | Written by | Read by | Purpose |
|-----|-------|------------|---------|---------|
| `@cr_children_v1` | JSON `{version: 1, children: ChildProfile[]}`, `ChildProfile = {id, avatarId, createdAt, name?, removedAt?, removedFlushed?}` | `lib/childProfiles.ts` | boot; profile screen, parent home, Settings, summary flush, visit code (all through `AppContext`) | The child profiles in creation order, removed ones included |
| `@cr_child_stats_v1` | JSON `Record<childId or 'parent', {playSeconds, sessions, usageByDay, appUsage, dailyEmitted?, longestHabitDays?}>`; `usageByDay` is `Record<YYYY-MM-DD, {seconds, sessions}>`, `appUsage` is `Record<appId, {appId, title, totalSeconds, sessions, lastUsed}>` | `lib/childProfiles.ts` (child-area timer and entry, WebView sessions, habit, daily-usage emit) | parent home, profile-screen mood (two to four children), Settings (removed children), summary flush, visit code | Per-child totals. The `parent` entry holds per-app time of parent-app sessions (§7A.3) |
| `@cr_child_languages_v1` | JSON `Record<childId, {manifestId, source, displayName}>` | `lib/childLanguages.ts`: the child's globe, and once at the first start with per-child languages | boot; child home | The language each child plays in (§7A.5). A child with no entry plays in the first language |
| `@cr_child_id_v1` | string (UUID v4) | `lib/crEvents/deviceState.ts` `getOrCreateChildId`: created once, then **rewritten every time the active child changes** (`setActiveChildId`) | ingest stamps, summary flush, `lib/childProfiles.ts` at load | The **active** child's id. Before child profiles existed it was the one child's id, which is why profile #1 keeps it. See "Once-only ids" below |
| `@cr_child_avatar_v1` | string (avatar id, e.g. `a03`) | `AppContext.setChildAvatar` (onboarding's avatar screen) | boot, child-profile migration | Avatar chosen in onboarding. Since child profiles, each profile's `avatarId` is the value the screens use |
| `@ftm_progress_<childId>_<lang>` | JSON `{maxLevel, levelCount}` | `lib/ftmProgress.ts` `saveFtmProgress`, from the WebView scrape (§10.4) | parent home, summary flush, visit code | One child's Feed the Monster progress in one language (`<lang>` is the game's `cr_lang`) |
| `@ftm_progress_<lang>` | JSON `{maxLevel, levelCount}` | **Legacy** (versions before child profiles) | child-profile migration (copied to the first child, left in place); summary flush and visit code as a fallback for the first child | Per-device progress from before child profiles |

**Usage totals for the whole phone**

| Key | Value | Written by | Read by | Purpose |
|-----|-------|------------|---------|---------|
| `@curious_reader_total_usage` | number (seconds) | 10-second tick and backgrounding (§7.2) | boot, summary flush (parent share) | Lifetime seconds the app was in the foreground |
| `@cr_total_sessions_v1` | number | launch and each return to the foreground | boot, summary flush | Lifetime app sessions |
| `@curious_reader_app_usage` | JSON `Record<appId, {appId, title, totalSeconds, sessions, lastUsed}>` | WebView sessions (§7.2) | boot, summary flush, child-profile migration | Per-app time and sessions over everyone on the phone, parent apps included |
| `@cr_usage_by_day_v2` | JSON `Record<YYYY-MM-DD, {seconds, sessions}>` | WebView time (seconds) and app session starts (sessions) | boot; the fallback avatar mood while no child profile is loaded (§7A.3) | Phone-wide daily map, full history, never pruned |
| `@cr_usage_by_day_v1` | JSON `Record<YYYY-MM-DD, seconds>` | **Legacy** | boot, once, when the v2 key is absent (converted to v2) | Older daily map |
| `@cr_child_play_seconds_v1` | number | child-area timer | boot, summary flush, milestones, child-profile migration | Lifetime child play seconds over all children (child home or a child's game in focus) |
| `@cr_child_sessions_v1` | number | child-area entry | same | Lifetime child sessions over all children |
| `@cr_child_usage_by_day_v1` | JSON `Record<YYYY-MM-DD, {seconds, sessions}>` | child-area timer and entry | boot, milestones (`habit_4_days_week`), per-phone habit (§7B), summary flush, child-profile migration | Child play per day over all children |
| `@cr_habit_longest_v1` | number (days) | `AppContext.buildProfileContext` | boot | Longest per-phone habit run; never decreases (§7B) |

**Reading Coach** (§7C, §7D)

| Key | Value | Written by | Read by | Purpose |
|-----|-------|------------|---------|---------|
| `@cr_lit_coach_v1` | JSON `LitCoachStore` `{coach: {id, name, phone, setAt} or null, previousId, changedAt}` | `AppContext.setLitCoach` / `removeLitCoach` | boot effect in `AppContext` | The family's coach (§7D.1) |
| `@cr_coach_referrer_done_v1` | `'1'` or absent | `AppContext`, the first time the install referrer is checked for a coach link | same | Makes the install hand-over run once (§7D.6) |
| `@cr_coach_share_names_v1` | `'1'` / `'0'`; absent means share | the switch in Settings › My Reading Coach (`app/settings.tsx`) | Settings (switch state); `components/LitCoachSection.tsx` each time it builds a visit code or an update | Whether children's names go in the visit code |
| `@cr_last_server_ack_v1` | number (epoch ms) | `lib/crEvents/firestore.ts` when the server acknowledges a write (at most once a minute) | visit code (§7C) | When the server last confirmed a record from this phone |

**Reporting** (§15, §15A)

| Key | Value | Written by | Read by | Purpose |
|-----|-------|------------|---------|---------|
| `@cr_session_outbox_v1` | JSON `OutboxEntry[]` (at most 5000, oldest dropped) | `lib/crEvents/outbox.ts` | same; visit code and Settings (length) | Session events waiting for a server acknowledgement (§15.4a) |
| `@cr_dropped_events_v1` | JSON `DroppedEvents` (total, per sub-app, first and last time) | `lib/crEvents/outbox.ts` when it drops events | summary flush, visit code, Settings | Lifetime count of dropped events |
| `@cr_processed_payload_ids_v1` | JSON `string[]` (ring of 500) | `lib/crEvents/ingest.ts` | same | Recently applied summary payload ids, to ignore repeats |
| `@cr_app_summary_state_v1` | JSON `Record<"child\|app\|lang", data>` | `lib/crEvents/deviceState.ts` (`applyAppSummary`) | summary flush | Sub-app summary values per child, app and language |
| `@cr_daily_usage_emitted_v1` | `YYYY-MM-DD` | summary flush | summary flush | Last day a `daily_usage` event was sent for (§15.5a) |
| `@cr_read_aloud_counts_v1` | JSON `{onboarding_plays, notification_plays}` | **Legacy** (nothing writes it now; older versions did) | summary flush (`read_aloud`) | Read-aloud counts from older versions |
| `@cr_ad_milestones_v1` | JSON `Record<milestoneId, ISO timestamp>` | `lib/milestones.ts`; cleared by the Developer reset | same; Settings Developer | Milestones already fired (§15A) |
| `@cr_skan_value_v1` | number | `lib/adAttribution.ts` (iOS) | same | Highest SKAdNetwork value sent (§15A.3) |
| `@cr_app_log_v1` | JSON array of `{t, tag, msg}` (at most 400, oldest dropped) | `lib/appLog.ts` | Settings Developer › App Log | In-app log |

**Developer switches** (§11)

| Key | Value | Written by | Read by | Purpose |
|-----|-------|------------|---------|---------|
| `@cr_server_free_mode_v1` | `'true'` / `'false'`; absent means **off** | Settings Developer › Server-Free (`lib/serverFreeMode.ts`) | boot, before the first manifest fetch | Server-Free Mode (§14.4) |
| `@cr_use_cms_bucket_v1` | `'true'` / `'false'`; absent means PUBLIC | Settings Developer › Content Bucket (`lib/contentBucket.ts`) | boot, before the first manifest fetch | Which bucket content is read from |
| `@cr_alt_manifests_v1` | `'true'` / `'false'`; absent means off | Settings Developer › Alternate Manifests | boot | Shows special-purpose manifests in the language pickers |
| `@cr_block_outside_traffic_v1` | `'true'` / `'false'`; absent means off | Settings Developer › Block Outside Traffic | boot; the WebView (§10) | Turns on lockdown layers 2 and 3 |
| `@cr_data_sync_debug_v1` | `'true'` / `'false'`; absent means off | Settings Developer › Data Sync Debug | boot | Verbose reporting log |
| `@cr_simulate_content_429_v1` | `'true'` or absent | Settings Developer › Simulate Content HTTP 429 (`lib/replacementTestHooks.ts`) | `lib/packDownload.ts` through the same module; cleared when it fires | QA: the next content request is rate-limited once |
| `@cr_simulate_disk_full_v1` | `'true'` or absent | Settings Developer › Simulate Storage Full | slot replacement; cleared when it fires | QA: the next replacement fails as if storage were full |
| `@cr_replacement_checkpoint_v1` | JSON `{checkpoint, action}` (`action` is `'abort'` or `'pause'`) or absent | Settings Developer › Replacement Recovery | slot replacement; cleared when it fires | QA: stop the next replacement at a named point |

**Cleanup markers and keys that are only deleted**

| Key | Value | Written by | Read by | Purpose |
|-----|-------|------------|---------|---------|
| `@cr_face_cleanup_done_v1` | `'true'` or absent | boot cleanup (§7.1) | boot | The one-time removal of face-recognition data has run |
| `@curious_reader_face_profiles`, `@cr_face_recognition_enabled` | (any) | never | never; deleted once by the boot cleanup | Left by the removed face-recognition feature |

**Keys older versions wrote that the current code never touches.** They stay
on an upgraded phone and are harmless: `@cr_notifications_v1` and
`@cr_notifications_pending_v1` (the notification engine, removed in v2.49),
`@cr_standalone_extracted_v2` (the removed ZIP extraction), and
`@cr_show_dev_content_v1` (a removed Developer switch).

> The phone-wide usage keys and the per-child stats are both the local
> source of truth and the input to the Firestore `summary_data` records
> (§15). Parent home draws from the per-child stats, not from the
> phone-wide keys.

### 3.2 Filesystem layout

All under `FileSystem.documentDirectory`:

```
cr-offline/
├── engines/
│   ├── _scoped/
│   │   └── <source>/                       # PUBLIC or CMS
│   │       └── <manifestId>/               # encodeURIComponent(manifestId)
│   │           └── <engine>/               # e.g. ftm, crwp
│   │               ├── .cr-core-v9                 # engine-core sentinel
│   │               ├── index.html                  # patched HTML (CSP + NetGuard)
│   │               ├── <static assets>
│   │               ├── .cr-complete-v9.<langCode>              # 2-tier per-lang sentinel (FTM)
│   │               ├── .cr-complete-v9.<bookSlug>              # 3-tier per-book sentinel (CRWP, idempotence-only)
│   │               ├── .cr-complete-v9.<bookSlug>.<langCode>   # 3-tier per-(book,lang) sentinel (CRWP, cache-hit)
│   │               └── <book/lang-specific assets>
│   └── <engine>/                           # same contents, not scoped: written by
│                                           # versions before manifest scoping
├── apps/
│   ├── _scoped/
│   │   └── <source>/<manifestId>/<appId>/
│   │       ├── icon.png                    # the tile's installed icon
│   │       └── <game files>                # only for an app with no engine/langCode
│   └── <appId>/                            # legacy per-app dirs (pre-engine split)
│       ├── .cr-complete                    # legacy sentinel
│       ├── index.html
│       └── <assets>
└── replacement-backup/
    └── <generation>-<kind>/                # kind = primary | secondary
        └── <n>/                            # copy of one live install root
```

- **Scoped directories** (`lib/offlineGames.ts` `getEngineDir`, `getAppDir`,
  `getInstalledIconPath`): content downloaded for a manifest selection is
  stored under `_scoped/<source>/<manifestId>/`, so the same engine or app
  id from two manifests or two buckets never shares files. An app's icon is
  always at `apps/_scoped/<source>/<manifestId>/<appId>/icon.png`, even when
  its game files are in an engine directory. §6.5 gives the exact rules.
- **`replacement-backup/`** (`lib/contentReplacementBackup.ts`): while a
  language slot is being replaced, each live install root is copied here
  first, and restored from here if the replacement fails. The path is
  recorded in `@cr_slot_replacement_journal_v1` and the directory is
  deleted when the replacement commits or rolls back (§14.2).
- **Unscoped directories** (`engines/<engine>/`, `apps/<appId>/`) are what
  older versions wrote. There is no general sweep of orphaned files
  (§14.2).

APK-preloaded content (§12) lives **outside** this tree, read-only inside
the APK at `file:///android_asset/cr-bundled/engines/<engine>/…` — it is
never copied into `cr-offline/`.

All language and book/language tiles of one engine **within one scope**
share the same engine directory: the engine core is fetched once and
reused. The discriminating sentinel filename is what tells the scan whether
a given `appId` is fully on disk:

- 2-tier engines (FTM): `.cr-complete-v9.<langCode>`
- 3-tier engines (CRWP): `.cr-complete-v9.<bookSlug>.<langCode>`

Sentinels are written **last**. Any read path that depends on a directory
being complete MUST check the sentinel, not just the directory's existence.

## 4. Boot sequence

**Scope: app.**

Before anything renders, `app/_layout.tsx` calls
`SplashScreen.preventAutoHideAsync()` and `installGlobalJsErrorHandler()`
(Crashlytics, §15.10).

`RootLayout` then does, in this order:

1. **Font gate.** `useFonts` loads Fira Sans 400/500/600/700 and
   Montserrat 700 from `@expo-google-fonts` (named only through
   `constants/theme.ts` `Fonts`; UISPEC S8.7) and the Ionicons glyph font.
   The component returns `null` until the fonts load or fail;
   `SplashScreen.hideAsync()` is tied to `[fontsLoaded, fontError]`.
2. `ErrorBoundary` (outermost; `onError` records the error in Crashlytics).
3. `QueryClientProvider` (shared `@/lib/query-client`).
4. `GestureHandlerRootView`.
5. `KeyboardProvider` (`react-native-keyboard-controller`).
6. `AppProvider` (`lib/AppContext.tsx`).
7. `RootLayoutNav`.

No `SafeAreaProvider` is mounted in app code; screens call
`useSafeAreaInsets()` and rely on the provider Expo Router supplies.

`RootLayoutNav` renders five helpers and the navigator:

- **`DeepLinkRouter`** — handles the launch URL and later URL events. For a
  custom-scheme link such as `curiouslearningparent://settings` it joins
  host and path, and when the first segment is one of `home`, `settings`,
  `parent-home`, `onboarding` it calls `router.navigate('/' + target)` and
  notes the time. Any other link is ignored here. The rule is
  `deepLinkRoute` in `lib/deepLinkRoutes.ts`. Expo Router handles the same
  link on its own, through `app/+native-intent.tsx`, which sends it to `/`.
  When the app is already running and `deepLinkRoute` knows the screen, that
  file returns null, so the router does nothing and the screen stays open;
  it returned `/` for these links until issue 102, and the profile screen
  replaced the one asked for.
- **`LinkListener`** — coach links (§7D.3) and, on a phone that is already
  set up, language links (§5.4).
- **`ScreenLockGuard`** — when the app returns to `active` after having been
  `background` or `inactive`, it calls `router.dismissTo('/')`, so whoever
  picks the phone up next lands on the profile screen. This closes every
  screen above it, an open game included; `router.navigate('/')` would put a
  second profile screen on top and leave the game running underneath. It
  does nothing
  while the route is `/onboarding`, within 3 seconds of a deep link
  handled by `DeepLinkRouter`, or while `isScreenLockResetHeld()` is true
  (the coach scanner's camera prompt, `lib/screenLockHold.ts`, §7D.3).
- **`OnboardingGate`** — once `isLoading` is false: not onboarded and not
  on `/onboarding` → `router.replace('/onboarding')`; onboarded and on
  `/onboarding` → `router.replace('/')`.
- **`OfflineSetup`** — the global download progress modal, shown while
  `isSettingUpOffline` is true and the route is not `/onboarding`
  (onboarding shows its own, §5.5).
- A `Stack` from `expo-router` with `headerShown: false` and the screens
  `index` (no swipe-back), `onboarding` (fade, no swipe-back), `home`
  (fade, no swipe-back), `webview`, `parent-home`, `settings` (slide from
  right).

`AppContext.loadData()` runs once on mount. It:

1. Loads `cr_user_id` (creates one if absent, §3.1 "Once-only ids") and tags
   Crashlytics with it. If storage cannot be read or written after the
   retries, `loadData` fails like any other storage failure here and shows the
   connection error.
2. Reads the Developer switches (§11): Data Sync Debug, Block Outside
   Traffic, Alternate Manifests, **Server-Free Mode** and **Content
   Bucket**. The last two are read before any manifest request so the first
   request already obeys them. Starts the one-time face-data cleanup
   (§7.1) without waiting for it.
3. Reads `@cr_onboarded_v1` and the onboarding avatar, and loads the child
   profiles (`loadChildState`, which migrates an older install, §7A.2).
   Reads the three legacy onboarding answers (§3.1).
4. Loads the active bucket's global manifest and manifest listing
   (`fetchManifest`, `listManifests`). Both go to the network. **With
   Server-Free Mode on (off by default, §14.4) neither makes a network
   request**: both answer from the AsyncStorage caches, and the global
   manifest falls back to the bundled `games-index.json`. In that case,
   and whenever a fetch fails, `isOfflineFallback` is true.
5. Finishes or undoes a slot replacement that was interrupted
   (`@cr_slot_replacement_journal_v1`, §14.2).
6. Hydrates the manifest slots in this order of precedence: on a fresh
   install (no snapshot and none of the legacy slot or language keys), the
   baked APK index's `PRIMARY` / `SECONDARY` roles; otherwise the v4
   snapshot, then the legacy per-slot manifest keys, then the legacy
   language strings and `@curious_reader_selected_language`. Restores the
   child's slot the same way and writes the resolved snapshot back.
7. Loads the usage totals and daily maps (migrating
   `@cr_usage_by_day_v1` once), the install date and country (set once),
   the onboarding level and the opened-app ids.
8. Scans what is on disk and in the APK → `locallyAvailableAppIds`.
9. Cache-presence gate: if the stored onboarded flag is true, the Primary
   selection has at least one cacheable app, and none of those apps is
   available locally, it sets `isOnboarded = false` and removes
   `@cr_onboarded_v1`. This forces onboarding again when storage was wiped.
10. Sets `isOnboarded`, marks hydration done, counts this launch as one app
    session, and sets `isLoading = false`. If `loadData` throws, `error` is
    set to "Connect to the internet and try again." (`common.connect`).

Separate effects in `AppProvider`, not part of `loadData`: reading the
stored coach (§7D.1), anonymous Firebase sign-in, the ad SDK start and the
one-time install-referrer capture (§15, §15A; `installReferrerChecked`
becomes true once the capture has answered or failed), the 10-second usage tick
(§7.2), the 15-minute summary flush and the reporting-disabled notice
(UISPEC S0.7).

### 4.1 Design tokens (UISPEC S8.7)

`constants/colors.ts` holds the palette of the Curious Learning design
system (each value commented with its token name) and
`constants/theme.ts` holds `Fonts`, `Space` (4-point scale), `Radius`
(4 / 8 / 16 / pill) and the `Type` scale. Screens import these and never
name a font or brand colour directly. The brand faces are licensed and not
on Android, so `Fonts` points at bundled stand-ins (Montserrat Bold,
Fira Sans); switching faces is an edit to `Fonts` and the `useFonts` list in
`app/_layout.tsx`. The heading face must cover the Hausa, Yoruba and Igbo
letters, since the interface is translated into those languages.
`lib/__tests__/designTokens.test.ts` checks the official values and the
contrast of every text/ground pair in use.

Colour literals that remain outside the tokens: the error fallback's own
light and dark palette (`components/ErrorFallback.tsx`, which must render
even if the rest of the app cannot) and the link colour in
`app/+not-found.tsx`; the black WebView background (`app/webview.tsx`);
black on white for the visit code (`components/LitCoachSection.tsx`); and
the Developer App Log viewer (`app/settings.tsx`).

## 5. Onboarding flow (R-01, R-02, G1)

**Scope: app.**

`app/onboarding.tsx`. State machine with two steps (`primary`,
`journey`). First-run onboarding is **at most two screens**:

1. **Language** (`primary`) — shown only when the build presets no Primary
   language (§5.4). The parent ticks **up to three languages**
   (`MAX_CHOSEN_LANGUAGES`, `lib/languageChoices.ts`) and taps "Continue";
   the ticks fill the Primary, Secondary and Tertiary slots in order.
2. **Choose Avatar**, for the first child — the one-screen `journey`
   (§5.5).

There is no reminder screen, no permission prompt, no intro video and no
read-aloud.

A fresh install may receive Primary and Secondary selections from build-time
**preloaded-manifest roles** (§5.4). When a valid preloaded Primary role is
present (and no `?lang=` deep link names a language), the language screen
is skipped and the wizard goes straight to `journey`. This is the same
online and offline, and it does not wait for the Play Store.

**First run and the Play install referrer.** Three pure helpers in
`lib/manifestPicker.ts` decide how a first run treats a language carried by
a coach link through the install (§7D.6):

- `hasPreloadedPrimary(choices)` is true when any pre-loaded choice has the
  role `PRIMARY`. On such a build the baked first language rules: the
  referrer's language is not applied (`referrerPrimary` is `null`).
- `shouldWaitForInstallReferrer({preloaded, referrerChecked, waitElapsed})`
  is true only when no pre-loaded choice is `PRIMARY`, the referrer has not
  yet answered (`installReferrerChecked`, §4) and the wait has not run out.
  While it is true, and the phone is not yet onboarded, onboarding shows
  the loading spinner ("Loading…") in place of the language screen.
- `INSTALL_REFERRER_WAIT_MS` is the wait: 2000 ms, counted from the moment
  the onboarding screen mounts.

After the wait the language screen appears. If the referrer carried a coach
link whose language is in the list, that row is shown selected; the parent
still taps a language to confirm and start the download.

**Server-Free Mode.** Server-Free Mode is off unless someone has switched
it on in the Developer section (§11; what it suppresses is in §14.3 and
§14.4). While it is on, on an installed Android build:

- the language screen lists only the content baked into the APK (heading
  "On this phone"); the "More languages" and "Alternative manifests"
  sections are not shown (`buildManifestPickerModel` returns only
  `preloaded`);
- nothing is downloaded. Choosing a pre-loaded row commits it at once. The
  code path for a row that is not pre-loaded answers with the alert
  "No internet" / "Connect to the internet and try again." instead of
  starting a download;
- if the build bakes no usable Primary and no pre-loaded choice exists, the
  wizard stays on the "Connect to the internet" pause screen (§5.1), and
  "Try again" cannot get past it until Server-Free Mode is switched off.

The download behaviour described in the rest of this section applies with
Server-Free Mode **off**, which is the default (and on iOS, web and Expo Go,
where the mode has no effect).

Content is acquired **when the languages are chosen, before the journey**:
"Continue" with ticked languages that are not APK-preloaded asks nothing
when online and runs `installLanguagePlan`, which awaits
`replaceManifestSlot` for each ticked slot, Primary first, behind the
`OfflineSetup` progress overlay titled "Getting ready", with the line
"Downloading games and books. Keep the app open." (`lang.gettingReady`,
`lang.gettingReadyBody`). Before each slot it sets the context's
`languageInstallStep` (`{index, total, name}`, `LanguageInstallStep` in
`lib/offlineGames.ts`), which `OfflineSetup` shows in bold over the bar as
"Language 2 of 3: Zulu" (`download.languageOf`); the count under the bar
reads "Games and books: 1 of 15" (`download.appOf`). Only when that resolves does the wizard enter
`journey`. A preloaded choice needs no download and enters at once. The
journey therefore never waits on content, and finishing it calls
`markOnboarded()` then `router.replace('/')`. `markOnboarded()` throws
unless a Primary selection is committed, so the onboarded flag is never
written without content in place.

```
   ┌──────────────┐  Android remount? → resume the step from the persisted
   │    boot      │  @cr_onboarding_level_v1 (§5.2)
   └──────┬───────┘
          ▼
   ┌──────────────┐  still loading, or no baked PRIMARY role and the Play
   │              │  install referrer has not answered within 2 s →
   │              │  spinner, "Loading…"
   │  Online?     │  no languages and no preload choices, or the manifest
   │  (gate)      │  came from cache / bundle and there are no preload
   └──────┬───────┘  choices → "Connect to the internet" + "Try again"
          │          (pause; nothing persisted — §5.1, §5.3)
          ▼
   ┌──────────────┐  baked PRIMARY role committed, no `?lang=` deep
   │   primary    │  link ──► skipped entirely
   │  (language)  │  tick up to 3 rows, "Continue" → installLanguagePlan:
   └──────┬───────┘  replaceManifestSlot per ticked slot behind
          │          OfflineSetup (no question; offline → "No internet")
          │ Primary selection committed
          ▼
   ┌──────────────┐  one screen: Choose Avatar (first child)
   │   journey    │
   └──────┬───────┘
          │ avatar chosen + "Play"
          ▼
       markOnboarded(); router.replace('/')
```

A manifest-supplied onboarding activity (features doc P34, not built) would
play between the language step and the journey.

### 5.1 Step transitions

- The default initial step is `primary` on every platform. On Android a
  mount-time effect may override it by resuming from the persisted
  onboarding level (§5.2).
- The `primary` step renders the shared language screen
  (`components/LanguageSelect.tsx`, §5.4) in tick-list mode. A tap ticks or
  unticks a row (`toggleLanguageChoice`; at most three, later ticks move
  up when one is removed). "Continue" (`onboarding-language-continue`) is
  disabled until one row is ticked. There is no confirm screen and no
  download question: "Continue" calls `setPrimary` with the first ticked
  label and `installLanguagePlan` with one `{kind, selection}` per tick
  (Primary, Secondary, Tertiary), the same routine the `?manifests=` link
  uses. Pre-loaded ticks commit with no download. When any tick needs a
  download and the manifest came from cache or bundle
  (`isOfflineFallback`) or Server-Free Mode is on, "Continue" shows the
  alert "No internet" / "Connect to the internet and try again." instead
  and nothing starts. A ticked remote alternative manifest that is no
  longer listed is unticked with the "Alternative manifest changed" alert.
  A Primary download failure returns to the language screen with the
  error's own message (not a string-table entry) shown under its heading;
  cancelling the download returns there silently.
- **Online? gate:** while `step !== 'journey'`, an early-return renders
  a pause screen when loading has not settled, onboarding is waiting for
  the install referrer (`shouldWaitForInstallReferrer`, above), both
  languages and preload choices are empty, or the manifest is an offline
  fallback with no preload choices. While
  loading, and while waiting for the referrer when neither of the last two
  conditions holds, it shows a spinner and "Loading…". Once loading has settled,
  the pause shows the title **"Please connect to the internet"**, the line
  "Curious Reader needs the internet the first time, to download games and
  books." and the line "Turn on Wi-Fi or mobile data. We will carry on when
  you are connected." (`offline.title`, `offline.body`, `offline.waiting`),
  with a "Try again" button wired to `refresh()`. The same pause is shown
  while a `?manifests=` link (§5.4) waits for a listing that cannot be
  fetched.
- **Carry on when connected (issue 56).** While that pause is shown, the
  app is in the foreground and Server-Free Mode is off, onboarding asks for
  the listing again every 5 seconds (`FIRST_OPEN_CONNECT_POLL_MS`,
  `shouldPollFirstOpenConnection` in `lib/listingRetry.ts`), on top of the
  listing retry's own back-off (§14). As soon as the listing arrives the
  pause goes and onboarding continues where it was (the language screen,
  or the `?manifests=` install) with no tap. The poll stops once the
  listing has loaded.
  `isOfflineFallback` is the real connectivity signal — the manifest
  fetch failed and cached/bundled data is being served; without this
  gate a cached manifest could render the picker offline and let the
  user start a download that cannot succeed. The offline branch is a
  **pause, not a dead end**: nothing is persisted, no onboarded flag is
  written, and relaunching the app restarts the flow from Start and
  re-checks connectivity. The pause also lifts by itself, with no tap,
  when the automatic listing retry (§14) reaches the server and clears
  `isOfflineFallback`. `journey` is excluded from the gate: the journey is entered
  only after a Primary selection is committed, and `handleJourneyFinish`
  returns to the language screen if none is.
  The preloaded-Primary exemption is the APK-preload exception
  (§5.3): when the configured Primary manifest is fully baked into the
  APK, onboarding proceeds fully offline instead of pausing.
- **Build-time default / deep-link auto-advance:** an
  `autoStartedRef`-guarded `useEffect` fires once the wizard would
  otherwise show `primary` (`step === 'primary'`, manifest loaded, not
  onboarded, a committed pre-loaded Primary, whether or not the manifest
  came from the offline fallback (§5.3) — and only after
  `Linking.getInitialURL()` has resolved so a deep-link language can't
  lose the race to the build-time preload). A deep link may preselect
  the language via `?lang=` on the URL that opened the app; it is matched
  against the manifest's language names (case-insensitive) and **wins
  over** the build-time preload. A `?secondary=` parameter is parsed and
  then ignored: nothing uses it. A `?manifests=` link (§5.4) also wins
  over the build-time preload: its first manifest ID counts as the
  deep-linked language for `shouldAutoEnterJourneyFromPreload`. A language named by the install referrer
  (§7D.6) preselects a row in the same way when no deep link names one,
  but only on a build with no baked PRIMARY role; on a build that has one
  it is not applied and never holds back the auto-advance. `shouldAutoEnterJourneyFromPreload` requires no
  deep-linked language and an exact committed preloaded Primary selection;
  only then does the effect transition straight to `journey` (the language
  screen is skipped; the preloaded content needs no download).

### 5.2 Onboarding-level persistence & resume (Android)

Android can reclaim the RN context mid-onboarding (screensaver,
permission dialogs, low memory). To keep a remount from dumping the
user back on the first screen, the wizard persists and resumes its
position via `@cr_onboarding_level_v1` (`setOnboardingLevel`):

- **Write-back:** an effect on `[step]` persists the current step slug
  whenever `step !== 'journey'`; the journey's one screen is recorded by
  `OnboardingJourney` itself (slug `avatar`). The mapping from a stored
  level to a step is `lib/onboardingLevels.ts` (`stepForLevel`): `primary`
  → the language screen, `avatar` → the journey, and the slugs older
  versions wrote for screens that no longer exist (`reminder`, `promise`,
  `social_proof`, `commitment`, `journey_<n>`) also resume on the avatar
  screen.
  `markOnboarded()` sets the level to `'all'` at completion. The
  write-back is gated on `didResumeStepRef` so the mount-time default
  can never clobber the persisted level before it has been read.
- **Mount-time resume (Android only, not onboarded):** a `[]`-gated
  effect reads the persisted level and maps it to a step via
  `stepForLevel`. A journey-level slug forces `step = 'journey'` (the
  avatar screen) and flags `resumedIntoJourneyRef`.
- **Resumed journey without a committed Primary:** if a resume lands in
  the journey but no Primary selection is committed once hydration settles,
  the wizard falls back to the language screen.

### 5.3 Fully-offline onboarding via APK-preloaded content

The configured Primary preload is reconstructed from the baked manifest
metadata (§12) and committed as the Primary selection during boot (§4
step 6). The test onboarding applies is `shouldAutoEnterJourneyFromPreload`
(`lib/manifestPicker.ts`): a Primary selection is committed, it exactly
matches one of the pre-loaded choices, and no `?lang=` deep-link language
is present. (A referrer language cannot be present here: it is not applied
when a pre-loaded choice has the role `PRIMARY`.) When that holds:

- The §5.1 Online? gate does not pause on `isOfflineFallback` — the
  auto-advance effect runs against the baked manifest choice and
  onboarding proceeds with no network at all.
- Nothing is downloaded: the preloaded Primary is already committed, so the
  wizard enters the journey directly.
- The wizard does not wait for the Play install referrer.

Server-Free Mode plays no part in this. With the switch off (the default)
the app tries the content server at start-up; when that fails the manifest
comes from the fallback, the gate still does not pause because a pre-loaded
choice exists, and the child home later shows the offline banner (§8).

### 5.4 Build-time preloaded manifests, deep links, and Primary picker

**Build-time manifest roles** (`defaultLanguages.config.json`,
`lib/defaultLanguages.ts`, `lib/bakerConfig.ts`):

- `defaultLanguages.config.json` is the config of the Google Play build
  and of the tester builds. All its roles are empty (`null`, `null`, `[]`),
  so those builds have no language in the APK and open onboarding at the
  language screen (or install a link's languages). A build that carries its
  own languages keeps its roles in another file of the same shape and names
  it in the `CR_PRELOAD_CONFIG` environment variable (a path relative to the
  project root), for example in its own `eas.json` profile
  (`preloadConfigFile`, §12.1).
- A preload config has **exactly three fields**:
  `primaryPreloadedManifest` and `secondaryPreloadedManifest` are each
  `null` or `{ "manifest": "<id|name|displayName>", "source":
  "PUBLIC"|"CMS" }`; `additionalPreloadedManifests` is an array of the
  same objects. `parsePreloadedManifestConfig` strictly requires those
  fields and rejects missing, malformed, unknown, and legacy fields
  (`defaultPrimaryLanguage`, `defaultSecondaryLanguage`, and
  `preloadedLanguages` are not accepted).
- Each selector must resolve **uniquely at bake time** by manifest `id`,
  `name`, or `displayName` in the exact configured source's static
  listing.
- `lib/defaultLanguages.ts` only imports and parses the Play configuration;
  what an APK holds is read from its index (§12.1). Runtime does **not** resolve configured language display names. On a
  fresh install, `AppContext` calls
  `bundledChoiceForRole('PRIMARY'|'SECONDARY', activeSource)` and trusts
  the resolved manifest metadata and roles stored in the APK index. If no
  valid Primary preload exists for the active source, onboarding falls
  back to the picker.
- A launch URL's **deep-link** `?lang=` is matched against the available
  languages and takes precedence (`?secondary=` is ignored, §5.1).
- **`?manifests=` deep link (issue 52, `lib/deepLinkManifests.ts`).** A
  link such as `curiouslearningparent://?manifests=<id1>,<id2>,<id3>`
  carries one to three manifest IDs (comma-separated; a repeated
  `manifests` parameter is read the same way; blanks and repeats dropped;
  anything after the third ignored). **The form to share is
  `https://crparentcontent.curiouslearning.net/coach?manifests=<ids>`**, read
  the same way. The app's own scheme is also claimed by 1.2.0, which is
  another package, so on a phone with both apps Android asks which one to
  open; an https link opens 2.0 directly once the host files are in place
  (§7D.6). The IDs must be before any `#`. This bullet is about first run,
  before onboarding is complete; the next two are about the Play Store and a
  phone that is already set up. Each ID is
  looked up among the `language` manifests of the active bucket's listing;
  IDs that are not there are skipped. The first known ID goes into the
  Primary slot, the second into Secondary and the third into Tertiary
  (§14.1). When the APK carries the same manifest from the same bucket the
  baked copy is used with no download. `decideDeepLinkManifests` returns:
  `wait` while the listing for the active bucket has not loaded (the
  language screen is held back behind "Loading…", or the offline pause of
  §5.1 when the listing failed); `install` when at least one ID is known;
  `fallback` when none is (the language screen opens with the shortlist,
  as with no link); `none` when the link carries no IDs. On `install` the
  language screen is skipped: the slots are filled one after another
  through `installLanguagePlan` (`replaceManifestSlot` per slot), behind
  the download screen, with no question, then the journey starts. A failed
  Primary download returns to the language screen with the error line
  (Stop returns there silently); a failed Secondary or Tertiary download
  is logged and onboarding continues without that language. When the
  link also has `?lang=`, `?manifests=` is used.
  `shouldAutoEnterJourneyFromPreload` permits preload auto-entry only when
  a Primary slot is committed, `deepLinkedLanguage` is absent, and the
  current Primary exactly matches a preloaded choice.
- **After a Play Store install (issue 89).** The landing page copies
  `manifests` into the Play Store `referrer` with the link's other parameters
  (§7D.6). On first run `onboardingManifestIds` picks the IDs onboarding
  uses: those of the URL that opened the app, else those of the install
  referrer. The referrer's are ignored when that URL has `?lang=`, on a build
  with a baked PRIMARY role, and once the parent has ticked a language, so a
  referrer that answers after the 2-second wait never downloads over the
  parent's own choice. From there the flow is the one above, with no
  question. `l` (§7D.6) is used only when no ID is known.
- **On a phone that is already set up (issue 89).** `LinkListener`
  (`app/_layout.tsx`) passes the IDs to `hooks/useLanguageLink.ts`, which acts
  once loading has finished and no language change is running. While
  onboarding is not complete it does nothing. `decideLinkOnSetUpPhone`
  returns: `have` when every ID is in a slot; `wait` while the listing loads;
  `offline` in Server-Free Mode or when the listing failed (it is asked for
  once more first, because the failure may be old); `unknown` when the
  listing knows none of the missing IDs; otherwise `add`. For `add` the
  parent is asked once (UISPEC S0.8), because a link is not signed and the
  download uses data. The phone's languages stay, in their order, and the
  missing ones follow. Only when more than three would result are languages
  the link does not name removed, the last one first; the question names
  them. The slot changes come from `planLanguageSave` and run through
  `runSlotChanges`, as a Settings save does (§11.1), so each is atomic
  (§14.2) and a failure keeps what was there. A link that Android hands over
  again (`cr_reopened=1`, §7D.6) is ignored here.

**`primary`** renders `components/LanguageSelect.tsx`, **the one language
selection screen in the app**. Settings uses the same component for its
Languages sheet (§11), wrapped in a full-screen sheet by
`components/LanguagePicker.tsx`. It is built on the shared manifest picker
model (§14.1) and the suggestion rules of §6A.3, and shows: an optional back
arrow, an optional kicker, title and subtitle, an optional error line, then
up to three sections. Their headings are **"On this phone"** (pre-loaded
choices, `lang.onPhone`), **"More languages"** (`lang.more`; suggested
languages first under the line "Suggested for you", then a "See all
languages" control that reveals the rest) and, when the Developer switch
is on, **"Alternative manifests"** (hard-coded English). When there is
nothing to list it shows "No languages on this phone yet. Connect to the
internet and try again." (`lang.empty`). With Server-Free Mode off (the
default) "More languages" lists the languages of the live listing, and
while that listing cannot be fetched it also shows "Connect to the
internet to see more languages." (`lang.connectForMore`, §6A.3); in
Server-Free Mode only "On this phone" is shown. It reports a tap and nothing else; the caller decides
what choosing means. When the caller passes `chosen` (rows `{label,
manifestId, delivery, source}`) the screen is a tick list: each row shows
an empty round tick, or a filled CL Pink circle with its place (1–3);
with `maxChosen` (default 3) rows ticked, the others are greyed and taps on
them are ignored. A `footer` node (Continue or Save) is pinned under the
list. `LanguagePicker` keeps its sheet open on a tap in this mode.

- Onboarding shows it when no valid configured Primary preload can
  auto-enter (web, iOS, Expo Go, a build with no baked PRIMARY role, an
  install with a saved slot, or a deep-link language). It passes no back
  arrow, the kicker "Welcome to Curious Reader" (`lang.welcome`), the title
  "Choose languages" (`lang.title`) and the subtitle "Choose up to 3
  languages your child will learn in." (`lang.subtitle`), and the
  "Continue" footer (`lang.continue`).
- A deep-link `?lang=` ticks its row first (when nothing is ticked yet);
  the parent can tick more and still taps "Continue".
- **Install-referrer language (§7D.6).** The referrer record is read
  asynchronously after launch. On a build with a baked PRIMARY role
  (`hasPreloadedPrimary`) the referrer's language is not applied: the
  auto-enter effect of §5.1 waits for loading and for the launch URL, not
  for the referrer, and onboarding finishes in the baked language. On a
  build with no baked PRIMARY role the language screen is held back, behind
  the loading spinner, until the referrer has answered or 2 seconds have
  passed (`shouldWaitForInstallReferrer`, `INSTALL_REFERRER_WAIT_MS`); it
  then opens with the referrer's language row ticked when that language is
  in the list, and the parent taps "Continue". A referrer that answers
  after the 2 seconds still ticks its row if the parent has not yet ticked
  one. The rule is covered by unit tests of the helpers
  (TESTSPEC §3.13); it has not been checked on a device with a real Play
  install.
- A remote alternative manifest is actionable only while its listing still
  belongs to the active bucket (`isOnboardingSelectionReady`), re-checked
  when the download alert is confirmed (`createOnboardingSelectionCommit`).

### 5.5 Onboarding journey (`components/OnboardingJourney.tsx`, R-17)

Once a Primary selection is committed the wizard renders
`OnboardingJourney`: **one screen**, Choose Avatar. `JOURNEY_STEPS` is
`['avatar']`, and that level is persisted on mount.

- A grid of avatars from `lib/avatars.ts`
  (`components/ChooseAvatarPanel.tsx`, shared with Add child), under the
  heading "Choose a picture for your child." and the line "Let your child
  tap the one they like." (`avatar.title`, `avatar.body`). Nine avatars are
  offered, three to a row. Until one is tapped the button area shows the
  disabled label "Tap a picture" (`avatar.tapToChoose`); then the button
  "Play" (`avatar.ready`) calls `setChildAvatar(selectedId)` then `onFinish()`, which is
  `handleJourneyFinish` in `app/onboarding.tsx`: `markOnboarded()` then
  `router.replace('/')`.
- The app requests no permission during onboarding.

**Removed in v2.49 (features doc P36, P2):**

- The Daily Reminder screen and its notification-permission request.
  `setRemindersEnabled` and `remindersEnabled` are gone from `AppContext`.
  The answer an older version stored in `@cr_reminders_enabled_v1` is still
  read and reported as `reminders_opt_in` (§15.5); new installs report
  `null`. No `reminders_choice` event is emitted any more.
- Read-aloud: `hooks/useReadAloud.ts`, `lib/onboardingNarration.ts`,
  `components/ReadAloudText.tsx`, the two narration clips under
  `assets/onboarding/`, and the `expo-audio` dependency. The `read_aloud`
  counters on the install record keep reporting whatever an older version
  counted; nothing increments them now.
- `journeyStepForLevel`: with one journey screen, every stored journey level
  (`promise`, `social_proof`, `commitment`, `reminder`, `avatar`) resumes on
  the avatar screen (`stepForLevel`, §5.2).

Removed in v2.43: the Promise (intro video), Social Proof and Commitment
screens, `expo-video`, `lib/onboardingVideoState.ts` and their assets.
Onboarding in this version plays no video and requests none. The intro MP4
stays in the PUBLIC bucket's `media/` prefix only because the released
1.2.0 app plays it. Installs that recorded a video percentage or a
commitment answer keep reporting the stored values (§15.5).

**OfflineSetup suppression:** `app/_layout.tsx` reads
`useSegments()[0] === 'onboarding'` and suppresses the global
`OfflineSetup` progress modal while on the onboarding route, so the
language download shows its progress only through the onboarding screen's
own `OfflineSetup` overlay.

## 6. Content delivery pipeline (G1, G2, G6, R-08)

**How this section is divided.** §6.4–§6.8 describe the mobile app.
§6.1–§6.2 describe content source files and a build script kept in this
repo. §6.3 and §6.9–§6.9f described the CMS server of the source
repository `tinsleygalyean/Curious-Learning-Deploy` and were removed on
2026-11-30; their headings remain so that older references still resolve.
Each subsection carries a **Scope** line. The complete list of what the app
requests from a content server, and the fields it reads, is §14.4; a
replacement content server has to reproduce §14.4.

### 6.1 Inputs (hand-edited)

**Scope: content source files and build tooling.** This subsection
describes the ZIPs, icons and JSON files kept in this repo and uploaded to
the CMS. The app does not read them at runtime, with two exceptions that
are compiled into the app: `languages.json` (§6A) and the generated
`games-index.json` (§6.2, §14).

- `assets/standalone-games/*.zip` — one of four filename patterns:
  - **`<engine>-core.zip`** — engine runtime, one per engine.
  - **`<engine>-lang-<langCode>.zip`** — 2-tier per-language pack
    (FTM-style). Pairs with the engine's core.
  - **`<engine>-book-<bookSlug>.zip`** — 3-tier per-book pack (CRWP-style):
    book art, audio, structural data shared across every language of
    that book.
  - **`<engine>-book-<bookSlug>-lang-<langCode>.zip`** — 3-tier per-(book,
    language) pack: text and per-language audio only.

  The generator pairs each `<engine>-lang-<langCode>.zip` (2-tier) or
  each `<engine>-book-<bookSlug>.zip` + matching
  `<engine>-book-<bookSlug>-lang-<langCode>.zip` (3-tier) with the
  same-engine core ZIP. Unmatched ZIPs are skipped with a loud
  `[build-manifest] WARNING` line.
- `assets/standalone-games/engines.json` —
  `{ engine: { title, urlTemplate, userType } }`. `urlTemplate` is
  rendered into each tile's `appUrl` with `{lang}` always substituted
  and `{book}` substituted on book engines (e.g. CRWP's
  `https://crwebplayer.curiouscontent.org/?cr_book={book}&cr_lang={lang}`).
- `assets/standalone-games/languages.json` —
  `{ note, languages: { <langCode>: { tagId, displayName, displayNameNative, languageInEnglishName } } }`.
  `languageInEnglishName` is a stable English label used by the
  locale-aware shortlist (§ 6A) and other operator-facing surfaces; it
  may equal `displayName` when the display name is already English.
  The file is the canonical source of truth for which language codes
  the app knows about; a row may exist before the language has any content
  (§6A.1). **Invariant**: every `<…>-lang-<langCode>.zip`
  in `assets/standalone-games/` (whether 2-tier or 3-tier) MUST have a
  matching `languages.json` row and a matching `<appId>.png` in
  `assets/standalone-icons/`. The manifest generator (§ 6.2) will fail
  loudly otherwise.
  **Invariant (3-tier image references)**: every `images/<file>` path
  named anywhere in a `<engine>-book-<bookSlug>-lang-<langCode>.zip`'s
  `books/<bookSlug>/lang/<langCode>/text.json` MUST exist as
  `books/<bookSlug>/images/<file>` in the same-(engine, bookSlug)
  `<engine>-book-<bookSlug>.zip`. The CRWP player resolves page art as
  `./books/<slug>/images/` + `imageSource.replace("images/", "")` with
  no extension or name fallback, so a stale reference is a broken image
  in the CMS preview and on every device, and only for that language
  (the images are shared, but each language's `text.json` carries its
  own copy of the filenames). Upstream exports may write the paths with
  JSON-escaped slashes (`images\/file-….jpg`); they are equivalent.
  Enforced in the source repository (not in this one, which does not hold
  the pack ZIPs) by the Jest ratchet `lib/__tests__/crwpPackImageRefs.test.ts`
  (TESTSPEC § 3.6a) over `lib/crwpPackIntegrity.ts`: a pack fails when
  its set of missing references differs from the committed
  `assets/standalone-games/crwp-image-ref-baseline.json`, which records
  any known upstream drift. It is **empty as of 2026-10-21**: the 32
  packs / 260 references found on 2026-10-17 were repaired by adding the
  missing files to their book packs (see § 6.2). The baseline is
  regenerated with `npm run crwp:image-baseline` (`--check` exits 1 if
  stale) and may only shrink; a new missing reference is fixed in the
  pack, never added to the baseline. The CMS does not validate this at
  upload time.
  **Book packs hold the union of every language's illustrations.** The
  upstream standalone builder copies `images/` from one canonical
  language directory only, but languages re-exported later (or exported
  from a different source set) reference their own upload ids, so a
  book pack that carries one language's files breaks the others. When a
  language pack references a file its book pack lacks, the file is
  sourced from the upstream `curiouslearning/CRWebPlayer`
  `BookContent/<Dir>/content/images/` directory for that language (the
  `<Dir>` → (bookSlug, langCode) map is `scripts/lib/content-catalog.js`
  in `tinsleygalyean/CRWebPlayer-standalone`), converted exactly as the
  upstream pipeline does (`cwebp -q 80 -m 6` for `.jpg`/`.jpeg`/`.png`
  referenced as `.webp`; `.gif` and `.webp` pass through unchanged) and
  added to `books/<slug>/images/` in the book pack. Existing entries are
  never rewritten and language packs are not touched.
- `assets/standalone-icons/<appId>.png` — one icon per tile (per
  (engine, lang) for 2-tier engines; per (engine, book, lang) for
  3-tier engines). Book-engine icons do NOT live inside the ZIPs;
  the operator helper `scripts/fetch-book-icons.js` pulls them from
  the upstream Curious Learning WP manifest by `bookSlug`.
- `standalone.config.json` — `{ enabled: boolean, include: string[] }`
  where each include entry is `"<engine>-<lang>"` (2-tier) or
  `"<engine>-<bookSlug>-<lang>"` (3-tier). Currently set to
  `{ enabled: false, include: [] }`; the standalone bundling path is
  deprecated and kept as a stub.

### 6.2 Generator — `scripts/build-manifest.js`

**Scope: build tooling.** This subsection describes a script run by hand
in this repo. Its only output, `games-index.json`, is compiled into the app
as the last-resort offline language list (§14).

Single-pass script. Walks `assets/standalone-games/`, classifies each
ZIP by filename into one of four roles (`core`, `lang`, `book`,
`bookLang`), and pairs:

- Every `<engine>-lang-<langCode>.zip` with the same-engine
  `<engine>-core.zip` → one 2-tier tile per (engine, lang).
- Every `<engine>-book-<bookSlug>-lang-<langCode>.zip` with both the
  same-(engine, bookSlug) `<engine>-book-<bookSlug>.zip` and the
  same-engine `<engine>-core.zip` → one 3-tier tile per
  (engine, bookSlug, lang).

The pattern order matters: `bookLang` is tested before `book` before
`lang`, because the longer book-lang filename would otherwise match
the `book` regex. Unmatched ZIPs emit a `[build-manifest] WARNING`
and are skipped.

**Icon guard.** Before emitting outputs, the script validates every
`assets/standalone-icons/*.png` and **fails the build** (non-zero exit,
listing all offenders) if any file is not a real PNG by magic bytes
(mislabeled WebP/JPEG passes Metro in dev but breaks Android AAPT2 at
`mergeReleaseResources`), has any dimension (width or height) over
**256 px**, or exceeds **120 KB** (oversized truecolor icons previously ballooned the icon
directory to ~64 MB of APK weight). The error message includes the
`magick … -resize 256x256 -strip -colors 255 png8:` one-liner to fix an
offender in place.

Each tile's emitted `zips` array preserves extract order: `core` first,
then (for book engines) `book-<bookSlug>`, then
`lang-<langCode>` / `book-<bookSlug>-lang-<langCode>`. The downloader
relies on this ordering — see §6.5.

One output:

| Output | Purpose |
|--------|---------|
| `assets/standalone-games/games-index.json` | Bundled offline-fallback manifest (§14). Shape `{ version, games[] }`; each game has the §6.4 fields except `iconArtifact`, and its `zips[]` carries `{ name, filename, size }` with no `packId`, so these entries can never be downloaded (§6.5). |

The script no longer writes Metro `require()` maps of ZIPs or icons; those
generated files were removed with standalone bundling.

`appId`s are stable across runs: the generator reads any existing
`games-index.json` and reuses the `(engine, bookSlug ?? "", langCode)`
→ appId mapping. Legacy entries missing engine/langCode/bookSlug fall
back to deriving them from `zips[].filename`. As of v1.2 the manifest
contains **186 tiles**: 62 FTM (engine, language) packs + 124 CRWP
(engine, book, language) packs across 14 languages. The original
`english` and `zulu` FTM packs keep their pre-expansion `appId`s of
`0` and `1`; every new pack (whether FTM or CRWP) gets a fresh
sequential ID.

Operator notes:

- The upstream CRWP team currently ships recompressed ZIPs (~25 % of
  the original deflate-default size — 808 MB → 186 MB on disk for the
  v1.2 set); sizes propagate via `zips[].size` in `games-index.json`.
  That 2026-05-25 pass converted every book pack's images to `.webp`
  and rewrote each language's `text.json` to match, but skipped
  `crwp-book-chakus-cycle-lang-hausa.zip` (its paths were
  JSON-escaped, `images\/…jpg`), leaving Hausa chakus-cycle with 18
  dangling `.jpg`/`.png` references until 2026-10-17, when the pack was
  rewritten in place (same entries, extensions only) and the § 6.1
  image-reference invariant was added. A repaired lang ZIP is a new
  development version of that language item in the CMS: upload
  it there, confirm the preview, promote, publish (§ 14), and rebuild
  any build that bakes it (§ 12).
- On 2026-10-21 the remaining drift (32 language packs across 12 books)
  was repaired per the § 6.1 union rule: 181 files were added to the
  book packs `colours-level-4` (+31), `come-come` (+7), `friends` (+22),
  `guess-what-i-am` (+12), `i-am-flying` (+20), `i-love` (+6),
  `lets-fly` (+17), `tall-and-short` (+25), `the-bee-and-the-elephant`
  (+13), `the-lost-doll` (+20), `the-umbrellas` (+5) and
  `who-can-help-me` (+3). 150 were jpg/png converted to webp; 31 are
  animated GIFs (720p–1080p, 30–225 frames) that the Somali and Oromo
  editions reference and that pass through unconverted, which is why
  `the-umbrellas` grew from 1.4 MB to 55 MB, `guess-what-i-am` from
  0.8 MB to 37 MB, `i-am-flying` from 13 MB to 27 MB, `come-come` from
  6 MB to 19 MB and `i-love` from 8 MB to 13 MB. A repaired book ZIP is
  a new development **core** version of that book in the CMS (engine
  `crwp`, reserved core slug `<slug>`); every language of the book
  resolves it once promoted. Shrinking those animations (e.g. animated
  WebP via `gif2webp`) would also require rewriting the `.gif`
  references in the Somali/Oromo language packs and is not done.

### 6.3 Server `/api/manifest` compatibility path

_Removed 2026-11-30. This section described the CMS server of the source repository `tinsleygalyean/Curious-Learning-Deploy`; the app's contract with a content server is DEVSPEC §14.4._

### 6.4 Manifest schema

**Scope: app.** This is the shape the app reads (`lib/types.ts`). Which
fields are required, the allowed values, and the listing and pack-manifest
shapes are stated once, in §14.4.

```ts
interface WebApp {
  appId: number;            // stable per (engine, bookSlug ?? "", langCode) on one content server
  title: string;            // tile title, e.g. 'Feed The Monster — English'
  language: string;         // tagId, e.g. 'English - US'; the app groups and filters by this string
  languageInEnglishName: string;  // stable English label, see §6.1
  appUrl: string;           // remote URL (rendered from the engine's urlTemplate); its query
                            // string (cr_lang, cr_book) is copied onto the local file URL
  appIconUrl: string;       // kept for wire compatibility; the UI never loads it over the network
  iconArtifact?: {          // the icon as installable content (§6.5); every current server manifest has it
    identity: string;       // '<itemId>:<md5>' today
    url: string;            // absolute or bucket-relative; re-rooted onto the slot's bucket base
    size: number;           // exact byte count
    md5?: string;           // md5 or sha256 must be present; the app verifies md5
    sha256?: string;
    bundledPath?: string;   // written by the baker only (§12.1)
  };
  user_type?: 'child' | 'parent' | 'both';
  orientation?: 'portrait' | 'landscape' | 'auto';  // 'auto' leaves the device unlocked
  cacheable?: boolean;      // absent means true; false = online-only, never downloaded
  engine?: string;          // 'ftm' | 'crwp' | …
  langCode?: string;        // e.g. 'english', 'swahili', 'isixhosa'
  bookSlug?: string | null; // only set on 3-tier (book) engines
  development?: boolean;    // true on entries that resolve development content; the app
                            // shows these with a DEV badge, it does not hide them
  zips?: { name: string; url: string; size?: number; packId?: string }[];
                            // name is 'core' | 'book-<slug>' | 'lang-<lang>'.
                            // 2-tier order: ['core', 'lang-<lang>'].
                            // 3-tier order: ['core', 'book-<slug>', 'lang-<lang>'].
                            // Order is the install order, and the FIRST entry is
                            // treated as the engine core (§6.5). The app uses only
                            // `name` and `packId`; it never reads `url` or `size`
                            // for delivery. An entry without `packId` cannot be
                            // downloaded: the bundled fallback `games-index.json`
                            // (§6.2) has none, and a stale cached manifest without
                            // them fails loudly and is retried after the next
                            // manifest refresh.
  // Added by the app after it resolves a selected manifest; not on the wire:
  manifestId?: string;
  contentSource?: 'PUBLIC' | 'CMS';
}
interface ManifestResponse {
  version: string;          // 'YYYY.MM.DD'
  web_apps: WebApp[];
}
```

A static manifest document (`static/manifests/<id>.json`) is a
`ManifestResponse` plus `manifestId`, `name` and `type`
(`'language' | 'other'`). The current server also emits
`languageDisplayName` and `languageDisplayNameNative` on each entry; the app
does not read them. While publishers move to `iconArtifact`, the app also
accepts the same icon data as `icon` or as the flat fields `appIconSize`,
`appIconMd5`, `appIconSha256`, `appIconIdentity` (`lib/iconArtifacts.ts`).

### 6.5 Download flow — per-file pack delivery (`lib/packDownload.ts`)

**Scope: app.**

Content is delivered **per file, with no on-device unzip**. A content
server publishes each pack as a manifest plus its individual files, and the
device downloads the files straight into their final install location. The
exact URLs, with their fallbacks, are in §14.4 (rows 4–6: pack manifest,
pack file, icon). The app has no
ZIP download or unzip code. Apps whose content is baked into the APK and
current (`isBundledCurrentForApp`, §12) count as already available and are
not downloaded.

**Where files go.** Every app the app resolves for a Primary or Secondary
selection is stamped with `manifestId` and `contentSource` (§14.1), and its
files are stored under that scope, so the same engine downloaded for two
manifests, or from PUBLIC and from CMS, never shares or overwrites files:

| What | Path under `FileSystem.documentDirectory` |
|------|-------------------------------------------|
| Game files (app has `engine` and `langCode`) | `cr-offline/engines/_scoped/<source>/<encodeURIComponent(manifestId)>/<engine>/` |
| Game files (no `engine`/`langCode`) | `cr-offline/apps/_scoped/<source>/<encodeURIComponent(manifestId)>/<appId>/` |
| Icon | `cr-offline/apps/_scoped/<source>/<encodeURIComponent(manifestId)>/<appId>/icon.png` |
| Apps with no `contentSource` (content installed by older versions) | `cr-offline/engines/<engine>/` and `cr-offline/apps/<appId>/` |

All tiles of one engine **within one source and manifest** share the engine
directory, so the core pack is fetched once per (source, manifest, engine).
Primary and Secondary selections each hold their own copy of a core.

`downloadGamePackFiles(app, onProgress, appsTotal, appsDone, phase, signal)`
for a single app (called from `AppContext.runDownloadForLanguage`'s per-app
loop). It returns without doing anything on web and in Server-Free Mode
(§14).

1. Filter `app.zips` to entries carrying a `packId`; throw if none.
2. Resolve the install directory from `(engine, langCode, bookSlug?)` and
   the scope above. On a finalize pass (`phase` other than `'download'`)
   for an engine-layout app, the scoped per-app directory is emptied first
   (it once held per-app game files), except for `icon.png`, which lives
   there and is kept.
3. **Icon.** Download `iconArtifact.url` (re-rooted onto the slot's bucket
   base, §14.4 row 6) to `icon.png`. It is skipped when the file on disk
   already has the descriptor's size (and, on a finalize pass, its md5).
   After download the size must match; on a finalize pass the md5 must
   match too. An app that belongs to a selected manifest and has no icon
   descriptor with a size and a checksum **fails the download**. The UI
   shows only this installed file or the APK-baked icon
   (`buildInstalledIconUri`); it never loads `appIconUrl` over the network.
4. For each pack, in array order (`core` → `book-<slug>` (3-tier only)
   → `lang-…`). The **first** entry is treated as the engine core.
   - **Core skip:** the core is skipped only when the existing
     `.cr-core-v9` marker's content is exactly
     `source:<PUBLIC|CMS>|pack:<packId>` for THIS core pack (the
     `source:…|` prefix is omitted for apps with no `contentSource`). A
     different packId (core updated on the server) or any other content
     never matches, forcing one clean pack fetch — a new language tile can
     never finalize against a stale core.
   - **Core copied from another language:** core files live in each
     manifest's own scoped folder, so a second language would fetch the
     same core again. When this core's folder has no matching marker,
     `findCoreDonorDir` looks under
     `cr-offline/engines/_scoped/<source>/*/<engine>/` for another
     manifest's folder whose `.cr-core-v9` holds exactly the expected
     marker; `copyCoreFromDonor` then copies every donor file that has the
     pack manifest's exact size (not `index.html`, which is patched) with
     `FileSystem.copyAsync`, 3 lanes, and logs `[PackDownload] core copied
     from another language: <n>/<total> files`. The download queue below
     then skips those files as already present, and finalize still checks
     each one's md5, so a bad copy is downloaded again.
   - **Pack manifest:** request the static pack manifest; if that fails,
     request the legacy API path on the same host (§14.4 row 4). Each URL
     gets up to `MAX_ATTEMPTS = 3` attempts with a delay of
     `500 ms × 2^attempt` (`retryDelayMs` in `lib/downloadRateLimit.ts`).
     A manifest with no `files` is an error. Whichever URL form served the
     manifest also serves the files, so a pack is never mixed.
   - **Download queue:** fetch every manifest file with a worker pool of
     `DOWNLOAD_CONCURRENCY = 3` lanes (native `FileSystem.downloadAsync`,
     no JS-thread decompression), directly into `<installDir>/<path>`. Per
     file: skip the network when the file already exists at the manifest's
     exact size (**resume**); otherwise delete any partial file, download,
     require a 2xx status and the exact size, and retry up to 3 attempts
     with the same backoff. The pool fails fast on the first file that
     cannot be fetched.
   - When `phase === 'download'` stop here (two-phase onboarding split).
   - **Finalize — verify:** every manifest file is checked on disk for
     size AND md5 (`VERIFY_CONCURRENCY = 6` lanes; native hash via
     `getInfoAsync` — a missing hash counts as failure). Corrupt or missing
     files are deleted and re-downloaded once (**self-heal**); if any file
     still fails, the app download throws `[PackVerify/<pack>] …`.
   - **Finalize — patch:** when the pack manifest has `indexRel`, apply
     `patchGameHtml` (§6.6) to that file. The static transforms (root-path
     rewrite and webpack publicPath fix) are expected to be already applied
     in the published files (§6.7).
   - **Finalize — mark:** for the core pack, write the marker content
     described under *Core skip* into `.cr-core-v9`.
5. After all packs finalize, verify the icon once more with its md5, then
   write the completion sentinel (**last**): `.cr-complete-v9.<langCode>`
   (2-tier) or `.cr-complete-v9.<bookSlug>.<langCode>` (3-tier) in the
   engine directory, or `.cr-complete-v9` in the per-app directory. Its
   content is
   `scope:<source>:<encodeURIComponent(manifestId)>|packs:<signature>`,
   where `<signature>` is `packSignatureFor(app)`: the app's pack ids,
   sorted and joined with `+`, followed by
   `|icon:<identity>:<size>:<md5>:<sha256>` when the app has an icon
   descriptor. The `scope:…|` prefix is omitted for apps with no
   `contentSource`. A patched `index.html` no longer matches its manifest
   size, so a later run re-downloads it pristine and re-patches — by
   design, patching always starts from the published bytes.

**Rate limiting.** An HTTP 429 on a pack manifest, pack file or icon gets
up to `MAX_RATE_LIMIT_ATTEMPTS = 5` attempts instead of 3. Each 429 sets a
cooldown shared by every lane: the larger of the response's `Retry-After`
(seconds or HTTP date) and `5 s × 2^attempt`, capped at 120 s
(`RATE_LIMIT_MAX_DELAY_MS`). No content request starts during the
cooldown. A pack manifest that is still rate-limited after 5 attempts
fails without trying the legacy URL. Independently of 429s, content
requests are started at least `REQUEST_SPACING_MS = 150 ms` apart.

**No timeouts.** The downloader sets no request timeout of its own; a
stalled request ends when the platform networking stack gives up or the
download is cancelled.

**Cancellation.** The optional `signal` cancels the run: it is checked
between steps and passed to the pack-manifest `fetch`. A cancelled run deletes the file it
was writing, leaves completed exact-size files in place for a later
resume, and throws `PackDownloadAbortError` (`name === 'AbortError'`). A
language change in Settings uses this to cancel and restore the previous
selection (§14.2).

**Error text.** A 404 on a pack manifest throws
`[PublishedPackManifestMissing/<pack>] source="…" pack="…" url="…" HTTP 404…`;
a 404 on a pack file throws
`[PublishedPackMissing/<pack>] source="…" pack="…" file="…" HTTP 404…`.
Both mean the published manifest points at an object the bucket does not
hold. Other failures are `[PackManifest/<pack>] …`, `[PackFile/<pack>] …`
and `[IconArtifact] app <appId> …`.

**Pack-signature download gating (`isGameCachedCurrent`).** The
download loop (and the mid-session backfill / manifest-refresh paths)
gate on `isGameCachedCurrent(app)`, not on the mere *existence* of a
completion marker. It reads the marker for the app's scope and compares
it with the signature recomputed from the current manifest: a match means
"cached and current"; a differing signature (new `packId`s or a changed
icon for the same `appId`) means the copy is **stale** → treated as NOT
cached so the download path re-fetches the changed packs (resumable —
unchanged files verify in place). The installed `icon.png` must also match
the descriptor's size and md5. Special cases:

- A marker whose payload is a bare timestamp (written before signatures
  existed) is treated as current, as is an app whose manifest entry
  carries **no packs** to compare (the bundled offline fallback).
- A marker **without the `scope:` prefix** (written before scoped storage,
  in the unscoped directories) is accepted for a scoped app only while
  Server-Free Mode is on — an offline device must never be told its
  content is missing. With Server-Free Mode off it does not match, so the
  app downloads once into the scoped directory.

`lib/offlineGames.ts` holds the layout/sentinel/URI helpers
(`getEngineDir`, `getAppDir`, `coreMarkerPath`, `writeCompleteMarker`,
`packSignatureFor`, `isGameCached`, `isGameCachedCurrent`,
`scanLocalAppIds`, `scanCurrentLocalApps`, `buildLocalUri`,
`buildInstalledIconUri`, sizes, `deleteCachedApp`, a `patchGameHtml`
re-export) and the `OfflineProgress` / `ContentPhase` types. It contains no
ZIP download or extract code and no webpack publicPath patch.

**Layout registry MERGE semantics (`registerAppLayouts`).**
`lib/offlineGames.ts` keeps an in-memory `APP_LAYOUTS` map keyed
`<source>|<encodeURIComponent(manifestId)>|<appId>` (or `legacy|<appId>`
for apps with no `contentSource`). Each value is
`{ engine, langCode, bookSlug?, manifestId?, contentSource?, packSignature? }`.
A second map records which key is active for each `appId`.
`AppContext` binds layouts after every manifest load
(`registerManifestApps`), and a per-language download binds only that
language's apps. `registerAppLayouts` therefore **merges** (`Map.set` per
key) — it must **never replace/clear** the map. A static language manifest
only carries its own language's apps; wiping the registry on each language
refresh would make the marker lookup fall back to the per-app directory
for every *other* language, so scans/backfills would stop seeing their
complete markers and the UI would badge fully-cached apps as not
available.

**`AppContext.runDownloadForLanguage(language, withProgress, phase, exactSlot?)`.**

- **Which apps.** When called for a slot replacement or refresh
  (`exactSlot`), it uses exactly the apps passed in. Otherwise, if
  `language` is the label of the Primary or Secondary selection, it
  re-resolves that selection's manifest (§14.1). Otherwise it looks for a
  language manifest by `langCode` or name in the listing and, failing
  that, filters the global manifest by `language`.
- **Loop.** For every app with `cacheable !== false`, in order: skip it
  when `isGameCachedCurrent` or `isBundledCurrentForApp` is true; in
  Server-Free Mode count it as skipped (§14.3); otherwise call
  `downloadGamePackFiles`. Apps are downloaded one at a time.
- **Failure.** Per-app errors are collected. If there are any, the per-app
  summary is written to the in-app log (`appLog('DOWNLOAD', …)`) and the
  function throws the generic translated message `download.someFailed`.
- **Success.** `language` is added to `@cr_offline_langs_v1` only when
  `phase` is not `'download'`, no app failed and none was skipped for
  Server-Free Mode.
- **One at a time.** Calls are de-duplicated by a key of the form
  `<id>::<phase>`, where `<id>` is the selection's `manifestId` for an
  `exactSlot` call (`<kind>:<language>` when that id is empty) and
  `<language>` otherwise. A duplicate call gets the running promise, and a
  new call waits for every other running download to finish before it
  starts.

### 6.5.1 Mid-session backfill

**Scope: app.**

When the manifest grows new tiles for an already-onboarded language
(e.g. a CRWP book is added after FTM English was already cached), or a
pack id changes, an effect in `AppContext` triggers a silent backfill
download so the home grid + WebView don't fall through to the live-URL
"Failed to Load" state. It does nothing before onboarding is complete.

The effect's dedup key is
`<manifestId>|<selectedLanguage>|<sorted cacheable appIds>|<appId:packIds…, sorted>`.
Same key ⇒ no-op (logs `[Backfill] skipped — already evaluated key …`).
Key change (manifest grew, a pack id changed, language changed, etc.) ⇒
re-evaluate:

1. If the language is **not** in `@cr_offline_langs_v1` → full
   `runDownloadForLanguage(lang)`.
2. Else, check the cacheable apps on disk. An app is **missing** when it
   is neither downloaded and current (`isGameCachedCurrent`) nor covered
   by a current APK-baked copy (`isBundledCurrentForApp`). A stale baked
   copy stays playable but still counts as missing, so the newer packs
   are downloaded. If any are missing → drop the language from
   `@cr_offline_langs_v1` and re-run `runDownloadForLanguage(lang)`.
   Existing tiles short-circuit on their sentinels and only the missing
   tiles actually download.

The backfill runs silently (no `OfflineSetup` modal) because it
happens mid-session — the user is already on the home screen and we
don't want to interrupt them. Errors are logged but not surfaced as
Alerts (the missing tile just keeps showing its cloud-download badge).

### 6.6 patchGameHtml

**Scope: app.** `lib/htmlPatch.ts`; the same function is used by the
build-time baker (§12.1).

First it **removes** from the HTML: the Facebook Pixel comment block,
inline `fbq('init' …)` scripts, and `<script src>` tags pointing at
`facebook.net`, `connect.facebook`, `googleapis.com/workbox`,
`workbox-cdn` or `jsdelivr.net` (none can load offline).

Then it injects, immediately after the opening `<head>` tag (or creates a
`<head>` when there is none), in this order:

1. **CSP meta tag:**
   `default-src 'self' data: blob:; script-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob:; style-src 'self' 'unsafe-inline' data: blob:; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data: blob:; connect-src 'self' data: blob:; worker-src 'self' data: blob:; frame-src 'self' data: blob:; object-src 'none'; base-uri 'self'; form-action 'none';`
   No `https:`, `http:` or `file:` source appears; under a `file://` page
   `'self'` is the page's own directory tree.
2. **CR-NetGuard JS shim** that wraps:
   - `window.fetch`, `XMLHttpRequest.open`, `WebSocket`, `EventSource`,
     `navigator.sendBeacon`, `Worker`, `SharedWorker`.
   - Property setters on `Image|HTMLScriptElement|HTMLLinkElement|HTMLIFrameElement|HTMLSourceElement|HTMLTrackElement|HTMLEmbedElement|HTMLObjectElement|HTMLAudioElement|HTMLVideoElement` for `.src`, `.href`, `.data`.
   - Relative URLs and URLs whose scheme is `file:|data:|blob:|about:`
     pass. Any other URL is **rejected**: a
     `[CR-NetGuard] BLOCKED <api> <url>` console warning is emitted and
     `{type:'cr-netguard-block', api, url}` is posted to the React Native
     host.
   - The shim does nothing when `window.__CR_NETGUARD_DISABLED === true`,
     which `app/webview.tsx` sets before content loads when the developer
     "Block Outside Traffic" toggle is off (§10).
   - When the page itself is served over `http(s)` (the CMS in-browser
     preview), same-origin URLs also pass; on the device the page is
     always `file://`, so this has no effect there.
3. **Service-worker stub** replacing `navigator.serviceWorker`, so a
   game's service-worker registration does not throw under `file://`.
4. **Console forwarder and audio guard** that forwards the game's
   `console` output and uncaught errors to the host as `webview_log`
   messages, and wraps audio `fetch` / `decodeAudioData` so one failed
   audio file does not hang the game's loading screen (failures are
   reported as `asset_failure` messages).
5. **`cachedSeed`** (always injected): reads the language from the page's
   `?cr_lang=` query parameter (default `english`), adds `[<lang>, true]`
   to the JSON array in `localStorage["is_cached"]`, and sets
   `localStorage["version<lang>"]` to `1.0` when it is absent. Feed The
   Monster reads these to decide the language is already cached and skips
   its service-worker-driven loading bar, which would otherwise never
   complete under `file://`.

### 6.7 patchWebpackPublicPath

**Scope: app.** The app has no code for this step; it depends on the
content server having done it.

A webpack runtime that sets `__webpack_require__.p = "/"` cannot find its
assets under a `file://` base URL, and root-absolute `src`/`href`
attributes in the entry HTML break the same way. Both must already be
rewritten to relative form in the published pack files; the app downloads
and verifies the bytes as published and applies only `patchGameHtml`
(§6.6). The server of the source repository did this when it extracted
each uploaded ZIP into a pack. A replacement content server must publish packs with these rewrites applied.

### 6.8 Sentinel versioning

**Scope: app.**

Sentinels include a major version (`v9` at time of writing). When the
patcher changes (e.g. NetGuard adds a new wrap target), bump the version.
On boot, any sentinel of the wrong version is ignored — the affected
engine + lang downloads again on the next download pass.

### 6.9 Server content CMS (G6, R-08)

_Removed 2026-11-30. This section described the CMS server of the source repository `tinsleygalyean/Curious-Learning-Deploy`; the app's contract with a content server is DEVSPEC §14.4._

#### 6.9a Server-side pack store (`server/packStore.ts`)

_Removed 2026-11-30. This section described the CMS server of the source repository `tinsleygalyean/Curious-Learning-Deploy`; the app's contract with a content server is DEVSPEC §14.4._

#### 6.9b Static manifests — CMS side (`server/manifestStore.ts`)

_Removed 2026-11-30. This section described the CMS server of the source repository `tinsleygalyean/Curious-Learning-Deploy`; the app's contract with a content server is DEVSPEC §14.4._

#### 6.9c Languages tab (`server/contentStore.ts`, `server/adminUi.ts`)

_Removed 2026-11-30. This section described the CMS server of the source repository `tinsleygalyean/Curious-Learning-Deploy`; the app's contract with a content server is DEVSPEC §14.4._

#### 6.9d Startup schema guard (`ensureSchemaUpgrades`)

_Removed 2026-11-30. This section described the CMS server of the source repository `tinsleygalyean/Curious-Learning-Deploy`; the app's contract with a content server is DEVSPEC §14.4._

#### 6.9e Static publishing pipeline (`server/staticPublisher.ts`, `server/r2Store.ts`)

_Removed 2026-11-30. This section described the CMS server of the source repository `tinsleygalyean/Curious-Learning-Deploy`; the app's contract with a content server is DEVSPEC §14.4._

#### 6.9f Hosting and runtime (Google Cloud, since 2026-09-05)

_Removed 2026-11-30. This section described the CMS server of the source repository `tinsleygalyean/Curious-Learning-Deploy`; the app's contract with a content server is DEVSPEC §14.4._

## 6A. Locale-aware language shortlist (R-11)

**Scope: app.** Nothing in this section is fetched from a content server.

The onboarding `primary` step (when shown) and the Settings Languages
sheet both put a shortlist of suggested languages
first in the "More languages" section, drawn from the phone's interface
language, its country and, where it can be told, the region inside the
country. The rest of the alphabetical list is collapsed under a "See all
languages" row below the shortlist.

### 6A.1 Inputs

- **`lib/localeLanguages.json`** — the only static table the shortlist
  reads. Fields:
  - `bcp47ToInternal: Record<string, string>` — maps device BCP-47
    codes (lowercased; both bare `lang` and `lang-REGION`) to internal
    language codes that match keys in `languages.json`. Lookup order for
    one device locale: the full `languageTag`, then its first two
    hyphen-separated parts, then `languageCode`.
  - `regionalEnglishByCountry: Record<CountryCode, string>` — when the
    device locale is English in one of these countries, the picker
    replaces the plain `english` entry with the regional English pack
    (`australianenglish`, `indianenglish`, `southafricanenglish`,
    `englishwestafrican`, …).
  - `countries: Record<CountryCode, string[]>` — ordered list of
    internal language codes commonly used in each country. Note the
    JSON key is literally `countries`.
  - `regions: Record<CountryCode, Record<RegionCode, string[]>>` —
    ordered language lists for regions inside a country (issue 54):
    India by state (`IN-AP`, `IN-BR`, `IN-DL`, `IN-GJ`, `IN-KA`, `IN-MH`,
    `IN-MP`, `IN-PB`, `IN-RJ`, `IN-TG`, `IN-TN`, `IN-UP`, `IN-WB`),
    Nigeria by zone (`NG-NORTH`, `NG-SE`, `NG-SS`, `NG-SW`) and South
    Africa by province (`ZA-EC`, `ZA-FS`, `ZA-GP`, `ZA-KZN`, `ZA-LP`,
    `ZA-MP`, `ZA-NC`, `ZA-NW`, `ZA-WC`).
  - `regionByLanguage: Record<CountryCode, Record<string, RegionSuffix>>`
    — a phone language that points to one region of the country (for
    example `tamil` → `TN` in India, `isixhosa` → `EC` in South Africa,
    `yoruba` → `SW` in Nigeria).
  Every code in `countries` and `regions` exists in `languages.json`
  (checked by `lib/__tests__/countryDetection.test.ts`).
  - `fallback: string[]` — reserved. **Not consumed by the current
    hook.**
- **`lib/timeZoneCountries.json`** — maps every IANA time zone that
  belongs to one country (from the tz database's `zone.tab`, plus legacy
  names such as `Asia/Calcutta`) to its ISO country code; 500 zones.
  Regenerated by `scripts/generate-timezone-countries.py`.
- **Country and region (issue 55, `lib/countryDetection.ts`).**
  `guessCountry` first takes the first locale's Region (`localeRegionOf`)
  when it looks chosen by the parent (`isChosenLocaleRegion`): not `US` or `GB`, which
  phones often carry from the factory, and not the language's own home
  country (`fr-FR`, `pt-PT`/`pt-BR`, `es-ES`, `de-DE`, `it-IT`, `ru-RU`,
  `zh-CN`, `ar-EG`/`ar-SA`). Otherwise it takes the country of the phone's
  time zone (`getCalendars()[0].timeZone`, then `Intl`), which Android sets
  from the mobile network by default and which works offline with no
  permission; when the zone is unknown it falls back to any locale
  `regionCode`. So English (South Africa) on a phone in India's time zone
  gives ZA, and English (United States) in Lagos gives NG. `guessRegion` takes the first phone language that
  `regionByLanguage` ties to one region of that country; otherwise the
  region is unknown. No GPS, SIM or network lookup is used; the methods
  that were compared are written up in `docs/country-region-detection.md`.
  Usage reporting still sends the locale `regionCode` (§15), unchanged.
- **`assets/standalone-games/languages.json`** (§6.1) — compiled into the
  app; the hook uses it to map an internal language code to the names that
  language may be listed under (`tagId`, `displayName`,
  `displayNameNative`, `languageInEnglishName`).
  It is **not** fetched from the content server, so a language added on
  the server can be chosen from the full list but is never *suggested*
  until this file (and `localeLanguages.json`) is updated and the app
  rebuilt. A language may be added to both files before its content is
  live: the hook drops it until the content server lists it under one of
  these four names, and suggests it from then on with no app release.
  Waiting this way (issue 91): `chichewa` (Malawi), `hadiyyisa`,
  `kambaata` and `tembarsa` (Ethiopia), `maa` (Kenya). The content server
  must use the same spelling.
- **`expo-localization`** — `Localization.getLocales()` and
  `getCalendars()`. Every locale in the list, in order, contributes a
  preferred language (`languageTag` / `languageCode`, mapped and
  de-duplicated); the first one is the phone's interface language.
  The Region is taken from the first locale only, by `localeRegionOf`:
  the Region in its `languageTag` (`en-ZA` → ZA), then
  `languageRegionCode`, then `regionCode`. On Xiaomi phones `regionCode`
  is the MIUI region setting (`ro.miui.region`), which stays at the
  country the phone was sold in whatever language is picked, so it comes
  last. Wrapped by
  `lib/deviceLocale.ts` for testability (`getDeviceLocale`,
  `getDeviceTimeZone`, `getDeviceLocation`, `getRegionDisplayName`).
- **`languages` array passed in by the caller** — the language names the
  picker offers, and the only ones the hook may suggest. `AppContext`
  builds it from the manifest listing: `displayName` (or `name`) of every
  `language` manifest, or, when the listing is empty, the distinct
  `language` values of the global manifest. The hook matches each
  candidate against this array on any of its four bundled names, ignoring
  case and surrounding spaces, and returns the array's own spelling.
  After a start with no internet the array holds only the global
  manifest's fallback languages and any APK-baked manifests. When the
  listing is fetched again after the network returns (§14, listing retry)
  the array is rebuilt and the shortlist recomputed, with no restart. So a
  listing name of `English` matches the bundled tagId `English - US`
  (through `displayName`), and `Setswana` matches `Tswana`. A listing name
  that equals none of the four bundled names is offered in the full list
  but never suggested.

### 6A.2 `useSuggestedLanguages(languages)` hook

Returns:

```ts
{
  suggested: string[];        // ordered, deduped, capped at MAX_SUGGESTED
  others: string[];           // remaining languages, alphabetical
  country: string | null;     // guessed country, e.g. 'ZA'
  countryDisplayName: string | null; // 'South Africa', 'India', …
  region: string | null;      // region inside the country, e.g. 'ZA-EC', or null
  deviceLanguageCodes: string[];     // internal codes from the device locales, in order
  hideSuggestions: boolean;   // true ⇒ render only the alphabetical list
}
```

Algorithm (`computeSuggestedLanguages(available, country,
deviceLanguageCodes, { isWeb, region })`, issue 53):

1. On web → `hideSuggestions: true`, `suggested: []`, `others` = the full
   list sorted alphabetically.
2. The phone's interface language (`deviceLanguageCodes[0]`) comes first
   when the list offers it. When it is English and
   `regionalEnglishByCountry[country]` exists, the regional English pack
   (for example `southafricanenglish`) takes its place. An interface
   language the list does not offer adds nothing.
3. Then the region's list (`regions[country][region]`) when the region is
   known and has a list, otherwise `countries[country]`, in order, mapping
   each internal code to the listed name (§6A.1) and dropping codes with
   no match or already present. With an unknown country only step 2
   applies.
4. Cap the shortlist at `MAX_SUGGESTED = 12`: the longest list (South
   Africa, 11 languages) plus a phone language from outside it.
5. `others` is the full list minus everything already in `suggested`,
   alphabetised.
6. `hideSuggestions` is `true` when the shortlist is empty; the picker
   then lists every language once, with no "Suggested for you" line.
7. `countryDisplayName` is from `Intl.DisplayNames` (via
   `getRegionDisplayName`; the raw code when that API is missing). The
   hook returns it, but the picker does not display it.

### 6A.3 Picker rendering rules (consumed by §11 Settings + § 5.4 onboarding)

These are the rules of `components/LanguageSelect.tsx` that concern the
shortlist. The whole screen, including the "On this phone" and
"Alternative manifests" sections, is described in §14.1. Strings are
looked up through `lib/i18n`; the English text is given here.

- The languages appear under the section header `lang.more`
  ("More languages").
- While the last listing request for the active bucket failed
  (`manifestListing.status === 'error'`, no internet) and Server-Free Mode
  is off, the line `lang.connectForMore` ("Connect to the internet to see
  more languages.") is shown directly under that header, and the header is
  shown even when no remote language is listed. The rule is
  `shouldShowConnectForMoreLanguages` in `lib/listingRetry.ts`. It is not
  shown when the screen has nothing at all to list (then `lang.empty`
  says the same) and it goes away when the listing retry (§14) succeeds.
  No language can be downloaded without the internet, so the app does not
  list languages it cannot fetch.
- When there are suggestions, the line `lang.suggested`
  ("Suggested for you") is shown under that header, followed by the
  suggested languages. The region name is not shown.
- When there are suggestions and more languages remain, a row
  `lang.seeAll` ("See all languages", no count) follows them. Tapping it
  appends the remaining languages, alphabetically, in the same section;
  there is no separate "All languages" header.
- When there are no suggestions, the full alphabetical list is shown
  directly under the header, each language once.
- Suggested entries are NOT duplicated in the remaining list.
- Chosen languages are not filtered out; they stay in place, ticked.
- Both picker locations (onboarding and the Settings Languages sheet)
  consume the same hook so the shortlist is identical across surfaces.

### 6A.4 Test harness

`scripts/test-suggested-languages.js` exercises the pure
`computeSuggestedLanguages` function with synthetic locale fixtures
(no React, no `expo-localization`). The exact case list lives next to
the harness; the contract the harness must enforce is documented in
TESTSPEC §3.8. Run via `node scripts/test-suggested-languages.js`.

## 7. Profile selection + time tracking (R-03, R-07)

**Scope: app.**

`app/index.tsx` is the landing screen (UISPEC S2). It renders nothing until
loading has finished and the install is onboarded. It shows the title
"Curious Reader" and two entries:

- **Parent** → `router.push('/parent-home')`. No PIN here; the PIN gates
  the Developer section inside Settings only.
- **Child**:
  - **One child** — a single round avatar button. It calls
    `router.push('/home')` without calling `selectChild`: the only live
    child is already the active one (§7A.1). Under it: the child's name if
    the parent set one, otherwise "Child", and "Tap to play".
  - **Two to four children** — a two-by-two grid with one avatar per child
    in creation order; unused spots are blank. A tap awaits
    `selectChild(child.id)` and then `router.push('/home')`. Names are shown
    under the avatars only when at least one child has a name (§7A.4).
  (The former face-recognition capture step was removed in 2026-07.)

The avatars are animated (`components/AnimatedAvatar.tsx`, Rive) and are
remounted each time the screen regains focus so the mood animation plays;
mood is in §7A.3. Below Android 10 (API 29) the still picture is shown and
Rive is not loaded (`osSupportsRive` in `lib/riveSupport.ts`): the 64-bit Rive
library uses thread-local storage that the older Android linker cannot load,
and the failed load closes a release build. The screen locks the orientation to portrait each time it
gains focus, in case a game left a landscape lock behind.

### 7.1 Legacy face-data cleanup

Face recognition (FaceCapture, `lib/faceProfiles.ts`,
`expo-image-manipulator`, and the camera capture it used) was removed
entirely. `expo-camera` is a dependency again, used only by the Reading
Coach code scanner (§7D.3); nothing takes or stores a photo. On boot,
`AppContext` runs a **one-time, fire-and-forget cleanup** that deletes the
legacy AsyncStorage keys (`@curious_reader_face_profiles`,
`@cr_face_recognition_enabled`) and the `faces/` photo directory.
The marker `@cr_face_cleanup_done_v1` prevents repeat work; a failed
cleanup retries on the next launch. Boot is never delayed by it.

### 7.2 Time tracking

All timing lives in `lib/AppContext.tsx`; no screen runs its own timer.
Nothing is counted before boot hydration has finished.

**What is counted, and when**

| Counter | Counts | Stored in (§3.1) |
|---|---|---|
| App time | Every second the app is in the foreground, on any screen, onboarding and Settings included | `@curious_reader_total_usage` |
| App sessions | +1 at launch and at each return to the foreground (ignored within 1.5 s of the previous one) | `@cr_total_sessions_v1`, and `sessions` of today's bucket in `@cr_usage_by_day_v2` |
| Per-app time | Seconds while the player screen for that app is in focus and the app is in the foreground (`lib/appPlayClock.ts`). A child's game and a parent app both count here | `@curious_reader_app_usage`; `seconds` of today's bucket in `@cr_usage_by_day_v2`; and, in `@cr_child_stats_v1`, the `appUsage` of the child who opened the game, or the `parent` entry for a parent app |
| Per-app sessions | +1 each time the player screen for that app is opened | same per-app maps |
| Child play time | Seconds while the **child area** is in focus: the child home screen (§8) or a WebView that was not opened for the parent | `@cr_child_play_seconds_v1`, `@cr_child_usage_by_day_v1`, and the active child's `playSeconds` and `usageByDay` in `@cr_child_stats_v1` |
| Child sessions | +1 each time the child area is entered, and at a return to the foreground while it is in focus (ignored within 1.5 s of the previous one) | `@cr_child_sessions_v1`, `@cr_child_usage_by_day_v1`, the active child's `sessions` |

The child area is entered and left by `enterChildArea()` / `exitChildArea()`,
which `app/home.tsx` and `app/webview.tsx` call on focus and blur. Leaving
takes effect after 1 second, and a new focus inside that second cancels it,
so moving from the child home to a game is one continuous session.

**Who gets per-app time.** `app/webview.tsx` starts the clock on focus
(`startAppPlay`) and stops it on blur, naming the child it captured when it
opened (§10.4). Every second goes to that child, even if another child is
active by the time it is written, so an app never has time without a session
for the same child.

**When the counters are written**

- **A 10-second interval** runs for as long as the app is open in the
  foreground, whatever screen is showing. Each tick adds the elapsed
  seconds to app time, to the open game's per-app time (when its screen is
  in focus) and to child play time (when the child area is in focus),
  refreshes the current day key, and checks the ad-conversion milestones
  (§15A).
- **On going to the background** the same three are flushed, the child
  clock and the per-app clock stop (a tick that still fires adds nothing to
  them), and a summary flush is requested if none ran in the last 60
  seconds or a Feed The Monster level was completed since the last one
  (§15.5). On return, the clocks restart from that moment, so time
  in the background is never counted.
- **When the player screen loses focus or closes** the per-app time is
  flushed and its clock stops.

A chunk of seconds is attributed whole to the local day on which it is
flushed; with a 10-second tick the error at midnight is at most a few
seconds.

**Nothing is pruned.** The daily maps keep every day since install. (An
earlier version of this section described a 365-day prune; no such code
exists.)

**Parent share.** Reported parent time is app time minus child play time,
and parent sessions are app sessions minus child sessions, each floored at
0 (§15.5).

## 7A. Child profiles (R-22)

**Scope: app.**

`lib/childProfiles.ts` owns the profile list and the per-child stats (pure
rule functions plus an AsyncStorage-backed store); `AppContext` exposes
`childProfiles` (not removed, creation order), `removedChildProfiles`,
`activeChildId`, `legacyOwnerChildId`, `childStatsById`, `childMoodById`,
`selectChild(id)`, `addChildProfile(avatarId)` and `removeChildProfile(id)`.
The shared Choose Avatar screen body is `components/ChooseAvatarPanel.tsx`
(used by the onboarding journey and by `components/AddChildModal.tsx`).

### 7A.1 Model and rules

- A profile is `{id, avatarId, createdAt, name?, removedAt?,
  removedFlushed?}`. `name` is in §7A.4. `removedFlushed` is set once the
  record carrying `removed_at` has been handed to the summary flush, after
  which the removed child is no longer sent. `id` is a UUID v4,
  the same generator and format as the existing `child_id`. The device
  `cr_user_id` is unchanged and is never used as a child id.
- **1 ≤ live children ≤ 4** (`MAX_CHILDREN = 4`). `addChild` rejects at the
  cap and rejects an `avatarId` held by a live child. `removeChild` rejects
  when one live child remains.
- `removeChild` stamps `removedAt`, keeps the entry in the list, frees the
  avatar, and — when the removed child was active — makes the first
  remaining child active. It then requests a summary flush so the child
  record's `removed_at` reaches the server (§15.3). The removed child's
  local stats (`@cr_child_stats_v1` entry) and FTM progress are **kept on
  the device** and frozen, so Settings can still show that the child
  existed and how much they used the app (UISPEC S6.2); the server records
  are never deleted either.
- The active child is fixed while a game WebView is mounted; switching
  happens only on the profile screen. Switching (`setActiveChild`) rewrites
  `@cr_child_id_v1` with the new active child's id, so that key always
  names the active child, not the first one.
- With one live child the profile screen does not call `selectChild`
  (§7): that child is already active, because `load()` and `removeChild`
  both fall back to the first live child.

### 7A.2 Migration (existing installs)

On the first boot with no `@cr_children_v1`, one profile is written from
the existing `@cr_child_id_v1` (generated if absent) and
`@cr_child_avatar_v1`. That child inherits the device's history:
`@cr_child_play_seconds_v1`, `@cr_child_sessions_v1`,
`@cr_child_usage_by_day_v1` and `@curious_reader_app_usage` are copied into its
`@cr_child_stats_v1` entry, and each `@ftm_progress_<lang>` is copied to
`@ftm_progress_<childId>_<lang>` (the legacy key is left in place). Its `child_id`, and therefore every
Firestore document id, is unchanged — no server migration. The migration is
idempotent and never blocks boot.

The child id comes from `getOrCreateChildId`, which the summary flush and
ingest may call at the same moment on a first launch; they share one
read-or-create, so profile #1 and every record written at cold start carry
one id (§3.1 "Once-only ids"). `loadChildState` keeps its in-flight promise
in the same way. If the child id cannot be read or saved, `load()` throws
instead of inventing an id, and `loadChildState` does not keep the failed
promise, so the next call tries again. When the child id is readable but the
profile keys are not, `load()` still returns a single child for the session,
under the saved child id.

### 7A.3 Per-child and per-device state

| Per child (`@cr_child_stats_v1`, keyed by child id) | Per device (unchanged keys) |
|---|---|
| child play seconds and sessions, child daily map, per-app usage, FTM progress, avatar, avatar mood, and the language played in (`@cr_child_languages_v1`, §7A.5) | container totals, install record inputs, the device-wide child totals (sum over children) that feed milestones (§15A) and the per-phone habit (§7B), manifest slots, downloaded content, onboarding state, the Reading Coach |

The child-area timer and entry counter add to the active child's entry
**and** to the existing device-wide keys in the same write path, so the
milestones of §15A behave exactly as before. (There are no notifications
any more; §15B is removed.) Per-app usage is recorded against the
child who opened the app (§7.2).

**Parent sessions.** An app opened from Parent home's Resources grid is
launched with route param `audience=parent`. That session belongs to the
parent: it does not enter the child area (no child play time, sessions,
milestones or FTM progress), its per-app time goes to the `parent` bucket of
`@cr_child_stats_v1`, the game receives `cr_child_id=parent` (its own saved
state), and `deviceState.setParentSessionActive` makes ingest stamp its
events and summaries with the pseudo child id `parent`. Each flush writes
them as `app_summary` records with doc id
`{cr_user_id}__parent__{app_id}__{lang}`, `child_id: 'parent'` and
`audience: 'parent'` (§15.3). Parent time overall stays on the install
record (`parent_usage_seconds` / `parent_usage_sessions`).

**Avatar mood.** The rule is the same everywhere: seconds played today →
excited; otherwise seconds played on either of the two days before →
impatient; otherwise sleepy. Which daily map it is applied to depends on
how many children there are:

- **Two to four children:** each avatar uses `childMoodById[child.id]`,
  from `moodFor()` in `lib/childProfiles.ts` over that child's own
  `usageByDay` (child home and game time).
- **One child:** the single avatar uses the same `childMoodById` value for
  that child. `AppContext.avatarMood`, computed from the phone-wide map
  `@cr_usage_by_day_v2` (WebView time for everyone, including a parent's
  time in a parent app and the play of removed children), is used only as
  a fallback while no child profile is loaded.

### 7A.4 Child names (R-25)

`ChildProfile.name` is optional and lives with the profile in
`@cr_children_v1`. Pure rules in `lib/childProfiles.ts`:

- `cleanChildName(raw)` collapses white space, trims, and cuts to
  `MAX_CHILD_NAME_LENGTH = 20` characters counted as code points; an empty
  result is `null`. `renameChildIn(state, id, raw)` stores the cleaned name
  or removes the field; `childName(profile)` returns the set name or `null`.
- `childNumber(state, id)` is the 1-based position among **live** children
  in creation order, used for the default "Child N" (`children.childN`), so
  a removal renumbers later children. A removed child keeps its name.
- `AppContext.renameChildProfile(id, name)` calls the store's
  `setChildName`.

**Never uploaded.** The name is not part of `ChildFlushEntry`, the summary
flush, any session event or any stamp; nothing in `lib/crEvents/` reads it.
The only place it leaves the phone is the coach QR code (§7C).

Surfaces (UISPEC S2.1, S5.1, S6.2): Parent home shows the selected child's name
or default above This week with a pencil that opens a small editor; the
profile screen shows a name only when one is set; Settings lists children by
name.

### 7A.5 The language a child plays in (R-22)

The parent chooses up to three languages for the phone (§14.1); each child
plays in one of them. `lib/childLanguages.ts` holds the rules and the store
(`@cr_child_languages_v1`).

- A choice names the language, `{manifestId, source, displayName}`, not its
  slot, because a language can move to another slot when the parent saves
  the Languages sheet.
- `slotForChildLanguage(choice, slots)` finds the slot: same manifest and
  bucket, then same manifest, then same display name, otherwise `primary`.
  So a new child, and a child whose language was removed, plays in the first
  language. A removed language's choice is kept: if the parent adds that
  language again, the child returns to it.
- `AppContext.setChildLanguageSlot(childId, slot)` saves the choice. Only
  the globe on child home (§8) calls it. For the active child it also
  changes the active slot at once.
- The active slot always follows the active child: at boot, when another
  child is opened, when a child is removed, and when a slot replacement
  commits (§14.2). The slot snapshot's `childSlot` still records it, in its
  old form.
- **First start with per-child languages** (no `@cr_child_languages_v1`):
  every live child keeps the one language the phone was set to
  (`seedChildLanguages`).
- The choice stays on the phone; reporting fields are unchanged.

## 7B. Habit tracking (R-23)

**Scope: app.**

`lib/habit.ts` `habitStatus(usageByDay, today, priorLongest)` is a pure
function of a daily play map:

- A day **qualifies** at `seconds >= 300` (`HABIT_MIN_SECONDS_PER_DAY`).
- A day is **in habit** when at least 4 (`HABIT_MIN_QUALIFYING_DAYS`) of the
  7 (`HABIT_WINDOW_DAYS`) local calendar days ending that day qualify. Today
  counts with whatever has been played so far, so a learner stays in habit
  on a day they have not played yet while 4 of the last 7 still qualify.
- `daysInHabit` = the unbroken run of in-habit days ending today (0 when
  today is not in habit); `longestHabitDays` = the longest such run in the
  map, floored at `priorLongest`; `asOf` = today's local date key.
- Future-dated or malformed day keys are ignored.

It is evaluated at every summary flush (§15.5), twice:

| Scope | Input map | Stored longest | Reported on |
|---|---|---|---|
| Per child | that child's `usageByDay` in `@cr_child_stats_v1` (§7A.3) | `longestHabitDays` in the same entry | the `child` record |
| Per phone | `@cr_child_usage_by_day_v1`, child play over all children | `@cr_habit_longest_v1` | the `install` record |

Both write `in_habit` (boolean), `days_in_habit`, `longest_habit_days`
(integers) and `habit_as_of` (`YYYY-MM-DD`). A removed child's frozen record
carries none of them. Because a device that is not opened cannot flush,
consumers must treat a record whose `habit_as_of` is more than a few days
old as lapsed. Nothing is shown in the app (UISPEC unchanged).

## 7C. Coach QR code (R-24)

**Scope: app.**

The **visit code** in My Reading Coach on the Parent screen (§7D, UISPEC S5.3)
carries the device id plus an offline snapshot for a Lit Coach to scan. It is
offered only once the phone has a coach (§7D; there is no pending state). The text format,
`CRP1`, is a contract with the Literacy Coach app and is specified field by
field in **`docs/coach-qr-format.md`**; that document and `lib/coachQr.ts`
must change together.

- `lib/coachQr.ts` is pure: `buildCoachSnapshot(input)` turns the gathered
  values into a `CoachQrSnapshot`, `encodeCoachQr(snapshot)` writes the text,
  and `decodeCoachQr(text)` reads it back (the app never reads a code; the
  decoder is the reference implementation and backs the tests).
- Layout: `CRP1/<device id>/<device section>/<child section>…/<check>`.
  Sections are separated by `/`, fields by `:`, list items by `+`; an empty
  field means not known. Only the QR alphanumeric character set is used
  (letters upper-cased), so the code stays small: about 220 characters for one
  child and about 440 for four (QR version 13 at error correction M). The
  check value is CRC-16/CCITT-FALSE over the text before the last `/`.
- Fields may be added to the end of a section; any other change needs a new
  marker (`CRP2`).
- `AppContext.getCoachQrText()` gathers the inputs from the same refs the
  summary flush uses (`buildProfileContext`, §15.5), so a scan and the online
  records agree: languages, install date, parent time and sessions, the
  per-phone habit, and for each **live** child (creation order) the id,
  avatar, creation date, play seconds, sessions, per-day map (for last active
  and the 28-day played map), per-child habit (§7B) and Feed the Monster
  levels for each of the up to three languages (per-child progress, with the
  legacy per-device key for the first child, as in the flush). Removed
  children are left out.
- **Book seconds** (child field 10, `F+S+T`) is `bookSecondsByLanguage` in
  `lib/bookMinutes.ts`: for the first, second and third language, the
  sum of `totalSeconds` over the child's `appUsage` entries whose app is a
  book (a manifest tile with a `bookSlug`) in that language, as whole
  seconds. A slot with no language is empty; a language with no book time
  is `0`. Whole minutes of each (`floor(seconds / 60)`) are the numbers in
  the Books rows of Parent home (§9). Only apps registered from the
  currently loaded manifests are recognised, so time in a language that has
  since been replaced is not counted. Until 2026-12-07, before any release,
  this field was a single count of book sessions; `decodeCoachQr` refuses a
  code whose field 10 has no `+`.
- **Three languages:** device field 4 (language codes), child field 10 (book
  seconds) and child field 11 (Feed the Monster levels) each hold one item
  per language slot, joined by `+`, always three and always in the order
  first, second, third. An item is empty when that slot has no language
  (`HAUSA++`), and `0` keeps its meaning of nothing done yet. The third item
  was added on 2026-12-24, before any release, so the marker stays `CRP1` as
  an exception to the rule above; a reader that expects exactly two items
  must be updated. A code with two items decodes with `null` for the third
  language.
- **Sync health:** events waiting is the session outbox length, events
  dropped is the lifetime prune count (§15.4a), and last upload is
  `@cr_last_server_ack_v1`, stamped by `lib/crEvents/firestore.ts` whenever a
  summary or session `set()` resolves (which happens only on server
  acknowledgement). Installs that have never been acknowledged since this
  version report it empty.
- The snapshot is built each time the code is opened. Nothing is written to
  Firestore and no event is emitted when the code is shown.
- **Names (R-25):** child field 12 is the child's name
  as the upper-case hex of its UTF-8 bytes (`packName` / `unpackName`), or
  empty. Hex keeps case and every script inside the alphanumeric set. It is
  a trailing field, so the marker stays `CRP1` and a code without it still
  decodes (`name: null`). `buildCoachSnapshot` drops every name when
  `shareNames` is `false`. `getCoachQrText({ shareNames })` takes the
  parent's choice. The switch is in Settings › My Reading Coach
  (`app/settings.tsx`, UISPEC S6.4), shown only once the phone has a coach;
  it writes `@cr_coach_share_names_v1` (`'1'` share, `'0'` do not share;
  absent means share). `components/LitCoachSection.tsx` on Parent home reads
  the key each time it builds a visit code or a Send update message. The
  visit code screen does not say whether names are included.
- **Coach ID:** device field 13 is the family's coach id
  (`packWord(id, '-')`, so letters, digits and `-`), or empty. A trailing
  field, so the marker stays `CRP1` and an older code decodes with
  `coachId: null`. The Coaches App accepts a visit only when the field is
  the scanning coach's own id. Four 20-character names in a three-byte script
  keep the text under 1,000 characters, still one code.
- Not signed: anyone who knows the format can write a valid code.

## 7D. Reading Coach (R-26)

**Scope: app.**

A phone has at most one coach. Parents see the role as "Reading Coach"; the
code, the storage keys and the upload fields keep the older name "Lit
Coach". The link a coach hands out is a contract with the Coaches App and
the Coach Roster, specified in **`docs/coach-link-format.md`**; that document
and `lib/litCoach.ts` must change together.

### 7D.1 Record

`lib/litCoach.ts` is pure and unit-tested. The stored value
(`@cr_lit_coach_v1`, JSON) is a `LitCoachStore`:

- `coach`: `LitCoach | null` = `{ id, name, phone, setAt }`. All of id,
  name and phone are always present: there is no pending state and no
  confirmed state.
- `previousId`: the coach before the last removal, or null.
- `changedAt`: when the coach last changed (set or removed).

`cleanCoachId` accepts 1 to 32 letters, digits and single dashes and
lower-cases them (the id also travels in the visit code, §7C).
`cleanCoachPhone` strips spaces, brackets, dots and dashes, turns a leading
`00` into `+`, and accepts 7 to 15 digits with an optional leading `+`.
`cleanCoachName` trims and caps at 40 characters. Anything unreadable in
storage is treated as no coach, and so is a stored coach with no name or
number (the "pending" state of pre-release builds).

### 7D.2 Reading a coach link

`parseCoachLink(text)` returns `{ coach, language, campaign }` or null. It
accepts `https://crparentcontent.curiouslearning.net/coach` and
`curiouslearningparent://coach`, reading parameters from the query and from
the fragment: `c` (id), `n` (name) and `p` (phone) are **all required**;
`l` and `utm_campaign` are optional; anything else is ignored. A link
missing a usable id, name or number is not a coach link.
`coachLinkFromParams` does the same for parameters already split out (the
install referrer, §7D.6).

### 7D.3 When a coach link arrives

`coachArrival(current)` is `'add'` when the phone has no coach and
`'already-have-one'` otherwise, whichever coach the link names.
`hooks/useCoachArrival.ts` acts on it, for a scan and a tapped link alike:

| Phone has | Action |
|---|---|
| no coach | `setLitCoach(link.coach)`; alert "Reading Coach added", "<name> is now your coach." |
| a coach | nothing is stored; alert "You already have a coach. To change, remove your coach in Settings." |

`withCoach` adds a coach only to a store that has none and otherwise returns
the store unchanged, so no code path can replace or refresh a coach.
`withoutCoach` clears the coach and records `previousId`. **Changing coach
is remove, then add.**

`app/_layout.tsx` mounts `LinkListener`, which hands a tapped coach
link to the same hook. It holds the link until `litCoachLoaded` is true, so a
link that starts the app is judged against the stored coach. When the link
also carries `manifests`, its languages (§5.4) are offered once the parent
has closed the coach popup, because Android shows one alert at a time.

The in-app scanner is `expo-camera` (`CameraView`, QR only), opened only
from the "Add my Reading Coach" button. The plugin is configured with
`recordAudioAndroid: false`, so the app requests the camera permission and
not the microphone. The system permission prompt puts the app in the
background, which `ScreenLockGuard` would treat as the phone having been
locked and answer by resetting to the profile screen; the scanner therefore
wraps the request in `holdScreenLockReset()` (`lib/screenLockHold.ts`), which
the guard checks, with a 1.5-second grace after the answer.

### 7D.4 Roster lookup (removed)

Removed 2026-11-23. Every coach link now carries the name and number, so the
app has nothing to look up and nothing to confirm. `lib/litCoachLookup.ts`,
`AppContext.checkLitCoach`, `withLookup` and `EXPO_PUBLIC_COACH_LOOKUP_URL`
are gone. The Parent App makes no call to the roster.

### 7D.5 Reporting

The `install` record (§15.5) carries `lit_coach_id`, `lit_coach_set_at`,
`lit_coach_previous_id` and `lit_coach_changed_at`, from
`ProfileFlushContext.litCoach`. Adding or removing a coach flushes the
profile at once, so the roster learns of a removal from
`lit_coach_previous_id` as soon as the phone is online. The coach's name and
number are never part of any record. (`lit_coach_confirmed` was removed
before any release.) Warehouse columns for these fields are not added yet.

### 7D.6 A link that leads to an install, and the https link

- **Install hand-over.** The landing page copies the link's parameters into
  the Play Store `referrer`, which `captureInstallReferrerOnce` already
  stores (§15A). Once the stored coach has been read, an `AppContext` effect
  runs `coachLinkFromParams(parseReferrerParams(raw))`; a coach found there
  is added through `setLitCoach`, with no popup, **once**
  (`@cr_coach_referrer_done_v1`) and **only when the phone has no coach**.
- **Languages.** `manifests` in the referrer installs one to three languages
  with no question (§5.4). The older `l` names one and only ticks it, as
  follows. On a build with no first language baked in
  (`hasPreloadedPrimary` false), `app/onboarding.tsx` resolves the
  referrer's `l` to an available language (by `langCode`, then by name) and
  ticks it first when no deep link named one. Onboarding waits up to 2
  seconds for the referrer before showing the language screen (§5). It
  applies only during onboarding and it only ticks: the parent still taps
  "Continue" to start the download. On a build with a
  first language baked in, the referrer's `l` is not applied: the app goes
  straight to Choose Avatar in the baked language, online or offline,
  without waiting for the Play Store. The coach is added either way. A
  `?lang=` deep link is separate from this and still wins over the baked
  language (§5.1). §5.4 has the detail.
- **Campaign.** `utm_campaign` is reported by the existing attribution
  stamps; nothing new.
- **https link.** `app.json` declares an Android intent filter (`VIEW`,
  `autoVerify`, `https://crparentcontent.curiouslearning.net/coach…`).
  `LinkListener` (§7D.3) receives the URL; `+native-intent.tsx` still
  routes the path to the profile screen. Android opens the app directly only
  once `/.well-known/assetlinks.json` on that host names the package
  `org.curiouslearning.parent` and the fingerprint of the key that signed the
  installed build. Until then the link opens the browser and the landing page.
- **One package.** The landing page's "Open Curious Reader" link is an
  `intent://` link that names `org.curiouslearning.parent`, and its store link
  is that package's listing, so neither leads to 1.2.0. The page's wording
  follows the link: with a coach id it speaks of the Reading Coach, without
  one of languages. A link with no `utm_source` is stamped
  `litcoach` / `coach_link` or `curiouslearning` / `language_link`. A bare
  `curiouslearningparent://` link names no package: with both apps installed
  Android asks. Use it for testing only.
- **A link acts once.** Android keeps the link that started the app and hands
  it over again when it has closed the app in the background and the parent
  comes back. `plugins/withLaunchLinkOnce.js` edits the generated
  `MainActivity`: in `onCreate`, when the activity is restored
  (`savedInstanceState` is set) or opened from Recents
  (`FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY`), an old **coach** link is dropped
  before React Native reads it; in `onNewIntent`, an intent that carries a
  link becomes the activity's intent, so `Linking.getInitialURL()` returns
  the link tapped last. When the old link names languages, with or without a
  coach, it becomes
  `curiouslearningparent://coach?manifests=<ids>&cr_reopened=1`: onboarding
  that was cut short still finishes it (§5.4), the coach is not added again,
  and a set-up phone does not offer the languages again. The plugin treats a
  `/coach` link as a coach link only when it carries a coach id (`c`). Any
  other link is left alone. The plugin stops prebuild
  with an error if the generated file no longer has the expected shape.
- **Host files.** `docs/coach-link-site/` holds the landing page
  (`coach.html`, served as `/coach`), the `assetlinks.json` template and
  upload notes. The template lists the EAS signing key of the package (preview
  and sideloadable APKs) and a placeholder for the Play app signing key; the
  public debug key must never be in it. The files sit outside the `static/`
  and `media/` prefixes and are **not uploaded**: that waits for the Play
  fingerprint (issue 59) and the final address (issue 61). Another address
  changes `app.json` and `COACH_LINK_HOST` too.

### 7D.7 Send update

`lib/coachUpdate.ts` is pure:

- `buildUpdateMessage({ snapshot, codeText, coachName, linkBase, words })`
  writes an intro line, one line per child (name or "Child N", days played
  among the last 7 from the 28-day map, primary-language Feed the Monster
  level), a blank line, and then either the update link or, with no link
  address, the CRP1 text itself. The words come from `lib/i18n`.
- `coachUpdateLink(codeText, base)` is `<base>#<CRP1 text>`, unescaped.
  `coachUpdateLinkBase()` reads `EXPO_PUBLIC_COACH_UPDATE_LINK_URL` (https
  only; unset in every profile today, so messages carry the code).
  Either way the text is the whole visit code, all three languages included
  (§7C); only the readable line per child is limited to the primary language.
- `findVisitCode(text)` finds the CRP1 text in a link, a message or a paste:
  the reference reader for the Coaches App.
- `messageTargets(coach, message)` lists what to open, in order:
  `whatsapp://send?phone=<digits>&text=…` when the number starts with `+`
  (WhatsApp needs the international form), then `sms:<number>?body=…`.
  There is no channel preference: WhatsApp is always tried first and the
  text message is the fallback when it does not open.

`LitCoachSection.sendUpdate` builds the visit code with the stored
names choice, decodes it for the summary, and calls `Linking.openURL` on
each target until one opens; if none does it shows an alert. Opening the
other app backgrounds this one, so on return `ScreenLockGuard` shows the
profile screen, as after any absence. Nothing is uploaded and no event is
emitted when an update is drafted; the app cannot tell whether it was sent.

---

## 8. Home / Child screen (R-03)

**Scope: app.**

`app/home.tsx` (UISPEC S3). From context it uses `filteredApps` (the apps of
the active language slot), `selectedLanguage`, `selectedLanguageSlot`,
`primaryLanguage`, `secondaryLanguage`, `tertiaryLanguage`,
`setChildLanguageSlot`, `locallyAvailableAppIds`, `activeChildId`,
`childAvatarId`, `isLoading`, `error`, `isOfflineFallback`, `refresh`,
`markAppCached`, and `enterChildArea` / `exitChildArea`. Focus on this
screen enters the child area and blur leaves it (§7.2).

- **Header:** a back arrow (`router.back()`), the active child's avatar
  (§7A; a book icon on a gradient when the child has none), the title
  "Curious Reader" with the active language name under it. With
  two or three languages chosen, a globe button opens the "Change language"
  popup (UISPEC S3.1); a choice calls `setChildLanguageSlot(activeChildId,
  slot)` (§7A.5). Parent home has no language switch.
- **Offline banner:** when `isOfflineFallback` is true **and** Server-Free
  Mode is not in effect, a banner reads "No internet. Games and books still
  work." with a refresh icon. A build with a baked first language that is
  started with no network shows it, because its manifest came from the
  fallback. In Server-Free Mode the banner is never shown.
- **Body:** a `FlatList` of `AppCard`, 3 columns, in manifest order,
  showing the apps of `filteredApps` whose `user_type` is not `'parent'`.
  Pull-to-refresh calls `refresh()`. Each card shows **only the icon**, read
  from the installed copy (`buildInstalledIconUri`; the app's own icon is
  the placeholder and the fallback, and the card never fetches a remote
  icon). There is no title under the icon; the title is the accessibility
  label. A small `wifi-outline` badge is shown when the app is **not** in
  `locallyAvailableAppIds`, and a "DEV" badge when the manifest entry has
  `development: true`.
- **Tap** → `markAppCached(appId)` → `router.push({ pathname: '/webview',
  params: { url, title, appId, orientation, manifestId, contentSource } })`.
  `orientation`, `manifestId` and `contentSource` come from the manifest
  entry (empty string when absent).
- **States:** while `isLoading`, the header and `LoadingSkeleton`. When
  `error` is set, a full-screen message: "No games or books yet", "Connect
  to the internet." and a "Try again" button (`refresh()`). When the list is
  empty: "No games or books yet" / "Pull down to try again."

## 9. Parent home (S5)

**Scope: app.**

`app/parent-home.tsx` (UISPEC S5). Top to bottom:

1. **Header** — back arrow (`router.push('/')`), the title "Parent", and a
   gear icon → `router.push('/settings')`. No PIN.
2. **For parents** (`parent.resources`) — shown only when there is at least
   one app in the active language whose `user_type` is `'parent'` or
   `'both'`. A grid of those apps, each with its installed icon, a short
   title (`formatLangShortTitle`), a `cloud-download-outline` badge when it
   is not in `locallyAvailableAppIds`, and a "DEV" badge for development
   entries. A tap opens the
   WebView with the same params as the child grid plus `audience: 'parent'`
   (§7A.3).
3. **Child row (R-22)** — up to four small avatars in creation order. While
   fewer than four live children exist the next spot is a plus control that
   opens the add-child avatar screen (`AddChildModal`, §7A, UISPEC S5.1),
   which offers only the avatars no live child holds. The selection is
   local state of this screen and does **not** change the active child. It
   starts on the first child each time the screen is mounted, and falls
   back to the first child if the selected one is removed.
4. **Name line** — the selected child's name, or "Child N" (§7A.4), with a
   pencil that opens a small editor (a text field limited to 20 characters,
   the hint "Stays on this phone. You choose if your coach sees it.",
   Cancel and Save). Save calls `renameChildProfile`.
5. **Child card** — one card for the selected child (UISPEC S5.2):
   - **This week** — the **current calendar week, Monday to Sunday**
     (`weekSecondsFor` in `lib/childProfiles.ts`), not the last seven days,
     from the selected child's own daily map (child home and game time).
     It shows whole minutes this week "of 60 minutes"
     (`WEEKLY_GOAL_MINUTES = 60`), a progress bar capped at full, and seven
     day columns labelled M T W T F S S with the minutes under each. Days
     later in the week than today show "—". A column's height is relative
     to the busiest day, with a floor of 10 minutes for the scale. A day
     with at least 10 minutes gets a star. Today's column is in the
     primary colour.
   - **Details** — a toggle shown when the child has any per-app usage. It
     reveals "Total time" (the sum of the child's per-app seconds) and one
     row per app, longest first, each with its duration.
   - **Reading progress** — for the Primary language and, if set, the
     Secondary: a **Letters** row and a **Books** row.
     Letters is Feed the Monster levels completed ("Level X of Y"), from
     `lib/ftmProgress.ts` for the selected child and the game's `cr_lang`
     (read from the `cr_lang` parameter of that slot's Feed the Monster
     URL), against the total in `lib/ftmLevelCaps.ts` (`english` 150,
     `zulu` 80, any other language 100). The bar is drawn in three stage
     colours with boundaries at levels 25 and 75.
     Books is `bookMinutes(appUsage, bookAppIds)` from
     `lib/bookMinutes.ts`: the child's lifetime `totalSeconds` summed over
     that slot's manifest apps that have a `bookSlug`, as whole minutes,
     shown as "X of 240 minutes". The bar fills by `bookBarFraction`
     against `BOOK_MINUTES_GOAL` (240) and stops at full; the number is not
     capped. Only apps in the currently loaded manifests count, as for book
     seconds in §7C.
6. **My Reading Coach** — `components/LitCoachSection.tsx`, §7D, UISPEC
   S5.3.

## 10. WebView player (R-05)

**Scope: app.**

`app/webview.tsx` (UISPEC S4). Route params: `url`, `title`, `appId`,
`orientation`, `manifestId`, `contentSource`, and `audience` (`'parent'`
for an app opened from Parent home, §7A.3). The native Stack header is hidden for this route
(`headerShown: false` on the Stack screen registration); the WebView
is full-bleed against the safe area. A single floating circular Back
button (40 × 40 dp, `rgba(0, 0, 0, 0.45)` background, white
`arrow-back` icon, positioned at `top: insets.top + 8, left:
insets.left + 12`) overlays the top-left corner and calls
`handleClose` on press. `StatusBar` is set to `light` while the
screen is mounted.

The Back button appears once the orientation step (§10.2) has finished. A
"Loading…" overlay (`webview.loading`) covers the page until it finishes
loading or posts `game_ready`.

Exceptions that render an opaque toolbar (back arrow and a title) instead,
because there is no game canvas in those states:

- **Error view** — shown when a **remote** load fails: an offline icon, the
  heading "Could not open" (`webview.failedTitle`) and a retry button that
  reloads the page. A failed load of a **local** copy does not show this
  view; the player switches to the remote URL instead (§10.1).
- **Web view** (`Platform.OS === 'web'`) — a note and a button that opens
  the game's URL in a new browser tab. Its text is hard-coded English and
  still says "The Replit web preview…"; it is a development-only screen.

`file://` cache loads run in both standalone builds and Expo Go. The
previous `!isExpoGo` guard that forced Expo Go to the remote URL was
removed — Expo Go's WebView handles `file://` reliably enough for
local development, and the previous behavior made cached-content
testing impossible in dev. On iOS a local load passes
`allowingReadAccessToURL` = `documentDirectory + 'cr-offline/'`: the iOS
WebView otherwise grants read access to the loaded `index.html` alone, so
the game's scripts, images and audio fail to load (issue 43). Android
ignores the prop.

Three-layer outside-traffic lockdown:

1. **CSP meta tag** in `index.html` — baked in at extract time by
   `patchGameHtml`. Not toggleable.
2. **CR-NetGuard JS shim** — injected into HTML. Respects
   `@cr_block_outside_traffic_v1`. Only on if the toggle is true.
3. **Native `onShouldStartLoadWithRequest` gate.** The rule, in order:
   - A URL starting `file://`, `blob:` or `data:`, or exactly
     `about:blank`, is always allowed.
   - **Local copy in use and the toggle on:** every other URL is refused,
     main frame or sub-resource, with no allow-list, and a
     `NAV_BLOCKED_OFFLINE` line is written to the App Log.
   - **Otherwise** (the toggle off, or the page was loaded from the
     remote URL): a request that is not for the main frame is allowed; a
     main-frame navigation is allowed only when its host is, or is a
     subdomain of, one of `ALLOWED_DOMAINS`
     (`feedthemonster.curiouscontent.org`, `curiouscontent.org`,
     `curiouslearning.org`, `devcuriousreader.wpcomstaging.com`). This
     allow-list applies whatever the toggle says and writes no log line.

   When the toggle is on, a burst of failed asset loads in the page also
   raises one alert per WebView session, "Missing or broken assets" (hard-coded English,
   developer-facing).

The **Block Outside Traffic** toggle gating layers 2 and 3 is a
**diagnostic tool that defaults to OFF** — the boot loader only treats
it as ON when `@cr_block_outside_traffic_v1` is explicitly stored
`'true'`. A developer turns it ON in Settings → Developer to verify a
game makes no outside requests; layer 1 (the baked-in CSP) is active
regardless.

### 10.1 Source selection

- Whether to use a local copy is decided **once, when the screen mounts**:
  `locallyAvailableAppIds.has(appId)`. That set is built from the sentinel
  scan and the APK index (§3.2, §12), so the player does not check the
  sentinel again. When true, the URI comes from
  `buildLocalUri(appId, url, crUserId, scope)`: a `file://` path in
  `cr-offline/`, or `file:///android_asset/…` for baked content.
- Otherwise the remote `url` is used, with `cr_user_id` added.
- Either way `withChildLaunchParams` adds the child parameters (§10.4).
- A local load is given **15 seconds** (`LOCAL_LOAD_TIMEOUT_MS`) to post
  `game_ready` (an injected script posts it once the page's root element
  has content). If it does not, or if the WebView reports a load error
  first, the player switches to the remote URL, once, and writes a
  diagnostic to the App Log. Server-Free Mode does not stop this: it
  governs manifest and pack requests, not what a WebView page loads.

### 10.2 Orientation

The orientation comes from the **`orientation` route param**, which the
home screens copy from the manifest entry:

| `orientation` param | What the player does on mount |
|---|---|
| `'portrait'` | `ScreenOrientation.lockAsync(PORTRAIT_UP)` |
| `'landscape'` | `ScreenOrientation.lockAsync(LANDSCAPE)` |
| `'auto'` | `ScreenOrientation.unlockAsync()`: the game turns with the phone |
| anything else, or empty | Fallback by title: landscape when the title starts with "Curious Reader", otherwise portrait |

`lib/titles.ts` plays no part; it only formats titles. The WebView is not
rendered until the orientation call has settled plus 350 ms, or after 2
seconds if the call never settles, or at once if it fails. On unmount the
player **locks portrait again** (`lockAsync(PORTRAIT_UP)`); it does not
unlock. The profile screen also re-locks portrait on focus (§7). Nothing
happens on web.

### 10.3 Back behavior

- **The Back button** (floating, and in the two toolbar views) calls
  `handleClose`: for a Feed the Monster game it injects the progress
  scrape (§10.4) and calls `router.back()` 200 ms later; otherwise it calls
  `router.back()` at once. There is no confirmation.
- **Hardware back (Android)** is not intercepted: there is no `BackHandler`
  in the screen, so the navigator pops the route. The progress scrape on
  close does not run on that path, nor when the child goes to the phone's
  home screen; the watch on the game's saves (§10.4) has already recorded
  every completed level by then.
- **Any other way out:** the page exists only while the player screen is in
  focus. Returning from the background closes the player (§4). If another
  screen covers it (a deep link to Settings), the WebView is removed, so the
  game and its sound stop; it loads again when the player is back in focus.
- There is no `save_pending` message and no "unsaved progress" alert;
  games save their own state.

### 10.4 Child identity passed to games (R-22)

- Every game URL (remote, local `file://` and bundled) carries
  `cr_child_id=<active child id>` next to the unchanged `cr_user_id`
  (device id), added by `lib/childLaunch.ts withChildLaunchParams` on the
  WebView's final URL; the child is captured once when the WebView mounts. The container, not the game, stays authoritative: ingest
  stamps `child_id` from the active child on every payload.
- **Games own per-child save data.** The container does not touch a
  game's storage. The game developer spec
  (`docs/standalone-game-spec.md`, `docs/standalone-game-spec-data.md`)
  requires every game to keep all saved state separately per
  `cr_child_id`. A game launched without `cr_child_id` behaves as before.
- **Legacy save data.** Save data written before this rule names no child
  and belongs to the device's first child. The container adds
  `cr_legacy_owner=1` to the launch URL only for the first (oldest,
  including removed) child profile; a game adopts un-namespaced legacy
  data only when it sees that flag, and only once.
- Until an engine ships a build that follows the rule, children on that
  device share that engine's in-game progress; usage, sessions and
  container-measured stats are per child regardless. All released builds
  bake their content into the APK (§12), so the updated engines arrive
  with the app update that adds child profiles.
- The FTM progress scrape reads the active child's namespaced key (falling
  back to the legacy key for the first child) and saves to the active child's
  `@ftm_progress_<childId>_<lang>`.
- **When it runs:** after the page loads, on `handleClose` (§10.3), and every
  time the game saves its levels. For the last, `buildFtmProgressScript`
  wraps `Storage.prototype.setItem` in the page once and posts the progress
  when the key written is that child's `gamePlayedInfo` key (or the legacy
  key, first child only). When a save adds a completed level, the screen
  calls `markSummaryDue()` (§15.5).

## 11. Settings (S6)

**Scope: app.**

`app/settings.tsx` (UISPEC S6). Reached from the gear icon on Parent home,
with **no PIN**. A toolbar with a back arrow and the title "Settings", then
these sections in this order. There is no About section, no app-version
line and no device-id line on this screen; the device id is shown only
under the visit code on Parent home (§7C, UISPEC S5.3).

### 11.1 Language (UISPEC S6.1)

Shown unless Server-Free Mode is in effect **and** the build has no
pre-loaded choice **and** the Primary selection is not a pre-loaded one.

- **Languages** row (`settings.languages`, test ID `language-select`)
  listing the chosen slots' names in order, joined with commas. Tapping
  seeds a draft with `choicesFromSlots` and opens the shared language
  screen (`LanguageSelect`, §5.4) in tick-list mode as a full-screen sheet
  (`components/LanguagePicker.tsx`) titled "Languages" with the subtitle
  "Choose up to 3." (`lang.chooseUpTo`) and a **Save** footer
  (`common.save`, test ID `language-save`, disabled with no tick). The
  back arrow drops the draft.
- **Save** runs `planLanguageSave(currentSlots, draft)`
  (`lib/languageChoices.ts`): languages that stay keep their relative
  order and move up to fill gaps, new ones follow in tick order, and the
  result is a list of `{kind, selection|null}` changes, first slot first,
  plus the `added` and `removed` selections.
  - no changes → the sheet closes;
  - an added selection that is not pre-loaded while `isOfflineFallback` is
    true or Server-Free Mode is in effect → the alert "No internet" /
    "Connect to the internet and try again."; the sheet stays open;
  - something removed → the alert "Remove languages?" / "Their games and
    books will be removed from this phone." (`lang.removeTitle`,
    `lang.removeBody`; Cancel / destructive Remove);
  - otherwise (only added or reordered) no question.
  Each change that installs a language sets `languageInstallStep` (numbered
  among the changes that install), so the global `OfflineSetup` in
  `app/_layout.tsx` reads "Language 1 of 2: Tamil"; it is cleared when the
  save ends. The sheet passes `pinnedFirst` (the labels of the filled
  slots when it opens), so `LanguageSelect` lists them first under
  "Your languages" (`lang.yours`) and leaves them out of the shortlist and
  the full list.
  Then `runLanguageSave` calls `replaceManifestSlot` for each change in
  order: each is downloaded and verified first, then committed, then
  content owned only by the previous selection is released (§14.2). On
  failure that slot keeps its old selection; "Try again" recomputes the
  plan from the current slots, so finished changes are not repeated.
- The row is disabled while a change is running. The global `OfflineSetup`
  modal shows the progress, with a Stop button that cancels the change.

### 11.2 Children (UISPEC S6.2, R-22)

Not PIN-gated. One row per live child: avatar, name or "Child N" (§7A.4)
and a **Remove** button. Remove is disabled when one child remains.
Otherwise it asks "Remove this child?" / "Are you sure?" (Cancel / Remove,
UISPEC S8.4) and calls `removeChildProfile(id)` (§7A.1). Under the rows:
"Add a child from the Parent screen." Removed children are listed below
under "Removed", read-only, each with its removal date ("Removed <date>")
and total play time ("Played <time>").

### 11.3 Games and books (UISPEC S6.3)

A summary card: "<a> of <t> ready" and "<size> used", with a
**Details** / **Hide** toggle. The data comes from
`buildCacheInventoryGroups` (`lib/cacheInventory.ts`) over the Primary and
Secondary selections and the content baked into the APK, plus a disk-size
scan. Details lists the apps group by group; each row has a short title
(`contentTitle` in `lib/titles.ts`), a state ("Downloaded", "On this
phone" for baked content, or "Not downloaded") and a size. The shared
engine files are counted once in the total. There is no button on this
screen that downloads or deletes content.

### 11.4 My Reading Coach (UISPEC S6.4, R-26)

Shown only when the phone has a coach.

- The switch **"Share children's names with my coach"** with the line
  "Your coach sees children's names." It reads and writes
  `@cr_coach_share_names_v1` (§7C). On by default.
- The button **"Remove my Reading Coach"**. It asks "Remove <name>?" /
  "<name> will no longer be your coach. To add a different coach, scan
  their code." (Cancel / Remove) and calls `removeLitCoach()` (§7D.3).

Adding a coach, the visit code and Send update are on Parent home (§9).

### 11.5 Developer (UISPEC S6.5, PIN-gated)

The last section. Its header shows a padlock; tapping it opens a numeric
keypad modal, and entering **`314159`** unlocks the section until the
screen is left or the header is tapped again (the unlocked state is not
stored). Everything in it is English and outside the string table. In
order:

1. **Server-Free** switch — "Use only bundled and saved content. No update
   checks or downloads." Writes `@cr_server_free_mode_v1`; **off unless
   switched on**, and a phone where it was set keeps the stored value.
   Turning it either way re-resolves the manifests (§14.4).
   It has an effect only on an installed Android build.
2. **Content Bucket** switch — "Choose published PUBLIC content or
   unpublished CMS content." and the active source. Writes
   `@cr_use_cms_bucket_v1`; off (PUBLIC) by default.
3. **Alternate Manifests** switch — "Reveal special-purpose manifests in
   both language pickers." Writes `@cr_alt_manifests_v1`; off by default.
   Turning it off moves any slot that holds an alternate manifest back to
   its language manifest.

   Development entries that a manifest includes are always shown, with a
   "DEV" badge. There is no separate switch for them; a stored
   `@cr_show_dev_content_v1` from an old version is ignored.
4. **Debug**
   - **Simulate Content HTTP 429** — one-shot: the next content file
     request is answered as rate-limited with Retry-After 3 s
     (`@cr_simulate_content_429_v1`).
   - **Data Sync Debug** — writes `@cr_data_sync_debug_v1`; turns on
     verbose `[CR-Data]` logging of every `cr_event` ingest and container
     flush (`setDataSyncDebugMode`). Off by default.
   - **Block Outside Traffic** — writes `@cr_block_outside_traffic_v1`;
     gates lockdown layers 2 and 3 (§10). **Off by default**; the
     description printed under the switch ends "Default OFF. Turn ON only
     for testing."
5. **Replacement Recovery (QA)** — tools for testing §14.2:
   - **Simulate Storage Full** — one-shot: the next language replacement
     fails as if storage were full, right after its backup and journal are
     written (`@cr_simulate_disk_full_v1`).
   - **Checkpoints** — for each named point in a replacement, **Abort**
     (throw there) or **Pause** (hang there so the app can be force-stopped)
     for the next replacement, the currently armed checkpoint, and
     **Disarm checkpoint** (`@cr_replacement_checkpoint_v1`).
   - The raw values of `@cr_slot_replacement_journal_v1` and
     `@cr_manifest_slots_v3`, refreshed every 2 seconds.
6. **Install Attribution** — read-only card (§15A.4): install source
   (`getInstallSource()` from `InstalledApp`), raw installer package name,
   referrer status (and network when classified), the campaign label
   (`describeCampaign`), and the raw referrer string (selectable) when one
   was captured.
7. **Crash Reporting** — whether Crashlytics is available, **Send test
   non-fatal error**, and **Force test crash (kills app)** behind a
   confirmation (§15.10).
8. **WebView** — **Clear WebView cache**: clears the system WebView's HTTP
   cache, so a remotely loaded game cannot appear to work offline from
   that cache. Mobile only.
9. **Ad Conversion Milestones** — read-only (§15A): one row per milestone
   showing "Fired <date>" or "Not fired", and **Reset fired milestones
   (QA)** behind a confirmation, which calls `resetMilestonesForDebug()`
   (events already sent to Google or Meta are not recalled).
10. **Data Pipeline** — read-only (§15): reporting available or the reason
    it is not, pending writes (best effort), session outbox depth, dropped
    events (§15.4a), and the most recent ingested payloads (time, status,
    collection, sub-app, payload id prefix).
11. **App Log** — collapsible viewer of `@cr_app_log_v1` with **Share /
    Copy** (the system share sheet through the React Native `Share` API;
    there is no separate clipboard button), **Refresh** and **Clear**.

## 12. APK-preloaded content (G3)

**Scope: app.** §12.1 is a build-time script in this repo; what it requests
from the content server is listed in §14.4.

Phone-to-phone sharing (the ShareWizard pack/send/app flow and the
onboarding bundle import, formerly §§12-13) is **removed**. Its
replacement for no/low-connectivity distribution is content **baked into
the Android APK at build time**, so a freshly installed app can onboard
and play fully offline. Three pieces:

### 12.1 Baker — `scripts/bake-bundled-content.ts`

Build-time script, run by the prebuild plugin (§12.2). It strictly
parses the three role fields in the build's preload config, which is the
file named in `CR_PRELOAD_CONFIG`, else `defaultLanguages.config.json`
(`primaryPreloadedManifest`, `secondaryPreloadedManifest`,
`additionalPreloadedManifests`), resolves each configured selector
uniquely by id/name/displayName against the exact PUBLIC or CMS static
listing, fetches that manifest document, and downloads its static pack
files and icons from the **same source**. It uses only the static paths
(§14.4) and has no `/api` fallback. The source base URLs come from the
environment: CMS from `BAKE_CMS_BASE_URL`, else `BAKE_BASE_URL`, else
`EXPO_PUBLIC_CMS_BUCKET_BASE_URL`, else `http://localhost:5000`; PUBLIC from `BAKE_PUBLIC_BASE_URL`, else
`EXPO_PUBLIC_PUBLIC_BUCKET_BASE_URL`, else the CMS base. PUBLIC/CMS roles may be mixed only where
their engines' Android asset paths are distinct; conflicting use of one
engine is rejected before the existing output is touched.

Before downloading any pack it validates every entry of each manifest
document and stops on the first problem. Every entry must have `appId`,
`title`, `language`, `appUrl`, `appIconUrl`, `languageInEnglishName`,
`orientation`, and an `iconArtifact` with `identity`, `url`, `size` and
`md5`; every cacheable entry must also have `engine`, `langCode` and a
non-empty `zips[]` in which each item has `name` and `packId`. A pack
manifest's `itemId` must equal the requested pack id, each downloaded
file must have the manifest's exact size, a core pack (the zip named
`core`) must have `indexRel`, and each icon must match its `size` and
`md5`. `iconArtifact.identity` must be `<id>:<md5>`.

Every cacheable app is materialized under
`bundled-content/engines/<engine>/…` (generated, git-ignored), with the same
relative file layout as an engine directory on the device (§6.5). The
engine's `index.html` gets the same
HTML patch (`patchGameHtml`, shared via `lib/htmlPatch.ts`) the device
applies after download, so the WebView can load it verbatim. Each app's
icon is written to
`bundled-content/icons/<source>/<manifestId>/<id>-<md5>.png`, where `<id>`
is the part of `iconArtifact.identity` before the colon. The baker
writes to a staging directory (`.bundled-content-staging/`) and replaces
the existing tree and index together only after the whole bake succeeds
(`lib/bakerCommit.ts`); a failure at that last step restores the previous
pair.

The Metro-importable `assets/bundled-content/index.json` has
`{ generatedAt, baseUrl, languages, manifests, engines, apps }`.
`manifests[]` records `{id,name,displayName?,langCode?,type,source,roles?}`.
Each app records `appId`, `engine`, `langCode`, `bookSlug`, `language`,
`title`, `appUrl`, `appIconUrl`, `languageInEnglishName`, `user_type`,
`orientation`, `cacheable`, `development`, `iconPath` (the icon's path
under `cr-bundled/`), `iconArtifact` (the manifest's descriptor plus
`bundledPath`), `packIds`, the manifest's **ordered**
`zips:[{name,packId}]`, and `manifestId` + `source` bucket provenance.
`engines` maps each engine to `{ corePackId }`. `baseUrl` is the single
base URL used, or `""` when PUBLIC and CMS were mixed.

With every role empty the baker requests nothing and writes an empty content
tree and the empty index (`emptyBundledIndex`: empty `generatedAt` and
`baseUrl`, no languages, manifests, engines or apps). That empty index is the
one committed to git; a bake with languages changes the file on disk, and
that change is not committed.

### 12.2 Prebuild plugin — `plugins/withBundledContent.js`

Expo config plugin (`withDangerousMod`, Android only). At every prebuild,
on a developer's computer and on the EAS builder, it runs the baker (§12.1)
for the build's preload config and removes
`android/app/src/main/assets/cr-bundled/`. When the resulting index has apps
it then copies the whole `bundled-content/` directory there; otherwise the
APK has no `cr-bundled/` folder. A failed bake stops the build. Because the
bake runs each time, the APK, the index and the config always agree, and a
Play build made after a sideloadable one in the same folder does not carry
that build's languages. A build that reuses an existing `android/` folder
(`run:android`) does not prebuild, so the preload config of that folder's
last prebuild stays in force. The copy gives
`cr-bundled/engines/<engine>/…` and
`cr-bundled/icons/<source>/<manifestId>/…`. iOS is out
of scope for preloaded content.

### 12.3 Runtime resolver — `lib/bundledContent.ts`

- Everything is gated on `isBundledPlatform()` — Android AND not Expo Go
  (Expo Go's APK does not carry our assets; iOS/web are out of scope).
- `getBundledManifests()` and `getBundledManifestsForSource(source)` read
  baked role/source metadata. (The fresh-install role lookup is in
  `AppContext`, §14.1.)
  `getBundledWebAppsForManifest(manifestId, source)` reconstructs the
  exact offline `WebApp[]` for a selected preloaded manifest without a
  listing or manifest network request.
- `findBundledApp` / `findBundledForApp` look up an
  `(engine, langCode, bookSlug)` layout. Current provenance-bearing
  indexes require the requested `manifestId` and `source` to match; the
  layout-only fallback is retained only for old indexes that contain no
  provenance.
- `isBundledCurrentForApp(app)` — decides whether the baked copy can
  stand in for a download. In order: false when no baked entry matches;
  false when the manifest entry has an icon descriptor and the baked icon
  is absent or its signature (identity, size, checksums) differs; true in
  Server-Free Mode without comparing packs (the baked copy is
  authoritative there); true when the manifest entry lists no packIds
  (the bundled games-index fallback cannot be version-compared);
  otherwise true only when every `packId` the manifest wants was baked
  in.
- `bundledIconUri(app)` — the
  `file:///android_asset/cr-bundled/<iconPath>` URI of a baked icon, or
  null for an index baked before icons were included.
- `buildBundledUri(engine, appUrl, crUserId)` — builds the
  `file:///android_asset/cr-bundled/engines/<engine>/index.html` URI,
  preserving the original `appUrl` query params (`cr_lang`, `cr_book`,
  `cr_user_id`) exactly like `buildLocalUri`.
- `pruneStaleBundledFallbackApps` removes obsolete games-index entries
  for baked languages so fallback-only ghosts cannot block onboarding.

**Readiness rule:** an app is playable offline when its content is
either downloaded into `cr-offline/` OR baked into the APK.
`AppContext` counts `isBundledCurrentForApp` apps
into `locallyAvailableAppIds` at scan time and excludes them from the
mid-session backfill (§6.5.1). The WebView loads bundled content
zero-copy via `file:///android_asset/…` — nothing is ever copied out of
the APK. An APK-preloaded selection and a remote selection with the same
manifest id remain distinct identities: matching includes manifest id,
type, source, and delivery. Only `delivery:'remote'` selections whose
source equals the active bucket participate in automatic manifest refresh;
preloaded selections are immutable APK snapshots and never auto-refresh.

## 14. Manifest delivery and persisted selection

**Scope: app.** §14.4 is the complete statement of what the app requests
from a content server and what it reads from the answers.

The client is **static-first**. It requests the global manifest, the
manifest listing, each selected manifest document, and pack manifests and
files as static objects under `static/` on the selected bucket (paths and
fallbacks: §14.4). PUBLIC is the normal bucket; CMS is a persisted,
PIN-gated staff QA choice (`@cr_use_cms_bucket_v1`, default PUBLIC). For
the three manifest requests, only CMS may fall back to the dynamic
`/api/manifest` and `/api/manifests*` routes; PUBLIC has no API fallback
for them. Pack requests have a legacy fallback for both sources (§14.4
rows 4–5). All caches are bucket-qualified, preventing PUBLIC/CMS reuse.

**Start-up sequence.** On every start `AppContext.loadData` reads the
developer flags, then requests the **global manifest** and the **manifest
listing** for the active bucket, then resolves the Primary and Secondary
selections (§14.1), which requests each selected remote manifest document.
The global manifest supplies the list of language names and is the
fallback app list for a language whose own manifest document cannot be
found; it is never merged into a manifest document that was found. APK-baked
manifests for the active source are added to the listing when the live
listing does not contain them (`mergeBundledManifestListing`), so a
preloaded language is listed even with no network.

**No timeouts on manifest requests.** Each manifest or listing URL is
requested once per attempt with `fetch` and no timeout. A non-2xx answer, a
network error or invalid JSON moves on to the fallback URL when there is
one, then to the cache. The only automatic repeat is the listing retry
below; single manifest documents are requested again only by the refresh
of §14.2.

**Listing retry (issue 4).** The app has no operating-system "network came
back" signal. It notices the network has returned the way onboarding does,
by asking the content server again. `lib/listingRetry.ts` holds the rule and
`AppContext` runs it. A retry is **needed** when the last listing request
for the active bucket failed (`manifestListing.status === 'error'` and its
`source` is the active bucket) or the global manifest is a cache/bundled
fallback (`isOfflineFallback`). `manifestListingRetryDecision` returns:

- `idle` when no retry is needed, or Server-Free Mode is on (zero network
  requests). The back-off is reset.
- `wait` when a retry is needed but the app is in the background, start-up
  `loadData` is running, a slot replacement (§14.2) is running, or a listing
  request is already loading. Nothing is sent and the back-off is kept.
- `retry` otherwise.

While the decision is `retry`, a timer retries after 15 s, 30 s, 60 s,
120 s, then every 300 s (`LISTING_RETRY_DELAYS_MS`). Returning to the
foreground retries at once and restarts the schedule. Only one retry runs
at a time. A retry calls the same refresh as the picker's Retry button
(`refreshManifestForToggles`: global manifest, listing, then the Primary
and Secondary re-resolution) with `keepRows`, so the rows already on screen
stay until the new listing arrives. Success updates `availableManifests`,
`manifestListing` (`ready`), `isOfflineFallback` and `lastSyncedAt`, so the
onboarding and Settings language lists fill in without a restart, the
child-home offline banner (§8) clears, and onboarding leaves its offline
pause (§5) by itself. A failure
leaves the listing in `error` and the schedule continues.

**Caches (AsyncStorage), one set per bucket (`public` / `cms`):**

| What | Key | On request failure |
|------|-----|--------------------|
| Global manifest | `@curious_reader_manifest:<bucket>` (+ `@curious_reader_manifest_version:<bucket>`, `@curious_reader_manifest_timestamp:<bucket>`) | cached copy, else the bundled `assets/standalone-games/games-index.json` |
| Listing | `@cr_manifest_list_v1:<bucket>` | cached copy with an `error` the UI shows as a retry state, else an empty list |
| One manifest document | `@cr_static_manifest_v1:<bucket>:<id>` (+ `@cr_static_manifest_ts_v1:<bucket>:<id>`) | cached copy, else unavailable |

The bundled `games-index.json` is the final legacy language fallback. Its
entries have no pack ids and cannot drive a download. Cache/bundled
fallback sets `isFromCache`; there is no `started_in_offline_mode`
analytics event (§15).

**Server-Free Mode.** A developer flag (`@cr_server_free_mode_v1`,
`lib/serverFreeMode.ts`) that **defaults to OFF**: the module flag starts
`false`, `loadServerFreeMode()` returns true only when the stored value is
`'true'`, and the `AppContext` state starts `false`. A phone on which the
switch was never set, including one updated from an earlier version, is
therefore off and reads the content server when it is online: manifests
and the listing are refreshed, updates are checked and content is
downloaded. A phone on which staff set the switch keeps its stored value.
A build with a first language baked into the APK still starts and plays
with no network while the flag is off, because the baked content is the
fallback (§5.3). While the flag is on, the app makes
zero requests to the content server: manifests and the listing come from
the caches above or the APK, pack and icon downloads are skipped, and
refresh is a no-op. It takes effect only where baked content can be
served (Android, not Expo Go); on iOS, web and Expo Go the stored flag is
ignored and networking is normal.
Turning it off or on reloads the global manifest and listing and lets the
backfill (§6.5.1) run again.

### 14.1 Manifest slots and shared picker

The CMS stores curated `language` and optional `other` manifest documents.
The client treats a manifest document—not a display-name language filter—
as the selection and acquisition unit. A selected manifest's app list is
used exactly as published; every app in it is stamped with the
selection's `manifestId` and `contentSource` (`stampSlotApps`), which
scope its files on disk (§6.5).

`ManifestSlotSelection` is
`{ manifestId, type:'language'|'other', displayName, langCode, language,
delivery:'preloaded'|'remote', source:'PUBLIC'|'CMS' }`. There are three
slots (`ManifestSlotKind`: `primary`, `secondary`, `tertiary`; issue 52),
chosen together on screen as "Languages" (up to three, in tick order).
They are persisted together in one crash-consistent snapshot:
`{ version:5, primary, secondary|null, tertiary|null, childSlot }`, where
`childSlot` is any of the three kinds and falls back to `primary` when its
slot is empty. Parsing rejects malformed JSON and unknown versions; v4
snapshots are upgraded to v5 with `tertiary: null`, and v3 snapshots
through a delivery/source resolver. A `childSlot` of `'tertiary'` is
accepted only in v5. The same manifest never sits in two slots: hydration
drops a Tertiary that equals the Primary or the Secondary. `migrateSlotSelection` refreshes manifest
identity, display, type, and language metadata from the current listing
while preserving valid saved delivery/source; if the document disappeared,
it tries the remembered language/display name and finally translates a
legacy plain-language string into a language-manifest selection.

A selection's `source` is part of its identity. When the developer
switches the active bucket, a remote selection saved for the other bucket
is kept as it is — it is not checked against, or relabelled to, the new
bucket's listing. Moving a slot to the other bucket takes an explicit
choice in the picker, which runs the replacement transaction (§14.2).

Hydration precedence is: **fresh-install configured APK preload role →
persisted v5 (or upgraded v4) snapshot → legacy per-slot manifest keys → legacy language
strings**. The fresh-install choice is the baked manifest whose `roles`
include `PRIMARY` (or `SECONDARY`), with the source recorded for it at
bake time; the lookup (`bundledChoiceForRole` in `AppContext`) is not
filtered by the active bucket and does no runtime display-name
resolution. Choosing it sets `@cr_primary_selection_committed_v1`.

**A pre-loaded language that is no longer in the APK.** An app update can
take a language out of the APK (a build that carries its own languages, then
the Play build). At start-up `releaseMissingPreloads` (`lib/manifestSlots.ts`)
turns each saved `delivery:'preloaded'` selection the APK has no apps for
into a `delivery:'remote'` one with the same manifest and source, so the
backfill (§6.5.1) downloads it. On such a start the stored snapshot is not
rewritten and the check that re-opens onboarding when the Primary has no
content on the phone is skipped: the family stays set up, also when the
download is interrupted or the phone is offline.

Settings and onboarding share `ManifestPickerModel`:
`{ preloaded, suggestedLanguages, remainingLanguages, alternatives }`.
Each `PreloadedManifestChoice` carries `{ selection, source, roles[] }`.
Exact preloaded membership requires `delivery:'preloaded'` plus matching
manifest id, type, and source. In Server-Free Mode all remote language and
alternate sections are suppressed. Remaining languages appear only when
there are no suggestions or "See all languages" was tapped; alternatives
appear only when the developer **Alternate Manifests** toggle
(`@cr_alt_manifests_v1`) is on. The shared `LanguageSelect` screen (§5.4)
renders three sections: **"On this phone"** (`lang.onPhone`, the preloaded
choices), **"More languages"** (`lang.more`, the remote languages, with
the shortlist rules of §6A.3) and **"Alternative manifests"** (a fixed
English header), plus listing loading/error/retry state for the
alternates. Onboarding additionally requires a ready same-source listing
before showing a remote alternate and re-checks that readiness at commit
time.

Settings shows one Languages row and sheet for all three slots (§11.1);
`planLanguageSave` turns the ticked list into slot changes, so a removed
language's later slots move up. The active slot follows the active
child's language (§7A.5). Every slot's apps
count as selected content for refresh, backfill and cleanup (a file shared
by two slots is kept). Usage reporting fields are unchanged and do not
name the Tertiary language. Only a Save that removes a language asks
first ("Remove languages?"); adding or reordering starts at once. A remote
choice made while the manifest came from cache shows a "no internet"
alert instead of starting.

### 14.2 Atomic replacement, identity, and refresh

`replaceManifestSlot` uses `runAtomicSlotReplacement`:
**acquire → verify → commit → cleanup**. Only one replacement runs at a
time.

- **Acquire.** The live install directories the new apps will write into
  are copied to `cr-offline/replacement-backup/<generation>-<kind>/`
  (`lib/contentReplacementBackup.ts`). When a backup was made, a
  version-1 journal is written to `@cr_slot_replacement_journal_v1`:
  `{ version:1, state:'acquiring', kind, nextSelection, backup:{ rootPath, entries[] } }`.
  Then the new selection's packs are downloaded (§6.5).
- **Verify.** Every cacheable app of the new selection must be current on
  disk or in the APK.
- **Commit.** The journal is rewritten with `state:'ready'`, then the new
  v4 snapshot is written, and only then does the app switch to the new
  selection.
- **Cleanup.** Content owned solely by the old selection is deleted
  (`releaseReplacedManifestApps` → `deleteCachedApp`); files shared with
  the other selected slot are kept. The backup and journal are removed. A
  cleanup failure is logged and does not undo the committed change.

Any acquisition, verification, or commit failure — or a cancel from the
progress screen (§6.5 Cancellation) — restores the backup and leaves the
old selection in place. On the next start, a journal left by an
interrupted run is resolved: the backup is restored unless the journal
says `ready` **and** the saved snapshot already holds the new selection,
in which case the backup is discarded.

An APK-preloaded copy and a live copy with the same manifest id are
different identities: selection matching includes `manifestId`, `type`,
`source`, and `delivery`. Automatic refresh happens when the app returns
to the foreground and when the active language changes, and is limited
to `delivery:'remote'` selections whose source matches the active bucket.
Preloaded selections are immutable APK snapshots and never auto-refresh.
Server-Free Mode makes refresh a zero-network no-op.

A refresh re-requests the selected manifest document. If the document came
fresh from the network and differs from the cached one, the slot's app
list is replaced by it, the changed content is downloaded silently, and —
once every cacheable app of the new list is ready — content that only the
old list owned is deleted. Nothing is ever deleted on the strength of a
cached or failed response. There is no general sweep of orphaned files.

### 14.3 "Download incomplete" surfacing (Server-Free Mode)

A **user-initiated** download (`runDownloadForLanguage(lang, /*withProgress*/ true)`
— the onboarding language choice, a Settings language change) throws loudly when
Server-Free Mode skipped one or more apps: the download loop counts
`skippedForServerFree` and, if any were skipped on a `withProgress`
pass, raises `"Server-Free Mode is on — N app(s) for <lang> were not
downloaded. Turn off Server-Free Mode in Developer settings and try
again."`. Without this the progress modal would "succeed" while nothing
landed on disk. In Settings the language change is rolled back (§14.2)
and the message is shown in the error state of the `OfflineSetup` screen
(`replacementError` in `app/settings.tsx`), under the translated title
`download.failedTitle`; there is no separate "Download incomplete" alert.
The silent mid-session backfill (§6.5.1, `withProgress = false`) never
surfaces this.

### 14.4 What the app requests from the content server

This subsection is the contract between the app and whatever serves its
content. **A replacement content server must reproduce everything in this
subsection for the app to work unchanged.** How a server
produces these objects is not part of the contract. All requests
are plain unauthenticated HTTP `GET`s with no custom headers; the answers
are read as JSON (manifests) or saved as raw bytes (pack files, icons).

#### Base URLs

Set at build time (`lib/query-client.ts`). A value without a trailing
slash gets one.

| Base | Resolved from, in order | Value in every `eas.json` profile (`preview`, `preview-debuggable`, `production`) |
|------|-------------------------|-----------------|
| **PUBLIC bucket** (default source) | `EXPO_PUBLIC_PUBLIC_BUCKET_BASE_URL` → `EXPO_PUBLIC_CONTENT_BASE_URL` (legacy) → the API origin | `https://crparentcontent.curiouslearning.net/` |
| **CMS bucket** (developer switch) | `EXPO_PUBLIC_CMS_BUCKET_BASE_URL` → the API origin | `https://cms.curiouslearning.net/` |
| **API origin** | `EXPO_PUBLIC_DOMAIN`; a bare host gets `https://`; the app throws if it is unset | `cms.curiouslearning.net` |

`EXPO_PUBLIC_CONTENT_BASE_URL` is not set in any profile. If neither
PUBLIC variable is set, "PUBLIC" resolves to the API origin, i.e. the CMS
bucket's `/static/` mirror. A bucket base may include a path prefix;
static paths are resolved relative to it.

A selection's `source` (§14.1) decides which base its requests use; the
developer switch decides the source of new remote selections and of the
global manifest and listing.

#### Requests

| # | Purpose | URL | Fallback |
|---|---------|-----|----------|
| 1 | Global manifest | `<bucket base>static/manifest.json` | CMS source only: `<API origin>/api/manifest` (no query string) |
| 2 | Manifest listing | `<bucket base>static/manifests/index.json` | CMS source only: `<API origin>/api/manifests` |
| 3 | One manifest document | `<bucket base>static/manifests/<id>.json` | CMS source only: `<API origin>/api/manifests/<id>` |
| 4 | Pack manifest | `<bucket base>static/packs/<packId>/manifest.json` | `/api/content/pack/<packId>/manifest` at the root of the bucket base's host, tried **only when the bucket base's origin equals the API origin** (no bucket URL configured); otherwise none |
| 5 | Pack file | `<bucket base>static/packs/<packId>/files/<path>` | `/api/content/pack/<packId>/file/<path>` at the root of the bucket base's host — used only when row 4's fallback served the manifest |
| 6 | Icon | `iconArtifact.url`, resolved by `resolveContentUrl`: if it contains a `static/` path segment, everything from `static/` onward is appended to the bucket base (today `static/icons/<itemId>.png`); a root-relative URL is resolved against the bucket base's host; any other absolute URL is requested as given, except that its protocol and port are replaced by the bucket base's when the hostnames are equal, and its whole origin is replaced by the bucket base's when `EXPO_PUBLIC_CONTENT_BASE_URL` is set | none |

`<id>`, `<packId>` and each `/`-separated segment of `<path>` are
percent-encoded with `encodeURIComponent`. When a request happens, how
often it is retried, and the 429 handling are in §6.5 (rows 4–6) and the
start of §14 (rows 1–3).

Note on rows 4–5: the `/api/content/pack/...` routes exist only on the CMS
server, and the app never redirects a bucket request to the API origin. So
the fallback is attempted only when the bucket base *is* the API origin
(`legacyPackRouteAvailable` in `lib/packDownload.ts`). On a bucket or CDN
host a missing static pack manifest fails after its own retries with the
error text in §6.5. A replacement server needs only the static paths.

#### Global manifest and manifest document (rows 1 and 3)

A JSON object. (A bare array of entries is also accepted and read as
version `"0"`.)

| Field | Required | Notes |
|-------|----------|-------|
| `version` | no | String, `'YYYY.MM.DD'` today. `"0"` when absent. Displayed only. |
| `web_apps` | yes | Array of entries (next table). Absent or not an array is read as empty. |
| `manifestId` | row 3 only, recommended | If present it **must equal the requested id**, or the document is rejected. |
| `name`, `type` | row 3 only, no | `type` `'other'` or anything else (read as `'language'`). |

The manifest document for a selection defines exactly which apps that
selection has. The global manifest is the union used for the language
list and as fallback (§14).

#### `web_apps[]` entry

| Field | Required | Allowed values / use |
|-------|----------|----------------------|
| `appId` | yes | Integer. Tile identity within one manifest; part of on-disk paths. |
| `title` | yes | Tile title. Current form `"<Engine> — <Language>"` or `"<Engine> — <book-slug> — <Language>"`; Settings derives a short name from the parts between the dashes (`lib/titles.ts`). |
| `language` | yes | The language's tagId (e.g. `English - US`). The app groups, filters and matches by this exact string. |
| `languageInEnglishName` | required by the baker | English label; label fallback in the app. |
| `appUrl` | yes | Absolute URL of the online game. Its query string is copied onto the local file URL, so it must carry the parameters the engine needs (`cr_lang`, and `cr_book` for book engines). The app adds `cr_user_id`, `cr_child_id` and, for the first child, `cr_legacy_owner=1`. Used as the live URL when the app is not available locally. |
| `appIconUrl` | required by the baker | Not loaded by the UI. Used as the icon URL only when the descriptor has no `url`. |
| `iconArtifact` | yes for any app that is to be downloaded | Icon descriptor, below. |
| `engine` | yes for engine-shared storage and for APK preload | e.g. `ftm`, `crwp`. All apps with the same `engine` in one manifest share one directory and one `index.html`. |
| `langCode` | yes, with `engine` | e.g. `english`. Names the completion marker. For size accounting and removal the app expects a language's own files under `lang/<langCode>/` inside the engine directory. |
| `bookSlug` | no | String for book engines, else `null`/absent. |
| `user_type` | no | `'child'` \| `'parent'` \| `'both'`. Absent is read as `'child'` by the baker. |
| `orientation` | required by the baker | `'portrait'` \| `'landscape'` \| `'auto'`. Absent or other: landscape when `title` starts with `Curious Reader`, else portrait. |
| `cacheable` | no | Boolean; absent means `true`. `false` = online-only, never downloaded or baked. |
| `development` | no | `true` shows a DEV badge on the tile. |
| `zips` | yes for a cacheable app | Ordered array of `{ name, packId }` (below). |

Fields the app ignores if present: `languageDisplayName`,
`languageDisplayNameNative`, `zips[].url`, `zips[].size`, `iconUrl`.
Transitional icon fields the app accepts in place of `iconArtifact`: an
`icon` object of the same shape, or the flat fields `appIconSize`,
`appIconMd5`, `appIconSha256`, `appIconIdentity` together with
`appIconUrl`.

`zips[]`:

| Field | Required | Notes |
|-------|----------|-------|
| `packId` | yes | String id of a published pack (rows 4–5). An entry without it is ignored; an app with none cannot be downloaded. |
| `name` | yes | `'core'`, `'book-<slug>'`, `'lang-<langCode>'`. Used in progress and error text; the baker identifies the engine core by `name === 'core'`. |

Order matters: packs are installed in array order into the same
directory, and **`zips[0]` is treated as the engine core** — its files
are fetched once per (source, manifest, engine) and skipped for later
apps that list the same `packId` first. The set of an app's `packId`s is
its version: any change to it (or to the icon descriptor) makes the
installed copy stale and triggers a re-download.

#### Icon descriptor (`iconArtifact`)

| Field | Required | Notes |
|-------|----------|-------|
| `url` | yes | See row 6. |
| `size` | yes | Exact byte count, > 0. |
| `md5` | yes in practice | Lower- or upper-case hex. The app verifies it. A descriptor with only `sha256` passes the "has a checksum" rule but then only the size is checked; the baker requires `md5`. |
| `sha256` | no | Becomes part of the version signature when present. |
| `identity` | recommended | Version-sensitive id. Today `<itemId>:<md5>`, and the baker requires exactly `<id>:<md5>` with `<id>` made of `A–Z a–z 0–9 . _ -`. When absent the app derives one from the URL path, size and checksum. |

#### Manifest listing (row 2)

`{ "manifests": [ … ] }`. Entries without `id` are dropped.

| Field | Required | Notes |
|-------|----------|-------|
| `id` | yes | String; the `<id>` of row 3. |
| `type` | yes | `'language'` or `'other'` (anything else is read as `'language'`). `other` manifests are offered only with the developer Alternate Manifests toggle. |
| `name` | yes | Non-empty (the baker rejects an empty one). Label for `other` manifests; also matched against a language name. |
| `langCode` | for `language` manifests | Matched against an app's `langCode` to find a language's manifest. |
| `displayName` | for `language` manifests | The language name shown in the picker and stored in the selection (`name` is used when it is empty). A language is *suggested* (§6A) only when this string equals one of that language's four names in the app's bundled `languages.json` (ignoring case). |
| `displayNameNative`, `devOnly`, `hasDevelopmentContent`, `entryCount`, `updatedAt` | no | Parsed and cached; no app behaviour depends on them. |

Only manifests that should be selectable belong in the listing (the
current server lists enabled manifests only).

#### Pack manifest (row 4)

| Field | Required | Notes |
|-------|----------|-------|
| `files` | yes, non-empty | Array of `{ path, size, md5 }`. `path` is relative, `/`-separated, and is both the URL suffix in row 5 and the path under the install directory. `sha256` may be present; the app does not read it. |
| `indexRel` | for a core pack (the baker requires it) | Relative path of the entry HTML the app patches (§6.6); without it the app applies no patch. The app always loads `index.html` at the root of the engine directory, so for the core pack this is `index.html`. |
| `itemId` | required by the baker | Must equal the requested `packId`. |
| `version`, `patchVersion`, `totalBytes` | no | Not read. |

#### Integrity rules

1. **Exact size and md5.** Every pack file served by row 5 must have
   exactly the `size` and `md5` its pack manifest states, and every icon
   exactly its descriptor's `size` and `md5`. The app verifies both before
   an app is marked playable and fails the download otherwise.
2. **Bytes must not be altered in transit.** Anything that rewrites
   responses (script injection into HTML, minification, image
   optimisation, content-encoding the client does not undo) breaks rule 1.
   The app saves raw bytes and never looks at `Content-Type`; the current
   server serves pack HTML as `application/octet-stream` for this reason.
3. **Packs are immutable per `packId`.** Changed content needs a new
   `packId`: the app never re-checks an app it has marked complete until
   one of its pack ids or its icon descriptor changes.
4. **`zips[0]` is the engine core**, as described above.
5. **Manifest id must match** the requested id (row 3).
6. **Pack contents must run from `file://` out of one shared directory.**
   Entry HTML and scripts must use relative asset paths (§6.7). All packs
   of all apps of one engine in a manifest are written into the same
   directory, so their file paths must not collide unless the bytes are
   identical. The app measures and deletes a language's content at
   `lang/<langCode>/` inside that directory.
7. **A manifest must list only apps whose packs and icon are published in
   the same bucket.** A 404 on any of them fails the download of that
   language.

#### What the build-time baker requests

`scripts/bake-bundled-content.ts` (§12.1) requests rows 2, 3, 4, 5 and 6,
static paths only, with no `/api` fallback, from the base URL of each
configured manifest's source. It does not request the global manifest.

#### Endpoints the app does not request

`/api/games`, `/api/content/zip/:id`, `/api/content/icon/:id` (unless a
manifest's icon URL points there), `/api/video-embed`,
`static/video-embed.html`, `static/catalog.json`,
`static/manifest-development.json`, and anything under `media/`
(including the onboarding intro video `media/onboarding/intro-v1.mp4`,
which the app no longer plays). The app sends no `?channel=` parameter
and makes no authenticated or write request to the content server.

## 15. Data reporting pipeline (R-09, R-13, R-14)

> GA4 is **removed** as a telemetry destination. All learning/usage telemetry
> flows through `lib/crEvents/` to a Firestore database chosen by build type
> (§15.0). The Firebase **default app** (project `curious-reader-parent`, via
> `google-services.json`) also serves the §15A ad-conversion path
> (Analytics-modeled conversions, Crashlytics, FB/SKAN).

**Scope: app.** Everything in §15 is app code, except §15.8, which describes
the reporting backend and the CMS server.

### 15.0 Reporting target by build type

A build reports to exactly one Firebase project, decided by
`getReportingTarget()` in `lib/crEvents/telemetryConfig.ts` from
`isStudyBuild()` (`lib/study.ts`):

| Build | Project | Firebase app | Summary collection | Sessions collection |
|---|---|---|---|---|
| Main (no study variant) | `curious-reader-parent` (globallit.org) | default app (`google-services.json`) | `summary_v2` | `sessions_v2` |
| Study (World Bank variants) | `crparent-cms` (curiouslearning.net) | secondary app `telemetry` (JS config in `telemetryConfig.ts`) | `summary_data` | `user_sessions_data` |

- **Why two projects.** Study records can be linked to an enrolment phone
  number, so they are kept in a project nothing else reports to. Main builds
  collect no phone number. Consumers of main-app data (the Coaches App, the
  main analytics tables) read `curious-reader-parent` and never need access to
  `crparent-cms`.
- **Why `_v2` names in the main project.** The published app (1.2.0 and
  earlier) used an older record format in `summary_data`,
  `user_sessions_data` and `user_profiles` in the same database. Current
  builds must not mix formats with it, so they write to new collections; the
  old three are locked (§15.7). The record formats in §15.3 are the
  same in both projects; only the physical collection names differ. The
  `collection` field inside an envelope keeps its logical name
  (`summary_data` / `user_sessions_data`) everywhere.
- **No upgrade from 1.2.0.** 2.0 has another Android package (§1), so it is a
  new install with its own anonymous user and `cr_user_id`, also on a phone
  that has 1.2.0. Records of the two apps are not linked.
- The study app's JS config is placeholder-gated: while its values are
  placeholders a study build is `'unconfigured'` and writes nothing. A main
  build does not depend on that config.
- In the rest of §15, `summary_data` and `user_sessions_data` name the two
  logical collections; read them as `summary_v2` and `sessions_v2` for a main
  build.

All usage data is captured **offline-first on-device** and synced when
connectivity returns. The device works fully offline indefinitely (World Bank
pilot driver). The v2 model has **no Firestore transactions and no client
reads**: every write is an idempotent `set()` served by Firestore's offline
write queue (`runTransaction` requires a server round trip and fails offline —
the reason v1's summary/profile merges could not survive offline).

Two collections, two lifecycles:

- **`summary_data`** — device-authoritative state that lives on the device
  forever and is flushed as **full-replace** documents (fixed size, replaced
  as it updates).
- **`user_sessions_data`** — append-only events that stay on the device
  **only until the server acknowledges delivery**, then are deleted locally
  (capped outbox, §15.4a).

The former `user_profiles` collection is **retired**; its contents live in
`summary_data` `install`/`child` records (§15.5). `validate.ts` rejects
`user_profiles` envelopes.

### 15.1 Envelope contract

Sub-apps (games/books in the WebView) report by posting a `cr_event` message
through the host bridge. The canonical, game-facing contract — envelope shape,
transport, allowed collections, field semantics, and MUST / MUST-NOT rules —
is **`docs/standalone-game-spec-data.md`**. The container is the supported
reporting path; direct Firebase Analytics from a game is legacy/optional for
CDN builds only. First-party container surfaces emit through the same
envelope via `emitContainerEvent()` (`containerEvents.ts`). It has two
callers: onboarding (`cr-onboarding`, in `AppContext`) and milestones
(`cr-milestones`, in `lib/milestones.ts`).

### 15.2 Ingestion flow (`lib/crEvents/`)

`app/webview.tsx`'s `onMessage` handler decodes each message; a `cr_event`
branch calls `ingestCrEvent(payload)`. Modules:

- `types.ts` — payload/result types, `DocMetadata`/`DocAttribution` stamps,
  `SummaryRecordType`.
- `validate.ts` — pure validators (collection whitelist, op whitelist,
  required fields, size cap). An envelope is rejected unless `payload_id` is
  a UUID, `payload_version` is `1`, `sub_app_id` is a non-empty string,
  `timestamp` parses as a date, `data` is an object and the serialized
  envelope is at most 64 KB (UTF-8 bytes). Exported for unit tests.
- `telemetryConfig.ts` — `getReportingTarget()` (§15.0), plus the
  crparent-cms client config and placeholder gate used by study builds.
- `firestore.ts` / `firestore.web.ts` — platform-gated accessor bound to the
  build's reporting app and collections (§15.0): `writeSummaryDoc` (fire-and-forget full-replace
  `set()`), `writeSessionDocAcked` (`set()` whose promise resolves only on
  **server ack** — the outbox delete signal), `serverTimestamp()`,
  `ensureSignedIn()`. The `.web.ts` variant always reports unavailable.
  Also in `firestore.ts`: on first use it takes `getFirestore(app)` and
  awaits the instance's `settings({ cacheSizeBytes: CACHE_SIZE_UNLIMITED })`
  once, before any write (a failure is logged as `FIRESTORE INIT ERR` and not
  retried; `initializeFirestore()` is not used because it does not wait);
  `ensureSignedIn()` calls `signInAnonymously(getAuth(app))` on the reporting
  app when it has no user, because without one writes go out
  unauthenticated; writes use `setDoc(doc(db, collection, id), data)`; and `getLastServerAckAt()` returns the time
  of the last server-acknowledged write, kept in `@cr_last_server_ack_v1`
  and persisted at most once a minute (§7C).
- `stamps.ts` — builds the per-document `metadata` + `attribution` blocks
  from a module-level stamp context refreshed on every summary flush.
- `deviceState.ts` — device-authoritative state: `child_id`
  (`getOrCreateChildId`), per-(child, app, language) sub-app aggregates
  (`applyAppSummary`/`applySummaryOps`, stored in
  `@cr_app_summary_state_v1`), read-aloud counters, daily-usage
  high-water mark. It also decides who an event is about:
  `setActiveChildId(id)` switches the active child,
  `setParentSessionActive(bool)` marks that the open game was launched for
  the parent (set by `app/webview.tsx`), and `getEventAudienceId()` returns
  `PARENT_AUDIENCE_ID` (`'parent'`) during a parent session and the active
  child id otherwise.
- `outbox.ts` — the capped session outbox (§15.4a) + dropped-event counters.
- `ingest.ts` — orchestration: validate → backfill `cr_user_id` → dedup →
  route (sessions → outbox; sub-app summaries → local aggregate apply). If
  the device id or the child id cannot be read or saved (§3.1 "Once-only
  ids"), the payload is rejected with reason `exception` and nothing is
  queued or applied; it is never queued with an empty or unsaved id.
- `emit.ts` — the container's summary flush (§15.5): install/child/
  app_summary docs + `daily_usage` events.
- `containerEvents.ts` — `emitContainerEvent(subAppId, data)` for first-party
  events.
- `index.ts` — public surface.

### 15.3 Firestore data model (both projects, §15.0)

Two top-level collections. **Every document** carries the stamps
`metadata` (`container_app_version`, `app_package`, `country`, `language?`,
`child_id?`) and
`attribution` (`campaign_id`, `source`, `network`, `install_source`, the five
`utm_*` fields — always-present strings, `''` when unknown), plus
`schema_version: 2`, `updated_at`/`timestamp` (device clock, ISO-8601) and
`synced_at` (`FieldValue.serverTimestamp()` — a device-clock-independent time
axis). Data is therefore segmentable server-side without joins.
`metadata.app_package` is the Android `applicationId` / iOS bundle id of the
build that wrote the doc (`expo-application` `applicationId`, via
`stamps.ts` `appPackage()`), `'unknown'` where the module has no value (web).

**Stamps from launch.** The stamp context is held in memory. `AppContext`
fills it from an effect that runs at launch and again whenever the install
referrer, the first language or the loaded manifest changes
(`updateStampContext` with `country`, `language`, `installSource`,
`installReferrer`), and each summary flush refreshes the same values and
the child id (`emit.ts` `doFlush`). A session event ingested before the
first flush of a launch therefore carries the same `metadata.country`,
`metadata.language` and `attribution` as later ones. Two limits remain: on
a first launch the Play install referrer arrives a moment after start
(§15A.4), so events before it carry empty campaign fields; and
`metadata.language` is absent until a first language is committed.
`container_app_version`, `app_package` and `child_id` are correct on every
document (ingest sets `child_id` itself).

A session document's fields are `cr_user_id`, `child_id`, `app_id`,
`collection` (always the logical name `user_sessions_data`),
`schema_version`, `data`, `timestamp`, `metadata`, `attribution`, and the
two added at write time, `expires_at` (§15.7) and `synced_at`.

- **`user_sessions_data`** — append-only event docs. Doc ID = the payload's
  `payload_id`, so a replayed/re-issued payload overwrites itself (idempotent,
  no double event). `app_id` is derived from the payload's `sub_app_id`.
  Event sources and `sub_app_id` values:
  - sub-app gameplay events (`ftm`, `assessment`, … via the bridge).
    **None of the bundled sub-apps sends any (checked 2026-11-25).** The
    bundled Feed The Monster and Curious Reader Web Player engines post no
    `cr_event`; FTM's own analytics are stubbed out and the web player's
    Firebase Analytics calls are stopped by the in-page network guard. A
    game's or book's play time and sessions reach the server only through the
    container-measured `app_summary` records (§15.5), and FTM's level only
    through the container's `max_level_completed` scrape. There is no
    per-level, per-page or book-completion event;
  - `cr-onboarding` — `onboarding_step`, one per level change (`primary`
    when the language screen is shown, `avatar`, then `all`);
  - `cr-milestones` — every §15A ad-conversion milestone mirrored as
    `{type: 'milestone', milestone: <id>}` so campaign analysis in BigQuery
    does not depend on GA4;
  - `cr-parent-container` — `daily_usage` and `child_daily_usage` rollups
    (§15.5a).

  No longer emitted (since §5.5 and §15B were removed, 2026-11-20), but
  present in the data from earlier builds: `cr-notifications` lifecycle
  events, `read_aloud_play` (contexts `notification` and `onboarding`),
  `reminders_choice`, and `onboarding_step` levels `reminder`, `promise`,
  `social_proof` and `commitment`. Nothing is emitted when a coach update is
  drafted (§7D.7).
- **`summary_data`** — device-authoritative records, full-replace writes,
  deterministic doc IDs, discriminated by `record_type`:

  | record_type | Doc ID | Contents |
  |---|---|---|
  | `install` | `{cr_user_id}` | `app_id:'cr-parent-container'`, `date_of_install`, `country_installed`/`country_current`, onboarding funnel (`onboarding_level`, `onboarding_video_pct`, `onboarding_commit_choice`, `reminders_opt_in`), `parent_usage_seconds`/`parent_usage_sessions`, the per-phone habit fields `in_habit`, `days_in_habit`, `longest_habit_days`, `habit_as_of` (§7B), `read_aloud {onboarding_plays, notification_plays}`, `dropped_events {total, by_sub_app, first_dropped_at, last_dropped_at}`, `install_source`, the Lit Coach fields `lit_coach_id`, `lit_coach_set_at`, `lit_coach_previous_id`, `lit_coach_changed_at` (§7D; `null` when there is none), and `install_referrer` (an object, or `null` until the capture resolves) with sub-fields `status`, `raw`, `network`, `utm_source`, `utm_medium`, `utm_campaign`, `utm_term`, `utm_content`, `meta_source`, `meta_campaign`, `meta_campaign_unavailable`, `captured_at`. The record's two Play timestamps (§15A.4) are not reported |
  | `child` | `{cr_user_id}__{child_id}` | `child_id`, `avatar`, `primary_lang`/`secondary_lang`/`tertiary_lang` (langCodes of the up to three languages on the phone, `null` when a slot is empty; the same for every child), `child_usage_seconds`/`child_usage_sessions`, `last_active_date`, `created_at`, `removed_at` (ISO-8601 or `null`), and for a live child the habit fields `in_habit`, `days_in_habit`, `longest_habit_days`, `habit_as_of` (§7B) and the recent play fields `recent_play_dates`, `recent_play_as_of` (below) |
  | `app_summary` | `{cr_user_id}__{child_id}__{app_id}__{lang}` | one per (child, app, **language**) — each of the up to three languages gets its own record: `usage_seconds`/`usage_sessions` (container-measured), `is_book` (a child's record only; below), `max_level_completed` (FTM scrape, when > 0), and the sub-app-reported aggregates under `data` (`{}` when there are none). Top-level identity fields: `child_id`, `app_id`, `language` (langCode, `''` when unknown). A parent's record (`child_id: 'parent'`) also carries `audience: 'parent'` and never `max_level_completed`; a child's record has no `audience` field |

  Empty doc-ID segments are written as `none`; `/` is sanitised to `_`.

**Recent play dates on the `child` record.** Every write of a live child's
`child` record carries two fields, built at that flush from the child's own
day map (`recentPlayFields` in `emit.ts`):

- `recent_play_dates` — an array of phone-local dates (`YYYY-MM-DD`), newest
  first: each of the last 28 days, today included, on which the child has
  play time (`seconds > 0`). At most 28 entries. A day on which the child
  area was opened but no play time was recorded is not listed.
- `recent_play_as_of` — the phone-local date (`YYYY-MM-DD`) on which the
  list was built. The window is that date and the 27 days before it.

The window and the played rule are those of the visit code's activity map
(§7C, `activityFor` in `lib/coachQr.ts`), so on the same day the two mark
the same days. Rules a reader can rely on:

- **Today is included.** A day the child has played appears in the list at
  the next flush (§15.5: within 15 minutes while the app is running, or when
  the app goes to the background), once the phone has a connection.
- **Always an array.** A live child with no play in the window has
  `recent_play_dates: []`, never a missing field. A `child` record with no
  `recent_play_dates` field was written by a build older than this one, or
  is a removed child's.
- **Reading a day.** A date in the list: played. A date from
  `recent_play_as_of` back 27 days that is not in the list: no play. A date
  after `recent_play_as_of`: not known. A date more than 27 days before it:
  not covered by this record.
- **Removed child.** The one write that sets `removed_at` leaves both fields
  out, as it does the habit fields; because the write replaces the record,
  a removed child's record has neither field.
- **Freshness.** `recent_play_as_of` moves only when the record is written.
  A phone that has not been opened, or has had no connection, keeps the last
  written date, and the days after it are not known.

`last_active_date` is unchanged and counts a day with a session and no play
time as active; `recent_play_dates` does not. The `child_daily_usage` events
(§15.5a) are unchanged.

**`is_book` on a child's `app_summary` record.** Every child `app_summary`
record carries `is_book`, a boolean that is always present: `true` when the
app is a book (a manifest tile with a `bookSlug`) in the manifests loaded on
the phone at that flush, `false` otherwise (a game, or a record that exists
only for a Feed the Monster level or for sub-app aggregates). A record
with no `is_book` field was written by a build older than this one. A
parent's record (`child_id: 'parent'`) does not carry it. Time in books for
a child and language is the sum of `usage_seconds` over that child's records
with `is_book: true` and that `language`; whole minutes of it
(`floor(seconds / 60)`) are the number in that language's Books row on
Parent home (§9) while the language is still on the phone. One limit: an
app that is no longer in the loaded manifests is reported under its numeric
id with `language: ''` and `is_book: false`, and the record written while
it was loaded stays on the server as last written, so read book time only
for the child's current `primary_lang`, `secondary_lang` and `tertiary_lang`.

**Child profiles (§7A, R-22):** `child_id` is random per profile (UUID
v4). A device has one to four live profiles; `@cr_child_id_v1` holds the
active one and profile switching rewrites it, so every session event and
sub-app summary is stamped with the child who was playing. The pre-R-22
implicit child is profile #1 with **no migration** of document ids. Each
flush writes a `child` record and the `app_summary` records for **every
live child**, not only the active one. A removed child's `child` record is
written once more with `removed_at` set and is never written again; its
`app_summary` records are left as last written. Nothing is deleted
server-side. A parent's own use of parent-targeted apps is written as
`app_summary` records under the pseudo child id `parent` (§7A.3). `cr_user_id` on every document remains the device id.

### 15.4 Dedup strategy

- **Sessions**: deduped structurally by doc ID (= `payload_id`); a duplicate
  write is a no-op overwrite of the same content.
- **Sub-app summaries**: a 500-entry ring of recently-applied `payload_id`s in
  `@cr_processed_payload_ids_v1` guards the **local aggregate apply** — a
  replayed payload would double-count its `add` ops. A `payload_id` is added
  to the ring **only after the local state write durably succeeds**; on
  failure `ingestCrEvent` returns `status: 'failed'` and a later replay
  re-applies exactly once.
- **Container flushes**: **no** payload-id dedup — full-replace writes are
  idempotent, so the ring is unnecessary.

### 15.4a Session outbox — "on device until delivered, then tossed"

Firestore's own mutation queue cannot be pruned, so session events are NOT
handed straight to the SDK. `outbox.ts` queues them in AsyncStorage
(`@cr_session_outbox_v1`), cap **5,000 events, prune-oldest**. A drain pass
(triggered on foreground, after appends — debounced 4 s — and after each
summary flush) writes entries through `writeSessionDocAcked()` and deletes an
entry **only when its promise resolves (= server ack)**. Drains are
probe-first: the oldest entry alone under a 20 s timeout; no ack → the device
is treated as offline and the drain stops, so at most one duplicate mutation
per trigger accumulates in Firestore's queue (idempotent overwrite). Then
batches of 25 under a 45 s timeout.

Every pruned event increments the persisted **dropped-event counters**
(`@cr_dropped_events_v1`: `total`, `by_sub_app` — bounded at 20 keys, then
`other` —, `first_dropped_at`, `last_dropped_at`), which flush into the
install record's `dropped_events` field: data loss on long-offline
high-usage devices is visible in BigQuery and attributable to user segments.

### 15.5 Container summary flush (§ R-09, R-15)

`flushContainerProfile(ctx)` (`emit.ts`) writes the full summary document set
(install, child, app_summary records — §15.3) with full-replace semantics
(idempotent — flushing twice with no new activity changes nothing). It first
refreshes the stamp context (country, language, child_id, install source,
referrer) so this flush's docs — and every session event ingested afterwards —
carry current stamps. Unchanged docs are skipped via an in-memory
content hash (per launch), so the 15-minute cadence neither stacks identical
mutations in the offline queue nor spams the BigQuery changelog.

Child and `app_summary` records come only from `ctx.children`, the loaded
child profiles. `buildProfileContext()` leaves `children` out until
`loadChildState()` has resolved; a flush in that window writes the install
record and the parent `app_summary` records but **no child or child
`app_summary` record**. (Before 2026-12-01 it wrote one from the device-wide
child totals under whatever `getOrCreateChildId` returned, which left an
empty child record beside the real one on some first launches.) The first
flush after load writes them. If the device id or child id cannot be read or
saved, the flush writes nothing. FTM progress saved before child profiles
existed (`@ftm_progress_<lang>`) is read as a fallback for the first child
profile, named in `ctx.legacyFtmOwnerId` (`firstChildId`), the same rule as
the visit code.

Sources, unchanged from v1 where applicable:

- `parent_usage_seconds`/`parent_usage_sessions` — container totals minus the
  child-only share, clamped ≥ 0.
- `child_usage_seconds`/`child_usage_sessions` ← `@cr_child_play_seconds_v1` /
  `@cr_child_sessions_v1`.
- app usage per (app, language) ← `appUsageTotals` (engine slug + langCode).
- `max_level_completed` ← `lib/ftmProgress` per configured language.
- `onboarding_level` ← `@cr_onboarding_level_v1`: `primary` (only when
  the language screen is shown), `avatar`, then `all` (§5.2); installs
  onboarded by earlier builds may hold an older slug such as `reminder`. `onboarding_video_pct`,
  `onboarding_commit_choice` and `reminders_opt_in` are still sent but
  nothing sets them since the intro video, commitment and reminder screens
  were removed (§5.5): `null` on new installs, the stored value on installs
  that answered them earlier.
- `read_aloud` ← `deviceState.getReadAloudCounts()`. Nothing increments it
  since read-aloud and notifications were removed (§5.5, §15B); installs
  that counted plays earlier keep reporting the stored counts.
- `dropped_events` ← `outbox.getDroppedEvents()`.
- `install_referrer` — flattened snapshot of the one-time Play Install
  Referrer capture (§15A.4); `null` until the capture resolves.

The snapshot is assembled by `buildProfileContext()` in `AppContext`, which
reads **refs** so a fire-and-forget flush from a timer or AppState handler
never captures a stale closure. The one exception is `installSource`, a
state value read once at boot that never changes.

Session counting (in `AppContext`) is unchanged from v1: container sessions
+1 per launch/foreground (debounced ~1.5 s), child sessions +1 per child-area
entry (debounced), per-app sessions +1 per game open.

Flush triggers (in `AppContext`): a 15-minute interval, AppState→background
(coalesced via `flushContainerProfileIfStale`, 60 s min interval, which
`markSummaryDue()` lifts for the next flush when a Feed The Monster level has
been completed since the last one), a
day-rollover effect, onboarding completion (`onboarding_level` → `'all'`),
a Lit Coach being set or removed (§7D), a child being added or removed
(§7A), and — coalesced to 30 s via `registerSummaryFlushRequester` — after
ingest applies a sub-app summary payload. **There is no flush at app
launch**: the first flush of a launch is whichever of these comes first.

### 15.5a Daily usage events (replaces `usage_by_date`)

The v1 profile's full-history `usage_by_date` array is **removed** from
summary (it grew without bound inside a 1 MB document). Instead, each flush
emits one `daily_usage` session event per **closed** calendar day
(`date < today`) not yet emitted — high-water mark `@cr_daily_usage_emitted_v1`
in `deviceState.ts`; a day whose ingest fails is retried on a later flush.
Closed days never change, so each is emitted exactly once per install.
The event's `data` is `{type: 'daily_usage', date, seconds, sessions}`. It
counts **child play only** (the device-wide child day map
`@cr_child_usage_by_day_v1`: child home and games, all children together),
not time in parent screens. One is emitted for every closed day present in
that map.
Flushes can overlap (two triggers close together each start their own), so
the daily emission (device and per-child) runs one flush at a time: each
flush reads the high-water mark only after the previous flush has advanced
it. The
in-app weekly chart derives its 7 days from the selected child's local map
(§9).

**Per-child daily usage (R-22).** The device-level `daily_usage` event is
unchanged (K2/K3 keep working). In the same pass, one
`child_daily_usage` event is emitted per (child, closed day) on which that
child played (`seconds > 0` or `sessions > 0`; the device-level event has
no such filter) — `{type, date, seconds, sessions, child_id}` under
`cr-parent-container` — with its own per-child high-water mark stored in
the child's `@cr_child_stats_v1` entry; the emitter also remembers each
child's last emitted day in memory, because a flush's child list may have
been built before that entry was updated. Ingest stamps the session doc's
top-level `child_id` (and `metadata.child_id`) from `data.child_id` for
these events, not from the child who happens to be active.

### 15.6 Runtime capability gate

`isReportingAvailable()` returns false on web, in Expo Go (no native Firebase
module), on a study build while `telemetryConfig.ts` still holds placeholders,
or when the build-time kill switch is set; true only in an EAS / dev-client
build with the native module present, real crparent-cms config (study builds
only), and the flag not set. When
false, session queueing and summary writes are silent no-ops (sub-app summary
payloads still apply to local device state, which syncs once a
reporting-capable build flushes it) and a **one-time per launch** warning is
surfaced (UISPEC S0.7). `cr_user_id` is the 26-char base-32 + datetime ID from
`lib/userId.ts` (unchanged warehouse format); payloads missing it are
backfilled with the device's `cr_user_id`.

**Build-time kill switch.** `EXPO_PUBLIC_FIRESTORE_SYNC=off` (an
`EXPO_PUBLIC_*` variable, inlined by Expo at bundle time and set per build
profile in `eas.json`) turns the gate off regardless of platform:
`getReportingDisabledReason()` returns `'build-flag'` before any other check,
so a flagged build never loads the Firestore module and never calls
`signInAnonymously()`. Only the literal value `off` (case- and
whitespace-insensitive) disables; unset or any other value leaves the normal
gate in force. The other reasons are `'unconfigured'` (telemetryConfig.ts
placeholders, study builds only), `'web'`, `'expo-go'` and `'native-module-missing'`; `null`
means available. Because the flag is deliberate, AppContext logs instead of
alerting (UISPEC S0.7), and the Settings Data Pipeline block (UISPEC S6.5) names the reason.
Under the flag, session events are validated but **not queued** (`SKIP-WRITE …
reporting unavailable`) and are lost; sub-app summary aggregates still apply
to local device state and sync after a later unflagged build flushes — so
R-14's session capture is not met by a flagged build. **Current state:** all
three `eas.json` profiles (`preview`, `preview-debuggable`, `production`) set
the flag to `on`, so every build reports to the project §15.0 gives it. The
switch is kept as an operational kill switch.

### 15.7 Firestore security rules & auth model

Every device authenticates with **Firebase Anonymous Authentication on its
reporting app** (§15.0: the default app on a main build, the secondary
`telemetry` app on a study build; `ensureSignedIn()` in `firestore.ts`): a
throwaway uid the SDK persists and attaches to writes **at send time**, so a
write queued before sign-in (or while offline) is still delivered
authenticated once sign-in succeeds.

**Devices are write-only.** The v2 model has no client pre-reads (no
transactions), so the rules grant `create, update` with `request.auth != null`
on the two collections the build writes (§15.0) and deny `read` and `delete`
entirely — one anonymous device can never read another device's data.
(`create, update` rather than `write`, which would also grant delete; the
outbox re-issues `set()`s to existing doc IDs, so `update` is required.)
Everything else is denied.

**The 1.2.0 collections in `curious-reader-parent` are locked.** The old app
(1.2.0 and earlier) wrote `user_sessions_data`, `summary_data` and
`user_profiles` in that database and read them inside transactions. For 2.0
all three are `allow read, write: if false` (issue 72): any device can sign in
anonymously, so an open read showed every 1.2.0 record to anyone. From the
moment these rules are published 1.2.0 stops reporting, which was decided
together with taking it off the Play Store; its data already in Firestore and
BigQuery stays. Devices write only `summary_v2` and `sessions_v2` there.

> **Contract:** adding a new reporting collection (or renaming one) REQUIRES a
> matching rules entry, or its writes fail with `firestore/permission-denied`.
> (v1 incident: `user_profiles` shipped without a rule — silently denied.)

The rules are **not** in the app bundle (the app uses only the client SDK). The
tracked sources of truth are two documentation-only mirrors at the repo root,
each **published manually** (Firestore Database → Rules → Publish):
**`firestore.rules`** for project **`crparent-cms`** and
**`firestore.main.rules`** for project **`curious-reader-parent`**. Keep each
file and its published rules in lockstep, and never publish one file to the
other project. Server-side access —
the Lit Coach API on Cloud Run and the Stream-Firestore-to-BigQuery extension —
uses Admin credentials, which bypass rules.

**Session retention.** `firestore.ts` stamps `expires_at` (a real timestamp,
now + 180 days) on every session document at write time — not earlier,
because the outbox's JSON round-trip would turn a Date into a TTL-ineligible
string. The stamp only has an effect if a Firestore **TTL policy** on that
field is switched on. **The policy is off in both projects** (switched off in
`crparent-cms` on 2026-11-17, never enabled in `curious-reader-parent`), so
the database keeps every session document; this is to be revisited once the
nightly tables have run reliably for some months. Switching it on deletes
every document older than 180 days at once, after which BigQuery is the only
copy (`analytics.events` is MERGE-append and survives TTL deletion).

One-time setup is scripted. For `crparent-cms`:
`scripts/telemetry/setup-telemetry-gcp.sh` (TTL step only with
`ENABLE_SESSION_TTL=1`; refuses any other project unless
`ALLOW_OTHER_PROJECT=1` is set) + `bq-nightly-setup.sh`
(runbook: `docs/handoff/telemetry-gcp-runbook.md`). For
`curious-reader-parent`: `scripts/telemetry/firebase-main/README.md`.

The Firestore dev tooling (`scripts/verify-firestore.mjs` via
`npm run firestore:verify`, `scripts/check-reported-data.mjs` via
`npm run firestore:check`) authenticates with the developer's **own gcloud
login** by default (Application Default Credentials when present, otherwise
the `gcloud auth print-access-token` token of the signed-in account; the
account needs a Firestore role such as `roles/datastore.user` on
**`crparent-cms`**, overridable with `FIREBASE_PROJECT_ID`), matching
the repo's no-service-account-keys rule.
`FIREBASE_SERVICE_ACCOUNT` (Secret Manager secret
`cms-firebase-admin-service-account`, fetched `--optional` through
`scripts/with-secrets.sh`; never in `.env`) is the fallback **Firebase Admin
SDK** key, used only when that secret exists; both scripts reject anything
that is not an Admin SDK key (a `google-services.json` client config fails
with a clear error). `firebase-admin` is used **only by dev tooling** and is
deliberately kept out of the root `package.json` so it never ships in the app.
Admin credentials **bypass security rules entirely** and are unrelated to the
app's client-side anonymous auth.

**Diagnosable failures:** a failed anonymous sign-in logs
`AUTH ERR <code>: <message>` (e.g. `auth/operation-not-allowed` when Anonymous
sign-in is disabled); a rejected write surfaces through the outbox drain log
(`OUTBOX probe no-ack` / `OUTBOX drain paused`) and the App Log. These surface
in the Data Sync Debug App Log (UISPEC S6.5) so a rules/auth misconfiguration
is identifiable without a debugger.

### 15.8 Warehouse pipeline (BigQuery, one per project)

**Scope: reporting backend.** The BigQuery and Firestore setup lives in
`scripts/telemetry/`. The Lit Coach endpoint at the end of this section is
part of the CMS server of the source repository
`tinsleygalyean/Curious-Learning-Deploy`, not of this repository; it is kept
here for reference. None of it is app code.

Server-side, not app code — recorded here as the operating contract. Each
project (§15.0) has its own copy of this pipeline, with the same table names
and columns, so a query written for one runs on the other by changing the
project id:

| | `crparent-cms` (study) | `curious-reader-parent` (main) |
|---|---|---|
| BigQuery location | `us-central1` | `US` (the database is the `nam5` multi-region) |
| Export extension instances | `bq-sessions`, `bq-summaries` | `bq-sessions-v2`, `bq-summaries-v2`, `bq-profiles-legacy`, `bq-sessions-legacy` |
| Export views read by the nightly queries | `summary_data_raw_latest`, `user_sessions_data_raw_latest` | `summary_v2_raw_latest`, `sessions_v2_raw_latest` |
| Extra table | none | `analytics.legacy_profiles` |
| Raw export with no nightly table yet | none | `firestore_export.user_sessions_data_raw_changelog` (the 1.2.0 app's session records, streamed by `bq-sessions-legacy` from 2026-11-18) |
| Combined installs view | none | `analytics.installs_all`, `analytics.installs_best` (views) |
| Cohort layer | none | `analytics.cohorts`, `analytics.cohort_list_members` (hand-maintained), `analytics.cohort_members` (nightly, 09:30 UTC) |
| Monthly progress | none | `analytics.progress_monthly` (insert-only, nightly, 09:30 UTC) |

The SQL files in `scripts/telemetry/sql/` are written for `crparent-cms`;
`bq-nightly-setup.sh` swaps in the project and view names from
`TELEMETRY_PROJECT_ID`, `TELEMETRY_BQ_LOCATION`, `TELEMETRY_SUMMARY_TABLE`
and `TELEMETRY_SESSIONS_TABLE` when it applies them elsewhere.

**Combined installs view and cohorts (main project only, built when
`TELEMETRY_COHORTS=1`).** `analytics.installs_all` is a view with one row per
install per data source: `source = 'parent'` from `device_summary` and
`source = 'parent_1_2_0'` from `legacy_profiles`, with shared columns
(`user_key`, `first_use_date`, `country`, `language`, `languages`,
`campaign_id`, `acquisition_source`, `app_version`, `product`). An install
present in both is marked `is_preferred` on its `parent` row only;
`analytics.installs_best` is the view filtered to `is_preferred`. The legacy
Curious Reader sources are not in it yet.

A cohort is a named group of installs defined in `analytics.cohorts`, with a
required human-readable `cohort_name` and one of three kinds: `rule` (every
install in `installs_best` matching each non-NULL `rule_*` column: data
source, product, country, language, campaign, acquisition source, app version
and a first-use date window), `list` (ids in `analytics.cohort_list_members`,
kept even when the id is not in `installs_best`) and `group` (the union of the
cohorts in `member_cohort_ids`, nested up to ten levels). Both tables are
hand-maintained and created with `IF NOT EXISTS`. The scheduled query
"telemetry nightly: cohort_members" rebuilds `analytics.cohort_members` (one
row per cohort and `user_key`) at 09:30 UTC, after the 09:00 tables. Analysis
joins `cohort_members` on `user_key`. SQL: `scripts/telemetry/sql/installs_all.sql`,
`cohorts.sql`, `cohort_members.sql`.

**Monthly progress (main project only, built when
`TELEMETRY_PROGRESS_MONTHLY=1`).** `analytics.progress_monthly` holds one row
per learner, scope and month of use, with the lifetime totals
(`usage_seconds`, `usage_sessions`, `max_level_completed`) as they stood at
the end of that month, plus `usage_seconds_in_month` and
`usage_sessions_in_month`. A month is 30 days counted from the learner's
first use (`month_number` 1 = days 0 to 29). A month with no use writes no
row. Rows are only ever inserted; the key is `series_key` + `month_number`.
`scope = 'learner'` is the learner overall (`app_id` NULL); `scope = 'app'` is
one app in one language. A learner is an install's child; for the 1.2.0
format `child_id` is NULL. The scheduled query "telemetry nightly:
progress_monthly" (09:30 UTC) adds rows two ways: (A) 1.2.0 learner rows are
derived from the profile's `usage_by_date`, so past months are exact and a
late-reporting phone still lands in the right month; (B) all other series are
snapshotted when their month ended within the last three days and their
totals have risen since their last row, so play reported after a month end
counts in the following month. `is_exact = FALSE` marks rows written by the
one-time `progress_monthly_catchup.sql` (run 2026-11-18), which gave each
series that already had a completed month one row holding that day's totals.
The legacy Curious Reader sources are not in it yet. SQL:
`scripts/telemetry/sql/progress_monthly.sql`.

`analytics.legacy_profiles` (main project only, built when
`TELEMETRY_LEGACY_PROFILES=1`) holds one row per install that reported in the
old 1.2.0 record format, from the `user_profiles` collection (streamed by
`bq-profiles-legacy`, with the documents existing on 2026-11-17 back-filled
once). Shared columns carry the `device_summary` names. An install that
upgrades keeps its `cr_user_id`, gains a `device_summary` row, and its
`legacy_profiles` row stops changing; to count installs across both, take
`device_summary` and add legacy rows whose `cr_user_id` is not in it.

- The **Stream Firestore to BigQuery** extension is installed per collection
  (`user_sessions_data`, `summary_data`) → raw changelog tables +
  `_raw_latest` views in dataset `firestore_export`.
- **Nightly scheduled queries** build typed tables in dataset `analytics`:
  - `analytics.device_summary` — one row per install (`cr_user_id`), from
    `install` records: onboarding funnel, campaign/UTM columns, read-aloud
    counters, `dropped_events`, install source.
  - `analytics.child_summary` — one row per (install, child), from `child`
    records. Its last column is `tertiary_lang` (issue 15), NULL when the
    phone has no third language or the build predates it.
  - `analytics.app_summary` — one row per (install, child, app, language),
    from `app_summary` records.
  - `analytics.events` — from `user_sessions_data`: date-partitioned,
    clustered by `app_id` / `data.type` / campaign.
  - Multiple learners and habit (§7A, §7B) add columns **appended after the
    existing ones**, NULL (or the stated default) for app builds that
    predate them, so existing queries and existing apps' rows are unchanged:
    `child_summary` gains `created_at`, `removed_at`, `is_removed` and the
    four habit columns (a removed child keeps its row); `device_summary`
    gains the four per-phone habit columns plus `children_count` /
    `removed_children_count` (a LEFT JOIN on the device's child records, 0
    when none); `app_summary` and `events` gain `audience` (`'child'`, or
    `'parent'` for rows with `child_id = 'parent'`; `events` adds it with
    `ALTER TABLE … ADD COLUMN IF NOT EXISTS` and earlier rows keep NULL).
    `daily_usage` (per phone) and `child_daily_usage` (per child) describe
    the same play and must never be summed together.
  - All four tables carry an `app_package` column projected from
    `metadata.app_package` (§15.3). `analytics.events` is the only
    `CREATE TABLE IF NOT EXISTS` + `MERGE` table, so
    `scripts/telemetry/sql/events.sql` also runs
    `ALTER TABLE … ADD COLUMN IF NOT EXISTS app_package STRING` to upgrade
    tables created before 2026-10-17 in place; the three summary tables are
    rebuilt by their scheduled query and need no migration.
  - `synced_at` is a `TIMESTAMP` in all four tables. The extension exports a
    Firestore server timestamp as a `{_seconds, _nanoseconds}` object, so the
    queries read `JSON_VALUE(data, '$.synced_at._seconds')` through
    `TIMESTAMP_SECONDS`; a plain `JSON_VALUE(data, '$.synced_at')` is `NULL`
    (the 2026-09-24 → 2026-11-03 tables had `synced_at` NULL throughout).
    Session docs written by app builds ≤ 1.2.0 carry no `synced_at` at all
    (`writeSessionDocAcked` stamped only `expires_at`; fixed alongside), so
    `events.sql` falls back to the changelog row's `timestamp` — the
    Firestore commit time, the same server clock — and its MERGE also fills
    `synced_at` on already-merged rows where it is NULL. `analytics.events`
    tables created before 2026-11-03 hold `synced_at` as `STRING` and must be
    dropped once by hand; the MERGE rebuilds them from `_raw_latest`, which
    is lossless while nothing has passed the Firestore TTL.
  - **The scheduled queries are copies of the SQL files, not references.**
    Editing anything in `scripts/telemetry/sql/` changes nothing in BigQuery
    until `scripts/telemetry/bq-nightly-setup.sh` is re-run; it updates each
    existing `telemetry nightly: <table>` schedule in place with the current
    SQL and creates any that are missing.
- The **Lit Coach** field workflow reads summaries for an explicit list of
  `cr_user_id`s through the CMS endpoint `POST /api/coach/summaries`
  (`server/telemetryStore.ts` + `server/routes.ts`): body
  `{ user_ids: string[] }` (≤ 200), response
  `{ users: { <cr_user_id>: { install, children[], app_summaries[] } } }` —
  requested-but-empty users are present with `install: null` so "no data yet"
  is distinguishable. Gated by CMS `requireAuth`. Implementation uses the
  Firestore REST API with `google-auth-library` ADC (chunked `IN` queries,
  30 ids each) rather than `firebase-admin`, which is deliberately kept out
  of the root `package.json` (EAS builder memory). The Cloud Run service
  account needs `roles/datastore.viewer` on `crparent-cms`
  (`TELEMETRY_PROJECT_ID` overrides the default project id). Server
  credentials bypass the write-only device rules by design.
  **Since the §15.0 split this endpoint sees study installs only**: it reads
  `summary_data` in `crparent-cms`, and main-app installs now report to
  `summary_v2` in `curious-reader-parent`. It is left unchanged (the CMS is
  being reworked elsewhere); the Coaches App is to read main-app data from
  `curious-reader-parent` directly.

### 15.9 Third-party services and where each is configured

**Scope: app.** Every outside service the app talks to at runtime:

| Service | Used for | Code | Configuration source |
|---|---|---|---|
| Cloud Firestore | usage reporting (§15) | `lib/crEvents/firestore.ts` | Main builds: the default Firebase app, from `google-services.json`. Study builds: the secondary `telemetry` app, from constants in `lib/crEvents/telemetryConfig.ts` |
| Firebase Anonymous Authentication | identity for Firestore writes (§15.7) | `firestore.ts` `ensureSignedIn()` | Same app as Firestore |
| Firebase Analytics | the nine milestone events (§15A.2) | `lib/adAttribution.ts` | Default app (`google-services.json`) and root `firebase.json` |
| Firebase Crashlytics | crash and error reports (§15.10) | `lib/crashReporting.ts` | Default app; config plugin `@react-native-firebase/crashlytics` in `app.json`; root `firebase.json` |
| Meta (Facebook) SDK | milestone App Events (§15A.2) | `lib/adAttribution.ts` | `react-native-fbsdk-next` plugin block in `app.json` |
| Play Install Referrer | install attribution (§15A.4) | `modules/installed-app` (Gradle dependency `com.android.installreferrer:installreferrer:2.2`) | none |
| SKAdNetwork (iOS) | conversion values (§15A.3) | `modules/skan` | `ios.infoPlist.SKAdNetworkItems` in `app.json` |

There is no Google Ads SDK: Google Ads conversions come from Firebase
Analytics. The app calls no other analytics or advertising service.

Configuration details:

- **Neither Firebase file is in the repository** (both gitignored). The
  `eas-build-pre-install` script in `package.json` runs
  `scripts/eas-build-pre-install.mjs` on the EAS builder before `npm ci`.
  It writes the file for the platform in `EAS_BUILD_PLATFORM` (`android`
  when unset): `google-services.json` from `GOOGLE_SERVICES_JSON` on
  Android, `GoogleService-Info.plist` from `GOOGLE_SERVICE_INFO_PLIST` on
  iOS. A value that is the path of an existing file is copied; any other
  value is written out as the file's contents. If the variable is unset it
  uses an existing non-empty file in the project root, and fails the build
  when there is none. An iOS build also fails unless the plist's
  `BUNDLE_ID` equals `ios.bundleIdentifier` in `app.json` (a binary plist
  is not checked). The Android file must come from an Android app registered
  in `curious-reader-parent` with the package `org.curiouslearning.parent`; with
  a file that lacks that package the Google services Gradle plugin fails the
  build. `app.json` → `android.googleServicesFile` and
  `ios.googleServicesFile` point at the two files. The iOS file comes from
  the iOS app in project `curious-reader-parent`. The study config in
  `telemetryConfig.ts` holds an Android `appId` only, so a study build for
  iOS would need an iOS app registered in `crparent-cms`.
- **Root `firebase.json`** (React Native Firebase settings, read at build
  time) sets `google_analytics_adid_collection_enabled: false`,
  `google_analytics_default_allow_ad_storage: false`,
  `google_analytics_default_allow_ad_user_data: false`,
  `google_analytics_default_allow_ad_personalization_signals: false` and
  `crashlytics_auto_collection_enabled: true`. The app never calls
  `setAnalyticsCollectionEnabled`, so Analytics collection itself is left at
  the SDK default.
- **`EXPO_PUBLIC_META_INSTALL_REFERRER_DECRYPTION_KEY`** is read by
  `lib/installReferrer.ts` (§15A.4). No `eas.json` profile sets it and it is
  not in `.env.defaults`. Unless it is supplied to the build some other way,
  a Meta referrer is recorded with `metaCampaignUnavailable: true`.
- **Meta App ID is a placeholder.** `app.json` ships `appID`
  `0000000000000000` (with a placeholder `clientToken` and `scheme`), so
  `isFacebookConfigured()` is false and the Facebook SDK is never
  initialised and no App Event is sent (§15A.2).
- **`android.blockedPermissions`** in `app.json`, the full list:
  `com.google.android.gms.permission.AD_ID`,
  `android.permission.RECORD_AUDIO`,
  `android.permission.ACCESS_ADSERVICES_AD_ID`,
  `android.permission.ACCESS_ADSERVICES_TOPICS`,
  `android.permission.ACCESS_ADSERVICES_CUSTOM_AUDIENCE`.
- **`eas.json` profiles** are `preview`, `preview-debuggable` and
  `production` (Android App Bundle and the iOS App Store build;
  `submit.production.ios` is empty, so `eas submit` asks for the Apple
  account and App Store Connect app). Each sets `EXPO_PUBLIC_DOMAIN`,
  `EXPO_PUBLIC_CMS_BUCKET_BASE_URL`, `EXPO_PUBLIC_PUBLIC_BUCKET_BASE_URL` and
  `EXPO_PUBLIC_FIRESTORE_SYNC=on` (§15.6).
- **`plugins/withDebuggableAndroid.js`** makes the Android release build
  type debuggable when the build sets `CR_ANDROID_DEBUGGABLE=1`. Only the
  `preview-debuggable` profile sets it; the plugin does nothing in `preview`
  and `production` builds. It exists so `adb shell run-as` can read the
  app's private files during device checks.
- **`plugins/withLaunchLinkOnce.js`** makes a coach link act once (§7D.6). It
  is active in every Android build.

### 15.10 Crash reporting (Crashlytics)

**Scope: app.** `lib/crashReporting.ts` wraps
`@react-native-firebase/crashlytics`. Reports go to the default Firebase
app's project (`curious-reader-parent`) on every build, study builds
included, and are not affected by `EXPO_PUBLIC_FIRESTORE_SYNC`.

- `isCrashReportingAvailable()` is false on web, in Expo Go, or when the
  module cannot be required. Every function below is then a silent no-op,
  and none of them throws.
- **User id.** `AppContext` calls `crashSetUserId(cr_user_id)` once the
  device id is loaded, so a crash report can be matched to the install's
  reporting records.
- **Global JS error handler.** `app/_layout.tsx` calls
  `installGlobalJsErrorHandler()` at module load. It wraps React Native's
  `ErrorUtils` global handler: the error is recorded as `FatalJsError` or
  `UncaughtJsError`, then the previous handler runs.
- **Error boundary.** The root `ErrorBoundary` reports render errors through
  `crashRecordError(error, 'ErrorBoundary', componentStack)` as non-fatal
  records.
- **Breadcrumbs.** Every `appLog(tag, msg)` line is also passed to
  `crashLog` as `[tag] msg`, cut to 300 characters, so a report arrives with
  the recent app log attached. App log text therefore leaves the device
  with a crash report.
- Settings → Developer can send a test non-fatal record and force a native
  test crash (`crashTestCrash()`).

## 15A. Ad-conversion milestone tracking (R-18)

**Scope: app.**

Two modules, both fire-and-forget and never-throw:

- `lib/milestones.ts` — the milestone engine (which milestones exist, when
  they are due, once-per-install firing).
- `lib/adAttribution.ts` — the SDK layer (Firebase Analytics → Google Ads,
  Facebook SDK → Meta), platform-gated like `lib/crEvents/firestore.ts`.

### 15A.1 Milestone engine (`lib/milestones.ts`)

Nine milestones (`MILESTONE_DEFS`). The time / session / habit thresholds
are evaluated against the **child-only** aggregates (§3.1
`@cr_child_play_seconds_v1` / `@cr_child_sessions_v1` /
`@cr_child_usage_by_day_v1`) — time on the child home screen or inside a
game WebView, sessions per child-area entry — never the container totals,
so parent time in Settings/onboarding cannot fire a play milestone:

| Milestone id | Fires when |
| --- | --- |
| `begin_play` | first time a game is opened for a child (a parent opening a parent-targeted app does not count) |
| `ftm_level_1_complete` | FTM max level (any language) ≥ 1 |
| `play_10_min` | cumulative **child** play seconds ≥ 10 min |
| `play_sessions_3` | total **child** sessions ≥ 3 |
| `play_1_hour` | cumulative **child** play seconds ≥ 1 h |
| `habit_4_days_week` | the phone has been **in habit** at least once (§7B): ≥ 5 minutes of **child play** (from `@cr_child_usage_by_day_v1`, all children together) on ≥ 4 of some 7 consecutive days — `everInHabit`, i.e. `habitStatus(...).longestHabitDays >= 1`. Before v2.38 any play at all on 4 days of a week counted (`hasFourDaysInAnyWeek`); the event name is unchanged so existing campaign conversions keep working, but it now fires later and for fewer installs |
| `play_3_hours` | cumulative **child** play seconds ≥ 3 h |
| `play_10_hours` | cumulative **child** play seconds ≥ 10 h |
| `ftm_level_25` | FTM max level (any language) ≥ 25 |

- `checkMilestones(signals)` evaluates all milestones against a partial
  `MilestoneSignals` object (`totalPlaySeconds`, `totalSessions`,
  `usageByDay`, `ftmMaxLevel`, `gameOpened` — all optional; milestones only
  latch ON, so missing signals are safe) and fires any newly-crossed ones.
- **Exactly once per install:** fired flags (`id → ISO timestamp`) persist
  in `@cr_ad_milestones_v1` and survive restarts; an in-memory mirror plus
  an internal promise queue serialise concurrent callers so a milestone can
  never double-fire. Firing enqueues into both SDKs
  (`logConversionEvent(id)`) and then persists the flag — both SDK calls
  are local enqueues, so the crash window between enqueue and persist is
  tiny, and re-firing after such a crash is preferred over never firing.
- Evaluation errors are logged to the App Log (`AD_TRACK` tag); the engine
  never throws.
- Debug hooks for Settings → Developer: `getFiredMilestones()` (read-only
  map for the debug view) and `resetMilestonesForDebug()` (clears the flags
  so QA can re-test; already-sent events are not recalled).

Call sites:

- `AppContext` 10-second flush interval — passes the child-only cumulative
  seconds, child sessions, and the child day map (covers the time / session
  / habit milestones); idempotent so calling every tick is cheap. Gated on
  hydration.
- `AppContext.noteChildSessionStart` — passes the child sessions, child
  play seconds, and child day map on each child-area entry.
- `AppContext.startActivityTimer` — passes `gameOpened: true`
  (`begin_play`), except when the app was opened for the parent
  (`forParent`).
- `app/webview.tsx` FTM progress bridge message — passes `ftmMaxLevel`.

### 15A.2 SDK layer (`lib/adAttribution.ts`) — no advertising identifiers

The app declares "appeals to children" on both stores, so **no persistent
advertising identifier (IDFA / AAID) is ever collected or transmitted**.
Full ad-attribution SDKs remain compatible with that declaration as long
as this holds; measurement relies on identifier-free channels instead
(modeled conversions + SKAdNetwork, §15A.3).

- **No ATT, ever:** there is no App Tracking Transparency prompt anywhere
  on iOS; `expo-tracking-transparency` is not a dependency and no
  `NSUserTrackingUsageDescription` is configured.
- **FB SDK is identifier-free by construction:** `initAdTracking()`
  (called once from `AppContext` boot, idempotent) makes three calls, in
  this order, all BEFORE `initializeSDK()`:
  `Settings.setDataProcessingOptions(['LDU'])` (geolocation-agnostic
  Limited Data Use, so every App Event this install ever sends carries the
  LDU flag), `setAdvertiserTrackingEnabled(false)` (iOS only) and
  `setAdvertiserIDCollectionEnabled(false)`. The last two are
  unconditional and no code path can re-enable either. The plugin config additionally ships
  `advertiserIDCollectionEnabled: false`, `autoLogAppEventsEnabled:
  false`, `isAutoInitEnabled: false`.
- **Android AAID blocked at build time:** `app.json` →
  `android.blockedPermissions` includes
  `com.google.android.gms.permission.AD_ID`, so the merged manifest never
  requests it and the advertising ID is unreadable in the shipped APK
  (full list of blocked permissions: §15.9).
- `isAdTrackingAvailable()` — false on web, in Expo Go, or when
  `@react-native-firebase/analytics` can't be required. When false every
  entry point is a silent no-op logged as `AD_TRACK SKIP …` — the whole
  layer is **inert in Expo Go and on web**.
- `logConversionEvent(name, params?)` logs to BOTH platforms:
  1. Firebase Analytics `logEvent` (imported as **modeled** conversions
     in Google Ads — no device identifier needed).
  2. Facebook `AppEventsLogger.logEvent` — only when a real Meta App ID is
     configured (see below); events are LDU-flagged and identifier-free.
  Both SDKs queue events on-device and upload when online, so milestones
  crossed offline are delivered on reconnect; callers never need
  connectivity checks. On iOS it also advances the SKAdNetwork conversion
  value (§15A.3).
- **Meta placeholder gating:** the Meta App ID + Client Token are static
  `app.json` plugin config (`react-native-fbsdk-next`), not secrets. While
  `appID` is the `0000000000000000` placeholder, `isFacebookConfigured()`
  is false and FB SDK initialisation is skipped entirely — a build without
  campaign credentials never contacts Meta. **`app.json` holds the
  placeholder today, so no current build initialises the Facebook SDK.**
- Every outcome (`GA OK/ERR`, `FB OK/ERR`, `SKAN OK/ERR`, init, skip
  reasons) is logged to the App Log under the `AD_TRACK` tag.

### 15A.3 SKAdNetwork conversion values (iOS)

SKAdNetwork is Apple's aggregated, identifier-free install-attribution
channel: the ad network receives a postback saying "an install from
campaign X reached conversion value N" with no device identifier. It
replaces IDFA-based measurement on iOS.

- **Info.plist registration:** `app.json` → `ios.infoPlist.SKAdNetworkItems`
  lists Meta's ad-network IDs (`v9wttpbfk9.skadnetwork`,
  `n38lu8286q.skadnetwork`) and Google's (`cstr6suwn9.skadnetwork`).
- **Native bridge:** local Expo module `modules/skan`
  (`ios/SkanModule.swift`) exposes `updateConversionValue(fine, coarse,
  lockWindow)` → `SKAdNetwork.updatePostbackConversionValue` (iOS 16.1+
  with coarse value + lock window; iOS 15.4+ fine-only; older
  `updateConversionValue`). iOS-only; `requireOptionalNativeModule` makes
  it a no-op in Expo Go / Android / web.
- **Conversion-value schema:** the fine value encodes the deepest
  milestone reached in the engagement funnel (monotonically
  non-decreasing); the coarse value buckets it:

  | Fine | Milestone id | Coarse |
  | --- | --- | --- |
  | 1 | `begin_play` | low |
  | 2 | `ftm_level_1_complete` | low |
  | 3 | `play_10_min` | low |
  | 4 | `play_sessions_3` | medium |
  | 5 | `play_1_hour` | medium |
  | 6 | `habit_4_days_week` | medium |
  | 7 | `play_3_hours` | high |
  | 8 | `play_10_hours` | high |
  | 9 | `ftm_level_25` | high |

- **Wiring:** `logConversionEvent` maps the milestone event name through
  `SKAN_FINE_VALUES` and calls the bridge fire-and-forget. Updates are
  serialised through an internal queue; the last-sent fine value persists
  in `@cr_skan_value_v1` and updates are skipped unless strictly higher
  (SKAN values only increase). Errors log as `SKAN ERR …`, success as
  `SKAN OK value=N`.

Dashboard-side setup (Google Ads import of modeled conversions, Meta app
registration, value-based AEO configuration) is manual and documented in
`docs/ad-conversions-setup.md`.

### 15A.4 Install attribution — Play Install Referrer (R-20, `lib/installReferrer.ts`)

Which ad campaign drove the install, without advertising identifiers:
the **Play Install Referrer** string, captured **exactly once per
install** and persisted to `@cr_install_referrer_v1`.

- **Capture-once:** `captureInstallReferrerOnce()` is called
  fire-and-forget from `AppContext` boot (never blocks first launch,
  never throws). `AppContext` sets `installReferrerChecked` to true when
  the call resolves or fails; onboarding uses it to hold the language
  screen for at most 2 seconds on a build with no baked first language
  (§5). The first Android launch binds the Play referrer
  service via the native module (§16); the parsed
  `InstallReferrerRecord` persists and every later call/launch resolves
  instantly from storage (Play only guarantees the referrer for a
  limited window and re-reads waste a service bind). An unexpected
  capture failure is NOT persisted, so a later launch can retry.
- **Record shape (`InstallReferrerRecord`):** `status`
  (`'captured'` = read OK; `'absent'` = Play had none — sideload/old
  Play/Expo Go; `'unavailable'` = platform can't provide one —
  iOS/web), `raw`, `network` (`'google' | 'meta' | 'organic' |
  'other' | null`), the five parsed `utm` fields, `metaSource`
  (`'facebook' | 'instagram' | null`), `metaCampaign` (decrypted
  campaign object), `metaCampaignUnavailable`, the Play
  click/install-begin timestamps, and `capturedAt`.
- **Classification** (`parseInstallReferrer`, pure + unit-tested):
  - **Meta** — `utm_content` carries JSON
    `{"source":{"data":"<hex ciphertext>","nonce":"<hex iv>"}}`
    and/or `utm_source` names facebook/instagram. Campaign details are
    AES-256-GCM-encrypted; they are decrypted natively
    (`decryptMetaReferrer`, §16) with the app's Install Referrer
    Decryption Key from the Meta dashboard, inlined at build time via
    `EXPO_PUBLIC_META_INSTALL_REFERRER_DECRYPTION_KEY` (set in no
    `eas.json` profile, §15.9). No key / wrong
    key ⇒ the record still notes the source with
    `metaCampaignUnavailable: true`.
  - **organic** — `utm_source=google-play&utm_medium=organic`.
  - **google** — any other plain-UTM referrer (Google Ads campaigns
    arrive as cleartext `utm_*` params).
  - **other** — no usable UTM fields.
- **Late-key retry:** if a Meta record was stored undecrypted and a
  later build ships the key, the next
  `captureInstallReferrerOnce()` re-parses the stored `raw` and
  upgrades the record in place.
- **Reporting:** the record flows into the `summary_data` install record as
  `install_source` + `install_referrer` (§15.5), into every document's
  `attribution` stamp (§15.3), and into the Settings →
  Developer → Install Attribution card (§11, UISPEC S6.5) via
  `getStoredInstallReferrer()` / `describeCampaign()`. Outcomes log to
  the App Log under the `AD_TRACK` tag.

## 15B. Parent-engagement notifications (R-19) — removed

Removed in v2.49 (2026-11-20; features doc P36). In version 1.2.0 the
reminders reached 60% of installs, but about 1% were tapped, and parents
whose phones received them used the app no more than parents who received
none.

- Deleted: `lib/notifications/` (engine, messages, scheduler, state,
  analytics and their tests), `components/NotificationCard.tsx`, the
  Developer "Parent Notifications" QA control, and the `AppContext` hooks
  that called the scheduler on foreground, child-session start and session
  end.
- Dependencies dropped: `expo-notifications` (and its config plugin) and
  `expo-speech`. The app no longer declares the notification permission.
- **Upgrades:** reminders an older version scheduled are not cancelled by
  code (the library that could cancel them is gone). Android drops an app's
  pending alarms when the app is updated, and nothing reschedules them, so
  they do not fire. This no longer applies to 1.2.0: 2.0 is another app (§1)
  and does not update it.
- The `cr-notifications` events and the `notification_plays` counter are no
  longer produced; data already reported is unaffected.
- The parent notification badge (features doc P19) is an in-app indicator,
  not a push notification, and is not built.
- **Leftovers still in the code** (none of them runs a notification):
  - The install record still carries `read_aloud {onboarding_plays,
    notification_plays}` on every flush, read from
    `@cr_read_aloud_counts_v1` (§15.5): zeros on a new install, the stored
    counts on an install that counted plays under an earlier version.

---

## 16. Native module — `InstalledApp` (Kotlin)

**Scope: app.**

`modules/installed-app/android/src/main/java/expo/modules/installedapp/InstalledAppModule.kt`
(module name `InstalledApp`). It has exactly three functions:

| Function | Returns | Notes |
|----------|---------|-------|
| `getInstallerPackageName()` | `String?` | `PackageManager.getInstallSourceInfo()` on API 30+, `getInstallerPackageName()` on older. JS wrapper `getInstallSource()` classifies it to `'play'` (`com.android.vending` / `com.google.android.feedback`) / `'sideload'` / `'unknown'`. |
| `getInstallReferrer()` async | `{installReferrer, referrerClickTimestampSeconds, installBeginTimestampSeconds}` \| null | Binds the Play `InstallReferrerClient` once and reads the referrer details; null when Play has none (sideload / Expo Go) or the service is unavailable (§15A.4). |
| `decryptMetaReferrer(dataHex, nonceHex, keyHex)` | `String?` | AES-256-GCM decryption of the Meta encrypted campaign payload; null on bad key/ciphertext (§15A.4). |

`getApkPath`, `saveFileToDownloads`, `findFileInDownloads` and
`listZipsInDownloads`, listed here in earlier versions, are not in the
module and nothing calls them.

iOS does not include this module (`expo-module.config.json` lists
`android` only). Callers do not need their own platform check: the JS
wrapper `modules/installed-app/index.ts` loads the module with
`requireOptionalNativeModule` and checks `Platform.OS` itself. Off Android,
or when the module is missing (Expo Go), `getInstallerPackageName()`,
`getNativeInstallReferrer()` and `decryptMetaReferrerNative()` return
`null` and `getInstallSource()` returns `'unknown'`. None of the wrapper
functions throws. The Play referrer client comes from the Gradle dependency
`com.android.installreferrer:installreferrer:2.2`.

## 16A. Native module — `Skan` (Swift, iOS-only)

**Scope: app.**

`modules/skan/ios/SkanModule.swift`:

| Function | Returns | Notes |
|----------|---------|-------|
| `updateConversionValue(fine, coarse, lockWindow)` async | `Boolean` | `SKAdNetwork.updatePostbackConversionValue` — iOS 16.1+ with coarse value (`low`/`medium`/`high`) + lock window; iOS 15.4+ fine-only; older falls back to `updateConversionValue`. |

Android / web / Expo Go do not include this module; the JS wrapper
(`modules/skan/index.ts`) uses `requireOptionalNativeModule` and resolves
`false` when unavailable. See §15A.3 for the conversion-value schema.

## 17. Performance budgets

| Operation | Target (mid-range Android) |
|-----------|----------------------------|
| Cold boot to profile picker | ≤ 2.0 s |
| Profile picker tap to home | ≤ 0.5 s |
| Home tap to game playable | ≤ 5.0 s from local cache |

## 17A. UI string table — `lib/i18n/`

**Scope: app.**

`t(key, params)` / `tn(key, n, params)` over `strings/en.json` (source of
truth) and the per-language tables `strings/{englishwestafrican,igbo,hausa,
yoruba,bangla,french}.json`. Locale = the study variant's langCode when
`lib/study.ts getStudyVariant()` resolves one from `expo.extra.study`
(only study builds set it; see the `study/world-bank` branch), `en`
otherwise — never the device locale. `{param}` substitution; plurals via
`key_one`/`key_other`; missing key → English → key. Each table is one flat
JSON object of dotted keys; every new or changed English string follows
the wording rules in UISPEC S8.8 (short, concise, words that translate
well). `en.json` has **140 keys** and so does every
other table. The full fallback rules, as built (`lib/i18n/index.ts`):

- A key that is missing **or an empty string** in the active table falls
  back to the English value, and if English has none, to the key itself.
- A study variant whose `lang` has no table uses `en`.
- `tn(key, n)` picks `key_one` when `n === 1` and `key_other` otherwise; if
  that suffixed key is in neither table it falls back to the bare `key`. It
  always supplies `{n}` as a parameter.
- A `{param}` with no matching parameter is left in the text as written.

Keyed surfaces:
profile picker, child home, parent home, Settings (non-developer),
`OfflineSetup`, `ErrorFallback`, `+not-found`, webview loading/error and
the cache-inventory group labels (`lib/cacheInventory.ts`). The Developer
section and dev alerts stay literal English.

**Interface text audit (features doc P4, v2.50).** Strings a parent
reads outside the Developer section come from `en.json`, reworded to
the rules in UISPEC S8.8, with the exceptions listed under Known deviations
in UISPEC S8.8 (the "None" row, the "Alternative manifests" heading and
status lines, the "Missing or broken assets" and "Alternative manifest
changed" alerts, the web fallback screen, and the camera permission text in
`app.json`). Strings that were hard-coded moved into the table:
the language screen and its popups (`lang.*`), the first-run no-internet
screen (`offline.*`), the avatar screen (`avatar.*`), the language-change
confirmation in `lib/manifestSlots.ts` (which no longer names either
language), and the download and language-change errors thrown by
`AppContext` (the technical detail goes to the app log instead). One
sentence, `common.connect` / `common.connectShort`, replaces seven
different internet messages. `lib/titles.ts` `contentTitle` gives the name
shown for a game or book in Settings.

`lib/__tests__/i18n.test.ts` fails on any key missing or empty in a language
table, and on any English string that uses a word the rules drop ("Lit
Coach", "pre-loaded" or "preloaded", "content", "apps", "avatar",
"onboarding", "synced", "primary", "secondary", "min", "Retry", "Abort"),
or that has "Are you sure?" followed by more text. The match ignores case.

**Non-English tables are stale.** Where the English changed, the six other
tables now hold the new English text until they are retranslated; where it
did not change they keep their earlier, unreviewed translation. A study
build in one of those languages would therefore show a mix. Measured
2026-11-30: `englishwestafrican.json` is identical to `en.json` on all 139
keys, and in each of the other five tables roughly 75% of the values are
still the English text (identical to `en.json`: bangla 102, french 105,
hausa 107, yoruba 107, igbo 108 of 139). They must be
retranslated from `en.json` before the next study build.

## 18. Error handling rules

- Every async operation that touches the filesystem or network has a `try/catch`.
- User-facing failures use `Alert.alert` (mobile) or the in-page error
  surface (web).
- All errors are appended to `appLog` via `lib/appLog.ts` so the
  Developer → App Log section can show them.
- Onboarding errors are non-fatal and recoverable — the wizard always
  offers a Retry / Skip path.
- **Data pipeline ingestion never throws into the WebView message handler.**
  `ingestCrEvent` / `flushContainerProfile` catch everything internally and
  log to `appLog` under the `CR_EVENT` tag (`appLog` also prints each line
  to the console as `[CR:<tag>] …`); `ingestCrEvent` returns a result
  object. When Data Sync Debug is on, ingest also logs the full payload and
  shows an `Alert` for a rejected payload or a failed apply (not on web). A malformed or hostile `cr_event` can never crash the player or
  break the bridge.
- **Native view commands are guarded against unmount.** React Native throws
  synchronously (`dispatchViewManagerCommand: found null reactTag`, the
  1.2.0 Crashlytics issue) when `injectJavaScript` / `reload` / `goBack` or
  `scrollTo` reaches a view whose native node is already released — e.g. a
  delayed inject firing after the WebView screen unmounted. `app/webview.tsx`
  routes every such command through `withWebView` / `injectJs`, which skip
  once a `mountedRef` is false and catch anything else (logged as
  `WV_WARN`); `OnboardingJourney.scrollTop` wraps its deferred `scrollTo` in
  a try/catch for the same reason.

## 19. Out of scope for this DEVSPEC

- Game internals (those are upstream).
- Curriculum / pedagogy design (those are upstream).
- Cloud sync of a learner's progress or content between devices (PRD
  non-goal). Usage reporting to Firestore (§15) is one-way and is in scope.

## 20. Change log

- 2026-09-11 — Claude Code — Bump to v2.25: §6.9 Tokens tab — the empty-name validation error on Create token is shown as red inline text (`#tk-create-error`, `role="alert"`) directly right of the button, refocuses the name field and clears on typing, replacing the easily missed bottom-of-window toast.
- 2026-09-09 — Claude Code — Bump to v2.24: §6.9 admin tab list gains the **Tokens** tab entry, documenting the one-time token reveal dialog and its Copy button feedback (green "✓ Copied!" label plus a live-region status line, toast stacked above the modal overlay, `execCommand('copy')` fallback, and select-the-token failure guidance).
- 2026-09-08 — Claude Code — Bump to v2.23: §6.9 auth — the OAuth callback restarts sign-in (302 to `/admin/auth/login`) on a state mismatch or a Google `invalid_grant` for a replayed authorization code instead of returning 400/500; §6.9f compute bullet records Cloud Run sizing (1 vCPU, 2 GiB, concurrency 80, 0–3 instances) and the admin-UI request bursts that motivate it after the 2026-09-08 “no available instance” aborts.
- 2026-09-07 — Claude Code — Bump to v2.22: §6.9e documents PUBLIC publish job ownership and cross-process coalescing, and fixes the coalescing check to compare the request moment and `public_finished_at` on the database clock only (the application clock was previously mixed in, so a database clock a few ms ahead skipped a publish requested right after the previous finish and returned the stale summary); §6.9f notes that `scripts/deploy-cms.sh` aborts before deploying when Cloud Build fails.
- 2026-09-07 — Claude Code — Bump to v2.21: documented the per-user auto-add manifest (`allowlist.autoAddManifest`, Allowlist tab selector) and fixed the MCP `upload_language_pack` tool to append the uploaded tile to the token owner's auto-add manifest through the new shared `server/autoAddManifest.ts` helper (also used by `POST /api/content/lang`); the tool response now carries `autoAdded` and `autoAddManifestId`.
- 2026-09-06 — Claude Code — Bump to v2.20: onboarding intro video moved off YouTube to a self-hosted MP4 (§5.5 rewritten around `expo-video`, `INTRO_VIDEO_KEY`, and player-event → session mapping; §1 adds `expo-video`); §6.9e documents the hand-managed, publisher-untouched `media/` prefix and `scripts/upload-public-media.ts` (versioned immutable keys, CDN verification); §6.3 and the §6.9e artifact list mark `/api/video-embed` and `static/video-embed.html` as legacy.
- 2026-09-06 — Claude Code — Bump to v2.19: CMS hosting moved from Replit to Google Cloud. §1 Server row names Cloud Run / Cloud SQL / Cloud Storage; §6.9 object storage rewritten around three backends (GCS, legacy Replit, explicit local) with the `CMS_DEPLOYMENT=production` marker and fail-closed production resolution; §6.9d states the schema-change rule (schema.ts + idempotent `ensureSchemaUpgrades` step, manual `db:push`); new §6.9f documents compute, data, configuration contract, identity, health/readiness endpoints, graceful shutdown, pool limits, UTC timestamp binding, and local development; octet-stream rationale and `FIREBASE_SERVICE_ACCOUNT` wording de-Replit'd.
- 2026-08-25 — Agent — Bump to v2.18: defined R-21 delivery reconciliation: PostgreSQL source of truth, targeted/full queue ordering, completion/revision guarantee, durable recovery, status payload, fresh-full retry semantics, and the single authenticated-shell poller.
- 2026-08-20 — Replit Agent — Bump to v2.15: CMS browser sessions moved from process memory to PostgreSQL with a 12-hour rolling idle limit, seven-day absolute cap, per-request allowlist/role revalidation, race-safe bounded revocation tombstones, and a central browser reauthentication state.
- 2026-07-28 — Replit Agent — Bump to v2.10: added §15A.4 (install attribution, R-20) — one-time Play Install Referrer capture in `lib/installReferrer.ts` (capture-once with persisted `InstallReferrerRecord`, google/meta/organic/other classification, Meta AES-256-GCM campaign decryption via build-time `EXPO_PUBLIC_META_INSTALL_REFERRER_DECRYPTION_KEY` with late-key in-place retry, `absent`/`unavailable` graceful statuses, `AD_TRACK` logging); §3.1 adds `@cr_install_referrer_v1`; §15.5 profile flush adds `install_source` + flattened `install_referrer`; §11 Developer "Install Source" label replaced by the Install Attribution read-only card; §16 InstalledApp table adds `getInstallReferrer()` + `decryptMetaReferrer(...)` and documents the `getInstallSource()` classification; §2 diagram/lib list updated. Trace target bumped to PRD v1.18 (R-01…R-20).
- 2026-07-29 — Replit Agent — Bump to v2.11: content demotion documented (admin CMS + MCP). §6.9 routes add staff-only `POST /api/content/:id/demote` (production→development flip clearing `promotedBy`/`promotedAt`, engine→core+lang and core→lang cascade, `?dryRun=1` impact preview); Auth+roles paragraph adds staff demote permission; Admin UI paragraph adds the demote control with dry-run cascade confirmation; MCP tool list adds `demote_content({ itemId, dryRun? })` mirroring the same `demoteContentItem` code path.
- 2026-07-25 — Replit Agent — Bump to v2.8: per-file content delivery (no on-device unzip). §6.5 rewritten around `lib/packDownload.ts` `downloadGamePackFiles` (packId-gated per-file fetch with 6-way concurrency, exact-size resume skip, 3-attempt exponential backoff, finalize verify of size+md5 with one self-heal pass, on-device `patchGameHtml` on the pack's `indexRel`, core marker now stores `pack:<packId>`); the client ZIP download/extract functions (`downloadGameForOffline`, `extractStandaloneZip`) are removed — fflate survives on-device only in the §12–13 share/sideload bundle path; §6.4 `zips[]` gains `packId?` (server manifest always sets it; manifests without it fail loudly); new §6.9a documents `server/packStore.ts` (lazy single-flight extraction to `.data/pack-cache/<id>-v<ver>-hp<PACK_PATCH_VERSION>` with atomic rename, server-side static rewrites `rewriteHtmlRootPaths` + webpack publicPath patch, `.cr-pack.json` manifest with per-file md5/sha256, object-storage pack persistence under `packs/<itemId>/hp<ver>/` for deploy durability, warm-on-upload + delete-on-remove); §6.9 routes add `GET /api/content/pack/:id/manifest` and `GET /api/content/pack/:id/file/*splat` (immutable 1-year cache) with `/api/content/zip/:id` retained for tooling; §6.7 notes the webpack patch moved server-side for this path; §2 diagram, §5.6 Finish setup wording, §6.3 and §14 fallback note updated accordingly.
- 2026-07-24 — Replit Agent — Bump to v2.7: child-only play tracking + parent/child usage split. §3.1 adds `@cr_child_play_seconds_v1`, `@cr_child_sessions_v1`, and `@cr_child_usage_by_day_v1` (child-only day map that solely drives `habit_4_days_week`); §15.5 profile fields `total_usage_seconds`/`total_usage_sessions` replaced by `parent_usage_seconds`/`parent_usage_sessions` (container total minus child share, clamped ≥ 0) and `child_usage_seconds`/`child_usage_sessions`, with child session-counting rules added; §15A.1 milestone table + call sites reworded — the time/session/habit thresholds now evaluate the child-only aggregates (10-second interval and `noteChildSessionStart` pass child data; `noteAppSessionStart` no longer feeds milestones); trace target bumped to PRD v1.15.
- 2026-05-18 — Replit Agent — Bundle format → v2 (`primaryLanguage` / `secondaryLanguage` in manifest, with v1 derived-ordering fallback); document MediaScanner trigger in `findFileInDownloads` / `listZipsInDownloads`; rewrite §5.3 `runImportFromUri` to drop the duplicate manifest read and document v1/v2 language restoration plus the importing-phase header switch.
- 2026-05-21 — Replit Agent — §5.1 classifier rewritten to use `installSource !== 'play'` with a post-render fallback effect; §5.2 rewritten to remove the on-mount auto-scan (`scanForBundleInGrantedDir` retained as dead code) and document the prompt-only sideload step with skip-confirm Alert; §5.3 documents synchronous `setIsImporting(true)` ordering, `succeeded`-guarded `finally`, and the `@cr_pending_import_uri_v1` pre-picker breadcrumb + resume; §3.1 adds `@cr_pending_import_uri_v1`; §6.1 documents `languageInEnglishName` and the zip/icon/row invariant; §6.2 notes 62 packs in v1.1 with appId stability for `english` (0) + `zulu` (1); new §6A covers the locale-aware shortlist (lib/localeLanguages.json, useSuggestedLanguages, MAX_SUGGESTED=10, 4-picker parity, web/null-region hide-rule, test harness).
- 2026-05-25 — Replit Agent — Bump to v1.2: §3.2 filesystem layout adds the 3-tier `.cr-complete-v9.<bookSlug>.<langCode>` sentinel; §6.1 inputs list adds the `<engine>-book-<slug>.zip` and `<engine>-book-<slug>-lang-<code>.zip` ZIP patterns plus the `{book}` urlTemplate placeholder, deprecation note on `standalone.config.json`, and the `scripts/fetch-book-icons.js` operator helper; §6.2 generator rewritten for 3-tier pairing with `bookLang → book → lang` regex ordering, appId key `(engine, bookSlug ?? "", langCode)`, 186-tile inventory, and operator notes on `gh-push.js` auto-include + CRWP recompression; §6.4 schema adds `engine`, `bookSlug?`, `langCode`, `languageInEnglishName?`, `languageDisplayName?`, `languageDisplayNameNative?`, `appIconUrl?` and reshapes `zips[]` to `{name, filename, size}` with ordering contract; §6.5 download rewritten to extract-in-order and write engine-core → per-book → per-(book,lang) sentinels last-to-cache-hit-first; new §6.5.1 documents the mid-session backfill effect (`<lang>|<sorted appIds>` dedup key, OFFLINE_LANGS_KEY drop-and-re-run on missing tiles); §10 WebView rewritten to document the header-less + floating-back-button layout, light StatusBar, error/web-fallback toolbar exception, and removal of the `!isExpoGo` guard for `file://` loads.

- 2026-06-14 — Replit Agent — §15.4 dedup: summaries are added to the `@cr_processed_payload_ids_v1` ring only after the Firestore transaction commits; a failed transaction returns `status: 'failed'` and is left un-marked so a replay re-applies it exactly once (prevents permanent aggregate loss).
- 2026-06-30 — Replit Agent — Bump to v1.4: server is now a stateful content CMS. §6.3 rewritten — `/api/manifest` is assembled on demand from Postgres via `server/contentStore.ts` (channel-filtered production/development), ZIP/icon URLs point at `/api/content/zip|icon/:id` object-storage routes, `/api/games` legacy shape + `/games`→`/admin` redirect documented; §6.4 schema `zips[]` changed from `{name, filename, size}` to `{name, url, size}` (bundled fallback keeps `filename`); new §6.9 documents the Postgres data model, contentStore manifest assembly + dev-version cleanup, content upload/download/promote routes, object storage backends, Google-auth roles/allowlist, the `/admin` UI, and the `/mcp` interface; §2 diagram + §4 boot + §14 fallback updated for the DB-assembled channel-aware manifest; §11 Settings adds the "Show Development Content" developer switch (`@cr_show_dev_content_v1`, `_dev` cache keys).
- 2026-06-14 — Replit Agent — Bump to v1.3: GA4 removed. §1 stack table adds the RN-Firebase data-reporting row (EAS/dev-client requirement + Expo Go/web capability gate); §2 architecture diagram swaps the GA4 box for on-device Firestore → online Firestore → BigQuery and replaces `analytics` with `crEvents` in the lib list; §3.1 adds `@cr_processed_payload_ids_v1` and a note that the three usage keys are now also flushed to Firestore; §11 Settings renames "Analytics Debug" → "Data Sync Debug" and adds the read-only Data Pipeline status block; §14 drops the `started_in_offline_mode` event; §15 rewritten from "Analytics (R-09)" to "Data reporting pipeline (R-09, R-13, R-14)" (envelope contract, `lib/crEvents/` modules, Firestore data model, dedup, `cr-parent-container` usage flush with rolling 7-day window, capability gate); §18 adds the "ingestion never throws into the WebView handler" rule.
- 2026-07-01 — Replit Agent — Preview iframe now passes engine urlTemplate query (cr_book/cr_lang).
- 2026-07-04 — Replit Agent — Bump to v1.6: onboarding is now a three-step machine (no `secondary` step). §5 state-machine diagram/preamble rewritten; §5.1 adds the "Continue"-button rename and the `autoStartedRef`-guarded build-time default auto-advance; §5.4 retitled "build-time default languages, primary, confirm" — documents `defaultLanguages.config.json` + `lib/defaultLanguages.ts` (`resolveDefaultLanguages`, manifest validation + fallbacks), the picker-skip auto path, the `autoOnboarding` header rewording, and the shared `runDownload(p, s)` callback; §2 architecture file map adds `lib/defaultLanguages` + `defaultLanguages.config.json`; §6A/§6A.3 scoped to onboarding-primary-only (three picker locations, onboarding has no secondary picker); trace target bumped to PRD v1.5 / R-16.
- 2026-07-06 — Replit Agent — Bump to v1.8: container usage reporting consolidated into ONE per-install `user_profiles` record. §3.1 storage-key table: `@cr_usage_by_day_v1`→`@cr_usage_by_day_v2` (`{seconds, sessions}`), `@cr_app_usage_v1` value gains `sessions`, added `@cr_total_sessions_v1`/`@cr_date_of_install_v1`/`@cr_country_installed_v1`/`@cr_onboarding_level_v1`, and the usage-keys note points at the profile record; §15.2 `emit.ts`/`index.ts` renamed from `flushContainerUsage` to `flushContainerProfile`/`flushContainerProfileIfStale`; §15.3 adds the `user_profiles` collection (top-level fields, full-replace, doc ID = `cr_user_id`) and notes the container no longer writes a `cr-parent-container` summary; §15.4 adds the "profiles have no dedup" rule; §15.5 rewritten from the rolling-7-day `summary_data` aggregate to the full profile (identity/onboarding/cumulative usage incl. sessions + full-history `usage_by_date` + `ftm_max_level_completed`), ref-based `buildProfileContext` assembly, session-counting rules, and the onboarding-completion flush trigger; trace target bumped to PRD v1.7.
- 2026-07-04 — Replit Agent — Bump to v1.7: onboarding state machine gains a fourth `journey` step and content now downloads in the background. §5 preamble/diagram rewritten (`runDownload` transitions to `journey` + fire-and-forget `startBackgroundDownload`; `markOnboarded` fires from the journey end, not `runDownload`); §5.4 reworked so `confirm` is manual-path-only (auto path skips picker AND confirm straight to `journey`) and `runDownload` no longer downloads inline or drives the inline `OfflineSetup`; new §5.5 documents the 5-screen journey, the `useSegments`-based OfflineSetup suppression, the read-aloud engine (`useReadAloud` + `onboardingNarration` + `ReadAloudText`), and the child-avatar persistence (`lib/avatars`); §2 architecture map adds `OnboardingJourney`/`ReadAloudText`/`useReadAloud`/`onboardingNarration`/`avatars` + narration/avatar assets; §3.1 adds `@cr_child_avatar_v1` and `@cr_reminders_enabled_v1` keys; trace target bumped to PRD v1.6 / R-17.
- 2026-07-07 — Replit Agent — Bump to v1.9: document the Firestore security-rules / auth model that gates the reporting pipeline. New §15.7 (anonymous-auth `request.auth != null` gate; every written collection MUST have an explicit `allow read, write` rule and transactions need `read` too; the three allowed collections; the "new collection requires a new rule or writes get `permission-denied`" contract — the exact `user_profiles`-missing-rule incident; `firestore.rules` at the repo root is the documentation-only source of truth published manually in the console; `FIREBASE_SERVICE_ACCOUNT` is Admin-SDK dev tooling only, bypasses rules, never shipped); §15.2 notes profile-transaction failures now log the concrete Firebase cause via `firestore.ts` (`AUTH ERR`/`TXN ERR <collection> <code>`) instead of being swallowed.
- 2026-07-10 — Replit Agent — Bump to v2.0: onboarding aligned to the flowchart. §5 preamble/diagram rewritten as a three-step machine with an "Online?" gate and a mandatory Finish setup terminus; §5.1 documents the picker "Continue"→`runDownload` direct call (confirm step removed), the "You need to be online to continue" pause (nothing persisted; relaunch restarts onboarding), and deep-link `?lang=`/`?secondary=` auto-advance; §5.2 rewritten as the "Load language pack file?" yes/no prompt (no skip Alert; Yes→picker→journey with background import; interrupted-import resume re-enters the journey); §5.3 import errors surface on Finish setup via `setDownloadError` + `handleJourneyRetry` (no blocking Alert), importing-phase hand-off scoped to the pre-picker window; §5.4 retitled "build-time default & deep-link languages, primary" — `sizeBreakdown`/confirm screen removed, "Import from another device" documented as a journey-merging path; §5.5 documents the mandatory Finish setup screen (inline `OfflineSetup`, live progress for download AND import, `contentReady` gate + ~700 ms hold before `markOnboarded()` + `router.replace('/')`).
- 2026-07-13 — Replit Agent — Bump to v2.1: online onboarding content setup is now fully deferred to Finish setup (nothing downloads/extracts during the journey). §5 preamble/diagram rewritten — `runDownload` only records `pendingLangsRef` + enters the journey; `startBackgroundDownload` replaced by `runContentSetup` (download → self-healing extract, `settingUpRef`-guarded) fired from `handleJourneyFinish` on the online path, while the sideload import still runs behind the journey and owns `contentReady`; §5.1/§5.4 "Continue"/auto-advance reworded to "records language, no download during journey"; §5.5 Finish setup rewritten around `runContentSetup` (Retry re-runs it, not `startBackgroundDownload`), the Promise-screen intro video (YouTube Error-153 `WebView` workaround) and interactive Commitment choice documented, and the read-aloud engine rewritten to the ref+pub/sub word index (`subscribeWordIndex`/`getWordIndex` via `useSyncExternalStore`) with module-scope button primitives — the single-tap fix; §6.9 adds "Seeding production content" (`scripts/seed-prod-content.mjs`: resumable checkpoint, phased cores→books→langs, `FORCE`/`DRYRUN`, fixes the empty `/admin` + false offline-gate from a zero-content prod catalog); trace target bumped to PRD v1.9.
- 2026-07-14 — Replit Agent — Bump to v2.2: (1) intro video — §5.5 Promise screen rewritten around the genuine backend embed page (`getVideoEmbedPageUrl()` → `GET /api/video-embed?v=`, fixes YouTube Error 152; `onError`/`onHttpError` poster fallback) and §6.3 documents the new public `/api/video-embed` route (whitelist-sanitized `?v=`, iframe origin built in browser JS from `location.origin`); (2) face recognition removed — §7 rewritten (Child goes straight to /home, §7.1 is now the one-time legacy face-data cleanup keyed by `@cr_face_cleanup_done_v1`, §7.2 tracking is per-device), §1 drops `expo-camera`/`expo-image-manipulator`, §2 file tree drops FaceCapture/faceProfiles, storage-key table drops the two face keys, §11 drops the Profiles section and Face Recognition switch, plus a §6.2 icon guard (real PNG magic bytes, ≤256 px, ≤120 KB, build fails listing offenders); (3) Block Outside Traffic default flipped OFF — storage-key row, §10 (diagnostic-tool paragraph) and §11 switch note updated.
- 2026-07-21 — Replit Agent — Bump to v2.4: ad attribution rewired to run with NO advertising identifiers (full attribution SDKs stay compatible with the "appeals to children" declaration as long as no persistent advertising identifier is ever collected or transmitted). §15A.2 rewritten — no ATT prompt anywhere (`expo-tracking-transparency` removed), FB SDK boots with `setDataProcessingOptions(['LDU'])` before init and unconditional `setAdvertiserTrackingEnabled(false)` / `setAdvertiserIDCollectionEnabled(false)` (no re-enable path), Android blocks `com.google.android.gms.permission.AD_ID` via `android.blockedPermissions`, Google Ads measurement is modeled conversions; new §15A.3 documents SKAdNetwork conversion values (Info.plist `SKAdNetworkItems` for Meta + Google, local `modules/skan` bridge to `updatePostbackConversionValue`, nine-milestone fine/coarse schema, monotonic `@cr_skan_value_v1` high-water mark); new §16A documents the Skan native module; §3.1 adds `@cr_skan_value_v1`; trace target bumped to PRD v1.12.
- 2026-07-23 — Replit Agent — Bump to v2.6: §1 Bundle ID row updated — bundle identifier renamed from the previous `com.`-prefixed identifier to `org.curiouslearningparent.app` (app.json `android.package` + `ios.bundleIdentifier`; deep-link scheme unchanged); trace target bumped to PRD v1.14.
- 2026-07-23 — Replit Agent — Bump to v2.5: added §15B (parent-engagement notifications, R-19) — 59-message library (§15B.1), Category A adaptive pre-session reminders with lapse sequence + 7-day rolling plan (§15B.2), Category B post-session follow-ups with B-MIL > B-STK > B-GEN priority, B-EXT pairing and quiet hours (§15B.3), permission-gated scheduler with pending-ledger delivery reconciliation (§15B.4), NotificationCard tap-to-in-app-card with expo-speech read-aloud (§15B.5), AppContext wiring + `cr-notifications` crEvents analytics (§15B.6); §2 architecture map adds `NotificationCard` + `lib/notifications/*`; §3.1 adds `@cr_notifications_v1` and `@cr_notifications_pending_v1`; trace target bumped to PRD v1.13 (R-01…R-19).
- 2026-07-14 — Replit Agent — Bump to v2.3: added §15A (ad-conversion milestone tracking, R-18) — nine-milestone engine in `lib/milestones.ts` (thresholds table incl. the rolling 7-day `hasFourDaysInAnyWeek` habit window, once-per-install fired flags in `@cr_ad_milestones_v1` with serialised evaluation, AppContext/webview call sites) and the `lib/adAttribution.ts` SDK layer (Firebase Analytics + Facebook SDK dual logging, offline queueing, web/Expo Go inertness, Meta placeholder-app-id gating, iOS ATT prompt before advertiser tracking); §2 lib list adds `milestones`/`adAttribution`; §3.1 adds the `@cr_ad_milestones_v1` key; §11 Developer section adds the Ad Conversion Milestones read-only block + QA reset; trace target bumped to PRD v1.11 (R-01…R-18).
- 2026-07-27 — Replit Agent — Bump to v2.9: device-sharing/sideload removed and replaced by APK-preloaded content. §5 onboarding rewritten as a two-step machine (`primary`, `journey`) — sideload-scan step, `runImportFromUri`, pending-import breadcrumb and "Import from another device" footer deleted; new §5.2 documents Android onboarding-level persistence/resume (`@cr_onboarding_level_v1`, `JOURNEY_LEVEL_TO_STEP`, resumed-journey language pickup) and new §5.3 the fully-offline onboarding exception (`defaultPrimaryBundled`); §§12–13 replaced by the new §12 APK-preloaded content (baker script `scripts/bake-bundled-content.ts` + `preloadedLanguages`, prebuild plugin `plugins/withBundledContent.js`, runtime `lib/bundledContent.ts` with `isBundledCurrentForApp`/`buildBundledUri`/`isLanguageFullyBundled`, downloaded-OR-baked readiness rule, zero-copy `file:///android_asset` loading); §1 fflate marked server-side only; §3.1 drops `@cr_share_dir_uri_v1`/`@cr_pending_import_uri_v1`/`@cr_cached_bundle_v1`; §3.2 drops `bundle-staging/`; §6.5/§6.7 bundle-import references cleaned up; §11 settings drops the Share row and corrects App Log share to the RN `Share` API; §17 drops the bundle-pack budget row; §2 diagram updated. Trace target bumped to PRD v1.17.
- 2026-08-10 — Agent — Bump to v2.12: documented the static-manifest pipeline end-to-end and the CMS Manifests/Languages tabs — §6.5 adds the `packs:<ids>` completion-marker signature and `isGameCachedCurrent` pack-signature download gating plus the load-bearing `registerAppLayouts` MERGE (never-replace) registry semantics; §6.9 data model adds the `manifests` table + `languages.description`, the Admin UI paragraph is restructured into the five tabs (Inventory/Manifests/Languages/Upload/Allowlist), the MCP list adds `list_manifests`/`get_manifest`/`update_manifest` and the unknown-lang-code upload rejection (web + MCP), the pack file route documents the `text/html`→`application/octet-stream` platform-injection rationale, and the prod seeder gains bounded-concurrency + retry/backoff detail; new §6.9b (manifest CRUD/validation dry-run/advisory-locked+deduped staff-only seeding + `(type, langCode)` partial unique index), §6.9c (canonical Languages tab — immutable code, staff add/edit-without-touching-tagId/languageInEnglishName/delete-at-zero-content, prod/dev counts), §6.9d (`ensureSchemaUpgrades()` startup guard for `languages.description`); new §14.2 (foreground/language-switch refresh triggers, no-op offline/Server-Free) + §14.3 ("Download incomplete" Server-Free surfacing); §5.5 OfflineSetup-suppression note corrected to drop "background download". Trace target bumped to PRD v1.19 · UISPEC v1.17 · TESTSPEC v1.20.
- 2026-08-14 — Agent — Bump to v2.13: post-2026-08-10 CMS drift (manifest checklist, version notes, retention). §6.9 data model adds `content_items.versionNotes`; the manifest-assembly paragraph's "cleanup deletes superseded development versions after re-seeds" claim replaced by a **Version retention** section (uploads keep old versions; explicit staff-only `POST /api/content/cleanup-superseded` with dryRun, single-flight, pin-skipping, DB-first-then-blob deletion); routes add `versionNotes` on the three upload POSTs, `PATCH /api/content/:id/notes` (staff-only notes edit), and the cleanup route; §6.9b documents pin reliability + the "track latest"-plus-retained-versions pinned dropdown; Admin UI: Inventory shows version notes with staff inline editing, Manifests tab rewritten (no seed button; `language` manifests use the Include-checkbox per-language content checklist with session stash, orphan rows, inline per-row Edit + Save, notes-annotated pinned dropdown; `other` manifests keep the ordered entry-list editor), Upload forms gain "Version notes"; MCP tool list adds `update_version_notes` + `versionNotes` upload params. Trace targets bumped to UISPEC v1.18 · TESTSPEC v1.21.
- 2026-08-18 — Agent — Bump to v2.14: documented the static content publishing pipeline in new §6.9e — dev upload → promote → CMS-bucket rebuild → staff Publish to the PUBLIC (Cloudflare R2) bucket with nothing reaching production devices until publish; incremental/checkpointed/single-flighted rebuild debounced after every CMS mutation; rebuild + publish as 202 background jobs with the `/api/admin/static/status` polling endpoint; catalog-diff publish sync with the mutable-artifact purge rules (stable-key icons and always-rewritten catalog purged, pack files immutable/never purged); env-gated R2 backend with per-key Cache-Control TTLs and 30-URL-chunked zone purge (custom-domain-only; r2.dev lacks CORS so web previews fail while native works); `/static/*splat` serving and client-side active-bucket selection ("Use CMS bucket" toggle, PUBLIC-by-default when provisioned) with `resolveContentUrl` re-rooting `static/` URLs at consumption; Admin UI tab list gains **Publish**. Trace targets bumped to PRD v1.20 · UISPEC v1.19 · TESTSPEC v1.22.
- 2026-08-22 — Replit Agent — Bump to v2.16: the onboarding WebView now loads the active bucket's canonical `static/video-embed.html`; the legacy API route returns the same generated wrapper; wrapper-only CSP and body-host suppression remove deployment-injected feedback UI while retaining honest YouTube origin handling, inline/fullscreen playback, and watch-progress reporting. Trace target bumped to TESTSPEC v1.24.
- 2026-08-24 — Agent — Bump to v2.17: documented manifest-first build roles, baked manifest provenance and offline reconstruction, v4 persisted manifest slots with atomic replacement and shared picker behavior, static-first bucket delivery, personal MCP tokens, and the PUBLIC CDN operational contract.
- 2026-09-11 — Agent — Bump to v2.26: secrets leave `.env` — new `scripts/secrets.manifest` is the single env-var→Secret Manager mapping consumed by `scripts/deploy-cms.sh` (Cloud Run `--set-secrets`, now generated) and the new `scripts/with-secrets.sh` (on-demand fetch for local tooling with a `--check` guard exposed as `npm run verify:env`); the Development bullet of the hosting section, the `media/` upload paragraph and the Firestore Admin credential paragraph are rewritten accordingly; `.env` holds identifiers only (`.env.example` added); `FIREBASE_SERVICE_ACCOUNT` becomes secret `cms-firebase-admin-service-account` via `npm run firestore:verify`; new `scripts/ensure-node.sh` pins local npm scripts, the secrets wrapper and the dev console to the `.nvmrc` Node via nvm, with a version backstop in `scripts/verify-install.mjs`; the Firestore dev scripts authenticate with the developer's gcloud login by default and use `FIREBASE_SERVICE_ACCOUNT` only as an optional fallback (`npm run firestore:check` added).
- 2026-09-11 — Agent — Bump to v2.27: added the `EXPO_PUBLIC_FIRESTORE_SYNC=off` build-time kill switch to the §15.6 capability gate (`getReportingDisabledReason()` with reasons build-flag/web/expo-go/native-module-missing; flagged builds never load Firestore or sign in anonymously, log instead of alerting, and are noted as not meeting R-09/R-14); all three `eas.json` profiles set it because `curious-reader-parent` is owned by the retired Replit deployment; tech table row updated. Trace targets: UISPEC v1.24 · TESTSPEC v1.37.
- 2026-09-11 — Agent — Bump to v2.28: `scripts/deploy-cms.sh` now pins `PUBLIC_API_BASE`/`CMS_BUCKET_BASE_URL` to the production CMS URL as a constant (https-only guard, `DEPLOY_CMS_PUBLIC_URL` override) instead of reading `.env`, after two revisions shipped `http://localhost:5000` and broke the OAuth redirect; hosting configuration-contract bullet updated.
- 2026-09-13 — Agent — Bump to v2.29: the two R2 access key ids join their secret keys in Secret Manager (`cms-r2-access-key-id`, `cms-r2-admin-access-key-id`, runtime rows in `scripts/secrets.manifest`); Cloud Run mounts them via `--set-secrets` instead of plain env vars, `.env` keeps only account id, zone id and bucket name, and the upload/CORS commands fetch the full key pair.
- 2026-09-13 — Agent — Bump to v2.30: shared non-secret defaults move into the tracked `.env.defaults`, loaded before an optional gitignored `.env` (`--env-file-if-exists`), so a fresh clone needs no `.env`; `.env.example` removed; the Cloudflare account id and zone id become Secret Manager secrets (`cms-cloudflare-account-id`, `cms-cloudflare-zone-id`) mounted on Cloud Run and fetched by the R2 commands; `verify:env` and the deploy script check both env files.
- 2026-09-13 — Agent — Bump to v2.31: `server:build` no longer routes through `scripts/ensure-node.sh` — the Docker build stage runs it without a `scripts/` directory (Cloud Build 4eb27f2c failed with exit 127); Node-pinning wording updated.
- 2026-09-24 — Claude Code — Bump to v2.32 (merged over v2.31): telemetry v2 — Firestore moves to project `crparent-cms` via a secondary `telemetry` Firebase app (default app stays on `curious-reader-parent` for §15A ads/Crashlytics); §15 rewritten: two collections only (`user_profiles` retired into `summary_data` install/child/app_summary records with `record_type`, `child_id` random-per-profile, per-language app summaries), no transactions (offline-safe full-replace `set()` + `synced_at` serverTimestamp + metadata/attribution stamps on every doc), new §15.4a capped session outbox (5000, prune-oldest, delete-on-server-ack, `dropped_events` counters), §15.5a `daily_usage` events replace the unbounded `usage_by_date` array, new first-party events (onboarding steps/video quartiles/commit/reminders, mirrored ad milestones, read-aloud plays with install-record counters), §15.7 write-only device rules for `crparent-cms`, new §15.8 BigQuery pipeline contract (`analytics.device_summary`/`child_summary`/`app_summary`/`events`); §1 stack row, §3.1 keys (`@cr_session_outbox_v1`, `@cr_dropped_events_v1`, `@cr_child_id_v1`, `@cr_app_summary_state_v1`, `@cr_read_aloud_counts_v1`, `@cr_daily_usage_emitted_v1`) and §11 Data Pipeline block (outbox depth, dropped events) updated to match.
- 2026-09-24 — Claude Code — §15.8 Lit Coach lookup implemented: `POST /api/coach/summaries` (CMS `requireAuth`) via `server/telemetryStore.ts` — Firestore REST + google-auth-library ADC (no firebase-admin), chunked IN queries, per-user install/children/app_summaries buckets; Cloud Run SA needs roles/datastore.viewer on crparent-cms.
- 2026-09-24 — Claude Code — §15.7/§15.8: session docs carry a write-time `expires_at` timestamp for the Firestore TTL policy; Phase-1/Phase-4 project setup scripted under `scripts/telemetry/` with runbook `docs/handoff/telemetry-gcp-runbook.md` (BigQuery `analytics.events` is MERGE-append so TTL deletions never lose history).
- 2026-10-17 — Claude Code — Bump to v2.33: §15.3 `metadata` gains the always-present `app_package` stamp (`expo-application` `applicationId`, `'unknown'` on web); §15.8 all four `analytics.*` tables project `app_package`, with `events.sql` adding the column in place via `ALTER TABLE … ADD COLUMN IF NOT EXISTS`; §18 adds the guarded-native-view-command rule (`withWebView` / `injectJs` + `mountedRef` in `app/webview.tsx`, try/catch around `OnboardingJourney.scrollTop`) fixing the 1.2.0 Crashlytics `found null reactTag` crash; `app.json` `owner` is `curiouslearning` (the EAS project's org).

- 2026-10-17 — Claude Code — Bump to v2.34: §6.1 adds the 3-tier image-reference invariant (every `images/<file>` in a lang pack `text.json` must ship in its book pack; Jest ratchet over `crwp-image-ref-baseline.json`, `npm run crwp:image-baseline`); §6.2 operator notes record the 2026-05-25 recompression pass skipping `crwp-book-chakus-cycle-lang-hausa.zip` (18 dangling `.jpg`/`.png` refs, rewritten to `.webp` in place) and the CMS re-upload/promote/publish path for a repaired lang ZIP.
- 2026-10-21 — Claude Code — Bump to v2.35: §6.1 book packs must hold the union of every language's illustrations (sourcing and conversion rules from upstream `BookContent`), baseline now empty; §6.2 records the 2026-10-21 repair of 32 drifting language packs across 12 books (181 files added, 31 of them animated GIFs with the resulting pack-size growth) and the CMS core-version upload path for a repaired book ZIP.
- 2026-11-15 — Claude Code — Bump to v2.36: ported from `study/world-bank` — §15.8 `synced_at` is a TIMESTAMP read from the exported `{_seconds, _nanoseconds}` object and `writeSessionDocAcked` now stamps `synced_at` on session docs (`events.sql` falls back to the changelog commit time for older builds; nightly setup script updates existing scheduled queries in place); new §17A UI string table (`lib/i18n`, `t()`/`tn()`, English source of truth, locale fixed at build time) with the simplified English copy.
- 2026-11-16 — Claude Code — Bump to v2.37: new §7A child profiles (model, cap of four, unique avatars, remove with `removed_at`, migration of the implicit child, per-child vs per-device state); §3.1 keys `@cr_children_v1`, `@cr_child_stats_v1`, per-child FTM progress; §7 profile entry; §9 child row and per-child chart/progress; new §10.4 `cr_child_id` / `cr_legacy_owner` launch parameters with per-child save data owned by the games (game developer spec); §11 Children section; §15.3 child record `created_at`/`removed_at` and all-children flush; §15.5a `child_daily_usage` event.
- 2026-11-16 — Claude Code — §7A.3/§15.3 parent sessions: an app opened from Parent home counts for the parent, not a child (`audience=parent`, `cr_child_id=parent`, parent `app_summary` records).
- 2026-11-16 — Claude Code — §8 child home header shows the active child's avatar (UISPEC S3).
- 2026-11-16 — Claude Code — Bump to v2.38: new §7B habit tracking (`lib/habit.ts`, per-child and per-phone, fields on the `child` and `install` records); §3.1 `@cr_habit_longest_v1`; §15A.1 `habit_4_days_week` now uses the per-phone habit rule (`everInHabit`); §15.5a `child_daily_usage` docs are stamped with the child they describe.
- 2026-11-16 — Claude Code — §15.8 warehouse columns for multiple learners and habit (`child_summary`, `device_summary`, `app_summary`, `events`); SQL in the repo, schedules not yet re-registered.
- 2026-11-17 — Claude Code — Bump to v2.39: new §15.0 reporting target by build type (main builds → `curious-reader-parent` default app, collections `summary_v2`/`sessions_v2`; study builds → `crparent-cms` secondary app, unchanged); §15.7 documents the second rules file `firestore.main.rules`, the kept 1.2.0 rules, and the session TTL policy now off in both projects; §15.8 documents the per-project warehouse, the parametrised `bq-nightly-setup.sh` and `analytics.legacy_profiles`, and that `POST /api/coach/summaries` now sees study installs only.
- 2026-11-17 — Claude Code — §3.1 and §7A: the per-app usage storage key is `@curious_reader_app_usage`, not `@cr_app_usage_v1` as the spec said; the R-22 migration read the wrong key and dropped per-app totals on upgrade from 1.2.0 (found by an on-device upgrade rehearsal, fixed in `lib/childProfiles.ts`).
- 2026-11-18 — Claude Code — §15.8: fourth export instance `bq-sessions-legacy` in `curious-reader-parent` streams the 1.2.0 app's `user_sessions_data` records to `firestore_export.user_sessions_data_raw_changelog`; no nightly table reads it yet
- 2026-11-18 — Claude Code — Bump to v2.40: §15.8 adds the combined installs view (`installs_all`, `installs_best`) and the cohort layer (`cohorts`, `cohort_list_members`, nightly `cohort_members` at 09:30 UTC) in `curious-reader-parent`, built by `bq-nightly-setup.sh` with `TELEMETRY_COHORTS=1`
- 2026-11-18 — Claude Code — Bump to v2.41: §15.8 adds `analytics.progress_monthly` in `curious-reader-parent`, an insert-only table of each learner's totals at the end of every 30-day month of use, built by `bq-nightly-setup.sh` with `TELEMETRY_PROGRESS_MONTHLY=1`
- 2026-11-19 — Claude Code — Bump to v2.42: new §7C coach QR code (R-24) — `lib/coachQr.ts` `CRP1` text format (contract in `docs/coach-qr-format.md`), `AppContext.getCoachQrText()`, book sessions, and the last-server-acknowledgement stamp; §3.1 adds `@cr_last_server_ack_v1`; §11 the Device ID section shows the coach code.
- 2026-11-19 — Claude Code — Bump to v2.43: §5 onboarding rewritten — the journey is two screens (reminders, first child's avatar), the language step uses the shared `LanguageSelect` screen that Settings also uses and asks for the primary language only, content is acquired when the language is chosen; removed the intro video, social proof and commitment screens, `expo-video`, `lib/onboardingVideoState.ts` and the video/commitment setters; resume levels moved to `lib/onboardingLevels.ts`; §11, §14, §15 wording updated to match.
- 2026-11-19 — Claude Code — Bump to v2.44: new §4.1 design tokens (`constants/colors.ts` palette from the Curious Learning design system, `constants/theme.ts` fonts, spacing, radii and type scale); §4 font gating now loads Fira Sans and Montserrat in place of Inter and Quicksand.
- 2026-11-19 — Claude Code — Bump to v2.45: new §7A.4 child names (`ChildProfile.name`, `cleanChildName`, `renameChildIn`, `childNumber`, never uploaded); §7C adds child field 12 (name as hex UTF-8) and the share-names option; §3.1 adds `@cr_coach_share_names_v1` and `name?` on the profile.
- 2026-11-20 — Claude Code — Bump to v2.46: new §7D Lit Coach (`lib/litCoach.ts` record and link reader, `useCoachArrival` add / refresh / ask-switch rules, `CoachLinkListener`, `expo-camera` scanner without the microphone permission, `lookupCoach` roster client behind `EXPO_PUBLIC_COACH_LOOKUP_URL`, five `lit_coach_*` fields on the install record); §7C visit code gains device field 13 (coach id), moves to My Lit Coach and needs a coach; the names switch moves to Settings.
- 2026-11-20 — Claude Code — Bump to v2.47: §7D.6 rewritten (coach taken once from the Play install referrer onto a phone with no coach, referrer language preselected in onboarding, Android https intent filter for the coach link, host files in `docs/coach-link-site/`, not uploaded); new §7D.7 Send update (`lib/coachUpdate.ts` message builder, `<base>#<CRP1>` update link behind `EXPO_PUBLIC_COACH_UPDATE_LINK_URL`, `findVisitCode`, WhatsApp-then-SMS targets).
- 2026-11-20 — Claude Code — Bump to v2.48: §9 Parent home drops the Overview section and joins the weekly chart and reading progress in one child card with a books row per language (`lib/bookMinutes.ts`, `BOOK_MINUTES_GOAL` 240); §11 drops the Device ID section and puts Developer last.
- 2026-11-20 — Claude Code — Bump to v2.49: §15B parent-engagement notifications withdrawn (`lib/notifications/`, `NotificationCard`, `expo-notifications`, `expo-speech` removed); §5.5 journey is the Choose Avatar screen alone, with the reminder screen, read-aloud (`useReadAloud`, `onboardingNarration`, `ReadAloudText`, `expo-audio`) and `journeyStepForLevel` removed; stored reminder answers and read-aloud counts are still reported.
- 2026-11-23 — Claude Code — Bump to v2.50: §17A interface text audit (hard-coded text moved into `en.json` and reworded, `contentTitle`, a guard test for dropped words, non-English tables marked stale); §7D rewritten for the simpler Reading Coach flow (`CoachDetails` always has id, name and phone; `coachArrival` is add or already-have-one; `withCoach` never replaces; roster lookup, pending and confirmed states, channel preference and `lit_coach_confirmed` removed; WhatsApp first in `messageTargets`).
- 2026-11-25 — Claude Code — Bump to v2.51: §15.3 records that no bundled sub-app sends events (play time and FTM level come only from container summaries), lists the events current builds emit (`onboarding_step` `primary`/`avatar`/`all`, milestones, `daily_usage`, `child_daily_usage`) and the ones only older builds sent; §15.5 and §5.2 drop the removed `reminder` level and `journeyStepForLevel`.
- 2026-11-26 — Claude Code — Bump to v2.52: §15.5 states that the `daily_usage` and `child_daily_usage` emission runs one flush at a time (with each child's emitted day also held in memory), so the flushes that start together at app launch no longer send the same closed day twice.
- 2026-11-28 — Claude Code — Bump to v2.53: §1 adds the app version row: 2.0.0, Android versionCode 6 (the released 1.2.0 is versionCode 5), reported as `container_app_version`.
- 2026-11-29 — Claude Code — Bump to v2.54: checked against the app code and corrected throughout: §1 stack and §2 diagram regenerated; §3 storage keys and on-disk layout completed and three key names corrected; §4 provider order, deep links and screen-lock reset; §5 onboarding as built; §6.4–§6.8 manifest fields, static-first downloads, scoped storage, markers, icon delivery, rate limiting and the real content security policy; §7–§11 time tracking, profiles, coach, Child home, Parent home, WebView and Settings as built; §12 baker and index fields; §14 start-up, Server-Free Mode default, replacement steps and new §14.4 app-to-content-server contract; §15 event fields, flush triggers, known stamp gap, new §15.9 third-party services and §15.10 crash reporting; §16 native functions; §17A string table facts; CMS-only subsections marked "Scope: CMS server".
- 2026-11-29 — Claude Code — Bump to v2.55: eight defects found in the code check fixed in the app and the text brought in line: suggested languages match on any bundled name and the list never repeats a language (§6A); the single avatar's mood follows that child's own play (§7A.3); the Block Outside Traffic caption says Default OFF (§11); reporting stamps are filled from launch (§15); the legacy pack fallback is tried only when the bucket base is the API origin (§14.4); the finalize pass keeps `icon.png` (§6.5).
- 2026-11-29 — Claude Code — Bump to v2.56: Server-Free Mode is off by default (§3, §4, §11, §14); on first run a first language baked into the APK rules, online and offline, and a coach link's language from the Play install referrer applies only when none is baked, after a wait of up to 2 s, then the language screen with that language marked (§5, §7D.6, §15A.4).
- 2026-11-29 — Claude Code — Bump to v2.57: moved to the app-only repository `cl_parents_app_expo`; §6.1 notes that the image-reference ratchet and the pack ZIPs stayed in the source repository. No app behaviour changed.
- 2026-11-30 — Claude Code — Bump to v2.58: removed §3.0, §6.3 and §6.9–§6.9f, which described the CMS server of the source repository `tinsleygalyean/Curious-Learning-Deploy`, leaving each heading with a removal note, and fixed the references to them in §1, §2, §3, §6, §6.2, §6.7, §14.4 and §15.8; §14.4 is unchanged in substance and no app behaviour changed.
- 2026-11-30 — Claude Code — Bump to v2.59: §1 no longer names `expo-blur`, `expo-glass-effect` and `expo-symbols`, which were removed from `package.json` with eight other packages nothing imported, and now gives the reason each of the five unimported packages that remain is kept; no app behaviour changed.
- 2026-11-30 — Claude Code — Bump to v2.60: dropped the notes that `sweepOrphanedContent`, `isLanguageFullyBundled`, `getBundledManifestForRole`, `handleBack` in `app/webview.tsx`, `recordReadAloudPlay` and `ReadAloudContext` exist unused, because they were removed (§3.1, §3.2, §6.5, §10.3, §12, §14.2, §15B; `@cr_read_aloud_counts_v1` is still read by the summary flush), set the §17A string count to 139 after the unused `enrol.*`, `common.continue` and `common.skip` keys were removed, replaced two references to a §18A that does not exist, and made §17A point every new or changed string to the UISPEC S8.8 wording rules; no app behaviour changed.
- 2026-12-01 — Claude Code — Bump to v2.61: the device id and child id are read or created through one shared in-flight call per launch and never handed out unsaved (retry, then fail; a failure is not cached), `loadChildState` no longer caches a failed load, ingest rejects a payload when the id is unavailable, and the summary flush writes no child or child `app_summary` record before child profiles load, reading legacy FTM progress for the first child from the flush context (issue 32; §3.1, §4, §7A.2, §15.2, §15.5).
- 2026-12-02 — Claude Code — v2.61: shortened the Status line to the current version and its latest note, as `CLAUDE.md` now requires; the earlier notes are in this change log; nothing else changed.
- 2026-12-06 — Claude Code — Bump to v2.62: the `child` summary record of a live child now carries `recent_play_dates` (phone-local dates with play time in the last 28 days, today included, newest first, always an array) and `recent_play_as_of` (the phone-local date the list was built), with the visit code's window and played rule; a removed child's record has neither (§15.3) (issue 37).
- 2026-12-07 — Claude Code — Bump to v2.63: visit code child field 10 changed in place, before any release, from a count of book sessions to book seconds for the primary and secondary language (`P+S`, `bookSecondsByLanguage` in `lib/bookMinutes.ts`), keeping the `CRP1` marker, with the decoder refusing the old single number (§7C, §9; `docs/coach-qr-format.md`); every child `app_summary` record now carries a boolean `is_book` (§15.3) (issue 39).
- 2026-12-10 — Claude Code — Bump to v2.64: Expo SDK 54 → 58 (React Native 0.88, React 19.3, Node 22.23.5) and React Native Firebase 22 → 27, whose namespaced API is gone, so `lib/crEvents/firestore.ts`, `lib/crashReporting.ts` and `lib/adAttribution.ts` use the modular API with the same behaviour; §1 records the splash plugin options, R8 kept off in release builds and the remaining patch (issue 44).
- 2026-12-11 — Claude Code — Bump to v2.65: §1 records `expo-build-properties` `android.kotlinVersion` 2.4.0, needed because `firebase-auth` 25 (Firebase Android BoM 35) is built with Kotlin 2.4 and the Kotlin 2.2 default of React Native 0.88 failed to compile `@react-native-firebase/auth` (issue 44).
- 2026-12-15 — Claude Code — Bump to v2.66: §1 gains an iOS row (EAS `production` build, TestFlight through `eas:ios:submit`, `ios.buildNumber`, `ITSAppUsesNonExemptEncryption: false`, what iOS does not have) and the App version row names the iOS `buildNumber`; §15.9 describes `scripts/eas-build-pre-install.mjs`, which writes `GoogleService-Info.plist` from `GOOGLE_SERVICE_INFO_PLIST` on iOS builds and checks its `BUNDLE_ID`, and drops the lockfile rewrite the script no longer does; §10 gives local WebView loads read access to `cr-offline/` on iOS, so downloaded games and books load their files (issue 43).
- 2026-12-16 — Claude — Bump to v2.67: §14 replaces "no retries" with a listing retry: after a failed listing or a fallback global manifest the app requests them again on a 15 s → 300 s back-off and at once on foreground, never in Server-Free Mode, in the background, during start-up or during a slot replacement (`lib/listingRetry.ts`); §5 notes the onboarding offline pause lifts on its own and §6A.1 that the picker languages fill in when that retry succeeds (issue 4).
- 2026-12-17 — Claude — Bump to v2.68: §6A.3 and §5.4 add the line "Connect to the internet to see more languages." (`lang.connectForMore`) under "More languages" while the listing for the active bucket cannot be fetched, outside Server-Free Mode, as agreed with Tinsley in place of listing languages offline; §17A string count 140 (issue 4).
- 2026-12-21 — Ashwin Nair — Bump to v2.69: §5.1 and §5.4 add the `?manifests=` deep link (up to three manifest IDs installed into the first, second and third slots without a picker, unknown IDs skipped, shortlist when none is known) and the offline pause that polls every 5 s and carries on by itself ("Please connect to the internet"); §6A ranks the shortlist by the phone's interface language, then the region or country list, with the country from the time zone and the region from the phone's languages (new `regions`, `regionByLanguage`, `lib/timeZoneCountries.json`); §3 and §14.1 add the third language slot and slot snapshot version 5 (issues 52–57).
- 2026-12-21 — Ashwin Nair — Bump to v2.70: §5, §5.1 and §5.4 make the language screen a tick list for up to three languages with Continue and no download question online (`lib/languageChoices.ts`); §6A.3 drops the per-slot filtering; §7D.6 ticks the referrer language; §8 and §9 remove the home-screen language switch; §11.1 and §14.1 replace the three slot rows with one Languages sheet saved through `planLanguageSave` and a "Your child plays in" choice; §6.5 copies an engine core already on the phone from another language instead of downloading it again.
- 2026-12-21 — Ashwin Nair — Bump to v2.71: §6A.1 lets a Region the parent chose (not a factory `US`/`GB` or a language's home country) decide the country before the time zone (`isChosenLocaleRegion`); §5 and §11.1 add `languageInstallStep` so the download screen reads "Language 2 of 3: Zulu" and the count "Games and books: x of n"; §11.1 lists the chosen languages first in the Settings sheet under "Your languages" (`pinnedFirst`).
- 2026-12-22 — Ashwin Nair — Bump to v2.72: §6A.1 reads the first locale's Region from its language tag (`en-ZA` → ZA), then `languageRegionCode`, then `regionCode` (`localeRegionOf`), because on Xiaomi phones `regionCode` is the MIUI region setting and kept English (South Africa) on an India-region phone suggesting Indian languages.
- 2026-12-22 — Ashwin Nair — Bump to v2.73: §1 replaces "Minimum Android API" with "Supported Android versions": minimum 24, compile 37 and target 36 are now set in `app.json`, with no maximum; §7 shows the still avatar picture and does not load Rive below Android 10, where it crashed the app (issue 17).
- 2026-12-23 — Ashwin Nair — Bump to v2.74: new §7A.5 and storage key `@cr_child_languages_v1` give each child their own playing language (`lib/childLanguages.ts`); §8 brings back the globe on child home, §11.1 sets the language of each child, and §14.1 makes the active slot follow the active child.
- 2026-12-23 — Ashwin Nair — Bump to v2.75: §15.7 replaces the 1.2.0 exception in `curious-reader-parent` with a full lock: `user_sessions_data`, `summary_data` and `user_profiles` deny every read, write and delete, so no anonymous device can see 1.2.0 data and 1.2.0 stops reporting once the rules are published; §15.0 says the old three are locked (issue 72).
- 2026-12-23 — Ashwin Nair — Bump to v2.76: §15.3 adds `tertiary_lang` to the `child` record and reports the Feed The Monster level for the third language as for the first two; §15.8 appends `tertiary_lang` to `analytics.child_summary` (issue 15).
- 2026-12-23 — Ashwin Nair — Bump to v2.77: §10.3 and §10.4 record a Feed The Monster level as soon as the game saves it, and §7.2 and §15.5 send it on the next background flush even within 60 seconds of the last, so a level is reported when the child leaves with the phone's Home or Back (issue 83).
- 2026-12-23 — Ashwin Nair — Bump to v2.78: §4 closes an open game on the return from the background instead of leaving it running under the profile screen, §10.3 removes the page whenever the player is not in focus, and §7.2 and §7A.3 count per-app time only while the game is in focus and the app is in the foreground, always for the child who opened it (`lib/appPlayClock.ts`).
- 2026-12-24 — Ashwin Nair — Bump to v2.79: §7C appends the third language to the visit code (device field 14, child fields 13 and 14), keeping the `CRP1` marker, and §7D.7 says the Send update link carries the same three languages (issue 87).
- 2026-12-24 — Ashwin Nair — Bump to v2.80: §7C writes the third language as a third `+` item beside the first two in device field 4 and child fields 10 and 11, in place of its own fields at the end (device 14, child 13 and 14), before any release and keeping the `CRP1` marker (issue 87).
- 2026-12-28 — Ashwin Nair — Bump to v2.81: §11.1 loses the "Your child plays in" buttons and the `settings.childLanguage` string, and §3 and §7A.5 leave the globe on child home as the only caller of `setChildLanguageSlot` (issue 99).
- 2026-12-28 — Ashwin Nair — Bump to v2.82: §7D.6, §2 and §15.9 add `plugins/withLaunchLinkOnce.js`, which drops an old coach link when Android restores the app and makes the link tapped last the one the app reads (issue 26).
- 2026-12-28 — Ashwin Nair — Bump to v2.83: §4 says `app/+native-intent.tsx` leaves a link to a known screen to `DeepLinkRouter` while the app is running, with the shared rule in `lib/deepLinkRoutes.ts` (issue 102).
- 2026-12-28 — Ashwin Nair — Bump to v2.84: §5.4 and §12 leave every preload role of the Play build empty, let another build name its own preload config in `CR_PRELOAD_CONFIG`, and run the baker at every Android prebuild instead of committing `bundled-content/`; §14.1 downloads a saved pre-loaded language that an update took out of the APK (issue 60).
- 2026-12-29 — Ashwin Nair — Bump to v2.85: §1 gives 2.0 the bundle ID `org.curiouslearning.parent` on Android and iOS, §3, §15.0 and the note on old reminders say 2.0 does not update 1.2.0 or take over its data, and §15.9 says `google-services.json` must hold the new package (issue 58).
- 2026-12-29 — Ashwin Nair — Bump to v2.86: §5.4 makes `https://…/coach?manifests=` the language link to share, because 1.2.0 also claims the app's own scheme, and §7D.6 says which package each link opens, keeps that language link when Android restores the app, and lists the signing keys in the `assetlinks.json` template (issue 61).
- 2026-12-30 — Ashwin Nair — Bump to v2.87: §6A.2 raises `MAX_SUGGESTED` from 10 to 12, and §6.1 and §6A.1 say a language can be listed before its content is live, naming Chichewa, Hadiyyisa, Kambaata, Tembarsa and Maa (issue 91).
- 2026-12-31 — Ashwin Nair — Bump to v2.88: §5.4 installs a `?manifests=` link's one to three languages after a Play Store install (from the referrer) and adds the missing ones on a set-up phone after one question; §7D.3 orders the coach and language popups; §7D.6 keeps an old link's languages without its coach, marked `cr_reopened`, and words the landing page for language links (issue 89).
