import { validateEnvelope, isUuid, isFiniteNumber } from '../validate';

const UUID = '11111111-2222-4333-8444-555555555555';

function base(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    payload_id: UUID,
    cr_user_id: 'u1',
    sub_app_id: 'ftm',
    payload_version: 1,
    collection: 'user_sessions_data',
    timestamp: '2026-06-11T14:14:03.023Z',
    data: { type: 'level_completed' },
    ...overrides,
  };
}

describe('isUuid / isFiniteNumber', () => {
  it('accepts a v4 uuid and rejects junk', () => {
    expect(isUuid(UUID)).toBe(true);
    expect(isUuid('not-a-uuid')).toBe(false);
    expect(isUuid(123)).toBe(false);
  });

  it('finite-number guard', () => {
    expect(isFiniteNumber(0)).toBe(true);
    expect(isFiniteNumber(-3.5)).toBe(true);
    expect(isFiniteNumber(NaN)).toBe(false);
    expect(isFiniteNumber(Infinity)).toBe(false);
    expect(isFiniteNumber('5')).toBe(false);
  });
});

describe('validateEnvelope — envelope matrix', () => {
  it('accepts a well-formed payload', () => {
    const r = validateEnvelope(base());
    expect(r.valid).toBe(true);
    expect(r.payload?.collection).toBe('user_sessions_data');
  });

  it('rejects a non-object', () => {
    expect(validateEnvelope(null).valid).toBe(false);
    expect(validateEnvelope('x').valid).toBe(false);
  });

  it('rejects a bad payload_id', () => {
    expect(validateEnvelope(base({ payload_id: 'nope' })).valid).toBe(false);
  });

  it('rejects a non-string cr_user_id', () => {
    expect(validateEnvelope(base({ cr_user_id: 5 })).valid).toBe(false);
  });

  it('rejects a missing sub_app_id', () => {
    expect(validateEnvelope(base({ sub_app_id: '' })).valid).toBe(false);
  });

  it('rejects a wrong payload_version', () => {
    expect(validateEnvelope(base({ payload_version: 2 })).valid).toBe(false);
  });

  it('rejects an unknown collection', () => {
    const r = validateEnvelope(base({ collection: 'evil_data' }));
    expect(r.valid).toBe(false);
    expect(r.reason).toMatch(/unknown collection/);
  });

  it('rejects an unparseable timestamp', () => {
    expect(validateEnvelope(base({ timestamp: 'whenever' })).valid).toBe(false);
  });

  it('rejects non-object data', () => {
    expect(validateEnvelope(base({ data: 'x' })).valid).toBe(false);
  });

  it('rejects an oversized payload (>64 KB)', () => {
    const big = 'a'.repeat(70 * 1024);
    expect(validateEnvelope(base({ data: { blob: big } })).valid).toBe(false);
  });
});

describe('validateEnvelope — operation whitelist (summary_data)', () => {
  function summary(data: Record<string, unknown>, options: Record<string, unknown>) {
    return base({ collection: 'summary_data', data, options });
  }

  it('keeps valid add/replace ops', () => {
    const r = validateEnvelope(
      summary({ score: 5, name: 'a' }, { score: 'add', name: 'replace' }),
    );
    expect(r.valid).toBe(true);
    expect(r.payload?.options).toEqual({ score: 'add', name: 'replace' });
    expect(r.payload?.data).toEqual({ score: 5, name: 'a' });
    expect(r.skippedFields).toHaveLength(0);
  });

  it('skips an unknown op per-field without failing the whole payload', () => {
    const r = validateEnvelope(
      summary({ score: 5, bad: 1 }, { score: 'add', bad: 'multiply' }),
    );
    expect(r.valid).toBe(true);
    expect(r.payload?.data).toEqual({ score: 5 });
    expect(r.payload?.options).toEqual({ score: 'add' });
    expect(r.skippedFields.map((s) => s.field)).toContain('bad');
  });

  it('skips an add op whose data value is not a finite number', () => {
    const r = validateEnvelope(
      summary({ score: 'five' }, { score: 'add' }),
    );
    expect(r.valid).toBe(true);
    expect(r.payload?.data).toEqual({});
    expect(r.payload?.options).toEqual({});
    expect(r.skippedFields[0]).toMatchObject({ field: 'score' });
  });

  it('warns when options present on user_sessions_data and ignores them', () => {
    const r = validateEnvelope(
      base({ collection: 'user_sessions_data', options: { x: 'add' } }),
    );
    expect(r.valid).toBe(true);
    expect(r.payload?.options).toBeUndefined();
    expect(r.warnings.length).toBeGreaterThan(0);
  });
});
