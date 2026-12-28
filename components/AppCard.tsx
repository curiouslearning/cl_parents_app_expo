import React, { useCallback } from 'react';
import { StyleSheet, View, Pressable, Platform, Text } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Colors from '@/constants/colors';
import { WebApp } from '@/lib/types';
import { buildInstalledIconUri } from '@/lib/offlineGames';

interface AppCardProps {
  app: WebApp;
  onPress: (app: WebApp) => void;
  index: number;
  isCached: boolean;
}

export default function AppCard({ app, onPress, index, isCached }: AppCardProps) {
  // buildInstalledIconUri reads the registry of installed apps, which React
  // Compiler cannot see: memoized, a tile would keep "no icon" after its
  // download finished.
  'use no memo';
  const handlePress = useCallback(() => {
    if (Platform.OS !== 'web') {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    onPress(app);
  }, [app, onPress]);

  // Icons are installed manifest content. Never let Image fetch appIconUrl:
  // stale/unavailable local artifacts show the application placeholder.
  const iconUri = buildInstalledIconUri(app);
  const iconSource = iconUri
    ? { uri: iconUri }
    : require('@/assets/images/icon.png');

  return (
    <Pressable
      onPress={handlePress}
      style={({ pressed }) => [
        styles.container,
        pressed && styles.pressed,
      ]}
      testID={`app-card-${app.appId}`}
      accessibilityRole="button"
      accessibilityLabel={`${app.title || app.languageInEnglishName || `App ${app.appId}`}${app.development ? ', development content' : ''}`}
    >
      <View style={styles.iconContainer}>
        <Image
          source={iconSource}
          style={styles.icon}
          contentFit="cover"
          transition={300}
          placeholder={require('@/assets/images/icon.png')}
        />
        {!isCached && (
          <View style={styles.badge}>
            <Ionicons name="wifi-outline" size={14} color={Colors.white} />
          </View>
        )}
        {app.development === true && (
          <View style={styles.devBadge} accessibilityLabel="Development content">
            <Text style={styles.devBadgeText}>DEV</Text>
          </View>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    padding: 8,
    width: '33.33%' as const,
  },
  pressed: {
    opacity: 0.7,
    transform: [{ scale: 0.95 }],
  },
  iconContainer: {
    width: 88,
    height: 88,
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: Colors.borderLight,
    elevation: 4,
    shadowColor: Colors.black,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
  },
  icon: {
    width: '100%',
    height: '100%',
  },
  badge: {
    position: 'absolute',
    bottom: 4,
    right: 4,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  devBadge: {
    position: 'absolute',
    bottom: 4,
    left: 4,
    paddingHorizontal: 5,
    height: 18,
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
});
