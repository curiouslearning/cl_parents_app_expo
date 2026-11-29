# Onboarding & Content Delivery

First launch shows `app/onboarding.tsx`, a two-step machine (`primary`,
`journey`) of at most two screens (the language screen and Choose Avatar) —
there is no confirm step and no
secondary language choice during onboarding.

- **Language screen** — shown only when no valid build-time
  preloaded-manifest primary role is configured (a deep-link `?lang=`
  overrides the configured preload). It is `components/LanguageSelect.tsx`,
  the same screen Settings opens to change the primary or secondary
  language, built on the shared manifest-picker model
  (`lib/manifestPicker.ts`): preloaded manifest cards are selectable even
  offline; live language manifests and (behind the Alternate Manifests
  toggle) `other`-type manifests require a ready listing from the active
  source. Tapping a language that is not preloaded confirms and runs the
  download behind a progress overlay; the journey starts when it finishes.
- **1-screen journey** (`components/OnboardingJourney.tsx`): Choose Avatar
  (the first child). No permission prompt and no read-aloud; the reminder
  screen went with push notifications (2026-11-20).
  "Ready to play" calls `markOnboarded()` and opens the profile screen.
  The earlier Promise (intro video), Social Proof, Commitment and Finish
  setup screens were removed in November 2026.
- **Mid-flight resume (Android):** the wizard persists its position in
  `@cr_onboarding_level_v1` (`primary` or `avatar`); a remount after a
  reclaimed app process resumes at the persisted step rather than
  restarting.
- **Offline gate & preloaded exception:** while the wizard would show the
  picker and the manifest is only available from the offline fallback, a
  full-screen "Connect to the internet" pause is shown (nothing
  persisted; relaunch restarts the flow). **Exception:** when the configured
  preloaded primary manifest is fully baked into the APK and current,
  onboarding proceeds entirely offline with nothing to download.
- Completion is re-validated on boot: if the primary selection's apps have
  no sentinels on disk, `isOnboarded` is reset and the wizard re-runs.
- Settings later reuses the same atomic manifest-slot replacement flow when
  the parent changes the Primary or Secondary slot (OfflineSetup modal +
  fail-fast error reporting); the OfflineSetup modal is suppressed on the
  onboarding route (the language download renders its own progress overlay).

See DEVSPEC §5 for the full state machine and UISPEC S1 for the screens.

## Install source detection (Android)

`modules/installed-app` exposes `getInstallSource()` which calls
`PackageManager.getInstallSourceInfo()` (API 30+, with `getInstallerPackageName`
fallback) and classifies the result into `'play' | 'sideload' | 'unknown'`.
Play Store installers (`com.android.vending`, `com.google.android.feedback`)
classify as `'play'`; everything else (null, file managers, browsers,
QuickShare, adb) classifies as `'sideload'`. iOS / web / missing native
module returns `'unknown'`.

`AppContext` reads this once at boot and exposes `installSource` on the
context value. No persistence — it's cheap and re-derived on every cold
start. It is used for diagnostics/attribution only; onboarding always
starts on the `'primary'` step regardless of install source.
