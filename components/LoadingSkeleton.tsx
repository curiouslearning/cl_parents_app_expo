import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withTiming,
  Easing,
} from 'react-native-reanimated';
import Colors from '@/constants/colors';

function SkeletonItem() {
  const opacity = useSharedValue(0.3);

  useEffect(() => {
    opacity.value = withRepeat(
      withTiming(1, { duration: 800, easing: Easing.inOut(Easing.ease) }),
      -1,
      true
    );
  }, []);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));

  return (
    <View style={styles.item}>
      <Animated.View style={[styles.iconSkeleton, animatedStyle]} />
      <Animated.View style={[styles.textSkeleton, animatedStyle]} />
    </View>
  );
}

export default function LoadingSkeleton() {
  return (
    <View style={styles.container}>
      <View style={styles.headerSkeleton}>
        <View style={styles.pickerSkeleton} />
      </View>
      <View style={styles.grid}>
        {Array.from({ length: 9 }).map((_, i) => (
          <SkeletonItem key={i} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 16,
  },
  headerSkeleton: {
    marginBottom: 20,
  },
  pickerSkeleton: {
    height: 44,
    borderRadius: 8,
    backgroundColor: Colors.border,
    opacity: 0.4,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  item: {
    width: '33.33%',
    alignItems: 'center',
    padding: 8,
    marginBottom: 16,
  },
  iconSkeleton: {
    width: 88,
    height: 88,
    borderRadius: 16,
    backgroundColor: Colors.border,
  },
  textSkeleton: {
    width: 64,
    height: 10,
    borderRadius: 5,
    backgroundColor: Colors.border,
    marginTop: 8,
  },
});
