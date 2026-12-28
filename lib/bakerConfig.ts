/**
 * Pure build-time baker helpers and shared types.
 *
 * Extracted from scripts/bake-bundled-content.ts into lib/ so they can be
 * imported by both the baker script and Jest tests without pulling in Node
 * built-ins (fs, path) or React Native modules.
 *
 * All functions here are pure (no I/O, no side effects) and fully testable.
 */

// ─── Source bucket ─────────────────────────────────────────────────────────────

export type BucketSource = 'PUBLIC' | 'CMS';

// ─── Config types ──────────────────────────────────────────────────────────────

export interface PreloadedManifestEntry {
  /** Manifest id, name, or displayName as it appears in the static listing. */
  manifest: string;
  source: BucketSource;
}

export type PreloadedManifestRole = 'PRIMARY' | 'SECONDARY' | 'ADDITIONAL';

export interface RoleAwarePreloadedManifestEntry extends PreloadedManifestEntry {
  roles: PreloadedManifestRole[];
}

export interface PreloadedManifestConfig {
  primaryPreloadedManifest: PreloadedManifestEntry | null;
  secondaryPreloadedManifest: PreloadedManifestEntry | null;
  additionalPreloadedManifests: PreloadedManifestEntry[];
}

// ─── Listing manifest entry ────────────────────────────────────────────────────

export interface ListingManifestEntry {
  id: string;
  type: string;
  name: string;
  displayName?: string;
  langCode?: string;
}

// ─── Baked index types (canonical source for both baker and runtime) ───────────

export interface BundledManifestMeta {
  id: string;
  name: string;
  displayName?: string;
  langCode?: string;
  type: string;
  source: BucketSource;
  /**
   * Build-time slots for which this manifest was preloaded. Optional only for
   * compatibility with indexes produced before manifest roles were introduced.
   */
  roles?: PreloadedManifestRole[];
}

export interface BundledIndexApp {
  appId: number;
  engine: string;
  langCode: string;
  bookSlug: string | null;
  language: string;
  title: string;
  appUrl: string;
  appIconUrl: string;
  iconArtifact: ManifestIconMetadata;
  iconPath: string;
  languageInEnglishName: string;
  user_type: string;
  orientation: string;
  cacheable: boolean;
  development: boolean;
  /** Every pack id this app was baked from (core + lang packs). */
  packIds: string[];
  /** Ordered manifest zip membership retained for offline reconstruction. */
  zips: { name: string; packId: string }[];
  /**
   * Id of the static manifest this app was harvested from.
   * Enables the runtime to identify which manifest(s) a bundled app came from
   * and which source bucket was used — sufficient for manifest-aware runtime
   * recognition. Present on all apps baked after task-198; absent (undefined)
   * on entries from older bakes — treat as unknown provenance.
   */
  manifestId?: string;
  /**
   * Source bucket used to download this app's packs ('PUBLIC' | 'CMS').
   * Mirrors the source of the manifest entry that contributed this app.
   * Present on all apps baked after task-198.
   */
  source?: BucketSource;
}

export interface ManifestIconMetadata {
  identity: string;
  url: string;
  size: number;
  md5: string;
  bundledPath?: string;
}

/**
 * Provenance-scoped native path for a manifest icon. appId is deliberately not
 * part of the identity: PUBLIC and CMS manifests may assign the same appId to
 * different icon bytes.
 */
export function bundledIconAssetPath(
  source: BucketSource,
  manifestId: string,
  icon: ManifestIconMetadata,
): string {
  const segment = (value: string, label: string) => {
    if (!value || value === '.' || value === '..' || !/^[A-Za-z0-9._-]+$/.test(value)) {
      throw new Error(`${label} is not a safe asset path segment`);
    }
    return value;
  };
  const safeSource = segment(source, 'Icon source');
  const safeManifest = segment(manifestId, 'Icon manifest id');
  const digestIdentity = icon.identity.split(':')[0];
  const safeId = segment(digestIdentity, 'Icon identity');
  if (!Number.isSafeInteger(icon.size) || icon.size <= 0 || !/^[a-f0-9]{32}$/i.test(icon.md5)) {
    throw new Error('Icon has invalid size/digest');
  }
  if (icon.identity !== `${digestIdentity}:${icon.md5.toLowerCase()}`) {
    throw new Error('Icon has inconsistent static identity');
  }
  return `icons/${safeSource}/${safeManifest}/${safeId}-${icon.md5.toLowerCase()}.png`;
}

export interface BundledIndex {
  generatedAt: string;
  baseUrl: string;
  languages: string[];
  /** Source-manifest provenance for every pre-loaded manifest entry. */
  manifests: BundledManifestMeta[];
  engines: Record<string, { corePackId: string | null }>;
  apps: BundledIndexApp[];
}

