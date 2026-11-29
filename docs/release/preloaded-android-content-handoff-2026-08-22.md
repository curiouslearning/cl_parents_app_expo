# Preloaded Android content handoff — 2026-08-22

## Bake input

- Source: configured `PUBLIC` content source on the documented custom CDN
- Source setting: `EXPO_PUBLIC_PUBLIC_BUCKET_BASE_URL`
- Configured selector: `English` (`PUBLIC`)
- Resolved manifest ID: `dd465daf-57c3-4626-9c65-b1393517a25b`
- Resolved manifest name/type: `English` / `language`
- Runtime language represented by the manifest apps: `English - US`
- Generation time: `2026-08-22T19:40:33.818Z`

The previous `English - US` listing selector no longer existed in the published
manifest listing. It was changed to the current unique listing name, `English`.
The selected manifest's apps still use `English - US` and `langCode: english`,
so the configured onboarding/runtime language did not change.

## Packaged result

| Measure | Result |
| --- | ---: |
| Cacheable apps | 10 |
| Engines | 2 (`ftm`, `crwp`) |
| Unique packs | 21 |
| Pack-manifest files | 1,422 |
| Source bytes declared and downloaded | 47,795,691 |
| Final packaged bytes after offline HTML patches | 47,853,859 |
| Stale files | 0 |
| Missing files | 0 |
| Output collisions | 0 |
| Mixed-source entries | 0 |

The refreshed source removed two apps that were present in the previous bake
(`colours-level-2` and `the-bee-and-the-elephant`). The staged swap removed
their files instead of carrying stale content into the next APK.

## Validation completed

- PUBLIC selector resolved uniquely before generated output was touched.
- Every cacheable app had an engine, language code, and complete pack IDs.
- Every pack manifest matched its requested pack ID and had valid file metadata.
- Every downloaded file matched its declared byte size.
- Finalization retained the previous content tree/index pair until both refreshed
  outputs were in place, with rollback on a synchronous rename/write failure.
- Fault-injection tests confirmed a failed final index move restores both the
  previous engine tree and previous Metro index.
- Engine-relative paths, duplicate paths, and cross-pack output collisions were
  rejected by the baker; the completed bake reported no collisions.
- `ftm/index.html` and `crwp/index.html` exist and contain the offline CSP and
  network guard patches.
- The generated Metro index exactly matched the live manifest's cacheable app
  membership, pack IDs, manifest ID, language, and `PUBLIC` provenance.
- The generated engine tree exactly matched the union of live pack-manifest
  paths, with no stale or missing files.
- Focused Jest suites passed: 4 suites, 73 tests.
- Full TypeScript validation passed with `npx tsc --noEmit`.
- Focused ESLint check passed with no errors.
- An equivalent Android packaging smoke check invoked the real
  `withBundledContent` Expo plugin against a temporary native project root. The
  copied `cr-bundled/engines` tree was byte-for-byte identical: 1,422 files,
  47,853,859 bytes, and both engine entry points.
- Runtime metadata tests confirmed `English - US` is fully preloaded and every
  shipped app is current for its exact manifest/source provenance.

## Remaining checks for the new APK/AAB

These require the release build and a physical Android device:

1. On a clean install with networking unavailable, confirm onboarding recognizes
   `English - US` as ready without downloading content. Capture the Pre-loaded
   Cache Inventory section and one bundled tile icon.
2. Launch one bundled FTM game and one bundled CRWP book in airplane mode and
   confirm both load from `file:///android_asset/cr-bundled/engines/`.
3. Go online, acquire a non-preloaded manifest, capture its downloaded inventory
   and icon, force-stop, return to airplane mode, and prove it survives restart.
4. Acquire the app-ID-187 PUBLIC/CMS collision fixture in separate slots and
   prove both source-specific icons, inventory rows, scoped local roots, and
   offline launches coexist.
5. Refresh only one source and verify the other is unchanged. Interrupt one
   replacement before commit and prove rollback restores the old selection,
   game files, and icon while reclaiming the replacement backup.

Use the exact build/setup, scenario, evidence, and pass/fail procedure in
[`task-226-claude-android-device-handoff.md`](../handoff/device-validation/task-226-claude-android-device-handoff.md).

Building/uploading the final Play Store release and broader physical-device
certification remain outside this handoff.