/**
 * Bundled (pre-loaded) content resolver.
 *
 * The build bakes selected languages' content into the Android APK's native
 * assets (see scripts/bake-bundled-content.ts + plugins/withBundledContent.js):
 *
 *   android/app/src/main/assets/cr-bundled/engines/<engine>/…
 *
 * with a Metro-importable index at assets/bundled-content/index.json that
 * says which (engine, langCode, bookSlug) tuples were baked and from which
 * pack ids.
 *
 * Readiness rule: an app is playable offline when its content is either
 * downloaded into cr-offline/ (preferred — it can be newer) OR baked into
 * the APK. The WebView loads bundled content zero-copy via
 * file:///android_asset/… — nothing is ever copied out of the APK.
 *
 * Bundled content only exists in real Android builds — Expo Go's APK does
 * not carry our assets, and iOS/web builds are out of scope — so everything
 * here is gated on isBundledPlatform().
 */
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import type { WebApp } from './types';
import { isServerFreeMode } from './serverFreeMode';
import type {
  BucketSource,
  BundledManifestMeta,
  PreloadedManifestRole,
} from './bakerConfig';
import bundledIndex from '../assets/bundled-content/index.json';
import {
  iconArtifactFor,
  iconArtifactSignature,
} from './iconArtifacts';
import type { IconArtifact } from './types';

// Re-export for convenience — callers that only need the type don't have to
// import from bakerConfig directly.
export type { BucketSource } from './bakerConfig';
export type { BundledManifestMeta } from './bakerConfig';

export interface BundledApp {
  appId: number;
  engine: string;
  langCode: string;
  bookSlug: string | null;
  language: string;
  title: string;
  appUrl?: string;
  appIconUrl?: string;
  iconArtifact?: IconArtifact;
  icon?: IconArtifact;
  /** APK-relative icon object emitted by the bundled-content baker. */
  iconPath?: string;
  bundledIconPath?: string;
  languageInEnglishName?: string;
  user_type?: 'child' | 'parent' | 'both';
  orientation?: 'portrait' | 'landscape' | 'auto';
  cacheable?: boolean;
  development?: boolean;
  packIds: string[];
  zips?: { name: string; packId: string }[];
  /**
   * Id of the static manifest this app was harvested from at bake time.
   * Present on apps baked after task-198; absent on older bakes.
   */
  manifestId?: string;
  /**
   * Source bucket used to download this app's packs ('PUBLIC' | 'CMS').
   * Present on apps baked after task-198; absent on older bakes.
   */
  source?: BucketSource;
}

interface BundledIndex {
  generatedAt: string;
  languages: string[];
  /** Source-manifest provenance entries written by the baker. May be absent in
   *  older index files — treated as empty. */
  manifests?: BundledManifestMeta[];
  engines: Record<string, { corePackId: string | null }>;
  apps: BundledApp[];
}

const INDEX = bundledIndex as unknown as BundledIndex;

/** WebView-loadable base for content baked into the APK's native assets. */
export const BUNDLED_ASSET_BASE = 'file:///android_asset/cr-bundled/engines/';
export const BUNDLED_ICON_BASE = 'file:///android_asset/cr-bundled/';

const isExpoGo = Constants.executionEnvironment === 'storeClient';

/** True when this runtime can actually serve APK-baked assets. */
export function isBundledPlatform(): boolean {
  return Platform.OS === 'android' && !isExpoGo;
}

function key(engine: string, langCode: string, bookSlug?: string | null): string {
  return `${engine}\u0000${langCode}\u0000${bookSlug ?? ''}`;
}

const BY_LAYOUT = new Map<string, BundledApp[]>();
for (const a of INDEX.apps ?? []) {
  const layoutKey = key(a.engine, a.langCode, a.bookSlug);
  const entries = BY_LAYOUT.get(layoutKey) ?? [];
  entries.push(a);
  BY_LAYOUT.set(layoutKey, entries);
}

/** Bundled entry for an (engine, langCode, bookSlug) layout, or null. */
export function findBundledApp(
  engine: string | undefined,
  langCode: string | undefined,
  bookSlug?: string | null,
  manifestId?: string | null,
  source?: BucketSource | null,
): BundledApp | null {
  return findBundledForApp(
    { engine, langCode, bookSlug },
    manifestId,
    source,
  );
}

