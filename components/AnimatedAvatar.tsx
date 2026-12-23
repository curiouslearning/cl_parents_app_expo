// Animated Rive avatar for the home/profile screen.
//
// Renders the child's chosen avatar as a live Rive animation (ambient
// breathing/blinking plus a `mood` control with Neutral / Excited /
// Impatient / Sleepy states, exposed via Rive data binding on a ViewModel).
//
// rive-react-native is a native module, so it is unavailable in Expo Go and
// on web, and its library does not load below Android 10 (lib/riveSupport.ts). We detect that at runtime (view manager lookup, never a render-time
// crash) and fall back to the existing static PNG. Only the selected
// avatar's .riv file is instantiated; the selection grid stays static.

import React, { useEffect, useState } from 'react';
import { Platform, StyleProp, UIManager, ViewStyle } from 'react-native';
import { Image } from 'expo-image';

import { osSupportsRive } from '@/lib/riveSupport';

export type AvatarMood = 'Neutral' | 'Excited' | 'Impatient' | 'Sleepy';

// Geoff's input mapping for the .riv files: mood as a number 0–3.
const MOOD_TO_NUMBER: Record<AvatarMood, number> = {
  Neutral: 0,
  Excited: 1,
  Impatient: 2,
  Sleepy: 3,
};

interface AnimatedAvatarProps {
  /** Bundled .riv asset (require() module id), or null if none mapped. */
  rivSource: number | null;
  /** Static PNG fallback (require() module id), or null. */
  staticSource: number | null;
  /** Target mood. The avatar starts Neutral and transitions after a delay. */
  mood: AvatarMood;
  /** Delay (ms) before switching from Neutral to `mood`. */
  moodDelayMs?: number;
  /**
   * Visual zoom applied to the Rive view only (not the static fallback).
   * The .riv artboards have built-in padding around the character, so a
   * scale > 1 makes the animated avatar fill its container the way the
   * static PNGs do. The parent should clip overflow.
   */
  riveScale?: number;
  /**
   * Developer diagnostics: called with a live status line — the bound
   * `mood` value read back from the .riv ViewModel plus any native Rive
   * error. Also disables the internal mood writes when `moodOverride`
   * is set so a manual value can be tested in isolation.
   */
  onDebugInfo?: (info: string) => void;
  /** Force a specific mood (bypasses the Neutral-then-mood sequence). */
  moodOverride?: AvatarMood | null;
  /** State machine name inside the .riv (e.g. "SM-Dog"), for input writes. */
  stateMachineName?: string | null;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

// One-time runtime check: is the Rive native view registered? (False in
// Expo Go and on web; true in dev/release builds that include the module.)
let riveAvailable: boolean | null = null;
function isRiveAvailable(): boolean {
  if (riveAvailable !== null) return riveAvailable;
  if (!osSupportsRive(Platform.OS, Platform.Version)) {
    riveAvailable = false;
    return false;
  }
  try {
    const config = UIManager.getViewManagerConfig?.('RiveReactNativeView');
    riveAvailable = config != null;
  } catch {
    riveAvailable = false;
  }
  return riveAvailable;
}

// Lazy-load the module only when the native view exists, so Expo Go never
// evaluates rive-react-native's native bindings.
let riveModule: typeof import('rive-react-native') | null = null;
function getRiveModule() {
  if (riveModule) return riveModule;
  try {
    riveModule = require('rive-react-native');
  } catch {
    riveAvailable = false;
    riveModule = null;
  }
  return riveModule;
}

function RiveAvatar({
  rivSource,
  mood,
  moodDelayMs,
  riveScale,
  onDebugInfo,
  moodOverride,
  stateMachineName,
  style,
  testID,
}: {
  rivSource: number;
  mood: AvatarMood;
  moodDelayMs: number;
  riveScale: number;
  onDebugInfo?: (info: string) => void;
  moodOverride?: AvatarMood | null;
  stateMachineName?: string | null;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const rive = getRiveModule()!;
  const Rive = rive.default;
  const { useRive, useRiveNumber, BindByIndex, Fit } = rive;
  const [setRiveRef, riveRef] = useRive();
  // The .riv files carry a ViewModel property named `mood`. Reading it as an
  // enum failed on-device ("DataBindingError Property not found: mood") —
  // per Geoff's input mapping the mood is a NUMBER (0 Neutral / 1 Excited /
  // 2 Impatient / 3 Sleepy), so we bind it as a number property. As a
  // belt-and-braces we also write the state machine input `mood` directly
  // (setInputState) using the file's state machine name (SM-<Artboard>).
  const [boundMood, setMoodNumber] = useRiveNumber(riveRef, 'mood');
  // Start Neutral, then transition to the computed mood after a beat.
  const [applied, setApplied] = useState(false);
  const [riveError, setRiveError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setApplied(true), moodDelayMs);
    return () => clearTimeout(t);
  }, [moodDelayMs]);

