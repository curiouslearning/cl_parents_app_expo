// The family's Reading Coach (PRD R-26, DEVSPEC §7D). Parents see the role as
// "Reading Coach"; the code and the stored keys keep the older name
// "Lit Coach". The format contract for whoever writes a coach link or code is
// docs/coach-link-format.md; keep the two in step.
//
// A phone has at most one coach. The coach arrives as a link: scanned inside
// the app from the coach's phone or a printed code, tapped in a message, or
// carried through an install. Every coach link carries the coach's id, name
// and phone number, so a coach is complete the moment it is added: there is
// no waiting state and no confirmation step.
//
// To change coach the parent removes the current one in Settings and adds the
// new one. A coach link that arrives while a coach is set changes nothing.
//
// Everything here is pure (no storage, no clock unless passed in) and
// unit-tested; AppContext stores the record and the screens show the popups.

export const LIT_COACH_KEY = '@cr_lit_coach_v1';
/** '1' once the install referrer has been checked for a coach link. */
export const COACH_REFERRER_DONE_KEY = '@cr_coach_referrer_done_v1';
/** '0' = do not share children's names with the coach; anything else = share. */
export const COACH_SHARE_NAMES_KEY = '@cr_coach_share_names_v1';

/** Where the coach link lives. The path is what marks a link as a coach link. */
export const COACH_LINK_HOST = 'crparentcontent.curiouslearning.net';
export const COACH_LINK_PATH = '/coach';
export const COACH_LINK_SCHEME = 'curiouslearningparent';

export const MAX_COACH_ID_LENGTH = 32;
export const MAX_COACH_NAME_LENGTH = 40;

/** What a coach link says about a coach. All three are always present. */
export interface CoachDetails {
  /** Lower-case letters, digits and "-". */
  id: string;
  name: string;
  /** Digits with an optional leading "+". */
  phone: string;
}

/** The coach as kept on the phone. */
export interface LitCoach extends CoachDetails {
  /** When this coach was set on this phone (ISO-8601). */
  setAt: string;
}

/** What is stored under LIT_COACH_KEY. */
export interface LitCoachStore {
  coach: LitCoach | null;
  /** The coach this phone had before the last removal, or null. */
  previousId: string | null;
  /** When the coach last changed (set or removed), or null: never. */
  changedAt: string | null;
}

export const EMPTY_COACH_STORE: LitCoachStore = { coach: null, previousId: null, changedAt: null };

// ---- cleaning ------------------------------------------------------------------

/** A usable coach id, or null. Case does not matter; it is kept lower-case. */
export function cleanCoachId(text: string | null | undefined): string | null {
  const id = (text ?? '').trim().toLowerCase();
  if (id.length === 0 || id.length > MAX_COACH_ID_LENGTH) return null;
  return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(id) ? id : null;
}

/** A usable phone number (7 to 15 digits, optional leading "+"), or null. */
export function cleanCoachPhone(text: string | null | undefined): string | null {
  const raw = (text ?? '').trim();
  if (!raw) return null;
  const plus = raw.startsWith('+') || raw.startsWith('00');
  const digits = raw.replace(/^00/, '').replace(/[\s().-]/g, '').replace(/^\+/, '');
  if (!/^\d{7,15}$/.test(digits)) return null;
  return plus ? `+${digits}` : digits;
}

export function cleanCoachName(text: string | null | undefined): string | null {
  const name = (text ?? '').replace(/\s+/g, ' ').trim();
  if (!name) return null;
  return Array.from(name).slice(0, MAX_COACH_NAME_LENGTH).join('');
}

// ---- reading a link or code ----------------------------------------------------

export interface CoachLink {
  coach: CoachDetails;
  /** Language code from the link, lower-case, or null. Used on a first install only. */
  language: string | null;
  /** Campaign from the link, or null. Recorded on an install only. */
  campaign: string | null;
}

function decodePart(text: string): string {
  try {
    return decodeURIComponent(text.replace(/\+/g, ' '));
  } catch {
    return text;
  }
}

function readParams(text: string, into: Record<string, string>): void {
  for (const pair of text.split('&')) {
    if (!pair) continue;
    const eq = pair.indexOf('=');
    const key = decodePart(eq < 0 ? pair : pair.slice(0, eq)).toLowerCase();
    if (key && !(key in into)) into[key] = eq < 0 ? '' : decodePart(pair.slice(eq + 1));
  }
}

