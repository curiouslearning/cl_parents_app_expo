/**
 * offlineGames.ts
 *
 * Core module for downloading and managing game assets locally.
 *
 * Both modes now operate on ZIP archives produced upstream by the modified
 * Feed-the-Monster repo (one engine "core" ZIP plus one ZIP per language —
 * see docs/standalone-game-spec.md).  The only difference is *where* the
 * ZIPs come from:
 *
 *   Standalone mode  — ZIPs are bundled into the APK/IPA and required as
 *                      Metro asset modules.
 *   Standard  mode   — ZIPs are downloaded over HTTP from the container's
 *                      own backend (`/api/games` lists them; `/api/manifest`
 *                      embeds the URLs in each WebApp entry).  After
 *                      extraction the ZIP file itself is deleted to keep
 *                      cache usage minimal.
 */

import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';
import type { WebApp } from './types';
import { patchGameHtml, rewriteHtmlRootPaths } from './htmlPatch';
import {
  findBundledApp,
  buildBundledUri,
  bundledIconUri,
  isBundledCurrentForApp,
} from './bundledContent';
import { isServerFreeMode } from './serverFreeMode';
import {
  iconArtifactSignature,
  requiredIconArtifactFor,
} from './iconArtifacts';

// The HTML/path transforms live in the dependency-free `./htmlPatch` module so
// they can be shared with the server-side Admin CMS preview. Re-exported here
// so existing `import { patchGameHtml } from './offlineGames'` call sites keep
// working.
export { patchGameHtml, rewriteHtmlRootPaths };

// ─── Runtime app-layout registry ──────────────────────────────────────────────
// Engine-shared layout registry, populated at runtime from the manifest. The container is
// now slim — there is no bundled-ZIP "standalone" mode any more — so the layout
// (engine + langCode per appId) is learned from the manifest at boot.
//
// Apps install into a source+manifest scoped per-engine directory, so multiple
// language tiles in ONE selected manifest reuse a core while PUBLIC/CMS (or two
// manifests from the same source) remain independent even when appIds collide.
// Apps without a layout entry fall back to the legacy per-app dir.
export interface AppLayout {
  engine: string;
  langCode: string;
  // Book slug for three-tier engines (CRWP). Undefined/empty for two-tier
  // engines like FTM. When present, the per-app complete marker is keyed by
  // `<bookSlug>.<langCode>` so multiple books per engine don't collide.
  bookSlug?: string;
  manifestId?: string;
  contentSource?: 'PUBLIC' | 'CMS';
  packSignature?: string;
}

type AppLayoutRegistration = { appId: number; layout: AppLayout };

const APP_LAYOUTS = new Map<string, AppLayoutRegistration>();
const ACTIVE_LAYOUT_KEYS = new Map<number, string>();

function layoutRegistryKey(
  appId: number,
  layout?: AppLayout,
  scope?: ContentScope,
): string {
  const source = layout?.contentSource ?? scope?.source;
  const manifestId = layout?.manifestId ?? scope?.manifestId;
  return source
    ? [
        source,
        encodeURIComponent(manifestId || ''),
        String(appId),
      ].join('|')
    : `legacy|${appId}`;
}

/**
 * Merge layouts into the in-memory app-layout registry. Called from
 * AppContext after each manifest load AND from per-language static-manifest
 * downloads. MERGE semantics are load-bearing: a static language manifest
 * only carries that language's apps, and wiping the registry here would make
 * `completeMarkerPath()` fall back to the legacy per-app dir for every OTHER
 * language — so scans/backfills stop seeing their engine-shared complete
 * markers and the UI shows apps as "online only" (wifi badge) even though
 * they are fully cached. A layout for a given appId is stable (engine/lang
 * never change for an id), so stale extra entries are harmless.
 */
export function registerAppLayouts(
  layouts: Record<number, AppLayout> | AppLayoutRegistration[],
): void {
  const registrations: AppLayoutRegistration[] = Array.isArray(layouts)
    ? layouts
    : Object.keys(layouts).map((key) => ({
        appId: Number(key),
        layout: layouts[Number(key)],
      }));
  for (const { appId, layout: next } of registrations) {
    const key = layoutRegistryKey(appId, next);
    const previous = APP_LAYOUTS.get(key)?.layout;
    if (
      previous &&
      (previous.manifestId !== next.manifestId ||
        previous.contentSource !== next.contentSource ||
        previous.packSignature !== next.packSignature)
    ) {
      DOWNLOADED_APP_IDENTITIES.delete(key);
    }
    APP_LAYOUTS.set(key, { appId, layout: next });
    ACTIVE_LAYOUT_KEYS.set(appId, key);
  }
}

export function getLayout(
  appId: number,
  scope?: ContentScope,
): AppLayout | undefined {
  if (scope?.source) {
    return APP_LAYOUTS.get(
      layoutRegistryKey(appId, {
        engine: '',
        langCode: '',
        manifestId: scope.manifestId || undefined,
        contentSource: scope.source,
      }),
    )?.layout;
  }
  const activeKey = ACTIVE_LAYOUT_KEYS.get(appId);
  return activeKey ? APP_LAYOUTS.get(activeKey)?.layout : undefined;
}

/** Resolve a manifest app without consulting the global appId registry. */
export function appLayoutFor(
  app: Pick<
    WebApp,
    'engine' | 'langCode' | 'bookSlug' | 'manifestId' | 'contentSource' | 'zips'
  >,
): AppLayout | undefined {
  if (!app.engine || !app.langCode) return undefined;
  return {
    engine: app.engine,
    langCode: app.langCode,
    ...(app.bookSlug ? { bookSlug: app.bookSlug } : {}),
    ...(app.manifestId ? { manifestId: app.manifestId } : {}),
    ...(app.contentSource ? { contentSource: app.contentSource } : {}),
    packSignature: packSignatureFor(app),
  };
}

/** Remove obsolete app registrations after their cached files are released. */
export function unregisterAppLayouts(appIds: Iterable<number>): void {
  for (const appId of appIds) {
    for (const [key, registration] of APP_LAYOUTS.entries()) {
      if (registration.appId !== appId) continue;
      APP_LAYOUTS.delete(key);
      DOWNLOADED_APP_IDENTITIES.delete(key);
    }
    ACTIVE_LAYOUT_KEYS.delete(appId);
  }
}

