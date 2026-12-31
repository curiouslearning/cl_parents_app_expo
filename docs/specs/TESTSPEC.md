# TESTSPEC — Curious Reader

**Status:** v1.96 (§10.36: phone checks of language links) · **Last updated:** 2026-12-31
**Trace targets:** PRD v1.51 · DEVSPEC v2.88 · UISPEC v1.53

This document defines how to verify the requirements in the DEVSPEC and
the acceptance criteria in the UISPEC. It is **derivative** — it never
introduces new behaviour. If a test demands behaviour the DEVSPEC doesn't
specify, fix the DEVSPEC first.

**Execution tags:** `[auto]` marks sections executed under
Jest or a scripted check. `[not automated]` marks sections whose cases are
the intended coverage with no test file behind them.
`[manual/device]` marks release checklists, native-SDK behaviours, and
APK/emulator-only verification. The tag applies to the whole section
unless a subsection explicitly overrides it.

---

## 1. Test inventory

**Scope: app.**

| Layer | Tooling | Where | Run by |
|-------|---------|-------|--------|
| Client unit | Jest 29 + ts-jest (`jest.config.js`, `tsconfig.jest.json`; node environment; `roots` is `lib/`) | `lib/__tests__/*.test.ts` (40 files), `lib/crEvents/__tests__/*.test.ts` (10 files), `lib/milestones.test.ts` | `npm test` (the same as `npm run test:client`); CI |
| Content pack integrity | Not in this repository: the pack ZIPs and the test that read them stayed in the source repository | §3.6a | Wherever the packs are built |
| Suggested-language harness | Plain Node script | `scripts/test-suggested-languages.js` (§3.8) | By hand |
| Manual / device | Checklist | §10 | By hand on an Android phone |

On 2026-12-17 the client run in this repository is **51 suites, 483 tests**, all passing. (The source repository ran 50 suites, 572 tests; the difference is the pack test of §3.6a.)

The client suite runs in plain Node. React Native, AsyncStorage, Firebase and
Expo modules are replaced by the stubs in `test/mocks/` (the Firebase stubs follow the modular React Native Firebase API: `getApp`, `initializeApp`, `getFirestore`, `doc`, `setDoc`, `serverTimestamp`, `getAuth`, `signInAnonymously`) (`reactNative.ts`,
`asyncStorage.ts`, `firebaseApp.ts`, `firebaseAuth.ts`,
`firebaseFirestore.ts`, `expoConstants.ts`, `expoApplication.ts`,
`assetStub.js`), mapped in `jest.config.js`.

The repo has **no** component-render tests, no native (Kotlin / Swift) tests,
no browser end-to-end tests and no scripted device flows. §4, §5.1–§5.6, §6,
§7 and parts of §3 and §8 list intended cases with no test file; each says so
under its heading.