/**
 * Read a coach link: the text of a scanned QR code, a tapped link, or the
 * parameters that came through an install. Returns null when the text is not
 * a coach link: any other QR code, a visit code, or a link missing a usable
 * id, name or phone number.
 *
 * Accepted: `https://<host>/coach?...`, `curiouslearningparent://coach?...`,
 * each with its parameters after `?`, after `#`, or both. Parameters after
 * `#` never reach the web server, so the name and number travel there.
 */
export function parseCoachLink(text: string | null | undefined): CoachLink | null {
  const raw = (text ?? '').trim();
  const m = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)([^?#]*)(?:\?([^#]*))?(?:#(.*))?$/i.exec(raw);
  if (!m) return null;
  const scheme = m[1].toLowerCase();
  const host = m[2].toLowerCase();
  const path = m[3].replace(/\/+$/, '').toLowerCase();
  const isWeb = scheme === 'https' && host === COACH_LINK_HOST && path === COACH_LINK_PATH;
  // expo-router shows a custom-scheme link as host "coach" or as path "/coach".
  const isApp =
    scheme === COACH_LINK_SCHEME &&
    ((host === 'coach' && path === '') || (host === '' && path === COACH_LINK_PATH));
  if (!isWeb && !isApp) return null;
  const params: Record<string, string> = {};
  readParams(m[4] ?? '', params);
  readParams(m[5] ?? '', params);
  return coachLinkFromParams(params);
}

/** The same reading, from parameters already split out (the install referrer). */
export function coachLinkFromParams(params: Record<string, string | undefined>): CoachLink | null {
  const id = cleanCoachId(params.c);
  const name = cleanCoachName(params.n);
  const phone = cleanCoachPhone(params.p);
  if (!id || !name || !phone) return null;
  const language = (params.l ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  const campaign = (params.utm_campaign ?? '').trim();
  return {
    coach: { id, name, phone },
    language: language || null,
    campaign: campaign || null,
  };
}

// ---- when a coach link arrives ---------------------------------------------------

/**
 * What to do with a coach link, given the coach the phone has now: take it
 * when there is none, and otherwise leave things alone and tell the parent
 * they already have a coach (even when it is the same coach again).
 */
export type CoachArrival = 'add' | 'already-have-one';

export function coachArrival(current: LitCoach | null): CoachArrival {
  return current ? 'already-have-one' : 'add';
}

/** The store after a first coach is added. A store that has a coach is returned unchanged. */
export function withCoach(store: LitCoachStore, incoming: CoachDetails, now: Date): LitCoachStore {
  if (store.coach) return store;
  const at = now.toISOString();
  return {
    coach: { id: incoming.id, name: incoming.name, phone: incoming.phone, setAt: at },
    previousId: store.previousId,
    changedAt: at,
  };
}

/** The store after the parent removed their coach. */
export function withoutCoach(store: LitCoachStore, now: Date): LitCoachStore {
  if (!store.coach) return store;
  return { coach: null, previousId: store.coach.id, changedAt: now.toISOString() };
}

// ---- storage shape ---------------------------------------------------------------

export function serializeCoachStore(store: LitCoachStore): string {
  return JSON.stringify(store);
}

/**
 * Read what was stored; anything unreadable is "no coach". So is a coach
 * with no name or number, which only a pre-release build could have stored
 * (the old "pending" state).
 */
export function parseCoachStore(text: string | null | undefined): LitCoachStore {
  if (!text) return EMPTY_COACH_STORE;
  try {
    const o = JSON.parse(text) as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
    const c = o.coach as Record<string, unknown> | null | undefined;
    const id = c ? cleanCoachId(str(c.id)) : null;
    const name = c ? cleanCoachName(str(c.name)) : null;
    const phone = c ? cleanCoachPhone(str(c.phone)) : null;
    return {
      coach:
        c && id && name && phone
          ? { id, name, phone, setAt: str(c.setAt) ?? new Date(0).toISOString() }
          : null,
      previousId: cleanCoachId(str(o.previousId)),
      changedAt: str(o.changedAt),
    };
  } catch {
    return EMPTY_COACH_STORE;
  }
}
