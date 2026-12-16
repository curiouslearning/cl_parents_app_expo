# Making this repository public: checklist

Prepared on 2026-12-14 for issue #46, following the team's five-step
guidance for public repositories. Going public is hard to undo once someone
has cloned the repository, so every box below is ticked **before** the
visibility switch. "Repo" items are done in this branch; "Admin" items need
an organisation admin in GitHub settings.

## 1. Full-history secret scan

- [x] `gitleaks git --log-opts="--all" .` (gitleaks 8.21.2) over every
      commit on every branch: 27 commits, 2 matches, both checked by hand.
  - `lib/crEvents/telemetryConfig.ts`: Firebase **client** API key for
    `crparent-cms`. Ships inside every APK; not a secret.
  - `bundled-content/engines/crwp/crwebplayer.js`: Firebase **client** web
    config (project `ftm-b9d99`) inside the bundled web player. Not a secret.
  - Both are allow-listed in `.gitleaks.toml`, so a re-run reports
    "no leaks found". Any new match must be checked by hand.
- [x] `google-services.json`, keystores, `.env` and service-account files:
      never committed in any commit (git-ignored). The six tracked
      `scripts/telemetry/**/*.env` files hold only BigQuery extension
      settings (region, dataset and collection names), no credentials.
- [x] Phone numbers in `lib/__tests__/` are made-up test values.
- [ ] Admin, recommended: in Google Cloud, restrict both client API keys
      (Android app / HTTP referrer and the Firebase APIs only).

## 2. What else becomes public

- [x] Commit author emails: only `@sutara.org`, `@curiouslearning.org` and
      `noreply` addresses; no personal addresses, so no history rewrite.
- [x] Actions logs: 27 runs, all of `portable-test.yml`, which uses no
      secrets (install, tests, typecheck only).
- [ ] Admin: read through open and closed issues and PRs (including
      comments) for anything that should stay private. Issue #46 itself
      becomes public: it describes the Firestore rules below.
- [x] Issue #46: the 1.2.0 collections in `curious-reader-parent` no longer
      allow delete (`firestore.main.rules`, DEVSPEC §15.7). Reads stay open
      until 1.2.0 is retired, as an accepted risk.
- [x] `firestore.main.rules` published to `curious-reader-parent` only
      (2026-12-15 08:39 UTC; the repository had gone public the day before).
      Live rules checked identical to the repository file. Rollback steps are
      in `scripts/telemetry/firebase-main/README.md`.
- [x] TESTSPEC §10.8: 1.2.0 still reports after the change. Passed
      2026-12-15 on a Play Store 1.2.0 Redmi Note 6 Pro (FTM level and The
      Lost Doll reached its `user_profiles` record), and BigQuery shows the
      usual write rate from other 1.2.0 installs.

### Issue #46 "to decide and do" (status 2026-12-14)

- [x] How many 1.2.0 installs still report: BigQuery `firestore_export`
      changelogs (export started 2026-11-17) show 614 `user_profiles`
      documents and 575 devices writing `user_sessions_data` in the last
      7 days. 1.2.0 is in active use, so locking now would cut off live
      reporting.
- [x] Decision: option 2, "narrow now" (delete denied, reads open).
      Evidence that 1.2.0 never deletes: the only DELETE in either changelog
      is the `setup-test-1` pipeline check from 2026-11-17.
- [ ] Set a retirement date for 1.2.0 (team decision; depends on a Play
      Store release from this repository).
- [x] Retirement plan: full lock after 1.2.0 is retired (approved
      2026-12-15). About 590 1.2.0 installs reported in the last 7 days,
      100 to 140 a day, with no sign of tailing off.
- [ ] Before the later lock (separate step): `analytics.legacy_profiles` has 21,370 rows
      for 21,378 profile documents (the gap is writes since the last
      nightly run), and `user_sessions_data` is streamed. **`summary_data`
      has no BigQuery export in `curious-reader-parent`**: add one, or
      accept losing that history, before locking.
- [x] Rules changed in `firestore.main.rules`, DEVSPEC §15.7 and
      `CLAUDE.md` updated in the same branch; published to
      `curious-reader-parent` only on 2026-12-15.
- [x] Check reporting from a 1.2.0 phone (TESTSPEC §10.8): passed
      2026-12-15.
- [ ] Record the decision as a comment on issue #46.

## 3. Before flipping the switch

- [x] Licence: `LICENSE` (MIT, Curious Learning) is already present.
- [x] `SECURITY.md`: tells people to report privately, not in an issue.
- [x] Workflows: `portable-test.yml` runs on `pull_request` (not
      `pull_request_target`), with `permissions: contents: read`, no
      secrets and no cloud credentials, so fork PRs get nothing sensitive.
- [ ] Admin: branch protection (or a ruleset) on `main`: require a pull
      request with at least one approval and the "Node 22 portable checks"
      status check; block force pushes and deletion.
- [ ] Admin: Settings → Actions → General → "Require approval for all
      outside collaborators" for fork pull request workflows.
- [ ] Admin: Settings → Code security → enable **private vulnerability
      reporting** (needed by `SECURITY.md`).
- [ ] Admin: delete old Actions runs if anyone prefers (reviewed above;
      nothing sensitive found).

## 4. Right after

- [ ] Admin: enable GitHub **secret scanning** and **push protection**
      (free on public repositories). If it flags the two Firebase client
      keys, close the alerts as "used in tests / false positive" with a
      link to this file.

## 5. Infrastructure

This is an app repository, not an infra repository. It still names the
Firebase projects (`curious-reader-parent`, `crparent-cms`, `ftm-b9d99`),
the BigQuery datasets and one service account name
(`telemetry-scheduler@curious-reader-parent.iam.gserviceaccount.com`, in
`scripts/telemetry/firebase-main/README.md`). None of these grant access by
themselves; access depends on the Firestore rules and IAM. No IP addresses
are in the code.
