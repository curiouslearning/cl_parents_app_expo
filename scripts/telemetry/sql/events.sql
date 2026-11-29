-- analytics.events — typed event stream from user_sessions_data.
-- Date-partitioned + clustered for the common slices (app, event type,
-- campaign). MERGE on payload_id so the nightly run is idempotent and the
-- table keeps rows past the Firestore TTL horizon (BigQuery is the archive —
-- raw_latest loses TTL-deleted docs, but merged rows here are never removed).
CREATE TABLE IF NOT EXISTS `crparent-cms.analytics.events` (
  payload_id     STRING NOT NULL,
  event_date     DATE,
  event_ts       TIMESTAMP,        -- device clock (emit time)
  synced_at      TIMESTAMP,        -- server clock (ack time)
  cr_user_id     STRING,
  child_id       STRING,
  app_id         STRING,
  event_type     STRING,           -- data.type ('daily_usage', 'level_completed', …)
  language       STRING,
  country        STRING,
  app_version    STRING,
  app_package    STRING,           -- metadata.app_package (applicationId / bundle id)
  campaign_id    STRING,
  source         STRING,
  install_source STRING,
  data           JSON,             -- full event payload
  audience       STRING            -- 'child' | 'parent' (NULL on rows merged earlier)
)
PARTITION BY event_date
CLUSTER BY app_id, event_type, campaign_id;

-- Firestore server timestamps export as {_seconds, _nanoseconds} objects, so
-- synced_at is read from $.synced_at._seconds (a plain JSON_VALUE on the
-- object is NULL). A table created before 2026-11-03 has synced_at STRING and
-- all-NULL values; drop it once by hand before the next run and MERGE rebuilds
-- it from raw_latest (safe while nothing has aged past the Firestore TTL).
-- Tables created before 2026-10-17 predate app_package; add it in place.
ALTER TABLE `crparent-cms.analytics.events`
  ADD COLUMN IF NOT EXISTS app_package STRING;
-- `audience`: 'parent' for events from a parent's own use of a parent-targeted
-- app (child_id = 'parent', DEVSPEC §7A.3), else 'child'. Rows merged before
-- this column existed keep NULL; read COALESCE(audience, 'child').
-- Note: 'daily_usage' is per phone and 'child_daily_usage' is per child — the
-- same play, so never add the two together.
ALTER TABLE `crparent-cms.analytics.events`
  ADD COLUMN IF NOT EXISTS audience STRING;

MERGE `crparent-cms.analytics.events` T
USING (
  SELECT
    document_id                                                     AS payload_id,
    SAFE_CAST(JSON_VALUE(data, '$.timestamp') AS TIMESTAMP)         AS event_ts,
    -- Server receive time: the doc's own synced_at stamp (builds after 1.2.0), else the
    -- changelog row's Firestore commit time — the same server clock.
    COALESCE(TIMESTAMP_SECONDS(SAFE_CAST(JSON_VALUE(data, '$.synced_at._seconds') AS INT64)),
             `timestamp`)                                            AS synced_at,
    JSON_VALUE(data, '$.cr_user_id')                                AS cr_user_id,
    JSON_VALUE(data, '$.child_id')                                  AS child_id,
    JSON_VALUE(data, '$.app_id')                                    AS app_id,
    JSON_VALUE(data, '$.data.type')                                 AS event_type,
    JSON_VALUE(data, '$.metadata.language')                         AS language,
    JSON_VALUE(data, '$.metadata.country')                          AS country,
    JSON_VALUE(data, '$.metadata.container_app_version')            AS app_version,
    JSON_VALUE(data, '$.metadata.app_package')                      AS app_package,
    JSON_VALUE(data, '$.attribution.campaign_id')                   AS campaign_id,
    JSON_VALUE(data, '$.attribution.source')                        AS source,
    JSON_VALUE(data, '$.attribution.install_source')                AS install_source,
    SAFE.PARSE_JSON(data)                                           AS payload_json,
    IF(JSON_VALUE(data, '$.child_id') = 'parent', 'parent', 'child') AS audience
  FROM `crparent-cms.firestore_export.user_sessions_data_raw_latest`
  WHERE data IS NOT NULL
) S
ON T.payload_id = S.payload_id
-- Rows merged before the synced_at fix (2026-11-03) carry NULL; fill them once.
WHEN MATCHED AND T.synced_at IS NULL AND S.synced_at IS NOT NULL THEN
  UPDATE SET synced_at = S.synced_at
WHEN NOT MATCHED THEN INSERT (
  payload_id, event_date, event_ts, synced_at, cr_user_id, child_id, app_id,
  event_type, language, country, app_version, app_package, campaign_id, source,
  install_source, data, audience
) VALUES (
  S.payload_id, DATE(S.event_ts), S.event_ts, S.synced_at, S.cr_user_id,
  S.child_id, S.app_id, S.event_type, S.language, S.country, S.app_version,
  S.app_package, S.campaign_id, S.source, S.install_source, S.payload_json,
  S.audience
);
