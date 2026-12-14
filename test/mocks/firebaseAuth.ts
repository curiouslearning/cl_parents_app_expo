// Stub of the modular @react-native-firebase/auth API (v26+): the auth
// instance comes from the app stub in firebaseApp.ts.
export function getAuth(app: any) {
  return app.__auth;
}

export async function signInAnonymously(auth: any) {
  auth.currentUser = { uid: 'test-user' };
  return { user: auth.currentUser };
}

export default {};
