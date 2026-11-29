// Orphan sweep (task: sweep orphaned game files that no manifest remembers).
//
// sweepOrphanedContent() deletes cr-offline/ content the referenced app list
// (fresh global manifest ∪ fresh active-language manifests) no longer
// mentions:
//   • legacy per-app dirs whose appId is unknown;
//   • whole engine dirs for engines no manifest lists;
//   • lang/<code>/ packs for languages no longer listed for that engine;
//   • complete markers whose trailing langCode is unreferenced for the engine.
//
// Safety invariants covered here:
//   • empty referenced list → refuses to sweep;
//   • shared-language markers survive as long as ANY referenced app (book or
//     non-book) still lists that (engine, langCode) — book-level pulls are the
//     reconciliation's job, never the sweep's;
//   • legacy `<langCode>`-only markers on book engines survive too;
//   • non-numeric entries under apps/ are left alone.

// In-memory FS mock with directory semantics. `entries` holds every path
// (dirs end WITHOUT trailing slash internally). deleteAsync removes the
// path and everything beneath it, like expo-file-system.
const entries = new Set<string>();
const norm = (p: string) => (p.endsWith('/') ? p.slice(0, -1) : p);
function addPath(p: string) {
  // register the path and all parent dirs
  const parts = norm(p).split('/').filter(Boolean);
  for (let i = 1; i <= parts.length; i++) {
    entries.add('/' + parts.slice(0, i).join('/'));
  }
}
jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: '/doc/',
  EncodingType: { UTF8: 'utf8' },
  getInfoAsync: async (path: string) => ({ exists: entries.has(norm(path)) }),
  readDirectoryAsync: async (path: string) => {
    const dir = norm(path);
    if (!entries.has(dir)) throw new Error('ENOENT ' + path);
    const kids = new Set<string>();
    for (const e of entries) {
      if (e.startsWith(dir + '/')) {
        kids.add(e.slice(dir.length + 1).split('/')[0]);
      }
    }
    return [...kids];
  },
  deleteAsync: async (path: string) => {
    const p = norm(path);
    for (const e of [...entries]) {
      if (e === p || e.startsWith(p + '/')) entries.delete(e);
    }
  },
  readAsStringAsync: async () => '',
  writeAsStringAsync: async (path: string) => addPath(path),
  makeDirectoryAsync: async () => {},
}));

jest.mock('../bundledContent', () => ({
  findBundledApp: () => null,
  buildBundledUri: () => null,
  isBundledCurrentForApp: () => false,
  pruneStaleBundledFallbackApps: (apps: unknown[]) => apps,
}));

import { sweepOrphanedContent, COMPLETE_MARKER } from '../offlineGames';

const APPS = '/doc/cr-offline/apps/';
const ENGINES = '/doc/cr-offline/engines/';
const has = (p: string) => entries.has(norm(p));

function refApp(
  appId: number,
  engine?: string,
  langCode?: string,
  bookSlug?: string,
  contentSource?: 'PUBLIC' | 'CMS',
  manifestId?: string,
) {
  return {
    appId,
    engine,
    langCode,
    bookSlug,
    contentSource,
    manifestId,
  };
}

beforeEach(() => {
  entries.clear();
});

function seedTypicalDisk() {
  // Legacy per-app dirs
  addPath(APPS + '7/index.html'); // referenced
  addPath(APPS + '99/index.html'); // orphan
  addPath(APPS + 'scratch/tmp.bin'); // non-numeric — must be left alone
  // Two-tier engine ftm with english (referenced) + zulu (orphan lang)
  addPath(ENGINES + 'ftm/index.html');
  addPath(ENGINES + 'ftm/lang/english/a.json');
  addPath(ENGINES + 'ftm/lang/zulu/a.json');
  addPath(ENGINES + 'ftm/' + COMPLETE_MARKER + '.english');
  addPath(ENGINES + 'ftm/' + COMPLETE_MARKER + '.zulu');
  // Entirely orphaned engine
  addPath(ENGINES + 'oldengine/index.html');
  addPath(ENGINES + 'oldengine/lang/english/a.json');
}

