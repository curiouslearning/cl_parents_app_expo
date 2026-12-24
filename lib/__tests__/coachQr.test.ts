/** Coach QR code (PRD R-24, DEVSPEC §7C; TESTSPEC §3.23). */
import {
  buildCoachSnapshot,
  coachQrChecksum,
  decodeCoachQr,
  encodeCoachQr,
  packName,
  unpackName,
  type CoachQrInput,
} from '../coachQr';

// Characters a QR code can hold in its compact "alphanumeric" mode.
const QR_ALPHANUMERIC = /^[0-9A-Z $%*+\-./:]*$/;

const NOW = new Date(2026, 10, 19, 14, 30, 45); // local 2026-11-19
const day = (offset: number): string => {
  const d = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() - offset);
  return `${d.getFullYear()}-${`${d.getMonth() + 1}`.padStart(2, '0')}-${`${d.getDate()}`.padStart(2, '0')}`;
};
const played = (offsets: number[]) =>
  Object.fromEntries(offsets.map((o) => [day(o), { seconds: 600, sessions: 1 }]));

const child = (n: number, over: Partial<CoachQrInput['children'][number]> = {}) => ({
  id: `${n}a2b3c4d-1111-4222-8333-444455556666`,
  avatar: `a0${n}`,
  createdAt: '2026-10-01T08:00:00.000Z',
  playSeconds: 123456,
  sessions: 321,
  usageByDay: played([0, 1, 3, 27, 40]),
  habit: { inHabit: true, daysInHabit: 12, longestHabitDays: 30 },
  bookSecondsPrimary: 2700,
  bookSecondsSecondary: 300,
  bookSecondsTertiary: 60,
  ftmLevelPrimary: 17,
  ftmLevelSecondary: 3,
  ftmLevelTertiary: 2,
  ...over,
});

const input = (over: Partial<CoachQrInput> = {}): CoachQrInput => ({
  deviceId: 'uid51in9af4pgkviqs0c7ffcmd20261117201330',
  now: NOW,
  appVersion: '1.3.0',
  dateOfInstall: '2026-09-30T10:11:12.000Z',
  primaryLang: 'english',
  secondaryLang: 'zulu',
  tertiaryLang: null,
  lastUploadAt: Date.UTC(2026, 10, 2, 9, 0, 0),
  eventsWaiting: 14,
  eventsDropped: 0,
  parentSeconds: 5400,
  parentSessions: 22,
  habit: { inHabit: true, daysInHabit: 9, longestHabitDays: 31 },
  children: [child(1)],
  ...over,
});

describe('coachQrChecksum', () => {
  it('matches the published CRC-16/CCITT-FALSE check value', () => {
    expect(coachQrChecksum('123456789')).toBe('29B1');
  });
});

describe('encodeCoachQr', () => {
  it('writes the documented layout', () => {
    const text = encodeCoachQr(buildCoachSnapshot(input()));
    const sections = text.split('/');
    expect(sections[0]).toBe('CRP1');
    expect(sections[1]).toBe('UID51IN9AF4PGKVIQS0C7FFCMD20261117201330');
    const utc = NOW.toISOString(); // the snapshot time is written in UTC
    const taken = utc.slice(2, 4) + utc.slice(5, 7) + utc.slice(8, 10) + utc.slice(11, 13) + utc.slice(14, 16);
    expect(sections[2]).toBe(`${taken}:261119:1.3.0:260930:ENGLISH+ZULU+:261102:14:0:5400:22:1:9:31:`);
    // days 0, 1, 3 and 27 ago played: bits 0, 1, 3, 27
    expect(sections[3]).toBe('1A2B3C4D:A01:261001:123456:321:261119:800000B:1:12:30:2700+300+:17+3+:');
    expect(sections).toHaveLength(5);
    expect(sections[4]).toBe(coachQrChecksum(sections.slice(0, 4).join('/')));
  });

  it('uses only characters from the compact QR character set', () => {
    const text = encodeCoachQr(
      buildCoachSnapshot(input({ appVersion: '1.3.0-beta_2 (x)', primaryLang: 'Cabo-Verde créole' })),
    );
    expect(text).toMatch(QR_ALPHANUMERIC);
  });

  it('fits four children in well under 600 characters', () => {
    const text = encodeCoachQr(
      buildCoachSnapshot(
        input({
          primaryLang: 'englishwestafrican',
          secondaryLang: 'brazilianportuguese',
          tertiaryLang: 'southafricanenglish',
          eventsWaiting: 500,
          eventsDropped: 12345,
          parentSeconds: 9999999,
          children: [1, 2, 3, 4].map((n) =>
            child(n, { playSeconds: 9999999, sessions: 99999, bookSecondsPrimary: 9999999, bookSecondsSecondary: 9999999, bookSecondsTertiary: 9999999, ftmLevelPrimary: 999, ftmLevelSecondary: 999, ftmLevelTertiary: 999 }),
          ),
        }),
      ),
    );
    expect(text.length).toBeLessThan(560);
  });
});

