-- ONE-TIME catch-up for analytics.progress_monthly. MAIN PROJECT ONLY.
-- Not scheduled, and bq-nightly-setup.sh does not run it. Run it once, by
-- hand, after the table exists and BEFORE the first full run of
-- progress_monthly.sql (run that file's CREATE TABLE statement alone first).
-- It was run on 2026-11-18.
--
-- The nightly snapshot (part B of progress_monthly.sql) only writes a row on
-- the night a month ends. Series that already had one or more whole months
-- behind them when the table was switched on would otherwise start with no
-- history, and their first real row would count their whole life as one
-- month. This writes one row per such series for its latest completed
-- month, holding the totals as they stand today, marked is_exact = FALSE
-- with the in-month figures left NULL.
--
-- It only writes for series that have no row at all, so running it a second
-- time adds nothing for series already caught up; but run later it would
-- mark brand-new series approximate for no reason, so do not re-run it.
INSERT INTO `curious-reader-parent.analytics.progress_monthly`
WITH current_totals AS (
  SELECT 'parent' AS source, cr_user_id AS user_key, child_id, 'learner' AS scope,
         CAST(NULL AS STRING) AS app_id, CAST(NULL AS STRING) AS language,
         DATE(SAFE_CAST(created_at AS TIMESTAMP)) AS first_use_date,
         child_usage_seconds AS usage_seconds, child_usage_sessions AS usage_sessions,
         CAST(NULL AS INT64) AS max_level_completed
  FROM `curious-reader-parent.analytics.child_summary`
  WHERE cr_user_id IS NOT NULL AND child_id IS NOT NULL
  UNION ALL
  SELECT 'parent', a.cr_user_id, a.child_id, 'app', a.app_id, LOWER(a.language),
         DATE(SAFE_CAST(c.created_at AS TIMESTAMP)),
         a.usage_seconds, a.usage_sessions, a.max_level_completed
  FROM `curious-reader-parent.analytics.app_summary` AS a
  JOIN `curious-reader-parent.analytics.child_summary` AS c USING (cr_user_id, child_id)
  WHERE a.cr_user_id IS NOT NULL AND a.child_id IS NOT NULL AND a.app_id IS NOT NULL
  UNION ALL
  SELECT 'parent_1_2_0', p.cr_user_id, CAST(NULL AS STRING), 'app',
         JSON_VALUE(a, '$.app_name'), LOWER(JSON_VALUE(a, '$.language')),
         DATE(SAFE_CAST(p.date_of_install AS TIMESTAMP)),
         SAFE_CAST(JSON_VALUE(a, '$.seconds') AS INT64),
         SAFE_CAST(JSON_VALUE(a, '$.sessions') AS INT64),
         IF(JSON_VALUE(a, '$.app_name') = 'ftm',
            LAX_INT64(SAFE.PARSE_JSON(p.ftm_max_level_completed)[JSON_VALUE(a, '$.language')]),
            NULL)
  FROM `curious-reader-parent.analytics.legacy_profiles` AS p,
       UNNEST(JSON_QUERY_ARRAY(p.app_usage_totals)) AS a
  WHERE p.cr_user_id IS NOT NULL AND JSON_VALUE(a, '$.app_name') IS NOT NULL
    AND p.cr_user_id NOT IN (
      SELECT cr_user_id FROM `curious-reader-parent.analytics.device_summary`
      WHERE cr_user_id IS NOT NULL)
),
keyed AS (
  SELECT
    CONCAT(source, '|', user_key, '|', IFNULL(child_id, ''), '|', scope, '|',
           IFNULL(app_id, ''), '|', IFNULL(language, ''))            AS series_key,
    *,
    DIV(DATE_DIFF(CURRENT_DATE(), first_use_date, DAY), 30)           AS month_number
  FROM (
    -- one row per series: a profile can list the same app and language twice
    SELECT source, user_key, child_id, scope, app_id, language,
           MIN(first_use_date)      AS first_use_date,
           SUM(usage_seconds)       AS usage_seconds,
           SUM(usage_sessions)      AS usage_sessions,
           MAX(max_level_completed) AS max_level_completed
    FROM current_totals
    GROUP BY source, user_key, child_id, scope, app_id, language
  )
  WHERE first_use_date IS NOT NULL
)
SELECT
  k.series_key, k.source, k.user_key, k.child_id, k.scope, k.app_id, k.language,
  k.first_use_date,
  k.month_number,
  DATE_ADD(k.first_use_date, INTERVAL k.month_number * 30 - 1 DAY)    AS month_end_date,
  k.usage_seconds, k.usage_sessions, k.max_level_completed,
  CAST(NULL AS INT64)                                                 AS usage_seconds_in_month,
  CAST(NULL AS INT64)                                                 AS usage_sessions_in_month,
  CURRENT_DATE()                                                      AS recorded_on,
  FALSE                                                               AS is_exact
FROM keyed AS k
WHERE k.month_number >= 1
  AND (IFNULL(k.usage_seconds, 0) > 0 OR IFNULL(k.usage_sessions, 0) > 0
       OR IFNULL(k.max_level_completed, 0) > 0)
  AND NOT EXISTS (
    SELECT 1 FROM `curious-reader-parent.analytics.progress_monthly` AS x
    WHERE x.series_key = k.series_key);
