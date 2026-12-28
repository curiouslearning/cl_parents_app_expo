/**
 * Build-time content baker — pre-loads curated manifest content into Android.
 *
 * Reads the primary, secondary, and additional preload manifest roles from the
 * build's preload config: the file named in CR_PRELOAD_CONFIG, else
 * defaultLanguages.config.json (the Play build, which preloads nothing). Each
 * entry selects PUBLIC or CMS and is fetched exclusively from that static
 * bucket. For every cacheable app in a preloaded manifest it downloads the
 * engine core pack + per-language pack files (per-file pack API) into:
 *
 *   bundled-content/engines/<engine>/<file path>     (generated, not in git)
 *
 * mirroring EXACTLY the on-device cr-offline layout (all packs extract flat
 * into the engine dir; lang packs carry lang/<code>/… paths). The engine's
 * index.html gets the same build-time HTML patch (patchGameHtml) the device
 * applies after extraction, so the WebView can load it zero-copy from
 * file:///android_asset/cr-bundled/engines/<engine>/index.html.
 *
 * Also writes a Metro-importable index at assets/bundled-content/index.json
 * consumed by lib/bundledContent.ts: which (engine, langCode) pairs are
 * bundled and which pack ids they were baked from (feeds the update check).
 *
 * With nothing to preload it writes the empty index and an empty tree.
 *
 * plugins/withBundledContent.js runs this at every Android prebuild and copies
 * the result into the APK's assets, so it is rarely run by hand.
 *
 * Usage:  npx tsx scripts/bake-bundled-content.ts
 */
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { patchGameHtml } from '../lib/htmlPatch';
import { commitStagedBake } from '../lib/bakerCommit';
import {
  type BundledIndex,
  type HarvestedApp,
  type ListingManifestEntry,
  type PackFetchOp,
  assertNoBakeOutputCollisions,
  baseUrlForSource,
  bundledIconAssetPath,
  buildPackFetchPlan,
  emptyBundledIndex,
  flattenPreloadedManifestConfig,
  harvestBakeableApps,
  parsePreloadedManifestConfig,
  preloadConfigFile,
  resolveManifestEntry,
  unionResolvedManifestEntries,
} from '../lib/bakerConfig';

const ROOT = path.resolve(__dirname, '..');
const CMS_BASE_URL = (
  process.env.BAKE_CMS_BASE_URL ||
  process.env.BAKE_BASE_URL ||
  process.env.EXPO_PUBLIC_CMS_BUCKET_BASE_URL ||
  'http://localhost:5000'
).replace(/\/+$/, '');
const PUBLIC_BASE_URL = (
  process.env.BAKE_PUBLIC_BASE_URL ||
  process.env.EXPO_PUBLIC_PUBLIC_BUCKET_BASE_URL ||
  CMS_BASE_URL
).replace(/\/+$/, '');
/** Files of one pack fetched at the same time. */
const PARALLEL_DOWNLOADS = 8;
const BUNDLED_ROOT = path.join(ROOT, 'bundled-content');
const STAGING_ROOT = path.join(ROOT, '.bundled-content-staging');
const OUT_DIR = path.join(STAGING_ROOT, 'engines');
const INDEX_PATH = path.join(ROOT, 'assets', 'bundled-content', 'index.json');
const CONFIG_FILE = preloadConfigFile(process.env);
const CONFIG_PATH = path.resolve(ROOT, CONFIG_FILE);

// ─── Fetch helpers ─────────────────────────────────────────────────────────────

async function fetchJson<T>(url: string, label: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url);
  } catch {
    throw new Error(`${label} request failed`);
  }
  if (!res.ok) throw new Error(`${label} → HTTP ${res.status}`);
  return (await res.json()) as T;
}

