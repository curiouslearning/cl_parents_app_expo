// Runtime capability gate + EXPO_PUBLIC_FIRESTORE_SYNC build flag (DEVSPEC §15.6).
// react-native / expo-constants / @react-native-firebase/firestore come from
// test/mocks via jest.config.js moduleNameMapper.
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';
import {
  __resetReportingAvailabilityForTests,
  ensureSignedIn,
  getReportingDisabledReason,
  isFirestoreSyncDisabledByFlag,
  isReportingAvailable,
  writeSessionDocAcked,
  writeSummaryDoc,
} from '../firestore';

const ORIGINAL_FLAG = process.env.EXPO_PUBLIC_FIRESTORE_SYNC;

function setFlag(value: string | undefined) {
  if (value === undefined) delete process.env.EXPO_PUBLIC_FIRESTORE_SYNC;
  else process.env.EXPO_PUBLIC_FIRESTORE_SYNC = value;
  __resetReportingAvailabilityForTests();
}

afterEach(() => {
  setFlag(ORIGINAL_FLAG);
  (Constants as any).executionEnvironment = ExecutionEnvironment.StoreClient;
  Platform.OS = 'android';
});

describe('isFirestoreSyncDisabledByFlag', () => {
  it('is true only for the literal "off" (case/whitespace-insensitive)', () => {
    setFlag('off');
    expect(isFirestoreSyncDisabledByFlag()).toBe(true);
    setFlag(' OFF ');
    expect(isFirestoreSyncDisabledByFlag()).toBe(true);
    setFlag('on');
    expect(isFirestoreSyncDisabledByFlag()).toBe(false);
    setFlag('false');
    expect(isFirestoreSyncDisabledByFlag()).toBe(false);
    setFlag(undefined);
    expect(isFirestoreSyncDisabledByFlag()).toBe(false);
  });
});

describe('getReportingDisabledReason / isReportingAvailable', () => {
  it('reports build-flag first, even in a native standalone build', () => {
    (Constants as any).executionEnvironment = ExecutionEnvironment.Standalone;
    setFlag('off');
    expect(getReportingDisabledReason()).toBe('build-flag');
    expect(isReportingAvailable()).toBe(false);
  });

  it('reports expo-go when the flag is unset and the client is Expo Go', () => {
    setFlag(undefined);
    expect(getReportingDisabledReason()).toBe('expo-go');
    expect(isReportingAvailable()).toBe(false);
  });

  it('reports web on the web platform', () => {
    Platform.OS = 'web';
    setFlag(undefined);
    expect(getReportingDisabledReason()).toBe('web');
  });

  it('is available in a native build with the flag unset and the module present', () => {
    (Constants as any).executionEnvironment = ExecutionEnvironment.Bare;
    setFlag(undefined);
    expect(getReportingDisabledReason()).toBeNull();
    expect(isReportingAvailable()).toBe(true);
  });

  it('caches the decision until reset', () => {
    setFlag('off');
    expect(isReportingAvailable()).toBe(false);
    process.env.EXPO_PUBLIC_FIRESTORE_SYNC = 'on';
    expect(isReportingAvailable()).toBe(false); // still cached
    __resetReportingAvailabilityForTests();
    expect(getReportingDisabledReason()).toBe('expo-go'); // re-evaluated
  });
});

describe('flagged build never touches Firestore or auth', () => {
  it('ensureSignedIn resolves false, summary write no-ops, session write rejects', async () => {
    (Constants as any).executionEnvironment = ExecutionEnvironment.Standalone;
    setFlag('off');
    await expect(ensureSignedIn()).resolves.toBe(false);
    expect(() => writeSummaryDoc('doc', { a: 1 })).not.toThrow();
    await expect(writeSessionDocAcked('pid', { a: 1 })).rejects.toThrow('reporting unavailable');
  });
});