describe('decodeCoachQr', () => {
  it('reads back everything that was written', () => {
    const snapshot = buildCoachSnapshot(input({ children: [child(1), child(2, { avatar: null })] }));
    expect(decodeCoachQr(encodeCoachQr(snapshot))).toEqual(snapshot);
  });

  it('keeps "no language in that slot" apart from "level 0"', () => {
    const snapshot = buildCoachSnapshot(
      input({ secondaryLang: null, children: [child(1, { ftmLevelPrimary: 0, ftmLevelSecondary: 5 })] }),
    );
    const back = decodeCoachQr(encodeCoachQr(snapshot));
    expect(back.secondaryLang).toBeNull();
    expect(back.children[0].ftmLevelPrimary).toBe(0);
    expect(back.children[0].ftmLevelSecondary).toBeNull();
  });

  it('carries book seconds per language, and keeps "no language" apart from "no book time"', () => {
    const two = buildCoachSnapshot(
      input({ children: [child(1, { bookSecondsPrimary: 7200, bookSecondsSecondary: 0 })] }),
    );
    expect(encodeCoachQr(two).split('/')[3].split(':')[10]).toBe('7200+0+');
    expect(decodeCoachQr(encodeCoachQr(two)).children[0]).toMatchObject({
      bookSecondsPrimary: 7200,
      bookSecondsSecondary: 0,
    });
    const one = buildCoachSnapshot(
      input({ secondaryLang: null, children: [child(1, { bookSecondsPrimary: 61, bookSecondsSecondary: 999 })] }),
    );
    expect(encodeCoachQr(one).split('/')[3].split(':')[10]).toBe('61++');
    expect(decodeCoachQr(encodeCoachQr(one)).children[0]).toMatchObject({
      bookSecondsPrimary: 61,
      bookSecondsSecondary: null,
    });
  });

  it('refuses a code whose field 10 is the old single book-session count', () => {
    const [marker, id, device, kid] = encodeCoachQr(buildCoachSnapshot(input())).split('/');
    const fields = kid.split(':');
    fields[10] = '38';
    const body = [marker, id, device, fields.join(':')].join('/');
    expect(() => decodeCoachQr(`${body}/${coachQrChecksum(body)}`)).toThrow(/book seconds/);
  });

  it('handles a phone with nothing to report yet', () => {
    const snapshot = buildCoachSnapshot(
      input({
        dateOfInstall: null,
        lastUploadAt: null,
        children: [
          child(1, { createdAt: null, playSeconds: 0, sessions: 0, usageByDay: {}, habit: null, bookSecondsPrimary: 0, bookSecondsSecondary: 0 }),
        ],
      }),
    );
    const back = decodeCoachQr(encodeCoachQr(snapshot));
    expect(back.installedOn).toBeNull();
    expect(back.lastUploadOn).toBeNull();
    expect(back.children[0].lastActiveOn).toBeNull();
    expect(back.children[0].activity.some(Boolean)).toBe(false);
    expect(back.children[0].habit).toEqual({ inHabit: false, daysInHabit: 0, longestHabitDays: 0 });
  });

  it('ignores play dated after the snapshot day', () => {
    const snapshot = buildCoachSnapshot(input({ children: [child(1, { usageByDay: played([-2, 5]) })] }));
    expect(snapshot.children[0].lastActiveOn).toBe(day(5));
  });

  it('accepts lower-case text and fields added by a later version', () => {
    const snapshot = buildCoachSnapshot(input());
    const [marker, id, device, kid] = encodeCoachQr(snapshot).split('/');
    const body = [marker, id, `${device}:99`, `${kid}:NEW`].join('/');
    const text = `${body}/${coachQrChecksum(body)}`.toLowerCase();
    expect(decodeCoachQr(text)).toEqual(snapshot);
  });

  it('rejects a damaged code and text that is not a coach code', () => {
    const text = encodeCoachQr(buildCoachSnapshot(input()));
    expect(() => decodeCoachQr(text.replace(':5400:', ':5401:'))).toThrow(/check value/);
    expect(() => decodeCoachQr('uid51in9af4pgkviqs0c7ffcmd20261117201330')).toThrow(/not a coach code/);
    expect(() => decodeCoachQr('CRP2/ABC/1/0000')).toThrow(/not a coach code/);
  });
});

