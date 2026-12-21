/**
 * Issue #4 — the manifest listing is fetched again when the network returns
 * after a first launch with no internet (DEVSPEC §14 "Listing retry",
 * TESTSPEC §3.37).
 */
import {
  FIRST_OPEN_CONNECT_POLL_MS,
  LISTING_RETRY_DELAYS_MS,
  createListingRetryController,
  listingRetryDelayMs,
  manifestListingRetryDecision,
  shouldPollFirstOpenConnection,
  shouldShowConnectForMoreLanguages,
  type ListingRetryDecision,
  type ListingRetryState,
} from '../listingRetry';

const base: ListingRetryState = {
  listingStatus: 'error',
  listingSource: 'PUBLIC',
  activeSource: 'PUBLIC',
  isOfflineFallback: true,
  serverFreeMode: false,
  appActive: true,
  isLoading: false,
  replacementInFlight: false,
};

describe('manifestListingRetryDecision', () => {
  it('retries after an offline first launch (listing error + manifest fallback)', () => {
    expect(manifestListingRetryDecision(base)).toBe('retry');
  });

  it('retries a failed listing even when the global manifest is live', () => {
    expect(
      manifestListingRetryDecision({ ...base, isOfflineFallback: false }),
    ).toBe('retry');
  });

  it('retries when only the global manifest is a fallback', () => {
    expect(
      manifestListingRetryDecision({ ...base, listingStatus: 'ready' }),
    ).toBe('retry');
  });

  it('is idle once the listing is ready and the manifest is live', () => {
    expect(
      manifestListingRetryDecision({
        ...base,
        listingStatus: 'ready',
        isOfflineFallback: false,
      }),
    ).toBe('idle');
  });

  it('ignores an error for a bucket that is no longer active', () => {
    expect(
      manifestListingRetryDecision({
        ...base,
        listingSource: 'CMS',
        isOfflineFallback: false,
      }),
    ).toBe('idle');
  });

  it('never retries in Server-Free Mode', () => {
    expect(
      manifestListingRetryDecision({ ...base, serverFreeMode: true }),
    ).toBe('idle');
  });

  it.each<[Partial<ListingRetryState>]>([
    [{ appActive: false }],
    [{ isLoading: true }],
    [{ replacementInFlight: true }],
    [{ listingStatus: 'loading' }],
  ])('waits while %p', (patch) => {
    expect(manifestListingRetryDecision({ ...base, ...patch })).toBe('wait');
  });
});

describe('listingRetryDelayMs', () => {
  it('backs off and then repeats the last delay', () => {
    expect(listingRetryDelayMs(0)).toBe(15_000);
    expect(listingRetryDelayMs(1)).toBe(30_000);
    expect(listingRetryDelayMs(4)).toBe(300_000);
    expect(listingRetryDelayMs(99)).toBe(300_000);
    expect(listingRetryDelayMs(-1)).toBe(15_000);
    expect(LISTING_RETRY_DELAYS_MS.length).toBe(5);
  });
});

