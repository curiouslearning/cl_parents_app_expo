import {
  HttpStatusError,
  parseRetryAfterMs,
  retryAfterHeader,
  retryDelayMs,
} from '../downloadRateLimit';

describe('content download rate-limit policy', () => {
  it('parses Retry-After seconds and caps excessive waits', () => {
    expect(parseRetryAfterMs('12', 1_000)).toBe(12_000);
    expect(parseRetryAfterMs('9999', 1_000)).toBe(120_000);
  });

  it('parses Retry-After HTTP dates', () => {
    expect(
      parseRetryAfterMs('Tue, 25 Aug 2026 18:00:10 GMT', Date.parse('2026-08-25T18:00:00Z')),
    ).toBe(10_000);
  });

  it('reads case-insensitive download response headers', () => {
    expect(retryAfterHeader({ 'rEtRy-AfTeR': '15' })).toBe('15');
    expect(retryAfterHeader(new Headers({ 'retry-after': '20' }))).toBe('20');
  });

  it('uses a longer exponential cooldown for HTTP 429', () => {
    expect(retryDelayMs(new HttpStatusError(429), 0)).toBe(5_000);
    expect(retryDelayMs(new HttpStatusError(429, 30_000), 1)).toBe(30_000);
    expect(retryDelayMs(new Error('network'), 1)).toBe(1_000);
  });
});