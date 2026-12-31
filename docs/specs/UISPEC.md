# UISPEC — Curious Reader

**Status:** v1.53 (S0.8: a language link on a set-up phone) · **Last updated:** 2026-12-31
**Trace targets:** PRD v1.51 (S1–S6, R-22, R-24, R-25, R-26, R-27) · DEVSPEC v2.88 (§3–§15B)

This document defines every user-facing surface — every screen, every
state, every status-dependent visibility rule, and every acceptance
criterion in Gherkin. Behaviour referenced here is **defined in the
DEVSPEC**; this document does not duplicate behaviour.

Interface text is quoted exactly as in `lib/i18n/strings/en.json`; where a
quotation here and that file differ, the file is right (S8.8).

Visual language baseline — the **Curious Learning design system**
(https://claude.ai/artifact/QPz3s3F3vfjqhyanzdvBCz), applied through
`constants/colors.ts` and `constants/theme.ts`. Rules, the token table and
the known deviations are in S8.7.

- Colours: CL Pink `#AA0050` (primary actions, links, the one thing that
  matters most), CL Yellow `#F4BF3B` (highlights, badges), CL Teal `#2AA8A0`
  (accent fills, charts), black text, white surfaces. Screens sit on the warm
  off-white `#F6F3F1` with white cards outlined in `#D9D4D3`.
- Type: headings in the heading face, body in the body face. The brand faces
  (Century Gothic Bold, Trebuchet MS) are licensed and absent from Android,
  so the app bundles open-licensed stand-ins: **Montserrat Bold** for
  headings and **Fira Sans** 400/500/600/700 for body.
- Corners: 8 px for buttons, inputs and cards; 16 px for large cards and
  image frames; 4 px for tags; circles and pills stay round. (Known
  deviations: S8.7.)
- Touch targets ≥ 48 × 48 dp. (Known deviations: S8.6.)
- Iconography: `@expo/vector-icons` (Ionicons). (Known deviation: S8.7.)

---

## S0. Root layout (`app/_layout.tsx`)

No screen of its own. Wraps every route in a headerless stack and mounts the
pieces below.

| State | Visible |
|-------|---------|
| Splash | The bundled splash image (`./assets/images/splash-icon.png`) on white, held until the fonts have loaded or failed to load. Until then the root renders `null`. |
| Fonts ready, app state still loading (`isLoading`) | The profile screen renders nothing (S2); the onboarding route shows a spinner with "Loading…" (S1). |
| Loading complete, not onboarded | Any route other than `/onboarding` is replaced with `/onboarding`. |
| Loading complete, onboarded | Renders the requested route. If the route is `/onboarding`, it is replaced with `/`. |
| Caught render error | The error fallback (S0.5), full-screen. |

Stack transitions: `index` and `home` have the back gesture disabled;
`onboarding` and `home` fade in; `webview`, `parent-home` and `settings`
slide in from the right with the back gesture enabled.

### S0.1 Deep links

- A link `curiouslearningparent://<route>` whose first segment is `home`,
  `settings`, `parent-home` or `onboarding` navigates to that route. Any
  other target is ignored.
- `app/+native-intent.tsx` rewrites every system-delivered path to `/`, so
  the router itself never opens a route from a link; only the rule above
  does.
- A link `?lang=<language>` on the URL that opened the app preselects the
  onboarding language (S1).
- A coach link is handled in S0.3, a language link (`?manifests=`) in S1
  before onboarding is complete and in S0.8 after it.
- An `https://crparentcontent.curiouslearning.net/coach…` link opens this app
  with no browser and no question once the host files are uploaded (DEVSPEC
  §7D.6). Until then, or without the app, it opens the landing page: "Open
  Curious Reader" opens this app or its Play Store listing. For a link with
  a coach the page says the Reading Coach has invited the parent; for a link
  with languages only, that the languages will download in the app.
- With 1.2.0 also on the phone, Android asks which app opens a
  `curiouslearningparent://` link.

### S0.2 Return from background (screen-lock reset)

When the app returns to the foreground after being in the background or
inactive, it goes back to `/` (profile selection), so a profile is chosen
again. Every other screen is closed: an open game stops, with its sound, and
Back does not return to it. It does **not** reset:

- while the `/onboarding` route is shown;
- within 3 seconds of a deep link (S0.1);
- while the coach scanner's camera-permission prompt is open (S5.3).

### S0.3 Coach link

A coach link that opens or reaches the app (the https link, or the custom
scheme `curiouslearningparent://coach?...`) is held until the stored coach has been
read from the phone, then handled exactly like a scanned code: the popups in
S5.3. A link can therefore never replace an existing coach.

A link acts once, when it is tapped. Coming back to the app later, from
Recents or the home screen, shows no coach popup and adds no coach, also when
the phone closed the app in the meantime.

```gherkin
Scenario: A removed coach does not come back
  Given a coach link opened the app and added Amina
  And the parent has removed Amina in Settings
  And the phone has closed the app in the background
  When the parent opens the app again from Recents
  Then no popup is shown
  And the phone has no coach

Scenario: The link tapped last is the one that counts
  Given a coach link opened the app and added Amina
  And the parent has removed Amina in Settings
  And the phone has closed the app in the background
  When the parent taps Bola's link
  Then "Reading Coach added" names Bola
```

### S0.4 Download screen (`components/OfflineSetup.tsx`)

A full-screen modal on the screen ground, shown while games and books are
being downloaded and when a download fails. It is mounted at the root for
language changes made in Settings (S6.1) and by the onboarding language
screen with its own title (S1.1). The root instance is suppressed on the
`/onboarding` route.

| State | Content |
|-------|---------|
| Progress | `cloud-download-outline` icon; title "Downloading games and books"; "This happens once. After that they work with no internet."; while languages are being installed, the bold line **"Language <x> of <n>: <name>"** (for example "Language 2 of 3: Zulu"; test ID `offline-setup-language-step`); a progress bar with the percentage; "Games and books: <x> of <n>" (which game or book of the current language); a one-line label for the current step (a file name, "Getting ready…" or "Almost done…"); "Keep the app open."; and, when the download can be cancelled, a **"Stop"** button. Stop cancels and keeps the previous language. |
| Error | `warning-outline` icon in the error colour; title "The download did not finish"; "Connect to the internet."; the error message as selectable text in a scrollable box; **"Try again"** when a retry is possible; and a dismiss button reading "OK" (Settings) or "Skip for now" (default). |

### S0.5 Error fallback (`components/ErrorFallback.tsx`)

Full-screen, centred: title "Something went wrong", the line "Tap Try
again.", and a filled **"Try again"** button that calls `reloadAppAsync`
(if the reload fails, the error is cleared and the app re-renders). It
follows the phone's light or dark setting. In development builds only, a
round button at top right opens an "Error Details" sheet with the message
and stack trace as selectable text. The caught error is reported to
Crashlytics as non-fatal.

### S0.6 Not-found screen (`app/+not-found.tsx`)

Any unknown route: centred text "Page not found" and a link "Go home" to
`/`.

### S0.7 Reporting-disabled notice

When the app starts in Expo Go on a phone (no native Firebase module), one
alert is shown once per launch: title "Usage reporting disabled", body
"Running in Expo Go — usage data reporting is disabled. Use a dev-client /
production build to capture and sync data." It never appears in an EAS or
dev-client build. On web, when the build flag
`EXPO_PUBLIC_FIRESTORE_SYNC=off` is set, or when the telemetry config holds
placeholders, there is no alert — only an App Log line.

```gherkin
Scenario: Waking the phone returns to profile selection
  Given the user is on Parent home
  When the phone is locked and woken
  Then the profile selection screen is shown

Scenario: Returning to the app closes the game
  Given a child is playing a game
  When the user leaves the app and returns
  Then the profile selection screen is shown
  And the game is closed and makes no sound

Scenario: A deep link opens a known screen
  When the app is opened with "curiouslearningparent://settings"
  Then the Settings screen is shown
  And the foreground reset does not send the user to profile selection

Scenario: A crash shows the error fallback
  Given a screen throws while rendering
  Then "Something went wrong" and a "Try again" button are shown
  When the user taps "Try again"
  Then the app reloads
```

### S0.8 Language link on a phone that is already set up (`hooks/useLanguageLink.ts`)

A `?manifests=` link (DEVSPEC §5.4) opened after onboarding. All popups are
system alerts. With a coach in the same link, the coach popup (S5.3) comes
first.

| Case | Popup |
|------|-------|
| Languages are missing and there is room | "Add these languages?"; their names; "This needs the internet."; "Cancel" / "Download" |
| Languages are missing and more than three would result | The same, with "To make room, this will be removed: <names>." as the last line and "Download" as a destructive button |
| All are on the phone | "Already on this phone" (nothing when the link also carried a coach) |
| No internet, or Server-Free Mode is on | "No internet" / "Connect to the internet and try again." |
| The server lists none of the missing languages | "Some languages were not added" / "They are not available right now." |
| A download failed | "Some languages were not added" / "Open the link to try again." |

"Download" shows the download screen (S0.4) with "Language <x> of <n>:
<name>". Stop keeps what the phone has. Coming back to the app from Recents
does not ask again.

```gherkin
Scenario: A language link on a phone that has the app
  Given the phone is set up with English
  When the parent opens a link for Zulu and Afrikaans
  Then "Add these languages?" names Zulu and Afrikaans
  When the parent taps "Download"
  Then the languages are English, Zulu and Afrikaans
```

## S1. Onboarding wizard (`app/onboarding.tsx`)

First-run onboarding is **at most two screens**:

1. **Language** (S1.1) — only when the build presets no primary language.
   The parent ticks up to three languages and taps "Continue".
2. **Choose a picture** — the one-screen `journey` (S1.2).

The app asks for **no permission** during onboarding. There is no confirm
step, no download question, no step counter and no progress dots.
Content for the ticked languages that are not already on the phone
downloads when "Continue" is tapped, behind the download screen (S0.4),
**before** the journey starts; the journey itself never waits on content,
and "Play" on the picture screen goes straight to the profile screen. On
Android, an interrupted onboarding (reclaimed app process) resumes on
remount at the persisted screen (DEVSPEC §5.2).

**Build-time preloaded primary manifest** (resolved into the baked APK index
at build time — see DEVSPEC §5.4). The Google Play build has none: a fresh
install opens at the language screen (S1.1), or installs the languages of a
`?manifests=` link. On a build that carries its own languages, on a
fresh install, runtime hydration reads the baked manifest carrying the
`PRIMARY` role for the active source. When that exact preloaded selection
is committed and no `?lang=` link opened the app, the language
screen is skipped and the wizard goes straight to the `journey`; nothing
needs downloading. This is the same online and offline, and the app does
not wait for the Play Store. Otherwise the language screen (S1.1) is shown.

**A language requested from outside** ticks that row first on the language
screen; the parent can tick more and still taps "Continue", and nothing
downloads before that. It is used only when it matches an available language. There
are two sources:

- `?lang=` on the URL that opened the app. It takes precedence over the
  build default: the language screen is shown even when the build presets
  a primary language.
- The language carried by a coach link in the Play install referrer
  (DEVSPEC §7D.6), used when no `?lang=` names one, the link names
  no known manifest ID, and **only on a build
  with no baked `PRIMARY` choice**. On a build that has one, the baked
  language rules and the link's language is not applied (the coach is
  still added). So that the row is already marked when the screen appears,
  the language screen is held back, behind the "Loading…" spinner, until
  the Play Store has answered or 2 seconds have passed since the wizard
  mounted.

The second and third language are the second and third rows ticked; they
can also be changed later in Settings (S6.1).

**A link with manifest IDs** (`?manifests=<id1>,<id2>,<id3>` on the URL
that opened the app, https or custom scheme, or on the link that led to the
Play Store install, DEVSPEC §5.4) skips the language screen. The IDs fill
the first, second and third language in order; IDs the server does not
list are skipped. While the languages download, only the download screen
(S0.4, test ID `onboarding-deep-link-install`) is shown, with no question,
and then the Choose a picture screen. If the first language fails to
download, the language screen is shown with the error line; a failed
second or third language is left out and onboarding goes on. When no ID
is known, the language screen opens as usual with its shortlist. Until the
server's language list has loaded, the screen waits behind "Loading…", or
behind the offline pause below when there is no internet.

