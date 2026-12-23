-- analytics.child_summary — one row per (install, child profile).
-- A device holds one to four live children (DEVSPEC §7A); a removed child
-- keeps its row with removed_at set (is_removed = TRUE) and stops updating.
-- New columns are appended after the original ones and are NULL (is_removed
-- FALSE) for app builds that predate them, so existing queries are unaffected.
CREATE OR REPLACE TABLE `crparent-cms.analytics.child_summary` AS
SELECT
  JSON_VALUE(data, '$.cr_user_id')                                 AS cr_user_id,
  JSON_VALUE(data, '$.child_id')                                   AS child_id,
  JSON_VALUE(data, '$.avatar')                                     AS avatar,
  JSON_VALUE(data, '$.primary_lang')                               AS primary_lang,
  JSON_VALUE(data, '$.secondary_lang')                             AS secondary_lang,
  SAFE_CAST(JSON_VALUE(data, '$.child_usage_seconds') AS INT64)    AS child_usage_seconds,
  SAFE_CAST(JSON_VALUE(data, '$.child_usage_sessions') AS INT64)   AS child_usage_sessions,
  JSON_VALUE(data, '$.last_active_date')                           AS last_active_date,
  JSON_VALUE(data, '$.metadata.country')                           AS country,
  JSON_VALUE(data, '$.metadata.container_app_version')             AS app_version,
  JSON_VALUE(data, '$.metadata.app_package')                       AS app_package,
  JSON_VALUE(data, '$.attribution.campaign_id')                    AS campaign_id,
  JSON_VALUE(data, '$.attribution.source')                         AS source,
  JSON_VALUE(data, '$.updated_at')                                 AS updated_at_device,
  TIMESTAMP_SECONDS(SAFE_CAST(JSON_VALUE(data, '$.synced_at._seconds') AS INT64)) AS synced_at,
  `timestamp`                                                      AS exported_at,
  -- Child profiles (DEVSPEC §7A, app builds after 1.2.x)
  JSON_VALUE(data, '$.created_at')                                 AS created_at,
  JSON_VALUE(data, '$.removed_at')                                 AS removed_at,
  JSON_VALUE(data, '$.removed_at') IS NOT NULL                     AS is_removed,
  -- Habit (DEVSPEC §7B): 5+ minutes of child play on 4 of the last 7 days.
  -- Calculated on the device; treat as lapsed when habit_as_of is old.
  SAFE_CAST(JSON_VALUE(data, '$.in_habit') AS BOOL)                AS in_habit,
  SAFE_CAST(JSON_VALUE(data, '$.days_in_habit') AS INT64)          AS days_in_habit,
  SAFE_CAST(JSON_VALUE(data, '$.longest_habit_days') AS INT64)     AS longest_habit_days,
  SAFE_CAST(JSON_VALUE(data, '$.habit_as_of') AS DATE)             AS habit_as_of,
  -- Third language on the phone (issue 15), NULL when there is none
  JSON_VALUE(data, '$.tertiary_lang')                              AS tertiary_lang
FROM `crparent-cms.firestore_export.summary_data_raw_latest`
WHERE data IS NOT NULL
  AND JSON_VALUE(data, '$.record_type') = 'child';
