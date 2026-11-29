// The "Choose an avatar" screen body, shared by the onboarding journey's last
// screen (first child) and the add-a-child flow on Parent home (UISPEC S1.2
// S5.1). The caller owns the selection and what the confirm button does; this
// component only lays the screen out. There is no read-aloud here any more
// (features doc P2, P36).

import React from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { Avatar } from '@/lib/avatars';
import Colors from '@/constants/colors';
import { t } from '@/lib/i18n';
import { Fonts } from '@/constants/theme';

export interface ChooseAvatarPanelProps {
  /** Avatars to offer. Add-a-child passes only the ones no child uses. */
  avatars: Avatar[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onConfirm: () => void;
  confirmLabel: string;
  confirmIcon?: React.ReactNode;
}

export default function ChooseAvatarPanel({
  avatars,
  selectedId,
  onSelect,
  onConfirm,
  confirmLabel,
  confirmIcon,
}: ChooseAvatarPanelProps) {
  return (
    <View style={styles.screen}>
      <Text style={styles.h2} testID="avatar-heading">
        {t('avatar.title')}
      </Text>
      <Text style={[styles.body, { marginBottom: 10 }]}>{t('avatar.body')}</Text>

      <View style={styles.avatarGrid}>
        {avatars.map((a) => {
          const sel = selectedId === a.id;
          return (
            <TouchableOpacity
              key={a.id}
              testID={`avatar-${a.id}-choose`}
              activeOpacity={0.85}
              onPress={() => onSelect(a.id)}
              style={[
                styles.avatarBtn,
                {
                  backgroundColor: sel ? Colors.primaryWash : Colors.card,
                  borderColor: sel ? Colors.primary : 'transparent',
                  transform: [{ scale: sel ? 1.05 : 1 }],
                },
              ]}
            >
              <Image source={a.source} style={styles.avatarImg} resizeMode="contain" />
            </TouchableOpacity>
          );
        })}
        {/* Keep a short last row left-aligned under space-between. */}
        {avatars.length % 3 === 2 ? <View style={styles.avatarFiller} /> : null}
      </View>

      <View style={styles.spacer} />
      {selectedId ? (
        <TouchableOpacity
          testID="avatar-ready-btn"
          activeOpacity={0.85}
          onPress={onConfirm}
          style={styles.primaryBtn}
        >
          {confirmIcon}
          <Text style={styles.primaryBtnText}>{confirmLabel}</Text>
        </TouchableOpacity>
      ) : (
        <View style={styles.disabledPill}>
          <Text style={styles.disabledPillText}>{t('avatar.tapToChoose')}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  spacer: { flex: 1, minHeight: 18 },
  h2: {
    marginTop: 18,
    marginBottom: 6,
    fontFamily: Fonts.heading,
    fontSize: 25,
    lineHeight: 29,
    color: Colors.text,
  },
  body: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 15,
    lineHeight: 22,
    color: Colors.textLight,
  },
  avatarGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  avatarBtn: {
    width: '31.5%',
    aspectRatio: 1,
    borderRadius: 20,
    borderWidth: 3,
    padding: 6,
    marginBottom: 8,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: Colors.black,
    shadowOpacity: 0.16,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  avatarFiller: { width: '31.5%' },
  avatarImg: { width: '100%', height: '100%' },
  primaryBtn: {
    width: '100%',
    borderRadius: 20,
    backgroundColor: Colors.primary,
    paddingVertical: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    shadowColor: Colors.primary,
    shadowOpacity: 0.5,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 10 },
    elevation: 5,
  },
  primaryBtnText: { color: Colors.onPrimary, fontFamily: Fonts.heading, fontSize: 18 },
  disabledPill: {
    width: '100%',
    borderRadius: 8,
    backgroundColor: Colors.borderLight,
    paddingVertical: 18,
    alignItems: 'center',
  },
  disabledPillText: { color: Colors.textLight, fontFamily: Fonts.heading, fontSize: 16 },
});