/** Remove one exact provenance-scoped layout without disturbing same-appId copies. */
export function unregisterAppLayout(
  appId: number,
  scope: ContentScope,
): void {
  const key = layoutRegistryKey(appId, {
    engine: '',
    langCode: '',
    manifestId: scope.manifestId || undefined,
    contentSource: scope.source || undefined,
  });
  APP_LAYOUTS.delete(key);
  DOWNLOADED_APP_IDENTITIES.delete(key);
  if (ACTIVE_LAYOUT_KEYS.get(appId) !== key) return;
  const fallback = [...APP_LAYOUTS.entries()].find(
    ([, registration]) => registration.appId === appId,
  );
  if (fallback) ACTIVE_LAYOUT_KEYS.set(appId, fallback[0]);
  else ACTIVE_LAYOUT_KEYS.delete(appId);
}

// ─── Constants ────────────────────────────────────────────────────────────────

// documentDirectory is null on web; fall back to empty string so path helpers
// are safe to call (the web Platform guards below prevent actual FS access).
export const OFFLINE_GAMES_DIR = (FileSystem.documentDirectory ?? '') + 'cr-offline/apps/';

// Engine-shared dirs for standalone-bundled apps. All language tiles for one
// engine (e.g. ftm-english + ftm-zulu) point at the SAME index.html in this
// dir, with different `?cr_lang=` query params. The engine's core ZIP is
// extracted exactly once into `<engine>/`; per-language ZIPs layer their
// `lang/<code>/...` files on top.
export const STANDALONE_ENGINES_DIR =
  (FileSystem.documentDirectory ?? '') + 'cr-offline/engines/';
const SCOPED_STORAGE_DIR = '_scoped/';

// Scratch directory for downloaded ZIPs (deleted after extraction).

// Sentinel filename written into the per-app directory ONLY after every ZIP
// has been extracted, the webpack publicPath patch has run, and all writes
// have succeeded.  Used by isGameCached() so a partial (e.g. core-only) cache
// is never mistaken for a complete one.
// Bumped each time the HTML patcher gains a meaningful new behaviour, so
// existing caches written under the previous marker are re-extracted on
// next launch and pick up the new in-HTML scripts.
//   v2 → added inline console-forwarder + defensive silent-buffer audio guard
//   v3 → added XHR fallback for file:// fetches (audio + fonts + JSON + images)
//   v4 → patched Cache.put/add/addAll to swallow file:// scheme errors
//   v5 → added per-fetch trace + 2s progress probe + audioGuard heartbeat
//   v6 → intercept ALL file:// fetches (drop extension filter — was missing
//        .riv Rive animations, leaving FTM hung post-asset-load); add XHR.open
//        tracing so we can see XHR-based asset loaders too
//   v7 → real byte counts in fetch trace (Content-Length on synthesized
//        Response); decode tracing (dec#N start/ok/fail) to spot a hung
//        decodeAudioData; setTimeout/setInterval/rAF wrappers that surface
//        the real error message instead of "Script error.  0"; one-shot
//        post-quiet diagnostic probe (canvases, globals, img srcs, body
//        text) that fires after 5s of fetch silence
//   v8 → ROOT-CAUSE FIX: pre-seed localStorage["is_cached"] so FTM bypasses
//        its Service-Worker-driven loading bar.  FTM's progress bar advances
//        only when the Workbox SW posts {type:'Loading',data:N} messages as
//        it caches assets; on file:// we have no SW (we stub
//        navigator.serviceWorker), so the bar would stick at 25% forever
//        and hideLoadingScreen() would never run.  The standalone APK ships
//        each language pre-extracted next to the HTML, so it IS effectively
//        cached — pre-seeding tells FTM that and lets it take the
//        handleCachedScenario() branch, which creates the SceneHandler
//        immediately and renders the game.
//   v9 → MULTI-LANGUAGE SHARING: the patched index.html is now reused across
//        every language tile for a given engine (FTM English, FTM Zulu, …)
//        so the 20+ MB core ZIP is unzipped exactly ONCE per engine, not
//        per-language.  The cached-seed reads the active language from
//        `?cr_lang=` (window.location.search) instead of a hardcoded
//        'english', and the per-app complete marker is namespaced by lang
//        (`.cr-complete-v9.<langCode>`) so each language can be cached and
//        invalidated independently inside the shared engine dir.
export const COMPLETE_MARKER = '.cr-complete-v9';

// Engine-wide marker, written ONCE after a given engine's core ZIP has been
// extracted and patched. Prevents the core from being re-extracted when a
// second language for the same engine is installed.
export const CORE_MARKER = '.cr-core-v9';

// ─── Progress shape shared by both modes ─────────────────────────────────────

export interface OfflineProgress {
  appsTotal: number;
  appsDone: number;
  filesTotal: number;
  filesDone: number;
  currentLabel: string;
}


// ─── Path helpers ─────────────────────────────────────────────────────────────

/**
 * Legacy per-app dir. Used only for non-standalone (server-driven) apps and
 * for diagnostic FS probes. Standalone-bundled apps live under
 * `getEngineDir(engine)` and share that directory across languages.
 */
function scopedStoragePrefix(scope?: ContentScope): string {
  if (!scope?.source) return '';
  return (
    SCOPED_STORAGE_DIR +
    scope.source +
    '/' +
    encodeURIComponent(scope.manifestId || '') +
    '/'
  );
}

function layoutScope(layout?: AppLayout): ContentScope | undefined {
  return layout?.contentSource
    ? {
        source: layout.contentSource,
        manifestId: layout.manifestId,
      }
    : undefined;
}

export function getAppDir(appId: number, scope?: ContentScope): string {
  return OFFLINE_GAMES_DIR + scopedStoragePrefix(scope) + appId + '/';
}

/** Per-engine directory shared only within one source+manifest namespace. */
export function getEngineDir(engine: string, scope?: ContentScope): string {
  return STANDALONE_ENGINES_DIR + scopedStoragePrefix(scope) + engine + '/';
}

/**
 * Where this app's installation files live. For apps in the standalone
 * bundle, this is the engine dir (so multiple language tiles reuse one
 * patched `index.html` + core asset tree). For non-standalone apps it's
 * the legacy per-app dir.
 */
