import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';
import { WebApp, ZipEntry } from './types';
import {
  contentUrl,
  getApiUrl,
  getContentBaseUrlForSource,
  resolveContentUrl,
} from './query-client';
import { isServerFreeMode } from './serverFreeMode';
import { patchGameHtml } from './htmlPatch';
import {
  HttpStatusError,
  isRateLimitError,
  parseRetryAfterMs,
  retryAfterHeader,
  retryDelayMs,
} from './downloadRateLimit';
import {
  joinSimulatedContentRateLimitBarrier,
  logReplacementEvent,
  releaseSimulatedContentRateLimitPeers,
} from './replacementTestHooks';
import {
  AppLayout,
  OfflineProgress,
  appLayoutFor,
  getLayout,
  getEngineDir,
  getAppDir,
  coreMarkerPath,
  STANDALONE_ENGINES_DIR,
  CORE_MARKER,
  writeCompleteMarker,
  packSignatureFor,
  type ContentPhase,
} from './offlineGames';
import { requiredIconArtifactFor } from './iconArtifacts';

/**
 * Per-file content delivery — replaces on-device ZIP extraction for content
 * served by the CMS backend.
 *
 * The server extracts every uploaded ZIP into a per-item "pack" and applies
 * the static rewrites (root-path rewrite in index.html + webpack publicPath
 * fix) at extraction time. The device:
 *
 *   1. fetches the pack manifest (`/api/content/pack/<id>/manifest`) listing
 *      every file with size + md5,
 *   2. downloads the files straight into their final install location via a
 *      small concurrent queue (native `downloadAsync` — no JS-thread
 *      decompression at all), with retries + exponential backoff,
 *   3. is resumable: files already on disk with the manifest's exact size are
 *      skipped, so an interrupted run continues where it left off,
 *   4. verifies each file (size always, md5 at finalize) before the pack is
 *      considered launchable,
 *   5. applies the dynamic HTML patch (`patchGameHtml` — CSP, CR-NetGuard,
 *      SW stub, FTM localStorage seed) to the entry index.html AFTER download
 *      exactly as it did post-unzip, then writes the same completion markers
 *      (`.cr-core-v9` / `.cr-complete-v9.*`) the rest of the app keys off.
 *
 * This is the ONLY delivery path for server/CDN content — the legacy client
 * ZIP+unzip pipeline is gone.
 */

// How many files are fetched in parallel. downloadAsync runs on the native
// networking stack, so this costs no JS-thread CPU — the ceiling exists to
// stay polite to the backend and to keep per-file failure retries cheap.
const DOWNLOAD_CONCURRENCY = 3;
const VERIFY_CONCURRENCY = 6;

// Normal failures get three attempts. A 429 gets two additional attempts and a
// shared cooldown so parallel lanes stop hammering the same origin.
const MAX_ATTEMPTS = 3;
const MAX_RATE_LIMIT_ATTEMPTS = 5;
const REQUEST_SPACING_MS = 150;
let nextContentRequestAt = 0;
let contentRateLimitedUntil = 0;
let contentRateLimitGeneration = 0;
let resumedRateLimitGeneration = 0;
let qaRequestAttemptsRemaining = 0;

/** Minimal AbortSignal shape accepted by the pack downloader. */
export interface PackDownloadAbortSignal {
  readonly aborted: boolean;
  addEventListener?(
    type: 'abort',
    listener: () => void,
    options?: { once?: boolean },
  ): void;
  removeEventListener?(type: 'abort', listener: () => void): void;
}

/** Stable cancellation error used even when the platform throws another error. */
export class PackDownloadAbortError extends Error {
  constructor() {
    super('Pack download aborted');
    this.name = 'AbortError';
  }
}

export function throwIfPackDownloadAborted(
  signal?: PackDownloadAbortSignal,
): void {
  if (signal?.aborted) throw new PackDownloadAbortError();
}

async function waitForContentRequestSlot(
  signal?: PackDownloadAbortSignal,
): Promise<void> {
  // Re-check the shared cooldown after every wait: another lane may receive a
  // 429 while this one is already queued.
  for (;;) {
    throwIfPackDownloadAborted(signal);
    const now = Date.now();
    const scheduled = Math.max(now, nextContentRequestAt, contentRateLimitedUntil);
    nextContentRequestAt = scheduled + REQUEST_SPACING_MS;
    if (scheduled > now) await sleep(scheduled - now, signal);
    if (Date.now() >= contentRateLimitedUntil) {
      if (resumedRateLimitGeneration < contentRateLimitGeneration) {
        resumedRateLimitGeneration = contentRateLimitGeneration;
        logReplacementEvent('content-requests-resumed', {
          generation: contentRateLimitGeneration,
        });
      }
      return;
    }
  }
}

