import config from '../defaultLanguages.config.json';
import {
  parsePreloadedManifestConfig,
  type PreloadedManifestConfig,
} from './bakerConfig';

// The Play build's preload config: no language in the APK. A build that carries
// its own languages bakes from another file (CR_PRELOAD_CONFIG), so what an APK
// holds is read from the bundled index, never from here.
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
