import type { IconArtifact, WebApp } from './types';

type IconBearingApp = Partial<Pick<WebApp, 'appIconUrl' | 'iconArtifact'>> & {
  // Accept transitional publisher field names while static artifacts roll out.
  icon?: Partial<IconArtifact>;
  appIconSize?: number;
  appIconMd5?: string;
  appIconSha256?: string;
  appIconIdentity?: string;
};

function canonicalUrlIdentity(url: string): string {
  if (!url) return '';
  try {
    const parsed = new URL(url, 'https://manifest.invalid');
    return parsed.pathname;
  } catch {
    return url;
  }
}

/** Normalize current and transitional manifest icon descriptors. */
export function iconArtifactFor(app: IconBearingApp): IconArtifact | null {
  const supplied = app.iconArtifact ?? app.icon;
  const url = supplied?.url || app.appIconUrl || '';
  if (!url) return null;
  const size = supplied?.size ?? app.appIconSize ?? 0;
  const md5 = supplied?.md5 ?? app.appIconMd5;
  const sha256 = supplied?.sha256 ?? app.appIconSha256;
  const identity =
    supplied?.identity ||
    app.appIconIdentity ||
    [
      canonicalUrlIdentity(url),
      size,
      (md5 || sha256 || '').toLowerCase(),
    ].join(':');
  return {
    identity,
    url,
    size,
    ...(md5 ? { md5 } : {}),
    ...(sha256 ? { sha256 } : {}),
    ...(supplied?.bundledPath ? { bundledPath: supplied.bundledPath } : {}),
  };
}

/**
 * Return only integrity-bearing descriptors that can participate in the
 * required manifest lifecycle. A legacy appIconUrl by itself is deliberately
 * excluded: upgrades must keep its existing game install usable offline, but
 * must not claim that an independently cached image is manifest content.
 */
export function requiredIconArtifactFor(
  app: IconBearingApp,
): IconArtifact | null {
  const hasExplicitDescriptor = !!(app.iconArtifact ?? app.icon);
  const hasTransitionalDescriptor =
    Number.isFinite(app.appIconSize) &&
    (app.appIconSize ?? 0) > 0 &&
    !!(app.appIconMd5 || app.appIconSha256);
  if (!hasExplicitDescriptor && !hasTransitionalDescriptor) return null;
  const icon = iconArtifactFor(app);
  if (
    !icon ||
    !icon.identity ||
    !icon.url ||
    !Number.isFinite(icon.size) ||
    icon.size <= 0 ||
    !(icon.md5 || icon.sha256)
  ) {
    return null;
  }
  return icon;
}

export function iconArtifactSignature(
  app: IconBearingApp,
): string {
  const icon = requiredIconArtifactFor(app);
  if (!icon) return '';
  return [
    icon.identity,
    icon.size,
    icon.md5?.toLowerCase() || '',
    icon.sha256?.toLowerCase() || '',
  ].join(':');
}