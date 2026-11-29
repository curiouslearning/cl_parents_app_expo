#!/usr/bin/env bash
# Phase-4 setup: BigQuery analytics dataset + nightly scheduled queries.
# Run AFTER setup-telemetry-gcp.sh and after the Stream-Firestore-to-BigQuery
# extension is installed for both collections (see the runbook — the extension
# install itself is done once in the Firebase console or via firebase-tools).
#
# Idempotent: dataset/table creation uses IF NOT EXISTS / CREATE OR REPLACE,
# and an existing "telemetry nightly: <table>" schedule is UPDATED in place
# with the current SQL (so re-run this after editing anything in sql/);
# missing schedules are created.

set -euo pipefail
PROJECT="${TELEMETRY_PROJECT_ID:-crparent-cms}"
# The defaults are the study project (crparent-cms). For the main Parent App
# project (curious-reader-parent) set all four; see firebase-main/README.md.
#   TELEMETRY_BQ_LOCATION     BigQuery location of both datasets
#   TELEMETRY_SUMMARY_TABLE   export table prefix for summary records
#   TELEMETRY_SESSIONS_TABLE  export table prefix for session records
LOCATION="${TELEMETRY_BQ_LOCATION:-us-central1}"
SUMMARY_TABLE="${TELEMETRY_SUMMARY_TABLE:-summary_data}"
SESSIONS_TABLE="${TELEMETRY_SESSIONS_TABLE:-user_sessions_data}"
# TELEMETRY_LEGACY_PROFILES=1 (main project only) also builds
# analytics.legacy_profiles from the old-format user_profiles collection.
QUERIES="device_summary child_summary app_summary events"
[ "${TELEMETRY_LEGACY_PROFILES:-}" = "1" ] && QUERIES="$QUERIES legacy_profiles"
# TELEMETRY_COHORTS=1 (main project only, needs TELEMETRY_LEGACY_PROFILES=1)
# also builds the combined installs view and the cohort layer:
#   SETUP_ONLY    run once here, never scheduled: the installs_all/installs_best
#                 views and the hand-maintained cohorts tables (IF NOT EXISTS)
#   LATE_QUERIES  scheduled half an hour after the rest, because they read
#                 the tables the 09:00 queries rebuild
SETUP_ONLY=""
LATE_QUERIES=""
if [ "${TELEMETRY_COHORTS:-}" = "1" ]; then
  SETUP_ONLY="installs_all cohorts"
  LATE_QUERIES="cohort_members"
fi
# TELEMETRY_PROGRESS_MONTHLY=1 (main project only, needs
# TELEMETRY_LEGACY_PROFILES=1) also builds analytics.progress_monthly, an
# insert-only table of each learner's totals at the end of every 30-day month
# of use. On a project where the table does not exist yet, read
# sql/progress_monthly_catchup.sql first.
[ "${TELEMETRY_PROGRESS_MONTHLY:-}" = "1" ] && LATE_QUERIES="$LATE_QUERIES progress_monthly"
SQL_DIR="$(cd "$(dirname "$0")/sql" && pwd)"
SCHEDULE="every day 09:00"   # 09:00 UTC ≈ 02:00 California / 04:00 Boston
LATE_SCHEDULE="every day 09:30"
# Scheduled queries run under a service account (user-credential schedules
# require an interactive OAuth flow). setup grants it bigquery.jobUser +
# bigquery.dataEditor.
SCHEDULER_SA="telemetry-scheduler@$PROJECT.iam.gserviceaccount.com"

# The files in sql/ are written for crparent-cms. render() swaps in this
# run's project and export table names; with the defaults it changes nothing.
RENDER_DIR="$(mktemp -d)"
trap 'rm -rf "$RENDER_DIR"' EXIT
render() {
  sed -e "s/crparent-cms\\./$PROJECT./g" \
      -e "s/firestore_export\\.summary_data_raw_latest/firestore_export.${SUMMARY_TABLE}_raw_latest/g" \
      -e "s/firestore_export\\.user_sessions_data_raw_latest/firestore_export.${SESSIONS_TABLE}_raw_latest/g" \
      "$SQL_DIR/$1.sql" > "$RENDER_DIR/$1.sql"
}
for f in $QUERIES $SETUP_ONLY $LATE_QUERIES; do render "$f"; done

