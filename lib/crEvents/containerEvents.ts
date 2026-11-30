// First-party container events → the normal crEvents session pipeline.
//
// One tiny helper so every container surface (onboarding, milestones) emits
// through the same envelope: validated,
// stamped with metadata/attribution, queued in the capped outbox, delivered on
// server ack. Fire-and-forget and never throws — telemetry must not break
// product code.
//
// sub_app_id conventions (BigQuery filter keys — keep stable):
//   'cr-onboarding'   onboarding_step events
//   'cr-milestones'   ad-conversion milestones mirrored for BigQuery analysis
//   'cr-parent-container' daily_usage + child_daily_usage rollups (emit.ts
//                     calls ingest directly)
//   ('cr-notifications' and read-aloud events are no longer emitted.)

import { appLog } from '../appLog';
import { getOrCreateCrUserId } from '../userId';
import { genUuid } from './emit';
import { ingestCrEvent } from './ingest';

export async function emitContainerEvent(
  subAppId: string,
  data: Record<string, unknown>,
): Promise<void> {
  try {
    const crUserId = await getOrCreateCrUserId();
    await ingestCrEvent({
      payload_id: genUuid(),
      cr_user_id: crUserId,
      sub_app_id: subAppId,
      payload_version: 1,
      collection: 'user_sessions_data',
      timestamp: new Date().toISOString(),
      data,
    });
  } catch (e) {
    appLog('CR_EVENT', `container event emit failed (${String(data?.type)}): ${String(e).slice(0, 120)}`);
  }
}
