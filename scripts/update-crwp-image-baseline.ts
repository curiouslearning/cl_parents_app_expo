#!/usr/bin/env -S node --import tsx
/**
 * scripts/update-crwp-image-baseline.ts
 *
 * Regenerates assets/standalone-games/crwp-image-ref-baseline.json: for every
 * 3-tier CRWP language pack, the `images/…` references in its text.json that
 * the matching crwp-book-<slug>.zip does not ship (DEVSPEC §6.1 invariant).
 *
 *   npm run crwp:image-baseline            # rewrite the baseline
 *   npm run crwp:image-baseline -- --check # exit 1 if the baseline is stale
 *
 * The Jest ratchet (lib/__tests__/crwpPackImageRefs.test.ts) fails when a
 * pack's missing set differs from this file in either direction. Run this
 * only to record intended content repair (the file should shrink); a new
 * missing reference is a broken image and must be fixed in the pack, not
 * added here.
 */

import * as fs from 'fs';
import * as path from 'path';
import { baselinePath, buildBaseline, findMissingImageRefs, readBaseline } from '../lib/crwpPackIntegrity';

const check = process.argv.includes('--check');
const next = buildBaseline();
const serialized = JSON.stringify(next, null, 2) + '\n';
const target = baselinePath();
const rel = path.relative(process.cwd(), target);

const noBook = findMissingImageRefs().filter((r) => r.noBookPack);
for (const r of noBook) {
  console.error(`[crwp-image-baseline] WARNING ${r.pack.filename} has no crwp-book-${r.pack.book}.zip on disk`);
}

const packCount = Object.keys(next.packs).length;
const refCount = Object.values(next.packs).reduce((n, refs) => n + refs.length, 0);

if (check) {
  const current = fs.existsSync(target) ? fs.readFileSync(target, 'utf-8') : '';
  if (current !== serialized) {
    const prev = readBaseline();
    const prevPacks = new Set(Object.keys(prev.packs));
    const nextPacks = new Set(Object.keys(next.packs));
    const added = [...nextPacks].filter((p) => !prevPacks.has(p));
    const removed = [...prevPacks].filter((p) => !nextPacks.has(p));
    console.error(`[crwp-image-baseline] ${rel} is stale.`);
    if (added.length) console.error(`  packs newly missing images (regression): ${added.join(', ')}`);
    if (removed.length) console.error(`  packs now clean (shrink baseline): ${removed.join(', ')}`);
    process.exit(1);
  }
  console.log(`[crwp-image-baseline] ${rel} is current (${packCount} packs, ${refCount} missing refs).`);
} else {
  fs.writeFileSync(target, serialized, 'utf-8');
  console.log(`[crwp-image-baseline] wrote ${rel} (${packCount} packs, ${refCount} missing refs).`);
}
