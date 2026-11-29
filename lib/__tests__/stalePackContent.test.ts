// Stale downloaded-content detection (task: keep offline language content
// from going stale when a manifest changes on the server).
//
// The complete marker written after a pack download now carries the app's
// pack signature (`packs:<id>+<id>`). isGameCachedCurrent compares that
// signature against the (possibly refreshed) manifest entry:
//
//   1. Marker matches the manifest packIds        → cached (no re-download).
//   2. Manifest replaces a pack (same appId)      → STALE → re-download runs.
//   3. Legacy timestamp marker (pre-signature)    → treated as current
//      (offline / Server-Free devices are never told content is missing).
//   4. No marker at all                           → not cached.
//   5. After the re-download writes a new signed marker, the new content
//      identity is preferred (cached again under the new packIds).

// In-memory expo-file-system mock (string files only — enough for markers).
const files = new Map<string, string>();
const deletedPaths: string[] = [];
let nextReadGate: Promise<void> | null = null;
let nextReadStarted: (() => void) | null = null;
jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: '/doc/',
  EncodingType: { UTF8: 'utf8' },
  getInfoAsync: async (path: string) => {
    const content = files.get(path);
    return {
      exists: content !== undefined,
      size: content?.length,
      md5:
        content === undefined
          ? undefined
          : jest
              .requireActual<typeof import('node:crypto')>('node:crypto')
              .createHash('md5')
              .update(content)
              .digest('hex'),
    };
  },
  readAsStringAsync: async (path: string) => {
    if (!files.has(path)) throw new Error('ENOENT ' + path);
    const content = files.get(path)!;
    const gate = nextReadGate;
    const started = nextReadStarted;
    nextReadGate = null;
    nextReadStarted = null;
    started?.();
    if (gate) await gate;
    return content;
  },
  writeAsStringAsync: async (path: string, content: string) => {
    files.set(path, content);
  },
  deleteAsync: async (path: string) => {
    deletedPaths.push(path);
    files.delete(path);
    for (const key of [...files.keys()]) {
      if (key.startsWith(path.endsWith('/') ? path : `${path}/`)) files.delete(key);
    }
  },
  makeDirectoryAsync: async () => {},
  readDirectoryAsync: async (dir: string) => {
    const prefix = dir.endsWith('/') ? dir : `${dir}/`;
    return Array.from(
      new Set(
        [...files.keys()]
          .filter((path) => path.startsWith(prefix))
          .map((path) => path.slice(prefix.length).split('/')[0])
          .filter(Boolean),
      ),
    );
  },
}));

jest.mock('../bundledContent', () => ({
  findBundledApp: () => null,
  buildBundledUri: () => null,
  bundledIconUri: () => null,
  isBundledCurrentForApp: () => false,
  pruneStaleBundledFallbackApps: (apps: unknown[]) => apps,
}));

import {
  isGameCached,
  isGameCachedCurrent,
  buildLocalUri,
  scanCurrentLocalApps,
  writeCompleteMarker,
  packSignatureFor,
  registerAppLayouts,
  unregisterAppLayouts,
  deleteCachedApp,
  getLayout,
  appLayoutFor,
  getAppDir,
  getEngineDir,
  COMPLETE_MARKER,
  buildInstalledIconUri,
} from '../offlineGames';
import type { WebApp } from '../types';

function app(appId: number, packIds: string[]): Pick<WebApp, 'appId' | 'zips'> {
  return {
    appId,
    zips: packIds.map((packId, i) => ({
      name: i === 0 ? 'core' : `pack${i}`,
      url: `/pack/${packId}`,
      size: 1,
      packId,
    })),
  };
}

beforeEach(() => {
  files.clear();
  deletedPaths.length = 0;
  nextReadGate = null;
  nextReadStarted = null;
  registerAppLayouts({
    7: { engine: 'ftm', langCode: 'english' },
  });
});

