// My Reading Coach on the Parent screen (PRD R-26, UISPEC S5.3). The code
// keeps the older name "Lit Coach".
//
//   no coach -> one button, "Add my Reading Coach", which opens the scanner
//   coach    -> the coach's name and number, Send update and Visit code
//
// The visit code (the QR code a coach scans, DEVSPEC §7C) lives only here, so
// a phone with no coach has no code to show. To change coach the parent
// removes the current one in Settings and adds the new one here.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  Linking,
  Modal,
  Pressable,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import QRCode from 'react-native-qrcode-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Colors from '@/constants/colors';
import { Fonts } from '@/constants/theme';
import { useAppContext } from '@/lib/AppContext';
import { decodeCoachQr } from '@/lib/coachQr';
import {
  buildUpdateMessage,
  coachUpdateLinkBase,
  textMessageLink,
  whatsAppLink,
} from '@/lib/coachUpdate';
import { t } from '@/lib/i18n';
import { COACH_SHARE_NAMES_KEY } from '@/lib/litCoach';
import { holdScreenLockReset } from '@/lib/screenLockHold';
import { useCoachArrival } from '@/hooks/useCoachArrival';

const VISIT_CODE_SIZE = Math.min(Dimensions.get('window').width - 80, 300);
// How long "this is not a coach's code" stays up, and how long the scanner
// ignores the same wrong code for.
const WRONG_CODE_MS = 2500;

/** How the parent chose to send the update. */
type SendWay = 'whatsapp' | 'text' | 'other';

