import React, { useCallback, useMemo } from 'react';
import {
  StyleSheet,
  View,
  Text,
  FlatList,
  RefreshControl,
  Platform,
  Pressable,
} from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import Colors from '@/constants/colors';
import { t } from '@/lib/i18n';
import { useAppContext } from '@/lib/AppContext';
import { Image } from 'expo-image';
import { getAvatarSource } from '@/lib/avatars';
import { WebApp } from '@/lib/types';
import AppCard from '@/components/AppCard';
import LoadingSkeleton from '@/components/LoadingSkeleton';
import { isServerFreeMode } from '@/lib/serverFreeMode';
import { Fonts } from '@/constants/theme';

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const {
    filteredApps,
    selectedLanguage,
    isLoading,
    error,
    isOfflineFallback,
    refresh,
    markAppCached,
    locallyAvailableAppIds,
    enterChildArea,
    exitChildArea,
    childAvatarId,
  } = useAppContext();
  // The avatar of the child who is playing, so it is clear whose profile
  // is in use (UISPEC S3).
  const activeAvatarSource = getAvatarSource(childAvatarId);


  // Child-only play tracking: time on this screen counts toward the
  // ad-conversion play milestones, and entering it starts a child session.
  useFocusEffect(
    useCallback(() => {
      enterChildArea();
      return () => exitChildArea();
    }, [enterChildArea, exitChildArea]),
  );

  const webTopInset = Platform.OS === 'web' ? 67 : 0;
  const webBottomInset = Platform.OS === 'web' ? 34 : 0;

  // Child apps only — parent apps live on the parent home screen
  const childApps = useMemo(
    () => filteredApps.filter((a) => a.user_type !== 'parent'),
    [filteredApps],
  );

  // ─── Navigation ────────────────────────────────────────────────────────────
  const navigateToApp = useCallback(
    (app: WebApp) => {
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
        },
      });
    },
    [markAppCached],
  );

  const handleAppPress = useCallback(
    (app: WebApp) => {
      navigateToApp(app);
    },
    [navigateToApp],
  );

  // ─── Render helpers ────────────────────────────────────────────────────────
  const renderItem = useCallback(
    ({ item, index }: { item: WebApp; index: number }) => (
      <AppCard
        app={item}
        onPress={handleAppPress}
        index={index}
        isCached={locallyAvailableAppIds.has(item.appId)}
      />
    ),
    [handleAppPress, locallyAvailableAppIds],
  );

  const keyExtractor = useCallback((item: WebApp) => String(item.appId), []);


  const ListEmpty = useCallback(() => {
    if (isLoading) return null;
    return (
      <View style={styles.emptyContainer}>
        <Ionicons name="book-outline" size={48} color={Colors.textMuted} />
        <Text style={styles.emptyTitle}>{t('home.emptyTitle')}</Text>
        <Text style={styles.emptyText}>{t('home.emptyBody')}</Text>
      </View>
    );
  }, [isLoading]);

  const handleBack = useCallback(() => {
    if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.back();
  }, []);

  const HeaderBar = () => (
    <View>
      <View style={styles.header}>
        <Pressable
          onPress={handleBack}
          style={({ pressed }) => [styles.backBtn, pressed && { opacity: 0.6 }]}
          hitSlop={8}
          testID="home-back-button"
        >
          <Ionicons name="arrow-back" size={24} color={Colors.text} />
        </Pressable>
        {activeAvatarSource ? (
          <Image
            source={activeAvatarSource}
            style={styles.headerAvatar}
            contentFit="contain"
            testID="home-active-child-avatar"
          />
        ) : (
          <LinearGradient
            colors={[Colors.primary, Colors.primaryDark]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.headerGradient}
          >
            <Ionicons name="book" size={28} color={Colors.white} />
          </LinearGradient>
        )}
        <View style={styles.headerTextContainer}>
          <Text style={styles.headerTitle}>{t('app.title')}</Text>
          <Text style={styles.headerSubtitle}>{selectedLanguage}</Text>
        </View>
      </View>

      {/* Server-Free Mode intentionally serves saved/bundled content with no
          network attempt — the "Offline" banner would be noise there. */}
      {isOfflineFallback && !isServerFreeMode() && (
        <View style={styles.offlineBanner}>
          <Ionicons name="cloud-offline-outline" size={14} color={Colors.text} />
          <Text style={styles.offlineBannerText}>
            {t('home.offlineBanner')}
          </Text>
          <Pressable onPress={refresh} hitSlop={8}>
            <Ionicons name="refresh-outline" size={14} color={Colors.white} />
          </Pressable>
        </View>
      )}
    </View>
  );

  if (isLoading) {
    return (
      <View style={[styles.container, { paddingTop: insets.top + webTopInset }]}>
        <StatusBar style="dark" />
        <HeaderBar />
        <LoadingSkeleton />
      </View>
    );
  }

  if (error) {
    return (
      <View
        style={[
          styles.container,
          styles.centerContent,
          { paddingTop: insets.top + webTopInset },
        ]}
      >
        <StatusBar style="dark" />
        <Ionicons name="cloud-offline-outline" size={56} color={Colors.textMuted} />
        <Text style={styles.errorTitle}>{t('home.emptyTitle')}</Text>
        <Text style={styles.errorText}>{t('common.connectShort')}</Text>
        <Pressable
          onPress={refresh}
          style={({ pressed }) => [
            styles.retryButton,
            pressed && styles.retryButtonPressed,
          ]}
        >
          <Ionicons name="refresh" size={20} color={Colors.white} />
          <Text style={styles.retryText}>{t('common.tryAgain')}</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View
      style={[
        styles.container,
        { paddingTop: insets.top + webTopInset, paddingBottom: webBottomInset },
      ]}
    >
      <StatusBar style="dark" />
      <HeaderBar />
      <FlatList
        data={childApps}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        numColumns={3}
        ListEmptyComponent={ListEmpty}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isLoading}
            onRefresh={refresh}
            tintColor={Colors.primary}
            colors={[Colors.primary]}
          />
        }
        columnWrapperStyle={styles.row}
      />

    </View>
  );
}

