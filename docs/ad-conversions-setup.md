# Ad-campaign conversion tracking — one-time dashboard setup

The app reports nine play milestones to **Firebase Analytics** (for Google Ads)
and to the **Facebook SDK** (for Meta campaigns). Each milestone fires exactly
once per install, survives restarts, and both SDKs queue events offline and
deliver when the device reconnects. In Expo Go / web the layer is inert.

**No advertising identifiers.** The app declares "appeals to children" on both
stores, so no persistent advertising identifier (IDFA / AAID) is ever collected
or transmitted. Concretely:

- iOS never shows the App Tracking Transparency prompt and never reads the
  IDFA.
- Every Meta event is sent under Meta's **Limited Data Use** flag with
  advertiser-ID collection forced off.
- The Android build blocks `com.google.android.gms.permission.AD_ID`, so the
  AAID is unreadable.
- Attribution instead relies on **Google Ads modeled conversions** (via
  Firebase) and **SKAdNetwork conversion values** on iOS — both aggregated and
  identifier-free. The campaign-side setup below is designed around that.

## Milestone events

| Event name | Fires when |
| --- | --- |
| `begin_play` | first time a game is opened |
| `ftm_level_1_complete` | Feed The Monster progress reaches level 1 |
| `play_10_min` | 10 minutes cumulative play time |
| `play_sessions_3` | 3 total app sessions |
| `play_1_hour` | 1 hour cumulative play time |
| `habit_4_days_week` | at least 5 minutes of play on 4 days within any 7 consecutive days |
| `play_3_hours` | 3 hours cumulative play time |
| `play_10_hours` | 10 hours cumulative play time |
| `ftm_level_25` | Feed The Monster progress reaches level 25 |

QA: Settings → Developer (PIN) → **Ad Conversion Milestones** lists each
milestone's fired/not-fired state, with a reset button for re-testing.

## Google Ads (via Firebase) — dashboard steps, no code

The app already ships React Native Firebase; milestones are logged as Firebase
Analytics events automatically in native builds. To use them as Google Ads
conversions:

1. In the [Firebase console](https://console.firebase.google.com) →
   project **curious-reader-parent** → Project settings → **Integrations** →
   link **Google Ads** (sign in with the account that owns the campaigns).
2. In Firebase → Analytics → **Events**, wait for the milestone events to
   appear (they show up after the first devices report them), then toggle
   **Mark as conversion** (or add them under *Key events*) for each of the
   nine event names above.
3. In Google Ads → Tools → **Conversions** → **+ New conversion action** →
   **Import** → *Google Analytics 4 properties (Firebase)* → select the
   milestone events to import.
4. In the campaign settings, choose which imported conversions the campaign
   should optimise for (e.g. `play_10_min` for quality-install bidding).

### Modeled conversions (no device identifiers)

Because the app never collects the AAID/IDFA, Google Ads cannot do
device-level matching. Conversion actions imported from Firebase are measured
via Google's **modeled conversions** — aggregate, privacy-preserving estimates
that Google computes automatically. Operator notes:

1. When creating each conversion action (step 3 above), leave the default
   attribution ("Data-driven" where offered) — modeling is applied
   automatically; there is nothing extra to enable.
2. Expect the Conversions column to carry a "includes modeled conversions"
   footnote and slightly delayed/duplicated-looking early numbers — this is
   normal for modeled reporting.
3. On iOS campaigns, Google Ads also consumes the app's SKAdNetwork postbacks
   (the app registers Google's ad-network ID `cstr6suwn9.skadnetwork`); no
   dashboard step is required beyond running an App campaign for the app.

Notes:
- Attribution works for store installs only (App Store / Google Play);
  sideloaded APKs cannot be attributed.
- Events can take up to 24 h to appear in the Firebase Events list.

## Facebook / Meta — registration + config values

Milestones are logged as Facebook App Events. This requires a Meta app
registration and two config values baked into the native build:

1. In [Meta for Developers](https://developers.facebook.com) create (or reuse)
   an app of type **Business**, and add both platforms:
   - iOS: bundle ID `org.curiouslearningparent.app`
   - Android: package `org.curiouslearningparent.app` (plus the release key
     hashes from the signing keystore).
2. Collect two values from the app's dashboard:
   - **App ID** (Settings → Basic)
   - **Client Token** (Settings → Advanced → Security → Client token)
3. Put them in `app.json` under the `react-native-fbsdk-next` plugin entry,
   replacing the placeholders:
   - `appID`: the App ID
   - `clientToken`: the Client Token
   - `scheme`: `fb<App ID>` (e.g. `fb1234567890`)
   While `appID` is still the `0000000000000000` placeholder the app skips
   Facebook SDK initialisation entirely, so builds without campaign
   credentials never contact Meta.
   > Note: both values are build-time native config — they are compiled into
   > Info.plist / AndroidManifest and are not secret in the shipped binary
   > (the Client Token is explicitly a *client* credential). They cannot be
   > injected from a secret store at build time because `app.json` is static; edit the file
   > directly when campaigns are set up.
4. Rebuild the app (new native build required — an EAS build).
5. In Meta **Events Manager**, verify the custom events arrive (use the Test
   Events tab with a device build), then set up the campaigns per the next
   section.

### Value-based App Event Optimization (AEO) across the nine milestones

All Meta events from this app are Limited-Data-Use-flagged and carry no
IDFA/AAID, so campaigns should optimise on the milestone events themselves
rather than identifier-based audiences:

1. In **Events Manager → the app → App Events**, confirm all nine milestone
   events are listed after test devices report them.
2. In **Ads Manager**, create App Promotion campaigns with performance goal
   **App Events** (AEO) and pick the milestone that matches the campaign's
   depth goal — e.g. `play_10_min` for quality installs, `habit_4_days_week`
   or `play_3_hours` for retention-focused campaigns. Treat the nine events
   as an escalating value ladder: deeper milestones = higher-value users.
3. For iOS campaigns, in **Events Manager → the app → Settings → SKAdNetwork
   (Aggregated Event Measurement)**, configure the conversion-value schema to
   mirror the app's built-in mapping (fine value = funnel depth):
   `1 begin_play · 2 ftm_level_1_complete · 3 play_10_min ·
   4 play_sessions_3 · 5 play_1_hour · 6 habit_4_days_week ·
   7 play_3_hours · 8 play_10_hours · 9 ftm_level_25`
   (coarse: 1–3 low, 4–6 medium, 7–9 high). Rank the events in that priority
   order so Meta decodes postback values back into the right events.
4. Do NOT enable Advanced Matching or any identifier-based feature — the app
   sends no identifiers and every event is LDU-flagged by design.

### iOS attribution: SKAdNetwork instead of ATT/IDFA

The app never shows the App Tracking Transparency prompt and never reads the
IDFA. iOS install attribution comes from **SKAdNetwork postbacks**: the app
registers Meta's and Google's ad-network IDs in its Info.plist and updates the
postback conversion value whenever a milestone fires (monotonically, per the
schema above). Postbacks are aggregated by Apple and carry no device
identifier.

## What is NOT included (by design)

- Server-side Meta Conversions API or Google Ads API uploads.
- Web-platform tracking.
- Any automatic campaign/dashboard configuration — the steps above are manual.

## Change log

- 2026-07-23 — Replit Agent — Meta registration section updated to the renamed bundle identifier / Android package `org.curiouslearningparent.app`.
