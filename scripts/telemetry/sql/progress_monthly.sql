-- analytics.progress_monthly: where each learner stood at the end of each
-- month of use. MAIN PROJECT ONLY (curious-reader-parent).
--
-- One row per learner, scope and month in which the learner used the app.
-- Rows are only ever added: a row is never updated or removed, and a month
-- with no use writes no row (the previous row still describes the learner).
--
-- A month is 30 days counted from the learner's first use, not a calendar
-- month: month 1 is days 0 to 29, month 2 is days 30 to 59, and so on.
-- month_number shows gaps when months are skipped.
--
-- scope:
--   learner  the learner's overall totals (app_id and language are NULL)
--   app      one app in one language, with max_level_completed for
--            Feed the Monster
-- Never add learner rows and app rows together.
--
-- A learner is an install's child. The 1.2.0 format has one implied child
-- per install, so child_id is NULL there.
--
-- Two ways a row is made:
--   A. 1.2.0 learner rows are worked out from the per-day history the old
--      app keeps in its profile (usage_by_date), so every past month is
--      exact and a phone that reports late still lands in the right month.
--   B. Everything else is a snapshot: on the night a learner passes the end
--      of a month, the lifetime totals are copied as they stand. A phone
--      that is offline across a month end reports later, and that play is
--      then counted in the following month.
-- is_exact is FALSE only for rows written by the one-time catch-up in
-- progress_monthly_catchup.sql, which had to use totals from after the
-- month had ended.
--
-- Runs at 09:30 UTC, after the 09:00 tables it reads.
CREATE TABLE IF NOT EXISTS `curious-reader-parent.analytics.progress_monthly` (
  series_key              STRING NOT NULL OPTIONS (description = 'source|user_key|child_id|scope|app_id|language: one learner and scope'),
  source                  STRING NOT NULL OPTIONS (description = 'Data source: parent | parent_1_2_0'),
  user_key                STRING NOT NULL OPTIONS (description = 'The install id (cr_user_id); join to cohort_members on this'),
  child_id                STRING          OPTIONS (description = 'The child; NULL for the 1.2.0 format'),
  scope                   STRING NOT NULL OPTIONS (description = 'learner | app'),
  app_id                  STRING          OPTIONS (description = 'scope = app: the app, e.g. ftm'),
  language                STRING          OPTIONS (description = 'scope = app: the language, lower-case'),
  first_use_date          DATE   NOT NULL OPTIONS (description = 'Day the month count starts from'),
  month_number            INT64  NOT NULL OPTIONS (description = '1 = first 30 days of use, 2 = the next 30, ...'),
  month_end_date          DATE   NOT NULL OPTIONS (description = 'Last day of that month'),
  usage_seconds           INT64           OPTIONS (description = 'Lifetime seconds at the end of the month'),
  usage_sessions          INT64           OPTIONS (description = 'Lifetime sessions at the end of the month'),
  max_level_completed     INT64           OPTIONS (description = 'Feed the Monster levels completed at the end of the month; NULL where unknown'),
  usage_seconds_in_month  INT64           OPTIONS (description = 'Seconds used during this month alone; NULL where unknown'),
  usage_sessions_in_month INT64           OPTIONS (description = 'Sessions during this month alone; NULL where unknown'),
  recorded_on             DATE   NOT NULL OPTIONS (description = 'Day the row was written'),
  is_exact                BOOL   NOT NULL OPTIONS (description = 'FALSE = one-time catch-up row whose totals were read after the month ended')
)
PARTITION BY recorded_on
CLUSTER BY user_key
OPTIONS (description = 'Per-learner totals at the end of each 30-day month of use. Insert-only.');

-- A. 1.2.0 learner rows, exact, from the per-day history.
INSERT INTO `curious-reader-parent.analytics.progress_monthly`
WITH days AS (
  SELECT
    p.cr_user_id                                          AS user_key,
    DATE(SAFE_CAST(p.date_of_install AS TIMESTAMP))       AS first_use_date,
    SAFE_CAST(JSON_VALUE(u, '$.date') AS DATE)            AS day,
    SAFE_CAST(JSON_VALUE(u, '$.seconds') AS INT64)        AS seconds,
    SAFE_CAST(JSON_VALUE(u, '$.sessions') AS INT64)       AS sessions
  FROM `curious-reader-parent.analytics.legacy_profiles` AS p,
       UNNEST(JSON_QUERY_ARRAY(p.usage_by_date)) AS u
  WHERE p.cr_user_id IS NOT NULL
),
months AS (
  SELECT
    user_key,
    first_use_date,
    -- A phone's local date can fall just before the install's UTC date.
    GREATEST(DIV(DATE_DIFF(day, first_use_date, DAY), 30) + 1, 1) AS month_number,
    SUM(IFNULL(seconds, 0))                               AS seconds_in_month,
    SUM(IFNULL(sessions, 0))                              AS sessions_in_month
  FROM days
  WHERE first_use_date IS NOT NULL AND day IS NOT NULL
  GROUP BY 1, 2, 3
  HAVING SUM(IFNULL(seconds, 0)) > 0 OR SUM(IFNULL(sessions, 0)) > 0
),
running AS (
  SELECT
    *,
    DATE_ADD(first_use_date, INTERVAL month_number * 30 - 1 DAY)  AS month_end_date,
    SUM(seconds_in_month)  OVER (PARTITION BY user_key ORDER BY month_number) AS usage_seconds,
    SUM(sessions_in_month) OVER (PARTITION BY user_key ORDER BY month_number) AS usage_sessions
  FROM months
)
SELECT
  CONCAT('parent_1_2_0|', user_key, '||learner||')        AS series_key,
  'parent_1_2_0'                                          AS source,
  user_key,
  CAST(NULL AS STRING)                                    AS child_id,
  'learner'                                               AS scope,
  CAST(NULL AS STRING)                                    AS app_id,
  CAST(NULL AS STRING)                                    AS language,
  first_use_date,
  month_number,
  month_end_date,
  usage_seconds,
  usage_sessions,
  CAST(NULL AS INT64)                                     AS max_level_completed,
  seconds_in_month                                        AS usage_seconds_in_month,
  sessions_in_month                                       AS usage_sessions_in_month,
  CURRENT_DATE()                                          AS recorded_on,
  TRUE                                                    AS is_exact
