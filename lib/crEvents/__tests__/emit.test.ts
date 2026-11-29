import { formatLocalDateKey, lastSevenDays, genUuid } from '../emit';

describe('formatLocalDateKey', () => {
  it('zero-pads month and day', () => {
    expect(formatLocalDateKey(new Date(2026, 0, 5))).toBe('2026-01-05');
    expect(formatLocalDateKey(new Date(2026, 11, 31))).toBe('2026-12-31');
  });
});

describe('genUuid', () => {
  it('produces a v4-shaped uuid', () => {
    expect(genUuid()).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });
});

describe('lastSevenDays — rolling window', () => {
  const now = new Date(2026, 5, 14); // 2026-06-14

  function key(offset: number): string {
    const d = new Date(now);
    d.setDate(now.getDate() - offset);
    return formatLocalDateKey(d);
  }

  it('includes only present keys within today + previous 6 days', () => {
    const map: Record<string, number> = {
      [key(0)]: 100,
      [key(3)]: 50,
      [key(6)]: 10,
      [key(7)]: 999, // 8 days ago — must be excluded
    };
    const out = lastSevenDays(map, now);
    expect(out).toEqual({ [key(0)]: 100, [key(3)]: 50, [key(6)]: 10 });
    expect(out[key(7)]).toBeUndefined();
  });

  it('omits days with no data rather than zero-filling', () => {
    const out = lastSevenDays({ [key(2)]: 42 }, now);
    expect(out).toEqual({ [key(2)]: 42 });
    expect(Object.keys(out)).toHaveLength(1);
  });
});