type CooldownAwareHttpError = HttpStatusError & {
  sharedCooldownApplied?: boolean;
};

function noteContentRateLimit(
  error: unknown,
  attempt: number,
  qaLaneCount = 0,
): void {
  const delay = retryDelayMs(error, attempt);
  contentRateLimitedUntil = Math.max(contentRateLimitedUntil, Date.now() + delay);
  contentRateLimitGeneration += 1;
  qaRequestAttemptsRemaining = Math.max(
    qaRequestAttemptsRemaining,
    qaLaneCount,
  );
  logReplacementEvent('content-rate-limit-cooldown', {
    delayMs: delay,
    generation: contentRateLimitGeneration,
  });
  console.warn(`[PackFile] HTTP 429 — pausing content requests for ${delay}ms`);
}

async function beforeContentRequest(
  file: string,
  signal?: PackDownloadAbortSignal,
): Promise<void> {
  await waitForContentRequestSlot(signal);
  const barrier = await joinSimulatedContentRateLimitBarrier(file);
  if (barrier?.role === 'leader') {
    const error = new HttpStatusError(
      429,
      barrier.retryAfterMs,
    ) as CooldownAwareHttpError;
    noteContentRateLimit(error, 0, barrier.files.length);
    error.sharedCooldownApplied = true;
    releaseSimulatedContentRateLimitPeers();
    throw error;
  }
  if (barrier?.role === 'peer') {
    await waitForContentRequestSlot(signal);
  }
  if (qaRequestAttemptsRemaining > 0) {
    qaRequestAttemptsRemaining -= 1;
    logReplacementEvent('content-request-attempt', {
      file,
      generation: contentRateLimitGeneration,
    });
  }
}

export function isPackDownloadAbortError(
  error: unknown,
): error is PackDownloadAbortError {
  return (
    error instanceof PackDownloadAbortError ||
    (error instanceof Error && error.name === 'AbortError')
  );
}

interface PackFile {
  path: string;
  size: number;
  md5: string;
  sha256: string;
}

interface PackManifest {
  itemId: string;
  version: number;
  patchVersion: string;
  indexRel: string;
  files: PackFile[];
  totalBytes: number;
}

export function packFileDownloadFailure(
  packId: string,
  filePath: string,
  packLabel: string,
  source: 'PUBLIC' | 'CMS' | undefined,
  error: unknown,
): Error {
  if (error instanceof HttpStatusError && error.status === 404) {
    return new Error(
      `[PublishedPackMissing/${packLabel}] source="${source ?? 'active'}" pack="${packId}" file="${filePath}" HTTP 404: the published pack manifest references an object that is missing from its content bucket`,
    );
  }
  return new Error(
    `[PackFile/${packLabel}] file="${filePath}" err=${String(error)}`,
  );
}

function packManifestDownloadFailure(
  zip: ZipEntry,
  source: 'PUBLIC' | 'CMS' | undefined,
  url: string,
  error: unknown,
): Error {
  if (error instanceof HttpStatusError && error.status === 404) {
    return new Error(
      `[PublishedPackManifestMissing/${zip.name}] source="${source ?? 'active'}" pack="${zip.packId}" url="${url}" HTTP 404: the content bucket does not contain the published pack manifest`,
    );
  }
  return new Error(
    `[PackManifest/${zip.name}] url="${url}" err=${String(error)}`,
  );
}

async function waitFor<T>(
  operation: () => Promise<T>,
  signal?: PackDownloadAbortSignal,
): Promise<T> {
  throwIfPackDownloadAborted(signal);
  try {
    const result = await operation();
    throwIfPackDownloadAborted(signal);
    return result;
  } catch (error) {
    throwIfPackDownloadAborted(signal);
    throw error;
  }
}