/** The config of the Google Play build: no language in the APK. */
export const DEFAULT_PRELOAD_CONFIG_FILE = 'defaultLanguages.config.json';

/**
 * The preload config file a build bakes from, relative to the project root.
 * A build that carries its own languages (a sideloadable APK) names its file
 * in CR_PRELOAD_CONFIG; every other build uses the Play config.
 */
export function preloadConfigFile(
  env: Record<string, string | undefined>,
): string {
  return env.CR_PRELOAD_CONFIG?.trim() || DEFAULT_PRELOAD_CONFIG_FILE;
}

/**
 * The index of a build with nothing baked in. It has no timestamp or URL, so
 * writing it again leaves the committed file unchanged.
 */
export function emptyBundledIndex(): BundledIndex {
  return {
    generatedAt: '',
    baseUrl: '',
    languages: [],
    manifests: [],
    engines: {},
    apps: [],
  };
}

// ─── Harvesting helper types ───────────────────────────────────────────────────

/** Lightweight zip reference used during bake planning. */
export interface BakeZipEntry {
  name: string;
  url: string;
  size?: number;
  packId?: string;
}

/** Minimal app shape harvested from a manifest document, tagged with provenance. */
export interface HarvestedApp {
  appId: number;
  engine?: string;
  langCode?: string;
  bookSlug?: string | null;
  title: string;
  appUrl?: string;
  appIconUrl?: string;
  iconArtifact?: ManifestIconMetadata;
  language: string;
  languageInEnglishName?: string;
  user_type?: string;
  orientation?: string;
  development?: boolean;
  cacheable?: boolean;
  zips?: BakeZipEntry[];
  /** Id of the manifest this app was harvested from. */
  manifestId: string;
  /** Source bucket the manifest was fetched from. */
  source: BucketSource;
}

// ─── Pure helpers ──────────────────────────────────────────────────────────────

/**
 * Validate a single manifest preload config entry.
 * Throws with a clear message if the entry is malformed.
 */
export function validatePreloadedEntry(entry: unknown): PreloadedManifestEntry {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    throw new Error(
      'Each preload entry must be an object with `manifest` and `source`',
    );
  }
  const value = entry as Record<string, unknown>;
  const keys = Object.keys(value);
  if (
    keys.length !== 2 ||
    !keys.includes('manifest') ||
    !keys.includes('source') ||
    typeof value.manifest !== 'string' ||
    value.manifest.trim().length === 0 ||
    (value.source !== 'PUBLIC' && value.source !== 'CMS')
  ) {
    throw new Error(
      'Each preload entry requires only a non-empty string `manifest` and `source` of PUBLIC or CMS',
    );
  }
  return { manifest: value.manifest, source: value.source };
}

/**
 * Strictly parse the three build-time manifest-role fields. Missing fields,
 * legacy fields, wrong nullability, and malformed entries are rejected.
 */
export function parsePreloadedManifestConfig(config: unknown): PreloadedManifestConfig {
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw new Error('Build-time preload config must be an object');
  }
  const value = config as Record<string, unknown>;
  const required = [
    'primaryPreloadedManifest',
    'secondaryPreloadedManifest',
    'additionalPreloadedManifests',
  ] as const;
  for (const field of required) {
    if (!Object.prototype.hasOwnProperty.call(value, field)) {
      throw new Error(`Build-time preload config is missing \`${field}\``);
    }
  }
  const unknownFields = Object.keys(value).filter(
    (field) => !required.includes(field as (typeof required)[number]),
  );
  if (unknownFields.length > 0) {
    throw new Error(
      `Build-time preload config has unsupported field(s): ${unknownFields.join(', ')}`,
    );
  }
  const parseNullable = (field: typeof required[0] | typeof required[1]) =>
    value[field] === null ? null : validatePreloadedEntry(value[field]);
  if (!Array.isArray(value.additionalPreloadedManifests)) {
    throw new Error('`additionalPreloadedManifests` must be an array');
  }
  return {
    primaryPreloadedManifest: parseNullable('primaryPreloadedManifest'),
    secondaryPreloadedManifest: parseNullable('secondaryPreloadedManifest'),
    additionalPreloadedManifests: value.additionalPreloadedManifests.map(
      validatePreloadedEntry,
    ),
  };
}

/**
 * Flatten role fields and combine identical selector/source entries. Selecting
 * one selector from different buckets is a configuration error.
 */
