import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Device-validation hooks for the language-replacement transaction (Task 208).
 *
 * Everything here is inert unless explicitly armed from the PIN-locked
 * Developer section in Settings: the AsyncStorage keys are absent in normal
 * use, every trigger is one-shot (consumed the moment it fires), and none of
 * the hooks are reachable from child-facing UI. This converts the
 * timing-dependent interruption cases (racing a force-stop against the
 * "Finalizing replacement…" label) into deterministic, repeatable ones.
 */

export const REPLACEMENT_CHECKPOINT_KEY = '@cr_replacement_checkpoint_v1';
export const SIMULATE_DISK_FULL_KEY = '@cr_simulate_disk_full_v1';
export const SIMULATE_CONTENT_429_KEY = '@cr_simulate_content_429_v1';
export const SIMULATED_RETRY_AFTER_MS = 3_000;

/** Stable logcat marker; grep with `adb logcat -s ReactNativeJS | grep ManifestSwitch`. */
export const REPLACEMENT_LOG_TAG = '[ManifestSwitch]';

export const REPLACEMENT_CHECKPOINTS = [
  // Journal is durably 'acquiring' and the backup exists; download not started.
  'after-journal-acquiring',
  // Slot snapshot durably committed; journal still 'ready'; cleanup not run.
  'after-persist-slots',
  // Commit fully applied in memory; old-content release/backup discard pending.
  'before-cleanup',
] as const;

export type ReplacementCheckpointName = (typeof REPLACEMENT_CHECKPOINTS)[number];
export type ReplacementCheckpointAction = 'abort' | 'pause';

export type ArmedReplacementCheckpoint = {
  checkpoint: ReplacementCheckpointName;
  action: ReplacementCheckpointAction;
};

/**
 * Always-on structured lifecycle event. Success paths need markers too:
 * a passing device run must leave logcat evidence that the commit ordering
 * actually held, not just an absence of warnings.
 */
export function logReplacementEvent(
  event: string,
  detail?: Record<string, unknown>,
): void {
  console.log(
    `${REPLACEMENT_LOG_TAG} event=${event}${detail ? ` ${JSON.stringify(detail)}` : ''}`,
  );
}

function parseArmedCheckpoint(raw: string | null): ArmedReplacementCheckpoint | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<ArmedReplacementCheckpoint>;
    if (
      (REPLACEMENT_CHECKPOINTS as readonly string[]).includes(
        value.checkpoint as string,
      ) &&
      (value.action === 'abort' || value.action === 'pause')
    ) {
      return value as ArmedReplacementCheckpoint;
    }
  } catch {}
  return null;
}

export async function armReplacementCheckpoint(
  checkpoint: ReplacementCheckpointName,
  action: ReplacementCheckpointAction,
): Promise<void> {
  await AsyncStorage.setItem(
    REPLACEMENT_CHECKPOINT_KEY,
    JSON.stringify({ checkpoint, action }),
  );
  logReplacementEvent('checkpoint-armed', { checkpoint, action });
}

export async function disarmReplacementCheckpoint(): Promise<void> {
  await AsyncStorage.removeItem(REPLACEMENT_CHECKPOINT_KEY);
  logReplacementEvent('checkpoint-disarmed');
}

export async function readArmedReplacementCheckpoint(): Promise<ArmedReplacementCheckpoint | null> {
  return parseArmedCheckpoint(
    await AsyncStorage.getItem(REPLACEMENT_CHECKPOINT_KEY),
  );
}

/**
 * Called by the replacement transaction at each named checkpoint. No-op unless
 * this exact checkpoint was armed. One-shot: the arm is consumed before it
 * acts, so a relaunch after a pause+force-stop runs cleanly.
 *
 * - 'abort'  → throws, exercising the in-run failure/restore path.
 * - 'pause'  → logs a marker and never resolves, so the tester can force-stop
 *              the process at exactly this point (real process-death test).
 */
export async function atReplacementCheckpoint(
  name: ReplacementCheckpointName,
): Promise<void> {
  const armed = await readArmedReplacementCheckpoint();
  if (!armed || armed.checkpoint !== name) return;
  await AsyncStorage.removeItem(REPLACEMENT_CHECKPOINT_KEY);
  logReplacementEvent('checkpoint-hit', { checkpoint: name, action: armed.action });
  if (armed.action === 'abort') {
    throw new Error(`Replacement aborted by test checkpoint "${name}".`);
  }
  logReplacementEvent('checkpoint-paused', { checkpoint: name });
  await new Promise<never>(() => {}); // held until the tester force-stops
}

export async function setSimulateDiskFull(enabled: boolean): Promise<void> {
  if (enabled) {
    await AsyncStorage.setItem(SIMULATE_DISK_FULL_KEY, 'true');
  } else {
    await AsyncStorage.removeItem(SIMULATE_DISK_FULL_KEY);
  }
  logReplacementEvent('simulate-disk-full', { enabled });
}

export async function isSimulateDiskFullArmed(): Promise<boolean> {
  return (await AsyncStorage.getItem(SIMULATE_DISK_FULL_KEY)) === 'true';
}

/**
 * One-shot: when armed, clears the flag and throws an ENOSPC-shaped error at
 * the acquisition stage — after the backup and 'acquiring' journal exist — so
 * the identical recovery path runs without filling a real device's storage.
 */
