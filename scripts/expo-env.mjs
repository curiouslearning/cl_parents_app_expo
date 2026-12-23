#!/usr/bin/env node
// Run an Expo CLI command with the env values of an eas.json build profile, so
// local builds point at the same content hosts as EAS builds. Works the same in
// PowerShell, cmd and bash (no `VAR=value cmd` syntax needed).
//
//   node scripts/expo-env.mjs <profile> <expo args...>
//   node scripts/expo-env.mjs preview run:android --variant release
//   node scripts/expo-env.mjs preview EXPO_PUBLIC_DOMAIN=http://127.0.0.1:5000 start
//
// The npm scripts `android`, `android:release`, `ios`, ... call this; extra
// arguments go after `--`, e.g. `npm run android -- --device`.
//
// `NAME=value` arguments before the Expo command set a variable for that run
// and win over the shell and the profile (the `expo:dev:*` scripts use this).
//
// A variable already set in the shell wins over the profile. Local runs turn
// usage reporting off (EXPO_PUBLIC_FIRESTORE_SYNC=off) so test sessions stay out
// of the production data; set EXPO_PUBLIC_FIRESTORE_SYNC=on in the shell to
// report.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [profile, ...args] = process.argv.slice(2);
const overrides = {};
while (/^[A-Z][A-Z0-9_]*=/.test(args[0] ?? '')) {
  const arg = args.shift();
  const at = arg.indexOf('=');
  overrides[arg.slice(0, at)] = arg.slice(at + 1);
}
const profiles = JSON.parse(readFileSync(resolve(root, 'eas.json'), 'utf8')).build ?? {};

if (!profile || args.length === 0 || !profiles[profile]) {
  if (profile && !profiles[profile]) console.error(`expo-env: no build profile "${profile}" in eas.json.`);
  console.error('usage: node scripts/expo-env.mjs <profile> <expo args...>');
  console.error(`profiles: ${Object.keys(profiles).join(', ')}`);
  process.exit(2);
}

const env = { ...process.env, ...overrides };
for (const [key, value] of Object.entries(profiles[profile].env ?? {})) {
  if (env[key] === undefined) env[key] = String(value);
}
if ({ ...process.env, ...overrides }.EXPO_PUBLIC_FIRESTORE_SYNC === undefined) env.EXPO_PUBLIC_FIRESTORE_SYNC = 'off';

const want = readFileSync(resolve(root, '.nvmrc'), 'utf8').trim();
if (process.versions.node !== want) {
  console.warn(`expo-env: Node v${process.versions.node} is active; .nvmrc pins v${want}.`);
}
console.log(`expo-env: eas.json profile "${profile}", usage reporting ${env.EXPO_PUBLIC_FIRESTORE_SYNC}`);

const cli = createRequire(resolve(root, 'package.json')).resolve('expo/bin/cli');
const result = spawnSync(process.execPath, [cli, ...args], { cwd: root, env, stdio: 'inherit' });
if (result.error) {
  console.error(`expo-env: ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
