// First-party container events → the normal crEvents session pipeline.
//
// One tiny helper so every container surface (onboarding, milestones,
// read-aloud, notifications) emits through the same envelope: validated,
// stamped with metadata/attribution, queued in the capped outbox, delivered on
// server ack. Fire-and-forget and never throws — telemetry must not break
// product code.
//
// sub_app_id conventions (BigQuery filter keys — keep stable):
//   'cr-onboarding'   onboarding step / video / commit / read-aloud events
//   'cr-milestones'   ad-conversion milestones mirrored for BigQuery analysis
//   'cr-notifications' notification lifecycle + notification read-aloud
//   'cr-parent-container' daily_usage rollups (emitted by emit.ts)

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
