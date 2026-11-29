# Standalone Game Data-Collection Specification

**Companion to:** `docs/standalone-game-spec.md` (compatibility spec — read that first)
**Status:** v1.1 · 2026-09-24
**Audience:** developers adding a new game (or instrumenting an existing one) for the Curious Reader container

This document specifies how a game running inside the Curious Reader container
reports usage data. A compliant game emits **payload envelopes** over the WebView
JavaScript bridge; the container validates, deduplicates, persists them to
on-device Firestore, and syncs them to online Firestore → BigQuery when the device
has connectivity. The game performs **no network I/O for data reporting** — this is
what makes reporting work on fully offline devices.

```
Your game ──postMessage──► Curious Reader ──► local Firestore ──► online Firestore ──► BigQuery
            {cr_event}        validate            offline             auto-sync          raw tables
                              dedupe              persistence                            + typed views
                              apply ops
```

---

## 1. Transport: the host bridge

The container exposes the standard `react-native-webview` bridge inside every game:

```js
window.ReactNativeWebView.postMessage(jsonString)
```

To report data, post a single JSON **string** of this shape:

```json
{ "type": "cr_event", "payload": { …envelope, see §2… } }
```

Detection: the game runs inside the container exactly when
`typeof window.ReactNativeWebView?.postMessage === 'function'`. When it is absent
(plain browser, CDN deployment), your reporting calls must silently no-op.

Rules:

- One envelope per message. Max message size **64 KB**.
- Calls must be **fire-and-forget**: never `await`ed, never allowed to throw into
  gameplay code (wrap in try/catch).
- Do not batch, queue, or retry in the game. The container and Firestore handle
  offline buffering and retries. Emit at the moment the event happens.

## 2. The payload envelope

Every payload MUST contain exactly these top-level fields:

```json
{
  "payload_id": "f4f9c2aa-1f3f-4f0e-9d1a-7b6f0c2f3a11",
  "cr_user_id": "9aa3o9mo4v02p4l6idndujs5g32026311194023",
  "sub_app_id": "yourgame",
  "payload_version": 1,
  "collection": "user_sessions_data",
  "timestamp": "2026-06-11T14:14:03.023Z",
  "data": { "type": "level_completed", "lang": "english", "score": 5, "max_score": 8 },
  "options": {}
}
```

| Field | Type | Rules |
|---|---|---|
| `payload_id` | string | UUID v4, **freshly generated for every payload**. The container's idempotency key — a retried duplicate is silently ignored; a reused id silently loses data. |
| `cr_user_id` | string | Read from your launch URL query param `cr_user_id` (the container appends it to every game URL). Send `""` if absent; the container backfills authoritatively. Never invent your own user ids. |
| `sub_app_id` | string | Stable lowercase identifier for your game (e.g. `ftm`, `assessment`). Agreed with the Curious Learning data team; never changes between releases. |
| `payload_version` | number | Envelope schema version. Currently `1`. |
| `collection` | string | `"user_sessions_data"` or `"summary_data"` — nothing else (§3). Unknown values are rejected and logged. |
| `timestamp` | string | ISO-8601 UTC at emit time: `new Date().toISOString()`. |
| `data` | object | Your fields. Keys: strings. Values: JSON-serializable only — no `undefined`, `NaN`, `Infinity`, functions, or cyclic references. The container does NOT need advance knowledge of your keys; new fields flow to BigQuery automatically. |
| `options` | object | `summary_data` only (§3b). Maps field name → `"add"` \| `"replace"`. Omit / `{}` otherwise. |

## 3. Collections and their semantics

### 3a. `user_sessions_data` — granular, append-only

One record **per event occurrence**. The container writes one Firestore document
per payload (document ID = your `payload_id`) with no read-modify-write. Use this
for anything researchers analyze over time: level/assessment completions, session
starts, scores.

`options` is ignored for this collection — don't send it.

Convention for `data` (keeps BigQuery views uniform across games):

| Key | Meaning |
|---|---|
| `type` | Event name, snake_case (e.g. `level_completed`, `session_start`) — REQUIRED |
| `lang` | Current content language — REQUIRED where applicable |
| `score`, `max_score` | Always send `max_score` with `score`; languages differ in maximums, a bare score is uninterpretable |
| `duration` / `time_spent` | Seconds / milliseconds — state your unit once and never change it |

### 3b. `summary_data` — per-user lifetime aggregates

The container maintains **one document per user per game** and merges your payload
into it, field by field, per `options`:

