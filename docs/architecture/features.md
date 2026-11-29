# Features

- CMS-driven static content delivery: curated manifests + per-file packs read
  from the PUBLIC bucket (Cloudflare R2/CDN) by default, staging CMS bucket as
  a PIN-gated staff QA source
- Grid display of literacy apps with icons (CMS-managed icon set)
- Primary/Secondary **manifest slots** with persistent selection and atomic
  slot replacement (new content acquired and verified before the old
  selection's content is released)
- Full offline play: per-file pack downloads with checksum verification, no
  on-device unzip; games load from `file://` with a strict network lockdown
- Android APK-preloaded content (zero-copy from native assets) enabling a
  fully offline first run
- Onboarding: a language screen when none is preset, then Choose Avatar,
  with mid-flight resume
- Offline manifest caching via AsyncStorage (bucket-qualified keys); bundled
  `games-index.json` as last-resort fallback
- Pull-to-refresh to update manifests (live selections only — preloaded
  selections never auto-refresh)
- Child-safe browsing (domain allowlist, cached-game network lockdown, no
  advertising identifiers)
- Cross-platform: iOS, Android, and web preview (games run on device only)
- Cache indicator badges on app icons (cloud-download icon for unopened apps)
- Orientation locking (landscape for Curious Reader titles, portrait otherwise)
- Up to four child profiles, each with an avatar and an optional name
- Reading Coach: a coach added by link or by scanning a code, and an offline
  visit QR code (`docs/coach-link-format.md`, `docs/coach-qr-format.md`)
- Usage/session tracking with offline-first cloud sync to Firestore (main
  builds write `summary_v2` / `sessions_v2` in `curious-reader-parent`; study
  builds write `summary_data` / `user_sessions_data` in `crparent-cms`; the
  old `user_profiles` collection is retired) and Firebase Analytics
  milestones
- No notifications of any kind (the local reminders were removed 2026-11-20)
- Settings screen with Language, Children, "Games and books" (what is on
  the phone), My Reading Coach, and a PIN-gated Developer section with
  QA toggles (Server-Free, Content Bucket, Alternate Manifests, Block
  Outside Traffic)

## LEGACY (removed features)

The sections below describe functionality that **no longer exists** in the
app; they are retained only as historical context.

- **Face recognition user profiling** — removed. The camera-based profile
  matching and per-user segmentation are gone, with the
  `expo-image-manipulator` dependency. `expo-camera` is still a dependency:
  it scans the Reading Coach's code. Profiles are now child profiles, up to
  four, each with a chosen avatar.
- **Bulk "Download All" button** — replaced by manifest-slot–driven downloads
  and the "Games and books" list in Settings.
- **In-APK "standalone mode"** — removed; superseded by the APK-preloaded
  content baker (`scripts/bake-bundled-content.ts`), which bakes manifests
  configured in `defaultLanguages.config.json` rather than bundling ZIPs.

## Key dependencies

- `react-native-webview` - WebView for content display
- `expo-image` - Optimized image loading for app icons
- `expo-haptics` - Haptic feedback on interactions
- `expo-linear-gradient` - Header gradient styling
- `@react-native-async-storage/async-storage` - Local data persistence
- `expo-screen-orientation` - Screen orientation locking for content
- `expo-file-system` - Per-file pack storage and cached game files
- `@react-native-firebase/app` (+ analytics, auth, crashlytics, firestore) -
  Cloud sync, analytics, crash reporting
- `expo-camera` - Scanner for the Reading Coach's code
