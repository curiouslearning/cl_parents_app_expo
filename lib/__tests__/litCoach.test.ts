/** The family's Reading Coach (PRD R-26, DEVSPEC §7D; TESTSPEC §3.27). */
import {
  EMPTY_COACH_STORE,
  cleanCoachId,
  cleanCoachName,
  cleanCoachPhone,
  coachArrival,
  coachLinkFromParams,
  parseCoachLink,
  parseCoachStore,
  serializeCoachStore,
  withCoach,
  withoutCoach,
  type CoachDetails,
} from '../litCoach';

const T1 = new Date('2026-11-20T10:00:00.000Z');
const T2 = new Date('2026-11-21T10:00:00.000Z');

const amina: CoachDetails = { id: 'ng-0417', name: 'Amina Bello', phone: '+2348012345678' };
const bola: CoachDetails = { id: 'ng-0999', name: 'Bola', phone: '08099999999' };

describe('cleaning', () => {
  it('accepts ids of letters, digits and single dashes, in any case', () => {
    expect(cleanCoachId(' NG-0417 ')).toBe('ng-0417');
    expect(cleanCoachId('abc123')).toBe('abc123');
    for (const bad of ['', '-', 'a--b', 'a b', 'a/b', 'a:b', 'a+b', 'é', 'x'.repeat(33), null]) {
      expect(cleanCoachId(bad)).toBeNull();
    }
  });

  it('keeps a phone number as digits with an optional plus', () => {
    expect(cleanCoachPhone('+234 801 234-5678')).toBe('+2348012345678');
    expect(cleanCoachPhone('00234 8012345678')).toBe('+2348012345678');
    expect(cleanCoachPhone('(080) 1234 5678')).toBe('08012345678');
    for (const bad of ['', '12345', '1'.repeat(16), '0801-CALL-ME', null]) {
      expect(cleanCoachPhone(bad)).toBeNull();
    }
  });

  it('trims a name and caps its length', () => {
    expect(cleanCoachName('  Amina   Bello ')).toBe('Amina Bello');
    expect(cleanCoachName('   ')).toBeNull();
    expect(Array.from(cleanCoachName('আ'.repeat(60)) ?? '')).toHaveLength(40);
  });
});

describe('parseCoachLink', () => {
  it('reads the id, name and number, with the language and campaign', () => {
    const link = parseCoachLink(
      'https://crparentcontent.curiouslearning.net/coach?c=NG-0417&l=hausa&utm_campaign=kano-schools#n=Amina%20Bello&p=%2B2348012345678',
    );
    expect(link).toEqual({ coach: amina, language: 'hausa', campaign: 'kano-schools' });
  });

  it('reads everything from the query too, and the app-scheme form', () => {
    expect(
      parseCoachLink('https://crparentcontent.curiouslearning.net/coach/?c=ng-0999&n=Bola&p=08099999999')?.coach,
    ).toEqual(bola);
    expect(parseCoachLink('curiouslearningparent://coach?c=ng-0999&n=Bola&p=08099999999')?.coach).toEqual(bola);
    expect(parseCoachLink('curiouslearningparent:///coach#c=ng-0999&n=Bola&p=08099999999')?.coach).toEqual(bola);
  });

  it('ignores parameters it does not use', () => {
    const link = parseCoachLink(
      'https://crparentcontent.curiouslearning.net/coach?c=ng-0417&m=w&x=1#n=Amina%20Bello&p=%2B2348012345678',
    );
    expect(link?.coach).toEqual(amina);
    expect(link?.language).toBeNull();
    expect(link?.campaign).toBeNull();
  });

  it('is not a coach link without an id, a name and a number', () => {
    for (const text of [
      'https://crparentcontent.curiouslearning.net/coach?c=ng-0417',
      'https://crparentcontent.curiouslearning.net/coach?c=ng-0417&n=Amina',
      'https://crparentcontent.curiouslearning.net/coach?c=ng-0417&p=%2B2348012345678',
      'https://crparentcontent.curiouslearning.net/coach?n=Amina&p=%2B2348012345678',
      'https://crparentcontent.curiouslearning.net/coach?c=ng-0417&n=Amina&p=12',
      'https://crparentcontent.curiouslearning.net/coach?c=bad id&n=Amina&p=%2B2348012345678',
    ]) {
      expect(parseCoachLink(text)).toBeNull();
    }
  });

  it('returns null for anything that is not a coach link', () => {
    const rest = '?c=ng-0417&n=Amina&p=%2B2348012345678';
    for (const text of [
      '',
      'hello',
      'CRP1/ABC/1:2/0000',
      `https://example.com/coach${rest}`,
      `http://crparentcontent.curiouslearning.net/coach${rest}`,
      `https://crparentcontent.curiouslearning.net/static/x${rest}`,
      `curiouslearningparent://settings${rest}`,
      null,
    ]) {
      expect(parseCoachLink(text)).toBeNull();
    }
  });

  it('reads the parameters that came through an install', () => {
    expect(
      coachLinkFromParams({ c: 'ng-0417', n: 'Amina Bello', p: '+2348012345678', l: 'Hausa', utm_campaign: 'kano' }),
    ).toEqual({ coach: amina, language: 'hausa', campaign: 'kano' });
    expect(coachLinkFromParams({ c: 'ng-0417', utm_campaign: 'kano' })).toBeNull();
    expect(coachLinkFromParams({ utm_campaign: 'kano' })).toBeNull();
  });
});