test('empty referenced list refuses to sweep', async () => {
  seedTypicalDisk();
  const deleted = await sweepOrphanedContent([]);
  expect(deleted).toBe(0);
  expect(has(APPS + '99')).toBe(true);
  expect(has(ENGINES + 'oldengine')).toBe(true);
});

test('deletes orphan per-app dirs, engine dirs, lang packs and markers; keeps referenced ones', async () => {
  seedTypicalDisk();
  const deleted = await sweepOrphanedContent([
    refApp(7),
    refApp(1, 'ftm', 'english'),
  ]);
  expect(deleted).toBeGreaterThan(0);
  // referenced content untouched
  expect(has(APPS + '7')).toBe(true);
  expect(has(ENGINES + 'ftm/index.html')).toBe(true);
  expect(has(ENGINES + 'ftm/lang/english')).toBe(true);
  expect(has(ENGINES + 'ftm/' + COMPLETE_MARKER + '.english')).toBe(true);
  // non-numeric apps/ entries untouched
  expect(has(APPS + 'scratch')).toBe(true);
  // orphans gone
  expect(has(APPS + '99')).toBe(false);
  expect(has(ENGINES + 'oldengine')).toBe(false);
  expect(has(ENGINES + 'ftm/lang/zulu')).toBe(false);
  expect(has(ENGINES + 'ftm/' + COMPLETE_MARKER + '.zulu')).toBe(false);
});

test('shared-language markers on a book engine survive while any book of that language is referenced', async () => {
  // Three-tier crwp engine: two books share lang/english; a legacy lang-only
  // marker also exists (pre-book-marker download).
  addPath(ENGINES + 'crwp/index.html');
  addPath(ENGINES + 'crwp/lang/english/a.json');
  addPath(ENGINES + 'crwp/' + COMPLETE_MARKER + '.book-a.english');
  addPath(ENGINES + 'crwp/' + COMPLETE_MARKER + '.book-b.english');
  addPath(ENGINES + 'crwp/' + COMPLETE_MARKER + '.english'); // legacy / non-book
  addPath(ENGINES + 'crwp/lang/zulu/a.json');
  addPath(ENGINES + 'crwp/' + COMPLETE_MARKER + '.book-a.zulu');

  // Only book-a english remains referenced; zulu fully pulled.
  await sweepOrphanedContent([refApp(1, 'crwp', 'english', 'book-a')]);

  // english shared lang dir + ALL english markers kept (book-b's marker is the
  // reconciliation's job to remove — the sweep must not touch the shared lang).
  expect(has(ENGINES + 'crwp/lang/english')).toBe(true);
  expect(has(ENGINES + 'crwp/' + COMPLETE_MARKER + '.book-a.english')).toBe(true);
  expect(has(ENGINES + 'crwp/' + COMPLETE_MARKER + '.book-b.english')).toBe(true);
  expect(has(ENGINES + 'crwp/' + COMPLETE_MARKER + '.english')).toBe(true);
  // zulu is unreferenced for crwp → pack + marker gone
  expect(has(ENGINES + 'crwp/lang/zulu')).toBe(false);
  expect(has(ENGINES + 'crwp/' + COMPLETE_MARKER + '.book-a.zulu')).toBe(false);
});

test('mixed book and non-book entries for the same engine/language keep everything', async () => {
  addPath(ENGINES + 'crwp/index.html');
  addPath(ENGINES + 'crwp/lang/english/a.json');
  addPath(ENGINES + 'crwp/' + COMPLETE_MARKER + '.book-a.english');
  addPath(ENGINES + 'crwp/' + COMPLETE_MARKER + '.english');

  const deleted = await sweepOrphanedContent([
    refApp(1, 'crwp', 'english', 'book-a'),
    refApp(2, 'crwp', 'english'), // non-book app, same engine+lang
  ]);
  expect(deleted).toBe(0);
  expect(has(ENGINES + 'crwp/lang/english')).toBe(true);
  expect(has(ENGINES + 'crwp/' + COMPLETE_MARKER + '.book-a.english')).toBe(true);
  expect(has(ENGINES + 'crwp/' + COMPLETE_MARKER + '.english')).toBe(true);
});

