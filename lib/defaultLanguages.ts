import config from '../defaultLanguages.config.json';
import {
  parsePreloadedManifestConfig,
  type PreloadedManifestConfig,
} from './bakerConfig';

// The build now declares manifest roles, not display-language defaults. The
// baker resolves selectors and writes exact id/source/role metadata into the
// bundled index; runtime slot hydration trusts that resolved APK metadata.
export const preloadedManifestConfig: PreloadedManifestConfig =
  parsePreloadedManifestConfig(config);

/**
 * Match a raw language string (e.g. from a deep link's `?lang=` param)
 * against the manifest's language list, case-insensitively and ignoring
 * surrounding whitespace. Returns the canonical manifest spelling, or null
 * when there's no match.
 */
export function matchAvailableLanguage(
  raw: string | null | undefined,
  availableLanguages: string[],
): string | null {
  if (typeof raw !== 'string') return null;
  const needle = raw.trim().toLowerCase();
  if (!needle) return null;
  return (
    availableLanguages.find((l) => l.trim().toLowerCase() === needle) ?? null
  );
}
