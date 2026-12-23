import AsyncStorage from '@react-native-async-storage/async-storage';

const PREFIX = '@ftm_progress_';

export interface FtmProgress {
  maxLevel: number;
  levelCount: number;
}

// Progress is per child (DEVSPEC §7A): `@ftm_progress_<childId>_<lang>`.
// Without a childId the legacy per-device key is used.
export function ftmProgressKey(crLang: string, childId?: string | null): string {
  return childId ? `${PREFIX}${childId}_${crLang}` : PREFIX + crLang;
}

/** Saves the progress and returns true when it holds a newly completed level. */
export async function saveFtmProgress(
  crLang: string,
  maxLevel: number,
  levelCount: number,
  childId?: string | null,
): Promise<boolean> {
  const before = ftmLevelsCompleted(await getFtmProgress(crLang, childId));
  await AsyncStorage.setItem(
    ftmProgressKey(crLang, childId),
    JSON.stringify({ maxLevel, levelCount }),
  );
  return ftmLevelsCompleted({ maxLevel, levelCount }) > before;
}

// FTM's gamePlayedInfo stores 0-indexed levelNumbers, so a stored maxLevel of
// 0 is ambiguous: it means "completed level 1" when there are plays, and "no
// progress" when there are none. This converts a raw progress record into the
// number of levels actually completed (1-based), which is what milestones,
// Firestore reporting, and the parent screen all want.
export function ftmLevelsCompleted(progress: { maxLevel?: number; levelCount?: number } | null | undefined): number {
  if (!progress) return 0;
  const count = typeof progress.levelCount === 'number' ? progress.levelCount : 0;
  const max = typeof progress.maxLevel === 'number' && Number.isFinite(progress.maxLevel) ? progress.maxLevel : 0;
  return count > 0 ? max + 1 : 0;
}

export async function getFtmProgress(
  crLang: string,
  childId?: string | null,
): Promise<FtmProgress | null> {
  const raw = await AsyncStorage.getItem(ftmProgressKey(crLang, childId));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as FtmProgress;
  } catch {
    return null;
  }
}

/**
 * Script that reads FTM's saved levels and posts them to the container, now
 * and again each time the game saves them. Watching the save matters because
 * nothing runs in the page when the child leaves with the phone's Home or Back
 * (DEVSPEC §10.3). Safe to inject more than once: the watch is set up once.
 * With a child id it reads that child's namespaced key (game spec §2i,
 * `cr:<childId>:<lang>gamePlayedInfo`). The legacy un-namespaced key is read
 * only for the legacy owner (the first child), so an engine build that
 * predates §2i never attributes a sibling's progress to another child.
 */
export function buildFtmProgressScript(
  crLang: string,
  child?: { childId: string; legacyOwner: boolean } | null,
): string {
  const lang = JSON.stringify(crLang);
  const nsKey = child ? JSON.stringify(`cr:${child.childId}:${crLang}gamePlayedInfo`) : 'null';
  const useLegacy = !child || child.legacyOwner;
  return `
    (function() {
      var nsKey = ${nsKey};
      var legacyKey = ${useLegacy ? `${lang} + 'gamePlayedInfo'` : 'null'};
      function report() {
        try {
          var raw = nsKey ? localStorage.getItem(nsKey) : null;
          if (raw === null && legacyKey) raw = localStorage.getItem(legacyKey);
          var levels = raw ? JSON.parse(raw) : [];
          var maxLevel = levels.length > 0
            ? Math.max.apply(null, levels.map(function(l){ return l.levelNumber || 0; }))
            : 0;
          window.ReactNativeWebView.postMessage(JSON.stringify({
            type: 'ftm_progress',
            lang: ${lang},
            maxLevel: maxLevel,
            levelCount: levels.length
          }));
        } catch(e) {}
      }
      try {
        if (!window.__crFtmProgressWatch) {
          var setItem = Storage.prototype.setItem;
          Storage.prototype.setItem = function(key) {
            var result = setItem.apply(this, arguments);
            if (key === nsKey || (legacyKey && key === legacyKey)) report();
            return result;
          };
          window.__crFtmProgressWatch = true;
        }
      } catch(e) {}
      report();
    })();
    true;
  `;
}
