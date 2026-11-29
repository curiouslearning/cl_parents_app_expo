/** Holding the foreground reset across a permission dialog (DEVSPEC §7D.3). */
import { holdScreenLockReset, isScreenLockResetHeld } from '../screenLockHold';

describe('holdScreenLockReset', () => {
  it('holds until released, then for a short grace period', () => {
    const far = Date.now() + 60_000;
    expect(isScreenLockResetHeld(far)).toBe(false);
    const release = holdScreenLockReset();
    expect(isScreenLockResetHeld(far)).toBe(true);
    const second = holdScreenLockReset();
    release();
    release(); // releasing twice counts once
    expect(isScreenLockResetHeld(far)).toBe(true);
    second();
    expect(isScreenLockResetHeld(Date.now() + 100)).toBe(true);
    expect(isScreenLockResetHeld(far)).toBe(false);
  });
});
