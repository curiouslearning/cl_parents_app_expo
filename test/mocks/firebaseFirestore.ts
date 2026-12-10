// Controllable stub of the modular @react-native-firebase/firestore API
// (v26+). Tests use it to prove all operations wait for the async settings
// call that protects Android's native instance. The default export carries
// the test hooks (__events, __writes, __setSettings, __reset).
let settingsImpl: () => unknown = () => undefined;
const events: string[] = [];
// Last payload passed to setDoc(), keyed by "collection/id" — lets tests assert
// the stamps a writer adds (expires_at, synced_at) without a real SDK.
const writes: Record<string, Record<string, unknown>> = {};
const db: any = {
  settings: (..._args: unknown[]) => {
    events.push('settings');
    return settingsImpl();
  },
};

export const CACHE_SIZE_UNLIMITED = -1;

export function getFirestore(_app?: unknown): any {
  return db;
}

export function doc(_db: unknown, collection: string, id: string) {
  return { path: `${collection}/${id}` };
}

export async function setDoc(ref: { path: string }, data: Record<string, unknown>): Promise<void> {
  events.push(`set:${ref.path}`);
  writes[ref.path] = data;
}

export function serverTimestamp() {
  return { __serverTimestamp: true };
}

const hooks: any = {
  __events: events,
  __writes: writes,
  __setSettings: (impl: () => unknown) => {
    settingsImpl = impl;
  },
  __reset: () => {
    events.length = 0;
    for (const k of Object.keys(writes)) delete writes[k];
    settingsImpl = () => undefined;
  },
};

export default hooks;
