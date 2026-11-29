// Stub for @react-native-firebase/app. The default app exists from the start
// (natively it is configured from google-services.json); the secondary
// "telemetry" app is created by lib/crEvents/firestore.ts on study builds.
const apps: Record<string, any> = {};
// Names passed to firebase.app()/initializeApp(), in call order.
const calls: string[] = [];

function makeApp(name: string) {
  return {
    name,
    auth: () => ({
      currentUser: { uid: 'test-user' },
      signInAnonymously: async () => ({ user: { uid: 'test-user' } }),
    }),
  };
}

export const firebase = {
  app: (name = '[DEFAULT]') => {
    calls.push(`app:${name}`);
    if (name === '[DEFAULT]' && !apps[name]) apps[name] = makeApp(name);
    if (!apps[name]) throw new Error(`No Firebase app '${name}'`);
    return apps[name];
  },
  initializeApp: async (_config: unknown, name = '[DEFAULT]') => {
    calls.push(`init:${name}`);
    apps[name] = makeApp(name);
    return apps[name];
  },
  __calls: calls,
  __reset: () => {
    calls.length = 0;
    for (const k of Object.keys(apps)) delete apps[k];
  },
};

export default { firebase };
