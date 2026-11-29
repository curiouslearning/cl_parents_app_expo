import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';

export interface NativeReferrerDetails {
  installReferrer: string;
  referrerClickTimestampSeconds: number;
  installBeginTimestampSeconds: number;
}

interface InstalledAppNativeModule {
  getInstallerPackageName(): string | null;
  getInstallReferrer(): Promise<NativeReferrerDetails | null>;
  decryptMetaReferrer(dataHex: string, nonceHex: string, keyHex: string): string | null;
}

const NativeInstalledApp = requireOptionalNativeModule<InstalledAppNativeModule>('InstalledApp');

export type InstallSource = 'play' | 'sideload' | 'unknown';

/**
 * Set of installer package names that indicate a Play Store install.
 * Anything else (null, system installers, file managers, browsers, adb)
 * is treated as a sideload.
 */
const PLAY_INSTALLER_PACKAGES = new Set<string>([
  'com.android.vending',
  'com.google.android.feedback',
]);

/**
 * Returns the raw installer package name, or null when unavailable.
 * Useful for debug logs / diagnostics — UI should call `getInstallSource()`.
 */
export function getInstallerPackageName(): string | null {
  if (Platform.OS !== 'android') return null;
  if (!NativeInstalledApp) return null;
  try {
    return NativeInstalledApp.getInstallerPackageName();
  } catch {
    return null;
  }
}

/**
 * Classify the install source of the running APK.
 *  - 'play'     — installed from the Play Store
 *  - 'sideload' — installed from any other Android source (QuickShare,
 *                 Files-by-Google, browser download, adb, etc.)
 *  - 'unknown'  — non-Android platform, native module unavailable, or
 *                 the OS refused to tell us
 */
export function getInstallSource(): InstallSource {
  if (Platform.OS !== 'android') return 'unknown';
  if (!NativeInstalledApp) return 'unknown';
  let installer: string | null;
  try {
    installer = NativeInstalledApp.getInstallerPackageName();
  } catch {
    return 'unknown';
  }
  if (installer && PLAY_INSTALLER_PACKAGES.has(installer)) return 'play';
  // null installer or any other package name (file managers, browsers,
  // QuickShare, adb) — treat as sideload.
  return 'sideload';
}

/**
 * Read the Play Install Referrer (Android only). Resolves to null on any
 * other platform, in Expo Go, or when the referrer is unavailable (sideload,
 * old Play Store, service error). Never throws.
 */
export async function getNativeInstallReferrer(): Promise<NativeReferrerDetails | null> {
  if (Platform.OS !== 'android') return null;
  if (!NativeInstalledApp || typeof NativeInstalledApp.getInstallReferrer !== 'function') {
    return null;
  }
  try {
    return await NativeInstalledApp.getInstallReferrer();
  } catch {
    return null;
  }
}

/**
 * Decrypt a Meta (Facebook/Instagram) encrypted referrer payload with the
 * app's Install Referrer Decryption Key (AES-256-GCM, all args hex).
 * Returns the decrypted JSON string, or null when unavailable or on failure.
 */
export function decryptMetaReferrerNative(
  dataHex: string,
  nonceHex: string,
  keyHex: string,
): string | null {
  if (Platform.OS !== 'android') return null;
  if (!NativeInstalledApp || typeof NativeInstalledApp.decryptMetaReferrer !== 'function') {
    return null;
  }
  try {
    return NativeInstalledApp.decryptMetaReferrer(dataHex, nonceHex, keyHex);
  } catch {
    return null;
  }
}

export const isAvailable: boolean = NativeInstalledApp != null;
