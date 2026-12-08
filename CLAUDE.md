# Curious Reader parent app

Expo / React Native app for Android. Read `README.md` for setup and builds;
`docs/specs/` is the source of truth for behaviour, and a change to
behaviour updates it in the same branch (see "Spec-driven workflow" at the
end of this file). This repository is public: never commit a secret, a key
file or `google-services.json`.

## Local setup

- Node 20.19.4 (`.nvmrc`), `npm ci`, then `npm run verify:lockfile && npm run verify:install`.
- The npm scripts for tests, typecheck, verify and `expo:dev:local` switch to
  the pinned Node themselves through `scripts/ensure-node.sh` (needs nvm).
  Agents: every Bash tool call is a fresh shell, so an earlier `nvm use` does
  not carry over; prefix ad-hoc node commands with `scripts/ensure-node.sh -- `.
- The lockfile must resolve only from `registry.npmjs.org`
  (`npm run verify:lockfile`).

## Commands

| Task | Command |
|---|---|
| Unit tests | `npm test` |
| Typecheck / lint | `npm run typecheck`, `npm run lint` |
| Run the app locally | `npm run expo:dev:local` (Metro on 8081, LAN mode, pointed at the production content hosts); scan the QR with Expo Go |

## Conventions that matter

- The contract with the content server is `docs/specs/DEVSPEC.md` §14.4. The
  three host values are set per profile in `eas.json`.
- Do not change the Android package id, the EAS project, the deep-link
  scheme, any storage key or value shape in DEVSPEC §3, or the `cr-offline/`
  layout. Phones that already have the app depend on them
  (`docs/parent-app-extraction.md` section 6).
- Usage reporting is split by build type (DEVSPEC §15.0). Main builds report
  to Firebase project `curious-reader-parent` (collections `summary_v2` /
  `sessions_v2`, rules file `firestore.main.rules`). Study builds report to
  `crparent-cms` (collections `summary_data` / `user_sessions_data`, rules
  file `firestore.rules`). Never publish one rules file to the other project,
  and never tighten the older `summary_data` / `user_sessions_data` /
  `user_profiles` rules in `curious-reader-parent`: the published 1.2.0 app
  depends on them. `EXPO_PUBLIC_FIRESTORE_SYNC=off` in an `eas.json` profile
  turns reporting off for that build.
- The pack ZIPs are not in this repository (see `README.md`).

## Spec-driven workflow (SDAD)

The four spec documents under `docs/specs/` (`PRD.md`, `DEVSPEC.md`,
`UISPEC.md`, `TESTSPEC.md`) are the source of truth for product behavior.

- **Before a task that changes behaviour:** Read the relevant sections of
  the four specs first. Treat them as authoritative — if a request conflicts with the
  specs, surface the conflict before coding.
- **Before opening any pull request:** bring the specs up to date as part
  of the same branch — never leave spec updates for a follow-up task. For
  every spec the change affects:
  1. Updates each affected spec's `**Status:**` line and
     `**Last updated:**` date at the top.
  2. Edits the body of the spec to reflect the new behavior (adds,
     removes, or rewrites sections as needed — no drift left behind).
  3. Appends one line to the change log at the bottom of each altered
     spec in the exact format:
     `- 2026-MM-DD — <author> — <one-sentence description of change>`
- **In the pull request description (and the final message):** Return a summary listing
  every change made, grouped by spec, with two sub-lists per spec:
  **Added** and **Removed** (use "Changed" only if a rewrite isn't a
  clean add/remove). Include the change-log line written to each spec.
- Specs that were not touched by the task should be explicitly called
  out as "unchanged" in the summary so the user can confirm nothing
  was missed.
- Keep each spec's `**Status:**` line to the current version number and
  one short note about the latest change. Do not carry earlier versions'
  notes forward in it; history belongs in the change log.
- Background: Spec-Driven AI Development (SDAD),
  https://medium.com/@guruduth.banavar/spec-driven-ai-development-engineering-discipline-for-the-ai-coding-era-22a678067b1c

## Spec Kit (optional)

GitHub Spec Kit (`specify` CLI, `/speckit.*` commands) may be used for larger
features. It is a way to plan a change, not a second source of truth.

- Spec Kit keeps its files in `.specify/` (templates, scripts and
  `memory/constitution.md`) and one folder per feature in
  `specs/<NNN-feature-name>/` (`spec.md`, `plan.md`, `tasks.md`). These are
  separate from `docs/specs/`; do not move or rename the four specs.
- Product behaviour lives only in `docs/specs/`. A feature's
  `specs/<NNN-feature-name>/` files are working notes for that feature:
  before opening the pull request, fold what was decided into the affected
  `docs/specs/` documents and follow the pull-request rules above.
- `/speckit.specify`, `/speckit.clarify` and `/speckit.plan` start from the
  relevant sections of `docs/specs/`, and the plan respects "Conventions that
  matter" above (the do-not-change list, the Firebase split, no secrets).
- The constitution points to this file and `docs/specs/` instead of
  restating them. If the constitution, a Spec Kit file or a Spec Kit command
  disagrees with this file or `docs/specs/`, this file and `docs/specs/` win;
  surface the conflict.
- `/speckit.analyze` is a useful check before `/speckit.implement`. Spec Kit's
  numbered branch names are fine for local work; push under the repo's usual
  `feat/…`, `fix/…`, `chore/…` or `docs/…` names.
- Small fixes do not need Spec Kit; use the workflow above directly.