**Continuous integration.** `.github/workflows/portable-test.yml` ("Portable
test toolchain") runs on every pull request and on every push to `main`, on
`ubuntu-latest` with Node 22.23.5. Its steps are `npm ci`,
`npm run verify:lockfile`, `npm run verify:install`, `npm run test:client` and
`npm run typecheck`. It does not run lint or the suggested-language harness.

### 1.1 Scope of each section

Every section below starts with a scope line. "App" is the mobile app (`app/`,
`components/`, `lib/`, `modules/`). Sections that described the CMS server of the source
repository `tinsleygalyean/Curious-Learning-Deploy` were removed on
2026-11-30; their headings remain and are marked "removed" below.

| § | Title | Scope |
|---|-------|-------|
| 1 | Test inventory | app |
| 2 | Test environment | app |
| 3 | Unit tests | app |
| 3.1 | `lib/offlineGames.ts` | app |
| 3.1a | `lib/packDownload.ts` | app |
| 3.2 – 3.37 | All other §3 subsections | app |
| 4 | Native module tests | app |
| 5 (5.1 – 5.6) | Integration tests | app |
| 5.7 (5.7.1 – 5.7.8) | Server Jest layer | removed 2026-11-30 (CMS server) |
| 6 | End-to-end (web) | app |
| 7 | End-to-end (Android) | app |
| 8 | Pipeline tests | app |
| 8.1 – 8.3 | Manifest generator, appId stability, include filter | app |
| 8.4 | Server content CMS | removed 2026-11-30 (CMS server) |
| 8.5 | Production seeder | removed 2026-11-30 (CMS server) |
| 8.6 | PUBLIC CDN, CORS, and invalidation | removed 2026-11-30 (CMS server) |
| 9 | Performance benchmarks | app |
| 10 (all but 10.8) | Manual device checklist | app |
| 10.8 | Data pipeline | app and reporting backend (Firestore rules, BigQuery) |
| 11 | Validation criteria | app |
| 12 | Spec change log | app |

## 2. Test environment

**Scope: app.**

### 2.1 Commands

Node 22.23.5 (`.nvmrc`). The npm scripts switch to it through
`scripts/ensure-node.sh`, which needs nvm unless the active Node is already
22.23.5.

```bash
npm ci
npm run verify:lockfile && npm run verify:install
npm test                                   # client suite
npm run typecheck
node scripts/test-suggested-languages.js   # §3.8
```

On a machine without nvm, run the client suite directly:

```bash
node ./node_modules/jest/bin/jest.js --config jest.config.js --runInBand
node ./node_modules/jest/bin/jest.js --config jest.config.js --listTests
```

To run the app locally:

```bash
npm run go                 # Metro on 8081, LAN mode; scan the QR with Expo Go (SDK 58)
```

### 2.2 Android device or emulator

Required for APK-preloaded content, the `InstalledApp` native module and
usage reporting (Expo Go carries none of them).

1. Build: `npm run android:release` (release APK signed with the debug key,
   built and installed over USB; it turns usage reporting off unless
   `EXPO_PUBLIC_FIRESTORE_SYNC=on` is set in the shell), or
   `eas build --platform android --profile preview --local` (release APK),
   or `--profile preview-debuggable` for §10.11. `eas.json` has the
   profiles `preview`, `preview-debuggable` and `production`; there is no
   `development` profile.
2. Install on a phone or an emulator with `adb install`.
3. `adb logcat | grep -E "CR-Onboarding|CR-NetGuard|ReactNativeJS"`
   to capture in-app logs.

### 2.3 Fixtures

**Status: not automated.** No shared fixture directory exists. The tests that
exist build their inputs inline. Where a case below needs a baked index, a
"valid" one has pack ids that match the manifest and a "stale" one has
out-of-date pack ids.

## 3. Unit tests [auto]

**Scope: app.** Subsections marked "not automated" override the `[auto]` tag.

### 3.1 `lib/offlineGames.ts`

**Scope: app.**

**Status: not automated.** No test file exists for this section; the cases below are the intended coverage. The one exception is `lib/__tests__/htmlPatchDotLottie.test.ts` (§3.30), which covers the dotLottie part of `patchGameHtml`. `patchGameHtml` is defined in `lib/htmlPatch.ts` and re-exported from `lib/offlineGames.ts`. Marker currency and provenance are covered by `stalePackContent.test.ts` (§3.30).

- `patchGameHtml` injects the CSP meta + NetGuard shim and is idempotent
  (running twice on the same HTML changes nothing).
- (Withdrawn: the client no longer has `patchWebpackPublicPath`; the
  rewrite is done by the content server before publishing, DEVSPEC §6.7.)
- `scanCachedAppIds` returns only IDs whose `.cr-complete-vN.<lang>`
  (2-tier), `.cr-complete-vN.<bookSlug>.<langCode>` (3-tier), or legacy
  `.cr-complete` sentinel exists.
- Sentinel version mismatch (`.cr-complete-v8.en` when current is `v9`)
  is treated as not-cached.
- A 3-tier (CRWP) entry with `.cr-core-v9` + `.cr-complete-v9.<bookSlug>`
  present but missing the per-(book, lang) `.cr-complete-v9.<bookSlug>.<langCode>`
  is treated as **not** cached.

### 3.1a `lib/packDownload.ts` (per-file delivery, DEVSPEC §6.5)

**Scope: app.** The server half of this subsection described the CMS
server of the source repository and was removed on 2026-11-30.

Client (`downloadGamePackFiles`). Only cancellation, the shared HTTP 429
cooldown and missing-object (404) handling are tested
(`packDownloadCancellation.test.ts`, `packDownloadRateLimit.test.ts`,
§3.30). The cases below have no test file and are the intended coverage:

- An app whose `zips[]` entries carry no `packId` throws (fail-loud
  stale-manifest rule) — nothing is written to disk.
- Packs are processed in `zips[]` order (core → book (3-tier) → lang).
- **Core skip:** with `.cr-core-v9` containing exactly `pack:<packId>`
  for the manifest's core pack, the core is skipped; a marker with a
  different packId, or a bare legacy timestamp marker, forces
  a fresh core fetch.
- **Resume:** a file already on disk at the manifest's exact size is
  skipped without a network call; a file at the wrong size is
  re-downloaded.
- **Retries:** a failing file download is retried up to 3 attempts with
  exponential backoff (base 500 ms); the pool fails fast after the last
  attempt.
- `phase: 'download'` stops before finalize — no verification, no HTML
  patch, no sentinels; a later `'extract'` pass completes them.
- **Finalize verify:** a file whose on-disk md5 (or size) mismatches the
  pack manifest is deleted and re-downloaded once (self-heal); a file
  that still fails after the self-heal pass throws for the whole app.
- **Finalize patch:** `patchGameHtml` runs on the pack's `indexRel`
  only; `patchWebpackPublicPath` is NOT called on this path.
- Sentinel order: `.cr-core-v9` (content `pack:<packId>`) →
  `.cr-complete-v9.<bookSlug>` (3-tier) → the per-(lang) completion
  sentinel LAST.

### 3.2 `lib/bundledContent.ts` (APK-preloaded content, DEVSPEC §12)

**Scope: app.**

Tested in part. `lib/__tests__/bundledContent.test.ts` covers
`pruneStaleBundledFallbackApps`; `bundledMeta.test.ts` covers manifest and source
provenance (both in §3.16). The other cases below have no test and are the
intended coverage:

- `isBundledPlatform()` is true only on Android outside Expo Go; every
  other API returns null/false/empty on iOS, web, and Expo Go.
- `findBundledForApp` matches on the exact `(engine, langCode,
  bookSlug)` tuple; a missing bookSlug on a 3-tier app is not matched.
- `isBundledCurrentForApp` is true only when EVERY `zips[].packId` the
  manifest wants matches the baked ids; a single stale id makes it
  false.
- Manifest entries without packIds (offline bundled games-index
  fallback) are treated as current (no download could succeed offline).
- `buildBundledUri` returns
  `file:///android_asset/cr-bundled/engines/<engine>/index.html`
  preserving the source URL's `cr_lang`/`cr_book`/`cr_user_id` params.

### 3.3 `lib/manifest.ts`

**Scope: app.** Covered in part by `lib/__tests__/manifestFallback.test.ts`: the bundled `games-index.json` fallback with `isFromCache`, and the per-id cache after a network failure. The 304 case has no test.

- Cache hit (304) returns the AsyncStorage cached copy.
- Network failure with cache returns the cached copy and sets
  `isFromCache = true`.
- Network failure without cache returns the bundled `games-index.json`
  and sets `isFromCache = true`.

### 3.4 Legacy face-data cleanup (`lib/AppContext.tsx`)

**Scope: app.**

**Status: not automated.** No test file exists for this section; the cases below are the intended coverage.

- With legacy keys (`@curious_reader_face_profiles`,
  `@cr_face_recognition_enabled`) and a `faces/` directory present, boot
  removes all of them and sets `@cr_face_cleanup_done_v1 = 'true'`.
- With the marker already set, boot does no cleanup work.
- A failed cleanup does not set the marker (retried next launch) and
  never blocks or delays boot.

### 3.5 `lib/AppContext.tsx`

**Scope: app.**

**Status: not automated.** No test file exists for this section; the cases below are the intended coverage.

- Boot resets `isOnboarded` to false if primary language has manifest
  apps and none of them have sentinels on disk.
- Boot keeps `isOnboarded` true if primary language has no manifest apps
  (vacuously satisfied).
- `addLocallyAvailableAppIds` is additive (set union, never replace).
- `markOnboarded` writes `@cr_onboarded_v1`.
- Switching `selectedLanguage` persists the slot (`'primary'` or
  `'secondary'`).

### 3.6 `scripts/build-manifest.js`

**Scope: app.**

**Status: not automated.** No test file exists for this section; the cases below are the intended coverage. The script is the legacy pre-CMS generator; its output survives only as the bundled offline fallback.

- Pairs every `<engine>-core.zip` with every `<engine>-lang-<code>.zip`
  of the same engine (2-tier path).
- Pairs every `<engine>-book-<slug>-lang-<code>.zip` with its
  same-(engine, slug) `<engine>-book-<slug>.zip` AND the same-engine
  `<engine>-core.zip` (3-tier path).
- Classifier regex order is `bookLang → book → lang → core`; reordering
  it (so `book` is tested before `bookLang`) causes book-lang ZIPs to
  be misclassified as plain book ZIPs — a regression test asserts the
  current order.
- Reuses `appId`s across runs when `(engine, bookSlug ?? "", langCode)`
  matches an existing entry.
- Falls back to deriving `(engine, bookSlug, langCode)` from
  `zips[].filename` for legacy entries missing those fields.
- Emits every entry with the `languageInEnglishName` field populated
  from `languages.json`.
- Fails loudly when any `<engine>-lang-<code>.zip` lacks a matching
  row in `languages.json`.
- Runtime and preloaded icon integrity is covered by the manifest artifact,
  downloader, static publisher, and bundled-content tests below; the legacy
  generator emits no appId-keyed icon registry.

### 3.6a CRWP image-reference ratchet (`lib/__tests__/crwpPackImageRefs.test.ts`, DEVSPEC §6.1) [not automated]

**Scope: app.**

> **Not in this repository.** The test file and the pack ZIPs it reads
> (466 MB) were left in `tinsleygalyean/Curious-Learning-Deploy` when the
> app moved here on 2026-11-29. `lib/crwpPackIntegrity.ts`, the baseline
> JSON and `npm run crwp:image-baseline` came along and work when the ZIPs
> are placed in `assets/standalone-games/`. The cases below are kept as the
> intended check for wherever the packs are built.

Verifies the 3-tier image-reference invariant over the real ZIPs in
`assets/standalone-games/` using `lib/crwpPackIntegrity.ts` (fflate; book
packs are listed from the central directory only, language packs inflate
only `text.json`). Runs under `npm test` and CI in well under a second.

- Discovers every `<engine>-book-<slug>-lang-<code>.zip` and its
  same-(engine, slug) `<engine>-book-<slug>.zip` with the §3.6 filename
  grammar (`bookLang` before `book`); a language pack with no book pack
  on disk fails.
- For each language pack, collects every `images/<file>` string with an
  image extension anywhere in its `text.json` (JSON-escaped `images\/`
  normalised to `images/`; audio and non-`images/` strings ignored — a
  unit case covers this) and diffs it against the book pack's
  `books/<slug>/images/*` entries.
- One `it` per language pack: its sorted missing set must equal the
  pack's entry in `assets/standalone-games/crwp-image-ref-baseline.json`
  (absent entry = nothing missing). The failure message names the
  **new** missing references (a regression — fix the pack) separately
  from references that are **no longer** missing (content repaired —
  shrink the baseline with `npm run crwp:image-baseline`); the baseline
  may never grow to hide a regression.
- The baseline may list only language packs that exist on disk, and
  `crwp-book-chakus-cycle-lang-hausa.zip` (repaired 2026-10-17) must be
  clean and absent from it. Since the 2026-10-21 book-pack repair
  (DEVSPEC §6.2) the committed baseline is empty, so every language pack
  on disk must resolve every image reference; the first regression
  re-populates it only if someone deliberately regenerates it, which
  review must refuse.
- `npm run crwp:image-baseline -- --check` performs the same comparison
  from the command line and exits 1 when the committed baseline is stale.

### 3.7 Manifest scale (v1.2)

**Scope: app.**

**Status: not automated.** No test file exists for this section; the cases below are the intended coverage. The numbers below match the committed `games-index.json` on 2026-11-29.

- The committed `assets/standalone-games/games-index.json` has
  `games.length >= 180` (currently 186: 62 FTM + 124 CRWP).
- The committed manifest's FTM `english` entry has `appId === 0` and
  its FTM `zulu` entry has `appId === 1`. (Stability sentinel: any
  reshuffle that bumps these values is a regression in
  `scripts/build-manifest.js`.)
- For every 2-tier entry (`bookSlug` absent), `zips` contains exactly
  two entries with `name === 'core'` and `name === 'lang-<langCode>'`
  whose `filename`s exist on disk, in that order.
- For every 3-tier entry (`bookSlug` present), `zips` contains exactly
  three entries with `name === 'core'`, `name === 'book-<bookSlug>'`,
  and `name === 'lang-<langCode>'` whose `filename`s exist on disk, in
  that order. The 3-tier lang ZIP's `filename` is
  `<engine>-book-<bookSlug>-lang-<langCode>.zip` even though its
  `name` is the shorter `lang-<langCode>`.

### 3.8 `lib/useSuggestedLanguages.ts`

**Scope: app.** Two layers. `lib/__tests__/suggestedLanguages.test.ts` (22 tests) runs in `npm test` and CI: a language listed under its display name (`Zulu`, `Setswana`, `Swahili`) is still suggested and comes back in the list's spelling; `suggested` and `others` never overlap and together cover the list; a list that uses tagIds keeps working; with no known country the phone's language alone is suggested, and with an unsupported phone language too there are no suggestions and every language is in `others` once. Issue 53 cases: the phone's language is first (Swahili ahead of the ZA list); an English phone in ZA gets South African English first; an unsupported phone language adds nothing; region ZA-EC gives exactly isiXhosa, South African English, Afrikaans, Sesotho; an unknown region falls back to the country list; web hides suggestions. Issue 91 cases: all 11 South African languages show, also with a phone language from outside the list; every country and region list fits under the cap with one extra phone language; in Malawi, Ethiopia and Kenya a language that is not live is left out and, once live, shows in the agreed order; capitals do not matter and another spelling is never suggested. The fuller harness below is run by hand with `node scripts/test-suggested-languages.js`; it is not part of `npm test` or CI.

Test harness: `scripts/test-suggested-languages.js` calls the pure
`computeSuggestedLanguages` with synthetic `(availableTagIds, country,
deviceLanguageCodes, { isWeb, region })` tuples — no React, no
`expo-localization`. Required contract:

- **Regional-English override** (e.g. en-ZA): when the device speaks
  English AND `regionalEnglishByCountry[region]` is defined, the
  regional pack (e.g. `southafricanenglish`) is at position 0 of
  `suggested`.
- **Country seed** (e.g. en-ZA): the country's `countries[region]`
  list contributes the rest of the shortlist in order (e.g. `zulu`,
  `isixhosa`, `afrikaans` for ZA).
- **Phone language first**: the phone's interface language
  (`deviceLanguageCodes[0]`) is at position 0 when the list offers it
  (for example Arabic first for an Arabic phone in France); the other
  phone languages are not prepended. Region case: IN with region `IN-TN`
  starts with the Tamil Nadu list.
- **Plain English when no regional override** (e.g. en-US): shortlist
  contains plain `english`.
- **Non-English device language** (e.g. hi-IN, sw-KE, pt-BR via
  `bcp47ToInternal["pt-br"] = "brazilianportuguese"`): the mapped
  pack appears in `suggested`.
- **Unknown country**: the phone's language alone is suggested when the
  list offers it (Spanish for an unknown country).
- **Hide**: when `isWeb === true`, or the country is unknown and the
  phone's language is not offered, `hideSuggestions === true`,
  `suggested === []`, and `others` equals the full input sorted
  alphabetically.
- **Dedup**: any name in `suggested` does NOT appear in `others`.
- **Cap**: `suggested.length <= MAX_SUGGESTED` (12).
- **Availability filter**: a language with no name in `availableTagIds`
  (matched on tagId, display name, native name or English name) is
  dropped from `suggested` (never pushed into `others`).

The `fallback` field in `localeLanguages.json` is reserved and is NOT
exercised by the current harness — it has no consumer in
`computeSuggestedLanguages`. Add tests for it only when a future
revision wires it in.

Picker parity holds by construction: the three places a language is
chosen (onboarding primary, Settings primary, Settings secondary) all
render the one `components/LanguageSelect` screen, which consumes
`useSuggestedLanguages` directly. There is no secondary choice in
onboarding.

### 3.9 Multi-engine (CRWP) integration

**Scope: app.**

**Status: not automated.** No test file exists for this section; the cases below are the intended coverage.

- `games-index.json` includes at least one tile with `engine === 'crwp'`
  and `bookSlug` populated.
- For any active language present in both FTM and CRWP, the home grid's
  `FlatList` data array contains tiles from both engines (interleaved
  per manifest order) — i.e. the filter is by `language`, never by
  `engine`.
- `AppContext`'s backfill effect:
  - Dedup key `<language>|<sorted cacheable appIds>` — repeated mounts
    with the same key call `runDownloadForLanguage` **zero** times.
  - When a new CRWP appId is added to the manifest for an
    already-cached language: the language is dropped from
    `@cr_offline_langs_v1`, `runDownloadForLanguage(lang)` is invoked
    once, and only the new (engine, book, lang) sentinels are written
    (existing FTM tiles short-circuit on their sentinels).
- `app/webview.tsx`:
  - With `headerShown: false` on the Stack screen and a cached CRWP
    tile, the WebView mounts and the floating Back button is rendered
    over the top-left corner at `insets.top + 8 / insets.left + 12`.
  - Pressing the floating Back button calls the same `handleClose` as
    the legacy toolbar back button.
  - In Expo Go, a cached `file://` URL loads (regression guard: the
    removed `!isExpoGo` branch must not be reintroduced).

### 3.10 `lib/crEvents/` (Jest)

**Scope: app.**

Part of `npm test` (config: `jest.config.js` + `tsconfig.jest.json`,
standalone — does not extend the Expo base tsconfig). The test files, in
`lib/crEvents/__tests__/`, are `validate.test.ts`, `ingest.test.ts`,
`deviceState.test.ts`, `outbox.test.ts`, `firestore.test.ts`,
`firestoreGate.test.ts`, `emit.test.ts`, `telemetryConfig.test.ts`,
`emitChildren.test.ts` and `childIdRace.test.ts` (the last two are described
in §3.21 and §3.22). RN / AsyncStorage /
Firestore / `expo-constants` / `expo-application` are mocked under
`test/mocks/` (`expoApplication.ts` reports `applicationId`
`org.curiouslearningparent.test`).

- `validate.ts`: collection whitelist (`user_sessions_data`, `summary_data`
  accepted; `user_profiles` and others rejected), op whitelist (`add` /
  `replace` accepted; others rejected), required-field presence, and the
  payload size cap.
- `ingest.ts`: a session payload is queued in the outbox as a stamped doc —
  `app_id` derived from `sub_app_id`, `schema_version: 2`, always-present
  `metadata`/`attribution` blocks (`metadata.app_package` equals the mocked
  `applicationId`) and a `child_id`; a payload missing
  `cr_user_id` is backfilled with the device id; `user_profiles` is rejected;
  ingestion never throws (returns a result object). A sub-app summary payload
  applies its ops to the local (child, app, language) aggregate; the
  500-entry `@cr_processed_payload_ids_v1` dedup ring skips a replayed
  `payload_id`; a summary whose **local apply fails** returns
  `status: 'failed'` and is **not** added to the ring; a subsequent replay
  then applies it exactly once (`accepted`) and a further replay is
  `duplicate`.
- `deviceState.ts`: `applySummaryOps` op semantics (replace default, add sums,
  add on non-number skipped, unknown fields preserved); `getOrCreateChildId`
  creates once and persists (UUID v4); `applyAppSummary` accumulates per
  (child, app, language) with languages kept separate; `getReadAloudCounts`
  reads zeros on a new install and the stored counts from
  `@cr_read_aloud_counts_v1` on a phone upgraded from an older version
  (read-aloud and notifications were removed from the app on 2026-11-20 and
  nothing writes the key now, but the `read_aloud` field in the summary
  flush still sends it); the daily-usage high-water mark round-trips.
- `outbox.ts`: `pushWithCap` prunes the OLDEST entries beyond the cap;
  `applyPrunes` counts totals, per-`sub_app_id` and sticky first / moving
  last timestamps; a drain deletes entries only on acked writes
  (deliver-then-toss); appending beyond `OUTBOX_CAP` (5,000) prunes the
  oldest and persists the dropped counters.
- `firestore.ts`: concurrent `writeSessionDocAcked` + `writeSummaryDoc` wait
  for ONE shared cache-settings initialisation on the reporting app;
  a **main build** writes `sessions_v2` / `summary_v2` through the default
  app only and never looks up or creates the secondary app, and reports even
  when the study config is a placeholder; a **study build** writes
  `user_sessions_data` / `summary_data` through the secondary app only and
  is `'unconfigured'` with placeholder config (DEVSPEC §15.0); rejected settings are not retried and later operations still work;
  `serverTimestamp()` returns the native sentinel when reporting is
  available; every session `set()` carries `expires_at` as a real `Date`
  ~180 days out (TTL-eligible) and `synced_at` as the server-timestamp
  sentinel (DEVSPEC §15.3; the stub records each `set()` payload in
  `__writes`).
- `emit.ts`: `formatLocalDateKey` / `genUuid` / `lastSevenDays` helpers.
- `telemetryConfig.ts` (`telemetryConfig.test.ts`, DEVSPEC §15.0):
  `getReportingTarget` sends a main build to `curious-reader-parent` with
  the v2 collections through the default app, and a study build to
  `crparent-cms` with the original collections through the secondary app;
  the two never share a project or a collection.
- `firestore.ts` gate (`firestoreGate.test.ts`, DEVSPEC §15.6):
  `isFirestoreSyncDisabledByFlag` is true only for the literal `off`
  (case/whitespace-insensitive); `getReportingDisabledReason` returns
  `'build-flag'` ahead of every other check (even in a Standalone build),
  `'expo-go'` for the StoreClient environment, `'web'` on web, and `null`
  (available) in a Bare build with the flag unset; the decision is cached
  until `__resetReportingAvailabilityForTests`; in a flagged build
  `ensureSignedIn` resolves false, `writeSummaryDoc` is a no-op and
  `writeSessionDocAcked` rejects, without touching the Firestore stub.


### 3.11 `lib/milestones.ts` (Jest)

**Scope: app.**

`lib/milestones.test.ts` covers the exported `everInHabit` helper behind
`habit_4_days_week` (DEVSPEC §15A.1, §7B):

- False with fewer than 4 qualifying days.
- True for 4 qualifying days inside 7 consecutive days.
- False when the 4 days span more than 7 days.
- Days with under 5 minutes of play, or sessions but no play time, do not
  count.
- Stays true for a habit met in the past (the milestone latches).

Once-per-install firing, offline queueing, ATT behaviour, and Expo Go/web
inertness are verified manually on device (§10.9) — they depend on native
SDK modules that are not available under Jest.

### 3.11a `lib/installReferrer.ts` (Jest)

**Scope: app.**

`lib/__tests__/installReferrer.test.ts` covers the pure parsing/
classification layer of install attribution (DEVSPEC §15A.4) with the
native module mocked:

- `parseReferrerParams` — split + URL-decode key/value pairs; malformed
  percent-escapes keep the raw value; empty and valueless segments.
- `extractMetaPayload` — extracts `{data, nonce}` from the Meta
  `utm_content` JSON; null for plain or malformed content.
- `parseInstallReferrer` — classifies a Google Ads UTM referrer as
  `google`; the Play `utm_source=google-play&utm_medium=organic`
  referrer as `organic`; an unattributed referrer as `other`; a Meta
  referrer without a key as `meta` with `metaCampaignUnavailable: true`;
  detects Instagram as the meta source; decrypts the Meta campaign when
  a key and working decryptor exist; marks the campaign unavailable when
  decryption fails (wrong key).
- `describeCampaign` — labels for null / `unavailable` / `absent`
  records, "source / campaign" for Google, and the decrypted Meta
  campaign name.

The one-time capture, persistence, late-key retry, and native referrer
bind are verified manually on device (§10.9) — they depend on the Play
referrer service, unavailable under Jest.

### 3.12 `lib/notifications/engine.ts` (removed)

**Scope: app.**

Removed 2026-11-20 with the notification system (DEVSPEC §15B). Its test
file was deleted with the code.

### 3.13 Manifest picker model (`lib/__tests__/manifestPicker.test.ts`, `onboardingManifestPicker.test.ts`)

**Scope: app.**

- `buildManifestPickerModel` always preserves preloaded choices; in
  Server-Free Mode it suppresses suggested/remaining languages and
  alternatives.
- Remaining languages stay collapsed while suggestions exist until
  `showAllLanguages`, but are all exposed when no suggestions exist.
  Alternatives are exposed only while the developer toggle is enabled.
- `alternativesForActiveListing` rejects stale, loading, failed, and
  superseded-source listings; PUBLIC rows never appear under CMS (or vice
  versa).
- `isPreloadedManifestSelection` requires preloaded delivery plus the
  exact manifest ID, type, and source. A live same-ID choice remains a
  separate identity.
- `shouldAutoEnterJourneyFromPreload` requires a committed primary that
  exactly matches a preloaded choice and no deep-linked language.
- "first run: baked first language vs the Play install referrer" (3 tests;
  DEVSPEC §5, §7D.6): with a pre-loaded choice in the role `PRIMARY`,
  `hasPreloadedPrimary` is true and `shouldWaitForInstallReferrer` is
  false, so such a build never waits for the referrer; with no pre-loaded
  choice, or only one in the role `ADDITIONAL`, it is true until the
  referrer has answered; and it is false once the wait has elapsed, even
  with no answer.
- Onboarding uses the same model. Remote alternates become ready only
  after the active source's listing succeeds, and
  `createOnboardingSelectionCommit` re-checks live readiness at commit
  time so a failed refresh or source switch cancels a stale confirmation.

### 3.14 Manifest-slot persistence and hydration (`lib/__tests__/manifestSlots.test.ts`)

**Scope: app.**

- A complete version-5 snapshot round-trips `{version, primary,
  secondary, tertiary, childSlot}`; malformed JSON and unsupported
  versions are rejected. Version 4 upgrades to 5 with `tertiary: null`;
  version 3 upgrades through the delivery/source resolver. Third-slot
  cases (issue 52): a v5 snapshot with a tertiary and `childSlot:
  'tertiary'` round-trips; a v4 snapshot naming `'tertiary'` is
  rejected; `childSlot: 'tertiary'` with no tertiary falls back to
  primary; an interrupted tertiary replacement is restored from the
  journal; `matchingManifestSlotKind` finds the tertiary; refresh lists
  the tertiary; clearing the third slot asks "Remove third language?".
- `migrateSlotSelection` refreshes stable identity, display/type/language
  metadata from the current listing, preserves valid saved
  delivery/source, falls back through remembered language/display name,
  and translates legacy plain language strings to language-manifest
  selections. Malformed, empty, and explicit-null legacy values are
  ignored.
- AppContext hydration scenarios assert precedence in this order: on a
  fresh install the configured baked preload role; otherwise the
  persisted v5 (or upgraded v4) snapshot; then legacy manifest-selection keys; finally a
  legacy language-string fallback. Runtime does not resolve configured
  display names: the fresh-install selection comes from baked index role
  metadata.
- Same-ID preloaded and remote selections persist independently, including
  across primary/secondary slots and PUBLIC/CMS provenance.

### 3.15 Preload-role configuration and bake resolution (`lib/__tests__/bakerHelpers.test.ts`, `defaultLanguages.test.ts`, `bundledMeta.test.ts`)

**Scope: app.**

- `parsePreloadedManifestConfig` accepts exactly
  `primaryPreloadedManifest`, `secondaryPreloadedManifest`, and
  `additionalPreloadedManifests`; entries require a nonblank `manifest`
  and `source` of `PUBLIC` or `CMS`. Missing, malformed, legacy, and
  unknown fields are rejected.
- Selectors resolve uniquely by manifest ID, name, or displayName against
  the selected source's static listing. Missing and ambiguous selectors
  fail the bake. Conflicting initial-slot assignments and conflicting
  resolved aliases are rejected.
- Bake helpers retain each role and source, fetch packs from that source,
  avoid cross-source pack deduplication, and allow mixed PUBLIC/CMS only
  when engine output paths do not collide.
- Regression guard for the Play build: `defaultLanguages.config.json` has
  exactly `null`, `null` and `[]`; the committed
  `assets/bundled-content/index.json` equals `emptyBundledIndex()` and gives
  the runtime no pre-loaded manifest; the `production`, `preview` and
  `preview-debuggable` profiles in `eas.json` name no other preload config.
- `releaseMissingPreloads` (`manifestSlots.test.ts`, 3 tests; DEVSPEC
  §14.1) turns only the saved pre-loaded languages missing from the APK into
  live ones, and otherwise returns the snapshot unchanged.
- `preloadConfigFile` returns the Play config unless `CR_PRELOAD_CONFIG` is
  set to a file name; blank counts as unset.

### 3.16 Bundled-manifest offline reconstruction (`lib/__tests__/bundledMeta.test.ts`, `bundledContent.test.ts`)

**Scope: app.**

- `getBundledWebAppsForManifest` reconstructs the exact ordered offline
  `WebApp[]` for one baked manifest, retaining labels, URLs, ordered
  `zips[]`, manifest ID, and source without a network request.
- `findBundledForApp` and `isBundledCurrentForApp` require matching
  manifest/source provenance when present; only old provenance-less
  indexes may use layout fallback. Duplicate app IDs across PUBLIC and CMS
  resolve to distinct baked copies.
- Currency requires every wanted `packId` to be baked.
  `pruneStaleBundledFallbackApps` removes games-index ghosts for languages
  represented by the baked index without affecting unsupported
  platforms/old indexes.

### 3.17 PUBLIC/CMS source selection and delivery (`lib/__tests__/contentBucket.test.ts`, `manifestFallback.test.ts`, `publicBucketFirstDownload.test.ts`)

**Scope: app.**

- `contentUrl()` resolves the static manifest, listing, pack-manifest,
  pack-file and legacy `static/video-embed.html` paths against the
  selected bucket, and a path requested with source `'PUBLIC'` ignores the
  CMS toggle (`contentBucket.test.ts`). The same file asserts the module
  default read before any test changes it: PUBLIC. In the app the
  persisted CMS selection remains PIN-gated.
- `publicBucketFirstDownload.test.ts` and `releaseContentOrigins.test.ts`
  — every release EAS profile bakes the Cloudflare PUBLIC CDN base, and
  the manifest index URL built from it is on that host and never on the
  API origin; on a fresh install the whole first-download sequence
  (manifest index, language manifest, pack manifest and files, icon)
  resolves against the PUBLIC origin.
- Manifest/listing/cache keys include the bucket source, so equal IDs from
  PUBLIC and CMS cannot reuse each other's data.
- PUBLIC uses only static-first delivery and never falls back to dynamic
  manifest APIs. CMS may fall back to `/api/manifest` and
  `/api/manifests*`; `/api/content/pack/*` remains compatibility-only.
- Server-Free Mode exercises bundled/cache paths with zero network calls.

### 3.18 Atomic slot selection (`lib/__tests__/manifestSlots.test.ts`)

**Scope: app.**

- `runAtomicSlotReplacement` calls acquire → verify → durable commit →
  cleanup in order. Cleanup cannot run before verification and commit.
- Acquisition or verification failure performs no commit or cleanup,
  leaving the previous selection/files available for retry; AppContext's
  backup restores the old state on replacement failure.
- Cleanup removes only apps owned solely by the replaced selection and
  preserves apps or language files shared by the other selected slot,
  including duplicate app IDs and same physical layouts across
  provenance changes.
- Version-1 replacement journals in `acquiring` or `ready` state recover
  according to the durable v4 snapshot: restore while the old selection
  is committed; do not roll back after the new selection is committed.
- Confirmation cancellation starts no work; confirmation starts exactly
  one replacement and its copy explains that old-only content is removed
  only after the replacement is fully downloaded and ready.

### 3.19 Selection identity and automatic refresh (`lib/__tests__/manifestSlots.test.ts`, `manifestPicker.test.ts`)

**Scope: app.**

- Equality includes manifest ID, type, source, and delivery. Therefore an
  APK-preloaded selection and a live selection with the same manifest ID
  are intentionally distinct.
- Preloaded selections never auto-refresh. A remote slot refreshes only
  when its source matches the active bucket, and a secondary-slot switch
  cannot accidentally schedule a primary refresh.

### 3.20 UI string table (`lib/__tests__/i18n.test.ts`, `cacheInventory.test.ts`; DEVSPEC §17A)

**Scope: app.**

- `lib/i18n` — English default when no study variant is set; `{param}`
  interpolation; `tn` plural `_one`/`_other`; unknown key returns the key;
  a variant set through `__setStudyVariantForTests` selects its locale;
  **every language table is complete** (`missingKeys(locale)` is empty for
  all six — a new English key without six translations fails CI).
- `buildCacheInventoryGroups` group titles and empty messages come from the
  table ("Included in the app", "No apps in this language.", "No content is
  included in this app.").

### 3.21 Child profiles (`lib/__tests__/childProfiles.test.ts`; DEVSPEC §7A, §10.4)

**Scope: app.**

- **Migration:** no `@cr_children_v1` + existing `@cr_child_id_v1`, avatar,
  child totals, app usage and `@ftm_progress_<lang>` → one profile with the
  same id, stats copied, FTM progress re-keyed; second run changes nothing.
  Fresh install with nothing stored → one profile with a new UUID.
- **Add:** rejects a fifth child; rejects an avatar held by a live child;
  accepts an avatar freed by a removed child; new id is a UUID distinct
  from `cr_user_id`.
- **Remove:** rejects the last live child; stamps `removedAt`, keeps the
  entry; removing the active child activates the first remaining one.
- **Stats:** child-area seconds/sessions and per-app usage land on the
  active child and on the device totals; another child's entry is
  untouched; mood is derived per child.
- **Who opened the app (DEVSPEC §7.2):** time recorded for a child after
  another child is chosen stays with the first, next to its session; a
  parent app stays with the parent.
- **Summary flush (`lib/crEvents/__tests__/emitChildren.test.ts`):** two children → two `child` records
  and each child's `app_summary` records under the same `cr_user_id`; a
  removed child's record is written once with `removed_at` and not again;
  `child_daily_usage` emits once per (child, closed day) with play.
  Two flushes started together emit each closed day once (one
  `daily_usage`, one `child_daily_usage`), not once per flush.
- **Parent sessions:** the parent's app usage flushes as `app_summary`
  records under `{cr_user_id}__parent__…` with `audience: 'parent'` and
  never under a child (`emitChildren.test.ts`). Device: open a Resources
  app from Parent home → no child's This week / per-app time changes.
- **Once-only ids at cold start (DEVSPEC §3.1 "Once-only ids"; issue 32):**
  `lib/crEvents/__tests__/childIdRace.test.ts` for the child id and
  `lib/__tests__/userId.test.ts` for `cr_user_id`. Each runs on a fresh module
  and an empty store, because a sequential test passes with the race present.
  - Three concurrent calls (`Promise.all([f(), f(), f()])`) return one id and
    make one `setItem` for the key; the stored value is that id; the
    `cr_user_id` keeps its shape (26 base-32 characters, then digits).
  - `loadChildState()`, `getOrCreateChildId()` and `getEventAudienceId()`
    started together agree: profile #1's id is the id the others return.
  - A stored id is returned unchanged to concurrent callers (an existing
    phone keeps its ids).
  - `getItem` throws once, then works → the stored id is returned and kept.
  - `setItem` throws once on a new phone → the id returned is the one saved.
  - `getItem` always throws → the call rejects; after storage recovers the
    next call returns the stored id (the failure was not cached).
  - `setActiveChildId` while a first read is in flight → the pending call,
    later calls and storage all hold the chosen child.
- **Recent play dates (`emitChildren.test.ts`; DEVSPEC §15.3):** a live
  child's `child` record lists the played days of the last 28, today
  included, newest first, leaving out a day one outside the window and a
  day with sessions but no play time; a live child with no play gets an
  empty array and today's `recent_play_as_of`; a removed child's record has
  neither field; and `recentPlayFields` marks the same days as the visit
  code's `activityFor` across a month end, with the window constant equal
  to `COACH_QR_ACTIVITY_DAYS`. Device and server check: §10.8, open.
- **Book flag (`emitChildren.test.ts`; DEVSPEC §15.3):** every child
  `app_summary` record carries `is_book`, `true` for a book and `false` for
  a game and for an app no longer in the loaded manifests.
- **Third language (`emitChildren.test.ts`; DEVSPEC §15.3; issue 15):** with
  three languages on the phone the `child` record carries `tertiary_lang`,
  and Feed The Monster progress in the third language is reported as
  `max_level_completed` on its own `app_summary` record; with no third
  language `tertiary_lang` is `null`. Device check: §10.8, passed.
- **Level completed just before leaving (`emitChildren.test.ts`; DEVSPEC
  §15.5; issue 83):** a background flush within 60 seconds of the last one is
  skipped, but runs after `markSummaryDue()` and then carries
  `max_level_completed`; the mark is used up by that flush, and one made
  while a flush is running still counts for the next. Device check: §10.8.
- **Flush before child profiles load (`emitChildren.test.ts`; issue 32):** a
  flush whose context has no `children` writes the install record and no
  child or child `app_summary` record.
- **Launch URL:** remote, local and bundled URLs carry `cr_child_id` and
  an unchanged `cr_user_id`; `cr_legacy_owner=1` is present only for the
  first child profile.

### 3.22 Habit tracking (`lib/__tests__/habit.test.ts`; DEVSPEC §7B)

**Scope: app.**

- No play → not in habit, zeros, `asOf` = today.
- 3 qualifying days in the window is not in habit; 4 is.
- 299 seconds does not qualify a day; 300 does.
- A qualifying day 7 days ago is outside the window; 6 days ago is inside.
- Still in habit today with no play yet while 4 of the last 7 qualify.
- `daysInHabit` counts the current unbroken run (10 straight days of play →
  7); a lapse resets it while `longestHabitDays` keeps the earlier run.
- `longestHabitDays` never drops below the stored value.
- Future-dated and malformed day keys are ignored.
- Summary flush (`emitChildren.test.ts`): habit fields appear on the
  `install` record and on each live child's record, never on a removed
  child's; `child_daily_usage` session docs carry the child they describe.
- Device (§10.8): after a flush the `install` and `child` documents hold
  the four habit fields; BigQuery `child_summary` / `device_summary` show
  them as columns once the nightly queries are updated.

### 3.23 Coach QR code (`lib/__tests__/coachQr.test.ts`; DEVSPEC §7C)

**Scope: app.**

- The checksum matches the published CRC-16/CCITT-FALSE value (`123456789`
  → `29B1`).
- The text has the documented layout: marker, upper-cased device id, the 14
  device fields, one section per child, then the check value; the 28-day
  field sets bit N for play N days before the local date.
- Only characters from the QR alphanumeric set are written, whatever the
  app version or language code contains.
- Four children with large values in three languages stay under 560
  characters; with 20-character Bangla names too, under 1,000.
- The third language is the third `+` item of device field 4 and child
  fields 10 and 11, and is read back; no third language reads back as null,
  apart from `0`; a phone with one language still writes three items
  (`ENGLISH++`); a code with two items in each field still decodes; the
  three-language example in `docs/coach-qr-format.md` decodes as the
  document says.
- Book seconds (child field 10) are written as `F+S+T` and read back; with no
  second language the second item is empty and reads back as null, apart
  from `0`; a code whose field 10 is a single number (the book-session
  count of builds before 2026-12-07) is refused.
- Decoding returns exactly the snapshot that was encoded.
- "No language in that slot" (empty) is kept apart from "level 0".
- A phone with nothing to report (no install date, no upload, no play, no
  habit) encodes and decodes.
- Play dated after the snapshot day is ignored for last active.
- Lower-case text and extra trailing fields are accepted.
- A changed character fails the check value; a bare device id and a `CRP2`
  text are rejected as not a coach code.
- Device (§10 Settings checklist; passed 2026-11-19 on a Galaxy A16, a preview build installed over the earlier build, two children, code read from a screenshot by a decoder rather than a second phone's camera): in airplane mode the Settings QR modal shows a
  code that a second phone's camera reads; the text decodes, its child count
  and totals match Parent home, and after connecting and flushing, its
  totals match the phone's `child` records.

### 3.24 Onboarding resume levels (`lib/__tests__/onboardingLevels.test.ts`; DEVSPEC §5.2)

**Scope: app.**

(Updated 2026-11-20: `journeyStepForLevel` is removed; every journey level, including `reminder`, resumes in the journey, which is the avatar screen.)

- No stored level, `all` and an unknown value start from the beginning.
- `primary` resumes on the language screen; `avatar` resumes in the
  journey, which is the Choose Avatar screen.
- Levels written by older journeys (`promise`, `social_proof`,
  `commitment`, `reminder`, `journey_<n>`) also resume in the journey.

### 3.25 Design tokens (`lib/__tests__/designTokens.test.ts`; UISPEC S8.7)

**Scope: app.**

- The three official colours, black and white hold their brand values.
- Every text/ground pair in use meets 4.5:1 (ink and muted ink on white and
  on the screen ground, CL Pink on white and on its wash, white on CL Pink,
  on dark pink and on dark teal, black on CL Yellow and CL Teal).
- Control borders and the first and last reading-stage chart colours meet
  3:1; the middle one is CL Teal by decision (UISPEC S8.7 exception).
- CL Teal and CL Yellow fail as text on white, and white fails on CL Teal
  (the reason they are fills only).
- One heading face and one body family are named; spacing is on the
  4-point grid; radii are 4 / 8 / 16 / pill.
- Device (§10.12): every screen shows the brand colours and fonts.

### 3.26 Child names (`childProfiles.test.ts`, `coachQr.test.ts`; DEVSPEC §7A.4, §7C)

**Scope: app.**

- Names are tidied (white space collapsed and trimmed), an empty name is
  `null`, and a name is cut at 20 characters without splitting a character.
- A name can be set, changed and cleared; clearing removes the field.
- Live children are numbered in creation order and renumbered after a
  removal; a removed child keeps its name.
- A name round-trips through the code as hex UTF-8 in Latin, Hausa, Yoruba
  and Bangla letters and an emoji; the code stays within the alphanumeric
  set.
- With sharing off, every name field is empty.
- A code written before names existed still decodes, with no names.
- A damaged name field is rejected.
- Four 20-character non-Latin names keep the text under 1,000 characters.
- Device (§10.13).

### 3.27 Reading Coach (`litCoach.test.ts`, `coachUpdate.test.ts`, `coachQr.test.ts`; DEVSPEC §7C, §7D)

**Scope: app.**

- **Cleaning:** coach ids accept letters, digits and single dashes in any
  case and reject spaces, `/ : +`, other scripts and more than 32
  characters; phone numbers reduce to digits with an optional `+` and reject
  fewer than 7 or more than 15 digits; names are trimmed and capped at 40
  characters.
- **Reading a link:** id, name and number are read from the query and from
  after the `#`, with the language and campaign; the app-scheme form is
  read; unknown parameters (including the old `m`) are ignored; a link
  without an id, a name **and** a number is not a coach link; nor is a visit
  code, another host, plain `http` or another path.
- **Adding and removing:** a first coach is added with the time; a store
  that has a coach is never replaced or refreshed, by another coach or the
  same one; changing coach is remove then add, and the removed coach's id
  stays as `previousId`.
- **Storage:** a store reads back as written; unreadable text, or a stored
  coach with no name or number, is no coach.
- **Send update:** days played counts the last 7 days only; the message has
  a line per child and ends with the link, or with the code when no link
  address is set; "Child N" replaces names when they are not shared; the
  code is found again in the link, the whole message and a lower-case paste;
  targets are WhatsApp then SMS, and SMS only for a number without `+`; the
  update link carries three languages and each child's progress in them.
- **Visit code:** the coach id rides as device field 13 and reads back
  lower-case; it is empty with no coach; a code without the field decodes
  with `coachId: null`; the worked example in `docs/coach-qr-format.md`
  decodes as the document says.
- Removed with the code: the roster lookup tests (`litCoachLookup.test.ts`)
  and the pending, refresh, switch and confirmed cases.
- Not unit-tested: the popups in `useCoachArrival`, the scanner, taking the
  coach from the install referrer, `sendUpdate` opening the apps, and the
  `lit_coach_*` fields on the install record (device checklist §10.17).

### 3.28 Book minutes (`lib/__tests__/bookMinutes.test.ts`; DEVSPEC §9)

**Scope: app.**

- Minutes add every book app together, ignore other apps and bad values,
  and round down; ids match as numbers or text.
- The bar fraction is in proportion, is full at 240 and beyond, and is 0
  for zero, negative or non-numeric input.
- `bookSecondsByLanguage` (the visit code's child field 10, DEVSPEC §7C) adds
  each language slot's books and nothing else (not games, not a language
  off the phone, not an app outside the loaded manifests, not a negative
  value), gives null for a slot with no language and 0 for a language with
  no book time, and floors to the same whole minutes as `bookMinutes`.

### 3.29 Interface wording (`i18n.test.ts`, `titles.test.ts`, `manifestSlots.test.ts`, `cacheInventory.test.ts`; UISPEC S8.8)

**Scope: app.**

- Every language table has every English key.
- Every English string keeps to the UISPEC S8.8 length limits: at most two
  sentences, no sentence over 15 words, and six words or fewer for a
  string that does not end in `.`, `?` or `!`.
- No English string uses a dropped word
  ("Lit Coach", "pre-loaded", "content", "apps", "avatar", "onboarding",
  "synced", "primary", "secondary", "min", "Retry", "Abort").
- The language-change confirmation names neither language and reads
  "Change language?" / "Remove second language?".
- The Settings groups are titled "First language", "Second language" and
  "On this phone", and an empty one reads "Nothing here yet."
- `contentTitle` shows a book by its own name and a game by its engine name.

### 3.30 Download, replacement and QA helpers (test files with no section above) [auto]

**Scope: app.**

One entry per file in `lib/__tests__/`; the number is its test count on
2026-11-29.

- `bakerCommit.test.ts` (2) — `commitStagedBake` publishes the staged content
  tree and index together, and restores the previous content/index pair when
  the final index move fails.
- `contentReplacementBackup.test.ts` (4) — a failed replacement restores the
  complete previous install root; same-ID PUBLIC and CMS roots and their icons
  restore independently; rollback removes a root that did not exist before
  the replacement; a successful replacement keeps the new bytes and only
  discards the backup (DEVSPEC §14.2).
- `downloadRateLimit.test.ts` (4) — `Retry-After` is parsed as seconds (with a
  cap) and as an HTTP date; response headers are read case-insensitively;
  HTTP 429 gets a longer exponential cooldown.
- `ftmProgress.test.ts` (10) — `ftmLevelsCompleted` is 0 for missing progress
  or zero plays, 1 after level 1, `maxLevel + 1` when there are plays, and
  tolerates malformed values. `saveFtmProgress` says whether a new level was
  completed, per child. The page script, run against a fake page, posts a
  level as soon as the game saves it, ignores other keys and siblings, uses
  the legacy key only for the first child, watches once however often it is
  injected, and never breaks the game's save.
- `htmlPatchDotLottie.test.ts` (1) — the file loader injected by
  `patchGameHtml` treats `.lottie` URLs with query or hash suffixes as ZIP
  archives.
- `iconArtifacts.test.ts` (4) — the required immutable icon descriptor is
  normalised; transitional manifests get a host-independent identity; the
  identity changes when icon bytes or publisher identity change; a legacy
  URL-only icon is not promoted to required content.
- `offlineQaLog.test.ts` (5) — `logOfflineQaLoadEnd` writes the complete
  bundled local URI and the complete source-scoped local URI to the log.
- `packDownloadCancellation.test.ts` (2) — an already-aborted acquisition
  fails with a stable `AbortError`; cancelling removes the partial in-flight
  file and keeps files already resumed at their exact size.
- `packDownloadRateLimit.test.ts` (5) — a missing published object is an
  integrity failure; three file lanes stay blocked for the shared simulated
  429 cooldown; pack-manifest 404s (static and legacy) and a pack-file 404
  are reported as publication integrity failures; on a bucket host (bucket
  base differs from the API origin) a missing pack manifest is requested
  three times on the static path and never on the legacy `/api` path.
- `replacementTestHooks.test.ts` (10) — the QA checkpoints used in §10.11:
  no-op when nothing is armed; arm, read back and disarm; the abort
  checkpoint throws once and clears itself; a different checkpoint does not
  fire; corrupt or unknown values are ignored; the pause checkpoint clears
  its arm before holding; simulated disk-full is one-shot and
  `ENOSPC`-shaped; simulated HTTP 429 holds three lanes until the leader
  applies the cooldown; both simulations can be disarmed without firing.
- `screenLockHold.test.ts` (1) — `holdScreenLockReset` holds until released
  and then for a short grace period.
- `serverFreeModePlatform.test.ts` (6) — Server-Free Mode suppresses
  networking only in a bundled-capable Android build (web, iOS and Expo Go
  keep networking with the flag set); it is off on a phone where the switch
  was never set (`loadServerFreeMode()` returns false with nothing stored);
  and a stored staff choice of `'true'` is kept.
- `settingsDeveloperLayout.test.ts` (5) — reads the source of
  `app/settings.tsx` and checks the Developer section: top-level controls in
  order above Debug, the HTTP 429 control once at the start of Debug, each
  subsection heading once and between its boundary controls, and no
  duplicated high-risk QA control.
- `stalePackContent.test.ts` (18) — completion-marker currency in
  `lib/offlineGames.ts`: no marker is not cached; a signed marker matching
  the manifest is cached; a pack update with the same app ID is stale; a
  legacy timestamp marker counts as current; an entry with no pack ids
  relies on the marker. `packSignatureFor` is order-independent, skips
  packless zips and includes icon identity. Replacement cleanup releases the
  obsolete marker without deleting files shared with a retained tile.
  PUBLIC and CMS copies of the same app ID keep separate markers and stay
  independently playable; legacy unscoped copies are claimed only for their
  matching provenance; a delayed old-slot scan cannot authorise content for
  a new slot.

### 3.31 Listing retry after an offline start (`lib/__tests__/listingRetry.test.ts`; DEVSPEC §14, §6A.1) [auto]

**Scope: app.** Issue 4 and issue 56. 27 tests.

- `manifestListingRetryDecision` returns `retry` after an offline first
  launch (listing `error` and `isOfflineFallback`), for a failed listing
  alone, and for a fallback global manifest alone.
- It returns `idle` when the listing is ready and the manifest is live,
  when the error belongs to a bucket that is no longer active, and in
  Server-Free Mode even with a failed listing.
- It returns `wait` in the background, during start-up `loadData`, during
  a slot replacement and while a listing request is loading.
- `listingRetryDelayMs` gives 15 s, 30 s, … 300 s and repeats 300 s.
- The controller (fake timers): no request before the first delay; after a
  failed retry it waits the next delay; once a retry succeeds it stops and
  resets the back-off; passing through `wait` (the listing's own
  `loading`) keeps the back-off; a foreground retry runs at once and
  restarts the back-off; nothing runs while `wait` or `idle`; a retry that
  throws does not stop the schedule; two requests never overlap; `stop()`
  cancels the timer.
- `shouldShowConnectForMoreLanguages` (the "Connect to the internet to see
  more languages." line, DEVSPEC §6A.3): true while the listing for the
  active bucket is in `error`; false when it is ready or loading, when the
  error belongs to the other bucket, and in Server-Free Mode.
- `i18n.test.ts` covers the new `lang.connectForMore` string in all seven
  tables, within the S8.8 length rules.
- `shouldPollFirstOpenConnection` (issue 56, DEVSPEC §5.1): true while the
  onboarding offline pause is shown, the app is active, Server-Free Mode
  is off and the listing is not ready; false once the listing is ready, in
  the background, in Server-Free Mode, and when the pause is not shown.
  `FIRST_OPEN_CONNECT_POLL_MS` is 5 000.

### 3.32 Country, region and `?manifests=` links (`countryDetection.test.ts`, `deepLinkManifests.test.ts`; DEVSPEC §5.4, §6A.1) [auto]

**Scope: app.** Issues 52, 54, 55 and 89. 50 tests.

- `countryForTimeZone`: `Africa/Johannesburg` → ZA, `Africa/Lagos` → NG,
  `Asia/Kolkata` and the legacy `Asia/Calcutta` → IN, `Africa/Nairobi` →
  KE, `America/New_York` → US; `GMT+1` and null → null; every zone in the
  table maps to a two-letter code.
- `guessCountry`: a region the parent chose wins over the time zone
  (`en-ZA` in `Asia/Calcutta` is ZA; `ta-IN` in `Africa/Johannesburg` is
  IN); a factory region loses to the time zone (`US` in
  `Africa/Johannesburg` is ZA, `en-GB` in `Africa/Lagos` is NG, `fr-FR` in
  `Africa/Dakar` is SN); any locale region is used when the zone (`UTC`)
  gives no country; neither → `{country: null,
  source: null}`.
- `localeRegionOf`: the Region in the language tag wins over the MIUI
  region (`en-ZA` with `regionCode` IN → ZA; `zh-Hans-CN` → CN); a tag with
  no Region falls back to `languageRegionCode`, then `regionCode`; nothing
  → null. `en-ZA` on an IN-region phone in `Asia/Kolkata` gives ZA.
- `guessRegion`: the first phone language tied to a region names it
  (`tamil` in IN → `IN-TN`, `isixhosa` in ZA → `ZA-EC`, `hausa` in NG →
  `NG-NORTH`); a language spoken across regions (`hindi`, `english`), a
  country with no region lists (KE) or no country → null.
- Data (issue 54): every code in `countries`, `regions`,
  `regionalEnglishByCountry` and `bcp47ToInternal` exists in
  `assets/standalone-games/languages.json`; IN, NG and ZA have region
  lists; every region list's country has a country list; every
  `regionByLanguage` entry points at a region of that country; no list
  repeats a code.
- `parseDeepLinkManifestIds`: one, two and three comma-separated IDs in
  order; at most three, blanks and repeats dropped; a repeated parameter
  is read like a list; no parameter, or only `?lang=`, → [].
- `planDeepLinkManifestSlots`: one, two and three known IDs fill primary,
  secondary and tertiary in order; an unknown ID is skipped and the later
  ones move up; a non-language manifest counts as unknown; all unknown →
  []; a manifest baked into the APK from the same bucket uses the baked
  copy.
- `decideDeepLinkManifests`: `none` with no IDs; `wait` while the listing
  is loading or failed, or belongs to the other bucket; `install` with a
  plan; `fallback` when no ID is known.
- `onboardingManifestIds` (issue 89): one to three IDs from the install
  referrer; the URL's `manifests` or `?lang=` wins; the referrer is ignored
  on a build with a baked language and once the parent has ticked one; no
  referrer, or an organic one, → [].
- `decideLinkOnSetUpPhone` (issue 89): missing languages fill the free slots
  with nothing removed; with no room the last language the link does not name
  goes; three others replace all three; `have` also offline; `wait` for the
  active listing; `offline` on a failed listing and in Server-Free Mode;
  unknown IDs are skipped, all unknown is `unknown`.

### 3.33 Language tick list and save plan (`lib/__tests__/languageChoices.test.ts`; DEVSPEC §5.1, §11.1, §14.1) [auto]

**Scope: app.** 14 tests.

- `toggleLanguageChoice`: at most three (`MAX_CHOSEN_LANGUAGES`); taps add
  in order and a second tap removes; a fourth language is ignored; a
  pre-loaded and a downloaded copy of the same manifest are different
  choices (`sameSelection` compares manifest ID, source and delivery).
- `choicesFromSlots`: the slots give the ticked list, first slot first.
- `planLanguageSave`: nothing changed gives no steps; adding fills the next
  empty slot with nothing removed; adding two fills both slots in tick
  order; removing the second moves the third up (set before cleared);
  removing the first moves the others up; replacing the second moves the
  third up and puts the new one last; an empty list changes nothing.
- `runSlotChanges`: runs in order, numbers only the downloads, stops at the
  first failure and always clears the step.

### 3.34 Supported Android versions (`lib/__tests__/androidVersionRange.test.ts`; DEVSPEC §1) [auto]

**Scope: app.** 3 tests on `app.json`: `minSdkVersion` is 24;
`compileSdkVersion` is 37 and `targetSdkVersion` is 36; no `maxSdkVersion`
is set.

### 3.35 Rive support by Android version (`lib/__tests__/riveSupport.test.ts`; DEVSPEC §7) [auto]

**Scope: app.** 7 tests on `osSupportsRive`: false on Android API 24, 26 and
28; true on API 29, 36 and 37; true on iOS and false on web.

### 3.36 Language per child (`lib/__tests__/childLanguages.test.ts`; DEVSPEC §7A.5) [auto]

**Scope: app.** 11 tests: four children play in three different languages; a
child with no choice, or whose language was removed, plays in the first
language; a choice follows its language to another slot; the same bucket wins,
and a republished language is found by name; on the first start every child
keeps the phone's one language; choices survive a restart, quick changes keep
the last one, and unreadable text is ignored.

### 3.37 Per-app play clock (`lib/__tests__/appPlayClock.test.ts`; DEVSPEC §4, §7.2, §10.3) [auto]

**Scope: app.** 7 tests: time is recorded at each tick and stops with the
game; a tick in the background adds nothing, nor does a return that closes
the game; the clock does not start in the background; each game's time stays
with whoever opened it, the parent included, and a late stop does not end the
next game. Two source checks: the return from the background uses
`router.dismissTo('/')`, and the page and its clock depend on focus.

### 3.38 A coach link acts once (`lib/__tests__/launchLinkOnce.test.ts`; DEVSPEC §7D.6) [auto]

- The plugin's edit of a generated `MainActivity`: an old coach link is
  dropped before `super.onCreate`, a newer link becomes the activity's
  intent, applying it twice or to CRLF text gives the same result, and a file
  of another shape stops the build. The plugin is listed in `app.json`.
- A `/coach` link counts as a coach link only with a coach id, before or
  after the `#`; `/coach?manifests=…` does not.
- An old link's `manifests` value is kept, with or without a coach, and the
  rewritten link carries `cr_reopened=1`; blank IDs or IDs after the `#` are
  not languages.
- What the edit does on a phone is checked by hand (§10.30).

### 3.39 Links to a known screen (`lib/__tests__/deepLinkRoutes.test.ts`; DEVSPEC §4) [auto]

- The screen is read from the host or the path of a link; `home`, `settings`,
  `parent-home` and `onboarding` are known; coach links, unknown screens and
  empty links are left alone.

### 3.40 Coach link host files (`lib/__tests__/coachLinkSite.test.ts`; DEVSPEC §7D.6) [auto]

- `app.json` has the package `org.curiouslearning.parent`, the scheme and the
  verified https filter for the address in `lib/litCoach.ts`.
- `assetlinks.template.json` names the same package; each fingerprint is a
  full SHA-256 or a placeholder, and none is the Android debug key.
- The landing page's own script, run on a coach link: "Open Curious Reader"
  names the 2.0 package and carries the coach, the store link is the 2.0
  listing with the coach, language and campaign in its referrer, and the
  first falls back to the second. A `?manifests=` link passes its three IDs
  on, and the Play Store referrer carries one, two or three IDs, alone or with
  a coach. The wording follows the kind of link. A phone that is not Android
  gets no app link.

## 4. Native module tests [not automated]

**Scope: app.**

**Status: not automated.** No test file exists for this section; the cases below are the intended coverage.

`modules/installed-app` (Android, Kotlin) exposes `getInstallerPackageName`,
`getInstallReferrer` and `decryptMetaReferrer`. `modules/skan` (iOS) exposes
`updateConversionValue`. Neither module has a test directory; their behaviour
is checked on device (§10.9).

- `getInstallerPackageName` returns the package set by the test harness.

Withdrawn: the cases for `findFileInDownloads`, `listZipsInDownloads` and
`saveFileToDownloads`. Those functions were removed from the Kotlin module
with the phone-to-phone sharing feature.

## 5. Integration tests [not automated]

**Scope: app.** §5.1–§5.6 have no test harness: the client Jest environment is plain Node and cannot mount a screen. §5.7 described the CMS server's test suite and was removed on 2026-11-30.

### 5.1 Onboarding state machine

**Scope: app.**

**Status: not automated.** No test file exists for this section; the cases below are the intended coverage.

For each combination in the truth table, mount `app/onboarding.tsx`
with the relevant `AppContext` mock and assert the initial step.

| Platform | Persisted onboarding level | isOnboarded | Initial step |
|----------|----------------------------|-------------|--------------|
| any | none | false | `primary` (language screen) unless a baked PRIMARY role auto-enters the journey |
| Android | `primary` | false | `primary` |
| Android | `avatar` | false | `journey`, the Choose Avatar screen (§5.2 resume) |
| Android | a removed screen's slug (`promise`, `social_proof`, `commitment`, `reminder`, `journey_<n>`) | false | `journey`, the Choose Avatar screen |

- **Auto path:** with a committed baked PRIMARY choice and no deep link,
  assert the language screen is never rendered and the journey is shown
  with no download.
- **Language choice → journey handoff** (DEVSPEC §5.1/§5.4): tick
  languages that are not pre-loaded and tap "Continue"; assert no alert
  when online, then that `replaceManifestSlot` is awaited for each ticked
  slot, Primary first, behind the `OfflineSetup` overlay and the step becomes `journey`
  only after it resolves. A rejection returns to the language screen with
  the error shown; an abort returns there with no error.
- **One language only:** assert the onboarding language screen has no
  secondary choice and no "None" row.
- **Online? gate:** with no languages and no preload choices, or an
  offline fallback with no preload choices, assert the pause screen
  ("Connect to the internet") and that nothing is persisted. It
  is never rendered while the step is `journey`.
- Assert `markOnboarded()` and routing to `/` happen when the avatar
  screen's "Ready to play" is tapped, and that `markOnboarded()` is not
  called without a committed Primary (the wizard returns to `primary`).

### 5.2 Onboarding resume (Android, DEVSPEC §5.2)

**Scope: app.**

**Status: not automated**, apart from the unit test in the first bullet. No test file exists for the other cases; they are the intended coverage.

- Unit (`lib/__tests__/onboardingLevels.test.ts`, §3.24): the level → step
  and level → journey-screen mapping, including the removed screens' slugs.
- **Write-back**: stepping through onboarding persists
  `@cr_onboarding_level_v1` (`primary`, `avatar`); completion
  writes `'all'`. Assert the mount-time default never overwrites a stored
  level before it has been read.
- **Journey resume**: persist `avatar`, remount. Assert
  `step === 'journey'` opening on the avatar screen.
- **iOS/web**: no resume — the wizard always starts at `primary`.

### 5.3 Bundled-content readiness (DEVSPEC §12)

**Scope: app.**

**Status: not automated.** No test file exists for this section; the cases below are the intended coverage.

- **Scan counts bundled apps**: with no `cr-offline/` sentinels but a
  valid baked index, assert AppContext's
  scan includes the bundled-current apps in `locallyAvailableAppIds`
  and the boot onboarding-reset check treats them as available.
- **Stale baked pack falls back to download**: with a baked index whose
  pack ids are out of date, assert the app is NOT counted available
  and the normal pack download runs for it.
- **Backfill exclusion**: bundled-current apps are excluded from the
  mid-session backfill download set.
- **WebView URI**: opening a bundled-only app loads
  `file:///android_asset/cr-bundled/engines/<engine>/index.html` with
  the query params preserved; a downloaded copy of the same app wins
  over the bundled one.

### 5.4 Manifest fallback

**Scope: app.**

**Status: not automated.** No test file exists for this section; the cases below are the intended coverage. The fallback logic itself is unit-tested in `manifestFallback.test.ts` (§3.3).

- Disconnect network and clear the cached manifests in AsyncStorage (the
  keys are bucket-qualified). Boot. Assert
  `webApps.length > 0` (from bundled `games-index.json`) and
  `isFromCache === true`.

### 5.6 Onboarding journey (DEVSPEC §5.5, UISPEC S1.2)

**Scope: app.**

**Status: not automated.** No test file exists for this section; the cases below are the intended coverage.

The cases are checked on device (§10.16).

- **One screen**: Choose Avatar. No Daily Reminder, Promise, Social Proof
  or Commitment screen, no progress dots, no back button, no speaker button.
- **No permission** is requested.
- **Avatar → finish**: with no selection there is no button; after a tap,
  "Ready to play" calls `setChildAvatar` then `onFinish`.

## 5.7 Server (CMS backend) Jest layer (`server/__tests__/`) [auto]

_Removed 2026-11-30. This section described the CMS server of the source repository `tinsleygalyean/Curious-Learning-Deploy`; the app's contract with a content server is DEVSPEC §14.4._

### 5.7.1 Isolation design (per-run test DB + blob store)

_Removed 2026-11-30. This section described the CMS server of the source repository `tinsleygalyean/Curious-Learning-Deploy`; the app's contract with a content server is DEVSPEC §14.4._

### 5.7.2 Language-gating suite (`language-gating.test.ts`)

_Removed 2026-11-30. This section described the CMS server of the source repository `tinsleygalyean/Curious-Learning-Deploy`; the app's contract with a content server is DEVSPEC §14.4._

### 5.7.3 Manifest-versioning suite (`manifest-versioning.test.ts`)

_Removed 2026-11-30. This section described the CMS server of the source repository `tinsleygalyean/Curious-Learning-Deploy`; the app's contract with a content server is DEVSPEC §14.4._

### 5.7.4 Static-publisher suite (`static-publisher.test.ts`)

_Removed 2026-11-30. This section described the CMS server of the source repository `tinsleygalyean/Curious-Learning-Deploy`; the app's contract with a content server is DEVSPEC §14.4._

### 5.7.5 Rebuild/publish status-endpoint suite (`static-rebuild-endpoint.test.ts`)

_Removed 2026-11-30. This section described the CMS server of the source repository `tinsleygalyean/Curious-Learning-Deploy`; the app's contract with a content server is DEVSPEC §14.4._

### 5.7.6 R2 cache/invalidation unit suite (`r2-invalidation.test.ts`)

_Removed 2026-11-30. This section described the CMS server of the source repository `tinsleygalyean/Curious-Learning-Deploy`; the app's contract with a content server is DEVSPEC §14.4._

### 5.7.7 CMS session lifecycle (`roles-authorization.test.ts`)

_Removed 2026-11-30. This section described the CMS server of the source repository `tinsleygalyean/Curious-Learning-Deploy`; the app's contract with a content server is DEVSPEC §14.4._

### 5.7.7a Google sign-in callback resilience (`oauth-callback.test.ts`)

_Removed 2026-11-30. This section described the CMS server of the source repository `tinsleygalyean/Curious-Learning-Deploy`; the app's contract with a content server is DEVSPEC §14.4._

### 5.7.8 Personal MCP tokens and chunked upload (`mcp-tokens.test.ts`, `mcp-upload-journey.test.ts`, `mcp-chunked-upload.test.ts`)

_Removed 2026-11-30. This section described the CMS server of the source repository `tinsleygalyean/Curious-Learning-Deploy`; the app's contract with a content server is DEVSPEC §14.4._

## 6. End-to-end (web) [not automated]

**Scope: app.**

**Status: not automated.** No test file exists for this section; the cases below are the intended coverage.

No browser test tool is installed. Intended coverage on the Expo web build:

### 6.1 Onboarding (web)

- Fresh storage → `/onboarding` is the first route, showing the language
  screen ("Choose languages"); web never presets a language.
- Tick a language and tap "Continue"; the progress overlay shows with no
  question, then the Choose Avatar screen.
- **Journey → profile**: pick an avatar → "Ready to play" lands on the
  profile screen.

### 6.2 Profile picker

- Tap Parent → `/parent-home`.
- Tap Child → `/home`.
- With two seeded children: grid shows two avatars; tapping the second
  routes to `/home` with that child active.
- Parent home: first child selected; tapping the second swaps the cards;
  plus opens Choose Avatar without the used avatars; no plus at four.
- Settings › Children: Cancel keeps the child, Remove removes it; the
  button is disabled with one child.

### 6.3 Home

- AppCards render with badges.
- Tap card → `/webview?url=&title=&appId=`.

### 6.4 Settings

- Languages → untick one, tick another, Save → "Remove languages?" →
  on Remove, manifest filtering changes.
- Developer PIN: typing `314159` reveals the toggles; `111111` does not.
- Block Outside Traffic toggle is OFF by default and persists across
  reload once toggled ON.

## 7. End-to-end (Android) [manual/device]

**Scope: app.**

**Status: not automated.** No test file exists for this section; the cases below are the intended coverage.

No scripted device flows exist. The cases below are run by hand on a real
or emulated Android with a build installed.

### 7.1 Onboarding, preloaded and offline

- Preconditions: a build whose preload config (`CR_PRELOAD_CONFIG`,
  DEVSPEC §12) has a `PRIMARY` manifest, storage wiped,
  emulator airplane-moded.
- Launch app. Assert the offline pause and the language screen are NOT
  shown; Choose Avatar is shown and "Ready to play" lands on the
  profile screen with no network.
- Assert home shows the preloaded AppCards with no cloud badges and a
  game opens from `file:///android_asset/cr-bundled/...`.

### 7.2 Outside traffic blocked

- Onboard, open any game. Inject a `window.fetch('https://example.com')`
  via `webview executeJavaScript`. Assert console contains
  `[CR-NetGuard] blocked`. Assert no network call leaves the device
  (verified via `adb shell tcpdump -i any -n host example.com` returning
  zero packets in a 5 s window).

## 8. Pipeline tests

**Scope: app.** §8.1–§8.3 have no test file. §8.4–§8.6 described the CMS server of the source repository and were removed on 2026-11-30.

### 8.1 Manifest generator

**Scope: app.**

**Status: not automated.** No test file exists for this section; the cases below are the intended coverage.

1. Start from the committed ZIPs and inputs in `assets/standalone-games/`.
2. Run `node scripts/build-manifest.js`.
3. `git diff assets/standalone-games/games-index.json` must show no change
   other than the `generatedAt` timestamp.

### 8.2 appId stability

**Scope: app.**

**Status: not automated.** No test file exists for this section; the cases below are the intended coverage.

1. Run generator with snapshot A. Capture mapping.
2. Run generator with snapshot B (= A + one new langCode for an existing
   engine). The new entry gets a new appId; **every existing entry must
   keep its appId.**

### 8.3 Standalone include filter

**Scope: app.**

**Status: withdrawn.** `scripts/build-manifest.js` no longer reads
`standalone.config.json` and no longer writes
`lib/standaloneGameAssets.generated.ts`; the in-APK standalone mode was
removed, so there is nothing to filter.

### 8.4 Server content CMS (DEVSPEC §6.3, §6.9)

_Removed 2026-11-30. This section described the CMS server of the source repository `tinsleygalyean/Curious-Learning-Deploy`; the app's contract with a content server is DEVSPEC §14.4._

### 8.5 Production seeder (DEVSPEC §6.9)

_Removed 2026-11-30. This section described the CMS server of the source repository `tinsleygalyean/Curious-Learning-Deploy`; the app's contract with a content server is DEVSPEC §14.4._

### 8.6 PUBLIC CDN, CORS, and invalidation

_Removed 2026-11-30. This section described the CMS server of the source repository `tinsleygalyean/Curious-Learning-Deploy`; the app's contract with a content server is DEVSPEC §14.4._

## 9. Performance benchmarks [manual/device]

**Scope: app.**

**Status: no run recorded.** There is no `docs/perf/` directory yet. Run on
a Pixel 4a-class device and record the numbers in `docs/perf/<date>.md`.

| Scenario | Budget | Measure with |
|----------|--------|--------------|
| Cold boot → profile picker | ≤ 2.0 s | `adb shell am start -W` totalTime |
| Profile → home | ≤ 0.5 s | `console.time` in `app/index.tsx` |
| Home tap → game ready | ≤ 5.0 s | `game_ready` postMessage timestamp |
| Home tap → game ready (APK-preloaded, uncached) | ≤ 5.0 s | Same, on a fresh install with baked content |

## 10. Manual device checklist [manual/device]

**Scope: app.**

Run before every release. Results are recorded in place below; there is no
separate `docs/release/checklist-<version>.md` file.

### 10.1 Onboarding

**Scope: app.**

- [x] Fresh install of a build with a baked PRIMARY role, **airplane
      mode on** → no "Connect to the internet" pause and no language screen;
      the only screen is Choose Avatar, and "Play" opens the
      profile screen. No progress dots, no permission prompt.
      (Passed 2026-11-29, §10.18.)
- [ ] Fresh install with **no preset primary** (or opened from a link with
      `?lang=`) → the language screen ("Choose a language") is shown first,
      with no Continue button, no second-language choice and no "None" row.
      With no preset primary it appears after the "Loading…" spinner, which
      lasts until the Play Store has answered and at most 2 seconds.
- [x] Fresh install of a build with a baked PRIMARY role, **online**, with
      the Server-Free switch never touched → no language screen; the only
      screen is Choose Avatar. Afterwards Settings › Language lists "More
      languages" from the live listing. (Passed 2026-11-29, §10.18.)
- [ ] Play install through a coach link that carries a language (`l=`), on
      a build with a baked PRIMARY role → no language screen; Choose Avatar
      in the baked language; the coach is added.
- [ ] Play install through a coach link that carries a language (`l=`), on
      a build with **no** baked PRIMARY role → the language screen opens
      with that language's row marked; nothing downloads until the parent
      taps a language and confirms.
- [ ] On the language screen, tick up to three languages that are not
      pre-loaded and tap "Continue": no question, the "Getting ready"
      overlay, then the Choose Avatar screen. Offline, "Continue" says
      "No internet" and the ticks stay.
- [ ] "Suggested" languages appear first with the device's region in the
      rationale line; "See all languages" reveals the rest without
      duplicating the shortlist. On a device with no region the list is
      alphabetical with no rationale line.
- [ ] Settings → Languages opens the **same screen** full-screen with a
      back arrow, the title "Languages", the chosen languages ticked and
      "Save". Back changes nothing; Save asks only when a language is
      removed.
- [ ] No device and no connection: the offline pause appears and "Try
      again" proceeds once online; relaunching restarts onboarding.
- [ ] There is no Daily Reminder screen and no notification-permission
      prompt (removed 2026-11-20; §10.16).
- [ ] Android: interrupt onboarding on the avatar screen and relaunch → it
      resumes on the avatar screen.
- [ ] Upgrade over a build that was part-way through an older journey
      (five screens, or the reminder screen) → onboarding resumes on the
      avatar screen.
- [ ] The avatar screen has no speaker button and plays no narration.
- [ ] Kill the app before "Ready to play" → relaunch is still in
      onboarding (the onboarded flag is never written early).
- [ ] The avatar chosen replaces the child icon on the profile "Child"
      button.
- [ ] No intro video, testimonial or commitment screen appears anywhere.

### 10.2 Profile selection

**Scope: app.**

- [ ] Child entry goes straight to home (no camera, no capture step).
- [ ] **Upgrade:** install the previous build, play FTM to level 3, upgrade.
      One child, same avatar, level 3 still shown in the game and on
      Parent home; Firestore `child` doc id unchanged.
- [ ] **Per-child game progress:** add child B; B starts FTM at level 1;
      play B to level 2; return to A → A is still at level 3; B again →
      level 2. Repeat with one CRWP book (position/completion state).
- [ ] Repeat the previous item with the device offline and after an app
      kill between switches.
- [ ] With an engine build that predates the per-child rule, children
      share that engine's progress and nothing crashes (expected until the
      engine is updated).
- [ ] The profile screen's child half is labelled "Child" with one child
      and with several; the child home header shows the avatar of the child
      just tapped, and changes when a different child is chosen.
- [ ] Four children: four live avatars animate together on the lowest-RAM
      test phone without a crash or visible stutter.
- [ ] Remove child B with confirmation: B gone from all three screens, B's
      avatar selectable again, B's Firestore `child` doc shows `removed_at`
      and its `app_summary` docs are still present.
- [ ] After an upgrade from a face-recognition build, no Profiles
      section or Face Recognition switch appears anywhere in Settings.

### 10.3 Home + WebView

**Scope: app.**

- [ ] All AppCards render — both FTM game tiles and CRWP book tiles for
      the active language, sharing a single grid.
- [ ] Cloud-download badge appears only on uncached.
- [ ] Tap → game / book loads in ≤ 5 s from cache.
- [ ] Orientation locks correctly per title.
- [ ] WebView has no native header — the game canvas reaches the top of
      the screen and the floating circular Back button is visible at the
      top-left over `insets.top + 8 / insets.left + 12`.
- [ ] Tapping the floating Back button returns to home.
- [ ] Error / web-fallback states still show the traditional toolbar
      with a Back button + title (no floating button).

### 10.4 Parent + Settings

**Scope: app.**

- [ ] Parent home shows Resources only if `user_type==='parent'` apps
      exist.
- [ ] Weekly goal updates after a play session.
- [ ] FTM progress card shows current level.
- [ ] Language change with cached content warns first.
- [ ] (Superseded: Settings has no "Download all" control; a download
      starts from a language choice, §10.1 and §10.11.) Download all from
      Settings works and shows progress.

### 10.6 Developer section

**Scope: app.**

- [ ] PIN `314159` unlocks; `111111` does not.
- [ ] Block Outside Traffic defaults to OFF on a fresh install.
- [ ] Block Outside Traffic OFF → layers 2/3 inactive (the baked-in CSP
      still applies).
- [ ] Block Outside Traffic ON → game cannot reach `https://example.com`
      (verified via Charles/proxy or `tcpdump`).
- [ ] Data Sync Debug ON adds verbose `[CR-Data]` log lines for each
      `cr_event` ingest and container flush; the read-only Data Pipeline
      block shows reporting-available status and recent ingests.
- [ ] Ad Conversion Milestones block lists all nine milestones with
      "Fired <date>" / "Not fired" per row; "Reset fired milestones (QA)"
      shows a destructive confirm and resets every row to "Not fired".
- [ ] App Log Copy + Clear + Share work.
- [ ] Device ID is 26 lower-case letters and digits followed by a date-and-time stamp of digits (`lib/userId.ts`).
- [ ] (Superseded 2026-11-20 by §10.14: the code moved to My Lit Coach.) The QR icon on the Device ID card opens the coach code (UISPEC S6.4); in airplane mode a second phone's camera reads it and the text starts `CRP1/` followed by the device ID in upper case, with one section per child.
- [ ] Install Attribution card shows install source, installer package,
      referrer status (+ network), and the campaign label; a captured
      referrer shows the selectable `raw: …` line (UISPEC S6.5).

### 10.7 Offline lockdown

**Scope: app.**

- [ ] After full onboarding, enable airplane mode; cold boot.
- [ ] Profile picker, home, every cached app, settings, parent home
      all work.
- [ ] WebView shows no console errors related to blocked network calls
      (NetGuard blocks should be tolerable; broken assets should not).

### 10.8 Data pipeline

**Scope: app and reporting backend.**

(Requires an EAS / dev-client build — reporting is disabled in Expo Go / web,
and on a study build while `telemetryConfig.ts` holds placeholders. Where the
data lands depends on the build (DEVSPEC §15.0): a **main build** writes
`sessions_v2` / `summary_v2` in project **`curious-reader-parent`**; a **study
build** writes `user_sessions_data` / `summary_data` in project
**`crparent-cms`**. The checks below name the study collections; substitute
the main ones for a main build.)

- [ ] **Split (main build):** after a play session and a summary flush, the
      new documents are in `sessions_v2` / `summary_v2` in
      `curious-reader-parent` and **nothing new** for this `cr_user_id`
      appears in `crparent-cms`.
- [ ] **Split (study build):** the reverse — documents arrive in
      `crparent-cms` only.
- [x] **Upgrade from 1.2.0 (main)** (history: no longer possible since the
      package id changed, §10.33)**:** install the new build over the published
      1.2.0. `cr_user_id` is unchanged, the install's `user_profiles`
      document is left as it was, and its new records appear in `summary_v2`.
      (Passed 2026-11-25 from a locally built v1.2.0 tag, not the Play-signed
      app: same `cr_user_id`, `user_profiles` unchanged after the upgrade,
      install, child and FTM `app_summary` records written on the first
      flush, `date_of_install` and `onboarding_commit_choice` carried over.)
- [x] **Upgrade carries per-app totals:** in the same upgrade, time played
      in a game under 1.2.0 (its `app_usage_totals` entry) appears as an
      `app_summary` record for the first child with the same seconds and
      sessions. (Passed 2026-11-25: 120 s / 1 session under 1.2.0, 164 s /
      2 sessions after 44 s more in the new build; `max_level_completed: 1`
      now reported, where 1.2.0 had sent `ftm_max_level_completed: {}`.)
- [x] **Upgrade preferred in the warehouse:** after the next nightly run the
      upgraded install has a `parent` row with `is_preferred = TRUE` and a
      `parent_1_2_0` row with `is_preferred = FALSE` in
      `analytics.installs_all`, and appears once in `installs_best` and in
      cohort `parent-all`. (Passed 2026-11-26 for the 2026-11-25 upgrade
      install, after the unattended 09:00/09:30 UTC runs.)
- [x] **One child record on a first launch (issue 32):** on a fresh install,
      reach the first summary flush with no tap after the avatar screen
      (leave the app to background it). The install has exactly one `child`
      record, carrying the chosen avatar, and its `app_summary` records use
      the same `child_id`; `cr_user_id` is the same on the install record,
      the child record and the session events. (Passed 2026-12-01 on a
      Samsung SM-S166V, preview APK of commit `d92d9f5`, after uninstalling
      the earlier app: the app opened on Choose Avatar and was sent to the
      background with no tap; that flush wrote one install record and one
      `child` record with no avatar yet, and the onboarding event carried the
      same `child_id`. After choosing an avatar and tapping Play, the same
      `child` record held `avatar: a02` and there was still only one; both
      onboarding events and the install record's `metadata.child_id` named
      that child, under one `cr_user_id`. No game was played, so no
      `app_summary` record was checked.)
- [x] **No duplicate child records in the data (issue 32):** in
      `curious-reader-parent`, against the raw `summary_v2` records (not a
      view that may already de-duplicate), group the `record_type: 'child'`
      records by `cr_user_id` and look for an install with a child record
      that has no avatar, zero seconds and zero sessions beside a real one;
      for the device id, look for the same `date_of_install` and
      `install_referrer` under two `cr_user_id` values. Phones with two to
      four real children appear legitimately. Builds from this repository
      never report to `crparent-cms` (no `eas.json` profile sets
      `extra.study`), so that project is the study team's check, not this
      one. (Passed 2026-12-02: `summary_v2` held 11 install records and 18
      `child` records, every child record under an install and every install
      with at least one child. No install had an empty child record beside
      another child; the five installs with two or three children had a
      different avatar and play time on each, added minutes to days apart.
      No `date_of_install` and referrer appeared under two `cr_user_id`
      values. The data so far comes from test phones only.)
- [x] **Recent play dates on the server (DEVSPEC §15.3):** install the
  build over an existing install, play as one child, send the app to the
  background with a connection, and read that phone's `child` documents in
  `summary_v2`. Each live child has `recent_play_dates` (an array, today
  first for the child who played, `[]` for a child with no play in 28 days)
  and `recent_play_as_of` equal to the phone's local date, and the listed
  days match the 28-day pattern in the visit code built the same day.
  (Passed in part 2026-12-07 on a Galaxy A16 with EAS preview build
  `51b59989`, installed over the 2026-12-02 build with its data kept: the
  phone's one child, with no play before, was left in the child area for
  about a minute and the app sent to the background; within 30 seconds the
  `child` record in `curious-reader-parent` `summary_v2` held
  `recent_play_dates: ['2026-12-07']`, `recent_play_as_of: '2026-12-07'`
  and `last_active_date: '2026-12-07'`. Not checked on a phone: the empty
  list for a child with no play, a list of several days, a removed child,
  and the comparison with the visit code; the unit tests of §3.21 cover
  those.)
- [x] **Book seconds in the visit code and `is_book` on the server
  (DEVSPEC §7C, §15.3):** with the build installed over an existing
  install, open a book as a child for a minute or more, go to Parent home
  and note the Books row's minutes, open the visit code and decode it:
  child field 10 is `P+S` and whole minutes of the first item equal the
  Books row. After a flush, that child's `app_summary` records in
  `summary_v2` each carry `is_book`, `true` on the book's record and
  `false` on a game's.
  (Passed in part 2026-12-07 on a Galaxy A16 with EAS preview build
  `7da0d7c2`, installed over the earlier build with its data kept: the
  phone's one child had "The Lost Doll" open for about a minute and a half;
  Parent home then read "English · Books — 1 of 240 minutes"; the visit
  code decoded with a good check value and child field 10 `95+` (95
  seconds in English, no second language; 95 seconds is 1 whole minute);
  after the app went to the background the child's
  `crwp-the-lost-doll` / `english` record in `curious-reader-parent`
  `summary_v2` held `is_book: true` and `usage_seconds: 95`. Not checked
  on a phone: a second language, and `is_book: false` on a game's record,
  because the child has not played a game; unit tests cover both.)
- [x] **Main rules, in the Firestore emulator (issue 72):** with
      `firestore.main.rules` loaded, an anonymously signed-in device cannot
      get, list or delete a document in any collection, cannot create or
      update one in `user_sessions_data`, `summary_data`, `user_profiles` or
      an unlisted collection, and can create and update in `summary_v2` and
      `sessions_v2`. Without sign-in everything is denied.
      (Passed 2026-12-23: 60 of 60 requests as expected; the previous rules
      fail 15 of the same 60, all on the three 1.2.0 collections.)
- [ ] **Main rules, after publishing (issue 72):** the rules live in
      `curious-reader-parent` match `firestore.main.rules` exactly, and a 2.0
      build then adds new documents to `summary_v2` and `sessions_v2`.

- [x] Complete an FTM level inside the container → the (child, app,
      language) `app_summary` record shows `max_level_completed` on the next
      flush, and the `ftm_level_1_complete` milestone event appears in
      `user_sessions_data` (doc id = `payload_id`, `schema_version: 2`,
      `metadata` + `attribution` stamps, `child_id`, `synced_at` server
      timestamp). No `ftm` session event is expected: the bundled games and
      books send none (DEVSPEC §15.3). (Passed 2026-11-25 for two children
      in English and one in Afrikaans; in all of `sessions_v2` to date no
      event has an `app_id` other than `cr-*`.)
- [x] Child names never upload: with children named on the phone, no
      `summary_v2` or `sessions_v2` document contains the names. (Passed
      2026-11-25.)
- [x] Removed child: removing a child writes its `child` record once more
      with `removed_at` set; its `app_summary` records stay as last written;
      the nightly `child_summary` row has `is_removed = TRUE`. (Passed
      2026-11-25; the table row checked by running the nightly SQL read-only.)
- [x] Lit Coach on the install record: adding a coach by link writes
      `lit_coach_id`, `lit_coach_set_at` and `lit_coach_changed_at` to the
      install record within seconds; the coach's name and number appear in no
      record. Drafting a Send update writes nothing (by code, DEVSPEC
      §7D.7). (Passed 2026-11-25. The fields are not yet columns in
      `analytics.device_summary`.)
- [ ] Duplicate-payload replay (same `payload_id`) does not double-count the
      local summary aggregate and does not create a second session doc.
- [ ] Invalid collection (incl. the retired `user_profiles`) / invalid op /
      oversized payload → rejected, logged, no crash; valid sibling fields
      still applied on partial failure.
- [ ] Security-rules coverage: with the published rules in place, an
      anonymous device can **write** both collections (`user_sessions_data`,
      `summary_data`) — a completed level and a summary flush land in
      Firestore — and client **reads are denied** (DEVSPEC §15.7).
- [ ] Missing/blocking rule surfaces the cause: without a matching rule the
      writes are denied — the outbox log shows `OUTBOX probe no-ack` /
      `OUTBOX drain paused` and events stay queued; restoring the rule
      drains them. A failed anonymous sign-in (Anonymous provider disabled)
      logs `AUTH ERR auth/operation-not-allowed …` (UISPEC S6.5, DEVSPEC
      §15.7).
- [ ] `firestore.rules` (repo root) matches the rules published in the
      Firebase console for **`crparent-cms`**, and `firestore.main.rules`
      matches those published for **`curious-reader-parent`**
      (documentation-only mirrors kept in lockstep).
- [x] Airplane-mode: N events + summary changes offline → Settings →
      Developer shows the outbox depth; reconnect → all N session events and
      the summary records in the Firestore console; totals correct; no
      duplicates; outbox drains to 0. (Passed 2026-11-25 with one event and
      six summary writes: the event stamped offline at 16:09:58 UTC arrived
      once at 16:13:03; the raw changelog has two rows for it, and
      `analytics.events` merges by `payload_id`, so it counts once.)
- [ ] Outbox cap: force > 5,000 queued events offline (or temporarily lower
      the cap in a debug build) → oldest events are pruned, the Dropped
      events row increments, and after the next flush the install record's
      `dropped_events` shows `total`, `by_sub_app` and first/last timestamps.
- [x] Container summary flush: backgrounding the app writes/updates the
      **install** record `<cr_user_id>` (`record_type: 'install'`,
      `app_id: 'cr-parent-container'`, install/country identity, onboarding
      funnel incl. `reminders_opt_in`, `parent_usage_seconds`/`_sessions`,
      `read_aloud` counters, `dropped_events`, `install_source` +
      `install_referrer`), the **child** record `<cr_user_id>__<child_id>`
      (avatar, `primary_lang`/`secondary_lang`, child usage,
      `last_active_date`) and one **app_summary** record per (child, app,
      language) — a primary-language and a secondary-language FTM produce
      TWO records, each with `usage_seconds`/`usage_sessions` and
      `max_level_completed` where FTM progress exists. (Passed 2026-11-25:
      times within a few seconds of the stopwatch for FTM and three books;
      `reminders_opt_in` and `read_aloud` are still sent but nothing sets them
      on a new install. The two languages were checked on different
      children, not on one child.)
- [x] Third language (issue 15): on a phone with three languages, play Feed
      The Monster to level 1 in the third one. After the next flush the
      `child` record has `tertiary_lang`, and that language's `app_summary`
      record has `usage_seconds` and `max_level_completed`. (Passed
      2026-12-23, Android 16, Afrikaans as the third language.)
- [x] Level completed just before leaving (issue 83): complete a new Feed
      The Monster level, then within a minute press the phone's Home. The
      child's `app_summary` record for that language has the new
      `max_level_completed` without the game being opened again. Repeat,
      leaving the game with the phone's Back and then pressing Home.
      Passed 2026-12-23 on a Redmi (Android 16): level 2, left with Home, and
      level 3, left with Back and then Home, each reached `summary_v2` as
      `max_level_completed` in the report sent when Home was pressed, without
      opening the game again.
- [x] Daily usage events: across a simulated day-rollover, each closed day
      produces exactly ONE `daily_usage` event (sub_app `cr-parent-container`,
      `date`/`seconds`/`sessions`) — re-flushing does not duplicate it —
      while the in-app weekly chart still renders its 7 days from local
      state. Check for duplicates by (install, type, date, child), not by
      `payload_id`: each copy has its own id. (FAILED 2026-11-26 on the
      2026-11-25 upgrade install: opening the app on day 2 sent `daily_usage`
      and `child_daily_usage` for 2026-11-25 twice each, 2 ms apart, with
      correct values (186 s, 2 sessions); two of the four new-format test
      installs in `analytics.events` already had one day doubled. Cause:
      flushes started together at launch both read the high-water mark
      before either advanced it. Fixed in `lib/crEvents/emit.ts` with a
      §3.21 test. Passed 2026-11-28 on a local build with the fix installed
      over the same install: opening the app sent exactly one `daily_usage`
      and one `child_daily_usage` for 2026-11-26 (64 s, 1 session, matching
      the book played that day); a day with no app use sends nothing. The
      doubled 2026-11-25 rows stay in `analytics.events` as test data.)
- [x] First-party events: onboarding step transitions emit
      `onboarding_step` once per level change (`primary` when the language
      screen is shown, `avatar`, `all`); no `reminders_choice`,
      `read_aloud_play`, `onboarding_video` or `onboarding_commit` event is
      emitted any more; each fired ad milestone also lands as a
      `cr-milestones` `milestone` event. (Passed 2026-11-25 on a build with a
      preset language: `avatar`, `all`, then `begin_play`,
      `ftm_level_1_complete`, `play_sessions_3`, `play_10_min`.)
- [ ] Session counting: a fresh launch adds exactly one container session
      (a launch→foreground bounce within ~1.5 s is not double-counted); a
      foreground after backgrounding adds one; closing a game via in-app
      navigation adds none; opening a game bumps that app's `sessions`.
      Entering the child area (avatar tap, or a foreground while a child
      screen is focused) adds exactly one `child_usage_sessions`; parent-only
      activity (Settings, onboarding) adds none.
- [ ] Idempotency of flush: two flushes without new activity leave the
      summary records unchanged (full-replace + unchanged-doc skip — no
      doubling, no extra changelog rows).
- [ ] No GA4 telemetry: confirm `app_open` / `language_selected` /
      `started_in_offline_mode` are gone; the default Firebase app emits
      only §15A ad-conversion milestones.
- [ ] BigQuery spot-check (project `crparent-cms` for a study build; for a
      main build use project `curious-reader-parent` and the
      `sessions_v2` / `summary_v2` export views): row in
      `firestore_export.user_sessions_data_raw_latest` with
      `JSON_VALUE(data,'$.app_id') = 'ftm'`; the install's record set present
      in the `summary_data` export; after the nightly scheduled queries, the
      install appears in `analytics.device_summary` (with campaign columns),
      `analytics.child_summary` and `analytics.app_summary`, and its events
      in `analytics.events`. (2026-11-25: raw export rows present within a
      minute; the deployed nightly SQL matches `scripts/telemetry/sql/`; run
      read-only for the two test installs it gives 2 device, 4 child and 7
      app rows matching the phone. 2026-11-26: after the unattended runs the
      real tables hold those rows — 2 device, 4 child (the removed child
      `is_removed = true`), 7 app with `max_level_completed` 1 for each FTM
      row, and 6 events (4 milestones, 2 onboarding steps). The daily usage
      sent on 2026-11-26 reaches `analytics.events` in the 2026-11-27 run.)
- [x] Nightly schedules: all seven "telemetry nightly: …" scheduled queries
      in `curious-reader-parent` succeed unattended, including the two at
      09:30 UTC. (Passed 2026-11-25: every run from 2026-11-19 to 2026-11-25
      SUCCEEDED; `progress_monthly` gained 1.2.0 rows each day up to
      2026-11-24.)
- [x] Monthly progress (project `curious-reader-parent` only; run
      2026-11-18): `analytics.progress_monthly` has no two rows with the same
      `series_key` and `month_number`; running `progress_monthly.sql` a
      second time adds no rows; for a 1.2.0 install the learner rows match
      its per-day history by hand (checked: 1,862 s in month 1, 1,887 s
      cumulative after month 2); no learner row's cumulative time exceeds the
      profile's lifetime total (6,513 equal, 152 below with a month in
      progress, 0 above); the table joins to `cohort_members` on `user_key`;
      the schedule "telemetry nightly: progress_monthly" exists at 09:30 UTC.
- [x] Cohort layer (project `curious-reader-parent` only; run 2026-11-18):
      `analytics.installs_best` has one row per `user_key`; a `rule` cohort's
      member count in `analytics.cohort_members` equals a direct count of
      `installs_best` with the same filters (checked: Nigeria 791, Kenya 462,
      India with first use in October 2026 1,978); a `group` of two cohorts
      holds the union (1,253); a `list` cohort keeps an id that is not in
      `installs_best`; a group that names itself still resolves; setting
      `is_active = FALSE` or deleting the row removes the cohort at the next
      run; the schedule "telemetry nightly: cohort_members" exists at 09:30
      UTC.

### 10.9 Ad-conversion milestones + install attribution

**Scope: app.**

(Requires an EAS / dev-client build — the layer is inert in Expo Go / web,
DEVSPEC §15A. Use Settings → Developer → Ad Conversion Milestones plus the
`AD_TRACK` App Log lines to observe firing.)

- [ ] Fresh install: all nine milestones show "Not fired".
- [ ] Open any game → `begin_play` fires once (`AD_TRACK milestone
      begin_play crossed` + `GA OK begin_play` in the App Log); opening
      more games never re-fires it.
- [ ] Complete FTM level 1 → `ftm_level_1_complete` fires.
- [ ] 10 minutes of cumulative play → `play_10_min` fires (10-second
      evaluation tick, so within ~10 s of crossing the threshold).
- [ ] Third app session → `play_sessions_3` fires.
- [ ] Once-per-install persistence: kill and relaunch the app after a
      milestone fires → it still shows "Fired <date>" and does not
      re-fire on the next threshold evaluation.
- [ ] Offline queueing: cross a milestone in airplane mode → `GA OK`
      enqueue logged locally; reconnect → the event appears in Firebase
      Analytics (DebugView / Events within 24 h).
- [ ] Expo Go / web inertness: crossing a milestone logs `AD_TRACK SKIP
      … (native SDKs unavailable)` and nothing is sent.
- [ ] Placeholder Meta gating: with `appID` still `0000000000000000`,
      the App Log shows `FB SDK skipped (placeholder app id)` and no `FB
      OK` lines ever appear (Firebase logging unaffected).
- [ ] No advertising identifiers: on iOS NO App Tracking Transparency
      prompt ever appears (any build, any path); with a real Meta App ID
      the App Log shows `FB SDK initialised (LDU, no advertiser IDs)` and
      milestones still produce `FB OK` lines (identifier-free, LDU-flagged
      events). On Android the merged manifest of a release build does NOT
      contain `com.google.android.gms.permission.AD_ID`.
- [ ] iOS SKAdNetwork: crossing a milestone on an iOS device build logs
      `SKAN OK value=<n>` with the fine value from the DEVSPEC §15A.3
      schema; re-crossing a lower milestone after a higher one logs no
      further SKAN update (monotonic high-water mark); Android / Expo Go
      log nothing SKAN-related.
- [ ] QA reset: "Reset fired milestones (QA)" → rows return to "Not
      fired" and thresholds already met re-fire on the next evaluation.

Install attribution (DEVSPEC §15A.4, R-20):

- [ ] Play install with a test referrer (`adb shell am broadcast` is NOT
      sufficient — use Play's internal-test track with a
      `&referrer=utm_source%3Dgoogle%26utm_campaign%3Dtest` install
      link): first launch logs `AD_TRACK referrer: captured
      network=google …` and the Install Attribution card shows
      "captured (google)" + the campaign label.
- [ ] Sideloaded APK (adb / file manager): the card shows install source
      `sideload` and referrer `absent`; no error, no first-launch delay.
- [ ] iOS / web / Expo Go: referrer shows `unavailable` /
      "n/a (no Play referrer on this platform)".
- [ ] Capture-once: relaunching never re-binds the Play referrer service
      (no second `AD_TRACK referrer: captured` line); the stored record
      is reused.
- [ ] Meta key gating: a build WITHOUT
      `EXPO_PUBLIC_META_INSTALL_REFERRER_DECRYPTION_KEY` given a Meta
      referrer shows "campaign unavailable (no decryption key)";
      updating to a build WITH the key logs `AD_TRACK referrer: meta
      campaign decrypted on retry` and the campaign name appears.
- [ ] Summary flush carries attribution: the Firestore install
      doc contains `install_source` and the flattened `install_referrer`
      object (status/raw/network/utm_*/meta_* fields) matching the card.

### 10.10 Parent-engagement notifications (removed)

**Scope: app.**

Removed 2026-11-20 with the notification system. See §10.16 for the checks
that it is gone.

### 10.11 Manifest-slot replacement recovery

**Scope: app.**

This is a **physical Android release-build** test, not a web, mocked
filesystem, or unit-test substitute. It verifies the crash-consistency
contract in DEVSPEC §14.2 and the source/provenance identity contract in
DEVSPEC §14.1–14.2. The detailed operator handoff, device setup, and
evidence-capture commands are in
[`task-208-claude-code-handoff.md`](../handoff/device-validation/task-208-claude-code-handoff.md).

#### Preconditions and instrumentation

- [ ] Use an Android `preview-debuggable` build: release-shaped JavaScript and
      native packaging, with `debuggable true` so `adb shell run-as` can inspect
      the app-private backup directory. Do not use Expo Go for this test.
- [ ] Preserve an existing primary and secondary downloaded language as the
      rollback baseline. Do not uninstall the app or run `pm clear`.
- [ ] Confirm the Developer → Replacement Recovery (QA) card is available,
      all checkpoints are disarmed, the storage-full simulation is off, and
      the journal is absent before starting.
- [ ] Capture `[ManifestSwitch]` logcat events and the raw journal/slot
      snapshot before interruption, after relaunch, and after recovery.
- [ ] After every case, confirm the QA controls are reset to disarmed/off.

The supported one-shot checkpoints are:

| Hook | Interruption point | Expected journal state |
|------|--------------------|------------------------|
| `after-journal-acquiring` + Pause | After backup and durable `acquiring` journal, before acquisition | `acquiring` |
| `after-persist-slots` + Pause | After verification and durable new-slot persistence, before cleanup | `ready` |
| `before-cleanup` + Pause | After commit, before backup/journal cleanup | `ready` |
| `after-journal-acquiring` + Abort | During the in-process rollback path | Cleared after restore |
| Simulate Storage Full | Acquisition fails after backup/journal creation | Cleared after restore |

#### Required interruption matrix

For each case, record the old and new selection, slot, source, manifest ID,
checkpoint, event sequence, journal and backup-directory state, selection after
relaunch, and offline playability.

| Case | Procedure | Required result |
|------|-----------|-----------------|
| A — primary, pre-commit | Arm `after-journal-acquiring` + Pause; begin a primary replacement; force-stop; relaunch offline | Startup finds the `acquiring` journal, restores the old primary, the old game plays offline, and the journal plus backup are reclaimed |
| B — secondary, pre-commit | Repeat A for the secondary slot | Old secondary remains playable; primary selection and content are unchanged; journal and backup are reclaimed |
| C — primary, post-commit | Arm `after-persist-slots` + Pause; allow acquisition, verification, and slot persistence; force-stop; relaunch offline | Startup finalizes the `ready` journal; new primary is selected and plays offline; backup is reclaimed |
| D — secondary, post-commit | Repeat C for the secondary slot | New secondary is selected and playable; primary selection and content remain unchanged; backup is reclaimed |
| E — simultaneous PUBLIC/CMS collision | Acquire the one-app Tinsley Testing manifest in primary from PUBLIC and secondary from CMS, proving both app-ID-187 roots coexist; replace only CMS with another small selection; interrupt its CMS Tinsley reacquisition before commit; then retry | PUBLIC and CMS copies use different source/manifest directories and both play offline; duplicate labels select the exact canonical app by slot; the CMS transaction never overwrites/deletes PUBLIC; interruption restores the prior secondary; retry restores both copies |
| F — simulated low storage | Enable one-shot Simulate Storage Full and begin a replacement | Failure reports ENOSPC, rolls back without committing, leaves the old selection playable, clears the journal, and reclaims the backup; retry succeeds after the one-shot fault clears |
| HTTP 429 spot check | Enable one-shot Simulate Content HTTP 429 and begin a replacement with at least three uncached files | Three file lanes reach a barrier before the simulated response; the shared cooldown holds every peer through Retry-After; three file attempts occur only after resume; per-file delivery verifies without ZIP fallback |
| Abort spot check | Arm `after-journal-acquiring` + Abort and begin a replacement without killing the app | In-process `replacement-failed` → `restore-complete` leaves the old selection selected and playable |

#### Event and provenance assertions

- [ ] Pre-commit interruption includes `prepare-start` →
      `backup-created` → `journal-acquiring-written` →
      `checkpoint-paused`, followed after relaunch by
      `startup-journal-found` → `startup-recovery-restore` →
      `startup-journal-removed`.
- [ ] Post-commit interruption includes `journal-ready-written` and
      `slots-persisted` before `checkpoint-paused`, followed after relaunch by
      `startup-recovery-finalize` and journal removal.
- [ ] A completed transaction includes `verify-result` with a JSON boolean
      (`{"ok":true}` or `{"ok":false}`), not a serialized Promise.
- [ ] A live slot's `source` and `manifestId` remain unchanged when the active
      Content Bucket toggle changes. PUBLIC and CMS copies with equal app IDs
      are still distinct identities.
- [ ] Case E physically shows both same-app-ID roots at the same time under
      `engines/_scoped/PUBLIC/<manifestId>/...` and
      `engines/_scoped/CMS/<manifestId>/...`; selecting the Primary and
      Secondary rows launches each canonical local URI in airplane mode before
      and after the interrupted reacquisition.
- [ ] Case E also captures both source-specific tile icons and Cache Inventory
      rows. Equal app and manifest IDs do not merge availability, and refreshing
      or rolling back CMS does not change the PUBLIC icon or inventory state.
- [ ] Cloud delivery remains per-file. File request starts are paced and bounded,
      and HTTP 429 pauses all lanes using `Retry-After` when supplied rather
      than immediately retrying or falling back to ZIP download/unzip.
- [ ] The one-shot 429 spot check logs
      three barrier arrivals and a three-file barrier-ready marker before
      `simulated-content-429-triggered` → `content-rate-limit-cooldown` →
      `content-requests-resumed` → three request attempts. No attempt occurs
      during the cooldown; resume is at least three seconds after the trigger.
- [ ] Before a physical network-acquisition case, Server-Free Mode is OFF.
      That is the default; check the switch on a phone where staff may have
      turned it on. Device data is preserved with upgrade installs; `pm clear`
      is not part of the matrix because it destroys the rollback baseline.
- [ ] The completion marker and cache inventory remain scoped to the selected
      source/manifest. No bytes from the old source are accepted as current
      for the new source.
- [ ] After every recovery or failed replacement, the replacement journal is
      absent and the backup directory is empty or absent.
- [ ] The preloaded → downloaded → offline-restart → collision → refresh →
      rollback release-device sequence follows
      [`task-226-claude-android-device-handoff.md`](../handoff/device-validation/task-226-claude-android-device-handoff.md)
      and retains its screenshots, scoped-root listings, slot snapshots, and
      filtered logcat as one evidence bundle.
- [x] `curiouslearningparent://settings` opens Settings on both cold and warm
      Android starts; the foreground reset must not redirect it to Home.
      (Passed 2026-12-28, §10.31.)

### 10.12 Design system (UISPEC S8.7)

**Scope: app.**

- [ ] Profile, child home, parent home, Settings, the language screen, both
      onboarding screens and Add child (the notification card went with
      notifications on 2026-11-20): primary
      buttons and links are CL Pink, headings are in the heading face, body
      text in the body face, no coral or purple remains.
- [ ] No white text or icon sits on teal or yellow; the Parent circle is
      CL Teal with a black icon; small teal icons are CL Teal.
- [ ] Status bar icons are dark on every light screen, including onboarding.
- [ ] With the interface in Hausa, Yoruba and Igbo, headings show ɓ ɗ ƙ,
      ẹ ọ ṣ and ị ọ ụ ṅ in the same face as the letters around them.
- [ ] Nothing is clipped or wrapped badly by the wider heading face on a
      small phone.

### 10.13 Child names (UISPEC S2.1, S5.1, S6.2, S6.4)

**Scope: app.**

- [ ] Parent home shows "Child 1" with a pencil above This week; the pencil
      opens the editor; saving "Ada" shows "Ada"; saving an empty name shows
      "Child 1" again.
- [ ] The profile screen shows no name until one is set; with one child the
      set name replaces "Child"; with several, only named children show a
      name under the avatar.
- [ ] Settings lists children by name.
- [ ] With a named child the QR screen shows the "Share children's names"
      switch (on) and says names are included; the decoded code carries the
      name. Switched off, the hint says no names and the decoded code has
      none. The choice survives closing and reopening the app.
- [ ] After connecting and flushing, the child's online record has no name
      field.

### 10.14 Lit Coach (UISPEC S5.3, S6.4) — superseded in part

**Scope: app.** The app now labels the role "Reading Coach"; the items below keep the wording seen on 20 Nov.

(2026-11-23: the pending, refresh, switch and confirmed cases below no longer exist; see §10.17. The checks are kept as the record of what was verified on 20 Nov.)

Tapped links (`adb shell am start -a android.intent.action.VIEW -d
'curiouslearningparent://coach?...'`) run the same rules as the scanner and
are how the arrival cases are driven without a second phone.

- [x] No coach: the Parent screen ends with "Add my Lit Coach"; Settings has
      no My Lit Coach section and the Device ID card has no QR icon.
- [x] The scanner opens on the back camera with its title, frame and hint.
      The first time, the camera prompt appears; after "While using the app"
      the scanner is still open (it was closed by the profile-screen reset
      before `lib/screenLockHold.ts`). The app holds the camera permission
      and not the microphone.
- [x] (Superseded 2026-11-23: the pending state no longer exists; a link
      with only an ID now does nothing, §10.17.) A link with only
      `c=NG-0417`: "Lit Coach added … will show here soon";
      the card shows NG-0417, **Pending**, the scan-to-finish line, Show
      visit code and Scan coach's code.
- [x] (Superseded 2026-11-23: the confirmed / not-confirmed tag and the
      channel preference no longer exist.) The same coach with name,
      number and channel after `#`: "Amina Bello
      is already your Lit Coach."; the card shows the name, the number and
      **Not confirmed**.
- [x] (Superseded 2026-11-23: there is no switch prompt; a link never
      replaces a coach that is already set, §10.17.) A different coach:
      "Switch Lit Coach?" names both; Cancel keeps the
      coach; Switch replaces it.
- [x] Show visit code: the decoded text has the coach id as the last device
      field (`…:0:0:0:NG-0417/`) and the named child's name field.
- [x] Settings shows My Lit Coach with the coach's name, "Share child names
      with Lit Coach" (on) and "Remove my Lit Coach". Switched off, the visit
      code hint says no names and the decoded code has none.
- [x] Remove my Lit Coach asks "Remove your Lit Coach? … Are you sure?";
      Remove returns both screens to the no-coach state.
- [x] A coach link that **starts** the app (cold start) adds the coach:
      "Amina Bello is now your Lit Coach."
- [x] With a number, the card shows **Send update** (filled) above Show
      visit code and Scan coach's code (outlined).
- [x] Send update with a text preference opens Google Messages on a new
      message to the coach's number, drafted with the intro, a line per
      child ("Ada: played 1 of the last 7 days. Level 0.", "Child 2: …"),
      "Visit code:" and the CRP1 text ending in the coach id and check
      value. Nothing was sent.
- [x] Send update with a WhatsApp preference on a phone **without
      WhatsApp** falls back to the same drafted text message.
- [x] `adb shell pm get-app-links` lists
      `crparentcontent.curiouslearning.net` for the app (state `none`, as
      expected with no `assetlinks.json` uploaded).
- [x] Send update opening WhatsApp itself (passed 2026-12-28, §10.30).
- [ ] The update link form of the message (no roster address is set).
- [ ] A tapped `https` coach link opening the app, and the landing page
      (host files not uploaded).
- [ ] Coach and language taken from a Play Store install (needs the landing
      page and a Play Store build).
- [x] A real camera scan of a coach code, and of a wrong code (passed
      2026-12-28, §10.30).
- [ ] Camera permission refused, then refused for good ("Open phone
      settings").
- [x] After connecting, the install record carries `lit_coach_id`,
      `lit_coach_previous_id` and `lit_coach_changed_at`, and no coach name
      or number (passed 2026-12-28, §10.30).
- [ ] (Superseded 2026-11-23: the roster lookup was removed.) Roster
      lookup: Confirmed tag, and the could-not-find line. Not
      possible until a roster lookup exists.
- [ ] A coach link arriving during onboarding, and on a cold start with a
      coach already stored (superseded in part: a stored coach is kept and
      there is no switch prompt, §10.17).

### 10.15 Parent screen and Settings tidy-up (UISPEC S5, S5.2, S5.3, S6.4, S6.5)

**Scope: app.**

- [x] The Parent screen has no Overview heading and no language card; the
      child row is the first thing under the header (no parent apps on the
      test phone).
- [x] One card under the child's name: This week (0 / 60 min, goal bar,
      shorter day columns), a hairline, then Reading progress with "English
      · Letters — Level 0 of 150" and "English · Books — 0 of 240 min". No dots under the
      Letters bar.
- [x] My Lit Coach with a set coach: Send update (filled) and Show visit
      code (outlined) side by side; no Scan coach's code.
- [x] Settings ends with My Lit Coach and then Developer (locked); there is
      no Device ID section.
- [ ] Books bar with real book time (the test child has none), and at or
      beyond 240 minutes.
- [ ] (Superseded 2026-11-23: the pending state no longer exists.) A
      pending coach: Show visit code and Scan coach's code side by side.
- [ ] Two languages: a Letters and a Books row for each.
- [ ] The card in a study language (longer button and row labels).

### 10.16 Push notifications and read-aloud removed (UISPEC S0, S1, S1.2)

**Scope: app.**

- [x] The installed app declares the camera, vibrate and wake-lock
      permissions and **no notification permission**
      (`adb shell dumpsys package`).
- [x] Installed over the previous build (which had the notification
      system): the app opens to the profile screen with its data intact, and
      `adb shell dumpsys alarm` lists no pending alarm for the app.
- [x] After clearing the app's data, on a build with a preset language:
      the first and only onboarding screen is Choose Avatar, with the
      heading, the second line, the avatar grid and "Tap an avatar to
      choose"; no dots, no back button, no speaker button, no permission
      prompt. Tapping an avatar shows "Ready to play", which opens the
      profile screen.
- [x] Add child on the Parent screen shows the same screen with no speaker
      button.
- [ ] Onboarding with no preset language: the language screen, then Choose
      Avatar.
- [ ] Resuming an install that stopped on the old reminder screen: it opens
      on Choose Avatar (unit-tested, §3.24).

### 10.17 Interface wording and the simpler coach flow (UISPEC S8.8, S5.3, S6.4)

**Scope: app.**

Galaxy A16, preview build, 23 Nov 2026, English, installed over the
previous build.

- [x] Home: "See progress" under Parent. Child's screen: no "apps
      available" line.
- [x] Parent screen: "0 of 60 minutes", a bare "0" under today, "English ·
      Books — 0 of 240 minutes", "Change name" on the pencil.
- [x] With no coach, a coach link shows "Reading Coach added", "<name> is
      now your coach."; the card shows the name and number with no tag, and
      Send update and Visit code side by side.
- [x] With a coach set, a link for another coach, a link for the same
      coach, and a coach link that cold-starts the app each show "My Reading
      Coach", "You already have a coach. To change, remove your coach in
      Settings.", and the coach is unchanged.
- [x] A link carrying only a coach ID does nothing (no popup).
- [x] Visit code: "Your coach scans this to see your children's progress."
- [x] Settings: "FIRST LANGUAGE"; the picker is titled "First language"
      with the list heading "ON THIS PHONE"; "Games and books", "10 of 10
      ready"; Details lists "Friends", "Hide and seek", "The lost doll",
      "Feed The Monster", each with "On this phone" and no second line; an
      empty group reads "Nothing here yet."
- [x] Remove coach: "Remove <name>?", "<name> will no longer be your coach.
      To add a different coach, scan their code."
- [x] Send update opening WhatsApp (passed 2026-12-28, §10.30).
- [ ] The scanner's lines, the wrong-code line, and the no-camera screen in
      their new wording.
- [ ] Every screen that needs the internet or a download: the language
      list ("More languages", "Suggested for you"), "Download this
      language?", "No internet", "Getting ready", the download screen, the
      no-internet first-run screen, "Could not open", and the
      language-change popups. The test phone has everything built in.
- [ ] Any language other than English (the other tables are stale).

### 10.18 Device pass for the nine fixes and the start-up rules (2026-11-29)

**Scope: app.** Samsung Galaxy A16, Android, region US, local preview build
of 2.0.0 (versionCode 6) from the working tree, sideloaded. The build bakes
English as the first language.

- [x] Installed over 1.2.0 (versionCode 5): data kept (child, play history).
      The Server-Free switch reads OFF and Settings › First language shows
      "More languages".
- [x] Suggested languages (fix 2): "Suggested for you" lists English,
      Spanish, Haitian Creole, Vietnamese, Tagalog, Arabic.
- [x] Each language once (fix 1): after "See all languages", 62 rows, 62
      distinct. The no-suggestions case was not reproduced (it needs a phone
      region with no entry); unit test only.
- [x] Block Outside Traffic caption (fix 3) ends "Default OFF. Turn ON only
      for testing."
- [x] Fresh install online (app data cleared): Choose Avatar is the first
      screen, about one second after launch; no language screen; ten English
      tiles; nothing downloaded.
- [x] Fresh install in airplane mode: Choose Avatar within five seconds; no
      "Connect to the internet" pause; child home shows "No internet. Games
      and books still work."; Feed The Monster opens and loads all its files
      from the APK.
- [x] Reporting stamps (fix 6): the first event of the fresh install
      (`cr-onboarding`, about one second after launch, before any summary)
      is stored in `sessions_v2` with `country: US`, `language: english`,
      `install_source: sideload`, `network: organic`. A record from the
      1.2.0 build on the same phone (2026-11-26, `cr-milestones`) has
      `country: unknown` and empty attribution.
- [x] Download path after the icon change (fix 8): Spanish chosen as second
      language downloads, verifies and shows its icon on child home. Whether
      icons are skipped on a repeat download cannot be seen on a release
      build; not verified.
- [ ] Single-child mood (fix 4): the avatar was sleepy with no play for
      three days and excited after play today, which both the old and the
      new rule give. A case that tells them apart (parent-app time only)
      was not run.
- [ ] Pack fallback (fix 7): needs a pack missing from the bucket; unit
      test only.
- [ ] Coach link through a real Play Store install, and a build with no
      baked first language (the two-second wait): not run. Both need a
      different build or a Play install.

Seen during the pass, not changed: after a launch with no network, the
language listing stays empty when the network returns (Settings shows no
Second language row and no "More languages") until the app is restarted or
the refresh on the child-home banner is tapped.

### 10.19 Device pass for the Expo SDK 58 upgrade (issue 44)

**Scope: app.** Open: not run yet. Branch `chore/expo-sdk-58`, Expo SDK 58
(React Native 0.88), React Native Firebase 27, Kotlin 2.4.0. Run on a local debug build
(`npm run android`) and a local release build (`npm run android:release`),
then on an EAS `preview` APK, on one current Android phone and one Android 7
(API 24) phone or emulator.

- [ ] Cold start on Android 7 (API 24) and on a current Android: the splash
      shows the same image on white, then the app opens with no crash.
- [ ] Onboarding with preloaded content offline (§7.1, §10.1).
- [ ] Profile picker, child home, a game in the WebView, back to home; a
      game from `file:///android_asset/cr-bundled/...` and a downloaded game
      both load (§10.3).
- [ ] Rive avatars animate on both phones (`rive-react-native` 9.8.3,
      rive-android 11.4.1); no start-up crash on Android 7.
- [ ] Coach code scanner opens the camera and reads a code; the visit QR
      code renders (§10.14).
- [ ] Deep links `curiouslearningparent://settings` and the https `/coach`
      link open the right screen.
- [ ] With `EXPO_PUBLIC_FIRESTORE_SYNC=on`: anonymous sign-in succeeds and
      session and summary documents reach the build's project with
      `synced_at` and `expires_at` set; no `FIRESTORE INIT ERR` or
      `AUTH ERR` in the app log (§10.8).
- [ ] Developer settings › test crash: the crash reaches Crashlytics.
- [ ] A conversion milestone logs `GA OK` (and `FB OK` when Facebook is
      configured) in the app log (§10.9).
- [ ] Install over the SDK 54 build of 2.0.0 (versionCode 6): children,
      play history and downloads are kept.

### 10.20 iOS build and device pass (issue 43)

**Scope: app.** Open: not run yet. Branch `feat/issue-43-ios-build`. Steps
and the iOS-only gaps are in `docs/ios-build.md`; DEVSPEC §1 (iOS row) and
§15.9.

Build set-up, checked by hand on 2026-12-15 by running
`node scripts/eas-build-pre-install.mjs` in a scratch folder with `app.json`:

- [x] `EAS_BUILD_PLATFORM` unset or `android`: `GOOGLE_SERVICES_JSON` as a
      value is written to `google-services.json`, as a file path is copied;
      with it unset an existing file is used, and with no file the script
      exits 1.
- [x] `EAS_BUILD_PLATFORM=ios`: `GOOGLE_SERVICE_INFO_PLIST` is written to
      `GoogleService-Info.plist` and the script exits 0 when its
      `BUNDLE_ID` equals `ios.bundleIdentifier` in `app.json`; it exits 1 for
      another bundle ID, a plist with no `BUNDLE_ID`, or no plist at all;
      an iOS run does not need `google-services.json`.
- [x] Any other `EAS_BUILD_PLATFORM` exits 1.

On an iPhone:

- [x] Expo Go for SDK 58 (`npm run go`, same Wi-Fi): the app runs
      (2026-12-16). Games and books did not load properly; cause and fix
      in the next item.
- [ ] Expo Go, after the `allowingReadAccessToURL` fix (DEVSPEC §10): a
      downloaded game and a downloaded book open and play from the phone,
      with no switch to the online copy after 15 seconds in the App Log;
      the "Usage reporting disabled" alert appears once.
- [ ] `npm run eas:ios:production` succeeds with `GOOGLE_SERVICE_INFO_PLIST`
      set in the `production` EAS environment.
- [ ] `npm run eas:ios:submit` uploads the build; it appears in TestFlight
      for internal testers and installs on an iPhone.
- [ ] On the TestFlight build: cold start shows the splash and opens the
      app; onboarding online, child home, a downloaded game and book load
      in the WebView (`docs/ios-build.md` gap 3); orientation follows the
      title.
- [ ] Rive avatars animate.
- [ ] Coach code scanner: iOS asks for the camera with the `app.json` text,
      then reads a code; the visit QR code renders.
- [ ] `curiouslearningparent://settings` opens Settings.
- [ ] Firebase: anonymous sign-in succeeds and session and summary
      documents reach `curious-reader-parent` (§10.8); a test crash from
      Developer settings reaches Crashlytics under the iOS app.
- [ ] A conversion milestone logs `GA OK`, and `SKAN OK value=<n>` (§10.9).
- [ ] Any failure above, and each gap in `docs/ios-build.md`, is filed as a
      follow-up issue.

### 10.21 First launch with no internet, then the network returns (issue 4)

**Scope: app.** Open: not run yet. Branch `fix/issue-4-listing-retry`.
DEVSPEC §14 (listing retry), §6A.1. Use a release or debug build
(`npm run android` or `npm run android:release`), not Expo Go, on a phone
where the app is freshly installed (or its data cleared). Server-Free Mode
off. Watch the App Log for `[manifestListing] automatic retry`.

- [ ] Aeroplane mode on, open the app: English (baked) starts; the
      "More languages" list is empty or shows only the fallback languages.
- [ ] Settings → language, still offline: "More languages" shows the line
      "Connect to the internet to see more languages." under its header;
      in Server-Free Mode the line and the header are not shown.
- [ ] Stay on the language screen and turn the network on: within about
      15 seconds (or 15 + 30 s if one retry fell before the network was
      up) the published languages appear and the "Connect to the
      internet" line goes away, with no restart and no tap.
- [ ] Repeat, then send the app to the background, turn the network on and
      bring it back: the list fills in at once.
- [ ] Repeat, finish onboarding offline and open Settings → language
      after the network returns: the list is full; the child-home offline
      banner has gone.
- [ ] Leave the phone offline for 10 minutes with the app open: the App
      Log shows retries spaced 15, 30, 60, 120 s, then every 300 s, and
      none while the app is in the background.
- [ ] Server-Free Mode on (Developer settings), offline: no automatic
      retry appears in the App Log.

### 10.22 Onboarding and language selection for 2.0 (issues 52–57)

**Scope: app.** Run on 2026-12-21 on a Redmi 23129RN51H (Android 16,
locale `en-IN`, time zone `Asia/Calcutta`); all passed. Branch
`feat/2.0-onboarding-language`. DEVSPEC §5.1,
§5.4, §6A, §14.1; UISPEC S1, S1.1, S3.1, S6.1. Release build of the branch
(`npm run android:release`) with no baked first language (the test build
emptied `manifests` in `assets/bundled-content/index.json`, issue 60 is
separate), app data cleared before each first-open case. Manifest IDs from
the PUBLIC listing: Zulu `812b07c0-11be-4f17-9767-80d90f1c6be0`, isiXhosa
`89111942-fc51-4013-869d-a181d382eedf`, Afrikaans
`63b08dc1-2027-4c97-92dc-68068dcc1dc8`. Open a link with
`adb shell am start -a android.intent.action.VIEW -d "curiouslearningparent://?manifests=<ids>"`.

- [x] First open, online, no link: the language screen shows "Suggested
      for you" with the phone's language first, then its country's list.
      Seen: Indian English, Hindi, Bangla, Gujarati, Kannada, Marathi,
      Punjabi, Tamil…
- [x] First open with three IDs: no language screen, the download screen,
      then Choose a picture; Settings shows the three languages as First,
      Second and Third; the child home globe lists all three. (Settings
      rows and globe superseded by §10.23.) Seen: Zulu,
      isiXhosa, Afrikaans installed in that order (about 2½ minutes on
      Wi-Fi); choosing Afrikaans in the popup shows its games and is kept
      after a restart; Parent home shows Letters and Books rows for all
      three.
- [x] First open with one unknown and one known ID: only the known one is
      installed, as the first language (isiXhosa).
- [x] First open with only unknown IDs: the language screen with its
      shortlist; nothing downloads.
- [x] First open offline (aeroplane mode): "Please connect to the
      internet" with the "We will carry on…" line; turning the network on
      opens the language screen with no tap. Seen: 9 s after aeroplane
      mode was turned off, including the time Wi-Fi took to reconnect.
- [x] First open offline with a three-ID link: the same pause; when the
      network returns the three languages install without a tap. Seen:
      the install started 8 s after aeroplane mode was turned off.
- [x] Settings → Third language → None: "Remove third language?"; the
      third row then shows "None", "Games and books" goes from 3 of 3 to
      2 of 2, and the child, who was on the third language, is back on
      the first. (Superseded by §10.23: the Third language row is now part
      of the one Languages row.)
- [x] Layout of the offline pause: the title, both lines and the "Try
      again" button are centred and the button's text is not cut off
      (fixed in this branch: the title was left-aligned and the button
      had no side padding).

### 10.23 Language tick list, "Your child plays in" and faster later languages

**Scope: app.** Run on 2026-12-21 on the same Redmi 23129RN51H, Wi-Fi, a
release build of `feat/2.0-onboarding-language` with no baked first
language (same test-build trick as §10.22), app data cleared first.
DEVSPEC §5.1, §6.5, §11.1; UISPEC S1.1, S3, S5, S6.1. All passed.

- [x] The language screen reads "Choose languages" / "Choose up to 3
      languages your child will learn in." with an empty tick on each row
      and "Continue" at the bottom.
- [x] Ticking Indian English, Hindi and Kannada numbers them 1, 2, 3; the
      other rows grey out and a tap on Gujarati ticks nothing.
- [x] "Continue" online asks nothing: "Getting ready" downloads all three,
      then Choose a picture. Seen: about 15 minutes on Wi-Fi, nearly all
      for Hindi, which has 15 games and books (14 books with their own
      packs, and Feed The Monster); the others have 1 each.
- [x] The third language's engine core was copied, not downloaded: log
      `[PackDownload] core copied from another language: 168/169 files`;
      Kannada took 23 s from start to commit.
- [x] Child home has no globe button and names the active language.
      (The globe is back since §10.26.)
- [x] Settings shows "LANGUAGES: Indian English, Hindi, Kannada" and
      "YOUR CHILD PLAYS IN" with the three, Indian English selected;
      tapping Hindi selects it at once. (The "Your child plays in" buttons
      are gone since §10.29.)
- [x] Languages sheet: the three are ticked in order with "Save"; unticking
      Kannada and ticking Tamil, then Save, asks "Remove languages?";
      Remove installs Tamil in 16 s (core copied, 168/169 files) and the
      row reads "Indian English, Hindi, Tamil"; Hindi stays selected for
      the child. "Games and books" read 16 of 17 straight after the save
      and 17 of 17 when Settings was opened again.

### 10.24 Language name while downloading, "Your languages" and the chosen Region

**Scope: app.** To run on the Redmi 23129RN51H with a release build of
`main` plus the `localeRegionOf` fix and no baked first language. DEVSPEC
§5, §6A.1, §11.1; UISPEC S0.4, S1.1. Run on 2026-12-21 and 2026-12-22 on the
Redmi 23129RN51H (Android 16, MIUI region `IN`): passed, apart from the
"Continue" item, which was not run.

- [x] A `?manifests=` link with three IDs shows "Language 1 of 3: <name>",
      then 2 of 3 and 3 of 3, with "Games and books: x of n" under the bar.
      (Seen: "Language 2 of 3: isiXhosa", "Language 3 of 3: Afrikaans";
      the first language had finished before the first screen read.)
- [ ] "Continue" with three ticked languages shows the same lines.
- [x] Settings > Languages lists the chosen languages first under "Your
      languages", ticked, and not again lower down.
- [x] Phone Region English (South Africa) with the time zone in India: the
      short list starts with South African English, then South African
      languages. Failed on `main` (Indian languages: expo-localization's
      `regionCode` is the MIUI region `IN`); passes with `localeRegionOf`.
- [x] Phone Region English (United States) with the time zone set to
      Johannesburg: the short list shows South African languages.
- [x] English (United States) with the time zone in India: the short list
      shows Indian English, then Indian languages.

### 10.25 Oldest and newest Android (issue 17)

**Scope: app.** Part run: only the Android 7 game and book item is open. Run a
release build on an Android 7 (API 24), an Android 10 (API 29) and an
Android 17 (API 37) phone or emulator.

Android 7.0, x86_64 emulator with WebView 52, local release build with
reporting off, 2026-12-22:

- [x] The app installs and starts with no crash.
- [x] Onboarding, parent home and Settings work. The first run crashed on
      leaving the avatar screen, because Rive cannot load there; fixed by
      DEVSPEC §7 and passed on the rerun.
- [x] The child's avatar shows as a still picture.
- [x] The coach code scanner opens the camera (reading a code: not run).
- [ ] One game and one book. **Failed on WebView 52:** both stay on their
      loading animation, because the engines use newer JavaScript than it can
      read (`SyntaxError` in `crwebplayer.js`; `feedTheMonster.js` is a
      module script with ES2022 syntax). Back leaves the player. The minutes
      still count as play. Repeat on an Android 7 phone with an updated
      WebView.

Android 17 on a Pixel 11, and Android 10 (the oldest version that loads Rive)
on a Galaxy S20: BrowserStack real phones, local release build with reporting
off, 2026-12-22. Both passed:

- [x] The app installs and starts with no crash.
- [x] Onboarding (from the avatar screen, the first one shown), parent home
      and Settings work.
- [x] Feed The Monster opens and starts level 1; The Lost Doll opens in
      landscape and turns a page; Back leaves both.
- [x] The child's avatar is animated.
- [x] The coach code scanner asks for the camera and opens it (reading a
      code: not run).

### 10.26 Language per child and the child's globe

**Scope: app.** DEVSPEC §7A.5, §8, §11.1; UISPEC S3.1, S6.1.
The checks below that use "Your child plays in" in Settings are superseded by
§10.29, which removes it.
Run on 2026-12-23 on an Android 16 emulator (new install, Tamil, Telugu and
English through a `?manifests=` link) and on the Redmi 23129RN51H, updated
over the earlier 2.0.0 build. The new JavaScript was put into the §10.25
release builds; the native code did not change.

- [x] Child home shows the globe; its popup lists the three languages with
      the one in use marked, and a tap changes the games, books and header.
- [x] A second child starts in the first language. Settings lists both
      children under "Your child plays in"; Child 1 shows Telugu, as chosen
      with the globe.
- [x] Setting Child 2 to English in Settings leaves Child 1 in Telugu; each
      opens in their own language, also after the app is closed and reopened.
- [x] Removing Tamil, the first language, keeps Child 1 in Telugu and Child 2
      in English. With only English left, "Your child plays in" is gone.
- [x] Phone, one child: the update keeps the child and Zulu, isiXhosa and
      Afrikaans; the globe switches to isiXhosa and back.
- [ ] Updating a phone whose child plays in the second or third language
      keeps that language (covered by §3.36 only).
- [ ] Three and four children on one phone.

### 10.27 Per-app play time after leaving a game

**Scope: app.** DEVSPEC §4, §7.2, §10.3; UISPEC S0.2. Run on 2026-12-23 on an
Android 16 emulator with two children, the new JavaScript in the §10.25
release build and a temporary log line for every per-app write.

- [x] Child 1 opens Feed The Monster; press Home, return, tap Child 2 and
      wait on their home screen. Before the fix Child 2 got 29 seconds of the
      game with no session, and the game kept loading underneath. After it
      Child 2 gets nothing, Child 1 keeps their time and one session, and the
      time in the background is not counted.
- [x] With a game open, open `curiouslearningparent://settings`: the game's
      page is gone, no sound is playing and its time stops. Back to the game
      loads it again, with no second session.
- [ ] A parent app from Resources: its time and session go to the parent
      after the same steps (covered by §3.21 and §3.37 only; the language on
      the emulator had no parent app).
- [x] The same steps on a phone, checking for sound after the return. Passed
      2026-12-23 on a Redmi (Android 16): in `summary_v2` the second child got
      only the time on their own home screen and nothing for the game, the
      first child got the 19 seconds they had the game open and one session.
      Android listed the app's sound as playing in the game and stopped after
      the return, and Back did not reopen the game.

### 10.28 Third language in the visit code and Send update (issue 87)

**Scope: app.** DEVSPEC §7C, §7D.7. On a phone with a coach, two children and
three languages:

- [x] Play Feed The Monster in the third language as one child. Open the
      visit code and decode it: the third item of device field 4 is the
      third language, and the third item of that child's field 11 matches
      the Letters row of Parent home for it. The other child has `0`.
      (Passed 2026-12-24 on a Redmi 23129RN51H, Android 16, four children,
      Tamil, Kannada and Indian English: field 4
      `TAMIL+KANNADA+INDIANENGLISH`; the child at level 2 in Indian English
      had `0+0+2`, the child at level 1 in Tamil `1+0+0`. Read from a
      screenshot by a decoder, not by a second phone's camera.)
- [ ] Open a book in the third language for more than a minute: the third
      item of that child's field 10 matches the Books row. (Not run: the
      languages on that phone had no books.)
- [ ] Tap Send update: the code in the drafted message carries the same
      fields. (Not run: with no SIM card and no WhatsApp the messaging app
      opened on the coach's number but showed no draft.)
- [ ] Remove the third language in Settings and open the code again: the
      third item of each of the three fields is empty.
- [ ] A Literacy Coach app build that reads the third items shows one, two and
      three languages from a scan and from an update. (Needs the matching
      change in that app.)

### 10.29 No language choice per child in Settings, and the globe icon (issue 99)

**Scope: app.** DEVSPEC §7A.5, §11.1; UISPEC S1.1, S3.1, S6.1. Part run on
2026-12-28 on a Redmi 23129RN51H (Android 16) with four children and Tamil,
Kannada and Indian English, updated in place: the new JavaScript was put into
the release build already on the phone; the native code did not change.

- [x] With three languages, Settings > Language shows only the "Languages"
      row.
- [ ] The same with two languages.
- [x] One child changes language with the globe; the other three keep
      theirs, also after the app is closed and reopened.
- [ ] Removing the language a child plays in, in Settings > Languages,
      puts that child in the first language (the rule is covered by §3.36).
- [x] The "Languages" row in Settings and the rows of the language list,
      "On this phone" included, show the globe icon.
- [ ] The language screen at the first start shows the globe icon.

### 10.30 The coach link flow, end to end (issue 26)

**Scope: app.** DEVSPEC §7D; UISPEC S0.3, S5.3. Run on 2026-12-28 on a Redmi
23129RN51H (Android 16, 32-bit), local release builds of 2.0.0, reporting off,
installed over the app with its data kept. Links were sent with `adb`, aimed
at the app unless a line says otherwise. "Phone closes the app" is
`adb shell am kill` while the app is in the background.

Passed on `main` (984c073):

- [x] No coach, app in the background: an `https` link with language and
      campaign adds the coach. The coach is still there after a restart, and
      the visit code ends its device section with the coach ID.
- [x] No coach, app closed: the link starts the app and adds the coach.
- [x] A coach is set: a second coach's link changes nothing and shows "You
      already have a coach…", also when the link starts the app.
- [x] A link with only a coach ID shows no popup and adds nothing.
- [x] The landing page (`docs/coach-link-site/coach.html`, served from a
      computer over USB): the name and number do not reach the server, and
      "Get the app from the Play Store" opens the listing of
      `org.curiouslearningparent.app`.
- [x] With the web address allowed for the app by hand
      (`adb shell pm set-app-links-user-selection`), a link not aimed at any
      app opens the app and not the browser.

Failed on `main`, passed with `plugins/withLaunchLinkOnce.js`. Each starts
with a link that started the app and added coach A:

- [x] Phone closes the app; reopened from Recents: no popup. (Before: "You
      already have a coach…" each time.)
- [x] Coach A removed in Settings; phone closes the app; reopened from
      Recents: no popup and no coach. (Before: coach A was added again.)
- [x] Coach A removed; phone closes the app; coach B's link: coach B is
      added. (Before: coach A was added.)

Passed on the build with the fix:

- [x] The landing page's "Open Curious Reader" starts the app and adds the
      coach.
- [x] In airplane mode a link adds the coach.
- [x] Send update opens WhatsApp on the coach's chat with the message drafted
      (a line per child and the visit code); nothing is sent by the app. For a
      number that is not on WhatsApp, WhatsApp says so and the app does not
      fall back to a text message.
- [x] A real camera scan of a computer screen: a wrong code shows "This is not
      a coach's code." and the scanner stays open; a coach's code then adds
      the coach.
- [x] A coach link is the first thing that ever opens the app: the coach is
      added and Choose Avatar follows. (Clean copy of the app in a temporary
      work profile; the build has English baked in.)
- [x] A coach link while Choose Avatar is open: the coach is added and the
      screen stays. After onboarding, Parent home shows the coach.

Checked in the uploaded data (BigQuery export of `summary_v2`, read only):

- [x] Install records carry `lit_coach_id`, `lit_coach_set_at` and
      `lit_coach_changed_at`; one from 2026-12-10 also has a different
      `lit_coach_previous_id`. None of the eight records with a coach has a
      `coach_name` or `coach_phone` field.

Not run:

- [ ] A coach link tapped inside WhatsApp.
- [ ] An untouched phone opening the app from an `https` link: `/coach` and
      `/.well-known/assetlinks.json` both answer 404, so the browser opens.
- [ ] The install hand-over from the Play Store, with one, two and three
      languages (needs the hosted page and a Play build of 2.0).
- [ ] One, two and three languages from a link when the app is installed: not
      built (issue 89); a coach link adds the coach and leaves the languages
      as they are.

Seen during the pass: `curiouslearningparent://settings` showed the profile
screen when the app was already running. Fixed in issue 102 (§10.31).

### 10.31 A link to a screen while the app is running (issue 102)

**Scope: app.** DEVSPEC §4; UISPEC S0.1, S0.2. Run on 2026-12-28 on a Redmi
23129RN51H (Android 16) with the new JavaScript put into the release build of
§10.30; the native code did not change.

- [x] `curiouslearningparent://settings` opens Settings when it starts the
      app and when the profile screen is open. (Before: the profile screen in
      the second case.)
- [x] The same link opens Settings when the app is in the background (Home
      first; the launcher was in front and the app still running).
- [x] `curiouslearningparent://parent-home` opens Parent, also from the
      background.
- [x] Sent twice, then Back: the profile screen.
- [x] With a game open: Settings opens and the game's sound stops; Back
      returns to the game with its sound.
- [x] Settings opened by a link, then the app left and opened again from the
      launcher: the profile screen.
- [x] A coach link, a link to an unknown screen, and an `onboarding` link on
      a phone that is set up all end on the profile screen, as before.

### 10.32 No language in the Google Play build (issue 60)

**Scope: app.** DEVSPEC §5.4, §12; UISPEC S1.

Build checks, run on 2026-12-28 on Windows:

- [x] `npm run android:prebuild` with the shipped config: no
      `cr-bundled/` folder in `android/`, and the committed index is
      unchanged. The release APK has no `cr-bundled/` file (the build before
      it, with English, had 1,547).
- [x] The baker with a separate config of Zulu then English
      (`CR_PRELOAD_CONFIG`): 11 apps, Zulu `PRIMARY`, English `SECONDARY`,
      1,661 files, in under 2 minutes. Run again with the shipped config: an
      empty index and no files.
- [x] The baker with a manifest name that does not exist: it fails and the
      existing content stays.

Phone checks, run on 2026-12-28 on a Redmi 23129RN51H (Android 16) with
release builds:

- [x] Fresh install of the shipped config, online: the language screen opens
      first, with no "On this phone" section.
- [x] Choose Kannada and tap "Continue": it downloads, then Choose a
      picture; Feed The Monster opens.
- [x] Fresh install of a build with English and Zulu baked in, aeroplane mode
      on: Choose a picture is the first screen, and English shows its ten
      games and books.
- [x] That phone, updated to the shipped config: the child is kept and
      onboarding does not open again, also after the app is stopped during
      the first download; the ten English items are listed, download one by
      one, and Feed The Monster opens. A tile shows its icon as soon as its
      download ends. (Before the fix: "No games or books yet", online too.)
- [x] Update of a phone with four children playing a downloaded language: the
      children and the language are kept.

### 10.33 The new app id (issue 58)

**Scope: app.** DEVSPEC §1, §15.9; PRD C3. Needs the Firebase Android and iOS
apps for `org.curiouslearning.parent`, with their `google-services.json` and
`GoogleService-Info.plist` on EAS.

Run on 2026-12-29 with the EAS preview APK of commit bd0a9d3, on a Redmi
23129RN51H (Android 16):

- [x] `npm run eas:android:preview` builds, and the APK's package is
      `org.curiouslearning.parent` (`aapt dump badging`).
- [x] The APK installs beside a sideloaded 2.0.0 that has the old package
      `org.curiouslearningparent.app`: both apps open, the old one keeps its
      child, and the new one starts at the language screen with no children.
- [x] After onboarding and opening Feed The Monster, its records are in
      `sessions_v2` (3) and `summary_v2` (install, child and app) in
      `curious-reader-parent`, with `metadata.app_package` =
      `org.curiouslearning.parent` (read from the BigQuery export).

Open:

- [ ] The APK installs beside the released 1.2.0 on the same phone; both apps
      open, and 2.0 starts at onboarding with none of the children from 1.2.0.
- [ ] `npm run eas:ios:preview` builds, which includes the `BUNDLE_ID` check
      of the plist against `org.curiouslearning.parent`.
- Links on the new package: §10.34. The passes in §10.30 were on
  `org.curiouslearningparent.app`.

### 10.34 Links on the 2.0 package (issue 61)

**Scope: app.** DEVSPEC §5.4, §7D.6; UISPEC S0.1.

Run on 2026-12-29 on a Redmi 23129RN51H (Android 16) with the EAS preview APK
of commit bd0a9d3 and a 2.0.0 of the old package `org.curiouslearningparent.app`
installed beside it. Android was asked which app takes a link
(`adb shell cmd package query-activities`); no link was opened.

- [x] The https `/coach` link, with a coach or with `?manifests=`, is claimed
      by `org.curiouslearning.parent`.
- [x] `curiouslearningparent://` links are claimed by both apps, and Android
      would ask which one to open. A link that names the 2.0 package, as the
      landing page's does, goes to 2.0 only.
- [x] The APK's signing key (`apksigner verify --print-certs`) is the EAS
      fingerprint in `docs/coach-link-site/assetlinks.template.json`.
- [x] `/coach` and `/.well-known/assetlinks.json` still answer 404 and the
      domain is not verified on the phone, so an https link does not open the
      app directly yet.

Run on the same phone and day with an EAS preview APK that has the change of
issue 61, in a temporary work profile, so each run was a first open. Links
were sent with `adb` and aimed at the app. "Phone closes the app" is
`adb shell am kill` while the app is in the background; it was reopened with
its launcher icon's intent (Recents does not list a work profile's apps here).

- [x] `https://…/coach?manifests=<Afrikaans>,<Setswana>` as the first thing
      that opens the app starts "Language 1 of 2: Afrikaans" with no language
      screen.
- [x] Phone closes the app during that download; reopened: the download of
      the link's languages starts again and both are installed, then Choose a
      picture. (Before, on the build of bd0a9d3: the language screen, and the
      link's languages were lost.)
- [x] The same with a coach id in the link (`?c=…&manifests=…`): reopened, the
      link is dropped and the language screen opens. A coach link still acts
      once; keeping its languages belongs to issue 89.

Open, after the two host files are uploaded:

- [ ] `adb shell pm get-app-links org.curiouslearning.parent` says `verified`
      for `crparentcontent.curiouslearning.net`, for a sideloaded EAS build
      and for an install from the Play Store.
- [ ] An https coach link tapped in WhatsApp, and scanned as a QR code with
      the phone's camera, opens 2.0 directly and adds the coach, also with
      1.2.0 installed.
- [ ] `https://…/coach?manifests=<ids>` tapped in WhatsApp opens 2.0 directly
      on first open and installs those languages.
- [ ] Without 2.0, also with 1.2.0 installed, the landing page leads to the
      Play Store listing of `org.curiouslearning.parent` (needs issue 62).

### 10.35 Suggested languages after the team's review (issue 91)

**Scope: app.** DEVSPEC §6A; UISPEC S1.

Run on 2026-12-30 on a Redmi 23129RN51H (Android 16) with a local release
build of commit 2ff8126 (its own app id, so it sat beside the installed 2.0.0;
reporting off) and the live content server. To repeat: set the phone's
language and Region as below (or, for a phone in English (United States), its
time zone), clear the app's data and open it, so the language screen shows.
Only languages that are live on the content server appear.

- [x] English (South Africa): "Suggested for you" shows all 11 languages of
      the South African list and ends with isiNdebele. All rows can be
      reached by scrolling, and "See all languages" follows them; it adds the
      rest, so each of the 62 live languages is listed once.
- [x] French (France), with the time zone of Johannesburg: French is first,
      then the 11 South African languages, isiNdebele still last (12 rows).
      Three rows can be ticked; a tap on a fourth does nothing.
- [x] English (Malawi): only English while Chichewa is not live.
- [x] English (Kenya): English first (the phone's language), then Swahili and
      Somali; no Maa while it is not live.
- [x] English (United States), with the time zone of Addis Ababa: English
      first, then Amharic, Oromo, Tigrinya and Somali; no Hadiyyisa, Kambaata
      or Tembarsa while they are not live.
- [x] With a mock content server whose listing gains the five languages, and
      the test app's own language set to English of that country: the same
      installed app then suggests Hadiyyisa, Kambaata and Tembarsa after
      Somali (Ethiopia), Chichewa after English (Malawi) and Maa after Somali
      (Kenya). The app matches the listing's `displayName` (its `name` when
      that is empty).

Open:

- [ ] After Chichewa, Hadiyyisa, Kambaata, Tembarsa or Maa goes live on the
      real content server: it is suggested in its country without an app
      update.

### 10.36 Language links after an install and on a set-up phone (issue 89)

**Scope: app.** DEVSPEC §5.4, §7D.6; UISPEC S0.8, S1.

Run on 2026-12-31 on an Android 16 emulator (API 36) with a debug build.
https links were sent with `adb` and aimed at the app. The Play Store was not
used: its referrer was simulated by writing the stored record
(`@cr_install_referrer_v1`) before the first open.

- [x] Referrer with three IDs: "Language 1 of 3: Zulu", no language screen,
      then the picture screen; the three slots hold them in the link's order.
- [x] Set-up phone, all languages there: "Already on this phone".
- [x] Set-up phone with three languages, link with another: the question names
      the last one as removed; "Download" replaces it and keeps the others.
- [x] App closed, coach link with a language: "Reading Coach added", then the
      language question. "Cancel" changes nothing.
- [x] Android closes the app after that; reopened from the launcher: no popup.
- [x] App opened by a link with no internet: "No internet"; online again, the
      same link asks to add the language.
- [x] Connection lost before "Download": "Some languages were not added"; the
      phone keeps its languages.

Run on 2026-12-31 on an Android 16 phone with a release build signed with the
debug key. The landing page was served to the phone's Chrome over USB, because
it is not hosted yet, and its button was tapped. The link held a coach and
three languages (SAenglish, Setswana, Afrikaans).

- [x] Set-up phone with Punjabi: "Reading Coach added", then the language
      question naming Punjabi as removed. After "Download" the three games
      open in airplane mode.
- [x] App installed but never opened, link tapped: the three languages
      download with no language screen, then the coach popup.
- [x] App not installed: the button opens the Play Store ("Item not found",
      because the 2.0 listing does not exist yet).
- [x] First open from the launcher, with the text the page gives the Play
      Store returned by a stand-in for the referrer call: coach and three
      languages arrive with no question; the games open in airplane mode.

The real referrer cannot be checked before the listing exists: the Play Store
answers "organic" for an app it does not list, and did not answer at all for a
debug-signed build under the listed 1.2.0 package.

Open:

- [ ] If the connection drops while a request is open, the download screen can
      stay on "Getting ready…" and Stop does not end it: the manifest request
      (`lib/manifest.ts`) has no time limit. Settings uses the same request.
- [ ] A real Play Store install through the landing page with one, two and
      three languages, with and without a coach (needs issues 61 and 62).
- [ ] An onboarding cut short after a coach link with languages finishes them
      when the app is reopened.

## 11. Validation criteria

**Scope: app.**

A release is considered passing when:

1. The client suite is green: `npm test` (61 suites, 639 tests on
   2026-12-31), with `npm run verify:lockfile`, `npm run verify:install` and
   `npm run typecheck`. The "Portable test toolchain" workflow runs all four
   on the pull request.
2. (Removed 2026-11-30: the CMS server suite of the source repository.)
3. `node scripts/test-suggested-languages.js` passes (§3.8).
4. Performance budgets in §9 are met within 10%.
5. Manual checklist §10 has zero unchecked items, apart from items marked
   superseded.
6. (Removed 2026-11-30: the PUBLIC CDN check of the source repository.)
7. The four-doc set (PRD, DEVSPEC, UISPEC, TESTSPEC) has been re-read
   end-to-end and any drift between code and spec has been corrected
   (spec wins; either the code is fixed or the spec is deliberately
   updated with a dated changelog line).

Not part of the gate, because no such tests exist yet: native module tests
(§4), component integration tests (§5.1–§5.6), browser end-to-end tests (§6),
scripted device flows (§7), the generator pipeline checks (§8.1–§8.2).

## 12. Spec change log

- 2026-09-11 — Claude Code — Bump to v1.36: §5.7.8 documents the create-token inline validation assertions added to `mcp-tokens.test.ts` (red `#tk-create-error` alert beside the Create token button, no toast for the missing-name case, cleared on input).
- 2026-09-09 — Claude Code — Bump to v1.35: §5.7.8 documents the token reveal dialog markup assertions added to `mcp-tokens.test.ts` (Copy button id and status line, "✓ Copied!" success feedback, `execCommand('copy')` fallback and Ctrl+C failure guidance, toast stacked above the modal overlay).
- 2026-09-08 — Claude Code — Bump to v1.34: new §5.7.7a documents `oauth-callback.test.ts`, the sign-in callback resilience suite (replayed `invalid_grant` code and state mismatch restart sign-in with a 302; other token-exchange failures stay 500; `isInvalidGrant` shape coverage).
- 2026-09-07 — Claude Code — Bump to v1.33: §5.7.4 documents the cross-process publish coalescing assertions (with the new fail-fast catalog-write wait) and the request-after-finish clock-skew regression test added to `static-publisher.test.ts`.
- 2026-09-07 — Claude Code — Bump to v1.32: §5.7.7 documents the existing web-upload auto-add manifest assertions in `roles-authorization.test.ts`; §5.7.8 adds the MCP `upload_language_pack` auto-add journey (token owner's custom manifest receives one development entry, response `autoAdded`/`autoAddManifestId`, duplicate-free re-upload).
- 2026-09-06 — Claude Code — Bump to v1.31: intro-video coverage retargeted from the YouTube embed/WebView bridge to the self-hosted MP4 played by `expo-video` (§3.17 PUBLIC-origin assertions incl. `releaseContentOrigins.test.ts`, §5.6 session-state assertions, §10.1 on-device playback and media-upload checks); server video-wrapper assertions marked legacy.
- 2026-09-06 — Claude Code — Bump to v1.30: server suite re-homed after the Replit retirement — §1 table and §5.7 intro name `npm run test:server:docker` against the docker-compose PostgreSQL as the reference environment and a local pre-PR gate (CI runs client tests + typecheck only); documented the any-time-zone requirement and the UTC round-trip tests in `database-pool.test.ts`; §5.7.1 lists the storage-resolver production contract covered by `object-store-environment-isolation.test.ts` (GCS selection, fail-closed CMS and PUBLIC stores); §8.6 states when the PUBLIC CORS smoke test must run; §10 checklist adds the post-deploy `/health/ready` and sign-in/publish check and drops the Replit-specific wording.
- 2026-08-20 — Replit Agent — Bump to v1.23: added durable CMS session coverage for restart persistence, rolling idle and absolute expiry, revocation races, role refresh, schema upgrades, and the browser re-login state.

- 2026-07-24 — Replit Agent — Bump to v1.15: parent/child usage split + child-only milestones. §3.10 `emit.ts` assertion updated — the `user_profiles` doc now carries `parent_usage_seconds`/`parent_usage_sessions` (total minus child, clamped ≥ 0) and `child_usage_seconds`/`child_usage_sessions` in place of `total_usage_seconds`/`total_usage_sessions`; §10.8 container-profile-flush checklist item lists the four new fields, and the session-counting item adds the child-area-entry `child_usage_sessions` assertion (parent-only activity adds none); trace targets bumped to PRD v1.15 / DEVSPEC v2.7.
Every revision of any of the four spec docs MUST add a line:

```
- 2026-MM-DD — <author> — <one-sentence description of change>
```

at the bottom of the doc. CI rejects spec-touching PRs that don't update
the change log of every doc they touch.

### 12.1 Change log

- 2026-08-25 — Agent — Bump to v1.29: added R-21 status/UI assertions plus the targeted/full reconciliation ordering, completion, recovery, retry, role, polling, and concurrency matrix.
- 2026-08-25 — Agent — Bump to v1.28: Case E uses the smaller app-ID-187 collision pair and canonical slot launches; adds Server-Free preconditions and a deterministic device-level Retry-After spot check for paced per-file delivery.

- 2026-08-25 — Agent — Bump to v1.27: strengthened Case E to require simultaneous source/manifest-scoped PUBLIC and CMS copies with the same app ID, independent offline URI playback, and interrupted reacquisition while the opposite-source copy remains installed.

- 2026-08-25 — Agent — Bump to v1.26: added the physical Android manifest-slot replacement recovery matrix, PUBLIC/CMS provenance-collision checks, interruption/fault-injection evidence requirements, backup reclamation assertions, and the deep-link/verify-result spot checks; linked the operator handoff.

- 2026-08-22 — Replit Agent — Bump to v1.24: intro-video coverage now asserts one canonical static/API wrapper, wrapper-only suppression of deployment-injected feedback UI, preserved autoplay/inline/fullscreen and progress-bridge markup, and an explicit post-publish Chrome plus installed-Android smoke check against the production static embed URL; trace target bumped to DEVSPEC v2.16.
- 2026-08-18 — Agent — Bump to v1.22: static-publishing coverage added to the §5.7 server inventory — new §5.7.4 (`static-publisher.test.ts`: full rebuild artifact set, static icon URLs, `/static/*` octet-stream serving, MCP-mutation rebuild scheduling, publish sync + deletion), §5.7.5 (`static-rebuild-endpoint.test.ts`: auth, 202 + running→finished job lifecycle via the status endpoint, concurrent-POST single-flight), and §5.7.6 (`r2-invalidation.test.ts`: `cacheControlForKey` TTL tiers, `mimeForKey` incl. pack-HTML octet-stream, `isMutableArtifact` purge rules, `invalidateCdnPaths` auth/batching/failure handling); trace targets bumped to PRD v1.20 / DEVSPEC v2.14 / UISPEC v1.19.
- 2026-07-28 — Replit Agent — Bump to v1.18: install-attribution coverage (R-20). New §3.11a documents the `lib/__tests__/installReferrer.test.ts` Jest suite (`parseReferrerParams` decode/malformed-escape cases, `extractMetaPayload`, `parseInstallReferrer` google/organic/other/meta classification incl. no-key + wrong-key campaign-unavailable and Instagram detection, `describeCampaign` labels); §10.6 checklist adds the Install Attribution card item; §10.9 retitled "Ad-conversion milestones + install attribution" and gains the on-device install-attribution checklist (Play test-referrer capture, sideload `absent`, iOS/web `unavailable`, capture-once, Meta decryption-key gating with late-key retry, `install_source`/`install_referrer` in the `user_profiles` flush); trace targets bumped to PRD v1.18 / DEVSPEC v2.10 / UISPEC v1.16.
- 2026-07-29 — Replit Agent — Bump to v1.19: content-demotion coverage. §8.4 adds the Demotion check (HTTP demote route + `demote_content` MCP tool: production→development flip clearing promote metadata, non-production rejection, engine/core cascade to dependent production items, dry-run preview with no status change, staff-only HTTP enforcement); trace target bumped to DEVSPEC v2.11.
- 2026-08-10 — Agent — Bump to v1.20: server Jest layer added to the §1 inventory (`jest.server.config.js`, `npm run test:server`, `server-tests` validation workflow); new §5.7 documents the CMS backend suite — the per-run isolated `cr_test_*` database + temp blob store isolation design (globalSetup/setEnv/globalTeardown state file, `OBJECT_STORE_DIR` override, invocation lock) and the `language-gating.test.ts` coverage (unknown-code rejection web+MCP, tagId/languageInEnglishName edit immutability, prod/dev tile counts, `/api/manifest` display-name snapshot diff); §8.5 gains bounded-concurrency and retry/backoff verification for the resilient production seeder; trace targets bumped to PRD v1.19 / DEVSPEC v2.12 / UISPEC v1.17.
- 2026-05-18 — Replit Agent — §3.2 covers v2 manifest fields + return shape; §4 adds MediaScanner pre-query trigger assertions for `findFileInDownloads` / `listZipsInDownloads`; §5.2 adds v2 (with secondary), v2 (null secondary), v1 fallback, and double-read regression tests; new §5.3 covers the sideload-scan three-phase header copy.
- 2026-05-21 — Replit Agent — §3.6 extended (languageInEnglishName + zip/icon/row invariants); new §3.7 (manifest scale + english/zulu appId stability); new §3.8 (useSuggestedLanguages test harness, 4-picker parity); §5.1 truth table rewritten (no more "detected card" state; `'unknown'` now routes to sideload-scan); §5.2 rewritten (auto-detect tests removed; picker + skip-confirm + breadcrumb + resume + stale-marker + UI-ordering + `succeeded`-guarded finally tests added); §5.3 collapsed to two phases (idle + importing); §7.1/7.2/7.3 Maestro flows updated to the prompt-only sideload UI; §9 retires the auto-detect benchmark in favour of a picker-tap-to-progress budget; §10.1 manual checklist updated for the new prompt + Suggested-for-you coverage.
- 2026-05-25 — Replit Agent — Bump to v1.2: §3.1 `scanCachedAppIds` covers 2-tier + 3-tier + legacy sentinels and asserts that a 3-tier book entry missing its per-(book, lang) sentinel is treated as not-cached; §3.6 documents 3-tier (`bookLang` → `book` → `lang` → `core`) classifier ordering and `(engine, bookSlug ?? "", langCode)` appId reuse; §3.7 bumped to v1.2 with `games.length >= 180` (62 FTM + 124 CRWP) and per-tier `zips` shape assertions; new §3.9 covers multi-engine integration (CRWP tile in manifest, mixed-engine home grid, backfill dedup key + drop-and-re-run behaviour, header-less WebView with floating Back button, Expo Go `file://` regression guard); §10.3 manual checklist rewritten for mixed FTM/CRWP grid + headerless WebView + floating Back button + error/web-fallback toolbar exception.
- 2026-06-30 — Replit Agent — Bump to v1.4: new §8.4 covers the server content CMS — `buildManifest` production/development channel filtering + fallback, `/api/content` URL shape + appId sort + zip ordering, `/api/manifest?channel`, `/api/games` legacy shape, `/games`→`/admin` redirect, staff-only promotion (flip + demote), re-upload-creates-development + dev-version cleanup, Google-auth staff/allowlist roles, object-storage local fallback round-trip, and the client "Show Development Content" toggle (`@cr_show_dev_content_v1`, `_dev` cache keys).
- 2026-06-14 — Replit Agent — §3.10 adds the commit-gated dedup test: a summary whose Firestore transaction fails returns `status: 'failed'` and is not added to the dedup ring, so a later replay applies it once (`accepted`) and a further replay is `duplicate`.
- 2026-06-14 — Replit Agent — GA4 removed: new §3.10 documents the `lib/crEvents/` Jest unit tests (validate matrix, op whitelist, add-non-number skip, 500-ring dedup, cr_user_id backfill, never-throws, flush replace + 7-day trim); §10.6 renames "Analytics Debug" → "Data Sync Debug" + Data Pipeline block check; §10.8 rewritten from "Analytics" (GA4 DebugView) to "Data pipeline" (session+summary docs, replay dedup, partial-failure, airplane-mode sync, container flush, rolling window, idempotency, no-GA4 assertion, BigQuery spot-check).
- 2026-07-04 — Replit Agent — Bump to v1.5: onboarding secondary step retired. §5.1 adds the build-time default auto-advance cases (valid default primary → picker skipped, `autoOnboarding`, single `runDownload` fire; absent/invalid default → picker shown; secondary-dropped fallbacks via `resolveDefaultLanguages`); §6.1 rewritten for the no-default (pick primary → Continue → Download, no secondary picker) and default-configured (auto-skip + "Setting up Curious Reader") web flows; §10.1 checklist adds default-primary-configured, invalid-default-fallback, and no-secondary-picker items; trace targets bumped to PRD v1.5 / DEVSPEC v1.6 / UISPEC v1.5.
- 2026-07-06 — Replit Agent — Bump to v1.7: container usage reporting consolidated into ONE `user_profiles` record. §3.10 `validate.ts` whitelist adds `user_profiles`; `ingest.ts` adds the "profile writes one top-level-field doc keyed by `cr_user_id`, full-replace, no dedup (replay is `accepted`, not `duplicate`)" case; `emit.ts` renamed from `flushContainerUsage`/7-day-trim to `flushContainerProfile` (identity + onboarding + sessions + full-history `usage_by_date` + `ftm_max_level_completed`) plus a `flushContainerProfileIfStale` min-interval-skip case; §10.8 container-flush item retargeted to the `user_profiles` doc, "rolling window" replaced by a "full history (8-days-ago entry still present)" check, a new session-counting checklist item added, and the BigQuery spot-check now asserts the `user_profiles` export instead of the `cr-parent-container` `summary_data` aggregate; trace targets bumped to PRD v1.7 / DEVSPEC v1.8 / UISPEC v1.7.
- 2026-07-07 — Replit Agent — Bump to v1.8: §10.8 Data pipeline adds Firestore security-rules coverage — an anonymous device can write all three collections (`user_sessions_data`, `summary_data`, `user_profiles`); a missing/blocking rule surfaces `TXN ERR <collection> firestore/permission-denied` (and a disabled Anonymous provider surfaces `AUTH ERR auth/operation-not-allowed`) in the App Log instead of a silent swallow; and `firestore.rules` (repo root) must match the console-published rules for `curious-reader-parent`; trace targets bumped to DEVSPEC v1.9 / UISPEC v1.8.
- 2026-07-04 — Replit Agent — Bump to v1.6: onboarding now downloads content in the background behind a 5-screen journey. §5.1 updated (valid-default case now skips picker AND confirm, lands on `journey` with fire-and-forget `startBackgroundDownload`, completion only from the journey; added the manual confirm→journey handoff assertion); new §5.6 covers the journey (5 ordered screens + dots, read-aloud highlight sync, reminder opt-in/maybe-later, avatar gating, immediate completion, OfflineSetup suppression); §6.1 rewritten (Download → journey with background download; new journey→home walkthrough asserting the avatar on the Child button); §10.1 checklist replaces the "Setting up Curious Reader"/mid-download items with journey, read-aloud, reminder-permission, avatar-on-home, and background-download-finish items; trace targets bumped to PRD v1.6 / DEVSPEC v1.7 / UISPEC v1.6.
- 2026-07-10 — Replit Agent — Bump to v1.9: onboarding flowchart alignment. §5.1 removes all confirm-step assertions ("Picker Continue → journey handoff" replaces the manual confirm handoff), gates completion on the Finish setup screen, and adds deep-link `?lang=` override and offline-pause ("You need to be online to continue") cases; §5.2 rewritten (Yes-answer merges into the journey with a background import, failure surfaces on Finish setup with retry from `lastImportUriRef`, No-answer advances with no Alert, in-flight resume re-enters the journey); §5.3 copy table updated to "Load language pack file?" + new body and button labels; §5.6 retitled "+ Finish setup" (completion is NOT immediate, contentReady gate + ~700 ms hold, live progress on both paths, error+retry); §6.1 and §7.1/§7.2 Maestro flows updated (no confirm step, new button labels, no skip Alert, Finish setup before home); §10.1 checklist reworked accordingly (adds offline-pause, kill-mid-journey-restarts, Finish-setup items; removes confirm-step and home-screen-finishes-download items); trace targets bumped to PRD v1.8 / DEVSPEC v2.0 / UISPEC v1.9.
- 2026-07-13 — Replit Agent — Bump to v1.10: online content setup deferred to Finish setup + onboarding-journey additions + seeder coverage. §5.1 valid-default and "Picker Continue → journey handoff" assertions reworded away from `startBackgroundDownload` to "records `pendingLangsRef`, no content work during the journey; `runContentSetup` runs at Finish setup"; §5.6 adds the Promise intro-video and Commitment interactive-choice assertions, a "deferred setup runs at Finish setup" case, a read-aloud single-tap invariant (ref/pub-sub word index, buttons don't remount, first-tap regression guard, `readAloud.stop()` before handlers), retargets read-aloud highlight to `getWordIndex()`, and swaps the retry assertion from `startBackgroundDownload` to `runContentSetup`; §6.1 web flow reworded to "no download during the journey"; new §8.5 covers the production seeder (`scripts/seed-prod-content.mjs`: idempotent skip, promote-only recovery, resumable checkpoint, phased ordering, FORCE, DRYRUN, empty-catalog→offline-gate link); §10.1 checklist reworded off "downloads in the background" and adds intro-video, Commitment-choice, single-tap, and online-vs-sideload Finish-setup items; trace targets bumped to PRD v1.9 / DEVSPEC v2.1 / UISPEC v1.10.
- 2026-07-14 — Replit Agent — Bump to v1.11: (1) intro video — §5.6 Promise assertion rewritten around the backend `/api/video-embed` embed page (Error 152 fix), the `onError`/`onHttpError` poster fallback, and server-side whitelist/default-fallback checks; (2) face recognition removed — face fixture images dropped from §2, §3.4 replaced by legacy face-data cleanup tests (`@cr_face_cleanup_done_v1` marker, non-blocking, retry-on-failure), §10.2 rewritten as "Profile selection" (straight to home, no residual Profiles UI after upgrade), the §10.6 "FR toggle persists" item removed, and §3.6 gains the build-manifest icon-guard assertions (PNG magic bytes, ≤256 px, ≤120 KB, fail-listing-offenders); (3) Block Outside Traffic default OFF — §6.4 and §10.6 assertions updated (fresh-install default OFF; OFF leaves only the baked-in CSP active); trace targets bumped to PRD v1.10 / DEVSPEC v2.2 / UISPEC v1.11.
- 2026-07-21 — Replit Agent — Bump to v1.13: §10.9 identifier-free ad attribution — the "iOS ATT prompt" checklist item is replaced by a "No advertising identifiers" item (no ATT prompt ever, `FB SDK initialised (LDU, no advertiser IDs)` log line, Android release manifest must NOT contain `AD_ID`) plus a new iOS SKAdNetwork item (`SKAN OK value=<n>` per the DEVSPEC §15A.3 schema, monotonic high-water mark, silent elsewhere); trace targets bumped to PRD v1.12 / DEVSPEC v2.4.
- 2026-07-25 — Replit Agent — Bump to v1.16: per-file content delivery coverage (DEVSPEC §6.5/§6.9a). §3.1 drops the removed `extractStandaloneZip` unit case and annotates `patchWebpackPublicPath` as bundle-import-only on the client; new §3.1a covers `lib/packDownload.ts` (no-packId fail-loud, pack ordering, `pack:<packId>` core-skip vs stale/bare marker, exact-size resume skip, 3-attempt backoff retries, `phase:'download'` stop-before-finalize, md5/size verify + one self-heal pass, `patchGameHtml`-only finalize patch, sentinel ordering) and `server/packStore.ts` + pack routes (single-flight extraction, atomic rename, static rewrites, `.cr-pack.json` correctness, manifest/file route caching + 404s incl. traversal and `.cr-pack.json`, bucket-mode restore after redeploy); §5.6 Finish-setup assertion reworded from "download then extract" to "per-file download then finalize"; trace targets bumped to PRD v1.16 / DEVSPEC v2.8 / UISPEC v1.14.
- 2026-07-23 — Replit Agent — Bump to v1.14: parent-engagement notification coverage (R-19). New §3.12 documents the `lib/notifications/__tests__/engine.test.ts` Jest suite (adaptive Cat A timing incl. activation/recalc/clamp, `planUpcomingA` 7-day window + rotation + repeat suppression, lapse sequence + pause + A1 resume, streak helpers, `selectB` priority/milestone-once/exact-streaks/one-per-send-day/B-EXT pairing, `computeBFireTime` delay + late/quiet deferral, `deferOutOfQuietHours`); new §10.10 manual device checklist (permission gating + revocation cancel, default→adaptive Cat A times, same-day suppression, B follow-up + milestone-once + late-session morning deferral, B-EXT every 3rd session, lapse/pause/resume, cold-start tap → in-app card + offline read-aloud, foreground banner suppression, `cr-notifications` analytics); trace targets bumped to PRD v1.13 / DEVSPEC v2.5 / UISPEC v1.13.
- 2026-07-14 — Replit Agent — Bump to v1.12: ad-conversion milestone coverage (R-18). New §3.11 documents the `lib/milestones.test.ts` Jest suite for `hasFourDaysInAnyWeek` (min-4-days, exact-7-day window, >7-day span rejection, zero-usage-day exclusion, month boundary, sparse-history window); §10.6 checklist adds the Ad Conversion Milestones debug block + QA reset item; new §10.9 manual checklist covers on-device milestone firing (begin_play/ftm_level_1/play_10_min/play_sessions_3), once-per-install persistence across relaunch, offline queueing to Firebase, Expo Go/web inertness, placeholder Meta App ID gating, the iOS ATT prompt (deny → IDFA-less FB events), and the QA reset re-fire path; trace targets bumped to PRD v1.11 / DEVSPEC v2.3 / UISPEC v1.12.
- 2026-07-27 — Replit Agent — Bump to v1.17: sideload/share coverage removed and APK-preloaded content coverage added. §2.2 emulator rationale reworded (preloaded-content tests, MediaStore variants dropped); §2.3 bundle.* fixtures replaced by bundled-index fixtures; §3.1 patchWebpackPublicPath client-copy note corrected (no delivery-path callers); §3.1a "share importer" wording → legacy marker; §3.2 lib/contentBundle.ts tests replaced by lib/bundledContent.ts tests; §4 non-installer MediaStore tests annotated as caller-less legacy; §5.1 truth table re-keyed to the persisted onboarding level (sideload-scan rows removed) and the offline pause gains the defaultPrimaryBundled exemption; §5.2 sideload-import and §5.3 header-copy sections replaced by Android onboarding-resume and bundled-content-readiness sections; §5.5 bundle round-trip deleted; §5.6 reworded away from import paths (retry re-runs runContentSetup; preloaded apps skipped); §6.5 share-wizard spec deleted; Maestro §7.1–7.3 sideload/share flows replaced by an onboarding-preloaded-offline flow (§7.4 renumbered §7.2); §9 pack/import benchmarks replaced by a preloaded game-ready row; §10.1 sideload checklist items replaced by preloaded/resume items; §10.5 Share-wizard checklist deleted. Trace targets bumped to PRD v1.17 / DEVSPEC v2.9 / UISPEC v1.15.
- 2026-08-14 — Agent — Bump to v1.21: CMS manifest-versioning coverage. New §5.7.3 documents the `server/__tests__/manifest-versioning.test.ts` Jest suite (versionNotes on web/MCP upload + inventory exposure, `update_version_notes` MCP tool + `PATCH /api/content/:id/notes` edits, pinned-version resolution against retained versions, language-manifest cross-language entry rejection, cleanup pin-skip); §8.4 "Re-upload + cleanup" reworded to "Re-upload + retention" (old versions retained; cleanup is the explicit staff-only `POST /api/content/cleanup-superseded` that skips manifest-pinned versions); §8.5 notes the prod seeder only VERIFIES language-manifest coverage (manifests hand-curated / manual seed script). Trace targets bumped to DEVSPEC v2.13 · UISPEC v1.18.
- 2026-08-24 — Agent — Added manifest-first picker, slot persistence and atomic replacement, preload-role and bundled provenance, source delivery, MCP personal-token, CDN/CORS, and execution-tag coverage.
- 2026-09-11 — Agent — Bump to v1.37: §3.10 adds the `firestoreGate.test.ts` coverage of the `EXPO_PUBLIC_FIRESTORE_SYNC` build flag and `getReportingDisabledReason()` ordering/caching. Trace target DEVSPEC v2.27.
- 2026-09-24 — Claude Code — Bump to v1.38 (merged over v1.37): telemetry v2 (DEVSPEC v2.26) — §3.10 rewritten for the new `lib/crEvents/` suites (2-collection whitelist with `user_profiles` rejected, stamped outbox-queued sessions, local aggregate apply + commit-gated dedup, new `deviceState`/`outbox`/secondary-app `firestore` coverage); §10.8 rewritten for project `crparent-cms` (write-only rules, outbox depth + cap/prune with `dropped_events`, install/child/per-language app_summary flush assertions, `daily_usage` once-per-closed-day, first-party onboarding/milestone/read-aloud events, BigQuery `analytics.*` spot-checks); §10.9 attribution item re-pointed from the `user_profiles` doc to the install record.
- 2026-09-24 — Claude Code — §5.7 documents the new `server/__tests__/telemetry-coach.test.ts` suite (Firestore REST decode, coach bucketing, IN chunking, error surfacing; network mocked).
- 2026-10-17 — Claude Code — Bump to v1.39: §3.10 `ingest.ts` stamped-session case asserts `metadata.app_package` against the new `test/mocks/expoApplication.ts` stub (DEVSPEC v2.33 §15.3).

- 2026-10-17 — Claude Code — Bump to v1.40: new §3.6a CRWP image-reference ratchet (`lib/__tests__/crwpPackImageRefs.test.ts` over `lib/crwpPackIntegrity.ts`, per-pack diff against `assets/standalone-games/crwp-image-ref-baseline.json`, Hausa chakus-cycle must be clean); §1 inventory gains the content-pack-integrity row. Trace target DEVSPEC v2.34.
- 2026-10-21 — Claude Code — Bump to v1.41: §3.6a the committed image-reference baseline is empty after the 2026-10-21 book-pack repair, so every language pack must resolve every image; regenerating a non-empty baseline is a review failure. Trace target DEVSPEC v2.35.
- 2026-11-15 — Claude Code — Bump to v1.42: ported from `study/world-bank` — §3.10 `firestore.test.ts` session-write stamp case (`expires_at` real Date ~180 d, `synced_at` server sentinel) and the `test/mocks/firebaseFirestore.ts` sentinel; new §3.20 UI string table unit coverage. Trace targets DEVSPEC v2.36 · UISPEC v1.26.
- 2026-11-16 — Claude Code — Bump to v1.43: multiple learners (DEVSPEC §7A, §10.4) — new §3.21 unit coverage (migration, add/remove rules, per-child stats, all-children summary flush, launch URL); §6.2 web E2E cases for the grid, Parent home child row and Settings removal; §10.2 device checks for upgrade continuity, per-child game progress with updated engines, four live avatars on low-RAM phones, and removal marking.
- 2026-11-16 — Claude Code — §3.21 parent-session coverage: parent app usage flushes as parent `app_summary` records and never changes a child's stats.
- 2026-11-16 — Claude Code — §10.2 checks for the "Child" label and the active child's avatar on child home.
- 2026-11-16 — Claude Code — Bump to v1.44: new §3.22 habit-tracking coverage; §3.11 rewritten for `everInHabit` (5-minute threshold, 7-day span, latching).
- 2026-11-17 — Claude Code — Bump to v1.45: §3.10 adds reporting-target coverage (`telemetryConfig.test.ts`, main/study cases in `firestore.test.ts`); §10.8 adds the main/study split, upgrade-from-1.2.0 and published-app checks and names both rules files and both BigQuery projects.
- 2026-11-17 — Claude Code — §10.8 adds the per-app-totals upgrade check; `childProfiles.test.ts` now migrates from the real `@curious_reader_app_usage` key and asserts it matches the key `AppContext.tsx` writes.
- 2026-11-18 — Claude Code — Bump to v1.46: §10.8 adds the cohort layer warehouse checks (`installs_best`, rule, group and list cohorts, nightly schedule), run and passed in `curious-reader-parent`
- 2026-11-18 — Claude Code — Bump to v1.47: §10.8 adds the monthly progress warehouse checks (`progress_monthly` uniqueness, repeat-run, per-day history and lifetime-total agreement), run and passed in `curious-reader-parent`
- 2026-11-19 — Claude Code — Bump to v1.48: new §3.23 coach QR code unit tests (`coachQr.test.ts`) and a §10 device check for the Settings coach code; the Device ID format check now describes the real id format.
- 2026-11-19 — Claude Code — §3.23 device check run and passed: offline code decoded and matched the online child records, book sessions and today's activity appeared after opening two books, and the last-upload date filled in after reconnecting.
- 2026-11-19 — Claude Code — Bump to v1.49: onboarding verification rewritten for the two-screen journey and the shared language screen — §5.1, §5.2, §5.6, §6.1, §7.1 and §10.1 replaced, new §3.24 resume-level unit tests, the intro-video, commitment and Finish setup checks removed.
- 2026-11-19 — Claude Code — §10.1 device pass on a Galaxy A16 (preview build): fresh install in airplane mode showed Daily Reminder then Choose Avatar and reached the profile screen; a restart on the avatar screen resumed there; a `?lang=` link showed the language screen first with no Continue button; Settings opened the same screen full-screen with a working back arrow. Not exercised: downloading a language that is not pre-loaded, and the secondary language screen (Server-Free Mode is on by default, so only the pre-loaded language is listed).
- 2026-11-19 — Claude Code — Bump to v1.50: new §3.25 design-token unit tests (brand values, contrast, spacing grid, radii) and §10.12 device checklist for the design system.
- 2026-11-19 — Claude Code — §10.12 device pass on a Galaxy A16 (preview build): profile, child home, parent home, Settings, the language screen and both onboarding screens show the brand colours and the new fonts, with dark status bar icons and nothing clipped. Not viewed: the interface in Hausa, Yoruba or Igbo, the Add child sheet and the notification card. The onboarding button corners were changed from 16 to 8 px after this pass.
- 2026-11-19 — Claude Code — §10.12: the product owner walked through a clean install of the final build (onboarding, profile with the CL Teal Parent circle, Parent screen, Settings) on the Galaxy A16 and accepted it; the notification card was not viewed.
- 2026-11-19 — Claude Code — Bump to v1.51: new §3.26 child-name unit tests (naming rules, QR name field, sharing off, older codes) and §10.13 device checklist.
- 2026-11-19 — Claude Code — §10.13 device pass on a Galaxy A16 (preview build, two children): the pencil editor saved a name; it showed on Parent home, in Settings and under that child's avatar on the profile screen while the unnamed child showed none; the decoded QR code carried the name with sharing on and none with it off, and the choice survived a restart; after a flush the phone's online records held no name. Not exercised on the device: the single-child screen, clearing a name, and the off-switch track colour changed after this pass.
- 2026-11-20 — Claude Code — Bump to v1.52: new §3.27 Lit Coach unit tests (cleaning, link reading, states and arrival, roster answer, lookup client, storage, coach id in the visit code, the documented example) and §10.14 device checklist, passed on a Galaxy A16 for the cases that tapped links can drive; the pass found and fixed the camera prompt closing the scanner.
- 2026-11-20 — Claude Code — Bump to v1.53: §3.27 gains the Send update unit tests; §10.14 gains the part 2 device checks (cold-start link, Send update drafted in the messaging app, fallback without WhatsApp, app link registered) and lists what could not be checked.
- 2026-11-20 — Claude Code — Bump to v1.54: new §3.28 book-minutes unit tests and §10.15 device checklist for the Parent screen and Settings tidy-up (Overview removed, one child card with a books bar, coach buttons side by side, Device ID section removed, Developer last).
- 2026-11-20 — Claude Code — Bump to v1.55: §3.12 notification engine tests and §10.10 notification checklist withdrawn with the code; §3.24, §5.6 and §10.1 updated for a one-screen journey without read-aloud; new §10.16 device checklist for the removal (no notification permission, clean onboarding, Add child).
- 2026-11-23 — Claude Code — Bump to v1.56: §3.27 rewritten for the simpler Reading Coach flow (lookup, pending, refresh, switch and confirmed cases removed); new §3.29 interface-wording tests (dropped-word guard, language-change confirmation, Settings group titles, `contentTitle`); new §10.17 device checklist; §10.14 marked superseded in part.
- 2026-11-25 — Claude Code — Bump to v1.57: §10.8 records the P12 end-to-end reporting check (upgrade, per-app totals, offline, summary flush, first-party events and schedules passed; daily usage and nightly tables pending), rewrites the FTM and first-party event checks for current builds, and adds checks for child names, a removed child, the Lit Coach fields, the installs_all preference and the unattended schedules.
- 2026-11-26 — Claude Code — Bump to v1.58: §10.8 P12 follow-up records the nightly tables, the installs_all preference and the cohort as passed and the daily usage check as failed (each closed day sent twice), says to look for duplicates by install, type, date and child rather than `payload_id`, and §3.21 adds the two-flushes race test for the fix.
- 2026-11-28 — Claude Code — Bump to v1.59: §10.8 daily usage check passed on device with the duplicate fix (one `daily_usage` and one `child_daily_usage` per closed day).
- 2026-11-29 — Claude Code — Bump to v1.60: checked against the tests that exist: §1 and §2 rewritten to the real layers, commands and CI (client Jest 49 suites / 561 tests); sections with no test file marked "not automated" with the intended cases kept (§3.1, §3.4–§3.7, §3.9, §4, §5.1–§5.6, §6, §7, §8.1, §8.2, §8.5); new §3.30 covers 15 client test files that had no section; §1.1 scope table and a scope line under every section; cases for removed features withdrawn or marked superseded; §11 gate restated; UISPEC references renumbered.
- 2026-11-29 — Claude Code — Bump to v1.61: client run is 50 suites / 567 tests; §3.8 new automated `suggestedLanguages.test.ts`; §3.17 `contentBucket.test.ts` now asserts the real default (PUBLIC); §3.30 `packDownloadRateLimit.test.ts` covers skipping the legacy pack path on a bucket host.
- 2026-11-29 — Claude Code — Bump to v1.62: client run is 50 suites / 572 tests; §3.13 and §3.30 cover the first-run rule helpers and the Server-Free default; §10.1 gains first-run items; new §10.18 records the device pass for the nine fixes and the start-up rules.
- 2026-11-29 — Claude Code — Bump to v1.63: moved to the app-only repository `cl_parents_app_expo`; the pack ZIPs and `lib/__tests__/crwpPackImageRefs.test.ts` stayed in the source repository, so §3.6a is marked not automated and the client run is 49 suites / 443 tests.
- 2026-11-30 — Claude Code — Bump to v1.64: removed §5.7 (all subsections) and §8.4–§8.6 and the server half of §3.1a, which described the CMS server of the source repository `tinsleygalyean/Curious-Learning-Deploy`, leaving each heading with a removal note, and dropped the server rows, commands and gate items from §1, §1.1, §2.1, §8 and §11.
- 2026-11-30 — Claude Code — Bump to v1.65: removed the coverage of functions deleted as dead code (`orphanSweep.test.ts`, the `isLanguageFullyBundled` and `getBundledManifestForRole` cases) and of the intro-video URL the app no longer loads, restated the read-aloud test as a read of the legacy key, dropped the enrolment-screen exception from the wording test, added a §3.29 check that every English string keeps to the UISPEC S8.8 length limits, and set the client run to 48 suites, 436 tests.
- 2026-12-01 — Claude Code — Bump to v1.66: added the cold-start id tests (`childIdRace.test.ts`, `userId.test.ts`: concurrent first calls give one id and one write, storage failures never change or invent an id, `setActiveChildId` during a first read) and a flush-before-profiles test in `emitChildren.test.ts` to §3.10 and §3.21, added the first-launch phone check and the duplicate-record data check to §10.8 as open items, and set the client run to 50 suites, 450 tests (issue 32).
- 2026-12-01 — Claude Code — v1.66: recorded the §10.8 first-launch phone check for issue 32 as passed (one install record and one `child` record under one `cr_user_id` and one `child_id`, before and after the avatar was chosen).
- 2026-12-02 — Claude Code — v1.66: recorded the §10.8 duplicate-record data check for issue 32 as passed (11 installs and 18 child records in `summary_v2`, no empty duplicate child and no split device id).
- 2026-12-02 — Claude Code — v1.66: shortened the Status line to the current version and its latest note, as `CLAUDE.md` now requires; the earlier notes are in this change log; nothing else changed.
- 2026-12-06 — Claude Code — Bump to v1.67: added four tests in `emitChildren.test.ts` for the `child` record's `recent_play_dates` and `recent_play_as_of` (§3.21), added the phone and server check for them to §10.8 as an open item, and set the client run to 50 suites, 454 tests (issue 37).
- 2026-12-07 — Claude Code — v1.67: recorded the §10.8 phone and server check of the recent play fields as passed in part (one child, today's play, on a Galaxy A16 against `curious-reader-parent`), and listed what was not checked on a phone (issue 37).
- 2026-12-07 — Claude Code — Bump to v1.68: §3.23 covers book seconds per language in visit code field 10 and the refusal of the old single count, with the size limit for four children raised to 500 characters; §3.28 covers `bookSecondsByLanguage`; §3.21 covers `is_book`; §10.8 gains an open phone and server check; client run 50 suites, 460 tests (issue 39).
- 2026-12-07 — Claude Code — v1.68: recorded the §10.8 phone and server check of book seconds and `is_book` as passed in part (one child, one language, one book, on a Galaxy A16 against `curious-reader-parent`), and listed what was not checked on a phone (issue 39).
- 2026-12-08 — Claude Code — Bump to v1.69: §2.1 starts the app for Expo Go with `npm run go` in place of the removed `expo:dev:local`, and §2.2 adds `npm run android:release` as a local release build; trace target PRD v1.40.
- 2026-12-10 — Claude Code — Bump to v1.70: Node 22.23.5 and Expo Go for SDK 58 in §1 and §2.1; §1 notes the Firebase stubs follow the modular API; new open §10.19 device pass for the Expo SDK 58 upgrade (Android 7 start-up, Rive, WebView games, Firebase reporting, Crashlytics, conversions, upgrade install); client run 50 suites, 460 tests; trace targets PRD v1.41, DEVSPEC v2.64 (issue 44).
- 2026-12-11 — Claude Code — Bump to v1.71: §10.19 names Kotlin 2.4.0 in the build under test, and the trace target moves to DEVSPEC v2.65 (issue 44).
- 2026-12-15 — Claude Code — Bump to v1.72: new §10.20 iOS build and device pass: the EAS pre-install script checks (Android and iOS Firebase files, the plist bundle ID check), run by hand and passed; the iPhone checks (Expo Go, EAS production build, TestFlight, WebView games, Rive, scanner, Firebase, Crashlytics, SKAdNetwork) are open; the Expo Go run found games and books not loading, and the retest after the iOS read-access fix is open; trace targets PRD v1.42, DEVSPEC v2.66 (issue 43).
- 2026-12-16 — Claude — Bump to v1.73: new §3.31 unit tests for the listing retry rule and back-off controller (`lib/__tests__/listingRetry.test.ts`, 19 tests) and new open §10.21 device check (first launch in aeroplane mode, then the network returns); client run 51 suites, 479 tests; trace target DEVSPEC v2.67 (issue 4).
- 2026-12-17 — Claude — Bump to v1.74: §3.31 adds the `shouldShowConnectForMoreLanguages` cases and the `lang.connectForMore` string (23 tests in `listingRetry.test.ts`); §10.21 checks the "Connect to the internet to see more languages" line offline and that it goes when the network returns; client run 51 suites, 483 tests; trace targets DEVSPEC v2.68, UISPEC v1.42 (issue 4).
- 2026-12-21 — Ashwin Nair — Bump to v1.75: §3.8 covers the new shortlist order (phone language first, region or country list); §3.14 covers slot snapshot version 5 and the third slot; §3.31 adds `shouldPollFirstOpenConnection`; new §3.32 covers country and region detection and the `?manifests=` link helpers; new §10.22 device checks for issues 52–57, run on an Android 16 phone and passed.
- 2026-12-21 — Ashwin Nair — Bump to v1.76: new §3.33 for `languageChoices.test.ts` (12 tests: ticking up to three languages and turning the ticked list into slot changes); §5, §6.1, §6.4 and §10 describe the tick list with Continue or Save and no download question; new §10.23 records the phone pass for the tick list, "Your child plays in", the removed home-screen switch and the engine core copied between languages; §11 counts 54 suites and 549 tests.
- 2026-12-21 — Ashwin Nair — Bump to v1.77: §3.32 adds the chosen phone Region beating the time zone and factory Regions (US, GB, a language's home country) losing to it (39 tests); new §10.24 lists the phone checks for the "Language x of n" line, "Your languages" in Settings and the country rule; §11 counts 54 suites and 552 tests.
- 2026-12-22 — Ashwin Nair — Bump to v1.78: §3.32 adds `localeRegionOf` (the Region from the language tag before the Xiaomi region setting, 40 tests); §10.24 records the phone run on the Redmi, passed apart from the unrun "Continue" item, with one added check (English (United States) in India's time zone gives Indian languages); §11 counts 54 suites and 553 tests.
- 2026-12-22 — Ashwin Nair — Bump to v1.79: new §3.34 for `androidVersionRange.test.ts` (3 tests) and §3.35 for `riveSupport.test.ts` (7 tests); new §10.25 records the Android 7 emulator run (games and books fail on WebView 52) and the passed Android 10 and Android 17 runs on BrowserStack phones; §11 counts 56 suites and 563 tests (issue 17).
- 2026-12-23 — Ashwin Nair — Bump to v1.80: new §3.36 for `childLanguages.test.ts` (11 tests) and §10.26 with the checks for the child's globe and the language of each child; §11 counts 57 suites and 574 tests.
- 2026-12-23 — Ashwin Nair — Bump to v1.81: §10.8 replaces the "Published app unaffected" check with the emulator check of the full lock on the 1.2.0 collections (run and passed) and an open check for after the rules are published; trace target DEVSPEC v2.75 (issue 72).
- 2026-12-23 — Ashwin Nair — Bump to v1.82: §3.21 adds two `emitChildren.test.ts` tests for the third language in reports and §10.8 an open phone check; §11 counts 57 suites and 576 tests; trace target DEVSPEC v2.76 (issue 15).
- 2026-12-23 — Ashwin Nair — Bump to v1.83: §3.21 and the `ftmProgress.test.ts` entry cover a level completed just before the child leaves a game, §10.8 adds its phone check, run and passed for Home and for Back, and records the third-language check as passed; §11 counts 583 tests (issue 83).
- 2026-12-23 — Ashwin Nair — Bump to v1.84: new §3.37 for `appPlayClock.test.ts` (7 tests), §3.21 adds a `childProfiles.test.ts` test for time after another child is chosen, and new §10.27 records the emulator and phone checks; §11 counts 58 suites and 591 tests; trace targets DEVSPEC v2.78 and UISPEC v1.47.
- 2026-12-24 — Ashwin Nair — Bump to v1.85: §3.23, §3.27 and §3.28 cover the third language in the visit code and the update link, new §10.28 lists its open phone checks; §11 counts 596 tests (issue 87).
- 2026-12-24 — Ashwin Nair — Bump to v1.86: §3.23, §3.28 and §10.28 cover three languages as three items in the same visit code fields, with a new test for a phone with one language, and §10.28 records the level check as passed on a phone; §11 counts 597 tests; trace target DEVSPEC v2.80 (issue 87).
- 2026-12-28 — Ashwin Nair — Bump to v1.87: new §10.29 records the phone checks, part run, for Settings without "Your child plays in" and for the globe icon, and §10.23 and §10.26 mark their checks of it as superseded (issue 99).
- 2026-12-28 — Ashwin Nair — Bump to v1.88: new §3.38 (a coach link acts once) and §10.30 (the coach link flow on a phone, with three failures found and fixed), §10.14 and §10.17 mark Send update through WhatsApp, the camera scan and the coach fields in the uploaded data as passed, and §11 counts 602 tests (issue 26).
- 2026-12-28 — Ashwin Nair — Bump to v1.89: new §3.39 (`deepLinkRoutes.test.ts`) and §10.31 (a link to a screen while the app is running), §10.11 marks the warm start of the Settings link as passed, and §11 counts 605 tests (issue 102).
- 2026-12-28 — Ashwin Nair — Bump to v1.90: §3.15 guards the empty preload config and index of the Play build and the choice of another config, §7.1 names `CR_PRELOAD_CONFIG`, new §10.32 records the build and phone checks, and §11 counts 606 tests (issue 60).
- 2026-12-29 — Ashwin Nair — Bump to v1.91: new §10.33 records the EAS build, side-by-side install and reporting checks (passed on a phone; beside the released 1.2.0, iOS and links still open) for `org.curiouslearning.parent` on Android and iOS, and §10.8 marks the upgrade from 1.2.0 as history, and §10.16 drops the reminder check after an update from 1.2.0 (issue 58).
- 2026-12-29 — Ashwin Nair — Bump to v1.92: new §3.40 (`coachLinkSite.test.ts`), §3.38 covers a language link on the `/coach` path, new §10.34 records which app takes each link on a phone with both packages and that an interrupted https language link carries on (passed on a phone), and lists the checks that wait for the host files, and §11 counts 612 tests (issue 61).
- 2026-12-30 — Ashwin Nair — Bump to v1.93: §3.8 adds the issue 91 cases to `suggestedLanguages.test.ts` (22 tests) and the cap of 12, new §10.35 lists the phone checks, and §11 counts 622 tests (issue 91).
- 2026-12-30 — Ashwin Nair — Bump to v1.94: §10.35 records the phone checks of the suggested languages (passed; the five new languages were checked with a mock content server and stay open until they are live) (issue 91).
- 2026-12-31 — Ashwin Nair — Bump to v1.95: §3.32, §3.33, §3.38 and §3.40 cover language links from the install referrer and on a set-up phone, new §10.36 records the emulator checks and what is open, and §11 counts 639 tests (issue 89).
- 2026-12-31 — Ashwin Nair — Bump to v1.96: §10.36 records the phone checks of language links and why the real Play Store referrer cannot be checked before the 2.0 listing exists (issue 89).
