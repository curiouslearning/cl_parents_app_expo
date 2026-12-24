// Coach QR code (PRD R-24, DEVSPEC §7C). The format contract for whoever
// reads the code is docs/coach-qr-format.md; keep the two in step.
//
// A Lit Coach visiting a family has no internet, and often neither does the
// family's phone. The visit code in My Lit Coach therefore carries, as
// plain text, the phone's id plus a small snapshot of how the app is being
// used and where each child stands, so the coach's phone can read it with a
// camera and report it later.
//
// The text uses only the QR "alphanumeric" character set (0-9 A-Z and
// $ % * + - . / : space), which packs 5.5 bits per character and keeps the
// code small enough to scan off a low-end phone screen:
//
//   CRP1/<device id>/<device section>/<child section>.../<check>
//
// Sections are separated by "/", fields inside a section by ":", items of a
// list inside a field by "+". An empty field means "not known".
//
// Everything here is pure (no storage, no clock unless passed in) and
// unit-tested; AppContext gathers the inputs.

export const COACH_QR_MARKER = 'CRP1';
export const COACH_QR_CHILD_ID_LENGTH = 8;
export const COACH_QR_ACTIVITY_DAYS = 28;

type DayMap = Record<string, { seconds: number; sessions?: number } | undefined>;

export interface CoachQrHabit {
  inHabit: boolean;
  daysInHabit: number;
  longestHabitDays: number;
}

export interface CoachQrChild {
  /** First 8 characters of the child's id, lower-case. */
  idPrefix: string;
  /** Avatar id, lower-case (e.g. "a03"), or null. */
  avatar: string | null;
  /** UTC date the profile was created, YYYY-MM-DD, or null. */
  createdOn: string | null;
  playSeconds: number;
  sessions: number;
  /** Last local date with any play, YYYY-MM-DD, or null. */
  lastActiveOn: string | null;
  /**
   * Played / did not play for each of the 28 local days ending on the
   * snapshot's local date: index 0 is that date, index 27 is 27 days before.
   */
  activity: boolean[];
  habit: CoachQrHabit;
  /**
   * Lifetime seconds in the books of the primary / secondary language, all of
   * that language's books together; null = no language in that slot.
   */
  bookSecondsPrimary: number | null;
  bookSecondsSecondary: number | null;
  /** The same for the third language; null = none, or a code written before it existed. */
  bookSecondsTertiary: number | null;
  /** Feed the Monster levels completed in the primary / secondary language; null = no language in that slot. */
  ftmLevelPrimary: number | null;
  ftmLevelSecondary: number | null;
  /** The same for the third language; null = none, or a code written before it existed. */
  ftmLevelTertiary: number | null;
  /**
   * The name the parent gave the child, or null: none was set, or the parent
   * chose not to share names. The only personal detail in the code.
   */
  name: string | null;
}

export interface CoachQrSnapshot {
  /** The phone's id (cr_user_id), lower-case. */
  deviceId: string;
  /** When the snapshot was made, UTC, to the minute (ISO-8601, seconds zero). */
  takenAt: string;
  /** The phone's local date at that moment, YYYY-MM-DD. Day fields count back from it. */
  localDate: string;
  appVersion: string;
  /** UTC date of install, YYYY-MM-DD, or null. */
  installedOn: string | null;
  /** Language codes, lower-case (e.g. "english"), or null. */
  primaryLang: string | null;
  secondaryLang: string | null;
  /** Third language; null = none, or a code written before it existed. */
  tertiaryLang: string | null;
  /** UTC date the server last confirmed receiving a record from this phone, or null if never. */
  lastUploadOn: string | null;
  /** Session events still waiting on the phone to be sent. */
  eventsWaiting: number;
  /** Session events discarded because the waiting list was full. */
  eventsDropped: number;
  parentSeconds: number;
  parentSessions: number;
  /** Habit over all children's play on this phone. */
  habit: CoachQrHabit;
  /** The family's Lit Coach (lower-case id), or null: none set. */
  coachId: string | null;
  children: CoachQrChild[];
}

