// Play Install Referrer capture + parsing — campaign attribution WITHOUT
// advertising identifiers.
//
// On the first launch of an Android install we read the Play Install
// Referrer string exactly once, parse the campaign fields and persist the
// result to AsyncStorage. The referrer is never re-fetched (Play only
// guarantees it for a limited window and re-reads waste a service bind).
//
//  - Google Ads referrers arrive as plain UTM parameters
//    (utm_source/utm_medium/utm_campaign/utm_term/utm_content).
//  - Meta (Facebook/Instagram) app-install campaigns identify the source in
//    cleartext but ENCRYPT the campaign details: utm_content carries JSON
//    `{"source":{"data":"<hex ciphertext>","nonce":"<hex iv>"}}` which is
//    decrypted with AES-256-GCM using the app's Install Referrer Decryption
//    Key from the Meta dashboard (inlined at build time via
//    EXPO_PUBLIC_META_INSTALL_REFERRER_DECRYPTION_KEY). Without the key the
//    record still notes the source with the campaign marked unavailable —
//    and a later launch retries decryption if the key appears in a newer
//    build.
//  - Sideloads / iOS / web / Expo Go record status 'unavailable' or 'absent'
//    with no errors and no first-launch delay (fire-and-forget capture).

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import {
  getNativeInstallReferrer,
  decryptMetaReferrerNative,
} from '../modules/installed-app';
import { appLog } from './appLog';

const REFERRER_KEY = '@cr_install_referrer_v1';

// ---- shapes -----------------------------------------------------------------

export interface ParsedUtm {
  source: string | null;
  medium: string | null;
  campaign: string | null;
  term: string | null;
  content: string | null;
}

export interface InstallReferrerRecord {
  /** 'captured' = referrer read OK; 'absent' = Play had none (sideload /
   *  old Play); 'unavailable' = platform can't provide one (iOS/web/Expo Go). */
  status: 'captured' | 'absent' | 'unavailable';
  raw: string | null;
  /** Coarse classification of where the install came from. */
  network: 'google' | 'meta' | 'organic' | 'other' | null;
  utm: ParsedUtm;
  metaSource: 'facebook' | 'instagram' | null;
  /** Decrypted Meta campaign fields (campaign_name, campaign_group_name, …). */
  metaCampaign: Record<string, unknown> | null;
  /** Meta referrer detected but campaign couldn't be decrypted (no key / bad key). */
  metaCampaignUnavailable: boolean;
  referrerClickTimestampSeconds: number | null;
  installBeginTimestampSeconds: number | null;
  capturedAt: string; // ISO-8601
}

// ---- pure parsing (exported for tests) ---------------------------------------

/** Parse a query-string-shaped referrer into a key→value map. */
export function parseReferrerParams(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of raw.split('&')) {
    if (!part) continue;
    const eq = part.indexOf('=');
    const k = eq === -1 ? part : part.slice(0, eq);
    const v = eq === -1 ? '' : part.slice(eq + 1);
    try {
      out[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, ' '));
    } catch {
      out[k] = v; // malformed escape — keep the raw value rather than dropping it
    }
  }
  return out;
}

/** Extract the Meta encrypted payload {data, nonce} from utm_content, if any. */
export function extractMetaPayload(
  utmContent: string | null,
): { data: string; nonce: string } | null {
  if (!utmContent) return null;
  try {
    const parsed = JSON.parse(utmContent);
    const src = parsed?.source;
    if (src && typeof src.data === 'string' && typeof src.nonce === 'string') {
      return { data: src.data, nonce: src.nonce };
    }
  } catch {}
  return null;
}

function classifyMetaSource(utmSource: string | null): 'facebook' | 'instagram' | null {
  if (!utmSource) return null;
  const s = utmSource.toLowerCase();
  if (s.includes('instagram')) return 'instagram';
  if (s.includes('facebook') || s === 'fb') return 'facebook';
  return null;
}

/**
 * Parse a raw Play Install Referrer string into a normalized record.
 * `decrypt` is injected (native AES-GCM on device, a stub in tests) and is
 * only called when a Meta encrypted payload is present AND a key exists.
 */
export function parseInstallReferrer(
  raw: string,
  metaDecryptionKey: string | null,
  decrypt: (dataHex: string, nonceHex: string, keyHex: string) => string | null,
): Omit<
  InstallReferrerRecord,
  'referrerClickTimestampSeconds' | 'installBeginTimestampSeconds' | 'capturedAt'
> {
  const params = parseReferrerParams(raw);
  const utm: ParsedUtm = {
    source: params.utm_source ?? null,
    medium: params.utm_medium ?? null,
    campaign: params.utm_campaign ?? null,
    term: params.utm_term ?? null,
    content: params.utm_content ?? null,
  };

  const metaPayload = extractMetaPayload(utm.content);
  const metaSource = classifyMetaSource(utm.source);
  const isMeta = metaPayload !== null || metaSource !== null;

  let metaCampaign: Record<string, unknown> | null = null;
  let metaCampaignUnavailable = false;
  if (metaPayload) {
    if (metaDecryptionKey) {
      const plaintext = decrypt(metaPayload.data, metaPayload.nonce, metaDecryptionKey);
      if (plaintext) {
        try {
          const parsed = JSON.parse(plaintext);
          if (parsed && typeof parsed === 'object') {
            metaCampaign = parsed as Record<string, unknown>;
          } else {
            metaCampaignUnavailable = true;
          }
        } catch {
          metaCampaignUnavailable = true;
        }
      } else {
        metaCampaignUnavailable = true;
      }
    } else {
      metaCampaignUnavailable = true;
    }
  } else if (isMeta) {
    // Source says Meta but there is no encrypted payload to decrypt.
    metaCampaignUnavailable = true;
  }

  let network: InstallReferrerRecord['network'];
  if (isMeta) {
    network = 'meta';
  } else if (
    (utm.source ?? '').toLowerCase() === 'google-play' &&
    (utm.medium ?? '').toLowerCase() === 'organic'
  ) {
    network = 'organic';
  } else if (utm.source || utm.campaign) {
    // Plain UTM referrer — Google Ads campaigns land here (utm_source=google).
    network = 'google';
  } else {
    network = 'other';
  }

  return {
    status: 'captured',
    raw,
    network,
    utm,
    metaSource: metaSource ?? (metaPayload ? 'facebook' : null),
    metaCampaign,
    metaCampaignUnavailable,
  };
}

