# Offline Architecture

Content is fetched **per file** (no on-device unzip): the server extracts each
uploaded ZIP once into an immutable "pack", and the device downloads the pack's
files straight into the document directory, where the WebView loads them from
`file://`.

## Delivery path (static bucket first)

Devices read content as **pre-built static artifacts from a bucket**, not from
live server routes:

- `static/manifest.json`, `static/manifests/index.json`,
  `static/manifests/<id>.json` — global + curated manifests
- `static/packs/<pack-id>/manifest.json`, `static/packs/<pack-id>/files/<path>`
  — per-file pack delivery
- icons are static artifacts too (the server also still publishes a legacy
  video-embed page, which the app no longer loads)

**Source selection & provenance:** the PIN-gated Content Bucket toggle picks
the source — **PUBLIC** (Cloudflare R2/CDN) is the unconditional fresh-install
default; **CMS** (staging bucket) is an explicit staff QA choice, persisted.
All caches are bucket-qualified so PUBLIC and CMS documents can never be
confused, and download completion / shared-core markers carry bucket
provenance so equal pack IDs from one source cannot make the other source's
bytes look current. The legacy `/api/manifest` and `/api/content/pack/*`
routes remain only as **compatibility fallbacks** (CMS source only; PUBLIC
never falls back to the API).

**APK zero-copy preload (Android):** release builds can bake whole manifests'
content into the APK (see [manifest-pipeline.md](manifest-pipeline.md)); a
baked-and-current app plays zero-copy from
`file:///android_asset/cr-bundled/…` with no download at all. An APK-preloaded
copy and a live copy with the same manifest ID are **distinct identities** —
only live (remote) selections auto-refresh.

(The old in-APK "standalone" bundling mode has been removed —
`standalone.config.json` survives only as a deprecated empty stub. The former
on-device ZIP download+unzip pipeline is also gone, along with the
phone-to-phone sharing/sideload bundle import path.)

## Download flow (per-file packs)
- Content is downloaded per language. Three entry points all funnel through
  `AppContext`'s `runDownloadForLanguage(lang)` → per-app
  `downloadGamePackFiles()` (`lib/packDownload.ts`):
  1. **Onboarding** (first launch) downloads the language(s) the user picks.
  2. **Settings** re-runs the same flow when the parent changes the primary or
     secondary language.
  3. A mid-session **backfill** effect re-downloads silently when the active
     language gains a new engine/app tile or when expected files are missing on
     disk.
- Each app carries a `zips[]` list whose entries now include a `packId` (the
  server `content_items` row id): the first entry is the engine **core**
  (shared across every language of that engine — fetched only once, guarded by
  the `.cr-core-v9` marker whose content is `pack:<packId>`; a marker with a
  different or bare value forces a clean re-fetch), and the rest are the
  per-book/per-language packs. Manifests without `packId` (stale cached blobs)
  fail loudly and are retried after the next manifest refresh.
- **Server side** (`server/packStore.ts`): the ZIP is lazily extracted
  (single-flight, atomic rename) into `.data/pack-cache/`, with the *static*
  rewrites applied at extraction time (root-absolute path rewrite in
  `index.html` + webpack `publicPath` "/"→"./" patch). A `.cr-pack.json`
  manifest lists every file with size + md5/sha256. The static publisher
  materializes each pack at `static/packs/<pack-id>/manifest.json` +
  `static/packs/<pack-id>/files/<path>` in the bucket, which is what devices
  fetch (immutable 1-year cache); the dynamic
  `GET /api/content/pack/:id/manifest` / `GET /api/content/pack/:id/file/<path>`
  routes remain as compatibility fallbacks. In bucket mode packs persist to
  object storage (`packs/<itemId>/hp<ver>/`) so they survive redeploys.
  Packaged dotLottie `.lottie` archives remain opaque and byte-identical
  throughout extraction and publication; local WebView responses, CMS previews,
  and published objects identify them as `application/zip`.
- **Client side**: files are fetched with a 3-way concurrent native download
  queue — a file already on disk at the manifest's exact size is skipped
  (resume), failures retry up to 3 attempts with exponential backoff. Finalize
  verifies every file's size + md5 (one self-heal re-download pass), then
  applies the *dynamic* `patchGameHtml` patch (strict CSP `<meta>` +
  `[CR-NetGuard]` shim — see [security-lockdown.md](security-lockdown.md)) to
  the pack's entry `index.html`.
- Completion sentinels `.cr-complete-v9` (per app/lang) and `.cr-core-v9` (per
  engine core) are written last; `isGameCached()` checks for them, so a partial
  download never counts as cached.
- Content lives under `FileSystem.documentDirectory/cr-offline/` —
  `engines/<engine>/` for the shared core + bundle, `apps/<appId>/` for the
  per-app (legacy) layout, and `tmp/` for in-flight downloads.
