// Capped on-device outbox for user_sessions_data events.
//
// Session events are transient by design: they stay on the device only until
// the server acknowledges the write, then they are deleted locally. Firestore's
// own mutation queue cannot be pruned, so events are NOT handed straight to the
// SDK — they queue here (AsyncStorage, cap OUTBOX_CAP, prune-oldest) and a
// drain pass writes them through writeSessionDocAcked(), whose promise resolves
// only on server ack. Only an acked event leaves the outbox.
//
// Prune accounting: every pruned event increments persisted counters (total,
// per sub_app_id, first/last timestamps) that emit.ts folds into the install
// summary document — so data loss on long-offline high-usage devices is
// visible in BigQuery and attributable to user segments.
//
// Offline behaviour: a drain first probes with a single write under a timeout.
// No ack in time → the device is treated as offline and the drain stops, so at
// most ONE duplicate mutation per drain trigger ever accumulates in Firestore's
// queue (idempotent overwrite — doc id = payload_id). Acks for the probe may
// still arrive later; the entry is then removed like any other.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { appLog } from '../appLog';
import { isReportingAvailable, writeSessionDocAcked } from './firestore';

const OUTBOX_KEY = '@cr_session_outbox_v1';
const DROPPED_KEY = '@cr_dropped_events_v1';
export const OUTBOX_CAP = 5000;
const DRAIN_BATCH = 25;
const PROBE_TIMEOUT_MS = 20_000;
const BATCH_TIMEOUT_MS = 45_000;
// by_sub_app keeps a bounded key set so the counter map stays fixed-size.
const MAX_DROP_KEYS = 20;

export interface OutboxEntry {
  payload_id: string;
  sub_app_id: string;
  doc: Record<string, unknown>;
}

export interface DroppedEvents {
  total: number;
  by_sub_app: Record<string, number>;
  first_dropped_at: string | null;
  last_dropped_at: string | null;
}

const EMPTY_DROPPED: DroppedEvents = {
  total: 0,
  by_sub_app: {},
  first_dropped_at: null,
  last_dropped_at: null,
};

// ---- persisted state (serialised through one op queue) ----------------------
// All outbox mutations run through a single promise chain so concurrent
// appends/drains can never interleave reads and writes of the stored array.
let _queue: Promise<unknown> = Promise.resolve();
function serialise<T>(op: () => Promise<T>): Promise<T> {
  const next = _queue.then(op, op);
  _queue = next.catch(() => {});
  return next;
}