// ---- small helpers -------------------------------------------------------------

function pad2(n: number): string {
  return `${n}`.padStart(2, '0');
}

export function localDateKey(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** "2026-11-19" -> "261119"; anything else -> "". */
function packDate(date: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date ?? '');
  if (!m) return '';
  const year = Number(m[1]);
  if (year < 2000 || year > 2099) return '';
  return m[1].slice(2) + m[2] + m[3];
}

/** "261119" -> "2026-11-19"; "" -> null. Throws on anything else. */
function unpackDate(text: string, what: string): string | null {
  if (text === '') return null;
  const m = /^(\d{2})(\d{2})(\d{2})$/.exec(text);
  if (!m) throw new Error(`coach QR: bad date in ${what}`);
  return `20${m[1]}-${m[2]}-${m[3]}`;
}

function packCount(n: number | null | undefined): string {
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return '0';
  return String(Math.floor(n));
}

function unpackCount(text: string, what: string): number {
  if (!/^\d+$/.test(text)) throw new Error(`coach QR: bad number in ${what}`);
  return Number(text);
}

function packFlag(b: boolean): string {
  return b ? '1' : '0';
}

/** Upper-case and drop anything outside A-Z 0-9 (plus `extra`). */
function packWord(text: string | null | undefined, extra = ''): string {
  const allowed = new RegExp(`[^A-Z0-9${extra.replace(/[.\-]/g, '\\$&')}]`, 'g');
  return (text ?? '').toUpperCase().replace(allowed, '');
}

/** ISO-8601 timestamp -> its UTC date, or null. */
export function utcDateOf(iso: string | number | null | undefined): string | null {
  if (iso === null || iso === undefined || iso === '') return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

/** CRC-16/CCITT-FALSE (poly 0x1021, start 0xFFFF) of ASCII text, as 4 hex digits. */
export function coachQrChecksum(text: string): string {
  let crc = 0xffff;
  for (let i = 0; i < text.length; i += 1) {
    crc ^= (text.charCodeAt(i) & 0xff) << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/** 28 played/not-played flags (index 0 = `localDate`) from a per-day map. */
export function activityFor(usageByDay: DayMap | null | undefined, today: Date): boolean[] {
  const map = usageByDay ?? {};
  const out: boolean[] = [];
  for (let i = 0; i < COACH_QR_ACTIVITY_DAYS; i += 1) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
    out.push((map[localDateKey(d)]?.seconds ?? 0) > 0);
  }
  return out;
}

/** Last local date on or before `today` with any play, or null. */
export function lastActiveFor(usageByDay: DayMap | null | undefined, today: Date): string | null {
  const todayKey = localDateKey(today);
  let last: string | null = null;
  for (const [key, bucket] of Object.entries(usageByDay ?? {})) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || key > todayKey) continue;
    if ((bucket?.seconds ?? 0) <= 0) continue;
    if (!last || key > last) last = key;
  }
  return last;
}

function packActivity(activity: boolean[]): string {
  // Bit 0 = the snapshot's local date, bit 27 = 27 days before.
  let bits = 0;
  for (let i = 0; i < COACH_QR_ACTIVITY_DAYS; i += 1) {
    if (activity[i]) bits += 2 ** i;
  }
  return bits.toString(16).toUpperCase().padStart(7, '0');
}

function unpackActivity(text: string): boolean[] {
  if (!/^[0-9A-F]{7}$/.test(text)) throw new Error('coach QR: bad activity field');
  const bits = parseInt(text, 16);
  const out: boolean[] = [];
  for (let i = 0; i < COACH_QR_ACTIVITY_DAYS; i += 1) {
    out.push(Math.floor(bits / 2 ** i) % 2 === 1);
  }
  return out;
}

/**
 * A name as the hex of its UTF-8 bytes, so upper and lower case and every
 * script survive the code's capitals-only character set.
 */
export function packName(name: string | null | undefined): string {
  if (!name) return '';
  let out = '';
  for (const byte of utf8Bytes(name)) out += byte.toString(16).toUpperCase().padStart(2, '0');
  return out;
}

