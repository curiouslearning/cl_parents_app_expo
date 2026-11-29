# Outside-Traffic Lockdown (developer toggle)

Three layers prevent a locally-served game from reaching the open web:
1. CSP `<meta>` baked into `index.html` by `patchGameHtml` (always on — can't be toggled because it's written at extract time)
2. In-page CR-NetGuard JS shim that wraps fetch/XHR/WebSocket/EventSource/sendBeacon/Worker + asset-element setters
3. Native `onShouldStartLoadWithRequest` fail-closed gate in the WebView

Layers 2 and 3 respect the **Block Outside Traffic** toggle in Settings → Debug (default OFF, persisted at `@cr_block_outside_traffic_v1`). It's a diagnostic tool — a developer turns it ON when they need to verify a game makes no outside requests.
