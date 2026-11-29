jest.mock('../firestore', () => ({
  isReportingAvailable: () => true,
  shouldWarnReportingDisabled: () => false,
  getPendingWritesCount: () => 0,
  ensureSignedIn: async () => true,
  writeSessionDocAcked: async () => {},
  writeSummaryDoc: () => {},
  serverTimestamp: () => ({ __serverTimestamp: true }),
}));

// Capture outbox appends instead of exercising the real queue (outbox has its
// own test file). scheduleDrain is a no-op so no timers linger.
jest.mock('../outbox', () => {
  const appended: Array<{ payload_id: string; sub_app_id: string; doc: any }> = [];
  return {
    appendToOutbox: async (entry: any) => {
      appended.push(entry);
    },
    scheduleDrain: () => {},
    getDroppedEvents: async () => ({
      total: 0,
      by_sub_app: {},
      first_dropped_at: null,
      last_dropped_at: null,
    }),
    __appended: appended,
  };
});

jest.mock('../../userId', () => ({
  getOrCreateCrUserId: jest.fn(async () => 'BACKFILLED-USER'),
}));

import {
  pushProcessedId,
  markProcessedId,
  hasProcessedId,
  ingestCrEvent,
} from '../ingest';
import { appAggKey, getAppAggregates, getOrCreateChildId } from '../deviceState';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const outboxMock = require('../outbox');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const deviceState = require('../deviceState');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const AsyncStorage = require('@react-native-async-storage/async-storage').default;

const UUID = '11111111-2222-4333-8444-555555555555';

beforeEach(() => {
  AsyncStorage.__reset();
  outboxMock.__appended.length = 0;
});

describe('pushProcessedId — dedup ring buffer', () => {
  it('appends a new id', () => {
    expect(pushProcessedId([], 'a')).toEqual(['a']);
  });

  it('is a no-op for an already-present id', () => {
    expect(pushProcessedId(['a', 'b'], 'a')).toEqual(['a', 'b']);
  });

  it('drops the oldest beyond the cap', () => {
    const out = pushProcessedId(['a', 'b', 'c'], 'd', 3);
    expect(out).toEqual(['b', 'c', 'd']);
  });
});

describe('markProcessedId / hasProcessedId roundtrip', () => {
  it('persists and reads back through AsyncStorage', async () => {
    expect(await hasProcessedId('x')).toBe(false);
    await markProcessedId('x');
    expect(await hasProcessedId('x')).toBe(true);
  });
});

describe('ingestCrEvent — session events', () => {
  it('backfills an empty cr_user_id and queues a stamped doc in the outbox', async () => {
    const r = await ingestCrEvent({
      payload_id: UUID,
      cr_user_id: '',
      sub_app_id: 'ftm',
      payload_version: 1,
      collection: 'user_sessions_data',
      timestamp: '2026-06-11T14:14:03.023Z',
      data: { type: 'level_completed' },
    });
    expect(r.status).toBe('accepted');
    expect(outboxMock.__appended).toHaveLength(1);
    const entry = outboxMock.__appended[0];
    expect(entry.payload_id).toBe(UUID);
    expect(entry.doc.cr_user_id).toBe('BACKFILLED-USER');
    expect(entry.doc.app_id).toBe('ftm');
    expect(entry.doc.schema_version).toBe(2);
    // Always-present stamps (segmentable without joins).
    expect(entry.doc.metadata).toEqual(
      expect.objectContaining({
        country: expect.any(String),
        app_package: 'org.curiouslearningparent.test',
      }),
    );
    expect(entry.doc.attribution).toEqual(
      expect.objectContaining({ campaign_id: expect.any(String), install_source: expect.any(String) }),
    );
    expect(typeof entry.doc.child_id).toBe('string');
  });

  it('rejects the retired user_profiles collection', async () => {
    const r = await ingestCrEvent({
      payload_id: UUID,
      cr_user_id: 'u1',
      sub_app_id: 'cr-profile',
      payload_version: 1,
      collection: 'user_profiles',
      timestamp: '2026-06-11T14:14:03.023Z',
      data: { a: 1 },
    });
    expect(r.status).toBe('rejected');
    expect(outboxMock.__appended).toHaveLength(0);
  });
});

describe('ingestCrEvent — sub-app summary payloads', () => {
  const payload = {
    payload_id: UUID,
    cr_user_id: 'u1',
    sub_app_id: 'ftm',
    payload_version: 1,
    collection: 'summary_data',
    timestamp: '2026-06-11T14:14:03.023Z',
    data: { score: 5, lang: 'english' },
    options: { score: 'add' },
  };

  it('applies ops to the local aggregate and dedups a replay', async () => {
    const first = await ingestCrEvent(payload);
    const second = await ingestCrEvent(payload);
    expect(first.status).toBe('accepted');
    expect(second.status).toBe('duplicate');

    const childId = await getOrCreateChildId();
    const aggs = await getAppAggregates();
    const key = appAggKey(childId, 'ftm', 'english');
    // Applied exactly once despite the replay.
    expect(aggs[key]).toEqual({ score: 5, lang: 'english' });
  });

  it('does NOT mark processed when the local apply fails, and a later replay succeeds once', async () => {
    const spy = jest
      .spyOn(deviceState, 'applyAppSummary')
      .mockRejectedValueOnce(new Error('storage full'));

    const failed = await ingestCrEvent(payload);
    expect(failed.status).toBe('failed');
    expect(await hasProcessedId(UUID)).toBe(false);

    const retried = await ingestCrEvent(payload);
    expect(retried.status).toBe('accepted');
    expect(await hasProcessedId(UUID)).toBe(true);

    const replayed = await ingestCrEvent(payload);
    expect(replayed.status).toBe('duplicate');

    const childId = await getOrCreateChildId();
    const aggs = await getAppAggregates();
    expect(aggs[appAggKey(childId, 'ftm', 'english')]).toEqual({ score: 5, lang: 'english' });
    spy.mockRestore();
  });
});