export function unpackName(text: string): string | null {
  if (text === '') return null;
  if (!/^([0-9A-F]{2})+$/.test(text)) throw new Error('coach QR: bad name field');
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i += 2) bytes.push(parseInt(text.slice(i, i + 2), 16));
  return utf8Text(bytes);
}

// Small UTF-8 helpers: TextEncoder / TextDecoder are not on every runtime
// the app and its tests use.
function utf8Bytes(text: string): number[] {
  const out: number[] = [];
  for (const ch of Array.from(text)) {
    const cp = ch.codePointAt(0) as number;
    if (cp < 0x80) out.push(cp);
    else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else
      out.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f),
      );
  }
  return out;
}

function utf8Text(bytes: number[]): string {
  let out = '';
  for (let i = 0; i < bytes.length; ) {
    const b = bytes[i];
    const extra = b < 0x80 ? 0 : b < 0xe0 ? 1 : b < 0xf0 ? 2 : 3;
    if (b >= 0x80 && b < 0xc0) throw new Error('coach QR: bad name field');
    let cp = extra === 0 ? b : b & (0x3f >> extra);
    for (let k = 1; k <= extra; k += 1) {
      const next = bytes[i + k];
      if (next === undefined || (next & 0xc0) !== 0x80) throw new Error('coach QR: bad name field');
      cp = (cp << 6) | (next & 0x3f);
    }
    out += String.fromCodePoint(cp);
    i += extra + 1;
  }
  return out;
}

function packLevel(level: number | null): string {
  return level === null ? '' : packCount(level);
}

// ---- encode --------------------------------------------------------------------

function encodeChild(c: CoachQrChild): string {
  return [
    packWord(c.idPrefix).slice(0, COACH_QR_CHILD_ID_LENGTH),
    packWord(c.avatar),
    packDate(c.createdOn),
    packCount(c.playSeconds),
    packCount(c.sessions),
    packDate(c.lastActiveOn),
    packActivity(c.activity),
    packFlag(c.habit.inHabit),
    packCount(c.habit.daysInHabit),
    packCount(c.habit.longestHabitDays),
    `${packLevel(c.bookSecondsPrimary)}+${packLevel(c.bookSecondsSecondary)}`,
    `${packLevel(c.ftmLevelPrimary)}+${packLevel(c.ftmLevelSecondary)}`,
    packName(c.name),
    // The third language is added at the end, not as a third "+" item, so a
    // reader that knows only two languages still reads the code.
    packLevel(c.bookSecondsTertiary),
    packLevel(c.ftmLevelTertiary),
  ].join(':');
}

/** The text to put in the QR code. */
export function encodeCoachQr(s: CoachQrSnapshot): string {
  const taken = new Date(s.takenAt);
  const takenText = Number.isNaN(taken.getTime())
    ? ''
    : packDate(taken.toISOString()) + pad2(taken.getUTCHours()) + pad2(taken.getUTCMinutes());
  const device = [
    takenText,
    packDate(s.localDate),
    packWord(s.appVersion, '.-'),
    packDate(s.installedOn),
    `${packWord(s.primaryLang)}+${packWord(s.secondaryLang)}`,
    packDate(s.lastUploadOn),
    packCount(s.eventsWaiting),
    packCount(s.eventsDropped),
    packCount(s.parentSeconds),
    packCount(s.parentSessions),
    packFlag(s.habit.inHabit),
    packCount(s.habit.daysInHabit),
    packCount(s.habit.longestHabitDays),
    packWord(s.coachId, '-'),
    packWord(s.tertiaryLang),
  ].join(':');
  const body = [COACH_QR_MARKER, packWord(s.deviceId), device, ...s.children.map(encodeChild)].join(
    '/',
  );
  return `${body}/${coachQrChecksum(body)}`;
}

// ---- decode --------------------------------------------------------------------
// The app itself never reads a code; the decoder is the reference
// implementation for docs/coach-qr-format.md and keeps the tests honest.

function lower(text: string): string | null {
  return text === '' ? null : text.toLowerCase();
}

