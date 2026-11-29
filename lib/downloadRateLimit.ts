export const RATE_LIMIT_MAX_DELAY_MS = 120_000;

export class HttpStatusError extends Error {
  readonly status: number;
  readonly retryAfterMs: number | null;

  constructor(status: number, retryAfterMs: number | null = null) {
    super(`HTTP ${status}`);
    this.name = 'HttpStatusError';
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

type HeaderSource =
  | { get(name: string): string | null }
  | Record<string, string | string[] | undefined>
  | null
  | undefined;

export function retryAfterHeader(headers: HeaderSource): string | null {
  if (!headers) return null;
  const getter = (headers as { get?: unknown }).get;
  if (typeof getter === 'function') {
    return (headers as { get(name: string): string | null }).get('retry-after');
  }
  const record = headers as Record<string, string | string[] | undefined>;
  const entry = Object.entries(record).find(
    ([name]) => name.toLowerCase() === 'retry-after',
  );
  const value = entry?.[1];
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}

export function parseRetryAfterMs(
  value: string | null | undefined,
  now = Date.now(),
): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(RATE_LIMIT_MAX_DELAY_MS, Math.ceil(seconds * 1000));
  }
  const at = Date.parse(value);
  if (!Number.isFinite(at)) return null;
  return Math.min(RATE_LIMIT_MAX_DELAY_MS, Math.max(0, at - now));
}

export function isRateLimitError(error: unknown): error is HttpStatusError {
  return error instanceof HttpStatusError && error.status === 429;
}

export function retryDelayMs(error: unknown, attempt: number): number {
  if (isRateLimitError(error)) {
    return Math.min(
      RATE_LIMIT_MAX_DELAY_MS,
      Math.max(error.retryAfterMs ?? 0, 5_000 * 2 ** attempt),
    );
  }
  return 500 * 2 ** attempt;
}