function sleep(ms: number, signal?: PackDownloadAbortSignal): Promise<void> {
  throwIfPackDownloadAborted(signal);
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout>;
    const onAbort = () => {
      clearTimeout(timer);
      signal?.removeEventListener?.('abort', onAbort);
      reject(new PackDownloadAbortError());
    };
    timer = setTimeout(() => {
      signal?.removeEventListener?.('abort', onAbort);
      if (signal?.aborted) reject(new PackDownloadAbortError());
      else resolve();
    }, ms);
    signal?.addEventListener?.('abort', onAbort, { once: true });
    // Cover a signal that aborted between the initial check and registration.
    if (signal?.aborted) onAbort();
  });
}

function nativeFetchSignal(
  signal?: PackDownloadAbortSignal,
): AbortSignal | undefined {
  const SignalConstructor = globalThis.AbortSignal;
  return SignalConstructor && signal instanceof SignalConstructor
    ? signal
    : undefined;
}

// Static-first: pack manifests and files come from the pre-built static
// artifacts in the active bucket (CMS or PUBLIC — the "Use CMS bucket"
// developer switch); the legacy dynamic /api routes stay as a fallback for
// servers that haven't materialized static artifacts yet. Whichever source
// served the manifest also serves the files, so a pack is never mixed.
function packManifestUrl(
  packId: string,
  legacy: boolean,
  source?: 'PUBLIC' | 'CMS',
): string {
  if (legacy) {
    return resolveContentUrl(
      `/api/content/pack/${encodeURIComponent(packId)}/manifest`,
      source,
    );
  }
  return contentUrl(
    `static/packs/${encodeURIComponent(packId)}/manifest.json`,
    source,
  );
}

function packFileUrl(
  packId: string,
  rel: string,
  legacy: boolean,
  source?: 'PUBLIC' | 'CMS',
): string {
  const encoded = rel.split('/').map(encodeURIComponent).join('/');
  if (legacy) {
    return resolveContentUrl(
      `/api/content/pack/${encodeURIComponent(packId)}/file/${encoded}`,
      source,
    );
  }
  return contentUrl(
    `static/packs/${encodeURIComponent(packId)}/files/${encoded}`,
    source,
  );
}

/**
 * The legacy `/api/content/pack/...` routes exist only on the CMS server. They
 * are reachable through the content base only when that base IS the server
 * origin (no bucket URL configured). On a bucket or CDN host the path cannot
 * exist, so the fallback is skipped rather than spending retries on it.
 */
export function legacyPackRouteAvailable(source?: 'PUBLIC' | 'CMS'): boolean {
  try {
    return (
      new URL(getContentBaseUrlForSource(source)).origin ===
      new URL(getApiUrl()).origin
    );
  } catch {
    return false;
  }
}

async function fetchPackManifest(
  zip: ZipEntry,
  source?: 'PUBLIC' | 'CMS',
  signal?: PackDownloadAbortSignal,
): Promise<{ manifest: PackManifest; legacy: boolean }> {
  let lastErr: unknown;
  let lastUrl = '';
  const attempts = legacyPackRouteAvailable(source) ? [false, true] : [false];
  for (const legacy of attempts) {
    throwIfPackDownloadAborted(signal);
    const url = packManifestUrl(zip.packId!, legacy, source);
    lastUrl = url;
    for (let attempt = 0; attempt < MAX_RATE_LIMIT_ATTEMPTS; attempt++) {
      throwIfPackDownloadAborted(signal);
      try {
        await waitForContentRequestSlot(signal);
        const res = await waitFor(
          () =>
            fetch(url, {
              // Native AbortSignals cancel fetch itself. A merely signal-like
              // object is still honored by the checks around the await.
              signal: nativeFetchSignal(signal),
            }),
          signal,
        );
        if (!res.ok) {
          throw new HttpStatusError(
            res.status,
            parseRetryAfterMs(retryAfterHeader(res.headers)),
          );
        }
        const json = (await waitFor(() => res.json(), signal)) as PackManifest;
        if (!Array.isArray(json.files) || json.files.length === 0) {
          throw new Error('pack manifest has no files');
        }
        return { manifest: json, legacy };
      } catch (e) {
        if (signal?.aborted || isPackDownloadAbortError(e)) {
          throw new PackDownloadAbortError();
        }
        lastErr = e;
        if (isRateLimitError(e)) {
          noteContentRateLimit(e, attempt);
          continue;
        }
        if (attempt >= MAX_ATTEMPTS - 1) break;
        await sleep(retryDelayMs(e, attempt), signal);
      }
    }
    if (isRateLimitError(lastErr)) throw lastErr;
  }
  throw packManifestDownloadFailure(
    zip,
    source,
    lastUrl,
    lastErr,
  );
}

