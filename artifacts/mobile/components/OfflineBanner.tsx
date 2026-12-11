import {Pressable, StyleSheet, Text, View} from 'react-native';
import {Feather} from '@expo/vector-icons';
import {useTheme} from '@/contexts/ThemeContext';
import {useOffline} from '@/hooks/useOffline';

interface OfflineBannerProps {
  showingCached?: boolean;
  savedAt?: string | null;
  onRetry?: () => void;
}

export function OfflineBanner({
  showingCached = false,
  savedAt,
  onRetry,
}: OfflineBannerProps) {
  const {isOffline, recheck} = useOffline();
  const {theme} = useTheme();

  if (!isOffline && !showingCached) return null;

  const formattedTime = savedAt
    ? new Date(savedAt).toLocaleTimeString([], {
        hour: 'numeric',
        minute: '2-digit',
      })
    : null;

  const message = isOffline
    ? formattedTime
      ? `Offline — showing saved info from ${formattedTime}`
      : 'Offline — showing saved info when available'
    : formattedTime
      ? `Showing saved info from ${formattedTime}`
      : 'Showing saved info';

  const handleRetry = () => {
    void recheck();
    onRetry?.();
  };

  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={[
        styles.banner,
        {
          backgroundColor: theme.colors.warmBg,
          borderBottomColor: theme.colors.warm,
        },
      ]}
    >
      <Feather name="wifi-off" size={15} color={theme.colors.warmInk} />
      <Text style={[styles.text, {color: theme.colors.warmInk}]}>
        {message}
      </Text>
      {onRetry ? (
        <Pressable
          onPress={handleRetry}
          accessibilityRole="button"
          accessibilityLabel="Retry connection"
          style={[styles.retryBtn, {borderColor: theme.colors.warmInk}]}
        >
          <Text style={[styles.retryText, {color: theme.colors.warmInk}]}>
            Retry
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
    paddingHorizontal: 16,
    gap: 8,
    borderBottomWidth: 1,
  },
  text: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    fontFamily: 'Inter_600SemiBold',
  },
  retryBtn: {
    minHeight: 32,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryText: {
    fontSize: 12,
    fontFamily: 'Inter_700Bold',
  },
});
