import {useCallback, useEffect, useState} from 'react';
import {RefreshControl, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useRouter} from 'expo-router';
import {Feather} from '@expo/vector-icons';
import {
  NO_ACTION_CONFIRMATION,
  PRE_CONSENT_NOTICE,
} from '@workspace/design-tokens';
import {useTheme} from '@/contexts/ThemeContext';
import {useAuth} from '@/contexts/AuthContext';
import {fetchPersonStatus, type PersonStatusResponse} from '@/lib/api';
import {
  beginCacheRequest,
  isCacheRequestCurrent,
  personStatusCacheKey,
} from '@/lib/cache';
import {OfflineBanner} from '@/components/OfflineBanner';
import {
  ActionButton,
  NoActionNoticeCard,
  ScreenHeader,
  StatusTag,
  SurfaceCard,
  useHeadingFont,
} from '@/components/UiPrimitives';

export default function NoticesScreen() {
  const {theme} = useTheme();
  const {personSession} = useAuth();
  const insets = useSafeAreaInsets();
  const headingFont = useHeadingFont();
  const router = useRouter();

  const [statusData, setStatusData] = useState<PersonStatusResponse | null>(
    null,
  );
  const [refreshing, setRefreshing] = useState(false);

  const loadNotice = useCallback(
    async (isActive: () => boolean = () => true) => {
      if (!personSession?.token || !isActive()) return;
      const cacheKey = personStatusCacheKey(personSession.caseId);
      const revision = beginCacheRequest(cacheKey);
      const isCurrent = () =>
        isActive() && isCacheRequestCurrent(cacheKey, revision);
      setRefreshing(true);
      try {
        const data = await fetchPersonStatus(personSession.token);
        if (isCurrent()) setStatusData(data);
      } catch {
        // Keep fallback official notice format if offline or unavailable.
      } finally {
        if (isCurrent()) setRefreshing(false);
      }
    },
    [personSession?.token, personSession?.caseId],
  );

  useEffect(() => {
    let active = true;
    if (personSession?.token) {
      setStatusData(null);
      void loadNotice(() => active);
    } else {
      setStatusData(null);
      setRefreshing(false);
    }
    return () => {
      active = false;
    };
  }, [personSession?.token, loadNotice]);

  const activeNotice = statusData?.noActionNotice ?? NO_ACTION_CONFIRMATION;

  return (
    <View style={[styles.screen, {backgroundColor: theme.colors.bg}]}>
      <ScreenHeader
        kicker="Plain-language notices"
        title="Notices & rights"
        subtitle="Health coverage renewal notice, sharing rules, and interpreter help"
      />

      <OfflineBanner
        onRetry={personSession ? () => void loadNotice() : undefined}
      />

      <ScrollView
        contentContainerStyle={[
          styles.content,
          {paddingBottom: insets.bottom + 104},
        ]}
        refreshControl={
          personSession ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void loadNotice()}
              tintColor={theme.colors.accent}
            />
          ) : undefined
        }
      >
        <View style={styles.sectionHeadRow}>
          <Text
            accessibilityRole="header"
            style={[
              styles.groupHeading,
              {color: theme.colors.ink, fontFamily: headingFont},
            ]}
          >
            Medicaid renewal notice
          </Text>
          <StatusTag
            label={
              personSession ? `Case ${personSession.caseId}` : 'Format preview'
            }
            tone={personSession ? 'good' : 'info'}
          />
        </View>

        <NoActionNoticeCard notice={activeNotice} />

        <SurfaceCard accentTop={theme.colors.accent}>
          <View style={styles.cardHeaderRow}>
            <Feather name="book-open" size={18} color={theme.colors.accent} />
            <Text
              style={[
                styles.sectionTitle,
                {color: theme.colors.ink, fontFamily: headingFont},
              ]}
            >
              Work rules & exemptions
            </Text>
          </View>
          <Text style={[styles.bodyText, {color: theme.colors.muted}]}>
            See which work activities, training hours, and exemption or
            exclusion rules apply to SNAP and Medicaid, with official federal
            citations.
          </Text>
          <ActionButton
            testID="open-reference-btn"
            label="View SNAP & Medicaid rules"
            variant="secondary"
            icon="arrow-right"
            onPress={() => router.push('/reference')}
          />
        </SurfaceCard>

        <SurfaceCard>
          <View style={styles.cardHeaderRow}>
            <Feather name="shield" size={18} color={theme.colors.accent} />
            <Text
              style={[
                styles.sectionTitle,
                {color: theme.colors.ink, fontFamily: headingFont},
              ]}
            >
              Your privacy & sharing rights
            </Text>
          </View>
          <View style={styles.bulletList}>
            {PRE_CONSENT_NOTICE.map(line => (
              <View key={line} style={styles.bulletRow}>
                <Text style={[styles.bulletDot, {color: theme.colors.accent}]}>
                  •
                </Text>
                <Text style={[styles.bulletText, {color: theme.colors.ink}]}>
                  {line}
                </Text>
              </View>
            ))}
          </View>
        </SurfaceCard>

        <SurfaceCard>
          <View style={styles.cardHeaderRow}>
            <Feather name="help-circle" size={18} color={theme.colors.accent} />
            <Text
              style={[
                styles.sectionTitle,
                {color: theme.colors.ink, fontFamily: headingFont},
              ]}
            >
              Free language & disability help
            </Text>
          </View>
          <Text style={[styles.bodyText, {color: theme.colors.ink}]}>
            You can ask your benefits agency for a free interpreter, translated
            notices, large print, or disability accommodations at any time.
          </Text>
          <Text style={[styles.smallMeta, {color: theme.colors.muted}]}>
            Monthly work updates and annual health coverage renewals are tracked
            separately so you always know whether any action is required.
          </Text>
        </SurfaceCard>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {flex: 1},
  content: {padding: 16, gap: 14},
  sectionHeadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  groupHeading: {fontSize: 17, fontWeight: '700'},
  cardHeaderRow: {flexDirection: 'row', alignItems: 'center', gap: 8},
  sectionTitle: {fontSize: 16, fontWeight: '700', flex: 1},
  bodyText: {fontSize: 14, lineHeight: 20, fontFamily: 'Inter_400Regular'},
  smallMeta: {fontSize: 13, lineHeight: 18, fontFamily: 'Inter_400Regular'},
  bulletList: {gap: 6},
  bulletRow: {flexDirection: 'row', alignItems: 'flex-start', gap: 8},
  bulletDot: {fontSize: 15, lineHeight: 20, fontFamily: 'Inter_700Bold'},
  bulletText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 19,
    fontFamily: 'Inter_400Regular',
  },
});
