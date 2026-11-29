#!/usr/bin/env bash
set -euo pipefail

PACKAGE="${ANDROID_QA_PACKAGE:-org.curiouslearningparent.app}"
EVIDENCE_DIR="${ANDROID_QA_EVIDENCE_DIR:-evidence-android-offline-$(date -u +%Y%m%dT%H%M%SZ)}"
SCENARIOS=(01-preloaded 02-downloaded 03-collision 04-refresh 05-rollback 06-finalize)
LOGCAT_PID=""

die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }
have() { command -v "$1" >/dev/null 2>&1; }
safe_name() { printf '%s' "$1" | tr ' /:' '---' | tr -cd '[:alnum:]_.-'; }
adb_one() {
  local count
  count="$(adb devices | awk 'NR>1 && $2=="device"{n++} END{print n+0}')"
  [[ "$count" == "1" ]] || die "exactly one authorized Android device is required (found $count)"
}
stamp() { date -u +%Y-%m-%dT%H:%M:%SZ; }
record() { printf '%s\t%s\n' "$(stamp)" "$*" | tee -a "$EVIDENCE_DIR/timeline.tsv"; }

cleanup() {
  if [[ -n "$LOGCAT_PID" ]] && kill -0 "$LOGCAT_PID" 2>/dev/null; then
    kill "$LOGCAT_PID" 2>/dev/null || true
    wait "$LOGCAT_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

capture() {
  local scenario="$1" label="$2" dir="$EVIDENCE_DIR/scenarios/$scenario" tmp
  mkdir -p "$dir"
  label="$(safe_name "$label")"
  record "$scenario capture $label"
  adb exec-out screencap -p > "$dir/$label.png"
  tmp="$dir/.$label-collect"
  if adb shell run-as "$PACKAGE" find files/cr-offline -type f > "$tmp" 2>"$tmp.err"; then
    tr -d '\r' < "$tmp" | sort > "$dir/$label-files.txt"
    [[ -s "$dir/$label-files.txt" ]] || printf 'EMPTY\n' > "$dir/$label-files.txt"
  else
    printf 'UNAVAILABLE: private file inventory failed\n' > "$dir/$label-files.txt"
    tr -d '\r' < "$tmp.err" >> "$dir/$label-files.txt"
  fi
  if adb shell run-as "$PACKAGE" sh -c \
    '"find files/cr-offline -type f -exec sha256sum {} \;"' > "$tmp" 2>"$tmp.err"; then
    tr -d '\r' < "$tmp" | sort > "$dir/$label-hashes.txt"
    [[ -s "$dir/$label-hashes.txt" ]] || printf 'EMPTY\n' > "$dir/$label-hashes.txt"
  else
    printf 'UNAVAILABLE: private SHA-256 inventory failed\n' > "$dir/$label-hashes.txt"
    tr -d '\r' < "$tmp.err" >> "$dir/$label-hashes.txt"
  fi
  if adb shell run-as "$PACKAGE" sh -c \
    '"if [ -d files/cr-offline/replacement-backup ]; then ls -la files/cr-offline/replacement-backup; else echo ABSENT; fi"' \
    > "$tmp" 2>"$tmp.err"; then
    tr -d '\r' < "$tmp" > "$dir/$label-backup.txt"
  else
    printf 'UNAVAILABLE: replacement backup listing failed\n' > "$dir/$label-backup.txt"
    tr -d '\r' < "$tmp.err" >> "$dir/$label-backup.txt"
  fi
  rm -f "$tmp" "$tmp.err"
  adb shell settings get global airplane_mode_on | tr -d '\r' > "$dir/$label-airplane-mode.txt"
  adb logcat -d -v threadtime > "$dir/$label-logcat.txt"
  grep -F '[OfflineQA] event=local-load-end' "$dir/$label-logcat.txt" \
    > "$dir/$label-load-end.txt" || true
  grep -F '[ManifestSwitch]' "$dir/$label-logcat.txt" \
    > "$dir/$label-manifest-switch.txt" || true
  printf 'Captured %s\n' "$dir/$label.*"
}

prompt_capture() {
  local scenario="$1" label="$2" instruction="$3"
  printf '\n[%s / %s]\n%s\n' "$scenario" "$label" "$instruction"
  read -r -p "Press Enter when the requested screen is visible (q to stop): " answer
  [[ "$answer" != "q" ]] || exit 2
  capture "$scenario" "$label"
}

copy_note() {
  local scenario="$1" name="$2" instruction="$3" file="$EVIDENCE_DIR/scenarios/$scenario/$name.txt"
  printf '\n%s\n' "$instruction"
  printf 'Paste the exact raw value, then press Ctrl-D:\n'
  cat > "$file"
  [[ -s "$file" ]] || printf 'UNAVAILABLE: tester did not provide value\n' > "$file"
  record "$scenario note $name"
}

review_scenario() {
  local scenario="$1" criteria="$2" verdict reason blocker="" file
  file="$EVIDENCE_DIR/scenarios/$scenario/review.txt"
  printf '\nReview the captured screenshots and evidence.\n%s\n' "$criteria"
  while true; do
    read -r -p "Verdict for $scenario (PASS/FAIL/BLOCKED): " verdict
    verdict="$(printf '%s' "$verdict" | tr '[:lower:]' '[:upper:]')"
    [[ "$verdict" == "PASS" || "$verdict" == "FAIL" || "$verdict" == "BLOCKED" ]] && break
  done
  while true; do
    read -r -p "Reason (required; for PASS summarize what was visually verified): " reason
    [[ -n "${reason//[[:space:]]/}" ]] && break
  done
  if [[ "$verdict" == "BLOCKED" ]]; then
    while true; do
      read -r -p "External blocker (device/credentials/fixture/build-service): " blocker
      [[ "$blocker" == "device" || "$blocker" == "credentials" || \
        "$blocker" == "fixture" || "$blocker" == "build-service" ]] && break
    done
  fi
  {
    printf 'VERDICT=%s\n' "$verdict"
    printf 'REASON=%s\n' "$reason"
    printf 'BLOCKER=%s\n' "$blocker"
    printf 'CRITERIA=%s\n' "$criteria"
  } > "$file"
  record "$scenario visual-review $verdict"
}

scenario_01() {
  local s=01-preloaded
  adb shell pm clear "$PACKAGE" >/dev/null
  adb logcat -c
  record "$s START app-data-cleared"
  prompt_capture "$s" inventory \
    "Enable airplane mode, launch the app, complete English - US onboarding, and open Cache Inventory showing Primary and Pre-loaded labels plus a bundled icon."
  prompt_capture "$s" ftm-first-play \
    "Launch one FTM game and reach playable state while offline."
  prompt_capture "$s" crwp-first-play \
    "Launch one CRWP book and reach playable state while offline."
  adb shell am force-stop "$PACKAGE"
  record "$s force-stop"
  prompt_capture "$s" ftm-after-restart \
    "Cold-start while still offline and launch the same FTM game."
  prompt_capture "$s" crwp-after-restart \
    "Launch the same CRWP book after the cold restart."
  review_scenario "$s" \
    "Confirm bundled/preloaded inventory, icons rendered, both apps playable before/after restart, local android_asset LOAD_END URIs, and no content download/HTTP dependency."
  record "$s END"
}

scenario_02() {
  local s=02-downloaded
  record "$s START"
  prompt_capture "$s" downloaded-online \
    "Disable airplane mode, turn Server-Free Mode OFF, acquire a small non-preloaded manifest, wait for verified completion, and show its downloaded inventory row and icon."
  copy_note "$s" slots-before-restart \
    "From Developer QA, copy the raw manifest-slot snapshot."
  prompt_capture "$s" downloaded-offline-restart \
    "Force-stop, enable airplane mode, cold-start, select the downloaded slot, and reach playable state."
  copy_note "$s" slots-after-restart \
    "Copy the unchanged raw manifest-slot snapshot after offline restart."
  review_scenario "$s" \
    "Confirm downloaded label, same icon/source/manifest/selection after restart, offline play, and the same source-scoped local root."
  record "$s END"
}

scenario_03() {
  local s=03-collision
  record "$s START"
  prompt_capture "$s" public-inventory \
    "Online: Alternate Manifests ON. Acquire Tinsley Testing from PUBLIC in Primary. Show its blue icon, source, manifest, and availability."
  prompt_capture "$s" cms-inventory \
    "Acquire Tinsley Testing from CMS in Secondary. Show its burgundy icon beside the distinct CMS row."
  copy_note "$s" slots-before-offline \
    "Copy the raw slot snapshot containing PUBLIC Primary and CMS Secondary with the same manifest ID."
  prompt_capture "$s" public-offline-play \
    "Enable airplane mode and launch PUBLIC Primary to its blue playable screen."
  prompt_capture "$s" cms-offline-play \
    "Launch CMS Secondary to its burgundy playable screen."
  adb shell am force-stop "$PACKAGE"
  prompt_capture "$s" after-bucket-toggle-restart \
    "Toggle the active bucket, cold-start offline, and show Cache Inventory with both slot source labels unchanged."
  copy_note "$s" slots-after-toggle \
    "Copy the raw slot snapshot after bucket toggle and restart."
  review_scenario "$s" \
    "Confirm two distinct inventory rows, PUBLIC blue and CMS burgundy icons/screens, both playable offline, distinct scoped roots/URIs, and unchanged source labels after toggle/restart."
  record "$s END"
}

scenario_04() {
  local s=04-refresh
  record "$s START"
  prompt_capture "$s" before-cms-refresh \
    "Online: show both PUBLIC Primary and CMS Secondary inventory rows/icons before refreshing CMS only."
  copy_note "$s" slots-before-refresh "Copy the raw slot snapshot before CMS refresh."
  prompt_capture "$s" cms-after-refresh-offline \
    "Refresh/reacquire only CMS Secondary, wait for commit, go offline, and launch CMS."
  prompt_capture "$s" public-after-cms-refresh-offline \
    "Still offline, launch PUBLIC Primary and show that its blue content remains unchanged."
  copy_note "$s" slots-after-refresh "Copy the raw slot snapshot after the isolated CMS refresh."
  review_scenario "$s" \
    "Confirm refreshed CMS remains playable and PUBLIC identity, state, icon, files, selection, and launch remain unchanged."
  record "$s END"
}

scenario_05() {
  local s=05-rollback
  record "$s START"
  prompt_capture "$s" baseline \
    "Online: show working PUBLIC Primary and CMS Secondary. In Replacement Recovery confirm hooks disarmed, storage simulation off, journal absent."
  copy_note "$s" slots-baseline "Copy the baseline raw slot snapshot."
  prompt_capture "$s" checkpoint-paused \
    "Arm after-journal-acquiring + Pause, start replacing CMS Secondary, and wait until checkpoint-paused is logged."
  copy_note "$s" journal-acquiring "Copy the raw acquiring replacement journal while paused."
  copy_note "$s" slots-paused "Copy the raw slot snapshot while paused (old CMS selection)."
  adb shell am force-stop "$PACKAGE"
  record "$s force-stop-at-checkpoint"
  prompt_capture "$s" cms-restored-offline \
    "Enable airplane mode, cold-start, and launch the restored old CMS selection."
  prompt_capture "$s" public-unaffected-offline \
    "Launch PUBLIC Primary offline to prove it remains unaffected."
  copy_note "$s" journal-after-recovery "Copy the raw journal state after recovery (must report absent/null)."
  copy_note "$s" slots-after-recovery "Copy the final raw slot snapshot."
  prompt_capture "$s" retry-complete \
    "Return online, retry the replacement normally, and show verified completion."
  review_scenario "$s" \
    "Confirm old CMS icon/game restored offline, PUBLIC unchanged, acquiring recovery chose restore, journal/backup reclaimed, and normal retry completed."
  record "$s END"
}

scenario_06() {
  local s=06-finalize
  record "$s START"
  prompt_capture "$s" baseline \
    "Show the working PUBLIC Primary and CMS Secondary baseline."
  prompt_capture "$s" checkpoint-paused \
    "Arm after-persist-slots + Pause, replace CMS Secondary, and wait until checkpoint-paused is logged."
  copy_note "$s" journal-ready "Copy the raw ready replacement journal while paused."
  copy_note "$s" slots-new-durable "Copy the new durable raw slot snapshot while paused."
  adb shell am force-stop "$PACKAGE"
  record "$s force-stop-at-checkpoint"
  prompt_capture "$s" cms-finalized-offline \
    "Enable airplane mode, cold-start, and launch the new finalized CMS selection/icon/game."
  prompt_capture "$s" public-unaffected-offline \
    "Launch PUBLIC Primary offline to prove it remains unchanged."
  copy_note "$s" journal-after-recovery "Copy the raw journal state after recovery (must report absent/null)."
  copy_note "$s" slots-after-recovery "Copy the final raw slot snapshot."
  review_scenario "$s" \
    "Confirm new CMS icon/game finalized offline, PUBLIC unchanged, ready recovery chose finalize, and journal/backup were reclaimed."
  record "$s END"
}

init() {
  have adb || die "adb is unavailable"
  adb_one
  mkdir -p "$EVIDENCE_DIR"/{prerequisites,scenarios}
  : > "$EVIDENCE_DIR/timeline.tsv"
  git rev-parse HEAD > "$EVIDENCE_DIR/prerequisites/commit-sha.txt"
  adb devices -l > "$EVIDENCE_DIR/prerequisites/adb-devices.txt"
  adb shell getprop ro.product.manufacturer > "$EVIDENCE_DIR/prerequisites/device-manufacturer.txt"
  adb shell getprop ro.product.model > "$EVIDENCE_DIR/prerequisites/device-model.txt"
  adb shell getprop ro.build.version.release > "$EVIDENCE_DIR/prerequisites/android-version.txt"
  adb shell df -k /data > "$EVIDENCE_DIR/prerequisites/device-storage.txt"
  adb shell dumpsys package "$PACKAGE" > "$EVIDENCE_DIR/prerequisites/package-dumpsys.txt"
  grep -Eq 'DEBUGGABLE|debuggable' "$EVIDENCE_DIR/prerequisites/package-dumpsys.txt" \
    || die "installed package is not debuggable; use the preview-debuggable profile"
  if [[ -n "${ANDROID_QA_APK:-}" && -f "${ANDROID_QA_APK}" ]]; then
    if have sha256sum; then
      sha256sum "$ANDROID_QA_APK" > "$EVIDENCE_DIR/prerequisites/apk-sha256.txt"
    elif have shasum; then
      shasum -a 256 "$ANDROID_QA_APK" > "$EVIDENCE_DIR/prerequisites/apk-sha256.txt"
    else
      die "neither sha256sum nor shasum is available to identify the APK"
    fi
    printf '%s\n' "$ANDROID_QA_APK" > "$EVIDENCE_DIR/prerequisites/apk-path.txt"
  else
    printf 'UNAVAILABLE: set ANDROID_QA_APK to record APK identity\n' > "$EVIDENCE_DIR/prerequisites/apk-sha256.txt"
  fi
  for name in build-details bucket-endpoints fixture-seed-integrity fixture-publish-status fixture-http-hashes; do
    printf 'UNAVAILABLE: tester must replace this line before validation\n' > "$EVIDENCE_DIR/prerequisites/$name.txt"
  done
  adb logcat -v threadtime > "$EVIDENCE_DIR/logcat.txt" &
  LOGCAT_PID=$!
  record "HARNESS START package=$PACKAGE"
}

usage() {
  cat <<EOF
Usage: $0 [all|01|02|03|04|05|06|capture SCENARIO LABEL|validate]

Environment:
  ANDROID_QA_EVIDENCE_DIR  evidence directory (default: timestamped)
  ANDROID_QA_APK           installed preview-debuggable APK, for SHA-256 evidence
  ANDROID_QA_PACKAGE       package name (default: $PACKAGE)

Run scenarios in order and preserve app data after scenario 1.
EOF
}

command="${1:-all}"
if [[ "$command" == "validate" ]]; then
  exec node scripts/validate-android-offline-evidence.mjs "$EVIDENCE_DIR"
elif [[ "$command" == "capture" ]]; then
  [[ $# -eq 3 ]] || die "capture requires SCENARIO and LABEL"
  adb_one; mkdir -p "$EVIDENCE_DIR/scenarios"; capture "$2" "$3"; exit
fi

init
case "$command" in
  all) for n in 01 02 03 04 05 06; do "scenario_$n"; done ;;
  01|02|03|04|05|06) "scenario_$command" ;;
  *) usage; exit 1 ;;
esac
cleanup
LOGCAT_PID=""
node scripts/validate-android-offline-evidence.mjs "$EVIDENCE_DIR"
printf '\nEvidence: %s\n' "$EVIDENCE_DIR"