// Stub of the modular @react-native-firebase/app API (v26+). The default app
// exists from the start (natively it is configured from google-services.json);
// the secondary "telemetry" app is created by lib/crEvents/firestore.ts on
// study builds. `firebase` carries the test hooks (__calls, __reset).
const apps: Record<string, any> = {};
// Names passed to getApp()/initializeApp(), in call order.
const calls: string[] = [];

function makeApp(name: string) {
  return {
    name,
    __auth: {
      currentUser: { uid: 'test-user' },
    },
  };
}

export function getApp(name = '[DEFAULT]') {
  calls.push(`app:${name}`);
  if (name === '[DEFAULT]' && !apps[name]) apps[name] = makeApp(name);
  if (!apps[name]) throw new Error(`No Firebase app '${name}'`);
  return apps[name];
}

export async function initializeApp(_config: unknown, name = '[DEFAULT]') {
  calls.push(`init:${name}`);
  apps[name] = makeApp(name);
  return apps[name];
}

export const firebase = {
  __calls: calls,
  __reset: () => {
    calls.length = 0;
    for (const k of Object.keys(apps)) delete apps[k];
  },
};

export default { firebase };
