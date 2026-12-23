import React, { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import {
  Alert,
  StyleSheet,
  View,
  Text,
  Pressable,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { useLocalSearchParams, router, useFocusEffect, useIsFocused } from 'expo-router';
import { WebView } from 'react-native-webview';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as ScreenOrientation from 'expo-screen-orientation';
import Constants from 'expo-constants';
import Colors from '@/constants/colors';
import { t } from '@/lib/i18n';
import { useAppContext } from '@/lib/AppContext';
import * as FileSystem from 'expo-file-system/legacy';
import {
  buildLocalUri,
  getInstallDir,
  OFFLINE_GAMES_DIR,
  type ContentScope,
} from '@/lib/offlineGames';
import { saveFtmProgress, buildFtmProgressScript, ftmLevelsCompleted } from '@/lib/ftmProgress';
import { markSummaryDue } from '@/lib/crEvents';
import { appLog } from '@/lib/appLog';
import { withChildLaunchParams, type ChildLaunch } from '@/lib/childLaunch';
import { PARENT_AUDIENCE_ID, setParentSessionActive } from '@/lib/crEvents/deviceState';
import { logOfflineQaLoadEnd } from '@/lib/offlineQaLog';
import { ingestCrEvent } from '@/lib/crEvents/ingest';
import { checkMilestones } from '@/lib/milestones';
import { Fonts } from '@/constants/theme';

// file:// WebView serving does not work reliably in Expo Go (development client).
// In a real production build (standalone APK / IPA) file:// access works fine.
// Detect the execution context so we can skip local serving in Expo Go.
const isExpoGo = Constants.executionEnvironment === 'storeClient';

// Root of every downloaded game and book (`cr-offline/`). On iOS a file://
// page may only read what `allowingReadAccessToURL` grants; without it the
// WebView grants the index.html file alone, so the game's scripts, images and
// audio (siblings, the engine dir and `lang/<code>/…`) fail to load.
const OFFLINE_ROOT_URI = (FileSystem.documentDirectory ?? '') + 'cr-offline/';

const ALLOWED_DOMAINS = [
  'feedthemonster.curiouscontent.org',
  'curiouscontent.org',
  'curiouslearning.org',
  'devcuriousreader.wpcomstaging.com',
];

function isAllowedUrl(navUrl: string): boolean {
  try {
    const parsed = new URL(navUrl);
    return ALLOWED_DOMAINS.some(
      (domain) =>
        parsed.hostname === domain || parsed.hostname.endsWith('.' + domain),
    );
  } catch {
    return false;
  }
}

// How long to wait for the game's React app to mount before falling back to the
// remote URL.  This timer is cancelled via the 'game_ready' postMessage (sent by
// the injected poll script once document.getElementById('root') has children).
// It only fires if the JS never executes — e.g. missing files after a failed
// extraction.  15 s gives slow devices plenty of time to read large bundles.
const LOCAL_LOAD_TIMEOUT_MS = 15000;

export default function WebViewScreen() {
  const { url, title, appId, orientation, manifestId, contentSource, audience } =
    useLocalSearchParams<{
      url: string;
      title: string;
      appId: string;
      orientation?: string;
      manifestId?: string;
      contentSource?: string;
      /** 'parent' when a parent-targeted app is opened from Parent home. */
      audience?: string;
    }>();
  const forParent = audience === 'parent';
  const insets = useSafeAreaInsets();
  const webViewRef = useRef<WebView>(null);
  // Crashlytics (1.2.0): "dispatchViewManagerCommand: found null reactTag" —
  // React Native throws synchronously when a view command (injectJavaScript,
  // reload, goBack) reaches a WebView whose native node is already gone,
  // e.g. a delayed inject firing after the screen unmounted. Every command
  // goes through this guard: skipped once unmounted, never allowed to throw.
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const withWebView = useCallback((label: string, fn: (wv: WebView) => void) => {
    if (!mountedRef.current) return;
    const wv = webViewRef.current;
    if (!wv) return;
    try {
      fn(wv);
    } catch (e) {
      appLog('WV_WARN', `${label} skipped: ${String(e).slice(0, 100)}`);
    }
  }, []);
  const injectJs = useCallback(
    (label: string, script: string) => withWebView(label, (wv) => wv.injectJavaScript(script)),
    [withWebView],
  );
  // The page exists only while this screen is in focus, so a game that another
  // screen covers stops, sound included (DEVSPEC §10.3).
  const isFocused = useIsFocused();
  const [isLoading, setIsLoading] = useState(true);
  const [loadProgress, setLoadProgress] = useState(0);
  const [error, setError] = useState(false);
  const [orientationReady, setOrientationReady] = useState(Platform.OS === 'web');

  const {
    noteAppOpened,
    startAppPlay,
    crUserId,
    selectedLanguage,
    locallyAvailableAppIds,
    blockOutsideTraffic,
    enterChildArea,
    exitChildArea,
    activeChildId,
    legacyOwnerChildId,
  } = useAppContext();

  // The child playing is fixed for the life of this WebView (DEVSPEC §7A.1):
  // captured once at mount so a background state change can't re-key the URL.
  // A parent-targeted app opened from Parent home runs for the PARENT: it gets
  // the pseudo id 'parent' (its own saved state, never a child's) and none of
  // its time or reports count for a child.
  const childLaunchRef = useRef<ChildLaunch | null>(
    forParent
      ? { childId: PARENT_AUDIENCE_ID, legacyOwner: false }
      : activeChildId
        ? { childId: activeChildId, legacyOwner: activeChildId === legacyOwnerChildId }
        : null,
  );
  useFocusEffect(
    useCallback(() => {
      if (!forParent) return;
      setParentSessionActive(true);
      return () => setParentSessionActive(false);
    }, [forParent]),
  );
  const childLaunch = childLaunchRef.current;

  // Child-only play tracking: time in a game counts toward the ad-conversion
  // play milestones (the brief blur while navigating home↔game is bridged
  // inside the context, so no session is double-counted).
  useFocusEffect(
    useCallback(() => {
      if (forParent) return;
      enterChildArea();
      return () => exitChildArea();
    }, [enterChildArea, exitChildArea, forParent]),
  );

  // Keep a ref so timer/message closures always read the latest value
  const blockOutsideTrafficRef = useRef(blockOutsideTraffic);
  useEffect(() => {
    blockOutsideTrafficRef.current = blockOutsideTraffic;
  }, [blockOutsideTraffic]);

  // Capture the most recent WebView error for the debug alert
  const lastWebViewErrorRef = useRef<string | null>(null);
  // Track game_ready receipt
  const gameReadyReceivedRef = useRef(false);

  // ── Asset-failure aggregator ────────────────────────────────────────────────
  // Our injected fetch + decodeAudioData shims report each broken asset via
  // postMessage('asset_failure').  Collect them here and, after a debounce,
  // surface a single popup listing what failed (only when Block Outside Traffic
  // is ON — devs testing online don't need this).
  type AssetFailure = { url: string; stage: string; err: string };
  const assetFailuresRef = useRef<AssetFailure[]>([]);
  const assetPopupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const assetPopupShownRef = useRef(false);

  const recordAssetFailure = useCallback((f: AssetFailure) => {
    assetFailuresRef.current.push(f);
    // Cap stored failures to avoid runaway memory if the game tries hundreds
    if (assetFailuresRef.current.length > 50) {
      assetFailuresRef.current = assetFailuresRef.current.slice(-50);
    }
    // Only popup when Block Outside Traffic is ON, and only once per session
    if (!blockOutsideTrafficRef.current || assetPopupShownRef.current) return;
    // Debounce so we collect the full burst before alerting
    if (assetPopupTimerRef.current) clearTimeout(assetPopupTimerRef.current);
    assetPopupTimerRef.current = setTimeout(() => {
      if (assetPopupShownRef.current) return;
      assetPopupShownRef.current = true;
      const failures = assetFailuresRef.current;
      const count = failures.length;
      // Build a short sample (first few unique URLs) for the alert body
      const uniqueUrls = Array.from(new Set(failures.map(f => {
        // Strip everything before the asset filename for readability
        const u = f.url;
        const idx = Math.max(u.lastIndexOf('/'), u.lastIndexOf('\\'));
        return idx >= 0 ? u.slice(idx + 1) : u;
      })));
      const sample = uniqueUrls.slice(0, 5).join('\n  • ');
      const more = uniqueUrls.length > 5 ? `\n  …and ${uniqueUrls.length - 5} more` : '';
      Alert.alert(
        'Missing or broken assets',
        `${count} asset failure${count === 1 ? '' : 's'} were caught and silenced so the game could continue.\n\nFiles:\n  • ${sample}${more}\n\nSee the in-app log for the full list (filter "ASSET_FAIL").`,
        [{ text: 'OK' }],
      );
    }, 2500);
  }, []);
  // One-shot handler injected by the timeout diagnostic to capture DOM state
  const domDiagHandlerRef = useRef<((e: { nativeEvent: { data: string } }) => void) | null>(null);

  const numericId = appId ? Number(appId) : NaN;
  const storageScope = useMemo<ContentScope>(
    () => ({
      manifestId: manifestId || undefined,
      source:
        contentSource === 'PUBLIC' || contentSource === 'CMS'
          ? contentSource
          : undefined,
    }),
    [contentSource, manifestId],
  );

  // Capture isLocallyAvailable ONCE at mount so the URL never switches
  // mid-session if locallyAvailableAppIds updates in the background.
  //
  // Note: file:// WebView loading is known to be unreliable inside Expo Go
  // (sandbox differences vs. a production build) but we still attempt it
  // because the alternative — falling through to the live URL — fails
  // closed for engines whose CDN host is unreachable from the dev
  // environment (e.g. crwebplayer.curiouscontent.org). End users on a
  // real build will always hit the file:// path; in Expo Go the WebView
  // error handler below will fall back to remote if file:// fails.
  const isLocallyAvailableAtMount = useRef(
    !isNaN(numericId) && locallyAvailableAppIds.has(numericId),
  );
  const [usingLocalFile, setUsingLocalFile] = useState(isLocallyAvailableAtMount.current);

  // ── Mount log ──────────────────────────────────────────────────────────────
  useEffect(() => {
    appLog('MOUNT', [
      `appId=${appId}`,
      `isExpoGo=${isExpoGo}`,
      `numericId=${numericId}`,
      `inAvailableSet=${locallyAvailableAppIds.has(numericId)}`,
      `usingLocalFile=${isLocallyAvailableAtMount.current}`,
      `title="${title}"`,
    ].join(' '));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Build the URL from the mount-time snapshot so it doesn't change.
  const remoteUrl = useMemo(() => {
    if (!url) return '';
    if (!crUserId) return url;
    try {
      const parsed = new URL(url);
      parsed.searchParams.set('cr_user_id', crUserId);
      return parsed.toString();
    } catch {
      return url;
    }
  }, [url, crUserId]);

  const localFileUrl = useMemo(() => {
    if (!url || !usingLocalFile || isNaN(numericId)) return '';
    return buildLocalUri(numericId, url, crUserId, storageScope);
  }, [url, usingLocalFile, numericId, crUserId, storageScope]);

  // cr_child_id (+ cr_legacy_owner for the first child) tell the game whose
  // saved state to use (DEVSPEC §10.4, game spec §2i).
  const finalUrl = withChildLaunchParams(
    usingLocalFile && localFileUrl ? localFileUrl : remoteUrl,
    childLaunch,
  );

  // When serving from file://, inject a script BEFORE the game's JS runs that:
  // 1. Rewrites root-relative fetch/XHR/Audio URLs to the correct file:// path
  // 2. Polls the DOM and posts a 'game_ready' message once the React app mounts
  //    so we know the JS actually executed (not just the HTML shell loaded).
  const localPathRewriteScript = useMemo(() => {
    if (!usingLocalFile || !localFileUrl) return null;
    // Derive the app directory URL from the file URL (strip index.html and query)
    const appDirUrl = localFileUrl.replace(/\/index\.html.*$/, '/');
    const escaped = appDirUrl.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    return `
(function() {
  try {
    var _d = '${escaped}';
    function _rw(u) {
      if (typeof u === 'string' && u.charAt(0) === '/' && u.charAt(1) !== '/') {
        return _d + u.slice(1);
      }
      return u;
    }
    // ── Console forwarding ───────────────────────────────────────────────────
    // Hijack console.log/info/warn/error so messages from the game (including
    // FTM's own '[CRStandalone] Analytics init failed/timed out:' warnings,
    // unhandled rejections, stack traces, etc.) are surfaced in the container
    // in-app log.  This is essential for diagnosing why the game's loading
    // screen hangs without progress — FTM itself logs its progress through
    // init() but those logs are otherwise invisible in the WebView.
    function _shortStr(v) {
      try {
        if (v === undefined) return 'undefined';
        if (v === null) return 'null';
        if (typeof v === 'string') return v;
        if (v instanceof Error) return v.message + (v.stack ? ' | ' + String(v.stack).split('\\n').slice(0, 3).join(' | ') : '');
        if (typeof v === 'object') { try { return JSON.stringify(v).slice(0, 300); } catch(e) { return '[object]'; } }
        return String(v);
      } catch(e) { return '[err]'; }
    }
    function _emitLog(level, args) {
      try {
        if (!window.ReactNativeWebView) return;
        var parts = [];
        for (var i = 0; i < args.length; i++) parts.push(_shortStr(args[i]));
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'webview_log', level: level, msg: parts.join(' ').slice(0, 500)
        }));
      } catch(e) {}
    }
    var _origLog = console.log, _origInfo = console.info, _origWarn = console.warn, _origErr = console.error;
    console.log = function() { _emitLog('log', arguments); try { _origLog.apply(console, arguments); } catch(e) {} };
    console.info = function() { _emitLog('info', arguments); try { _origInfo.apply(console, arguments); } catch(e) {} };
    console.warn = function() { _emitLog('warn', arguments); try { _origWarn.apply(console, arguments); } catch(e) {} };
    console.error = function() { _emitLog('error', arguments); try { _origErr.apply(console, arguments); } catch(e) {} };
    window.addEventListener('error', function(ev) {
      _emitLog('error', ['[window.error]', (ev && ev.message) || 'unknown', ev && ev.filename, ev && ev.lineno]);
    });
    window.addEventListener('unhandledrejection', function(ev) {
      _emitLog('error', ['[unhandledrejection]', ev && ev.reason && (ev.reason.message || ev.reason)]);
    });
    // ── Defensive audio loader ─────────────────────────────────────────────────
    // FTM's preloadGameAudios() runs Promise.all() on a list of audio fetches.
    // If ANY fetch or decode rejects, the whole init() chain throws and the
    // game's loading screen hangs at 0% forever (handleLoadingScreen never runs).
    // We can't monkey-patch the module-scoped audio class from outside, but we
    // CAN intercept fetch() for audio URLs and AudioContext.decodeAudioData() so
    // that a failing asset becomes a silent buffer instead of a rejection.
    // Each failure is reported via 'asset_failure' so the container can show a
    // popup (gated on the Block Outside Traffic toggle).
    function _isAudioUrl(u) {
      try { return /\.(mp3|wav|ogg|m4a|aac)(\?|#|$)/i.test(String(u)); } catch(e) { return false; }
    }
    function _reportAssetFailure(url, stage, errMsg) {
      try {
        if (!window.ReactNativeWebView) return;
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'asset_failure',
          url: String(url).slice(0, 300),
          stage: stage,
          err: String(errMsg || '').slice(0, 200)
        }));
      } catch(e) {}
    }
    // Wrap fetch (already wrapped above for blocking, so we wrap again)
    var _fetchWithBlockShim = window.fetch;
    window.fetch = function(input, init) {
      var url = typeof input === 'string' ? input : (input && typeof input.url === 'string' ? input.url : '');
      if (!_isAudioUrl(url)) return _fetchWithBlockShim.call(this, input, init);
      // Audio fetch — wrap so failure is logged and replaced with empty body
      return _fetchWithBlockShim.call(this, input, init).then(function(resp) {
        if (resp && resp.ok) return resp;
        _reportAssetFailure(url, 'fetch', 'HTTP ' + (resp && resp.status));
        // Return a fake-OK response with empty arrayBuffer so caller doesn't throw
        return new Response(new ArrayBuffer(0), { status: 200, headers: { 'Content-Type': 'audio/mpeg' } });
      }).catch(function(err) {
        _reportAssetFailure(url, 'fetch', (err && err.message) || String(err));
        return new Response(new ArrayBuffer(0), { status: 200, headers: { 'Content-Type': 'audio/mpeg' } });
      });
    };
    // Wrap AudioContext.decodeAudioData — accepts both Promise and callback styles.
    // On failure, return a silent (zero-length) AudioBuffer so caller resolves.
    function _patchDecode(ctxProto) {
      if (!ctxProto || !ctxProto.decodeAudioData || ctxProto.__crPatched) return;
      var _origDecode = ctxProto.decodeAudioData;
      ctxProto.decodeAudioData = function(buffer, onSuccess, onError) {
        var self = this;
        function _silent() {
          try { return self.createBuffer(2, 1, self.sampleRate || 44100); }
          catch(e) { return null; }
        }
        return new Promise(function(resolve, reject) {
          var settled = false;
          try {
            var p = _origDecode.call(self, buffer, function(decoded) {
              if (settled) return; settled = true;
              if (onSuccess) try { onSuccess(decoded); } catch(e) {}
              resolve(decoded);
            }, function(err) {
              if (settled) return; settled = true;
              _reportAssetFailure('(audio buffer)', 'decode', (err && err.message) || String(err));
              var s = _silent();
              if (s) { resolve(s); } else { reject(err); }
            });
            // If implementation returns a Promise (modern), wire it too
            if (p && typeof p.then === 'function') {
              p.then(function(decoded) {
                if (settled) return; settled = true;
                resolve(decoded);
              }).catch(function(err) {
                if (settled) return; settled = true;
                _reportAssetFailure('(audio buffer)', 'decode', (err && err.message) || String(err));
                var s = _silent();
                if (s) { resolve(s); } else { reject(err); }
              });
            }
          } catch(syncErr) {
            if (settled) return; settled = true;
            _reportAssetFailure('(audio buffer)', 'decode-sync', (syncErr && syncErr.message) || String(syncErr));
            var s = _silent();
            if (s) { resolve(s); } else { reject(syncErr); }
          }
        });
      };
      ctxProto.__crPatched = true;
    }
    try { _patchDecode(window.AudioContext && window.AudioContext.prototype); } catch(e) {}
    try { _patchDecode(window.webkitAudioContext && window.webkitAudioContext.prototype); } catch(e) {}
    // ── External-domain blocker ───────────────────────────────────────────────
    // Games like FeedTheMonster call external services (Statsig feature flags,
    // Firebase Analytics, Sentry) at startup inside an un-guarded async chain.
    // Without internet those calls hang indefinitely (TCP timeout), leaving the
    // game's own loading screen permanently visible because handleLoadingScreen()
    // only runs AFTER they complete.  We intercept fetch/XHR for those domains
    // and return instant 200 mock responses so the init chain finishes offline.
    // The @statsig/js-client v3 SDK (used by @curiouslearning/features) uses
    // DIFFERENT domains from the old v1 Statsig SDK. The v3 endpoints are:
    //   api.statsigcdn.com, featureassets.org, prodregistryv2.org, statsigapi.net
    // The old featuregates.org / statsig.com endpoints are NOT used by v3.
    // Firebase installations and Google Tag Manager are hit during analytics init.
    var _blocked = [
      // Statsig v3 (the actual domains @curiouslearning/features uses):
      'statsigcdn.com','featureassets.org','prodregistryv2.org','statsigapi.net',
      // Statsig v1 legacy (in case older game versions are loaded):
      'featuregates.org','statsig.com','statsig.net',
      // Firebase + Google services:
      'googleapis.com','firebaseapp.googleapis.com','firebaseinstallations.googleapis.com',
      // Google Analytics / Tag Manager:
      'google-analytics.com','analytics.google.com','googletagmanager.com',
      // DNS-over-HTTPS (Statsig v3 uses Cloudflare DoH for network checks):
      'cloudflare-dns.com',
      // Error reporting:
      'sentry.io','ingest.sentry.io',
    ];
    function _isBlocked(url) {
      try {
        var h = new URL(url).hostname;
        for (var i = 0; i < _blocked.length; i++) {
          if (h === _blocked[i] || h.endsWith('.' + _blocked[i])) return true;
        }
      } catch(e) {}
      return false;
    }
    function _mockOk(body) {
      try {
        return Promise.resolve(new Response(body || '{}', {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        }));
      } catch(e) {
        // If Response constructor not available, return a resolved promise
        return Promise.resolve({ ok: true, status: 200, json: function(){ return Promise.resolve({}); }, text: function(){ return Promise.resolve('{}'); } });
      }
    }
    function _statsigMock() {
      return _mockOk(JSON.stringify({
        feature_gates:{}, dynamic_configs:{}, layer_configs:{},
        user:{}, time:0, has_updates:false, sdkInfo:{}
      }));
    }
    // ── Patched fetch ─────────────────────────────────────────────────────────
    var _f = window.fetch;
    window.fetch = function(input, init) {
      var url = typeof input === 'string' ? input : (input && typeof input.url === 'string' ? input.url : '');
      if (_isBlocked(url)) {
        // Statsig v3 uses statsigcdn.com, featureassets.org, prodregistryv2.org
        var isStatsig = url.indexOf('statsig') !== -1 || url.indexOf('featuregates') !== -1
          || url.indexOf('featureassets') !== -1 || url.indexOf('prodregistryv2') !== -1;
        return isStatsig ? _statsigMock() : _mockOk('{}');
      }
      return _f.call(this, typeof input === 'string' ? _rw(input) : input, init);
    };
    // ── Patched XHR ───────────────────────────────────────────────────────────
    // Redirect blocked XHR calls to a data: URL so WebKit handles the response
    // lifecycle normally (readyState=4, status=200) without Object.defineProperty hacks.
    var _MOCK_DATA_URL = 'data:application/json,%7B%7D'; // {}
    var _STATSIG_DATA_URL = 'data:application/json,%7B%22feature_gates%22%3A%7B%7D%2C%22dynamic_configs%22%3A%7B%7D%2C%22layer_configs%22%3A%7B%7D%2C%22has_updates%22%3Afalse%7D';
    var _xo = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function(m, u, a, us, pw) {
      if (_isBlocked(u)) {
        var isStatsig = u.indexOf('statsig') !== -1 || u.indexOf('featuregates') !== -1
          || u.indexOf('featureassets') !== -1 || u.indexOf('prodregistryv2') !== -1;
        return _xo.call(this, 'GET', isStatsig ? _STATSIG_DATA_URL : _MOCK_DATA_URL, true);
      }
      return _xo.call(this, m, _rw(u), a !== undefined ? a : true, us, pw);
    };
    var _Au = window.Audio;
    if (_Au) { window.Audio = function(src) { return new _Au(_rw(src)); }; }

    // Signal native side once local scripts have loaded, cancelling the
    // remote-URL fallback timer.  Different games use different root IDs
    // (Curious Reader → #root, Feed The Monster → varies), so we use
    // document.readyState === 'complete' as the primary signal — it fires
    // when ALL scripts and resources have finished loading.
    var _signalled = false;
    function _signalReady() {
      if (_signalled) return;
      // Only mark signalled if postMessage actually succeeds.
      // window.ReactNativeWebView may be undefined during injectedJavaScriptBeforeContentLoaded
      // on Android file:// pages — keep retrying until the bridge is available.
      try {
        if (window.ReactNativeWebView) {
          _signalled = true;
          window.ReactNativeWebView.postMessage(
            JSON.stringify({ type: 'game_ready' })
          );
        }
      } catch(e) {}
    }
    // Primary: readystatechange event (fires even for non-React games)
    document.addEventListener('readystatechange', function() {
      if (document.readyState === 'complete') { _signalReady(); }
    });
    // Fallback poll: also check common root element IDs having content
    // (handles cases where readystatechange fires before React mounts)
    var _rootIds = ['root', 'app', 'main', 'game', 'ftm-root', 'container'];
    var _poll = setInterval(function() {
      try {
        if (document.readyState === 'complete') {
          clearInterval(_poll);
          _signalReady();
          return;
        }
        for (var i = 0; i < _rootIds.length; i++) {
          var el = document.getElementById(_rootIds[i]);
          if (el && el.childElementCount > 0) {
            clearInterval(_poll);
            _signalReady();
            return;
          }
        }
      } catch(e) {}
    }, 300);
    // Stop polling after 30 s regardless (native timer handles fallback)
    setTimeout(function() { clearInterval(_poll); }, 30000);
  } catch(e) {}
})();
true;`.trim();
  }, [usingLocalFile, localFileUrl]);

  // FTM progress tracking — only active for feedthemonster games
  const crLang = useMemo(() => {
    if (!url) return null;
    try { return new URL(url).searchParams.get('cr_lang'); } catch { return null; }
  }, [url]);
  const isFtmGame = useMemo(() => Boolean(url && url.includes('feedthemonster')), [url]);
  const ftmProgressScript = useMemo(
    () => (isFtmGame && crLang ? buildFtmProgressScript(crLang, childLaunch) : null),
    [isFtmGame, crLang, childLaunch],
  );

  // If we're loading from a local file and the game's JS never starts,
  // fall back to the remote URL so the user isn't stuck on a blank screen.
  // Cancelled by handleMessage when it receives { type: 'game_ready' }.
  const localLoadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleMessage = useCallback(async (event: { nativeEvent: { data: string } }) => {
    // Let the one-shot dom_diag handler intercept its own message first
    if (domDiagHandlerRef.current) {
      domDiagHandlerRef.current(event);
    }
    try {
      const msg = JSON.parse(event.nativeEvent.data);
      if (msg.type === 'game_ready') {
        gameReadyReceivedRef.current = true;
        appLog('GAME_READY', `received appId=${appId} — cancelling fallback timer`);
        // Game JS is running — dismiss the loading overlay (onLoadEnd may never fire
        // on Android for file:// pages, so we must also clear it here)
        appLog('LOADING_OFF', `appId=${appId} via=GAME_READY`);
        setIsLoading(false);
        // Cancel the local-file fallback timer
        if (localLoadTimerRef.current) {
          clearTimeout(localLoadTimerRef.current);
          localLoadTimerRef.current = null;
        }
      } else if (msg.type === 'load_diag') {
        appLog('DOM_STATE', `appId=${appId} readyState=${msg.readyState} bodyLen=${msg.bodyLen} hasRNBridge=${msg.hasRNBridge} scripts=[${(msg.scripts as string[]).join(',')}]`);
      } else if (msg.type === 'ftm_progress' && msg.lang) {
        // A parent's own play never becomes a child's progress or a milestone.
        if (forParent) return;
        const newLevel = await saveFtmProgress(
          msg.lang,
          msg.maxLevel ?? 0,
          msg.levelCount ?? 0,
          childLaunchRef.current?.childId,
        );
        // Send it when the child leaves, even right after another report.
        if (newLevel) markSummaryDue();
        // FTM level milestones for ad-conversion tracking (fire once per
        // install; the engine dedups internally). FTM's levelNumber is
        // 0-indexed, so convert to a 1-based "levels completed" count.
        void checkMilestones({
          ftmMaxLevel: ftmLevelsCompleted({ maxLevel: msg.maxLevel ?? 0, levelCount: msg.levelCount ?? 0 }),
        });
      } else if (msg.type === 'cr-netguard-block') {
        // The in-page CR-NetGuard caught the cached game trying to reach the
        // open web.  Surface it so we can see in adb logcat / console that the
        // lockdown is doing its job (and which URL slipped through).
        appLog('NETGUARD_BLOCK', `appId=${appId} api=${msg.api} url=${String(msg.url).slice(0, 200)}`);
      } else if (msg.type === 'webview_log') {
        // Console output from inside the WebView (game JS).  Critical for
        // diagnosing why the game's internal loading screen hangs without
        // progress — FTM logs '[CRStandalone] Analytics init failed/timed out'
        // and other progress markers via console.warn / console.error.
        const tag = `WV_${String(msg.level || 'log').toUpperCase()}`;
        appLog(tag, `appId=${appId} ${String(msg.msg || '').slice(0, 480)}`);
      } else if (msg.type === 'asset_failure') {
        // An audio fetch or decode failed inside the WebView.  Our injected
        // shim returned a silent buffer so the game can continue, but we log
        // the URL + stage so devs know what's missing/broken.
        const url = String(msg.url || '(unknown)').slice(0, 200);
        const stage = String(msg.stage || '?');
        const err = String(msg.err || '').slice(0, 160);
        appLog('ASSET_FAIL', `appId=${appId} stage=${stage} url=${url} err=${err}`);
        recordAssetFailure({ url, stage, err });
      } else if (msg.type === 'cr_event') {
        // Sub-app usage-data envelope. Ingestion is async and must never block
        // or throw into this handler (see docs/standalone-game-spec-data.md).
        ingestCrEvent(msg.payload).catch((e) =>
          appLog('CR_EVENT', `ingest error: ${String(e)}`),
        );
      }
    } catch {}
  }, [setIsLoading, appId, recordAssetFailure]);

  // Snapshot refs for the timer closure (captures current render's values)
  const localFileUrlRef = useRef(localFileUrl);
  useEffect(() => { localFileUrlRef.current = localFileUrl; }, [localFileUrl]);
  const gameReadyRef = gameReadyReceivedRef; // alias for clarity in closure

  useEffect(() => {
    if (!usingLocalFile || !isFocused) return;
    gameReadyReceivedRef.current = false; // reset for this load attempt
    appLog('TIMER_START', `appId=${appId} timeout=${LOCAL_LOAD_TIMEOUT_MS}ms url=${localFileUrlRef.current?.slice(0, 100)}`);
    localLoadTimerRef.current = setTimeout(async () => {
      appLog('TIMER_FIRE', `appId=${appId} game_ready_received=${gameReadyRef.current}`);
      console.warn('[WebView] Local file load timed out — falling back to remote URL');

      // ── Diagnostic data collection ─────────────────────────────────────────
      let indexExists = false;
      let indexSize = 0;
      let appDirExists = false;
      let appDirFiles: string[] = [];
      let gamesRootExists = false;

      try {
        const id = Number(appId);
        if (!isNaN(id)) {
          const appDir = getInstallDir(id, storageScope);
          const appDirInfo = await FileSystem.getInfoAsync(appDir);
          appDirExists = appDirInfo.exists;

          if (appDirExists) {
            try {
              const listing = await FileSystem.readDirectoryAsync(appDir);
              appDirFiles = listing.slice(0, 20); // cap to avoid giant alert
            } catch { appDirFiles = ['(listing failed)']; }
          }

          const indexInfo = await FileSystem.getInfoAsync(appDir + 'index.html', {
            size: true,
          } as FileSystem.InfoOptions);
          indexExists = indexInfo.exists;
          indexSize = (indexInfo.exists && 'size' in indexInfo) ? (indexInfo as any).size : 0;
        }
        const rootInfo = await FileSystem.getInfoAsync(OFFLINE_GAMES_DIR);
        gamesRootExists = rootInfo.exists;
      } catch (e) {
        console.warn('[WebView] Diagnostic FS check failed:', e);
      }

      const attempted = localFileUrlRef.current || '(none)';
      const lastErr = lastWebViewErrorRef.current ?? '(none)';
      const readyReceived = gameReadyRef.current;

      // Query the WebView's DOM state at the moment of timeout
      let domState = '(unavailable)';
      try {
        await new Promise<void>((resolve) => {
          const domQueryScript = `
(function(){
  try {
    var rs = document.readyState;
    var bodyKids = document.body ? document.body.childElementCount : -1;
    var scripts = Array.from(document.scripts).map(function(s){ return s.src || '[inline]'; }).slice(0,5);
    window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({
      type:'dom_diag', readyState:rs, bodyChildren:bodyKids, scripts:scripts
    }));
  } catch(e){}
})(); true;`.trim();
          const domDiagHandler = (event: { nativeEvent: { data: string } }) => {
            try {
              const msg = JSON.parse(event.nativeEvent.data);
              if (msg.type === 'dom_diag') {
                domState = `readyState=${msg.readyState} bodyChildren=${msg.bodyChildren} scripts=[${(msg.scripts as string[]).join(', ')}]`;
                resolve();
              }
            } catch {}
          };
          // Temporarily listen for the dom_diag message
          const timer = setTimeout(resolve, 3000); // give up after 3 s
          // Inject the query script and capture result via a one-time ref
          domDiagHandlerRef.current = domDiagHandler;
          injectJs('dom_diag', domQueryScript);
          void timer;
        });
      } catch {}
      domDiagHandlerRef.current = null;

      const diagLines = [
        `App ID: ${appId} | Title: ${title}`,
        `Timeout: ${LOCAL_LOAD_TIMEOUT_MS / 1000}s`,
        '',
        `game_ready msg received: ${readyReceived ? 'YES ✓' : 'NO ✗'}`,
        `WebView error: ${lastErr}`,
        `DOM at timeout: ${domState}`,
        '',
        `Games root dir exists: ${gamesRootExists ? 'YES' : 'NO'}`,
        `App dir exists: ${appDirExists ? 'YES' : 'NO'}`,
        `index.html exists: ${indexExists ? `YES (${indexSize} bytes)` : 'NO ✗'}`,
        appDirExists
          ? `Files in app dir (${appDirFiles.length}): ${appDirFiles.join(', ')}`
          : '',
        '',
        `Local URL: ${attempted.slice(0, 120)}`,
      ].filter(Boolean).join('\n');

      console.warn('[WebView] Timeout diagnostic:\n' + diagLines);
      appLog('TIMER_DIAG', diagLines.replace(/\n/g, ' | '));

      appLog('FALLBACK', `appId=${appId} switching to remote URL`);
      setUsingLocalFile(false);
    }, LOCAL_LOAD_TIMEOUT_MS);
    return () => {
      if (localLoadTimerRef.current) clearTimeout(localLoadTimerRef.current);
      if (assetPopupTimerRef.current) clearTimeout(assetPopupTimerRef.current);
    };
  }, [usingLocalFile, isFocused, title, appId, injectJs]);

  // Per-app time and sessions (DEVSPEC §7.2), always for whoever opened the
  // game: one session per opening, and time only while the game is in focus.
  const appPlay = useMemo(
    () =>
      !isNaN(numericId) && title
        ? { appId: numericId, title, forParent, childId: childLaunch?.childId ?? null }
        : null,
    [numericId, title, forParent, childLaunch],
  );
  useEffect(() => {
    if (appPlay) noteAppOpened(appPlay);
  }, [appPlay, noteAppOpened]);
  useFocusEffect(
    useCallback(() => (appPlay ? startAppPlay(appPlay) : undefined), [appPlay, startAppPlay]),
  );

  // Resolve the target orientation from the engine-level manifest field, which
  // is passed through as a route param. Fall back to the legacy title heuristic
  // only when the param is absent (e.g. an app opened from a stale cached
  // manifest that predates the orientation field).
  const resolvedOrientation: 'portrait' | 'landscape' | 'auto' =
    orientation === 'portrait' || orientation === 'landscape' || orientation === 'auto'
      ? orientation
      : title && title.startsWith('Curious Reader')
        ? 'landscape'
        : 'portrait';

  useEffect(() => {
    if (Platform.OS === 'web') return;

    let cancelled = false;
    setOrientationReady(false);

    // Safety net: always show WebView after 2 s even if the orientation call
    // never settles. Some devices/OS versions leave the promise pending.
    const safetyTimer = setTimeout(() => {
      appLog('ORIENT', `appId=${appId} safety-net 2s fired`);
      if (!cancelled) setOrientationReady(true);
    }, 2000);

    // 'auto' leaves the device unlocked so the game rotates with the device;
    // portrait/landscape lock to that orientation.
    const applyOrientation =
      resolvedOrientation === 'auto'
        ? ScreenOrientation.unlockAsync()
        : ScreenOrientation.lockAsync(
            resolvedOrientation === 'landscape'
              ? ScreenOrientation.OrientationLock.LANDSCAPE
              : ScreenOrientation.OrientationLock.PORTRAIT_UP,
          );

    applyOrientation
      .then(() => {
        clearTimeout(safetyTimer);
        if (!cancelled) {
          appLog('ORIENT', `appId=${appId} orient=${resolvedOrientation} OK — waiting 350ms`);
          setTimeout(() => {
            appLog('ORIENT', `appId=${appId} ready — rendering WebView`);
            if (!cancelled) setOrientationReady(true);
          }, 350);
        }
      })
      .catch((e: unknown) => {
        clearTimeout(safetyTimer);
        appLog('ORIENT', `appId=${appId} orient=${resolvedOrientation} FAILED (${(e as Error)?.message ?? e}) — rendering anyway`);
        // Orientation change failed — show WebView anyway
        if (!cancelled) setOrientationReady(true);
      });

    return () => {
      cancelled = true;
      clearTimeout(safetyTimer);
      ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(
        () => {},
      );
    };
  }, [resolvedOrientation, appId]);

  const webTopInset = Platform.OS === 'web' ? 67 : 0;

  const handleClose = useCallback(() => {
    if (Platform.OS !== 'web') {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    // Snapshot FTM progress from the current session before leaving
    if (ftmProgressScript && webViewRef.current && Platform.OS !== 'web') {
      injectJs('ftm_progress_close', ftmProgressScript);
      setTimeout(() => router.back(), 200);
    } else {
      router.back();
    }
  }, [ftmProgressScript, injectJs]);

  const handleReload = useCallback(() => {
    setError(false);
    if (usingLocalFile) {
      // If the local file previously errored, fall back to remote
      setUsingLocalFile(false);
    } else {
      withWebView('reload', (wv) => wv.reload());
    }
  }, [usingLocalFile, withWebView]);

  const handleLoadEnd = useCallback(() => {
    appLog('LOADING_OFF', `appId=${appId} via=LOAD_END`);
    setIsLoading(false);
    appLog('LOAD_END', `appId=${appId} usingLocal=${usingLocalFile} url=${finalUrl?.slice(0, 100)}`);
    if (usingLocalFile) logOfflineQaLoadEnd(appId, finalUrl);

    // After load, inject a script that:
    // 1. Reports DOM state so we can see what the page actually contains
    // 2. Tries game_ready postMessage from the post-load context where the
    //    Android WebView bridge (window.ReactNativeWebView) IS available.
    //    This is a reliable backup for the pre-load injected script which may
    //    not have access to the bridge on file:// pages.
    if (usingLocalFile && webViewRef.current) {
      const diagScript = `
(function() {
  try {
    var rs = document.readyState;
    var bodyLen = document.body ? document.body.innerHTML.length : -1;
    var scripts = Array.from(document.scripts).map(function(s){ return s.src ? s.src.split('/').slice(-1)[0] : '[inline]'; });
    var hasRNBridge = !!(window.ReactNativeWebView);
    if (window.ReactNativeWebView) {
      window.ReactNativeWebView.postMessage(JSON.stringify({
        type: 'load_diag',
        readyState: rs,
        bodyLen: bodyLen,
        scripts: scripts.slice(0, 8),
        hasRNBridge: hasRNBridge
      }));
      // Also attempt game_ready from this reliable post-load context
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'game_ready' }));
    }
  } catch(e) {}
})(); true;`.trim();
      // Delay slightly to let the page's own scripts execute first
      setTimeout(() => injectJs('load_diag', diagScript), 800);
    }

    // Capture any existing FTM progress from localStorage (previous sessions)
    if (ftmProgressScript && webViewRef.current) {
      setTimeout(() => injectJs('ftm_progress', ftmProgressScript), 1200);
    }
  }, [ftmProgressScript, appId, usingLocalFile, finalUrl, injectJs]);

  const handleError = useCallback((event?: { nativeEvent?: { description?: string; code?: number; statusCode?: number; url?: string } }) => {
    const ev = event?.nativeEvent;
    const detail = ev
      ? (ev.description ?? ev.statusCode?.toString() ?? ev.code?.toString() ?? 'unknown')
      : 'unknown';
    const errUrl = ev?.url ?? '';
    lastWebViewErrorRef.current = `${detail}${errUrl ? ` [${errUrl.slice(0, 80)}]` : ''}`;
    appLog('WV_ERROR', `appId=${appId} usingLocal=${usingLocalFile} ${lastWebViewErrorRef.current}`);
    console.warn('[WebView] Load error:', lastWebViewErrorRef.current);

    if (usingLocalFile) {
      // Local file failed — fall back to remote silently instead of showing error
      if (localLoadTimerRef.current) clearTimeout(localLoadTimerRef.current);
      setUsingLocalFile(false);
    } else {
      setError(true);
    }
  }, [usingLocalFile, appId, storageScope]);

  const displayTitle = title
    ? title.replace('Feed The Monster ', '').trim()
    : t('webview.content');

  if (Platform.OS === 'web') {
    return (
      <View style={[styles.container, { paddingTop: insets.top + webTopInset }]}>
        <StatusBar style="dark" />
        <View style={styles.toolbar}>
          <Pressable onPress={handleClose} style={styles.toolbarButton}>
            <Ionicons name="arrow-back" size={24} color={Colors.text} />
          </Pressable>
          <Text style={styles.toolbarTitle} numberOfLines={1}>
            {displayTitle}
          </Text>
          <View style={styles.toolbarButton} />
        </View>
        <View style={styles.webFallback}>
          <Ionicons name="phone-portrait-outline" size={48} color={Colors.primary} />
          <Text style={styles.webFallbackTitle}>Games run on your phone</Text>
          <Text style={styles.webFallbackText}>
            The Replit web preview can show the app&apos;s home screen and
            settings, but it can&apos;t run the offline game cache the way iOS
            and Android do. Open this game in a new tab to play it now,
            or scan the QR code from Expo Go on your phone for the full
            experience.
          </Text>
          <Pressable
            onPress={() => {
              if (url) window.open(url, '_blank');
            }}
            style={({ pressed }) => [
              styles.openButton,
              pressed && styles.openButtonPressed,
            ]}
          >
            <Ionicons name="open-outline" size={20} color={Colors.white} />
            <Text style={styles.openButtonText}>Open game in new tab</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  if (error) {
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        <StatusBar style="dark" />
        <View style={styles.toolbar}>
          <Pressable onPress={handleClose} style={styles.toolbarButton}>
            <Ionicons name="arrow-back" size={24} color={Colors.text} />
          </Pressable>
          <Text style={styles.toolbarTitle} numberOfLines={1}>
            {displayTitle}
          </Text>
          <View style={styles.toolbarButton} />
        </View>
        <View style={styles.errorContainer}>
          <Ionicons name="cloud-offline-outline" size={56} color={Colors.textMuted} />
          <Text style={styles.errorTitle}>{t('webview.failedTitle')}</Text>
          <Text style={styles.errorText}>{t('common.connectShort')}</Text>
          <Pressable
            onPress={handleReload}
            style={({ pressed }) => [
              styles.openButton,
              pressed && styles.openButtonPressed,
            ]}
          >
            <Ionicons name="refresh" size={20} color={Colors.white} />
            <Text style={styles.openButtonText}>{t('common.tryAgain')}</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View
      style={[
        styles.container,
        styles.gameContainer,
        {
          paddingTop: insets.top,
          paddingBottom: insets.bottom,
          paddingLeft: insets.left,
          paddingRight: insets.right,
        },
      ]}
    >
      <StatusBar style="light" />
      {!orientationReady || !isFocused ? (
        <View style={styles.loadingOverlay}>
          <ActivityIndicator size="large" color={Colors.primary} />
          <Text style={styles.loadingText}>{t('webview.loading')}</Text>
        </View>
      ) : (
        <>
          <WebView
            ref={webViewRef}
            source={{ uri: finalUrl || '' }}
            style={styles.webview}
            onLoadStart={({ nativeEvent }) => {
              setIsLoading(true);
              appLog('LOAD_START', `appId=${appId} usingLocal=${usingLocalFile} url=${nativeEvent.url?.slice(0, 120)}`);
            }}
            onLoadEnd={handleLoadEnd}
            onLoadProgress={({ nativeEvent }) => setLoadProgress(nativeEvent.progress)}
            onError={handleError}
            onHttpError={handleError}
            onMessage={handleMessage}
            injectedJavaScriptBeforeContentLoaded={
              // Compose:
              //   (a) localPathRewriteScript (always, when local file is used)
              //   (b) netguard-disable flag (when developer turns the toggle OFF)
              // The netguard-disable flag must be set BEFORE the in-page CR-NetGuard
              // IIFE runs, so it must come before any other script the page loads.
              (() => {
                const parts: string[] = [];
                if (!blockOutsideTraffic) {
                  parts.push('window.__CR_NETGUARD_DISABLED=true;');
                }
                if (localPathRewriteScript) parts.push(localPathRewriteScript);
                return parts.length > 0 ? parts.join('\n') : undefined;
              })()
            }
            injectedJavaScript={ftmProgressScript ?? undefined}
            javaScriptEnabled
            domStorageEnabled
            allowsInlineMediaPlayback
            mediaPlaybackRequiresUserAction={false}
            allowFileAccess={usingLocalFile}
            allowingReadAccessToURL={usingLocalFile ? OFFLINE_ROOT_URI : undefined}
            allowFileAccessFromFileURLs={usingLocalFile}
            allowUniversalAccessFromFileURLs={usingLocalFile}
            originWhitelist={usingLocalFile ? ['*'] : ['https://*', 'http://*']}
            mixedContentMode={usingLocalFile ? 'always' : 'never'}
            onShouldStartLoadWithRequest={(request) => {
              const reqUrl = request.url;
              const isLocalScheme =
                reqUrl.startsWith('file://') ||
                reqUrl.startsWith('blob:') ||
                reqUrl.startsWith('data:') ||
                reqUrl === 'about:blank';
              if (isLocalScheme) return true;

              // ── OFFLINE LOCKDOWN ──────────────────────────────────────────
              // When the WebView is serving the locally-cached copy of a game
              // (`usingLocalFile === true`), nothing should ever leave the
              // device.  Reject EVERY non-local URL — main frame or sub-
              // resource — so a stray asset URL or an analytics ping can't
              // fall back to the open web.  Both layers in patchGameHtml
              // (CSP + JS guard) are doing the same job inside the page; this
              // is the belt-and-suspenders enforcement at the native edge.
              if (usingLocalFile && blockOutsideTrafficRef.current) {
                appLog(
                  'NAV_BLOCKED_OFFLINE',
                  `appId=${appId} url=${reqUrl.slice(0, 200)} mainFrame=${(request as any).isMainFrame}`,
                );
                return false;
              }

              // Online (non-local) mode — keep the previous behaviour:
              // - Sub-resources on iOS fire this callback too; let them through
              //   (Android only fires it for main-frame navigations).
              if ((request as any).isMainFrame === false) return true;
              return isAllowedUrl(reqUrl);
            }}
          />
          {isLoading && (
            <View style={styles.loadingOverlay}>
              <ActivityIndicator size="large" color={Colors.primary} />
              <Text style={styles.loadingText}>{t('webview.loading')}</Text>
            </View>
          )}
        </>
      )}
      {orientationReady && (
        <Pressable
          onPress={handleClose}
          hitSlop={12}
          style={({ pressed }) => [
            styles.floatingBack,
            { top: insets.top + 8, left: insets.left + 12 },
            pressed && styles.floatingBackPressed,
          ]}
          accessibilityLabel={t('webview.closeGame')}
        >
          <Ionicons name="arrow-back" size={22} color={Colors.white} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 8,
    backgroundColor: Colors.white,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  toolbarButton: {
    width: 44,
    height: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  toolbarTitle: {
    flex: 1,
    fontFamily: Fonts.bodySemibold,
    fontSize: 16,
    color: Colors.text,
    textAlign: 'center',
  },
  progressBar: {
    height: 3,
    backgroundColor: Colors.primary,
  },
  webview: {
    flex: 1,
    backgroundColor: '#000000',
  },
  gameContainer: {
    backgroundColor: '#000000',
  },
  floatingBack: {
    position: 'absolute',
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.25,
    shadowRadius: 3,
  },
  floatingBackPressed: {
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.background,
    gap: 12,
  },
  loadingText: {
    fontFamily: Fonts.body,
    fontSize: 14,
    color: Colors.textLight,
  },
  webFallback: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
    gap: 12,
  },
  webFallbackTitle: {
    fontFamily: Fonts.heading,
    fontSize: 20,
    color: Colors.text,
    marginTop: 8,
  },
  webFallbackText: {
    fontFamily: Fonts.body,
    fontSize: 14,
    color: Colors.textLight,
    textAlign: 'center',
    maxWidth: 260,
  },
  openButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.primary,
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 8,
    gap: 8,
    marginTop: 8,
  },
  openButtonPressed: {
    opacity: 0.8,
    transform: [{ scale: 0.97 }],
  },
  openButtonText: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 15,
    color: Colors.white,
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
    gap: 8,
  },
  errorTitle: {
    fontFamily: Fonts.heading,
    fontSize: 20,
    color: Colors.text,
    marginTop: 8,
  },
  errorText: {
    fontFamily: Fonts.body,
    fontSize: 14,
    color: Colors.textLight,
    textAlign: 'center',
    maxWidth: 260,
  },
});
