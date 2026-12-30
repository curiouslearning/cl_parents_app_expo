#!/usr/bin/env node
/**
 * Unit tests for lib/useSuggestedLanguages.ts (Task #21).
 *
 * A plain Node script (the Jest suite in lib/__tests__ covers the same rules) that transpiles
 * the pure function with the project's typescript dep and asserts the
 * expected output for the six scenarios called out in the task spec:
 * ZA, US, IN (both en and hi), AU, NG, FR (non-English), unknown
 * country, and missing region.
 *
 * Run: `node scripts/test-suggested-languages.js`
 */

const fs = require('fs');
const path = require('path');
const tsc = require('typescript');

const root = path.resolve(__dirname, '..');
const rawSrc = fs.readFileSync(path.join(root, 'lib/useSuggestedLanguages.ts'), 'utf8');
const localeMap = JSON.parse(
  fs.readFileSync(path.join(root, 'lib/localeLanguages.json'), 'utf8'),
);
const languagesJson = JSON.parse(
  fs.readFileSync(path.join(root, 'assets/standalone-games/languages.json'), 'utf8'),
);

// Strip RN-only imports so the file can run under plain Node.
const munged = rawSrc
  .replace("import { useMemo } from 'react';", 'const useMemo = (fn) => fn();')
  .replace("import { Platform } from 'react-native';", "const Platform = { OS: 'ios' };")
  .replace("import localeMap from './localeLanguages.json';", '')
  .replace(
    "import languagesJson from '../assets/standalone-games/languages.json';",
    '',
  )
  .replace(
    "import { getDeviceLocale, getDeviceLocation, getRegionDisplayName } from './deviceLocale';",
    "const getDeviceLocale = () => ({ languageCodes: [], regionCode: null, languageTags: [] });" +
      "const getDeviceLocation = () => ({ country: null, countrySource: null, region: null, timeZone: null });" +
      "const getRegionDisplayName = (r) => { try { return r ? new Intl.DisplayNames(['en'], { type: 'region' }).of(r) : null; } catch { return r; } };",
  );

const out = tsc.transpileModule(munged, {
  compilerOptions: { module: 'commonjs', target: 'es2019' },
}).outputText;
const mod = { exports: {} };
new Function('module', 'exports', 'localeMap', 'languagesJson', out)(
  mod,
  mod.exports,
  localeMap,
  languagesJson,
);
const { computeSuggestedLanguages, MAX_SUGGESTED } = mod.exports;

const allLangs = Object.values(languagesJson.languages).map((l) => l.tagId);

let failures = 0;
function check(name, cond, detail) {
  if (cond) {
    console.log('  ok   ' + name);
  } else {
    failures += 1;
    console.log('  FAIL ' + name + (detail ? ' — ' + detail : ''));
  }
}

function run(name, region, deviceLanguageCodes, opts, assertFn) {
  console.log('\n# ' + name);
  const result = computeSuggestedLanguages(allLangs, region, deviceLanguageCodes, opts);
  assertFn(result);
}

// ── ZA: regional English + Zulu first when both signals present ────
run('ZA en+zu — UI language (regional english) leads, zulu from the country list', 'ZA', ['english', 'zulu'], undefined, (r) => {
  check('hideSuggestions=false', r.hideSuggestions === false);
  check('countryDisplayName=South Africa', r.countryDisplayName === 'South Africa');
  check('first is South African English (country baseline)', r.suggested[0] === 'English - South African');
  check('isiZulu in top 3 (device match + country)', r.suggested.slice(0, 3).includes('isiZulu'));
  check('plain "English" pack NOT in suggested', !r.suggested.includes('English'));
  check('cap respected', r.suggested.length <= MAX_SUGGESTED);
});

// ── ZA: only English on device, no zh ──────────────────────────────
run('ZA en only — leads with regional english', 'ZA', ['english'], undefined, (r) => {
  check('first is South African English', r.suggested[0] === 'English - South African');
  check('plain english NOT in suggested', !r.suggested.includes('English'));
  check('cap respected', r.suggested.length <= MAX_SUGGESTED);
  check('isiNdebele, last of the ZA list, is not cut off', r.suggested.includes('isiNdebele'));
});

