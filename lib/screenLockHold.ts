// A system dialog (a permission prompt) puts the app in the background for a
// moment. ScreenLockGuard (app/_layout.tsx) would treat the return as "the
// phone was locked" and reset to the profile screen, closing whatever asked.
// A caller that is about to show such a dialog holds the reset until it is
// answered; the hold lingers briefly because the "active" event can arrive
// just after the answer.
const GRACE_MS = 1500;

let holds = 0;
let lastReleaseAt = 0;

/** Hold the foreground reset; call the returned function when the dialog is answered. */
export function holdScreenLockReset(): () => void {
  holds += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holds = Math.max(0, holds - 1);
    lastReleaseAt = Date.now();
  };
}

export function isScreenLockResetHeld(now: number = Date.now()): boolean {
  return holds > 0 || now - lastReleaseAt < GRACE_MS;
}
