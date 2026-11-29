/**
 * CRWP (Curious Reader Web Player) pack integrity helpers — Node-only.
 *
 * A 3-tier CRWP title is `<engine>-core.zip` + `<engine>-book-<slug>.zip`
 * (shared art under `books/<slug>/images/`) + `<engine>-book-<slug>-lang-<code>.zip`
 * (`books/<slug>/lang/<code>/text.json` + audio). The player builds every page
 * image URL as `./books/<slug>/images/` + `imageSource.replace("images/", "")`
 * with no extension fallback, so a text.json that names an image the book pack
 * does not ship renders a broken image in the CMS preview and on devices.
 *
 * These helpers find such references across `assets/standalone-games/`. They
 * are used by `lib/__tests__/crwpPackImageRefs.test.ts` (the Jest ratchet
 * against `assets/standalone-games/crwp-image-ref-baseline.json`) and by
 * `scripts/update-crwp-image-baseline.ts`. They read the filesystem and must
 * never be imported from app code.
 */

import * as fs from 'fs';
import * as path from 'path';
import { unzipSync } from 'fflate';

export const DEFAULT_GAMES_DIR = path.resolve(__dirname, '..', 'assets', 'standalone-games');
export const BASELINE_FILENAME = 'crwp-image-ref-baseline.json';

const BOOK_LANG_RE = /^(?<engine>[a-z0-9]+)-book-(?<book>.+)-lang-(?<lang>[a-z0-9-]+)\.zip$/;
const BOOK_RE = /^(?<engine>[a-z0-9]+)-book-(?<book>.+)\.zip$/;
const IMAGE_EXT_RE = /\.(webp|png|jpe?g|gif|svg)$/i;

export interface BookLangPack {
  engine: string;
  book: string;
  lang: string;
  filename: string;
}

export interface PackSet {
  /** "engine|book" → book pack filename */
  books: Map<string, string>;
  bookLangs: BookLangPack[];
}

export interface ImageRefBaseline {
  note?: string;
  /** lang pack filename → sorted list of `images/<file>` refs known to be missing */
  packs: Record<string, string[]>;
}

/** Classify the 3-tier ZIPs on disk (same filename grammar as scripts/build-manifest.js). */
export function discoverPacks(gamesDir: string = DEFAULT_GAMES_DIR): PackSet {
  const books = new Map<string, string>();
  const bookLangs: BookLangPack[] = [];
  for (const f of fs.readdirSync(gamesDir).filter((n) => n.endsWith('.zip')).sort()) {
    const bl = BOOK_LANG_RE.exec(f);
    if (bl?.groups) {
      bookLangs.push({ engine: bl.groups.engine, book: bl.groups.book, lang: bl.groups.lang, filename: f });
      continue;
    }
    const b = BOOK_RE.exec(f);
    if (b?.groups) books.set(`${b.groups.engine}|${b.groups.book}`, f);
  }
  return { books, bookLangs };
}

/** Entry names of a ZIP, without inflating any entry. */
export function listZipEntries(zipPath: string): string[] {
  const names: string[] = [];
  unzipSync(new Uint8Array(fs.readFileSync(zipPath)), {
    filter: (info) => {
      names.push(info.name.replace(/\\/g, '/'));
      return false;
    },
  });
  return names;
}

/** Inflate only the `text.json` entries of a language pack, keyed by entry name. */
export function readTextJsons(zipPath: string): Record<string, unknown> {
  const files = unzipSync(new Uint8Array(fs.readFileSync(zipPath)), {
    filter: (info) => /(^|\/)text\.json$/.test(info.name),
  });
  const out: Record<string, unknown> = {};
  for (const [name, data] of Object.entries(files)) {
    out[name.replace(/\\/g, '/')] = JSON.parse(Buffer.from(data).toString('utf-8'));
  }
  return out;
}

/**
 * Every string anywhere in `node` that is an `images/…` path with an image
 * extension. JSON-escaped slashes (`images\/file.jpg`, as some upstream
 * exports write them) are normalised to `/` first.
 */
