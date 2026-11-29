// Read-only check: does cloud Firestore have reported data?
// Queries the Firestore REST API directly (no firebase-admin install needed).
//
// Credentials, in order of preference (no service-account keys is the repo
// convention):
//   1. Your own gcloud login: an access token from
//      `gcloud auth application-default print-access-token` (falls back to
//      `gcloud auth print-access-token`). Your account needs a Firestore role on
//      the Firebase project. Project id defaults to crparent-cms;
//      override with FIREBASE_PROJECT_ID. If Google answers 403 asking for a
//      quota project, set FIRESTORE_QUOTA_PROJECT to a project where you hold
//      roles/serviceusage.serviceUsageConsumer.
//   2. FIREBASE_SERVICE_ACCOUNT = the full Admin SDK service-account JSON, when
//      set; it is used to mint a token locally. Admin creds bypass rules.
//
// Run: node scripts/check-reported-data.mjs
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const DEFAULT_PROJECT_ID = 'crparent-cms';
const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');

async function tokenFromServiceAccount(sa) {
  if (!sa.project_id || !sa.client_email || !sa.private_key) {
    console.error('FIREBASE_SERVICE_ACCOUNT is not an Admin SDK service-account key (expected project_id, client_email, private_key).');
    process.exit(1);
  }
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: 'RS256', typ: 'JWT' });
  const claim = b64({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/datastore', aud: sa.token_uri, iat: now, exp: now + 3600 });
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${head}.${claim}`);
  const jwt = `${head}.${claim}.${signer.sign(sa.private_key).toString('base64url')}`;
  const tokRes = await fetch(sa.token_uri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }),
  });
  const tok = await tokRes.json();
  if (!tok.access_token) { console.error('TOKEN ERROR:', JSON.stringify(tok)); process.exit(1); }
  return tok.access_token;
}

function tokenFromGcloud() {
  const attempts = [
    ['auth', 'application-default', 'print-access-token'],
    ['auth', 'print-access-token'],
  ];
  for (const args of attempts) {
    try {
      const out = execFileSync('gcloud', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      if (out) return out;
    } catch {
      // try the next form
    }
  }
  console.error('Could not get an access token from gcloud. Run `gcloud auth application-default login` (or `gcloud auth login`) and retry.');
  process.exit(1);
}

let pid;
let accessToken;
let authLabel;
if (raw) {
  const sa = JSON.parse(raw);
  pid = sa.project_id;
  accessToken = await tokenFromServiceAccount(sa);
  authLabel = `service account ${sa.client_email}`;
} else {
  pid = process.env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID;
  accessToken = tokenFromGcloud();
  authLabel = 'gcloud user credentials';
}

const auth = { Authorization: `Bearer ${accessToken}` };
if (!raw && process.env.FIRESTORE_QUOTA_PROJECT) auth['x-goog-user-project'] = process.env.FIRESTORE_QUOTA_PROJECT;
console.log('Project:', pid);
console.log('Auth:', authLabel, '- token acquired OK');

const base = `https://firestore.googleapis.com/v1/projects/${pid}/databases/(default)/documents`;

async function countAndSample(col) {
  const aggRes = await fetch(`${base}:runAggregationQuery`, {
    method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ structuredAggregationQuery: { structuredQuery: { from: [{ collectionId: col }] }, aggregations: [{ alias: 'c', count: {} }] } }),
  });
  const agg = await aggRes.json();
  if (!aggRes.ok || agg?.error || agg?.[0]?.error) {
    const err = agg?.error || agg?.[0]?.error || agg;
    console.error(`\n✗ ${col}: Firestore returned ${aggRes.status}: ${JSON.stringify(err).slice(0, 300)}`);
    if (!raw) console.error(`  Your account needs a Firestore role (e.g. roles/datastore.user) on project ${pid}; a fresh grant can take several minutes to apply.`);
    process.exit(1);
  }
  let count = '?';
  try { count = agg[0].result.aggregateFields.c.integerValue; } catch { count = 'ERR ' + JSON.stringify(agg).slice(0, 240); }
  const listRes = await fetch(`${base}/${col}?pageSize=5`, { headers: auth });
  const list = await listRes.json();
  return { count, docs: list.documents || [] };
}

for (const col of ['user_sessions_data', 'summary_data']) {
  const { count, docs } = await countAndSample(col);
  console.log(`\n=== ${col}: ${count} document(s) ===`);
  for (const d of docs) {
    const id = d.name.split('/').pop();
    console.log(' •', id, '| updated:', d.updateTime);
    console.log('   ', JSON.stringify(d.fields).slice(0, 500));
  }
}
console.log('\nDone.');
