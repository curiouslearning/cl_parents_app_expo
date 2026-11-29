import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  REPLACEMENT_CHECKPOINT_KEY,
  SIMULATE_DISK_FULL_KEY,
  SIMULATE_CONTENT_429_KEY,
  armReplacementCheckpoint,
  disarmReplacementCheckpoint,
  readArmedReplacementCheckpoint,
  atReplacementCheckpoint,
  setSimulateDiskFull,
  isSimulateDiskFullArmed,
  consumeSimulatedDiskFull,
  setSimulateContentRateLimit,
  isSimulateContentRateLimitArmed,
  joinSimulatedContentRateLimitBarrier,
  releaseSimulatedContentRateLimitPeers,
} from '../replacementTestHooks';

const reset = async () => {
  (AsyncStorage as any).__reset();
  await setSimulateContentRateLimit(false);
};

describe('replacement test hooks (Task 208 QA)', () => {
  beforeEach(reset);

  it('is a no-op when nothing is armed', async () => {
    await expect(atReplacementCheckpoint('after-journal-acquiring')).resolves.toBeUndefined();
    await expect(consumeSimulatedDiskFull()).resolves.toBeUndefined();
  });

  it('arms, reads back, and disarms a checkpoint', async () => {
    await armReplacementCheckpoint('after-persist-slots', 'abort');
    expect(await readArmedReplacementCheckpoint()).toEqual({
      checkpoint: 'after-persist-slots',
      action: 'abort',
    });
    await disarmReplacementCheckpoint();
    expect(await readArmedReplacementCheckpoint()).toBeNull();
  });

  it('abort checkpoint throws once and self-clears (one-shot)', async () => {
    await armReplacementCheckpoint('after-journal-acquiring', 'abort');
    await expect(atReplacementCheckpoint('after-journal-acquiring')).rejects.toThrow(
      /aborted by test checkpoint/,
    );
    // consumed — second pass is clean
    expect(await AsyncStorage.getItem(REPLACEMENT_CHECKPOINT_KEY)).toBeNull();
    await expect(atReplacementCheckpoint('after-journal-acquiring')).resolves.toBeUndefined();
  });

  it('does not fire at a different checkpoint than the one armed', async () => {
    await armReplacementCheckpoint('before-cleanup', 'abort');
    await expect(atReplacementCheckpoint('after-journal-acquiring')).resolves.toBeUndefined();
    // still armed for its own checkpoint
    expect(await readArmedReplacementCheckpoint()).toEqual({
      checkpoint: 'before-cleanup',
      action: 'abort',
    });
  });

  it('ignores corrupt or unknown armed values', async () => {
    await AsyncStorage.setItem(REPLACEMENT_CHECKPOINT_KEY, 'not json');
    expect(await readArmedReplacementCheckpoint()).toBeNull();
    await AsyncStorage.setItem(
      REPLACEMENT_CHECKPOINT_KEY,
      JSON.stringify({ checkpoint: 'bogus', action: 'abort' }),
    );
    expect(await readArmedReplacementCheckpoint()).toBeNull();
    await expect(atReplacementCheckpoint('before-cleanup')).resolves.toBeUndefined();
  });

  it('pause checkpoint clears its arm before holding', async () => {
    await armReplacementCheckpoint('after-persist-slots', 'pause');
    let settled = false;
    const held = atReplacementCheckpoint('after-persist-slots').finally(() => {
      settled = true;
    });
    // give the async body time to consume the arm
    await new Promise((r) => setTimeout(r, 20));
    expect(await AsyncStorage.getItem(REPLACEMENT_CHECKPOINT_KEY)).toBeNull();
    expect(settled).toBe(false); // never resolves — force-stop point
    void held;
  });

  it('simulated disk-full is one-shot and ENOSPC-shaped', async () => {
    await setSimulateDiskFull(true);
    expect(await isSimulateDiskFullArmed()).toBe(true);
    await expect(consumeSimulatedDiskFull()).rejects.toThrow(/no space left on device/i);
    expect(await AsyncStorage.getItem(SIMULATE_DISK_FULL_KEY)).toBeNull();
    await expect(consumeSimulatedDiskFull()).resolves.toBeUndefined();
  });

  it('simulate disk-full can be disarmed without firing', async () => {
    await setSimulateDiskFull(true);
    await setSimulateDiskFull(false);
    await expect(consumeSimulatedDiskFull()).resolves.toBeUndefined();
  });

  it('simulated HTTP 429 holds three lanes until the leader applies cooldown', async () => {
    await setSimulateContentRateLimit(true);
    expect(await isSimulateContentRateLimitArmed()).toBe(true);
    const first = joinSimulatedContentRateLimitBarrier('a.bin');
    const second = joinSimulatedContentRateLimitBarrier('b.bin');
    const third = joinSimulatedContentRateLimitBarrier('c.bin');
    const leader = await first;
    expect(leader).toEqual({
      role: 'leader',
      retryAfterMs: 3_000,
      files: ['a.bin', 'b.bin', 'c.bin'],
    });
    let peersSettled = false;
    void Promise.all([second, third]).then(() => {
      peersSettled = true;
    });
    await Promise.resolve();
    expect(peersSettled).toBe(false);
    releaseSimulatedContentRateLimitPeers();
    await expect(Promise.all([second, third])).resolves.toEqual([
      { role: 'peer', retryAfterMs: 3_000, files: ['a.bin', 'b.bin', 'c.bin'] },
      { role: 'peer', retryAfterMs: 3_000, files: ['a.bin', 'b.bin', 'c.bin'] },
    ]);
    expect(await AsyncStorage.getItem(SIMULATE_CONTENT_429_KEY)).toBeNull();
  });

  it('simulate HTTP 429 can be disarmed without firing', async () => {
    await setSimulateContentRateLimit(true);
    await setSimulateContentRateLimit(false);
    await expect(joinSimulatedContentRateLimitBarrier('a.bin')).resolves.toBeNull();
  });
});
