/**
 * htmlPatch.ts
 *
 * Pure, dependency-free HTML/path transforms shared between the on-device
 * offline runtime (lib/offlineGames.ts) and the server-side Admin CMS game
 * preview (server/previewStore.ts). This module MUST NOT import anything from
 * `react-native` or `expo-*` so it can be bundled into the Node server.
 */

// ─── HTML patching ────────────────────────────────────────────────────────────

/**
 * Strip the Facebook Pixel block, external-CDN <script> tags (Workbox,
 * jsdelivr, etc.), stub out navigator.serviceWorker so game JS doesn't throw,
 * AND lock the page down so it can never reach the open web at runtime.
 *
 * The lockdown has two layers:
 *
 *   1. A strict CSP <meta http-equiv> that the WebView itself enforces:
 *      every fetch/XHR/img/script/etc. must come from the same `file://`
 *      origin, `data:`, or `blob:`.  Inline + eval are still allowed because
 *      most game bundles need them.
 *
 *   2. A small JS shim that wraps `fetch`, `XMLHttpRequest.open`,
 *      `WebSocket`, `EventSource`, `Image.src`, and `navigator.sendBeacon`,
 *      throws on any URL whose scheme isn't `file:`, `data:`, `blob:`, or
 *      `about:`, AND logs a `[CR-NetGuard] BLOCKED <method> <url>` line so
 *      we can see on a device that no traffic is escaping.  This catches
 *      WebView builds whose CSP enforcement is incomplete or that have been
 *      bypassed by inline event handlers.
 *
 * After this patch a cached game cannot make a live network request even if
 * a stray asset URL slipped past `rewriteHtmlRootPaths` — it will simply
 * fail closed.
 */
