# Standalone Game Compatibility Specification

**Target projects:** FeedTheMonsterJS (https://github.com/curiouslearning/FeedTheMonsterJS) and CRWebPlayer (https://github.com/curiouslearning/CRWebPlayer)  
**Container app:** Curious Reader (Curious Learning Deploy) — React Native / Expo  
**Purpose:** This document specifies every change required to make FeedTheMonster, CRWebPlayer, or a similar web game/book reader reliably embeddable in the offline-first build of the container APK/IPA.

> **Data reporting is specified separately.** How a game reports usage/session
> data to the container — the `cr_event` envelope, transport, collections, and
> semantics — lives in **`docs/standalone-game-spec-data.md`**. The host bridge
> (`cr_event` → container Firestore) is the **supported** reporting path for new
> games. Direct Firebase Analytics from the game (§5b, §5d) remains
> **legacy/optional, for CDN builds only**; the container itself no longer uses
> GA4.

**Status:** v1.4 · **Last updated:** 2026-06-14

---

## 1. How the Container Runs Web Games

Understanding the runtime environment is essential before making changes.

### 1a. Execution context

The container embeds each game in a `react-native-webview` `WebView` component using a `file://` URI. The game's `index.html` and all of its assets are read from the device's local filesystem, not from a web server.

Key implications:
- **No service worker.** Service workers are blocked for `file://` origins in all WebKit and Blink WebView implementations. `navigator.serviceWorker` is stubbed out by the container so game JS does not throw.
- **No HTTP.** `fetch`/`XHR` to relative paths is fine. `fetch`/`XHR` to external `https://` URLs works only if the device has internet access.
- **No CORS.** Same-origin policy does not apply; all `file://` requests succeed locally.
- **Webpack public path.** The container patches any webpack runtime chunk that sets `__webpack_require__.p = "/"` to `"./"` so dynamic imports resolve from the document's directory, not the filesystem root.
- **HTML patching.** Before writing `index.html` to disk the container removes Facebook Pixel blocks, Workbox/jsdelivr CDN `<script>` tags, and inline FB tracking scripts. It also injects a `<script>` that stubs `navigator.serviceWorker`.
- **Root-relative URL rewriting.** A script injected via `injectedJavaScriptBeforeContentLoaded` intercepts `fetch`, `XMLHttpRequest.open`, and `new Audio(src)` and rewrites root-relative paths (`/foo/bar`) to absolute `file://…/foo/bar` equivalents so game assets at absolute paths are still found.
- **External service mocking.** The same injected script intercepts `fetch` and `XHR` calls to known analytics/feature-flag domains and returns instant mock 200 responses, preventing the game's init sequence from hanging offline.

### 1b. Asset discovery (Standard mode)

In Standard mode the container downloads the game from the CDN at install time. It reads `sw.js`, extracts every Workbox precache URL, and also follows template patterns like `` `./lang/${language}/audios/xyz.WAV` `` to find language-specific assets.

### 1c. Asset bundling (shipped: on-device download)

ZIPs are no longer bundled into the APK/IPA. The container ships with a
manifest (`assets/standalone-games/games-index.json`) and downloads each
tile's ZIPs from the server on first launch, extracting them into
`<documentDirectory>/cr-offline/engines/<engine>/` (shared across all
tiles for the same engine). The legacy in-APK bundling path
(`standalone.config.json` / `scripts/bundle-standalone.js`) is
deprecated but kept as a stub. See §7 for the two supported ZIP layouts
(Layout A — 2-tier, Layout B — 3-tier).

---

## 2. Required Source Changes

Apply all of the following changes to `src/feedTheMonster.ts` (and related files) before building. Every change is motivated by the file:// offline context.

### 2a. Wrap external service calls with timeout + try/catch  *(CRITICAL)*

**Problem:** `init()` calls `await AnalyticsIntegration.initializeAnalytics()` and `await featureFlagService.initialize()` without any timeout or error handler. If either network call hangs (device has WiFi but no internet), `handleLoadingScreen()` never runs and FTM's own loading spinner stays visible permanently.

**Required change — `src/feedTheMonster.ts`, `init()` method:**

```typescript
private async init() {
  // ── Analytics init — fail silently if offline ────────────────────────────
  try {
    await Promise.race([
      AnalyticsIntegration.initializeAnalytics(),
      new Promise<void>((resolve) => setTimeout(resolve, 5000)), // 5 s max
    ]);
  } catch (e) {
    console.warn('[CRStandalone] Analytics init failed/timed out:', e);
  }
  this.analyticsIntegration = AnalyticsIntegration.getInstance();

  const font = await Utils.getLanguageSpecificFont(this.lang);
  await this.loadAndCacheFont(font, `./assets/fonts/${font}.ttf`);
  await this.loadTitleFeedbackCustomFont();
  await this.preloadGameAudios();

  // ── Feature flags init — fail silently if offline ───────────────────────
  try {
    await Promise.race([
      featureFlagService.initialize(),
      new Promise<void>((resolve) => setTimeout(resolve, 5000)), // 5 s max
    ]);
  } catch (e) {
    console.warn('[CRStandalone] Feature flags init failed/timed out:', e);
  }

  // handleLoadingScreen() MUST always be reached regardless of network state
  this.handleLoadingScreen();
  this.setupCanvas();
  const data = await getData();
  // … rest of init unchanged …
}
```

**Why 5 seconds?** The `@statsig/js-client` v3 SDK (used by `@curiouslearning/features`) makes calls to `api.statsigcdn.com`, `featureassets.org`, and `prodregistryv2.org`. Without internet, these TCP connections can take up to 75 seconds to time out at the OS level. 5 seconds is enough for a fast connection to succeed and short enough to not frustrate offline users.

### 2b. Guard BroadcastChannel usage

**Problem:** `BroadcastChannel` is created unconditionally in the constructor. While it does not block init, posting to it from a `file://` context may throw in some WebView builds.

**Required change — constructor and anywhere `this.channel` is used:**

```typescript
// Replace:
this.channel = new BroadcastChannel("my-channel");

// With:
try {
  this.channel = new BroadcastChannel("my-channel");
} catch (e) {
  this.channel = null as any; // graceful no-op
}
```

Guard all `this.channel.postMessage(…)` calls with `if (this.channel)`.

### 2c. Guard Service Worker registration

**Problem:** `registerWorkbox()` attempts to register a service worker. This will always fail under `file://` and throws an unhandled promise rejection.

**Required change — `registerWorkbox()` method:**

```typescript
private registerWorkbox() {
  // Service workers are not available from file:// origins (container app)
  if (window.location.protocol === 'file:') return;
  // … existing Workbox registration code …
}
```

### 2d. Ensure all asset references are relative

**Problem:** Any hardcoded absolute path like `/assets/images/foo.png` will resolve to the filesystem root under `file://`, not the game directory. The container's JS injector rewrites these in `fetch`/`XHR`, but CSS `url(...)` properties and `<img src="...">` static attributes in HTML templates are NOT rewritten.

**Required audit:**

- Run `grep -r "src=['\"]/" build/` and `grep -r "url(/" build/` after building. Any match that is not an external `https://` URL is a problem.
- Ensure webpack `output.publicPath` is `"./"` (not `"/"`) **before** building the standalone ZIP. This ensures dynamically-loaded JS chunks resolve relative to the document.

**Recommended webpack config change (`webpack.config.js`):**

```javascript
output: {
  path: path.resolve(__dirname, './build'),
  filename: 'feedTheMonster.js',
  publicPath: './',          // ← add this line
},
```

Alternatively, the container's bundling script patches `__webpack_require__.p` after building (see §6a), so a missing `publicPath` is auto-corrected. However, setting it explicitly in webpack is more robust.

### 2e. Do not rely on `window.location.origin` for CDN base

**Problem:** FTM reads `window.location.origin` in some places to build CDN asset URLs. Under `file://` this returns `"null"`, causing assets to be fetched from `null/path`.

**Required audit:** search for `window.location.origin` and `location.origin` in all source files. If used to construct fetch URLs for assets, add a guard:

```typescript
const base = window.location.protocol === 'file:'
  ? '.'          // relative to document when running locally
  : window.location.origin;
```

### 2f. All analytics and error-reporting calls must be fire-and-forget

**Problem:** Analytics calls (Firebase events, Sentry captures) may be `await`-ed at points that could delay or block UI transitions.

**Required change:** ensure no analytics or Sentry call is `await`-ed in a code path that affects UI state (scene transitions, loading screen hide, level start/end). Wrap all such calls:

```typescript
// Replace any: await this.analyticsIntegration.track(...)
// With:
this.analyticsIntegration?.track(...).catch(() => { /* offline — ignore */ });
```

### 2g. Local-asset loaders must NOT use `fetch()` or the Cache API on `file://`  *(CRITICAL — discovered April 2026)*

This section was added after debugging FTM in the standalone container. **Two Chromium / Android-WebView quirks make the standard "fetch + Cache.put" loader pattern unusable from a `file://` origin** — even though both APIs *appear* to be available:

#### Quirk 1 — `window.fetch()` rejects `file://` URLs on Android WebView

On Android's `WebView` (Chromium-based), `window.fetch('./assets/foo.mp3')` rejects with `TypeError: Failed to fetch` even when the document itself is loaded from `file://`, **and even though the same URL loads fine via `<img src=>`, `<audio src=>`, `<link rel=stylesheet>`, or `XMLHttpRequest`**. This is a long-standing intentional restriction in Chromium's Fetch implementation: the spec says fetch is only defined for HTTP(S) schemes, and the WebView enforces that strictly.

The container ships a defensive XHR-fallback shim that wraps `window.fetch` and re-routes file:// reads through `XMLHttpRequest`. **The game should not rely on that shim** — it should pick the right loader at boot.

#### Quirk 2 — `Cache.put()` rejects `file://` requests with "scheme unsupported"

Even if the fetch (or XHR-via-shim) succeeds, the Cache Storage API is **defined only for HTTP(S) requests**. The following always rejects on `file://`:

```
TypeError: Failed to execute 'put' on 'Cache': Request scheme 'file' is unsupported
```

Concretely this breaks `loadAndCacheFont(family, url)`:

```typescript
// CURRENT — broken on file:// even with the container's fetch shim
private async loadAndCacheFont(family: string, url: string) {
  const r = await fetch(url);                  // ← fails natively, succeeds via shim
  const cache = await caches.open('ftm-fonts');
  await cache.put(url, r.clone());             // ← ALWAYS throws on file://
  const buf = await r.arrayBuffer();
  const face = new FontFace(family, buf);
  await face.load();
  (document as any).fonts.add(face);
}
```

The `cache.put()` rejection causes `loadAndCacheFont` to throw, the `FontFace` is never installed, the `await this.loadAndCacheFont(...)` in `init()` rejects, the loading screen stalls, and the game never reaches `handleLoadingScreen()`. Container debug logs show:

```
[WV_ERROR] Failed to load and cache font: TypeError: Failed to execute 'put' on 'Cache':
            Request scheme 'file' is unsupported
```

**Required fix — pick the right loader at boot:**

```typescript
// Detect once, at module load. window.location.protocol is stable for the
// entire session so this check has zero per-call overhead.
const IS_FILE_ORIGIN = typeof window !== 'undefined'
  && window.location && window.location.protocol === 'file:';

/**
 * file://-safe binary loader. Uses XHR (works on file:// in every WebView)
 * and skips the Cache Storage API (which always rejects file:// requests).
 *
 * On HTTP(S), uses the original fetch + Cache flow for offline-first PWA.
 */
async function loadBinary(url: string): Promise<ArrayBuffer> {
  if (IS_FILE_ORIGIN) {
    return await new Promise<ArrayBuffer>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('GET', url, true);
      xhr.responseType = 'arraybuffer';
      xhr.onload = () => {
        // file:// returns status === 0 on success (no HTTP layer)
        if (xhr.status === 0 || xhr.status === 200) resolve(xhr.response);
        else reject(new Error(`XHR ${xhr.status} for ${url}`));
      };
      xhr.onerror = () => reject(new Error(`XHR network error for ${url}`));
      xhr.send();
    });
  }
  // HTTP(S): use fetch + Cache Storage as before
  const cache = await caches.open('ftm-assets');
  let response = await cache.match(url);
  if (!response) {
    response = await fetch(url);
    if (response.ok) await cache.put(url, response.clone());
  }
  return await response.arrayBuffer();
}
```

Then refactor every fetch-then-cache helper in FTM to use it:

```typescript
// REPLACEMENT — works identically on file:// and http(s)
private async loadAndCacheFont(family: string, url: string) {
  const buf = await loadBinary(url);
  const face = new FontFace(family, buf);
  await face.load();
  (document as any).fonts.add(face);
}
```

The same pattern applies to `preloadGameAudios()`:

```typescript
private async preloadGameAudios() {
  const ctx = this.audioContext;
  // Use allSettled so one bad asset can't strand the loading bar at 0%.
  const results = await Promise.allSettled(
    AUDIO_URLS.map(async (url) => {
      const buf = await loadBinary(url);          // file://-safe
      try {
        const decoded = await ctx.decodeAudioData(buf);
        this.audioBuffers[url] = decoded;
      } catch (e) {
        // Some assets may be silent placeholders; use a 1-frame silent buffer
        // so playback code that assumes the entry exists never crashes.
        this.audioBuffers[url] = ctx.createBuffer(1, 1, 22050);
        console.warn('[FTM] decodeAudioData failed for', url, e);
      }
    }),
  );
  const failed = results.filter((r) => r.status === 'rejected');
  if (failed.length) console.warn(`[FTM] ${failed.length} audio(s) failed to load`);
}
```

#### Why not just keep the container's defensive shim?

The container ships an XHR-fallback for `fetch` and a no-op wrapper for `Cache.put`/`add`/`addAll` (see container `lib/offlineGames.ts#patchGameHtml`, marker `.cr-complete-v4`). **That shim works** — but it has costs:

- Every game request goes through a JS-level `fetch` → catch → XHR fallback round-trip, doubling the call overhead for the no-cache failure path.
- The shim depends on script-injection ordering. On Android WebView, `injectedJavaScriptBeforeContentLoaded` is unreliable for `file://` URIs; the container works around this by inlining the shim into `index.html` itself, but that means every game launch re-patches the cached HTML. A native fix in FTM means one less injection point that could go wrong.
- The shim must be kept in lock-step with whatever FTM does. New "fetch + Cache" code in FTM will silently break startup until the container team adds a matching wrapper.
- For non-FTM games shipped through the same container, the shim has to make pessimistic assumptions about *every* asset URL.

**Native upstream support is the long-term fix; the container shim stays as a backstop.**

#### Summary of the required FTM-side changes for §2g

1. Add a single shared `loadBinary(url)` helper (file://-safe, as above).
2. Refactor `loadAndCacheFont` to use it.
3. Refactor `preloadGameAudios` to use it AND wrap with `Promise.allSettled` so individual asset failures don't block startup.
4. Audit every other call site that does `fetch(localUrl)` + `caches.open(...)` + `cache.put(...)` for the same pattern.
5. Do **not** call `caches.open(...)` at all when `IS_FILE_ORIGIN` is true. The Cache Storage API has no useful purpose on `file://` — assets are already on the local filesystem.

### 2h. Rive: bundle the fallback WASM and force its use on `file://`  *(CRITICAL — discovered May 2026)*

This section was added after debugging the FTM standalone build in the container. The container's in-app log showed FTM completing all asset loading and audio decoding, then hanging when Rive tried to instantiate its WASM module:

```
[WV_ERROR] wasm streaming compile failed: LinkError: WebAssembly.instantiate():
            Import #0 "env" "abort": function import requires a callable
[WV_ERROR] falling back to ArrayBuffer instantiation
[WV_ERROR] Aborted(LinkError: WebAssembly.instantiate(): Import #0 "env" "abort":
            function import requires a callable)
[WV_WARN]  Failed to load WASM from ./assets/rive/rive.wasm (Aborted(LinkError: …)),
            trying fallback URL: https://cdn.jsdelivr.net/npm/@rive-app/canvas@2.37.5/rive_fallback.wasm
[NETGUARD_BLOCK] api=fetch url=https://cdn.jsdelivr.net/npm/@rive-app/canvas@2.37.5/rive_fallback.wasm
[unhandledrejection] [CR-NetGuard] BLOCKED fetch https://cdn.jsdelivr.net/npm/@rive-app/canvas@2.37.5/rive_fallback.wasm
```

#### What's happening

`@rive-app/canvas` ships **two** WebAssembly artefacts:

| File | Size | Requires | Used when |
|---|---|---|---|
| `rive.wasm` | ~1.25 MB | WebAssembly SIMD + threads, Emscripten env (incl. `env.abort` import provided by glue JS) | Modern Chrome / desktop browsers |
| `rive_fallback.wasm` | ~0.5 MB | Plain WebAssembly 1.0 | Older / restricted runtimes |

Rive's runtime (compiled into `feedTheMonster.js`) auto-detects the browser's WASM feature set and sets up imports for whichever variant it intends to load. **Many Android WebView builds (notably Xiaomi MIUI, Huawei, older Samsung) cannot instantiate the full `rive.wasm`** — its imports include Emscripten-runtime functions that the host JS only wires up when it knows it's targeting the full variant. When the runtime guesses wrong (it loads `rive.wasm` but its imports object is shaped for the fallback), instantiation fails with a `LinkError` complaining about the very first missing import (typically `env.abort`).

When that happens, Rive's recovery path is to fetch `rive_fallback.wasm` from `cdn.jsdelivr.net` and try again. **In the offline container that CDN fetch is blocked** (NetGuard, no internet), Rive's promise rejects, and the game freezes on the loading screen with no further error.

#### Required fix

Two changes — both small, both required:

1. **Bundle `rive_fallback.wasm` next to `rive.wasm` in the standalone build.**  
   Add a webpack `CopyWebpackPlugin` rule (or shell step in the build script) that copies both files from `node_modules/@rive-app/canvas/` into `build/assets/rive/`:

   ```javascript
   // webpack.config.js
   const CopyWebpackPlugin = require('copy-webpack-plugin');

   plugins: [
     new CopyWebpackPlugin({
       patterns: [
         { from: 'node_modules/@rive-app/canvas/rive.wasm',          to: 'assets/rive/rive.wasm' },
         { from: 'node_modules/@rive-app/canvas/rive_fallback.wasm', to: 'assets/rive/rive_fallback.wasm' },
       ],
     }),
     // …existing plugins
   ],
   ```

   After building, `build/assets/rive/` must contain BOTH files. Verify with `ls -la build/assets/rive/`.

2. **Force the fallback WASM on `file://` and override the URL to a local path.**  
   In whatever module first imports from `@rive-app/canvas` (typically the Rive monster integration or a top-level bootstrap), set the WASM URL explicitly **before** any `Rive` instance is constructed:

   ```typescript
   import { RuntimeLoader } from '@rive-app/canvas';

   // On file:// (offline container) we cannot rely on Rive's auto-detection
   // or its CDN fallback. The bundled rive_fallback.wasm works in every
   // WebView we ship to, so force it.
   //
   // On HTTP(S) (CDN target / dev server) leave Rive to auto-detect — it will
   // load the full rive.wasm when the browser supports it, and only fall back
   // to the bundled rive_fallback.wasm if needed.
   if (window.location.protocol === 'file:') {
     RuntimeLoader.setWasmUrl('./assets/rive/rive_fallback.wasm');
   }
   ```

   This MUST run before any `new Rive({...})` call, so place it at the top of the module that imports Rive (or in your app's entry-point bootstrap). It is safe to call once at module-load time.

#### Why force the fallback on `file://` instead of probing?

Probing (try `rive.wasm` first, fall back to `rive_fallback.wasm` on failure) sounds appealing but is fragile:

- The "failure" only manifests as a LinkError at instantiation time, well after fetch. Rive's internal recovery currently fetches the fallback from a hard-coded CDN URL — there is no documented public hook to inject a local fallback URL.
- WebView fingerprinting (UA parsing, feature detection) is unreliable across the long tail of Android OEM forks.
- The ~750 KB difference between the two files is negligible after gzip (rive.wasm is ~430 KB compressed, rive_fallback.wasm is ~180 KB compressed) and is bundled inside the APK anyway, so device-side download cost is zero.
- The fallback supports every Rive feature the game uses today; it's only meaningfully slower for very large animation scenes, which FTM does not have.

If at some point FTM ships a Rive scene that demands the full WASM's SIMD/threads (very high-vertex animations, etc.), revisit this choice — but it should still be made explicit, not left to runtime guessing.

#### Summary of the required FTM-side changes for §2h

1. Bundle `rive_fallback.wasm` alongside `rive.wasm` in `build/assets/rive/` (webpack `CopyWebpackPlugin` or equivalent).
2. Call `RuntimeLoader.setWasmUrl('./assets/rive/rive_fallback.wasm')` once at startup when `window.location.protocol === 'file:'`, BEFORE any `Rive` instance is constructed.
3. Do **not** rely on Rive's automatic CDN fallback for `rive_fallback.wasm`. The standalone container blocks all non-`file://` traffic, by design.

---

### 2i. Keep saved state per child (`cr_child_id`)  *(REQUIRED — November 2026)*

Up to four children can share one device. The container tells the game which
child is playing by adding **`cr_child_id=<id>`** to the launch URL, next to
`cr_lang` and `cr_user_id`. `cr_user_id` still identifies the device and is
unchanged. The id is an opaque string (currently a UUID); do not parse it.

The container never reads, moves or clears the game's storage. Keeping
children apart is the game's job:

1. **Read `cr_child_id` once at startup**, before any saved state is read.
2. **When it is present, every piece of learner state** — progress, levels,
   scores, stars, unlocked items, last position, per-learner settings — **is
   stored under a key that includes it.** The required key form is
   `cr:<cr_child_id>:<the key you use today>`.
3. **When it is absent or empty, behave exactly as before** (plain keys). The
   same build must keep working in older containers and in a browser.
4. **Device state stays un-namespaced:** asset/cache flags, build or content
   version markers, and anything the container seeds for you (for example
   FTM's `is_cached`). Rule of thumb: if it would be wrong for a sibling to
   inherit it, namespace it; if it describes the installed files, do not.
5. **Legacy save data.** Data saved before this rule names no child. The
   container adds **`cr_legacy_owner=1`** to the launch URL for exactly one
   child per device — the first one. Only when that flag is present, and only
   once per device, copy each legacy learner key to that child's namespaced
   key **if the namespaced key does not already exist**, then record
   `cr:legacy_adopted` = the child id. Leave the legacy keys in place (an older
   app version may still read them) and never read them again while a
   `cr_child_id` is present. Without the flag, never read legacy keys: a new
   child must start from zero.
6. **Never delete, list or read another child's keys.** A child removed in the
   container simply stops being launched; their keys may remain.
7. **Reporting is unchanged.** Keep sending `cr_event` payloads as specified
   in `standalone-game-spec-data.md`; the container stamps the child onto
   every payload. Anything you derive from saved state (levels completed,
   lifetime totals, `replace` values) must come from the current child's
   namespaced state.
8. Ignore any `cr_*` launch parameter you do not recognise.

Reference implementation — route every learner read/write through it:

```js
// childStorage.js — per-child localStorage for the Curious Reader container.
const params = new URLSearchParams(window.location.search);
const CHILD_ID = params.get('cr_child_id') || '';
const LEGACY_OWNER = params.get('cr_legacy_owner') === '1';
const ADOPTED_KEY = 'cr:legacy_adopted';

const nsKey = (key) => (CHILD_ID ? `cr:${CHILD_ID}:${key}` : key);

export const childStorage = {
  getItem: (key) => localStorage.getItem(nsKey(key)),
  setItem: (key, value) => localStorage.setItem(nsKey(key), value),
  removeItem: (key) => localStorage.removeItem(nsKey(key)),
};

/**
 * Call once at startup, before reading saved state, with the legacy keys that
 * hold learner state (resolve language-dependent key names first).
 */
export function adoptLegacyState(legacyLearnerKeys) {
  try {
    if (!CHILD_ID || !LEGACY_OWNER) return;
    if (localStorage.getItem(ADOPTED_KEY)) return;
    for (const key of legacyLearnerKeys) {
      const legacy = localStorage.getItem(key);
      if (legacy !== null && localStorage.getItem(nsKey(key)) === null) {
        localStorage.setItem(nsKey(key), legacy);
      }
    }
    localStorage.setItem(ADOPTED_KEY, CHILD_ID);
  } catch (e) { /* storage unavailable: play on with empty state */ }
}
```

If legacy key names depend on the language (FTM: `<lang>gamePlayedInfo`),
adopt **every language's** keys in that one pass — enumerate `localStorage`
and match your own key pattern — because adoption runs only once.

---

## 3. What the Game MUST Do

| # | Requirement | Why |
|---|-------------|-----|
| 1 | All static assets (JS, CSS, images, fonts, audio, Rive `.riv` files) **must be reachable from a relative path** from `index.html` | Container serves from `file://` with no web server |
| 2 | **`index.html` must be a self-contained entry point** — all `<script>` and `<link>` tags must point to local files using relative or root-relative paths (root-relative paths are auto-corrected by the container) | Container serves `index.html` directly |
| 3 | **Language data and audio must be in `lang/{langCode}/`** sub-directories | Container's asset-discovery reads SW templates for paths matching this pattern |
| 4 | **A `sw.js` at the web root must list all precacheable assets** in Workbox precache format: `{"url":"<relativePath>","revision":"..."}` | Container's bundling script (`bundle-standalone.js`) reads `sw.js` to build the asset list for the ZIP |
| 5 | **Language-specific audio templates must appear in `sw.js`** as template literals: `` `./lang/${language}/audios/xyz.WAV` `` | Container extracts these to discover per-language audio files |
| 6 | **Game must read language from query param `?cr_lang=<langCode>`** on `window.location.search` | Container passes language by appending `?cr_lang=isixhosa` to the `file://` URI |
| 7 | **All external-service calls (analytics, feature flags, error reporting) must complete or time out within 5 seconds**, or be non-blocking (fire-and-forget) | Game `init()` must reach `handleLoadingScreen()` even offline |
| 8 | **Loading screen dismissal must not depend on network availability** | Players use this app fully offline |
| 9 | **Game state (progress, scores, settings) must use `localStorage`** | `localStorage` works correctly from `file://` URIs in all WebView versions |
| 10 | **Audio must load from relative `./lang/{langCode}/audios/` paths** (not absolute CDN URLs in JSON data files) | All audio must be bundled; CDN URLs in lang JSON cause silent audio failures offline |
| 11 | **Rive's fallback WASM (`rive_fallback.wasm`) must be bundled in `assets/rive/` AND forced via `RuntimeLoader.setWasmUrl(...)` on `file://`** | Many Android WebViews can't instantiate the full `rive.wasm`; Rive's recovery path fetches the fallback from `cdn.jsdelivr.net` which is blocked offline. See §2h. |
| 12 | **Learner state must be stored per child:** when the launch URL carries `cr_child_id`, every learner key is `cr:<cr_child_id>:<key>`; legacy data is adopted only when `cr_legacy_owner=1` is present, once | Up to four children share a device; the container does not separate game storage. See §2i. |

---

## 4. What the Game MUST NOT Do

| # | Prohibition | Why |
|---|-------------|-----|
| 1 | **Must NOT block init on any external HTTPS network call without a timeout** | TCP timeouts can be 75 s; loading screen hangs |
| 2 | **Must NOT require service worker registration for core gameplay** | SW registration always fails from `file://`; it is stubbed out |
| 3 | **Must NOT register a service worker in the `init()` sequence** | Will throw and may abort init chain |
| 4 | **Must NOT check `navigator.onLine` as a gate before allowing gameplay** | `navigator.onLine` may return `true` even when the specific CDN is unreachable |
| 5 | **Must NOT load critical game assets from absolute CDN URLs** in JavaScript at runtime (e.g. `fetch('https://cdn.example.com/…')`) | CDN unavailable offline |
| 6 | **Must NOT use `window.location.origin` to construct asset fetch URLs** without a `file:` protocol guard (it returns `"null"` from `file://`) | Assets would be fetched from `null/path` |
| 7 | **Must NOT use Facebook Pixel, Google Tag Manager, or similar analytics scripts** that inject blocking `<script>` tags | Container removes these from HTML; if loaded from JS they cause console errors |
| 8 | **Must NOT use `BroadcastChannel` without error handling** | May throw in some `file://` WebView contexts |
| 9 | **Must NOT use `Cache API` (`caches.open`, `caches.match`, `Cache.put`, `Cache.add`, `Cache.addAll`)** in any code path that runs on `file://` | `Cache.put`/`add`/`addAll` reject `file://` requests with `"scheme 'file' is unsupported"`. See §2g for the required `loadBinary()` replacement. |
| 9b | **Must NOT use `window.fetch()` for local same-origin assets in builds intended for the standalone container** | Android WebView's `fetch` rejects `file://` URLs (`TypeError: Failed to fetch`). Use the `loadBinary()` XHR helper from §2g for fonts, audio buffers, JSON data files, and Rive `.riv` files. |
| 9d | **Must NOT read or write un-namespaced learner keys while `cr_child_id` is present** (except the one-time legacy adoption in §2i), and must NOT touch another child's keys | One child would continue or overwrite a sibling's progress, silently |
| 9c | **Must NOT use `Promise.all([…asset loaders…])` in a critical-path init step** without `Promise.allSettled` semantics | A single missing/corrupt asset rejects the whole `Promise.all`, leaves the loading screen stuck, and produces no useful error context. See §2g `preloadGameAudios` example. |
| 10 | **Must NOT use WebSockets or EventSource** for game data delivery | These require a running server |
| 11 | **Must NOT `await` analytics/Sentry/feature-flag calls that are not on the critical game path** (scene transitions, loading screen, level events) | Delays UI; risks blocking if network hangs |
| 12 | **Must NOT call `featureFlagService.initialize()` without a timeout wrapper** | `@statsig/js-client` v3 hits `api.statsigcdn.com` and `featureassets.org` with no built-in offline timeout |
| 13 | **Must NOT rely on Rive's automatic WASM fallback on `file://`** — the fallback URL hard-coded in `@rive-app/canvas` points at `cdn.jsdelivr.net` and will be blocked. Bundle `rive_fallback.wasm` and force it via `RuntimeLoader.setWasmUrl(...)`. | See §2h. Without this, the game appears to load all assets, decode all audio, set up all canvases, then silently freeze when Rive's WASM instantiation fails. |

---

## 5. External Services: Graceful-Failure Requirements

The following external services are used by FTM. Each has specific requirements for offline tolerance.

### 5a. Statsig / `@curiouslearning/features`

- **SDK version:** `@statsig/js-client` v3.x (wrapped by `@curiouslearning/features`)
- **Endpoints called at init:** `api.statsigcdn.com`, `featureassets.org`, `prodregistryv2.org`, `statsigapi.net`, `cloudflare-dns.com`
- **Required:** Wrap `featureFlagService.initialize()` in `Promise.race([…, timeout(5000)])` + try/catch (see §2a). When offline, all gates default to `false` — this is acceptable behaviour.
- **Must NOT:** `await featureFlagService.initialize()` without the timeout wrapper.

### 5b. Firebase Analytics / `@curiouslearning/analytics`

> **Cross-reference:** This section covers the **legacy CDN** reporting path
> only. For the container (standalone) target, prefer reporting via the host
> bridge per `docs/standalone-game-spec-data.md`. The container itself no
> longer uses GA4; new games should report through the bridge, not directly
> to GA4.

- **Endpoints called at init:** `firebase.googleapis.com`, `firebaseinstallations.googleapis.com`, `www.googletagmanager.com`
- **Required:** Wrap `AnalyticsIntegration.initializeAnalytics()` in `Promise.race([…, timeout(5000)])` + try/catch (see §2a). All subsequent `track()` calls must be fire-and-forget (see §2f).
- **Must NOT:** `await` analytics track calls inside gameplay flow.

### 5c. Sentry

- **Endpoints called:** `*.ingest.sentry.io`, `sentry.io`
- **Required:** No change needed — Sentry's `captureException` and `captureMessage` are already async/fire-and-forget. However ensure `Sentry.init()` is not `await`-ed.
- **Must NOT:** Import `@sentry/browser` in a way that causes network calls during module evaluation (importing the module itself is fine; it initialises lazily).

> **Note:** The container's WebView injector already intercepts `fetch` and `XHR` calls to all of the above domains and returns instant mock 200 responses when the game is served from `file://`. The source-level changes above are belt-and-suspenders protection for cases where the injector does not run (e.g. the game is loaded from a CDN fallback URL).

### 5d. Standalone build target — ELIMINATE startup network chatter  *(REQUIRED for new games)*

The §5a–§5c rules are minimum graceful-failure requirements for the legacy CDN target. **For the standalone build target the same calls must not fire at all.** Container-level NetGuard blocking (see container `lib/offlineGames.ts#patchGameHtml`) is a defensive backstop — it should remain a no-op in steady state. If the container's logs show any `NETGUARD_BLOCK` lines, the upstream game is mis-built.

**Goal:** when the game is loaded from a `file://` origin (or built with `STANDALONE=true`), the only outbound network calls allowed are Firebase Analytics measurement events (which succeed when the device happens to be online and silently queue/discard when offline). Everything else — feature-flag initialisation, GTM script loading, Firebase Remote Config / dynamic webConfig fetch — must be statically excluded from the build.

**Required behaviour matrix:**

| Call category | Standalone build (`file://`) — REQUIRED | Standard build (CDN) |
|---|---|---|
| Statsig init (`featureassets.org`, `prodregistryv2.org`, `statsigapi.net`, `api.statsigcdn.com`) | Not present in the bundle. `featureFlagService` must be a build-time stub returning `false` for every gate. | Wrapped per §5a. |
| Google Tag Manager (`googletagmanager.com/gtag/js`) | Not loaded. `<script src=…gtag…>` must be omitted from `index.html` and never injected at runtime. Firebase Analytics SDK works without GTM — call `getAnalytics(app)` directly. | OK to load. |
| Firebase Web Config dynamic fetch (`firebase.googleapis.com/v1alpha/projects/-/apps/.../webConfig`) | Not used. Pass a static `firebaseConfig` object inline to `initializeApp(config)`. The Firebase web key is safe to ship in the bundle (it is a public client identifier; access control is enforced server-side by Security Rules). | OK to use dynamic fetch. |
| Firebase Installations (`firebaseinstallations.googleapis.com`) | Allowed (fires only after Analytics is used). Fire-and-forget. | Allowed. |
| Firebase Analytics events (`google-analytics.com/g/collect`, `analytics.google.com`) | **Allowed** for game-side GA4 (legacy/optional). Note the **container-side GA4 is gone** — new games should report via the host bridge (`docs/standalone-game-spec-data.md`) rather than direct GA4. When offline, the SDK silently no-ops. | Allowed. |
| Sentry | Not used in standalone builds. Replace `Sentry.init()` with a stub. | OK to use. |

**How to make this conditional in the build:**

Pick ONE of these strategies (the user's preference is the build-flag approach):

- **Build flag (preferred).** Set `process.env.STANDALONE = 'true'` when running webpack for the standalone target. Use `webpack.DefinePlugin` to substitute the literal at build time. Wrap each integration in `if (!STANDALONE) { … }` so the dead code is tree-shaken out:
  ```javascript
  // webpack.config.js
  new webpack.DefinePlugin({
    'process.env.STANDALONE': JSON.stringify(process.env.STANDALONE || 'false'),
  }),
  ```
  Then in source:
  ```typescript
  // src/integrations/featureFlags.ts
  let featureFlagService;
  if (process.env.STANDALONE === 'true') {
    featureFlagService = { initialize: async () => {}, get: () => false };
  } else {
    const { FeatureFlagService } = await import('@curiouslearning/features');
    featureFlagService = new FeatureFlagService(/* ... */);
  }
  ```
- **Runtime origin check (acceptable fallback).** If you cannot add a build flag, gate every integration on `window.location.protocol === 'file:'`. This still loads the SDK code into the bundle (no tree-shaking benefit) but at least prevents the network calls.

**Build artefact:**

Produce a separate `build-standalone/` output directory (or a single `build/` containing the standalone variant when `STANDALONE=true`). The container packs that output into `<engine>-core.zip` + `<engine>-lang-<code>.zip` exactly as documented in §7. Keep `assets/`, `lang/`, fonts, and `index.html` byte-identical between the two build modes; only the JS bundle should differ.

**Verification:**

1. Build with `STANDALONE=true npm run build`.
2. Load the resulting bundle in the container with Block Outside Traffic ON and the device offline.
3. Pull the in-app log (Settings → Debug → View Logs in the container). There must be **zero** `NETGUARD_BLOCK` entries during loading and gameplay.
4. Repeat with the device online and Block Outside Traffic OFF. The only outbound requests in the log should be `google-analytics.com/g/collect` and (optionally) `firebaseinstallations.googleapis.com`. Any other domain is a regression.

---

## 6. Build Requirements

### 6a. Webpack public path

Set `output.publicPath: './'` in `webpack.config.js` so all chunk and asset URLs in the compiled bundle are document-relative. This ensures dynamic `import()` and lazy-loaded chunks resolve correctly from `file://`.

```javascript
// webpack.config.js
output: {
  path: path.resolve(__dirname, './build'),
  filename: 'feedTheMonster.js',
  publicPath: './',    // ← required for file:// compatibility
},
```

### 6b. Source maps

Do not include `.map` files in the bundled ZIPs — they add significant size with no runtime benefit.

### 6c. Build command

```bash
npm run build
# or, if there is no explicit standalone/production target:
NODE_ENV=production npx webpack --config webpack.config.js
```

The compiled output lands in `build/`:
```
build/
  feedTheMonster.js
  *.css
  assets/
    audios/   ← shared audio (not language-specific)
    fonts/    ← font files referenced by loadAndCacheFont()
    images/   ← all game images, Rive .riv files
  lang/
    {langCode}/
      ftm_{langCode}.json
      audios/   ← per-language letter/word audio files
  index.html
  sw.js
```

---

## 7. ZIP File Specification

### Overview

The container accepts **two ZIP layouts**:

**Layout A — 2-tier (game-style, e.g. FeedTheMonster).** One tile per
(engine, language).

| ZIP | Contents | One per |
|-----|----------|---------|
| **Core ZIP** `<engine>-core.zip` | Engine JS, CSS, shared assets, fonts | Engine version |
| **Language ZIP** `<engine>-lang-<langCode>.zip` | Language JSON data + per-language audio | Language code |

**Layout B — 3-tier (book-style, e.g. CRWebPlayer).** One tile per
(engine, book, language).

| ZIP | Contents | One per |
|-----|----------|---------|
| **Core ZIP** `<engine>-core.zip` | Engine JS, CSS, shared runtime | Engine version |
| **Book ZIP** `<engine>-book-<bookSlug>.zip` | Per-book art, audio, structural data shared across every language of the book | Book |
| **Book/Language ZIP** `<engine>-book-<bookSlug>-lang-<langCode>.zip` | Per-(book, language) text + audio only | (Book, language) |

Both layouts let new content be added by supplying small per-language
(or per-(book, language)) ZIPs without rebuilding or re-shipping the
core engine.

### On-disk extract layout (both layouts)

All tiles for an engine share `cr-offline/engines/<engine>/`. The core
ZIP is extracted exactly once per engine. For Layout B, the book ZIP is
extracted once per (engine, book); the book-lang ZIP carries only the
per-(book, language) text and audio. Sentinels written **last** so a
crashed extract never trips a cache hit:

| Sentinel | Layout | Written when |
|----------|--------|--------------|
| `.cr-core-v9` | A + B | After the engine core ZIP is fully extracted |
| `.cr-complete-v9.<langCode>` | A | After the lang ZIP is fully extracted (= cache-hit sentinel) |
| `.cr-complete-v9.<bookSlug>` | B | After the book ZIP is fully extracted |
| `.cr-complete-v9.<bookSlug>.<langCode>` | B | After the book-lang ZIP is fully extracted (= cache-hit sentinel) |

`isGameCached(appId)` and `scanCachedAppIds` check **only** the
cache-hit sentinel for the tile's layout. Engine-core / per-book
sentinels are tracked for download-skip idempotence, not for cache
presence.

### Icons

Tile icons are NOT bundled inside the ZIPs. They live in
`assets/standalone-icons/<appId>.png`, one icon per tile.

- Layout A: one icon per (engine, lang). Operator drops the PNG.
- Layout B: one icon per (engine, book, lang). The operator helper
  `scripts/fetch-book-icons.js` pulls these from the upstream Curious
  Learning WP manifest by `bookSlug` and writes them under the right
  `appId` filenames.

### Recompression

Upstream game/book repos may ship the ZIPs at any deflate level. CRWP
currently re-zips with level 0 (store-only) for fast extract; FTM
ships at default deflate. The container is agnostic; for context, the
v1.2 CRWP set is ~186 MB on disk vs ~808 MB at default deflate.

### 7a. Core ZIP structure (Layout A example: FeedTheMonster)

Filename: `ftm-core.zip` (versioning is now carried by the container's
manifest pipeline; the bare `ftm-core.zip` filename is what the
generator's classifier expects).

```
index.html
feedTheMonster.js
*.css
assets/
  audios/
    intro.mp3
    ButtonClick.mp3
    PointsAdd.wav
    Cheering-01.mp3
    Cheering-02.mp3
    Cheering-03.mp3
    onDrag.mp3
    timeout.mp3
    LevelWinFanfare.mp3
    LevelLoseFanfare.mp3
    are-you-sure.mp3
    monster_discovered_fanfare.mp3
    monster_evolve.mp3
    treasure_miniGame.mp3
    surprise-bonus-star.mp3
    matchbox.mp3
    shine.mp3
    swoosh.mp3
    jar_filling.mp3
    stone_burn.mp3
    CorrectStoneFinal.mp3
  fonts/
    {all .ttf files referenced by customFonts and getLanguageSpecificFont()}
  images/
    {all .png, .jpg, .jpeg, .webp, .svg files}
  rive/
    {all .riv animation files}
sw.js           ← included for asset-discovery by bundle-standalone.js; not executed
```

**Does NOT include:** any `lang/` directory or language-specific files.

### 7b. Language ZIP structure

Filename: `ftm-lang-{langCode}.zip`  
Example: `ftm-lang-isixhosa.zip`, `ftm-lang-english.zip`

```
lang/
  {langCode}/
    ftm_{langCode}.json        ← language data file (levels, letters, words, prompts)
    audios/
      {all per-language audio files referenced in ftm_{langCode}.json}
```

**Important:** all audio URLs inside `ftm_{langCode}.json` that currently point to absolute CDN URLs (`https://feedthemonster.curiouscontent.org/lang/…`) must be stored as relative paths or the container must rewrite them. The container's current `_rw()` injected script does NOT rewrite paths inside JSON data — only `fetch`/`XHR` URLs.

**Recommended:** before zipping, run a post-process step that rewrites absolute audio/image URLs in the lang JSON to relative equivalents:

```javascript
// Post-process: rewrite absolute CDN URLs → relative paths in lang JSON
const origin = 'https://feedthemonster.curiouscontent.org';
function rewriteUrls(obj) {
  if (typeof obj === 'string') {
    return obj.startsWith(origin) ? obj.slice(origin.length + 1) : obj;
  }
  if (Array.isArray(obj)) return obj.map(rewriteUrls);
  if (obj && typeof obj === 'object') {
    return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, rewriteUrls(v)]));
  }
  return obj;
}
const rewritten = rewriteUrls(langData);
```

After rewriting, audio paths in the JSON become relative (e.g. `lang/isixhosa/audios/LetterA.mp3`) which the container's `_rw()` injector resolves to the correct `file://` path.

### 7c. How the container consumes the ZIPs

When extracted, both ZIPs must merge cleanly into a single directory at:
```
<documentDirectory>/cr-offline/apps/<appId>/
```

Extraction order: Core ZIP first, then Language ZIP(s). Files from the Language ZIP must not overwrite files from the Core ZIP (they occupy different subdirectories).

After extraction, the game is launched as:
```
file://<documentDirectory>/cr-offline/apps/<appId>/index.html?cr_lang={langCode}
```

### 7d. Container-side implementation (shipped)

Container-side support for both Layout A and Layout B is implemented
as of container v1.2:

- **`scripts/build-manifest.js`** classifies each ZIP in
  `assets/standalone-games/` by filename pattern (order matters:
  `bookLang` → `book` → `lang` → `core`), pairs them per layout, and
  emits a single `assets/standalone-games/games-index.json` covering
  both layouts. Tile `appId`s are stable across runs, keyed on
  `(engine, bookSlug ?? "", langCode)`.
- **`assets/standalone-games/engines.json`** — `urlTemplate` supports
  both `{lang}` (always) and `{book}` (book engines only). CRWP's
  template is
  `https://crwebplayer.curiouscontent.org/?cr_book={book}&cr_lang={lang}`.
- **`lib/offlineGames.ts`** extracts the ordered `zips[]` array (core
  → book (Layout B only) → lang) into one shared
  `cr-offline/engines/<engine>/` per engine and writes the sentinels
  documented above.
- **`standalone.config.json`** is now `{ enabled: false, include: [] }`
  — the standalone bundling path is deprecated. All content is
  delivered via on-device download (Layout A and Layout B share the
  same `/api/manifest` and per-ZIP download flow).

> **Operator note:** `scripts/gh-push.js` auto-includes every
> `assets/standalone-games/crwp-*.zip` on disk so the agent can push
> large CRWP ZIP sets without explicit `git add`. Sizes propagate
> through `games-index.json` via `zips[].size`.

---

## 8. HTML Requirements

The game's `index.html` (as committed or generated by the build) must:

1. **Not contain any external `<script src="https://…">` tags for CDN-hosted scripts** (Workbox from CDN, Google Tag Manager, Facebook Pixel init scripts). The container strips these, but their absence avoids errors in the browser console that can confuse debugging.

2. **Not contain `<link rel="manifest">` that points to a `manifest.json`** requiring fetch — safe to include but never required for gameplay.

3. **Load all required JS and CSS from relative paths** — `feedTheMonster.js`, `*.css`.

4. **Not call `navigator.serviceWorker.register()`** inside inline `<script>` blocks. The container stubs `navigator.serviceWorker` to `undefined` before the first external script runs.

5. **Have a `<canvas>` (or placeholder element) ready before JS executes** so the game's DOM queries succeed synchronously.

---

## 9. Verification Checklist

Before submitting a new version of FTM for inclusion in the container:

### 9a. Build-time checks

- [ ] `output.publicPath: './'` is set in webpack config
- [ ] `npm run build` completes without errors
- [ ] No `.map` files in `build/`
- [ ] `build/sw.js` exists and contains Workbox precache entries in `{"url":"…","revision":"…"}` format
- [ ] `build/sw.js` contains lang-audio template literals: `` `./lang/${language}/audios/…` ``
- [ ] `grep -r "src=['\"]/" build/index.html` returns no game-critical local paths (only external `https://` URLs if any)
- [ ] `grep -r "publicPath.*\"\/\"" build/feedTheMonster.js` returns nothing (should be `"./"` not `"/"`)

### 9b. Offline load test (simulated file:// environment)

Open `build/index.html` directly in Chrome (`File → Open File` or `file:///path/to/build/index.html?cr_lang=isixhosa`) with DevTools Network tab set to **Offline**:

- [ ] Loading screen clears within 10 seconds
- [ ] Game canvas renders correctly
- [ ] Language content (letters, words) loads from the JSON file
- [ ] Audio plays when a letter/word is tapped
- [ ] Level completion works and progress is saved to `localStorage`
- [ ] Per-child state (§2i): play with `&cr_child_id=A&cr_legacy_owner=1` after
      playing with no `cr_child_id` → the earlier progress is there. Then
      `&cr_child_id=B` → starts from zero. Progress B, reload as A → A is
      unchanged; reload as B → B's progress is there. Reload with no
      `cr_child_id` → the original legacy progress, untouched since adoption.
- [ ] No JavaScript errors in console (warnings about analytics failing are acceptable)
- [ ] No infinite spinner or stuck loading state

### 9c. ZIP integrity checks

- [ ] Core ZIP contains `index.html`, `feedTheMonster.js`, `assets/` (fonts, images, shared audio)
- [ ] Language ZIP for `isixhosa` contains `lang/isixhosa/ftm_isixhosa.json` and `lang/isixhosa/audios/`
- [ ] Both ZIPs extract without conflict (no overlapping paths)
- [ ] After extracting both ZIPs together: `index.html?cr_lang=isixhosa` loads and plays fully offline

---

## 10. Summary of Required Source Changes (for an AI coding agent)

When cloning `https://github.com/curiouslearning/FeedTheMonsterJS.git`, apply these changes:

1. **`src/feedTheMonster.ts` — `init()` method:**  
   Wrap `await AnalyticsIntegration.initializeAnalytics()` in `Promise.race([…, timeout(5000)])` + try/catch.  
   Wrap `await featureFlagService.initialize()` in `Promise.race([…, timeout(5000)])` + try/catch.  
   Both wraps go around the `await` call itself; the rest of `init()` remains unchanged.

2. **`src/feedTheMonster.ts` — `registerWorkbox()` method:**  
   Add `if (window.location.protocol === 'file:') return;` as the first line.

3. **`src/feedTheMonster.ts` — constructor:**  
   Wrap `new BroadcastChannel(…)` in try/catch. Guard all `this.channel.postMessage(…)` with `if (this.channel)`.

4. **`webpack.config.js`:**  
   Add `publicPath: './'` to the `output` block.

5. **Post-build script (new file: `scripts/rewrite-lang-json.js`):**  
   For each language, read `build/lang/{langCode}/ftm_{langCode}.json`, rewrite absolute CDN audio/image URLs to relative paths, write back. Run this script as part of the standalone ZIP build pipeline.

6. **`scripts/bundle-standalone.js` (or a new `scripts/bundle-standalone-split.js`):**  
   Build one Core ZIP from `build/` excluding `lang/`.  
   Build one Language ZIP per language from `build/lang/{langCode}/` with directory prefix preserved.  
   Output ZIPs to a configurable output directory.

7. **`src/utils/loadBinary.ts` (new file) — see §2g:**  
   Add a single shared `loadBinary(url)` helper that uses `XMLHttpRequest` when `window.location.protocol === 'file:'` and `fetch` + Cache Storage on HTTP(S).

8. **`src/feedTheMonster.ts` — `loadAndCacheFont()`:**  
   Replace the `fetch(url) → caches.open() → cache.put()` body with `const buf = await loadBinary(url);` then build the `FontFace` from the buffer. The Cache Storage API must not be touched on `file://` (it always rejects).

9. **`src/feedTheMonster.ts` — `preloadGameAudios()`:**  
   Switch from `Promise.all(...)` to `Promise.allSettled(...)`. Inside each loader, use `loadBinary(url)` and wrap `decodeAudioData` in try/catch with a 1-frame silent-buffer fallback so a single bad audio file cannot strand the loading bar at 0%.

10. **Audit:**  
   `grep -rE "fetch\\(|caches\\.open\\(" src/` — every match that targets a local same-origin asset must be migrated to `loadBinary()`. Network calls to `https://` endpoints (analytics, feature flags) keep their `fetch`.

11. **Bundle Rive's fallback WASM and force its use on `file://` — see §2h:**  
   Add a `CopyWebpackPlugin` (or equivalent) rule that copies BOTH `node_modules/@rive-app/canvas/rive.wasm` AND `node_modules/@rive-app/canvas/rive_fallback.wasm` into `build/assets/rive/`. Then, in whichever module first imports from `@rive-app/canvas`, call `RuntimeLoader.setWasmUrl('./assets/rive/rive_fallback.wasm')` once at startup — guarded by `if (window.location.protocol === 'file:')` — BEFORE any `Rive` instance is constructed. Without this, the game freezes on the loading screen on Android WebViews that can't instantiate the full `rive.wasm`, because Rive's recovery path tries to fetch the fallback from `cdn.jsdelivr.net` which is blocked offline.

---

*Document version: 1.5 — November 2026*  
*Applies to: FeedTheMonsterJS and CRWebPlayer (both at commit HEAD), container app (Curious Reader) SDK 54 build, container sentinel `.cr-complete-v9` / `.cr-core-v9`.*

*Changelog:*
- *1.5 — 2026-11-16 — Claude Code — Added §2i "Keep saved state per child (`cr_child_id`)": new `cr_child_id` and `cr_legacy_owner` launch parameters, the `cr:<cr_child_id>:<key>` key form, one-time legacy adoption, and a reference `childStorage` module. Added §3 row 12, §4 prohibition 9d and a §9b check. Container side: PRD R-22, DEVSPEC §7A / §10.4.*
- *1.4 — 2026-06-14 — Replit Agent — Added a top-of-doc cross-reference to the new `docs/standalone-game-spec-data.md` (the canonical, game-facing data-reporting contract: `cr_event` envelope/transport/collections/semantics) and noted the host bridge is the supported reporting path; added the same cross-reference in §5b; updated §5d's allowed-traffic table to note that container-side GA4 is gone and new games should prefer the bridge over direct GA4 (game-side GA4 stays permitted for CDN builds only). No structural changes.*
- *1.3 — 2026-05-25 — Replit Agent — §7 overview rewritten for two ZIP layouts: Layout A (2-tier game-style, e.g. FTM) and Layout B (3-tier book-style, e.g. CRWP, with per-engine + per-book + per-(book, lang) ZIPs). Documented the shared `cr-offline/engines/<engine>/` extract layout with the four sentinels (`.cr-core-v9`, `.cr-complete-v9.<langCode>`, `.cr-complete-v9.<bookSlug>`, `.cr-complete-v9.<bookSlug>.<langCode>`) and clarified which one is the cache-hit sentinel. Documented `assets/standalone-icons/<appId>.png` icon convention and the `scripts/fetch-book-icons.js` operator helper for book-tile icons. Added recompression note (CRWP store-only ZIPs vs FTM default deflate). §7d rewritten as "shipped": classifier order, engine-shared extract, `urlTemplate` `{book}` placeholder, `standalone.config.json` deprecation, `scripts/gh-push.js` auto-include. Top-of-doc target list expanded to include CRWebPlayer; container name corrected to "Curious Reader" and sentinel marker bumped to v9.*
- *1.2 — Added §2h "Rive: bundle the fallback WASM and force its use on `file://`" after observing FTM hang on Rive WASM instantiation in the container (May 2026). Added §3 row 11, §4 prohibition 13, §10 item 11. Bumped HTML-patch marker reference to `.cr-complete-v8` (the container's `is_cached` localStorage seed that bypasses FTM's SW-driven loading bar).*
- *1.1 — Added §2g "Local-asset loaders must NOT use `fetch()` or the Cache API on `file://`" after observing `loadAndCacheFont` failures in production. Added §4 prohibitions 9, 9b, 9c. Added §10 items 7–10.*
- *1.0 — Initial spec, April 2026.*
