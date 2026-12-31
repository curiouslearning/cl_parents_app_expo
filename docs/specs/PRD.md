# PRD — Curious Reader (Curious Learning Parent)

**Status:** v1.51 (R-16: language links after a Play Store install and on a set-up phone) · **Last updated:** 2026-12-31

---

## 1. Summary

Curious Reader is a cross-platform (iOS, Android, web) container app for
Curious Learning's literacy content. It currently hosts two upstream web
engines — **Feed The Monster** (FTM, a phonics game) and **Curious Reader
Web Player** (CRWP, an illustrated decodable-book reader) — and is built
to accept additional engines without container code changes. It bundles
those HTML5/WebGL/Canvas apps inside a native shell so they can be
installed and used by children in low-connectivity regions — including
from a phone that has never been online: a build can bake full language
content into the Android APK itself, so no app store, no account, and no
data plan is required after the app file reaches the phone.

The container's job is **delivery, isolation, and measurement**, not content.
The games and books themselves are produced upstream by Curious Learning's
web engine teams and shipped to the container as ZIP archives.

## 2. Why this exists

Curious Learning's mission is to put a phonics-based literacy game in the
hands of every pre-literate child on Earth. The game already works as a
website; the container is a wrapper because:

1. **The target audience has no reliable internet.** A child in rural sub-
   Saharan Africa cannot reload a CDN every session. The container must run
   the game offline once installed.
2. **Phones change hands.** A parent or NGO worker should be able to put the
   game on a phone, then hand that phone to a family with no Wi-Fi. The
   container supports this with **APK-preloaded content**: a build bakes its
   configured Primary/Secondary/Additional manifest roles into the app file, so a phone that
   receives the APK (however it got there) is playable with zero internet.
3. **Children share devices.** A single phone may serve multiple siblings.
   The container must track progress and playtime per device without
   requiring anyone to log in.
4. **Funders need impact data.** The container must capture anonymous usage
   data offline-first on-device (Firestore) and sync it to Curious Learning's
   warehouse (online Firestore → BigQuery) when connectivity allows, so the
   team can see which languages and games are actually being played, where.

## 3. Personas

### P1 — The Child (primary user)
A pre-literate child, age 3–7, learning to read in one or two languages.
Cannot type, cannot read on-screen instructions, may share the phone with
siblings. Interaction must be **touch-only and icon-driven**. The child never
sees a settings screen, never logs in, never sees a password prompt.

### P2 — The Parent / Guardian (secondary user)
A literate adult who installs the app, chooses the child's language(s), and
occasionally checks progress. Reaches Parent home and Settings from the
"Parent" entry on the profile screen, with no PIN. Only the Developer
section inside Settings is behind a numeric PIN (R-04).

### P3 — The Field Distributor / NGO Worker
An adult who installs the app on dozens of phones in sequence, often with
no internet at the install site. Cares about: (a) the shortest possible
install→playable path, (b) the install working when the target phone has
never been online.

### P4 — Curious Learning Operations
Internal team. Cares about: (a) which (engine, language) combinations are
deployed where, (b) per-game and per-language minutes of playtime, (c) being
able to ship a new language without an app-store release.

## 4. Goals and non-goals

### Goals
- **G1** Boot to playable game ≤ 20 seconds on a mid-range Android (Pixel 4a
  class) from a cold start after first install on a device whose content is
  APK-preloaded.
- **G2** Zero-internet operation from second launch onward, including for
  installs that onboarded entirely from APK-preloaded content.
- **G3** Fully-offline distribution: a build can bake configured manifest
  roles' complete content into the Android APK (build-time baker + prebuild
  plugin), so an install that never sees the internet can onboard and play.
- **G4** Usage-time tracking with no log-in step — the child taps their
  avatar and goes straight to the games; playtime is tracked per child
  (up to four children share a device, R-22) and totalled per device.
- **G5** Anonymous usage data captured offline-first on-device (Firestore)
  and synced to Curious Learning's warehouse (online Firestore → BigQuery)
  when connectivity allows, so Curious Learning can see what's being played
  in each region — including from devices that are offline for long periods.
- **G6** A single, content-aware manifest pipeline so adding a new language
  is a checked-in JSON + a dropped-in ZIP, not a code change.

### Non-goals
- **NG1** This is not a general-purpose web browser. Users cannot navigate
  to arbitrary URLs: there is no address bar, and a game loaded from the
  internet can open a new page only on a short list of Curious Learning
  hosts. Content stored on the phone carries a content security policy that
  is always on; two further blocks (a request guard inside the page and a
  navigation gate in the app) apply only while the Developer switch **Block
  Outside Traffic** is on, and it is off by default (R-05).
- **NG2** No accounts, no sign-in, no cloud sync of child progress. Progress
  lives on the device.
- **NG3** No in-app purchases, no subscriptions, no advertising. Ever.
- **NG4** No social features, no chat, no UGC. The child can only play
  pre-shipped games.
- **NG5** iOS does not ship APK-style preloaded content in v1.0
  (Android-only; iOS acquires content online).
- **NG6** No game logic, no level design, no curriculum work happens in
  this codebase. Content is upstream.

## 5. Product surfaces

The app has six end-user surfaces. Each is detailed in the UISPEC; the PRD
describes their purpose only.

| # | Surface | Audience | Purpose |
|---|---------|----------|---------|
| S1 | **Onboarding wizard** | Parent / Distributor | First launch. The Google Play build has no language baked in. A build that does assigns per-source **Primary/Secondary/Additional preloaded-manifest roles** in its preload config; on a fresh install the baked Primary role skips the language screen, the same online and offline, and without waiting for the Play Store. A language carried by a coach link through the install (R-26) is not applied on such a build; a `?lang=` link that opens the app still wins over the baked language. Without a baked Primary role the app first waits up to 2 seconds, on a loading screen, for the Play Store to say whether a coach link led to the install, and then the **language screen** is shown, with the link's language already ticked when it is in the list (a link that names languages by manifest ID installs them instead, with no language screen, R-16): the same screen Settings uses, with the sections **On this phone** (pre-loaded content), **More languages** (locale-suggested first, then "See all languages"), and developer-enabled **Alternative manifests**, as available. The parent ticks **up to three languages** and taps "Continue"; the first ticked is the one the child starts in. Ticked languages that are not pre-loaded download, with progress and no question when online, before onboarding continues; with no internet the app says to connect instead. With Server-Free Mode on (a Developer switch, off by default, §6), only the **On this phone** section is offered and nothing is downloaded. The parent then sees one screen, **Choose Avatar** (the first child); there is no reminder screen, no permission prompt and no read-aloud. Tapping "Play" on the avatar screen completes onboarding (R-17). |
| S2 | **Profile selection screen** | Child + Parent | Single landing screen with a child entry and a "Parent" entry. With one child it shows that child's avatar; with two to four children it shows a two-by-two grid of live avatars, one per child (R-22). Tapping an avatar makes that child active and goes straight to the child home screen. |
| S3 | **Child home screen** | Child | Icon grid of installed games for the language this child plays in. When the parent has chosen two or three languages, a globe button lets the child switch between them; it changes that child's language only (R-22). |
| S4 | **WebView player** | Child | Full-screen game container. Locked to portrait or landscape as the content's manifest entry says; an entry marked `auto` is left free to rotate. No exit chrome other than a single Back button. |
| S5 | **Parent home screen** | Parent | Dashboard, top to bottom: resources ("For parents": apps marked for parents or for both audiences in the active language; hidden when there are none), then a row of child avatars (with an add-child control while fewer than four exist) that selects whose card is shown, the selected child's name with a pencil (R-25), that child's card (this week against the weekly goal, per-game time under **Details** (R-07), reading progress) (R-22), and **My Reading Coach** (R-26). |
| S6 | **Settings screen** (from Parent home, no PIN) | Parent | In order: Language (one **Languages** row for up to three chosen languages; the language each child plays in is changed only with the globe on S3), a Children list where a child can be removed (R-22), a games-and-books (cached content) summary, My Reading Coach (only once a coach is set: the names switch and Remove, R-25/R-26), and the PIN-gated Developer section. The Languages row opens the same tick list as onboarding, with "Save"; only a save that removes a language asks first. Replacing a live choice acquires and verifies the new content before committing and releasing old-only files, while failure leaves the old selection playable. On an Android build where staff have switched Server-Free Mode on (§6) the pickers offer pre-loaded content only, and the Language section is hidden when the build has none. |

