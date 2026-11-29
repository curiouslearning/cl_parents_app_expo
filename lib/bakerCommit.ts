/**
 * Rollback-safe finalization for the generated Android preload tree and its
 * Metro index. Downloads and validation happen before this function is called.
 */
import * as fs from 'fs';
import * as path from 'path';

export type BakeCommitFileOps = Pick<
  typeof fs,
  'existsSync' | 'mkdirSync' | 'renameSync' | 'rmSync' | 'writeFileSync'
>;

export interface BakeCommitOptions {
  stagedContentRoot: string;
  contentRoot: string;
  indexPath: string;
  indexContents: string;
  /** Injectable for deterministic tests and finalization fault simulation. */
  fileOps?: BakeCommitFileOps;
  /** Unique suffix for temporary paths. */
  transactionId?: string;
}

/**
 * Replace the content tree and index as one rollback-safe transaction.
 *
 * Both old outputs are retained until both new outputs have moved into place.
 * Any synchronous finalization failure restores the previous pair.
 */
export function commitStagedBake(options: BakeCommitOptions): void {
  const ops = options.fileOps ?? fs;
  const transactionId =
    options.transactionId ?? `${process.pid}-${Date.now().toString(36)}`;
  const stagedIndexPath = `${options.indexPath}.staging-${transactionId}`;
  const previousIndexPath = `${options.indexPath}.previous-${transactionId}`;
  const previousContentRoot = `${options.contentRoot}.previous-${transactionId}`;

  let previousIndexMoved = false;
  let previousContentMoved = false;
  let newContentMoved = false;
  let newIndexMoved = false;

  ops.mkdirSync(path.dirname(options.indexPath), { recursive: true });
  ops.writeFileSync(stagedIndexPath, options.indexContents, 'utf8');

  try {
    if (ops.existsSync(options.indexPath)) {
      ops.renameSync(options.indexPath, previousIndexPath);
      previousIndexMoved = true;
    }
    if (ops.existsSync(options.contentRoot)) {
      ops.renameSync(options.contentRoot, previousContentRoot);
      previousContentMoved = true;
    }

    ops.renameSync(options.stagedContentRoot, options.contentRoot);
    newContentMoved = true;
    ops.renameSync(stagedIndexPath, options.indexPath);
    newIndexMoved = true;
  } catch (error) {
    const rollbackErrors: string[] = [];
    const attempt = (label: string, action: () => void) => {
      try {
        action();
      } catch (rollbackError) {
        rollbackErrors.push(
          `${label}: ${rollbackError instanceof Error ? rollbackError.message : String(rollbackError)}`,
        );
      }
    };

    if (newIndexMoved && ops.existsSync(options.indexPath)) {
      attempt('remove new index', () => ops.rmSync(options.indexPath, { force: true }));
    }
    if (newContentMoved && ops.existsSync(options.contentRoot)) {
      attempt('remove new content', () =>
        ops.rmSync(options.contentRoot, { recursive: true, force: true }),
      );
    }
    if (previousContentMoved && ops.existsSync(previousContentRoot)) {
      attempt('restore previous content', () =>
        ops.renameSync(previousContentRoot, options.contentRoot),
      );
    }
    if (previousIndexMoved && ops.existsSync(previousIndexPath)) {
      attempt('restore previous index', () =>
        ops.renameSync(previousIndexPath, options.indexPath),
      );
    }
    if (ops.existsSync(stagedIndexPath)) {
      attempt('remove staged index', () => ops.rmSync(stagedIndexPath, { force: true }));
    }

    const originalMessage = error instanceof Error ? error.message : String(error);
    if (rollbackErrors.length > 0) {
      throw new Error(
        `Bake finalization failed (${originalMessage}); rollback also failed: ${rollbackErrors.join('; ')}`,
      );
    }
    throw error;
  }

  // The new pair is live. Backup cleanup is deliberately last.
  if (newIndexMoved && ops.existsSync(previousIndexPath)) {
    ops.rmSync(previousIndexPath, { force: true });
  }
  if (newContentMoved && ops.existsSync(previousContentRoot)) {
    ops.rmSync(previousContentRoot, { recursive: true, force: true });
  }
}