export function flattenPreloadedManifestConfig(
  config: PreloadedManifestConfig,
): RoleAwarePreloadedManifestEntry[] {
  const raw: Array<{ entry: PreloadedManifestEntry; role: PreloadedManifestRole }> = [];
  if (config.primaryPreloadedManifest) {
    raw.push({ entry: config.primaryPreloadedManifest, role: 'PRIMARY' });
  }
  if (config.secondaryPreloadedManifest) {
    raw.push({ entry: config.secondaryPreloadedManifest, role: 'SECONDARY' });
  }
  for (const entry of config.additionalPreloadedManifests) {
    raw.push({ entry, role: 'ADDITIONAL' });
  }

  const sourceBySelector = new Map<string, BucketSource>();
  const flattened = new Map<string, RoleAwarePreloadedManifestEntry>();
  for (const { entry, role } of raw) {
    const previousSource = sourceBySelector.get(entry.manifest);
    if (previousSource && previousSource !== entry.source) {
      throw new Error(
        `Manifest selector "${entry.manifest}" is configured from both ${previousSource} and ${entry.source}`,
      );
    }
    sourceBySelector.set(entry.manifest, entry.source);
    const key = `${entry.source}\u0000${entry.manifest}`;
    const existing = flattened.get(key);
    if (existing) {
      if (
        (existing.roles.includes('PRIMARY') && role === 'SECONDARY') ||
        (existing.roles.includes('SECONDARY') && role === 'PRIMARY')
      ) {
        throw new Error(
          `Manifest selector "${entry.manifest}" cannot fill both primary and secondary slots`,
        );
      }
      if (!existing.roles.includes(role)) existing.roles.push(role);
    } else {
      flattened.set(key, { ...entry, roles: [role] });
    }
  }
  return Array.from(flattened.values());
}

export interface ResolvedRoleAwareManifest {
  manifest: ListingManifestEntry;
  source: BucketSource;
  roles: PreloadedManifestRole[];
}

/**
 * Combine entries which resolve to the same id, and reject an id that resolves
 * from two source buckets. This second check catches aliases which differ at
 * config time but point to the same listed manifest.
 */
export function unionResolvedManifestEntries(
  entries: ResolvedRoleAwareManifest[],
): ResolvedRoleAwareManifest[] {
  const sourceById = new Map<string, BucketSource>();
  const union = new Map<string, ResolvedRoleAwareManifest>();
  for (const entry of entries) {
    const previousSource = sourceById.get(entry.manifest.id);
    if (previousSource && previousSource !== entry.source) {
      throw new Error(
        `Resolved manifest "${entry.manifest.id}" is configured from both ${previousSource} and ${entry.source}`,
      );
    }
    sourceById.set(entry.manifest.id, entry.source);
    const key = `${entry.source}\u0000${entry.manifest.id}`;
    const existing = union.get(key);
    if (existing) {
      const combinedRoles = new Set([...existing.roles, ...entry.roles]);
      if (combinedRoles.has('PRIMARY') && combinedRoles.has('SECONDARY')) {
        throw new Error(
          `Resolved manifest "${entry.manifest.id}" cannot fill both primary and secondary slots`,
        );
      }
      for (const role of entry.roles) {
        if (!existing.roles.includes(role)) existing.roles.push(role);
      }
    } else {
      union.set(key, { ...entry, roles: [...entry.roles] });
    }
  }
  return Array.from(union.values());
}

/**
 * Find exactly one listing entry matching a manifest selector (by id, name,
 * or displayName). Throws a clear error when the match is missing or ambiguous.
 */
export function resolveManifestEntry(
  selector: string,
  source: BucketSource,
  listing: ListingManifestEntry[],
): ListingManifestEntry {
  for (const candidate of listing) {
    if (
      !candidate ||
      typeof candidate.id !== 'string' ||
      candidate.id.length === 0 ||
      typeof candidate.name !== 'string' ||
      candidate.name.length === 0 ||
      typeof candidate.type !== 'string' ||
      candidate.type.length === 0 ||
      (candidate.displayName !== undefined &&
        typeof candidate.displayName !== 'string') ||
      (candidate.langCode !== undefined && typeof candidate.langCode !== 'string')
    ) {
      throw new Error(`${source} manifest listing contains a malformed entry`);
    }
  }
  const matches = listing.filter(
    (m) =>
      m.id === selector || m.name === selector || m.displayName === selector,
  );
  if (matches.length === 0) {
    throw new Error(`Manifest "${selector}" is missing in ${source}`);
  }
  if (matches.length > 1) {
    throw new Error(`Manifest "${selector}" is ambiguous in ${source}`);
  }
  return matches[0];
}

/**
 * Determine which URL to use for a given source bucket.
 * Pure function — takes the two base URLs as arguments so tests can inject them.
 */
export function baseUrlForSource(
  source: BucketSource,
  publicUrl: string,
  cmsUrl: string,
): string {
  return source === 'PUBLIC' ? publicUrl : cmsUrl;
}