FROM running AS r
WHERE month_end_date < CURRENT_DATE()
  AND NOT EXISTS (
    SELECT 1 FROM `curious-reader-parent.analytics.progress_monthly` AS x
    WHERE x.series_key = CONCAT('parent_1_2_0|', r.user_key, '||learner||')
      AND x.month_number = r.month_number);

-- B. Snapshots, for every series whose month ended in the last three days.
-- Three days, not one, so a missed nightly run does not lose the month.
INSERT INTO `curious-reader-parent.analytics.progress_monthly`
WITH current_totals AS (
  -- parent: each child overall
  SELECT 'parent' AS source, cr_user_id AS user_key, child_id, 'learner' AS scope,
         CAST(NULL AS STRING) AS app_id, CAST(NULL AS STRING) AS language,
         DATE(SAFE_CAST(created_at AS TIMESTAMP)) AS first_use_date,
         child_usage_seconds AS usage_seconds, child_usage_sessions AS usage_sessions,
         CAST(NULL AS INT64) AS max_level_completed
  FROM `curious-reader-parent.analytics.child_summary`
  WHERE cr_user_id IS NOT NULL AND child_id IS NOT NULL
  UNION ALL
  -- parent: each child's apps
  SELECT 'parent', a.cr_user_id, a.child_id, 'app', a.app_id, LOWER(a.language),
         DATE(SAFE_CAST(c.created_at AS TIMESTAMP)),
         a.usage_seconds, a.usage_sessions, a.max_level_completed
  FROM `curious-reader-parent.analytics.app_summary` AS a
  JOIN `curious-reader-parent.analytics.child_summary` AS c USING (cr_user_id, child_id)
  WHERE a.cr_user_id IS NOT NULL AND a.child_id IS NOT NULL AND a.app_id IS NOT NULL
  UNION ALL
  -- 1.2.0: each install's apps (its learner rows come from part A)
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
    -- an install that has moved to the new format is tracked there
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
),
last_row AS (
  SELECT series_key,
         ARRAY_AGG(STRUCT(usage_seconds, usage_sessions, max_level_completed)
                   ORDER BY month_number DESC LIMIT 1)[OFFSET(0)]     AS prev,
         MAX(month_number)                                           AS last_month
  FROM `curious-reader-parent.analytics.progress_monthly`
  GROUP BY series_key
)
SELECT
  k.series_key, k.source, k.user_key, k.child_id, k.scope, k.app_id, k.language,
  k.first_use_date,
  k.month_number,
  DATE_ADD(k.first_use_date, INTERVAL k.month_number * 30 - 1 DAY)    AS month_end_date,
  k.usage_seconds, k.usage_sessions, k.max_level_completed,
  k.usage_seconds  - IFNULL(l.prev.usage_seconds, 0)                  AS usage_seconds_in_month,
  k.usage_sessions - IFNULL(l.prev.usage_sessions, 0)                 AS usage_sessions_in_month,
  CURRENT_DATE()                                                      AS recorded_on,
  TRUE                                                                AS is_exact
FROM keyed AS k
LEFT JOIN last_row AS l USING (series_key)
WHERE k.month_number >= 1
  -- the month ended within the last three days
  AND DATE_DIFF(CURRENT_DATE(),
                DATE_ADD(k.first_use_date, INTERVAL k.month_number * 30 - 1 DAY), DAY) BETWEEN 1 AND 3
  -- not already written
  AND (l.last_month IS NULL OR l.last_month < k.month_number)
  -- the learner used it since the last row
  AND (IFNULL(k.usage_seconds, 0)  > IFNULL(l.prev.usage_seconds, 0)
    OR IFNULL(k.usage_sessions, 0) > IFNULL(l.prev.usage_sessions, 0)
    OR IFNULL(k.max_level_completed, 0) > IFNULL(l.prev.max_level_completed, 0));
