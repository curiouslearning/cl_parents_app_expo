export interface ZipEntry {
  name: string;
  url: string;
  size?: number;
  // Content-item id of the server-side extracted per-file pack for this tier.
  // Present on manifests from CMS backends that support per-file delivery;
  // when set, the device downloads individual files from
  // /api/content/pack/<packId>/... instead of unzipping the ZIP on-device.
  packId?: string;
}

/** Immutable icon object published alongside a manifest's game packs. */
export interface IconArtifact {
  /** Stable, version-sensitive identity supplied by the manifest publisher. */
  identity: string;
  /** Object URL (absolute or bucket-relative) used only during installation. */
  url: string;
  size: number;
  md5?: string;
  sha256?: string;
  /** APK-relative path when the same artifact was baked into the application. */
  bundledPath?: string;
}

export interface WebApp {
  appId: number;
  title: string;
  language: string;
  appUrl: string;
  appIconUrl: string;
  /**
   * Icons are required manifest content, not a runtime network resource.
   * appIconUrl remains for wire compatibility; current manifests provide this
   * immutable artifact descriptor as well.
   */
  iconArtifact?: IconArtifact;
  languageInEnglishName: string;
  user_type?: 'child' | 'parent' | 'both';
  // Screen orientation the game runs in. Sourced from the engine's `orientation`
  // column via the manifest; drives the on-device WebView orientation lock
  // ('auto' leaves the device unlocked). Absent on stale cached manifests, in
  // which case the WebView falls back to the legacy title heuristic.
  orientation?: 'portrait' | 'landscape' | 'auto';
  cacheable?: boolean;
  // Engine + language code drive the engine-shared offline cache layout
  // (cr-offline/engines/<engine>/, .cr-complete-v9.<langCode> for two-tier
  // engines like FTM, .cr-complete-v9.<bookSlug>.<langCode> for three-tier
  // book engines like CRWP). Always present on entries from /api/manifest
  // and from the bundled games-index fallback.
  engine?: string;
  langCode?: string;
  // Book slug for three-tier book engines (e.g. CRWP). Null/undefined for
  // two-tier engines (e.g. FTM). Forwarded into the WebView URL as
  // `?cr_book=<slug>` alongside `?cr_lang=<code>`.
  bookSlug?: string | null;
  // CMS provenance retained for staff diagnostics. Curated manifest membership
  // — not this flag — controls whether the app is visible on a device.
  development?: boolean;
  // Runtime-only slot provenance. AppContext attaches these after resolving a
  // selected static manifest; they are not required in wire manifests.
  manifestId?: string;
  contentSource?: 'PUBLIC' | 'CMS';
  // ZIP archives to download for offline use. Always present on entries
  // returned from the container's /api/manifest endpoint; absent only if
  // the manifest payload comes from a stale cached AsyncStorage blob.
  zips?: ZipEntry[];
}

export interface ManifestResponse {
  version: string;
  web_apps: WebApp[];
}