describe('manifest replacement cleanup', () => {
  it('releases the obsolete marker without deleting files shared by a retained tile', async () => {
    registerAppLayouts({
      7: { engine: 'reader', bookSlug: 'one', langCode: 'english' },
      8: { engine: 'reader', bookSlug: 'two', langCode: 'english' },
    });
    await writeCompleteMarker(7, 'core+lang-one');
    await writeCompleteMarker(8, 'core+lang-two');
    files.set('/doc/cr-offline/engines/reader/lang/english/index.html', 'shared');

    await deleteCachedApp(7, { preserveSharedLanguageFiles: true });
    unregisterAppLayouts([7]);

    expect(await isGameCached(7)).toBe(false);
    expect(await isGameCached(8)).toBe(true);
    expect(files.has('/doc/cr-offline/engines/reader/lang/english/index.html')).toBe(true);
    expect(
      deletedPaths.includes('/doc/cr-offline/engines/reader/lang/english'),
    ).toBe(false);
    expect(getLayout(7)).toBeUndefined();
    expect(getLayout(8)).toMatchObject({ engine: 'reader', langCode: 'english' });
  });

  it('removes shared language files after the final owning tile is released', async () => {
    registerAppLayouts({
      8: { engine: 'reader', bookSlug: 'two', langCode: 'english' },
    });
    await writeCompleteMarker(8, 'core+lang-two');
    files.set('/doc/cr-offline/engines/reader/lang/english/index.html', 'shared');

    await deleteCachedApp(8);
    unregisterAppLayouts([8]);

    expect(files.has('/doc/cr-offline/engines/reader/lang/english/index.html')).toBe(false);
    expect(
      deletedPaths.includes('/doc/cr-offline/engines/reader/lang/english'),
    ).toBe(true);
  });
});

describe('packSignatureFor', () => {
  it('is order-independent and skips packless zips', () => {
    expect(packSignatureFor(app(7, ['b', 'a']))).toBe('a+b');
    expect(packSignatureFor({ zips: [{ name: 'x', url: '', size: 0 }] } as any)).toBe('');
  });

  it('includes immutable icon identity in manifest content identity', () => {
    const withIcon = {
      ...app(7, ['core']),
      appIconUrl: '/static/icons/game.png',
      iconArtifact: {
        identity: 'icon-v1',
        url: '/static/icons/game.png',
        size: 4,
        md5: 'baec6461b0d69dde1b861aefbe375d8a',
      },
    };
    expect(packSignatureFor(withIcon)).toBe(
      'core|icon:icon-v1:4:baec6461b0d69dde1b861aefbe375d8a:',
    );
    expect(
      packSignatureFor({
        ...withIcon,
        iconArtifact: { ...withIcon.iconArtifact, identity: 'icon-v2' },
      }),
    ).not.toBe(packSignatureFor(withIcon));
  });
});

