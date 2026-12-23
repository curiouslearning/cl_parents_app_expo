// Child profiles (DEVSPEC §7A, PRD R-22): one to four children share a device.
//
// - Each child has a random id (UUID v4, same as the pre-R-22 `child_id`), an
//   avatar no sibling uses, and their own usage stats. The device id
//   (`cr_user_id`) is separate and unchanged.
// - Removing a child stamps `removedAt` and keeps the profile and its stats on
//   the device, frozen, so Settings can still show that the child existed.
// - The pre-R-22 implicit child becomes profile #1 and inherits the device's
//   child-play history (§7A.2); its id — and so every Firestore doc id — is
//   unchanged.
//
// The pure functions at the top hold all the rules and are unit-tested
// directly; the store below adds AsyncStorage persistence and subscriptions.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { getOrCreateChildId, setActiveChildId } from './crEvents/deviceState';

export const MAX_CHILDREN = 4;

export const CHILDREN_KEY = '@cr_children_v1';
export const CHILD_STATS_KEY = '@cr_child_stats_v1';

// Legacy single-child keys, read once by the migration.
const LEGACY_AVATAR_KEY = '@cr_child_avatar_v1';
const LEGACY_PLAY_SECONDS_KEY = '@cr_child_play_seconds_v1';
const LEGACY_SESSIONS_KEY = '@cr_child_sessions_v1';
const LEGACY_USAGE_BY_DAY_KEY = '@cr_child_usage_by_day_v1';
// The single per-device app-usage map of app versions up to 1.2.0 (written by
// AppContext as APP_USAGE_KEY). Not a `_v1` key like its neighbours: reading
// the wrong name here silently dropped per-app totals on upgrade.
export const LEGACY_APP_USAGE_KEY = '@curious_reader_app_usage';
const DATE_OF_INSTALL_KEY = '@cr_date_of_install_v1';
const FTM_PREFIX = '@ftm_progress_';

export interface ChildProfile {
  id: string;
  avatarId: string | null;
  createdAt: string; // ISO-8601
  /**
   * Name the parent gave this child (PRD R-25, DEVSPEC §7A.4). Absent until
   * set; the app then shows "Child N". It stays on this phone: it is never
   * part of any uploaded record, and leaves only inside the coach QR code
   * when the parent shares names.
   */
  name?: string | null;
  removedAt?: string | null; // ISO-8601 once removed
  /** The child record carrying `removed_at` has been handed to the summary flush. */
  removedFlushed?: boolean;
}

export interface DayBucket {
  seconds: number;
  sessions: number;
}

export interface ChildAppUsage {
  appId: number;
  title: string;
  totalSeconds: number;
  sessions: number;
  lastUsed: number;
}

export interface ChildStats {
  playSeconds: number;
  sessions: number;
  usageByDay: Record<string, DayBucket>;
  appUsage: Record<number, ChildAppUsage>;
  /** High-water date of the `child_daily_usage` events emitted (§15.5a). */
  dailyEmitted?: string | null;
  /** Longest habit run ever seen for this child (never decreases, §7B). */
  longestHabitDays?: number;
}

export interface ChildState {
  children: ChildProfile[]; // creation order, removed ones included
  activeChildId: string;
  stats: Record<string, ChildStats>;
}

export type ChildMood = 'excited' | 'impatient' | 'sleepy';

export type AddChildResult =
  | { ok: true; state: ChildState; child: ChildProfile }
  | { ok: false; reason: 'cap' | 'avatar-taken' };

export type RemoveChildResult =
  | { ok: true; state: ChildState }
  | { ok: false; reason: 'last-child' | 'not-found' };

// ---- pure rules ---------------------------------------------------------------

export function emptyStats(): ChildStats {
  return { playSeconds: 0, sessions: 0, usageByDay: {}, appUsage: {} };
}

export function liveChildren(state: ChildState): ChildProfile[] {
  return state.children.filter((c) => !c.removedAt);
}

