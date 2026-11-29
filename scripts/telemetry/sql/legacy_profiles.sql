-- analytics.legacy_profiles: one row per install that reported in the OLD
-- record format (app version 1.2.0 and earlier). MAIN PROJECT ONLY
-- (curious-reader-parent); crparent-cms never held this format.
--
-- Source: the user_profiles collection, one document per install, which the
-- old app merged on the device and re-wrote on every sync. It is streamed to
-- BigQuery by the bq-profiles-legacy extension instance, and the documents
-- that already existed on 2026-11-17 were back-filled once.
--
-- Columns that exist in analytics.device_summary carry the same names, so the
-- two can be read together. An install that later upgrades to a newer build
-- keeps its cr_user_id and then ALSO has a device_summary row; its row here
-- stops changing at the upgrade. To count installs across both, take
-- device_summary first and add legacy rows whose cr_user_id is not in it.
--
-- The old format has one learner per phone, so there is no child_id; the
-- per-app and per-day figures stay as JSON arrays.
CREATE OR REPLACE TABLE `curious-reader-parent.analytics.legacy_profiles` AS
SELECT
  JSON_VALUE(data, '$.cr_user_id')                                   AS cr_user_id,
  JSON_VALUE(data, '$.date_of_install')                              AS date_of_install,
  JSON_VALUE(data, '$.country_installed')                            AS country_installed,
  JSON_VALUE(data, '$.country_current')                              AS country_current,
  JSON_VALUE(data, '$.primary_lang')                                 AS primary_lang,
  JSON_VALUE(data, '$.secondary_lang')                               AS secondary_lang,
  -- Onboarding funnel
  JSON_VALUE(data, '$.onboarding_level')                             AS onboarding_level,
  SAFE_CAST(JSON_VALUE(data, '$.onboarding_video_pct') AS INT64)     AS onboarding_video_pct,
  JSON_VALUE(data, '$.onboarding_commit_choice')                     AS onboarding_commit_choice,
  SAFE_CAST(JSON_VALUE(data, '$.reminders_opt_in') AS BOOL)          AS reminders_opt_in,
  -- Usage
  SAFE_CAST(JSON_VALUE(data, '$.child_usage_seconds') AS INT64)      AS child_usage_seconds,
  SAFE_CAST(JSON_VALUE(data, '$.child_usage_sessions') AS INT64)     AS child_usage_sessions,
  SAFE_CAST(JSON_VALUE(data, '$.parent_usage_seconds') AS INT64)     AS parent_usage_seconds,
  SAFE_CAST(JSON_VALUE(data, '$.parent_usage_sessions') AS INT64)    AS parent_usage_sessions,
  JSON_QUERY(data, '$.app_usage_totals')                             AS app_usage_totals,
  JSON_QUERY(data, '$.usage_by_date')                                AS usage_by_date,
  JSON_QUERY(data, '$.ftm_max_level_completed')                      AS ftm_max_level_completed,
  -- Acquisition
  JSON_VALUE(data, '$.install_source')                               AS install_source,
  JSON_VALUE(data, '$.install_referrer.network')                     AS network,
  JSON_VALUE(data, '$.install_referrer.utm_source')                  AS utm_source,
  JSON_VALUE(data, '$.install_referrer.utm_medium')                  AS utm_medium,
  JSON_VALUE(data, '$.install_referrer.utm_campaign')                AS utm_campaign,
  JSON_VALUE(data, '$.install_referrer.utm_term')                    AS utm_term,
  JSON_VALUE(data, '$.install_referrer.utm_content')                 AS utm_content,
  JSON_QUERY(data, '$.install_referrer')                             AS install_referrer,
  -- Clocks
  JSON_VALUE(data, '$.updated_at')                                   AS updated_at_device,
  `timestamp`                                                        AS exported_at
FROM `curious-reader-parent.firestore_export.user_profiles_raw_latest`
WHERE data IS NOT NULL;
