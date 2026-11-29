// "Send update to Lit Coach" (PRD R-26, DEVSPEC §7D.7): a virtual visit.
//
// The app cannot send a message itself. It drafts one — a few readable lines
// and the visit data — and opens WhatsApp or the phone's messaging app with
// the coach's number filled in; the parent taps Send.
//
// The visit data is the same CRP1 text as the visit code (lib/coachQr.ts),
// carried after the "#" of the update link so the coach can tap it and the
// Coaches App can log the visit. The update link is hosted by the roster;
// until its address is configured the message carries the CRP1 text itself,
// which the Coaches App can take by share or paste. Formats:
// docs/coach-qr-format.md.
//
// Pure and unit-tested; components/LitCoachSection.tsx opens the apps.
import type { CoachQrSnapshot } from './coachQr';
import type { CoachDetails } from './litCoach';

/** The roster's update-link address, or null: not configured in this build. */
export function coachUpdateLinkBase(): string | null {
  const url = (process.env.EXPO_PUBLIC_COACH_UPDATE_LINK_URL ?? '').trim();
  return /^https:\/\/[^#\s]+$/i.test(url) ? url : null;
}

/**
 * The link a coach taps. The CRP1 text needs no escaping: it only uses
 * characters that are allowed after a "#".
 */
export function coachUpdateLink(codeText: string, base: string): string {
  return `${base}#${codeText}`;
}

/**
 * Find the CRP1 text in an update link, a whole message, or pasted text.
 * Returns it upper-cased, or null. Reference for the Coaches App: pass the
 * result to the same decoder as a scanned visit code.
 */
export function findVisitCode(text: string | null | undefined): string | null {
  const m = /CRP1\/[0-9A-Za-z+\-.:/]+\/[0-9A-Fa-f]{4}(?![0-9A-Za-z+\-.:/])/i.exec(text ?? '');
  return m ? m[0].toUpperCase() : null;
}

/** The words of the message, already in the parent's language. `{x}` are filled in here. */
export interface UpdateWords {
  /** "Curious Reader update for {name}:" */
  intro: string;
  /** "{name}: played {days} of the last 7 days. Level {level}." */
  child: string;
  /** "Child {n}" — used when a child has no name, or names are not shared. */
  childN: string;
  /** "Tap to record this visit:" */
  open: string;
  /** "Visit code:" */
  code: string;
}

function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (m, k) => (k in values ? String(values[k]) : m));
}

/** Days with any play among the 7 ending on the snapshot's local date. */
export function daysPlayedThisWeek(activity: boolean[]): number {
  return activity.slice(0, 7).filter(Boolean).length;
}

export function buildUpdateMessage(input: {
  snapshot: CoachQrSnapshot;
  codeText: string;
  coachName: string;
  linkBase: string | null;
  words: UpdateWords;
}): string {
  const { snapshot, codeText, coachName, linkBase, words } = input;
  const lines = [fill(words.intro, { name: coachName })];
  snapshot.children.forEach((c, i) => {
    lines.push(
      fill(words.child, {
        name: c.name ?? fill(words.childN, { n: i + 1 }),
        days: daysPlayedThisWeek(c.activity),
        level: c.ftmLevelPrimary ?? 0,
      }),
    );
  });
  lines.push('');
  if (linkBase) {
    lines.push(words.open, coachUpdateLink(codeText, linkBase));
  } else {
    lines.push(words.code, codeText);
  }
  return lines.join('\n');
}

/**
 * The addresses to try, in order, to open a drafted message to the coach:
 * WhatsApp first, then the phone's messaging app. The caller moves on to the
 * next when one fails to open, which is how a phone without WhatsApp ends up
 * sending a text message. WhatsApp needs the number in international form
 * (leading "+"), so a local number goes straight to a text message.
 */
export function messageTargets(coach: CoachDetails, message: string): string[] {
  const body = encodeURIComponent(message);
  const out: string[] = [];
  if (coach.phone.startsWith('+')) {
    out.push(`whatsapp://send?phone=${coach.phone.slice(1)}&text=${body}`);
  }
  out.push(`sms:${coach.phone}?body=${body}`);
  return out;
}
