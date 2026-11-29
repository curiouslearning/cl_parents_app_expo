import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  ScrollView,
  Modal,
  Pressable,
  Platform,
  TextInput,
  KeyboardAvoidingView,
} from 'react-native';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Colors from '@/constants/colors';
import { t } from '@/lib/i18n';
import { useAppContext } from '@/lib/AppContext';
import { WebApp } from '@/lib/types';
import { getFtmProgress, FtmProgress, ftmLevelsCompleted } from '@/lib/ftmProgress';
import {
  getFtmTotalLevels,
  FTM_STAGE_BEGINNING_END,
  FTM_STAGE_EMERGENT_END,
} from '@/lib/ftmLevelCaps';
import { buildInstalledIconUri } from '@/lib/offlineGames';
import { formatLangShortTitle } from '@/lib/titles';
import { getAvatarSource } from '@/lib/avatars';
import {
  MAX_CHILDREN,
  MAX_CHILD_NAME_LENGTH,
  childName,
  weekSecondsFor,
} from '@/lib/childProfiles';
import AddChildModal from '@/components/AddChildModal';
import LitCoachSection from '@/components/LitCoachSection';
import { BOOK_MINUTES_GOAL, bookBarFraction, bookMinutes } from '@/lib/bookMinutes';
import { Fonts } from '@/constants/theme';

function formatDuration(seconds: number): string {
  if (seconds < 60) return t('parent.seconds', { n: seconds });
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return t('parent.minutes', { n: mins });
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return t('parent.hoursMinutes', { h: hrs, m: rem });
}

