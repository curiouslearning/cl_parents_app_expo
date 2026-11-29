# Play Store handoff — v1.1.0 (versionCode 4)

**Revision:** `b46e822` + 3 local release-prep commits-worth of changes (see *Changes made*).
**Device under test:** Samsung Galaxy A16 5G (SM-S166V), Android 16, adb `RZGYA0K8W6P`.
**Release notes:** `docs/release-notes/v1.1.0.md`.

## Artifacts

| Artifact | Profile | Size | Verified |
|---|---|---|---|
| `build-1787849235768.apk` | `preview` (signed release APK) | 181 MB | `aapt2 dump badging` → `versionCode='4' versionName='1.1.0'` |
| `build-1787850358772.aab` | `production` (app bundle) | 128 MB | manifest contains `1.1.0`; includes debug symbols + crashlytics trampoline |

Build command (both): `eas build --platform android --profile <profile> --local --non-interactive`
APK: `BUILD SUCCESSFUL in 16m 10s` · AAB: `BUILD SUCCESSFUL in 16m 15s`

**Do not `adb install` the AAB** — it is the Console upload artifact. Device testing used the APK.

## Changes made for this release

```
app.json                         version 1.0.2 → 1.1.0, android.versionCode 3 → 4
app/webview.tsx                  2× react/no-unescaped-entities fixes (&apos;)
components/OnboardingJourney.tsx 1× react/no-unescaped-entities fix (&apos;)
```

Nothing else was modified. `docs/release-notes/v1.1.0.md` and
`docs/release/play-handoff-v1.1.0.md` added.

## Automated gates

| Gate | Result |
|---|---|
| Firestore crash fix present | ✅ `d02115d` confirmed ancestor of HEAD |
| Crash-fix guard tests | ✅ 2 passed (`lib/crEvents/__tests__/firestore.test.ts`) |
| Client tests | ✅ 323 passed / 29 suites |
| Typecheck | ✅ exit 0 |
| Lint | ✅ exit 0 (was exit 1 / 3 errors before the fixes above; 10 warnings remain) |
| Lockfile portability | ✅ pass |
| Server tests | ⚠️ **not run** — needs `TEST_DATABASE_URL` / `DATABASE_URL`. Verify in CI |

## On-device results

| # | Item | Result |
|---|---|---|
| 1 | Fresh-install onboarding | ✅ **PASS**, 1 caveat |
| 2 | Content download + offline use | ✅ **PASS** |
| 3 | Crash-fix regression path | ✅ **PASS** |
| 4 | Crashlytics delivery | 🟡 **PARTIAL** — triggered on device; Console confirmation outstanding |
| 5 | Notifications | 🟡 **PARTIAL** — allow path + delivery + tap PASS; "Maybe later" not tested |
| 6 | Upgrade behavior | 🟡 **PARTIAL** — adb upgrade PASS; Play-signed upgrade not testable here |
| 7 | Play internal-test rollout | ⛔ **NOT DONE** — human/Console only |
| 8 | Campaign checks | ⛔ **SKIPPED** — needs campaign credentials + Play install; non-blocking |

### 1 — Fresh-install onboarding ✅

Uninstalled, clean-installed the RC (`firstInstallTime == lastUpdateTime == 13:19:44`), completed
every onboarding screen through to the home screen. **0 fatals across the entire flow.**

- **Intro video plays inline, not the poster** — objectively verified: 3 screenshot samples 5 s apart
  produced 3 distinct frames (motion), and the frame shows real video content with the player
  embedded (`promise-video`, `movie_player`). Evidence `01-intro-video-playing.png`.
- **Caveat — narration control latency not measured.** "Controls respond immediately" needs human
  judgement: each `uiautomator` dump costs ~3 s, so any timing I produce measures the instrument,
  not the app. My first attempt returned ~62 s, which is an artifact and was discarded. **Please
  eyeball this one.**
- **Finding worth a product look:** tapping the inline intro video surfaced YouTube's own
  "Dark mode to save battery" notice and then **"Allow YouTube to send you notifications?"**. A
  Google-branded notification prompt mid-onboarding in a children's app is undesirable. I declined it.