**Loading and offline pause (DEVSPEC §5.1).** While the wizard would show
the language screen (never on the `journey`), a full-screen centred view
replaces it in these cases:

| Case | Content |
|------|---------|
| App state still loading | Spinner and "Loading…". |
| No baked `PRIMARY` choice, the Play install referrer has not answered yet and less than 2 seconds have passed since the wizard mounted (and the next row does not apply) | Spinner and "Loading…". |
| Loading has finished and there are no languages and no pre-loaded choices; or the manifest came from the offline fallback and there are no pre-loaded choices; or a manifest error is reported while loading; or a `?manifests=` link is waiting and the language list could not be fetched | `cloud-offline-outline` icon, title **"Please connect to the internet"** (test ID `onboarding-offline-title`), body "Curious Reader needs the internet the first time, to download games and books.", the line "Turn on Wi-Fi or mobile data. We will carry on when you are connected.", all centred, and a centred filled **"Try again"** button (at least 160 dp wide, 28 dp side padding, test ID `onboarding-offline-retry`) with a refresh icon that re-fetches the manifest. |

**Carrying on by itself.** While the pause is shown and the app is in the
foreground, the app checks the connection every 5 seconds. When the
internet comes back the pause goes with no tap and onboarding continues:
the language screen opens, or a `?manifests=` link starts its download.

Nothing is persisted on this view — relaunching the app restarts onboarding
from the beginning. When loading has finished and at least one pre-loaded
choice exists, the pause is skipped and onboarding can proceed entirely
offline.

### S1.1 Language screen (`components/LanguageSelect.tsx`)

**The one language selection screen in the app.** Onboarding shows it
full-screen when no primary language is preset; Settings opens the same
screen as a full-screen sheet (`components/LanguagePicker.tsx`, slides up)
to change the chosen languages (S6.1). In both places the parent ticks
**up to three languages** (`MAX_CHOSEN_LANGUAGES`, `lib/languageChoices.ts`)
and then taps one button at the bottom. Pre-loaded choices
remain selectable offline. Alternative manifests are exposed only after a
successful listing for the same currently active PUBLIC/CMS source, and
readiness is re-checked when a pending confirmation is committed.

| Component | Onboarding | Settings |
|-----------|------------|----------|
| Back arrow | none | top left (`arrow-back`, accessibility label "Back"); closes the sheet without changing anything |
| Kicker | "Welcome to Curious Reader" (small, uppercase, CL Pink) | none |
| Title | "Choose languages" | "Languages" |
| Body | "Choose up to 3 languages your child will learn in." | "Choose up to 3." |
| Error line | the download error message, in the error colour, selectable, after a failed download | none |
| List | Vertically scrollable sections, as specified below. Each row is a white bordered card with an empty round tick at the right (test ID `language-tick-<n>`). A ticked row has a CL Pink border on the pale pink wash, CL Pink semibold text and a filled CL Pink circle holding its place, 1 to 3, in the order it was ticked. Tapping a ticked row unticks it and the others move up. Once three are ticked the other rows are greyed (45% opacity) and a tap on them does nothing. | same; the sheet opens with the languages already chosen ticked, in slot order, and listed first under **"Your languages"** |
| Empty list | "No languages on this phone yet. Connect to the internet and try again." when no section has any row | same |
| Button | **"Continue"**, a filled CL Pink button pinned under the list (test ID `onboarding-language-continue`), greyed until a language is ticked. See "Choosing in onboarding" below. | **"Save"**, the same button (test ID `language-save`); see S6.1. The back arrow closes the sheet and drops the ticks. |

**Sections, top to bottom:**

| Section | Header | Visibility and selection |
|---------|--------|--------------------------|
| Your languages | **"Your languages"** | Settings only (test ID `language-picker-yours`): the languages chosen when the sheet opened, in slot order, at the top. They are not repeated in the sections below. Rows ticked while the sheet is open stay where they are. |
| Pre-loaded | **"On this phone"** | One card per baked `PreloadedManifestChoice`, showing the same `globe-outline` icon as the language rows and the manifest display name only. A card is selected only by the exact identity: manifest ID, source and `delivery: 'preloaded'`. Hidden when there are none. |
| Languages | **"More languages"** | Live language rows, each with a `globe-outline` icon (CL Pink when ticked, grey otherwise). A language row is selected only when its language matches and the current delivery is **not** `preloaded`. Suggestions are described below. Shown by default; hidden in Server-Free Mode (a Developer switch, off by default, S6.5). While the language list cannot be fetched (no internet), the small grey line **"Connect to the internet to see more languages."** sits directly under the header, and the header shows even with no rows under it; the line goes when the list arrives (DEVSPEC §6A.3, §14). |
| Alternative manifests | **"Alternative manifests"** | Visible only while the PIN-gated **Alternate Manifests** switch (S6.5) is on, Server-Free Mode is off, and a successful listing belongs to the active source. Rows are live manifest choices, distinct from same-ID APK snapshots. |

**Suggested languages** (inside "More languages", the same in onboarding
and Settings):

