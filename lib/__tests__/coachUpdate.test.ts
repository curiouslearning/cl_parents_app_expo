/** Send update to Lit Coach (PRD R-26, DEVSPEC §7D.7; TESTSPEC §3.27). */
import { buildCoachSnapshot, decodeCoachQr, encodeCoachQr, type CoachQrInput } from '../coachQr';
import {
  buildUpdateMessage,
  coachUpdateLink,
  daysPlayedThisWeek,
  findVisitCode,
  textMessageLink,
  whatsAppLink,
  type UpdateWords,
} from '../coachUpdate';

const NOW = new Date(2026, 10, 20, 9, 0, 0);
const day = (offset: number): string => {
  const d = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() - offset);
  return `${d.getFullYear()}-${`${d.getMonth() + 1}`.padStart(2, '0')}-${`${d.getDate()}`.padStart(2, '0')}`;
};
const played = (offsets: number[]) =>
  Object.fromEntries(offsets.map((o) => [day(o), { seconds: 600, sessions: 1 }]));

const kid = (n: number, name: string | null, offsets: number[], level: number) => ({
  id: `${n}a2b3c4d-1111-4222-8333-444455556666`,
  name,
  avatar: `a0${n}`,
  createdAt: '2026-10-01T08:00:00.000Z',
  playSeconds: 3600,
  sessions: 9,
  usageByDay: played(offsets),
  habit: null,
  bookSecondsPrimary: 120,
  bookSecondsSecondary: null,
  bookSecondsTertiary: null,
  ftmLevelPrimary: level,
  ftmLevelSecondary: null,
  ftmLevelTertiary: null,
});

const input = (over: Partial<CoachQrInput> = {}): CoachQrInput => ({
  deviceId: 'uid51in9af4pgkviqs0c7ffcmd20261117201330',
  now: NOW,
  appVersion: '1.3.0',
  dateOfInstall: '2026-09-30T10:11:12.000Z',
  primaryLang: 'hausa',
  secondaryLang: null,
  tertiaryLang: null,
  lastUploadAt: null,
  eventsWaiting: 0,
  eventsDropped: 0,
  parentSeconds: 100,
  parentSessions: 2,
  habit: { inHabit: false, daysInHabit: 0, longestHabitDays: 0 },
  coachId: 'ng-0417',
  children: [kid(1, 'Ada', [0, 1, 3, 6, 7, 20], 17), kid(2, null, [], 0)],
  ...over,
});

const words: UpdateWords = {
  intro: 'Curious Reader update for {name}:',
  child: '{name}: played {days} of the last 7 days. Level {level}.',
  childN: 'Child {n}',
  open: 'Tap to record this visit:',
  code: 'Visit code:',
};

describe('the update message', () => {
  const snapshot = buildCoachSnapshot(input());
  const codeText = encodeCoachQr(snapshot);

  it('counts days played in the last 7 only', () => {
    expect(daysPlayedThisWeek(snapshot.children[0].activity)).toBe(4);
    expect(daysPlayedThisWeek(snapshot.children[1].activity)).toBe(0);
  });

  it('has a line per child and the link when a link address is set', () => {
    const msg = buildUpdateMessage({
      snapshot,
      codeText,
      coachName: 'Amina',
      linkBase: 'https://roster.example/visit',
      words,
    });
    expect(msg.split('\n')).toEqual([
      'Curious Reader update for Amina:',
      'Ada: played 4 of the last 7 days. Level 17.',
      'Child 2: played 0 of the last 7 days. Level 0.',
      '',
      'Tap to record this visit:',
      `https://roster.example/visit#${codeText}`,
    ]);
  });

  it('carries the code itself when no link address is set', () => {
    const msg = buildUpdateMessage({ snapshot, codeText, coachName: 'Amina', linkBase: null, words });
    expect(msg.endsWith(`Visit code:\n${codeText}`)).toBe(true);
  });

  it('uses "Child N" when names are not shared', () => {
    const anon = buildCoachSnapshot(input({ shareNames: false }));
    const msg = buildUpdateMessage({
      snapshot: anon,
      codeText: encodeCoachQr(anon),
      coachName: 'Amina',
      linkBase: null,
      words,
    });
    expect(msg).toContain('Child 1: played 4 of the last 7 days. Level 17.');
    expect(msg).not.toContain('Ada');
    expect(msg).not.toContain('416461');
  });

  it('carries three languages in the link, with each child\'s progress in them', () => {
    const three = buildCoachSnapshot(
      input({
        secondaryLang: 'english',
        tertiaryLang: 'yoruba',
        children: [
          {
            ...kid(1, 'Ada', [0], 17),
            bookSecondsSecondary: 60,
            bookSecondsTertiary: 30,
            ftmLevelSecondary: 5,
            ftmLevelTertiary: 2,
          },
        ],
      }),
    );
    const msg = buildUpdateMessage({
      snapshot: three,
      codeText: encodeCoachQr(three),
      coachName: 'Amina',
      linkBase: 'https://roster.example/visit',
      words,
    });
    const back = decodeCoachQr(findVisitCode(msg) as string);
    expect([back.primaryLang, back.secondaryLang, back.tertiaryLang]).toEqual(['hausa', 'english', 'yoruba']);
    expect(back.children[0]).toMatchObject({ bookSecondsTertiary: 30, ftmLevelTertiary: 2 });
    expect(back).toEqual(three);
  });

  it('can be read back from the link, the whole message, or a paste', () => {
    const link = coachUpdateLink(codeText, 'https://roster.example/visit');
    expect(link).not.toMatch(/[\s%]/);
    for (const text of [
      link,
      buildUpdateMessage({ snapshot, codeText, coachName: 'Amina', linkBase: 'https://roster.example/visit', words }),
      buildUpdateMessage({ snapshot, codeText, coachName: 'Amina', linkBase: null, words }),
      `  ${codeText.toLowerCase()}  `,
    ]) {
      const found = findVisitCode(text);
      expect(found).toBe(codeText);
      expect(decodeCoachQr(found as string)).toEqual(snapshot);
    }
    expect(findVisitCode('hello, no code here')).toBeNull();
    expect(findVisitCode(null)).toBeNull();
  });
});

describe('the ways to send an update', () => {
  const coach = { id: 'ng-0417', name: 'Amina', phone: '+2348012345678' };
  it('drafts a WhatsApp message to the coach', () => {
    expect(whatsAppLink(coach, 'a b&c')).toBe('whatsapp://send?phone=2348012345678&text=a%20b%26c');
  });
  it('drafts a text message to the coach', () => {
    expect(textMessageLink(coach, 'a b&c')).toBe('sms:+2348012345678?body=a%20b%26c');
  });
  it('offers no WhatsApp when the number is not in international form', () => {
    const local = { ...coach, phone: '08012345678' };
    expect(whatsAppLink(local, 'hi')).toBeNull();
    expect(textMessageLink(local, 'hi')).toBe('sms:08012345678?body=hi');
  });
});
