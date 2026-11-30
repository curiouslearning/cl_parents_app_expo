// Metadata + attribution stamps for every telemetry document.
//
// Mirrors the CRcontainer schema: each Firestore document carries a `metadata`
// block (app version, app package, country, language, child_id) and an `attribution` block
// (campaign, source, install source, full UTM set) so the data is segmentable
// server-side without joins — "swahili users from campaign X on 1.4.0" is a
// single-collection filter in Firestore and a WHERE clause in BigQuery.
//
// The pipeline modules (ingest/emit/outbox) are deliberately React-free, so
// AppContext pushes the device facts here via updateStampContext() whenever
// they change (country, language, installSource, installReferrer); each summary
// flush also refreshes the child id. Until the first push, stamps fall back to 'unknown'/'' values —
// stamped fields are always present so the BigQuery schema stays stable.

import Constants from 'expo-constants';
import * as Application from 'expo-application';
import type { InstallReferrerRecord } from '../installReferrer';
import { DocAttribution, DocMetadata } from './types';

export interface StampContext {
  country: string | null; // current device country
  language: string | null; // active content langCode
  childId: string | null;
  installSource: string; // 'play' | 'sideload' | 'unknown'
  installReferrer: InstallReferrerRecord | null;
}

let _ctx: StampContext = {
  country: null,
  language: null,
  childId: null,
  installSource: 'unknown',
  installReferrer: null,
};

/** Push the latest device facts (called from AppContext when they change). */
export function updateStampContext(partial: Partial<StampContext>): void {
  _ctx = { ..._ctx, ...partial };
}

/** Current stamp context (exported for emit.ts and tests). */
export function getStampContext(): StampContext {
  return _ctx;
}

export function appVersion(): string {
  return String(Constants.expoConfig?.version ?? 'unknown');
}

/** Package / bundle id of the running build. */
export function appPackage(): string {
  try {
    return Application.applicationId || 'unknown';
  } catch {
    return 'unknown';
  }
}

const s = (v: unknown): string => (v == null ? '' : String(v));

/**
 * Build the metadata block. `language`/`child_id` are included only when known
 * (matching CRcontainer's convention of leaving language unstamped rather than
 * writing a sentinel).
 */
export function buildMetadata(overrides?: Partial<DocMetadata>): DocMetadata {
  const md: DocMetadata = {
    container_app_version: appVersion(),
    app_package: appPackage(),
    country: _ctx.country ?? 'unknown',
  };
  if (_ctx.language) md.language = _ctx.language;
  if (_ctx.childId) md.child_id = _ctx.childId;
  return { ...md, ...overrides };
}

/**
 * Build the attribution block from the one-time Install Referrer capture.
 * campaign_id prefers the UTM campaign, then the decrypted Meta campaign name;
 * source prefers utm_source, then the Meta app, then the coarse network class.
 * All fields are always-present strings ('' when unknown) so BigQuery columns
 * flatten cleanly.
 */
export function buildAttribution(): DocAttribution {
  const r = _ctx.installReferrer;
  const meta = r?.metaCampaign ?? null;
  const metaCampaignName = meta
    ? s((meta as Record<string, unknown>)['campaign_group_name'] ??
        (meta as Record<string, unknown>)['campaign_name'])
    : '';
  return {
    campaign_id: s(r?.utm.campaign) || metaCampaignName,
    source: s(r?.utm.source) || s(r?.metaSource) || s(r?.network),
    network: s(r?.network),
    install_source: _ctx.installSource,
    utm_source: s(r?.utm.source),
    utm_medium: s(r?.utm.medium),
    utm_campaign: s(r?.utm.campaign),
    utm_term: s(r?.utm.term),
    utm_content: s(r?.utm.content),
  };
}
