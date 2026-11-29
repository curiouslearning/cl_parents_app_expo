# Android offline icon and source-isolation certification

This is the runnable companion to
[`task-226-claude-android-device-handoff.md`](../handoff/device-validation/task-226-claude-android-device-handoff.md).
It covers all six scenarios without replacing the required physical-device
judgement with mocks or an emulator.

## Prerequisites

- A physical Android device with USB debugging, automatic time, and at least
  1 GB free; exactly one authorized device must appear in `adb devices`.
- A locally installed APK built with the EAS `preview-debuggable` profile.
- Developer PIN and the intended PUBLIC/CMS QA endpoints.
- The collision fixture seeded and fully published according to
  [`qa-public-cms-collision-fixture.md`](../qa-public-cms-collision-fixture.md).
  Keep seed integrity, completed publish status, endpoint responses, icon
  captures, and hashes. A publish `202` is not completion.

Build and install:

```bash
npm ci
npm test -- --runInBand
npm run typecheck
eas build --platform android --profile preview-debuggable --local --non-interactive
adb install -r /absolute/path/to/build.apk
```

## Run

```bash
ANDROID_QA_APK=/absolute/path/to/build.apk \
ANDROID_QA_EVIDENCE_DIR=evidence-android-offline \
npm run qa:android:offline
```

The runner preserves app data between scenarios, except for the required clear
at the start of scenario 1. At each prompt, put the app on the requested screen.
It then captures a screenshot, airplane-mode state, private-file inventory and SHA-256 listing,
replacement-backup listing, full logcat, `LOAD_END` lines, and
`ManifestSwitch` lines. Where the
Developer QA card exposes a raw slot snapshot or journal, paste its exact value
and end input with Ctrl-D.

The app emits known local content loads to logcat as
`[OfflineQA] event=local-load-end` with the complete `file://` URI, so the
report records an observed URI rather than an inferred or truncated path.
Remote and unrelated file URLs are excluded from this channel to avoid logging
credentials or private paths.

At the end of each scenario, record PASS, FAIL, or BLOCKED and a required review
reason. PASS means you visually confirmed every criterion printed by the
runner. BLOCKED is only for a named external prerequisite; product failures are
FAIL. A BLOCKED review must classify that prerequisite as device, credentials,
fixture, or build service. The validator will never infer visual correctness
merely because a PNG exists, and failed `adb run-as` collections are rejected
rather than preserved as evidence.

Before validating, replace every `UNAVAILABLE` line in
`prerequisites/*.txt` with the named evidence. This makes missing devices,
credentials, fixture publication, endpoint/hash checks, or build service
results visible as **BLOCKED**, rather than silently skipped.

Scenarios can be resumed individually while preserving the same evidence path:

```bash
ANDROID_QA_EVIDENCE_DIR=evidence-android-offline \
  ./scripts/android-offline-certify.sh 03
```

Ad-hoc evidence can be added without running a scenario:

```bash
ANDROID_QA_EVIDENCE_DIR=evidence-android-offline \
  ./scripts/android-offline-certify.sh capture 03-collision extra-inventory
```

## Validate and report

```bash
ANDROID_QA_EVIDENCE_DIR=evidence-android-offline npm run qa:android:offline:validate
```

The validator writes `report.json` for CI/release tooling and `README.txt` for
the evidence archive. Every scenario is reported as:

- **PASS** only when the tester's visual/behavioral review is PASS and its
  required screenshots, inventory/hash captures,
  snapshots/journals, scoped roots or exact `LOAD_END` URI classes, and required
  recovery events are present.
- **FAIL** when scenario evidence proves a required item is missing or the
  recovery journal/backup was not reclaimed.
- **BLOCKED** only when all scenario evidence is complete but an explicitly
  named external prerequisite remains unavailable.
- **NOT_RUN** when the scenario directory does not exist.

Screenshots require human review for correct icons, blue/burgundy fixture
screens, inventory labels, and playable state. The per-scenario review is
included in validation; never enter PASS if the visual content is wrong. The
canonical six scenario PASS/FAIL criteria remain those in the task-226 handoff.