-- analytics.installs_all: one row per install per data source. MAIN PROJECT
-- ONLY (curious-reader-parent). This is the first of the combined views in
-- the analytics unification plan; cohorts are resolved against it.
--
-- It is a VIEW, not a nightly table, so it is always as fresh as the tables
-- under it (device_summary, child_summary, app_summary, legacy_profiles,
-- all rebuilt at 09:00 UTC). bq-nightly-setup.sh creates it once and does not
-- schedule it.
--
-- Column `source` is the DATA source, not where the install came from:
--   parent        builds that report the new record format (summary_v2)
--   parent_1_2_0  the released 1.2.0 app and earlier (old user_profiles format)
-- The legacy Curious Reader sources (legacy_firestore, legacy_ga4) join this
-- UNION when their adapters are written. Where the install came from is in
-- campaign_id / acquisition_source / network.
--
-- An install that updates from 1.2.0 keeps its cr_user_id and then has a row
-- from each source. is_preferred marks the one to count: the newer build's.
-- analytics.installs_best is the same view filtered to is_preferred.
--
-- language is the install's main language, lower-case: the first child's
-- primary language, else the language with the most play time. languages is
-- every language the install has used. The 1.2.0 format records neither an
-- app version nor a campaign, so app_version and campaign_id are NULL there.
CREATE OR REPLACE VIEW `curious-reader-parent.analytics.installs_all` AS
WITH parent_langs AS (
  SELECT
    cr_user_id,
    ARRAY_AGG(DISTINCT LOWER(language) IGNORE NULLS)                      AS languages,
    ARRAY_AGG(LOWER(language) IGNORE NULLS
              ORDER BY usage_seconds DESC LIMIT 1)[SAFE_OFFSET(0)]        AS top_language
  FROM `curious-reader-parent.analytics.app_summary`
  WHERE language IS NOT NULL AND language != ''
  GROUP BY cr_user_id
),
parent_children AS (
  SELECT
    cr_user_id,
    ARRAY_AGG(LOWER(primary_lang) IGNORE NULLS
              ORDER BY created_at LIMIT 1)[SAFE_OFFSET(0)]                AS first_child_language
  FROM `curious-reader-parent.analytics.child_summary`
  WHERE primary_lang IS NOT NULL AND primary_lang != ''
  GROUP BY cr_user_id
),
legacy_langs AS (
  SELECT
    p.cr_user_id,
    ARRAY_AGG(DISTINCT LOWER(JSON_VALUE(a, '$.language')) IGNORE NULLS)   AS languages,
    ARRAY_AGG(LOWER(JSON_VALUE(a, '$.language')) IGNORE NULLS
              ORDER BY SAFE_CAST(JSON_VALUE(a, '$.seconds') AS INT64) DESC
              LIMIT 1)[SAFE_OFFSET(0)]                                    AS top_language
  FROM `curious-reader-parent.analytics.legacy_profiles` AS p,
       UNNEST(JSON_QUERY_ARRAY(p.app_usage_totals)) AS a
  WHERE JSON_VALUE(a, '$.language') IS NOT NULL AND JSON_VALUE(a, '$.language') != ''
  GROUP BY p.cr_user_id
)
SELECT
  d.cr_user_id                                                   AS user_key,
  'cr_user_id'                                                   AS user_key_type,
  d.cr_user_id,
  'parent'                                                       AS source,
  'parent_app'                                                   AS product,
  TRUE                                                           AS is_preferred,
  d.app_package,
  d.app_version,
  DATE(SAFE_CAST(d.date_of_install AS TIMESTAMP))                AS first_use_date,
  d.date_of_install,
  NULLIF(UPPER(COALESCE(NULLIF(d.country_installed, ''), d.country_current)), '') AS country,
  d.country_installed,
  d.country_current,
  COALESCE(c.first_child_language, l.top_language)               AS language,
  IFNULL(l.languages, ARRAY<STRING>[])                           AS languages,
  NULLIF(d.campaign_id, '')                                      AS campaign_id,
  NULLIF(d.source, '')                                           AS acquisition_source,
  d.network,
  d.install_source,
  d.children_count,
  d.synced_at                                                    AS last_reported_at
FROM `curious-reader-parent.analytics.device_summary` AS d
LEFT JOIN parent_langs    AS l USING (cr_user_id)
LEFT JOIN parent_children AS c USING (cr_user_id)

UNION ALL

SELECT
  p.cr_user_id                                                   AS user_key,
  'cr_user_id'                                                   AS user_key_type,
  p.cr_user_id,
  'parent_1_2_0'                                                 AS source,
  'parent_app'                                                   AS product,
  p.cr_user_id NOT IN (
    SELECT cr_user_id FROM `curious-reader-parent.analytics.device_summary`
    WHERE cr_user_id IS NOT NULL)                                AS is_preferred,
  'org.curiouslearningparent.app'                                AS app_package,
  CAST(NULL AS STRING)                                           AS app_version,
  DATE(SAFE_CAST(p.date_of_install AS TIMESTAMP))                AS first_use_date,
  p.date_of_install,
  NULLIF(UPPER(COALESCE(NULLIF(p.country_installed, ''), p.country_current)), '') AS country,
  p.country_installed,
  p.country_current,
  COALESCE(NULLIF(LOWER(p.primary_lang), ''), l.top_language)    AS language,
  IFNULL(l.languages, ARRAY<STRING>[])                           AS languages,
  NULLIF(p.utm_campaign, '')                                     AS campaign_id,
  NULLIF(NULLIF(p.utm_source, ''), '(not set)')                  AS acquisition_source,
  p.network,
  p.install_source,
  1                                                              AS children_count,
  p.exported_at                                                  AS last_reported_at
FROM `curious-reader-parent.analytics.legacy_profiles` AS p
LEFT JOIN legacy_langs AS l USING (cr_user_id)
WHERE p.cr_user_id IS NOT NULL;

CREATE OR REPLACE VIEW `curious-reader-parent.analytics.installs_best` AS
SELECT * FROM `curious-reader-parent.analytics.installs_all` WHERE is_preferred;
