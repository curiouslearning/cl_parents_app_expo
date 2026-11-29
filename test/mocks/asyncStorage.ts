// Minimal in-memory AsyncStorage stub for unit tests.
const store: Record<string, string> = {};

const AsyncStorage = {
  async getItem(key: string): Promise<string | null> {
    return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null;
  },
  async setItem(key: string, value: string): Promise<void> {
    store[key] = value;
  },
  async removeItem(key: string): Promise<void> {
    delete store[key];
  },
  async getAllKeys(): Promise<string[]> {
    return Object.keys(store);
  },
  async multiSet(pairs: [string, string][]): Promise<void> {
    for (const [k, v] of pairs) store[k] = v;
  },
  async multiGet(keys: string[]): Promise<[string, string | null][]> {
    return keys.map((k) => [
      k,
      Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null,
    ]);
  },
  async multiRemove(keys: string[]): Promise<void> {
    for (const k of keys) delete store[k];
  },
  async clear(): Promise<void> {
    for (const k of Object.keys(store)) delete store[k];
  },
  __reset(): void {
    for (const k of Object.keys(store)) delete store[k];
  },
};

export default AsyncStorage;
