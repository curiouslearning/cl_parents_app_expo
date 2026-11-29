-- analytics.device_summary — one row per install (cr_user_id).
-- Source: summary_data install records via the Stream-Firestore-to-BigQuery
-- extension's *_raw_latest view. Rebuilt nightly (small table; full rebuild).
CREATE OR REPLACE TABLE `crparent-cms.analytics.device_summary` AS
SELECT
  JSON_VALUE(i.data, '$.cr_user_id')                                   AS cr_user_id,
  JSON_VALUE(i.data, '$.date_of_install')                              AS date_of_install,
  JSON_VALUE(i.data, '$.country_installed')                            AS country_installed,
  JSON_VALUE(i.data, '$.country_current')                              AS country_current,
  JSON_VALUE(i.data, '$.metadata.container_app_version')               AS app_version,
  JSON_VALUE(i.data, '$.metadata.app_package')                         AS app_package,
  -- Onboarding funnel
  JSON_VALUE(i.data, '$.onboarding_level')                             AS onboarding_level,
  SAFE_CAST(JSON_VALUE(i.data, '$.onboarding_video_pct') AS INT64)     AS onboarding_video_pct,
  JSON_VALUE(i.data, '$.onboarding_commit_choice')                     AS onboarding_commit_choice,
  SAFE_CAST(JSON_VALUE(i.data, '$.reminders_opt_in') AS BOOL)          AS reminders_opt_in,
  -- Usage (parent share; child share lives in child_summary)
  SAFE_CAST(JSON_VALUE(i.data, '$.parent_usage_seconds') AS INT64)     AS parent_usage_seconds,
  SAFE_CAST(JSON_VALUE(i.data, '$.parent_usage_sessions') AS INT64)    AS parent_usage_sessions,
  -- Read-aloud counters
  SAFE_CAST(JSON_VALUE(i.data, '$.read_aloud.onboarding_plays') AS INT64)   AS read_aloud_onboarding_plays,
  SAFE_CAST(JSON_VALUE(i.data, '$.read_aloud.notification_plays') AS INT64) AS read_aloud_notification_plays,
  -- Data-loss visibility (outbox prunes)
  SAFE_CAST(JSON_VALUE(i.data, '$.dropped_events.total') AS INT64)     AS dropped_events_total,
  JSON_QUERY(i.data, '$.dropped_events.by_sub_app')                    AS dropped_events_by_sub_app,
  JSON_VALUE(i.data, '$.dropped_events.first_dropped_at')              AS dropped_first_at,
  JSON_VALUE(i.data, '$.dropped_events.last_dropped_at')               AS dropped_last_at,
  -- Acquisition
  JSON_VALUE(i.data, '$.install_source')                               AS install_source,
  JSON_VALUE(i.data, '$.attribution.campaign_id')                      AS campaign_id,
  JSON_VALUE(i.data, '$.attribution.source')                           AS source,
  JSON_VALUE(i.data, '$.attribution.network')                          AS network,
  JSON_VALUE(i.data, '$.attribution.utm_source')                       AS utm_source,
  JSON_VALUE(i.data, '$.attribution.utm_medium')                       AS utm_medium,
  JSON_VALUE(i.data, '$.attribution.utm_campaign')                     AS utm_campaign,
  JSON_VALUE(i.data, '$.attribution.utm_term')                         AS utm_term,
  JSON_VALUE(i.data, '$.attribution.utm_content')                      AS utm_content,
  JSON_QUERY(i.data, '$.install_referrer')                             AS install_referrer,
  -- Clocks
  JSON_VALUE(i.data, '$.updated_at')                                   AS updated_at_device,
  TIMESTAMP_SECONDS(SAFE_CAST(JSON_VALUE(i.data, '$.synced_at._seconds') AS INT64)) AS synced_at,
  i.`timestamp`                                                        AS exported_at,
  -- Per-phone habit (DEVSPEC §7B): the habit rule over ALL children's play on
  -- this device. NULL for app builds that predate it.
  SAFE_CAST(JSON_VALUE(i.data, '$.in_habit') AS BOOL)                  AS in_habit,
  SAFE_CAST(JSON_VALUE(i.data, '$.days_in_habit') AS INT64)            AS days_in_habit,
  SAFE_CAST(JSON_VALUE(i.data, '$.longest_habit_days') AS INT64)       AS longest_habit_days,
  SAFE_CAST(JSON_VALUE(i.data, '$.habit_as_of') AS DATE)               AS habit_as_of,
  -- Child profiles on this device (DEVSPEC §7A), from its child records.
  -- 0 when the install has not flushed a child record yet.
  COALESCE(kids.children_count, 0)                                   AS children_count,
  COALESCE(kids.removed_children_count, 0)                           AS removed_children_count
FROM `crparent-cms.firestore_export.summary_data_raw_latest` AS i
LEFT JOIN (
  SELECT
    JSON_VALUE(data, '$.cr_user_id')                         AS kid_user_id,
    COUNTIF(JSON_VALUE(data, '$.removed_at') IS NULL)        AS children_count,
    COUNTIF(JSON_VALUE(data, '$.removed_at') IS NOT NULL)    AS removed_children_count
  FROM `crparent-cms.firestore_export.summary_data_raw_latest`
  WHERE data IS NOT NULL
    AND JSON_VALUE(data, '$.record_type') = 'child'
  GROUP BY 1
) AS kids
  ON kids.kid_user_id = JSON_VALUE(i.data, '$.cr_user_id')
WHERE i.data IS NOT NULL
  AND JSON_VALUE(i.data, '$.record_type') = 'install';
