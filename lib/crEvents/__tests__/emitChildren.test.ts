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
  flushContainerProfileIfStale,
  formatLocalDateKey,
  markSummaryDue,
  recentPlayFields,
  RECENT_PLAY_DAYS,
  registerChildFlushHooks,
  type ChildFlushEntry,
  type ProfileFlushContext,
} from '../emit';
import { saveFtmProgress } from '../../ftmProgress';
import { activityFor, COACH_QR_ACTIVITY_DAYS } from '../../coachQr';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const AsyncStorage = require('@react-native-async-storage/async-storage').default;

/** The phone-local date `n` days before today, as the app keys its day map. */
const daysAgo = (n: number): string => {
  const now = new Date();
  return formatLocalDateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - n));
};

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
    tertiaryLang: null,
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

  it('reports recent play dates on a live child: today included, newest first, 28 days, seconds > 0', async () => {
    // Own child ids: the emitter remembers each child's emitted days for the
    // whole test file.
    flushContainerProfile(
      ctx([
        child('kid-r', {
          usageByDate: [
            { date: daysAgo(40), seconds: 300, sessions: 1 }, // outside the window
            { date: daysAgo(28), seconds: 300, sessions: 1 }, // one day outside
            { date: daysAgo(27), seconds: 60, sessions: 1 }, // oldest day inside
            { date: daysAgo(5), seconds: 0, sessions: 2 }, // opened, no play time
            { date: daysAgo(2), seconds: 120, sessions: 1 },
            { date: daysAgo(0), seconds: 30, sessions: 1 }, // today
          ],
        }),
      ]),
    );
    await settle();
    expect(docs.get('DEVICE__kid-r')).toMatchObject({
      recent_play_dates: [daysAgo(0), daysAgo(2), daysAgo(27)],
      recent_play_as_of: daysAgo(0),
    });
  });

  it('writes an empty recent play list, not a missing one, for a live child with no play', async () => {
    flushContainerProfile(ctx([child('kid-r')]));
    await settle();
    const doc = docs.get('DEVICE__kid-r') ?? {};
    expect(doc.recent_play_dates).toEqual([]);
    expect(doc.recent_play_as_of).toBe(daysAgo(0));
  });

  it('leaves the recent play fields off a removed child', async () => {
    flushContainerProfile(
      ctx([
        child('kid-rx', {
          removedAt: '2026-11-16T09:00:00.000Z',
          usageByDate: [{ date: daysAgo(1), seconds: 120, sessions: 1 }],
        }),
      ]),
    );
    await settle();
    const doc = docs.get('DEVICE__kid-rx') ?? {};
    expect(doc.removed_at).toBe('2026-11-16T09:00:00.000Z');
    expect(doc).not.toHaveProperty('recent_play_dates');
    expect(doc).not.toHaveProperty('recent_play_as_of');
  });

  it('recent play dates mark the same days as the visit code activity map', () => {
    expect(RECENT_PLAY_DAYS).toBe(COACH_QR_ACTIVITY_DAYS);
    const now = new Date(2026, 2, 3, 23, 30); // crosses a month end and February
    const key = (n: number) =>
      formatLocalDateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - n));
    const days = [0, 1, 3, 9, 27, 28, 31];
    const entries = days.map((n) => ({ date: key(n), seconds: 60, sessions: 1 }));
    entries.push({ date: key(4), seconds: 0, sessions: 3 });
    const map = Object.fromEntries(entries.map((e) => [e.date, e]));
    const fromCode = activityFor(map, now)
      .map((played, i) => (played ? key(i) : null))
      .filter((d): d is string => d !== null);
    const fields = recentPlayFields(entries, now);
    expect(fields.recent_play_dates).toEqual(fromCode);
    expect(fields.recent_play_dates).toEqual([key(0), key(1), key(3), key(9), key(27)]);
    expect(fields.recent_play_as_of).toBe(key(0));
  });

  it('marks every child app_summary record as a book or not, true or false', async () => {
    flushContainerProfile(
      ctx([
        child('kid-b1', {
          appUsageTotals: [
            { app_name: 'crwp-the-lost-doll', language: 'english', isBook: true, seconds: 120, sessions: 2 },
            { app_name: 'ftm', language: 'english', isBook: false, seconds: 300, sessions: 3 },
            { app_name: '4711', language: '', seconds: 40, sessions: 1 }, // app no longer loaded
          ],
        }),
      ]),
    );
    await settle();
    expect(docs.get('DEVICE__kid-b1__crwp-the-lost-doll__english')).toMatchObject({ is_book: true });
    expect(docs.get('DEVICE__kid-b1__ftm__english')).toMatchObject({ is_book: false });
    expect(docs.get('DEVICE__kid-b1__4711__none')).toMatchObject({ is_book: false });
  });

  it('reports the third language and the Feed The Monster level played in it (issue 15)', async () => {
    await saveFtmProgress('zulu', 4, 5, 'kid-third');
    flushContainerProfile({
      ...ctx([
        child('kid-third', {
          appUsageTotals: [{ app_name: 'ftm', language: 'zulu', seconds: 90, sessions: 1 }],
        }),
      ]),
      secondaryLang: 'hausa',
      tertiaryLang: 'zulu',
    });
    await settle();

    expect(docs.get('DEVICE__kid-third')).toMatchObject({
      primary_lang: 'english',
      secondary_lang: 'hausa',
      tertiary_lang: 'zulu',
    });
    expect(docs.get('DEVICE__kid-third__ftm__zulu')).toMatchObject({
      usage_seconds: 90,
      max_level_completed: 5,
    });
  });

  it('reports tertiary_lang as null when the phone has no third language', async () => {
    flushContainerProfile(ctx([child('kid-no-third')]));
    await settle();
    expect(docs.get('DEVICE__kid-no-third')).toHaveProperty('tertiary_lang', null);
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

  it('leaving right after a flush sends a level completed since, and only then', async () => {
    const id = 'DEVICE__kid-exit__ftm__english';
    const c = ctx([child('kid-exit')]);
    flushContainerProfile(c);
    await settle();
    await saveFtmProgress('english', 0, 1, 'kid-exit');
    flushContainerProfileIfStale(c); // under 60 s and nothing marked: skipped
    await settle();
    expect(docs.get(id)).toBeUndefined();

    markSummaryDue();
    flushContainerProfileIfStale(c);
    await settle();
    expect(docs.get(id)).toMatchObject({ max_level_completed: 1 });

    await saveFtmProgress('english', 1, 2, 'kid-exit');
    flushContainerProfileIfStale(c); // the mark was used up
    await settle();
    expect(docs.get(id)).toMatchObject({ max_level_completed: 1 });
  });

  it('a level completed while a flush is running is still sent on leaving', async () => {
    const c = ctx([child('kid-mid')]);
    flushContainerProfile(c);
    markSummaryDue();
    await settle();
    await saveFtmProgress('english', 0, 1, 'kid-mid');
    flushContainerProfileIfStale(c);
    await settle();
    expect(docs.get('DEVICE__kid-mid__ftm__english')).toMatchObject({ max_level_completed: 1 });
  });
});