### 2 — Content download and offline use ✅

Requires Server-Free Mode OFF, which is a **developer** path (see *Scope caveat*).

- Download completed on Wi-Fi: `acquire-complete → verify-result {"ok":true} → commit-complete → cleanup-complete`
- Opened a game (Feed The Monster) and a **book-based** game (Curious Reader Web Player —
  the-lost-doll) online, both fine
- **Airplane mode:** both reopened and rendered — `02-ftm-offline.png`, `02-book-offline.png`
  (book shows "The Lost Doll" with page navigation)
- **Kill mid-download + relaunch:** killed 20 s into the download with the journal in `acquiring`.
  Recovery ran `startup-journal-found{acquiring} → startup-recovery-restore(-complete) →
  startup-journal-removed`, 0 fatals, and **existing English content stayed intact (10 apps, 10
  cards)** — nothing disappeared or restarted incorrectly.

### 3 — Crash-fix regression path ✅

8 full cycles of: open game → close → visit Settings → background → foreground.

- **0 fatal exceptions, 0 process deaths, 0 ANRs**; app returned to `MainActivity` every cycle.
- **The write path was positively exercised**, not merely quiet. The in-app Data Pipeline log shows
  the Firestore session/profile writes being accepted during the cycles:
  ```
  1:02:25 PM · accepted · user_profiles       · cr-profile       · 5e2c9822
  1:02:25 PM · accepted · user_sessions_data  · cr-notifications · e238a9b5
  1:02:25 PM · accepted · user_sessions_data  · cr-notifications · 00063a4d
  ```
  This matters: release builds do not log Firestore to logcat, so "no crash in logcat" alone would
  not have proven the path ran. Evidence `03-datapipeline-accepted-writes.png`.

### 4 — Crashlytics delivery 🟡

- Crashlytics status **Available**; `isCrashlyticsCollectionEnabled final value: true`.
- **Non-fatal:** sent. App confirmed *"A test non-fatal error was recorded. It appears in the
  Crashlytics console after the next app relaunch."* Relaunched to trigger upload.
- **Force test crash:** confirmed via the "Force test crash?" → CRASH NOW dialog. Process died with
  `FATAL EXCEPTION: mqt_v_native / java.lang.RuntimeException: Crash Test` from
  `ReactNativeFirebaseCrashlyticsModule` — the intended test crash. Relaunched; app recovered on
  `MainActivity`, Crashlytics re-initialized for `org.curiouslearningparent.app`.
- ⚠️ **Outstanding:** I cannot verify arrival in the Firebase Crashlytics console — that needs
  authenticated access to your Firebase project. **Please confirm both reports landed.**

### 5 — Notifications 🟡

- **Allow path:** the reminder-permission screen's "Turn on reminders" triggered the OS prompt;
  granted → `POST_NOTIFICATIONS: granted=true`.
- **Scheduled reminder delivered:** QA hook ("send reminder in 1 minute") → notification arrived on
  channel `parent-reminders`, title *"Time to learn!"*, body *"10 minutes of reading practice today
  can change your child's future."*
- **Tapping it opened the app correctly** — app came to `MainActivity` and surfaced the reminder
  in-app (`notif-card-speak` / `notif-card-close`), 0 fatals.
- ⚠️ **Not tested: the "Maybe later" path.** It only appears during fresh onboarding, and this
  install has already passed that screen. Needs one more clean install to cover.

### 6 — Upgrade behavior 🟡

Upgraded `versionCode 3 → 4` in place with `adb install -r`.

- `firstInstallTime` unchanged (`2026-08-26 14:09:15`), `lastUpdateTime 2026-08-27 12:51:01`
- App opened straight to home (not onboarding), **no crash**
- **Preserved exactly:** primary **English**, secondary **Afrikaans**, cache **11 of 11 apps /
  36.0 MB** (identical pre/post), child view **10 app cards**, `child-avatar-animated` present
