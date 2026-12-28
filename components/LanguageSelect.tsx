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
//
// Tick-list mode (`chosen` set): up to `maxChosen` rows are ticked, each
// with its place (1, 2, 3); once the limit is reached the other rows are
// greyed. A `footer` (Continue / Save) is pinned under the list.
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
  /** Tick-list mode: the ticked rows, in the order they were ticked. */
  chosen?: ChosenRow[];
  /** Tick-list mode: how many rows may be ticked. */
  maxChosen?: number;
  /** Pinned under the list (the Continue or Save button). */
  footer?: React.ReactNode;
  /**
   * Languages shown first, under "Your languages", and left out of the
   * suggested and full lists (Settings: the languages already chosen when
   * the sheet opened, UISPEC S1.1).
   */
  pinnedFirst?: string[];
  testID?: string;
}

/** What identifies a ticked row (a slot selection has all of these). */
export interface ChosenRow {
  label: string;
  manifestId: string;
  delivery: 'preloaded' | 'remote';
  source: 'PUBLIC' | 'CMS';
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
  chosen,
  maxChosen = 3,
  footer,
  pinnedFirst,
  testID,
}: LanguageSelectProps) {
  const multi = !!chosen;
  const full = multi && chosen.length >= maxChosen;
  // The place (0-based) of a row in the ticked list, or -1.
  const placeOfLanguage = (lang: string) =>
    chosen?.findIndex((c) => c.delivery !== 'preloaded' && c.label === lang) ?? -1;
  const placeOfPreloaded = (choice: PreloadedManifestChoice) =>
    chosen?.findIndex(
      (c) =>
        c.delivery === 'preloaded' &&
        c.manifestId === choice.selection.manifestId &&
        c.source === choice.selection.source,
    ) ?? -1;
  const placeOfManifest = (manifestId: string) =>
    chosen?.findIndex((c) => c.delivery !== 'preloaded' && c.manifestId === manifestId) ?? -1;
  const renderMark = (isSelected: boolean, place: number) =>
    multi ? (
      <View
        style={[styles.tickBox, isSelected && styles.tickBoxOn]}
        testID={isSelected ? `language-tick-${place + 1}` : undefined}
      >
        {isSelected ? <Text style={styles.tickText}>{place + 1}</Text> : null}
      </View>
    ) : isSelected ? (
      <Ionicons name="checkmark-circle" size={22} color={Colors.primary} />
    ) : null;
  const insets = useSafeAreaInsets();
  const [showAll, setShowAll] = useState(false);
  const webTopInset = Platform.OS === 'web' ? 67 : 0;
  const webBottomInset = Platform.OS === 'web' ? 34 : 0;

  const {
    suggested: suggestedAll,
    others: othersAll,
    hideSuggestions,
  } = useSuggestedLanguages(languages);
  const pinned = useMemo(
    () => (pinnedFirst ?? []).filter((lang) => languages.includes(lang)),
    [languages, pinnedFirst],
  );
  const suggested = useMemo(
    () => suggestedAll.filter((lang) => !pinned.includes(lang)),
    [pinned, suggestedAll],
  );
  const others = useMemo(
    () => othersAll.filter((lang) => !pinned.includes(lang)),
    [othersAll, pinned],
  );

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
    const place = multi ? placeOfLanguage(lang) : -1;
    const isSelected = multi
      ? place >= 0
      : lang === selectedLanguage && selectedDelivery !== 'preloaded';
    const greyed = full && !isSelected;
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
          greyed && styles.itemGreyed,
          pressed && styles.itemPressed,
        ]}
      >
        <Ionicons
          name="globe-outline"
          size={22}
          color={isSelected ? Colors.primary : Colors.textMuted}
        />
        <Text style={[styles.itemText, isSelected && styles.itemTextSelected]}>
          {lang}
        </Text>
        {renderMark(isSelected, place)}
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
    pinned.length === 0 &&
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
              const place = multi ? placeOfPreloaded(choice) : -1;
              const isSelected = multi
                ? place >= 0
                : choice.selection.manifestId === selectedManifestId &&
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
                  <Ionicons
                    name="globe-outline"
                    size={22}
                    color={isSelected ? Colors.primary : Colors.textMuted}
                  />
                  <Text style={[styles.itemText, isSelected && styles.itemTextSelected]}>
                    {choice.selection.displayName}
                  </Text>
                  {renderMark(isSelected, place)}
                </Pressable>
              );
            })}
          </>
        )}

        {pinned.length > 0 && (
          <>
            <Text style={styles.sectionHeader} testID="language-picker-yours">
              {t('lang.yours')}
            </Text>
            {pinned.map((lang) => renderRow(lang, 'pinned'))}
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
              const place = multi ? placeOfManifest(manifest.id) : -1;
              const isSelected = multi
                ? place >= 0
                : manifest.id === selectedManifestId &&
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
                  {renderMark(isSelected, place)}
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
      {footer ? <View style={styles.footer}>{footer}</View> : null}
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
  itemGreyed: { opacity: 0.45 },
  tickBox: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: Colors.borderLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tickBoxOn: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  tickText: { fontFamily: Fonts.bodySemibold, fontSize: 13, color: Colors.white },
  footer: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.borderLight,
    backgroundColor: Colors.background,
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