/**
 * Bundled entry for a manifest app, or null. When manifestId is supplied,
 * provenance must match. Older indexes without provenance retain the layout
 * fallback for backwards compatibility.
 */
export function findBundledForApp(app: {
  engine?: string;
  langCode?: string;
  bookSlug?: string | null;
}, manifestId?: string | null, source?: BucketSource | null): BundledApp | null {
  if (!isBundledPlatform() || !app.engine || !app.langCode) return null;
  const entries = BY_LAYOUT.get(key(app.engine, app.langCode, app.bookSlug)) ?? [];
  if (!manifestId && !source) return entries[0] ?? null;
  return (
    entries.find(
      (entry) =>
        (!manifestId || entry.manifestId === manifestId) &&
        (!source || entry.source === source),
    ) ??
    (entries.every((entry) => !entry.manifestId && !entry.source)
      ? entries[0] ?? null
      : null)
  );
}

/**
 * True when the bundled copy of this app is CURRENT with respect to the
 * manifest — i.e. every pack the manifest wants (by packId) was baked in.
 * Used to skip the download for pre-loaded languages; when the CMS ships a
 * newer pack the ids differ and the normal download path takes over.
 *
 * Manifest entries without packIds (e.g. the offline bundled games-index
 * fallback) can't be version-compared — treat the bundled copy as current,
 * since no download could succeed offline anyway.
 */
export function isBundledCurrentForApp(
  app: WebApp,
  manifestId?: string | null,
  source?: BucketSource | null,
): boolean {
  const bundled = findBundledForApp(
    app,
    manifestId ?? app.manifestId,
    source ?? app.contentSource,
  );
  if (!bundled) return false;
  // Server-Free Mode: bundled APK content is authoritative — no staleness
  // comparison against a server manifest (which is never fetched anyway).
  const wantedIcon = iconArtifactSignature(app);
  const bundledIcon = iconArtifactSignature({
    appIconUrl: bundled.appIconUrl ?? '',
    iconArtifact: bundled.iconArtifact ?? bundled.icon,
  });
  // An icon-bearing manifest is complete only when the exact icon was baked.
  // Older indexes have no iconPath and are intentionally treated as stale.
  if (
    wantedIcon &&
    (!bundledIconUri(bundled) || bundledIcon !== wantedIcon)
  ) {
    return false;
  }
  if (isServerFreeMode()) return true;
  const wanted = (app.zips ?? []).map((z) => z.packId).filter((p): p is string => !!p);
  if (wanted.length === 0) return true;
  return wanted.every((p) => bundled.packIds.includes(p));
}

/** Zero-copy URI for a baked icon, or null for old bundles without one. */
export function bundledIconUri(app: BundledApp): string | null {
  const path = app.iconPath || app.bundledIconPath || iconArtifactFor({
    appIconUrl: app.appIconUrl ?? '',
    iconArtifact: app.iconArtifact ?? app.icon,
  })?.bundledPath;
  if (!path) return null;
  if (path.startsWith('file://')) return path;
  return BUNDLED_ICON_BASE + path.replace(/^\/+/, '');
}

/**
 * file:///android_asset/… URI for a bundled app, preserving the original
 * appUrl query params (cr_lang, cr_book, …) exactly like buildLocalUri.
 */
export function buildBundledUri(engine: string, appUrl: string, crUserId?: string): string {
  let uri = BUNDLED_ASSET_BASE + engine + '/index.html';
  try {
    const original = new URL(appUrl);
    if (crUserId) original.searchParams.set('cr_user_id', crUserId);
    const qs = original.searchParams.toString();
    if (qs) uri += '?' + qs;
  } catch {}
  return uri;
}

/**
 * Prune stale offline-fallback (games-index) entries for languages that were
 * baked into this APK. The bundled-content index is generated from the live
 * CMS manifest at build time, so for its languages it is FRESHER than the
 * games-index snapshot: a cacheable app listed in the games-index but absent
 * from the bake was demoted/removed in the CMS after the games-index was last
 * regenerated. Keeping such ghosts would (a) show apps that can never load
 * offline and (b) fail the isLanguageFullyBundled() check, stranding a
 * fully-preloaded build on the onboarding online-gate.
 *
 * Only applies to the bundled fallback manifest — a manifest fetched from the
 * server is authoritative and must never be pruned (new apps that are not
 * baked are simply downloaded). Non-cacheable apps are kept: they are
 * online-only and never baked by design.
 */