function decodeChild(section: string, n: number): CoachQrChild {
  const f = section.split(':');
  if (f.length < 12) throw new Error(`coach QR: child ${n} is too short`);
  const levels = f[11].split('+');
  if (levels.length < 2) throw new Error(`coach QR: child ${n} has a bad level field`);
  const level = (text: string) => (text === '' ? null : unpackCount(text, `child ${n} level`));
  // Field 10 was a single book-session count until 2026-12-07, before any
  // release; a code without the "+" is from such a build and is refused.
  const books = f[10].split('+');
  if (books.length < 2) throw new Error(`coach QR: child ${n} has a bad book seconds field`);
  const bookSeconds = (text: string) =>
    text === '' ? null : unpackCount(text, `child ${n} book seconds`);
  return {
    idPrefix: f[0].toLowerCase(),
    avatar: lower(f[1]),
    createdOn: unpackDate(f[2], `child ${n} created`),
    playSeconds: unpackCount(f[3], `child ${n} seconds`),
    sessions: unpackCount(f[4], `child ${n} sessions`),
    lastActiveOn: unpackDate(f[5], `child ${n} last active`),
    activity: unpackActivity(f[6]),
    habit: {
      inHabit: f[7] === '1',
      daysInHabit: unpackCount(f[8], `child ${n} habit days`),
      longestHabitDays: unpackCount(f[9], `child ${n} longest habit`),
    },
    bookSecondsPrimary: bookSeconds(books[0]),
    bookSecondsSecondary: bookSeconds(books[1]),
    bookSecondsTertiary: bookSeconds(f[13] ?? ''),
    ftmLevelPrimary: level(levels[0]),
    ftmLevelSecondary: level(levels[1]),
    ftmLevelTertiary: level(f[14] ?? ''),
    // Added after the first release of the format: absent in older codes.
    name: unpackName(f[12] ?? ''),
  };
}

/**
 * Read a code's text back into a snapshot. Throws when the text is not a
 * CRP1 code or its check value does not match. Fields added to the end of a
 * section by a later app version are ignored.
 */
export function decodeCoachQr(text: string): CoachQrSnapshot {
  const trimmed = text.trim().toUpperCase();
  const cut = trimmed.lastIndexOf('/');
  if (cut < 0) throw new Error('coach QR: not a coach code');
  const body = trimmed.slice(0, cut);
  const sections = body.split('/');
  if (sections[0] !== COACH_QR_MARKER || sections.length < 3) {
    throw new Error('coach QR: not a coach code');
  }
  if (coachQrChecksum(body) !== trimmed.slice(cut + 1)) {
    throw new Error('coach QR: check value does not match');
  }
  const d = sections[2].split(':');
  if (d.length < 13) throw new Error('coach QR: device section is too short');
  const taken = /^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(d[0]);
  if (!taken) throw new Error('coach QR: bad snapshot time');
  const langs = d[4].split('+');
  const localDate = unpackDate(d[1], 'local date');
  if (!localDate) throw new Error('coach QR: local date missing');
  return {
    deviceId: sections[1].toLowerCase(),
    takenAt: `20${taken[1]}-${taken[2]}-${taken[3]}T${taken[4]}:${taken[5]}:00.000Z`,
    localDate,
    appVersion: d[2].toLowerCase(),
    installedOn: unpackDate(d[3], 'install date'),
    primaryLang: lower(langs[0] ?? ''),
    secondaryLang: lower(langs[1] ?? ''),
    tertiaryLang: lower(d[14] ?? ''),
    lastUploadOn: unpackDate(d[5], 'last upload'),
    eventsWaiting: unpackCount(d[6], 'events waiting'),
    eventsDropped: unpackCount(d[7], 'events dropped'),
    parentSeconds: unpackCount(d[8], 'parent seconds'),
    parentSessions: unpackCount(d[9], 'parent sessions'),
    habit: {
      inHabit: d[10] === '1',
      daysInHabit: unpackCount(d[11], 'habit days'),
      longestHabitDays: unpackCount(d[12], 'longest habit'),
    },
    // Added after the first release of the format: absent in older codes.
    coachId: lower(d[13] ?? ''),
    children: sections.slice(3).map((s, i) => decodeChild(s, i + 1)),
  };
}