/**
 * Filter and tag raw app entries from a manifest document, attaching
 * manifestId and source provenance to each bakeable app.
 *
 * A bakeable app must be cacheable (or cacheable field absent), have an engine,
 * langCode, and at least one zip entry where every zip has a packId.
 *
 * Returns only the bakeable entries, each carrying manifestId + source so the
 * baker loop always has the correct bucket even when the same appId appears in
 * multiple manifests (e.g. the same game baked from both PUBLIC and CMS).
 */
export function harvestBakeableApps(
  rawApps: {
    appId: number;
    engine?: string;
    langCode?: string;
    bookSlug?: string | null;
    title: string;
    appUrl?: string;
    appIconUrl?: string;
    iconArtifact?: ManifestIconMetadata;
    language: string;
    languageInEnglishName?: string;
    user_type?: string;
    orientation?: string;
    development?: boolean;
    cacheable?: boolean;
    zips?: BakeZipEntry[];
  }[],
  manifestId: string,
  source: BucketSource,
): HarvestedApp[] {
  return rawApps
    .filter(
      (a) =>
        (a.cacheable ?? true) &&
        a.engine &&
        a.langCode &&
        Array.isArray(a.zips) &&
        (a.zips as BakeZipEntry[]).length > 0 &&
        (a.zips as BakeZipEntry[]).every((z) => !!z.packId),
    )
    .map((a) => ({ ...a, manifestId, source }));
}

/**
 * Build a per-source pack-fetch plan from a list of harvested apps.
 *
 * Returns a deduplicated list of (source, packId, engine, isCorePackForEngine)
 * fetch operations. Equal pack IDs from different source buckets are NEVER
 * deduplicated — each source's packs are tracked independently, matching the
 * requirement that a PUBLIC pack and a CMS pack with the same ID are treated as
 * distinct downloads.
 *
 * The plan preserves insertion order so the core pack is always downloaded
 * before language packs (assuming apps are ordered with the core zip first).
 */
export interface PackFetchOp {
  source: BucketSource;
  packId: string;
  engine: string;
  /** True when this is the engine's core zip (carries index.html to patch). */
  isCore: boolean;
}

export function buildPackFetchPlan(apps: HarvestedApp[]): PackFetchOp[] {
  const plan: PackFetchOp[] = [];
  // Track seen pack ids per source bucket to dedupe within a source.
  const seenPerSource = new Map<BucketSource, Set<string>>();
  for (const app of apps) {
    const { source, engine } = app;
    if (!seenPerSource.has(source)) seenPerSource.set(source, new Set());
    const seen = seenPerSource.get(source)!;
    for (const zip of app.zips ?? []) {
      const packId = zip.packId!;
      if (!seen.has(packId)) {
        seen.add(packId);
        plan.push({ source, packId, engine: engine!, isCore: zip.name === 'core' });
      }
    }
  }
  return plan;
}

/**
 * The current Android asset layout is shared by engine. Mixed-bucket bakes are
 * supported only when their output paths cannot overwrite one another.
 * Reject ambiguous configurations before the baker touches the existing output.
 */
export function assertNoBakeOutputCollisions(apps: HarvestedApp[]): void {
  const sourceByEngine = new Map<string, BucketSource>();
  const coreByEngine = new Map<string, string>();
  const signatureByLayout = new Map<string, string>();

  for (const app of apps) {
    const engine = app.engine!;
    const previousSource = sourceByEngine.get(engine);
    if (previousSource && previousSource !== app.source) {
      throw new Error(
        `Cannot preload engine "${engine}" from both ${previousSource} and ${app.source}: Android asset paths would collide`,
      );
    }
    sourceByEngine.set(engine, app.source);

    const corePackId = app.zips?.find((zip) => zip.name === 'core')?.packId;
    const previousCore = coreByEngine.get(engine);
    if (corePackId && previousCore && previousCore !== corePackId) {
      throw new Error(
        `Cannot preload conflicting core packs for engine "${engine}" (${previousCore} and ${corePackId})`,
      );
    }
    if (corePackId) coreByEngine.set(engine, corePackId);

    const layout = `${engine}\u0000${app.langCode}\u0000${app.bookSlug ?? ''}`;
    const signature = (app.zips ?? [])
      .map((zip) => zip.packId)
      .filter((id): id is string => !!id)
      .sort()
      .join('+');
    const previousSignature = signatureByLayout.get(layout);
    if (previousSignature && previousSignature !== signature) {
      throw new Error(
        `Cannot preload conflicting content for ${engine}/${app.langCode}/${app.bookSlug ?? ''}: Android asset paths would collide`,
      );
    }
    signatureByLayout.set(layout, signature);
  }
}