| Element | Details |
|---------|---------|
| Suggestion line | The small line "Suggested for you" under the "More languages" header, shown when the phone's region gives a shortlist. |
| Shortlist | Up to `MAX_SUGGESTED = 12` language rows in the order returned by `useSuggestedLanguages` (DEVSPEC §6A.2): the phone's own language first (the regional English for an English phone in a country that has one), then the languages of the phone's region when it is known (for example the Eastern Cape for a phone set to isiXhosa in South Africa), otherwise of its country. The country comes from the phone's Region setting when the parent chose it (for example English (South Africa)), otherwise from its time zone; a Region of United States or United Kingdom, or a language's own country such as French (France), counts as a factory setting and the time zone is used. |
| Toggle | Row "See all languages" with a `chevron-down`, shown while the shortlist is displayed and other languages exist. Tapping it appends the remaining languages, alphabetical, directly under the shortlist (no sub-header); suggested languages are not repeated. The toggle resets each time the Settings sheet opens. |
| No suggestions | On web, or when the shortlist is empty (no known country and the phone's language is not offered): no suggestion line and no toggle; every language is listed **once**. |

In Server-Free Mode all remote sections are suppressed, leaving only
**"On this phone"** choices.

**Alternative-manifest status** (Developer-only, English, shown under the
list while the switch is on and Server-Free Mode is off):

| Listing state | Content |
|---------------|---------|
| Loading, or the listing belongs to the other source | Spinner and "Refreshing <source> alternative manifests…" |
| Failed | "Couldn’t load <source> alternative manifests. Your current content is unchanged.", the error (up to two lines) when available, and a **"Try again"** button |
| Ready and empty | "No alternative manifests are available from <source>." |

**Choosing in onboarding:** the first ticked language is the one the
child starts in; the second and third become the second and third
language (DEVSPEC §14.1).

| Continue with | Result |
|---------------|--------|
| Only pre-loaded rows | The picture screen at once; no question, no download. |
| Any row that needs a download, online | No question: the download screen (S0.4) titled **"Getting ready"** with the line "Downloading games and books. Keep the app open.", "Language <x> of <n>: <name>" for the language in progress and a "Stop" button downloads every ticked language, first to third, then the picture screen. A `?manifests=` link shows the same screen. |
| Any row that needs a download, offline or in Server-Free Mode | The alert **"No internet"**, "Connect to the internet and try again." Nothing else happens and the ticks stay. |
| "Stop" during the download | Back to the language screen with no error line. |
| The first language fails | Back to the language screen with the error line. A second or third language that fails is left out and onboarding goes on. |
| An alternative manifest that is no longer listed | The alert "Alternative manifest changed" (Developer-only, English) and that tick is cleared. |

```gherkin
Scenario: Choosing languages downloads them with no question
  Given the language screen is shown in onboarding
  And the phone is online
  When the user ticks Indian English, Hindi and Kannada
  And taps "Continue"
  Then no "Download this language?" question is shown
  And a download screen titled "Getting ready" is shown
  And it reads "Language 1 of 3: Indian English", then "Language 2 of 3: Hindi", then "Language 3 of 3: Kannada"
  And when it finishes the Choose a picture screen is shown
  And Settings lists "Indian English, Hindi, Kannada"

Scenario: At most three languages can be ticked
  Given three languages are ticked
  Then the other rows are greyed
  And tapping one of them ticks nothing

Scenario: Unticking moves the others up
  Given Indian English is 1, Hindi is 2 and Kannada is 3
  When the user taps Indian English
  Then Hindi is 1 and Kannada is 2

Scenario: A pre-loaded language starts the journey at once
  Given the language screen is shown in onboarding
  When the user ticks only rows under "On this phone" and taps "Continue"
  Then the Choose a picture screen is shown with no download

Scenario: A language that needs a download, with no internet
  Given the manifest came from the offline fallback
  When the user ticks a row under "More languages" and taps "Continue"
  Then the alert "No internet" says "Connect to the internet and try again."
  And the language screen stays with the ticks

Scenario: Stopping the download
  Given the "Getting ready" download screen is shown
  When the user taps "Stop"
  Then the language screen is shown with no error line

Scenario: Auto path skips the language screen
  Given a baked PRIMARY manifest choice is committed for the active source
  And no "?lang=" link opened the app
  When the wizard mounts on a fresh install
  Then the language screen is not shown
  And the Choose a picture screen is shown

Scenario: A baked first language rules over a coach link's language
  Given a baked PRIMARY manifest choice is committed for the active source
  And the install came through a coach link that names another language
  When the wizard mounts on a fresh install, online or offline
  Then the language screen is not shown
  And the Choose a picture screen is shown without waiting for the Play Store
  And the coach is added

Scenario: With no baked first language the app waits for the Play Store
  Given the build has no baked PRIMARY manifest choice
  When the wizard mounts on a fresh install
  Then "Loading…" is shown until the Play install referrer has answered, for at most 2 seconds
  And then the language screen is shown

Scenario: A coach link's language is ticked, not started
  Given the build has no baked PRIMARY manifest choice
  And the install came through a coach link whose language is in the list
  When the language screen is shown
  Then that language's row is ticked as 1
  And nothing is downloaded until the parent taps "Continue"

Scenario: The same screen is used from Settings
  Given the user is in Settings
  When the user taps the Languages row
  Then the language screen opens with a back arrow, the title "Languages" and the chosen languages ticked
  And the button at the bottom reads "Save"

Scenario: The phone's own language comes first
  Given the phone's language is isiXhosa and its time zone is in South Africa
  When the language screen is shown
  Then "Suggested for you" starts with isiXhosa
  And the other Eastern Cape languages follow

Scenario: A link with manifest IDs installs without the language screen
  Given the app is opened for the first time by a link with three known manifest IDs
  When the language list has loaded
  Then the download screen is shown with no question
  And the first, second and third language are set in that order
  And the Choose a picture screen follows

Scenario: Onboarding carries on when the internet comes back
  Given onboarding shows "Please connect to the internet"
  When the phone connects to the internet
  Then within about 5 seconds the pause goes without a tap
  And the language screen is shown

Scenario: Each language appears once
  Given the phone gives no suggested languages
  Then "More languages" lists every language once, with no "See all languages" row
```

### S1.2 journey (`components/OnboardingJourney.tsx`)

Shown once a primary language is committed (chosen and downloaded, or
preset by the build). One white, scrollable screen, with no header, back
button or dots. Its body is `components/ChooseAvatarPanel.tsx`, shared with
the Add child screen (S5.1).

| Screen | Content | Action |
|--------|---------|--------|
| Choose a picture | Heading "Choose a picture for your child.", the line "Let your child tap the one they like.", and a 3-column grid of the nine avatars (`lib/avatars.ts`). The tapped avatar gets a CL Pink border on the pale pink wash and grows slightly. Until one is tapped, a grey pill reads "Tap a picture". | **"Play"** (filled, with a play icon) saves the avatar for the first child, completes onboarding and replaces the route with the profile screen. |

There is **no read-aloud**: no speaker button and no word highlighting, here
or on the Add child screen.

```gherkin
Scenario: Avatar selection completes onboarding
  Given the Choose a picture screen is shown
  And no avatar is selected
  Then "Tap a picture" is shown instead of a button
  When the user taps an avatar
  And taps "Play"
  Then the chosen avatar is saved
  And the profile screen is shown

Scenario: A fresh install with a preset language sees one screen
  Given a fresh install of a build that presets the primary language
  When the app is opened
  Then Choose a picture is the first and only onboarding screen
  And no permission prompt appears

Scenario: No read-aloud
  Then the Choose a picture screen has no speaker button
```

## S2. Profile selection (`app/index.tsx`)

Single-screen landing. Always full-screen, portrait, no scroll. Renders
nothing while app state is loading or before onboarding is complete.

| Element | Position | Behaviour |
|---------|----------|-----------|
| App title "Curious Reader" | Title bar at the top, centred, 22 pt heading face, 18 dp above and below, hairline beneath | Static label. |
| Parent button | Top half, on white, centred | A 148 dp CL Teal circle with a black `person` icon. Below it the label "Parent" and the hint "See progress". Opens `/parent-home`. |
| Divider | Between the halves | 1 px line. |
| Child button (one child) | Bottom half, on the pale yellow wash, centred | A 148 dp circle showing the child's live animated avatar (`childAvatarId` → `lib/avatars.ts`), with no disc or shadow behind it, whose mood (excited / impatient / sleepy) follows that child's own play; when no avatar is set, a CL Pink circle with a white `happy` icon. Below it the label "Child" (or the child's name, S2.1) and the hint "Tap to play". Opens `/home`. |
| Child grid (two to four children, R-22) | Replaces the single Child button, same area | Two-by-two grid with four spots of 108 dp, filled in creation order. Each filled spot is a live animated avatar whose mood (excited / impatient / sleepy) follows **that child's** own play; a child with no avatar shows the CL Pink `happy` circle. Empty spots are blank and not tappable; children are added from Parent home (S5.1). The grid carries the single label "Child" beneath it and no hint. Tapping an avatar makes that child the active child, then opens `/home`. |

Each time the screen gains focus it locks the orientation to portrait and
restarts the avatar animation, so the avatar always plays its move from
neutral to the current mood (after about 1.2 s). Where the animation module
is unavailable (web, Expo Go) the avatar is the static picture.

### S2.1 Child names on the profile screen (R-25)

- A name appears **only once the parent has set it**; "Child 1" is never
  shown here.
- One child: a set name replaces the word "Child" under the avatar, on one
  line; "Tap to play" stays.
- Two to four children: when at least one child has a name, each named
  child's name is shown on one line under its avatar (cut with an ellipsis
  if too long) and unnamed children show nothing; the "Child" label under
  the grid stays. When no child has a name, no names row is drawn.

```gherkin
Scenario: Child entry
  Given the user is on the profile selection screen
  When the user taps Child
  Then the user is routed to "/home" directly

Scenario: Parent entry has no PIN
  When the user taps Parent
  Then the user is routed to "/parent-home"

Scenario: One child keeps the single avatar
  Given the device has exactly one child
  Then one avatar button is shown, with no grid

Scenario: Several children choose by avatar
  Given the device has three children
  Then a two-by-two grid shows three live avatars and one blank spot
  When the user taps the second avatar
  Then the second child becomes the active child
  And the user is routed to "/home" directly

Scenario: Mood is per child
  Given child A played today and child B has not played for 3 days
  Then child A's avatar is excited and child B's avatar is sleepy

Scenario: Names appear only when set
  Given the device has two children and only the first has a name
  Then the first avatar has its name beneath it and the second has none
  And "Child 2" is not shown
```

---

## S3. Child home (`app/home.tsx`)

| Element | Details |
|---------|---------|
| Header | Back arrow (`arrow-back`; goes back one screen). Then the **avatar of the child who is playing** (static picture, 52 dp), so it is clear which profile is in use; when the active child has no avatar, a white book icon on a CL Pink square. Then the title "Curious Reader" with the active language's name beneath it. At the right, only when two or three languages are chosen, a round 40 dp globe button (S3.1). |
| Offline banner | Under the header while the manifest comes from the offline fallback and Server-Free Mode is off: a CL Yellow strip with a `cloud-offline-outline` icon, "No internet. Games and books still work." and a refresh icon that re-fetches. |
| Body | `FlatList` of `AppCard`, 3 columns, each card a third of the width with 8 dp padding, 12 dp side padding. Lists the active language's games and books that are not parent-only (`user_type !== 'parent'`); FTM games and CRWP books appear together. Pull down to refresh. |
| AppCard (`components/AppCard.tsx`) | An 88 × 88 dp icon and **no title**. The icon is the installed icon file; when none is installed, the app icon. A round dark badge with a `wifi-outline` icon at bottom right when the app is not in `locallyAvailableAppIds`. A small "DEV" tag at bottom left on development content. The accessibility label is the title. |
| Loading | The header, then `components/LoadingSkeleton.tsx`: a pale bar and nine pulsing tile placeholders in three columns. |
| Error | Full-screen, centred: `cloud-offline-outline` icon, "No games or books yet", "Connect to the internet.", and a filled "Try again" button with a refresh icon. |
| Empty state | Centred in the list: `book-outline` icon, "No games or books yet", "Pull down to try again." No button. |

Opening this screen starts a child session, and time on it counts toward
the play milestones (DEVSPEC §15A).

### S3.1 Change language popup

Each child plays in one of the languages the parent chose (DEVSPEC §7A.5).
The globe button in the header opens a centred card titled **"Change
language"** (`home.switchLanguage`) with one row per chosen language, two or
three. The language in use has a CL Pink border, the pale pink wash and a
`checkmark-circle`. Tapping a row switches this child's language and closes
the popup; tapping outside closes it. Nothing downloads, and the other
children keep their own language. This is the only place where a child's
language is changed; Settings (S6.1) only chooses the languages. Test IDs:
`lang-switch-button`, `language-slot-<slot>`.

```gherkin
Scenario: The child switches language
  Given the parent chose English, Tamil and Telugu
  When the child taps the globe and then Tamil
  Then child home shows Tamil games and books
  And the header names Tamil

Scenario: Each child keeps their own language
  Given Child 1 plays in Tamil and Child 2 plays in Telugu
  When Child 1 is opened from the profile screen
  Then child home shows Tamil
  When Child 2 is opened from the profile screen
  Then child home shows Telugu

Scenario: The globe is hidden with one language
  Given the parent chose one language
  Then child home shows no globe button

Scenario: Cached vs uncached badge
  Given an app is listed but not in locallyAvailableAppIds
  Then its AppCard shows the wifi badge
  When the app finishes downloading
  Then the badge disappears

Scenario: Tap opens WebView
  When the user taps an AppCard
  Then markAppCached is called with that appId
  And the user is routed to "/webview" with url, title, appId, orientation, manifestId and contentSource params

Scenario: No games or books
  Given the active language has no child games or books
  Then "No games or books yet" and "Pull down to try again." are shown

Scenario: Offline banner
  Given the manifest is served from the offline fallback
  And Server-Free Mode is off
  Then "No internet. Games and books still work." is shown under the header
```

---

## S4. WebView player (`app/webview.tsx`)

| Element | Details |
|---------|---------|
| Native header | **Hidden** for this route (`headerShown: false`). No opaque toolbar sits between the status bar and the game. The game is laid out inside the safe-area insets on a black ground. |
| StatusBar | `light` style while a game is shown; `dark` on the error and web views. |
| Floating Back button | Circular 40 × 40 dp button with `rgba(0, 0, 0, 0.45)` background (0.65 while pressed) and a white `arrow-back` icon, positioned at `top: insets.top + 8, left: insets.left + 12`, accessibility label "Close". Shown once the orientation has been applied. Calls `handleClose` (goes back one screen; for Feed the Monster it first saves the level reached). |
| Body | Full-screen `<WebView>`. Background `#000`. |
| Loading overlay | Centred spinner + "Loading…" on the screen ground. Shown first while the orientation is applied (at most 2 s), then until the page finishes loading or posts `game_ready`. |
| Offline-copy fallback | If the on-phone copy has not posted `game_ready` within 15 s, the player switches to the online URL. Nothing is shown to the user; the switch is written to the App Log. |
| Error view | Opaque toolbar (back arrow + title), then `cloud-offline-outline` icon, "Could not open", "Connect to the internet." and a filled "Try again" button. Try again switches an on-phone copy to the online URL, or reloads. |
| Web view (`Platform.OS === 'web'`) | Opaque toolbar (back arrow + title), then a phone icon, "Games run on your phone", a paragraph explaining that the web preview cannot run the offline games, and an "Open game in new tab" button. Developer-only; English, not in the string table. |
| Missing-assets alert | Only while **Block Outside Traffic** (S6.5) is on: the first time in a session that game files fail to load, an alert "Missing or broken assets" lists up to five file names. Developer-only; English. |

The toolbar title is the game or book title with "Feed The Monster "
removed, or "Curious Reader" when there is no title.

A game or book opened from Parent home's "For parents" row carries
`audience: 'parent'`; its time counts for the parent, not the child.

Orientation:

- The route's `orientation` param (from the manifest) decides: `landscape`
  locks landscape, `portrait` locks portrait, `auto` leaves the phone free
  to rotate.
- When the param is absent: landscape if the title starts with "Curious
  Reader", else portrait.
- On leaving, the orientation is locked back to portrait.

```gherkin
Scenario: Outside-traffic block fires
  Given the user is in a WebView running cached content
  And "Block Outside Traffic" is ON
  When the in-page JS attempts to fetch "https://example.com/x"
  Then the request is blocked by CR-NetGuard
  And a console line "[CR-NetGuard] blocked https://example.com/x" appears
  And no network request is made

Scenario: Native navigation gate blocks
  Given the user is in a WebView running cached content
  And "Block Outside Traffic" is ON
  When the in-page JS sets window.location to "https://example.com"
  Then onShouldStartLoadWithRequest returns false
  And a "NAV_BLOCKED_OFFLINE" line is appended to appLog

Scenario: A game that cannot open
  Given the page fails to load
  Then "Could not open" and "Connect to the internet." are shown with a "Try again" button

Scenario: Orientation comes from the manifest
  Given a game is opened with orientation "landscape"
  Then the screen is locked to landscape
  When the user leaves the game
  Then the screen is locked to portrait
```

---

## S5. Parent home (`app/parent-home.tsx`)

Top-to-bottom scrollable.

| Section | Contents |
|---------|----------|
| Header | Back chevron (`chevron-back`; opens profile selection `/`), a small teal `person` icon with "Parent", gear icon → `/settings`. |
| For parents | Section title "For parents" and a wrapping row of the active language's games and books with `user_type` `parent` or `both`: an 80 dp icon with the title beneath (two lines at most), a round dark `cloud-download-outline` badge at bottom right when not on the phone, and the "DEV" tag on development content. Hidden if there are none. The active language is the one the last child to play uses. There is no language pill here; the parent changes a child's language in Settings (S6.1). |
| Child row | Avatars, and the plus button (S5.1). |
| Child name | The selected child's name with its pencil (S5.1). |
| Child card | **One card** for the selected child (S5.2): This week, then Reading progress. |
| My Reading Coach | Last on the screen (S5.3): the coach card, or the "Add my Reading Coach" button when the phone has no coach. |

### S5.1 Child row and add child (R-22)

Above the child's name: a row of up to four round avatar icons (60 dp) in
creation order. The first is selected (CL Pink ring) every time the screen
opens. Tapping another avatar swaps the name, This week and Reading
progress to that child; it does not change which child is playing. While
fewer than four children exist, the next spot is a **plus** button — a
dashed circle with a teal plus (accessibility label "Add a child").

Plus opens the **Add child** screen (`components/AddChildModal.tsx`), a
full-screen sheet that slides up: a back chevron at top left (accessibility
label "Back"), then the same body as the journey screen (S1.2) — same
heading, same line, same grid, "Tap a picture" until one is tapped, no
read-aloud. Avatars already used by a child are **not shown**. The confirm
button reads **"Add child"** with a plus icon; it creates the child, returns
to Parent home and selects the new child. Back cancels without creating
anything. No name or other detail is asked; the new child starts as
"Child N".

**Child name (R-25).** Between the child row and the card, the selected
child's name is shown in the heading face on one line, or the default
"Child N" when none is set, followed by a round **pencil** button
(accessibility label "Change name"). The pencil opens a small centred card
over a dimmed screen: title "Child's name", a text field holding the
current name (empty for a default; placeholder "Name"; at most 20
characters; keyboard open), the line "Stays on this phone. You choose if
your coach sees it.", and **Cancel** (outlined) / **Save** (filled). Saving
an empty field restores the default. Selecting another child swaps the name
with the card.

```gherkin
Scenario: First child selected on arrival
  Given the device has two children
  When the user opens Parent home
  Then the first avatar is selected
  And This week and Reading progress show the first child's data

Scenario: Switching the selected child
  When the user taps the second avatar
  Then This week and Reading progress show the second child's data
  And the active child for play is unchanged

Scenario: Add a child
  Given the device has two children using avatars a01 and a02
  When the user taps the plus button
  Then the Add child screen shows every avatar except a01 and a02
  When the user picks an avatar and taps "Add child"
  Then a third child exists and is selected in the row

Scenario: Cap of four
  Given the device has four children
  Then no plus button is shown

Scenario: Naming a child
  Given the selected child shows "Child 1"
  When the parent taps the pencil, types "Amina" and taps "Save"
  Then the name row reads "Amina"
  When the parent opens the editor again, clears the field and taps "Save"
  Then the name row reads "Child 1"
```

### S5.2 The child card

One white card (16 px corners) under the child's name. There is no Overview
section and no language summary on this screen.

- **This week** (top): a teal clock icon, the caption "This week", and
  "<n> of <goal> minutes" with the number in the heading face (the goal is
  60). A **Details / Hide** disclosure sits at the right only when the child
  has any recorded time; it opens a list with "Total time" and one line per
  game or book, longest first, each with its time written "<n>s", "<n>m" or
  "<h>h <m>m". Below: the CL Pink goal bar, then the seven day columns.
- **Day columns:** a CL Pink star above a day of 10 minutes or more; a bar
  28 points tall (today's bar CL Pink, other days CL Teal; a day with any
  time shows at least a sliver); the day's initial ("M,T,W,T,F,S,S", today
  in CL Pink); and the day's whole minutes as a bare number ("5"), or "—"
  for a day still to come.