// ---- build ---------------------------------------------------------------------

export interface CoachQrChildInput {
  id: string;
  avatar: string | null;
  createdAt: string | null;
  playSeconds: number;
  sessions: number;
  usageByDay: DayMap;
  habit: CoachQrHabit | null;
  /** Lifetime seconds in the books of the primary / secondary / third language. */
  bookSecondsPrimary: number | null;
  bookSecondsSecondary: number | null;
  bookSecondsTertiary: number | null;
  ftmLevelPrimary: number | null;
  ftmLevelSecondary: number | null;
  ftmLevelTertiary: number | null;
  /** The parent-given name, or null. Dropped when `shareNames` is false. */
  name?: string | null;
}

export interface CoachQrInput {
  deviceId: string;
  now: Date;
  appVersion: string;
  dateOfInstall: string | null;
  primaryLang: string | null;
  secondaryLang: string | null;
  tertiaryLang: string | null;
  lastUploadAt: number | null;
  eventsWaiting: number;
  eventsDropped: number;
  parentSeconds: number;
  parentSessions: number;
  habit: CoachQrHabit;
  /** The family's Lit Coach id, or null. */
  coachId?: string | null;
  /** False when the parent chose not to share children's names. Default true. */
  shareNames?: boolean;
  /** Live children only, in creation order. */
  children: CoachQrChildInput[];
}

const NO_HABIT: CoachQrHabit = { inHabit: false, daysInHabit: 0, longestHabitDays: 0 };

export function buildCoachSnapshot(input: CoachQrInput): CoachQrSnapshot {
  const now = input.now;
  const taken = new Date(now.getTime());
  taken.setUTCSeconds(0, 0);
  return {
    deviceId: input.deviceId.toLowerCase(),
    takenAt: taken.toISOString(),
    localDate: localDateKey(now),
    appVersion: input.appVersion,
    installedOn: utcDateOf(input.dateOfInstall),
    primaryLang: input.primaryLang ? input.primaryLang.toLowerCase() : null,
    secondaryLang: input.secondaryLang ? input.secondaryLang.toLowerCase() : null,
    tertiaryLang: input.tertiaryLang ? input.tertiaryLang.toLowerCase() : null,
    lastUploadOn: utcDateOf(input.lastUploadAt),
    eventsWaiting: input.eventsWaiting,
    eventsDropped: input.eventsDropped,
    parentSeconds: input.parentSeconds,
    parentSessions: input.parentSessions,
    habit: input.habit,
    coachId: input.coachId ? input.coachId.toLowerCase() : null,
    children: input.children.map((c) => ({
      idPrefix: c.id.toLowerCase().slice(0, COACH_QR_CHILD_ID_LENGTH),
      avatar: c.avatar ? c.avatar.toLowerCase() : null,
      createdOn: utcDateOf(c.createdAt),
      playSeconds: c.playSeconds,
      sessions: c.sessions,
      lastActiveOn: lastActiveFor(c.usageByDay, now),
      activity: activityFor(c.usageByDay, now),
      habit: c.habit ?? NO_HABIT,
      bookSecondsPrimary: input.primaryLang ? c.bookSecondsPrimary ?? 0 : null,
      bookSecondsSecondary: input.secondaryLang ? c.bookSecondsSecondary ?? 0 : null,
      bookSecondsTertiary: input.tertiaryLang ? c.bookSecondsTertiary ?? 0 : null,
      ftmLevelPrimary: input.primaryLang ? c.ftmLevelPrimary ?? 0 : null,
      ftmLevelSecondary: input.secondaryLang ? c.ftmLevelSecondary ?? 0 : null,
      ftmLevelTertiary: input.tertiaryLang ? c.ftmLevelTertiary ?? 0 : null,
      name: input.shareNames === false ? null : c.name?.trim() || null,
    })),
  };
}