describe('the Lit Coach id', () => {
  it('rides at the end of the device section and reads back lower-case', () => {
    const snapshot = buildCoachSnapshot(input({ coachId: 'NG-0417' }));
    expect(snapshot.coachId).toBe('ng-0417');
    const text = encodeCoachQr(snapshot);
    expect(text).toMatch(QR_ALPHANUMERIC);
    expect(text.split('/')[2].endsWith(':31:NG-0417')).toBe(true);
    expect(decodeCoachQr(text)).toEqual(snapshot);
  });

  it('is empty when no coach is set, and absent in a code written before it existed', () => {
    const [marker, id, device, kid] = encodeCoachQr(buildCoachSnapshot(input())).split('/');
    expect(device.endsWith(':31:')).toBe(true);
    const body = [marker, id, device.replace(/:$/, ''), kid].join('/');
    expect(decodeCoachQr(`${body}/${coachQrChecksum(body)}`).coachId).toBeNull();
  });
});

describe('the worked example in docs/coach-qr-format.md', () => {
  it('decodes as the document says', () => {
    const back = decodeCoachQr(
      'CRP1/K3V9Q0T7M2A8B1C4D5E6F7G8H92026930101112/2611191330:261119:1.3.0:260930:HAUSA+ENGLISHWESTAFRICAN:261102:14:0:5400:22:1:9:31:NG-0417/7F3A9C21:A03:260930:41820:96:261119:810AB5B:1:9:31:7200+900:17+3:/C04E11D8:A10:261021:3660:11:261114:0001020:0:0:0:600+0:4+0:/F1BC',
    );
    expect(back.coachId).toBe('ng-0417');
    expect(back.children.map((c) => c.idPrefix)).toEqual(['7f3a9c21', 'c04e11d8']);
    expect(back.children[0].activity.filter(Boolean)).toHaveLength(12);
    expect(back.children[0].name).toBeNull();
    expect(back.children.map((c) => [c.bookSecondsPrimary, c.bookSecondsSecondary])).toEqual([
      [7200, 900],
      [600, 0],
    ]);
  });
});

describe('the third language', () => {
  const three = (over: Partial<CoachQrInput['children'][number]> = {}) =>
    buildCoachSnapshot(input({ tertiaryLang: 'Afrikaans', children: [child(1, over)] }));

  it('is the third item beside the first two in each language field', () => {
    const snapshot = three({ name: 'Ada' });
    const text = encodeCoachQr(snapshot);
    const [, , device, kid] = text.split('/').map((s) => s.split(':'));
    expect(device[4]).toBe('ENGLISH+ZULU+AFRIKAANS');
    expect(device).toHaveLength(14);
    expect(kid.slice(10)).toEqual(['2700+300+60', '17+3+2', '416461']);
    expect(text).toMatch(QR_ALPHANUMERIC);
    expect(decodeCoachQr(text)).toEqual(snapshot);
  });

  it('keeps "no third language" apart from nothing done in it yet', () => {
    const none = decodeCoachQr(encodeCoachQr(buildCoachSnapshot(input())));
    expect(none.tertiaryLang).toBeNull();
    expect(none.children[0]).toMatchObject({ bookSecondsTertiary: null, ftmLevelTertiary: null });
    const zero = decodeCoachQr(encodeCoachQr(three({ bookSecondsTertiary: 0, ftmLevelTertiary: 0 })));
    expect(zero.tertiaryLang).toBe('afrikaans');
    expect(zero.children[0]).toMatchObject({ bookSecondsTertiary: 0, ftmLevelTertiary: 0 });
  });

  it('keeps every slot in its place on a phone with one language', () => {
    const text = encodeCoachQr(buildCoachSnapshot(input({ secondaryLang: null })));
    const [, , device, kid] = text.split('/').map((s) => s.split(':'));
    expect([device[4], kid[10], kid[11]]).toEqual(['ENGLISH++', '2700++', '17++']);
  });

  it('is absent in a code written before it existed, with two items in each field', () => {
    const [marker, id, device, kid] = encodeCoachQr(buildCoachSnapshot(input())).split('/');
    const body = [marker, id, device, kid].join('/').replace(/\+:/g, ':');
    expect(body).toContain(':ENGLISH+ZULU:');
    expect(body).toContain(':2700+300:17+3:');
    const back = decodeCoachQr(`${body}/${coachQrChecksum(body)}`);
    expect(back).toEqual(buildCoachSnapshot(input()));
  });
});

