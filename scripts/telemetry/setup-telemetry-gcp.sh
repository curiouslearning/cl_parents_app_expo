#!/usr/bin/env bash
# Phase-1 setup for the telemetry Firestore in crparent-cms (DEVSPEC §15).
# Idempotent: safe to re-run; every step checks or tolerates "already exists".
#
# Requires: gcloud authed with a user that can admin crparent-cms
# (run `gcloud auth login` first), python3, curl.
#
# What it does:
#   1. Enables the needed APIs.
#   2. Adds Firebase to the crparent-cms GCP project.
#   3. Creates the (default) Firestore database, native mode, us-central1.
#   4. Registers the Android app (org.curiouslearningparent.app) and prints
#      the client config values to paste into lib/crEvents/telemetryConfig.ts.
#   5. Enables Anonymous authentication.
#   6. Publishes firestore.rules (repo root) as the live ruleset.
#   7. Only with ENABLE_SESSION_TTL=1: enables the TTL (expiry) policy on
#      user_sessions_data.expires_at. Off by default since 2026-11-17: the
#      policy was switched off so the database keeps every session record
#      until the nightly BigQuery tables have a longer track record.
#      Switching it on deletes every record older than 180 days at once.
#
# This script is for crparent-cms (the study apps) only. The main Parent App
# reports to curious-reader-parent, where the published 1.2.0 app depends on
# the rules already live there; step 6 would replace them and cut it off.
# See scripts/telemetry/firebase-main/README.md for that project.
#
# BigQuery (Phase 4) is separate: scripts/telemetry/bq-nightly-setup.sh.

set -euo pipefail

PROJECT="${TELEMETRY_PROJECT_ID:-crparent-cms}"
REGION="us-central1"
PACKAGE="org.curiouslearningparent.app"
if [ "$PROJECT" != "crparent-cms" ] && [ "${ALLOW_OTHER_PROJECT:-}" != "1" ]; then
  echo "ERROR: this script publishes firestore.rules, written for crparent-cms." >&2
  echo "Refusing to run against '$PROJECT'. See scripts/telemetry/firebase-main/README.md." >&2
  exit 1
fi
REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
RULES_FILE="$REPO_ROOT/firestore.rules"

TOKEN="$(gcloud auth print-access-token)"
# x-goog-user-project: user-credential calls to these APIs require an explicit
# quota project or they 403 (SERVICE_DISABLED on the gcloud SDK's own project).
auth=(-H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -H "x-goog-user-project: $PROJECT")
FB="https://firebase.googleapis.com/v1beta1"

say() { printf '\n\033[1m== %s ==\033[0m\n' "$*"; }

say "1/7 Enable APIs"
gcloud services enable \
  firebase.googleapis.com \
  firestore.googleapis.com \
  identitytoolkit.googleapis.com \
  firebaserules.googleapis.com \
  bigquery.googleapis.com \
  bigquerydatatransfer.googleapis.com \
  --project "$PROJECT"

say "2/7 Add Firebase to $PROJECT"
if curl -sf "${auth[@]}" "$FB/projects/$PROJECT" >/dev/null 2>&1; then
  echo "Firebase already enabled on $PROJECT"
else
  curl -sf "${auth[@]}" -X POST "$FB/projects/$PROJECT:addFirebase" -d '{}' >/dev/null
  echo "Firebase added (operation started; continuing)"
  sleep 10
fi

say "3/7 Firestore database (native, $REGION)"
if gcloud firestore databases describe --project "$PROJECT" >/dev/null 2>&1; then
  echo "(default) database already exists"
else
  gcloud firestore databases create --location="$REGION" --type=firestore-native --project "$PROJECT"
fi

say "4/7 Android app registration ($PACKAGE)"
APP_ID="$(curl -sf "${auth[@]}" "$FB/projects/$PROJECT/androidApps" \
  | python3 -c "import sys,json; apps=json.load(sys.stdin).get('apps',[]); m=[a for a in apps if a.get('packageName')=='$PACKAGE']; print(m[0]['appId'] if m else '')")"