export function removedChildren(state: ChildState): ChildProfile[] {
  return state.children.filter((c) => !!c.removedAt);
}

/** The oldest profile ever created (removed or not): owner of legacy game data. */
export function firstChildId(state: ChildState): string | null {
  return state.children.length > 0 ? state.children[0].id : null;
}

export function statsFor(state: ChildState, childId: string): ChildStats {
  return state.stats[childId] ?? emptyStats();
}

/** Avatar ids no live child holds, in the catalogue's order. */
export function availableAvatarIds(state: ChildState, allAvatarIds: string[]): string[] {
  const taken = new Set(liveChildren(state).map((c) => c.avatarId));
  return allAvatarIds.filter((id) => !taken.has(id));
}

export function addChildTo(
  state: ChildState,
  avatarId: string,
  id: string,
  now: Date = new Date(),
): AddChildResult {
  const live = liveChildren(state);
  if (live.length >= MAX_CHILDREN) return { ok: false, reason: 'cap' };
  if (live.some((c) => c.avatarId === avatarId)) return { ok: false, reason: 'avatar-taken' };
  const child: ChildProfile = { id, avatarId, createdAt: now.toISOString() };
  return {
    ok: true,
    child,
    state: {
      ...state,
      children: [...state.children, child],
      stats: { ...state.stats, [id]: emptyStats() },
    },
  };
}

export function removeChildFrom(
  state: ChildState,
  childId: string,
  now: Date = new Date(),
): RemoveChildResult {
  const live = liveChildren(state);
  if (!live.some((c) => c.id === childId)) return { ok: false, reason: 'not-found' };
  if (live.length <= 1) return { ok: false, reason: 'last-child' };
  const children = state.children.map((c) =>
    c.id === childId ? { ...c, removedAt: now.toISOString(), removedFlushed: false } : c,
  );
  const remaining = children.filter((c) => !c.removedAt);
  return {
    ok: true,
    state: {
      ...state,
      children,
      activeChildId: state.activeChildId === childId ? remaining[0].id : state.activeChildId,
    },
  };
}

export const MAX_CHILD_NAME_LENGTH = 20;

/**
 * Tidy what the parent typed: collapse runs of white space, trim, and cut to
 * MAX_CHILD_NAME_LENGTH characters (code points, so a non-Latin name or an
 * emoji is never cut in half). Returns null for an empty name, which means
 * "show the default".
 */
export function cleanChildName(raw: string | null | undefined): string | null {
  const tidy = (raw ?? '').replace(/\s+/g, ' ').trim();
  if (!tidy) return null;
  return Array.from(tidy).slice(0, MAX_CHILD_NAME_LENGTH).join('').trim() || null;
}

/** The name the parent set, or null when the child still has the default. */
export function childName(child: ChildProfile | null | undefined): string | null {
  return cleanChildName(child?.name);
}

/**
 * 1-based position of a live child, used for the default "Child N". Counted
 * among live children in creation order, so removing a child renumbers the
 * ones after it. 0 when the child is not live.
 */
export function childNumber(state: ChildState, childId: string): number {
  return liveChildren(state).findIndex((c) => c.id === childId) + 1;
}

export function renameChildIn(state: ChildState, childId: string, raw: string | null): ChildState {
  const name = cleanChildName(raw);
  if (!state.children.some((c) => c.id === childId)) return state;
  return {
    ...state,
    children: state.children.map((c) => {
      if (c.id !== childId) return c;
      const { name: _old, ...rest } = c;
      return name ? { ...rest, name } : rest;
    }),
  };
}

function dateKey(d: Date): string {
  const m = `${d.getMonth() + 1}`.padStart(2, '0');
  const day = `${d.getDate()}`.padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

/**
 * Avatar mood from that child's own play (same rules as the single-child app):
 * played today → excited; in the previous 2 days → impatient; else sleepy.
 */
export function moodFor(stats: ChildStats | undefined, now: Date = new Date()): ChildMood {
  const map = stats?.usageByDay ?? {};
  if ((map[dateKey(now)]?.seconds ?? 0) > 0) return 'excited';
  for (let i = 1; i < 3; i += 1) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    if ((map[dateKey(d)]?.seconds ?? 0) > 0) return 'impatient';
  }
  return 'sleepy';
}

