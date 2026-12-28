import * as Linking from 'expo-linking';
import { deepLinkRoute } from '@/lib/deepLinkRoutes';

/**
 * Every system link opens the profile screen ("/"), with one exception: when
 * the app is already running and the link names a known screen,
 * `DeepLinkRouter` (app/_layout.tsx) opens that screen. Null tells
 * Expo Router to do nothing, or it would open "/" on top (issue #102).
 */
export function redirectSystemPath({
  path,
  initial,
}: { path: string; initial: boolean }) {
  if (initial) return '/';
  try {
    return deepLinkRoute(Linking.parse(path)) ? null : '/';
  } catch {
    return '/';
  }
}