/** Does `dest` exist with exactly `size` bytes? */
async function hasExactSize(
  dest: string,
  size: number,
  signal?: PackDownloadAbortSignal,
): Promise<boolean> {
  try {
    const info = await waitFor(
      () =>
        FileSystem.getInfoAsync(dest, {
          size: true,
        } as FileSystem.InfoOptions),
      signal,
    );
    return info.exists && ((info as { size?: number }).size ?? -1) === size;
  } catch (error) {
    if (signal?.aborted || isPackDownloadAbortError(error)) throw error;
    return false;
  }
}

/**
 * The engine folder of another language on this phone whose core was
 * finished from the same core pack, or null. Each language keeps its own
 * copy of the engine core (DEVSPEC §6.5), so adding a second or third
 * language used to download the whole core again; with a donor its files are
 * copied on the phone instead (issue: slow second-language download).
 */
export async function findCoreDonorDir(
  engine: string,
  source: 'PUBLIC' | 'CMS' | undefined,
  currentInstallDir: string,
  expectedMarker: string,
  signal?: PackDownloadAbortSignal,
): Promise<string | null> {
  if (!source) return null;
  const sourceDir = STANDALONE_ENGINES_DIR + '_scoped/' + source + '/';
  let scopes: string[];
  try {
    scopes = await waitFor(() => FileSystem.readDirectoryAsync(sourceDir), signal);
  } catch (error) {
    if (signal?.aborted || isPackDownloadAbortError(error)) throw error;
    return null;
  }
  for (const scope of scopes) {
    const dir = sourceDir + scope + '/' + engine + '/';
    if (dir === currentInstallDir) continue;
    try {
      const marker = await waitFor(
        () =>
          FileSystem.readAsStringAsync(dir + CORE_MARKER, {
            encoding: FileSystem.EncodingType.UTF8,
          }),
        signal,
      );
      if (marker.trim() === expectedMarker) return dir;
    } catch (error) {
      if (signal?.aborted || isPackDownloadAbortError(error)) throw error;
    }
  }
  return null;
}

/**
 * Copies the core files a donor folder already has at the right size into
 * `installDir`, so the download loop skips them. The entry HTML is left out:
 * the donor's copy has been patched. Every file is still checked (size and
 * md5) by the finalize step, exactly as for downloaded files. Returns the
 * number of files copied.
 */
async function copyCoreFromDonor(
  files: PackFile[],
  donorDir: string,
  installDir: string,
  signal?: PackDownloadAbortSignal,
): Promise<number> {
  let copied = 0;
  await runPool(files, DOWNLOAD_CONCURRENCY, async (f) => {
    if (f.path === 'index.html') return;
    const dest = installDir + f.path;
    if (await hasExactSize(dest, f.size, signal)) return;
    if (!(await hasExactSize(donorDir + f.path, f.size, signal))) return;
    try {
      const dir = dest.substring(0, dest.lastIndexOf('/'));
      await waitFor(
        () => FileSystem.makeDirectoryAsync(dir, { intermediates: true }),
        signal,
      );
      await waitFor(
        () => FileSystem.deleteAsync(dest, { idempotent: true }).catch(() => {}),
        signal,
      );
      await waitFor(
        () => FileSystem.copyAsync({ from: donorDir + f.path, to: dest }),
        signal,
      );
      copied++;
    } catch (error) {
      if (signal?.aborted || isPackDownloadAbortError(error)) throw error;
      // Leave it to the download loop.
    }
  }, signal);
  return copied;
}

/**
 * Download one pack file to `dest`, retrying with exponential backoff and
 * verifying the on-disk size after each attempt. Skips the network entirely
 * when the file is already present at the manifest size (resume).
 */