## 6. Content delivery model

Curious Reader does not contain games. It consumes curated **manifest
documents** that define exact sets of games and books across one or more
upstream engines. A manifest document is the offline selection and
acquisition unit: the runtime persists Primary/Secondary manifest slots and
knows how to acquire, verify, patch, and serve each selected document's
content locally.

The pipeline accepts two ZIP layouts (full spec in `docs/standalone-game-spec.md`):

- **Two-tier (game-style, FTM):** `<engine>-core.zip` + `<engine>-lang-<langCode>.zip`. One tile per (engine, language).
- **Three-tier (book-style, CRWP):** `<engine>-core.zip` + `<engine>-book-<bookSlug>.zip` (per-book art/audio/data shared across languages) + `<engine>-book-<bookSlug>-lang-<langCode>.zip`. One tile per (engine, book, language).

Both layouts converge on the same `games-index.json` schema (with
`engine`, `langCode`, and optional `bookSlug` fields) and the same
on-disk extraction model, so the rest of the app does not distinguish
between engines.

Two delivery modes coexist: online-first, which every phone uses unless
staff change it, and APK-preloaded content, which an Android build can
carry as well. **Server-Free Mode**, a switch in the PIN-gated Developer
section of Settings, cuts a phone off from the content server:

- **Server-Free Mode is off by default.** A fresh install, and a phone
  updated from an earlier version on which the switch was never set, reads
  the content server whenever it is online: the manifest is refreshed,
  updates are checked and content is downloaded. The language pickers in
  onboarding and Settings show the published languages ("More languages")
  as well as any pre-loaded content ("On this phone"). A phone on which
  staff set the switch keeps the value they chose.
- **A build with a first language baked in does not need the network.** It
  starts, finishes onboarding and plays with no internet, because the baked
  content is the fallback when the content server cannot be reached. The
  child home screen then shows "No internet. Games and books still work."