export default function LitCoachSection() {
  const { litCoach, getCoachQrText, crUserId } = useAppContext();
  const [showScanner, setShowScanner] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const [showSend, setShowSend] = useState(false);
  const sendingRef = useRef(false);
  const [codeText, setCodeText] = useState<string | null>(null);

  const namesShared = useCallback(async (): Promise<boolean> => {
    try {
      return (await AsyncStorage.getItem(COACH_SHARE_NAMES_KEY)) !== '0';
    } catch {
      return true;
    }
  }, []);

  const openCode = useCallback(async () => {
    setCodeText(null);
    setShowCode(true);
    try {
      setCodeText(await getCoachQrText({ shareNames: await namesShared() }));
    } catch {
      setCodeText(null);
    }
  }, [getCoachQrText, namesShared]);

  // Send update (DEVSPEC §7D.7): draft the message and hand it to the app the
  // parent picked. Opening it backgrounds this app; the parent taps Send there.
  const sendUpdate = useCallback(async (way: SendWay) => {
    if (!litCoach || sendingRef.current) return;
    sendingRef.current = true;
    try {
      const text = await getCoachQrText({ shareNames: await namesShared() });
      if (!text) throw new Error('no visit code');
      const message = buildUpdateMessage({
        snapshot: decodeCoachQr(text),
        codeText: text,
        coachName: litCoach.name,
        linkBase: coachUpdateLinkBase(),
        words: {
          intro: t('coach.updateIntro'),
          child: t('coach.updateChild'),
          childN: t('children.childN'),
          open: t('coach.updateOpen'),
          code: t('coach.updateCode'),
        },
      });
      if (way === 'other') {
        await Share.share({ message });
      } else {
        const url = way === 'whatsapp' ? whatsAppLink(litCoach, message) : textMessageLink(litCoach, message);
        if (!url) throw new Error('number is not international');
        await Linking.openURL(url);
      }
      setShowSend(false);
    } catch {
      // Not installed, or refused: the list stays open to pick another way.
      Alert.alert(t('coach.title'), t('coach.sendFailed'));
    } finally {
      sendingRef.current = false;
    }
  }, [getCoachQrText, litCoach, namesShared]);

  return (
    <View style={styles.wrap} testID="lit-coach-section">
      {!litCoach ? (
        <Pressable
          onPress={() => setShowScanner(true)}
          style={({ pressed }) => [styles.addButton, pressed && { opacity: 0.7 }]}
          accessibilityRole="button"
          testID="lit-coach-add"
        >
          <Ionicons name="qr-code-outline" size={20} color={Colors.primary} />
          <Text style={styles.addButtonText}>{t('coach.add')}</Text>
        </Pressable>
      ) : (
        <View style={styles.card}>
          <View style={styles.header}>
            <Ionicons name="people-outline" size={18} color={Colors.primary} />
            <Text style={styles.title}>{t('coach.title')}</Text>
          </View>
          <Text style={styles.name} numberOfLines={1} testID="lit-coach-name">
            {litCoach.name}
          </Text>
          <Text style={styles.phone} selectable testID="lit-coach-phone">
            {litCoach.phone}
          </Text>
          <View style={styles.actions}>
            <Pressable
              onPress={() => setShowSend(true)}
              style={({ pressed }) => [styles.primaryButton, pressed && { opacity: 0.8 }]}
              accessibilityRole="button"
              testID="lit-coach-send-update"
            >
              <Ionicons name="paper-plane-outline" size={18} color={Colors.onPrimary} />
              <Text style={styles.primaryButtonText}>{t('coach.send')}</Text>
            </Pressable>
            <Pressable
              onPress={openCode}
              style={({ pressed }) => [styles.secondaryButton, pressed && { opacity: 0.8 }]}
              accessibilityRole="button"
              testID="lit-coach-show-code"
            >
              <Ionicons name="qr-code-outline" size={18} color={Colors.primary} />
              <Text style={styles.secondaryButtonText}>{t('coach.showCode')}</Text>
            </Pressable>
          </View>
        </View>
      )}

      {/* Scanning is only for adding a coach: the scanner opens from the
          button above, never from the card. */}
      <CoachScanner visible={showScanner} onClose={() => setShowScanner(false)} />

      <Modal visible={showSend} transparent animationType="fade" onRequestClose={() => setShowSend(false)}>
        <Pressable style={styles.overlay} onPress={() => setShowSend(false)}>
          <Pressable style={styles.sendCard} onPress={() => {}} testID="lit-coach-send-ways">
            <Text style={[styles.codeTitle, styles.sendTitle]}>{t('coach.sendHow')}</Text>
            {/* WhatsApp needs an international number (lib/coachUpdate.ts). */}
            {litCoach?.phone.startsWith('+') ? (
              <SendRow
                icon="logo-whatsapp"
                label={t('coach.sendWhatsApp')}
                onPress={() => void sendUpdate('whatsapp')}
                testID="lit-coach-send-whatsapp"
              />
            ) : null}
            <SendRow
              icon="chatbubble-outline"
              label={t('coach.sendText')}
              onPress={() => void sendUpdate('text')}
              testID="lit-coach-send-text"
            />
            <SendRow
              icon="share-social-outline"
              label={t('coach.sendOther')}
              hint={t('coach.sendOtherHint')}
              onPress={() => void sendUpdate('other')}
              testID="lit-coach-send-other"
            />
            <Pressable
              style={[styles.closeButton, styles.sendClose]}
              onPress={() => setShowSend(false)}
              accessibilityRole="button"
            >
              <Text style={styles.closeText}>{t('common.close')}</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={showCode} transparent animationType="fade" onRequestClose={() => setShowCode(false)}>
        <Pressable style={styles.overlay} onPress={() => setShowCode(false)}>
          <Pressable style={styles.codeCard} onPress={() => {}}>
            <Text style={styles.codeTitle}>{t('coach.visitTitle')}</Text>
            <Text style={styles.codeHint}>{t('coach.visitHint')}</Text>
            <View style={styles.codeBox} testID="lit-coach-visit-code">
              {codeText ? (
                <QRCode
                  value={codeText}
                  size={VISIT_CODE_SIZE}
                  ecl="M"
                  quietZone={8}
                  color="#000000"
                  backgroundColor="#FFFFFF"
                />
              ) : (
                <ActivityIndicator color={Colors.primary} />
              )}
            </View>
            <Text style={styles.codeIdText} selectable>
              {crUserId}
            </Text>
            <Pressable style={styles.closeButton} onPress={() => setShowCode(false)}>
              <Text style={styles.closeText}>{t('common.close')}</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

/** One way to send the update. */
function SendRow({
  icon,
  label,
  hint,
  onPress,
  testID,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  hint?: string;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.sendRow, pressed && { opacity: 0.7 }]}
      accessibilityRole="button"
      testID={testID}
    >
      <Ionicons name={icon} size={22} color={Colors.primary} />
      <View style={styles.sendRowText}>
        <Text style={styles.sendRowLabel}>{label}</Text>
        {hint ? <Text style={styles.sendRowHint}>{hint}</Text> : null}
      </View>
    </Pressable>
  );
}

