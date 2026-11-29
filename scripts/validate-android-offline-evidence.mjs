#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const root = process.argv[2];
if (!root) {
  console.error('Usage: node scripts/validate-android-offline-evidence.mjs <evidence-directory>');
  process.exit(2);
}

const scenarios = [
  ['01-preloaded', ['inventory', 'ftm-first-play', 'crwp-first-play', 'ftm-after-restart', 'crwp-after-restart']],
  ['02-downloaded', ['downloaded-online', 'downloaded-offline-restart']],
  ['03-collision', ['public-inventory', 'cms-inventory', 'public-offline-play', 'cms-offline-play', 'after-bucket-toggle-restart']],
  ['04-refresh', ['before-cms-refresh', 'cms-after-refresh-offline', 'public-after-cms-refresh-offline']],
  ['05-rollback', ['baseline', 'checkpoint-paused', 'cms-restored-offline', 'public-unaffected-offline', 'retry-complete']],
  ['06-finalize', ['baseline', 'checkpoint-paused', 'cms-finalized-offline', 'public-unaffected-offline']],
];
const notes = {
  '02-downloaded': ['slots-before-restart', 'slots-after-restart'],
  '03-collision': ['slots-before-offline', 'slots-after-toggle'],
  '04-refresh': ['slots-before-refresh', 'slots-after-refresh'],
  '05-rollback': ['slots-baseline', 'journal-acquiring', 'slots-paused', 'journal-after-recovery', 'slots-after-recovery'],
  '06-finalize': ['journal-ready', 'slots-new-durable', 'journal-after-recovery', 'slots-after-recovery'],
};
const requiredEvents = {
  '05-rollback': [
    'backup-created', 'journal-acquiring-written', 'checkpoint-paused',
    'startup-journal-found', 'startup-recovery-restore',
    'startup-recovery-restore-complete', 'startup-journal-removed',
  ],
  '06-finalize': [
    'journal-ready-written', 'slots-persisted', 'checkpoint-paused',
    'startup-journal-found', 'startup-recovery-finalize',
    'startup-recovery-finalize-complete', 'startup-journal-removed',
  ],
};
const prereqs = [
  'commit-sha', 'adb-devices', 'device-model', 'android-version', 'device-storage',
  'package-dumpsys', 'apk-sha256', 'build-details', 'bucket-endpoints',
  'fixture-seed-integrity', 'fixture-publish-status', 'fixture-http-hashes',
];

const exists = (file) => {
  try { return fs.statSync(file).size > 0; } catch { return false; }
};
const read = (file) => {
  try { return fs.readFileSync(file, 'utf8'); } catch { return ''; }
};
const unavailable = (file) => !exists(file) || /\bUNAVAILABLE\b/i.test(read(file));
const invalidCollection = (file) => unavailable(file) || /\b(?:permission denied|not debuggable|error:)\b/i.test(read(file));
const validHashes = (file) => {
  const lines = read(file).trim().split('\n').filter(Boolean);
  return lines[0] === 'EMPTY' || (
    lines.length > 0 && lines.every((line) => /^[a-f0-9]{64}\s+files\/cr-offline\//i.test(line))
  );
};
const parseJson = (file) => {
  const raw = read(file).trim();
  for (const start of [raw.indexOf('{'), raw.indexOf('[')].filter((value) => value >= 0).sort()) {
    try { return JSON.parse(raw.slice(start)); } catch {}
  }
  return null;
};
const publicSelections = (value, found = []) => {
  if (!value || typeof value !== 'object') return found;
  if (value.source === 'PUBLIC') found.push(value);
  for (const child of Array.isArray(value) ? value : Object.values(value)) {
    publicSelections(child, found);
  }
  return found;
};
const stable = (value) => {
  if (Array.isArray(value)) return value.map(stable);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable(value[key])]));
};
const canonical = (value) => JSON.stringify(stable(value));
const publicHashes = (file) => read(file).split('\n')
  .filter((line) => line.includes('_scoped/PUBLIC/')).sort().join('\n');
const review = (dir) => {
  const text = read(path.join(dir, 'review.txt'));
  return {
    verdict: text.match(/^VERDICT=(PASS|FAIL|BLOCKED)$/m)?.[1],
    reason: text.match(/^REASON=(.+)$/m)?.[1],
    blocker: text.match(/^BLOCKER=(device|credentials|fixture|build-service)$/m)?.[1],
  };
};
const result = {};
const globalBlocked = prereqs
  .filter((name) => unavailable(path.join(root, 'prerequisites', `${name}.txt`)))
  .map((name) => `external prerequisite evidence unavailable: ${name}`);

