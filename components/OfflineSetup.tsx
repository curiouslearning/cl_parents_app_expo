import React from 'react';
import { View, Text, ScrollView, StyleSheet, Modal, Pressable, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { OfflineProgress, type LanguageInstallStep } from '@/lib/offlineGames';
import Colors from '@/constants/colors';
import { t } from '@/lib/i18n';
import { Fonts } from '@/constants/theme';

interface Props {
  visible: boolean;
  progress: OfflineProgress | null;
  errorMessage?: string | null;
  onDismissError?: () => void;
  /** Override the downloading-state heading (e.g. "Finishing setup"). */
  title?: string;
  /** Override the downloading-state subtitle copy. */
  subtitle?: string;
  /** When set, the error state shows a "Try again" button wired to this. */
  onRetry?: () => void;
  /** Override the secondary error action label. */
  dismissLabel?: string;
  /** Cancel an in-flight acquisition and restore the previous selection. */
  onAbort?: () => void;
  /** Which language of a multi-language save is downloading. */
  languageStep?: LanguageInstallStep | null;
}

export default function OfflineSetup({
  visible,
  progress,
  errorMessage,
  onDismissError,
  title,
  subtitle,
  onRetry,
  dismissLabel,
  onAbort,
  languageStep,
}: Props) {
  const insets = useSafeAreaInsets();

  const webTopInset = Platform.OS === 'web' ? 67 : 0;
  const webBottomInset = Platform.OS === 'web' ? 34 : 0;

  const overallPct = progress
    ? Math.min(
        100,
        Math.round(
          ((progress.appsDone + (progress.filesTotal > 0 ? progress.filesDone / progress.filesTotal : 0)) /
            Math.max(1, progress.appsTotal)) *
            100,
        ),
      )
    : 0;

  const showError = !!errorMessage && !progress;

  return (
    <Modal
      visible={visible}
      transparent={false}
      animationType="fade"
      statusBarTranslucent
    >
      <View
        style={[
          styles.container,
          {
            paddingTop: insets.top + webTopInset,
            paddingBottom: insets.bottom + webBottomInset,
          },
        ]}
      >
        {showError ? (
          <View style={styles.inner}>
            <View style={[styles.iconWrap, styles.iconWrapError]}>
              <Ionicons name="warning-outline" size={52} color={Colors.error} />
            </View>

            <Text style={styles.title}>{t('download.failedTitle')}</Text>
            <Text style={styles.subtitle}>{t('common.connectShort')}</Text>

            <ScrollView
              style={styles.errorScroll}
              contentContainerStyle={styles.errorScrollContent}
            >
              <Text style={styles.errorText} selectable testID="offline-setup-error-message">
                {errorMessage}
              </Text>
            </ScrollView>

            {onRetry && (
              <Pressable
                testID="offline-setup-retry"
                onPress={onRetry}
                style={({ pressed }) => [styles.dismissBtn, pressed && { opacity: 0.7 }]}
              >
                <Text style={styles.dismissText}>{t('common.tryAgain')}</Text>
              </Pressable>
            )}

            {onDismissError && (
              <Pressable
                onPress={onDismissError}
                style={({ pressed }) => [styles.dismissBtn, pressed && { opacity: 0.7 }]}
              >
                <Text style={styles.dismissText}>{dismissLabel ?? t('download.continueAnyway')}</Text>
              </Pressable>
            )}
          </View>
        ) : (
          <View style={styles.inner}>
            <View style={styles.iconWrap}>
              <Ionicons
                name="cloud-download-outline"
                size={52}
                color={Colors.primary}
              />
            </View>

            <Text style={styles.title}>{title ?? t('download.title')}</Text>
            <Text style={styles.subtitle}>{subtitle ?? t('download.subtitle')}</Text>

            {languageStep ? (
              <Text style={styles.languageStep} testID="offline-setup-language-step">
                {t('download.languageOf', {
                  x: languageStep.index,
                  n: languageStep.total,
                  name: languageStep.name,
                })}
              </Text>
            ) : null}

            <View style={styles.progressArea}>
              <View style={styles.track}>
                <View style={[styles.fill, { width: `${overallPct}%` }]} />
              </View>
              <Text style={styles.pctLabel} testID="offline-setup-progress-pct">
                {overallPct}%
              </Text>
            </View>

            {progress && progress.appsTotal > 0 && (
              <Text style={styles.appCount}>
                {t('download.appOf', {
                  x: Math.min(progress.appsDone + 1, progress.appsTotal),
                  n: progress.appsTotal,
                })}
              </Text>
            )}

            {progress && progress.currentLabel ? (
              <Text
                style={styles.fileLabel}
                numberOfLines={1}
                testID="offline-setup-progress-label"
              >
                {progress.currentLabel}
              </Text>
            ) : null}

            <Text style={styles.pleaseWait}>{t('download.keepOpen')}</Text>
            {onAbort && (
              <Pressable
                testID="offline-setup-abort"
                onPress={onAbort}
                style={({ pressed }) => [
                  styles.abortBtn,
                  pressed && { opacity: 0.7 },
                ]}
              >
                <Text style={styles.abortText}>{t('download.abort')}</Text>
              </Pressable>
            )}
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
    justifyContent: 'center',
    alignItems: 'center',
  },
  inner: {
    width: '100%',
    maxWidth: 340,
    alignItems: 'center',
    paddingHorizontal: 32,
    gap: 12,
  },
  iconWrap: {
    width: 88,
    height: 88,
    borderRadius: 16,
    backgroundColor: Colors.primary + '15',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
  },
  iconWrapError: {
    backgroundColor: '#E53E3E15',
  },
  title: {
    fontFamily: Fonts.heading,
    fontSize: 22,
    color: Colors.text,
    textAlign: 'center',
  },
  subtitle: {
    fontFamily: Fonts.body,
    fontSize: 14,
    color: Colors.textLight,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 8,
  },
  languageStep: {
    fontSize: 17,
    fontFamily: Fonts.bodyBold,
    color: Colors.text,
    textAlign: 'center',
    marginBottom: 12,
  },
  progressArea: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 4,
  },
  track: {
    flex: 1,
    height: 8,
    backgroundColor: Colors.border,
    borderRadius: 4,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    backgroundColor: Colors.primary,
    borderRadius: 4,
  },
  pctLabel: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 13,
    color: Colors.primary,
    minWidth: 38,
    textAlign: 'right',
  },
  appCount: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 13,
    color: Colors.textLight,
    marginTop: 4,
  },
  fileLabel: {
    fontFamily: Fonts.body,
    fontSize: 12,
    color: Colors.textMuted,
    maxWidth: '90%',
  },
  pleaseWait: {
    fontFamily: Fonts.body,
    fontSize: 12,
    color: Colors.textMuted,
    marginTop: 16,
    textAlign: 'center',
  },
  errorScroll: {
    width: '100%',
    maxHeight: 260,
    borderRadius: 8,
    backgroundColor: Colors.backgroundDark,
    marginVertical: 4,
  },
  errorScrollContent: {
    padding: 12,
  },
  errorText: {
    fontFamily: Fonts.body,
    fontSize: 11,
    color: Colors.primaryLight,
    lineHeight: 17,
  },
  dismissBtn: {
    marginTop: 8,
    paddingHorizontal: 28,
    paddingVertical: 12,
    borderRadius: 8,
    backgroundColor: Colors.primary,
  },
  dismissText: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 15,
    color: Colors.onPrimary,
  },
  abortBtn: {
    marginTop: 8,
    paddingHorizontal: 28,
    paddingVertical: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Colors.error,
  },
  abortText: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 15,
    color: Colors.error,
  },
});