describe('adding and removing a coach', () => {
  it('adds a first coach and records when', () => {
    expect(coachArrival(null)).toBe('add');
    const store = withCoach(EMPTY_COACH_STORE, amina, T1);
    expect(store).toEqual({
      coach: { ...amina, setAt: T1.toISOString() },
      previousId: null,
      changedAt: T1.toISOString(),
    });
  });

  it('never replaces or refreshes a coach that is already set', () => {
    const store = withCoach(EMPTY_COACH_STORE, amina, T1);
    expect(coachArrival(store.coach)).toBe('already-have-one');
    expect(withCoach(store, bola, T2)).toBe(store);
    expect(withCoach(store, { ...amina, phone: '+2348000000000' }, T2)).toBe(store);
  });

  it('changes coach only by removing, then adding', () => {
    const first = withCoach(EMPTY_COACH_STORE, amina, T1);
    const removed = withoutCoach(first, T2);
    expect(removed).toEqual({ coach: null, previousId: 'ng-0417', changedAt: T2.toISOString() });
    expect(coachArrival(removed.coach)).toBe('add');
    const second = withCoach(removed, bola, T2);
    expect(second.coach?.id).toBe('ng-0999');
    // The old coach's id stays on record so the roster can tell that coach.
    expect(second.previousId).toBe('ng-0417');
    expect(withoutCoach(EMPTY_COACH_STORE, T2)).toBe(EMPTY_COACH_STORE);
  });
});

describe('storage', () => {
  it('reads back what it wrote', () => {
    const store = withCoach(withoutCoach(withCoach(EMPTY_COACH_STORE, bola, T1), T1), amina, T2);
    expect(parseCoachStore(serializeCoachStore(store))).toEqual(store);
    expect(parseCoachStore(serializeCoachStore(withoutCoach(store, T2)))).toEqual(withoutCoach(store, T2));
  });

  it('treats anything unreadable, or a coach with no name or number, as no coach', () => {
    for (const text of [
      null,
      '',
      'not json',
      '{"coach":{"id":"bad id"}}',
      '[]',
      '{"coach":{"id":"ng-0417","name":null,"phone":null,"setAt":"2026-11-20T10:00:00.000Z"}}',
      '{"coach":{"id":"ng-0417","name":"Amina","phone":null}}',
    ]) {
      expect(parseCoachStore(text).coach).toBeNull();
    }
  });
});
