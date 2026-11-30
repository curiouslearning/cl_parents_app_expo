import {
  appAggKey,
  applyAppSummary,
  applySummaryOps,
  getAppAggregates,
  getOrCreateChildId,
  getReadAloudCounts,
  getDailyUsageHighWater,
  setDailyUsageHighWater,
} from '../deviceState';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const AsyncStorage = require('@react-native-async-storage/async-storage').default;

beforeEach(() => {
  AsyncStorage.__reset();
});

describe('applySummaryOps — op semantics', () => {
  it('replace overwrites', () => {
    expect(applySummaryOps({ a: 1 }, { a: 9 }, { a: 'replace' })).toEqual({ a: 9 });
  });

  it('default op is replace when options absent', () => {
    expect(applySummaryOps({ a: 1 }, { a: 9 }, undefined)).toEqual({ a: 9 });
  });

  it('add sums onto an existing number', () => {
    expect(applySummaryOps({ a: 1 }, { a: 4 }, { a: 'add' })).toEqual({ a: 5 });
  });

  it('add treats a missing/non-number existing value as 0', () => {
    expect(applySummaryOps({}, { a: 4 }, { a: 'add' })).toEqual({ a: 4 });
    expect(applySummaryOps({ a: 'x' }, { a: 4 }, { a: 'add' })).toEqual({ a: 4 });
  });

  it('preserves unknown existing fields (forward compatibility)', () => {
    expect(applySummaryOps({ keep: 7 }, { a: 1 }, { a: 'replace' })).toEqual({
      keep: 7,
      a: 1,
    });
  });
});

describe('getOrCreateChildId', () => {
  it('creates once and persists (random per profile, like cr_user_id)', async () => {
    const first = await getOrCreateChildId();
    const second = await getOrCreateChildId();
    expect(first).toBe(second);
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('applyAppSummary — per (child, app, language) aggregates', () => {
  it('accumulates adds across payloads and keeps languages separate', async () => {
    const child = await getOrCreateChildId();
    await applyAppSummary(child, 'ftm', 'english', { levels: 1 }, { levels: 'add' });
    await applyAppSummary(child, 'ftm', 'english', { levels: 2 }, { levels: 'add' });
    await applyAppSummary(child, 'ftm', 'zulu', { levels: 5 }, { levels: 'add' });
    const aggs = await getAppAggregates();
    expect(aggs[appAggKey(child, 'ftm', 'english')]).toEqual({ levels: 3 });
    expect(aggs[appAggKey(child, 'ftm', 'zulu')]).toEqual({ levels: 5 });
  });
});

describe('read-aloud counters (legacy key, read only)', () => {
  it('reads to zeros on a new install', async () => {
    expect(await getReadAloudCounts()).toEqual({
      onboarding_plays: 0,
      notification_plays: 0,
    });
  });

  it('reads the counts an older app version stored', async () => {
    await AsyncStorage.setItem(
      '@cr_read_aloud_counts_v1',
      JSON.stringify({ onboarding_plays: 2, notification_plays: 1 }),
    );
    expect(await getReadAloudCounts()).toEqual({
      onboarding_plays: 2,
      notification_plays: 1,
    });
  });
});

describe('daily-usage high-water mark', () => {
  it('round-trips', async () => {
    expect(await getDailyUsageHighWater()).toBeNull();
    await setDailyUsageHighWater('2026-09-23');
    expect(await getDailyUsageHighWater()).toBe('2026-09-23');
  });
});
