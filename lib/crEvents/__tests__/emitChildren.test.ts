/** Per-child summary flush (DEVSPEC §15.3, §15.5a; TESTSPEC §3.21). */
const written: Record<string, Record<string, unknown>>[] = [];
const docs = new Map<string, Record<string, unknown>>();
const writeCount = new Map<string, number>();

jest.mock('../firestore', () => ({
  writeSummaryDoc: (docId: string, doc: Record<string, unknown>) => {
    docs.set(docId, doc);
    writeCount.set(docId, (writeCount.get(docId) ?? 0) + 1);
    written.push({ [docId]: doc });
  },
  serverTimestamp: () => null,
  isReportingAvailable: () => true,
  writeSessionDocAcked: async () => undefined,
  ensureSignedIn: async () => true,
  getPendingWritesCount: () => 0,
  shouldWarnReportingDisabled: () => false,
  getReportingDisabledReason: () => null,
}));

import {
  flushContainerProfile,
  registerChildFlushHooks,
  type ChildFlushEntry,
  type ProfileFlushContext,
} from '../emit';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const AsyncStorage = require('@react-native-async-storage/async-storage').default;

const settle = async () => {
  for (let i = 0; i < 40; i += 1) await new Promise((r) => setImmediate(r));
};

function child(id: string, over: Partial<ChildFlushEntry> = {}): ChildFlushEntry {
  return {
    childId: id,
    avatar: 'a01',
    createdAt: '2026-11-01T00:00:00.000Z',
    removedAt: null,
    usageSeconds: 0,
    usageSessions: 0,
    appUsageTotals: [],
    usageByDate: [],
    dailyEmitted: null,
    ...over,
  };
}

function ctx(children: ChildFlushEntry[] | undefined): ProfileFlushContext {
  return {
    primaryLang: 'english',
    secondaryLang: null,
    countryCurrent: 'NG',
    dateOfInstall: '2026-11-01T00:00:00.000Z',
    countryInstalled: 'NG',
    onboardingLevel: 'all',
    onboardingVideoPct: null,
    onboardingCommitChoice: null,
    remindersOptIn: null,
    parentUsageSeconds: 10,
    parentUsageSessions: 1,
    childUsageSeconds: 400,
    childUsageSessions: 4,
    appUsageTotals: [],
    usageByDate: [],
    installSource: 'sideload',
    installReferrer: null,
    children,
  };
}

beforeEach(async () => {
  docs.clear();
  writeCount.clear();
  written.length = 0;
  AsyncStorage.__reset();
  await AsyncStorage.setItem('@curious_reader_cr_user_id', 'DEVICE');
});

