/* eslint-disable import/first */
const files = new Map<string, string>();

function removeTree(path: string) {
  for (const key of [...files.keys()]) {
    if (key === path || key.startsWith(path)) files.delete(key);
  }
}

jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: '/doc/',
  getInfoAsync: async (path: string) => ({
    exists: files.has(path) || [...files.keys()].some((key) => key.startsWith(path)),
  }),
  makeDirectoryAsync: async () => {},
  deleteAsync: async (path: string) => removeTree(path),
  copyAsync: async ({ from, to }: { from: string; to: string }) => {
    const copied = [...files.entries()].filter(
      ([path]) => path === from || path.startsWith(from),
    );
    for (const [path, value] of copied) {
      files.set(to + path.slice(from.length), value);
    }
  },
}));

import {
  createContentReplacementBackup,
  discardContentReplacementBackup,
  restoreContentReplacementBackup,
} from '../contentReplacementBackup';

const liveRoot = '/doc/cr-offline/engines/reader/';

beforeEach(() => {
  files.clear();
  files.set(`${liveRoot}index.html`, 'old-core');
  files.set(`${liveRoot}icon.png`, 'old-icon');
  files.set(`${liveRoot}lang/english/book.json`, 'old-language');
});

test('failed replacement restores the complete previous install root', async () => {
  const backup = await createContentReplacementBackup([liveRoot], 'failed');
  removeTree(liveRoot);
  files.set(`${liveRoot}index.html`, 'partial-new-core');

  await restoreContentReplacementBackup(backup);

  expect(files.get(`${liveRoot}index.html`)).toBe('old-core');
  expect(files.get(`${liveRoot}icon.png`)).toBe('old-icon');
  expect(files.get(`${liveRoot}lang/english/book.json`)).toBe('old-language');
  expect(
    [...files.keys()].some((path) =>
      path.startsWith('/doc/cr-offline/replacement-backup/failed/'),
    ),
  ).toBe(false);
});

test('same-id PUBLIC and CMS roots and their icons restore independently', async () => {
  const publicRoot = '/doc/cr-offline/engines/_scoped/PUBLIC/shared-id/reader/';
  const cmsRoot = '/doc/cr-offline/engines/_scoped/CMS/shared-id/reader/';
  files.set(`${publicRoot}index.html`, 'public-core');
  files.set(`${publicRoot}icon.png`, 'public-blue-icon');
  files.set(`${cmsRoot}index.html`, 'cms-core');
  files.set(`${cmsRoot}icon.png`, 'cms-burgundy-icon');

  const backup = await createContentReplacementBackup([cmsRoot], 'cms-shared-id');
  removeTree(cmsRoot);
  files.set(`${cmsRoot}index.html`, 'partial-cms-replacement');
  files.set(`${cmsRoot}icon.png`, 'partial-cms-icon');

  await restoreContentReplacementBackup(backup);

  expect(files.get(`${cmsRoot}index.html`)).toBe('cms-core');
  expect(files.get(`${cmsRoot}icon.png`)).toBe('cms-burgundy-icon');
  expect(files.get(`${publicRoot}index.html`)).toBe('public-core');
  expect(files.get(`${publicRoot}icon.png`)).toBe('public-blue-icon');
});

test('rollback removes a newly-created root that did not exist before replacement', async () => {
  const newRoot = '/doc/cr-offline/apps/_scoped/CMS/shared-id/187/';
  const backup = await createContentReplacementBackup([newRoot], 'new-root');
  files.set(`${newRoot}index.html`, 'partial-app');
  files.set(`${newRoot}icon.png`, 'partial-icon');

  await restoreContentReplacementBackup(backup);

  expect([...files.keys()].some((path) => path.startsWith(newRoot))).toBe(false);
});

test('successful replacement keeps new bytes and only discards the backup', async () => {
  const backup = await createContentReplacementBackup([liveRoot], 'success');
  files.set(`${liveRoot}index.html`, 'verified-new-core');

  await discardContentReplacementBackup(backup);

  expect(files.get(`${liveRoot}index.html`)).toBe('verified-new-core');
  expect(
    [...files.keys()].some((path) =>
      path.startsWith('/doc/cr-offline/replacement-backup/success/'),
    ),
  ).toBe(false);
});