/**
 * This week's play for one child, Monday-based like the device-wide chart:
 * seconds per day (index 0 = Monday … 6 = Sunday), their total, today's index.
 */
export function weekSecondsFor(
  stats: ChildStats | undefined,
  now: Date = new Date(),
): { total: number; perDay: number[]; todayIndex: number } {
  const map = stats?.usageByDay ?? {};
  const todayIndex = (now.getDay() + 6) % 7;
  const perDay: number[] = [];
  for (let i = 0; i < 7; i += 1) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - todayIndex + i);
    perDay.push(map[dateKey(d)]?.seconds ?? 0);
  }
  return { total: perDay.reduce((a, b) => a + b, 0), perDay, todayIndex };
}

function withStats(
  state: ChildState,
  childId: string,
  fn: (s: ChildStats) => ChildStats,
): ChildState {
  return { ...state, stats: { ...state.stats, [childId]: fn(statsFor(state, childId)) } };
}

export function addPlaySecondsTo(
  state: ChildState,
  childId: string,
  seconds: number,
  day: string,
): ChildState {
  if (seconds <= 0) return state;
  return withStats(state, childId, (s) => {
    const bucket = s.usageByDay[day] ?? { seconds: 0, sessions: 0 };
    return {
      ...s,
      playSeconds: s.playSeconds + seconds,
      usageByDay: { ...s.usageByDay, [day]: { ...bucket, seconds: bucket.seconds + seconds } },
    };
  });
}

export function addSessionTo(state: ChildState, childId: string, day: string): ChildState {
  return withStats(state, childId, (s) => {
    const bucket = s.usageByDay[day] ?? { seconds: 0, sessions: 0 };
    return {
      ...s,
      sessions: s.sessions + 1,
      usageByDay: { ...s.usageByDay, [day]: { ...bucket, sessions: bucket.sessions + 1 } },
    };
  });
}

export function addAppUsageTo(
  state: ChildState,
  childId: string,
  appId: number,
  title: string,
  seconds: number,
  sessions: number,
  now: number = Date.now(),
): ChildState {
  return withStats(state, childId, (s) => {
    const existing = s.appUsage[appId] ?? { appId, title, totalSeconds: 0, sessions: 0, lastUsed: 0 };
    return {
      ...s,
      appUsage: {
        ...s.appUsage,
        [appId]: {
          ...existing,
          title,
          totalSeconds: existing.totalSeconds + Math.max(0, seconds),
          sessions: (existing.sessions ?? 0) + Math.max(0, sessions),
          lastUsed: now,
        },
      },
    };
  });
}

// ---- store ----------------------------------------------------------------------

let _state: ChildState | null = null;
let _loading: Promise<ChildState> | null = null;
const _listeners = new Set<(s: ChildState) => void>();