async function loadOutbox(): Promise<OutboxEntry[]> {
  try {
    const raw = await AsyncStorage.getItem(OUTBOX_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
}

async function saveOutbox(entries: OutboxEntry[]): Promise<void> {
  await AsyncStorage.setItem(OUTBOX_KEY, JSON.stringify(entries));
}

export async function getDroppedEvents(): Promise<DroppedEvents> {
  try {
    const raw = await AsyncStorage.getItem(DROPPED_KEY);
    if (raw) return { ...EMPTY_DROPPED, ...JSON.parse(raw) };
  } catch {}
  return { ...EMPTY_DROPPED };
}

// Pure helper, exported for tests: fold `pruned` entries into the counters.
export function applyPrunes(
  dropped: DroppedEvents,
  pruned: OutboxEntry[],
  nowIso: string,
): DroppedEvents {
  if (pruned.length === 0) return dropped;
  const by = { ...dropped.by_sub_app };
  for (const p of pruned) {
    const key =
      p.sub_app_id in by || Object.keys(by).length < MAX_DROP_KEYS
        ? p.sub_app_id
        : 'other';
    by[key] = (by[key] ?? 0) + 1;
  }
  return {
    total: dropped.total + pruned.length,
    by_sub_app: by,
    first_dropped_at: dropped.first_dropped_at ?? nowIso,
    last_dropped_at: nowIso,
  };
}

// Pure helper, exported for tests: append respecting the cap; returns the next
// queue and whatever was pruned (oldest first).
export function pushWithCap(
  entries: OutboxEntry[],
  entry: OutboxEntry,
  cap = OUTBOX_CAP,
): { next: OutboxEntry[]; pruned: OutboxEntry[] } {
  const next = [...entries, entry];
  if (next.length <= cap) return { next, pruned: [] };
  const excess = next.length - cap;
  return { next: next.slice(excess), pruned: next.slice(0, excess) };
}

// In-memory depth mirror for the Settings → Developer panel (cheap sync read).
let _depth: number | null = null;
export function getOutboxDepth(): number {
  return _depth ?? 0;
}

/**
 * Queue one session event. Prunes the oldest events beyond OUTBOX_CAP and
 * records them in the dropped counters. Resolves once the entry is durably
 * stored; the actual Firestore delivery happens in drainOutbox().
 */
export async function appendToOutbox(entry: OutboxEntry): Promise<void> {
  await serialise(async () => {
    const entries = await loadOutbox();
    const { next, pruned } = pushWithCap(entries, entry);
    await saveOutbox(next);
    _depth = next.length;
    if (pruned.length > 0) {
      const dropped = applyPrunes(await getDroppedEvents(), pruned, new Date().toISOString());
      await AsyncStorage.setItem(DROPPED_KEY, JSON.stringify(dropped));
      appLog('CR_EVENT', `OUTBOX pruned ${pruned.length} (total dropped ${dropped.total})`);
    }
  });
  scheduleDrain();
}

// ---- drain -------------------------------------------------------------------

let _draining = false;
let _drainTimer: ReturnType<typeof setTimeout> | null = null;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<T>((_, reject) => {
    timer = setTimeout(() => reject(new Error('ack timeout')), ms);
  });
  const clear = () => {
    if (timer) clearTimeout(timer);
  };
  return Promise.race<T>([p, timeout]).finally(clear);
}

/** Debounced drain trigger (called after appends; cheap to call often). */
export function scheduleDrain(delayMs = 4000): void {
  if (_drainTimer) return;
  _drainTimer = setTimeout(() => {
    _drainTimer = null;
    void drainOutbox();
  }, delayMs);
  // Node-only (no-op on RN): never keep the process alive for a pending drain.
  (_drainTimer as unknown as { unref?: () => void }).unref?.();
}

/**
 * Deliver queued session events. Probe-first: one write under a timeout; if it
 * acks, drain the rest in batches, removing each acked entry from the outbox.
 * On timeout or error the drain stops and everything left stays queued for the
 * next trigger (app start, foreground, next append, summary flush).
 */
export async function drainOutbox(): Promise<void> {
  if (_draining) return;
  if (!isReportingAvailable()) return;
  _draining = true;
  try {
    // Snapshot under the serialiser; write outside it so appends stay fast.
    let entries = await serialise(loadOutbox);
    _depth = entries.length;
    if (entries.length === 0) return;

    // Probe: the oldest entry, alone, under a tight timeout.
    const probe = entries[0];
    try {
      await withTimeout(writeSessionDocAcked(probe.payload_id, probe.doc), PROBE_TIMEOUT_MS);
    } catch (e) {
      appLog('CR_EVENT', `OUTBOX probe no-ack (${entries.length} queued): ${String(e).slice(0, 120)}`);
      return;
    }
    await removeFromOutbox([probe.payload_id]);

    // Batches for the rest.
    for (;;) {
      entries = await serialise(loadOutbox);
      _depth = entries.length;
      if (entries.length === 0) break;
      const batch = entries.slice(0, DRAIN_BATCH);
      const results = await Promise.allSettled(
        batch.map((en) => withTimeout(writeSessionDocAcked(en.payload_id, en.doc), BATCH_TIMEOUT_MS)),
      );
      const acked = batch
        .filter((_, i) => results[i].status === 'fulfilled')
        .map((en) => en.payload_id);
      if (acked.length > 0) await removeFromOutbox(acked);
      if (acked.length < batch.length) {
        appLog('CR_EVENT', `OUTBOX drain paused (${batch.length - acked.length} un-acked)`);
        break; // connectivity degraded mid-drain; resume on next trigger
      }
    }
  } catch (e) {
    appLog('CR_EVENT', `OUTBOX drain error: ${String(e).slice(0, 120)}`);
  } finally {
    _draining = false;
  }
}

async function removeFromOutbox(payloadIds: string[]): Promise<void> {
  const ids = new Set(payloadIds);
  await serialise(async () => {
    const entries = await loadOutbox();
    const next = entries.filter((en) => !ids.has(en.payload_id));
    await saveOutbox(next);
    _depth = next.length;
  });
}

/** Test/debug helper: current queue snapshot. */
export async function peekOutbox(): Promise<OutboxEntry[]> {
  return serialise(loadOutbox);
}