async function downloadPackFile(
  packId: string,
  file: PackFile,
  dest: string,
  packLabel: string,
  legacy: boolean,
  source?: 'PUBLIC' | 'CMS',
  signal?: PackDownloadAbortSignal,
): Promise<void> {
  // This check happens before any delete, so exact-size resumed files are never
  // removed merely because another file's in-flight download was cancelled.
  if (await hasExactSize(dest, file.size, signal)) return;

  const dir = dest.substring(0, dest.lastIndexOf('/'));
  await waitFor(
    () => FileSystem.makeDirectoryAsync(dir, { intermediates: true }),
    signal,
  );

  const url = packFileUrl(packId, file.path, legacy, source);
  let lastErr: unknown;
  for (let attempt = 0; attempt < MAX_RATE_LIMIT_ATTEMPTS; attempt++) {
    throwIfPackDownloadAborted(signal);
    let ownsDestination = false;
    try {
      // The initial exact-size check failed, so this attempt may safely own
      // (and on cancellation remove) the destination from this point onward.
      ownsDestination = true;
      await waitFor(
        () => FileSystem.deleteAsync(dest, { idempotent: true }).catch(() => {}),
        signal,
      );
      await beforeContentRequest(file.path, signal);
      const res = await waitFor(() => FileSystem.downloadAsync(url, dest), signal);
      if (res.status && (res.status < 200 || res.status >= 300)) {
        throw new HttpStatusError(
          res.status,
          parseRetryAfterMs(
            retryAfterHeader(
              (res as FileSystem.FileSystemDownloadResult & {
                headers?: Record<string, string | string[] | undefined>;
              }).headers,
            ),
          ),
        );
      }
      if (!(await hasExactSize(dest, file.size, signal))) {
        const info = await waitFor(
          () =>
            FileSystem.getInfoAsync(dest, {
              size: true,
            } as FileSystem.InfoOptions).catch(() => null),
          signal,
        );
        throw new Error(
          `size mismatch (want ${file.size}, got ${(info as { size?: number } | null)?.size ?? 'missing'})`,
        );
      }
      return;
    } catch (e) {
      if (signal?.aborted || isPackDownloadAbortError(e)) {
        if (ownsDestination) {
          await FileSystem.deleteAsync(dest, { idempotent: true }).catch(() => {});
        }
        throw new PackDownloadAbortError();
      }
      lastErr = e;
      if (isRateLimitError(e)) {
        if (!(e as CooldownAwareHttpError).sharedCooldownApplied) {
          noteContentRateLimit(e, attempt);
        }
        continue;
      }
      if (attempt >= MAX_ATTEMPTS - 1) break;
      await sleep(retryDelayMs(e, attempt), signal);
    }
  }
  await FileSystem.deleteAsync(dest, { idempotent: true }).catch(() => {});
  throw packFileDownloadFailure(
    packId,
    file.path,
    packLabel,
    source,
    lastErr,
  );
}

async function downloadIconArtifact(
  app: WebApp,
  destination: string,
  verifyHash: boolean,
  signal?: PackDownloadAbortSignal,
): Promise<void> {
  const icon = requiredIconArtifactFor(app);
  if (!icon) {
    if (app.manifestId && app.contentSource) {
      throw new Error(
        `[IconArtifact] app ${app.appId} has no required icon artifact`,
      );
    }
    return;
  }

  const isCurrent = async (): Promise<boolean> => {
    try {
      const info = await waitFor(
        () =>
          FileSystem.getInfoAsync(destination, {
            size: true,
            md5: verifyHash && !!icon.md5,
          } as FileSystem.InfoOptions),
        signal,
      );
      if (!info.exists) return false;
      const size = (info as { size?: number }).size ?? -1;
      if (size <= 0 || (icon.size > 0 && size !== icon.size)) return false;
      if (verifyHash && icon.md5) {
        const md5 = (info as { md5?: string }).md5;
        return !!md5 && md5.toLowerCase() === icon.md5.toLowerCase();
      }
      return true;
    } catch (error) {
      if (signal?.aborted || isPackDownloadAbortError(error)) throw error;
      return false;
    }
  };

  if (await isCurrent()) return;
  await waitFor(
    () =>
      FileSystem.makeDirectoryAsync(
        destination.substring(0, destination.lastIndexOf('/')),
        { intermediates: true },
      ),
    signal,
  );
  let lastError: unknown;
  for (let attempt = 0; attempt < MAX_RATE_LIMIT_ATTEMPTS; attempt++) {
    throwIfPackDownloadAborted(signal);
    try {
      await waitFor(
        () => FileSystem.deleteAsync(destination, { idempotent: true }).catch(() => {}),
        signal,
      );
      await beforeContentRequest(`icon:${app.appId}`, signal);
      const result = await waitFor(
        () =>
          FileSystem.downloadAsync(
            resolveContentUrl(icon.url, app.contentSource),
            destination,
          ),
        signal,
      );
      if (result.status && (result.status < 200 || result.status >= 300)) {
        throw new HttpStatusError(result.status);
      }
      if (!(await isCurrent())) {
        throw new Error('icon size or checksum mismatch');
      }
      return;
    } catch (error) {
      if (signal?.aborted || isPackDownloadAbortError(error)) {
        await FileSystem.deleteAsync(destination, { idempotent: true }).catch(() => {});
        throw new PackDownloadAbortError();
      }
      lastError = error;
      if (isRateLimitError(error)) {
        noteContentRateLimit(error, attempt);
        continue;
      }
      if (attempt >= MAX_ATTEMPTS - 1) break;
      await sleep(retryDelayMs(error, attempt), signal);
    }
  }
  await FileSystem.deleteAsync(destination, { idempotent: true }).catch(() => {});
  throw new Error(`[IconArtifact] app ${app.appId} failed: ${String(lastError)}`);
}

