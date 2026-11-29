// First-run onboarding journey (PRD R-17, DEVSPEC §5, UISPEC S1.2).
//
// One screen: choose the first child's avatar. The language is settled before
// this component mounts (app/onboarding.tsx): either the build presets it or
// the parent picks it on the language screen. The reminder screen went with
// push notifications (features doc P36).
//
// A manifest-supplied onboarding activity (features doc P34) would play
// before this screen; nothing here depends on what came before it.
import React, { useEffect, useState } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Colors from '@/constants/colors';
import { useAppContext } from '@/lib/AppContext';
import { AVATARS } from '@/lib/avatars';
import { t } from '@/lib/i18n';
import ChooseAvatarPanel from '@/components/ChooseAvatarPanel';

/** Journey screens in order; the slug is what `onboarding_level` reports. */
export const JOURNEY_STEPS = ['avatar'] as const;
export type JourneyStep = (typeof JOURNEY_STEPS)[number];

interface OnboardingJourneyProps {
  /** Called once the avatar is chosen. */
  onFinish: () => void;
}

export default function OnboardingJourney({ onFinish }: OnboardingJourneyProps) {
  const insets = useSafeAreaInsets();
  const { setChildAvatar, persistOnboardingLevel } = useAppContext();
  const [avatarSel, setAvatarSel] = useState<string | null>(null);

  useEffect(() => {
    // persist (ref + storage) rather than setState: this must not re-render
    // every AppContext consumer.
    persistOnboardingLevel('avatar');
  }, [persistOnboardingLevel]);

  const handleReady = async () => {
    if (avatarSel) await setChildAvatar(avatarSel);
    onFinish();
  };

  // Web-only insets (native handled by the safe-area insets).
  const topPad = Platform.OS === 'web' ? 67 : insets.top;
  const bottomPad = Platform.OS === 'web' ? 34 : insets.bottom;

  return (
    <View style={styles.root}>
      <StatusBar style="dark" />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingTop: topPad + 10, paddingBottom: bottomPad + 20 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <ChooseAvatarPanel
          avatars={AVATARS}
          selectedId={avatarSel}
          onSelect={setAvatarSel}
          onConfirm={handleReady}
          confirmLabel={t('avatar.ready')}
          confirmIcon={<Ionicons name="play" size={20} color={Colors.onPrimary} style={{ marginRight: 4 }} />}
        />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.card },
  scroll: { flex: 1 },
  scrollContent: { flexGrow: 1, paddingHorizontal: 22 },
});