say() { printf '\n\033[1m== %s ==\033[0m\n' "$*"; }

say "Scheduler service account"
gcloud iam service-accounts describe "$SCHEDULER_SA" --project "$PROJECT" >/dev/null 2>&1 \
  || gcloud iam service-accounts create telemetry-scheduler --project "$PROJECT" \
       --display-name "Telemetry nightly scheduled queries"
gcloud projects add-iam-policy-binding "$PROJECT" --condition=None \
  --member="serviceAccount:$SCHEDULER_SA" --role=roles/bigquery.jobUser >/dev/null
gcloud projects add-iam-policy-binding "$PROJECT" --condition=None \
  --member="serviceAccount:$SCHEDULER_SA" --role=roles/bigquery.dataEditor >/dev/null
# The BigQuery Data Transfer service agent must be able to mint tokens for the
# scheduler SA, or every run fails with "DTS service agent needs
# iam.serviceAccounts.getAccessToken".
PROJECT_NUMBER="$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')"
gcloud beta services identity create --service=bigquerydatatransfer.googleapis.com --project="$PROJECT" >/dev/null 2>&1 || true
gcloud iam service-accounts add-iam-policy-binding "$SCHEDULER_SA" --project "$PROJECT" \
  --member="serviceAccount:service-$PROJECT_NUMBER@gcp-sa-bigquerydatatransfer.iam.gserviceaccount.com" \
  --role=roles/iam.serviceAccountTokenCreator >/dev/null
echo "scheduler SA ready: $SCHEDULER_SA"

say "Dataset analytics ($LOCATION)"
bq --project_id="$PROJECT" mk --location="$LOCATION" --dataset --force analytics

say "First run of each query (creates the tables now)"
for f in $QUERIES $SETUP_ONLY $LATE_QUERIES; do
  echo "-- $f"
  bq --project_id="$PROJECT" query --use_legacy_sql=false --nouse_cache < "$RENDER_DIR/$f.sql"
done

say "Nightly schedules (create missing, update existing with current SQL)"
EXISTING_JSON="$(bq --project_id="$PROJECT" ls --transfer_config --transfer_location="$LOCATION" --format=json 2>/dev/null || echo '[]')"
for f in $QUERIES $LATE_QUERIES; do
  WHEN="$SCHEDULE"
  case " $LATE_QUERIES " in *" $f "*) WHEN="$LATE_SCHEDULE" ;; esac
  PARAMS="$(python3 -c 'import json,sys; print(json.dumps({"query": open(sys.argv[1]).read()}))' "$RENDER_DIR/$f.sql")"
  CONFIG_NAME="$(printf '%s' "$EXISTING_JSON" | python3 -c '
import json, sys
want = "telemetry nightly: " + sys.argv[1]
for c in json.load(sys.stdin):
    if c.get("displayName") == want:
        print(c["name"]); break
' "$f")"
  if [ -n "$CONFIG_NAME" ]; then
    echo "-- update $f ($CONFIG_NAME)"
    bq --project_id="$PROJECT" update --transfer_config --params="$PARAMS" "$CONFIG_NAME" >/dev/null
  else
    echo "-- create $f"
    bq --project_id="$PROJECT" mk --transfer_config \
      --data_source=scheduled_query \
      --display_name="telemetry nightly: $f" \
      --location="$LOCATION" \
      --schedule="$WHEN" \
      --service_account_name="$SCHEDULER_SA" \
      --params="$PARAMS"
  fi
done

echo
echo "Done. Verify: bq ls --transfer_config --transfer_location=$LOCATION --project_id=$PROJECT"