- **Reading progress** (below a hairline): a book icon and the title
  "Reading progress", then for each language on the phone two rows:
  - **"<Language> · Letters"** with **"Level X of Y"** on the right and the
    3-segment bar (grey up to level 25, CL Teal up to 75, CL Pink beyond),
    with no dots under it (Feed the Monster levels completed);
  - **"<Language> · Books"** with **"<n> of 240 minutes"** on the right and
    a teal bar that fills in proportion to the minutes the child has spent
    in all of that language's books together, full at 240.
- The second language and the third language, when set, each add their
  own two rows under a hairline.

```gherkin
Scenario: Books bar
  Given the selected child has spent 60 minutes in English books
  Then the "English · Books" row reads "60 of 240 minutes"
  And its bar is a quarter full

Scenario: Books bar is full at the goal
  Given the selected child has spent 300 minutes in books
  Then the row reads "300 of 240 minutes" and the bar is full

Scenario: No language summary
  Then the Parent screen shows no "Overview" heading and no first or second language card

Scenario: Details needs some play
  Given the selected child has no recorded time
  Then This week shows no Details button
```

### S5.3 My Reading Coach (R-26) (`components/LitCoachSection.tsx`)

Below the child card. It is about the phone, not the selected child.
Parents see the role as "Reading Coach"; inside sentences the app says "your
coach".

- **No coach:** one outlined button with a QR icon, **"Add my Reading
  Coach"**, in the place the card takes once a coach is set. It opens the
  scanner.
- **Coach set:** a card titled "My Reading Coach" with the coach's name, the
  coach's phone number (selectable), and two buttons side by side, sharing
  the width: **Send update** (filled) and **Visit code** (outlined).
- There is **no waiting state and no tag** on the card: every coach code
  carries the name and number, so a coach is complete when added.
- There is **no scan button on the card**. Scanning is only for adding a
  coach. To change coach, the parent removes the coach in Settings (S6.4)
  and adds the new one here.
- **Send update** opens **WhatsApp** on a new message to the coach with the
  text already written (DEVSPEC §7D.7), or the phone's messaging app when
  WhatsApp is not installed or the number is not international (does not
  start with "+"). The parent taps Send there. If neither opens, an alert
  titled "My Reading Coach" says "No messaging app found on this phone."
- **Visit code:** a modal titled "Visit code" with the line "Your coach
  scans this to see your children's progress.", the code (DEVSPEC §7C) black
  on white up to 300 points wide (a spinner while it is built), the device
  ID as selectable text and Close. Tapping outside the card also closes it.
  Built fresh each time it opens. The line is the same whether or not names
  are shared.
- **Scanner:** full screen, slides up, back camera, a square frame, the
  title "Scan your coach's code" with a close button, and the line "Point
  the camera at your coach's code." A code that is not a coach link
  (including one with no name or number) turns the line to "This is not a
  coach's code." in CL Yellow for 2.5 seconds and scanning continues. The
  camera permission is asked for when the scanner opens. Without it the
  screen says "Allow the camera to scan your coach's code." and offers
  **Allow camera**, or **Open phone settings** once the phone will no longer
  ask. The permission prompt does not trigger the return-from-background
  reset (S0.2).
- **Popups** (the same for a scanned code and a tapped link, S0.3):
  - no coach yet: **"Reading Coach added"**, "<name> is now your coach.";
    the scanner closes;
  - a coach is already set (the same coach or another): **"My Reading
    Coach"**, "You already have a coach. To change, remove your coach in
    Settings." Nothing changes.

```gherkin
Scenario: A phone with no coach has no visit code
  Given the phone has no coach
  Then the Parent screen shows "Add my Reading Coach"
  And no visit code can be opened anywhere in the app

Scenario: The parent scans the coach's code, with no internet
  Given the phone has no coach and is in airplane mode
  When the parent taps "Add my Reading Coach" and scans a coach's code
  Then "Reading Coach added" names the coach
  And My Reading Coach shows the name and the number, with no tag
  And "Visit code" opens a code whose device section ends with the coach ID

Scenario: A code without a name or number is not a coach's code
  When the parent scans a code that carries only a coach ID
  Then the scanner says "This is not a coach's code." and stays open

Scenario: A second coach code changes nothing
  Given the phone's coach is Amina
  When a code for Bola, or for Amina again, arrives
  Then the app says "You already have a coach. To change, remove your coach in Settings."
  And Amina is still the coach

Scenario: Changing coach
  Given the phone's coach is Amina
  When the parent removes the coach in Settings and scans Bola's code
  Then Bola is the coach

Scenario: Sending an update
  Given the phone has a coach
  When the parent taps "Send update"
  Then WhatsApp opens on a message to that number, or the messaging app when WhatsApp is not installed
  And the message has a line for each child and ends with the visit data
  And nothing is sent until the parent taps Send

Scenario: A code that is not a coach code
  When the parent scans a family's visit code or any other QR code
  Then the scanner says it is not a coach's code and stays open
```

## S6. Settings (`app/settings.tsx`)

A white toolbar with a back arrow (`arrow-back`; goes back one screen) and
the title "Settings", then a scrollable list of sections in this order:
Language (S6.1), Children (S6.2), Games and books (S6.3), My Reading Coach
(S6.4, only with a coach), Developer (S6.5).

### S6.1 Language (manifest slots)

Section heading **"Language"**. Up to three languages can be chosen; in
code they are the Primary, Secondary and Tertiary slots. The whole
section is hidden in Server-Free Mode when there is no pre-loaded choice
and the current first language is not a pre-loaded one.

- Caption **"Languages"** (small, uppercase) above one row (test ID
  `language-select`): a CL Pink `globe-outline` icon, the chosen languages'
  names joined with commas in slot order, and a chevron. Tap opens the
  shared language screen (S1.1) as a full-screen sheet titled
  "Languages", with "Choose up to 3." under it, a back arrow, the chosen
  languages ticked in slot order, and **"Save"** at the bottom.
- The row is disabled while a change is running.
- Settings shows no per-child language choice, whatever the number of
  languages or children; each child changes their own with the globe (S3.1).

**What "Save" leads to** (`planLanguageSave`, `lib/languageChoices.ts`):
languages that stay keep their order and move up to fill gaps; newly
ticked languages follow in the order they were ticked.

| Save with | Result |
|-----------|--------|
| The same languages in the same order | The sheet closes; nothing changes. |
| No language ticked | "Save" is greyed and does nothing. |
| A new language that needs a download, while the manifest comes from the offline fallback or in Server-Free Mode | The alert **"No internet"**, "Connect to the internet and try again." The sheet stays open. |
| Only added or reordered languages, online or pre-loaded | No question: the sheet closes and the change starts. |
| Any chosen language unticked | The alert **"Remove languages?"**, "Their games and books will be removed from this phone.", with Cancel and Remove (destructive style). Remove closes the sheet and starts the change. |

The change runs one slot at a time, first slot first. Each slot change is
atomic: acquire replacement content → verify it → durably commit the new
slot → clean up content owned only by the previous selection. Files shared
with another chosen slot are kept. A failure keeps that slot's previous
language and files. While it runs, the download screen (S0.4) is shown
with "Stop"; Stop keeps the languages not yet changed. If it fails, the
download screen's error state shows the message, **"Try again"** (works
out the remaining changes again from the current slots) and **"OK"**.

```gherkin
Scenario: Settings lists all chosen languages in one row
  Given Indian English, Hindi and Kannada were chosen in onboarding
  Then the Languages row reads "Indian English, Hindi, Kannada"
  And Settings shows no language choice per child

Scenario: A child's language is removed
  Given Child 2 plays in Hindi
  When the parent removes Hindi
  Then Child 2 plays in the first language

Scenario: Replacing a language asks only because one is removed
  Given Indian English, Hindi and Kannada are chosen
  When the parent unticks Kannada, ticks Tamil and taps "Save"
  Then the alert "Remove languages?" is shown
  When the parent taps "Remove"
  Then Tamil is downloaded and Kannada's games and books are removed
  And the Languages row reads "Indian English, Hindi, Tamil"

Scenario: Adding a language asks nothing
  Given only Indian English is chosen and the phone is online
  When the parent ticks Hindi and taps "Save"
  Then no alert is shown and Hindi is downloaded

Scenario: A failed change keeps the old language
  Given a language change fails
  Then "The download did not finish" is shown with "Try again" and "OK"
  When the user taps "OK"
  Then the previous language is still selected
```

### S6.2 Children (R-22)

Section heading **"Children"**, not PIN-gated. One row per child: avatar
icon, the child's name or "Child N" when none is set (R-25), and an
outlined **"Remove"** button in the error colour. With one child the button
is disabled and greyed, and the line "Add a child from the Parent screen."
is shown under the row. Remove opens the S8.4 alert: title "Remove this
child?", body "Are you sure?", buttons "Cancel" and destructive "Remove".

Removed children stay on this screen under a **"Removed"** sub-heading,
greyed and read-only: avatar icon, the name when one was set, "Removed
<date>" and "Played <time>" (total play time, written "<n>s", "<n>m" or
"<h>h <m>m"). They cannot be restored and do not count toward the cap of
four.

```gherkin
Scenario: Remove needs confirmation
  Given the device has two children
  When the user taps Remove on the second child
  Then an "Are you sure?" alert is shown
  When the user taps Cancel
  Then both children remain

Scenario: Confirmed removal
  When the user confirms Remove on the second child
  Then the child no longer appears on the profile screen or Parent home
  And Settings lists the child under "Removed" with the date and total play time
  And that child's avatar is offered again when adding a child

Scenario: The last child cannot be removed
  Given the device has one child
  Then the Remove button is disabled
  And "Add a child from the Parent screen." is shown
```

### S6.3 Games and books

- Heading **"Games and books"**. A summary card with a save icon, "<a> of
  <t> ready" and, once anything is downloaded, "<size> used" (in MB), with
  a **Details / Hide** disclosure (a spinner while sizes are read).
- Details lists each game or book under the group titles "First language",
  "Second language" and "On this phone", by **its own name only**
  (`contentTitle`: "Friends", "The lost doll", "Feed The Monster"), with a
  status icon and one status line: "On this phone" (shipped with the app),
  "Downloaded" or "Not downloaded". A downloaded item also shows its size
  in MB at the right. The language, source and manifest labels and the
  shared-engine row are not shown. An empty group reads "Nothing here yet."

