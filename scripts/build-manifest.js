#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-var-requires */
/**
 * scripts/build-manifest.js
 *
 * LEGACY file-based generator (pre-CMS). Icons are manifest content and are
 * baked by scripts/bake-bundled-content.ts; this script does not generate an
 * appId-keyed icon registry.
 *
 * Single-source-of-truth manifest generator. Run this whenever you add or
 * remove a ZIP from `assets/standalone-games/`.
 *
 *   node scripts/build-manifest.js
 *
 * Inputs (read):
 *   - assets/standalone-games/<engine>-core.zip                              (one per engine)
 *   - assets/standalone-games/<engine>-lang-<code>.zip                       (two-tier engines, e.g. FTM)
 *   - assets/standalone-games/<engine>-book-<bookslug>.zip                   (book engines, per (engine, book))
 *   - assets/standalone-games/<engine>-book-<bookslug>-lang-<code>.zip       (book engines, per (engine, book, lang))
 *   - assets/standalone-games/engines.json
 *   - assets/standalone-games/languages.json
 *   - assets/standalone-games/games-index.json   (existing → preserves appIds)
 *
 * Outputs (overwrite):
 *   - assets/standalone-games/games-index.json   (canonical, ALL on-disk pairs)
 *
 * Stability rule: appIds in games-index.json are preserved across runs by
 * matching on (engine, bookSlug ?? "", langCode). New keys receive the next
 * free non-negative integer. FTM entries (bookSlug = "") keep their existing
 * appIds because their key never changes.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const GAMES_DIR = path.join(ROOT, 'assets', 'standalone-games');
const ICONS_DIR = path.join(ROOT, 'assets', 'standalone-icons');
const ENGINES_PATH = path.join(GAMES_DIR, 'engines.json');
const LANGUAGES_PATH = path.join(GAMES_DIR, 'languages.json');
const GAMES_INDEX_PATH = path.join(GAMES_DIR, 'games-index.json');

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf-8'));
}

function listZips() {
  return fs
    .readdirSync(GAMES_DIR)
    .filter((f) => f.endsWith('.zip'))
    .sort();
}

function statSize(filename) {
  return fs.statSync(path.join(GAMES_DIR, filename)).size;
}

/**
 * Discover (engine, [book], lang) tuples by classifying ZIP filenames into
 * one of four kinds:
 *
 *   - core:     <engine>-core.zip                                  → engine runtime
 *   - lang:     <engine>-lang-<code>.zip                           → two-tier engine, per-lang
 *   - book:     <engine>-book-<bookslug>.zip                       → book engine, per (engine, book)
 *   - bookLang: <engine>-book-<bookslug>-lang-<code>.zip           → book engine, per (engine, book, lang)
 *
 * IMPORTANT: the bookLang regex is checked BEFORE the book regex (otherwise
 * the book regex would greedily match `the-lost-doll-lang-english`).
 *
 * Returns the union of two-tier and three-tier playable pairs, each with the
 * filenames of their dependencies. Skips entries whose dependencies are
 * missing on disk, with a warning.
 */
function discoverPairs(zips) {
  const cores = new Set();          // engine
  const langs = [];                 // { engine, lang, filename }
  const books = new Map();          // "engine|bookSlug" → filename
  const bookLangs = [];             // { engine, bookSlug, lang, filename }

  for (const f of zips) {
    let m;
    if ((m = /^([a-z0-9]+)-core\.zip$/i.exec(f))) {
      cores.add(m[1].toLowerCase());
      continue;
    }
    // Order matters: book-lang must be tested before book and before lang.
    if ((m = /^([a-z0-9]+)-book-([a-z0-9][a-z0-9-]*?)-lang-([a-z0-9]+)\.zip$/i.exec(f))) {
      bookLangs.push({
        engine: m[1].toLowerCase(),
        bookSlug: m[2].toLowerCase(),
        lang: m[3].toLowerCase(),
        filename: f,
      });
      continue;
    }
    if ((m = /^([a-z0-9]+)-book-([a-z0-9][a-z0-9-]*)\.zip$/i.exec(f))) {
      books.set(`${m[1].toLowerCase()}|${m[2].toLowerCase()}`, f);
      continue;
    }
    if ((m = /^([a-z0-9]+)-lang-([a-z0-9]+)\.zip$/i.exec(f))) {
      langs.push({ engine: m[1].toLowerCase(), lang: m[2].toLowerCase(), filename: f });
      continue;
    }
    console.warn(`[build-manifest] ignoring unrecognised file: ${f}`);
  }

  const pairs = [];

  // Two-tier (FTM-style).
  for (const l of langs) {
    if (!cores.has(l.engine)) {
      console.warn(`[build-manifest] WARNING: ${l.filename} has no matching ${l.engine}-core.zip — skipping`);
      continue;
    }
    pairs.push({ engine: l.engine, bookSlug: '', lang: l.lang, filename: l.filename, bookFilename: null });
  }

  // Three-tier (CRWP-style).
  for (const bl of bookLangs) {
    if (!cores.has(bl.engine)) {
      console.warn(`[build-manifest] WARNING: ${bl.filename} has no matching ${bl.engine}-core.zip — skipping`);
      continue;
    }
    const bookKey = `${bl.engine}|${bl.bookSlug}`;
    const bookFilename = books.get(bookKey);
    if (!bookFilename) {
      console.warn(`[build-manifest] WARNING: ${bl.filename} has no matching ${bl.engine}-book-${bl.bookSlug}.zip — skipping`);
      continue;
    }
    pairs.push({
      engine: bl.engine,
      bookSlug: bl.bookSlug,
      lang: bl.lang,
      filename: bl.filename,
      bookFilename,
    });
  }

  // Stable sort by (engine, bookSlug, lang) for diff-friendliness.
  pairs.sort((a, b) =>
    (a.engine + '|' + a.bookSlug + '|' + a.lang).localeCompare(
      b.engine + '|' + b.bookSlug + '|' + b.lang,
    ),
  );

  return { pairs, cores: Array.from(cores).sort() };
}

