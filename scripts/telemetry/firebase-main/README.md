# Export extensions for the main Parent App project

Firebase project `curious-reader-parent` (globallit.org). The main (non-study)
Parent App reports here; the study apps report to `crparent-cms`, whose
extension config is the sibling `../firebase/` directory.

This project's database is the `nam5` multi-region, so the BigQuery dataset is
in the `US` multi-region (not `us-central1`). The collections are `summary_v2`
and `sessions_v2`: the published 1.2.0 app still writes its older record
format to `summary_data`, `user_sessions_data` and `user_profiles` in the same
database, and those must be left alone.

A third instance, `bq-profiles-legacy`, streams the old-format `user_profiles`
collection so installs still on 1.2.0 stay visible in BigQuery
(`analytics.legacy_profiles`). It only reads; it does not change what the
published app does. Documents that existed before it was installed were
back-filled once on 2026-11-17 with the extension's import tool:

    npx @firebaseextensions/fs-bq-import-collection --non-interactive \
      --project curious-reader-parent --big-query-project curious-reader-parent \
      --source-collection-path user_profiles --dataset firestore_export \
      --table-name-prefix user_profiles --dataset-location us \
      --query-collection-group false --multi-threaded false

A fourth instance, `bq-sessions-legacy`, installed 2026-11-18, streams the
1.2.0 app's `user_sessions_data` records the same way, so the event record
for 1.2.0 installs is kept in BigQuery
(`firestore_export.user_sessions_data_raw_changelog`) and not only in the
live database. No nightly table reads it yet. The 1,005,110 records that
already existed were back-filled the same day with the same import tool
(`--source-collection-path user_sessions_data --table-name-prefix user_sessions_data`).

Install or update (from this directory):

    npx firebase-tools deploy --only extensions --project curious-reader-parent

Then create the nightly tables:

    TELEMETRY_PROJECT_ID=curious-reader-parent TELEMETRY_BQ_LOCATION=US \
    TELEMETRY_SUMMARY_TABLE=summary_v2 TELEMETRY_SESSIONS_TABLE=sessions_v2 \
    TELEMETRY_LEGACY_PROFILES=1 TELEMETRY_COHORTS=1 TELEMETRY_PROGRESS_MONTHLY=1 \
      ../bq-nightly-setup.sh

## Combined installs view and cohorts (added 2026-11-18)

`TELEMETRY_COHORTS=1` adds the first pieces of the analytics unification plan
to this project's `analytics` dataset:

- `installs_all` / `installs_best` (views, `../sql/installs_all.sql`): one row
  per install per data source. `source` is `parent` (new record format) or
  `parent_1_2_0` (the old `user_profiles` format); `installs_best` keeps one
  row per install. The legacy Curious Reader sources join this view later.
- `cohorts` and `cohort_list_members` (`../sql/cohorts.sql`): hand-maintained
  definitions. Created once with `IF NOT EXISTS`; re-running the setup never
  touches their rows.
- `cohort_members` (`../sql/cohort_members.sql`): the resolved member list,
  rebuilt by the schedule "telemetry nightly: cohort_members" at 09:30 UTC,
  half an hour after the tables it reads.

A cohort is a `rule` (every install matching the non-NULL `rule_*` columns),
a `list` (ids in `cohort_list_members`) or a `group` (other cohorts, named in
`member_cohort_ids`). Every cohort needs a human-readable `cohort_name`. To
add one, insert a row, for example:

    INSERT INTO `curious-reader-parent.analytics.cohorts`
      (cohort_id, cohort_name, description, owner, kind, rule_product,
       rule_country, rule_first_use_from, rule_first_use_to,
       is_active, created_at, created_by)
    VALUES ('parent-india-2026-10', 'Parent app: India, started October 2026',
            'Installs in India whose first use was in October 2026.',
            'Tinsley Galyean', 'rule', 'parent_app', 'IN',
            DATE '2026-10-01', DATE '2026-10-31',
            TRUE, CURRENT_TIMESTAMP(), 'your name');

It shows up in `cohort_members` after the next 09:30 UTC run, or at once by
running `../sql/cohort_members.sql` by hand. Five example cohorts were
inserted on 2026-11-18 (`parent-all`, `parent-india-2026-10`,
`parent-nigeria`, `parent-kenya`, and the group `parent-east-west-africa`).