| Op | Behavior | Valid for |
|---|---|---|
| `add` | `existing (default 0) + incoming` | finite numbers only |
| `replace` | overwrite existing value | any JSON value |
| *(field not listed in `options`)* | defaults to `replace` | — |

Example — after each level, regardless of how stale the existing totals are:

```json
{
  "data":    { "levels_played": 1, "total_time_played": 95, "last_level_number": 7 },
  "options": { "levels_played": "add", "total_time_played": "add", "last_level_number": "replace" }
}
```

Invalid per-field operations (e.g. `add` on a string) are skipped and logged;
your other fields still apply. Unknown ops cause the field to be skipped, never a crash.

## 4. Reference implementation

A minimal, dependency-free bridge module. Adapt freely; the envelope and message
shape are the contract, the code is not.

```ts
const SUB_APP_ID = 'yourgame'; // ← agree this with the CL data team

const crUserId =
  new URLSearchParams(window.location.search).get('cr_user_id') ?? '';

function uuidv4(): string {
  if ('randomUUID' in crypto) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, x => x.toString(16).padStart(2, '0'));
  return `${h.slice(0,4).join('')}-${h[4]}${h[5]}-${h[6]}${h[7]}-${h[8]}${h[9]}-${h.slice(10).join('')}`;
}

function emit(
  collection: 'user_sessions_data' | 'summary_data',
  data: Record<string, unknown>,
  options?: Record<string, 'add' | 'replace'>
): void {
  try {
    if (typeof window.ReactNativeWebView?.postMessage !== 'function') return;
    window.ReactNativeWebView.postMessage(JSON.stringify({
      type: 'cr_event',
      payload: {
        payload_id: uuidv4(),
        cr_user_id: crUserId,
        sub_app_id: SUB_APP_ID,
        payload_version: 1,
        collection,
        timestamp: new Date().toISOString(),
        data,
        ...(options ? { options } : {}),
      },
    }));
  } catch { /* never let reporting break gameplay */ }
}

// usage:
emit('user_sessions_data', {
  type: 'level_completed', lang: 'english',
  success_or_failure: 'success', score: 5, max_score: 8, duration: 95,
});
emit('summary_data',
  { levels_played: 1, total_time_played: 95 },
  { levels_played: 'add', total_time_played: 'add' });
```

## 5. What the game MUST do

| # | Requirement | Why |
|---|---|---|
| 1 | Generate a fresh UUID v4 `payload_id` per payload | Container dedup; reuse = silent data loss |
| 2 | Read `cr_user_id` from the launch URL query string | Container appends it to every game URL; it is the only valid user identity |
| 3 | Use only whitelisted `collection` values | Anything else is rejected |
| 4 | Make every bridge call fire-and-forget and exception-safe | Reporting must never affect gameplay, scene transitions, or load time (see compatibility spec §2f) |
| 5 | Silently no-op when `window.ReactNativeWebView` is absent | Same build runs on CDN/browser |
| 6 | Include the bridge module in the **standalone** build (do NOT stub it like analytics SDKs) | It is the only reporting path that works offline; it makes no network calls so it is safe under the no-network rule |
| 7 | Send `max_score` alongside every `score` | Scores are uninterpretable without their maximum |
| 8 | Keep `sub_app_id` and `data.type` values stable across releases | They are BigQuery filter keys; renames orphan historical data |
| 9 | Report from the **current child's** saved state when the launch URL carries `cr_child_id` (compatibility spec §2i). Do not add the child id to the envelope | Several children share a device; the container stamps `child_id` on every payload from the child it launched |

## 6. What the game MUST NOT do

| # | Rule | Why |
|---|---|---|
| 1 | MUST NOT perform network I/O for data reporting (no Firestore SDK, no fetch to analytics endpoints) from inside the game when running in the container | The container owns the network; offline devices would lose data; the netguard blocks/mocks these calls anyway |
| 2 | MUST NOT send `options` with `user_sessions_data` | Ignored; signals contract misunderstanding |
| 3 | MUST NOT exceed 64 KB per message | Rejected whole |
| 4 | MUST NOT include non-JSON-serializable values in `data` | Rejected whole |
| 5 | MUST NOT batch/queue/retry emissions in the game | Double-submission risk; container + Firestore already handle it |
| 6 | MUST NOT emit unbounded high-frequency events (per-frame, per-tap) | Firestore write volume and BigQuery cost; per-puzzle granularity is the agreed floor, and even that should ship behind a flag until the data team asks for it |
| 7 | MUST NOT derive or persist its own user/device identifiers for reporting | `cr_user_id` is the single device identity; the child is identified by the container (`cr_child_id`, compatibility spec §2i) |

