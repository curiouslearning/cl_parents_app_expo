// Add-a-child flow (UISPEC S5.1, PRD R-22): the onboarding journey's Choose
// Avatar screen, shown full-screen from Parent home, offering only the avatars
// no child on this device is using. Nothing else is asked about the child.

import React, { useEffect, useMemo, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AVATARS } from '@/lib/avatars';
import { t } from '@/lib/i18n';
import ChooseAvatarPanel from '@/components/ChooseAvatarPanel';
import Colors from '@/constants/colors';

interface Props {
  visible: boolean;
  /** Avatar ids already used by a child on this device. */
  takenAvatarIds: (string | null)[];
  onCancel: () => void;
  onConfirm: (avatarId: string) => void;
}

export default function AddChildModal({ visible, takenAvatarIds, onCancel, onConfirm }: Props) {
  const insets = useSafeAreaInsets();
  const [selected, setSelected] = useState<string | null>(null);

  const avatars = useMemo(() => {
    const taken = new Set(takenAvatarIds);
    return AVATARS.filter((a) => !taken.has(a.id));
  }, [takenAvatarIds]);

  // Fresh selection each time the screen opens.
  useEffect(() => {
    if (visible) setSelected(null);
  }, [visible]);

  const close = onCancel;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={close}>
      <View
        style={[
          styles.root,
          { paddingTop: insets.top + (Platform.OS === 'web' ? 67 : 0) },
        ]}
        testID="add-child-screen"
      >
        <Pressable
          onPress={close}
          hitSlop={12}
          style={({ pressed }) => [styles.backBtn, pressed && { opacity: 0.6 }]}
          accessibilityRole="button"
          accessibilityLabel={t('children.cancelAdd')}
          testID="add-child-back"
        >
          <Ionicons name="chevron-back" size={24} color={Colors.text} />
        </Pressable>
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 20 }]}
          showsVerticalScrollIndicator={false}
        >
          <ChooseAvatarPanel
            avatars={avatars}
            selectedId={selected}
            onSelect={setSelected}
            onConfirm={() => {
              if (!selected) return;
              onConfirm(selected);
            }}
            confirmLabel={t('children.addConfirm')}
            confirmIcon={<Ionicons name="add" size={22} color={Colors.onPrimary} style={{ marginRight: 4 }} />}
          />
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.card },
  backBtn: { paddingHorizontal: 16, paddingVertical: 10, alignSelf: 'flex-start' },
  scroll: { flex: 1 },
  scrollContent: { flexGrow: 1, paddingHorizontal: 22 },
});
