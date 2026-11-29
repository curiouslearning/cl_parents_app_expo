// Controllable RNFirebase Firestore stub. Tests use it to prove all operations
// wait for the async settings call that protects Android's native instance.
let settingsImpl: () => unknown = () => undefined;
const events: string[] = [];
// Last payload passed to set(), keyed by "collection/id" — lets tests assert
// the stamps a writer adds (expires_at, synced_at) without a real SDK.
const writes: Record<string, Record<string, unknown>> = {};
const db: any = {
  settings: (..._args: unknown[]) => {
    events.push('settings');
    return settingsImpl();
  },
  collection: (collection: string) => ({
    doc: (id: string) => ({
      set: async (doc: Record<string, unknown>) => {
        events.push(`set:${collection}/${id}`);
        writes[`${collection}/${id}`] = doc;
      },
    }),
  }),
  runTransaction: async (apply: (tx: any) => Promise<void>) => {
    events.push('transaction');
    await apply({
      get: async () => ({ exists: false, data: () => ({}) }),
      set: () => {},
    });
  },
};
const firestore: any = () => db;
firestore.CACHE_SIZE_UNLIMITED = -1;
firestore.FieldValue = {
  serverTimestamp: () => ({ __serverTimestamp: true }),
};
firestore.__events = events;
firestore.__writes = writes;
firestore.__setSettings = (impl: () => unknown) => {
  settingsImpl = impl;
};
firestore.__reset = () => {
  events.length = 0;
  for (const k of Object.keys(writes)) delete writes[k];
  settingsImpl = () => undefined;
};

export default firestore;
