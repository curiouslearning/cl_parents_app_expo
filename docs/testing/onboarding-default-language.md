# Manual test: preset-language onboarding

Covers fresh-install onboarding with and without a build-time preloaded
primary manifest. The preload roles are set in `defaultLanguages.config.json`
(read by `lib/defaultLanguages.ts`) and baked into the APK by
`scripts/bake-bundled-content.ts`.

Automated coverage is limited to the configuration and the baked metadata:
`lib/__tests__/defaultLanguages.test.ts` (the shipped config is English from
PUBLIC as the only assigned manifest; deep-link language matching),
`bakerHelpers.test.ts` and `bundledMeta.test.ts` (TESTSPEC §3.15, §3.16). The
screens are checked by hand, because the client test suite runs in plain Node
and cannot render them. These scenarios are the same checks as TESTSPEC §10.1;
record results there.

## Preconditions

- An Android release build (`eas build --platform android --profile preview --local`).
- A fresh install, or the app's data cleared, so onboarding starts from the top.

## Scenario A: preset primary language, baked into the APK

Config: the shipped one (`primaryPreloadedManifest` is `"English"` from
`PUBLIC`). Turn airplane mode on before the first launch.

Expected:

- No "Connect to the internet" pause and no language screen.
- The only onboarding screen is Choose Avatar. There are no progress dots and
  no permission prompt.
- Tapping an avatar shows "Ready to play", which opens the profile screen.
- Nothing is downloaded.

## Scenario B: no preset primary language

Config: set `primaryPreloadedManifest` to `null`, rerun
`npx tsx scripts/bake-bundled-content.ts` and rebuild.

Expected:

- The language screen ("Choose a language") is shown first, after the
  "Loading…" spinner, which lasts until the Play Store has answered and at
  most 2 seconds. It has no Continue button, no second-language choice and
  no "None" row.
- Tapping a language that is not on the phone asks "Download this language?".
  Download shows the "Getting ready" overlay and then Choose Avatar. Cancel
  stays on the language screen.
- Offline, the same tap says an internet connection is needed.
- With no connection and nothing preloaded, the "Connect to the internet"
  pause appears instead of the language screen.

## Scenario C: opened from a link with `?lang=`

Expected: the language screen is shown first even when a primary language is
preset (TESTSPEC §10.1).

## No longer part of onboarding

Earlier versions of this document described a sideload-scan step, a confirm
step with a Download button, an automatic "Setting up Curious Reader" download
screen, a `resolveDefaultLanguages` function and the
`defaultPrimaryLanguage` / `defaultSecondaryLanguage` config keys. None of
these exist in the app now.