export function pruneStaleBundledFallbackApps(apps: WebApp[]): WebApp[] {
  if (!isBundledPlatform()) return apps;
  const bakedLanguages = new Set(INDEX.languages ?? []);
  if (bakedLanguages.size === 0) return apps;
  return apps.filter(
    (a) =>
      !bakedLanguages.has(a.language) ||
      (a.cacheable ?? true) === false ||
      findBundledForApp(a) != null,
  );
}

/**
 * True when EVERY cacheable app of `language` in the given manifest slice is
 * baked into the APK — onboarding can then complete fully offline for it.
 */
export function isLanguageFullyBundled(language: string, webApps: WebApp[]): boolean {
  if (!isBundledPlatform()) return false;
  if (!INDEX.languages?.includes(language)) return false;
  const apps = webApps.filter((a) => a.language === language && (a.cacheable ?? true));
  if (apps.length === 0) return false;
  return apps.every((a) => isBundledCurrentForApp(a));
}

/**
 * Source-manifest provenance entries from the baked index.
 * Returns an empty array for older index files that predate the `manifests`
 * field — callers should treat an empty result as "no provenance data".
 */
export function getBundledManifests(): BundledManifestMeta[] {
  return (INDEX.manifests ?? []) as BundledManifestMeta[];
}

/** APK-backed manifests selectable for the active content bucket. */
export function getBundledManifestsForSource(
  source: BucketSource,
): BundledManifestMeta[] {
  if (!isBundledPlatform()) return [];
  return getBundledManifests().filter((manifest) => manifest.source === source);
}

/** The exact baked manifest assigned to a build-time slot, when present. */
export function getBundledManifestForRole(
  role: PreloadedManifestRole,
  source: BucketSource,
): BundledManifestMeta | null {
  return (
    getBundledManifestsForSource(source).find((manifest) =>
      manifest.roles?.includes(role),
    ) ?? null
  );
}

/**
 * Returns the source bucket ('PUBLIC' | 'CMS' | null) that the baker used
 * for a given manifest id. Returns null when the id is not found in the
 * baked index (e.g. older index without provenance data).
 */
export function getBundledManifestSource(manifestId: string): BucketSource | null {
  const entry = (INDEX.manifests ?? []).find((m) => m.id === manifestId);
  return entry?.source ?? null;
}

/**
 * Returns every bundled app entry that was baked from the given manifest id.
 * Useful for runtime identification of which content came from which manifest.
 * Returns an empty array when no apps match (unknown manifestId or older index).
 */
export function getBundledAppsForManifest(
  manifestId: string,
  source?: BucketSource,
): BundledApp[] {
  return (INDEX.apps ?? []).filter(
    (app) =>
      app.manifestId === manifestId &&
      (!source || app.source === source),
  );
}

/**
 * Reconstruct the exact manifest document from baked metadata. No listing or
 * static-manifest request is needed, so these choices remain usable offline.
 */
export function getBundledWebAppsForManifest(
  manifestId: string,
  source: BucketSource,
): WebApp[] {
  if (!isBundledPlatform()) return [];
  return getBundledAppsForManifest(manifestId, source).map((app) => ({
    appId: app.appId,
    title: app.title,
    language: app.language,
    appUrl: app.appUrl ?? '',
    appIconUrl: app.appIconUrl ?? '',
    iconArtifact: app.iconArtifact ?? app.icon,
    languageInEnglishName: app.languageInEnglishName ?? app.language,
    user_type: app.user_type,
    orientation: app.orientation,
    cacheable: app.cacheable ?? true,
    engine: app.engine,
    langCode: app.langCode,
    bookSlug: app.bookSlug,
    development: app.development,
    manifestId,
    contentSource: source,
    zips:
      app.zips?.map((zip) => ({
        name: zip.name,
        url: '',
        packId: zip.packId,
      })) ??
      app.packIds.map((packId, index) => ({
        name: index === 0 ? 'core' : `pack-${index}`,
        url: '',
        packId,
      })),
  }));
}