/**
 * Run `worker` over `items` with at most `limit` in flight. Fails fast: the
 * first rejection aborts scheduling of further items and is rethrown.
 */
async function runPool<T>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<void>,
  signal?: PackDownloadAbortSignal,
): Promise<void> {
  let next = 0;
  let failed: unknown = null;
  const lanes = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (!failed) {
      throwIfPackDownloadAborted(signal);
      const i = next++;
      if (i >= items.length) return;
      try {
        await waitFor(() => worker(items[i], i), signal);
      } catch (e) {
        failed = e ?? new Error('pack download failed');
        throw e;
      }
    }
  });
  const results = await Promise.allSettled(lanes);
  throwIfPackDownloadAborted(signal);
  const firstReject = results.find((r) => r.status === 'rejected');
  if (firstReject && firstReject.status === 'rejected') {
    throw firstReject.reason;
  }
}

/**
 * Verify every manifest file on disk: size always, md5 checksum too (native
 * hash via getInfoAsync — no JS-thread cost). Returns files failing either.
 */
async function findCorruptFiles(
  manifest: PackManifest,
  installDir: string,
  skipMd5For: Set<string>,
  signal?: PackDownloadAbortSignal,
): Promise<PackFile[]> {
  const bad: PackFile[] = [];
  await runPool(manifest.files, VERIFY_CONCURRENCY, async (f) => {
    throwIfPackDownloadAborted(signal);
    const dest = installDir + f.path;
    try {
      const info = await waitFor(
        () =>
          FileSystem.getInfoAsync(dest, {
            size: true,
            md5: !skipMd5For.has(f.path),
          } as FileSystem.InfoOptions),
        signal,
      );
      if (!info.exists) {
        bad.push(f);
        return;
      }
      if (((info as { size?: number }).size ?? -1) !== f.size) {
        bad.push(f);
        return;
      }
      if (!skipMd5For.has(f.path)) {
        const md5 = (info as { md5?: string }).md5;
        // STRICT: a missing md5 (platform couldn't hash) counts as a
        // failure — "size+hash verified" must be true by construction
        // before a pack is marked launchable.
        if (!md5 || md5.toLowerCase() !== f.md5.toLowerCase()) {
          bad.push(f);
        }
      }
    } catch (error) {
      if (signal?.aborted || isPackDownloadAbortError(error)) throw error;
      bad.push(f);
    }
  }, signal);
  return bad;
}

/**
 * Download (and on finalize, verify + patch + mark) every per-file pack for
 * `app`. Mirrors the removed legacy ZIP pipeline's contract exactly: same layout
 * resolution, same markers, same ContentPhase split, same progress shape.
 */