async function fetchBuffer(url: string, label: string): Promise<Buffer> {
  let res: Response;
  try {
    res = await fetch(url);
  } catch {
    throw new Error(`${label} request failed`);
  }
  if (!res.ok) throw new Error(`${label} → HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

// ─── Pack download ─────────────────────────────────────────────────────────────

interface PackManifest {
  itemId: string;
  indexRel?: string;
  files: { path: string; size: number }[];
}

function resolvePackPath(engineDir: string, relativePath: string, label: string): string {
  if (!relativePath || path.isAbsolute(relativePath)) {
    throw new Error(`${label} has an invalid absolute or empty path`);
  }
  const dest = path.resolve(engineDir, relativePath);
  if (!dest.startsWith(engineDir + path.sep)) {
    throw new Error(`${label} escapes the engine output directory`);
  }
  return dest;
}

async function downloadPack(
  op: PackFetchOp,
  baseUrl: string,
  writtenPaths: Map<string, string>,
): Promise<PackManifest> {
  const { packId, engine, isCore } = op;
  const manifest = await fetchJson<PackManifest>(
    `${baseUrl}/static/packs/${encodeURIComponent(packId)}/manifest.json`,
    `Pack ${packId} manifest`,
  );
  const engineDir = path.join(OUT_DIR, engine);
  if (manifest.itemId !== packId) {
    throw new Error(`Pack ${packId} manifest identifies itself as ${manifest.itemId}`);
  }
  if (!Array.isArray(manifest.files) || manifest.files.length === 0) {
    throw new Error(`Pack ${packId} has no files`);
  }

  const packPaths = new Set<string>();
  const plannedFiles = manifest.files.map((f) => {
    if (!Number.isSafeInteger(f.size) || f.size < 0) {
      throw new Error(`Pack ${packId} has an invalid size for ${f.path}`);
    }
    const dest = resolvePackPath(engineDir, f.path, `Pack ${packId} file ${f.path}`);
    const outputKey = path.relative(OUT_DIR, dest);
    if (packPaths.has(outputKey)) {
      throw new Error(`Pack ${packId} contains duplicate output path ${f.path}`);
    }
    packPaths.add(outputKey);
    const previousPack = writtenPaths.get(outputKey);
    if (previousPack && previousPack !== packId) {
      throw new Error(
        `Packs ${previousPack} and ${packId} collide at output path ${outputKey}`,
      );
    }
    return { ...f, dest, outputKey };
  });

  if (isCore && !manifest.indexRel) {
    throw new Error(`Core pack ${packId} has no indexRel entry point`);
  }

  let done = 0;
  const fetchFile = async (f: (typeof plannedFiles)[number]) => {
    fs.mkdirSync(path.dirname(f.dest), { recursive: true });
    const encoded = f.path.split('/').map(encodeURIComponent).join('/');
    const buf = await fetchBuffer(
      `${baseUrl}/static/packs/${encodeURIComponent(packId)}/files/${encoded}`,
      `Pack ${packId} file ${f.path}`,
    );
    if (buf.length !== f.size) {
      throw new Error(
        `Pack ${packId} file ${f.path} size mismatch: expected ${f.size}, received ${buf.length}`,
      );
    }
    fs.writeFileSync(f.dest, buf);
    writtenPaths.set(f.outputKey, packId);
    done++;
    if (done % 200 === 0) {
      console.log(`  [${engine}] ${done}/${manifest.files.length} files…`);
    }
  };
  for (let i = 0; i < plannedFiles.length; i += PARALLEL_DOWNLOADS) {
    await Promise.all(plannedFiles.slice(i, i + PARALLEL_DOWNLOADS).map(fetchFile));
  }
  if (isCore && manifest.indexRel) {
    const indexPath = resolvePackPath(
      engineDir,
      manifest.indexRel,
      `Core pack ${packId} indexRel`,
    );
    if (!fs.existsSync(indexPath)) {
      throw new Error(`Core pack ${packId} entry point ${manifest.indexRel} is missing`);
    }
    const html = fs.readFileSync(indexPath, 'utf8');
    fs.writeFileSync(indexPath, patchGameHtml(html), 'utf8');
    console.log(`  [${engine}] patched ${manifest.indexRel}`);
  }
  console.log(`  [${engine}] pack ${packId}: ${manifest.files.length} files`);
  return manifest;
}

async function downloadIcon(app: HarvestedApp, baseUrl: string): Promise<string> {
  const icon = app.iconArtifact!;
  let relative: string;
  try {
    relative = bundledIconAssetPath(app.source, app.manifestId, icon);
  } catch (error) {
    throw new Error(
      `Manifest ${app.manifestId} app ${app.appId}: ${(error as Error).message}`,
    );
  }
  const iconUrl = new URL(icon.url, `${baseUrl}/`);
  // Static JSON may contain the publisher's canonical absolute host. Re-root
  // its object path onto the manifest's selected PUBLIC/CMS source, exactly as
  // pack fetching does, so mixed-source bakes never cross buckets.
  const sourceIconUrl = new URL(
    `${iconUrl.pathname}${iconUrl.search}`,
    `${baseUrl}/`,
  ).toString();
  const bytes = await fetchBuffer(
    sourceIconUrl,
    `Manifest ${app.manifestId} app ${app.appId} icon`,
  );
  const md5 = crypto.createHash('md5').update(bytes).digest('hex');
  if (bytes.length !== icon.size || md5 !== icon.md5.toLowerCase()) {
    throw new Error(
      `Manifest ${app.manifestId} app ${app.appId} icon size/digest mismatch`,
    );
  }
  // appId is intentionally absent: two manifests may use the same numeric id
  // for different content. Source + manifest + immutable icon identity scopes
  // every native asset to its provenance.
  const dest = path.join(STAGING_ROOT, relative);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, bytes);
  return `file:///android_asset/cr-bundled/${relative}`;
}

// ─── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  const rawConfig = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')) as unknown;
  // Parse and validate every role upfront so malformed config fails before I/O.
  const preloaded = flattenPreloadedManifestConfig(
    parsePreloadedManifestConfig(rawConfig),
  );
  const selectedBaseUrls = new Set(
    preloaded.map((entry) => baseUrlForSource(entry.source, PUBLIC_BASE_URL, CMS_BASE_URL)),
  );

  // Build into staging. A failed fetch/validation must never erase the last
  // known-good APK asset tree.
  fs.rmSync(STAGING_ROOT, { recursive: true, force: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const index: BundledIndex = emptyBundledIndex();

  if (preloaded.length === 0) {
    console.log(`${CONFIG_FILE}: no language to preload, writing the empty index.`);
  } else {
    console.log(`Preloading from ${CONFIG_FILE}`);
    index.generatedAt = new Date().toISOString();
    // Legacy single-origin metadata. Per-manifest/app `source` is canonical for
    // mixed-source bakes, where no one URL can truthfully describe the output.
    if (selectedBaseUrls.size === 1) index.baseUrl = Array.from(selectedBaseUrls)[0];

    // Harvest bakeable apps from every configured manifest. Each HarvestedApp
    // carries its own manifestId + source so the baker never consults a shared
    // appId→source map — duplicate appIds across manifests are handled correctly
    // because each app object carries its own provenance.
    const harvestedApps: HarvestedApp[] = [];

    const resolvedSelections = [];
    for (const selected of preloaded) {
      const baseUrl = baseUrlForSource(selected.source, PUBLIC_BASE_URL, CMS_BASE_URL);
      const listing = await fetchJson<{ manifests: ListingManifestEntry[] }>(
        `${baseUrl}/static/manifests/index.json`,
        `${selected.source} manifest listing`,
      );
      if (!listing || !Array.isArray(listing.manifests)) {
        throw new Error(`${selected.source} manifest listing is malformed`);
      }
      const m = resolveManifestEntry(selected.manifest, selected.source, listing.manifests);
      resolvedSelections.push({ manifest: m, source: selected.source, roles: selected.roles });
    }

    for (const selected of unionResolvedManifestEntries(resolvedSelections)) {
      const baseUrl = baseUrlForSource(selected.source, PUBLIC_BASE_URL, CMS_BASE_URL);
      const m = selected.manifest;
      const doc = await fetchJson<{ web_apps: {
        appId: number; engine?: string; langCode?: string; bookSlug?: string | null;
        title: string; appUrl?: string; appIconUrl?: string;
        iconArtifact?: import('../lib/bakerConfig').ManifestIconMetadata;
        language: string; languageInEnglishName?: string;
        user_type?: string; orientation?: string;
        cacheable?: boolean; development?: boolean;
        zips?: { name: string; url: string; size?: number; packId?: string }[];
      }[] }>(
        `${baseUrl}/static/manifests/${encodeURIComponent(m.id)}.json`,
        `${selected.source} manifest ${m.id}`,
      );
      if (!doc || !Array.isArray(doc.web_apps)) {
        throw new Error(`${selected.source} manifest ${m.id} is malformed`);
      }
      const docApps = doc.web_apps;
      if (docApps.length === 0) throw new Error(`Manifest "${m.name}" has no apps`);
      for (const [appIndex, app] of docApps.entries()) {
        const label = `Manifest "${m.name}" app ${appIndex}`;
        if (
          !app ||
          !Number.isSafeInteger(app.appId) ||
          typeof app.title !== 'string' ||
          !app.title ||
          typeof app.language !== 'string' ||
          !app.language ||
          typeof app.appUrl !== 'string' ||
          !app.appUrl ||
          typeof app.appIconUrl !== 'string' ||
          !app.appIconUrl ||
          !app.iconArtifact ||
          typeof app.iconArtifact.identity !== 'string' ||
          !app.iconArtifact.identity ||
          typeof app.iconArtifact.url !== 'string' ||
          !app.iconArtifact.url ||
          !Number.isSafeInteger(app.iconArtifact.size) ||
          typeof app.iconArtifact.md5 !== 'string' ||
          !app.iconArtifact.md5 ||
          typeof app.languageInEnglishName !== 'string' ||
          !app.languageInEnglishName ||
          (app.user_type !== undefined && typeof app.user_type !== 'string') ||
          typeof app.orientation !== 'string' ||
          !app.orientation ||
          (app.cacheable !== undefined && typeof app.cacheable !== 'boolean') ||
          (app.development !== undefined && typeof app.development !== 'boolean')
        ) {
          throw new Error(`${label} metadata is malformed or incomplete`);
        }
        if ((app.cacheable ?? true) && (
          typeof app.engine !== 'string' ||
          !app.engine ||
          typeof app.langCode !== 'string' ||
          !app.langCode ||
          !Array.isArray(app.zips) ||
          app.zips.length === 0 ||
          app.zips.some(
            (zip) =>
              !zip ||
              typeof zip.name !== 'string' ||
              !zip.name ||
              typeof zip.packId !== 'string' ||
              !zip.packId,
          )
        )) {
          throw new Error(`${label} bakeable content metadata is malformed or incomplete`);
        }
      }
      index.manifests.push({
        id: m.id,
        name: m.name,
        ...(m.displayName !== undefined ? { displayName: m.displayName } : {}),
        ...(m.langCode !== undefined ? { langCode: m.langCode } : {}),
        type: m.type,
        source: selected.source,
        roles: selected.roles,
      });
      for (const a of docApps) {
        if (!index.languages.includes(a.language)) index.languages.push(a.language);
      }
      // harvestBakeableApps attaches manifestId + source to every returned app.
      const batch = harvestBakeableApps(docApps, m.id, selected.source);
      harvestedApps.push(...batch);
    }

    if (harvestedApps.length === 0) {
      throw new Error(
        `No bakeable apps found for configured preload roles=${JSON.stringify(preloaded)}`,
      );
    }
    assertNoBakeOutputCollisions(harvestedApps);
    console.log(`Baking ${harvestedApps.length} app(s) from ${preloaded.length} manifest(s)`);

    // Build a deduplicated fetch plan (per-source dedup, no cross-source dedup).
    const plan = buildPackFetchPlan(harvestedApps);
    const writtenPaths = new Map<string, string>();
    for (const op of plan) {
      const opBaseUrl = baseUrlForSource(op.source, PUBLIC_BASE_URL, CMS_BASE_URL);
      console.log(`→ fetching pack "${op.packId}" [${op.engine}] from ${op.source}`);
      const packManifest = await downloadPack(op, opBaseUrl, writtenPaths);
      if (op.isCore) {
        // Record the core pack id for this engine (last writer wins if two
        // sources bake the same engine, which is an unusual but valid config).
        index.engines[op.engine] = { corePackId: op.packId };
      }
      // Suppress unused-variable warning — packManifest used implicitly via side-effects.
      void packManifest;
    }

    for (const app of harvestedApps) {
      const engine = app.engine!;
      const appBaseUrl = baseUrlForSource(app.source, PUBLIC_BASE_URL, CMS_BASE_URL);
      const bundledIconUrl = await downloadIcon(app, appBaseUrl);
      if (!index.engines[engine]) index.engines[engine] = { corePackId: null };
      index.apps.push({
        appId: app.appId,
        engine,
        langCode: app.langCode!,
        bookSlug: app.bookSlug ?? null,
        language: app.language,
        title: app.title,
        appUrl: app.appUrl!,
        appIconUrl: app.appIconUrl!,
        iconPath: bundledIconUrl.replace('file:///android_asset/cr-bundled/', ''),
        iconArtifact: {
          ...app.iconArtifact!,
          bundledPath: bundledIconUrl.replace('file:///android_asset/cr-bundled/', ''),
        },
        languageInEnglishName: app.languageInEnglishName!,
        user_type: app.user_type ?? 'child',
        orientation: app.orientation!,
        cacheable: app.cacheable ?? true,
        development: app.development ?? false,
        packIds: (app.zips ?? []).map((z) => z.packId!),
        zips: (app.zips ?? []).map((z) => ({ name: z.name, packId: z.packId! })),
        manifestId: app.manifestId,
        source: app.source,
      });
    }
  }

  commitStagedBake({
    stagedContentRoot: STAGING_ROOT,
    contentRoot: BUNDLED_ROOT,
    indexPath: INDEX_PATH,
    indexContents: JSON.stringify(index, null, 2) + '\n',
  });
  console.log(`Wrote ${INDEX_PATH} (${index.apps.length} apps)`);
}

main().catch((e) => {
  fs.rmSync(STAGING_ROOT, { recursive: true, force: true });
  console.error('bake-bundled-content FAILED:', e);
  process.exit(1);
});