test('referenced engine with no cr-offline dirs is a no-op', async () => {
  const deleted = await sweepOrphanedContent([refApp(1, 'ftm', 'english')]);
  expect(deleted).toBe(0);
});

test('same-appId PUBLIC and CMS namespaces survive independently while scoped orphans are reclaimed', async () => {
  const publicEngine =
    ENGINES + '_scoped/PUBLIC/public-english/ftm/';
  const cmsEngine = ENGINES + '_scoped/CMS/cms-pilot/ftm/';
  const orphanEngine = ENGINES + '_scoped/CMS/retired-pilot/ftm/';
  addPath(publicEngine + 'index.html');
  addPath(publicEngine + 'icon.png');
  addPath(publicEngine + 'lang/english/public.json');
  addPath(publicEngine + COMPLETE_MARKER + '.english');
  addPath(cmsEngine + 'index.html');
  addPath(cmsEngine + 'icon.png');
  addPath(cmsEngine + 'lang/english/cms.json');
  addPath(cmsEngine + COMPLETE_MARKER + '.english');
  addPath(orphanEngine + 'index.html');
  addPath(orphanEngine + 'icon.png');
  addPath(orphanEngine + 'lang/english/orphan.json');

  const publicAppDir =
    APPS + '_scoped/PUBLIC/public-standalone/7/index.html';
  const cmsAppDir = APPS + '_scoped/CMS/cms-standalone/7/index.html';
  const orphanAppDir = APPS + '_scoped/CMS/retired-standalone/7/index.html';
  addPath(publicAppDir);
  addPath(cmsAppDir);
  addPath(orphanAppDir);

  await sweepOrphanedContent([
    refApp(7, 'ftm', 'english', undefined, 'PUBLIC', 'public-english'),
    refApp(7, 'ftm', 'english', undefined, 'CMS', 'cms-pilot'),
    refApp(7, undefined, undefined, undefined, 'PUBLIC', 'public-standalone'),
    refApp(7, undefined, undefined, undefined, 'CMS', 'cms-standalone'),
  ]);

  expect(has(publicEngine + 'index.html')).toBe(true);
  expect(has(publicEngine + 'icon.png')).toBe(true);
  expect(has(cmsEngine + 'index.html')).toBe(true);
  expect(has(cmsEngine + 'icon.png')).toBe(true);
  expect(has(orphanEngine)).toBe(false);
  expect(has(publicAppDir)).toBe(true);
  expect(has(cmsAppDir)).toBe(true);
  expect(has(orphanAppDir)).toBe(false);
});

test('same manifest and app ids retain source-scoped icon files while orphan icons are swept', async () => {
  const sharedId = 'ce2b29a5-4317-45ea-9904-2f5fc1622e18';
  const publicRoot = `${APPS}_scoped/PUBLIC/${sharedId}/187/`;
  const cmsRoot = `${APPS}_scoped/CMS/${sharedId}/187/`;
  const retiredRoot = `${APPS}_scoped/CMS/retired/187/`;
  addPath(publicRoot + 'index.html');
  addPath(publicRoot + 'icon.png');
  addPath(cmsRoot + 'index.html');
  addPath(cmsRoot + 'icon.png');
  addPath(retiredRoot + 'index.html');
  addPath(retiredRoot + 'icon.png');

  await sweepOrphanedContent([
    refApp(187, undefined, undefined, undefined, 'PUBLIC', sharedId),
    refApp(187, undefined, undefined, undefined, 'CMS', sharedId),
  ]);

  expect(has(publicRoot + 'icon.png')).toBe(true);
  expect(has(cmsRoot + 'icon.png')).toBe(true);
  expect(has(retiredRoot)).toBe(false);
  expect(has(retiredRoot + 'icon.png')).toBe(false);
});