describe('the three-language example in docs/coach-qr-format.md', () => {
  it('decodes as the document says', () => {
    const back = decodeCoachQr(
      'CRP1/K3V9Q0T7M2A8B1C4D5E6F7G8H92026930101112/2611191330:261119:1.3.0:260930:HAUSA+ENGLISHWESTAFRICAN+YORUBA:261102:14:0:5400:22:1:9:31:NG-0417/7F3A9C21:A03:260930:41820:96:261119:810AB5B:1:9:31:7200+900+1500:17+3+6:/C04E11D8:A10:261021:3660:11:261114:0001020:0:0:0:600+0+0:4+0+0:/1312',
    );
    expect([back.primaryLang, back.secondaryLang, back.tertiaryLang]).toEqual([
      'hausa',
      'englishwestafrican',
      'yoruba',
    ]);
    expect(back.children.map((c) => [c.bookSecondsTertiary, c.ftmLevelTertiary])).toEqual([
      [1500, 6],
      [0, 0],
    ]);
  });
});

describe('child names', () => {
  it('writes a name as the hex of its UTF-8 bytes and reads it back exactly', () => {
    expect(packName('Ada')).toBe('416461');
    for (const name of ['Ada', 'Ọláolúwa', 'Ɗan Ƙasa', 'আয়েশা', 'Zoë 2', 'a😀b']) {
      expect(unpackName(packName(name))).toBe(name);
      expect(packName(name)).toMatch(/^[0-9A-F]+$/);
    }
    expect(packName(null)).toBe('');
    expect(unpackName('')).toBeNull();
  });

  it('carries names in the code and keeps the rest unchanged', () => {
    const named = buildCoachSnapshot(input({ children: [child(1, { name: 'Ọláolúwa' }), child(2)] }));
    const text = encodeCoachQr(named);
    expect(text).toMatch(QR_ALPHANUMERIC);
    const back = decodeCoachQr(text);
    expect(back.children[0].name).toBe('Ọláolúwa');
    expect(back.children[1].name).toBeNull();
    expect(back).toEqual(named);
  });

  it('leaves names out when the parent chose not to share them', () => {
    const snapshot = buildCoachSnapshot(
      input({ shareNames: false, children: [child(1, { name: 'Ada' })] }),
    );
    expect(snapshot.children[0].name).toBeNull();
    expect(encodeCoachQr(snapshot).split('/')[3].split(':')[12]).toBe('');
  });

  it('reads a code written before names existed', () => {
    const [marker, id, device, kid] = encodeCoachQr(buildCoachSnapshot(input())).split('/');
    const oldKid = kid.replace(/:$/, '');
    const body = [marker, id, device, oldKid].join('/');
    expect(decodeCoachQr(`${body}/${coachQrChecksum(body)}`).children[0].name).toBeNull();
  });

  it('rejects a damaged name field', () => {
    expect(() => unpackName('41G')).toThrow(/bad name/);
    expect(() => unpackName('E3')).toThrow(/bad name/);
  });

  it('stays in one code with four long non-Latin names', () => {
    const longName = 'আয়েশা সিদ্দিকা রহমান'.slice(0, 20);
    const text = encodeCoachQr(
      buildCoachSnapshot(
        input({
          tertiaryLang: 'southafricanenglish',
          children: [1, 2, 3, 4].map((n) => child(n, { name: longName })),
        }),
      ),
    );
    expect(text.length).toBeLessThan(1000);
  });
});