### S6.4 My Reading Coach (R-26)

- Shown above Developer **only while the phone has a coach**: heading "My
  Reading Coach" and the coach's name.
- There is no Device ID section: the device ID is shown only under the
  visit code (S5.3).
- A switch **"Share children's names with my coach"**, on by default and
  remembered, with the line "Your coach sees children's names." It decides
  whether the next visit code and update message carry names.
- **"Remove my Reading Coach"** (outlined, error colour) asks **"Remove
  <name>?"**, "<name> will no longer be your coach. To add a different
  coach, scan their code.", with Cancel and Remove. Remove hides this
  section and the coach card, and with them the visit code. It is the only
  way to change coach.

```gherkin
Scenario: Names are shared unless the parent switches them off
  Given a child has been given a name and the phone has a coach
  When the parent switches off "Share children's names with my coach"
  And opens the visit code
  Then scanning it gives no name for any child

Scenario: Removing the coach
  Given the phone has a coach
  When the parent taps "Remove my Reading Coach" and confirms
  Then Settings no longer shows My Reading Coach
  And the Parent screen shows "Add my Reading Coach"

Scenario: No coach, no section
  Given the phone has no coach
  Then Settings shows no My Reading Coach section and no names switch
```

### S6.5 Developer (PIN-gated)

The last section on the screen. Everything inside it is English and outside
the string table.

- A single row "Developer" with a closed-lock icon. Tap → the keypad modal:
  a lock icon, "Developer Access", "Enter the 6-digit access code", six
  dots and a numeric keypad with a delete key. Tapping outside closes it.
- After entering `314159` the modal closes and the section expands inline
  with an open-lock icon. It stays open until the user taps the Developer
  row again (which locks it) or leaves Settings; it is locked again every
  time Settings is opened.
- A wrong code turns the dots CL Pink, shows "Incorrect code. Try again."
  and clears the entry.

Contents, in screen order:

- **Server-Free** switch — "Use only bundled and saved content. No update
  checks or downloads." Default OFF; a phone where it was set keeps that
  setting.
- **Content Bucket** switch — published PUBLIC content (off) or unpublished
  CMS content (on); the caption shows the active one.
- **Alternate Manifests** switch — "Reveal special-purpose manifests in
  both language pickers." Default OFF — production users only ever see
  language manifests. When ON, the language screens (S1.1) gain the
  "Alternative manifests" section listing every `other`-type manifest from
  the active source; choosing one replaces that slot with the manifest's
  exact content (DEVSPEC §14.1). There is no separate list in Settings.
  Included development tiles are always visible and show the bottom-left
  "DEV" tag (S3).
- Sub-heading **Debug**:
  - **Simulate Content HTTP 429** switch — one-shot: the next cloud file
    request is rate-limited.
  - **Data Sync Debug** switch — default OFF. When ON, the app writes every
    ingested data payload to the App Log (`[CR-Data]` lines) and shows an
    alert on an ingest failure. Reporting **failures** are always logged
    (independent of this switch): a denied/failed write surfaces the
    concrete Firebase cause in the App Log — `TXN ERR <collection> <code>:
    <message>` (e.g. `firestore/permission-denied`,
    `firestore/unavailable`) and `AUTH ERR <code>: <message>` (e.g.
    `auth/operation-not-allowed`) — so a rules/auth misconfiguration is
    diagnosable on-device (DEVSPEC §15.7).
  - **Block Outside Traffic** switch — diagnostic tool, **default OFF**
    (enables the layer-2/3 lockdown, DEVSPEC §10). When ON, cached games
    can make no network request, and the WebView shows the missing-assets
    alert (S4). The caption under the switch ends "Default OFF. Turn ON
    only for testing."
- Sub-heading **Replacement Recovery (QA)**:
  - **Simulate Storage Full** switch — one-shot: the next language change
    fails as if storage were full.
  - A card to arm one checkpoint in the next language change: an "Armed"
    row, one row per checkpoint with **Abort** and **Pause** actions,
    **Disarm checkpoint**, and the raw replacement journal and slot
    snapshot as selectable text ("(not present)" when empty).
- Sub-heading **Install Attribution** — read-only card (DEVSPEC §15A.4):
  - **Install source** row: `play` / `sideload` / `unknown`.
  - **Installer package** row: the raw installer package name, or "n/a".
  - **Referrer** row: `capturing…` until the one-time capture resolves,
    then the record status (`captured` / `absent` / `unavailable`) with
    the classified network in parentheses when present — e.g.
    "captured (meta)".
  - **Campaign** row: the human-readable campaign label from
    `describeCampaign` (e.g. "google / ftm_launch",
    "facebook: CR-Kenya-July", "organic (Play Store)",
    "facebook: campaign unavailable (no decryption key)",
    "none (no referrer)", "n/a (no Play referrer on this platform)").
  - When a raw referrer string was captured, it is shown below the rows
    as selectable text (`raw: …`) so QA can copy it.
- Sub-heading **Crash Reporting** — a "Crashlytics" row ("Available" or
  "Disabled (Expo Go / web)"), **Send test non-fatal error** (confirms with
  an alert "Non-fatal sent"), and **Force test crash (kills app)** (asks
  "Force test crash?" with Cancel / destructive "Crash now").
