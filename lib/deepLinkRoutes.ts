// Links that open a known screen, such as `curiouslearningparent://settings`
// (DEVSPEC §4, UISPEC S0.2).
//
// Pure, so the rule can be tested without React. Used by `DeepLinkRouter` in
// app/_layout.tsx, which opens the screen, and by app/+native-intent.tsx,
// which keeps Expo Router from opening "/" over it.

/** Top-level screens a link may open directly. */
const DEEP_LINKABLE_ROUTES = new Set(['home', 'settings', 'parent-home', 'onboarding']);

/**
 * The route a parsed link opens (`/settings`), or null when it names no known
 * screen. In a custom-scheme link the screen is the host
 * (`curiouslearningparent://settings`) or the path
 * (`curiouslearningparent:///settings`).
 */
export function deepLinkRoute(link: {
  hostname: string | null;
  path: string | null;
}): string | null {
  const target = [link.hostname, link.path]
    .filter((part): part is string => !!part && part !== '/')
    .join('/')
    .replace(/^\/+|\/+$/g, '');
  return DEEP_LINKABLE_ROUTES.has(target.split('/')[0]) ? `/${target}` : null;
}