- `locallyAvailableAppIds` in context tracks which games are ready; the home
  grid and WebView switch to `file://` once an app is present.
- Downloaded languages are recorded in AsyncStorage under `@cr_offline_langs_v1`
  so re-selecting a language doesn't re-download; the backfill effect clears a
  language from this list when it needs a top-up.

See [onboarding.md](onboarding.md) for the first-launch wizard and
[manifest-pipeline.md](manifest-pipeline.md) for how the manifest and ZIPs are
produced.

## Key Files
- `lib/packDownload.ts` - Per-file pack downloader: `downloadGamePackFiles` (packId-gated fetch of the server pack manifest + files, 3 download lanes, 6-way verify, exact-size resume skip, 3-attempt backoff, md5 finalize verify with one self-heal pass, `patchGameHtml` on the pack's entry HTML, `pack:<packId>` core marker)
- `server/packStore.ts` - Server half: lazy single-flight ZIP extraction to `.data/pack-cache/` with atomic rename, static rewrites (root-path + webpack publicPath), `.cr-pack.json` per-file manifest (size/md5/sha256), `PACK_PATCH_VERSION` cache busting, object-storage pack persistence for deploys, `warmPack`/`deletePackCache`
- `lib/offlineGames.ts` - Layout/patch/sentinel helpers: `patchGameHtml` (strict CSP `<meta>` + `[CR-NetGuard]` JS shim that wraps fetch/XHR/WebSocket/EventSource/sendBeacon/Worker plus `Image|script|link|iframe|source|track|embed|object|audio|video.{src,href,data}` setters and rejects every non-`file:|data:|blob:|about:` URL), `isGameCached`, `scanCachedAppIds`, `getLocalGameUri`/`buildLocalUri`, engine/lang marker writers, `.cr-complete-v9` / `.cr-core-v9` sentinels that guard partial installs (the ZIP download/extract functions were removed)
- `scripts/build-manifest.js` - LEGACY (pre-CMS) generator. Scans `assets/standalone-games/*.zip`, pairs each engine `core` ZIP with its per-language ZIPs, preserves stable `appId`s by reading the existing `games-index.json`, and writes `games-index.json`
- `scripts/bake-bundled-content.ts` - Bakes each preloaded manifest's required, integrity-checked icon into a source/manifest-scoped APK path alongside its game content
- `assets/standalone-games/games-index.json` - Canonical file-based manifest produced by the generator; bundled into the app as the offline fallback source used by `lib/manifest.ts` when the server manifest and AsyncStorage cache are both unavailable
- `docs/standalone-game-spec.md` - Spec the upstream game repos must follow to produce compatible core/lang ZIPs
- `components/OfflineSetup.tsx` - Full-screen progress modal shown during downloads
- `lib/types.ts` - TypeScript interfaces (WebApp, ManifestResponse)
- `lib/manifest.ts` - Manifest fetching (static `static/manifest.json` / `static/manifests/*` from the selected bucket, `/api/*` fallback for the CMS source only), bucket-qualified caching, bundled `games-index` fallback, and language filtering
- `lib/AppContext.tsx` - Global state provider: web apps, language selection, download orchestration, usage tracking, caching, child profiles, cr_user_id, offline state
- `lib/userId.ts` - Persistent `cr_user_id` generation matching original CRcontainer format (26-char base-32 + datetime stamp)
- `lib/crEvents/` - Offline-first data pipeline (replaces GA4): ingests `cr_event` payloads from sub-apps into on-device Firestore (`user_sessions_data` append-only + `summary_data` aggregates; a main build writes them as `sessions_v2` / `summary_v2`, DEVSPEC §15.0), dedupes (sessions by doc id, summaries via 500-ring `@cr_processed_payload_ids_v1`), flushes the container's own usage as `cr-parent-container` (rolling 7-day `usage_by_day`), and is capability-gated off in Expo Go / web. See `docs/standalone-game-spec-data.md`.
- `app/index.tsx` - Profile screen (Parent / Child entry)
- `app/home.tsx` - Child home with the app grid
- `app/webview.tsx` - WebView container; loads from `file://` when cached locally, otherwise remote; child-safe domain allowlist; in offline (cached) mode `onShouldStartLoadWithRequest` fails closed for every non-local URL, with a `NAV_BLOCKED_OFFLINE` log line
- `app/settings.tsx` - Settings screen: Language, Children, Games and books, My Reading Coach, and the PIN-gated Developer section (Device ID, QA toggles)
- `components/AppCard.tsx` - Individual app icon card component with cache badge (reflects `locallyAvailableAppIds`)
- `components/LanguagePicker.tsx` - Language selection modal
- `components/LoadingSkeleton.tsx` - Loading placeholder animation