- Sub-heading **WebView** — an explanation and **Clear WebView cache**
  (shows "Clearing…", then the alert "WebView cache cleared"; on web, "Not
  available").
- Sub-heading **Ad Conversion Milestones** (DEVSPEC §15A):
  - One row per milestone (all nine, in `MILESTONE_DEFS` order), label on
    the left, value on the right: "Fired <local date>" when the persisted
    timestamp exists, otherwise "Not fired".
  - A "Reset fired milestones (QA)" text button. It opens a destructive
    confirm alert ("Reset milestones?") explaining the reset only clears
    the local fired flags — events already sent to Google/Meta are not
    recalled. Cancel / destructive Reset; Reset clears all rows back to
    "Not fired".
- Sub-heading **Data Pipeline** — read-only card:
  - **Reporting**: "Available" or "Disabled — <reason>", driven by
    `getReportingDisabledReason()` (DEVSPEC §15.6): "turned off by build
    flag (EXPO_PUBLIC_FIRESTORE_SYNC=off)", "telemetry project not
    configured (telemetryConfig.ts placeholders)", "running in Expo Go",
    "web", or "native Firestore module missing".
  - **Pending writes**: "<n> (best-effort)".
  - **Session outbox**: "<n> queued" — events awaiting server ack (DEVSPEC
    §15.4a).
  - **Dropped events**: "<n> (lifetime)".
  - **"Last <n> ingested"**: one line per recent ingest, newest first —
    time · status · collection · sub-app ID · payload ID prefix — or "No
    payloads ingested yet".
- Sub-heading **App Log** — a disclosure row "Show app log" / "Hide app
  log". Open, it shows the log (newest first) in a dark scrolling box as
  selectable text, with three buttons: **Share / Copy** (RN `Share` API),
  **Refresh** and **Clear**.

There is no Device ID label and no About section in Settings.

```gherkin
Scenario: Developer section is hidden without PIN
  Given the user is on Settings
  Then no Developer switches are visible
  When the user taps Developer
  Then a numeric keypad modal opens
  When the user enters "314159"
  Then the keypad closes
  And the Developer switches are visible

Scenario: Wrong PIN
  When the user enters "111111" on the developer keypad
  Then "Incorrect code. Try again." is shown and the entry clears
  And the section does NOT expand

Scenario: Developer locks again
  Given the Developer section is open
  When the user leaves Settings and opens it again
  Then the Developer section is closed

Scenario: Block Outside Traffic is off by default
  Given a fresh install
  Then the "Block Outside Traffic" switch is OFF
```

---

## S7. CMS admin — Publish tab (`server/adminUi.ts`, `/admin`)

_Removed 2026-11-30. This section described the CMS server of the source repository `tinsleygalyean/Curious-Learning-Deploy`; the app's contract with a content server is DEVSPEC §14.4._

### S7.0a Global delivery banner

_Removed 2026-11-30. This section described the CMS server of the source repository `tinsleygalyean/Curious-Learning-Deploy`; the app's contract with a content server is DEVSPEC §14.4._

### S7.0 Signed-out and expired-session state

_Removed 2026-11-30. This section described the CMS server of the source repository `tinsleygalyean/Curious-Learning-Deploy`; the app's contract with a content server is DEVSPEC §14.4._

## S8. Cross-cutting UI rules

### S8.0 Copy and string table

Parent-facing strings on the profile picker, child home, parent home,
Settings (outside Developer), the download screen, error fallback,
not-found and webview are keyed in `lib/i18n/strings/en.json` and rendered
through `t()` (DEVSPEC §17A); ordinary builds always use the English table.
Copy conventions: the app is called **"Curious Reader"** everywhere (the
role buttons read "Parent" / "Child", never "Parent & Guardian"); progress
is plain **"Level X of Y"**; error and offline messages are one sentence
plus a **"Try again"** action ("Connect to the internet and try again.",
or "Connect to the internet." where the button sits directly below).
Developer-section copy stays English. The wording rules are in S8.8.

### S8.1 Safe area

Every top-level screen uses `useSafeAreaInsets()` for top padding.
Absolutely-positioned headers use `top: insets.top` and the body has
`paddingTop: insets.top + headerInnerHeight`. No hard-coded `paddingTop`.

### S8.2 Web platform insets

On `Platform.OS === 'web'`:
- Add 67 px top inset to every top-level screen header.
- Add 34 px bottom inset to every bottom-positioned element. Where a tab
  bar exists, make its height 84 px (50 + 34).
- On iOS / Android: do not add these.

### S8.3 Empty states

- No empty-state illustrations. Text + small Ionicon only.
- One short sentence saying what is missing, and where there is something
  to do, a second saying what: "No games or books yet" / "Pull down to try
  again." (child home), "Nothing here yet." (Settings › Games and books),
  "No languages on this phone yet. Connect to the internet and try again."
  (language screen).

### S8.4 Destructive actions

Any action that deletes content or progress must use `Alert.alert` with
two buttons: "Cancel" and a destructive-style button labelled with the verb
("Remove"). The phone draws the destructive style; the app sets no colour.

**Known deviations**


### S8.5 Errors

- Inline (under the offending control) for form-level errors.
- `Alert.alert` for action-level errors (e.g., no messaging app).
- Appended to `appLog` for everything.

### S8.6 Accessibility

- `accessibilityLabel` on every icon-only button.
- `testID` on every interactive element following the convention
  `<screen>-<element>-<verb>` (e.g., `parent-child-name-save`).
- Minimum tap target 48 dp.
- Font scale ≤ 1.3× must still render the whole header without ellipsis.

**Known deviations**

- No `accessibilityLabel` on these icon-only buttons: the back arrow and
  `app/home.tsx`; the back chevron and the gear in `app/parent-home.tsx`; the back arrow in
  `app/settings.tsx`; the toolbar back arrow on the error and web views in
  `app/webview.tsx`.
- testIDs that do not follow the convention: `parent-profile-button`,
  `child-profile-button`, `child-tile-<n>` (`app/index.tsx`);
  `home-back-button` (`app/home.tsx`);
  `parent-settings-btn` (`app/parent-home.tsx`);
  `language-select`, `dev-section-toggle`
  (`app/settings.tsx`); `lit-coach-add`, `lit-coach-show-code`
  (`components/LitCoachSection.tsx`); `onboarding-language`
  (`app/onboarding.tsx`); `avatar-ready-btn`
  (`components/ChooseAvatarPanel.tsx`). Several buttons have no testID at
  all (for example the Details toggles and the parent-home back chevron).
- Tap targets drawn under 48 dp: back buttons 36 × 36 (`app/home.tsx`,
  `app/parent-home.tsx`, with hit slop of 8 and 10); the name pencil 36 × 36
  (`app/parent-home.tsx`, hit slop 12); the floating Back button 40 × 40 (`app/webview.tsx`,
  hit slop 12); the scanner close button and the language-screen back arrow
  40 × 40 (`components/LitCoachSection.tsx`,
  `components/LanguageSelect.tsx`); toolbar buttons 44 × 44
  (`app/settings.tsx`, `app/webview.tsx`).

### S8.7 Design system (colour, type, shape)

Every screen takes its colours from `constants/colors.ts` and its fonts
from `constants/theme.ts`; no screen names a font or a brand colour itself.

- **Primary action:** CL Pink fill, white text, 8 px corners. One per screen
  where possible. Text links and ghost buttons are CL Pink text.
- **Secondary action:** white fill, `#8C8584` border, CL Pink text.
- **Selected row or card:** CL Pink border on the pale pink wash `#FBEEF3`.
- **Teal and yellow are fills.** Never text in CL Teal or CL Yellow on
  white, and never white on them: put black on them (the Parent circle on
  the profile screen is CL Teal with a black icon). Teal text uses the dark
  teal `#176560`.
- **Exception (product owner, 2026-11-19):** small icons, the switch "on"
  track and the middle reading-stage bar segment use CL Teal itself on
  white so the app shows the official teal, although it is 2.9:1 there,
  just under the 3:1 the system asks of icons.
- **Secondary text** is `#5C5657`; nothing lighter is used for text.
- **Alerts and destructive actions** use CL Pink; the system has no red.
- **Notices:** pale yellow or pale teal ground with black text.
- **Contrast:** text 4.5:1, control borders and chart marks 3:1 apart from
  the CL Teal exception above (`lib/__tests__/designTokens.test.ts`).
- **Status bar:** dark icons on every light screen; light icons over a
  game (S4).
- Not changed by the restyle: screen layouts and spacing values, the
  launcher icon and splash artwork, the avatars, and the PIN-gated
  Developer section's log viewer.

**Token reference.** Screens currently import only `Colors` and `Fonts`.
`Space`, `Type` and `Radius` are exported for new screens, but no file in
`app/` or `components/` uses them: spacing, type sizes and radii are
written as numbers in each screen's styles.

Colours (`constants/colors.ts`):

| Token | Value | Use |
|-------|-------|-----|
| `primary` | `#AA0050` | CL Pink: primary actions, links |
| `primaryLight` | `#F2C4D8` | selected rows, tags |
| `primaryDark` | `#8A0042` | pressed / hover |
| `primaryDeep` | `#6E0034` | text on `primaryLight`; the "DEV" tag |
| `primaryWash` | `#FBEEF3` | selected-row and callout wash |
| `onPrimary` | `#FFFFFF` | text and icons on `primary` |
| `secondary` | `#2AA8A0` | CL Teal: accent fills, charts (black on it, never white) |
| `secondaryLight` | `#C3E8E5` | info notices, tags |
| `secondaryDark` | `#176560` | teal text; teal fills that carry white |
| `secondaryWash` | `#E8F6F5` | pale teal ground |
| `accent` | `#F4BF3B` | CL Yellow: highlights, badges (black on it, never as text) |
| `accentLight` | `#FAE3A6` | |
| `accentDark` | `#7A5A00` | the only yellow safe for text |
| `accentWash` | `#FEF8E6` | pale yellow ground (the Child half of the profile screen) |
| `background` | `#F6F3F1` | screen ground behind white cards |
| `backgroundDark` | `#1A1718` | |
| `card` | `#FFFFFF` | cards |
| `cardDark` | `#3A3536` | |
| `text` | `#000000` | text |
| `textLight` | `#5C5657` | secondary text |
| `textMuted` | `#5C5657` | captions, metadata |
| `white` | `#FFFFFF` | |
| `black` | `#000000` | |
| `border` | `#D9D4D3` | hairlines, card outlines |
| `borderStrong` | `#8C8584` | control borders |
| `borderLight` | `#F6F3F1` | quiet fills and dividers |
| `success` | `#176560` | "Downloaded" |
| `error` | `#AA0050` | alerts and destructive actions (CL Pink) |
| `ftmStageBeginning` | `#5C5657` | Letters bar, levels 1 to 25 |
| `ftmStageEmergent` | `#2AA8A0` | Letters bar, levels 26 to 75 |
| `ftmStageEarly` | `#AA0050` | Letters bar, levels 76 and up |
| `overlay` | `rgba(0, 0, 0, 0.5)` | dimmed ground behind a popup |
| `light.text` / `light.background` / `light.tint` / `light.tabIconDefault` / `light.tabIconSelected` | `#000000` / `#F6F3F1` / `#AA0050` / `#5C5657` / `#AA0050` | theme block `Colors.light` |

Fonts (`constants/theme.ts` `Fonts`; loaded in `app/_layout.tsx`):

| Token | Face | Use |
|-------|------|-----|
| `heading` | `Montserrat_700Bold` | headings, buttons, eyebrow labels |
| `body` | `FiraSans_400Regular` | body text |
| `bodyMedium` | `FiraSans_500Medium` | |
| `bodySemibold` | `FiraSans_600SemiBold` | |
| `bodyBold` | `FiraSans_700Bold` | |

`Space` (4-point scale): `s1` 4, `s2` 8, `s3` 12, `s4` 16, `s6` 24,
`s8` 32, `s12` 48, `s16` 64.

`Radius`: `sm` 4 (tags, small inputs), `md` 8 (buttons, inputs, cards: the
default), `lg` 16 (large cards, image frames), `pill` 9999 (pills, avatars,
round badges).

`Type`:

| Token | Face | Size / line height |
|-------|------|--------------------|
| `h1` | heading | 36 / 42 |
| `h2` | heading | 28 / 34 |
| `h3` | heading | 22 / 28 |
| `eyebrow` | heading | 14 / 18, letter spacing 0.84, uppercase |
| `bodyLg` | body | 18 / 28 |
| `body` | body | 16 / 24 |
| `small` | body | 14 / 20 |

**Known deviations**

- Corners of 20: the avatar tiles and the Play / Add child button
  (`components/ChooseAvatarPanel.tsx`); game and book icons
  (`components/AppCard.tsx`, `app/parent-home.tsx`).
- Hard-coded colours and system fonts, not `Colors` and `Fonts`:
  `app/+not-found.tsx` (`#AA0050`, system bold) and
  `components/ErrorFallback.tsx` (its own light and dark palette,
  `#AA0050`, system fonts).
- Feather icons instead of Ionicons: `components/ErrorFallback.tsx`.
- The "DEV" tag text names no font (`components/AppCard.tsx`,
  `app/parent-home.tsx`).
- White on CL Yellow: the refresh icon on the offline banner
  (`app/home.tsx`).
- Outlined buttons with a CL Pink border instead of `#8C8584`: "Add my
  Reading Coach" and "Visit code" (`components/LitCoachSection.tsx`). Only the name editor's Cancel
  follows the secondary-action rule.

### S8.8 Interface wording (features doc P4)

`lib/i18n/strings/en.json` holds every word a parent or child reads outside
the Developer section, and is what translators work from. Where a string
quoted elsewhere in this document differs from that file, the file is right.

These rules came out of a full wording pass and apply to **every new or
changed string**, not only to the text as it stands. A change to the UI
text keeps to them; if a screen seems to need a longer or less plain
string, change the design, not the rule. The test in TESTSPEC §3.29 checks
the length limits and the dropped words.

Rules the English follows:

- **Short.** At most two sentences in one string, and no sentence over
  15 words. Buttons, titles and labels (strings that do not end in `.`,
  `?` or `!`) are six words or fewer. Cut words before adding a line.
- **Concise.** One idea per sentence; no filler ("please", "simply",
  "just", "in order to"); no repeating what the title or the button
  already says.
- **Words that translate well.** The English table is what translators
  work from, so:
  - everyday words a parent would use, in their plainest form; no idioms,
    slang, jokes or figures of speech ("you're all set", "hang tight");
  - full, ordinary sentences: subject and verb present, active voice, no
    stacked nouns ("language download status screen");
  - no abbreviations, symbols or ampersands in place of words;
  - every string is a whole phrase or sentence. Never build a sentence by
    joining strings, because word order differs between languages; put
    the changing part in a `{param}` inside one string, and use
    `key_one` / `key_other` for counts;
  - no reference that only works in one culture or one language (puns,
    rhymes, holidays, gendered wording about the parent or child);
  - leave room: a translation is often a third longer than the English,
    so a string must not fill its space in English.
- **Say what to do, not what happened**: "Connect to the internet", not
  "Internet connection required".
- **A parent's words.** "Games and books", never "apps" or "content";
  "picture", never "avatar"; "on this phone", never "pre-loaded"; no
  "onboarding", "synced", "selection" or "slot".
- **One word for one thing.** "Change" (not also switch or replace); "Try
  again" (not also retry); "Back"; "Stop" (not abort).
- **No abbreviations.** "Reading Coach", not "Lit Coach"; "minutes", not
  "min".
- **"Reading Coach" in headings and buttons, "your coach" in sentences.**
- **"Languages"** for the chosen languages; "First language" and "Second
  language" remain only as group titles in Games and books (S6.3).
- **One sentence for every internet problem**: "Connect to the internet and
  try again.", or "Connect to the internet." where a Try again button sits
  directly below.
- **Popups do not name a language**, so the sentence works whatever
  language the screen is in: "Remove languages?", "No internet".
- **Popup titles name the thing; the body does not repeat "Are you sure?"**
  (the Remove this child popup is the one kept as it was).

Text removed from the screens: the "<n> apps available" line on the child's
screen; "last synced" on the no-internet banner; the minutes suffix under
each day ("5", not "5m"); the Pending / Not confirmed / Confirmed tags.

**Known deviations**

- Abbreviated durations are still in the string table and on screen:
  "{n}s", "{n}m" and "{h}h {m}m" in This week › Details (S5.2) and in
  "Played <time>" (S6.2).
- English text a parent can reach that is not in the string table: the
  "None" row in the second-language screen (the Settings row itself uses
  the table); the "development content" accessibility label on a "DEV"
  tile.
- Developer-only English text outside the Developer section, not in the
  string table: the alternative-manifest status lines and the "Alternative
  manifest changed" alert (S1.1); the "Missing or broken assets" alert and
  the web view (S4); the "Usage reporting disabled" alert (S0.7); the
  error-details sheet (S0.5).

---

## S9. Visibility matrix

| Element | Conditions to be visible |
|---------|--------------------------|
| `/onboarding` route | `isOnboarded === false` (an onboarded user on it is sent to `/`) |
| Onboarding spinner "Loading…" | Wizard step is the language screen AND no manifest error AND (`isLoading`; OR waiting for the install referrer, which means no pre-loaded choice with the role `PRIMARY` AND the referrer has not answered AND less than 2 seconds since the wizard mounted, while the pause conditions below do not hold) |
| Onboarding pause ("Please connect to the internet") | Wizard step is the language screen (never `journey`) AND (not loading AND no languages AND no pre-loaded choices; OR not loading AND `isOfflineFallback` AND no pre-loaded choices; OR a manifest error while loading or while waiting for the install referrer; OR a `?manifests=` link is waiting AND the listing failed) |
| Deep-link install screen (`onboarding-deep-link-install`) | A `?manifests=` link, or the link that led to the install, with at least one known ID is being installed |
| Language screen in onboarding | Neither row above applies AND (no exact committed baked `PRIMARY` pre-loaded choice is eligible for auto-entry, or a `?lang=` link language overrides it) |
| Onboarding journey (S1.2) | After a primary language is committed (chosen and downloaded, or preset) or an Android resume into a persisted journey level, until "Play" |
| "Play" / "Add child" button on the picture screen | An avatar is selected; otherwise the "Tap a picture" pill |
| "On this phone" section (language screen) | At least one pre-loaded choice |
| "More languages" section | Server-Free Mode is off AND (at least one language OR the "Connect to the internet" line below is shown) |
| "Connect to the internet to see more languages." line | Server-Free Mode is off AND the last language-list request for the active source failed AND the screen has something to list (otherwise the "No languages on this phone yet" message is shown) |
| "Suggested for you" line | `hideSuggestions === false` AND the shortlist is not empty |
| "See all languages" row | The shortlist is shown AND other languages exist AND it has not been tapped since the screen opened |
| "Alternative manifests" section | **Alternate Manifests** switch on AND Server-Free Mode off AND the ready listing's source equals the active source AND it has at least one entry |
| Alternative-manifest status lines | **Alternate Manifests** switch on AND Server-Free Mode off (which line: S1.1) |
| Language-screen empty line | No row in any section and no top row |
| Download screen (root instance) | `isSettingUpOffline` AND the route is not `/onboarding` |
| Download screen "Stop" | A language change is running (root instance), or the onboarding download |
| Reporting-disabled alert | Native Expo Go only, once per launch; never on web, never for the build flag or config placeholders (log line only) |
| Profile screen content | `isLoading === false` AND `isOnboarded === true` |
| Child grid on the profile screen (S2) | Two or more live children; with exactly one, the single Child button |
| Child avatar on the Child button or a grid spot | That child has an avatar; otherwise the CL Pink `happy` circle |
| Names under avatars (S2.1) | One child: the name is set. Grid: at least one child has a name (unnamed children show a blank line) |
| "Tap to play" hint | Exactly one child |
| Offline banner (child home) | `isOfflineFallback` AND Server-Free Mode off |
| Loading skeleton (child home) | `isLoading` |
| Child-home error view | A manifest error AND not loading |
| Child-home empty state | Not loading AND no child games or books for the active language |
| Wifi badge on a child tile / cloud badge on a parent tile | `!locallyAvailableAppIds.has(appId)` |
| "DEV" tag on a tile | `app.development === true` |
| Floating Back button (WebView) | The orientation has been applied |
| WebView missing-assets alert | **Block Outside Traffic** on AND a game file failed AND not yet shown this session |
| "For parents" section | The active language has a game or book with `user_type` `parent` or `both` |
| Globe button on child home (S3.1) | Two or three languages are chosen |
| Plus button in the Parent home child row (S5.1) | Fewer than four live children |
| This week "Details" / "Hide" | The selected child has any recorded time |
| Second language's Letters and Books rows | `secondaryLanguage !== null` |
| Third language's Letters and Books rows | `tertiaryLanguage !== null` |
| "Add my Reading Coach" button | The phone has no coach |
| Coach card, Send update, Visit code | The phone has a coach |
| "Allow camera" / "Open phone settings" in the scanner | Camera permission not granted; the second once the phone will no longer ask |
| Settings › Language section | Server-Free Mode off, OR at least one pre-loaded choice, OR the first language is a pre-loaded one |
| Language rows greyed on the language screen (S1.1) | Three languages are ticked and the row is not one of them |
| "Continue" / "Save" enabled on the language screen | At least one language is ticked |
| Remove button enabled in Settings › Children (S6.2) | Two or more live children |
| "Add a child from the Parent screen." | Exactly one live child |
| "Removed" list in Settings › Children | At least one removed child |
| "<size> used" in Games and books | Something is downloaded |
| Settings › My Reading Coach section | The phone has a coach |
| Developer contents (every switch and card in S6.5) | Unlocked with the PIN since Settings was opened, and not locked again by tapping the Developer row |
| App log box and its three buttons | Developer unlocked AND "Show app log" tapped |
| Error-details button on the error fallback | Development build |

---

## S10. Change log

- 2026-09-06 — Claude Code — Bump to v1.23: S1.2 Promise row rewritten for the self-hosted, natively played intro video (loading spinner, native controls once playing, offline message, "Try again" fail-soft) replacing the YouTube WebView/iframe embed; gherkin adds online-playback and offline scenarios and reworks the fail-soft scenario.
- 2026-08-25 — Agent — Bump to v1.22: added the shared authenticated-shell delivery banner, unified polling, four delivery states and full progress/identity fields, contributor read-only behavior, truthful fresh-full manual reconciliation, Publish-detail link, and failure retry.
- 2026-08-20 — Replit Agent — Bump to v1.20: added the CMS signed-out/expired-session state, central 401 handling, exact reauthentication copy, and direct Google sign-in action.

- 2026-08-18 — Agent — Bump to v1.19: added S7 (CMS admin Publish tab — the one admin surface this spec now covers): bucket/CDN status table from `/api/admin/static/status` (R2 vs local-filesystem stub labels, CDN-purge configured/not-configured guidance), the "Rebuild CMS bucket artifacts" and staff-only "Publish to PUBLIC bucket" buttons, the 202 background-job model with 2-second status polling (including resumed polling when a job started elsewhere is still running), and the result card (Written/Skipped/Deleted vs Copied/Up to date/Deleted + CDN paths purged, Total, Duration, Error) with finish toast; trace targets bumped to PRD v1.20 / DEVSPEC v2.14.

- 2026-08-10 — Agent — Bump to v1.17: onboarding acquisition documented as a deferred two-phase **download, then verify & finalize** (size/md5 verification, self-heal re-download, HTML patch, completion marker; packs are extracted server-side so there is NO on-device unzip/decompression) — S1 preamble, S1.1 body/footer, S1.2 intro, and S1.3 all reworded; S1.2 journey intro documents read-aloud **single-tap** (tap stops narration and performs the action; module-scope `PrimaryButton`/`DisabledPill` + `useSyncExternalStore` highlight so buttons don't remount during highlights), refines the Promise intro-video (poster → tap-to-play, web iframe vs native `/api/video-embed` WebView with native-origin workaround, fail-soft to poster) and the interactive Commitment choice picker (three tiles, `hard` supportive note, disabled "Tap an answer" → "Continue"); S1.3 Finish setup rewritten around `runContentSetup` two-phase download→finalize, `contentReady` gate, ~0.7 s hold before `markOnboarded()`, and `handleJourneyRetry` "Try again"; new gherkin for single-tap, video fail-soft, and Commitment gating. No CMS/admin-UI section exists in this spec, so the Manifests/Languages tabs were not added here. Trace targets bumped to PRD v1.19 / DEVSPEC v2.12.
- 2026-07-28 — Replit Agent — Bump to v1.16: S6.5 Developer — the "Install Source" label is replaced by the read-only **Install Attribution** card (install source, installer package, referrer status + network with "capturing…" pre-resolution state, `describeCampaign` campaign label, selectable raw referrer string when captured; DEVSPEC §15A.4); trace targets bumped to PRD v1.18 / DEVSPEC v2.10.
- 2026-05-18 — Replit Agent — S1.0 sideload-scan: header title + body now switch between three phases (scanning / detected / importing) instead of staying on the scanning copy during the 30–90 s import; idle-state body moved into the dedicated importing row.
- 2026-05-21 — Replit Agent — S1.0 rewritten: removed scanning + detected phases (on-mount auto-scan retired); the step is now an explicit two-phase prompt (idle ↔ importing) with a skip-confirm Alert and a picker-interrupted breadcrumb scenario; visibility condition updated to `installSource !== 'play'`; "Suggested for you" section documented in S1.1, applied by reference in S1.2 and S6.1; S9 visibility matrix updated to match.
- 2026-05-25 — Replit Agent — Bump to v1.2: S3 home grid documents mixed-engine tiles (FTM + CRWP appear together) and book-tile icons sourced via `scripts/fetch-book-icons.js`; S4 WebView chrome rewritten — native header is now hidden, a floating circular 40 × 40 dp Back button (`rgba(0, 0, 0, 0.45)`, white `arrow-back`, positioned at `insets.top + 8 / insets.left + 12`) replaces the toolbar, StatusBar switches to `light`, and the error / web-fallback views keep the traditional toolbar as an explicit exception.
- 2026-06-30 — Replit Agent — Bump to v1.4: S6.5 Developer adds the **Show Development Content** switch (default OFF; includes unpromoted development-channel content and re-fetches the manifest on toggle — DEVSPEC §6.3/§6.9); S9 visibility matrix adds a row for the new switch (visible only when `developerUnlocked`).
- 2026-06-14 — Replit Agent — Bump to v1.3: S6.5 Developer renames "Analytics Debug" → "Data Sync Debug" (verbose `[CR-Data]` ingest/flush logging), adds the read-only **Data Pipeline** status block (reporting availability, recent ingests, counts) and the one-time-per-launch **reporting-disabled warning** shown only in Expo Go / web; S9 visibility matrix adds rows for the Data Pipeline block and the reporting-disabled warning.
- 2026-07-04 — Replit Agent — Bump to v1.5: onboarding wizard reflows to build-time default-language flow — removed the S1.2 secondary-selection step and the "Step X of 3" counter; S1 preamble documents the `defaultLanguages.config.json` default-primary behavior (default set → picker skipped, auto-download; not set → primary picker only); S1.1 primary reworded ("Choose a language" / "Continue" / import button); S1.3 confirm renumbered to S1.2 with dual manual/auto-onboarding header modes ("Confirm"/"Ready to download" vs "Welcome to Curious Reader"/"Setting up Curious Reader", back chevron hidden on auto path); S8.6 testID example updated to `onboarding-primary-continue`; S9 visibility matrix adds primary-picker and confirm-back-chevron rows.
- 2026-07-04 — Replit Agent — Bump to v1.6: onboarding downloads content in the background behind a new journey. S1 preamble now lists four steps (adds `journey`, the only step with a progress indicator); S1.2 confirm simplified to the manual path only (the auto path now skips both picker and confirm straight to the journey) and its "Download" button now starts a background download and advances to the journey (no inline progress modal); new S1.3 documents the 5-screen journey (Promise, Social Proof, Commitment, Daily Reminder w/ notification permission, Choose Avatar), read-aloud narration with amber per-word highlight, and immediate completion on "Ready to play"; S2 "Child" button now shows the chosen avatar image (fallback `happy` icon); S9 visibility matrix adds journey, journey-dots, confirm-manual-only, and child-avatar rows.
- 2026-07-06 — Replit Agent — Bump to v1.7: container usage reporting consolidated into ONE `user_profiles` record. S6.5 Developer Data Sync Debug caption reworded from "container usage flush" to "container profile flush", and the Data Pipeline **Recent ingests** line notes it now includes the container's own `user_profiles` flushes; trace targets bumped to PRD v1.7 / DEVSPEC v1.8.
- 2026-07-07 — Replit Agent — Bump to v1.8: S6.5 Developer Data Sync Debug now documents that reporting **failures** are always logged (independent of the switch) — the App Log surfaces the concrete Firebase cause `TXN ERR <collection> <code>` (e.g. `firestore/permission-denied`, `firestore/unavailable`) and `AUTH ERR <code>` (e.g. `auth/operation-not-allowed`), making a rules/auth misconfiguration diagnosable on-device; trace target bumped to DEVSPEC v1.9.
- 2026-07-10 — Replit Agent — Bump to v1.9: onboarding aligned to the flowchart — S1.2 confirm ("Ready to download") removed and the picker "Continue" now starts the background download directly (journey renumbered S1.3→S1.2); S1.0 rewritten as the "Load language pack file?" yes/no prompt (buttons "Yes, choose the file" / "No, download content instead", no skip Alert, Yes-path merges into the journey with the import in the background); new S1.3 documents the mandatory "Finish setup" progress screen (live bar for both download and import, error + "Try again", onboarding never marked complete before it finishes); S1 preamble adds the "You need to be online to continue" offline pause; S9 matrix rows updated (confirm removed; offline-pause and Finish-setup rows added).
- 2026-07-13 — Replit Agent — Bump to v1.10: online path no longer downloads during the journey — "Continue"/auto-advance now only records the chosen language and the download + unzip are deferred to the Finish setup screen (S1 preamble, S1.1 footer + gherkin, S1.2 intro, S1.3 acquisition note/progress/error rows + gherkin all reworded away from "background download during the journey"; only a sideload import still runs behind the journey); S1.2 journey table screen 1 (Promise) adds the 1-minute intro video (poster + "Watch 1 min" pill + "See how it works") and screen 3 (Commitment) adds the interactive 👍/🤔/💛 choice with the supportive note; S1.2 intro notes every journey button responds on a single tap; trace targets bumped to PRD v1.9 / DEVSPEC v2.1.

- 2026-07-14 — Replit Agent — Bump to v1.11: face recognition removed — S2 loses the active-profile badge row and its two face-recognition gherkin scenarios (replaced by a single direct Child-entry scenario), S6.4 Profiles section deleted (S6.5 numbering kept), the Face Recognition developer switch and the S9 Profiles-section visibility row removed; S6.5 Block Outside Traffic switch annotated as a diagnostic tool defaulting OFF; S1.2 Promise row notes the intro video is served from the backend `/api/video-embed` page on native with a silent poster fallback; trace targets bumped to PRD v1.10 / DEVSPEC v2.2.
- 2026-07-14 — Replit Agent — Bump to v1.12: S6.5 Developer adds the "Ad Conversion Milestones" block — one read-only row per milestone (all nine, `MILESTONE_DEFS` order) showing "Fired <date>" / "Not fired", plus the destructive-confirm "Reset fired milestones (QA)" action (clears local flags only; sent events not recalled); trace targets bumped to PRD v1.11 / DEVSPEC v2.3 (§5–§15A).
- 2026-07-23 — Replit Agent — Bump to v1.13: new S0.1 documents the parent-engagement notification card (root-mounted full-screen modal on notification tap incl. cold start, cream card + orange badge, foreground banner suppression, `notif-card-speak` offline read-aloud via expo-speech, `notif-card-close`) with two gherkin scenarios; S9 visibility matrix adds the notification-card row; trace targets bumped to PRD v1.13 / DEVSPEC v2.5 (§5–§15B).
- 2026-07-25 — Replit Agent — Bump to v1.14: per-file content delivery wording — online content is now downloaded per file and finalized (checksum verify + patch) with no on-device unzip, so every "download + unzip" phrase is reworded to "download + finalize" (S1 preamble, S1.1 footer, S1.3 acquisition note / Progress / Error rows, and the S1.3 completion gherkin); no layout, copy-table, or flow changes; trace targets bumped to PRD v1.16 / DEVSPEC v2.8 (§5–§15B).
- 2026-07-27 — Replit Agent — Bump to v1.15: sideload/share UI removed with the phone-to-phone feature. S1 preamble rewritten as a two-step wizard (`primary`, `journey`) with the Android mid-flight resume note and the APK-preloaded offline-pause exception; S1.0 sideload-scan deleted; S1.1 footer drops the "Import from another device" button; S1.2/S1.3 reworded away from background bundle imports (Finish setup now notes preloaded-current apps skip their downloads); S6.3 Share row and the entire S7 ShareWizard section deleted; S6.5 App Log share clarified as the RN `Share` API; S9 matrix drops the sideload-scan and Share rows and updates the offline-pause/journey conditions. Trace targets bumped to PRD v1.17 / DEVSPEC v2.9.
- 2026-08-14 — Agent — Bump to v1.18: trace-target sync with DEVSPEC v2.13 (CMS manifest checklist / version notes / retention refresh). Swept for post-2026-08-10 drift: no device-facing surface changed, and per this spec's scope the CMS admin UI (Manifests checklist editor, Upload version-notes fields, Inventory notes editing) remains documented in DEVSPEC §6.9, not here. No section-body changes.
- 2026-08-24 — Agent — Updated onboarding and Settings to the shared manifest-first picker, preloaded-role hydration, exact selection identity, source readiness, Server-Free visibility, and atomic manifest-slot replacement.
- 2026-09-11 — Agent — Bump to v1.24: S6.5 Data Pipeline Reporting line now shows the specific disabled reason from `getReportingDisabledReason()` including "turned off by build flag (EXPO_PUBLIC_FIRESTORE_SYNC=off)"; S9 visibility matrix notes the reporting-disabled warning is never shown for the build flag (log only). Trace target DEVSPEC v2.27.
- 2026-09-24 — Claude Code — Bump to v1.25 (merged over v1.24): telemetry v2 (DEVSPEC §15) — S6.5 Data Pipeline block gains Pending writes, Session outbox depth and lifetime Dropped events rows; Recent ingests caption now covers the container's first-party events instead of `user_profiles` flushes; the reporting-disabled reason set adds "no telemetry config" (placeholder-gated crparent-cms client config) in S6.5 and the S9 visibility matrix.
- 2026-11-15 — Claude Code — Bump to v1.26: ported from `study/world-bank` — new S8.0 copy conventions and string table ("Curious Reader" titles, "Parent" / "Child" roles, "Level X of Y", one-sentence errors with "Try again"); S5 parent-home rows updated (Resources, Overview, This week, Reading progress; stage labels removed).
- 2026-11-16 — Claude Code — Bump to v1.27: multiple learners (PRD R-22) — S2 two-by-two live avatar grid for two to four children with per-child mood; new S5.1 Parent home child row, per-child This week / Reading progress and add-child via the journey's Choose Avatar screen with used avatars hidden; new S6.3 Settings › Children with confirmed removal and last-child guard; S9 visibility rows.
- 2026-11-16 — Claude Code — S2 the child grid is labelled "Child" beneath it; S3 the child home header shows the active child's avatar in place of the book icon.
- 2026-11-19 — Claude Code — Bump to v1.28: new S6.4 Device ID and coach code (R-24) — the Settings QR modal now shows the coach code (device ID plus an offline usage snapshot), drawn larger with a hint line.
- 2026-11-19 — Claude Code — Bump to v1.29: S1 rewritten — onboarding is a language screen (only when none is preset, primary language only) plus a two-screen journey (Daily Reminder, Choose Avatar); S1.1 is now the one shared language screen, also opened full-screen from Settings; removed the Promise, Social Proof and Commitment screens and S1.3 Finish setup.
- 2026-11-19 — Claude Code — Bump to v1.30: visual language baseline replaced with the Curious Learning design system (CL Pink, CL Yellow, CL Teal, Montserrat Bold and Fira Sans as stand-ins for the brand faces, 8/16 px corners); new S8.7 design-system rules; splash ground is white.
- 2026-11-19 — Claude Code — Bump to v1.31: child names (R-25) — S5.1 name with a pencil editor above This week, new S2.1 names under avatars only once set, S6.3 children listed by name, S6.4 "Share children's names" switch and the hint that says whether names are included.
- 2026-11-20 — Claude Code — Bump to v1.32: new S5.3 My Lit Coach (Add my Lit Coach button, coach card with Pending / Not confirmed / Confirmed tag, visit code modal, in-app scanner, add / same / switch alerts); S6.4 loses the QR icon and modal; new S6.4a My Lit Coach in Settings (names switch, Remove my Lit Coach).
- 2026-11-20 — Claude Code — Bump to v1.33: S5.3 gains the Send update button (only with a coach number; Show visit code becomes outlined beside it) and its scenarios.
- 2026-11-20 — Claude Code — Bump to v1.34: S5 loses the Overview language card; new S5.2 child card (This week and Reading progress in one card, tighter day chart, a Letters and a Books row per language, books on a 0 to 240 minute scale); the stage dots under the Letters bar removed; S5.3 buttons side by side and no Scan coach's code once a coach is set; S6.4 Device ID section removed (S6.4a becomes S6.4) and Developer is last.
- 2026-11-20 — Claude Code — Bump to v1.35: push notifications removed — S0.1 notification card removed; S1 onboarding is at most two screens with no permission prompt; S1.2 journey is the Choose Avatar screen alone, without read-aloud, dots or a back button.
- 2026-11-23 — Claude Code — Bump to v1.36: new S8.8 interface wording rules with `en.json` as the source for exact words (Reading Coach, picture, games and books, First and Second language, one internet sentence, popups that name no language); S5.3 and S6.4 rewritten for the simpler coach flow (no pending or confirmed tag, no scan button on the card, one "You already have a coach" popup, remove then add to change, WhatsApp first); S6.1 confirmation wording; S6.2 lists games and books by name only.
- 2026-11-29 — Claude Code — Bump to v1.37: every section checked against the code and rewritten to match: interface text quoted from `en.json`; S0 gains deep links, return from background, coach link, the download screen, error fallback, not-found screen and the reporting-disabled notice; S1–S5 layouts, states and strings corrected; S3.1 Change language popup added; S6 reordered to the screen order (S6.2 Children, S6.3 Games and books) with the full Developer section; S6.6 About and other UI that no longer exists removed; S2.1 moved under S2; S8 gains a token reference and Known deviations lists; S8.8 moved inside S8; S9 visibility matrix rebuilt; S7 marked CMS server.
- 2026-11-29 — Claude Code — Bump to v1.38: S2 the single Child button's avatar mood follows that child's own play; S6.5 quotes the corrected Block Outside Traffic caption ("Default OFF. Turn ON only for testing.").
- 2026-11-29 — Claude Code — Bump to v1.39: S1 first run: a baked first language goes straight to Choose Avatar online and offline, and with none baked a spinner of up to 2 s precedes the language screen with a coach link's language marked; S1.1 "More languages" shown by default; S6.5 Server-Free switch default OFF; S9 rows updated.
- 2026-11-30 — Claude Code — Bump to v1.40: removed S7 (with S7.0a and S7.0), which described the CMS admin site of the source repository `tinsleygalyean/Curious-Learning-Deploy`, leaving the headings with a removal note, and brought the trace targets up to PRD v1.38 and DEVSPEC v2.58.
- 2026-11-30 — Claude Code — Bump to v1.41: S8.8 now says its wording rules apply to every new or changed string and adds rules for short, concise text in words that translate well (at most two sentences of 15 words, labels of six words or fewer, no idioms, no strings joined into sentences, room for longer translations), and no longer lists `enrol.*`, `common.continue` and `common.skip` as unused keys, because they were removed from all seven string tables; no screen changed.
- 2026-12-02 — Claude Code — v1.41: shortened the Status line to the current version and its latest note, as `CLAUDE.md` now requires; the earlier notes are in this change log; nothing else changed.
- 2026-12-17 — Claude — Bump to v1.42: S1.1 "More languages" shows the line "Connect to the internet to see more languages." while the language list cannot be fetched, and S9 gains its visibility row and widens the "More languages" row; agreed with Tinsley (issue 4).
- 2026-12-21 — Ashwin Nair — Bump to v1.43: S1 adds the `?manifests=` link that installs up to three languages without the language screen, and the offline pause now reads "Please connect to the internet", adds "We will carry on when you are connected." and goes by itself when the internet returns; S1.1 states the shortlist order (phone language, then region or country); S3.1, S5, S6.1, S8.8 and S9 add the third language (issues 52–57).
- 2026-12-21 — Ashwin Nair — Bump to v1.44: S1.1 becomes one tick list for up to three languages with Continue (onboarding) or Save (Settings) and no download question when online; S6.1 replaces the First, Second and Third language rows with one Languages row and a "Your child plays in" choice; S3, S3.1 and S5 drop the globe button, the Change language popup and the language pill, so only the parent switches language.
- 2026-12-21 — Ashwin Nair — Bump to v1.45: S0.4 adds the line "Language <x> of <n>: <name>" while languages install (onboarding, `?manifests=` link and Settings Save) and labels the count "Games and books: <x> of <n>"; S1.1 lists the chosen languages first in the Settings sheet under "Your languages" and reads the country from a Region the parent chose before the time zone.
- 2026-12-23 — Ashwin Nair — Bump to v1.46: S3 and S3.1 bring back the globe button and the "Change language" popup, listing up to three languages and changing only that child's language; S6.1 "Your child plays in" shows one set of language buttons per child; S9 rows updated.
- 2026-12-23 — Ashwin Nair — Bump to v1.47: S0.2 says the return from the background closes every other screen, an open game included, with a new scenario; trace target DEVSPEC v2.78.
- 2026-12-28 — Ashwin Nair — Bump to v1.48: S6.1 loses the "Your child plays in" buttons and their scenario, S3.1 makes the globe the only place to change a child's language, S8.8 and S9 drop the caption, and the language rows in S1.1 and S6.1 use the globe icon (issue 99).
- 2026-12-28 — Ashwin Nair — Bump to v1.49: S0.3 says a coach link acts once, with two scenarios: a removed coach does not come back, and the link tapped last counts (issue 26).
- 2026-12-28 — Ashwin Nair — Bump to v1.50: S1 says the Google Play build has no baked first language and opens at the language screen (issue 60).
- 2026-12-29 — Ashwin Nair — Bump to v1.51: S0.1 says which app an https link and a custom-scheme link open, with and without 1.2.0 on the phone, and S0.3 and S1 name the https form of the coach link and the language link (issue 61).
- 2026-12-30 — Ashwin Nair — Bump to v1.52: the suggested languages shortlist shows up to 12 rows instead of 10, so all 11 South African languages fit (issue 91).
- 2026-12-31 — Ashwin Nair — Bump to v1.53: new S0.8 lists the popups of a language link on a phone that is already set up, S0.1 describes the landing page's wording, and S1 also skips the language screen for a link that led to a Play Store install (issue 89).