/** Full-screen camera that reads a coach's code and hands it to the arrival rules. */
function CoachScanner({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const [permission, askPermission] = useCameraPermissions();
  // The system prompt backgrounds the app; without the hold the app would
  // reset to the profile screen and close this scanner (lib/screenLockHold).
  const requestPermission = useCallback(async () => {
    const release = holdScreenLockReset();
    try {
      await askPermission();
    } finally {
      release();
    }
  }, [askPermission]);
  const receive = useCoachArrival();
  const [wrongCode, setWrongCode] = useState(false);
  const doneRef = useRef(false);
  const lastWrongRef = useRef<{ data: string; at: number } | null>(null);

  useEffect(() => {
    if (!visible) return;
    doneRef.current = false;
    lastWrongRef.current = null;
    setWrongCode(false);
    if (permission && !permission.granted && permission.canAskAgain) void requestPermission();
  }, [visible, permission, requestPermission]);

  useEffect(() => {
    if (!wrongCode) return;
    const timer = setTimeout(() => setWrongCode(false), WRONG_CODE_MS);
    return () => clearTimeout(timer);
  }, [wrongCode]);

  const onScanned = useCallback(
    ({ data }: { data: string }) => {
      if (doneRef.current) return;
      const last = lastWrongRef.current;
      if (last && last.data === data && Date.now() - last.at < WRONG_CODE_MS) return;
      if (receive(data)) {
        doneRef.current = true;
        onClose();
      } else {
        lastWrongRef.current = { data, at: Date.now() };
        setWrongCode(true);
      }
    },
    [onClose, receive],
  );

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.scanRoot}>
        {visible && permission?.granted ? (
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={onScanned}
          />
        ) : null}
        <View style={[styles.scanTop, { paddingTop: insets.top + 12 }]}>
          <Pressable
            onPress={onClose}
            hitSlop={12}
            style={styles.scanClose}
            accessibilityRole="button"
            accessibilityLabel={t('common.close')}
            testID="lit-coach-scan-close"
          >
            <Ionicons name="close" size={24} color={Colors.white} />
          </Pressable>
          <Text style={styles.scanTitle}>{t('coach.scanTitle')}</Text>
        </View>
        {permission?.granted ? (
          <>
            <View style={styles.scanFrame} pointerEvents="none" />
            <View style={[styles.scanBottom, { paddingBottom: insets.bottom + 24 }]}>
              <Text style={[styles.scanHint, wrongCode && styles.scanHintWrong]} testID="lit-coach-scan-hint">
                {wrongCode ? t('coach.notCoachCode') : t('coach.scanHint')}
              </Text>
            </View>
          </>
        ) : (
          <View style={styles.scanPermission}>
            <Ionicons name="camera-outline" size={44} color={Colors.white} />
            <Text style={styles.scanHint}>{t('coach.cameraNeeded')}</Text>
            {permission ? (
              <Pressable
                onPress={() => {
                  if (permission.canAskAgain) void requestPermission();
                  else void Linking.openSettings();
                }}
                style={({ pressed }) => [styles.primaryButton, { flex: 0 }, pressed && { opacity: 0.8 }]}
                accessibilityRole="button"
                testID="lit-coach-scan-allow"
              >
                <Text style={styles.primaryButtonText}>
                  {permission.canAskAgain ? t('coach.allowCamera') : t('coach.openSettings')}
                </Text>
              </Pressable>
            ) : (
              <ActivityIndicator color={Colors.white} />
            )}
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 16 },
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Colors.primary,
    backgroundColor: Colors.card,
  },
  addButtonText: { fontFamily: Fonts.bodySemibold, fontSize: 15, color: Colors.primary },
  card: {
    backgroundColor: Colors.card,
    borderRadius: 8,
    padding: 16,
    gap: 8,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontFamily: Fonts.bodySemibold, fontSize: 13, color: Colors.text },
  name: { fontFamily: Fonts.heading, fontSize: 18, color: Colors.text },
  phone: { fontFamily: Fonts.body, fontSize: 15, color: Colors.text },
  // Two buttons side by side, sharing the width.
  actions: { flexDirection: 'row', gap: 10, marginTop: 6 },
  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    flex: 1,
    paddingHorizontal: 10,
    paddingVertical: 12,
    borderRadius: 8,
    backgroundColor: Colors.primary,
  },
  primaryButtonText: {
    flexShrink: 1,
    fontFamily: Fonts.bodySemibold,
    fontSize: 14,
    color: Colors.onPrimary,
    textAlign: 'center',
  },
  secondaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    flex: 1,
    paddingHorizontal: 10,
    paddingVertical: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Colors.primary,
  },
  secondaryButtonText: {
    flexShrink: 1,
    fontFamily: Fonts.bodySemibold,
    fontSize: 14,
    color: Colors.primary,
    textAlign: 'center',
  },
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  codeCard: {
    width: VISIT_CODE_SIZE + 48,
    backgroundColor: Colors.card,
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
  },
  codeTitle: { fontFamily: Fonts.heading, fontSize: 18, color: Colors.text, marginBottom: 6 },
  codeHint: {
    fontFamily: Fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: Colors.textLight,
    textAlign: 'center',
    marginBottom: 14,
  },
  codeBox: {
    width: VISIT_CODE_SIZE + 16,
    height: VISIT_CODE_SIZE + 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  codeIdText: {
    fontFamily: Fonts.body,
    fontSize: 11,
    color: Colors.textLight,
    textAlign: 'center',
    marginTop: 12,
  },
  closeButton: { marginTop: 16, paddingHorizontal: 24, paddingVertical: 10 },
  closeText: { fontFamily: Fonts.bodySemibold, fontSize: 15, color: Colors.primary },
  sendCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: Colors.card,
    borderRadius: 16,
    padding: 24,
    gap: 10,
  },
  sendTitle: { textAlign: 'center' },
  sendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 52,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  sendRowText: { flex: 1 },
  sendRowLabel: { fontFamily: Fonts.bodySemibold, fontSize: 16, color: Colors.text },
  sendRowHint: { fontFamily: Fonts.body, fontSize: 13, color: Colors.textLight },
  sendClose: { alignSelf: 'center', marginTop: 4 },
  scanRoot: { flex: 1, backgroundColor: '#000000' },
  scanTop: {
    position: 'absolute',
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  scanClose: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  scanTitle: { flex: 1, fontFamily: Fonts.heading, fontSize: 17, color: Colors.white },
  scanFrame: {
    position: 'absolute',
    alignSelf: 'center',
    top: '30%',
    width: 240,
    height: 240,
    borderRadius: 16,
    borderWidth: 3,
    borderColor: Colors.white,
  },
  scanBottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: 16,
    paddingHorizontal: 24,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  scanHint: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 15,
    lineHeight: 21,
    color: Colors.white,
    textAlign: 'center',
  },
  scanHintWrong: { color: Colors.accent },
  scanPermission: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 18, padding: 32 },
});
