-- analytics.cohorts and analytics.cohort_list_members: the hand-maintained
-- side of the cohort layer. MAIN PROJECT ONLY (curious-reader-parent).
--
-- These two tables hold what people define. They are created once (IF NOT
-- EXISTS) and never rebuilt, so nothing here is scheduled. The nightly query
-- cohort_members.sql turns them into the resolved member list.
--
-- A cohort is one of three kinds:
--   rule   every install matching the rule_* columns. A NULL rule column
--          means "any". New installs that match join by themselves.
--   list   an explicit set of ids, kept in cohort_list_members.
--   group  the union of other cohorts, named in member_cohort_ids. Groups
--          may contain groups.
--
-- cohort_id is a short stable key used in joins (lower-case, hyphens).
-- cohort_name is the human-readable name shown in every answer and chart;
-- it is required and should say what the cohort is without looking it up.
CREATE TABLE IF NOT EXISTS `curious-reader-parent.analytics.cohorts` (
  cohort_id               STRING NOT NULL OPTIONS (description = 'Short stable key, e.g. parent-india-2026-10'),
  cohort_name             STRING NOT NULL OPTIONS (description = 'Human-readable name, e.g. "Parent app: India, started October 2026"'),
  description             STRING          OPTIONS (description = 'What the cohort is for and who asked for it'),
  owner                   STRING          OPTIONS (description = 'Person or team responsible for the definition'),
  kind                    STRING NOT NULL OPTIONS (description = 'rule | list | group'),
  rule_source             STRING          OPTIONS (description = 'Data source: parent | parent_1_2_0 (later legacy_firestore, legacy_ga4)'),
  rule_product            STRING          OPTIONS (description = 'Product, e.g. parent_app'),
  rule_country            STRING          OPTIONS (description = 'ISO 3166 two-letter country, upper-case'),
  rule_language           STRING          OPTIONS (description = 'Language name, lower-case; matches any language the install has used'),
  rule_campaign_id        STRING          OPTIONS (description = 'Campaign the install came from'),
  rule_acquisition_source STRING          OPTIONS (description = 'Where the install came from, e.g. google-play'),
  rule_app_version        STRING          OPTIONS (description = 'App version; not recorded by the 1.2.0 format'),
  rule_first_use_from     DATE            OPTIONS (description = 'First use on or after this date'),
  rule_first_use_to       DATE            OPTIONS (description = 'First use on or before this date'),
  member_cohort_ids       ARRAY<STRING>   OPTIONS (description = 'kind = group: the cohort_ids it is made of'),
  is_active               BOOL   NOT NULL OPTIONS (description = 'FALSE keeps the definition but drops it from cohort_members'),
  created_at              TIMESTAMP NOT NULL,
  created_by              STRING
)
OPTIONS (description = 'Cohort definitions. Hand-maintained; resolved nightly into cohort_members.');

CREATE TABLE IF NOT EXISTS `curious-reader-parent.analytics.cohort_list_members` (
  cohort_id   STRING NOT NULL OPTIONS (description = 'A cohort of kind = list'),
  user_key    STRING NOT NULL OPTIONS (description = 'The install id (cr_user_id)'),
  added_at    TIMESTAMP NOT NULL,
  note        STRING
)
OPTIONS (description = 'Explicit members of list cohorts. Hand-loaded; resolved nightly into cohort_members.');
