import {useMemo, useState} from 'react';
import {Alert, Platform, StyleSheet, Text, TextInput, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useTheme} from '@/contexts/ThemeContext';
import {useAuth} from '@/contexts/AuthContext';
import {
  addStaffAgencyRecord,
  fetchStaffAgencyRecords,
  fetchStaffCaseConsents,
  fetchStaffCaseMonths,
  fetchStaffLedger,
  staffRevokeCaseConsent,
  type AgencyRecordItem,
  type ConsentRecord,
  type PersonMonthSummary,
  type StaffLedgerResponse,
} from '@/lib/api';
import {FilterChips, type FilterChipOption} from '@/components/FilterChips';
import {KeyboardAwareScrollViewCompat} from '@/components/KeyboardAwareScrollViewCompat';
import {OfflineBanner} from '@/components/OfflineBanner';
import {QueueCardSkeleton} from '@/components/SkeletonLoader';
import {
  ActionButton,
  AlertBanner,
  StatusTag,
  SurfaceCard,
  useHeadingFont,
} from '@/components/UiPrimitives';

type CaseTab = 'months' | 'records' | 'consents' | 'ledger';

export default function CaseLookupScreen() {
  const {theme} = useTheme();
  const {staffSession} = useAuth();
  const insets = useSafeAreaInsets();
  const headingFont = useHeadingFont();

  const [caseInput, setCaseInput] = useState('');
  const [loadedCaseId, setLoadedCaseId] = useState<string | null>(null);
  const [tab, setTab] = useState<CaseTab>('months');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [months, setMonths] = useState<PersonMonthSummary[]>([]);
  const [records, setRecords] = useState<AgencyRecordItem[]>([]);
  const [consents, setConsents] = useState<ConsentRecord[]>([]);
  const [ledger, setLedger] = useState<StaffLedgerResponse | null>(null);

  // Add agency record form
  const [recProgram, setRecProgram] = useState<'snap' | 'medicaid'>('snap');
  const [recMonth, setRecMonth] = useState(() =>
    new Date().toISOString().slice(0, 7),
  );
  const [recHours, setRecHours] = useState('');
  const [recSource, setRecSource] = useState('State wage database');
  const [savingRecord, setSavingRecord] = useState(false);

  const loadCase = async (targetId?: string) => {
    if (!staffSession?.token) return;
    const id = (targetId ?? caseInput).trim();
    if (!id) {
      setError('Enter a case number to look up.');
      return;
    }
    setLoading(true);
    setError(null);
    setFeedback(null);
    try {
      const [mRes, rRes, cRes, lRes] = await Promise.all([
        fetchStaffCaseMonths(staffSession.token, id),
        fetchStaffAgencyRecords(staffSession.token, id),
        fetchStaffCaseConsents(staffSession.token, id),
        fetchStaffLedger(staffSession.token, id),
      ]);
      setLoadedCaseId(id);
      setMonths(mRes.months ?? []);
      setRecords(rRes.records ?? []);
      setConsents(cRes.consents ?? []);
      setLedger(lRes);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load case details.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleAddRecord = async () => {
    if (!staffSession?.token || !loadedCaseId) return;
    const parsedHours = Number(recHours);
    if (
      !recMonth.trim() ||
      !recSource.trim() ||
      Number.isNaN(parsedHours) ||
      parsedHours < 0
    ) {
      setError(
        'Enter a valid month (YYYY-MM), non-negative hours, and record source.',
      );
      return;
    }
    setSavingRecord(true);
    setError(null);
    setFeedback(null);
    try {
      await addStaffAgencyRecord(staffSession.token, loadedCaseId, {
        program: recProgram,
        month: recMonth.trim(),
        kind: 'hours',
        hours: parsedHours,
        source: recSource.trim(),
      });
      setRecHours('');
      setFeedback(
        `Recorded ${parsedHours} agency hours for ${recProgram.toUpperCase()} (${recMonth.trim()}).`,
      );
      await loadCase(loadedCaseId);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not save agency record.',
      );
    } finally {
      setSavingRecord(false);
    }
  };

  const performRevoke = async (partnerId: number, partnerName: string) => {
    if (!staffSession?.token || !loadedCaseId) return;
    setError(null);
    setFeedback(null);
    try {
      await staffRevokeCaseConsent(staffSession.token, loadedCaseId, partnerId);
      setFeedback(
        `Stopped sharing with ${partnerName} for Case ${loadedCaseId}.`,
      );
      await loadCase(loadedCaseId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not stop consent.');
    }
  };

  const confirmStaffRevoke = (partnerId: number, partnerName: string) => {
    if (Platform.OS === 'web') {
      void performRevoke(partnerId, partnerName);
      return;
    }
    Alert.alert(
      'Stop sharing on resident request?',
      `Stop ${partnerName} from sending reports for Case ${loadedCaseId}?`,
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

  const tabOptions = useMemo<FilterChipOption<CaseTab>[]>(
    () => [
      {id: 'months', label: 'Months', count: months.length},
      {id: 'records', label: 'Agency records', count: records.length},
      {id: 'consents', label: 'Consents', count: consents.length},
      {id: 'ledger', label: 'Ledger', count: ledger?.rows?.length},
    ],
    [months.length, records.length, consents.length, ledger?.rows?.length],
  );

  return (
    <View style={[styles.screen, {backgroundColor: theme.colors.bg}]}>
      <OfflineBanner />
      <KeyboardAwareScrollViewCompat
        contentContainerStyle={[
          styles.content,
          {paddingBottom: insets.bottom + 36},
        ]}
      >
        {!staffSession ? (
          <AlertBanner
            tone="warn"
            title="Staff sign-in required"
            message="Sign in on the Staff tab to look up resident cases, agency records, consents, and benefit ledgers."
          />
        ) : (
          <>
            <SurfaceCard accentTop={theme.colors.accent}>
              <Text
                style={[
                  styles.sectionTitle,
                  {color: theme.colors.ink, fontFamily: headingFont},
                ]}
              >
                Look up a resident case
              </Text>
              <Text style={[styles.bodyText, {color: theme.colors.muted}]}>
                Inspect monthly compliance across SNAP and Medicaid, record
                agency wage/work data, stop partner sharing on phone request, or
                review the benefit ledger.
              </Text>
              <TextInput
                testID="case-lookup-input"
                accessibilityLabel="Case number"
                value={caseInput}
                onChangeText={setCaseInput}
                placeholder="Enter case number from notice"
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
              <ActionButton
                testID="case-lookup-btn"
                label="Load case record"
                icon="search"
                loading={loading}
                onPress={() => void loadCase()}
              />
            </SurfaceCard>

            {feedback ? <AlertBanner tone="good" message={feedback} /> : null}
            {error ? <AlertBanner tone="urgent" message={error} /> : null}

            {loading ? (
              <QueueCardSkeleton count={3} />
            ) : loadedCaseId ? (
              <>
                <View style={styles.caseHeaderRow}>
                  <Text
                    style={[
                      styles.groupHeading,
                      {color: theme.colors.ink, fontFamily: headingFont},
                    ]}
                  >
                    Case {loadedCaseId}
                  </Text>
                  {typeof ledger?.dollarsToReview === 'number' &&
                  ledger.dollarsToReview > 0 ? (
                    <StatusTag
                      label={`$${ledger.dollarsToReview} to review`}
                      tone="warn"
                    />
                  ) : null}
                </View>

                <FilterChips
                  options={tabOptions}
                  selected={tab}
                  onSelect={setTab}
                  accessibilityLabel="Case detail sections"
                />

                {tab === 'months' ? (
                  months.length === 0 ? (
                    <SurfaceCard>
                      <Text
                        style={[styles.bodyText, {color: theme.colors.muted}]}
                      >
                        No monthly results found for Case {loadedCaseId}.
                      </Text>
                    </SurfaceCard>
                  ) : (
                    months.map(m => (
                      <SurfaceCard key={m.month}>
                        <Text
                          style={[styles.itemTitle, {color: theme.colors.ink}]}
                        >
                          {m.month}
                        </Text>
                        {m.results.map(r => (
                          <View key={r.program} style={styles.subBlock}>
                            <View style={styles.rowBetween}>
                              <Text
                                style={[
                                  styles.boldMeta,
                                  {color: theme.colors.ink},
                                ]}
                              >
                                {r.program.toUpperCase()}
                              </Text>
                              <StatusTag
                                label={r.status}
                                tone={
                                  r.status === 'met' ||
                                  r.status === 'exempt' ||
                                  r.status === 'excluded'
                                    ? 'good'
                                    : r.status === 'short'
                                      ? 'urgent'
                                      : 'muted'
                                }
                              />
                            </View>
                            {r.reason ? (
                              <Text
                                style={[
                                  styles.smallMeta,
                                  {color: theme.colors.muted},
                                ]}
                              >
                                {r.reason}
                              </Text>
                            ) : null}
                          </View>
                        ))}
                      </SurfaceCard>
                    ))
                  )
                ) : tab === 'records' ? (
                  <>
                    <SurfaceCard accentTop={theme.colors.accent}>
                      <Text
                        style={[styles.itemTitle, {color: theme.colors.ink}]}
                      >
                        Add agency hours record
                      </Text>
                      <FilterChips
                        options={[
                          {id: 'snap', label: 'SNAP'},
                          {id: 'medicaid', label: 'Medicaid'},
                        ]}
                        selected={recProgram}
                        onSelect={setRecProgram}
                      />
                      <TextInput
                        accessibilityLabel="Month YYYY-MM"
                        value={recMonth}
                        onChangeText={setRecMonth}
                        placeholder="Month (YYYY-MM)"
                        placeholderTextColor={theme.colors.muted}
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
                      <TextInput
                        accessibilityLabel="Hours verified"
                        value={recHours}
                        onChangeText={setRecHours}
                        placeholder="Verified hours (e.g. 80)"
                        placeholderTextColor={theme.colors.muted}
                        keyboardType="numeric"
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
                      <TextInput
                        accessibilityLabel="Agency record source"
                        value={recSource}
                        onChangeText={setRecSource}
                        placeholder="Source (e.g. State wage database)"
                        placeholderTextColor={theme.colors.muted}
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
                      <ActionButton
                        label="Save agency record"
                        icon="plus-circle"
                        loading={savingRecord}
                        onPress={() => void handleAddRecord()}
                      />
                    </SurfaceCard>

                    {records.length === 0 ? (
                      <SurfaceCard>
                        <Text
                          style={[styles.bodyText, {color: theme.colors.muted}]}
                        >
                          No agency records on file for Case {loadedCaseId}.
                        </Text>
                      </SurfaceCard>
                    ) : (
                      records.map(rec => (
                        <SurfaceCard key={rec.id}>
                          <View style={styles.rowBetween}>
                            <Text
                              style={[
                                styles.itemTitle,
                                {color: theme.colors.ink},
                              ]}
                            >
                              {rec.program.toUpperCase()} · {rec.month}
                            </Text>
                            <StatusTag label={rec.kind} tone="info" />
                          </View>
                          <Text
                            style={[
                              styles.smallMeta,
                              {color: theme.colors.ink},
                            ]}
                          >
                            Source: {rec.source}
                            {rec.hours !== null && rec.hours !== undefined
                              ? ` · ${rec.hours} hrs`
                              : ''}
                          </Text>
                        </SurfaceCard>
                      ))
                    )}
                  </>
                ) : tab === 'consents' ? (
                  consents.length === 0 ? (
                    <SurfaceCard>
                      <Text
                        style={[styles.bodyText, {color: theme.colors.muted}]}
                      >
                        No partner sharing consents recorded for Case{' '}
                        {loadedCaseId}.
                      </Text>
                    </SurfaceCard>
                  ) : (
                    consents.map(c => {
                      const active = c.status === 'active';
                      return (
                        <SurfaceCard
                          key={c.id}
                          accentTop={
                            active ? theme.colors.good : theme.colors.line
                          }
                        >
                          <View style={styles.rowBetween}>
                            <Text
                              style={[
                                styles.itemTitle,
                                {color: theme.colors.ink},
                              ]}
                            >
                              {c.partner}
                            </Text>
                            <StatusTag
                              label={active ? 'Active' : 'Stopped'}
                              tone={active ? 'good' : 'muted'}
                            />
                          </View>
                          <Text
                            style={[
                              styles.smallMeta,
                              {color: theme.colors.muted},
                            ]}
                          >
                            {c.startsOn} to {c.endsOn}
                          </Text>
                          {active ? (
                            <ActionButton
                              label="Stop sharing (phone/office request)"
                              variant="danger"
                              icon="slash"
                              onPress={() =>
                                confirmStaffRevoke(c.partnerId, c.partner)
                              }
                            />
                          ) : null}
                        </SurfaceCard>
                      );
                    })
                  )
                ) : !ledger?.rows?.length ? (
                  <SurfaceCard>
                    <Text
                      style={[styles.bodyText, {color: theme.colors.muted}]}
                    >
                      No benefit ledger rows recorded for Case {loadedCaseId}.
                    </Text>
                  </SurfaceCard>
                ) : (
                  ledger.rows.map((row, idx) => (
                    <SurfaceCard key={row.id ?? idx}>
                      <View style={styles.rowBetween}>
                        <Text
                          style={[styles.itemTitle, {color: theme.colors.ink}]}
                        >
                          {row.month ?? 'Entry'}{' '}
                          {row.program ? `· ${row.program.toUpperCase()}` : ''}
                        </Text>
                        {row.status ? (
                          <StatusTag
                            label={row.status}
                            tone={
                              row.status === 'ok' || row.status === 'explained'
                                ? 'good'
                                : 'warn'
                            }
                          />
                        ) : null}
                      </View>
                      {row.unexplainedDollars !== undefined ? (
                        <Text
                          style={[styles.smallMeta, {color: theme.colors.ink}]}
                        >
                          Unexplained change: ${row.unexplainedDollars}
                        </Text>
                      ) : null}
                      {row.note ? (
                        <Text
                          style={[
                            styles.smallMeta,
                            {color: theme.colors.muted},
                          ]}
                        >
                          {row.note}
                        </Text>
                      ) : null}
                    </SurfaceCard>
                  ))
                )}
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
  content: {padding: 16, gap: 12},
  sectionTitle: {fontSize: 17, fontWeight: '700'},
  groupHeading: {fontSize: 17, fontWeight: '700'},
  bodyText: {fontSize: 14, lineHeight: 20, fontFamily: 'Inter_400Regular'},
  input: {
    minHeight: 46,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 15,
    fontFamily: 'Inter_500Medium',
  },
  caseHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  itemTitle: {fontSize: 15, fontFamily: 'Inter_700Bold'},
  boldMeta: {fontSize: 13, fontFamily: 'Inter_700Bold'},
  smallMeta: {fontSize: 13, lineHeight: 18, fontFamily: 'Inter_400Regular'},
  subBlock: {gap: 4, paddingTop: 6},
});
