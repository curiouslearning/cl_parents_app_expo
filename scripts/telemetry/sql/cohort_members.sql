-- analytics.cohort_members: one row per cohort and install, rebuilt nightly.
-- MAIN PROJECT ONLY (curious-reader-parent).
--
-- Resolves the definitions in analytics.cohorts (see cohorts.sql):
--   rule   installs in installs_best whose columns match every non-NULL rule
--   list   the ids in cohort_list_members, whether or not the install is in
--          installs_best yet (legacy ids arrive before their adapter does)
--   group  the union of its member cohorts, groups inside groups up to ten
--          levels deep. The depth limit also makes the walk stop if two
--          groups ever name each other.
-- An install appears once per cohort however many ways it qualifies.
--
-- To analyse a cohort, join this table to any view on user_key. Do not
-- re-derive membership from the rule columns.
--
-- Runs at 09:30 UTC, after the 09:00 tables that installs_best reads.
CREATE OR REPLACE TABLE `curious-reader-parent.analytics.cohort_members` AS
WITH RECURSIVE
active AS (
  SELECT * FROM `curious-reader-parent.analytics.cohorts` WHERE is_active
),
direct AS (
  -- rule cohorts
  SELECT c.cohort_id, i.user_key
  FROM active AS c
  JOIN `curious-reader-parent.analytics.installs_best` AS i
    ON  (c.rule_source             IS NULL OR i.source = c.rule_source)
    AND (c.rule_product            IS NULL OR i.product = c.rule_product)
    AND (c.rule_country            IS NULL OR i.country = UPPER(c.rule_country))
    AND (c.rule_language           IS NULL OR i.language = LOWER(c.rule_language)
                                           OR LOWER(c.rule_language) IN UNNEST(i.languages))
    AND (c.rule_campaign_id        IS NULL OR i.campaign_id = c.rule_campaign_id)
    AND (c.rule_acquisition_source IS NULL OR i.acquisition_source = c.rule_acquisition_source)
    AND (c.rule_app_version        IS NULL OR i.app_version = c.rule_app_version)
    AND (c.rule_first_use_from     IS NULL OR i.first_use_date >= c.rule_first_use_from)
    AND (c.rule_first_use_to       IS NULL OR i.first_use_date <= c.rule_first_use_to)
  WHERE c.kind = 'rule'
  UNION DISTINCT
  -- list cohorts
  SELECT c.cohort_id, m.user_key
  FROM active AS c
  JOIN `curious-reader-parent.analytics.cohort_list_members` AS m USING (cohort_id)
  WHERE c.kind = 'list'
),
edges AS (
  SELECT c.cohort_id AS parent_id, child_id
  FROM active AS c, UNNEST(c.member_cohort_ids) AS child_id
  WHERE c.kind = 'group'
),
closure AS (
  SELECT parent_id, child_id, 1 AS depth FROM edges
  UNION ALL
  SELECT k.parent_id, e.child_id, k.depth + 1
  FROM closure AS k
  JOIN edges AS e ON e.parent_id = k.child_id
  WHERE k.depth < 10
),
resolved AS (
  SELECT cohort_id, user_key FROM direct
  UNION DISTINCT
  SELECT k.parent_id AS cohort_id, d.user_key
  FROM closure AS k
  JOIN direct AS d ON d.cohort_id = k.child_id
)
SELECT
  r.cohort_id,
  c.cohort_name,
  c.kind,
  r.user_key,
  i.user_key_type,
  i.source,
  CURRENT_TIMESTAMP() AS resolved_at
FROM resolved AS r
JOIN active AS c USING (cohort_id)
LEFT JOIN `curious-reader-parent.analytics.installs_best` AS i USING (user_key);