/** Short human-readable campaign label for the Settings → Debug display. */
export function describeCampaign(rec: InstallReferrerRecord | null): string {
  if (!rec) return 'not captured yet';
  if (rec.status === 'unavailable') return 'n/a (no Play referrer on this platform)';
  if (rec.status === 'absent') return 'none (no referrer)';
  if (rec.network === 'meta') {
    const name =
      (rec.metaCampaign?.campaign_name as string | undefined) ??
      (rec.metaCampaign?.campaign_group_name as string | undefined);
    const src = rec.metaSource ?? 'meta';
    if (name) return `${src}: ${name}`;
    return `${src}: campaign unavailable${rec.metaCampaignUnavailable ? ' (no decryption key)' : ''}`;
  }
  if (rec.network === 'organic') return 'organic (Play Store)';
  if (rec.utm.campaign || rec.utm.source) {
    return [rec.utm.source, rec.utm.campaign].filter(Boolean).join(' / ');
  }
  return rec.raw ? rec.raw.slice(0, 80) : 'none';
}

// ---- key access ---------------------------------------------------------------

function getMetaDecryptionKey(): string | null {
  const key = process.env.EXPO_PUBLIC_META_INSTALL_REFERRER_DECRYPTION_KEY;
  return key && key.trim().length > 0 ? key.trim() : null;
}

// ---- capture-once -------------------------------------------------------------

function makeRecord(
  status: InstallReferrerRecord['status'],
): InstallReferrerRecord {
  return {
    status,
    raw: null,
    network: null,
    utm: { source: null, medium: null, campaign: null, term: null, content: null },
    metaSource: null,
    metaCampaign: null,
    metaCampaignUnavailable: false,
    referrerClickTimestampSeconds: null,
    installBeginTimestampSeconds: null,
    capturedAt: new Date().toISOString(),
  };
}

async function readStored(): Promise<InstallReferrerRecord | null> {
  try {
    const raw = await AsyncStorage.getItem(REFERRER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && typeof parsed.status === 'string') {
      return parsed as InstallReferrerRecord;
    }
  } catch {}
  return null;
}

async function persist(rec: InstallReferrerRecord): Promise<void> {
  try {
    await AsyncStorage.setItem(REFERRER_KEY, JSON.stringify(rec));
  } catch {}
}

/** Read-only accessor for the stored record (Settings display). */
export async function getStoredInstallReferrer(): Promise<InstallReferrerRecord | null> {
  return readStored();
}

let capturePromise: Promise<InstallReferrerRecord> | null = null;

/**
 * Capture the install referrer exactly once per install. Subsequent calls
 * (and launches) return the persisted record. If a Meta referrer was stored
 * with the campaign undecrypted and a decryption key is available now (e.g.
 * app updated to a build that ships the key), decryption is retried in place.
 * Never throws; never blocks first launch (callers fire-and-forget).
 */
export function captureInstallReferrerOnce(): Promise<InstallReferrerRecord> {
  if (capturePromise) return capturePromise;
  capturePromise = (async (): Promise<InstallReferrerRecord> => {
    try {
      const stored = await readStored();
      if (stored) {
        // Late-arriving decryption key: upgrade the stored record in place.
        const key = getMetaDecryptionKey();
        if (stored.metaCampaignUnavailable && !stored.metaCampaign && stored.raw && key) {
          const reparsed = parseInstallReferrer(stored.raw, key, decryptMetaReferrerNative);
          if (reparsed.metaCampaign) {
            const upgraded: InstallReferrerRecord = { ...stored, ...reparsed };
            await persist(upgraded);
            appLog('AD_TRACK', 'referrer: meta campaign decrypted on retry');
            return upgraded;
          }
        }
        return stored;
      }

      if (Platform.OS !== 'android') {
        const rec = makeRecord('unavailable');
        await persist(rec);
        return rec;
      }

      const details = await getNativeInstallReferrer();
      if (!details || !details.installReferrer) {
        // Sideload / Expo Go / Play had nothing for us.
        const rec = makeRecord('absent');
        await persist(rec);
        appLog('AD_TRACK', 'referrer: absent (no Play referrer)');
        return rec;
      }

      const parsed = parseInstallReferrer(
        details.installReferrer,
        getMetaDecryptionKey(),
        decryptMetaReferrerNative,
      );
      const rec: InstallReferrerRecord = {
        ...parsed,
        referrerClickTimestampSeconds: details.referrerClickTimestampSeconds ?? null,
        installBeginTimestampSeconds: details.installBeginTimestampSeconds ?? null,
        capturedAt: new Date().toISOString(),
      };
      await persist(rec);
      appLog(
        'AD_TRACK',
        `referrer: captured network=${rec.network} campaign=${describeCampaign(rec)}`,
      );
      return rec;
    } catch (e) {
      try {
        appLog('AD_TRACK', `referrer capture error: ${String(e).slice(0, 120)}`);
      } catch {}
      // Do NOT persist on unexpected failure — a later launch can retry.
      capturePromise = null;
      return makeRecord('absent');
    }
  })();
  return capturePromise;
}
