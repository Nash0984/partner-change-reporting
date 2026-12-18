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
import {useRouter} from 'expo-router';
import {Feather} from '@expo/vector-icons';
import {useTheme} from '@/contexts/ThemeContext';
import {useAuth} from '@/contexts/AuthContext';
import {
  decideSubmission,
  fetchStaffQueue,
  issuePersonAccessCode,
  type IssuedCodeResponse,
  type StaffQueueItem,
} from '@/lib/api';
import {
  beginCacheRequest,
  isCacheRequestCurrent,
  readCacheForRequest,
  staffQueueCacheKey,
  writeCacheForRequest,
} from '@/lib/cache';
import {FilterChips, type FilterChipOption} from '@/components/FilterChips';
import {KeyboardAwareScrollViewCompat} from '@/components/KeyboardAwareScrollViewCompat';
import {OfflineBanner} from '@/components/OfflineBanner';
import {QueueCardSkeleton} from '@/components/SkeletonLoader';
import {
  ActionButton,
  AlertBanner,
  ScreenHeader,
  StatusTag,
  SurfaceCard,
  VerificationSteps,
  useHeadingFont,
} from '@/components/UiPrimitives';

type QueueFilter = 'pending' | 'snap' | 'medicaid' | 'decided';

export default function StaffTriageScreen() {
  const {theme} = useTheme();
  const {hydrated, staffSession, signInStaff, signOutStaff} = useAuth();
  const insets = useSafeAreaInsets();
  const headingFont = useHeadingFont();
  const router = useRouter();

  const [username, setUsername] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [signingIn, setSigningIn] = useState<boolean>(false);
  const [signInError, setSignInError] = useState<string | null>(null);

  const [items, setItems] = useState<StaffQueueItem[]>([]);
  const [showingCached, setShowingCached] = useState<boolean>(false);
  const [cachedAt, setCachedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [filter, setFilter] = useState<QueueFilter>('pending');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [decisionNotes, setDecisionNotes] = useState<string>('');
  const [deciding, setDeciding] = useState<boolean>(false);
  const [actionBanner, setActionBanner] = useState<string | null>(null);

  const [codeCaseId, setCodeCaseId] = useState<string>('');
  const [issuingCode, setIssuingCode] = useState<boolean>(false);
  const [issuedCode, setIssuedCode] = useState<IssuedCodeResponse | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);

  const loadQueue = useCallback(
    async (isRefresh = false, isActive: () => boolean = () => true) => {
      if (!staffSession?.token || !isActive()) return;
      const cacheKey = staffQueueCacheKey(staffSession.user.username);
      const revision = beginCacheRequest(cacheKey);
      const isCurrent = () =>
        isActive() && isCacheRequestCurrent(cacheKey, revision);

      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setQueueError(null);

      try {
        const res = await fetchStaffQueue(staffSession.token);
        if (!isCurrent()) return;
        setItems(res.items);
        setShowingCached(false);
        const saved = await writeCacheForRequest(cacheKey, res.items, revision);
        if (!saved || !isCurrent()) return;
        setCachedAt(saved.savedAt);
      } catch (err) {
        if (!isCurrent()) return;
        const cached = await readCacheForRequest<StaffQueueItem[]>(
          cacheKey,
          revision,
        );
        if (!isCurrent()) return;
        if (cached) {
          setItems(cached.data);
          setShowingCached(true);
          setCachedAt(cached.savedAt);
        } else {
          setQueueError(
            err instanceof Error ? err.message : 'Unable to load review queue.',
          );
        }
      } finally {
        if (isCurrent()) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [staffSession?.token, staffSession?.user?.username],
  );

  useEffect(() => {
    let active = true;
    if (staffSession?.token) {
      setItems([]);
      setSelectedId(null);
      setIssuedCode(null);
      setShowingCached(false);
      setCachedAt(null);
      void loadQueue(false, () => active);
    } else {
      setItems([]);
      setSelectedId(null);
      setIssuedCode(null);
      setShowingCached(false);
      setCachedAt(null);
      setLoading(false);
      setRefreshing(false);
    }
    return () => {
      active = false;
    };
  }, [staffSession?.token, loadQueue]);

  const counts = useMemo(() => {
    let pending = 0;
    let snap = 0;
    let medicaid = 0;
    let decided = 0;
    for (const item of items) {
      if (item.status === 'pending') {
        pending += 1;
        if (item.program === 'snap') snap += 1;
        if (item.program === 'medicaid') medicaid += 1;
      } else {
        decided += 1;
      }
    }
    return {pending, snap, medicaid, decided};
  }, [items]);

  const filterOptions = useMemo<FilterChipOption<QueueFilter>[]>(
    () => [
      {id: 'pending', label: 'Pending', count: counts.pending},
      {id: 'snap', label: 'SNAP', count: counts.snap},
      {id: 'medicaid', label: 'Medicaid', count: counts.medicaid},
      {id: 'decided', label: 'Recent', count: counts.decided},
    ],
    [counts],
  );

  const filteredItems = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return items.filter(item => {
      const matchesTab =
        filter === 'pending'
          ? item.status === 'pending'
          : filter === 'decided'
            ? item.status !== 'pending'
            : item.status === 'pending' && item.program === filter;
      if (!matchesTab) return false;
      if (!query) return true;
      return (
        item.clientCaseId.toLowerCase().includes(query) ||
        item.organization.toLowerCase().includes(query) ||
        item.id.toLowerCase().includes(query)
      );
    });
  }, [items, filter, searchQuery]);

  const handleStaffSignIn = async () => {
    if (!username.trim() || !password) {
      setSignInError('Enter your staff username and password.');
      return;
    }
    setSigningIn(true);
    setSignInError(null);
    try {
      await signInStaff(username, password);
      setPassword('');
    } catch (err) {
      setSignInError(err instanceof Error ? err.message : 'Could not sign in.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleDecision = async (
    item: StaffQueueItem,
    decision: 'approve' | 'return',
  ) => {
    if (!staffSession?.token) return;
    setDeciding(true);
    setQueueError(null);
    setActionBanner(null);
    try {
      const res = await decideSubmission(
        staffSession.token,
        item.id,
        decision,
        decisionNotes,
      );
      setActionBanner(`${res.id} marked ${res.status}.`);
      setDecisionNotes('');
      setSelectedId(null);
      await loadQueue(true);
    } catch (err) {
      setQueueError(
        err instanceof Error ? err.message : 'Decision could not be recorded.',
      );
    } finally {
      setDeciding(false);
    }
  };

  const handleIssueCode = async () => {
    if (!staffSession?.token) return;
    if (!codeCaseId.trim()) {
      setCodeError('Enter a case number before generating a one-time code.');
      return;
    }
    setIssuingCode(true);
    setCodeError(null);
    setIssuedCode(null);
    try {
      const res = await issuePersonAccessCode(
        staffSession.token,
        codeCaseId.trim(),
      );
      setIssuedCode(res);
    } catch (err) {
      setCodeError(
        err instanceof Error ? err.message : 'Could not issue an access code.',
      );
    } finally {
      setIssuingCode(false);
    }
  };

  return (
    <View style={[styles.screen, {backgroundColor: theme.colors.bg}]}>
      <ScreenHeader
        kicker={
          staffSession
            ? `${staffSession.user.role} · ${staffSession.user.programs.join(', ').toUpperCase()}`
            : 'Agency Staff'
        }
        title={
          staffSession ? `Staff triage (${counts.pending})` : 'Staff sign-in'
        }
        subtitle={
          staffSession
            ? `Signed in as ${staffSession.user.displayName}`
            : 'Review partner reports and issue resident access codes'
        }
        rightSlot={
          staffSession ? (
            <Pressable
              testID="staff-sign-out-btn"
              accessibilityRole="button"
              accessibilityLabel="Sign out of staff workspace"
              onPress={() =>
                void signOutStaff().catch(() => {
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
        onRetry={staffSession ? () => void loadQueue(true) : undefined}
      />

      <KeyboardAwareScrollViewCompat
        contentContainerStyle={[
          styles.content,
          {paddingBottom: insets.bottom + 104},
        ]}
        refreshControl={
          staffSession ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void loadQueue(true)}
              tintColor={theme.colors.accent}
            />
          ) : undefined
        }
      >
        {!hydrated ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color={theme.colors.accent} />
          </View>
        ) : !staffSession ? (
          <SurfaceCard accentTop={theme.colors.chrome}>
            <Text
              style={[
                styles.sectionTitle,
                {color: theme.colors.ink, fontFamily: headingFont},
              ]}
            >
              Agency staff workspace
            </Text>
            <Text style={[styles.bodyText, {color: theme.colors.muted}]}>
              Sign in with your agency account to review incoming partner
              reports for your assigned programs and issue resident one-time
              codes.
            </Text>

            <View style={styles.fieldGroup}>
              <Text style={[styles.label, {color: theme.colors.ink}]}>
                Email address
              </Text>
              <TextInput
                testID="staff-username-input"
                accessibilityLabel="Staff email address"
                value={username}
                onChangeText={setUsername}
                placeholder="Example: m.rivera@agency.gov"
                placeholderTextColor={theme.colors.muted}
                keyboardType="email-address"
                textContentType="emailAddress"
                autoCapitalize="none"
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
                Password
              </Text>
              <TextInput
                testID="staff-password-input"
                accessibilityLabel="Staff password"
                value={password}
                onChangeText={setPassword}
                placeholder="Enter your password"
                placeholderTextColor={theme.colors.muted}
                secureTextEntry
                autoCapitalize="none"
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
              testID="staff-sign-in-btn"
              label="Sign in to triage queue"
              icon="lock"
              loading={signingIn}
              onPress={() => void handleStaffSignIn()}
            />
          </SurfaceCard>
        ) : (
          <>
            {actionBanner ? (
              <AlertBanner tone="good" message={actionBanner} />
            ) : null}
            {queueError ? (
              <AlertBanner tone="urgent" message={queueError} />
            ) : null}

            <View
              style={[
                styles.searchWrap,
                {
                  backgroundColor: theme.colors.surface,
                  borderColor: theme.colors.line,
                  borderRadius: theme.radii.input,
                },
              ]}
            >
              <Feather name="search" size={16} color={theme.colors.muted} />
              <TextInput
                testID="staff-search-input"
                accessibilityLabel="Search reports by case number, report ID, or organization"
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Search case, report ID, or partner..."
                placeholderTextColor={theme.colors.muted}
                autoCapitalize="none"
                autoCorrect={false}
                style={[styles.searchInput, {color: theme.colors.ink}]}
              />
              {searchQuery.length > 0 ? (
                <Pressable
                  onPress={() => setSearchQuery('')}
                  accessibilityRole="button"
                  accessibilityLabel="Clear search"
                  style={styles.clearBtn}
                >
                  <Feather name="x" size={16} color={theme.colors.muted} />
                </Pressable>
              ) : null}
            </View>

            <FilterChips
              options={filterOptions}
              selected={filter}
              onSelect={setFilter}
              accessibilityLabel="Filter review queue"
            />

            {loading && items.length === 0 ? (
              <QueueCardSkeleton count={3} />
            ) : filteredItems.length === 0 ? (
              <SurfaceCard>
                <View style={styles.emptyBox}>
                  <Feather
                    name="check-square"
                    size={24}
                    color={theme.colors.good}
                  />
                  <Text
                    style={[
                      styles.bodyText,
                      {color: theme.colors.muted, textAlign: 'center'},
                    ]}
                  >
                    {searchQuery.trim()
                      ? 'No reports match your search in this view.'
                      : 'No reports in this view. Pull down to refresh.'}
                  </Text>
                </View>
              </SurfaceCard>
            ) : (
              filteredItems.map(item => {
                const expanded = selectedId === item.id;
                const isPending = item.status === 'pending';
                return (
                  <SurfaceCard
                    key={item.id}
                    accentTop={
                      isPending ? theme.colors.warm : theme.colors.good
                    }
                  >
                    <Pressable
                      onPress={() => {
                        setSelectedId(expanded ? null : item.id);
                        setDecisionNotes('');
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`Report ${item.id} for Case ${item.clientCaseId} from ${item.organization}, status ${item.status}`}
                      accessibilityState={{expanded}}
                      style={styles.queueHead}
                    >
                      <View style={{flex: 1, gap: 5}}>
                        <View style={styles.tagRow}>
                          <StatusTag
                            label={item.id}
                            tone="info"
                            showIcon={false}
                          />
                          <StatusTag
                            label={item.program.toUpperCase()}
                            tone="muted"
                            showIcon={false}
                          />
                          <StatusTag
                            label={item.status}
                            tone={
                              isPending
                                ? 'warn'
                                : item.status === 'approved'
                                  ? 'good'
                                  : 'urgent'
                            }
                          />
                        </View>
                        <Text
                          style={[styles.itemTitle, {color: theme.colors.ink}]}
                        >
                          Case {item.clientCaseId} · {item.organization}
                        </Text>
                        <Text
                          style={[
                            styles.smallMeta,
                            {color: theme.colors.muted},
                          ]}
                        >
                          {item.kind === 'activity'
                            ? 'Activity hours report'
                            : 'Exemption claim'}{' '}
                          · {item.citation}
                        </Text>
                      </View>
                      <Feather
                        name={expanded ? 'chevron-up' : 'chevron-down'}
                        size={20}
                        color={theme.colors.muted}
                      />
                    </Pressable>

                    {expanded ? (
                      <View
                        style={[
                          styles.detailBox,
                          {borderTopColor: theme.colors.line},
                        ]}
                      >
                        <Text
                          style={[styles.smallMeta, {color: theme.colors.ink}]}
                        >
                          Received: {new Date(item.receivedAt).toLocaleString()}
                        </Text>
                        {item.kind === 'activity' &&
                        item.report.hoursCertified !== undefined ? (
                          <Text
                            style={[
                              styles.smallMeta,
                              {color: theme.colors.ink},
                            ]}
                          >
                            Certified: {String(item.report.hoursCertified)}{' '}
                            hours ({String(item.report.activityTypeCode ?? '')})
                          </Text>
                        ) : null}
                        {item.kind === 'exemption' &&
                        item.report.exemptionBasis ? (
                          <Text
                            style={[
                              styles.smallMeta,
                              {color: theme.colors.ink},
                            ]}
                          >
                            Exemption basis:{' '}
                            {String(item.report.exemptionBasis)}
                          </Text>
                        ) : null}

                        <VerificationSteps
                          steps={[
                            {
                              label: 'Check agency records first',
                              status: 'done',
                              note: 'Partner submissions supplement agency wage and eligibility records.',
                            },
                            {
                              label: 'Active resident consent recorded',
                              status: 'done',
                              note: `Verified at intake for ${item.organization}.`,
                            },
                            {
                              label: 'Caseworker decision',
                              status: isPending ? 'current' : 'done',
                              note: isPending
                                ? 'Review certified details before approving or returning.'
                                : `Marked ${item.status}.`,
                            },
                          ]}
                        />

                        {isPending ? (
                          <>
                            <TextInput
                              accessibilityLabel="Caseworker review notes"
                              value={decisionNotes}
                              onChangeText={setDecisionNotes}
                              placeholder="Optional caseworker review notes"
                              placeholderTextColor={theme.colors.muted}
                              style={[
                                styles.input,
                                {
                                  backgroundColor: theme.colors.bg,
                                  borderColor: theme.colors.line,
                                  borderRadius: theme.radii.input,
                                  color: theme.colors.ink,
                                },
                              ]}
                            />
                            <View style={styles.decisionRow}>
                              <ActionButton
                                testID={`approve-${item.id}`}
                                label="Approve"
                                icon="check"
                                loading={deciding}
                                style={{flex: 1}}
                                onPress={() =>
                                  void handleDecision(item, 'approve')
                                }
                              />
                              <ActionButton
                                testID={`return-${item.id}`}
                                label="Return"
                                variant="danger"
                                icon="corner-up-left"
                                loading={deciding}
                                style={{flex: 1}}
                                onPress={() =>
                                  void handleDecision(item, 'return')
                                }
                              />
                            </View>
                          </>
                        ) : item.reviewNotes ? (
                          <Text
                            style={[
                              styles.smallMeta,
                              {color: theme.colors.muted},
                            ]}
                          >
                            Notes: {item.reviewNotes}
                          </Text>
                        ) : null}
                      </View>
                    ) : null}
                  </SurfaceCard>
                );
              })
            )}

            <SurfaceCard accentTop={theme.colors.accent}>
              <Text
                style={[
                  styles.sectionTitle,
                  {color: theme.colors.ink, fontFamily: headingFont},
                ]}
              >
                Issue resident access code
              </Text>
              <Text style={[styles.bodyText, {color: theme.colors.muted}]}>
                After verifying the resident’s identity, generate a one-time
                24-hour code for their mobile or web sign-in.
              </Text>
              <TextInput
                testID="issue-code-case-input"
                accessibilityLabel="Resident case number for one-time code"
                value={codeCaseId}
                onChangeText={setCodeCaseId}
                placeholder="Example: C-1001"
                placeholderTextColor={theme.colors.muted}
                autoCapitalize="characters"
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
              {codeError ? (
                <AlertBanner tone="urgent" message={codeError} />
              ) : null}
              <ActionButton
                testID="issue-code-btn"
                label="Generate one-time code"
                variant="secondary"
                icon="key"
                loading={issuingCode}
                onPress={() => void handleIssueCode()}
              />
              {issuedCode ? (
                <View
                  accessibilityLiveRegion="polite"
                  style={[
                    styles.codeBox,
                    {
                      backgroundColor: theme.colors.accentSoft,
                      borderColor: theme.colors.accent,
                      borderRadius: theme.radii.card,
                    },
                  ]}
                >
                  <Text
                    selectable
                    style={[styles.codeValue, {color: theme.colors.accent}]}
                  >
                    {issuedCode.code}
                  </Text>
                  <Text style={[styles.smallMeta, {color: theme.colors.ink}]}>
                    {issuedCode.note}
                  </Text>
                </View>
              ) : null}
            </SurfaceCard>
            <SurfaceCard accentTop={theme.colors.chrome}>
              <Text
                style={[
                  styles.sectionTitle,
                  {color: theme.colors.ink, fontFamily: headingFont},
                ]}
              >
                Staff & agency tools
              </Text>
              <Text style={[styles.bodyText, {color: theme.colors.muted}]}>
                Open case records, program rules, your account settings, or
                administrator tools.
              </Text>
              <ActionButton
                testID="open-case-lookup-btn"
                label="Case lookup, agency records & ledger"
                variant="secondary"
                icon="folder"
                onPress={() => router.push('/cases')}
              />
              <ActionButton
                testID="open-staff-reference-btn"
                label="SNAP & Medicaid rules reference"
                variant="secondary"
                icon="book-open"
                onPress={() => router.push('/reference')}
              />
              <ActionButton
                testID="open-staff-account-btn"
                label="Account & password"
                variant="secondary"
                icon="user"
                onPress={() => router.push('/account')}
              />
              {staffSession.user.role === 'admin' ? (
                <>
                  <ActionButton
                    testID="open-admin-users-btn"
                    label="Admin: Staff accounts"
                    variant="secondary"
                    icon="users"
                    onPress={() => router.push('/admin-users')}
                  />
                  <ActionButton
                    testID="open-admin-partners-btn"
                    label="Admin: Partners & signing keys"
                    variant="secondary"
                    icon="key"
                    onPress={() => router.push('/admin-partners')}
                  />
                  <ActionButton
                    testID="open-admin-audit-btn"
                    label="Admin: Audit log & checkpoints"
                    variant="secondary"
                    icon="shield"
                    onPress={() => router.push('/admin-audit')}
                  />
                </>
              ) : null}
            </SurfaceCard>
          </>
        )}
      </KeyboardAwareScrollViewCompat>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {flex: 1},
  content: {padding: 16, gap: 14},
  centerBox: {paddingVertical: 40, alignItems: 'center'},
  emptyBox: {alignItems: 'center', paddingVertical: 16, gap: 8},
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
  sectionTitle: {fontSize: 17, fontWeight: '700'},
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
  searchWrap: {
    minHeight: 46,
    borderWidth: 1,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: 'Inter_500Medium',
    paddingVertical: 10,
  },
  clearBtn: {
    minWidth: 32,
    minHeight: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  queueHead: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  tagRow: {flexDirection: 'row', flexWrap: 'wrap', gap: 6},
  itemTitle: {fontSize: 15, fontFamily: 'Inter_700Bold'},
  smallMeta: {fontSize: 13, lineHeight: 18, fontFamily: 'Inter_400Regular'},
  detailBox: {borderTopWidth: 1, paddingTop: 12, marginTop: 4, gap: 10},
  decisionRow: {flexDirection: 'row', gap: 10},
  codeBox: {borderWidth: 1.5, padding: 12, gap: 6},
  codeValue: {fontSize: 20, fontFamily: 'Inter_700Bold', letterSpacing: 1.2},
});