## 7. What the container does with your payload (informative)

1. Validates the envelope (required fields, whitelisted collection, whitelisted ops, size).
2. Backfills `cr_user_id` if empty.
3. Deduplicates on `payload_id`.
4. `user_sessions_data` → queues doc `user_sessions_data/<payload_id>` in a
   capped on-device outbox and delivers it on connectivity:
   `{ cr_user_id, child_id, app_id: <sub_app_id>, collection, schema_version,
   data, timestamp, metadata, attribution, synced_at }`
   (note: stored as **`app_id`** for continuity with existing BigQuery
   queries; `metadata`/`attribution` — app version, country, language,
   campaign — are stamped by the container).
5. `summary_data` → applies your `options` ops to a device-held aggregate per
   (child, `sub_app_id`, language — from `data.lang` when present, else the
   active content language) and flushes it as a full-replace doc
   `summary_data/<cr_user_id>__<child_id>__<sub_app_id>__<lang>`.
6. Firestore syncs to the **`crparent-cms`** project when online; the "Stream
   Firestore to BigQuery" extension exports each collection to
   `firestore_export.*_raw_latest`, and nightly scheduled queries build the
   typed `analytics.*` tables.
7. Invalid payloads/fields are skipped and logged to the container App Log
   (Settings → Developer) — enable **Data Sync Debug** to see every payload verbatim.

Partial failure model: invalid fields are skipped, valid fields still apply, nothing crashes.

## 8. Forward compatibility

- **New `data` fields:** add them whenever you like — no container release needed.
  Old containers store and forward unknown fields untouched; BigQuery raw export
  includes them; typed views are updated afterward by the data team.
- **Removing/renaming fields:** coordinate with the data team (typed views and
  dashboards reference them). Historical rows keep the old keys.
- **Breaking envelope changes:** require a `payload_version` bump and a container
  release — avoid; the envelope is deliberately small and stable.

## 9. Verification checklist

### 9a. In-browser (no container)
- [ ] Game runs in a desktop browser with zero console errors from the bridge and zero attempted `postMessage` calls.

### 9b. In-container (Curious Reader dev build, Data Sync Debug ON)
- [ ] Trigger each instrumented event; each appears in the container App Log as an accepted `cr_event` with your `sub_app_id`.
- [ ] Replay protection: emitting the same `payload_id` twice produces one stored record / one summary application.
- [ ] Airplane mode: trigger N events offline → go online → all N appear in the Firestore console (project `crparent-cms`), summary totals correct, no duplicates.

### 9c. BigQuery
- [ ] Rows visible in `crparent-cms.firestore_export.user_sessions_data_raw_latest`:

```sql
SELECT
  JSON_VALUE(data, '$.cr_user_id')              AS cr_user_id,
  JSON_VALUE(data, '$.timestamp')               AS ts,
  JSON_VALUE(data, '$.data.type')               AS event_type,
  CAST(JSON_VALUE(data, '$.data.score') AS INT64)     AS score,
  CAST(JSON_VALUE(data, '$.data.max_score') AS INT64) AS max_score
FROM `crparent-cms.firestore_export.user_sessions_data_raw_latest`
WHERE JSON_VALUE(data, '$.app_id') = 'yourgame'
ORDER BY ts DESC
LIMIT 50;
```

- [ ] Ask the data team to extend/create the typed view for any new fields.

## 10. Summary for AI/agent instruction

> Add a host-bridge module to the game: read `cr_user_id` from the URL query string;
> expose `emit(collection, data, options?)` that posts
> `JSON.stringify({ type: 'cr_event', payload: { payload_id: <fresh uuidv4>, cr_user_id, sub_app_id: '<id>', payload_version: 1, collection, timestamp: <ISO-8601>, data, options? } })`
> via `window.ReactNativeWebView.postMessage`, silently no-oping when the bridge is
> absent and never throwing. Wire it to gameplay milestones: granular records to
> `user_sessions_data` (always include `type`, `lang`, and `max_score` with any
> `score`), lifetime aggregates to `summary_data` with `add`/`replace` options.
> Include the module in the standalone build (it must NOT be stubbed). No network
> calls, no batching, no custom user ids, fresh `payload_id` per event.