export function getInstallDir(appId: number, scope?: ContentScope): string {
  const layout = getLayout(appId, scope);
  if (layout) return getEngineDir(layout.engine, layoutScope(layout));
  return getAppDir(appId, scope);
}

/** Exact source/manifest install directory for a resolved manifest app. */
export function getInstallDirForApp(
  app: Pick<
    WebApp,
    'appId' | 'engine' | 'langCode' | 'bookSlug' | 'manifestId' | 'contentSource' | 'zips'
  >,
): string {
  const layout = appLayoutFor(app);
  return layout
    ? getEngineDir(layout.engine, layoutScope(layout))
    : getAppDir(app.appId, {
        source: app.contentSource,
        manifestId: app.manifestId,
      });
}

/** Exact live roots a manifest app may mutate during pack installation. */
export function getInstallRootsForApp(
  app: Pick<
    WebApp,
    'appId' | 'engine' | 'langCode' | 'bookSlug' | 'manifestId' | 'contentSource' | 'zips'
  >,
): string[] {
  const layout = appLayoutFor(app);
  // Finalization also removes the legacy app directory when an engine layout
  // is present, so both roots must be protected during replacement.
  return layout
    ? [
        getEngineDir(layout.engine, layoutScope(layout)),
        getAppDir(app.appId, layoutScope(layout)),
        getAppDir(app.appId),
      ]
    : [
        getAppDir(app.appId, {
          source: app.contentSource,
          manifestId: app.manifestId,
        }),
        getAppDir(app.appId),
      ];
}

/** Manifest-scoped icon destination. Kept in the per-app root so replacement
 * backup, rollback, and provenance cleanup naturally include it even when game
 * files use an engine-shared directory. */
export function getInstalledIconPath(
  appId: number,
  scope?: ContentScope,
): string {
  return getAppDir(appId, scope) + 'icon.png';
}

