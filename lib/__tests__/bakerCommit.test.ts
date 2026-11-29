import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  type BakeCommitFileOps,
  commitStagedBake,
} from '../bakerCommit';

function makeFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cr-bake-commit-'));
  const stagedContentRoot = path.join(root, 'staged-content');
  const contentRoot = path.join(root, 'bundled-content');
  const indexPath = path.join(root, 'assets', 'index.json');

  fs.mkdirSync(path.join(stagedContentRoot, 'engines', 'ftm'), { recursive: true });
  fs.writeFileSync(
    path.join(stagedContentRoot, 'engines', 'ftm', 'index.html'),
    'new-content',
  );
  fs.mkdirSync(path.join(contentRoot, 'engines', 'ftm'), { recursive: true });
  fs.writeFileSync(
    path.join(contentRoot, 'engines', 'ftm', 'index.html'),
    'old-content',
  );
  fs.mkdirSync(path.dirname(indexPath), { recursive: true });
  fs.writeFileSync(indexPath, 'old-index');

  return { root, stagedContentRoot, contentRoot, indexPath };
}

describe('commitStagedBake', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('publishes the staged content tree and index together', () => {
    const fixture = makeFixture();
    try {
      commitStagedBake({
        ...fixture,
        indexContents: 'new-index',
        transactionId: 'success',
      });

      expect(
        fs.readFileSync(
          path.join(fixture.contentRoot, 'engines', 'ftm', 'index.html'),
          'utf8',
        ),
      ).toBe('new-content');
      expect(fs.readFileSync(fixture.indexPath, 'utf8')).toBe('new-index');
      expect(
        fs.readdirSync(fixture.root).some((name) => name.includes('previous-success')),
      ).toBe(false);
    } finally {
      fs.rmSync(fixture.root, { recursive: true, force: true });
    }
  });

  it('restores the previous content/index pair when the final index move fails', () => {
    const fixture = makeFixture();
    const realOps: BakeCommitFileOps = {
      existsSync: fs.existsSync,
      mkdirSync: fs.mkdirSync,
      renameSync: fs.renameSync,
      rmSync: fs.rmSync,
      writeFileSync: fs.writeFileSync,
    };
    const failingOps: BakeCommitFileOps = {
      ...realOps,
      renameSync(source, destination) {
        if (
          String(source).includes('.staging-failure') &&
          destination === fixture.indexPath
        ) {
          throw new Error('simulated final index move failure');
        }
        realOps.renameSync(source, destination);
      },
    };

    try {
      expect(() =>
        commitStagedBake({
          ...fixture,
          indexContents: 'new-index',
          fileOps: failingOps,
          transactionId: 'failure',
        }),
      ).toThrow(/simulated final index move failure/);

      expect(
        fs.readFileSync(
          path.join(fixture.contentRoot, 'engines', 'ftm', 'index.html'),
          'utf8',
        ),
      ).toBe('old-content');
      expect(fs.readFileSync(fixture.indexPath, 'utf8')).toBe('old-index');
      expect(
        fs.readdirSync(fixture.root).some((name) => name.includes('previous-failure')),
      ).toBe(false);
    } finally {
      fs.rmSync(fixture.root, { recursive: true, force: true });
    }
  });
});