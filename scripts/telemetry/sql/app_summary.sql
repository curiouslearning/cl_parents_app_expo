-- analytics.app_summary — one row per (install, child, app, language).
-- `audience` is 'child' for a child's play and 'parent' for a parent's own
-- use of a parent-targeted app (those rows carry child_id = 'parent',
-- DEVSPEC §7A.3). Filter audience = 'child' when counting children.
-- Primary and secondary languages are separate rows by construction
-- (DEVSPEC §15.3). Sub-app-reported aggregates stay in the `data` JSON column;
-- promote fields to typed columns here as the data team standardises them.
CREATE OR REPLACE TABLE `crparent-cms.analytics.app_summary` AS
SELECT
  JSON_VALUE(data, '$.cr_user_id')                                 AS cr_user_id,
  JSON_VALUE(data, '$.child_id')                                   AS child_id,
  JSON_VALUE(data, '$.app_id')                                     AS app_id,
  JSON_VALUE(data, '$.language')                                   AS language,
  SAFE_CAST(JSON_VALUE(data, '$.usage_seconds') AS INT64)          AS usage_seconds,
  SAFE_CAST(JSON_VALUE(data, '$.usage_sessions') AS INT64)         AS usage_sessions,
  SAFE_CAST(JSON_VALUE(data, '$.max_level_completed') AS INT64)    AS max_level_completed,
  JSON_QUERY(data, '$.data')                                       AS sub_app_data,
  JSON_VALUE(data, '$.metadata.country')                           AS country,
  JSON_VALUE(data, '$.metadata.container_app_version')             AS app_version,
  JSON_VALUE(data, '$.metadata.app_package')                       AS app_package,
  JSON_VALUE(data, '$.attribution.campaign_id')                    AS campaign_id,
  JSON_VALUE(data, '$.attribution.source')                         AS source,
  JSON_VALUE(data, '$.updated_at')                                 AS updated_at_device,
  TIMESTAMP_SECONDS(SAFE_CAST(JSON_VALUE(data, '$.synced_at._seconds') AS INT64)) AS synced_at,
  `timestamp`                                                      AS exported_at,
  COALESCE(JSON_VALUE(data, '$.audience'), 'child')                AS audience
FROM `crparent-cms.firestore_export.summary_data_raw_latest`
WHERE data IS NOT NULL
  AND JSON_VALUE(data, '$.record_type') = 'app_summary';
