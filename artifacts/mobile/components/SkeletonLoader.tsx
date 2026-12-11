import {useEffect} from 'react';
import {
  StyleSheet,
  View,
  type DimensionValue,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import {useTheme} from '@/contexts/ThemeContext';

interface SkeletonBoxProps {
  width?: DimensionValue;
  height?: number;
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
}

export function SkeletonBox({
  width = '100%',
  height = 16,
  borderRadius = 6,
  style,
}: SkeletonBoxProps) {
  const {theme} = useTheme();
  const opacity = useSharedValue(0.45);

  useEffect(() => {
    opacity.value = withRepeat(
      withSequence(
        withTiming(0.85, {duration: 750}),
        withTiming(0.4, {duration: 750}),
      ),
      -1,
      false,
    );
  }, [opacity]);

  const animStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));

  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        {
          width,
          height,
          borderRadius,
          backgroundColor: theme.colors.line,
        },
        animStyle,
        style,
      ]}
    />
  );
}

export function StatusScreenSkeleton() {
  const {theme} = useTheme();
  return (
    <View
      style={styles.stack}
      accessibilityLabel="Loading monthly status"
      accessibilityRole="progressbar"
    >
      <View
        style={[
          styles.card,
          {
            backgroundColor: theme.colors.surface,
            borderColor: theme.colors.line,
            borderRadius: theme.radii.card,
          },
        ]}
      >
        <SkeletonBox width="45%" height={14} />
        <SkeletonBox width="85%" height={20} />
        <SkeletonBox width="70%" height={14} />
      </View>

      <View style={styles.row}>
        {[0, 1, 2].map(idx => (
          <View
            key={idx}
            style={[
              styles.tile,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.line,
                borderRadius: theme.radii.card,
              },
            ]}
          >
            <SkeletonBox width="60%" height={11} />
            <SkeletonBox width="40%" height={24} />
          </View>
        ))}
      </View>

      {[0, 1].map(idx => (
        <View
          key={idx}
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.line,
              borderRadius: theme.radii.card,
            },
          ]}
        >
          <SkeletonBox width="50%" height={18} />
          <View style={styles.pillRow}>
            <SkeletonBox
              width={96}
              height={24}
              borderRadius={theme.radii.tag}
            />
            <SkeletonBox
              width={110}
              height={24}
              borderRadius={theme.radii.tag}
            />
          </View>
          <SkeletonBox width="90%" height={14} />
        </View>
      ))}
    </View>
  );
}

export function QueueCardSkeleton({count = 3}: {count?: number}) {
  const {theme} = useTheme();
  return (
    <View
      style={styles.stack}
      accessibilityLabel="Loading review queue"
      accessibilityRole="progressbar"
    >
      {Array.from({length: count}).map((_, idx) => (
        <View
          key={idx}
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.line,
              borderRadius: theme.radii.card,
            },
          ]}
        >
          <View style={styles.pillRow}>
            <SkeletonBox
              width={68}
              height={22}
              borderRadius={theme.radii.tag}
            />
            <SkeletonBox
              width={58}
              height={22}
              borderRadius={theme.radii.tag}
            />
            <SkeletonBox
              width={74}
              height={22}
              borderRadius={theme.radii.tag}
            />
          </View>
          <SkeletonBox width="75%" height={17} />
          <SkeletonBox width="60%" height={13} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: {gap: 12},
  row: {flexDirection: 'row', gap: 10},
  tile: {
    flex: 1,
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  card: {
    borderWidth: 1,
    padding: 16,
    gap: 10,
  },
  pillRow: {
    flexDirection: 'row',
    gap: 8,
  },
});
