// Read-or-create for the phone's once-only ids (DEVSPEC §3.1): `cr_user_id`
// (lib/userId.ts) and the child id (lib/crEvents/deviceState.ts).
//
// It never hands out an id it did not save. Every attempt reads storage first,
// so if a write that "failed" did land, the next attempt returns that value.
// A storage error is retried a few times; if storage keeps failing it throws,
// and the caller writes nothing rather than writing under an id that the next
// launch would replace (issue 32).
//
// Concurrency is the caller's job: each caller keeps the in-flight promise so
// that callers arriving at the same time share one read-or-create.

import AsyncStorage from '@react-native-async-storage/async-storage';

export const PERSISTED_ID_ATTEMPTS = 3;
const RETRY_DELAY_MS = 50;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function readOrCreatePersistedId(
  key: string,
  create: () => string,
): Promise<string> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < PERSISTED_ID_ATTEMPTS; attempt += 1) {
    if (attempt > 0) await sleep(RETRY_DELAY_MS * attempt);
    try {
      const stored = await AsyncStorage.getItem(key);
      if (stored) return stored;
      const id = create();
      await AsyncStorage.setItem(key, id);
      return id;
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`storage unavailable for ${key}`);
}