for (const [scenario, captures] of scenarios) {
  const dir = path.join(root, 'scenarios', scenario);
  const missing = [];
  if (!fs.existsSync(dir)) {
    result[scenario] = { status: 'NOT_RUN', reasons: ['scenario directory absent'] };
    continue;
  }
  for (const capture of captures) {
    for (const suffix of [
      '.png', '-files.txt', '-hashes.txt', '-backup.txt',
      '-airplane-mode.txt', '-logcat.txt',
    ]) {
      const file = path.join(dir, `${capture}${suffix}`);
      if (!exists(file)) missing.push(`${capture}${suffix}`);
    }
    const filesFile = path.join(dir, `${capture}-files.txt`);
    const hashesFile = path.join(dir, `${capture}-hashes.txt`);
    const backupFile = path.join(dir, `${capture}-backup.txt`);
    if (exists(filesFile) && invalidCollection(filesFile)) missing.push(`${capture}-files.txt (collection failed)`);
    if (exists(hashesFile) && (!validHashes(hashesFile) || invalidCollection(hashesFile))) {
      missing.push(`${capture}-hashes.txt (invalid SHA-256 inventory)`);
    }
    if (exists(backupFile) && invalidCollection(backupFile)) missing.push(`${capture}-backup.txt (collection failed)`);
  }
  for (const note of notes[scenario] ?? []) {
    const file = path.join(dir, `${note}.txt`);
    if (unavailable(file)) missing.push(`${note}.txt`);
  }

  const logs = fs.readdirSync(dir)
    .filter((name) => name.endsWith('-logcat.txt'))
    .map((name) => read(path.join(dir, name)))
    .join('\n');
  const files = fs.readdirSync(dir)
    .filter((name) => name.endsWith('-files.txt'))
    .map((name) => read(path.join(dir, name)))
    .join('\n');
  const human = review(dir);
  const scenarioReasons = [...missing.map((name) => `missing required evidence: ${name}`)];
  if (!human.verdict || !human.reason) scenarioReasons.push('visual/behavioral review verdict and reason absent');
  if (human.verdict === 'BLOCKED' && !human.blocker) {
    scenarioReasons.push('BLOCKED verdict lacks an allowed external blocker');
  }

  if (scenario === '01-preloaded') {
    const uris = [...logs.matchAll(
      /\[OfflineQA\] event=local-load-end[^\n]*file:\/\/\/android_asset\/cr-bundled\/engines\//g,
    )];
    if (uris.length < 4) scenarioReasons.push('fewer than four bundled LOAD_END URI records');
    for (const capture of captures) {
      if (read(path.join(dir, `${capture}-airplane-mode.txt`)).trim() !== '1') {
        scenarioReasons.push(`airplane mode was not enabled at ${capture}`);
      }
    }
    if (/\[(?:PackManifest|PackFile|Download)[^\]]*\]/.test(logs)) {
      scenarioReasons.push('content download/manifest activity appeared during offline preloaded scenario');
    }
  }
  if (scenario === '02-downloaded' && !/_scoped\//.test(files + logs)) {
    scenarioReasons.push('no downloaded scoped root or LOAD_END URI recorded');
  }
  if (scenario === '02-downloaded') {
    const before = read(path.join(dir, 'slots-before-restart.txt')).trim();
    const after = read(path.join(dir, 'slots-after-restart.txt')).trim();
    if (before !== after) scenarioReasons.push('slot snapshot changed across offline restart');
    if (read(path.join(dir, 'downloaded-offline-restart-airplane-mode.txt')).trim() !== '1') {
      scenarioReasons.push('downloaded restart capture was not offline');
    }
  }
  if (scenario === '03-collision') {
    if (!/_scoped\/PUBLIC\//.test(files + logs)) scenarioReasons.push('PUBLIC scoped root/URI absent');
    if (!/_scoped\/CMS\//.test(files + logs)) scenarioReasons.push('CMS scoped root/URI absent');
    const slots = read(path.join(dir, 'slots-before-offline.txt'));
    for (const token of ['PUBLIC', 'CMS', 'ce2b29a5-4317-45ea-9904-2f5fc1622e18']) {
      if (!slots.includes(token)) scenarioReasons.push(`collision slot snapshot lacks ${token}`);
    }
    if (slots.trim() !== read(path.join(dir, 'slots-after-toggle.txt')).trim()) {
      scenarioReasons.push('slot snapshot changed after bucket toggle/restart');
    }
    for (const capture of ['public-offline-play', 'cms-offline-play', 'after-bucket-toggle-restart']) {
      if (read(path.join(dir, `${capture}-airplane-mode.txt`)).trim() !== '1') {
        scenarioReasons.push(`collision capture was not offline: ${capture}`);
      }
    }
  }
  if (['04-refresh', '05-rollback', '06-finalize'].includes(scenario)) {
    const capturePair = scenario === '04-refresh'
      ? ['before-cms-refresh', 'public-after-cms-refresh-offline']
      : ['baseline', 'public-unaffected-offline'];
    const before = publicHashes(path.join(dir, `${capturePair[0]}-hashes.txt`));
    const after = publicHashes(path.join(dir, `${capturePair[1]}-hashes.txt`));
    if (!before || before !== after) scenarioReasons.push('PUBLIC source hashes are absent or changed');
  }
  if (scenario === '04-refresh') {
    const before = publicSelections(parseJson(path.join(dir, 'slots-before-refresh.txt')));
    const after = publicSelections(parseJson(path.join(dir, 'slots-after-refresh.txt')));
    if (!before.length || canonical(before) !== canonical(after)) {
      scenarioReasons.push('PUBLIC slot selection is absent or changed by CMS refresh');
    }
    for (const capture of ['cms-after-refresh-offline', 'public-after-cms-refresh-offline']) {
      if (read(path.join(dir, `${capture}-airplane-mode.txt`)).trim() !== '1') {
        scenarioReasons.push(`refresh verification was not offline: ${capture}`);
      }
    }
  }
  for (const event of requiredEvents[scenario] ?? []) {
    if (!logs.includes(`[ManifestSwitch] event=${event}`)) {
      scenarioReasons.push(`required ManifestSwitch event absent: ${event}`);
    }
  }
  if (scenario === '05-rollback' && !logs.includes(
    '[ManifestSwitch] event=checkpoint-paused {"checkpoint":"after-journal-acquiring"',
  )) {
    scenarioReasons.push('rollback pause did not identify after-journal-acquiring');
  }
  if (scenario === '06-finalize' && !logs.includes(
    '[ManifestSwitch] event=checkpoint-paused {"checkpoint":"after-persist-slots"',
  )) {
    scenarioReasons.push('finalization pause did not identify after-persist-slots');
  }
  if (['05-rollback', '06-finalize'].includes(scenario)) {
    const after = read(path.join(dir, 'journal-after-recovery.txt')).trim();
    if (after && !/(absent|null|none|not found)/i.test(after)) {
      scenarioReasons.push('replacement journal was not recorded as reclaimed');
    }
    const offlineCaptures = scenario === '05-rollback'
      ? ['cms-restored-offline', 'public-unaffected-offline']
      : ['cms-finalized-offline', 'public-unaffected-offline'];
    for (const capture of offlineCaptures) {
      if (read(path.join(dir, `${capture}-airplane-mode.txt`)).trim() !== '1') {
        scenarioReasons.push(`recovery verification was not offline: ${capture}`);
      }
    }
    const finalBackup = scenario === '05-rollback'
      ? 'retry-complete-backup.txt'
      : 'public-unaffected-offline-backup.txt';
    if (exists(path.join(dir, finalBackup))) {
      const listing = read(path.join(dir, finalBackup));
      if (/\n[-dl][rwx-]{9}\s/.test(listing) && !/total 0/.test(listing)) {
        scenarioReasons.push('final backup listing appears non-empty');
      }
    }
  }

  if (human.verdict === 'FAIL') scenarioReasons.push(`tester review failed: ${human.reason}`);
  result[scenario] = {
    status: scenarioReasons.length ? 'FAIL'
      : human.verdict === 'BLOCKED' || globalBlocked.length ? 'BLOCKED' : 'PASS',
    reasons: scenarioReasons.length ? scenarioReasons
      : human.verdict === 'BLOCKED' ? [`tester blocked: ${human.reason}`] : globalBlocked,
    review: human.reason ?? null,
  };
}

const statuses = Object.values(result).map(({ status }) => status);
const overall = statuses.includes('FAIL') ? 'FAIL'
  : statuses.includes('NOT_RUN') ? 'NOT_RUN'
    : statuses.includes('BLOCKED') ? 'BLOCKED' : 'PASS';
const report = {
  generatedAt: new Date().toISOString(),
  evidenceDirectory: path.resolve(root),
  overall,
  externalPrerequisitesUnavailable: globalBlocked,
  scenarios: result,
};
fs.writeFileSync(path.join(root, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
const lines = [
  `Android offline/source-isolation certification: ${overall}`,
  ...Object.entries(result).map(([name, value]) =>
    `${name}: ${value.status}${value.reasons.length ? ` — ${value.reasons.join('; ')}` : ''}`
    + `${value.review ? ` [review: ${value.review}]` : ''}`),
];
fs.writeFileSync(path.join(root, 'README.txt'), `${lines.join('\n')}\n`);
console.log(lines.join('\n'));
process.exit(overall === 'PASS' ? 0 : 1);