describe('createListingRetryController', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const flush = async () => {
    // Let the awaited retry promise and its `finally` run.
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
  };

  function setup(initial: ListingRetryDecision, onRetry?: () => void) {
    let decision: ListingRetryDecision = initial;
    const retry = jest.fn(async () => {
      onRetry?.();
    });
    const controller = createListingRetryController({
      decide: () => decision,
      retry,
    });
    return {
      controller,
      retry,
      set: (d: ListingRetryDecision) => {
        decision = d;
      },
    };
  }

  it('fetches again when the network returns, then stops', async () => {
    // First request fails (offline); the second one succeeds.
    let online = false;
    const t = setup('retry', () => {
      if (online) t.set('idle');
    });
    t.controller.sync();
    expect(t.retry).not.toHaveBeenCalled();

    jest.advanceTimersByTime(15_000);
    await flush();
    expect(t.retry).toHaveBeenCalledTimes(1);

    online = true;
    jest.advanceTimersByTime(30_000);
    await flush();
    expect(t.retry).toHaveBeenCalledTimes(2);

    jest.advanceTimersByTime(10 * 60_000);
    await flush();
    expect(t.retry).toHaveBeenCalledTimes(2);
    expect(t.controller.attempts).toBe(0);
  });

  it('keeps the back-off when the listing passes through loading', async () => {
    const t = setup('retry');
    t.controller.sync();
    jest.advanceTimersByTime(15_000);
    await flush();
    expect(t.controller.attempts).toBe(1);
    // The retry sets status 'loading' and React re-renders: wait, not reset.
    t.set('wait');
    t.controller.sync();
    t.set('retry');
    t.controller.sync();
    expect(t.controller.attempts).toBe(1);
    jest.advanceTimersByTime(29_999);
    await flush();
    expect(t.retry).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(1);
    await flush();
    expect(t.retry).toHaveBeenCalledTimes(2);
  });

  it('retries at once on foreground and restarts the back-off', async () => {
    const t = setup('retry');
    t.controller.sync();
    jest.advanceTimersByTime(15_000);
    await flush();
    jest.advanceTimersByTime(30_000);
    await flush();
    expect(t.controller.attempts).toBe(2);
    t.controller.retryNow();
    await flush();
    expect(t.retry).toHaveBeenCalledTimes(3);
    expect(t.controller.attempts).toBe(1);
  });

  it('does not run while waiting (background, start-up, replacement)', async () => {
    const t = setup('wait');
    t.controller.sync();
    t.controller.retryNow();
    jest.advanceTimersByTime(60 * 60_000);
    await flush();
    expect(t.retry).not.toHaveBeenCalled();
  });

  it('does nothing when idle (Server-Free Mode or listing ready)', async () => {
    const t = setup('idle');
    t.controller.sync();
    t.controller.retryNow();
    jest.advanceTimersByTime(60 * 60_000);
    await flush();
    expect(t.retry).not.toHaveBeenCalled();
  });

  it('keeps going after a retry that throws', async () => {
    const t = setup('retry', () => {
      throw new Error('Network request failed');
    });
    t.controller.sync();
    jest.advanceTimersByTime(15_000);
    await flush();
    jest.advanceTimersByTime(30_000);
    await flush();
    expect(t.retry).toHaveBeenCalledTimes(2);
  });

  it('never overlaps two requests', async () => {
    let release: () => void = () => {};
    const retry = jest.fn(
      () => new Promise<void>((resolve) => {
        release = resolve;
      }),
    );
    const controller = createListingRetryController({
      decide: () => 'retry',
      retry,
    });
    controller.retryNow();
    controller.retryNow();
    controller.sync();
    jest.advanceTimersByTime(60 * 60_000);
    await flush();
    expect(retry).toHaveBeenCalledTimes(1);
    release();
    await flush();
    jest.advanceTimersByTime(30_000);
    await flush();
    expect(retry).toHaveBeenCalledTimes(2);
  });

  it('stops on unmount', async () => {
    const t = setup('retry');
    t.controller.sync();
    t.controller.stop();
    jest.advanceTimersByTime(60 * 60_000);
    await flush();
    expect(t.retry).not.toHaveBeenCalled();
  });
});

describe('shouldShowConnectForMoreLanguages', () => {
  const offline = {
    listingStatus: 'error' as const,
    listingSource: 'PUBLIC' as const,
    activeSource: 'PUBLIC' as const,
    serverFreeMode: false,
  };

  it('shows the line while the listing for the active bucket failed', () => {
    expect(shouldShowConnectForMoreLanguages(offline)).toBe(true);
  });

  it('hides it once the listing is ready or loading', () => {
    expect(
      shouldShowConnectForMoreLanguages({ ...offline, listingStatus: 'ready' }),
    ).toBe(false);
    expect(
      shouldShowConnectForMoreLanguages({ ...offline, listingStatus: 'loading' }),
    ).toBe(false);
  });

  it('hides it for an error from a bucket that is no longer active', () => {
    expect(
      shouldShowConnectForMoreLanguages({ ...offline, listingSource: 'CMS' }),
    ).toBe(false);
  });

  it('hides it in Server-Free Mode', () => {
    expect(
      shouldShowConnectForMoreLanguages({ ...offline, serverFreeMode: true }),
    ).toBe(false);
  });
});

// Issue #56: the offline first-open pause checks the connection every few
// seconds and moves on by itself once the phone is online.
describe('shouldPollFirstOpenConnection', () => {
  const on = {
    pauseShown: true,
    appActive: true,
    serverFreeMode: false,
    listingStatus: 'error' as const,
  };

  test('polls while the pause is shown and the app is in front', () => {
    expect(shouldPollFirstOpenConnection(on)).toBe(true);
  });

  test('does not poll when the pause is not shown', () => {
    expect(shouldPollFirstOpenConnection({ ...on, pauseShown: false })).toBe(false);
  });

  test('does not poll in the background, in Server-Free Mode, or while a request is out', () => {
    expect(shouldPollFirstOpenConnection({ ...on, appActive: false })).toBe(false);
    expect(shouldPollFirstOpenConnection({ ...on, serverFreeMode: true })).toBe(false);
    expect(shouldPollFirstOpenConnection({ ...on, listingStatus: 'loading' })).toBe(false);
  });

  test('polls faster than the app-wide back-off', () => {
    expect(FIRST_OPEN_CONNECT_POLL_MS).toBeLessThan(LISTING_RETRY_DELAYS_MS[0]);
  });
});