describe('isGameCachedCurrent (downloaded-content staleness)', () => {
  it('requires the scoped installed icon to retain its manifest size', async () => {
    const scoped = {
      ...app(7, ['core-1']),
      engine: 'ftm',
      langCode: 'english',
      manifestId: 'manifest-a',
      contentSource: 'PUBLIC' as const,
      appIconUrl: '/static/icons/game.png',
      iconArtifact: {
        identity: 'icon-v1',
        url: '/static/icons/game.png',
        size: 4,
        md5: 'baec6461b0d69dde1b861aefbe375d8a',
      },
    };
    registerAppLayouts([
      {
        appId: 7,
        layout: {
          engine: 'ftm',
          langCode: 'english',
          manifestId: scoped.manifestId,
          contentSource: scoped.contentSource,
          packSignature: packSignatureFor(scoped),
        },
      },
    ]);
    await writeCompleteMarker(
      7,
      packSignatureFor(scoped),
      { manifestId: scoped.manifestId, source: scoped.contentSource },
      appLayoutFor(scoped),
    );
    const iconPath =
      '/doc/cr-offline/apps/_scoped/PUBLIC/manifest-a/7/icon.png';
    files.set(iconPath, 'icon');
    expect(await isGameCachedCurrent(scoped)).toBe(true);

    files.set(iconPath, 'corrupt');
    expect(await isGameCachedCurrent(scoped)).toBe(false);
  });

  it('keeps a legacy URL-only install usable offline without inventing a local icon', async () => {
    const legacy = {
      ...app(7, ['core-1']),
      engine: 'ftm',
      langCode: 'english',
      manifestId: 'manifest-a',
      contentSource: 'PUBLIC' as const,
      appIconUrl: '/static/icons/legacy.png',
    };
    registerAppLayouts([
      {
        appId: 7,
        layout: {
          engine: 'ftm',
          langCode: 'english',
          manifestId: legacy.manifestId,
          contentSource: legacy.contentSource,
          packSignature: packSignatureFor(legacy),
        },
      },
    ]);
    await writeCompleteMarker(
      7,
      packSignatureFor(legacy),
      { manifestId: legacy.manifestId, source: legacy.contentSource },
      appLayoutFor(legacy),
    );

    expect(packSignatureFor(legacy)).toBe('core-1');
    expect(await isGameCachedCurrent(legacy)).toBe(true);
    expect(buildInstalledIconUri(legacy as WebApp)).toBeNull();
  });

  it('no marker → not cached', async () => {
    expect(await isGameCachedCurrent(app(7, ['core-1', 'lang-en-1']))).toBe(false);
  });

  it('signed marker matching the manifest → cached, no re-download needed', async () => {
    const a = app(7, ['core-1', 'lang-en-1']);
    await writeCompleteMarker(7, packSignatureFor(a));
    expect(await isGameCached(7)).toBe(true);
    expect(await isGameCachedCurrent(a)).toBe(true);
  });

  it('manifest pack update with the SAME appId → stale → download re-triggers', async () => {
    // Preload the app under the original manifest identity.
    const original = app(7, ['core-1', 'lang-en-1']);
    registerAppLayouts({
      7: {
        engine: 'ftm',
        langCode: 'english',
        packSignature: packSignatureFor(original),
      },
    });
    await writeCompleteMarker(7, packSignatureFor(original));
    expect(await isGameCachedCurrent(original)).toBe(true);

    // Server refreshes the manifest: same appId, replaced language pack.
    const updated = app(7, ['core-1', 'lang-en-2']);
    registerAppLayouts({
      7: {
        engine: 'ftm',
        langCode: 'english',
        packSignature: packSignatureFor(updated),
      },
    });
    // The plain completion check still says "on disk"…
    expect(await isGameCached(7)).toBe(true);
    // …but the currency check flags it stale, so the download path (which
    // gates on isGameCachedCurrent) re-downloads instead of skipping.
    expect(await isGameCachedCurrent(updated)).toBe(false);
    expect(buildLocalUri(7, 'https://example.com/?cr_lang=english')).toBeNull();
    const staleScan = await scanCurrentLocalApps([updated as WebApp]);
    expect([...staleScan.available]).toEqual([]);
    expect([...staleScan.downloaded]).toEqual([]);

    // The re-download completes and writes the new signature → the new
    // content identity is now the preferred/cached one.
    await writeCompleteMarker(7, packSignatureFor(updated));
    expect(await isGameCachedCurrent(updated)).toBe(true);
    expect(await isGameCachedCurrent(original)).toBe(false);
  });

  it('legacy timestamp marker → treated as current (offline devices unaffected)', async () => {
    await writeCompleteMarker(7); // pre-signature marker: bare timestamp
    expect(await isGameCachedCurrent(app(7, ['core-1', 'lang-en-1']))).toBe(true);
    expect(await isGameCachedCurrent(app(7, ['core-9', 'lang-en-9']))).toBe(true);
  });

  it('manifest entry with no packIds → marker presence wins (no false stale)', async () => {
    const a = app(7, ['core-1']);
    await writeCompleteMarker(7, packSignatureFor(a));
    expect(
      await isGameCachedCurrent({ appId: 7, zips: [] } as Pick<WebApp, 'appId' | 'zips'>),
    ).toBe(true);
  });

  it('does not reuse a PUBLIC completion marker for the same CMS app/pack ids', async () => {
    const scoped = {
      ...app(7, ['core-1', 'lang-en-1']),
      manifestId: 'english-us',
      contentSource: 'PUBLIC' as const,
    };
    registerAppLayouts({
      7: {
        engine: 'ftm',
        langCode: 'english',
        manifestId: scoped.manifestId,
        contentSource: scoped.contentSource,
      },
    });
    await writeCompleteMarker(7, packSignatureFor(scoped), {
      manifestId: scoped.manifestId,
      source: scoped.contentSource,
    });
    expect(await isGameCachedCurrent(scoped)).toBe(true);

    const cms = { ...scoped, contentSource: 'CMS' as const };
    registerAppLayouts({
      7: {
        engine: 'ftm',
        langCode: 'english',
        manifestId: cms.manifestId,
        contentSource: cms.contentSource,
      },
    });
    expect(await isGameCached(7)).toBe(false);
    expect(await isGameCachedCurrent(cms)).toBe(false);
  });

  it('stages a reused appId with its incoming layout without corrupting the active layout', async () => {
    const active = {
      ...app(7, ['old-core', 'old-lang']),
      engine: 'old-engine',
      langCode: 'english',
      manifestId: 'old-public',
      contentSource: 'PUBLIC' as const,
      appUrl: 'https://example.com/?cr_lang=english',
    };
    registerAppLayouts({
      7: appLayoutFor(active)!,
    });
    await writeCompleteMarker(
      7,
      packSignatureFor(active),
      {
        manifestId: active.manifestId,
        source: active.contentSource,
      },
      appLayoutFor(active),
    );
    expect(await isGameCachedCurrent(active)).toBe(true);

    const incoming = {
      ...app(7, ['new-core', 'new-lang']),
      engine: 'new-engine',
      langCode: 'spanish',
      manifestId: 'new-cms',
      contentSource: 'CMS' as const,
      appUrl: 'https://example.com/?cr_lang=spanish',
    };
    await writeCompleteMarker(
      7,
      packSignatureFor(incoming),
      {
        manifestId: incoming.manifestId,
        source: incoming.contentSource,
      },
      appLayoutFor(incoming),
    );

    // Verification uses the incoming layout while the old slot remains active.
    expect(await isGameCachedCurrent(incoming)).toBe(true);
    expect(await isGameCachedCurrent(active)).toBe(true);
    expect(buildLocalUri(7, active.appUrl)).toContain('/old-engine/index.html');

    registerAppLayouts({ 7: appLayoutFor(incoming)! });
    expect(await isGameCachedCurrent(incoming)).toBe(true);
    expect(buildLocalUri(7, incoming.appUrl)).toContain('/new-engine/index.html');
  });

  it('keeps simultaneous PUBLIC and CMS copies of the same appId independently playable', async () => {
    const publicApp = {
      ...app(7, ['shared-core', 'shared-lang']),
      engine: 'ftm',
      langCode: 'english',
      manifestId: 'public-english',
      contentSource: 'PUBLIC' as const,
      appUrl: 'https://example.com/?cr_lang=english',
    };
    const cmsApp = {
      ...publicApp,
      manifestId: 'cms-pilot',
      contentSource: 'CMS' as const,
    };
    const publicLayout = appLayoutFor(publicApp)!;
    const cmsLayout = appLayoutFor(cmsApp)!;
    registerAppLayouts([
      { appId: 7, layout: publicLayout },
      { appId: 7, layout: cmsLayout },
    ]);

    await writeCompleteMarker(
      7,
      packSignatureFor(publicApp),
      {
        manifestId: publicApp.manifestId,
        source: publicApp.contentSource,
      },
      publicLayout,
    );
    await writeCompleteMarker(
      7,
      packSignatureFor(cmsApp),
      {
        manifestId: cmsApp.manifestId,
        source: cmsApp.contentSource,
      },
      cmsLayout,
    );
    const publicDir = getEngineDir('ftm', {
      source: 'PUBLIC',
      manifestId: publicApp.manifestId,
    });
    const cmsDir = getEngineDir('ftm', {
      source: 'CMS',
      manifestId: cmsApp.manifestId,
    });
    files.set(publicDir + 'index.html', 'public');
    files.set(publicDir + 'lang/english/content.json', 'public-language');
    files.set(cmsDir + 'index.html', 'cms');
    files.set(cmsDir + 'lang/english/content.json', 'cms-language');

    expect(await isGameCachedCurrent(publicApp)).toBe(true);
    expect(await isGameCachedCurrent(cmsApp)).toBe(true);
    const publicUri = buildLocalUri(7, publicApp.appUrl, undefined, {
      source: 'PUBLIC',
      manifestId: publicApp.manifestId,
    });
    const cmsUri = buildLocalUri(7, cmsApp.appUrl, undefined, {
      source: 'CMS',
      manifestId: cmsApp.manifestId,
    });
    expect(publicUri).toContain(
      '/engines/_scoped/PUBLIC/public-english/ftm/index.html',
    );
    expect(cmsUri).toContain(
      '/engines/_scoped/CMS/cms-pilot/ftm/index.html',
    );
    expect(publicUri).not.toBe(cmsUri);

    await deleteCachedApp(7, { layoutOverride: publicLayout });
    expect(await isGameCachedCurrent(publicApp)).toBe(false);
    expect(await isGameCachedCurrent(cmsApp)).toBe(true);
    expect(files.get(cmsDir + 'index.html')).toBe('cms');
    expect(
      buildLocalUri(7, cmsApp.appUrl, undefined, {
        source: 'CMS',
        manifestId: cmsApp.manifestId,
      }),
    ).toContain('/engines/_scoped/CMS/cms-pilot/ftm/index.html');
  });

  it('uses one matching legacy unscoped copy without touching a same-appId scoped copy', async () => {
    const legacyPublic = {
      ...app(7, ['legacy-core', 'legacy-lang']),
      engine: 'ftm',
      langCode: 'english',
      manifestId: 'legacy-public',
      contentSource: 'PUBLIC' as const,
      appUrl: 'https://example.com/?cr_lang=english',
    };
    const scopedCms = {
      ...legacyPublic,
      manifestId: 'current-cms',
      contentSource: 'CMS' as const,
      zips: app(7, ['cms-core', 'cms-lang']).zips,
    };
    const publicLayout = appLayoutFor(legacyPublic)!;
    const cmsLayout = appLayoutFor(scopedCms)!;
    registerAppLayouts([
      { appId: 7, layout: publicLayout },
      { appId: 7, layout: cmsLayout },
    ]);

    const legacyDir = '/doc/cr-offline/engines/ftm/';
    files.set(
      legacyDir + COMPLETE_MARKER + '.english',
      `scope:PUBLIC:${legacyPublic.manifestId}|packs:${packSignatureFor(legacyPublic)}`,
    );
    files.set(legacyDir + 'index.html', 'legacy-public');
    files.set(legacyDir + 'lang/english/content.json', 'legacy-language');
    await writeCompleteMarker(
      7,
      packSignatureFor(scopedCms),
      {
        source: scopedCms.contentSource,
        manifestId: scopedCms.manifestId,
      },
      cmsLayout,
    );
    const cmsDir = getEngineDir('ftm', {
      source: 'CMS',
      manifestId: scopedCms.manifestId,
    });
    files.set(cmsDir + 'index.html', 'scoped-cms');
    files.set(cmsDir + 'lang/english/content.json', 'cms-language');

    expect(await isGameCachedCurrent(legacyPublic)).toBe(true);
    expect(await isGameCachedCurrent(scopedCms)).toBe(true);
    expect(
      buildLocalUri(7, legacyPublic.appUrl, undefined, {
        source: 'PUBLIC',
        manifestId: legacyPublic.manifestId,
      }),
    ).toContain('/cr-offline/engines/ftm/index.html');
    expect(
      buildLocalUri(7, scopedCms.appUrl, undefined, {
        source: 'CMS',
        manifestId: scopedCms.manifestId,
      }),
    ).toContain('/engines/_scoped/CMS/current-cms/ftm/index.html');

    await deleteCachedApp(7, { layoutOverride: publicLayout });
    expect(await isGameCachedCurrent(legacyPublic)).toBe(false);
    expect(await isGameCachedCurrent(scopedCms)).toBe(true);
    expect(files.get(cmsDir + 'index.html')).toBe('scoped-cms');
  });

  it('deletes only one scoped layout-less same-appId copy', async () => {
    const publicApp = {
      ...app(77, ['public-pack']),
      manifestId: 'public-standalone',
      contentSource: 'PUBLIC' as const,
      appUrl: 'https://example.com/public',
    };
    const cmsApp = {
      ...app(77, ['cms-pack']),
      manifestId: 'cms-standalone',
      contentSource: 'CMS' as const,
      appUrl: 'https://example.com/cms',
    };
    await writeCompleteMarker(77, packSignatureFor(publicApp), {
      source: publicApp.contentSource,
      manifestId: publicApp.manifestId,
    });
    await writeCompleteMarker(77, packSignatureFor(cmsApp), {
      source: cmsApp.contentSource,
      manifestId: cmsApp.manifestId,
    });
    const publicDir = getAppDir(77, {
      source: 'PUBLIC',
      manifestId: publicApp.manifestId,
    });
    const cmsDir = getAppDir(77, {
      source: 'CMS',
      manifestId: cmsApp.manifestId,
    });
    files.set(publicDir + 'index.html', 'public-standalone');
    files.set(cmsDir + 'index.html', 'cms-standalone');

    expect(await isGameCachedCurrent(publicApp)).toBe(true);
    expect(await isGameCachedCurrent(cmsApp)).toBe(true);
    expect(
      buildLocalUri(77, publicApp.appUrl, undefined, {
        source: 'PUBLIC',
        manifestId: publicApp.manifestId,
      }),
    ).toContain('/apps/_scoped/PUBLIC/public-standalone/77/index.html');
    expect(
      buildLocalUri(77, cmsApp.appUrl, undefined, {
        source: 'CMS',
        manifestId: cmsApp.manifestId,
      }),
    ).toContain('/apps/_scoped/CMS/cms-standalone/77/index.html');

    await deleteCachedApp(77, {
      scopeOverride: {
        source: 'PUBLIC',
        manifestId: publicApp.manifestId,
      },
    });
    expect(await isGameCachedCurrent(publicApp)).toBe(false);
    expect(await isGameCachedCurrent(cmsApp)).toBe(true);
    expect(files.get(cmsDir + 'index.html')).toBe('cms-standalone');
  });

  it('claims a layout-less legacy copy for only its matching provenance', async () => {
    const legacyPublic = {
      ...app(78, ['legacy-pack']),
      manifestId: 'legacy-public-standalone',
      contentSource: 'PUBLIC' as const,
      appUrl: 'https://example.com/legacy',
    };
    const scopedCms = {
      ...app(78, ['cms-pack']),
      manifestId: 'cms-current-standalone',
      contentSource: 'CMS' as const,
      appUrl: 'https://example.com/cms',
    };
    const legacyDir = getAppDir(78);
    files.set(
      legacyDir + COMPLETE_MARKER,
      `scope:PUBLIC:${legacyPublic.manifestId}|packs:${packSignatureFor(legacyPublic)}`,
    );
    files.set(legacyDir + 'index.html', 'legacy-public');
    await writeCompleteMarker(78, packSignatureFor(scopedCms), {
      source: scopedCms.contentSource,
      manifestId: scopedCms.manifestId,
    });
    const cmsDir = getAppDir(78, {
      source: 'CMS',
      manifestId: scopedCms.manifestId,
    });
    files.set(cmsDir + 'index.html', 'scoped-cms');

    expect(await isGameCachedCurrent(legacyPublic)).toBe(true);
    expect(await isGameCachedCurrent(scopedCms)).toBe(true);
    expect(
      buildLocalUri(78, legacyPublic.appUrl, undefined, {
        source: 'PUBLIC',
        manifestId: legacyPublic.manifestId,
      }),
    ).toContain('/cr-offline/apps/78/index.html');
    await deleteCachedApp(78, {
      scopeOverride: {
        source: 'PUBLIC',
        manifestId: legacyPublic.manifestId,
      },
    });
    expect(await isGameCachedCurrent(legacyPublic)).toBe(false);
    expect(await isGameCachedCurrent(scopedCms)).toBe(true);
    expect(files.get(cmsDir + 'index.html')).toBe('scoped-cms');
  });

  it('does not let a delayed old-slot scan authorize content for a new slot', async () => {
    const primary = {
      ...app(7, ['core-1', 'lang-en-1']),
      manifestId: 'english-primary',
      contentSource: 'PUBLIC' as const,
    };
    registerAppLayouts({
      7: {
        engine: 'ftm',
        langCode: 'english',
        manifestId: primary.manifestId,
        contentSource: primary.contentSource,
        packSignature: packSignatureFor(primary),
      },
    });
    await writeCompleteMarker(7, packSignatureFor(primary), {
      manifestId: primary.manifestId,
      source: primary.contentSource,
    });

    let releaseRead!: () => void;
    nextReadGate = new Promise<void>((resolve) => {
      releaseRead = resolve;
    });
    const readStarted = new Promise<void>((resolve) => {
      nextReadStarted = resolve;
    });
    const delayedPrimaryScan = isGameCachedCurrent(primary);
    await readStarted;

    const secondary = {
      ...app(7, ['core-2', 'lang-es-1']),
      manifestId: 'pilot-secondary',
      contentSource: 'CMS' as const,
    };
    registerAppLayouts({
      7: {
        engine: 'ftm',
        langCode: 'spanish',
        manifestId: secondary.manifestId,
        contentSource: secondary.contentSource,
        packSignature: packSignatureFor(secondary),
      },
    });
    releaseRead();

    // The old read saw a valid old marker, but it no longer owns appId 7.
    expect(await delayedPrimaryScan).toBe(true);
    expect(buildLocalUri(7, 'https://example.com/?cr_lang=spanish')).toBeNull();
    const current = await scanCurrentLocalApps([secondary as WebApp]);
    expect([...current.available]).toEqual([]);
    expect([...current.downloaded]).toEqual([]);
    expect(buildLocalUri(7, 'https://example.com/?cr_lang=spanish')).toBeNull();
  });
});