export async function consumeSimulatedDiskFull(): Promise<void> {
  if (!(await isSimulateDiskFullArmed())) return;
  await AsyncStorage.removeItem(SIMULATE_DISK_FULL_KEY);
  logReplacementEvent('simulated-disk-full-triggered');
  throw new Error(
    'Simulated storage-full failure (ENOSPC test hook): no space left on device.',
  );
}

export async function setSimulateContentRateLimit(enabled: boolean): Promise<void> {
  if (enabled) {
    await AsyncStorage.setItem(SIMULATE_CONTENT_429_KEY, 'true');
  } else {
    await AsyncStorage.removeItem(SIMULATE_CONTENT_429_KEY);
  }
  contentRateLimitArmedCache = enabled;
  logReplacementEvent('simulate-content-429', { enabled });
}

let contentRateLimitArmedCache: boolean | null = null;

export async function isSimulateContentRateLimitArmed(): Promise<boolean> {
  if (contentRateLimitArmedCache === null) {
    contentRateLimitArmedCache =
      (await AsyncStorage.getItem(SIMULATE_CONTENT_429_KEY)) === 'true';
  }
  return contentRateLimitArmedCache;
}

export type SimulatedContentRateLimitBarrierResult = {
  role: 'leader' | 'peer';
  retryAfterMs: number;
  files: string[];
};

type BarrierWaiter = {
  file: string;
  resolve: (result: SimulatedContentRateLimitBarrierResult | null) => void;
};

type ContentRateLimitBarrier = {
  waiters: BarrierWaiter[];
  timeout: ReturnType<typeof setTimeout> | null;
  triggered: boolean;
};

const SIMULATED_BARRIER_LANES = 3;
const SIMULATED_BARRIER_TIMEOUT_MS = 2_000;
let activeContentRateLimitBarrier: ContentRateLimitBarrier | null = null;
let contentRateLimitBarrierSetup: Promise<ContentRateLimitBarrier | null> | null = null;

async function getOrCreateContentRateLimitBarrier(): Promise<ContentRateLimitBarrier | null> {
  if (activeContentRateLimitBarrier) return activeContentRateLimitBarrier;
  if (!contentRateLimitBarrierSetup) {
    contentRateLimitBarrierSetup = (async () => {
      if (!(await isSimulateContentRateLimitArmed())) return null;
      await AsyncStorage.removeItem(SIMULATE_CONTENT_429_KEY);
      contentRateLimitArmedCache = false;
      const barrier: ContentRateLimitBarrier = {
        waiters: [],
        timeout: null,
        triggered: false,
      };
      activeContentRateLimitBarrier = barrier;
      return barrier;
    })();
  }
  const setup = contentRateLimitBarrierSetup;
  const barrier = await setup;
  if (!barrier && contentRateLimitBarrierSetup === setup) {
    contentRateLimitBarrierSetup = null;
  }
  return barrier;
}

function triggerContentRateLimitBarrier(barrier: ContentRateLimitBarrier): void {
  if (barrier.triggered || barrier.waiters.length === 0) return;
  barrier.triggered = true;
  if (barrier.timeout) clearTimeout(barrier.timeout);
  const files = barrier.waiters.map((waiter) => waiter.file);
  logReplacementEvent('content-429-barrier-ready', { files });
  logReplacementEvent('simulated-content-429-triggered', {
    retryAfterMs: SIMULATED_RETRY_AFTER_MS,
    lanes: files.length,
  });
  barrier.waiters[0].resolve({
    role: 'leader',
    retryAfterMs: SIMULATED_RETRY_AFTER_MS,
    files,
  });
}

/**
 * One-shot three-lane barrier immediately before real file requests. The first
 * lane is released as the simulated 429 leader only after all downloader lanes
 * have arrived; peers stay blocked until the downloader applies its shared
 * cooldown and explicitly releases them.
 */
export async function joinSimulatedContentRateLimitBarrier(
  file: string,
): Promise<SimulatedContentRateLimitBarrierResult | null> {
  const barrier = await getOrCreateContentRateLimitBarrier();
  if (!barrier || barrier.triggered) return null;
  return new Promise((resolve) => {
    barrier.waiters.push({ file, resolve });
    logReplacementEvent('content-429-barrier-arrival', {
      file,
      lanes: barrier.waiters.length,
    });
    if (barrier.waiters.length >= SIMULATED_BARRIER_LANES) {
      triggerContentRateLimitBarrier(barrier);
    } else if (!barrier.timeout) {
      barrier.timeout = setTimeout(
        () => triggerContentRateLimitBarrier(barrier),
        SIMULATED_BARRIER_TIMEOUT_MS,
      );
    }
  });
}

export function releaseSimulatedContentRateLimitPeers(): void {
  const barrier = activeContentRateLimitBarrier;
  if (!barrier) return;
  const files = barrier.waiters.map((waiter) => waiter.file);
  for (const waiter of barrier.waiters.slice(1)) {
    waiter.resolve({
      role: 'peer',
      retryAfterMs: SIMULATED_RETRY_AFTER_MS,
      files,
    });
  }
  activeContentRateLimitBarrier = null;
  contentRateLimitBarrierSetup = null;
}

/** Raw journal + snapshot values for the read-only Developer inspector. */
export async function readReplacementDebugState(keys: {
  journalKey: string;
  snapshotKey: string;
}): Promise<{ journal: string | null; snapshot: string | null }> {
  const [journal, snapshot] = await Promise.all([
    AsyncStorage.getItem(keys.journalKey),
    AsyncStorage.getItem(keys.snapshotKey),
  ]);
  return { journal, snapshot };
}