- **While Server-Free Mode is on, on an installed Android build,** the app
  makes **no content requests at all**: no manifest refresh, no update
  check, no pack download. It runs from the content baked into the APK
  (plus anything already saved on the phone), and treats that content as
  current. The language pickers offer **only the pre-loaded content** ("On
  this phone"); a language that was not baked into the build cannot be
  chosen or downloaded; and a content change published after the build
  does not reach the phone. Usage reporting (R-09) is not affected by the
  switch.
- On iOS, on web and in Expo Go there is no baked content, so the switch
  has no effect there.

- **Online-first (the default; Server-Free Mode off).** On first launch, when the parent picks a
  language that is not pre-loaded, the app acquires the
  selected document's content from the active static PUBLIC bucket into the app's private
  document directory. This acquisition happens when the language is
  chosen, before the rest of onboarding (R-17), and the app consumes static, admin-curated manifest and
  pack artifacts. Subsequent launches read from disk. The staff CMS
  assembles and publishes those artifacts; a PIN-gated CMS bucket is
  available for staff QA, while PUBLIC has no dynamic API fallback. The
  generated `games-index.json` is retained only as the bundled offline
  fallback. As of v1.16 online delivery is **per-file**: the server
  extracts each uploaded ZIP once into an immutable "pack" and the
  device downloads the pack's files directly into place — verified
  against per-file checksums, resumable, and with **no on-device unzip**
  (DEVSPEC §6.5, §14.4). Upstream teams still ship ZIPs (the CMS
  contract is unchanged); only the server-to-device leg changed. There
  is no on-device ZIP handling at all.
- **APK-preloaded (Android).** A build can bake exact manifest documents
  into the APK at build time. A preload config file assigns
  Primary, Secondary, and Additional preload roles; every role selects a
  manifest by id/name/displayName and chooses PUBLIC or CMS provenance.
  **The Google Play build preloads no language**: its config,
  `defaultLanguages.config.json`, leaves every role empty, so languages come
  from a link or from the language screen. A sideloadable build names its
  own config file and leaves the Play one alone. At prebuild the baker
  downloads each role from its exact source and the result is put into the
  native assets. At runtime the app reconstructs the exact selected
  manifest offline from baked metadata and the WebView loads its content
  zero-copy from `file:///android_asset/…`. When the configured Primary
  role is present, first-launch onboarding works with no internet
  (DEVSPEC §12). A game whose baked copy is missing a pack that a live
  selection's manifest asks for is downloaded again from the content
  server, unless Server-Free Mode is on; the pre-loaded selection itself
  stays the baked snapshot (C5).

Both modes use the same manifest/app schema. Their selection identities
remain deliberately distinct, however: an APK-preloaded copy and a live
copy with the same manifest id are separate choices (delivery + source are
part of identity), and only live selections auto-refresh.

**Slot replacement.** Changing a persisted Primary or Secondary selection
is transactional: acquire replacement packs, verify playability, durably
commit the new slot snapshot, then release content owned only by the old
selection. Failure before commit leaves the old selection and files intact;
files shared with the other selected slot are preserved.

**Static publishing gate (production delivery).** In production, devices
read all runtime content (manifests, pack files, icons) as **static
artifacts from a public CDN-fronted bucket** (Cloudflare R2), not from
the live CMS API. With Server-Free Mode off the app reads published static
files from the PUBLIC bucket (or, when staff turn on the Developer "Content
Bucket" switch, from the CMS bucket); what it requests is DEVSPEC §14.4.
How content is staged and published to that bucket is the CMS's concern;
the text that described the CMS server of the source repository
`tinsleygalyean/Curious-Learning-Deploy` was removed on 2026-11-30.

## 7. Key product requirements

| ID | Requirement | Persona |
|----|-------------|---------|
| R-01 | First launch must complete onboarding (Primary manifest selected + required content available) before any game can be played. | P2, P3 |
| R-02 | After onboarding, all six surfaces must function with airplane mode on. | P1, P2 |
| R-03 | A child must be able to start a game in ≤ 3 taps from app cold-launch (Profile → own avatar → Game). The tap count is the same with one child or several: choosing the avatar is the Child entry. | P1 |
| R-04 | The **Developer section** of Settings must be unreachable without entering the numeric PIN. Parent home and the rest of Settings are **not** PIN-gated: they are reached from the "Parent" entry on the profile screen, then the gear icon. | P1, P2 |
| R-05 | Game content rendered in the WebView must not be able to navigate to or fetch from the open internet via the always-on CSP baked into each game at extract time; two additional lockdown layers (JS shim + native nav gate) are available behind the developer-only "Block Outside Traffic" diagnostic toggle, default OFF (see DEVSPEC §10). With the toggle off, only the CSP restricts content stored on the phone. Separately, and whatever the toggle says, a game loaded from the internet may navigate its main page only to a fixed list of Curious Learning hosts. | P1, P2 |
| R-06 | A build with APK-preloaded content must onboard and reach the exact manifest-defined playable content on a device with no internet, using only the content baked into the APK. Build time must support Primary, Secondary, and Additional manifest roles, each resolved from its explicitly configured PUBLIC or CMS source. | P3 |
| R-07 | Playtime must be tracked per child and totalled per device (R-22). Per-game time is shown on **Parent home**, under **Details** in the selected child's card, for that child. Settings shows no per-game time; for a removed child it shows only the total time played. | P2 |
| R-08 | Adding a new content tile must require **zero TypeScript edits** — drop the ZIPs (two for a game tile, three for a book tile), drop one icon, add one row to the language map, run one script. | P4 |
| R-11 | The onboarding language picker (when shown — see R-16) and the Settings language pickers must show a "Suggested for you" shortlist of likely-relevant languages, under the heading "More languages", with a "See all languages" control to expand to the full list. The phone's own interface language comes first (the regional English for an English phone where one exists), then the languages of the phone's region inside the country where it can be told (Indian states, Nigerian zones, South African provinces), otherwise of the country. The country is read from the phone's Region setting when the parent chose it (not a factory United States or United Kingdom), otherwise from its time zone, with no permission and no internet; the region from the phone's languages. Falls back silently to the full list when neither the country nor the phone's language gives a suggestion. The shortlist covers languages that would be downloaded, so it appears only while Server-Free Mode is off (§6). | P2, P3 |
| R-16 | A build's preload config must define manifest-first Primary, Secondary, and Additional preload roles, each with a manifest selector and PUBLIC/CMS source. The Google Play build's config, `defaultLanguages.config.json`, must leave all three empty; a build that carries its own languages must use a config file of its own, never an edit of that one. When an update removes a language from the app file, a phone that uses it must download it, keeping its children and without repeating onboarding. On a fresh install, a valid baked Primary role must skip the picker and enter the journey directly; when none resolves, onboarding must fall back to the shared manifest picker. A deep-link language must override the configured preload. A first-run link carrying up to three manifest IDs (`?manifests=`) must install them, in order, as the first, second and third language with no language screen; unknown IDs are skipped and, when none is known, the language screen with its shortlist is shown. The same link must work whether or not the app is installed: without the app it leads to the Play Store and the languages install by themselves on first open; on a phone that is already set up the parent is asked once and the missing languages are added, keeping the phone's own languages unless more than three would result. The second and third language are chosen on the same language screen as the first, never as a separate step. Primary/Secondary/Tertiary selections must persist as manifest slots (a third language can also be set in Settings), and replacing any slot must acquire and verify the replacement before committing and releasing old-only content; failure must leave the old selection intact. | P2, P4 |
| R-17 | First-run onboarding must be **at most two screens**. (1) A **language screen**, shown only when the build presets no primary language; the parent ticks **up to three languages** and taps "Continue", on the same screen Settings uses to change the languages. Before the language screen the app waits up to 2 seconds, on a loading screen, for the Play Store to report a coach link that led to the install (R-26). Languages that are not on the phone download before the next screen, with **no question** when online; with no internet, "Continue" says to connect and nothing starts. With Server-Free Mode on (off by default, §6), the language screen lists only the content baked into the build and downloads nothing. With no internet and nothing on the phone, the app shows "Please connect to the internet" and carries on by itself, within about 5 seconds, once the phone is connected. A `?manifests=` link (R-16), also one that led to the install, skips the language screen. (2) **Choose Avatar**, for the first child, finished with a "Play" button. The app asks for **no permission** during onboarding and there is **no read-aloud**. Removed: the intro video, testimonials and commitment question (v1.29), and the Daily Reminder screen, its notification-permission prompt and the read-aloud narration (v1.33). |
| R-12 | At least 60 content tiles ship with v1.0; adding more must not require an app-store release once R-08 is satisfied (this holds for a live language selection with Server-Free Mode off, which is the default; a phone playing a pre-loaded selection, or one where staff switched Server-Free Mode on, gets new tiles only with a new build or by choosing the live language in Settings, §6, C5). The v1.2 manifest currently ships **186 tiles** (62 FTM (engine, language) packs + 124 CRWP (book, language) packs across 14 languages). | P4 |
| R-13 | The container must support **multiple game engines** simultaneously (currently FTM and CRWP) and a mix of engines for the same active language must render together in a single home grid. Adding a new engine must require only a new row in `engines.json`, matching ZIPs, and matching icons — no container code changes. | P4 |
| R-09 | The three legacy GA4 events (`app_open`, `language_selected`, `started_in_offline_mode`) are **removed**. The container (the parent-facing app) flushes a device-authoritative summary document set to the telemetry Firestore (project `crparent-cms`): an **install record** (doc id = `cr_user_id`: install date, countries, onboarding funnel, parent usage, read-aloud counters, dropped-event counters, install source + referrer), a **child record** per child profile (doc id = `cr_user_id__child_id`: avatar, languages, child usage; `child_id` random per profile so future multi-child profiles need no migration), and an **app_summary record** per (child, app, **language**) covering primary AND secondary languages — all full-replace idempotent writes with metadata/attribution stamps, captured offline-first and synced to BigQuery. Daily usage history is emitted as one `daily_usage` session event per closed calendar day (bounded documents; BigQuery is the history). Data captured fully offline (e.g. World Bank pilot devices) must survive on-device and sync later when connectivity returns — **no Firestore transactions** (they fail offline). | P4 |
| R-10 | App builds and store submission use Expo Application Services (EAS) directly — local `eas build` for Android, EAS build + submit for iOS — with no dependency on the retired Replit host. Google Play is in use for Android: `eas.json` holds a Play submit profile (beta track) and `app.json` carries the Android `versionCode`. iOS is built from the same codebase: the `production` profile makes the App Store build, `npm run eas:ios:submit` sends it to App Store Connect for internal TestFlight testers, `app.json` carries the iOS `buildNumber`, and the EAS builder writes `GoogleService-Info.plist` from the `GOOGLE_SERVICE_INFO_PLIST` variable and refuses a plist for another bundle ID (`docs/ios-build.md`). Leftovers from Replit are cleanup items, not requirements, and a new repository should not carry them over. In `package.json`: the `expo:dev` script (it needs `$REPLIT_DEV_DOMAIN`). The `expo:dev:local`, `expo:dev:device`, `expo:dev:device:server` and `expo:dev:device:server:isolated` scripts are kept, next to `npm run go` and `npm run dev`, and start Metro on any operating system, and the `@replit/object-storage` dependency, which only the CMS server imports. In the app code, comments in `lib/serverFreeMode.ts` still call the content server "the Replit container backend". | P4 |
| R-14 | The container must ingest `cr_event` payloads from sub-apps per `docs/standalone-game-spec-data.md` — validated, deduplicated, persisted offline, and synced automatically. Session events are held in a capped on-device outbox (5,000, prune-oldest) and deleted only on server acknowledgement; pruned events are counted in the install record's `dropped_events` so loss is visible and attributable. | P4 |
| R-15 | The container must persist its own usage aggregates via the data pipeline across the summary records, **split into a parent share and a child share**: `parent_usage_seconds`/`parent_usage_sessions` on the install record (container total minus the child share, clamped ≥ 0), `child_usage_seconds`/`child_usage_sessions` on the child record (child-only play — time on the child home screen or in a game, sessions per child-area entry), and per-(child, app, language) `usage_seconds`/`usage_sessions` on the app_summary records. Daily history flows as `daily_usage` session events (R-09). The in-app weekly progress chart continues to render from local state and is unaffected. | P2, P4 |
| R-19 | **Withdrawn (v1.33, 2026-11-20).** The app sends **no notifications** of any kind and does not ask for the notification permission. It previously ran local pre-session reminders, lapse reminders and post-session follow-ups. In version 1.2.0 these reached 60% of installs, but about 1% were tapped, and parents whose phones received them used the app no more than parents who received none (24.4% against 25.0% returned on a second day; 5.9% against 6.3% returned after five idle days). The in-app parent notification badge (features doc P19) is a separate, unbuilt feature. |
| R-18 | Ad-campaign conversion tracking: the app must report **nine engagement milestones** (`begin_play`, `ftm_level_1_complete`, `play_10_min`, `play_sessions_3`, `play_1_hour`, `habit_4_days_week`, `play_3_hours`, `play_10_hours`, `ftm_level_25`) to Firebase Analytics (→ Google Ads) and the Facebook SDK (→ Meta campaigns). The play-time, session, and habit milestones (including `habit_4_days_week`) count **child-only play** (`habit_4_days_week` fires the first time the **phone** is in habit under R-23: at least 5 minutes of child play on 4 of 7 consecutive days, over all children on the device) — time on the child home screen or in a game, sessions per child-area entry, and distinct child-play days — so parent time in Settings or onboarding can never fire an engagement milestone. Each milestone fires **exactly once per install** (fired flags persist across restarts), events queue offline in both SDKs and deliver on reconnect, and **no persistent advertising identifier (IDFA / AAID) is ever collected or transmitted** — compatible with the "appeals to children" store declaration. There is no App Tracking Transparency prompt anywhere on iOS; every Meta event carries Meta's Limited Data Use flag with advertiser-ID collection forced off; Android blocks the `AD_ID` permission at build time; Google Ads measurement uses modeled conversions; and iOS install attribution uses SKAdNetwork conversion values (aggregated, identifier-free) mapped from the nine milestones. The whole layer is **inert** on web / Expo Go and when the Meta App ID is still the build placeholder. | P4 |
| R-20 | Identifier-free **install attribution**: on Android the app must capture the **Play Install Referrer exactly once per install** (first launch, fire-and-forget — never blocks startup; never re-fetched on later launches; the one place that waits for it is the first-run language screen on a build with no first language baked in, which is held back for at most 2 seconds, R-17) and classify the install as `google` (plain UTM parameters, Google Ads), `meta` (Facebook/Instagram — source in cleartext, campaign details AES-256-GCM-encrypted and decrypted with a build-time Meta decryption key; without the key the source is still recorded with the campaign marked unavailable, and a later build that ships the key retries decryption in place), `organic`, or `other`. Sideloads record `absent`; iOS/web/Expo Go record `unavailable` — no errors, no first-launch delay. The result (plus the `play`/`sideload`/`unknown` install source) must be reported as `install_source` + `install_referrer` fields on the install summary record (R-09) and as the `attribution` stamp on every telemetry document, and must be inspectable on-device via a read-only debug card. No advertising identifier is involved anywhere (consistent with R-18). | P4 |
| R-21 | Removed 2026-11-30. This requirement described the CMS server of the source repository `tinsleygalyean/Curious-Learning-Deploy` (delivery status in the CMS admin). | P4 |
| R-22 | **Multiple learners on one device.** A device holds **one to four child profiles**; there is always at least one. Each child has their own avatar and their own **child ID**, separate from the device ID (`cr_user_id`), which is unchanged and still identifies the install. No two children on a device may use the same avatar: an avatar in use is not offered when adding a child. The first child is created by the onboarding journey's Choose Avatar screen (R-17); further children are added from the Parent home screen through the same avatar screen. A child can be removed from Settings after an "Are you sure?" confirmation; the last remaining child cannot be removed. Removing a child keeps everything already reported for them: their record is marked as removed (with the removal time) and stops updating, their usage summary stays on the device and remains visible in Settings so a field worker can see that the child existed and how much they used the app, and their avatar becomes available again. **Per child:** play time, sessions, daily usage, per-game usage, reading progress and in-game progress — a child continues their own game, never a sibling's — the **language they play in** (one of the up to three the parent chose for the phone; it is changed only with the globe on S3; it is remembered on the phone, a new child starts in the first language, and a child whose language is removed goes to the first language) — plus the summary records of R-09/R-15. **Per device:** the install record, ad-conversion milestones (R-18, counted over all children's play), which languages are chosen and downloaded, managed by the parent only (there are no notifications, R-19). **Avatar mood** on the profile screen (excited after play today, impatient after play in the two days before, otherwise sleepy): each avatar's mood follows that child's own play, whether the phone has one child or several. A parent-targeted app opened from the Parent home screen counts for the **parent**, never for a child: its time and reports form a separate parent summary. No name, age, photo or other personal information is collected for a child. | P1, P2, P4 |
| R-23 | **Habit tracking.** A day *qualifies* when there were at least **5 minutes of child play** on it (the child home screen or a game; parent time never counts). A learner is **in habit** on a day when at least **4 of the 7 days ending that day** qualify. The app must report, for **each child** and separately for the **phone as a whole** (the same rule applied to all children's play together — is the app being made available regularly): `in_habit` (yes/no), `days_in_habit` (the current unbroken run of in-habit days, 0 when not in habit), `longest_habit_days` (the longest such run ever; never decreases) and `habit_as_of` (the date it was calculated, so a record from a phone that has not been opened since can be treated as lapsed). The values are calculated on the device from its own daily play record, so they work offline and count existing history. They are reported in the summary data only (R-09); nothing is shown in the app. | P2, P4 |
| R-24 | **Coach QR code.** A Lit Coach visiting a family must be able to take a small snapshot of use and progress off the phone **with no internet on either phone**. The **visit code**, shown in My Reading Coach on the Parent screen once the phone has a Lit Coach (R-26), therefore carries, as text, the phone's anonymous device ID plus: when the snapshot was made, the app version, install date, the phone's languages (up to three), the last day the server confirmed receiving a record, how many records are waiting or were dropped, the parent's own time and sessions, and the phone's habit status; and **for each child currently on the phone** (up to four): the first 8 characters of the child's ID, avatar, date added, lifetime play time and sessions, last day played, played / not played for each of the last 28 days, habit status, time spent in books in each language, and Feed the Monster levels completed in each language. **Send update** (R-26) sends the same data. It carries no phone numbers or other personal details; the one exception is each child's **name**, which is included only when the parent has set one and has not switched off sharing (R-25). The same IDs and stored values are used as in online reporting, so a scan can be matched to the same child's online record. One ordinary QR code must be enough for four children. The format is a published contract for the Literacy Coach app (`docs/coach-qr-format.md`). The code can be forged by anyone who knows the format, so a scan is information, not proof. Scanning, storing and uploading are the Literacy Coach app's job and out of scope here. |
| R-25 | **Child names.** A parent can give each child a name (up to 20 characters, any script). Until one is set the app shows **"Child 1", "Child 2"…**, numbered among the children currently on the phone in the order they were added, so removing a child renumbers the ones after it. On **Parent home** the selected child's name (or default) appears above the This week card with a **pencil** to edit it; saving an empty name restores the default. On the **profile screen** a name appears under an avatar **only once the parent has set it** (the default is never shown there); with one child, a set name replaces the word "Child". **Settings** lists children by name. Names are personal data about children: the app **never uploads them** in any record, and they stay on the phone. The only way a name leaves the phone is inside the visit code (R-24), which includes names by default; a **"Share children's names with my coach"** switch in Settings (shown once the phone has a Lit Coach, R-26) lets the parent leave them out. The visit code screen itself does not say whether names are included; the switch in Settings is the only place that shows the choice. The Literacy Coach app must keep scanned names on the coach's phone and not upload them (`docs/coach-qr-format.md`). |
| R-26 | **The phone knows its Reading Coach.** A phone has at most one coach. (Parents see the role as "Reading Coach" on every screen of the app. One exception remains: the camera permission text set in `app.json`, "The camera is used to scan your Lit Coach's code.", which the system shows when the scanner first asks for the camera on iOS; see R-27.) The coach arrives as a **coach link** (`docs/coach-link-format.md`): scanned inside the app from the coach's phone or a printed code, tapped in a message, or carried through an install. **Every coach link carries the coach's ID, name and phone number**, so a coach is complete the moment it is added: there is no waiting state and no confirmation step, and a link missing any of the three is not accepted. **A coach link that arrives when the phone already has a coach changes nothing**; the app says so and tells the parent to remove their coach first. **Changing coach is always remove, then add**: the parent removes the coach in Settings (after a confirmation) and adds the new one. The **Parent screen** shows **My Reading Coach** (name, number, Send update, Visit code), or a single **Add my Reading Coach** button when there is none. The **visit code** (R-24) is shown **only there, and only once a coach is set**: in person the parent scans the coach's code first, then the coach scans the family's. The visit code carries the coach ID so the Coaches App can refuse a family that belongs to another coach. **"Share children's names with my coach"** (R-25) is a Settings switch, on by default, shown only once there is a coach. **Send update** drafts a message to the coach, **in WhatsApp**, or in the phone's messaging app when WhatsApp is not installed or the number is not international: a line per child (name or "Child N", days played in the last 7, level) and a link carrying the same data as the visit code, or the code itself until the roster's link address exists. The parent taps Send; the app never sends by itself. A coach link that leads to a **first install** adds the coach with no popup. Its language is used only on a build with no first language baked in: the language screen then opens with that language marked, when it is in the list, and the parent taps it to confirm. On a build with a first language baked in, the baked language is used and the link's language is not applied. The phone uploads the **coach ID** and when it changed, including the previous coach's ID after a removal so the roster can tell that coach; it **never uploads the coach's name or number**. **Not in place:** the link's web page and app-link file on the public content host (ready in `docs/coach-link-site/`, not uploaded) and the roster's update-link address. **Reversed on 2026-11-23:** the ID-only printed code (a printed code now shows the coach's name and number), the pending and confirmed states, the roster lookup, switching coach by link, and the coach's WhatsApp-or-text preference. |
| R-27 | **Plain interface wording.** Every word a parent or child reads (outside the Developer section) is held in one English table, which is the basis for translation into every language the content is offered in. The English says what to do rather than what happened, uses a parent's words ("games and books", "picture", "on this phone", "First language", "Second language" and "Third language", "Reading Coach"), uses one word for one thing, avoids abbreviations and idioms, and never names a language inside a sentence. One sentence covers every internet problem: "Connect to the internet and try again." The agreed list, line by line, is the Interface Text Audit of 23 Nov 2026. The other language tables are **not yet retranslated**. **The interface language is fixed when the app is built**, not chosen from the phone's settings or the content language: a main build is always in English, and only a study build made for one language uses that language's table. **Text a parent can still meet that is not in the table** (English only, to be moved or reworded): the camera permission text in `app.json` ("…scan your Lit Coach's code", shown by the system on iOS); the raw error message shown under the onboarding language screen's heading when a language download fails; and the "Usage reporting disabled" alert, which appears only in Expo Go. Three more pieces of untranslated English appear only after a Developer switch has been turned on, so they count as Developer text: the "Alternative manifests" heading and "Alternative manifest changed" alert, and the "Missing or broken assets" alert (Block Outside Traffic). |

## 8. KPIs

- **K1 Onboarding completion rate** — % of new installs that reach the
  Child home screen with at least one game installed. Target ≥ 90%.
- **K2 D1 retention** — % of installs that open the app again the next
  calendar day. Derived in BigQuery from the `daily_usage` events in
  `analytics.events` (R-09): an install with events for two consecutive
  calendar days was retained.
- **K3 Average daily play minutes per active install** — Derived from the
  `daily_usage` events (R-09/R-15) in BigQuery. Target ≥ 8 minutes /
  install / day.
- **K4 Successful offline (APK-preloaded) onboardings** — Measured in
  BigQuery from the `analytics.device_summary` rows synced by installs that
  completed onboarding from APK-preloaded content (vs. network download).
  No hard target; measured to validate distribution.
- **K5 Outbound-traffic violations** — Count of `NAV_BLOCKED_OFFLINE` log
  lines per install per session. Target = 0. Any non-zero count is a P0 bug
  in the upstream game pack. The line is written only to the on-device app
  log, and only while Block Outside Traffic is on (R-05), so this is a
  check a tester runs on a phone, not a figure collected from installs.

## 9. Constraints

- **C1** No **end-user** backend account system. The app itself never
  signs a child or parent into a server. **What the mobile app does:** it
  reads **static files from the PUBLIC bucket**
  (`static/manifest.json`, `static/manifests/…`, `static/packs/…`),
  anonymously, and has no fallback to the CMS for PUBLIC content. Only when
  staff turn on the Developer "Content Bucket" switch does it read the CMS
  bucket, and only then may it fall back to the CMS's read-only
  `/api/manifest` and `/api/manifests` routes. (The older `/api/content/pack/…` path is tried for a missing pack only
  when no bucket address is configured and the app reads straight from the
  CMS server; it is never requested from a bucket.) With Server-Free Mode
  on (a Developer switch, off by default, §6) it requests no content at
  all. The app
  stores no per-user state on the content server. The content server is a
  staff-only CMS outside this repository, and installed apps never depend on
  the CMS host at runtime. The rest of this constraint described the CMS
  server of the source repository `tinsleygalyean/Curious-Learning-Deploy`
  and was removed on 2026-11-30.
- **C2** No cloud storage of child PII. No photos or biometric data are
  captured or stored (the former face-recognition feature was removed in
  2026-07; an on-device one-time cleanup deletes any legacy face data).
- **C3** The Android package and the iOS bundle identifier are
  `org.curiouslearning.parent` from 2.0 on, also for the sideloadable Android
  builds, and are permanent from here on. On Android 2.0 ships on a new Play
  listing; 1.2.0 (`org.curiouslearningparent.app`) is delisted and has no upgrade
  path to 2.0. No iOS version was released under the earlier identifier.
- **C4** Expo SDK 58 is the supported floor (React Native 0.88, New Architecture only, Node 22.23.5 for builds); the app uses `react-native-webview`,
  `expo-file-system/legacy`, and two local Expo modules:
  `modules/installed-app` (`InstalledApp`, Android only, Kotlin: installer
  package, Play install referrer, Meta referrer decryption) and
  `modules/skan` (`Skan`, iOS only, Swift: SKAdNetwork conversion values,
  R-18). `expo-camera` is used again, only for the Reading Coach code
  scanner (R-26), with the microphone permission switched off.
- **C5** APK-preloaded content is provenance-bound: it is current only
  when every pack id wanted by the exact manifest/source was baked. An
  APK-preloaded and a live selection with the same manifest id are distinct
  identities (manifest id + type + source + delivery); only live selections
  from the active bucket auto-refresh. Preloaded selections remain immutable
  APK snapshots unless the user explicitly chooses a live copy.

## 10. Milestones

- **M1 — Core container.** Online-first download, child home, WebView,
  settings, parent PIN, face profiles (face recognition since removed —
  see 2026-07-14 change-log entry). **Status: shipped.**
- **M2 — Share & sideload.** Bundle packing, MediaStore-aware import,
  sideload-aware onboarding step. **Status: shipped, fa26e7d; removed
  2026-07-27 in favor of APK-preloaded content (see M10).**
- **M10 — APK-preloaded content.** Build-time baker + prebuild plugin +
  runtime resolver so a build ships configured manifest roles' content inside
  the APK and onboards fully offline. **Status: shipped.**
- **M3 — Parent dashboard polish.** Weekly goal card, per-game FTM
  progress card, resources grid. **Status: shipped.**
- **M4 — iOS App Store release.** Expo Launch submission. **Status: in progress** — the repository is set up for EAS iOS builds and TestFlight (issue 43, `docs/ios-build.md`); the first iOS build, the Apple account, the Firebase iOS file and the App Store listing are still open.
- **M5 — Multi-language scale-up.** Add ≥ 20 languages without code changes.
  Validated by the manifest pipeline (R-08). **Status: shipped — 62 FTM
  (engine, language) packs in v1.1.**
- **M6 — Locale-aware onboarding.** "Suggested for you" shortlist in every
  language picker, computed from device locale + region. **Status: shipped.**
- **M7 — Second engine (Curious Reader Web Player / CRWP).** Add a
  book-style engine alongside FTM, validate the 3-tier ZIP pipeline and
  mixed-engine home grid, and ship an initial library of decodable
  books. **Status: shipped in v1.2 — 124 (book, language) tiles across
  14 languages (Ukrainian 16, Hindi 15, Nepali 15, English 12, French
  10, Marathi 9, Swahili 9, Hausa 8, Bangla 6, Amharic / Oromo / Somali
  / Pashto / Wolof 5 each).**
- **M8 — Onboarding journey.** Post-language 5-screen motivational
  journey (Promise, Social Proof, Commitment, Daily Reminder, Choose
  Avatar) with per-word read-aloud narration, a short self-hosted intro
  video on the Promise screen, an interactive commitment choice, a
  notification-permission prompt, child avatar selection, and a deferred
  content setup (download + unzip) that runs on the final "Finish setup"
  screen. **Status: shipped.** **Superseded:** the journey is now one screen, Choose Avatar. The intro video, social proof and commitment screens were removed in v1.29, and the Daily Reminder screen, the notification-permission prompt and the read-aloud narration in v1.33 (R-17).
- **M9 — Parent-engagement notifications.** **Withdrawn in v1.33** (R-19): the app sends no notifications. As shipped: Local adaptive pre-session
  reminders (Category A) + post-session follow-ups (Category B) with a
  59-message library, quiet hours, lapse handling, tap-to-in-app-card
  with read-aloud, and pipeline analytics (R-19). **Status: shipped.**

## 11. Risks

- **R-A** APK-preloaded content going stale versus the CMS. Mitigation:
  manifest/source-aware pack-id currency checks and explicit delivery
  identity. The preloaded snapshot never silently follows live changes;
  operators/users choose a live manifest selection when an update is wanted.
- **R-C** Upstream game pack contains an absolute URL that bypasses
  NetGuard. Mitigation: the CSP meta tag, which is always on for content
  stored on the phone. The JS shim and the native nav gate, and the
  `NAV_BLOCKED_OFFLINE` log line the gate writes, work only while Block
  Outside Traffic is on, and it is off by default (R-05); so on a family's
  phone the CSP is the only one of the three in force.

## 12. Traceability

The PRD does not reference DEVSPEC, UISPEC, or TESTSPEC by ID. Those three
documents reference PRD requirements (R-01…R-27) and goals (G1…G6) for
upward traceability.

## 13. Change log

- 2026-09-06 — Claude Code — Bump to v1.24: the Promise-screen intro video is now a self-hosted MP4 on the PUBLIC CDN played natively (S1, R-17, M8) instead of a YouTube embed, whose cookieless-embed sign-in wall blocked playback on ordinary networks.
- 2026-09-06 — Claude Code — Bump to v1.23: CMS hosting moved from Replit to Google Cloud (C1 names Cloud Run / Cloud SQL / Cloud Storage at cms.curiouslearning.net, PUBLIC bucket unchanged on Cloudflare R2, apps independent of the CMS host); R-10 rewritten around EAS builds with no Replit dependency.
- 2026-08-25 — Agent — Bump to v1.22: added R-21 and the global CMS delivery-status contract: database source of truth, targeted versus fresh-full reconciliation, ordering/coalescing and completion guarantees, globally visible progress/error identity, retry and role-preserving actions.
- 2026-08-18 — Agent — Bump to v1.20: documented the static publishing gate in §6 — production devices read content as static artifacts from a public CDN-fronted bucket (Cloudflare R2), every CMS change regenerates a staging CMS bucket automatically, and a staff-only admin **Publish** action is the explicit "go live" moment (promotion alone never changes installed apps), with rebuild/publish running as background jobs so the admin controls work at any library size; §9 C1 adds the Publish tab to the admin-UI tab list.
- 2026-08-10 — Agent — Bump to v1.19: clarified onboarding defers all content work — the language picker "Continue" only records the choice and the download plus verify & finalize (per-file verification, HTML patch, completion marker; no on-device unzip) run at the "Finish setup" screen with a "Try again" retry (S1, R-17, §6 online-first); documented the intro-video poster/tap-to-play fail-soft, interactive Commitment picker, and single-tap read-aloud (buttons stay responsive) in S1/R-17; and added the staff-only CMS Manifests and Languages tabs to §9 C1, noting the Languages list is the human-curated source of truth for what content can be uploaded (immutable Lang Code, prod/dev game counts, delete only at zero content, web/MCP uploads reject unknown codes).
- 2026-07-28 — Replit Agent — Bump to v1.18: added R-20 (Google & Facebook ad install attribution — one-time Play Install Referrer capture with google/meta/organic/other classification, Meta AES-256-GCM campaign decryption via a build-time key with late-key retry, sideload/iOS graceful `absent`/`unavailable` statuses, `install_source` + `install_referrer` on the `user_profiles` record, read-only debug card); traceability range widened to R-01…R-20.
- 2026-07-25 — Replit Agent — Bump to v1.16: per-file content delivery. §6 online-first bullet rewritten — the server extracts each uploaded ZIP once into an immutable per-file "pack" and the device downloads pack files directly into place (checksum-verified, resumable, no on-device unzip); the upstream ZIP contract and the sideload/share ZIP path are unchanged.
- 2026-07-24 — Replit Agent — Bump to v1.15: parent/child usage split + child-only milestones. R-09 rewritten — the `user_profiles` cumulative usage is split into parent shares (container total minus child, clamped ≥ 0) and child-only play time/sessions; R-15 fields updated to `parent_usage_seconds`/`parent_usage_sessions` + `child_usage_seconds`/`child_usage_sessions` (replacing `total_usage_seconds`/`total_usage_sessions`); R-18 gains the requirement that play-time/session/habit milestones (incl. `habit_4_days_week`) count child-only play so parent time can never fire an engagement milestone.
- 2026-05-18 — Replit Agent — Bump bundle format to v2 (adds sender's primary/secondary language to the manifest; v1 still accepted with derived-ordering fallback) in C5.
- 2026-05-21 — Replit Agent — S1 description updated to reflect (a) sideload onboarding step is now an explicit import-or-skip prompt (auto-scan removed) and (b) locale-aware "Suggested for you" shortlist in every language picker; added R-11 (locale shortlist) and R-12 (≥60 packs); M5 marked shipped with 62 packs in v1.1; added M6 for the locale-aware onboarding shortlist.
- 2026-05-25 — Replit Agent — Bump to v1.2: §1 summary rewritten as multi-engine (FTM + CRWP); §6 content delivery model documents the 2-tier (game) and 3-tier (book) ZIP layouts plus the unified `games-index.json` shape; R-08 reworded to cover both layouts; R-12 updated to 186 tiles (62 FTM + 124 CRWP across 14 languages); new R-13 (multi-engine support); new M7 milestone for the CRWP rollout.
- 2026-06-30 — Replit Agent — Bump to v1.4: server content delivery is now a stateful staff-only CMS. §6 online-first mode rewritten — the manifest is assembled on demand by a server-side content CMS (database + object-storage ZIP/icon downloads) instead of a static `games-index.json`, with production/development channels and a Developer "Show Development Content" toggle; "converge on the same generated `games-index.json` manifest" softened to "same manifest schema"; §9 C1 reframed from "no stateful backend" to "no end-user backend account system" (the CMS has a DB, object storage, and Google-login admin UI for operators while the app consumes read-only routes anonymously).
- 2026-07-04 — Replit Agent — Bump to v1.5: onboarding gains a build-time default primary language (`defaultLanguages.config.json`) — S1 surface description rewritten (default set → picker skipped + auto-download; not set → single primary picker; no secondary ever prompted for during onboarding); added R-16 (default-language onboarding requirement); R-11 scoped to "when the picker is shown"; traceability range widened to R-01…R-16.
- 2026-07-04 — Replit Agent — Bump to v1.6: onboarding reworked so content now downloads in the background behind a new 5-screen motivational journey (Promise, Social Proof, Commitment, Daily Reminder, Choose Avatar) — S1 surface description extended; added R-17 (onboarding journey: read-aloud narration, background download, notification-permission prompt, avatar selection replacing the child icon); added M8 milestone; traceability range widened to R-01…R-17.
- 2026-06-14 — Replit Agent — Bump to v1.3: GA4 removed across the product. §2/G5 reframed to offline-first on-device Firestore → online Firestore → BigQuery; R-09 rewritten (legacy GA4 events removed, replaced by the `cr-parent-container` usage-aggregate flush, offline-survives-and-syncs); added R-14 (`cr_event` ingestion from sub-apps) and R-15 (container usage aggregates via the pipeline); KPIs K2/K3/K4 re-sourced from BigQuery usage aggregates instead of GA4 events; R-C counter reworded from "analytics counter" to "log counter".
- 2026-07-06 — Replit Agent — Bump to v1.7: container usage reporting consolidated into ONE per-install `user_profiles` record. R-09 rewritten (single full-replace `user_profiles` doc keyed by `cr_user_id` carrying identity + onboarding + cumulative usage incl. sessions and full-history daily map, replacing the `cr-parent-container` `summary_data` aggregate); R-15 updated to `total_usage_sessions`/`app_usage_totals`/full-history `usage_by_date`; KPIs K2/K3/K4 re-sourced from the `user_profiles` `usage_by_date` history instead of the rolling `usage_by_day` `summary_data` aggregate.
- 2026-07-10 — Replit Agent — Bump to v1.8: onboarding aligned to the master flowchart. S1 rewritten — sideload prompt is a direct yes/no "Load language pack file?" question, the confirm screen is removed (picker "Continue" starts the background download directly), sideload imports and "Import from another device" both run behind the journey, the journey always ends on a "Finish setup" progress screen that gates the onboarded flag on content being on disk, and a "You need to be online to continue" pause (nothing persisted, restarts on relaunch) covers the offline first launch; R-17 rewritten to require the Finish setup gate; §6 sideloaded mode notes the import runs behind the journey.
- 2026-07-13 — Replit Agent — Bump to v1.9: onboarding content setup on the online path is now fully deferred to "Finish setup" (nothing downloads or extracts during the journey; download + unzip both run on the final screen), with the sideload/import path still unzipping in the background behind the journey — S1, §6 (sideloaded mode), and R-17 rewritten accordingly; the journey now also carries a 1-minute intro video on the Promise screen and an interactive Commitment choice, reflected in S1, R-17, and M8.
- 2026-07-14 — Replit Agent — Bump to v1.10: face recognition removed entirely (G4 reworded to per-device tracking, S2 Child entry goes straight to home, S6 drops profile management, R-07 reworded per-device, C-2 reworded to "no photos or biometric data" + legacy-data cleanup, C-4 drops `expo-camera`, M1 annotated, risk R-D deleted); R-05 reworded — the CSP layer is always-on but the JS-shim + native-gate lockdown layers now sit behind the developer-only "Block Outside Traffic" diagnostic toggle, default OFF.

- 2026-07-21 — Replit Agent — Bump to v1.12: R-18 rewritten — ad attribution now runs with NO advertising identifiers (no ATT prompt on iOS, Meta Limited Data Use with advertiser-ID collection forced off, Android AD_ID permission blocked, Google Ads modeled conversions, SKAdNetwork conversion values for iOS install attribution). Rationale: full ad-attribution SDKs remain compatible with the "appeals to children" declaration as long as no persistent advertising identifier is ever collected or transmitted.
- 2026-07-14 — Replit Agent — Bump to v1.11: added R-18 (ad-campaign conversion tracking — nine milestone events fired exactly once per install to Firebase Analytics for Google Ads and the Facebook SDK for Meta, offline-queued, iOS ATT prompt before FB advertiser tracking, inert on web/Expo Go and with a placeholder Meta App ID); traceability range widened to R-01…R-18.
- 2026-07-23 — Replit Agent — Bump to v1.14: C3 rewritten — bundle identifier renamed from the previous `com.`-prefixed identifier to `org.curiouslearningparent.app` (done before any store release or ad campaign existed; the new ID is permanent from here on).
- 2026-07-23 — Replit Agent — Bump to v1.13: added R-19 (parent-engagement push notifications — local/offline Category A adaptive pre-session reminders with lapse sequence, Category B post-session follow-ups with milestone/streak/general priority and B-EXT pairing, quiet hours, tap-to-in-app-card with read-aloud, pipeline analytics) and M9 milestone (shipped); traceability range widened to R-01…R-19.
- 2026-07-27 — Replit Agent — Bump to v1.17: phone-to-phone share/sideload removed, replaced by APK-preloaded content. §1/§2/G1–G3/NG5 reframed around baking the default language into the Android APK; S1 rewritten (no sideload prompt, no bundle import; Android mid-flight resume; fully-offline onboarding when the default language is preloaded); S6 drops the share entry; §6 "Sideloaded / shared" mode replaced by "APK-preloaded (Android)"; R-06 and K4 re-targeted to offline preloaded onboarding; R-16/R-17 drop bundle-import wording (R-17 adds the Android resume requirement); C5 rewritten as the pack-id currency rule and C6 (500 MB share ceiling) removed; M2 marked removed, new M10 (APK-preloaded content, shipped); risks R-A/R-B replaced by the staleness risk.
- 2026-08-24 — Agent — Bump to v1.21: made manifest documents the offline selection unit, replaced default-language/preloadedLanguages wording with per-source Primary/Secondary/Additional preload roles, and specified persisted manifest slots, atomic replacement, and distinct preloaded-versus-live refresh identity.
- 2026-09-24 — Claude Code — Bump to v1.25: telemetry v2 — R-09 rewritten (the `user_profiles` document is replaced by a device-authoritative `summary_data` record set: install / per-child / per-(child, app, language) app_summary records in project `crparent-cms`, full-replace offline-safe writes, `child_id` random per profile for future multi-child support, read-aloud + dropped-event counters, daily history as `daily_usage` events); R-14 gains the capped session outbox (5,000, prune-oldest, delete-on-server-ack, visible `dropped_events`); R-15 re-mapped onto the new records; R-20 referrer now also stamps `attribution` on every document; K2/K3/K4 re-sourced from `analytics.events` `daily_usage` rows and `analytics.device_summary`.
- 2026-11-16 — Claude Code — Bump to v1.26: new R-22 multiple learners on one device (one to four child profiles, own avatar and child ID each, unique avatars, add from Parent home, remove from Settings with confirmation and a removed mark on the record, per-child usage/progress/summary data, per-device install record, notifications and milestones); G4, S2, S5, S6 and R-03 updated to match.
- 2026-11-16 — Claude Code — R-22: a parent-targeted app opened from Parent home counts for the parent (separate parent summary), never for a child.
- 2026-11-16 — Claude Code — Bump to v1.27: new R-23 habit tracking (5 minutes of child play on 4 of the last 7 days; in_habit, days_in_habit, longest_habit_days, habit_as_of per child and per phone, reported in summary data only); R-18 `habit_4_days_week` now fires on the per-phone habit rule.
- 2026-11-19 — Claude Code — Bump to v1.28: new R-24 coach QR code (the Settings QR code carries the device ID plus an offline snapshot of use and per-child progress for a Lit Coach to scan; format in `docs/coach-qr-format.md`).
- 2026-11-19 — Claude Code — Bump to v1.29: R-17 rewritten — onboarding is at most three screens (a language screen only when none is preset and for the primary language only, shared with Settings; Daily Reminder; Choose Avatar); the Promise intro video, Social Proof, Commitment and Finish setup screens are removed; S1, the online-first delivery note and M8 updated to match.
- 2026-11-19 — Claude Code — Bump to v1.30: new R-25 child names (default "Child N", edited from Parent home, shown on the profile screen only once set, never uploaded, shared with a Lit Coach only through the QR code and only while the parent leaves sharing on); R-24 no longer says the code carries no names.
- 2026-11-20 — Claude Code — Bump to v1.31: new R-26 the phone knows its Lit Coach (coach link scanned in the app or tapped; pending, set and confirmed states; switch only with the parent's agreement; remove in Settings; My Lit Coach on the Parent screen; the visit code moves there and needs a coach; coach ID in the visit code and in the upload; names switch moves to Settings).
- 2026-11-20 — Claude Code — Bump to v1.32: R-26 gains Send update (drafted WhatsApp or text message with a line per child and the visit data), the coach and language taken from a first install, and the https coach link registered in the app; the web page and app-link file are written but not uploaded.
- 2026-11-20 — Claude Code — Bump to v1.33: R-19 parent-engagement notifications withdrawn (little effect on use in 1.2.0); R-17 onboarding is at most two screens (language when not preset, then Choose Avatar), with no permission prompt and no read-aloud; M9 marked withdrawn.
- 2026-11-23 — Claude Code — Bump to v1.34: new R-27 plain interface wording (one English table as the basis for translation); R-26 rewritten: the role is "Reading Coach" to parents, every coach link carries ID, name and number, no pending or confirmed state, a second coach link changes nothing, changing coach is remove then add, Send update tries WhatsApp first.
- 2026-11-29 — Claude Code — Bump to v1.35: checked against the app code and corrected: Server-Free Mode (on by default on Android) described in §6, S1, S6, R-11, R-12 and R-17; onboarding is the language screen then Choose Avatar (S1, M8); only the Developer section is PIN-gated (P2, R-04); per-game time is on Parent home (R-07); outside-traffic layers stated as built (NG1, R-05, K5, R-C); avatar mood with one child follows the phone's play (R-22); visit code screen does not state whether names are included (R-25); interface language fixed at build time and text still outside the string table listed (R-26, R-27); static-first content and both native modules (C1, C4); Replit leftovers listed as cleanup (R-10); CMS-only passages marked "(CMS server)".
- 2026-11-29 — Claude Code — Bump to v1.36: avatar mood follows the child's own play with one child as well as several (R-22); the older pack path is tried only when the app reads straight from the CMS server (C1).
- 2026-11-29 — Claude Code — Bump to v1.37: Server-Free Mode is off by default (§6, S1, S6, R-12, R-17, C1); a first language baked into the app rules on first run and a coach link's language applies only when none is baked, after a short wait for the Play Store (S1, R-17, R-20, R-26).
- 2026-11-30 — Claude Code — Bump to v1.38: removed the text that described the CMS server of the source repository `tinsleygalyean/Curious-Learning-Deploy` (the §6 publishing and delivery-status paragraphs, the second half of C1, and R-21, whose row remains as a removal note), keeping the app sentences; no app behaviour changed.
- 2026-12-02 — Claude Code — v1.38: shortened the Status line to the current version and its latest note, as `CLAUDE.md` now requires; the earlier notes are in this change log; nothing else changed.
- 2026-12-07 — Claude Code — Bump to v1.39: R-24 now says the visit code carries the time spent in books in each language in place of the total book sessions (issue 39).
- 2026-12-08 — Claude Code — Bump to v1.40: R-10 no longer names `expo:dev:local` as the working local script; the `expo:dev:*` scripts were removed and `npm run go` and `npm run dev` replace them.
- 2026-12-10 — Claude Code — Bump to v1.41: C4 raises the supported floor from Expo SDK 54 to Expo SDK 58 (React Native 0.88, Node 22.23.5) (issue 44).
- 2026-12-15 — Claude Code — Bump to v1.42: R-10 describes the iOS build (App Store build from the `production` profile, TestFlight through `eas:ios:submit`, iOS `buildNumber`, `GoogleService-Info.plist` written on the EAS builder and checked against the bundle ID) and no longer names a lockfile rewrite in `eas-build-pre-install`, which the script does not do; M4 moves from planned to in progress (issue 43).
- 2026-12-21 — Ashwin Nair — Bump to v1.43: R-11 ranks the shortlist by the phone's language, then its region or country (country from the time zone); R-16 adds the `?manifests=` first-run link for up to three languages and a third language slot; R-17 adds the offline pause that carries on by itself; R-27 adds "Third language" (issues 52–57).
- 2026-12-21 — Ashwin Nair — Bump to v1.44: R-17 and S1 let the parent tick up to three languages on the language screen and download them with no question when online; R-16 drops the separate-step wording for the second language; S3 and S5 lose the language switch and S6 gains one Languages row and "Your child plays in", so only the parent switches language.
- 2026-12-21 — Ashwin Nair — Bump to v1.45: R-11 reads the country from a Region the parent chose on the phone before the time zone, so English (South Africa) suggests South African languages wherever the phone's clock is set.
- 2026-12-23 — Ashwin Nair — Bump to v1.46: R-22 gives each child their own playing language among the up to three on the phone; S3 brings back the globe button for the child and S6 lets the parent change it for each child, while only the parent chooses which languages are downloaded; R-10 keeps the four `expo:dev:*` local scripts, restored after their removal on 2026-12-08.
- 2026-12-24 — Ashwin Nair — Bump to v1.47: R-24 says the visit code carries up to three languages, with each child's book time and Feed the Monster levels in each, and that Send update sends the same data (issue 87).
- 2026-12-28 — Ashwin Nair — Bump to v1.48: S6 loses "Your child plays in" and R-22 says a child's language is changed only with the globe on S3 (issue 99).
- 2026-12-28 — Ashwin Nair — Bump to v1.49: §6, S1 and R-16 say the Google Play build has no language baked in and that a sideloadable build brings its own preload config (issue 60).
- 2026-12-29 — Ashwin Nair — Bump to v1.50: C3 gives 2.0 the identifier `org.curiouslearning.parent` on Android and iOS, on a new Play listing with no upgrade path from 1.2.0 (issue 58).
- 2026-12-31 — Ashwin Nair — Bump to v1.51: R-16, R-17 and S1 say a `?manifests=` link also installs its one to three languages after a Play Store install, and adds the missing ones, after one question, on a phone that is already set up (issue 89).
