# Curious Reader parent app

The Curious Reader parent app for Android (Expo / React Native). A parent
installs it, picks a language and an avatar for each child, and the children
play Curious Learning's reading games and books inside it, online or offline.

This repository holds the app only. It was started on 2026-11-29 from
`tinsleygalyean/Curious-Learning-Deploy` at commit `bf968ca` (app version
2.0.0, Android versionCode 6), which held the app and its content management
server together. The files were copied without their git history.
`docs/parent-app-extraction.md` is the hand-over guide that lists what was
taken, what was left, and what must not change.

The content server is a separate system. The app reads content from it over
plain HTTP; the full list of URLs and fields is in `docs/specs/DEVSPEC.md`
section 14.4.

## Set up

You need Node 20.19.4 exactly. The npm scripts switch to it through nvm, so
install nvm first (https://github.com/nvm-sh/nvm), then:

```bash
nvm install
npm ci
npm run verify:lockfile
npm run verify:install
```

## Commands

| Task | Command |
|---|---|
| Unit tests | `npm test` |
| Typecheck | `npm run typecheck` |
| Lint | `npm run lint` |
| Run the app on a phone with Expo Go | `npm run expo:dev:local` |

Without nvm, and with Node 20.19.4 already active, the tests run with
`node ./node_modules/jest/bin/jest.js --config jest.config.js --runInBand`.

All automated tests are unit tests of `lib/`. Screens are checked by hand on
a device; the checklist is `docs/specs/TESTSPEC.md` section 10.

## Builds

Builds are made with EAS from the `curiouslearning` Expo account, using the
project id in `app.json`. That project holds the Android upload signing key,
so a build from any other project cannot update the app already on phones.

- `google-services.json` is not in git. The `eas-build-pre-install` script
  writes it from the `GOOGLE_SERVICES_JSON` environment variable on the
  builder.
- The three content-server addresses are set per profile in `eas.json`.
- The next release must use an Android `versionCode` above 6.

## What must not change

A phone with version 1.2.0 or 2.0.0 keeps its children, progress, downloaded
content and reporting identity only if these stay as they are:

- Android package `org.curiouslearningparent.app` and the signing key.
- The storage keys and value shapes in `docs/specs/DEVSPEC.md` section 3.
- The on-disk layout under `cr-offline/`.
- The Firebase projects, collections and document ids in DEVSPEC section 15.
- The coach code format (`CRP1`) and the coach link format.
- The deep-link scheme `curiouslearningparent`.

## Documentation

`docs/specs/` holds the four specifications (`PRD.md`, `DEVSPEC.md`,
`UISPEC.md`, `TESTSPEC.md`). They are the source of truth for how the app
behaves, and a change to behaviour updates them in the same pull request.
The sections that described the CMS server of the source repository were
removed on 2026-11-30; each heading remains with a one-line note, so section
numbers cited elsewhere still resolve. What the app needs from a content
server is DEVSPEC §14.4.

## Differences from the source repository

- The game and book pack ZIPs (466 MB) were not copied. The test that read
  them, `lib/__tests__/crwpPackImageRefs.test.ts`, was removed with them; that
  check belongs where the packs are built. `npm run crwp:image-baseline`,
  `scripts/build-manifest.js` and `scripts/extract-ftm-level-caps.py` need the
  ZIPs in `assets/standalone-games/` to run.
- The reporting backend (`scripts/telemetry/`, `firestore.rules`,
  `firestore.main.rules`, `scripts/verify-firestore.mjs`,
  `scripts/check-reported-data.mjs`) was copied. The two scripts are run
  directly with `node`; they use your gcloud login.

## Known gaps

- The Facebook SDK `appID` and `clientToken` in `app.json` are placeholders,
  so that SDK does not start.
- `EXPO_PUBLIC_META_INSTALL_REFERRER_DECRYPTION_KEY` is set in no `eas.json`
  profile, so Meta install referrers are recorded undecrypted.
- `app.json` names `./GoogleService-Info.plist` for iOS, but no iOS build has
  been made from this code.
- `eas.json` reads the Play service-account key for `eas submit` from
  `../../secure/play-service-account.json`, outside the repository.

## Licence

MIT. See `LICENSE`.
