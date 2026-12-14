import {useCallback, useEffect, useMemo, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {Feather} from '@expo/vector-icons';
import {NO_ACTION_CONFIRMATION} from '@workspace/design-tokens';
import {useTheme} from '@/contexts/ThemeContext';
import {useAuth} from '@/contexts/AuthContext';
import {
  fetchPersonStatus,
  type PersonStatusResponse,
  type ProgramMonthResult,
} from '@/lib/api';
import {
  beginCacheRequest,
  isCacheRequestCurrent,
  personStatusCacheKey,
  readCacheForRequest,
  writeCacheForRequest,
} from '@/lib/cache';
import {KeyboardAwareScrollViewCompat} from '@/components/KeyboardAwareScrollViewCompat';
import {OfflineBanner} from '@/components/OfflineBanner';
import {StatusScreenSkeleton} from '@/components/SkeletonLoader';
import {
  ActionButton,
  AlertBanner,
  NoActionNoticeCard,
  ProgressBar,
  ScreenHeader,
  StatusTag,
  SurfaceCard,
  useHeadingFont,
  type TagTone,
} from '@/components/UiPrimitives';

function formatMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  if (!y || !m) return month;
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function resultSummary(r: ProgramMonthResult): {label: string; tone: TagTone} {
  if (r.pendingPartnerRecords && r.pendingPartnerRecords > 0) {
    return {label: 'Waiting for caseworker review', tone: 'warn'};
  }
  switch (r.status) {
    case 'met':
      return {label: 'Complete — no action needed', tone: 'good'};
    case 'exempt':
      return {label: 'Exempt — no action needed', tone: 'good'};
    case 'excluded':
      return {label: 'Excluded — no action needed', tone: 'good'};
    case 'short':
      return {label: 'Records need review', tone: 'urgent'};
    default:
      return {label: 'Not in scope this month', tone: 'muted'};
  }
}

export default function ResidentStatusScreen() {
  const {theme} = useTheme();
  const {hydrated, personSession, signInPerson, signOutPerson} = useAuth();
  const insets = useSafeAreaInsets();
  const headingFont = useHeadingFont();

  const [caseIdInput, setCaseIdInput] = useState<string>('');
  const [codeInput, setCodeInput] = useState<string>('');
  const [signingIn, setSigningIn] = useState<boolean>(false);
  const [signInError, setSignInError] = useState<string | null>(null);

  const [statusData, setStatusData] = useState<PersonStatusResponse | null>(
    null,
  );
  const [showingCached, setShowingCached] = useState<boolean>(false);
  const [cachedAt, setCachedAt] = useState<string | null>(null);
  const [loadingStatus, setLoadingStatus] = useState<boolean>(false);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [expandedMonth, setExpandedMonth] = useState<string | null>(null);

  const loadStatus = useCallback(
    async (isRefresh = false, isActive: () => boolean = () => true) => {
      if (!personSession?.token || !isActive()) return;
      const cacheKey = personStatusCacheKey(personSession.caseId);
      const revision = beginCacheRequest(cacheKey);
      const isCurrent = () =>
        isActive() && isCacheRequestCurrent(cacheKey, revision);

      if (isRefresh) setRefreshing(true);
      else setLoadingStatus(true);
      setStatusError(null);

      try {
        const data = await fetchPersonStatus(personSession.token);
        if (!isCurrent()) return;
        setStatusData(data);
        setShowingCached(false);
        const saved = await writeCacheForRequest(cacheKey, data, revision);
        if (!saved || !isCurrent()) return;
        setCachedAt(saved.savedAt);
        if (data.months.length > 0) {
          setExpandedMonth(prev => prev ?? data.months[0].month);
        }
      } catch (err) {
        if (!isCurrent()) return;
        const cached = await readCacheForRequest<PersonStatusResponse>(
          cacheKey,
          revision,
        );
        if (!isCurrent()) return;
        if (cached) {
          setStatusData(cached.data);
          setShowingCached(true);
          setCachedAt(cached.savedAt);
          if (cached.data.months.length > 0) {
            setExpandedMonth(prev => prev ?? cached.data.months[0].month);
          }
        } else {
          setStatusError(
            err instanceof Error
              ? err.message
              : 'Unable to load your monthly status.',
          );
        }
      } finally {
        if (isCurrent()) {
          setLoadingStatus(false);
          setRefreshing(false);
        }
      }
    },
    [personSession?.token, personSession?.caseId],
  );

  useEffect(() => {
    let active = true;
    if (personSession?.token) {
      setStatusData(null);
      setShowingCached(false);
      setCachedAt(null);
      void loadStatus(false, () => active);
    } else {
      setStatusData(null);
      setShowingCached(false);
      setCachedAt(null);
      setLoadingStatus(false);
      setRefreshing(false);
    }
    return () => {
      active = false;
    };
  }, [personSession?.token, loadStatus]);

  const handleSignIn = async () => {
    if (!caseIdInput.trim() || !codeInput.trim()) {
      setSignInError(
        'Enter both your case number and the 12-character code from the agency.',
      );
      return;
    }
    setSigningIn(true);
    setSignInError(null);
    try {
      await signInPerson(caseIdInput, codeInput);
      setCodeInput('');
    } catch (err) {
      setSignInError(
        err instanceof Error
          ? err.message
          : 'Could not sign in. Check your code and try again.',
      );
    } finally {
      setSigningIn(false);
    }
  };

  const latestMonth = statusData?.months?.[0];
  const pendingCount = latestMonth
    ? latestMonth.results.reduce(
        (sum, r) => sum + (r.pendingPartnerRecords ?? 0),
        0,
      )
    : 0;

  const atAGlance = useMemo<{
    tone: 'good' | 'warn' | 'urgent' | 'info';
    title: string;
    message: string;
  } | null>(() => {
    if (!latestMonth) return null;
    const monthLabel = formatMonth(latestMonth.month);
    const hasShort = latestMonth.results.some(r => r.status === 'short');
    if (pendingCount > 0) {
      return {
        tone: 'warn',
        title: `${monthLabel}: waiting for caseworker review`,
        message: `${pendingCount} partner report${pendingCount === 1 ? ' is' : 's are'} in the agency queue. You do not need to resubmit unless your caseworker asks.`,
      };
    }
    if (hasShort) {
      return {
        tone: 'urgent',
        title: `${monthLabel}: records need review`,
        message:
          'Check the details below or contact your agency if you have work, training, or exemption records to share.',
      };
    }
    return {
      tone: 'good',
      title: `${monthLabel}: no action needed`,
      message:
        'Your monthly check is complete based on agency records and approved reports.',
    };
  }, [latestMonth, pendingCount]);

  return (
    <View style={[styles.screen, {backgroundColor: theme.colors.bg}]}>
      <ScreenHeader
        kicker={theme.name}
        title={
          personSession
            ? `Case ${personSession.caseId}`
            : 'Your benefits status'
        }
        subtitle={
          personSession
            ? 'Monthly work updates and your health coverage notice'
            : 'Check monthly work updates and control organization sharing'
        }
        rightSlot={
          personSession ? (
            <Pressable
              testID="person-sign-out-btn"
              accessibilityRole="button"
              accessibilityLabel="Sign out of resident case"
              onPress={() =>
                void signOutPerson().catch(() => {
                  Alert.alert(
                    'Sign-out incomplete',
                    'This device could not confirm that all saved account data was removed. Retry before another person uses this device.',
                  );
                })
              }
              style={[
                styles.signOutPill,
                {borderColor: theme.colors.chromeSubtle},
              ]}
            >
              <Feather
                name="log-out"
                size={14}
                color={theme.colors.chromeText}
              />
              <Text
                style={[styles.signOutText, {color: theme.colors.chromeText}]}
              >
                Sign out
              </Text>
            </Pressable>
          ) : null
        }
      />

      <OfflineBanner
        showingCached={showingCached}
        savedAt={cachedAt}
        onRetry={personSession ? () => void loadStatus(true) : undefined}
      />

      <KeyboardAwareScrollViewCompat
        contentContainerStyle={[
          styles.content,
          {paddingBottom: insets.bottom + 104},
        ]}
        refreshControl={
          personSession ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void loadStatus(true)}
              tintColor={theme.colors.accent}
            />
          ) : undefined
        }
      >
        {!hydrated ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color={theme.colors.accent} />
          </View>
        ) : !personSession ? (
          <>
            <SurfaceCard accentTop={theme.colors.accent}>
              <Text
                style={[
                  styles.sectionTitle,
                  {color: theme.colors.ink, fontFamily: headingFont},
                ]}
              >
                Sign in with your agency code
              </Text>
              <Text style={[styles.bodyText, {color: theme.colors.muted}]}>
                An agency caseworker gives you a one-time 12-character code in
                the office or by phone. It works once for 24 hours.
              </Text>

              <View style={styles.fieldGroup}>
                <Text style={[styles.label, {color: theme.colors.ink}]}>
                  Case number
                </Text>
                <TextInput
                  testID="person-case-id-input"
                  accessibilityLabel="Case number"
                  value={caseIdInput}
                  onChangeText={setCaseIdInput}
                  placeholder="Example: C-1001"
                  placeholderTextColor={theme.colors.muted}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  style={[
                    styles.input,
                    {
                      backgroundColor: theme.colors.surface,
                      borderColor: theme.colors.line,
                      borderRadius: theme.radii.input,
                      color: theme.colors.ink,
                    },
                  ]}
                />
              </View>

              <View style={styles.fieldGroup}>
                <Text style={[styles.label, {color: theme.colors.ink}]}>
                  One-time access code
                </Text>
                <TextInput
                  testID="person-code-input"
                  accessibilityLabel="One-time access code"
                  value={codeInput}
                  onChangeText={setCodeInput}
                  placeholder="Example: ABCD-EFGH-2345"
                  placeholderTextColor={theme.colors.muted}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  style={[
                    styles.input,
                    {
                      backgroundColor: theme.colors.surface,
                      borderColor: theme.colors.line,
                      borderRadius: theme.radii.input,
                      color: theme.colors.ink,
                    },
                  ]}
                />
              </View>

              {signInError ? (
                <AlertBanner tone="urgent" message={signInError} />
              ) : null}

              <ActionButton
                testID="person-sign-in-btn"
                label="Sign in to my case"
                icon="log-in"
                loading={signingIn}
                onPress={() => void handleSignIn()}
              />
            </SurfaceCard>

            <SurfaceCard>
              <Text
                style={[
                  styles.sectionSubTitle,
                  {color: theme.colors.ink, fontFamily: headingFont},
                ]}
              >
                Health coverage notice format
              </Text>
              <Text style={[styles.bodyText, {color: theme.colors.muted}]}>
                When your Medicaid renews automatically using agency records,
                you receive a plain-language five-part no-action notice separate
                from monthly work updates:
              </Text>
              <NoActionNoticeCard notice={NO_ACTION_CONFIRMATION} />
            </SurfaceCard>
          </>
        ) : (
          <>
            {loadingStatus && !statusData ? (
              <StatusScreenSkeleton />
            ) : statusError ? (
              <SurfaceCard accentTop={theme.colors.urgent}>
                <AlertBanner
                  tone="urgent"
                  title="Could not load status"
                  message={statusError}
                />
                <ActionButton
                  label="Try again"
                  icon="refresh-cw"
                  onPress={() => void loadStatus(false)}
                />
              </SurfaceCard>
            ) : statusData ? (
              <>
                {atAGlance ? (
                  <AlertBanner
                    tone={atAGlance.tone}
                    title={atAGlance.title}
                    message={atAGlance.message}
                  />
                ) : null}

                <View style={styles.snapshotRow}>
                  <SurfaceCard
                    style={styles.snapshotTile}
                    accentTop={theme.colors.accent}
                  >
                    <Text
                      style={[styles.snapLabel, {color: theme.colors.muted}]}
                    >
                      MONTHS
                    </Text>
                    <Text style={[styles.snapValue, {color: theme.colors.ink}]}>
                      {statusData.months.length}
                    </Text>
                  </SurfaceCard>
                  <SurfaceCard
                    style={styles.snapshotTile}
                    accentTop={theme.colors.good}
                  >
                    <Text
                      style={[styles.snapLabel, {color: theme.colors.muted}]}
                    >
                      SHARING
                    </Text>
                    <Text style={[styles.snapValue, {color: theme.colors.ink}]}>
                      {statusData.activeConsentsCount}
                    </Text>
                  </SurfaceCard>
                  <SurfaceCard
                    style={styles.snapshotTile}
                    accentTop={
                      pendingCount > 0 ? theme.colors.warm : theme.colors.good
                    }
                  >
                    <Text
                      style={[styles.snapLabel, {color: theme.colors.muted}]}
                    >
                      PENDING
                    </Text>
                    <Text style={[styles.snapValue, {color: theme.colors.ink}]}>
                      {pendingCount}
                    </Text>
                  </SurfaceCard>
                </View>

                <Text
                  accessibilityRole="header"
                  style={[
                    styles.groupHeading,
                    {color: theme.colors.ink, fontFamily: headingFont},
                  ]}
                >
                  Monthly work updates
                </Text>

                {statusData.months.map(period => {
                  const isOpen = expandedMonth === period.month;
                  const formatted = formatMonth(period.month);
                  return (
                    <SurfaceCard key={period.month}>
                      <Pressable
                        onPress={() =>
                          setExpandedMonth(isOpen ? null : period.month)
                        }
                        accessibilityRole="button"
                        accessibilityLabel={`${formatted} monthly work update`}
                        accessibilityState={{expanded: isOpen}}
                        style={styles.periodHeader}
                      >
                        <View style={{flex: 1, gap: 6}}>
                          <Text
                            style={[
                              styles.periodTitle,
                              {
                                color: theme.colors.ink,
                                fontFamily: headingFont,
                              },
                            ]}
                          >
                            {formatted}
                          </Text>
                          <View style={styles.tagRow}>
                            {period.results.map(r => {
                              const s = resultSummary(r);
                              return (
                                <StatusTag
                                  key={r.program}
                                  label={`${r.program.toUpperCase()}: ${r.status}`}
                                  tone={s.tone}
                                />
                              );
                            })}
                          </View>
                        </View>
                        <Feather
                          name={isOpen ? 'chevron-up' : 'chevron-down'}
                          size={20}
                          color={theme.colors.muted}
                        />
                      </Pressable>

                      {isOpen ? (
                        <View
                          style={[
                            styles.periodDetails,
                            {borderTopColor: theme.colors.line},
                          ]}
                        >
                          {period.results.map(r => {
                            const s = resultSummary(r);
                            const totalHours = r.hours
                              ? (r.hours.total ??
                                r.hours.agency + r.hours.partners)
                              : null;
                            const barTone: 'good' | 'warn' | 'urgent' | 'info' =
                              s.tone === 'muted' ? 'info' : s.tone;
                            return (
                              <View
                                key={r.program}
                                style={[
                                  styles.programBlock,
                                  {
                                    backgroundColor: theme.colors.bg,
                                    borderRadius: theme.radii.card,
                                    borderColor: theme.colors.line,
                                  },
                                ]}
                              >
                                <View style={styles.programHeaderRow}>
                                  <Text
                                    style={[
                                      styles.programName,
                                      {color: theme.colors.ink},
                                    ]}
                                  >
                                    {r.program === 'snap' ? 'SNAP' : 'Medicaid'}
                                  </Text>
                                  <StatusTag label={s.label} tone={s.tone} />
                                </View>

                                {totalHours !== null && r.hoursRequired ? (
                                  <ProgressBar
                                    label={`${totalHours} of ${r.hoursRequired} hours counted`}
                                    value={totalHours}
                                    max={r.hoursRequired}
                                    tone={barTone}
                                    detail={`Agency records: ${r.hours?.agency ?? 0} hrs · Partner reports: ${r.hours?.partners ?? 0} hrs`}
                                  />
                                ) : totalHours !== null ? (
                                  <Text
                                    style={[
                                      styles.smallMeta,
                                      {color: theme.colors.muted},
                                    ]}
                                  >
                                    Hours counted: {totalHours} (Agency:{' '}
                                    {r.hours?.agency ?? 0}, Partners:{' '}
                                    {r.hours?.partners ?? 0})
                                  </Text>
                                ) : null}

                                {r.reason ? (
                                  <Text
                                    style={[
                                      styles.smallMeta,
                                      {color: theme.colors.ink},
                                    ]}
                                  >
                                    {r.reason}
                                  </Text>
                                ) : null}

                                {r.sourcesChecked.length > 0 ? (
                                  <View style={styles.sourcesBox}>
                                    <Text
                                      style={[
                                        styles.sourcesTitle,
                                        {color: theme.colors.accent},
                                      ]}
                                    >
                                      Sources checked in order
                                    </Text>
                                    {r.sourcesChecked.map(src => (
                                      <Text
                                        key={src.order}
                                        style={[
                                          styles.sourceLine,
                                          {color: theme.colors.muted},
                                        ]}
                                      >
                                        {src.order}. {src.source} — {src.found}{' '}
                                        record{src.found === 1 ? '' : 's'} found
                                      </Text>
                                    ))}
                                  </View>
                                ) : null}
                              </View>
                            );
                          })}
                        </View>
                      ) : null}
                    </SurfaceCard>
                  );
                })}

                <Text
                  accessibilityRole="header"
                  style={[
                    styles.groupHeading,
                    {color: theme.colors.ink, fontFamily: headingFont},
                  ]}
                >
                  Health coverage renewal notice
                </Text>
                <NoActionNoticeCard notice={statusData.noActionNotice} />
              </>
            ) : null}
          </>
        )}
      </KeyboardAwareScrollViewCompat>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {flex: 1},
  content: {padding: 16, gap: 14},
  centerBox: {paddingVertical: 48, alignItems: 'center', gap: 12},
  signOutPill: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: 99,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  signOutText: {fontSize: 12, fontFamily: 'Inter_600SemiBold'},
  sectionTitle: {fontSize: 18, fontWeight: '700'},
  sectionSubTitle: {fontSize: 16, fontWeight: '700'},
  groupHeading: {fontSize: 17, fontWeight: '700', marginTop: 4},
  bodyText: {fontSize: 14, lineHeight: 20, fontFamily: 'Inter_400Regular'},
  fieldGroup: {gap: 6},
  label: {fontSize: 13, fontFamily: 'Inter_600SemiBold'},
  input: {
    minHeight: 46,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 15,
    fontFamily: 'Inter_500Medium',
  },
  snapshotRow: {flexDirection: 'row', gap: 10},
  snapshotTile: {flex: 1, padding: 12, gap: 4},
  snapLabel: {fontSize: 10, fontFamily: 'Inter_700Bold', letterSpacing: 0.6},
  snapValue: {fontSize: 22, fontFamily: 'Inter_700Bold'},
  periodHeader: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  periodTitle: {fontSize: 16, fontWeight: '700'},
  tagRow: {flexDirection: 'row', flexWrap: 'wrap', gap: 6},
  periodDetails: {borderTopWidth: 1, paddingTop: 12, marginTop: 4, gap: 10},
  programBlock: {borderWidth: 1, padding: 12, gap: 8},
  programHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  programName: {fontSize: 15, fontFamily: 'Inter_700Bold'},
  smallMeta: {fontSize: 13, lineHeight: 18, fontFamily: 'Inter_400Regular'},
  sourcesBox: {marginTop: 4, gap: 3},
  sourcesTitle: {fontSize: 12, fontFamily: 'Inter_700Bold'},
  sourceLine: {fontSize: 12, lineHeight: 17, fontFamily: 'Inter_400Regular'},
});
