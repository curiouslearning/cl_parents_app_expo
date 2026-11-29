import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import Constants from 'expo-constants';

/**
 * Server-Free Mode — developer toggle (default OFF) that suppresses every
 * call to the content server and bucket: manifest
 * refreshes, content update checks and pack-file downloads. The app then
 * runs entirely from the manifest cache / bundled games-index and the
 * APK-baked content, which is treated as current.
 *
 * Non-Replit-server connections (Firebase/Firestore sync, the onboarding
 * video stream, game-internal traffic governed by Block Outside Traffic)
 * are deliberately NOT affected by this flag.
 *
 * The flag lives in a plain module (not React state) so non-React modules
 * (manifest.ts, packDownload.ts, query-client.ts, bundledContent.ts) can
 * consult it synchronously. AppContext hydrates it from AsyncStorage at
 * boot BEFORE the first manifest fetch and keeps it in sync when the
 * developer flips the Settings toggle.
 */

export const SERVER_FREE_MODE_KEY = '@cr_server_free_mode_v1';

// Default OFF: the app reads the content server when it can. A build with a
// first language baked into the APK still starts and plays with no network
// (the baked content is the fallback), so offline first run does not depend
// on this switch. A phone where staff set the switch keeps its stored value.
let serverFreeMode = false;

// Suppression only takes effect where APK-baked content can actually be
// served: real Android builds (mirrors bundledContent.isBundledPlatform(),
// duplicated here to avoid a circular import — bundledContent consults this
// module). On web / Expo Go / iOS there is no bundled content, so honouring
// the flag would strand a fresh install on the onboarding online-gate and
// break the dev preview; those platforms keep normal networking. The stored
// flag itself (and the Settings toggle/UI) is platform-independent.
const canServeBundled =
  Platform.OS === 'android' && Constants.executionEnvironment !== 'storeClient';

export function isServerFreeMode(): boolean {
  return serverFreeMode && canServeBundled;
}

/** Raw persisted flag, regardless of platform capability (Settings UI). */
export function serverFreeModeFlag(): boolean {
  return serverFreeMode;
}

export function setServerFreeModeFlag(enabled: boolean): void {
  serverFreeMode = enabled;
}

/** Hydrate the module flag from storage (default false when never set). */
export async function loadServerFreeMode(): Promise<boolean> {
  try {
    const stored = await AsyncStorage.getItem(SERVER_FREE_MODE_KEY);
    serverFreeMode = stored === 'true';
  } catch {
    serverFreeMode = false;
  }
  return serverFreeMode;
}

/** Persist + apply the flag (used by the AppContext setter). */
export async function persistServerFreeMode(enabled: boolean): Promise<void> {
  serverFreeMode = enabled;
  try {
    await AsyncStorage.setItem(SERVER_FREE_MODE_KEY, enabled ? 'true' : 'false');
  } catch {}
}