export function patchGameHtml(html: string): string {
  // Remove Facebook Pixel HTML comment block
  html = html.replace(
    /<!--\s*Facebook Pixel Code[\s\S]*?End Facebook Pixel Code\s*-->/gi,
    '',
  );

  // Remove <script src="..."> pointing at external CDNs we cannot serve offline
  html = html.replace(
    /<script[^>]+src=["'][^"']*(?:facebook\.net|googleapis\.com\/workbox|workbox-cdn|jsdelivr\.net|connect\.facebook)[^"']*["'][^>]*(?:\s*\/?>|\s*><\/script>)/gi,
    '',
  );

  // Remove inline Facebook Pixel JS (fbq init blocks)
  html = html.replace(
    /<script>(?:(?!<\/script>)[\s\S]){0,3000}fbq\(['"]init['"](?:(?!<\/script>)[\s\S]){0,3000}<\/script>/gi,
    '',
  );

  // ── Layer 1: CSP — enforce same-origin for every subresource ────────────
  // 'self' under file:// resolves to the same file:// directory, which is
  // exactly the per-app cache dir we extracted into.  data:/blob: are kept
  // because canvas snapshots and HTMLAudioElement(blob) frequently rely on
  // them.  No `https:` or `http:` source is ever permitted.
  const csp =
    `<meta http-equiv="Content-Security-Policy" ` +
    `content="default-src 'self' data: blob:; ` +
    `script-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob:; ` +
    `style-src 'self' 'unsafe-inline' data: blob:; ` +
    `img-src 'self' data: blob:; ` +
    `media-src 'self' data: blob:; ` +
    `font-src 'self' data: blob:; ` +
    `connect-src 'self' data: blob:; ` +
    `worker-src 'self' data: blob:; ` +
    `frame-src 'self' data: blob:; ` +
    `object-src 'none'; ` +
    `base-uri 'self'; ` +
    `form-action 'none';">`;

  // ── Layer 2: JS network guard — runs before any other inline script ─────
  // Wraps the four request APIs and rejects any non-local URL.  Same-origin
  // (file://, data:, blob:, about:) plus relative URLs are allowed; anything
  // with an http/https/ws/wss/etc. scheme is blocked and logged.
  const guard =
    `<script>(function(){try{
      // Runtime kill-switch — when the developer toggle "Block Outside Traffic"
      // is OFF, webview.tsx injects window.__CR_NETGUARD_DISABLED=true via
      // injectedJavaScriptBeforeContentLoaded BEFORE this guard runs, and we
      // skip wrapping the network APIs entirely.
      if (window.__CR_NETGUARD_DISABLED === true) { return; }
      var SAFE=/^(?:file:|data:|blob:|about:)/i;
      // In the CMS preview / dev context the game is served over http(s) from
      // the same origin, so its OWN assets resolve to absolute http(s) URLs
      // (e.g. .../assets/rive/phase4Monster.riv) which the device guard would
      // wrongly block. On device every asset is file:// and PREVIEW is false,
      // so the on-device lockdown is completely unchanged.
      var PREVIEW=false;try{PREVIEW=(location.protocol==='http:'||location.protocol==='https:');}catch(e){}
      var ORIGIN='';try{ORIGIN=location.origin||'';}catch(e){}
      function isLocal(u){
        if(u==null) return true;
        var s=String(u);
        // Empty or fragment-only or scheme-relative-as-relative: allow.
        if(!s||s[0]==='#'||s[0]==='?') return true;
        // Bare scheme-relative (//host/...) is NOT local.
        if(s.indexOf('//')===0) return false;
        // Detect any explicit scheme before '/' or '?'.
        var m=s.match(/^([a-z][a-z0-9+.-]*):/i);
        if(!m) return true; // relative path — resolves under file://
        if(SAFE.test(s)) return true;
        // http(s) preview only: allow the game's own same-origin assets.
        if(PREVIEW&&ORIGIN&&(s===ORIGIN||s.indexOf(ORIGIN+'/')===0)) return true;
        return false;
      }
      function block(api,url){
        var msg='[CR-NetGuard] BLOCKED '+api+' '+url;
        try{console.warn(msg);}catch(e){}
        try{if(window.ReactNativeWebView&&window.ReactNativeWebView.postMessage){
          window.ReactNativeWebView.postMessage(JSON.stringify({type:'cr-netguard-block',api:api,url:String(url)}));
        }}catch(e){}
        throw new Error(msg);
      }
      // fetch
      var origFetch=window.fetch;
      if(origFetch){
        window.fetch=function(input,init){
          var u=(input&&input.url)?input.url:input;
          if(!isLocal(u)) block('fetch',u);
          return origFetch.apply(this,arguments);
        };
      }
      // XHR
      var XHR=window.XMLHttpRequest;
      if(XHR&&XHR.prototype&&XHR.prototype.open){
        var origOpen=XHR.prototype.open;
        XHR.prototype.open=function(method,url){
          if(!isLocal(url)) block('xhr.open '+method,url);
          return origOpen.apply(this,arguments);
        };
      }
      // WebSocket
      var WS=window.WebSocket;
      if(WS){
        window.WebSocket=function(url,protocols){
          if(!isLocal(url)) block('WebSocket',url);
          return protocols!==undefined?new WS(url,protocols):new WS(url);
        };
        window.WebSocket.prototype=WS.prototype;
      }
      // EventSource
      var ES=window.EventSource;
      if(ES){
        window.EventSource=function(url,init){
          if(!isLocal(url)) block('EventSource',url);
          return new ES(url,init);
        };
        window.EventSource.prototype=ES.prototype;
      }
      // navigator.sendBeacon
      try{
        if(navigator&&navigator.sendBeacon){
          var origBeacon=navigator.sendBeacon.bind(navigator);
          navigator.sendBeacon=function(url,data){
            if(!isLocal(url)){
              try{console.warn('[CR-NetGuard] BLOCKED sendBeacon '+url);}catch(e){}
              try{if(window.ReactNativeWebView&&window.ReactNativeWebView.postMessage){
                window.ReactNativeWebView.postMessage(JSON.stringify({type:'cr-netguard-block',api:'sendBeacon',url:String(url)}));
              }}catch(e){}
              return false;
            }
            return origBeacon(url,data);
          };
        }
      }catch(e){}
      // ── DOM-element src/href setters ────────────────────────────────────
      // Even with CSP, some Android WebView builds will still issue the
      // network request before refusing to use the result.  Patch the
      // property setters so the request never even fires.  We replace the
      // accessor on the *prototype* (so every instance inherits it) and
      // delegate to the original setter for local URLs.
      function guardElementUrlProp(proto,prop,apiName){
        try{
          if(!proto) return;
          var desc=Object.getOwnPropertyDescriptor(proto,prop);
          if(!desc||!desc.set||!desc.get) return;
          Object.defineProperty(proto,prop,{
            configurable:true,
            enumerable:desc.enumerable,
            get:function(){ return desc.get.call(this); },
            set:function(v){
              if(!isLocal(v)){
                var msg='[CR-NetGuard] BLOCKED '+apiName+' '+v;
                try{console.warn(msg);}catch(e){}
                try{if(window.ReactNativeWebView&&window.ReactNativeWebView.postMessage){
                  window.ReactNativeWebView.postMessage(JSON.stringify({type:'cr-netguard-block',api:apiName,url:String(v)}));
                }}catch(e){}
                // Fail soft: leave the property unset rather than throwing,
                // since some game-engine code chains element creation and
                // would crash entirely if the setter threw.
                return;
              }
              desc.set.call(this,v);
            }
          });
        }catch(e){}
      }
      guardElementUrlProp(window.HTMLImageElement&&window.HTMLImageElement.prototype,'src','Image.src');
      guardElementUrlProp(window.HTMLScriptElement&&window.HTMLScriptElement.prototype,'src','script.src');
      guardElementUrlProp(window.HTMLLinkElement&&window.HTMLLinkElement.prototype,'href','link.href');
      guardElementUrlProp(window.HTMLIFrameElement&&window.HTMLIFrameElement.prototype,'src','iframe.src');
      guardElementUrlProp(window.HTMLSourceElement&&window.HTMLSourceElement.prototype,'src','source.src');
      guardElementUrlProp(window.HTMLTrackElement&&window.HTMLTrackElement.prototype,'src','track.src');
      guardElementUrlProp(window.HTMLEmbedElement&&window.HTMLEmbedElement.prototype,'src','embed.src');
      guardElementUrlProp(window.HTMLObjectElement&&window.HTMLObjectElement.prototype,'data','object.data');
      guardElementUrlProp(window.HTMLAudioElement&&window.HTMLAudioElement.prototype,'src','audio.src');
      guardElementUrlProp(window.HTMLVideoElement&&window.HTMLVideoElement.prototype,'src','video.src');
      // ── Worker / SharedWorker constructors ───────────────────────────────
      try{
        var W=window.Worker;
        if(W){
          window.Worker=function(url,options){
            if(!isLocal(url)) block('Worker',url);
            return options!==undefined?new W(url,options):new W(url);
          };
          window.Worker.prototype=W.prototype;
        }
      }catch(e){}
      try{
        var SW=window.SharedWorker;
        if(SW){
          window.SharedWorker=function(url,name){
            if(!isLocal(url)) block('SharedWorker',url);
            return name!==undefined?new SW(url,name):new SW(url);
          };
          window.SharedWorker.prototype=SW.prototype;
        }
      }catch(e){}
    }catch(e){try{console.warn('[CR-NetGuard] init failed',e);}catch(_){}}})();</script>`;

  // Stub navigator.serviceWorker so the game never throws on SW registration
  const swStub =
    `<script>try{Object.defineProperty(navigator,'serviceWorker',` +
    `{get:function(){return undefined;}});}catch(_){}</script>`;

  // ── Layer 2.5: Pre-seed FTM's localStorage["is_cached"] ────────────────
  // FTM's loading bar is driven by Service Worker `Loading` messages — see
  // its handleLoadingMessage / handleServiceWorkerMessage methods.  With
  // navigator.serviceWorker stubbed (above), those messages never arrive,
  // so the bar stays at 25% and hideLoadingScreen() never runs.  But FTM
  // ALSO checks `is_cached.has(this.lang)` after init — and if true, takes
  // the fast handleCachedScenario() path that builds the SceneHandler
  // immediately, bypassing the bar.  Since the standalone APK ships every
  // bundled language pre-extracted next to the HTML, the language IS
  // effectively cached.  We just tell FTM that.
  //
  // Format expected by FTM: localStorage["is_cached"] is JSON of an array
  // of [lang,true] pairs — that's literally `Array.from(map.entries())`
  // for `Map<string, boolean>`.  We also seed `version<lang>` so FTM's
  // version-check path doesn't try to invalidate the cache.
  //
  // The active language is read at runtime from `?cr_lang=` in the WebView
  // URL (set by buildLocalUri() per app tile). This lets one patched
  // index.html serve every bundled language for the same engine.
  const cachedSeed =
    `<script>(function(){try{` +
      `var key='is_cached';` +
      `var lang='english';` +
      `try{` +
        `var qs=(window.location&&window.location.search)||'';` +
        `var p=new URLSearchParams(qs);` +
        `var l=p.get('cr_lang');` +
        `if(l)lang=String(l).toLowerCase();` +
      `}catch(e){}` +
      `var raw=null;try{raw=localStorage.getItem(key);}catch(e){}` +
      `var arr=[];try{arr=raw?JSON.parse(raw):[];}catch(e){arr=[];}` +
      `if(!Array.isArray(arr))arr=[];` +
      `var has=false;` +
      `for(var i=0;i<arr.length;i++){` +
        `if(arr[i]&&arr[i][0]===lang){arr[i][1]=true;has=true;break;}` +
      `}` +
      `if(!has)arr.push([lang,true]);` +
      `try{localStorage.setItem(key,JSON.stringify(arr));}catch(e){}` +
      `try{if(!localStorage.getItem('version'+lang))localStorage.setItem('version'+lang,'1.0');}catch(e){}` +
      `try{console.info('[CR-seed] is_cached primed for '+lang);}catch(e){}` +
    `}catch(e){try{console.warn('[CR-seed] failed',(e&&e.message)||String(e));}catch(_){}}})();</script>`;

  // ── Layer 3: Console forwarder + defensive audio loader ─────────────────
  // Two critical jobs:
  //   1. Wrap console.log/info/warn/error and global error/rejection handlers
  //      so the game's own log output reaches the container's in-app log via
  //      `webview_log` postMessage.  Essential for diagnosing why FTM hangs.
  //   2. Wrap fetch() (audio URLs only) and AudioContext.decodeAudioData() so
  //      a single failed audio asset doesn't make Promise.all() inside
  //      preloadGameAudios() reject and leave the loading screen stuck at 0%.
  //      Each failure is reported via `asset_failure` postMessage so the
  //      container can log the URL and (when Block Outside Traffic is ON)
  //      show a popup listing what's broken.
  // This MUST be inlined into the HTML — react-native-webview's
  // injectedJavaScriptBeforeContentLoaded is unreliable on Android for
  // file:// URLs, so the WebView-side injection (in webview.tsx) often runs
  // AFTER FTM has already executed.  Inlining guarantees pre-execution.
  const audioGuard =
    `<script>(function(){try{
      function _short(v){try{
        if(v===undefined)return'undefined';
        if(v===null)return'null';
        if(typeof v==='string')return v;
        if(v instanceof Error)return v.message+(v.stack?' | '+String(v.stack).split('\\n').slice(0,3).join(' | '):'');
        if(typeof v==='object'){try{return JSON.stringify(v).slice(0,300);}catch(e){return'[object]';}}
        return String(v);
      }catch(e){return'[err]';}}
      // Detect the Admin CMS preview: the game runs inside an <iframe> served
      // over http(s), so window.parent !== window. On device the WebView is the
      // top document (parent === self) so the parent bridge is a no-op there.
      var _inIframe=false;try{_inIframe=(window.parent&&window.parent!==window);}catch(e){_inIframe=true;}
      function _emit(level,args){try{
        var p=[];for(var i=0;i<args.length;i++)p.push(_short(args[i]));
        var msg=p.join(' ').slice(0,500);
        // On-device bridge to the React Native WebView console panel.
        try{if(window.ReactNativeWebView&&window.ReactNativeWebView.postMessage){
          window.ReactNativeWebView.postMessage(JSON.stringify({type:'webview_log',level:level,msg:msg}));
        }}catch(e){}
        // Admin preview bridge to the parent page's live console panel.
        try{if(_inIframe){window.parent.postMessage({type:'cr-preview-log',level:level,msg:msg},'*');}}catch(e){}
      }catch(e){}}
      var _l=console.log,_i=console.info,_w=console.warn,_e=console.error;
      console.log=function(){_emit('log',arguments);try{_l.apply(console,arguments);}catch(e){}};
      console.info=function(){_emit('info',arguments);try{_i.apply(console,arguments);}catch(e){}};
      console.warn=function(){_emit('warn',arguments);try{_w.apply(console,arguments);}catch(e){}};
      console.error=function(){_emit('error',arguments);try{_e.apply(console,arguments);}catch(e){}};
      window.addEventListener('error',function(ev){_emit('error',['[window.error]',(ev&&ev.message)||'unknown',ev&&ev.filename,ev&&ev.lineno]);});
      window.addEventListener('unhandledrejection',function(ev){_emit('error',['[unhandledrejection]',ev&&ev.reason&&(ev.reason.message||ev.reason)]);});
      // Coarse load milestones so the preview console shows boot progress even
      // when the game itself is quiet.
      _emit('info',['[CR-load] script running, readyState='+document.readyState]);
      try{document.addEventListener('DOMContentLoaded',function(){_emit('info',['[CR-load] DOMContentLoaded']);});}catch(e){}
      try{window.addEventListener('load',function(){_emit('info',['[CR-load] window.load']);});}catch(e){}
      // Cache API guard — Chromium rejects Cache.put() on file:// requests with
      // "Request scheme 'file' is unsupported", which makes loadAndCacheFont()
      // (and any other "fetch then cache" pattern) throw and abort.  Wrap put()
      // so file:// writes resolve silently — the response was already returned
      // to the caller, we just skip the persistent-cache step.
      try{
        if(typeof Cache!=='undefined'&&Cache.prototype&&Cache.prototype.put){
          var _put=Cache.prototype.put;
          Cache.prototype.put=function(req,res){
            try{
              var u=typeof req==='string'?req:(req&&req.url)||'';
              if(_isFile(u))return Promise.resolve();
            }catch(e){}
            return _put.call(this,req,res).catch(function(err){
              try{
                var msg=(err&&err.message)||String(err);
                if(/scheme.*file.*unsupported/i.test(msg))return;
              }catch(e){}
              throw err;
            });
          };
        }
        // Cache.add() / Cache.addAll() also do a fetch-then-put internally and
        // hit the same file:// rejection.  Same treatment.
        if(typeof Cache!=='undefined'&&Cache.prototype){
          if(Cache.prototype.add){
            var _add=Cache.prototype.add;
            Cache.prototype.add=function(req){
              try{
                var u=typeof req==='string'?req:(req&&req.url)||'';
                if(_isFile(u))return Promise.resolve();
              }catch(e){}
              return _add.call(this,req).catch(function(err){
                var msg=(err&&err.message)||String(err);
                if(/scheme.*file.*unsupported/i.test(msg))return;
                throw err;
              });
            };
          }
          if(Cache.prototype.addAll){
            var _addAll=Cache.prototype.addAll;
            Cache.prototype.addAll=function(reqs){
              return _addAll.call(this,reqs).catch(function(err){
                var msg=(err&&err.message)||String(err);
                if(/scheme.*file.*unsupported/i.test(msg))return;
                throw err;
              });
            };
          }
        }
      }catch(e){}
      // We previously filtered which file:// fetches got the XHR fallback by
      // a known-extension whitelist, but that left binary formats like Rive
      // .riv files (and anything else FTM might fetch) hanging because
      // window.fetch() rejects every file:// URL on Android WebView.  Now we
      // intercept ALL file:// GETs — the _isFile(u) guard already keeps
      // external (https://) calls untouched.
      function _isAudio(u){try{return /\\.(mp3|wav|ogg|m4a|aac)(\\?|#|$)/i.test(String(u));}catch(e){return false;}}
      function _isFile(u){try{var s=String(u);return s.indexOf('file://')===0||(s.charAt(0)!=='/'&&s.indexOf('://')===-1)||s.indexOf('./')===0;}catch(e){return false;}}
      function _ctype(u){
        var s=String(u).toLowerCase();
        if(/\\.(mp3)/.test(s))return'audio/mpeg';
        if(/\\.(wav)/.test(s))return'audio/wav';
        if(/\\.(ogg)/.test(s))return'audio/ogg';
        if(/\\.(woff2)/.test(s))return'font/woff2';
        if(/\\.(woff)/.test(s))return'font/woff';
        if(/\\.(ttf)/.test(s))return'font/ttf';
        if(/\\.(json)/.test(s))return'application/json';
        if(/\\.(svg)/.test(s))return'image/svg+xml';
        if(/\\.(png)/.test(s))return'image/png';
        if(/\\.(jpe?g)/.test(s))return'image/jpeg';
        if(/\\.(webp)/.test(s))return'image/webp';
        if(/\\.(riv)/.test(s))return'application/octet-stream'; // Rive animation
        if(/\\.(lottie)(\\?|#|$)/.test(s))return'application/zip'; // opaque dotLottie archive
        if(/\\.(wasm)/.test(s))return'application/wasm';
        if(/\\.(css)/.test(s))return'text/css';
        if(/\\.(js)/.test(s))return'application/javascript';
        return'application/octet-stream';
      }
      function _reportFail(url,stage,err){try{
        if(!window.ReactNativeWebView)return;
        window.ReactNativeWebView.postMessage(JSON.stringify({type:'asset_failure',url:String(url).slice(0,300),stage:stage,err:String(err||'').slice(0,200)}));
      }catch(e){}}
      // XHR-based fetch — Android WebView's window.fetch() rejects file:// URLs
      // with "TypeError: Failed to fetch" even when the document itself is on
      // file://, but XMLHttpRequest CAN read them.  Use XHR for any local file
      // request and wrap the result in a real Response object.
      function _xhrFetch(url){
        return new Promise(function(resolve,reject){
          try{
            var x=new XMLHttpRequest();
            x.__crInternal=true; // skip XHR.open tracing for our own fallback
            x.open('GET',url,true);
            x.responseType='arraybuffer';
            x.onload=function(){
              // file:// returns status=0 on success (no HTTP layer)
              if(x.status===0||x.status===200){
                var _bl=(x.response&&x.response.byteLength!=null)?String(x.response.byteLength):'';
                var _hdrs={'Content-Type':_ctype(url)};
                if(_bl)_hdrs['Content-Length']=_bl;
                resolve(new Response(x.response,{status:200,headers:_hdrs}));
              }else{
                reject(new Error('XHR HTTP '+x.status));
              }
            };
            x.onerror=function(){reject(new Error('XHR network error'));};
            x.send();
          }catch(e){reject(e);}
        });
      }
      // ─── Diagnostics: trace every intercepted file:// fetch so we can see
      // which asset (if any) FTM is blocked on.  Each request emits one
      // start log and one end log.  Counter lets a periodic probe summarise
      // overall progress without flooding the log per request.
      var _trace={n:0,ok:0,fail:0,last:'',lastErr:'',lastT:0};
      function _shortUrl(u){var s=String(u);if(s.length<=80)return s;return s.slice(0,40)+'…'+s.slice(-40);}
      var _f=window.fetch;
      window.fetch=function(input,init){
        var u=typeof input==='string'?input:(input&&typeof input.url==='string'?input.url:'');
        // ── Rive WASM redirect (Admin CMS http:// preview) ──────────────────
        // Rive's default RuntimeLoader.wasmURL points at unpkg/jsdelivr, and
        // FTM only overrides it to the bundled copy when
        // location.protocol === 'file:' (the on-device WebView). The http://
        // preview therefore fetches rive.wasm from the CDN, which the preview
        // CSP (connect-src 'self') + CR-NetGuard block, hanging the loading
        // screen. Redirect any REMOTE Rive wasm request to the locally
        // extracted copy so Rive initialises with no network. No-op on device:
        // there the URL is already relative/file:, never a remote host.
        try{
          var _rw=String(u);
          var _rm=_rw.match(/(rive(?:_fallback)?)\\.wasm(?:[?#]|$)/i);
          if(_rm&&/^(?:https?:|\\/\\/)/i.test(_rw)){
            var _localWasm='./assets/rive/'+_rm[1].toLowerCase()+'.wasm';
            _emit('info',['[CR-shim]','rive-wasm redirect',_shortUrl(_rw),'->',_localWasm]);
            input=_localWasm; u=_localWasm;
          }
        }catch(e){}
        // Intercept ALL file:// GETs — Android WebView's window.fetch rejects
        // every file:// URL with TypeError, regardless of file extension.
        // External URLs (https://) and non-GET methods pass through untouched.
        var method=(init&&init.method?String(init.method):'GET').toUpperCase();
        if(method!=='GET'||!_isFile(u))return _f.call(this,input,init);
        var seq=++_trace.n; _trace.last=u; _trace.lastT=Date.now();
        _emit('info',['[CR-shim]','fetch#'+seq,'start',_shortUrl(u)]);
        function _ok(via,resp){
          _trace.ok++; _trace.lastT=Date.now();
          var sz='?'; try{var cl=resp&&resp.headers&&resp.headers.get&&resp.headers.get('content-length'); if(cl)sz=cl;}catch(e){}
          _emit('info',['[CR-shim]','fetch#'+seq,via,'ok',sz+'B',_shortUrl(u)]);
          return resp;
        }
        // Try real fetch first; on failure (Android file:// fetch bug) fall back to XHR.
        return _f.call(this,input,init).then(function(r){
          if(r&&r.ok)return _ok('native',r);
          // Non-OK — try XHR fallback
          return _xhrFetch(u).then(function(r2){return _ok('xhr-fallback',r2);}).catch(function(e){
            _trace.fail++; _trace.lastErr=String(e&&e.message||e);
            _reportFail(u,'xhr-fallback',(e&&e.message)||String(e));
            if(_isAudio(u))return new Response(new ArrayBuffer(0),{status:200,headers:{'Content-Type':'audio/mpeg'}});
            throw e;
          });
        }).catch(function(fetchErr){
          // fetch threw — fall back to XHR which actually works on file://
          return _xhrFetch(u).then(function(r2){return _ok('fetch-then-xhr',r2);}).catch(function(e){
            _trace.fail++; _trace.lastErr=String(e&&e.message||e);
            _reportFail(u,'fetch+xhr',((fetchErr&&fetchErr.message)||String(fetchErr))+' / '+((e&&e.message)||String(e)));
            if(_isAudio(u))return new Response(new ArrayBuffer(0),{status:200,headers:{'Content-Type':'audio/mpeg'}});
            throw e;
          });
        });
      };
      // Periodic progress probe — every 2s for 30s.  Reports counters + the
      // last in-flight URL so a hang in any single asset is visible.  Stops
      // early once the game has clearly progressed (canvas drawn or 30s up).
      try{
        var _probeStart=Date.now();
        var _probeIv=setInterval(function(){
          var elapsed=((Date.now()-_probeStart)/1000).toFixed(1);
          var sinceLast=_trace.lastT?((Date.now()-_trace.lastT)/1000).toFixed(1):'-';
          var canvas=document.querySelector('canvas');
          var cw=canvas?canvas.width:0,ch=canvas?canvas.height:0;
          var fonts=(document.fonts&&document.fonts.size)||0;
          var bodyLen=document.body?document.body.innerHTML.length:0;
          _emit('info',['[CR-probe]','t='+elapsed+'s','fetches='+_trace.n,'ok='+_trace.ok,'fail='+_trace.fail,'sinceLast='+sinceLast+'s','canvas='+cw+'x'+ch,'fonts='+fonts,'bodyLen='+bodyLen,'last='+_shortUrl(_trace.last||'(none)')]);
          if(Date.now()-_probeStart>30000)clearInterval(_probeIv);
        },2000);
      }catch(e){}
      // XHR tracing — visibility into XHR-based asset loaders (Rive WASM
      // sometimes does this).  We only log file:// GETs; cross-origin XHRs
      // are left untraced to avoid noise.
      try{
        if(typeof XMLHttpRequest!=='undefined'&&XMLHttpRequest.prototype){
          var _xopen=XMLHttpRequest.prototype.open;
          XMLHttpRequest.prototype.open=function(m,u){
            try{
              if(m&&String(m).toUpperCase()==='GET'&&_isFile(u)){
                var seq=++_trace.n; _trace.last=String(u); _trace.lastT=Date.now();
                _emit('info',['[CR-shim]','xhr#'+seq,'open',_shortUrl(u)]);
                this.addEventListener('load',function(){
                  _trace.ok++; _trace.lastT=Date.now();
                  _emit('info',['[CR-shim]','xhr#'+seq,'load','status='+this.status,_shortUrl(u)]);
                });
                this.addEventListener('error',function(){
                  _trace.fail++; _trace.lastT=Date.now();
                  _emit('error',['[CR-shim]','xhr#'+seq,'error',_shortUrl(u)]);
                });
              }
            }catch(e){}
            return _xopen.apply(this,arguments);
          };
        }
      }catch(e){}
      // Async-callback error surfacing.  Errors thrown inside setTimeout /
      // setInterval / requestAnimationFrame callbacks from cross-origin
      // scripts on file:// only show as "Script error.  0" via window.error.
      // Wrapping the callback here lets us catch and emit the real error
      // (since the throw happens INSIDE our inline-script wrapper, the
      // exception object is fully visible).  We re-throw so any other
      // handlers still see the original error.
      function _wrapCb(label,fn){
        if(typeof fn!=='function')return fn;
        return function(){
          try{return fn.apply(this,arguments);}
          catch(e){
            try{_emit('error',['[CR-asyncErr]',label,(e&&e.message)||String(e),(e&&e.stack)?String(e.stack).split('\\n').slice(0,4).join(' | '):'']);}catch(_){}
            throw e;
          }
        };
      }
      try{
        var _st=window.setTimeout;
        if(_st){window.setTimeout=function(fn,d){var a=Array.prototype.slice.call(arguments,2);return _st.apply(window,[_wrapCb('setTimeout',fn),d].concat(a));};}
        var _si=window.setInterval;
        if(_si){window.setInterval=function(fn,d){var a=Array.prototype.slice.call(arguments,2);return _si.apply(window,[_wrapCb('setInterval',fn),d].concat(a));};}
        var _raf=window.requestAnimationFrame;
        if(_raf){window.requestAnimationFrame=function(fn){return _raf.call(window,_wrapCb('rAF',fn));};}
      }catch(e){}
      // Post-quiet diagnostic probe.  Once 5 seconds elapse with no further
      // fetch activity AND we're past the asset-load phase, dump everything
      // useful about the game state — canvases, common globals, image src
      // attributes, body text snippet — so we can see what FTM is hung on.
      // Fires only ONCE per page load.
      try{
        var _quietFired=false;
        var _quietIv=setInterval(function(){
          if(_quietFired){clearInterval(_quietIv);return;}
          if(_trace.n<3)return; // wait until at least the fonts loaded
          var sinceLast=_trace.lastT?(Date.now()-_trace.lastT):0;
          if(sinceLast<5000)return; // not quiet yet
          _quietFired=true;
          clearInterval(_quietIv);
          try{
            var canvases=document.querySelectorAll('canvas');
            var canvasInfo=[];
            for(var i=0;i<canvases.length&&i<5;i++){var c=canvases[i];canvasInfo.push(c.width+'x'+c.height+(c.id?'#'+c.id:''));}
            var imgs=document.querySelectorAll('img');
            var imgSrcs=[];
            for(var j=0;j<imgs.length&&j<10;j++){imgSrcs.push(_shortUrl(imgs[j].getAttribute('src')||''));}
            var globals=[];
            var keys=['Game','game','app','GAME','PIXI','Phaser','THREE','gsap','TweenMax','Howl','Howler','FeedTheMonster','FTM','MainGame','Application'];
            for(var k=0;k<keys.length;k++){if(typeof window[keys[k]]!=='undefined')globals.push(keys[k]+'='+(typeof window[keys[k]]));}
            var bodyText=(document.body&&document.body.innerText||'').replace(/\\s+/g,' ').slice(0,200);
            _emit('info',['[CR-quiet]','dec='+_dec.n+'/ok='+_dec.ok+'/fail='+_dec.fail,'canvases=['+canvasInfo.join(',')+']','imgs='+imgs.length,'globals=['+globals.join(',')+']']);
            _emit('info',['[CR-quiet]','imgSrcs=['+imgSrcs.join(' | ')+']']);
            _emit('info',['[CR-quiet]','bodyText="'+bodyText+'"']);
          }catch(e){_emit('error',['[CR-quiet] probe failed',(e&&e.message)||String(e)]);}
        },1000);
        // Self-clear after 60s no matter what
        setTimeout(function(){try{clearInterval(_quietIv);}catch(e){}},60000);
      }catch(e){}
      // Heartbeat: confirms the inline guard ran to completion.  If this never
      // appears in the log, an earlier statement in the IIFE threw.
      _emit('info',['[CR-shim] audioGuard installed (Cache patched, fetch wrapped, xhr traced, decode traced, async wrapped, quiet armed)']);
      // Decode tracing — keep a counter so a hung decode is visible in the
      // log (we'd see dec#N start with no matching dec#N ok/fail).
      var _dec={n:0,ok:0,fail:0};
      function _patchDecode(P){
        if(!P||!P.decodeAudioData||P.__crPatched)return;
        var _o=P.decodeAudioData;
        P.decodeAudioData=function(buf,onS,onE){
          var s=this;
          var seq=++_dec.n;
          var bsz=(buf&&buf.byteLength!=null)?buf.byteLength:'?';
          var t0=Date.now();
          _emit('info',['[CR-shim]','dec#'+seq,'start',bsz+'B']);
          function _silent(){try{return s.createBuffer(2,1,s.sampleRate||44100);}catch(e){return null;}}
          function _logOk(){_dec.ok++;_emit('info',['[CR-shim]','dec#'+seq,'ok','('+(Date.now()-t0)+'ms)']);}
          function _logFail(stage,e){_dec.fail++;_emit('info',['[CR-shim]','dec#'+seq,stage+'-fail','('+(Date.now()-t0)+'ms)',(e&&e.message)||String(e)]);}
          return new Promise(function(res,rej){
            var done=false;
            try{
              var p=_o.call(s,buf,function(d){if(done)return;done=true;_logOk();if(onS){try{onS(d);}catch(e){}}res(d);},
                function(e){if(done)return;done=true;_logFail('cb',e);_reportFail('(audio buffer)','decode',(e&&e.message)||String(e));var sb=_silent();if(sb){res(sb);}else{rej(e);}});
              if(p&&typeof p.then==='function'){
                p.then(function(d){if(done)return;done=true;_logOk();res(d);}).catch(function(e){if(done)return;done=true;_logFail('promise',e);_reportFail('(audio buffer)','decode',(e&&e.message)||String(e));var sb=_silent();if(sb){res(sb);}else{rej(e);}});
              }
            }catch(se){if(done)return;done=true;_logFail('sync',se);_reportFail('(audio buffer)','decode-sync',(se&&se.message)||String(se));var sb=_silent();if(sb){res(sb);}else{rej(se);}}
          });
        };
        P.__crPatched=true;
      }
      try{_patchDecode(window.AudioContext&&window.AudioContext.prototype);}catch(e){}
      try{_patchDecode(window.webkitAudioContext&&window.webkitAudioContext.prototype);}catch(e){}
    }catch(e){}})();</script>`;

  // Inject in this order: CSP first (so the parser sees it before any
  // <script src=...>), then the JS guard, then the SW stub, then the
  // console+audio guard, then the localStorage cache-seed.  The seed runs
  // last so its console.info() is captured by the forwarder installed in
  // audioGuard.  All four scripts complete synchronously well before FTM's
  // module script in <body> begins executing.  Use <head> (open tag) as the
  // anchor so they run before everything else; if the file lacks <head>,
  // fall back to inserting at the very top of <html>.
  const headInject = csp + guard + swStub + audioGuard + cachedSeed;
  if (/<head[^>]*>/i.test(html)) {
    html = html.replace(/<head([^>]*)>/i, '<head$1>' + headInject);
  } else if (/<html[^>]*>/i.test(html)) {
    html = html.replace(/<html([^>]*)>/i, '<html$1>' + '<head>' + headInject + '</head>');
  } else {
    html = headInject + html;
  }

  return html;
}

/**
 * Convert root-relative asset paths (src="/..." href="/...") to document-
 * relative paths (src="./...") so they resolve correctly when served from a
 * file:// URI.
 *
 * Skips:
 *  - Protocol-relative URLs  //cdn.example.com
 *  - External URLs           https://...  http://...
 *  - Fragment-only links     #section
 *  - data: / javascript: URIs
 */
export function rewriteHtmlRootPaths(html: string): string {
  return html.replace(
    /((?:src|href|action)=["'])(\/(?![/"#])([^"']*?))(["'])/gi,
    (_match, prefix, path, _inner, quote) => `${prefix}.${path}${quote}`,
  );
}
