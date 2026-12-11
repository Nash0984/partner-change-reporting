import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useRouter} from 'expo-router';
import {Feather} from '@expo/vector-icons';
import {DESIGN_THEMES} from '@workspace/design-tokens';
import {useTheme} from '@/contexts/ThemeContext';
import {OfflineBanner} from '@/components/OfflineBanner';
import {
  ActionButton,
  AlertBanner,
  ScreenHeader,
  StatusTag,
  SurfaceCard,
  useHeadingFont,
} from '@/components/UiPrimitives';

export default function DesignSyncScreen() {
  const {
    themeId,
    theme,
    themes,
    syncing,
    lastSyncedAt,
    syncError,
    setThemeId,
    refreshTheme,
  } = useTheme();
  const insets = useSafeAreaInsets();
  const headingFont = useHeadingFont();
  const router = useRouter();

  return (
    <View style={[styles.screen, {backgroundColor: theme.colors.bg}]}>
      <ScreenHeader
        kicker="Shared design language"
        title="Live theme sync"
        subtitle="Synced with the web portal through @workspace/design-tokens"
      />

      <OfflineBanner onRetry={() => void refreshTheme()} />

      <ScrollView
        contentContainerStyle={[
          styles.content,
          {paddingBottom: insets.bottom + 104},
        ]}
        refreshControl={
          <RefreshControl
            refreshing={syncing}
            onRefresh={() => void refreshTheme()}
            tintColor={theme.colors.accent}
          />
        }
      >
        <SurfaceCard accentTop={theme.colors.accent}>
          <View style={styles.syncHeader}>
            <View style={{flex: 1, gap: 3}}>
              <Text
                style={[
                  styles.sectionTitle,
                  {color: theme.colors.ink, fontFamily: headingFont},
                ]}
              >
                Active: {theme.name}
              </Text>
              <Text style={[styles.smallMeta, {color: theme.colors.muted}]}>
                {lastSyncedAt
                  ? `Synced with API server (${new Date(lastSyncedAt).toLocaleTimeString()})`
                  : 'Waiting for initial sync'}
              </Text>
            </View>
            <StatusTag
              label={syncError ? 'Offline' : 'Live sync'}
              tone={syncError ? 'warn' : 'good'}
            />
          </View>

          {syncError ? <AlertBanner tone="warn" message={syncError} /> : null}

          <Text style={[styles.bodyText, {color: theme.colors.muted}]}>
            Switching a design option here or in the web portal updates both
            apps using the exact same color, typography, radius, and
            plain-language glossary tokens.
          </Text>
          <ActionButton
            testID="sync-theme-now-btn"
            label="Check web theme now"
            variant="secondary"
            icon="refresh-cw"
            loading={syncing}
            onPress={() => void refreshTheme()}
          />
          <ActionButton
            testID="theme-open-reference-btn"
            label="Program rules & citations"
            variant="secondary"
            icon="book-open"
            onPress={() => router.push('/reference')}
          />
        </SurfaceCard>

        <View
          accessibilityRole="radiogroup"
          accessibilityLabel="Shared design themes"
          style={styles.list}
        >
          {themes.map(opt => {
            const t = DESIGN_THEMES[opt.id];
            const selected = opt.id === themeId;
            return (
              <Pressable
                key={opt.id}
                testID={`theme-option-${opt.id}`}
                accessibilityRole="radio"
                accessibilityLabel={`${t.name}, ${t.patternLabel}`}
                accessibilityState={{checked: selected}}
                onPress={() => void setThemeId(opt.id)}
              >
                <SurfaceCard
                  accentTop={t.colors.accent}
                  style={
                    selected
                      ? {
                          borderColor: t.colors.accent,
                          borderWidth: 2,
                        }
                      : undefined
                  }
                >
                  <View style={styles.optionHead}>
                    <View style={{flex: 1, gap: 2}}>
                      <Text
                        style={[
                          styles.optionTitle,
                          {color: theme.colors.ink, fontFamily: headingFont},
                        ]}
                      >
                        {t.name}
                      </Text>
                      <Text
                        style={[
                          styles.optionPattern,
                          {color: theme.colors.muted},
                        ]}
                      >
                        {t.patternLabel}
                      </Text>
                    </View>
                    {selected ? (
                      <StatusTag label="Active" tone="good" />
                    ) : (
                      <Feather
                        name="chevron-right"
                        size={18}
                        color={theme.colors.muted}
                      />
                    )}
                  </View>

                  <View style={styles.swatchRow}>
                    {[
                      t.colors.chrome,
                      t.colors.accent,
                      t.colors.bg,
                      t.colors.good,
                      t.colors.urgent,
                    ].map((hex, idx) => (
                      <View
                        key={`${opt.id}-${idx}`}
                        style={[
                          styles.swatch,
                          {
                            backgroundColor: hex,
                            borderColor: theme.colors.line,
                            borderRadius: Math.min(t.radii.tag, 6),
                          },
                        ]}
                      />
                    ))}
                  </View>

                  <Text style={[styles.smallMeta, {color: theme.colors.muted}]}>
                    {t.hypothesis}
                  </Text>
                </SurfaceCard>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {flex: 1},
  content: {padding: 16, gap: 12},
  list: {gap: 12},
  syncHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  sectionTitle: {fontSize: 17, fontWeight: '700'},
  bodyText: {fontSize: 14, lineHeight: 20, fontFamily: 'Inter_400Regular'},
  optionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  optionTitle: {fontSize: 16, fontWeight: '700'},
  optionPattern: {fontSize: 12, fontFamily: 'Inter_600SemiBold'},
  swatchRow: {flexDirection: 'row', gap: 8, marginVertical: 2},
  swatch: {width: 28, height: 22, borderWidth: 1},
  smallMeta: {fontSize: 13, lineHeight: 18, fontFamily: 'Inter_400Regular'},
});