/**
 * Assign appIds. For every tuple in `pairs`, reuse the existing appId from
 * `existingIndex` if present (keyed by `(engine, bookSlug ?? "", langCode)`);
 * otherwise allocate the next free integer.
 *
 * Back-compat: existing FTM entries in `games-index.json` have no `bookSlug`
 * field. They key as `(engine, "", langCode)` and so match new FTM tuples
 * exactly, preserving their appIds.
 */
function assignAppIds(pairs, existingIndex) {
  const used = new Set();
  const byKey = new Map(); // "engine|bookSlug|lang" → appId

  if (existingIndex && Array.isArray(existingIndex.games)) {
    for (const g of existingIndex.games) {
      if (!Number.isInteger(g.appId)) continue;
      used.add(g.appId);

      let engine = g.engine || null;
      let langCode = g.langCode || null;
      const bookSlug = g.bookSlug || '';

      if (!engine || !langCode) {
        // Legacy-format fallback: derive (engine, lang) from zips[].filename.
        const zips = Array.isArray(g.zips) ? g.zips : [];
        for (const z of zips) {
          const fn = String(z && z.filename ? z.filename : '');
          let m;
          if ((m = /^([a-z0-9]+)-core\.zip$/i.exec(fn))) engine = engine || m[1].toLowerCase();
          if ((m = /^([a-z0-9]+)-lang-([a-z0-9]+)\.zip$/i.exec(fn))) {
            engine = engine || m[1].toLowerCase();
            langCode = langCode || m[2].toLowerCase();
          }
          if ((m = /^([a-z0-9]+)-book-([a-z0-9][a-z0-9-]*?)-lang-([a-z0-9]+)\.zip$/i.exec(fn))) {
            engine = engine || m[1].toLowerCase();
            langCode = langCode || m[3].toLowerCase();
          }
        }
      }
      if (engine && langCode) {
        byKey.set(`${engine}|${bookSlug}|${langCode}`, g.appId);
      }
    }
  }

  let nextId = 0;
  function nextFree() {
    while (used.has(nextId)) nextId++;
    used.add(nextId);
    return nextId++;
  }

  return pairs.map((p) => {
    const key = `${p.engine}|${p.bookSlug}|${p.lang}`;
    let id = byKey.get(key);
    if (id === undefined) id = nextFree();
    return { ...p, appId: id };
  });
}

function buildGame(p, engines, languages) {
  const eng = engines[p.engine];
  if (!eng) throw new Error(`engines.json missing entry for engine "${p.engine}"`);
  const lang = languages[p.lang];
  if (!lang) throw new Error(`languages.json missing entry for code "${p.lang}"`);

  const coreFilename = `${p.engine}-core.zip`;
  const appUrl = String(eng.urlTemplate)
    .replace('{lang}', p.lang)
    .replace('{book}', p.bookSlug || '');

  // Icon resolution is appId-keyed: assets/standalone-icons/<appId>.png.
  // We can't use a per-language/per-book naming scheme because the on-device
  // Icons are required manifest content and are not emitted into an appId registry.
  // filenames (Metro doesn't support dynamic require), and the appId is the
  // only stable key available before runtime.
  const iconByAppId = path.join(ICONS_DIR, `${p.appId}.png`);
  const hasIconByAppId = fs.existsSync(iconByAppId);

  const zips = [
    { name: 'core', filename: coreFilename, size: statSize(coreFilename) },
  ];
  if (p.bookFilename) {
    zips.push({
      name: `book-${p.bookSlug}`,
      filename: p.bookFilename,
      size: statSize(p.bookFilename),
    });
  }
  zips.push({
    name: p.bookSlug ? `lang-${p.lang}` : `lang-${p.lang}`,
    filename: p.filename,
    size: statSize(p.filename),
  });

  const title = p.bookSlug
    ? `${eng.title} — ${p.bookSlug} — ${lang.displayName}`
    : `${eng.title} — ${lang.displayName}`;

  return {
    appId: p.appId,
    engine: p.engine,
    bookSlug: p.bookSlug || null,
    langCode: p.lang,
    title,
    language: lang.tagId, // kept human-readable for backwards-compat
    languageInEnglishName: lang.languageInEnglishName,
    languageDisplayName: lang.displayName,
    languageDisplayNameNative: lang.displayNameNative,
    appUrl,
    appIconUrl: hasIconByAppId ? `/assets/standalone-icons/${p.appId}.png` : null,
    user_type: eng.userType || 'child',
    orientation:
      eng.orientation === 'landscape' || eng.orientation === 'auto'
        ? eng.orientation
        : 'portrait',
    cacheable: true,
    zips,
  };
}

