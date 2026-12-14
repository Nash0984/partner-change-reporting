import {useCallback, useEffect, useState} from 'react';
import {
  Alert,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {Feather} from '@expo/vector-icons';
import {PRE_CONSENT_NOTICE} from '@workspace/design-tokens';
import {useTheme} from '@/contexts/ThemeContext';
import {useAuth} from '@/contexts/AuthContext';
import {
  fetchPersonConsents,
  grantPersonConsent,
  revokePersonConsent,
  type PersonConsentsResponse,
} from '@/lib/api';
import {
  beginCacheRequest,
  isCacheRequestCurrent,
  personConsentsCacheKey,
  readCacheForRequest,
  writeCacheForRequest,
} from '@/lib/cache';
import {OfflineBanner} from '@/components/OfflineBanner';
import {QueueCardSkeleton} from '@/components/SkeletonLoader';
import {
  ActionButton,
  AlertBanner,
  ScreenHeader,
  StatusTag,
  SurfaceCard,
  useHeadingFont,
} from '@/components/UiPrimitives';

const DURATION_OPTIONS = [
  {days: 90, label: '3 months'},
  {days: 180, label: '6 months'},
  {days: 365, label: '12 months'},
];

function addDaysIso(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export default function SharingConsentScreen() {
  const {theme} = useTheme();
  const {personSession} = useAuth();
  const insets = useSafeAreaInsets();
  const headingFont = useHeadingFont();

  const [data, setData] = useState<PersonConsentsResponse | null>(null);
  const [showingCached, setShowingCached] = useState<boolean>(false);
  const [cachedAt, setCachedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [selectedPartnerId, setSelectedPartnerId] = useState<number | null>(
    null,
  );
  const [selectedDays, setSelectedDays] = useState<number>(180);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [revokingId, setRevokingId] = useState<number | null>(null);

  const loadConsents = useCallback(
    async (isRefresh = false, isActive: () => boolean = () => true) => {
      if (!personSession?.token || !isActive()) return;
      const cacheKey = personConsentsCacheKey(personSession.caseId);
      const revision = beginCacheRequest(cacheKey);
      const isCurrent = () =>
        isActive() && isCacheRequestCurrent(cacheKey, revision);

      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);

      try {
        const res = await fetchPersonConsents(personSession.token);
        if (!isCurrent()) return;
        setData(res);
        setShowingCached(false);
        const saved = await writeCacheForRequest(cacheKey, res, revision);
        if (!saved || !isCurrent()) return;
        setCachedAt(saved.savedAt);
        if (res.partners.length > 0 && selectedPartnerId === null) {
          setSelectedPartnerId(res.partners[0].id);
        }
      } catch (err) {
        if (!isCurrent()) return;
        const cached = await readCacheForRequest<PersonConsentsResponse>(
          cacheKey,
          revision,
        );
        if (!isCurrent()) return;
        if (cached) {
          setData(cached.data);
          setShowingCached(true);
          setCachedAt(cached.savedAt);
          if (cached.data.partners.length > 0 && selectedPartnerId === null) {
            setSelectedPartnerId(cached.data.partners[0].id);
          }
        } else {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to load your sharing choices.',
          );
        }
      } finally {
        if (isCurrent()) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [personSession?.token, personSession?.caseId, selectedPartnerId],
  );

  useEffect(() => {
    let active = true;
    if (personSession?.token) {
      setData(null);
      setShowingCached(false);
      setCachedAt(null);
      void loadConsents(false, () => active);
    } else {
      setData(null);
      setShowingCached(false);
      setCachedAt(null);
      setLoading(false);
      setRefreshing(false);
    }
    return () => {
      active = false;
    };
  }, [personSession?.token, loadConsents]);

  const handleGrant = async () => {
    if (!personSession?.token || !selectedPartnerId) return;
    setSubmitting(true);
    setError(null);
    setFeedback(null);
    try {
      const endsOn = addDaysIso(selectedDays);
      const res = await grantPersonConsent(
        personSession.token,
        selectedPartnerId,
        endsOn,
      );
      setFeedback(
        `Allowed ${res.partner} to share records through ${res.endsOn}.`,
      );
      await loadConsents(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not save your sharing choice.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const performRevoke = async (partnerId: number, partnerName: string) => {
    if (!personSession?.token) return;
    setRevokingId(partnerId);
    setError(null);
    setFeedback(null);
    try {
      await revokePersonConsent(personSession.token, partnerId);
      setFeedback(`Stopped sharing with ${partnerName}.`);
      await loadConsents(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not stop sharing.');
    } finally {
      setRevokingId(null);
    }
  };

  const confirmRevoke = (partnerId: number, partnerName: string) => {
    if (Platform.OS === 'web') {
      void performRevoke(partnerId, partnerName);
      return;
    }
    Alert.alert(
      'Stop sharing?',
      `${partnerName} will no longer be able to send reports for your case. You can turn sharing back on later if you choose.`,
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Stop sharing',
          style: 'destructive',
          onPress: () => void performRevoke(partnerId, partnerName),
        },
      ],
    );
  };

  const noticeLines = data?.notice?.length ? data.notice : PRE_CONSENT_NOTICE;
  const selectedPartner =
    data?.partners.find(p => p.id === selectedPartnerId) ?? null;
  const previewEndDate = addDaysIso(selectedDays);

  return (
    <View style={[styles.screen, {backgroundColor: theme.colors.bg}]}>
      <ScreenHeader
        kicker="Your information, your choice"
        title="Sharing consent"
        subtitle="Choose which community organizations may share work or training records"
      />

      <OfflineBanner
        showingCached={showingCached}
        savedAt={cachedAt}
        onRetry={personSession ? () => void loadConsents(true) : undefined}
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
              onRefresh={() => void loadConsents(true)}
              tintColor={theme.colors.accent}
            />
          ) : undefined
        }
      >
        <SurfaceCard accentTop={theme.colors.accent}>
          <View style={styles.cardHeaderRow}>
            <Feather name="info" size={18} color={theme.colors.accent} />
            <Text
              style={[
                styles.sectionTitle,
                {color: theme.colors.ink, fontFamily: headingFont},
              ]}
            >
              Before you say yes
            </Text>
          </View>
          <View style={styles.bulletList}>
            {noticeLines.map(line => (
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

        {!personSession ? (
          <SurfaceCard>
            <Text
              style={[
                styles.sectionTitle,
                {color: theme.colors.ink, fontFamily: headingFont},
              ]}
            >
              Sign in on the Status tab
            </Text>
            <Text style={[styles.bodyText, {color: theme.colors.muted}]}>
              Use your case number and one-time agency code on the Status tab to
              view, allow, or stop organization sharing for your case.
            </Text>
          </SurfaceCard>
        ) : loading && !data ? (
          <QueueCardSkeleton count={2} />
        ) : (
          <>
            {feedback ? <AlertBanner tone="good" message={feedback} /> : null}
            {error ? <AlertBanner tone="urgent" message={error} /> : null}

            {data ? (
              <>
                <SurfaceCard>
                  <Text
                    style={[
                      styles.sectionTitle,
                      {color: theme.colors.ink, fontFamily: headingFont},
                    ]}
                  >
                    Allow an organization to share
                  </Text>
                  <Text style={[styles.label, {color: theme.colors.muted}]}>
                    Choose an organization
                  </Text>
                  <View
                    accessibilityRole="radiogroup"
                    accessibilityLabel="Community organizations"
                    style={styles.choiceStack}
                  >
                    {data.partners.map(partner => {
                      const active = selectedPartnerId === partner.id;
                      return (
                        <Pressable
                          key={partner.id}
                          accessibilityRole="radio"
                          accessibilityLabel={partner.name}
                          accessibilityState={{checked: active}}
                          onPress={() => setSelectedPartnerId(partner.id)}
                          style={[
                            styles.choiceRow,
                            {
                              backgroundColor: active
                                ? theme.colors.accentSoft
                                : theme.colors.surface,
                              borderColor: active
                                ? theme.colors.accent
                                : theme.colors.line,
                              borderRadius: theme.radii.card,
                            },
                          ]}
                        >
                          <Feather
                            name={active ? 'check-circle' : 'circle'}
                            size={18}
                            color={
                              active ? theme.colors.accent : theme.colors.muted
                            }
                          />
                          <Text
                            style={[
                              styles.choiceText,
                              {color: theme.colors.ink},
                            ]}
                          >
                            {partner.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  <Text
                    style={[
                      styles.label,
                      {color: theme.colors.muted, marginTop: 4},
                    ]}
                  >
                    How long should sharing last? (up to 365 days)
                  </Text>
                  <View
                    accessibilityRole="radiogroup"
                    accessibilityLabel="Sharing duration"
                    style={styles.durationRow}
                  >
                    {DURATION_OPTIONS.map(opt => {
                      const active = selectedDays === opt.days;
                      return (
                        <Pressable
                          key={opt.days}
                          accessibilityRole="radio"
                          accessibilityLabel={opt.label}
                          accessibilityState={{checked: active}}
                          onPress={() => setSelectedDays(opt.days)}
                          style={[
                            styles.durationPill,
                            {
                              backgroundColor: active
                                ? theme.colors.accent
                                : theme.colors.surface,
                              borderColor: active
                                ? theme.colors.accent
                                : theme.colors.line,
                              borderRadius: theme.radii.button,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.durationText,
                              {
                                color: active
                                  ? theme.colors.accentInk
                                  : theme.colors.ink,
                              },
                            ]}
                          >
                            {opt.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  {selectedPartner ? (
                    <Text
                      style={[styles.summaryHint, {color: theme.colors.muted}]}
                    >
                      {selectedPartner.name} will be allowed to send work,
                      training, or exemption records through {previewEndDate}.
                      You can stop sharing at any time.
                    </Text>
                  ) : null}

                  <ActionButton
                    testID="grant-consent-btn"
                    label="Yes, allow sharing"
                    icon="check"
                    loading={submitting}
                    disabled={!selectedPartnerId}
                    onPress={() => void handleGrant()}
                  />
                </SurfaceCard>

                <Text
                  accessibilityRole="header"
                  style={[
                    styles.groupHeading,
                    {color: theme.colors.ink, fontFamily: headingFont},
                  ]}
                >
                  Your current and past choices
                </Text>

                {data.consents.length === 0 ? (
                  <SurfaceCard>
                    <Text
                      style={[styles.bodyText, {color: theme.colors.muted}]}
                    >
                      No organizations are currently allowed to share records
                      for Case {data.caseId}.
                    </Text>
                  </SurfaceCard>
                ) : (
                  data.consents.map(c => {
                    const isActive = c.status === 'active';
                    return (
                      <SurfaceCard
                        key={c.id}
                        accentTop={
                          isActive ? theme.colors.good : theme.colors.line
                        }
                      >
                        <View style={styles.consentHead}>
                          <Text
                            style={[
                              styles.partnerTitle,
                              {color: theme.colors.ink},
                            ]}
                          >
                            {c.partner}
                          </Text>
                          <StatusTag
                            label={isActive ? 'Active' : 'Stopped'}
                            tone={isActive ? 'good' : 'muted'}
                          />
                        </View>
                        <Text
                          style={[
                            styles.smallMeta,
                            {color: theme.colors.muted},
                          ]}
                        >
                          Starts {c.startsOn} · Ends {c.endsOn}
                        </Text>
                        {isActive ? (
                          <ActionButton
                            testID={`stop-consent-${c.partnerId}`}
                            label="Stop sharing"
                            variant="danger"
                            icon="slash"
                            loading={revokingId === c.partnerId}
                            onPress={() =>
                              confirmRevoke(c.partnerId, c.partner)
                            }
                          />
                        ) : null}
                      </SurfaceCard>
                    );
                  })
                )}
              </>
            ) : null}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {flex: 1},
  content: {padding: 16, gap: 14},
  cardHeaderRow: {flexDirection: 'row', alignItems: 'center', gap: 8},
  sectionTitle: {fontSize: 17, fontWeight: '700'},
  groupHeading: {fontSize: 17, fontWeight: '700', marginTop: 4},
  bodyText: {fontSize: 14, lineHeight: 20, fontFamily: 'Inter_400Regular'},
  label: {fontSize: 13, fontFamily: 'Inter_600SemiBold'},
  bulletList: {gap: 6},
  bulletRow: {flexDirection: 'row', alignItems: 'flex-start', gap: 8},
  bulletDot: {fontSize: 15, lineHeight: 20, fontFamily: 'Inter_700Bold'},
  bulletText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 19,
    fontFamily: 'Inter_400Regular',
  },
  choiceStack: {gap: 8},
  choiceRow: {
    minHeight: 46,
    borderWidth: 1.5,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  choiceText: {fontSize: 14, fontFamily: 'Inter_600SemiBold', flex: 1},
  durationRow: {flexDirection: 'row', gap: 8},
  durationPill: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  durationText: {fontSize: 13, fontFamily: 'Inter_600SemiBold'},
  summaryHint: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: 'Inter_400Regular',
  },
  consentHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  partnerTitle: {fontSize: 15, fontFamily: 'Inter_700Bold', flex: 1},
  smallMeta: {fontSize: 13, fontFamily: 'Inter_400Regular'},
});
