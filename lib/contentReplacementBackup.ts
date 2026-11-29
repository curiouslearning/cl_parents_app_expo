import * as FileSystem from 'expo-file-system/legacy';

const BACKUP_ROOT =
  (FileSystem.documentDirectory ?? '') + 'cr-offline/replacement-backup/';

export type ContentReplacementBackupEntry = {
  livePath: string;
  backupPath: string;
  existed: boolean;
};

export type ContentReplacementBackup = {
  rootPath: string;
  entries: ContentReplacementBackupEntry[];
};

function uniqueRoots(roots: string[]): string[] {
  return [...new Set(roots.filter(Boolean))].sort();
}

/**
 * Copy every live install root before staged packs are allowed to mutate it.
 * Copying (rather than moving) keeps the current selection playable until the
 * replacement is verified and durably committed.
 */
export async function createContentReplacementBackup(
  roots: string[],
  transactionId: string,
): Promise<ContentReplacementBackup | null> {
  const liveRoots = uniqueRoots(roots);
  if (liveRoots.length === 0 || !FileSystem.documentDirectory) return null;
  const rootPath = `${BACKUP_ROOT}${transactionId}/`;
  const entries: ContentReplacementBackupEntry[] = [];
  await FileSystem.deleteAsync(rootPath, { idempotent: true }).catch(() => {});
  await FileSystem.makeDirectoryAsync(rootPath, { intermediates: true });
  try {
    for (let index = 0; index < liveRoots.length; index++) {
      const livePath = liveRoots[index];
      const info = await FileSystem.getInfoAsync(livePath);
      const backupPath = `${rootPath}${index}/`;
      const entry = { livePath, backupPath, existed: info.exists };
      entries.push(entry);
      if (info.exists) {
        await FileSystem.copyAsync({ from: livePath, to: backupPath });
      }
    }
    return { rootPath, entries };
  } catch (error) {
    await FileSystem.deleteAsync(rootPath, { idempotent: true }).catch(() => {});
    throw error;
  }
}

/** Restore the pre-replacement bytes after any acquisition/verification error. */
export async function restoreContentReplacementBackup(
  backup: ContentReplacementBackup | null,
): Promise<void> {
  if (!backup) return;
  for (const entry of backup.entries) {
    await FileSystem.deleteAsync(entry.livePath, { idempotent: true }).catch(() => {});
    if (entry.existed) {
      await FileSystem.copyAsync({
        from: entry.backupPath,
        to: entry.livePath,
      });
    }
  }
  await discardContentReplacementBackup(backup);
}

/** Reclaim backup bytes after the replacement snapshot is durable. */
export async function discardContentReplacementBackup(
  backup: ContentReplacementBackup | null,
): Promise<void> {
  if (!backup) return;
  await FileSystem.deleteAsync(backup.rootPath, { idempotent: true }).catch(() => {});
}