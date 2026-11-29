// Agent-side Firestore verification tool.
//
// Uses the Firebase Admin SDK to prove the cloud side works independently of
// the app: it authenticates, writes + reads a ping doc, then reports how many
// documents exist in the two collections the app writes to (user_sessions_data,
// summary_data — the v2 model; user_profiles is retired).
//
// Admin SDK access bypasses Firestore security rules, so this verifies
// connectivity and data flow regardless of the client's auth/rules setup.
//
// Credentials, in order of preference (no service-account keys is the repo
// convention):
//   1. Your own gcloud login. Application Default Credentials are used when they
//      exist (GOOGLE_APPLICATION_CREDENTIALS or `gcloud auth application-default
//      login`); otherwise the token from `gcloud auth print-access-token`, i.e.
//      your normal `gcloud auth login`, so no second sign-in is needed. Your
//      account needs a Firestore role (e.g. roles/datastore.user) on the
//      Firebase project. The project id defaults to crparent-cms;
//      override with FIREBASE_PROJECT_ID.
//   2. FIREBASE_SERVICE_ACCOUNT = the full Admin SDK service-account JSON, when
//      set in the environment of this command only. Never write it to a file
//      in the repo.
//
// firebase-admin is intentionally NOT in the root package.json: it is the heavy
// Node *server* SDK (~46MB tree) and must stay out of the EAS/mobile build, or
// `npm ci` on the builder runs out of memory. It lives in scripts/package.json
// instead. Install the dev-only deps once before running:
//   (cd scripts && npm install)
// Then run from the repo root (Node resolves firebase-admin from scripts/node_modules):
//   node scripts/verify-firestore.mjs
// Optional:  node scripts/verify-firestore.mjs --dump user_sessions_data

import { initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const DEFAULT_PROJECT_ID = 'crparent-cms';

function hasApplicationDefaultCredentials() {
  if (process.env.GOOGLE_APPLICATION_CREDENTIALS) return true;
  const cfg = process.env.CLOUDSDK_CONFIG || join(homedir(), '.config', 'gcloud');
  return existsSync(join(cfg, 'application_default_credentials.json'));
}

// firebase-admin Credential backed by the active `gcloud auth login` account.
function gcloudLoginCredential() {
  return {
    async getAccessToken() {
      const token = execFileSync('gcloud', ['auth', 'print-access-token'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }).trim();
      if (!token) throw new Error('gcloud returned no access token; run `gcloud auth login`');
      return { access_token: token, expires_in: 3000 };
    },
  };
}

// Resolve credentials: service-account JSON when supplied, otherwise the
// developer's own gcloud Application Default Credentials.
function resolveIdentity() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (raw) {
    let creds;
    try {
      creds = JSON.parse(raw);
    } catch (e) {
      console.error('✗ FIREBASE_SERVICE_ACCOUNT is not valid JSON:', e.message);
      process.exit(1);
    }
    if (!creds.project_id || !creds.client_email || !creds.private_key) {
      console.error(
        '✗ FIREBASE_SERVICE_ACCOUNT is not an Admin SDK service-account key (expected project_id, ' +
          'client_email, private_key). A google-services.json client config will not work here.',
      );
      process.exit(1);
    }
    return {
      credential: cert(creds),
      projectId: creds.project_id,
      label: `service account ${creds.client_email}`,
    };
  }
  const projectId = process.env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID;
  if (hasApplicationDefaultCredentials()) {
    return {
      credential: applicationDefault(),
      projectId,
      label: 'your gcloud Application Default Credentials',
    };
  }
  return {
    credential: gcloudLoginCredential(),
    projectId,
    label: 'your gcloud login (gcloud auth print-access-token)',
  };
}

const identity = resolveIdentity();
initializeApp({ credential: identity.credential, projectId: identity.projectId });
const db = getFirestore();

const dumpIdx = process.argv.indexOf('--dump');
const dumpCollection = dumpIdx !== -1 ? process.argv[dumpIdx + 1] : null;

async function countOf(name) {
  try {
    const agg = await db.collection(name).count().get();
    return agg.data().count;
  } catch {
    return '?';
  }
}

async function main() {
  console.log('Project:', identity.projectId);
  console.log('Credentials:', identity.label);
  console.log('—'.repeat(50));

  // 1. Prove write + read with a disposable ping doc.
  const ping = db.collection('__cr_verify').doc('ping');
  await ping.set({
    ts: FieldValue.serverTimestamp(),
    by: 'verify-firestore',
  });
  const snap = await ping.get();
  console.log('✓ Write + read round-trip OK:', JSON.stringify(snap.data()));
  await ping.delete();

  // 2. Report on the collections the app populates.
  for (const name of ['user_sessions_data', 'summary_data']) {
    const total = await countOf(name);
    console.log(`\n${name}: ${total} document(s)`);
    const q = await db.collection(name).limit(3).get();
    q.forEach((d) =>
      console.log('   •', d.id, '→', JSON.stringify(d.data()).slice(0, 240)),
    );
  }

  // 3. Optional full dump of one collection.
  if (dumpCollection) {
    console.log(`\n=== full dump: ${dumpCollection} ===`);
    const all = await db.collection(dumpCollection).get();
    all.forEach((d) => console.log(d.id, '→', JSON.stringify(d.data())));
  }

  console.log('\n✓ Done.');
  process.exit(0);
}

main().catch((e) => {
  console.error('✗ Verification failed:', e.message);
  if (!process.env.FIREBASE_SERVICE_ACCOUNT) {
    console.error(
      '  Using gcloud credentials: make sure you are signed in (`gcloud auth login`) and your account ' +
        `has a Firestore role (e.g. roles/datastore.user) on project ${identity.projectId}; ` +
        'a fresh IAM grant can take several minutes to apply.',
    );
  }
  process.exit(1);
});