if [ -z "$APP_ID" ]; then
  curl -sf "${auth[@]}" -X POST "$FB/projects/$PROJECT/androidApps" \
    -d "{\"packageName\": \"$PACKAGE\", \"displayName\": \"Curious Reader parent (telemetry)\"}" >/dev/null
  echo "App registration requested; waiting…"
  for _ in $(seq 1 12); do
    sleep 5
    APP_ID="$(curl -sf "${auth[@]}" "$FB/projects/$PROJECT/androidApps" \
      | python3 -c "import sys,json; apps=json.load(sys.stdin).get('apps',[]); m=[a for a in apps if a.get('packageName')=='$PACKAGE']; print(m[0]['appId'] if m else '')")"
    [ -n "$APP_ID" ] && break
  done
fi
[ -n "$APP_ID" ] || { echo "ERROR: Android app not visible yet — re-run in a minute."; exit 1; }
echo "appId: $APP_ID"

echo
echo "---- paste into lib/crEvents/telemetryConfig.ts ----"
curl -sf "${auth[@]}" "$FB/projects/$PROJECT/androidApps/$APP_ID/config" \
  | python3 -c "
import sys, json, base64
cfg = json.loads(base64.b64decode(json.load(sys.stdin)['configFileContents']))
proj = cfg['project_info']
client = [c for c in cfg['client'] if c['client_info']['android_client_info']['package_name'] == '$PACKAGE'][0]
print('  projectId:          ', proj['project_id'])
print('  appId:              ', client['client_info']['mobilesdk_app_id'])
print('  apiKey:             ', client['api_key'][0]['current_key'])
print('  messagingSenderId:  ', proj['project_number'])
print('  storageBucket:      ', proj.get('storage_bucket', '(none)'))
"
echo "----------------------------------------------------"

say "5/7 Enable Anonymous authentication"
# First use bootstraps the project's auth config (404 CONFIGURATION_NOT_FOUND
# otherwise); initializeAuth is idempotent-safe to call when it already exists.
curl -s "${auth[@]}" -X POST \
  "https://identitytoolkit.googleapis.com/v2/projects/$PROJECT/identityPlatform:initializeAuth" \
  -d '{}' >/dev/null || true
curl -sf "${auth[@]}" -X PATCH \
  "https://identitytoolkit.googleapis.com/admin/v2/projects/$PROJECT/config?updateMask=signIn.anonymous.enabled" \
  -d '{"signIn": {"anonymous": {"enabled": true}}}' >/dev/null
echo "Anonymous sign-in enabled"

say "6/7 Publish firestore.rules"
RULESET="$(python3 - "$RULES_FILE" <<'PY'
import json, sys
print(json.dumps({"source": {"files": [{"name": "firestore.rules", "content": open(sys.argv[1]).read()}]}}))
PY
)"
RULESET_NAME="$(curl -sf "${auth[@]}" -X POST \
  "https://firebaserules.googleapis.com/v1/projects/$PROJECT/rulesets" \
  -d "$RULESET" | python3 -c "import sys,json; print(json.load(sys.stdin)['name'])")"
echo "ruleset: $RULESET_NAME"
RELEASE="projects/$PROJECT/releases/cloud.firestore"
if curl -sf "${auth[@]}" "https://firebaserules.googleapis.com/v1/$RELEASE" >/dev/null 2>&1; then
  curl -sf "${auth[@]}" -X PATCH "https://firebaserules.googleapis.com/v1/$RELEASE" \
    -d "{\"release\": {\"name\": \"$RELEASE\", \"rulesetName\": \"$RULESET_NAME\"}}" >/dev/null
else
  curl -sf "${auth[@]}" -X POST "https://firebaserules.googleapis.com/v1/projects/$PROJECT/releases" \
    -d "{\"name\": \"$RELEASE\", \"rulesetName\": \"$RULESET_NAME\"}" >/dev/null
fi
echo "rules published to cloud.firestore"

say "7/7 TTL policy on user_sessions_data.expires_at"
if [ "${ENABLE_SESSION_TTL:-}" = "1" ]; then
  gcloud firestore fields ttls update expires_at \
    --collection-group=user_sessions_data --enable-ttl --async --project "$PROJECT" \
    || echo "(TTL update may already be in progress — check: gcloud firestore operations list --project $PROJECT)"
else
  echo "skipped (off by default; set ENABLE_SESSION_TTL=1 to switch the expiry policy on)"
fi

echo
echo "Done. Next:"
echo "  1. Paste the config values into lib/crEvents/telemetryConfig.ts."
echo "  2. Grant the Cloud Run service account roles/datastore.viewer (coach API)."
echo "  3. Install the BigQuery export extension + nightly queries:"
echo "     scripts/telemetry/bq-nightly-setup.sh (see the runbook)."
