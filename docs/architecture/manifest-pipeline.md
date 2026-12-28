# Manifest Pipeline

Curated static manifests are the unit of device access. The Primary and
Secondary user-facing language slots each point to exactly one manifest:

- A normal choice points to a `language` manifest.
- When the PIN-gated Alternate Manifests setting is enabled, either picker
  can reveal and select an `other` manifest (test, study, or pilot).
- Selecting any manifest uses that document's exact membership. An alternate
  does not inherit unrelated apps from its remembered fallback language; that
  language is used only if the alternate document becomes unavailable.

The exact selected membership is used consistently by the
home grid, downloads, foreground refresh, cache reconciliation, and relaunch
hydration. A manifest switch acquires replacement packs before releasing apps
owned only by the previous selection, while preserving files shared by another
selected slot. Entries marked `development: true` are always visible when their
selected manifest includes them and carry a small `DEV` badge on their icon.

## Runtime sources

The PIN-gated Content Bucket control chooses the static artifact source:

- **PUBLIC** is the unconditional fresh-install default.
- **CMS** is an explicit staff QA choice.
- The explicit choice is persisted across launches.

Global manifests, curated-manifest listings, and per-id documents are
network-first and cached with a bucket-specific key so switching PUBLIC/CMS
cannot reuse a document from the other source. Server-Free Mode makes zero
network attempts and resolves from the selected bucket's cache, then the
shipped fallback where necessary.

Static artifacts live at:

- `static/manifest.json`
- `static/manifests/index.json`
- `static/manifests/<manifest-id>.json`
- `static/packs/<pack-id>/manifest.json`
- `static/packs/<pack-id>/files/<path>`

The legacy `/api/*` routes remain compatibility fallbacks. Each pack's manifest
and files are resolved from one source; pack IDs/signatures control update
reconciliation. Download completion and shared-core markers also carry bucket
provenance, so equal app/pack IDs from CMS cannot make PUBLIC bytes look current
(or vice versa). A running download captures its source at start.

Persisted slots store manifest id, type, display name, language fallback, and
language code. Legacy saved language strings are translated to language
manifest selections. If an alternate is disabled or removed, its saved
language fallback is restored; an unusable slot is never retained.

The protected `all-development` manifest is reconciled from live inventory
immediately before every static rebuild. Only fully valid tiles with nonempty
pack identities are serialized, so CMS and PUBLIC cannot publish a stale,
packless device document.

## Operations: CMS manifests + static publishing

Manifests are curated in the admin CMS **Manifests** tab and delivered as
static artifacts: every CMS mutation rebuilds the staging CMS bucket
(manual full rebuild: `npx tsx scripts/rebuild-static.ts`), and the admin
**Publish** action syncs the CMS bucket to the PUBLIC R2 bucket + purges the
CDN. That is the operational path for adding or changing content — see
`docs/architecture/cms-overview.md` and the README "Adding or updating a game / language" section.

## Delivery identity rule

An APK-preloaded copy of a manifest and a live (remote) copy with the **same
manifest ID are distinct identities** — a selection matches a preloaded choice
only when manifest id, type, source (PUBLIC/CMS), and delivery
(`preloaded`/`remote`) all match. **Only live selections auto-refresh** (and
only when their source matches the active bucket); a preloaded selection is
never auto-refreshed — newer content supersedes it only through an explicit
selection/download whose pack signatures differ.

## LEGACY: file-based generator (`scripts/build-manifest.js`)

**This section describes a legacy fallback/bake input only.** The generator
predates the CMS; its `games-index.json` output is bundled purely as the
last-resort offline manifest fallback. It plays no part in shipping content.
It does not generate runtime icon mappings; icons are required artifacts in the
CMS/PUBLIC manifest lifecycle.

**Inputs** (hand-edited):
- `assets/standalone-games/*.zip` — `<engine>-core.zip` + `<engine>-lang-<code>.zip` pairs
- `assets/standalone-games/engines.json` — engine slug → `{ title, urlTemplate }`
- `assets/standalone-games/languages.json` — lang code → `{ tagId, displayName, displayNameNative, native }`
- `assets/standalone-icons/<appId>.png` — icon for each app
- `standalone.config.json` — deprecated empty stub (in-APK bundling removed); kept only for backwards compatibility

**Behaviour:**
- Pairs every `<engine>-core.zip` with every `<engine>-lang-<code>.zip` of the same engine
- Reuses existing `appId`s by `(engine, langCode)` key so IDs stay stable across runs
- Writes:
  - `assets/standalone-games/games-index.json` — canonical file-based manifest / bundled offline fallback
  - Icons are not generated here; they are required manifest artifacts installed or baked by the unified content pipeline.

## Android preloading

The Google Play build preloads no language: every role in
`defaultLanguages.config.json` is empty. A build that carries its own
languages has a config file of the same shape and names it in
`CR_PRELOAD_CONFIG`. The three fields assign explicit roles:

```json
"primaryPreloadedManifest": { "manifest": "manifest id or name", "source": "PUBLIC or CMS" },
"secondaryPreloadedManifest": null,
"additionalPreloadedManifests": []
```

The primary and secondary fields accept one entry or `null`; the additional
field is an array. `scripts/bake-bundled-content.ts` resolves exactly one
language or other manifest from each entry's exact-source static listing, then downloads every referenced
static pack manifest and file from the same configured source. Missing,
ambiguous, malformed, or empty entries fail the bake clearly. Pack IDs are
deduplicated only within a source, not across PUBLIC and CMS.

The current Android asset tree is engine-shared. Mixed PUBLIC/CMS preload
entries are valid when their engines are distinct; a configuration that would
write the same engine from both sources (or conflicting packs into one layout)
is rejected before the existing baked tree is touched. The baker writes into a
staging directory and replaces the prior tree only after all validation and
downloads succeed.

The generated `assets/bundled-content/index.json` records each manifest's
preload roles, display name, and language code. Each baked app retains its
selection metadata and ordered zip-name/pack-id membership, as well as manifest
id and bucket provenance, so a preloaded manifest can be reconstructed without
fetching its static document. Runtime bundled checks can consequently
recognize content by manifest as well as its engine/language/book layout and
pack signature. Runtime checks require both manifest and bucket provenance.

`plugins/withBundledContent.js` runs the baker at every Android prebuild, so
the content is not in git and always matches the build's config (DEVSPEC §12).

## Runtime fallback

- If the network and bucket-specific AsyncStorage cache both fail,
  `assets/standalone-games/games-index.json` supplies the language/onboarding
  fallback.
- Its entries can make shipped content visible but cannot invent membership
  outside a selected curated manifest once that manifest is available.
- Android APK-baked content is playable zero-copy from
  `file:///android_asset/cr-bundled/`; downloaded content can supersede it when
  pack signatures change.
- If the network and the AsyncStorage cache both fail, it falls back to the
  bundled `games-index.json`. Its entries carry no `packId`, so it can list
  content but never drive a download — acceptable because it is only reached
  when the device is offline anyway.

## Adding a new language or app

Via the CMS (the only shipping path):
1. Build the new ZIP(s) in the modified game repo (see `docs/standalone-game-spec.md`)
2. Ensure the language exists in the CMS Languages tab
3. Upload via the admin CMS at `/admin` or the MCP endpoint (personal MCP token)
4. QA from the CMS bucket, promote, curate the manifest(s), then **Publish**