- ⚠️ **Gap:** this tests an adb-signed → adb-signed upgrade. It does **not** exercise upgrading over
  the **Play-signed** build, where a signing-key mismatch is a classic failure. Only item 7 covers that.

## Scope caveat you should read before writing Console notes

`serverFreeMode` defaults to `true` (`lib/serverFreeMode.ts`) and its only setter is the PIN-gated
Developer toggle — there is no remote config or user-facing path. **A production install therefore
runs entirely on APK-bundled English and never contacts the backend.** All the language
download/replacement infrastructure in this build is dormant for end users.

Consequences:
1. The user-facing release notes deliberately do **not** mention multi-language downloads.
2. Item 2 above validates machinery that is **not** the shipping code path. It is evidence the
   groundwork works, not evidence of user-visible behaviour.
3. If this release was intended to *enable* multi-language downloads for users, that requires a
   product decision to change the Server-Free default — not made here.

## Remaining before promotion

1. **Upload `build-1787850358772.aab` to a closed/internal track** (item 7). Install via the Play
   test link on a physical device — not adb. Check displayed version reads **1.1.0 (4)**, first
   launch, crash-free behaviour, and Crashlytics.
2. **Confirm the two Crashlytics reports** (non-fatal + fatal) arrived in the console (item 4).
3. **Test the "Maybe later" reminder path** on a clean install (item 5).
4. **Eyeball onboarding control responsiveness during narration** (item 1 caveat).
5. **Run `npm run test:server` in CI** where a database is available.
6. Decide whether the YouTube notification prompt during onboarding is acceptable to ship.

## Android onboarding-video follow-up

The native player now uses YouTube's supported iframe API rather than manually
emulating its internal postMessage protocol. A tap made before `cr-video-ready`
is retained and sends one play command after readiness; retry creates a fresh
WebView attempt.

Expected non-sensitive logcat sequence:

```text
[OnboardingVideo] attempt=0 wrapper-navigation start url=https://crparentcontent.curiouslearning.net/static/video-embed.html?v=o82z2CBF76s&cr_attempt=0
[OnboardingVideo] attempt=0 wrapper-navigation end url=https://crparentcontent.curiouslearning.net/static/video-embed.html?v=o82z2CBF76s&cr_attempt=0
[OnboardingVideo] attempt=0 bridge=cr-video-ready
[OnboardingVideo] attempt=0 play-command sent
[OnboardingVideo] attempt=0 bridge=cr-video-command
[OnboardingVideo] attempt=0 bridge=cr-video-playing
```

Failures identify `wrapper-navigation`, `wrapper-http`, `player-script`,
`player-initialization`, `youtube-player` (including its numeric code), `playback-command`,
`player-ready-timeout`, or `playback-timeout`. Physical-device verification of
the newly built APK remains required; this workspace session did not have an
attached Android device.

The corrected wrapper was rebuilt and published through the guarded static
delivery pipeline on 2026-09-03. CMS and PUBLIC both represented revision 5;
the publish copied 65 changed objects, invalidated 66 CDN paths, and passed its
PUBLIC CORS smoke. A direct read of the live URL confirmed `new YT.Player`,
`cr_attempt`, and `cr-video-command` are present and the old manual
`event: "listening"` protocol is absent.

## Evidence

`task-203-evidence/` — `all-logcat.txt`, `03-crash-regression-full.txt`, plus screenshots:
`01-intro-video-playing.png`, `01-commitment-screen.png`, `01-onboarding-complete.png`,
`02-book-game-online.png`, `02-ftm-offline.png`, `02-book-offline.png`,
`03-datapipeline-accepted-writes.png`, `04-nonfatal-sent.png`, `04-recovered-after-crash.png`,
`05-reminder-notification.png`, `05-permission-prompt.png`,
`06-pre-upgrade-settings.png`, `06-pre-upgrade-child.png`, `06-post-upgrade-settings.png`,
`06-post-upgrade-child.png`.

**Zero unintended fatal exceptions across the entire session** — the only `FATAL EXCEPTION` was the
deliberate Crash Test in item 4.
