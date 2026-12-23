// The per-app play clock (DEVSPEC §7.2). It runs only while a game's screen is
// in focus and the app is in the foreground, and every second goes to whoever
// opened the game, not to the child who happens to be active when it is
// written down.

export interface AppPlay {
  appId: number;
  title: string;
  /** Opened from Parent home: the time is the parent's, never a child's. */
  forParent: boolean;
  /** The child who opened the game; null falls back to the active child. */
  childId: string | null;
}

export interface AppPlayClock {
  /** The game's screen came into focus. Returns the call that stops it. */
  start(play: AppPlay): () => void;
  /** Record the seconds since the last flush. */
  flush(): void;
  /** The app left the foreground. */
  pause(): void;
  /** The app is in the foreground again. */
  resume(): void;
}

export function createAppPlayClock(
  record: (play: AppPlay, seconds: number, now: number) => void,
): AppPlayClock {
  let current: AppPlay | null = null;
  let startedAt: number | null = null;
  let foreground = true;

  const flush = () => {
    if (!current || startedAt === null) return;
    const now = Date.now();
    const seconds = Math.floor((now - startedAt) / 1000);
    if (seconds <= 0) return;
    startedAt = now;
    record(current, seconds, now);
  };

  return {
    start(play) {
      flush();
      const mine = { ...play };
      current = mine;
      startedAt = foreground ? Date.now() : null;
      return () => {
        // A later game may already have taken over the clock.
        if (current !== mine) return;
        flush();
        current = null;
        startedAt = null;
      };
    },
    flush,
    pause() {
      flush();
      foreground = false;
      startedAt = null;
    },
    resume() {
      foreground = true;
      if (current) startedAt = Date.now();
    },
  };
}
