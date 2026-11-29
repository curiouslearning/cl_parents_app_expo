// Study builds report through the secondary "telemetry" app, whose JS config
// is mocked here; main builds use the default app and need no JS config.
jest.mock('../telemetryConfig', () => {
  const config = {
    projectId: 'crparent-cms',
    appId: 'test-app-id',
    apiKey: 'test-api-key',
    messagingSenderId: 'test-sender',
    storageBucket: 'test-bucket',
    databaseURL: '',
  };
  const state = { study: true, configured: true };
  return {
    TELEMETRY_APP_NAME: 'telemetry',
    TELEMETRY_FIREBASE_CONFIG: config,
    isTelemetryConfigured: () => state.configured,
    getReportingTarget: () =>
      state.study
        ? {
            projectId: 'crparent-cms',
            useDefaultApp: false,
            sessionsCollection: 'user_sessions_data',
            summaryCollection: 'summary_data',
          }
        : {
            projectId: 'curious-reader-parent',
            useDefaultApp: true,
            sessionsCollection: 'sessions_v2',
            summaryCollection: 'summary_v2',
          },
    __state: state,
  };
});

function setBuild(study: boolean, configured = true) {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const state = require('../telemetryConfig').__state;
  state.study = study;
  state.configured = configured;
}

describe('Firestore initialization (study build: secondary telemetry app)', () => {
  beforeEach(() => {
    jest.resetModules();
    setBuild(true);
  });

  function arm() {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const Constants = require('expo-constants').default;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { ExecutionEnvironment } = require('expo-constants');
    Constants.executionEnvironment = ExecutionEnvironment.Bare;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { firebase } = require('@react-native-firebase/app');
    firebase.__reset();
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const firestoreNative = require('@react-native-firebase/firestore').default;
    firestoreNative.__reset();
    return firestoreNative;
  }

  it('waits for one shared cache-settings initialization before concurrent operations', async () => {
    const firestoreNative = arm();
    let finishSettings!: () => void;
    firestoreNative.__setSettings(
      () =>
        new Promise<void>((resolve) => {
          finishSettings = resolve;
        }),
    );

    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const firestore = require('../firestore');
    const session = firestore.writeSessionDocAcked('session-1', { event: 'start' });
    firestore.writeSummaryDoc('summary-1', { total: 1 });

    // Let the async init reach the settings call, but do not resolve it yet:
    // no set() may run before settings have settled.
    await new Promise((resolve) => setImmediate(resolve));
    expect(firestoreNative.__events).toEqual(['settings']);

    finishSettings();
    await session;
    await new Promise((resolve) => setImmediate(resolve));

    expect(firestoreNative.__events.filter((e: string) => e === 'settings')).toHaveLength(1);
    expect(firestoreNative.__events.slice(1).sort()).toEqual([
      'set:summary_data/summary-1',
      'set:user_sessions_data/session-1',
    ]);
  });

  it('does not retry rejected settings and keeps later operations usable', async () => {
    const firestoreNative = arm();
    firestoreNative.__setSettings(() => Promise.reject(new Error('settings failed')));

    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const firestore = require('../firestore');
    await firestore.writeSessionDocAcked('session-1', { event: 'a' });
    await firestore.writeSessionDocAcked('session-2', { event: 'b' });

    expect(firestoreNative.__events).toEqual([
      'settings',
      'set:user_sessions_data/session-1',
      'set:user_sessions_data/session-2',
    ]);
  });

  it('stamps expires_at (TTL) and synced_at (server clock) on every session write', async () => {
    const firestoreNative = arm();
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const firestore = require('../firestore');
    const before = Date.now();
    await firestore.writeSessionDocAcked('session-1', { event: 'a' });

    const doc = firestoreNative.__writes['user_sessions_data/session-1'];
    expect(doc.event).toBe('a');
    // Real Date (not ISO string) so the Firestore TTL policy can act on it;
    // ~180 days out.
    expect(doc.expires_at).toBeInstanceOf(Date);
    const days = (doc.expires_at.getTime() - before) / 86_400_000;
    expect(days).toBeGreaterThan(179.9);
    expect(days).toBeLessThan(180.1);
    // DEVSPEC §15.3: every document carries a server-side synced_at. Builds
    // ≤ 1.2.0 omitted it on session docs; the warehouse fell back to the
    // export commit time.
    expect(doc.synced_at).toEqual({ __serverTimestamp: true });
  });

  it('serverTimestamp returns the native sentinel when reporting is available', () => {
    arm();
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const firestore = require('../firestore');
    expect(firestore.serverTimestamp()).toEqual({ __serverTimestamp: true });
  });
});

describe('Reporting target by build type', () => {
  beforeEach(() => {
    jest.resetModules();
  });

  function arm() {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const Constants = require('expo-constants').default;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { ExecutionEnvironment } = require('expo-constants');
    Constants.executionEnvironment = ExecutionEnvironment.Bare;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { firebase } = require('@react-native-firebase/app');
    firebase.__reset();
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const firestoreNative = require('@react-native-firebase/firestore').default;
    firestoreNative.__reset();
    return { firebase, firestoreNative };
  }

  it('a main build writes to the v2 collections through the default app only', async () => {
    setBuild(false);
    const { firebase, firestoreNative } = arm();
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const firestore = require('../firestore');
    await firestore.writeSessionDocAcked('session-1', { event: 'a' });
    firestore.writeSummaryDoc('summary-1', { total: 1 });
    await new Promise((resolve) => setImmediate(resolve));

    expect(firestoreNative.__events.slice(1).sort()).toEqual([
      'set:sessions_v2/session-1',
      'set:summary_v2/summary-1',
    ]);
    // The secondary (study) app is never looked up or created.
    expect(firebase.__calls.length).toBeGreaterThan(0);
    expect(firebase.__calls.every((c: string) => c === 'app:[DEFAULT]')).toBe(true);
  });

  it('a main build reports even when the study project config is a placeholder', () => {
    setBuild(false, false);
    arm();
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const firestore = require('../firestore');
    expect(firestore.getReportingDisabledReason()).toBeNull();
  });

  it('a study build writes to the study collections through the secondary app only', async () => {
    setBuild(true);
    const { firebase, firestoreNative } = arm();
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const firestore = require('../firestore');
    await firestore.writeSessionDocAcked('session-1', { event: 'a' });
    firestore.writeSummaryDoc('summary-1', { total: 1 });
    await new Promise((resolve) => setImmediate(resolve));

    expect(firestoreNative.__events.slice(1).sort()).toEqual([
      'set:summary_data/summary-1',
      'set:user_sessions_data/session-1',
    ]);
    expect(firebase.__calls.some((c: string) => c.includes('[DEFAULT]'))).toBe(false);
  });

  it('a study build with placeholder config is unconfigured and writes nothing', () => {
    setBuild(true, false);
    arm();
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const firestore = require('../firestore');
    expect(firestore.getReportingDisabledReason()).toBe('unconfigured');
  });
});
