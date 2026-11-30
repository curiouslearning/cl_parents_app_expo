// World Bank study build variant (DEVSPEC §15.0, §17A).
//
// A study build (made from the `study/world-bank` branch) injects its variant
// into `expo.extra.study` at build time. In this repository two things depend
// on it: the reporting target (`isStudyBuild()`, §15.0) and the UI locale
// (`getStudyVariant()`, §17A). An ordinary build has no `extra.study`.

import Constants from 'expo-constants';

export interface StudyVariant {
  /** Internal langCode, also the UI string locale (lib/i18n). */
  lang: string;
  package: string;
  appName: string;
  /** Manifest selector baked as PRIMARY for this variant. */
  manifest: string;
  /** ISO-3166 alpha-2 study country (NG | BD | SN). */
  country: string;
  /** E.164 dial code for the study country, e.g. "+234" (nothing here reads it). */
  dialCode: string;
  bcp47: string;
  /** Study identifier expected in the Play referrer (`cr_study`). */
  studyId: string;
}

let cached: StudyVariant | null | undefined;

export function getStudyVariant(): StudyVariant | null {
  if (cached !== undefined) return cached;
  const extra = (Constants.expoConfig?.extra ?? {}) as { study?: unknown };
  const s = extra.study as Partial<StudyVariant> | undefined;
  cached =
    s && typeof s.lang === 'string' && typeof s.package === 'string'
      ? (s as StudyVariant)
      : null;
  return cached;
}

export function isStudyBuild(): boolean {
  return getStudyVariant() !== null;
}

/**
 * Parent-facing label for the study language ("English", "Hausa", …), used
 * where the app would otherwise show a curated manifest's internal name
 * (e.g. "WB online study Nov 2026 - English") as the language.
 */
export function studyLanguageLabel(): string | null {
  const v = getStudyVariant();
  if (!v) return null;
  const parts = v.appName.split(' - ');
  return parts.length > 1 ? parts[parts.length - 1].trim() : v.appName;
}

/** Test seam: override the resolved variant (jest only). */
export function __setStudyVariantForTests(v: StudyVariant | null | undefined): void {
  cached = v;
}
