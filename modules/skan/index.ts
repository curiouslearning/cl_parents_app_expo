import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';

// JS side of the local `skan` Expo module (see ios/SkanModule.swift).
// SKAdNetwork postbacks are Apple's aggregated, identifier-free attribution
// channel — the app uses them INSTEAD of the IDFA (no ATT prompt anywhere).

export type SkanCoarseValue = 'low' | 'medium' | 'high';

interface SkanNativeModule {
  updateConversionValue(fine: number, coarse: string, lockWindow: boolean): Promise<boolean>;
}

const NativeSkan = requireOptionalNativeModule<SkanNativeModule>('Skan');

export const isAvailable: boolean = Platform.OS === 'ios' && NativeSkan != null;

/**
 * Update the SKAdNetwork postback conversion value. No-op (resolves false)
 * on Android / web / Expo Go. Throws only when the native update itself
 * fails on iOS — callers are expected to catch.
 */
export async function updateConversionValue(
  fine: number,
  coarse: SkanCoarseValue = 'low',
  lockWindow = false,
): Promise<boolean> {
  if (!isAvailable || !NativeSkan) return false;
  return NativeSkan.updateConversionValue(fine, coarse, lockWindow);
}