describe('flush with several children', () => {
  it('writes a child record and app_summary records for every live child under one device id', async () => {
    flushContainerProfile(
      ctx([
        child('kid-a', {
          usageSeconds: 300,
          usageSessions: 3,
          appUsageTotals: [{ app_name: 'ftm', language: 'english', seconds: 200, sessions: 2 }],
        }),
        child('kid-b', {
          avatar: 'a02',
          usageSeconds: 100,
          usageSessions: 1,
          appUsageTotals: [{ app_name: 'ftm', language: 'english', seconds: 100, sessions: 1 }],
        }),
      ]),
    );
    await settle();

    expect(docs.get('DEVICE')).toMatchObject({ record_type: 'install', cr_user_id: 'DEVICE' });
    expect(docs.get('DEVICE__kid-a')).toMatchObject({
      record_type: 'child',
      cr_user_id: 'DEVICE',
      child_id: 'kid-a',
      child_usage_seconds: 300,
      created_at: '2026-11-01T00:00:00.000Z',
      removed_at: null,
    });
    expect(docs.get('DEVICE__kid-b')).toMatchObject({ child_id: 'kid-b', avatar: 'a02', child_usage_seconds: 100 });
    expect((docs.get('DEVICE__kid-b')!.metadata as { child_id: string }).child_id).toBe('kid-b');
    expect(docs.get('DEVICE__kid-a__ftm__english')).toMatchObject({ child_id: 'kid-a', usage_seconds: 200 });
    expect(docs.get('DEVICE__kid-b__ftm__english')).toMatchObject({ child_id: 'kid-b', usage_seconds: 100 });
  });

  it('writes a removed child once with removed_at, reports it, and leaves its app_summary alone', async () => {
    const flushed: string[] = [];
    registerChildFlushHooks({
      onRemovedFlushed: (id) => flushed.push(id),
      onChildDailyEmitted: () => {},
    });
    flushContainerProfile(
      ctx([
        child('kid-a'),
        child('kid-x', {
          removedAt: '2026-11-16T09:00:00.000Z',
          usageSeconds: 50,
          appUsageTotals: [{ app_name: 'ftm', language: 'english', seconds: 50, sessions: 1 }],
        }),
      ]),
    );
    await settle();
    expect(docs.get('DEVICE__kid-x')).toMatchObject({
      record_type: 'child',
      removed_at: '2026-11-16T09:00:00.000Z',
      child_usage_seconds: 50,
    });
    expect(docs.has('DEVICE__kid-x__ftm__english')).toBe(false);
    expect(flushed).toEqual(['kid-x']);
  });

  it('reports habit fields per child and per phone, not on a removed child', async () => {
    const c = ctx([
      child('kid-a', { habit: { inHabit: true, daysInHabit: 3, longestHabitDays: 9, asOf: '2026-11-20' } }),
      child('kid-x', {
        removedAt: '2026-11-16T09:00:00.000Z',
        habit: { inHabit: true, daysInHabit: 1, longestHabitDays: 1, asOf: '2026-11-20' },
      }),
    ]);
    c.habit = { inHabit: true, daysInHabit: 5, longestHabitDays: 12, asOf: '2026-11-20' };
    flushContainerProfile(c);
    await settle();
    expect(docs.get('DEVICE')).toMatchObject({
      in_habit: true,
      days_in_habit: 5,
      longest_habit_days: 12,
      habit_as_of: '2026-11-20',
    });
    expect(docs.get('DEVICE__kid-a')).toMatchObject({
      in_habit: true,
      days_in_habit: 3,
      longest_habit_days: 9,
      habit_as_of: '2026-11-20',
    });
    expect(docs.get('DEVICE__kid-x')).not.toHaveProperty('in_habit');
  });

  it('writes the parent\'s own app usage as parent app_summary records, never on a child', async () => {
    const c = ctx([child('kid-a')]);
    c.parentAppUsageTotals = [{ app_name: 'parent-tips', language: 'english', seconds: 90, sessions: 2 }];
    flushContainerProfile(c);
    await settle();
    expect(docs.get('DEVICE__parent__parent-tips__english')).toMatchObject({
      record_type: 'app_summary',
      audience: 'parent',
      child_id: 'parent',
      usage_seconds: 90,
      usage_sessions: 2,
    });
    expect(docs.has('DEVICE__kid-a__parent-tips__english')).toBe(false);
  });

  it('emits child_daily_usage once per (child, closed day with play) and advances that child\'s mark', async () => {
    const marks: [string, string][] = [];
    registerChildFlushHooks({
      onRemovedFlushed: () => {},
      onChildDailyEmitted: (id, date) => marks.push([id, date]),
    });
    const today = new Date();
    const key = (offset: number) => {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset);
      return `${d.getFullYear()}-${`${d.getMonth() + 1}`.padStart(2, '0')}-${`${d.getDate()}`.padStart(2, '0')}`;
    };
    flushContainerProfile(
      ctx([
        child('kid-a', {
          dailyEmitted: key(3),
          usageByDate: [
            { date: key(3), seconds: 60, sessions: 1 }, // already emitted
            { date: key(2), seconds: 120, sessions: 1 },
            { date: key(1), seconds: 0, sessions: 0 }, // no play: skipped
            { date: key(0), seconds: 30, sessions: 1 }, // today: still open
          ],
        }),
        child('kid-b', { usageByDate: [{ date: key(1), seconds: 45, sessions: 1 }] }),
      ]),
    );
    await settle();
    expect(marks).toEqual([
      ['kid-a', key(2)],
      ['kid-b', key(1)],
    ]);
    const outbox = JSON.parse((await AsyncStorage.getItem('@cr_session_outbox_v1')) ?? '[]');
    const events = outbox
      .filter((e: { doc: { data: Record<string, unknown> } }) => e.doc.data.type === 'child_daily_usage')
      .map((e: { doc: { child_id: string; data: Record<string, unknown> } }) => {
        // The session doc itself is stamped with the child the event is about.
        expect(e.doc.child_id).toBe(e.doc.data.child_id);
        return e.doc.data;
      });
    expect(events).toEqual([
      { type: 'child_daily_usage', child_id: 'kid-a', date: key(2), seconds: 120, sessions: 1 },
      { type: 'child_daily_usage', child_id: 'kid-b', date: key(1), seconds: 45, sessions: 1 },
    ]);
  });

  it('two flushes started together emit each closed day once', async () => {
    registerChildFlushHooks({ onRemovedFlushed: () => {}, onChildDailyEmitted: () => {} });
    const d = new Date();
    const y = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1);
    const yKey = `${y.getFullYear()}-${`${y.getMonth() + 1}`.padStart(2, '0')}-${`${y.getDate()}`.padStart(2, '0')}`;
    const c = ctx([child('kid-race', { usageByDate: [{ date: yKey, seconds: 50, sessions: 1 }] })]);
    c.usageByDate = [{ date: yKey, seconds: 50, sessions: 1 }];
    flushContainerProfile(c);
    flushContainerProfile(c);
    await settle();
    const outbox = JSON.parse((await AsyncStorage.getItem('@cr_session_outbox_v1')) ?? '[]');
    const types = outbox
      .map((e: { doc: { data: Record<string, unknown> } }) => e.doc.data.type)
      .filter((x: unknown) => x === 'daily_usage' || x === 'child_daily_usage');
    expect(types.sort()).toEqual(['child_daily_usage', 'daily_usage']);
  });

  it('a flush before child profiles have loaded writes the install record and no child record (issue 32)', async () => {
    const c = ctx(undefined);
    c.parentUsageSeconds = 777; // unlike earlier tests, so the install record is not skipped as unchanged
    c.appUsageTotals = [{ app_name: 'ftm', language: 'english', seconds: 30, sessions: 1 }];
    flushContainerProfile(c);
    await settle();
    expect(docs.get('DEVICE')).toMatchObject({ record_type: 'install', cr_user_id: 'DEVICE' });
    const childDocs = [...docs.entries()].filter(([id, d]) => id !== 'DEVICE' && d.record_type !== 'install');
    expect(childDocs).toEqual([]);
  });
});
