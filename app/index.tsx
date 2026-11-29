import React, { useCallback, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  Pressable,
  Platform,
} from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as ScreenOrientation from 'expo-screen-orientation';
import Colors from '@/constants/colors';
import { t } from '@/lib/i18n';
import { useAppContext } from '@/lib/AppContext';
import { getAvatarSource, getAvatarRiv, getAvatarStateMachine } from '@/lib/avatars';
import AnimatedAvatar, { AvatarMood } from '@/components/AnimatedAvatar';
import { Fonts } from '@/constants/theme';
import { childName } from '@/lib/childProfiles';

const MOOD_TO_RIVE: Record<'excited' | 'impatient' | 'sleepy', AvatarMood> = {
  excited: 'Excited',
  impatient: 'Impatient',
  sleepy: 'Sleepy',
};

const BUTTON_SIZE = 148;

export default function ProfileScreen() {
  const insets = useSafeAreaInsets();
  const {
    isOnboarded,
    isLoading,
    childAvatarId,
    avatarMood,
    childProfiles,
    childMoodById,
    selectChild,
  } = useAppContext();
  // Two to four children: a two-by-two grid of live avatars (UISPEC S2).
  const showChildGrid = childProfiles.length >= 2;
  const anyChildNamed = childProfiles.some((c) => !!childName(c));

  const avatarSource = childAvatarId ? getAvatarSource(childAvatarId) : null;
  const avatarRiv = childAvatarId ? getAvatarRiv(childAvatarId) : null;
  const avatarStateMachine = childAvatarId ? getAvatarStateMachine(childAvatarId) : null;

  // Remount the animated avatar every time this screen regains focus so the
  // child always sees the Neutral → current-mood transition play out (the
  // screen itself stays mounted underneath the navigation stack, so a plain
  // mount effect would only run once per app launch).
  const [focusKey, setFocusKey] = useState(0);
  useFocusEffect(
    useCallback(() => {
      setFocusKey((k) => k + 1);
    }, []),
  );

  // This screen is portrait-only. Normally the game WebView's unmount
  // cleanup restores portrait, but ScreenLockGuard's foreground reset
  // navigates here while the webview can stay mounted deeper in the stack —
  // leaving a landscape lock behind. Re-assert portrait whenever this
  // screen gains focus.
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS === 'web') return;
      ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
    }, []),
  );

  const webTopInset = Platform.OS === 'web' ? 67 : 0;
  const webBottomInset = Platform.OS === 'web' ? 34 : 0;

  const handleParentPress = useCallback(() => {
    if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    router.push('/parent-home');
  }, []);

  const handleChildPress = useCallback(() => {
    if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push('/home');
  }, []);

  const handleChildTilePress = useCallback(
    async (childId: string) => {
      if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      // Make the tapped child active BEFORE entering the child area so every
      // second and every game report lands on the right child.
      await selectChild(childId);
      router.push('/home');
    },
    [selectChild],
  );

  // Hard gate: never flash the profile picker before onboarding is
  // confirmed complete. OnboardingGate in _layout.tsx will redirect us
  // to /onboarding on the next tick, so we just render nothing in the
  // meantime. Covers (a) cold start before AsyncStorage hydration, and
  // (b) the brief window between mount and the gate's effect firing.
  if (isLoading || !isOnboarded) return null;

  return (
    <View
      style={[
        styles.container,
        {
          paddingTop: insets.top + webTopInset,
          paddingBottom: insets.bottom + webBottomInset,
        },
      ]}
    >
      <StatusBar style="dark" />

      <View style={styles.titleBar}>
        <Text style={styles.appTitle}>{t('app.title')}</Text>
      </View>

      <View style={styles.parentSection}>
        <Pressable
          style={({ pressed }) => [
            styles.roundButton,
            styles.parentButton,
            pressed && styles.pressed,
          ]}
          onPress={handleParentPress}
          testID="parent-profile-button"
        >
          <Ionicons name="person" size={60} color={Colors.text} />
        </Pressable>
        <Text style={styles.roleLabel}>{t('roles.parent')}</Text>
        <Text style={styles.roleHint}>{t('roles.parentHint')}</Text>
      </View>

      <View style={styles.divider} />

      {showChildGrid ? (
        <View style={styles.childSection} testID="child-grid">
          <View style={styles.childGrid}>
            {[0, 1, 2, 3].map((slot) => {
              const child = childProfiles[slot];
              if (!child) {
                // Empty spot: blank. Children are added from Parent home.
                return (
                  <View
                    key={`empty-${slot}`}
                    style={[styles.childGridCell, anyChildNamed && styles.childGridCellNamed]}
                  />
                );
              }
              const source = child.avatarId ? getAvatarSource(child.avatarId) : null;
              const riv = child.avatarId ? getAvatarRiv(child.avatarId) : null;
              const stateMachine = child.avatarId ? getAvatarStateMachine(child.avatarId) : null;
              return (
                <Pressable
                  key={child.id}
                  style={({ pressed }) => [
                    styles.childGridCell,
                    anyChildNamed && styles.childGridCellNamed,
                    pressed && styles.pressed,
                  ]}
                  onPress={() => handleChildTilePress(child.id)}
                  accessibilityRole="button"
                  accessibilityLabel={childName(child) ?? t('children.childN', { n: slot + 1 })}
                  testID={`child-tile-${slot}`}
                >
                  {source || riv ? (
                    <AnimatedAvatar
                      key={`${child.id}-${focusKey}`}
                      rivSource={riv}
                      staticSource={source}
                      mood={MOOD_TO_RIVE[childMoodById[child.id] ?? 'sleepy']}
                      stateMachineName={stateMachine}
                      riveScale={1.8}
                      style={styles.childGridAvatar}
                    />
                  ) : (
                    <View style={[styles.childGridAvatar, styles.childGridFallback]}>
                      <Ionicons name="happy" size={52} color={Colors.white} />
                    </View>
                  )}
                  {/* A name shows only once the parent has set one (UISPEC S2). */}
                  {anyChildNamed ? (
                    <Text style={styles.childGridName} numberOfLines={1} testID={`child-name-${slot}`}>
                      {childName(child) ?? ''}
                    </Text>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
          <Text style={styles.roleLabel}>{t('roles.child')}</Text>
        </View>
      ) : (
      <View style={styles.childSection}>
        <Pressable
          style={({ pressed }) => [
            styles.roundButton,
            avatarSource || avatarRiv ? styles.childButtonPlain : styles.childButton,
            pressed && styles.pressed,
          ]}
          onPress={handleChildPress}
          testID="child-profile-button"
        >
          {avatarSource || avatarRiv ? (
            <AnimatedAvatar
              key={focusKey}
              rivSource={avatarRiv}
              staticSource={avatarSource}
              mood={
                MOOD_TO_RIVE[
                  // The one child's own play, as on the multi-child grid; the
                  // phone-wide value (which also counts parent-app time and
                  // removed children) is only a fallback before profiles load.
                  (childProfiles[0] && childMoodById[childProfiles[0].id]) ||
                    avatarMood
                ]
              }
              stateMachineName={avatarStateMachine}
              riveScale={1.8}
              style={styles.childAvatarImage}
              testID="child-avatar-animated"
            />
          ) : (
            <Ionicons name="happy" size={68} color={Colors.white} />
          )}
        </Pressable>
        <Text style={styles.roleLabel} numberOfLines={1} testID="child-profile-name">
          {childName(childProfiles[0]) ?? t('roles.child')}
        </Text>
        <Text style={styles.roleHint}>{t('roles.childHint')}</Text>
      </View>
      )}

    </View>
  );
}

const GRID_CELL = 108;

const styles = StyleSheet.create({
  childGrid: {
    width: GRID_CELL * 2 + 24,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 10,
  },
  childGridCell: {
    width: GRID_CELL,
    height: GRID_CELL,
    alignItems: 'center',
    justifyContent: 'center',
  },
  childGridCellNamed: {
    height: GRID_CELL + 26,
    justifyContent: 'flex-start',
  },
  childGridAvatar: {
    width: GRID_CELL,
    height: GRID_CELL,
  },
  childGridName: {
    width: GRID_CELL,
    textAlign: 'center',
    fontFamily: Fonts.bodySemibold,
    fontSize: 15,
    lineHeight: 22,
    color: Colors.text,
  },
  childGridFallback: {
    borderRadius: GRID_CELL / 2,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  titleBar: {
    alignItems: 'center',
    paddingVertical: 18,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderLight,
  },
  appTitle: {
    fontFamily: Fonts.heading,
    fontSize: 22,
    color: Colors.text,
    letterSpacing: 0.3,
  },
  parentSection: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    backgroundColor: Colors.card,
  },
  childSection: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    backgroundColor: Colors.accentWash,
  },
  divider: {
    height: 1,
    backgroundColor: Colors.border,
  },
  roundButton: {
    width: BUTTON_SIZE,
    height: BUTTON_SIZE,
    borderRadius: BUTTON_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 8,
  },
  parentButton: {
    // CL Teal carries ink, never white (UISPEC S8.7).
    backgroundColor: Colors.secondary,
  },
  childButton: {
    backgroundColor: Colors.primary,
    overflow: 'hidden',
  },
  // Avatar variant: no colored disc behind the character and no shadow
  // (a drop shadow on a fully transparent circle renders as a gray ring).
  childButtonPlain: {
    backgroundColor: 'transparent',
    overflow: 'hidden',
    shadowOpacity: 0,
    elevation: 0,
  },
  childAvatarImage: {
    width: BUTTON_SIZE,
    height: BUTTON_SIZE,
  },
  pressed: {
    opacity: 0.88,
    transform: [{ scale: 0.95 }],
  },
  roleLabel: {
    fontFamily: Fonts.heading,
    fontSize: 20,
    color: Colors.text,
  },
  roleHint: {
    fontFamily: Fonts.body,
    fontSize: 14,
    color: Colors.textMuted,
  },
});