// ── US: leads with US English then immigrant languages ─────────────
run('US en', 'US', ['english'], undefined, (r) => {
  check('first is US English', r.suggested[0] === 'English - US');
  check('plain English not surfaced', !r.suggested.includes('English'));
  check('includes Spanish', r.suggested.includes('Español'));
});

// ── IN: device=en → English Indian first ───────────────────────────
run('IN en', 'IN', ['english'], undefined, (r) => {
  check('first is English Indian', r.suggested[0] === 'English - Indian');
  check('hindi present', r.suggested.includes('हिन्दी'));
});

// ── IN: device=hi → Hindi first ────────────────────────────────────
run('IN hi', 'IN', ['hindi'], undefined, (r) => {
  check('first is Hindi (device match)', r.suggested[0] === 'हिन्दी');
});

// ── AU: should NOT include plain english ───────────────────────────
run('AU en', 'AU', ['english'], undefined, (r) => {
  check('first is Australian English', r.suggested[0] === 'English - Australian');
  check('plain English NOT in suggested', !r.suggested.includes('English'));
});

// ── NG: regional english only ──────────────────────────────────────
run('NG en', 'NG', ['english'], undefined, (r) => {
  check('first is West African English', r.suggested[0] === 'English - West African');
  check('plain English NOT in suggested', !r.suggested.includes('English'));
});

// ── FR: Arabic UI language first, then the country list ────────────
run('FR ar', 'FR', ['arabic'], undefined, (r) => {
  check('Arabic first (phone UI language)', r.suggested[0] === 'العربية');
  check('Français present (country list)', r.suggested.includes('Français'));
  check('Arabic once', r.suggested.filter((l) => l === 'العربية').length === 1);
});

// ── Region-level list (issue #54) ──────────────────────────────────
run('IN ta + region IN-TN — region list follows the UI language', 'IN', ['tamil'], { region: 'IN-TN' }, (r) => {
  check('region=IN-TN', r.region === 'IN-TN');
  check('Tamil first', r.suggested[0] === 'தமிழ்' || /tamil/i.test(r.suggested[0]));
  check('no Bangla (not in the Tamil Nadu list)', !r.suggested.some((l) => /bangla|বাংলা/i.test(l)));
});

// ── Unknown country / missing region: must hide section ────────────
run('Unknown — no region, no language', null, [], undefined, (r) => {
  check('hideSuggestions=true', r.hideSuggestions === true);
  check('suggested is empty', r.suggested.length === 0);
  check('others = full alphabetical list', r.others.length === allLangs.length);
});

run('Unknown country, lang=es — only the UI language is suggested', null, ['spanish'], undefined, (r) => {
  check('hideSuggestions=false', r.hideSuggestions === false);
  check('suggested = [Español]', r.suggested.length === 1 && r.suggested[0] === 'Español');
});

// ── Web platform: always hidden, even with region ──────────────────
run('Web override — hides even with ZA region', 'ZA', ['english'], { isWeb: true }, (r) => {
  check('hideSuggestions=true on web', r.hideSuggestions === true);
  check('suggested empty', r.suggested.length === 0);
  check('others = full alphabetical list', r.others.length === allLangs.length);
});

// ── Cap is enforced ────────────────────────────────────────────────
run('ZA shortlist length cap', 'ZA', [], undefined, (r) => {
  check('≤ MAX_SUGGESTED (12)', r.suggested.length <= MAX_SUGGESTED);
});

// ── Region with no mapping (made-up XX) → hidden ───────────────────
run('XX unmapped country, unsupported UI language — hidden', 'XX', ['klingon'], undefined, (r) => {
  check(
    'hideSuggestions=true (no mapping for XX, no UI language match)',
    r.hideSuggestions === true,
  );
  check('suggested is empty', r.suggested.length === 0);
  check('others = full alphabetical list', r.others.length === allLangs.length);
});

console.log('\n' + (failures === 0 ? 'All tests passed.' : failures + ' test(s) FAILED.'));
process.exit(failures === 0 ? 0 : 1);
