// Web counterpart to firestore.ts. Firestore reporting is never available on
// web; every helper is a silent no-op. Metro resolves this file for the web
// platform automatically, keeping @react-native-firebase out of the web bundle.

export type ReportingDisabledReason =
  | 'build-flag'
  | 'unconfigured'
  | 'web'
  | 'expo-go'
  | 'native-module-missing';

export function isFirestoreSyncDisabledByFlag(): boolean {
  return String(process.env.EXPO_PUBLIC_FIRESTORE_SYNC ?? '').trim().toLowerCase() === 'off';
}

export function getReportingDisabledReason(): ReportingDisabledReason | null {
  return isFirestoreSyncDisabledByFlag() ? 'build-flag' : 'web';
}

export function isReportingAvailable(): boolean {
  return false;
}

export function __resetReportingAvailabilityForTests(): void {}

export function shouldWarnReportingDisabled(): boolean {
  // Web is a dev convenience; the AppContext logs (does not alert) for web.
  return true;
}

export function getPendingWritesCount(): number {
  return 0;
}

export const LAST_SERVER_ACK_KEY = '@cr_last_server_ack_v1';

export function getLastServerAckAt(): Promise<number | null> {
  return Promise.resolve(null);
}

export function ensureSignedIn(): Promise<boolean> {
  return Promise.resolve(false);
}

export async function writeSessionDocAcked(
  _payloadId: string,
  _doc: Record<string, unknown>,
): Promise<void> {
  throw new Error('reporting unavailable');
}

export function writeSummaryDoc(_docId: string, _doc: Record<string, unknown>): void {}

export function serverTimestamp(): unknown | null {
  return null;
}
