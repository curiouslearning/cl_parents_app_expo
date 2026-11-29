jest.mock('../firestore', () => {
  const state = { acks: true };
  const written: string[] = [];
  return {
    isReportingAvailable: () => true,
    writeSessionDocAcked: async (id: string) => {
      if (!state.acks) return new Promise(() => {}); // never resolves (offline)
      written.push(id);
    },
    __state: state,
    __written: written,
  };
});

import {
  appendToOutbox,
  applyPrunes,
  drainOutbox,
  getDroppedEvents,
  peekOutbox,
  pushWithCap,
  OutboxEntry,
} from '../outbox';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const firestoreMock = require('../firestore');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const AsyncStorage = require('@react-native-async-storage/async-storage').default;

const entry = (id: string, sub = 'ftm'): OutboxEntry => ({
  payload_id: id,
  sub_app_id: sub,
  doc: { app_id: sub, data: { n: id } },
});

beforeEach(() => {
  AsyncStorage.__reset();
  firestoreMock.__state.acks = true;
  firestoreMock.__written.length = 0;
});

describe('pushWithCap — prune-oldest', () => {
  it('appends under the cap without pruning', () => {
    const { next, pruned } = pushWithCap([entry('a')], entry('b'), 5);
    expect(next.map((e) => e.payload_id)).toEqual(['a', 'b']);
    expect(pruned).toEqual([]);
  });

  it('prunes the OLDEST entries beyond the cap', () => {
    const base = [entry('a'), entry('b'), entry('c')];
    const { next, pruned } = pushWithCap(base, entry('d'), 3);
    expect(next.map((e) => e.payload_id)).toEqual(['b', 'c', 'd']);
    expect(pruned.map((e) => e.payload_id)).toEqual(['a']);
  });
});

describe('applyPrunes — dropped-event accounting', () => {
  it('counts totals, per sub_app, and first/last timestamps', () => {
    const empty = { total: 0, by_sub_app: {}, first_dropped_at: null, last_dropped_at: null };
    const d1 = applyPrunes(empty, [entry('a', 'ftm'), entry('b', 'assessment')], '2026-09-24T01:00:00Z');
    expect(d1.total).toBe(2);
    expect(d1.by_sub_app).toEqual({ ftm: 1, assessment: 1 });
    expect(d1.first_dropped_at).toBe('2026-09-24T01:00:00Z');
    const d2 = applyPrunes(d1, [entry('c', 'ftm')], '2026-09-24T02:00:00Z');
    expect(d2.total).toBe(3);
    expect(d2.by_sub_app.ftm).toBe(2);
    expect(d2.first_dropped_at).toBe('2026-09-24T01:00:00Z'); // sticky
    expect(d2.last_dropped_at).toBe('2026-09-24T02:00:00Z');
  });
});

describe('outbox — deliver-then-toss', () => {
  it('drains queued events on ack and deletes them locally', async () => {
    await appendToOutbox(entry('e1'));
    await appendToOutbox(entry('e2'));
    expect((await peekOutbox()).length).toBe(2);
    await drainOutbox();
    expect(firestoreMock.__written).toEqual(['e1', 'e2']);
    expect(await peekOutbox()).toEqual([]);
  });

  it('records dropped counters when the cap prunes (visible in summary data)', async () => {
    // Simulate a full queue by pushing beyond a synthetic small cap via the
    // pure helpers, then verify the persisted counter path with appendToOutbox
    // + a pre-seeded queue at OUTBOX_CAP.
    const big = Array.from({ length: 5000 }, (_, i) => entry(`p${i}`));
    await AsyncStorage.setItem('@cr_session_outbox_v1', JSON.stringify(big));
    await appendToOutbox(entry('newest', 'assessment'));
    const q = await peekOutbox();
    expect(q.length).toBe(5000);
    expect(q[0].payload_id).toBe('p1'); // oldest pruned
    expect(q[q.length - 1].payload_id).toBe('newest');
    const dropped = await getDroppedEvents();
    expect(dropped.total).toBe(1);
    expect(dropped.by_sub_app).toEqual({ ftm: 1 });
    expect(dropped.first_dropped_at).not.toBeNull();
  });
});
