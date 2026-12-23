/**
 * Automatic re-fetch of the manifest listing after a failed start
 * (issue #4, DEVSPEC §14 "Listing retry").
 *
 * A first launch with no internet leaves the listing in the `error` state
 * and the global manifest on its cache/bundled fallback. The app has no OS
 * "network came back" signal, so it detects the return of the network the
 * same way onboarding does: by asking the content server again. While a
 * retry is needed, a timer retries on a back-off schedule, and returning to
 * the foreground retries at once and restarts the schedule.
 *
 * Pure logic only: AppContext supplies the state and the refresh call.
 */

export type ListingStatus = 'loading' | 'ready' | 'error';
export type ListingSource = 'PUBLIC' | 'CMS';

/** Wait before each automatic retry; the last value repeats. */
export const LISTING_RETRY_DELAYS_MS: readonly number[] = [
  15_000,
  30_000,
  60_000,
  120_000,
  300_000,
];

export function listingRetryDelayMs(
  attempt: number,
  delays: readonly number[] = LISTING_RETRY_DELAYS_MS,
): number {
  const i = Math.max(0, Math.min(Math.floor(attempt), delays.length - 1));
  return delays[i];
}

export interface ListingRetryState {
  /** Status of the listing for `listingSource`. */
  listingStatus: ListingStatus;
  listingSource: ListingSource | null;
  /** Bucket the app is reading from now. */
  activeSource: ListingSource;
  /** The global manifest came from cache or the bundled index. */
  isOfflineFallback: boolean;
  /** Server-Free Mode makes zero network requests. */
  serverFreeMode: boolean;
  /** AppState is 'active'. */
  appActive: boolean;
  /** Start-up `loadData` is still running. */
  isLoading: boolean;
  /** A manifest-slot replacement (download) is running. */
  replacementInFlight: boolean;
}

/**
 * The retry rule.
 *
 * - `idle`: nothing to retry. The listing for the active bucket is ready and
 *   the global manifest came from the network, or Server-Free Mode is on
 *   (zero network requests). The back-off is reset.
 * - `wait`: a retry is needed but not now: the app is in the background,
 *   start-up `loadData` is running, a slot replacement is running, or a
 *   listing request is already loading. The back-off is kept.
 * - `retry`: the last listing request for the active bucket failed, or the
 *   global manifest is a cache/bundled fallback.
 */
export type ListingRetryDecision = 'retry' | 'wait' | 'idle';

export function manifestListingRetryDecision(
  s: ListingRetryState,
): ListingRetryDecision {
  if (s.serverFreeMode) return 'idle';
  const listingFailed =
    s.listingStatus === 'error' && s.listingSource === s.activeSource;
  const needed =
    listingFailed || s.isOfflineFallback || s.listingStatus === 'loading';
  if (!needed) return 'idle';
  if (
    !s.appActive ||
    s.isLoading ||
    s.replacementInFlight ||
    s.listingStatus === 'loading'
  ) {
    return 'wait';
  }
  return 'retry';
}

export interface ListingRetryTimers {
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
}

export interface ListingRetryController {
  /** Re-evaluate after the state changed: start or stop the schedule. */
  sync(): void;
  /** Foreground: retry now (if needed) and restart the back-off. */
  retryNow(): void;
  /** Stop for good (unmount). */
  stop(): void;
  /** For tests: completed automatic attempts since the last reset. */
  readonly attempts: number;
}

export function createListingRetryController(opts: {
  decide: () => ListingRetryDecision;
  retry: () => Promise<void>;
  delays?: readonly number[];
  timers?: ListingRetryTimers;
}): ListingRetryController {
  const delays = opts.delays ?? LISTING_RETRY_DELAYS_MS;
  const timers: ListingRetryTimers = opts.timers ?? {
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  };
  let attempts = 0;
  let timer: unknown = null;
  let inFlight = false;
  let stopped = false;

  const clear = () => {
    if (timer !== null) timers.clearTimeout(timer);
    timer = null;
  };

  // Apply the current decision: idle resets, wait pauses, retry schedules.
  const evaluate = () => {
    if (stopped || inFlight) return;
    const decision = opts.decide();
    if (decision === 'idle') {
      clear();
      attempts = 0;
      return;
    }
    if (decision === 'wait') {
      clear();
      return;
    }
    if (timer !== null) return;
    timer = timers.setTimeout(() => {
      timer = null;
      void fire();
    }, listingRetryDelayMs(attempts, delays));
  };

  const fire = async () => {
    if (stopped || inFlight) return;
    if (opts.decide() !== 'retry') {
      evaluate();
      return;
    }
    inFlight = true;
    attempts += 1;
    try {
      await opts.retry();
    } catch {
      // A failed retry leaves the listing in `error`; the schedule continues.
    } finally {
      inFlight = false;
    }
    evaluate();
  };

  return {
    sync() {
      evaluate();
    },
    retryNow() {
      if (stopped || inFlight) return;
      clear();
      attempts = 0;
      void fire();
    },
    stop() {
      stopped = true;
      clear();
    },
    get attempts() {
      return attempts;
    },
  };
}

/**
 * The "Connect to the internet to see more languages" line under
 * "More languages" (DEVSPEC §6A.3, UISPEC S1). Shown while the last listing
 * request for the active bucket failed, so the parent knows why the list is
 * short or empty. Not in Server-Free Mode, which never asks the server.
 */
export function shouldShowConnectForMoreLanguages(s: {
  listingStatus: ListingStatus;
  listingSource: ListingSource | null;
  activeSource: ListingSource;
  serverFreeMode: boolean;
}): boolean {
  return (
    !s.serverFreeMode &&
    s.listingStatus === 'error' &&
    s.listingSource === s.activeSource
  );
}

/**
 * Offline first open (issue #56, DEVSPEC §5.1). While onboarding shows the
 * "Connect to the internet" pause, it asks the content server again every
 * few seconds, so the parent sees the language screen soon after the phone
 * connects, with no tap and no restart. The slower back-off above keeps
 * running elsewhere in the app.
 */
export const FIRST_OPEN_CONNECT_POLL_MS = 5_000;

export function shouldPollFirstOpenConnection(s: {
  /** Onboarding is showing the "Connect to the internet" pause. */
  pauseShown: boolean;
  /** AppState is 'active'. */
  appActive: boolean;
  /** Server-Free Mode makes zero network requests. */
  serverFreeMode: boolean;
  /** A listing request is already on its way. */
  listingStatus: ListingStatus;
}): boolean {
  return (
    s.pauseShown &&
    s.appActive &&
    !s.serverFreeMode &&
    s.listingStatus !== 'loading'
  );
}