## Monthly progress (added 2026-11-18)

`TELEMETRY_PROGRESS_MONTHLY=1` adds `analytics.progress_monthly`
(`../sql/progress_monthly.sql`), rebuilt by nothing and added to by the
schedule "telemetry nightly: progress_monthly" at 09:30 UTC. It holds one row
per learner, scope and 30-day month of use (counted from the learner's first
use), with the lifetime totals at the end of that month. Rows are only ever
inserted, and a month with no use has no row.

- `scope = 'learner'` rows are the learner's overall time and sessions;
  `scope = 'app'` rows are one app in one language, with the Feed the Monster
  level. Never add the two together.
- 1.2.0 learner rows are worked out from the profile's per-day history, so
  past months are exact. Everything else is a snapshot taken on the night a
  month ends.
- `../sql/progress_monthly_catchup.sql` is a one-time statement, run by hand
  on 2026-11-18 between creating the table and its first full run. It gave
  every series that already had a whole month behind it one row marked
  `is_exact = FALSE`. Do not re-run it.

First build: 6,804 exact learner rows for 6,704 installs, and 23,843 catch-up
app rows.

Known gaps in the 1.2.0 data that limit rules: no campaign on any 1.2.0
install, no app version, and no language for about 40% of installs (those
that never opened a learning app).

Do NOT run `../setup-telemetry-gcp.sh` against this project. It publishes the
repo-root `firestore.rules`, which would cut off the published app. This
project's rules are `firestore.main.rules` at the repo root.

## Executed 2026-11-17, and what went wrong on the way

Billing was attached first (the extension needs it). All three instances are
ACTIVE, `firestore_export` and `analytics` exist in `US`, and five nightly
schedules run at 09:00 UTC under
`telemetry-scheduler@curious-reader-parent.iam.gserviceaccount.com`.
`firestore.main.rules` was published the same day (23:46 UTC; the previous
ruleset, should a rollback ever be needed, is
`149bc727-ec1d-409f-b2b1-457fba23e2b0`). A test build then wrote 7 summary
and 27 session records here and nothing to `crparent-cms`.

- **Expired `gcloud` login.** Everything ran on the stored application login:
  `export CLOUDSDK_AUTH_ACCESS_TOKEN="$(gcloud auth application-default print-access-token)"`
  for `gcloud` and `bq`, and for `firebase-tools`
  `GOOGLE_APPLICATION_CREDENTIALS=$HOME/.config/gcloud/application_default_credentials.json`
  plus `GOOGLE_CLOUD_QUOTA_PROJECT=curious-reader-parent` (without the quota
  project every call is refused), plus the Cloud Billing API enabled.
- **The first two deploys failed** ("Unable to retrieve the repository
  metadata ... gcf-artifacts", then "Build failed"). The project had never
  run a function, and its new service accounts had not settled. Re-running
  the same deploy a few minutes later succeeded with no other change.
- **Missing export tables after a failed first install.** The instance that
  failed on create never ran its one-time table setup, so the function logged
  "Not found: Table ..._raw_changelog". Running the import tool above once for
  that collection creates the table and view; queued events then arrive.
- A `setup-test-1` document was written to and deleted from each of the three
  collections to prove delivery. It shows as CREATE/IMPORT/DELETE rows with
  `document_id = 'setup-test-1'` in the changelog tables and nowhere else.

## Rules change 2026-12-15 (issue #46)

`firestore.main.rules` was published from the console on 2026-12-15 at 08:39
UTC (14:09 IST). It removes delete from the three 1.2.0 collections
(`user_sessions_data`, `summary_data`, `user_profiles`: now `read, create,
update`, delete denied); no other rule changed. Before publishing, the live
rules were checked to be identical to the 2026-11-17 file, so there was no
drift.

Rollback, if 1.2.0 reporting stops: in the console (Firestore → Rules), pick
the 2026-11-17 23:46 UTC entry (shown as "Nov 18, 5:16 AM" in IST) in the
history list and publish it, or publish `git show 8e70e6d:firestore.main.rules`.

Not yet done: `summary_data` has no BigQuery export here, which must be
settled before the 1.2.0 collections are locked (DEVSPEC §15.7).