export async function downloadGamePackFiles(
  app: WebApp,
  onProgress: (p: OfflineProgress) => void,
  appsTotal: number,
  appsDone: number,
  phase: ContentPhase = 'both',
  signal?: PackDownloadAbortSignal,
): Promise<string> {
  throwIfPackDownloadAborted(signal);
  if (Platform.OS === 'web') return 'skipped (web)';
  // Server-Free Mode: pack-manifest and pack-file downloads are a no-op —
  // the caller (AppContext) already treats bundled/cached content as done
  // and never reaches here in that mode; this is a defensive backstop.
  if (isServerFreeMode()) return 'skipped (server-free mode)';

  const zips: ZipEntry[] = (app.zips ?? []).filter((z) => !!z.packId);
  if (zips.length === 0) {
    throw new Error(`downloadGamePackFiles: app ${app.appId} has no packs`);
  }

  const layout: AppLayout | undefined =
    appLayoutFor(app) ??
    getLayout(app.appId, {
      manifestId: app.manifestId,
      source: app.contentSource,
    });
  const storageScope = {
    manifestId: app.manifestId,
    source: app.contentSource,
  };

  const installDir = layout
    ? getEngineDir(layout.engine, storageScope)
    : getAppDir(app.appId, storageScope);
  await waitFor(
    () => FileSystem.makeDirectoryAsync(installDir, { intermediates: true }),
    signal,
  );

  // One-shot migration mirror of the legacy path: reclaim the old per-app dir
  // when this app moved to the engine-shared layout. Finalize-only, like the
  // legacy extraction-only guard.
  if (layout && phase !== 'download') {
    try {
      // Only remove the per-app directory in THIS provenance namespace. An
      // unscoped legacy directory may still be the live copy for another
      // pinned slot and is reclaimed by provenance-aware cleanup instead.
      const legacyDir = getAppDir(app.appId, storageScope);
      const legacyInfo = await waitFor(
        () => FileSystem.getInfoAsync(legacyDir),
        signal,
      );
      if (legacyInfo.exists) {
        // Keep icon.png: this directory is also the icon's permanent home
        // (see below), so removing it here made every download fetch every
        // icon again.
        const entries = await waitFor(
          () => FileSystem.readDirectoryAsync(legacyDir),
          signal,
        );
        for (const entry of entries) {
          if (entry === 'icon.png') continue;
          await waitFor(
            () =>
              FileSystem.deleteAsync(legacyDir + entry, { idempotent: true }),
            signal,
          );
        }
      }
    } catch (error) {
      if (signal?.aborted || isPackDownloadAbortError(error)) throw error;
    }
  }

  const iconPath = getAppDir(app.appId, storageScope) + 'icon.png';
  // Acquire the icon in the same phase as pack bytes. The manifest-scoped
  // per-app directory is the icon's permanent content root even for
  // engine-shared games; an icon already there at the right size (and md5 at
  // finalize) is kept, not fetched again.
  await downloadIconArtifact(
    app,
    iconPath,
    phase !== 'download',
    signal,
  );

  let filesDoneTotal = 0;
  let filesGrandTotal = 0;
  let lastEmit = 0;
  const emit = (label: string, force = false) => {
    const now = Date.now();
    if (!force && now - lastEmit < 100) return;
    lastEmit = now;
    onProgress({
      appsTotal,
      appsDone,
      filesTotal: Math.max(filesGrandTotal, 1),
      filesDone: filesDoneTotal,
      currentLabel: label,
    });
  };

  let coreSkipped = false;
  const coreScopePrefix = app.contentSource
    ? `source:${app.contentSource}|`
    : '';

  for (let i = 0; i < zips.length; i++) {
    throwIfPackDownloadAborted(signal);
    const zip = zips[i];
    const isCore = i === 0;
    const label = zip.name || (isCore ? 'core' : `pack${i}`);

    // Engine-shared core: skip only when the existing core marker was written
    // for THIS exact core pack. The marker stores `pack:<packId>` so a core
    // update in the manifest (new item id) invalidates the skip and the new
    // core is fetched — a bare timestamp marker (legacy ZIP path or share
    // importer) never matches, forcing one clean pack fetch. Prevents a new
    // language tile from finalizing against a stale core.
    if (isCore && layout) {
      try {
        const marker = await waitFor(
          () =>
            FileSystem.readAsStringAsync(
              coreMarkerPath(layout.engine, storageScope),
              {
              encoding: FileSystem.EncodingType.UTF8,
              },
            ),
          signal,
        );
        if (marker.trim() === `${coreScopePrefix}pack:${zip.packId}`) {
          coreSkipped = true;
          continue;
        }
      } catch (error) {
        if (signal?.aborted || isPackDownloadAbortError(error)) throw error;
        // Marker absent/unreadable — fetch the core.
      }
    }

    throwIfPackDownloadAborted(signal);
    emit(`Preparing ${label} (${i + 1}/${zips.length})…`, true);
    const { manifest, legacy } = await fetchPackManifest(
      zip,
      app.contentSource,
      signal,
    );
    filesGrandTotal += manifest.files.length;

    // ── Engine core already on the phone for another language: copy it ─────
    if (isCore && layout) {
      const donor = await findCoreDonorDir(
        layout.engine,
        app.contentSource,
        installDir,
        `${coreScopePrefix}pack:${zip.packId}`,
        signal,
      );
      if (donor) {
        emit(`Preparing ${label} (${i + 1}/${zips.length})…`, true);
        const copied = await copyCoreFromDonor(manifest.files, donor, installDir, signal);
        console.log(
          `[PackDownload] core copied from another language: ${copied}/${manifest.files.length} files`,
        );
      }
    }

    // ── Download queue (resumable: exact-size files on disk are skipped) ────
    await runPool(manifest.files, DOWNLOAD_CONCURRENCY, async (f) => {
      await downloadPackFile(
        zip.packId!,
        f,
        installDir + f.path,
        label,
        legacy,
        app.contentSource,
        signal,
      );
      throwIfPackDownloadAborted(signal);
      filesDoneTotal++;
      emit(`[${label}] ${f.path.split('/').pop() ?? f.path}`);
    }, signal);

    throwIfPackDownloadAborted(signal);
    if (phase === 'download') continue;

    // ── Finalize: verify (size + md5), self-heal, patch entry HTML, mark ────
    emit(`Verifying ${label}…`, true);
    // The entry HTML gets patched below, which changes its bytes — skip its
    // md5 on re-verification runs (size is unreliable too after patching, so
    // a previously-patched index.html would re-download; that is fine and
    // guarantees patching always starts from pristine server output).
    const corrupt = await findCorruptFiles(
      manifest,
      installDir,
      new Set(),
      signal,
    );
    if (corrupt.length > 0) {
      await runPool(corrupt, DOWNLOAD_CONCURRENCY, async (f) => {
        await waitFor(
          () =>
            FileSystem.deleteAsync(installDir + f.path, {
              idempotent: true,
            }).catch(() => {}),
          signal,
        );
        await downloadPackFile(
          zip.packId!,
          f,
          installDir + f.path,
          label,
          legacy,
          app.contentSource,
          signal,
        );
      }, signal);
      const still = await findCorruptFiles(
        manifest,
        installDir,
        new Set(),
        signal,
      );
      if (still.length > 0) {
        throw new Error(
          `[PackVerify/${label}] ${still.length} file(s) failed verification: ${still
            .slice(0, 3)
            .map((f) => f.path)
            .join(', ')}`,
        );
      }
    }

    // Dynamic HTML patch (CSP/NetGuard/SW-stub/FTM seed) — client-side, on
    // the entry file only, exactly as the post-unzip pipeline did. The
    // static root-path rewrite already happened server-side.
    if (manifest.indexRel) {
      const indexPath = installDir + manifest.indexRel;
      const html = await waitFor(
        () =>
          FileSystem.readAsStringAsync(indexPath, {
            encoding: FileSystem.EncodingType.UTF8,
          }),
        signal,
      );
      await waitFor(
        () =>
          FileSystem.writeAsStringAsync(indexPath, patchGameHtml(html), {
            encoding: FileSystem.EncodingType.UTF8,
          }),
        signal,
      );
    }

    if (isCore && layout) {
      await waitFor(
        () =>
          FileSystem.writeAsStringAsync(
            coreMarkerPath(layout.engine, storageScope),
            `${coreScopePrefix}pack:${zip.packId}`,
            { encoding: FileSystem.EncodingType.UTF8 },
          ),
        signal,
      );
    }
  }

  throwIfPackDownloadAborted(signal);
  if (phase === 'download') {
    return `downloaded ${zips.length} pack(s), core=${coreSkipped ? 'reused' : 'fetched'}`;
  }

  // A prior download-only pass checked size; completion requires the checksum
  // (when published) against the final bytes.
  await downloadIconArtifact(app, iconPath, true, signal);

  // Marker carries the pack signature so isGameCachedCurrent can detect a
  // later CMS pack update (same appId, new pack ids) as stale content.
  await waitFor(
    () =>
      writeCompleteMarker(
        app.appId,
        packSignatureFor(app),
        {
          manifestId: app.manifestId,
          source: app.contentSource,
        },
        layout,
      ),
    signal,
  );

  return `ok: ${zips.length} pack(s), ${filesDoneTotal} files fetched, core=${coreSkipped ? 'reused' : 'fetched'}`;
}