/** Verify the exact manifest icon at its provenance-scoped destination. */
export async function isInstalledIconCurrent(
  app: Pick<
    WebApp,
    'appId' | 'manifestId' | 'contentSource'
  > & Partial<Pick<WebApp, 'appIconUrl' | 'iconArtifact'>>,
): Promise<boolean> {
  const icon = requiredIconArtifactFor(app);
  // Cached manifests from releases predating icon descriptors remain usable.
  // Current source manifests always carry an icon and take the strict branch.
  if (!icon) return true;
  try {
    const info = await FileSystem.getInfoAsync(
      getInstalledIconPath(app.appId, {
        manifestId: app.manifestId,
        source: app.contentSource,
      }),
      {
        size: true,
        md5: !!icon.md5,
      } as FileSystem.InfoOptions,
    );
    if (!info.exists) return false;
    const size = (info as { size?: number }).size ?? -1;
    if (size <= 0 || (icon.size > 0 && size !== icon.size)) return false;
    if (icon.md5) {
      const md5 = (info as { md5?: string }).md5;
      if (!md5 || md5.toLowerCase() !== icon.md5.toLowerCase()) return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Filesystem path of the per-(engine,lang) complete marker for engine-shared
 * apps, or the per-app complete marker otherwise.
 */
function completeMarkerPathForLayout(
  appId: number,
  layout = getLayout(appId),
  scope = layoutScope(layout),
): string {
  if (layout) {
    const suffix = layout.bookSlug
      ? layout.bookSlug + '.' + layout.langCode
      : layout.langCode;
    return (
      getEngineDir(layout.engine, scope) +
      COMPLETE_MARKER +
      '.' +
      suffix
    );
  }
  return getAppDir(appId, scope) + COMPLETE_MARKER;
}

function completeMarkerPath(appId: number): string {
  return completeMarkerPathForLayout(appId);
}

/** Engine-wide core marker — written once per engine after core ZIP extracted. */
export function coreMarkerPath(engine: string, scope?: ContentScope): string {
  return getEngineDir(engine, scope) + CORE_MARKER;
}

// ─── Cache state queries ──────────────────────────────────────────────────────

// Synchronous registry of the exact downloaded identity currently authorized
// for each appId. Identity includes manifest, bucket, and pack signature so a
// delayed scan for an old slot cannot authorize stale bytes for a newer slot.
type DownloadedAppLocation = {
  identity: string;
  installDir: string;
};

const DOWNLOADED_APP_IDENTITIES = new Map<string, DownloadedAppLocation>();

function downloadedRegistryKey(
  appId: number,
  layout?: AppLayout,
  scope = layoutScope(layout),
): string {
  return layoutRegistryKey(appId, layout, scope);
}

function downloadedInstallDir(
  appId: number,
  layout?: AppLayout,
  scope = layoutScope(layout),
): string {
  return layout
    ? getEngineDir(layout.engine, scope)
    : getAppDir(appId, scope);
}

function markerCandidatesForLayout(
  appId: number,
  layout?: AppLayout,
  scope = layoutScope(layout),
): { markerPath: string; installDir: string }[] {
  const exact = {
    markerPath: completeMarkerPathForLayout(appId, layout, scope),
    installDir: layout
      ? getEngineDir(layout.engine, scope)
      : getAppDir(appId, scope),
  };
  if (!scope?.source) return [exact];
  const legacy = {
    markerPath: completeMarkerPathForLayout(appId, layout, {}),
    installDir: layout ? getEngineDir(layout.engine) : getAppDir(appId),
  };
  return exact.markerPath === legacy.markerPath ? [exact] : [exact, legacy];
}

function rememberDownloadedLocation(
  appId: number,
  layout: AppLayout | undefined,
  identity: string,
  installDir?: string,
  scope = layoutScope(layout),
): void {
  DOWNLOADED_APP_IDENTITIES.set(downloadedRegistryKey(appId, layout, scope), {
    identity,
    installDir: installDir ?? downloadedInstallDir(appId, layout, scope),
  });
}

function forgetDownloadedLocation(
  appId: number,
  layout?: AppLayout,
  scope = layoutScope(layout),
): void {
  DOWNLOADED_APP_IDENTITIES.delete(downloadedRegistryKey(appId, layout, scope));
}

function forgetAllDownloadedLocations(appId: number): void {
  for (const [key, registration] of APP_LAYOUTS.entries()) {
    if (registration.appId === appId) DOWNLOADED_APP_IDENTITIES.delete(key);
  }
  DOWNLOADED_APP_IDENTITIES.delete(layoutRegistryKey(appId));
}

function downloadIdentity(
  scope?: ContentScope,
  packSignature = '',
): string {
  return [
    scope?.source || '',
    scope?.manifestId || '',
    packSignature,
  ].join('|');
}

function layoutDownloadIdentity(layout?: AppLayout): string {
  return downloadIdentity(
    {
      manifestId: layout?.manifestId,
      source: layout?.contentSource,
    },
    layout?.packSignature || '',
  );
}

function appDownloadIdentity(
  app: Pick<WebApp, 'zips' | 'manifestId' | 'contentSource'>,
): string {
  return downloadIdentity(
    { manifestId: app.manifestId, source: app.contentSource },
    packSignatureFor(app),
  );
}

/** True when the app's DOWNLOADED (cr-offline) copy is complete. */
export async function isGameCached(appId: number): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  const layout = getLayout(appId);
  const scope = layoutScope(layout);
  try {
    for (const candidate of markerCandidatesForLayout(appId, layout, scope)) {
      const info = await FileSystem.getInfoAsync(candidate.markerPath);
      if (!info.exists) continue;
      const marker = (
        await FileSystem.readAsStringAsync(candidate.markerPath, {
          encoding: FileSystem.EncodingType.UTF8,
        })
      ).trim();
      const matchesScope = markerMatchesScope(marker, scope);
      const scopedPrefix = contentScopePrefix(scope);
      const payload =
        scopedPrefix && marker.startsWith(scopedPrefix)
          ? marker.slice(scopedPrefix.length)
          : marker;
      const matchesPacks =
        !payload.startsWith(PACKS_MARKER_PREFIX) ||
        !layout?.packSignature ||
        payload.slice(PACKS_MARKER_PREFIX.length) === layout.packSignature;
      if (matchesScope) {
        if (matchesPacks) {
          rememberDownloadedLocation(
            appId,
            layout,
            layoutDownloadIdentity(layout),
            candidate.installDir,
          scope,
          );
        } else {
          forgetDownloadedLocation(appId, layout, scope);
        }
        return true;
      }
    }
    forgetDownloadedLocation(appId, layout, scope);
    return false;
  } catch {
    forgetDownloadedLocation(appId, layout, scope);
    return false;
  }
}

/**
 * True when the app is playable offline: downloaded into cr-offline/
 * (preferred) OR baked into the APK's native assets.
 */
export async function isGameAvailable(appId: number): Promise<boolean> {
  if (await isGameCached(appId)) return true;
  const layout = getLayout(appId);
  return layout
    ? findBundledApp(
        layout.engine,
        layout.langCode,
        layout.bookSlug,
        layout.manifestId,
        layout.contentSource,
      ) != null
    : false;
}

/**
 * Build a Set of app IDs that are fully extracted into the local FileSystem.
 * Uses the .cr-complete sentinel so partial (e.g. core-only) caches are
 * NOT treated as complete.
 */
export async function scanCachedAppIds(appIds: number[]): Promise<Set<number>> {
  const { available } = await scanLocalAppIds(appIds);
  return available;
}

/**
 * Like scanCachedAppIds but also reports which ids are actually DOWNLOADED
 * (cr-offline complete marker) vs merely available via the APK-bundled copy.
 * Callers that decide whether to (re)download must use `downloaded` together
 * with a bundled-currency check — a stale bundled copy is playable but must
 * not suppress the update download.
 */
export async function scanLocalAppIds(
  appIds: number[],
): Promise<{ available: Set<number>; downloaded: Set<number> }> {
  if (Platform.OS === 'web') return { available: new Set(), downloaded: new Set() };
  const available = new Set<number>();
  const downloaded = new Set<number>();
  await Promise.all(
    appIds.map(async (id) => {
      const downloadedMatches = await isGameCached(id);
      if (downloadedMatches) {
        available.add(id);
        downloaded.add(id);
      } else {
        // Not downloaded — but content baked into the APK is equally playable.
        const layout = getLayout(id);
        if (
          layout &&
          findBundledApp(
            layout.engine,
            layout.langCode,
            layout.bookSlug,
            layout.manifestId,
            layout.contentSource,
          )
        ) {
          available.add(id);
        }
      }
    }),
  );
  return { available, downloaded };
}

/**
 * Content fingerprint for an app: its manifest pack ids, sorted. Written into
 * the complete marker at download time and compared against the (possibly
 * refreshed) manifest by isGameCachedCurrent — a CMS pack update (same appId,
 * new pack ids) makes the downloaded copy stale and re-triggers the download.
 * Empty string when the app has no packs (legacy manifest entries).
 */
export function packSignatureFor(
  app: Pick<WebApp, 'zips'> &
    Partial<Pick<WebApp, 'appIconUrl' | 'iconArtifact'>>,
): string {
  const ids = (app.zips ?? [])
    .map((z) => z.packId ?? '')
    .filter((id) => id !== '')
    .sort();
  const packs = ids.join('+');
  const icon = iconArtifactSignature(app);
  return icon ? `${packs}|icon:${icon}` : packs;
}

const PACKS_MARKER_PREFIX = 'packs:';
const SCOPE_MARKER_PREFIX = 'scope:';

export interface ContentScope {
  manifestId?: string | null;
  source?: 'PUBLIC' | 'CMS' | null;
}

export function contentScopePrefix(scope?: ContentScope): string {
  if (!scope?.source) return '';
  return `${SCOPE_MARKER_PREFIX}${scope.source}:${encodeURIComponent(scope.manifestId || '')}|`;
}

function markerMatchesScope(marker: string, scope?: ContentScope): boolean {
  const expected = contentScopePrefix(scope);
  if (!expected) return true;
  if (!marker.startsWith(SCOPE_MARKER_PREFIX)) {
    // Preserve the no-network contract for devices upgraded while explicitly
    // Server-Free; online devices re-download once to establish provenance.
    return isServerFreeMode();
  }
  return marker.startsWith(expected);
}

export async function writeCompleteMarker(
  appId: number,
  packSignature?: string,
  scope?: ContentScope,
  layoutOverride?: AppLayout,
): Promise<void> {
  const layout = layoutOverride ?? getLayout(appId);
  const effectiveScope: ContentScope = {
    manifestId: scope?.manifestId ?? layout?.manifestId,
    source: scope?.source ?? layout?.contentSource,
  };
  await FileSystem.writeAsStringAsync(
    completeMarkerPathForLayout(appId, layout, effectiveScope),
    contentScopePrefix(effectiveScope) +
      (packSignature ? PACKS_MARKER_PREFIX + packSignature : String(Date.now())),
    { encoding: FileSystem.EncodingType.UTF8 },
  );
  const writtenIdentity = downloadIdentity(
    {
      manifestId: scope?.manifestId ?? layout?.manifestId,
      source: scope?.source ?? layout?.contentSource,
    },
    packSignature || layout?.packSignature || '',
  );
  rememberDownloadedLocation(
    appId,
    layout,
    writtenIdentity,
    layout
      ? getEngineDir(layout.engine, effectiveScope)
      : getAppDir(appId, effectiveScope),
    effectiveScope,
  );
}

/**
 * True when the app's DOWNLOADED (cr-offline) copy is complete AND matches
 * the pack ids the manifest currently lists for it. A complete marker that
 * carries a pack signature (`packs:<id>+<id>`) differing from the manifest's
 * means the server replaced this app's content → treat as NOT cached so the
 * download path fetches the new packs (resumable; unchanged files are
 * skipped/verified in place).
 *
 * Legacy timestamp markers (written before signatures existed) are treated
 * as current — they are upgraded to signed markers on the next download, and
 * offline / Server-Free devices must never be told their content is missing.
 */
export async function isGameCachedCurrent(
  app: Pick<
    WebApp,
    | 'appId'
    | 'zips'
    | 'manifestId'
    | 'contentSource'
    | 'engine'
    | 'langCode'
    | 'bookSlug'
  > & Partial<Pick<WebApp, 'appIconUrl' | 'iconArtifact'>>,
): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  const expectedIdentity = appDownloadIdentity(app);
  const expectedLayout =
    appLayoutFor(app) ??
    getLayout(app.appId, {
      manifestId: app.manifestId,
      source: app.contentSource,
    });
  const expectedScope: ContentScope = {
    manifestId: app.manifestId,
    source: app.contentSource,
  };
  const downloadedKey = downloadedRegistryKey(
    app.appId,
    expectedLayout,
    expectedScope,
  );
  const markCurrent = (current: boolean): boolean => {
    if (current) {
      const existing = DOWNLOADED_APP_IDENTITIES.get(downloadedKey);
      if (!existing || existing.identity !== expectedIdentity) {
        rememberDownloadedLocation(
          app.appId,
          expectedLayout,
          expectedIdentity,
          undefined,
          expectedScope,
        );
      }
    } else {
      const registered = DOWNLOADED_APP_IDENTITIES.get(downloadedKey);
      if (registered?.identity === expectedIdentity) {
        DOWNLOADED_APP_IDENTITIES.delete(downloadedKey);
      }
    }
    return current;
  };
  try {
    for (const candidate of markerCandidatesForLayout(
      app.appId,
      expectedLayout,
      expectedScope,
    )) {
      const info = await FileSystem.getInfoAsync(candidate.markerPath);
      if (!info.exists) continue;
      let marker = '';
      try {
        marker = (
          await FileSystem.readAsStringAsync(candidate.markerPath, {
            encoding: FileSystem.EncodingType.UTF8,
          })
        ).trim();
      } catch {
        if (isServerFreeMode() || !app.contentSource) {
          rememberDownloadedLocation(
            app.appId,
            expectedLayout,
            expectedIdentity,
            candidate.installDir,
            expectedScope,
          );
          return true;
        }
        continue;
      }
      if (!markerMatchesScope(marker, expectedScope)) continue;
      const scopedPrefix = contentScopePrefix(expectedScope);
      const payload =
        scopedPrefix && marker.startsWith(scopedPrefix)
          ? marker.slice(scopedPrefix.length)
          : marker;
      const expected = packSignatureFor(app);
      const current =
        !payload.startsWith(PACKS_MARKER_PREFIX) ||
        !expected ||
        payload.slice(PACKS_MARKER_PREFIX.length) === expected;
      if (!current) continue;
      if (!(await isInstalledIconCurrent(app))) continue;
      rememberDownloadedLocation(
        app.appId,
        expectedLayout,
        expectedIdentity,
        candidate.installDir,
        expectedScope,
      );
      return true;
    }
    return markCurrent(false);
  } catch {
    return markCurrent(false);
  }
}

/**
 * Scan resolved app documents against the exact manifest/source/pack
 * provenance they currently require.
 */
export async function scanCurrentLocalApps(
  apps: WebApp[],
): Promise<{ available: Set<number>; downloaded: Set<number> }> {
  if (Platform.OS === 'web') {
    return { available: new Set(), downloaded: new Set() };
  }
  const available = new Set<number>();
  const downloaded = new Set<number>();
  await Promise.all(
    apps.map(async (app) => {
      if (await isGameCachedCurrent(app)) {
        downloaded.add(app.appId);
        available.add(app.appId);
        return;
      }
      if (
        isBundledCurrentForApp(
          app,
          app.manifestId || null,
          app.contentSource || null,
        )
      ) {
        available.add(app.appId);
      }
    }),
  );
  return { available, downloaded };
}

/**
 * Return a file:// URI for a cached game, or null if not cached yet.
 * Preserves the original app's query params (cr_lang, book, etc.) so game JS
 * can read them from window.location.search exactly as before.
 */
export async function getLocalGameUri(
  app: WebApp,
  crUserId?: string,
): Promise<string | null> {
  const downloaded = await isGameCachedCurrent(app);
  const bundled =
    !downloaded &&
    isBundledCurrentForApp(
      app,
      app.manifestId || null,
      app.contentSource || null,
    );
  if (!downloaded && !bundled) return null;
  return buildLocalUri(app.appId, app.appUrl, crUserId, {
    manifestId: app.manifestId,
    source: app.contentSource,
  });
}

/**
 * Synchronous version — call only when you already know the game is
 * available (downloaded or APK-bundled). Prefers the downloaded copy in
 * cr-offline/ (it can be newer than the baked one); falls back to the
 * zero-copy file:///android_asset/… path for APK-bundled content.
 */
export function buildLocalUri(
  appId: number,
  appUrl: string,
  crUserId?: string,
  scope?: ContentScope,
): string | null {
  const layout = getLayout(appId, scope);
  const downloaded = DOWNLOADED_APP_IDENTITIES.get(
    downloadedRegistryKey(appId, layout, scope),
  );
  const downloadedIsCurrent = layout
    ? downloaded?.identity === layoutDownloadIdentity(layout)
    : downloaded != null;
  if (!downloadedIsCurrent) {
    if (
      layout &&
      findBundledApp(
        layout.engine,
        layout.langCode,
        layout.bookSlug,
        layout.manifestId,
        layout.contentSource,
      )
    ) {
      return buildBundledUri(layout.engine, appUrl, crUserId);
    }
    // A directory may still exist from another manifest/source/pack revision,
    // but it is not safe to launch without a current marker or bundled match.
    return null;
  }
  // getInstallDir() is built from FileSystem.documentDirectory which already
  // includes the file:// scheme — do NOT add it again or the WebView gets
  // a malformed double-prefixed URL that hangs silently.
  // For standalone apps this returns the engine dir, so all language tiles
  // resolve to the SAME index.html — the language is selected at runtime
  // from the `?cr_lang=` query param (forwarded from app.appUrl below).
  const htmlPath =
    (downloaded?.installDir ?? getInstallDir(appId, scope)) + 'index.html';
  let uri = htmlPath;
  try {
    const original = new URL(appUrl);
    if (crUserId) original.searchParams.set('cr_user_id', crUserId);
    const qs = original.searchParams.toString();
    if (qs) uri += '?' + qs;
  } catch {}
  return uri;
}

/**
 * Synchronous display URI for a current installed icon. Never returns the
 * manifest's remote URL: absent/stale icons deliberately render a placeholder.
 */
export function buildInstalledIconUri(app: WebApp): string | null {
  const layout = appLayoutFor(app) ?? getLayout(app.appId, {
    manifestId: app.manifestId,
    source: app.contentSource,
  });
  const scope = {
    manifestId: app.manifestId,
    source: app.contentSource,
  };
  const downloaded = DOWNLOADED_APP_IDENTITIES.get(
    downloadedRegistryKey(app.appId, layout, scope),
  );
  if (
    requiredIconArtifactFor(app) &&
    downloaded?.identity === appDownloadIdentity(app)
  ) {
    return getInstalledIconPath(app.appId, scope);
  }
  const bundled = findBundledApp(
    app.engine,
    app.langCode,
    app.bookSlug,
    app.manifestId,
    app.contentSource,
  );
  return bundled &&
    isBundledCurrentForApp(app, app.manifestId, app.contentSource)
    ? bundledIconUri(bundled)
    : null;
}

// ─── Cache size ───────────────────────────────────────────────────────────────

/**
 * Returns the bytes used by ONE app's cached files.
 *
 * For engine-shared apps this is just the per-language pack
 * (`engineDir/lang/<langCode>/`) — NOT the whole engine dir. The shared
 * core (HTML + JS + assets, ~20 MB for FTM) lives once per engine and is
 * accounted for separately by getEngineCoresSize() so we don't count it
 * N times in the per-app total.
 *
 * For apps without a registered engine layout this is the legacy per-app dir size.
 */
export async function getCachedAppSize(appId: number): Promise<number> {
  if (Platform.OS === 'web') return 0;
  const layout = getLayout(appId);
  if (layout) {
    try {
      await isGameCached(appId);
      const installDir =
        DOWNLOADED_APP_IDENTITIES.get(
          downloadedRegistryKey(appId, layout, layoutScope(layout)),
        )
          ?.installDir ?? getEngineDir(layout.engine, layoutScope(layout));
      const langDir = installDir + 'lang/' + layout.langCode;
      const info = await FileSystem.getInfoAsync(langDir, {
        size: true,
      } as FileSystem.InfoOptions);
      if (!info.exists) return 0;
      return (info as { size?: number }).size ?? 0;
    } catch {
      return 0;
    }
  }
  try {
    await isGameCached(appId);
    const dir =
      DOWNLOADED_APP_IDENTITIES.get(downloadedRegistryKey(appId, layout))
        ?.installDir ?? getAppDir(appId);
    const info = await FileSystem.getInfoAsync(dir, {
      size: true,
    } as FileSystem.InfoOptions);
    if (!info.exists) return 0;
    return (info as { size?: number }).size ?? 0;
  } catch {
    return 0;
  }
}

/** Source/layout-aware size lookup used before a staged app is registered. */
export async function getCachedAppSizeForApp(
  app: Pick<
    WebApp,
    'appId' | 'engine' | 'langCode' | 'bookSlug' | 'manifestId' | 'contentSource' | 'zips'
  >,
): Promise<number> {
  if (Platform.OS === 'web') return 0;
  const layout = appLayoutFor(app);
  if (!layout) {
    await isGameCachedCurrent(app);
    const dir =
      DOWNLOADED_APP_IDENTITIES.get(
        downloadedRegistryKey(app.appId, undefined, {
          source: app.contentSource,
          manifestId: app.manifestId,
        }),
      )
        ?.installDir ??
      getAppDir(app.appId, {
        source: app.contentSource,
        manifestId: app.manifestId,
      });
    try {
      const info = await FileSystem.getInfoAsync(dir, {
        size: true,
      } as FileSystem.InfoOptions);
      return info.exists ? ((info as { size?: number }).size ?? 0) : 0;
    } catch {
      return 0;
    }
  }
  try {
    await isGameCachedCurrent(app);
    const installDir =
      DOWNLOADED_APP_IDENTITIES.get(
        downloadedRegistryKey(app.appId, layout),
      )?.installDir ?? getEngineDir(layout.engine, layoutScope(layout));
    const langDir = installDir + 'lang/' + layout.langCode;
    const info = await FileSystem.getInfoAsync(langDir, {
      size: true,
    } as FileSystem.InfoOptions);
    if (!info.exists) return 0;
    return (info as { size?: number }).size ?? 0;
  } catch {
    return 0;
  }
}

/**
 * Returns the total bytes used by all standalone "engine cores" on disk —
 * the shared part of each engine dir (everything outside `lang/`). Each
 * engine's core is shared across every language tile for that engine, so
 * we report it once as a separate line in Settings instead of double-
 * counting it inside every per-app size.
 */
export async function getEngineCoresSize(): Promise<number> {
  if (Platform.OS === 'web') return 0;
  try {
    const root = STANDALONE_ENGINES_DIR;
    const rootInfo = await FileSystem.getInfoAsync(root);
    if (!rootInfo.exists) return 0;
    const entries = await FileSystem.readDirectoryAsync(root);
    const engineDirs: string[] = entries
      .filter((entry) => entry !== SCOPED_STORAGE_DIR.slice(0, -1))
      .map((engine) => root + engine + '/');
    const scopedRoot = root + SCOPED_STORAGE_DIR;
    for (const source of await FileSystem.readDirectoryAsync(scopedRoot).catch(
      () => [],
    )) {
      const sourceRoot = scopedRoot + source + '/';
      for (const manifest of await FileSystem.readDirectoryAsync(
        sourceRoot,
      ).catch(() => [])) {
        const manifestRoot = sourceRoot + manifest + '/';
        for (const engine of await FileSystem.readDirectoryAsync(
          manifestRoot,
        ).catch(() => [])) {
          engineDirs.push(manifestRoot + engine + '/');
        }
      }
    }
    let total = 0;
    for (const engineDir of engineDirs) {
      const engineInfo = await FileSystem.getInfoAsync(engineDir, {
        size: true,
      } as FileSystem.InfoOptions);
      if (!engineInfo.exists) continue;
      const engineSize = (engineInfo as { size?: number }).size ?? 0;
      // Subtract every per-language pack so what's left is just the core.
      const langRoot = engineDir + 'lang/';
      const langRootInfo = await FileSystem.getInfoAsync(langRoot, {
        size: true,
      } as FileSystem.InfoOptions);
      const langSize =
        langRootInfo.exists ? ((langRootInfo as { size?: number }).size ?? 0) : 0;
      total += Math.max(0, engineSize - langSize);
    }
    return total;
  } catch {
    return 0;
  }
}

// ─── Cache deletion ───────────────────────────────────────────────────────────

/**
 * Delete the locally-cached files for a single game.
 *
 * For non-standalone apps: deletes the entire per-app directory.
 *
 * For standalone-bundled apps: deletes only the per-language complete marker
 * and the language sub-directory (`lang/<langCode>/`). If no other language
 * markers remain for the same engine, the entire engine dir (including the
 * shared core) is wiped too. This keeps the shared core in place when at
 * least one other language is still installed.
 */
export async function deleteCachedApp(
  appId: number,
  {
    preserveSharedLanguageFiles = false,
    layoutOverride,
    scopeOverride,
  }: {
    preserveSharedLanguageFiles?: boolean;
    layoutOverride?: AppLayout;
    scopeOverride?: ContentScope;
  } = {},
): Promise<void> {
  if (Platform.OS === 'web') return;
  const registeredLayout = scopeOverride
    ? getLayout(appId, scopeOverride)
    : getLayout(appId);
  const layout = layoutOverride ?? registeredLayout;
  const scope = scopeOverride ?? layoutScope(layout);
  forgetDownloadedLocation(appId, layout, scope);
  try {
    if (!layout) {
      for (const candidate of markerCandidatesForLayout(appId, undefined, scope)) {
        const info = await FileSystem.getInfoAsync(candidate.markerPath);
        if (!info.exists) continue;
        let marker = '';
        try {
          marker = await FileSystem.readAsStringAsync(candidate.markerPath, {
            encoding: FileSystem.EncodingType.UTF8,
          });
        } catch {}
        if (!markerMatchesScope(marker.trim(), scope)) continue;
        await FileSystem.deleteAsync(candidate.installDir, { idempotent: true });
        break;
      }
      return;
    }

    // Engine-shared: select the exact scoped copy, falling back to a matching
    // legacy unscoped marker for upgraded devices.
    let selected = markerCandidatesForLayout(appId, layout, scope)[0];
    for (const candidate of markerCandidatesForLayout(appId, layout, scope)) {
      const info = await FileSystem.getInfoAsync(candidate.markerPath);
      if (!info.exists) continue;
      let marker = '';
      try {
        marker = await FileSystem.readAsStringAsync(candidate.markerPath, {
          encoding: FileSystem.EncodingType.UTF8,
        });
      } catch {}
      if (!markerMatchesScope(marker.trim(), scope)) continue;
      selected = candidate;
      break;
    }
    const engineDir = selected.installDir;
    await FileSystem.deleteAsync(selected.markerPath, {
      idempotent: true,
    });
    await FileSystem.deleteAsync(getAppDir(appId, scope), {
      idempotent: true,
    });
    // Multiple book tiles can share one engine/language directory. Removing
    // one manifest entry must not break a retained sibling; its now-orphaned
    // bytes are reclaimed later when the final owner leaves.
    if (preserveSharedLanguageFiles) return;
    await FileSystem.deleteAsync(engineDir + 'lang/' + layout.langCode, {
      idempotent: true,
    });

    // If no other completion marker remains in THIS provenance directory,
    // drop the whole engine dir (including its source-scoped core).
    const entries = await FileSystem.readDirectoryAsync(engineDir).catch(() => []);
    const anySiblingCached = entries.some((entry) =>
      entry.startsWith(COMPLETE_MARKER + '.'),
    );
    if (!anySiblingCached) {
      await FileSystem.deleteAsync(engineDir, { idempotent: true });
    }
  } catch {}
}

// ─── Orphan sweep ─────────────────────────────────────────────────────────────

/**
 * Delete cr-offline/ content that NO current manifest references any more.
 *
 * Task #151's reconciliation can only delete apps still present in the
 * in-memory app list; an app pulled from BOTH the language manifest and the
 * global manifest before this device ever refreshed has no reconciliation
 * candidate, so its directories linger forever. This sweep enumerates what is
 * actually on disk and removes anything the given referenced app list does
 * not mention:
 *
 *   • legacy per-app dirs (`cr-offline/apps/<appId>/`) whose appId is unknown;
 *   • whole engine dirs (`cr-offline/engines/<engine>/`) for engines no
 *     manifest lists at all;
 *   • per-language packs (`<engine>/lang/<code>/`) for languages no longer
 *     listed for that engine;
 *   • per-(engine,lang[,book]) complete markers whose suffix is unreferenced.
 *
 * The shared engine core is kept whenever the engine itself is still
 * referenced (a referenced language may re-download on top of it).
 *
 * SAFETY: callers must only invoke this with a FRESH-from-network referenced
 * list (global manifest ∪ active language manifests). Never call it in
 * Server-Free Mode, offline, or from cached manifests — deleting based on a
 * stale list would wipe valid content. An empty list is refused outright.
 *
 * Returns the number of filesystem entries deleted.
 */
export async function sweepOrphanedContent(
  referencedApps: (
    Pick<WebApp, 'appId'> & {
      engine?: string;
      langCode?: string;
      bookSlug?: string | null;
      manifestId?: string;
      contentSource?: 'PUBLIC' | 'CMS';
    }
  )[],
): Promise<number> {
  if (Platform.OS === 'web') return 0;
  if (!referencedApps || referencedApps.length === 0) return 0;

  const appIds = new Set<number>();
  const engines = new Set<string>();
  const engineLangs = new Set<string>(); // `${engine}|${langCode}`
  const scopedAppDirs = new Set<string>();
  const scopedEngineDirs = new Set<string>();
  const scopedEngineLangs = new Map<string, Set<string>>();
  for (const a of referencedApps) {
    appIds.add(a.appId);
    if (a.engine && a.langCode) {
      engines.add(a.engine);
      engineLangs.add(a.engine + '|' + a.langCode);
      if (a.contentSource) {
        const engineDir = getEngineDir(a.engine, {
          source: a.contentSource,
          manifestId: a.manifestId,
        });
        scopedEngineDirs.add(engineDir);
        const languages = scopedEngineLangs.get(engineDir) ?? new Set<string>();
        languages.add(a.langCode);
        scopedEngineLangs.set(engineDir, languages);
      }
    }
    // Engine-shared games also own this root for their installed icon.
    if (a.contentSource) {
      scopedAppDirs.add(
        getAppDir(a.appId, {
          source: a.contentSource,
          manifestId: a.manifestId,
        }),
      );
    }
  }

  let deleted = 0;
  const safeDelete = async (path: string) => {
    try {
      await FileSystem.deleteAsync(path, { idempotent: true });
      deleted++;
      console.log('[OrphanSweep] deleted', path.replace(FileSystem.documentDirectory ?? '', ''));
    } catch (e) {
      console.warn('[OrphanSweep] delete failed', path, e);
    }
  };
  const listDir = async (dir: string): Promise<string[]> => {
    try {
      const info = await FileSystem.getInfoAsync(dir);
      if (!info.exists) return [];
      return await FileSystem.readDirectoryAsync(dir);
    } catch {
      return [];
    }
  };

  const sweepEngineDir = async (
    engineDir: string,
    retainedLanguages: ReadonlySet<string>,
  ) => {
    for (const code of await listDir(engineDir + 'lang/')) {
      if (!retainedLanguages.has(code)) {
        await safeDelete(engineDir + 'lang/' + code);
      }
    }
    const markerPrefix = COMPLETE_MARKER + '.';
    for (const entry of await listDir(engineDir)) {
      if (!entry.startsWith(markerPrefix)) continue;
      const suffix = entry.slice(markerPrefix.length);
      if (!suffix) continue;
      const langPart = suffix.split('.').pop() ?? suffix;
      if (!retainedLanguages.has(langPart)) {
        await safeDelete(engineDir + entry);
      }
    }
  };

  // Legacy per-app dirs: cr-offline/apps/<appId>/
  for (const entry of await listDir(OFFLINE_GAMES_DIR)) {
    const id = Number(entry);
    if (!Number.isInteger(id)) continue; // includes the scoped-storage root
    if (!appIds.has(id)) {
      forgetAllDownloadedLocations(id);
      await safeDelete(OFFLINE_GAMES_DIR + entry);
    }
  }

  // Scoped non-engine apps: apps/_scoped/<source>/<manifest>/<appId>/.
  const scopedAppsRoot = OFFLINE_GAMES_DIR + SCOPED_STORAGE_DIR;
  for (const source of await listDir(scopedAppsRoot)) {
    const sourceRoot = scopedAppsRoot + source + '/';
    for (const manifest of await listDir(sourceRoot)) {
      const manifestRoot = sourceRoot + manifest + '/';
      for (const appEntry of await listDir(manifestRoot)) {
        const appDir = manifestRoot + appEntry + '/';
        if (!scopedAppDirs.has(appDir)) await safeDelete(appDir);
      }
    }
  }

  // Legacy engine-shared dirs: cr-offline/engines/<engine>/.
  for (const engine of await listDir(STANDALONE_ENGINES_DIR)) {
    if (engine === SCOPED_STORAGE_DIR.slice(0, -1)) continue;
    const engineDir = STANDALONE_ENGINES_DIR + engine + '/';
    if (!engines.has(engine)) {
      await safeDelete(STANDALONE_ENGINES_DIR + engine);
      continue;
    }
    await sweepEngineDir(
      engineDir,
      new Set(
        [...engineLangs]
          .filter((key) => key.startsWith(engine + '|'))
          .map((key) => key.slice(engine.length + 1)),
      ),
    );
  }

  // Scoped engine dirs:
  // cr-offline/engines/_scoped/<source>/<manifest>/<engine>/.
  const scopedEnginesRoot = STANDALONE_ENGINES_DIR + SCOPED_STORAGE_DIR;
  for (const source of await listDir(scopedEnginesRoot)) {
    const sourceRoot = scopedEnginesRoot + source + '/';
    for (const manifest of await listDir(sourceRoot)) {
      const manifestRoot = sourceRoot + manifest + '/';
      for (const engine of await listDir(manifestRoot)) {
        const engineDir = manifestRoot + engine + '/';
        if (!scopedEngineDirs.has(engineDir)) {
          await safeDelete(engineDir);
          continue;
        }
        await sweepEngineDir(
          engineDir,
          scopedEngineLangs.get(engineDir) ?? new Set<string>(),
        );
      }
    }
  }

  return deleted;
}

// ─── Download + extract from the container backend ───────────────────────────

/**
 * Which half of the download/extract work to run. Splitting them lets the
 * onboarding wizard fetch ZIPs (network, off-thread) behind the journey and
 * defer the CPU-heavy decompression to the dedicated "Finish setup" screen.
 */
export type ContentPhase = 'both' | 'download' | 'extract';