export default function ParentHomeScreen() {
  const insets = useSafeAreaInsets();
  const {
    filteredApps,
    webApps,
    selectedLanguage,
    selectedLanguageSlot,
    setSelectedLanguageSlot,
    primaryLanguage,
    secondaryLanguage,
    primaryManifestApps,
    secondaryManifestApps,
    locallyAvailableAppIds,
    markAppCached,
    weeklyGoalMinutes,
    childProfiles,
    renameChildProfile,
    childStatsById,
    addChildProfile,
  } = useAppContext();

  // Child row (UISPEC S5.1): the first child is selected every time this
  // screen opens. Selecting here only changes whose stats are shown — it does
  // not change the active (playing) child.
  const [selectedChildId, setSelectedChildId] = useState<string | null>(null);
  const [showAddChild, setShowAddChild] = useState(false);
  // Name editor for the selected child (UISPEC S5.1). null = closed.
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const selectedChild =
    childProfiles.find((c) => c.id === selectedChildId) ?? childProfiles[0] ?? null;
  const selectedStats = selectedChild ? childStatsById[selectedChild.id] : undefined;
  const appUsageMap = useMemo(() => selectedStats?.appUsage ?? {}, [selectedStats]);
  const {
    total: weekTotalSeconds,
    perDay: weekDailySeconds,
    todayIndex: weekTodayIndex,
  } = useMemo(() => weekSecondsFor(selectedStats), [selectedStats]);
  const takenAvatarIds = useMemo(() => childProfiles.map((c) => c.avatarId), [childProfiles]);

  const [showLangSwitch, setShowLangSwitch] = useState(false);
  const [showActivityDetail, setShowActivityDetail] = useState(false);
  const [ftmProgressMap, setFtmProgressMap] = useState<Record<string, FtmProgress | null>>({});

  // Helper: get cr_lang from display language via FTM app URL
  const getCrLang = useCallback((displayLang: string): string | null => {
    const slotApps =
      displayLang === primaryLanguage
        ? primaryManifestApps
        : displayLang === secondaryLanguage
          ? secondaryManifestApps
          : webApps.filter((app) => app.language === displayLang);
    const ftmApp = slotApps.find((a) => a.appUrl.includes('feedthemonster'));
    if (!ftmApp) return null;
    try { return new URL(ftmApp.appUrl).searchParams.get('cr_lang'); } catch { return null; }
  }, [
    primaryLanguage,
    primaryManifestApps,
    secondaryLanguage,
    secondaryManifestApps,
    webApps,
  ]);

  // The book apps of one language slot (a manifest tile with a book slug).
  const bookAppIdsFor = useCallback(
    (displayLang: string): number[] => {
      const slotApps =
        displayLang === primaryLanguage
          ? primaryManifestApps
          : displayLang === secondaryLanguage
            ? secondaryManifestApps
            : webApps.filter((app) => app.language === displayLang);
      return slotApps.filter((a) => !!a.bookSlug).map((a) => a.appId);
    },
    [primaryLanguage, primaryManifestApps, secondaryLanguage, secondaryManifestApps, webApps],
  );

  // Load FTM progress on mount (and when languages/webApps are ready)
  useEffect(() => {
    if (webApps.length === 0) return;
    (async () => {
      const langs = [primaryLanguage, secondaryLanguage].filter(Boolean) as string[];
      const updates: Record<string, FtmProgress | null> = {};
      for (const lang of langs) {
        const crLang = getCrLang(lang);
        updates[lang] = crLang ? (await getFtmProgress(crLang, selectedChild?.id)) : null;
      }
      setFtmProgressMap(updates);
    })();
  }, [webApps, primaryLanguage, secondaryLanguage, getCrLang, selectedChild?.id]);

  const webTopInset = Platform.OS === 'web' ? 67 : 0;
  const webBottomInset = Platform.OS === 'web' ? 34 : 0;

  const parentApps = useMemo(
    () => filteredApps.filter((a) => a.user_type === 'parent' || a.user_type === 'both'),
    [filteredApps],
  );

  const navigateToApp = useCallback(
    (app: WebApp) => {
      if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      markAppCached(app.appId);
      router.push({
        pathname: '/webview',
        params: {
          url: app.appUrl,
          title: app.title,
          appId: String(app.appId),
          orientation: app.orientation ?? '',
          manifestId: app.manifestId ?? '',
          contentSource: app.contentSource ?? '',
          // Parent-targeted app: its time and reports belong to the parent.
          audience: 'parent',
        },
      });
    },
    [markAppCached],
  );

  const handleBack = useCallback(() => {
    router.push('/');
  }, []);

  const handleSettings = useCallback(() => {
    router.push('/settings');
  }, []);

  const handleSwitchLanguage = useCallback(
    (slot: 'primary' | 'secondary') => {
      if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      setSelectedLanguageSlot(slot);
      setShowLangSwitch(false);
    },
    [setSelectedLanguageSlot],
  );

  const totalAppSeconds = useMemo(
    () => Object.values(appUsageMap).reduce((sum, e) => sum + e.totalSeconds, 0),
    [appUsageMap],
  );

  const sortedAppUsage = useMemo(
    () => [...Object.values(appUsageMap)].sort((a, b) => b.totalSeconds - a.totalSeconds),
    [appUsageMap],
  );

  return (
    <View
      style={[
        styles.container,
        { paddingTop: insets.top + webTopInset, paddingBottom: webBottomInset },
      ]}
    >
      <StatusBar style="dark" />

      {/* ── Header ─────────────────────────────────────────────────── */}
      <View style={styles.header}>
        <Pressable
          onPress={handleBack}
          style={({ pressed }) => [styles.headerBtn, pressed && { opacity: 0.6 }]}
          hitSlop={10}
        >
          <Ionicons name="chevron-back" size={22} color={Colors.text} />
        </Pressable>
        <View style={styles.headerCenter}>
          <Ionicons name="person" size={16} color={Colors.secondary} />
          <Text style={styles.headerTitle}>{t('parent.title')}</Text>
        </View>
        <Pressable
          onPress={handleSettings}
          style={({ pressed }) => [styles.headerBtn, pressed && { opacity: 0.6 }]}
          hitSlop={10}
          testID="parent-settings-btn"
        >
          <Ionicons name="settings-outline" size={22} color={Colors.text} />
        </Pressable>
      </View>

      <AddChildModal
        visible={showAddChild}
        takenAvatarIds={takenAvatarIds}
        onCancel={() => setShowAddChild(false)}
        onConfirm={async (avatarId) => {
          const child = await addChildProfile(avatarId);
          setShowAddChild(false);
          if (child) setSelectedChildId(child.id);
        }}
      />

      {/* Name editor: an empty name restores the default "Child N". */}
      <Modal
        visible={nameDraft !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setNameDraft(null)}
      >
        <KeyboardAvoidingView
          style={styles.nameOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.nameCard}>
            <Text style={styles.nameTitle}>{t('children.nameTitle')}</Text>
            <TextInput
              value={nameDraft ?? ''}
              onChangeText={setNameDraft}
              placeholder={t('children.namePlaceholder')}
              placeholderTextColor={Colors.textMuted}
              maxLength={MAX_CHILD_NAME_LENGTH}
              autoFocus
              autoCapitalize="words"
              autoCorrect={false}
              returnKeyType="done"
              style={styles.nameInput}
              testID="parent-child-name-input"
            />
            <Text style={styles.nameHint}>{t('children.nameHint')}</Text>
            <View style={styles.nameButtons}>
              <Pressable
                onPress={() => setNameDraft(null)}
                style={({ pressed }) => [styles.nameBtn, styles.nameBtnSecondary, pressed && { opacity: 0.7 }]}
                testID="parent-child-name-cancel"
              >
                <Text style={styles.nameBtnSecondaryText}>{t('common.cancel')}</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  if (selectedChild) void renameChildProfile(selectedChild.id, nameDraft);
                  setNameDraft(null);
                }}
                style={({ pressed }) => [styles.nameBtn, styles.nameBtnPrimary, pressed && { opacity: 0.85 }]}
                testID="parent-child-name-save"
              >
                <Text style={styles.nameBtnPrimaryText}>{t('common.save')}</Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* ── Parent apps (hidden entirely when none are configured) ──── */}
        {parentApps.length > 0 && (
          <View style={styles.appsSection}>
            <View style={styles.sectionLabelRow}>
              <Text style={styles.sectionLabel}>{t('parent.resources')}</Text>
              {secondaryLanguage !== null && (
                <Pressable
                  onPress={() => setShowLangSwitch(true)}
                  style={({ pressed }) => [styles.globeBtn, pressed && { opacity: 0.6 }]}
                  hitSlop={8}
                  testID="parent-lang-switch-btn"
                >
                  <Ionicons name="globe-outline" size={20} color={Colors.primary} />
                  <Text style={styles.globeBtnText}>{selectedLanguage}</Text>
                </Pressable>
              )}
            </View>
            <View style={styles.appsGrid}>
              {parentApps.map((app) => (
                <Pressable
                  key={app.appId}
                  onPress={() => navigateToApp(app)}
                  style={({ pressed }) => [
                    styles.appCard,
                    pressed && styles.appCardPressed,
                  ]}
                  testID={`parent-app-${app.appId}`}
                  accessibilityRole="button"
                  accessibilityLabel={`${app.title}${app.development === true ? ', development content' : ''}`}
                >
                  <View style={styles.appIconWrapper}>
                    <Image
                      source={
                        buildInstalledIconUri(app)
                          ? { uri: buildInstalledIconUri(app)! }
                          : require('@/assets/images/icon.png')
                      }
                      style={styles.appIcon}
                      contentFit="cover"
                      transition={300}
                      placeholder={require('@/assets/images/icon.png')}
                    />
                    {!locallyAvailableAppIds.has(app.appId) && (
                      <View style={styles.cloudBadge}>
                        <Ionicons name="cloud-download-outline" size={13} color={Colors.white} />
                      </View>
                    )}
                    {app.development === true && (
                      <View style={styles.devBadge} accessibilityLabel="Development content">
                        <Text style={styles.devBadgeText}>DEV</Text>
                      </View>
                    )}
                  </View>
                  <Text style={styles.appTitle} numberOfLines={2}>
                    {formatLangShortTitle(app.title)}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        )}

        {/* ── Info cards ─────────────────────────────────────────────── */}
        <View style={styles.infoSection}>
          {/* Child row: whose stats the card below shows (UISPEC S5.1) */}
          <View style={styles.childRow} testID="parent-child-row">
            {childProfiles.map((child, i) => {
              const sel = selectedChild?.id === child.id;
              const source = getAvatarSource(child.avatarId);
              return (
                <Pressable
                  key={child.id}
                  onPress={() => setSelectedChildId(child.id)}
                  style={({ pressed }) => [
                    styles.childChip,
                    sel && styles.childChipSelected,
                    pressed && { opacity: 0.7 },
                  ]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: sel }}
                  accessibilityLabel={childName(child) ?? t('children.childN', { n: i + 1 })}
                  testID={`parent-child-${i}`}
                >
                  {source ? (
                    <Image source={source} style={styles.childChipImg} contentFit="contain" />
                  ) : (
                    <Ionicons name="happy" size={30} color={Colors.primary} />
                  )}
                </Pressable>
              );
            })}
            {childProfiles.length < MAX_CHILDREN && (
              <Pressable
                onPress={() => setShowAddChild(true)}
                style={({ pressed }) => [
                  styles.childChip,
                  styles.childChipAdd,
                  pressed && { opacity: 0.7 },
                ]}
                accessibilityRole="button"
                accessibilityLabel={t('children.add')}
                testID="parent-child-add"
              >
                <Ionicons name="add" size={30} color={Colors.secondary} />
              </Pressable>
            )}
          </View>

          {/* The selected child's name, with a pencil to edit it (UISPEC S5.1) */}
          {selectedChild ? (
            <View style={styles.childNameRow}>
              <Text style={styles.childNameText} numberOfLines={1} testID="parent-child-name">
                {childName(selectedChild) ??
                  t('children.childN', {
                    n: childProfiles.findIndex((c) => c.id === selectedChild.id) + 1,
                  })}
              </Text>
              <Pressable
                onPress={() => setNameDraft(childName(selectedChild) ?? '')}
                hitSlop={12}
                style={({ pressed }) => [styles.childNameEdit, pressed && { opacity: 0.6 }]}
                accessibilityRole="button"
                accessibilityLabel={t('children.editName')}
                testID="parent-child-name-edit"
              >
                <Ionicons name="pencil" size={18} color={Colors.primary} />
              </Pressable>
            </View>
          ) : null}

          {/* One card for the selected child: this week, then reading
              progress (UISPEC S5.2) */}
          <View style={styles.statsCard} testID="parent-stats-card">
          {(() => {
            const weekMinutes = Math.floor(weekTotalSeconds / 60);
            const goalPct = Math.min(weekMinutes / weeklyGoalMinutes, 1);
            const dayLabels = t('parent.dayInitials').split(',');
            // Use a chart baseline of at least 10 min so a single big day doesn't
            // dwarf the others, and so an empty week still draws an empty grid.
            const chartMaxSec = Math.max(...weekDailySeconds, 10 * 60);
            const showDetail = sortedAppUsage.length > 0 || totalAppSeconds > 0;
            return (
              <View>
                <View style={styles.weekHeaderRow}>
                  <Ionicons name="time-outline" size={22} color={Colors.secondary} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.usageSubLabel}>{t('parent.thisWeek')}</Text>
                    <Text>
                      <Text style={styles.weekTotalNum}>{weekMinutes}</Text>
                      <Text style={styles.weekGoalNum}>
                        {t('parent.ofGoalMin', { goal: weeklyGoalMinutes })}
                      </Text>
                    </Text>
                  </View>
                  {showDetail && (
                    <Pressable
                      onPress={() => setShowActivityDetail((v) => !v)}
                      style={({ pressed }) => [styles.detailToggleBtn, pressed && { opacity: 0.6 }]}
                      hitSlop={8}
                    >
                      <Text style={styles.detailToggleBtnText}>
                        {showActivityDetail ? t('common.hide') : t('common.details')}
                      </Text>
                      <Ionicons
                        name={showActivityDetail ? 'chevron-up' : 'chevron-down'}
                        size={14}
                        color={Colors.primary}
                      />
                    </Pressable>
                  )}
                </View>

                {/* Progress bar */}
                <View style={styles.progressTrack}>
                  <View style={[styles.progressFill, { width: `${goalPct * 100}%` }]} />
                </View>

                {/* Day columns */}
                <View style={styles.weekDayRow}>
                  {weekDailySeconds.map((sec, idx) => {
                    const isFuture = idx > weekTodayIndex;
                    const isToday = idx === weekTodayIndex;
                    const minutes = Math.floor(sec / 60);
                    const fillPct = sec > 0 ? Math.min(sec / chartMaxSec, 1) : 0;
                    // Award a star for any day where the child reached the
                    // 10-minute mark (600s). Future days never earn stars.
                    const earnedStar = !isFuture && sec >= 10 * 60;
                    return (
                      <View key={idx} style={styles.dayCol}>
                        <View style={styles.dayStarSlot}>
                          {earnedStar && (
                            <Ionicons name="star" size={12} color={Colors.primary} />
                          )}
                        </View>
                        <View style={styles.dayBarTrack}>
                          {!isFuture && sec > 0 && (
                            <View
                              style={[
                                styles.dayBarFill,
                                {
                                  // Floor at ~6% so non-zero days are visible
                                  height: `${Math.max(fillPct * 100, 6)}%`,
                                  backgroundColor: isToday ? Colors.primary : Colors.secondary,
                                },
                              ]}
                            />
                          )}
                        </View>
                        <Text
                          style={[
                            styles.dayLabel,
                            isToday && { color: Colors.primary, fontFamily: Fonts.heading },
                            isFuture && { color: Colors.textMuted },
                          ]}
                        >
                          {dayLabels[idx]}
                        </Text>
                        <Text
                          style={[
                            styles.dayMinutes,
                            isFuture && { color: Colors.textMuted },
                          ]}
                        >
                          {isFuture ? '—' : String(minutes)}
                        </Text>
                      </View>
                    );
                  })}
                </View>

                {showActivityDetail && (
                  <View style={styles.activityBreakdown}>
                    <View style={styles.activityRow}>
                      <Text style={[styles.activityTitle, styles.activityHeader]}>
                        {t('parent.totalAllTime')}
                      </Text>
                      <Text style={styles.activityTime}>{formatDuration(totalAppSeconds)}</Text>
                    </View>
                    {sortedAppUsage.map((entry) => (
                      <View key={entry.appId} style={styles.activityRow}>
                        <View style={styles.activityDot} />
                        <Text style={styles.activityTitle} numberOfLines={1}>
                          {formatLangShortTitle(entry.title)}
                        </Text>
                        <Text style={styles.activityTime}>{formatDuration(entry.totalSeconds)}</Text>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            );
          })()}

          {/* Reading progress: letters (Feed the Monster level) and books
              (minutes), per language */}
          {(() => {
            // Render one language row: lang label, "level / cap", and a 3-tier
            // colored progress bar (Beginning / Emergent / Early Reader).
            const renderFtmLangRow = (displayLang: string, withBorder = false) => {
              const crLang = getCrLang(displayLang);
              const totalLevels = getFtmTotalLevels(crLang);
              // Convert the raw 0-indexed maxLevel to a 1-based "levels
              // completed" count; 0 when there is no recorded play yet
              // (including a stored record with zero plays).
              const levelReached = ftmLevelsCompleted(ftmProgressMap[displayLang]);
              // Clamp into each reader stage, then convert to a percentage of
              // the language's total level cap so segment widths are stable
              // across languages with different caps.
              const beg = Math.max(0, Math.min(levelReached, FTM_STAGE_BEGINNING_END));
              const emg = Math.max(0, Math.min(levelReached, FTM_STAGE_EMERGENT_END) - FTM_STAGE_BEGINNING_END);
              const ear = Math.max(0, levelReached - FTM_STAGE_EMERGENT_END);
              const begPct = (beg / totalLevels) * 100;
              const emgPct = (emg / totalLevels) * 100;
              const earPct = (ear / totalLevels) * 100;
              return (
                <View
                  key={displayLang}
                  style={[styles.ftmRow, withBorder && styles.ftmRowBorder]}
                >
                  <View style={styles.ftmRowHeader}>
                    <Text style={styles.ftmLangLabel} numberOfLines={1}>
                      {t('parent.lettersLabel', { lang: displayLang })}
                    </Text>
                    <Text style={styles.ftmLevelCap}>
                      {t('parent.levelOf', { x: levelReached, y: totalLevels })}
                    </Text>
                  </View>
                  <View style={styles.ftmProgressTrack}>
                    {begPct > 0 && (
                      <View
                        style={[
                          styles.ftmProgressSeg,
                          { width: `${begPct}%`, backgroundColor: Colors.ftmStageBeginning },
                        ]}
                      />
                    )}
                    {emgPct > 0 && (
                      <View
                        style={[
                          styles.ftmProgressSeg,
                          { width: `${emgPct}%`, backgroundColor: Colors.ftmStageEmergent },
                        ]}
                      />
                    )}
                    {earPct > 0 && (
                      <View
                        style={[
                          styles.ftmProgressSeg,
                          { width: `${earPct}%`, backgroundColor: Colors.ftmStageEarly },
                        ]}
                      />
                    )}
                  </View>
                </View>
              );
            };
            // Books: minutes in all of that language's books together,
            // on a fixed 0 to 240 minute scale.
            const renderBooksRow = (displayLang: string) => {
              const minutes = bookMinutes(Object.values(appUsageMap), bookAppIdsFor(displayLang));
              return (
                <View key={`${displayLang}-books`} style={styles.ftmRow} testID="parent-books-row">
                  <View style={styles.ftmRowHeader}>
                    <Text style={styles.ftmLangLabel} numberOfLines={1}>
                      {t('parent.booksLabel', { lang: displayLang })}
                    </Text>
                    <Text style={styles.ftmLevelCap}>
                      {t('parent.minutesOf', { x: minutes, y: BOOK_MINUTES_GOAL })}
                    </Text>
                  </View>
                  <View style={styles.ftmProgressTrack}>
                    <View
                      style={[
                        styles.ftmProgressSeg,
                        {
                          width: `${bookBarFraction(minutes) * 100}%`,
                          backgroundColor: Colors.secondary,
                        },
                      ]}
                    />
                  </View>
                </View>
              );
            };
            return (
              <View style={styles.progressBlock}>
                <View style={styles.ftmHeader}>
                  <Ionicons name="book-outline" size={18} color={Colors.primary} />
                  <Text style={styles.ftmTitle}>{t('parent.progressTitle')}</Text>
                </View>
                {renderFtmLangRow(primaryLanguage)}
                {renderBooksRow(primaryLanguage)}
                {secondaryLanguage && renderFtmLangRow(secondaryLanguage, true)}
                {secondaryLanguage && renderBooksRow(secondaryLanguage)}
              </View>
            );
          })()}
          </View>

          {/* My Lit Coach: add, see or show the visit code (UISPEC S5.3) */}
          <LitCoachSection />

        </View>
      </ScrollView>

      {/* ── Language switch modal ──────────────────────────────────── */}
      <Modal
        visible={showLangSwitch}
        transparent
        animationType="fade"
        onRequestClose={() => setShowLangSwitch(false)}
      >
        <Pressable
          style={styles.langModalBackdrop}
          onPress={() => setShowLangSwitch(false)}
        >
          <View style={styles.langModalCard}>
            <Text style={styles.langModalTitle}>{t('home.switchLanguage')}</Text>
            {([
              { slot: 'primary' as const, label: primaryLanguage },
              ...(secondaryLanguage
                ? [{ slot: 'secondary' as const, label: secondaryLanguage }]
                : []),
            ]).map(({ slot, label }) => {
              const isActive = slot === selectedLanguageSlot;
              const duplicateLabel =
                secondaryLanguage !== null && primaryLanguage === secondaryLanguage;
              return (
                <Pressable
                  key={slot}
                  onPress={() => handleSwitchLanguage(slot)}
                  testID={`parent-language-slot-${slot}`}
                  style={({ pressed }) => [
                    styles.langOption,
                    isActive && styles.langOptionActive,
                    pressed && { opacity: 0.7 },
                  ]}
                >
                  <Text style={[styles.langOptionText, isActive && styles.langOptionTextActive]}>
                    {label}
                    {duplicateLabel ? ` ${t(slot === 'primary' ? 'lang.firstTag' : 'lang.secondTag')}` : ''}
                  </Text>
                  {isActive && (
                    <Ionicons name="checkmark-circle" size={20} color={Colors.primary} />
                  )}
                </Pressable>
              );
            })}
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderLight,
  },
  headerBtn: {
    width: 36,
    height: 36,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerCenter: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  headerTitle: {
    fontFamily: Fonts.heading,
    fontSize: 17,
    color: Colors.text,
  },
  scrollContent: {
    paddingBottom: 40,
  },
  appsSection: {
    paddingHorizontal: 20,
    paddingTop: 24,
    paddingBottom: 8,
  },
  sectionLabel: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 12,
    color: Colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  sectionLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  globeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.primary,
  },
  globeBtnText: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 12,
    color: Colors.primary,
    maxWidth: 110,
  },
  langModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  langModalCard: {
    backgroundColor: Colors.card,
    borderRadius: 16,
    padding: 20,
    width: 280,
    gap: 8,
  },
  langModalTitle: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 15,
    color: Colors.text,
    marginBottom: 4,
    textAlign: 'center',
  },
  langOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 8,
    backgroundColor: Colors.background,
  },
  langOptionActive: {
    backgroundColor: `${Colors.primary}18`,
  },
  langOptionText: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 15,
    color: Colors.text,
  },
  langOptionTextActive: {
    color: Colors.primary,
    fontFamily: Fonts.bodySemibold,
  },
  appsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 16,
  },
  appCard: {
    alignItems: 'center',
    width: 88,
  },
  appCardPressed: {
    opacity: 0.7,
    transform: [{ scale: 0.95 }],
  },
  appIconWrapper: {
    width: 80,
    height: 80,
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: Colors.borderLight,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 4,
  },
  appIcon: {
    width: '100%',
    height: '100%',
  },
  cloudBadge: {
    position: 'absolute',
    bottom: 4,
    right: 4,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  devBadge: {
    position: 'absolute',
    bottom: 4,
    left: 4,
    height: 18,
    paddingHorizontal: 5,
    borderRadius: 4,
    backgroundColor: Colors.primaryDeep,
    alignItems: 'center',
    justifyContent: 'center',
  },
  devBadgeText: {
    color: Colors.white,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  appTitle: {
    marginTop: 6,
    fontSize: 11,
    fontFamily: Fonts.bodyMedium,
    color: Colors.text,
    textAlign: 'center',
    lineHeight: 14,
    maxWidth: 88,
  },
  infoSection: {
    paddingHorizontal: 20,
    paddingTop: 28,
    gap: 12,
  },
  childRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 14,
    marginBottom: 10,
  },
  childNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
    marginBottom: 10,
  },
  childNameText: {
    flexShrink: 1,
    fontFamily: Fonts.heading,
    fontSize: 20,
    lineHeight: 26,
    color: Colors.text,
  },
  childNameEdit: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primaryWash,
  },
  nameOverlay: {
    flex: 1,
    backgroundColor: Colors.overlay,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  nameCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: Colors.card,
    borderRadius: 16,
    padding: 24,
    gap: 12,
  },
  nameTitle: {
    fontFamily: Fonts.heading,
    fontSize: 20,
    color: Colors.text,
  },
  nameInput: {
    minHeight: 52,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: 8,
    paddingHorizontal: 14,
    fontFamily: Fonts.body,
    fontSize: 18,
    color: Colors.text,
    backgroundColor: Colors.card,
  },
  nameHint: {
    fontFamily: Fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: Colors.textLight,
  },
  nameButtons: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 4,
  },
  nameBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nameBtnPrimary: {
    backgroundColor: Colors.primary,
  },
  nameBtnPrimaryText: {
    fontFamily: Fonts.heading,
    fontSize: 16,
    color: Colors.onPrimary,
  },
  nameBtnSecondary: {
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
  },
  nameBtnSecondaryText: {
    fontFamily: Fonts.heading,
    fontSize: 16,
    color: Colors.primary,
  },
  childChip: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: Colors.card,
    borderWidth: 3,
    borderColor: Colors.borderLight,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  childChipSelected: {
    borderColor: Colors.primary,
  },
  childChipAdd: {
    borderStyle: 'dashed',
  },
  childChipImg: {
    width: 50,
    height: 50,
  },
  usageTotalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
  },
  usageTotalLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  detailToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: Colors.borderLight,
  },
  detailToggleBtnText: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 13,
    color: Colors.primary,
  },
  activityBreakdown: {
    borderTopWidth: 1,
    borderTopColor: Colors.borderLight,
    paddingTop: 10,
    paddingBottom: 6,
    gap: 2,
  },
  activityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    gap: 10,
  },
  activityDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Colors.primary,
  },
  activityTitle: {
    flex: 1,
    fontFamily: Fonts.body,
    fontSize: 13,
    color: Colors.text,
  },
  activityTime: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 12,
    color: Colors.textLight,
  },
  usageRow: {
    flexDirection: 'row',
    paddingVertical: 16,
  },
  usageStat: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
  },
  usageDivider: {
    width: 1,
    backgroundColor: Colors.borderLight,
    marginVertical: 4,
  },
  usageNumber: {
    fontFamily: Fonts.heading,
    fontSize: 22,
    color: Colors.text,
  },
  usageSubLabel: {
    fontFamily: Fonts.body,
    fontSize: 11,
    color: Colors.textMuted,
  },
  weekHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingTop: 12,
    paddingBottom: 8,
  },
  weekTotalNum: {
    fontFamily: Fonts.heading,
    fontSize: 20,
    color: Colors.text,
  },
  weekGoalNum: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 14,
    color: Colors.textMuted,
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.borderLight,
    overflow: 'hidden',
    marginBottom: 10,
  },
  progressFill: {
    height: '100%',
    backgroundColor: Colors.primary,
    borderRadius: 4,
  },
  weekDayRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingBottom: 10,
    gap: 4,
  },
  dayCol: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  dayStarSlot: {
    height: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayBarTrack: {
    width: '70%',
    height: 28,
    backgroundColor: Colors.borderLight,
    borderRadius: 4,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  dayBarFill: {
    width: '100%',
    borderTopLeftRadius: 4,
    borderTopRightRadius: 4,
  },
  dayLabel: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 11,
    color: Colors.text,
    marginTop: 2,
  },
  dayMinutes: {
    fontFamily: Fonts.body,
    fontSize: 10,
    color: Colors.textLight,
  },
  activityHeader: {
    color: Colors.textMuted,
    fontSize: 12,
  },
  statsCard: {
    backgroundColor: Colors.card,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderWidth: 1,
    borderColor: Colors.borderLight,
  },
  progressBlock: {
    borderTopWidth: 1,
    borderTopColor: Colors.borderLight,
    paddingTop: 12,
    gap: 6,
  },
  ftmHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 2,
  },
  ftmTitle: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 13,
    color: Colors.text,
  },
  ftmRow: {
    paddingVertical: 4,
    gap: 6,
  },
  ftmRowBorder: {
    borderTopWidth: 1,
    borderTopColor: Colors.borderLight,
    paddingTop: 10,
  },
  ftmRowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  ftmLangLabel: {
    fontFamily: Fonts.body,
    fontSize: 13,
    color: Colors.textLight,
    flex: 1,
  },
  ftmLevel: {
    fontFamily: Fonts.heading,
    fontSize: 20,
    color: Colors.primary,
  },
  ftmLevelCap: {
    fontFamily: Fonts.bodyMedium,
    fontSize: 13,
    color: Colors.textLight,
  },
  ftmProgressTrack: {
    flexDirection: 'row',
    height: 8,
    borderRadius: 4,
    backgroundColor: Colors.borderLight,
    overflow: 'hidden',
  },
  ftmProgressSeg: {
    height: '100%',
  },
  // Container that hosts the absolutely-positioned milestone markers
  // (dot + 2-line label) directly under the progress bar. Height is sized
  // for the dot (8px) + small gap + 2 text lines at fontSize 9.
});
