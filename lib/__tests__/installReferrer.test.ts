// Unit tests for the Play Install Referrer parser (pure functions only —
// the native capture path is exercised on-device).

// The native module wrapper pulls in expo-modules-core, which jest's node
// environment can't parse — stub the whole wrapper (unused by the parser).
jest.mock('../../modules/installed-app', () => ({
  getNativeInstallReferrer: jest.fn(async () => null),
  decryptMetaReferrerNative: jest.fn(() => null),
  getInstallerPackageName: jest.fn(() => null),
  getInstallSource: jest.fn(() => 'unknown'),
  isAvailable: false,
}));

import {
  parseReferrerParams,
  extractMetaPayload,
  parseInstallReferrer,
  describeCampaign,
  type InstallReferrerRecord,
} from '../installReferrer';

const noDecrypt = () => null;

function asRecord(
  p: ReturnType<typeof parseInstallReferrer>,
): InstallReferrerRecord {
  return {
    ...p,
    referrerClickTimestampSeconds: null,
    installBeginTimestampSeconds: null,
    capturedAt: '2026-07-28T00:00:00.000Z',
  };
}

describe('parseReferrerParams', () => {
  it('splits and URL-decodes key/value pairs', () => {
    expect(
      parseReferrerParams('utm_source=google&utm_campaign=summer%20sale&utm_term=a+b'),
    ).toEqual({
      utm_source: 'google',
      utm_campaign: 'summer sale',
      utm_term: 'a b',
    });
  });

  it('keeps raw values when percent-escapes are malformed', () => {
    const out = parseReferrerParams('utm_campaign=bad%zzvalue');
    expect(out.utm_campaign).toBe('bad%zzvalue');
  });

  it('handles empty and valueless segments', () => {
    expect(parseReferrerParams('a&&b=1')).toEqual({ a: '', b: '1' });
  });
});

describe('extractMetaPayload', () => {
  it('extracts data/nonce from Meta utm_content JSON', () => {
    const content = JSON.stringify({ source: { data: 'abcd', nonce: '1234' } });
    expect(extractMetaPayload(content)).toEqual({ data: 'abcd', nonce: '1234' });
  });

  it('returns null for plain or malformed content', () => {
    expect(extractMetaPayload('plain-content')).toBeNull();
    expect(extractMetaPayload(JSON.stringify({ source: { data: 'x' } }))).toBeNull();
    expect(extractMetaPayload(null)).toBeNull();
  });
});

describe('parseInstallReferrer', () => {
  it('classifies a Google Ads UTM referrer', () => {
    const rec = parseInstallReferrer(
      'utm_source=google&utm_medium=cpc&utm_campaign=ftm_launch&utm_term=literacy',
      null,
      noDecrypt,
    );
    expect(rec.network).toBe('google');
    expect(rec.utm.campaign).toBe('ftm_launch');
    expect(rec.metaSource).toBeNull();
    expect(rec.metaCampaignUnavailable).toBe(false);
  });

  it('classifies the Play organic referrer', () => {
    const rec = parseInstallReferrer(
      'utm_source=google-play&utm_medium=organic',
      null,
      noDecrypt,
    );
    expect(rec.network).toBe('organic');
  });

  it('classifies an unattributed referrer as other', () => {
    const rec = parseInstallReferrer('gclid=xyz', null, noDecrypt);
    expect(rec.network).toBe('other');
  });

  it('detects a Meta referrer without a key: source known, campaign unavailable', () => {
    const content = encodeURIComponent(
      JSON.stringify({ source: { data: 'deadbeef', nonce: '0102' } }),
    );
    const rec = parseInstallReferrer(
      `utm_source=apps.facebook.com&utm_campaign=fb4a&utm_content=${content}`,
      null,
      noDecrypt,
    );
    expect(rec.network).toBe('meta');
    expect(rec.metaSource).toBe('facebook');
    expect(rec.metaCampaign).toBeNull();
    expect(rec.metaCampaignUnavailable).toBe(true);
  });

  it('detects Instagram as the meta source', () => {
    const rec = parseInstallReferrer(
      'utm_source=apps.instagram.com&utm_campaign=fb4a',
      null,
      noDecrypt,
    );
    expect(rec.network).toBe('meta');
    expect(rec.metaSource).toBe('instagram');
    expect(rec.metaCampaignUnavailable).toBe(true);
  });

  it('decrypts the Meta campaign when a key and working decryptor exist', () => {
    const campaign = {
      campaign_name: 'CR-Kenya-July',
      campaign_group_name: 'CuriousReader',
      ad_id: 123,
    };
    const decrypt = jest.fn(
      (data: string, nonce: string, key: string) =>
        data === 'deadbeef' && nonce === '0102' && key === 'k'.repeat(64)
          ? JSON.stringify(campaign)
          : null,
    );
    const content = encodeURIComponent(
      JSON.stringify({ source: { data: 'deadbeef', nonce: '0102' } }),
    );
    const rec = parseInstallReferrer(
      `utm_source=apps.facebook.com&utm_campaign=fb4a&utm_content=${content}`,
      'k'.repeat(64),
      decrypt,
    );
    expect(decrypt).toHaveBeenCalledTimes(1);
    expect(rec.metaCampaign).toEqual(campaign);
    expect(rec.metaCampaignUnavailable).toBe(false);
    expect(describeCampaign(asRecord(rec))).toBe('facebook: CR-Kenya-July');
  });

  it('marks campaign unavailable when decryption fails (wrong key)', () => {
    const content = encodeURIComponent(
      JSON.stringify({ source: { data: 'deadbeef', nonce: '0102' } }),
    );
    const rec = parseInstallReferrer(
      `utm_source=apps.facebook.com&utm_content=${content}`,
      'wrongkey',
      noDecrypt,
    );
    expect(rec.metaCampaign).toBeNull();
    expect(rec.metaCampaignUnavailable).toBe(true);
  });
});

describe('describeCampaign', () => {
  it('describes null / unavailable / absent records', () => {
    expect(describeCampaign(null)).toBe('not captured yet');
    const base = asRecord(parseInstallReferrer('x=1', null, noDecrypt));
    expect(describeCampaign({ ...base, status: 'unavailable' })).toMatch(/n\/a/);
    expect(describeCampaign({ ...base, status: 'absent' })).toMatch(/none/);
  });

  it('describes a google campaign as source / campaign', () => {
    const rec = asRecord(
      parseInstallReferrer('utm_source=google&utm_campaign=ftm_launch', null, noDecrypt),
    );
    expect(describeCampaign(rec)).toBe('google / ftm_launch');
  });
});
