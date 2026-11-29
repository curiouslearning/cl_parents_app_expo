# Play Store handoff — v1.2.0 (versionCode 5)

**Branch:** `release/v1.2.0` (from `main` at `9742895`, includes PR #6).
**Device under test:** Samsung Galaxy A16 5G (SM-S166V), Android 16, adb `RZGYA0K8W6P`.
**Release notes:** `docs/release-notes/v1.2.0.md`.
**Play history before this release:** only versionCode 3 (v1.0.2) ever completed, on the beta track; production held an empty draft. v1.2.0 targets the **open testing** track (Play API track `beta`), not production.

## Artifacts

| Artifact | Profile | Size | Verified |
|---|---|---|---|
| `artifacts/android/crparent-1.2.0-036ea5a.aab` | `production` (app bundle) | 131 MB | `bundletool dump manifest` → `versionCode="5"`, `versionName="1.2.0"`, `package="org.curiouslearningparent.app"`, not debuggable; baked config origin `https://cms.curiouslearning.net/`; SHA-256 `03b31cf1b8aed4a1…` |
| `artifacts/android/crparent-1.2.0-036ea5a.apk` | `preview` (signed release APK, same commit) | 181 MB | `aapt2 dump badging` → `versionCode='5' versionName='1.2.0'`; signer SHA-1 `00:11:F5:D1:…:26:79` (same upload key) |

Build command (both): `eas build --platform android --profile <profile> --local --non-interactive --output <path>` from commit `036ea5a`.
Upload key: EAS-managed keystore, SHA-1 `00:11:F5:D1:3D:31:7F:B6:2D:02:58:F1:29:0C:62:A8:3B:B1:26:79`, confirmed equal to the Play Console upload key certificate on 2026-09-06.

Bundle content check: the Hermes bundle (`base/assets/index.android.bundle`) contains zero `replit` strings; the only origins present are `https://cms.curiouslearning.net/…` (CMS-side icon URLs from the baked index) and `https://crparentcontent.curiouslearning.net/…` (PUBLIC CDN).

**Do not `adb install` the AAB** — it is the Console upload artifact. Device testing uses the APK.

## Automated gates (2026-09-06, commit `036ea5a` + release docs)

| Gate | Result |
|---|---|
| Lockfile portability | ✅ pass |
| Install verification | ✅ pass |
| Typecheck | ✅ exit 0 |
| Lint | ✅ 0 errors (10 pre-existing warnings) |
| Client tests | ✅ 356 passed / 34 suites |
| Server tests (local Docker Postgres) | ✅ 201 passed / 18 suites after retargeting `qa-collision-fixture.test.ts` from the Replit origin to `cms.curiouslearning.net` (the fixture default changed in PR #4; the test had not been updated) |
| Preloaded content rebake | ✅ from PUBLIC, no Replit origin in the baked index |
| AAB / APK version fields | ✅ `versionCode 5`, `versionName 1.2.0`, `org.curiouslearningparent.app` |

## On-device results (2026-09-06, scripted via adb/uiautomator, Wi-Fi off unless stated)

| # | Item | Result |
|---|---|---|
| 1 | Update install preserves onboarding (fresh 1.1.0 onboarded offline with default settings → `adb install -r` 1.2.0) | ✅ PASS — relaunch lands on the home screen, English still available |
| 2 | Same-version reinstall over live data (onboarded, Tagalog downloaded, Server-Free off) | ✅ PASS |
| 3 | Clean install, fully offline onboarding on preloaded English | ✅ PASS — Promise screen shows poster + Try again offline; journey completes; home reached |
| 4 | Offline play from APK assets | ✅ PASS — Feed The Monster loaded from `file:///android_asset/cr-bundled/engines/ftm/` |
| 5 | Deep link `curiouslearningparent://settings` | ✅ PASS — opens Settings |
| 6 | Self-hosted intro video online (expo-video, PUBLIC CDN MP4) | ✅ PASS — `player=loading` → `player=readyToPlay` in 0.8 s; offline attempt logs a source error and shows the poster with Try again |
| 7 | Second-language download from PUBLIC with Server-Free off (Tagalog) | ✅ PASS — `verify-result ok` → `slots-persisted` → `cleanup-complete` in ~35 s; Tagalog FTM plays from `cr-offline/engines/_scoped/PUBLIC/…` |
| 8 | Offline lockdown | ✅ 0 `NETGUARD_BLOCK` / `NAV_BLOCKED_OFFLINE` lines during play |
| 9 | Crashes | ✅ 0 `FATAL` / `AndroidRuntime` lines across all launches |
| 10 | Firebase init | ✅ `[DEFAULT]` app initialised on every launch; Analytics (`FA`) active. Arrival confirmed in the BigQuery export (below) |
| 11 | Narration control latency, YouTube-prompt judgement | ✅ PASS — Tinsley checked on the Galaxy with 1.2.0 on 2026-09-06: read-aloud controls respond immediately; the YouTube embed is gone in this build, so the prompt concern no longer applies |
| 12 | Play-signed upgrade from the open testing track | ✅ PASS — Tinsley updated a Play-installed v1.0.2 to 1.2.0 through the Store on his personal phone (2026-09-11): landed on the home screen with the Feed the Monster level preserved, played offline in airplane mode, then reported online |

**Finding, resolved (no defect):** the first upgrade attempt of the device pass landed on the onboarding Promise screen. Three controlled reproductions did not reproduce it: (1) same-version reinstall over live data, (2) fresh 1.1.0 onboarded with default settings then updated, and (3) the exact staff QA state — "Use CMS bucket" ON, Server-Free OFF, secondary Tagalog acquired from the CMS source, Wi-Fi off — then updated. All three relaunched on the home screen. The original launch log shows `[Backfill] skipped — not onboarded` at the first frame, i.e. the flag was already false before the update: a parallel Claude session had reinstalled a preview build on the same phone that morning to verify PR #6 (its commit message records the Galaxy A16 check) and left it mid-onboarding. The update preserved that state faithfully. The cache-presence boot gate in `lib/AppContext.tsx` was not involved, and the follow-up task was withdrawn.

## Upload (2026-09-06)

- `eas submit --platform android --profile production --path artifacts/android/crparent-1.2.0-036ea5a.aab --non-interactive` using the `play-publisher@curious-reader-parent` service account (key path in `eas.json` `submit.production.android.serviceAccountKeyPath`, file kept outside the repo).
- EAS submission `c32b50fb-39d4-482f-8a84-d70eb23a3325`: "Submitted your app to Google Play Store!".
- Play Developer API readback: **beta (open testing) → completed, 1.2.0, versionCode 5**; production still an empty draft; internal and alpha empty.
- Play "What's new" (en-US) set on the versionCode 5 release through the Play Developer API on 2026-09-06 after the user approved the text in `docs/release-notes/v1.2.0.md` (edit validated and committed; read back: 327 chars).

## Human steps remaining

1. ~~Install from the open testing link on a real Google account → Play-signed upgrade check (item 12)~~ — passed 2026-09-11.
2. ~~Trigger one session and confirm Crashlytics/Analytics arrival~~ — confirmed via BigQuery 2026-09-12 (below).
3. ~~Review and set the "What's new" text~~ — done via the API 2026-09-06.
4. ~~Narration-control latency judgement (item 11)~~ — passed 2026-09-06.

## Rollout and telemetry (BigQuery export, read 2026-09-12)

Play reported the open-testing release approved on 2026-09-11; the track holds
only 1.2.0 (versionCode 5) with en-US notes. The Analytics export
(`analytics_541665079.events_*`, Android) shows the update propagating:

| Day (UTC) | 1.0.2 users | 1.2.0 users |
|---|---:|---:|
| 2026-09-08 | 214 | 8 |
| 2026-09-09 | 208 | 8 |
| 2026-09-10 | 183 | 49 |
| 2026-09-11 | 107 | 163 |

This also corrects the migration-era assumption that nothing was in the field:
roughly **200 people use the open-testing build daily**, so the open testing
track is effectively production for them and every release should be treated
with that care.

Crashlytics (`firebase_crashlytics.org_curiouslearningparent_app_ANDROID`,
fatal, last 7 days):

- **1.0.2:** 23 crashes / 23 installs from `FirebaseFirestore.setFirestoreSettings`
  ("FirebaseFirestore has already been started…") — the crash fixed in 1.1.0
  (`d02115d`), which never shipped. Plus a handful of one-offs (two native
  SIGSEGVs in `libufwriter.so`, one in `libGLESv2_mtk.so`, two React Native
  JavaScript exceptions, one `getChildDrawingOrder` index error).
- **1.2.0:** one crash — native SIGSEGV in `libufwriter.so` on a moto g73 5G,
  Android 14, with no JavaScript or app frames. The same vendor-library
  signature appears twice on 1.0.2, so it is not new to this release; watch
  it, but it is not actionable from app code today. The Firestore crash has
  not appeared on 1.2.0 across 163 users.

