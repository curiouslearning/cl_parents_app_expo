// Minimal UI string table (DEVSPEC §18A.3).
//
// `strings/en.json` is the source of truth for every parent-facing string on
// the screens that ship in a World Bank study build; the other files are the
// six study languages, drafted for review by the study team
// (docs/study/translations/). Locale selection is build-time: a study build
// uses its variant's langCode, every other build uses English. There is no
// device-locale lookup — the app's content language and UI language must
// agree, and both are baked into the APK.
//
// Keys are dotted (`section.name`); `{param}` placeholders are substituted
// from the second argument. Plurals use `key_one` / `key_other` via `tn()`.
// A missing key falls back to English, then to the key itself, so a
// half-translated table never crashes a screen.

import { getStudyVariant } from '../study';

type Table = Record<string, string>;

const TABLES: Record<string, Table> = {
  en: require('./strings/en.json'),
  englishwestafrican: require('./strings/englishwestafrican.json'),
  igbo: require('./strings/igbo.json'),
  hausa: require('./strings/hausa.json'),
  yoruba: require('./strings/yoruba.json'),
  bangla: require('./strings/bangla.json'),
  french: require('./strings/french.json'),
};

export const SUPPORTED_LOCALES = Object.keys(TABLES);

let override: string | null = null;

/** Active UI locale: the study variant's langCode, else 'en'. */
export function getLocale(): string {
  if (override) return override;
  const v = getStudyVariant();
  return v && TABLES[v.lang] ? v.lang : 'en';
}

/** Test seam / preview: force a locale (null restores the default). */
export function setLocaleOverride(locale: string | null): void {
  override = locale && TABLES[locale] ? locale : null;
}

function interpolate(s: string, params?: Record<string, string | number>): string {
  if (!params) return s;
  return s.replace(/\{(\w+)\}/g, (m, k) =>
    Object.prototype.hasOwnProperty.call(params, k) ? String(params[k]) : m,
  );
}

function lookup(key: string): string | undefined {
  const loc = getLocale();
  const hit = TABLES[loc]?.[key];
  if (typeof hit === 'string' && hit.length > 0) return hit;
  const en = TABLES.en[key];
  return typeof en === 'string' ? en : undefined;
}

/** Translate `key`, substituting `{param}` placeholders. */
export function t(key: string, params?: Record<string, string | number>): string {
  const s = lookup(key);
  return interpolate(s ?? key, params);
}

/** Plural-aware translate: picks `key_one` for n === 1, else `key_other`. */
export function tn(
  key: string,
  n: number,
  params?: Record<string, string | number>,
): string {
  const suffix = n === 1 ? '_one' : '_other';
  const s = lookup(`${key}${suffix}`) ?? lookup(key);
  return interpolate(s ?? key, { n, ...(params ?? {}) });
}

/** Every key in the English table (used by the translation export + tests). */
export function allKeys(): string[] {
  return Object.keys(TABLES.en);
}

/** Keys missing or empty in `locale` relative to English. */
export function missingKeys(locale: string): string[] {
  const table = TABLES[locale] ?? {};
  return allKeys().filter((k) => !(typeof table[k] === 'string' && table[k].length > 0));
}