  useEffect(() => {
    if (!riveRef) return;
    const target = moodOverride ?? (applied ? mood : 'Neutral');
    const targetNumber = MOOD_TO_NUMBER[target];
    // Native writes are fire-and-forget: if one lands before the data
    // binding has attached, it is silently dropped and never retried.
    // Re-assert the target a few times so a dropped early write cannot
    // leave the avatar stuck in Neutral.
    //
    // NOTE: do NOT call riveRef.setInputState() here as a fallback. If the
    // state machine has no input with that name, the Android runtime can
    // throw later on the render thread (during advance), which crashes the
    // whole app outside the onError path. These files expose mood via data
    // binding only, so the VM property write below is the correct channel.
    const write = () => {
      setMoodNumber(targetNumber);
    };
    write();
    const timers = [250, 750, 1500, 3000].map((ms) => setTimeout(write, ms));
    return () => timers.forEach(clearTimeout);
  }, [riveRef, applied, mood, moodOverride, setMoodNumber, stateMachineName]);

  // Live diagnostics: what the ViewModel says the mood is right now, vs.
  // what we are trying to write. `bound=undefined` means the property
  // listener never attached (wrong property name/type or no data binding).
  useEffect(() => {
    if (!onDebugInfo) return;
    const target = moodOverride ?? (applied ? mood : 'Neutral');
    onDebugInfo(
      `target=${target}(${MOOD_TO_NUMBER[target]}) sm=${stateMachineName ?? 'n/a'} bound=${boundMood ?? 'undefined'}${riveError ? ` err=${riveError}` : ''}`,
    );
  }, [onDebugInfo, boundMood, mood, moodOverride, applied, riveError, stateMachineName]);

  return (
    <Rive
      ref={setRiveRef}
      source={rivSource}
      autoplay
      // NOTE: deliberately NOT passing stateMachineName to the view. Forcing
      // a state machine by name crashes the app at load if the name doesn't
      // exactly match the file (native throw outside the onError path).
      // Autoplay picks the file's default state machine, which is correct.
      // stateMachineName is still used for the safe setInputState writes.
      fit={Fit.Cover}
      dataBinding={BindByIndex(0)}
      onError={(e: { type?: string; message?: string }) => {
        setRiveError(`${e?.type ?? ''} ${e?.message ?? ''}`.trim() || 'unknown');
      }}
      style={[style, { transform: [{ scale: riveScale }] }] as unknown as ViewStyle}
      testID={testID}
    />
  );
}

export default function AnimatedAvatar({
  rivSource,
  staticSource,
  mood,
  moodDelayMs = 1200,
  riveScale = 1,
  onDebugInfo,
  moodOverride,
  stateMachineName,
  style,
  testID,
}: AnimatedAvatarProps) {
  const canAnimate = rivSource != null && isRiveAvailable() && getRiveModule() != null;

  useEffect(() => {
    if (!canAnimate && onDebugInfo) {
      onDebugInfo(
        rivSource == null
          ? 'no .riv mapped for this avatar'
          : 'rive native module unavailable (Expo Go / web / below Android 10) — static fallback',
      );
    }
  }, [canAnimate, onDebugInfo, rivSource]);

  if (!canAnimate) {
    if (!staticSource) return null;
    return (
      <Image source={staticSource} style={style as any} contentFit="contain" testID={testID} />
    );
  }

  return (
    <RiveAvatar
      rivSource={rivSource}
      mood={mood}
      moodDelayMs={moodDelayMs}
      riveScale={riveScale}
      onDebugInfo={onDebugInfo}
      moodOverride={moodOverride}
      stateMachineName={stateMachineName}
      style={style}
      testID={testID}
    />
  );
}