function writeGamesIndex(games) {
  const out = {
    version: new Date().toISOString().slice(0, 10).replace(/-/g, '.'),
    generatedAt: new Date().toISOString(),
    note: 'GENERATED by scripts/build-manifest.js. Do not hand-edit. Single source of truth for the games this container ships. Used by both the standalone (in-APK) extraction path and the non-standalone (download-from-server) path.',
    games,
  };
  fs.writeFileSync(GAMES_INDEX_PATH, JSON.stringify(out, null, 2) + '\n', 'utf-8');
  console.log(`[build-manifest] wrote ${path.relative(ROOT, GAMES_INDEX_PATH)} (${games.length} games)`);
}

// ─── Icon guard ──────────────────────────────────────────────────────────────
// Home-grid icons are bundled into the APK, so oversized or mislabeled files
// bloat the binary or break the Android build outright:
//   - Android AAPT2 rejects .png files whose actual bytes are WebP/JPEG
//     (they pass Metro in dev, then fail at mergeReleaseResources).
//   - 512x512 truecolor PNGs ballooned assets/standalone-icons/ to ~64 MB.
// Every icon must be a REAL PNG (magic bytes), at most MAX_ICON_DIM px wide,
// and at most MAX_ICON_BYTES. Fix an offender in place with:
//   magick assets/standalone-icons/<id>.png -resize 256x256 -strip -colors 255 \
//     png8:assets/standalone-icons/<id>.png.tmp && mv <same>.tmp <same>
const MAX_ICON_DIM = 256;
const MAX_ICON_BYTES = 120 * 1024;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function checkIcons() {
  if (!fs.existsSync(ICONS_DIR)) return;
  const problems = [];
  for (const f of fs.readdirSync(ICONS_DIR).filter((n) => n.endsWith('.png')).sort()) {
    const p = path.join(ICONS_DIR, f);
    const buf = fs.readFileSync(p);
    if (buf.length < 24 || !buf.subarray(0, 8).equals(PNG_MAGIC)) {
      problems.push(`${f}: not a real PNG (mislabeled WebP/JPEG breaks Android AAPT2)`);
      continue;
    }
    // PNG IHDR: width/height are big-endian uint32 at byte offsets 16/20.
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    if (width > MAX_ICON_DIM || height > MAX_ICON_DIM) {
      problems.push(`${f}: ${width}x${height} exceeds ${MAX_ICON_DIM}px max`);
    }
    if (buf.length > MAX_ICON_BYTES) {
      problems.push(`${f}: ${(buf.length / 1024).toFixed(0)} KB exceeds ${MAX_ICON_BYTES / 1024} KB max`);
    }
  }
  if (problems.length > 0) {
    console.error('[build-manifest] icon guard FAILED — fix these before shipping:');
    for (const m of problems) console.error(`  - ${m}`);
    console.error(
      '  Fix with: magick <file> -resize 256x256 -strip -colors 255 png8:<file>.tmp && mv <file>.tmp <file>',
    );
    process.exit(1);
  }
  console.log('[build-manifest] icon guard OK (all real PNGs, <=256px, <=120 KB)');
}

function main() {
  if (!fs.existsSync(GAMES_DIR)) {
    console.error(`[build-manifest] missing ${GAMES_DIR}`);
    process.exit(1);
  }

  const enginesDoc = readJson(ENGINES_PATH);
  const engines = enginesDoc.engines || enginesDoc; // tolerate both shapes
  const langDoc = readJson(LANGUAGES_PATH);
  const languages = langDoc.languages || langDoc;

  const zips = listZips();
  const { pairs } = discoverPairs(zips);
  if (pairs.length === 0) {
    console.warn('[build-manifest] no playable ZIP pairs found — manifest will be empty');
  }

  const existingIndex = fs.existsSync(GAMES_INDEX_PATH) ? readJson(GAMES_INDEX_PATH) : null;
  const pairsWithIds = assignAppIds(pairs, existingIndex);

  const games = pairsWithIds.map((p) => buildGame(p, engines, languages));
  // Stable sort by appId for diff-friendliness.
  games.sort((a, b) => a.appId - b.appId);

  checkIcons();
  writeGamesIndex(games);

  console.log('[build-manifest] done.');
  console.log(`  total games on disk: ${games.length}`);
  console.log('  ZIPs are NOT bundled into the APK — clients download them from the server on first launch.');
}

main();
