// Payload envelope contract — canonical copy in docs/standalone-game-spec-data.md.
// Sub-apps post { type: 'cr_event', payload: CrEventPayload } over the
// react-native-webview bridge; the container validates, deduplicates, and
// persists each envelope offline-first, syncing to this build's reporting
// Firestore when connectivity allows (DEVSPEC §15.0: main builds →
// curious-reader-parent, study builds → crparent-cms).
//
// Two collections only (v2 model):
// - user_sessions_data: append-only events. Held in a capped on-device outbox
//   until the server acknowledges the write, then deleted locally.
// - summary_data: device-authoritative aggregates. The device holds the
//   canonical state and flushes idempotent full-replace documents; summary
//   state lives on the device forever.
// The former `user_profiles` collection is retired; its contents live in
// summary_data `install` / `child` records (see emit.ts).

export type CrCollection = 'summary_data' | 'user_sessions_data';
export type CrOp = 'add' | 'replace';

export interface CrEventPayload {
  payload_id: string; // UUID v4 — idempotency key
  cr_user_id: string; // may be '' from a sub-app; the container backfills it
  sub_app_id: string; // 'ftm', 'assessment', 'cr-parent-container', 'cr-onboarding', 'cr-milestones', …
  payload_version: 1;
  collection: CrCollection;
  timestamp: string; // ISO-8601 UTC
  data: Record<string, unknown>;
  options?: Record<string, CrOp>; // summary_data only; default per-field 'replace'
}

// Result of a single ingestCrEvent() call.
// - accepted : validated and applied (session queued in the outbox, or summary
//              ops applied to the device-authoritative state)
// - duplicate: payload_id already processed (summary_data dedup)
// - skipped  : validated but persistence skipped (reporting unavailable: build
//              flag / web / Expo Go / study config placeholders / no native
//              module)
// - rejected : failed envelope validation; nothing written
// - failed   : validated but the local apply/queue failed; NOT marked
//              processed, so the payload can be retried on replay
export type IngestStatus = 'accepted' | 'duplicate' | 'skipped' | 'rejected' | 'failed';

export interface IngestResult {
  status: IngestStatus;
  reason?: string;
  payloadId?: string;
  collection?: CrCollection;
  subAppId?: string;
}

// One entry in the in-memory ring buffer surfaced in Settings → Developer.
export interface RecentIngest {
  collection: string;
  subAppId: string;
  time: number; // epoch ms when ingested
  status: IngestStatus;
  payloadIdPrefix: string; // first 8 chars of payload_id
}

// ---- v2 document stamps ------------------------------------------------------
// Every document written to the telemetry Firestore carries these two blocks so
// the data is segmentable without joins (mirrors the CRcontainer schema).

export interface DocMetadata {
  container_app_version: string;
  // Android applicationId / iOS bundle id of the build that wrote the doc
  // (e.g. 'org.curiouslearningparent.app'); 'unknown' on web.
  app_package: string;
  country: string; // current device country, or 'unknown'
  language?: string; // langCode where applicable
  child_id?: string;
}

export interface DocAttribution {
  campaign_id: string;
  source: string;
  network: string;
  install_source: string; // 'play' | 'sideload' | 'unknown'
  utm_source: string;
  utm_medium: string;
  utm_campaign: string;
  utm_term: string;
  utm_content: string;
}

// record_type discriminator on summary_data documents.
export type SummaryRecordType = 'install' | 'child' | 'app_summary';
