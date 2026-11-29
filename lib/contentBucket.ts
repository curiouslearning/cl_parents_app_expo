import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * "Use CMS bucket" — developer toggle that selects which bucket base URL every
 * runtime content fetch resolves against:
 *
 *   ON  → CMS bucket    (EXPO_PUBLIC_CMS_BUCKET_BASE_URL, falling back to the
 *                        API origin's /static/ mirror of the CMS bucket)
 *   OFF → PUBLIC bucket (EXPO_PUBLIC_PUBLIC_BUCKET_BASE_URL, falling back to
 *                        the legacy EXPO_PUBLIC_CONTENT_BASE_URL, then the API)
 *
 * **Default**: PUBLIC, unconditionally. An absent configured CDN simply falls
 * back to the API origin, but it must not silently change a fresh install into
 * CMS mode. Explicit staff choices are persisted.
 *
 * Same plain-module pattern as serverFreeMode.ts: non-React modules
 * (manifest.ts, packDownload.ts, query-client.ts) read the flag
 * synchronously; AppContext hydrates it from AsyncStorage at boot BEFORE the
 * first manifest fetch and keeps it in sync with the Settings toggle.
 */

export const USE_CMS_BUCKET_KEY = '@cr_use_cms_bucket_v1';

let useCmsBucket = false;

export function isUseCmsBucket(): boolean {
  return useCmsBucket;
}

export function setUseCmsBucketFlag(enabled: boolean): void {
  useCmsBucket = enabled;
}

/**
 * Hydrate the module flag from storage.
 * Never-set devices use the build-time default (OFF when PUBLIC bucket URL is
 * configured, ON otherwise). Existing persisted values are always honoured so
 * staff toggling the switch in Settings keeps their choice across relaunches.
 */
export async function loadUseCmsBucket(): Promise<boolean> {
  try {
    const stored = await AsyncStorage.getItem(USE_CMS_BUCKET_KEY);
    useCmsBucket = stored === null ? false : stored === 'true';
  } catch {
    useCmsBucket = false;
  }
  return useCmsBucket;
}

/** Persist + apply the flag (used by the AppContext setter). */
export async function persistUseCmsBucket(enabled: boolean): Promise<void> {
  useCmsBucket = enabled;
  try {
    await AsyncStorage.setItem(USE_CMS_BUCKET_KEY, enabled ? 'true' : 'false');
  } catch {}
}
