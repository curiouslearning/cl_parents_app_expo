// Launch parameters that tell a game which child is playing (DEVSPEC §10.4,
// game developer spec §2i).
//
//   cr_child_id=<id>     the active child; the game keeps saved state per id
//   cr_legacy_owner=1    only for the device's first child: that child adopts
//                        save data written before per-child storage existed
//
// `cr_user_id` (the device id) is added elsewhere and is unchanged.

export interface ChildLaunch {
  childId: string;
  legacyOwner: boolean;
}

function stripParam(query: string, name: string): string {
  return query
    .split('&')
    .filter((part) => part !== '' && part.split('=')[0] !== name)
    .join('&');
}

/**
 * Add (or replace) the child launch parameters on a game URI. Works on plain
 * strings so it is safe for `file://` and `file:///android_asset/` URIs, where
 * React Native's `URL` is unreliable. A `#fragment` is preserved.
 */
export function withChildLaunchParams(uri: string, child: ChildLaunch | null | undefined): string {
  if (!uri || !child || !child.childId) return uri;
  const hashAt = uri.indexOf('#');
  const hash = hashAt >= 0 ? uri.slice(hashAt) : '';
  const base = hashAt >= 0 ? uri.slice(0, hashAt) : uri;
  const qAt = base.indexOf('?');
  const path = qAt >= 0 ? base.slice(0, qAt) : base;
  let query = qAt >= 0 ? base.slice(qAt + 1) : '';
  query = stripParam(stripParam(query, 'cr_child_id'), 'cr_legacy_owner');
  const extra = [`cr_child_id=${encodeURIComponent(child.childId)}`];
  if (child.legacyOwner) extra.push('cr_legacy_owner=1');
  const next = [query, ...extra].filter((p) => p !== '').join('&');
  return `${path}?${next}${hash}`;
}
