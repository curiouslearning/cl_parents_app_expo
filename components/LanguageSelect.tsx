// The one language selection screen (PRD R-11, UISPEC S1.1 and S6.1).
//
// Used wherever a language is chosen: in first-run onboarding when the build
// does not preset the primary language, and from Settings to change the
// primary or the secondary language (through the LanguagePicker modal, which
// only wraps this in a full-screen sheet). Onboarding only ever asks for the
// primary language; a second language is set later in Settings.
//
// It reports a tap and nothing else. The caller decides what choosing means
// (confirm a download, replace a slot) and when to close.
import React, { useCallback, useMemo, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  Pressable,
  ScrollView,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Colors from '@/constants/colors';
import { useSuggestedLanguages } from '@/lib/useSuggestedLanguages';
import type { ManifestListingEntry } from '@/lib/manifest';
import {
  alternativesForActiveListing,
  buildManifestPickerModel,
  type PreloadedManifestChoice,
} from '@/lib/manifestPicker';
import { Fonts } from '@/constants/theme';
import { t } from '@/lib/i18n';
import { shouldShowConnectForMoreLanguages } from '@/lib/listingRetry';

export interface LanguageSelectProps {
  title: string;
  subtitle?: string;
  /** Small label above the title (onboarding's welcome line). */
  kicker?: string;
  /** Error or status line under the subtitle. */
  notice?: string | null;
  /** Shows a back arrow that calls this. Omit where there is nothing to go back to. */
  onClose?: () => void;
  languages: string[];
  selectedLanguage: string;
  onSelect: (language: string) => void;
  /**
   * Extra entries (e.g. "None") to render at the top of the list,
   * outside the suggested/all sections. Used for the secondary language.
   */
  extraTopEntries?: string[];
  alternateManifests?: ManifestListingEntry[];
  alternatesEnabled?: boolean;
  selectedManifestId?: string | null;
  selectedDelivery?: 'preloaded' | 'remote' | null;
  selectedSource?: 'PUBLIC' | 'CMS' | null;
  onSelectManifest?: (manifest: ManifestListingEntry) => void;
  preloadedManifests?: PreloadedManifestChoice[];
  onSelectPreloaded?: (choice: PreloadedManifestChoice) => void;
  serverFreeMode?: boolean;
  contentSource?: 'PUBLIC' | 'CMS';
  manifestListingSource?: 'PUBLIC' | 'CMS' | null;
  manifestListingStatus?: 'loading' | 'ready' | 'error';
  manifestListingError?: string | null;
  onRetryManifestListing?: () => void;
  testID?: string;
}

export default function LanguageSelect({
  title,
  subtitle,
  kicker,
  notice,
  onClose,
  languages,
  selectedLanguage,
  onSelect,
  extraTopEntries,
  alternateManifests = [],
  alternatesEnabled = false,
  selectedManifestId,
  selectedDelivery,
  selectedSource,
  onSelectManifest,
  preloadedManifests = [],
  onSelectPreloaded,
  serverFreeMode = false,
  contentSource = 'PUBLIC',
  manifestListingSource = null,
  manifestListingStatus = 'ready',
  manifestListingError = null,
  onRetryManifestListing,
  testID,
}: LanguageSelectProps) {
  const insets = useSafeAreaInsets();
  const [showAll, setShowAll] = useState(false);
  const webTopInset = Platform.OS === 'web' ? 67 : 0;
  const webBottomInset = Platform.OS === 'web' ? 34 : 0;

  const { suggested, others, hideSuggestions } =
    useSuggestedLanguages(languages);

  const handleSelect = useCallback((lang: string) => {
    if (Platform.OS !== 'web') {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    onSelect(lang);
  }, [onSelect]);

  const handleManifestSelect = useCallback(
    (manifest: ManifestListingEntry) => {
      if (Platform.OS !== 'web') {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      }
      onSelectManifest?.(manifest);
    },
    [onSelectManifest],
  );

  const handlePreloadedSelect = useCallback(
    (choice: PreloadedManifestChoice) => {
      if (Platform.OS !== 'web') {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      }
      onSelectPreloaded?.(choice);
    },
    [onSelectPreloaded],
  );

  const renderRow = (lang: string, keyPrefix: string) => {
    const isSelected =
      lang === selectedLanguage && selectedDelivery !== 'preloaded';
    const langSlug = lang.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    return (
      <Pressable
        key={`${keyPrefix}-${lang}`}
        testID={`language-row-${langSlug}`}
        accessibilityState={{ selected: isSelected }}
        onPress={() => handleSelect(lang)}
        style={({ pressed }) => [
          styles.item,
          isSelected && styles.itemSelected,
          pressed && styles.itemPressed,
        ]}
      >
        <Ionicons
          name="language-outline"
          size={22}
          color={isSelected ? Colors.primary : Colors.textMuted}
        />
        <Text style={[styles.itemText, isSelected && styles.itemTextSelected]}>
          {lang}
        </Text>
        {isSelected && (
          <Ionicons name="checkmark-circle" size={22} color={Colors.primary} />
        )}
      </Pressable>
    );
  };

  const model = useMemo(
    () =>
      buildManifestPickerModel({
        preloaded: preloadedManifests,
        suggestedLanguages: suggested,
        remainingLanguages: others,
        alternatives: alternativesForActiveListing({
          alternatives: alternateManifests,
          listing: {
            source: manifestListingSource,
            status: manifestListingStatus,
          },
          activeSource: contentSource,
        }),
        alternatesEnabled,
        serverFreeMode,
        showAllLanguages: showAll,
      }),
    [
      alternateManifests,
      alternatesEnabled,
      contentSource,
      manifestListingSource,
      manifestListingStatus,
      others,
      preloadedManifests,
      serverFreeMode,
      showAll,
      suggested,
    ],
  );

  const suggestedRationale = hideSuggestions ? null : t('lang.suggested');

  const nothingToList =
    model.preloaded.length === 0 &&
    model.suggestedLanguages.length === 0 &&
    model.remainingLanguages.length === 0 &&
    model.alternatives.length === 0 &&
    (!extraTopEntries || extraTopEntries.length === 0);
  // Issue 4: the listing could not be fetched (no internet). Say why the
  // list is short; the full empty message below already says it otherwise.
  const showConnectForMore =
    !nothingToList &&
    shouldShowConnectForMoreLanguages({
      listingStatus: manifestListingStatus,
      listingSource: manifestListingSource,
      activeSource: contentSource,
      serverFreeMode,
    });

  const alternativesReady =
    manifestListingStatus === 'ready' &&
    manifestListingSource === contentSource;
  const alternativesUnavailable =
    alternatesEnabled &&
    !serverFreeMode &&
    !alternativesReady;
  const alternativesRefreshing =
    manifestListingStatus === 'loading' ||
    manifestListingSource !== contentSource;

  return (
    <View
      testID={testID}
      style={[
        styles.container,
        {
          paddingTop: insets.top + webTopInset,
          paddingBottom: insets.bottom + webBottomInset,
        },
      ]}
    >
      <View style={styles.header}>
        {onClose ? (
          <Pressable
            onPress={onClose}
            accessibilityLabel={t('common.back')}
            testID="language-select-back"
            style={({ pressed }) => [styles.backButton, pressed && { opacity: 0.6 }]}
          >
            <Ionicons name="arrow-back" size={24} color={Colors.text} />
          </Pressable>
        ) : null}
        {kicker ? <Text style={styles.kicker}>{kicker}</Text> : null}
        <Text style={styles.title}>{title}</Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
        {notice ? (
          <Text style={styles.notice} selectable>
            {notice}
          </Text>
        ) : null}
      </View>
      <ScrollView
        style={styles.list}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator
      >
        {extraTopEntries?.map((lang) => renderRow(lang, 'extra'))}

        {model.preloaded.length > 0 && onSelectPreloaded && (
          <>
            <Text style={styles.sectionHeader}>{t('lang.onPhone')}</Text>
            {model.preloaded.map((choice) => {
              const isSelected =
                choice.selection.manifestId === selectedManifestId &&
                selectedDelivery === 'preloaded' &&
                choice.selection.source === selectedSource;
              return (
                <Pressable
                  key={`preloaded-${choice.source}-${choice.selection.manifestId}`}
                  onPress={() => handlePreloadedSelect(choice)}
                  style={({ pressed }) => [
                    styles.item,
                    isSelected && styles.itemSelected,
                    pressed && styles.itemPressed,
                  ]}
                  testID={`language-picker-preloaded-${choice.selection.manifestId}`}
                >
                  <Text style={[styles.itemText, isSelected && styles.itemTextSelected]}>
                    {choice.selection.displayName}
                  </Text>
                  {isSelected && (
                    <Ionicons name="checkmark-circle" size={22} color={Colors.primary} />
                  )}
                </Pressable>
              );
            })}
          </>
        )}

        {nothingToList && (
            <Text style={styles.emptyText}>
              {t('lang.empty')}
            </Text>
          )}

        {(model.suggestedLanguages.length > 0 ||
          model.remainingLanguages.length > 0 ||
          (!serverFreeMode && languages.length > 0) ||
          showConnectForMore) && (
          <>
            <Text style={styles.sectionHeader}>{t('lang.more')}</Text>
            {showConnectForMore && (
              <Text
                style={styles.sectionRationale}
                testID="language-picker-connect-for-more"
              >
                {t('lang.connectForMore')}
              </Text>
            )}
            {model.suggestedLanguages.length > 0 && suggestedRationale && (
              <Text style={styles.sectionRationale}>{suggestedRationale}</Text>
            )}
            {model.suggestedLanguages.map((lang) => renderRow(lang, 'sugg'))}
            {model.suggestedLanguages.length > 0 && others.length > 0 && !showAll ? (
              <Pressable
                onPress={() => setShowAll(true)}
                style={({ pressed }) => [
                  styles.showAllRow,
                  pressed && { opacity: 0.7 },
                ]}
                testID="language-picker-show-all"
              >
                <Ionicons name="chevron-down" size={18} color={Colors.primary} />
                <Text style={styles.showAllText}>{t('lang.seeAll')}</Text>
              </Pressable>
            ) : null}
            {model.remainingLanguages.map((lang) => renderRow(lang, 'all'))}
          </>
        )}

        {model.alternatives.length > 0 && onSelectManifest && (
          <>
            <Text style={styles.sectionHeader}>Alternative manifests</Text>
            {model.alternatives.map((manifest) => {
              const isSelected =
                manifest.id === selectedManifestId &&
                selectedDelivery !== 'preloaded';
              return (
                <Pressable
                  key={`manifest-${manifest.id}`}
                  onPress={() => handleManifestSelect(manifest)}
                  style={({ pressed }) => [
                    styles.item,
                    isSelected && styles.itemSelected,
                    pressed && styles.itemPressed,
                  ]}
                  testID={`language-picker-manifest-${manifest.id}`}
                >
                  <Text style={[styles.itemText, isSelected && styles.itemTextSelected]}>
                    {manifest.name || manifest.displayName}
                  </Text>
                  {isSelected && (
                    <Ionicons name="checkmark-circle" size={22} color={Colors.primary} />
                  )}
                </Pressable>
              );
            })}
          </>
        )}

        {alternativesUnavailable && (
          <View
            style={styles.manifestStatus}
            testID={
              manifestListingStatus === 'loading'
                || manifestListingSource !== contentSource
                ? 'language-picker-manifests-loading'
                : 'language-picker-manifests-error'
            }
          >
            {alternativesRefreshing ? (
              <>
                <ActivityIndicator size="small" color={Colors.primary} />
                <Text style={styles.manifestStatusText}>
                  Refreshing {contentSource} alternative manifests…
                </Text>
              </>
            ) : (
              <>
                <Text style={styles.manifestStatusText}>
                  Couldn’t load {contentSource} alternative manifests. Your current
                  content is unchanged.
                </Text>
                {!!manifestListingError && (
                  <Text style={styles.manifestStatusDetail} numberOfLines={2}>
                    {manifestListingError}
                  </Text>
                )}
                {onRetryManifestListing && (
                  <Pressable
                    onPress={onRetryManifestListing}
                    style={({ pressed }) => [
                      styles.retryButton,
                      pressed && { opacity: 0.7 },
                    ]}
                    testID="language-picker-retry-manifests"
                  >
                    <Text style={styles.retryButtonText}>{t('common.tryAgain')}</Text>
                  </Pressable>
                )}
              </>
            )}
          </View>
        )}

        {alternatesEnabled &&
          !serverFreeMode &&
          alternativesReady &&
          model.alternatives.length === 0 && (
            <Text style={styles.emptyText}>
              No alternative manifests are available from {contentSource}.
            </Text>
          )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    paddingHorizontal: 24,
    paddingTop: 16,
    paddingBottom: 8,
  },
  backButton: {
    width: 40,
    height: 40,
    marginLeft: -8,
    marginBottom: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kicker: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 12,
    color: Colors.primary,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: 6,
  },
  title: {
    fontFamily: Fonts.heading,
    fontSize: 26,
    color: Colors.text,
  },
  subtitle: {
    fontFamily: Fonts.body,
    fontSize: 15,
    color: Colors.textLight,
    marginTop: 6,
    lineHeight: 21,
  },
  notice: {
    fontFamily: Fonts.body,
    fontSize: 13,
    color: Colors.error,
    marginTop: 8,
  },
  list: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 24,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 16,
    paddingVertical: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.white,
    marginBottom: 10,
  },
  itemSelected: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primaryWash,
  },
  itemPressed: {
    backgroundColor: Colors.borderLight,
  },
  itemText: {
    fontFamily: Fonts.body,
    fontSize: 16,
    color: Colors.text,
    flex: 1,
  },
  itemTextSelected: {
    fontFamily: Fonts.bodySemibold,
    color: Colors.primary,
  },
  sectionHeader: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 12,
    color: Colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    paddingHorizontal: 4,
    paddingTop: 8,
    paddingBottom: 6,
  },
  sectionRationale: {
    fontFamily: Fonts.body,
    fontSize: 12,
    color: Colors.textMuted,
    paddingHorizontal: 4,
    paddingBottom: 8,
  },
  emptyText: {
    fontFamily: Fonts.body,
    fontSize: 14,
    color: Colors.textMuted,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  manifestStatus: {
    marginTop: 10,
    marginHorizontal: 4,
    padding: 12,
    borderRadius: 8,
    backgroundColor: Colors.borderLight,
    gap: 8,
  },
  manifestStatusText: {
    fontFamily: Fonts.body,
    fontSize: 14,
    color: Colors.text,
  },
  manifestStatusDetail: {
    fontFamily: Fonts.body,
    fontSize: 12,
    color: Colors.textMuted,
  },
  retryButton: {
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: Colors.white,
  },
  retryButtonText: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 14,
    color: Colors.primary,
  },
  showAllRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 14,
    paddingHorizontal: 16,
    marginVertical: 4,
  },
  showAllText: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 14,
    color: Colors.primary,
  },
});