const styles = StyleSheet.create({
  headerAvatar: {
    width: 52,
    height: 52,
  },
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  centerContent: {
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
    gap: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 16,
    gap: 10,
  },
  backBtn: {
    width: 36,
    height: 36,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 8,
  },
  headerGradient: {
    width: 48,
    height: 48,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTextContainer: {
    flex: 1,
  },
  headerTitle: {
    fontFamily: Fonts.heading,
    fontSize: 22,
    color: Colors.text,
  },
  headerSubtitle: {
    fontFamily: Fonts.body,
    fontSize: 13,
    color: Colors.textLight,
    marginTop: 1,
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.accent,
    paddingHorizontal: 16,
    paddingVertical: 7,
  },
  offlineBannerText: {
    flex: 1,
    fontFamily: Fonts.body,
    fontSize: 12,
    color: Colors.text,
  },
  listContent: {
    paddingHorizontal: 12,
    paddingBottom: 24,
  },
  row: {
    justifyContent: 'flex-start',
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
    gap: 8,
  },
  emptyTitle: {
    fontFamily: Fonts.heading,
    fontSize: 18,
    color: Colors.text,
    marginTop: 8,
  },
  emptyText: {
    fontFamily: Fonts.body,
    fontSize: 14,
    color: Colors.textLight,
    textAlign: 'center',
    maxWidth: 260,
  },
  errorTitle: {
    fontFamily: Fonts.heading,
    fontSize: 20,
    color: Colors.text,
    marginTop: 8,
  },
  errorText: {
    fontFamily: Fonts.body,
    fontSize: 14,
    color: Colors.textLight,
    textAlign: 'center',
    maxWidth: 280,
  },
  retryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.primary,
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 8,
    gap: 8,
    marginTop: 8,
  },
  retryButtonPressed: {
    opacity: 0.8,
    transform: [{ scale: 0.97 }],
  },
  retryText: {
    fontFamily: Fonts.bodySemibold,
    fontSize: 15,
    color: Colors.white,
  },
});