function uuid(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function parseJson<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function persistChildren(state: ChildState): void {
  AsyncStorage.setItem(
    CHILDREN_KEY,
    JSON.stringify({ version: 1, children: state.children }),
  ).catch(() => {});
}

function persistStats(state: ChildState): void {
  AsyncStorage.setItem(CHILD_STATS_KEY, JSON.stringify(state.stats)).catch(() => {});
}

function commit(next: ChildState, what: 'children' | 'stats' | 'both'): ChildState {
  _state = next;
  if (what !== 'stats') persistChildren(next);
  if (what !== 'children') persistStats(next);
  for (const l of _listeners) {
    try {
      l(next);
    } catch {}
  }
  return next;
}

/** One-time creation of profile #1 from the pre-R-22 single-child keys. */
async function migrate(): Promise<ChildState> {
  const id = await getOrCreateChildId();
  const [avatar, playRaw, sessRaw, dayRaw, appRaw, installRaw] = await Promise.all([
    AsyncStorage.getItem(LEGACY_AVATAR_KEY),
    AsyncStorage.getItem(LEGACY_PLAY_SECONDS_KEY),
    AsyncStorage.getItem(LEGACY_SESSIONS_KEY),
    AsyncStorage.getItem(LEGACY_USAGE_BY_DAY_KEY),
    AsyncStorage.getItem(LEGACY_APP_USAGE_KEY),
    AsyncStorage.getItem(DATE_OF_INSTALL_KEY),
  ]);
  const num = (raw: string | null): number => {
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  const stats: ChildStats = {
    playSeconds: num(playRaw),
    sessions: num(sessRaw),
    usageByDay: parseJson<Record<string, DayBucket>>(dayRaw, {}),
    appUsage: parseJson<Record<number, ChildAppUsage>>(appRaw, {}),
  };
  // FTM progress: legacy `@ftm_progress_<lang>` → `@ftm_progress_<id>_<lang>`.
  // Copied, not moved, so nothing is lost if this write is interrupted.
  try {
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(FTM_PREFIX));
    if (keys.length > 0) {
      const pairs = await AsyncStorage.multiGet(keys);
      const writes: [string, string][] = [];
      for (const [key, value] of pairs) {
        if (value) writes.push([`${FTM_PREFIX}${id}_${key.slice(FTM_PREFIX.length)}`, value]);
      }
      if (writes.length > 0) await AsyncStorage.multiSet(writes);
    }
  } catch {}
  const createdAt =
    installRaw && !Number.isNaN(Date.parse(installRaw)) ? installRaw : new Date().toISOString();
  const state: ChildState = {
    children: [{ id, avatarId: avatar ?? null, createdAt }],
    activeChildId: id,
    stats: { [id]: stats },
  };
  // Stats first: if the children write never lands, the migration simply
  // re-runs and rewrites the same values.
  await AsyncStorage.setItem(CHILD_STATS_KEY, JSON.stringify(state.stats));
  await AsyncStorage.setItem(CHILDREN_KEY, JSON.stringify({ version: 1, children: state.children }));
  return state;
}

async function load(): Promise<ChildState> {
  try {
    const raw = await AsyncStorage.getItem(CHILDREN_KEY);
    const parsed = parseJson<{ children?: ChildProfile[] } | null>(raw, null);
    const children = Array.isArray(parsed?.children) ? parsed!.children! : [];
    if (children.length === 0 || !children.some((c) => !c.removedAt)) {
      return await migrate();
    }
    const stats = parseJson<Record<string, ChildStats>>(
      await AsyncStorage.getItem(CHILD_STATS_KEY),
      {},
    );
    const live = children.filter((c) => !c.removedAt);
    const stored = await getOrCreateChildId();
    const activeChildId = live.some((c) => c.id === stored) ? stored : live[0].id;
    if (activeChildId !== stored) await setActiveChildId(activeChildId);
    return { children, activeChildId, stats };
  } catch {
    // Storage unavailable: a single child kept for this session only keeps the
    // app usable. Its id is the saved child id; if that cannot be read or
    // saved either, this throws and loadChildState() is tried again later,
    // rather than inventing an id that the next launch would replace.
    const id = await getOrCreateChildId();
    return {
      children: [{ id, avatarId: null, createdAt: new Date().toISOString() }],
      activeChildId: id,
      stats: {},
    };
  }
}

/** Load (migrating on first run). Safe to call repeatedly; resolves once. */
export function loadChildState(): Promise<ChildState> {
  if (_state) return Promise.resolve(_state);
  if (!_loading) {
    _loading = load().then(
      (s) => {
        _state = s;
        for (const l of _listeners) {
          try {
            l(s);
          } catch {}
        }
        return s;
      },
      (e) => {
        // Only when the child id cannot be read or saved (DEVSPEC §7A.2):
        // not cached, so the next call tries storage again.
        _loading = null;
        throw e;
      },
    );
  }
  return _loading;
}

/** The loaded state, or null before `loadChildState()` resolves. */
export function getChildState(): ChildState | null {
  return _state;
}

export function subscribeChildState(listener: (s: ChildState) => void): () => void {
  _listeners.add(listener);
  return () => {
    _listeners.delete(listener);
  };
}

export async function addChild(avatarId: string): Promise<AddChildResult> {
  const state = await loadChildState();
  const result = addChildTo(state, avatarId, uuid());
  if (result.ok) commit(result.state, 'both');
  return result;
}

export async function removeChild(childId: string): Promise<RemoveChildResult> {
  const state = await loadChildState();
  const result = removeChildFrom(state, childId);
  if (!result.ok) return result;
  if (result.state.activeChildId !== state.activeChildId) {
    await setActiveChildId(result.state.activeChildId);
  }
  commit(result.state, 'children');
  return result;
}

export async function setActiveChild(childId: string): Promise<boolean> {
  const state = await loadChildState();
  if (!liveChildren(state).some((c) => c.id === childId)) return false;
  if (state.activeChildId === childId) return true;
  await setActiveChildId(childId);
  commit({ ...state, activeChildId: childId }, 'children');
  return true;
}

export async function setChildAvatar(childId: string, avatarId: string): Promise<void> {
  const state = await loadChildState();
  commit(
    {
      ...state,
      children: state.children.map((c) => (c.id === childId ? { ...c, avatarId } : c)),
    },
    'children',
  );
}

export async function setChildName(childId: string, name: string | null): Promise<void> {
  const state = await loadChildState();
  commit(renameChildIn(state, childId, name), 'children');
}

export function markRemovedFlushed(childId: string): void {
  if (!_state) return;
  commit(
    {
      ..._state,
      children: _state.children.map((c) =>
        c.id === childId ? { ...c, removedFlushed: true } : c,
      ),
    },
    'children',
  );
}

// Stat recorders are synchronous no-ops before load: AppContext only calls
// them after hydration, which awaits loadChildState().
export function recordChildPlaySeconds(seconds: number, day: string): void {
  if (!_state) return;
  commit(addPlaySecondsTo(_state, _state.activeChildId, seconds, day), 'stats');
}

export function recordChildSession(day: string): void {
  if (!_state) return;
  commit(addSessionTo(_state, _state.activeChildId, day), 'stats');
}

/** `childId` is the child who opened the app; null means the active child. */
export function recordChildAppUsage(
  childId: string | null,
  appId: number,
  title: string,
  seconds: number,
  sessions: number,
): void {
  if (!_state) return;
  commit(addAppUsageTo(_state, childId ?? _state.activeChildId, appId, title, seconds, sessions), 'stats');
}

export function setChildLongestHabit(childId: string, days: number): void {
  if (!_state) return;
  if ((statsFor(_state, childId).longestHabitDays ?? 0) >= days) return;
  commit(
    withStats(_state, childId, (s) => ({ ...s, longestHabitDays: days })),
    'stats',
  );
}

/** Stats bucket for the parent's own use of parent-targeted apps. */
export const PARENT_STATS_ID = 'parent';

export function recordParentAppUsage(
  appId: number,
  title: string,
  seconds: number,
  sessions: number,
): void {
  if (!_state) return;
  commit(addAppUsageTo(_state, PARENT_STATS_ID, appId, title, seconds, sessions), 'stats');
}

export function setChildDailyEmitted(childId: string, date: string): void {
  if (!_state) return;
  commit(
    withStats(_state, childId, (s) => ({ ...s, dailyEmitted: date })),
    'stats',
  );
}

/** Test-only: drop the in-memory store so the next load re-reads storage. */
export function __resetChildProfilesForTests(): void {
  _state = null;
  _loading = null;
  _listeners.clear();
}