export function collectImageRefs(node: unknown, acc: Set<string> = new Set()): Set<string> {
  if (typeof node === 'string') {
    const s = node.replace(/\\\//g, '/');
    if (s.startsWith('images/') && IMAGE_EXT_RE.test(s)) acc.add(s);
  } else if (Array.isArray(node)) {
    node.forEach((n) => collectImageRefs(n, acc));
  } else if (node && typeof node === 'object') {
    Object.values(node as Record<string, unknown>).forEach((n) => collectImageRefs(n, acc));
  }
  return acc;
}

/** `images/<file>` paths shipped by a book pack (from `books/<slug>/images/<file>`). */
export function bookImageSet(bookZipPath: string): Set<string> {
  const set = new Set<string>();
  for (const name of listZipEntries(bookZipPath)) {
    const m = /^books\/[^/]+\/(images\/.+)$/.exec(name);
    if (m && !m[1].endsWith('/')) set.add(m[1]);
  }
  return set;
}

export interface MissingImageRefs {
  pack: BookLangPack;
  /** Sorted `images/<file>` refs the book pack does not ship. */
  missing: string[];
  /** Set when the pack has no same-(engine, book) book pack on disk. */
  noBookPack?: true;
}

/**
 * For every 3-tier language pack on disk, the image refs its text.json makes
 * that the matching book pack does not ship. Packs with nothing missing are
 * omitted. Book pack listings are cached per (engine, book).
 */
export function findMissingImageRefs(gamesDir: string = DEFAULT_GAMES_DIR): MissingImageRefs[] {
  const { books, bookLangs } = discoverPacks(gamesDir);
  const bookImages = new Map<string, Set<string>>();
  const results: MissingImageRefs[] = [];

  for (const pack of bookLangs) {
    const key = `${pack.engine}|${pack.book}`;
    const bookZip = books.get(key);
    if (!bookZip) {
      results.push({ pack, missing: [], noBookPack: true });
      continue;
    }
    let available = bookImages.get(key);
    if (!available) {
      available = bookImageSet(path.join(gamesDir, bookZip));
      bookImages.set(key, available);
    }
    const missing = new Set<string>();
    for (const json of Object.values(readTextJsons(path.join(gamesDir, pack.filename)))) {
      for (const ref of collectImageRefs(json)) {
        if (!available.has(ref)) missing.add(ref);
      }
    }
    if (missing.size > 0) results.push({ pack, missing: [...missing].sort() });
  }
  return results;
}

export function baselinePath(gamesDir: string = DEFAULT_GAMES_DIR): string {
  return path.join(gamesDir, BASELINE_FILENAME);
}

export function readBaseline(gamesDir: string = DEFAULT_GAMES_DIR): ImageRefBaseline {
  const p = baselinePath(gamesDir);
  if (!fs.existsSync(p)) return { packs: {} };
  return JSON.parse(fs.readFileSync(p, 'utf-8')) as ImageRefBaseline;
}

/** Build the baseline document from the current inventory (sorted, stable). */
export function buildBaseline(gamesDir: string = DEFAULT_GAMES_DIR): ImageRefBaseline {
  const packs: Record<string, string[]> = {};
  for (const r of findMissingImageRefs(gamesDir)) {
    if (r.noBookPack) continue;
    packs[r.pack.filename] = r.missing;
  }
  return {
    note:
      'GENERATED by scripts/update-crwp-image-baseline.ts (npm run crwp:image-baseline). ' +
      'Known text.json image references that the matching crwp-book-<slug>.zip does not ship ' +
      '(DEVSPEC §6.1). Each entry is a broken image in that title until upstream content is ' +
      'fixed; lib/__tests__/crwpPackImageRefs.test.ts fails on any pack whose missing set ' +
      'differs from this file. Shrink it as content is repaired; never grow it to hide a regression.',
    packs,
  };
}
