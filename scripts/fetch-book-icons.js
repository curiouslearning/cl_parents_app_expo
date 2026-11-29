#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-var-requires */
/**
 * scripts/fetch-book-icons.js
 *
 * For every book-engine entry in games-index.json (engine === 'crwp' etc.),
 * make sure assets/standalone-icons/<appId>.png exists. If it doesn't, look
 * up an icon for the book in the upstream Curious Learning WordPress manifest
 * (the same source the original CRcontainer Android app uses) and download
 * it.
 *
 *   node scripts/fetch-book-icons.js
 *
 * Idempotent: existing icons are left alone. Books with no matching upstream
 * icon are logged so the operator can hand-drop a replacement.
 *
 * Lookup heuristic: convert the book slug `the-lost-doll` to CamelCase
 * `TheLostDoll`, then find the first entry in the WP manifest whose `appUrl`
 * contains `book=<CamelCase>` (case-sensitive; matches the prefix so the
 * Ukrainian/Hindi/Lugandan variants all qualify). The CamelCase match keeps
 * us from accidentally pulling icons for unrelated books that happen to share
 * a substring.
 */

const fs = require('fs');
const path = require('path');
const https = require('https');

const ROOT = path.resolve(__dirname, '..');
const GAMES_INDEX_PATH = path.join(ROOT, 'assets', 'standalone-games', 'games-index.json');
const ICONS_DIR = path.join(ROOT, 'assets', 'standalone-icons');
const WP_MANIFEST_URL =
  'https://devcuriousreader.wpcomstaging.com/container_app_manifest/prod/web_app_manifest.json';

function get(url) {
  return new Promise((resolve, reject) => {
    https
      .get(url, (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          resolve(get(res.headers.location));
          return;
        }
        if (res.statusCode !== 200) {
          reject(new Error(`HTTP ${res.statusCode} for ${url}`));
          return;
        }
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve(Buffer.concat(chunks)));
        res.on('error', reject);
      })
      .on('error', reject);
  });
}

function toCamelCase(slug) {
  return slug
    .split('-')
    .filter(Boolean)
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
    .join('');
}

async function main() {
  if (!fs.existsSync(GAMES_INDEX_PATH)) {
    console.error(`[fetch-book-icons] missing ${GAMES_INDEX_PATH}. Run build-manifest.js first.`);
    process.exit(1);
  }
  fs.mkdirSync(ICONS_DIR, { recursive: true });

  const index = JSON.parse(fs.readFileSync(GAMES_INDEX_PATH, 'utf-8'));
  const bookGames = (index.games || []).filter((g) => g.bookSlug);
  if (bookGames.length === 0) {
    console.log('[fetch-book-icons] no book-engine games — nothing to do.');
    return;
  }

  // Build dedup map: for each (bookSlug) we only need ONE icon — copies for
  // each (book, lang) appId will share the same image, but we still write per
  // appId because the on-device icons registry is appId-keyed.
  const missing = bookGames.filter(
    (g) => !fs.existsSync(path.join(ICONS_DIR, `${g.appId}.png`)),
  );
  if (missing.length === 0) {
    console.log(`[fetch-book-icons] every book game already has an icon (${bookGames.length} total).`);
    return;
  }

  console.log(`[fetch-book-icons] fetching WP manifest from ${WP_MANIFEST_URL}`);
  const wpBuf = await get(WP_MANIFEST_URL);
  const wp = JSON.parse(wpBuf.toString('utf-8'));
  const wpApps = wp.web_apps || [];

  // Group missing by bookSlug so we only download each unique image once.
  const bySlug = new Map();
  for (const g of missing) {
    if (!bySlug.has(g.bookSlug)) bySlug.set(g.bookSlug, []);
    bySlug.get(g.bookSlug).push(g);
  }

  for (const [slug, gs] of bySlug.entries()) {
    const camel = toCamelCase(slug);
    const needle = `book=${camel}`;
    const match = wpApps.find((a) => typeof a.appUrl === 'string' && a.appUrl.includes(needle));
    if (!match || !match.appIconUrl) {
      console.warn(
        `[fetch-book-icons] no upstream icon for slug "${slug}" (looked for "${needle}"). ` +
          `Hand-drop one at assets/standalone-icons/${gs[0].appId}.png and re-run build-manifest.js.`,
      );
      continue;
    }
    console.log(`[fetch-book-icons] ${slug} → ${match.appIconUrl}`);
    let buf;
    try {
      buf = await get(match.appIconUrl);
    } catch (e) {
      console.warn(`[fetch-book-icons] download failed for ${slug}: ${String(e)}`);
      continue;
    }
    for (const g of gs) {
      const dest = path.join(ICONS_DIR, `${g.appId}.png`);
      fs.writeFileSync(dest, buf);
      console.log(`  wrote ${path.relative(ROOT, dest)} (${buf.length} bytes)`);
    }
  }

  console.log('[fetch-book-icons] done. Re-run `node scripts/build-manifest.js` so appIconUrl gets populated.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
