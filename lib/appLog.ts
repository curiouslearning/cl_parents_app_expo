import AsyncStorage from '@react-native-async-storage/async-storage';
import { crashLog } from './crashReporting';

export const APP_LOG_KEY = '@cr_app_log_v1';

const MAX_ENTRIES = 400;

export interface LogEntry {
  t: number;
  tag: string;
  msg: string;
}

// Serialize all writes through a single promise chain so concurrent appLog()
// calls (e.g. a burst of ASSET_FAIL messages from the WebView) don't race on
// the read-modify-write of AsyncStorage and lose entries.
let _writeChain: Promise<void> = Promise.resolve();

export function appLog(tag: string, msg: string): Promise<void> {
  const entry: LogEntry = { t: Date.now(), tag, msg };
  // Mirror each entry into the Crashlytics session log (trimmed inside
  // crashLog; no-op on web / Expo Go) so crash reports arrive with the most
  // recent app-log context as breadcrumbs.
  crashLog(`[${tag}] ${msg}`);
  // Also mirror to the JS console so `adb logcat ReactNativeJS:I` shows the
  // app log during device passes (the AsyncStorage buffer is unreadable from
  // adb on a release-signed build). Low volume by construction.
  try {
    console.log(`[CR:${tag}] ${msg}`);
  } catch {}
  _writeChain = _writeChain.then(async () => {
    try {
      const raw = await AsyncStorage.getItem(APP_LOG_KEY);
      const entries: LogEntry[] = raw ? JSON.parse(raw) : [];
      entries.push(entry);
      if (entries.length > MAX_ENTRIES) entries.splice(0, entries.length - MAX_ENTRIES);
      await AsyncStorage.setItem(APP_LOG_KEY, JSON.stringify(entries));
    } catch {}
  });
  return _writeChain;
}

export async function getAppLog(): Promise<LogEntry[]> {
  try {
    const raw = await AsyncStorage.getItem(APP_LOG_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export async function clearAppLog(): Promise<void> {
  try {
    await AsyncStorage.removeItem(APP_LOG_KEY);
  } catch {}
}

export function formatLogEntry(entry: LogEntry): string {
  const d = new Date(entry.t);
  const hh = d.getHours().toString().padStart(2, '0');
  const mm = d.getMinutes().toString().padStart(2, '0');
  const ss = d.getSeconds().toString().padStart(2, '0');
  const ms = d.getMilliseconds().toString().padStart(3, '0');
  return `[${hh}:${mm}:${ss}.${ms}] [${entry.tag}] ${entry.msg}`;
}

export function formatLog(entries: LogEntry[]): string {
  return entries.map(formatLogEntry).join('\n');
}
