// Public surface for the crEvents pipeline.
export * from './types';
export { ingestCrEvent, setDataSyncDebugMode, isDataSyncDebugMode, getRecentIngests } from './ingest';
export { flushContainerProfile, flushContainerProfileIfStale } from './emit';
export type {
  ProfileFlushContext,
  AppUsageTotal,
  UsageByDateEntry,
} from './emit';
export {
  isReportingAvailable,
  getReportingDisabledReason,
  isFirestoreSyncDisabledByFlag,
  getPendingWritesCount,
  shouldWarnReportingDisabled,
  ensureSignedIn,
  getLastServerAckAt,
} from './firestore';
export type { ReportingDisabledReason } from './firestore';
export { drainOutbox, getOutboxDepth, getDroppedEvents } from './outbox';
export { recordReadAloudPlay, getReadAloudCounts, getOrCreateChildId } from './deviceState';
export { updateStampContext } from './stamps';
export { emitContainerEvent } from './containerEvents';
