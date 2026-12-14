import {useCallback, useState} from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {Feather} from '@expo/vector-icons';
import {useTheme} from '@/contexts/ThemeContext';
import {useAuth} from '@/contexts/AuthContext';
import {
  fetchPartnerSubmissionStatuses,
  type PartnerSubmissionStatus,
} from '@/lib/api';
import {KeyboardAwareScrollViewCompat} from '@/components/KeyboardAwareScrollViewCompat';
import {
  ActionButton,
  AlertBanner,
  ScreenHeader,
  StatusTag,
  SurfaceCard,
  useHeadingFont,
} from '@/components/UiPrimitives';

const STATUS_COPY: Record<
  PartnerSubmissionStatus['status'],
  {label: string; tone: 'good' | 'warn' | 'urgent' | 'muted'}
> = {
  pending: {label: 'Waiting for agency review', tone: 'warn'},
  approved: {label: 'Approved', tone: 'good'},
  returned: {label: 'Returned for follow-up', tone: 'urgent'},
  superseded: {label: 'Replaced by a newer report', tone: 'muted'},
};

function formatDate(value: string | null): string {
  if (!value) return 'Not reviewed yet';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Date unavailable'
    : date.toLocaleDateString();
}

export default function CommunityPartnerScreen() {
  const {theme} = useTheme();
  const {
    hydrated,
    partnerSession,
    signInPartner,
    signOutPartner,
    changePartnerPassword,
  } = useAuth();
  const insets = useSafeAreaInsets();
  const headingFont = useHeadingFont();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [caseId, setCaseId] = useState('');
  const [reports, setReports] = useState<PartnerSubmissionStatus[] | null>(
    null,
  );
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);

  const loadStatuses = useCallback(
    async (refresh = false) => {
      if (!partnerSession?.token || !caseId.trim()) return;
      if (refresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const response = await fetchPartnerSubmissionStatuses(
          partnerSession.token,
          caseId.trim(),
        );
        setReports(response.reports);
        setCaseId(response.clientCaseId);
      } catch (reason) {
        setError(
          reason instanceof Error
            ? reason.message
            : 'Could not check report status. Try again.',
        );
        if (!refresh) setReports(null);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [partnerSession?.token, caseId],
  );

  const handleSignIn = async () => {
    if (!username.trim() || !password) {
      setError('Enter the username and password provided by the agency.');
      return;
    }
    setSigningIn(true);
    setError(null);
    try {
      const session = await signInPartner(username, password);
      if (!session.user.mustChangePassword) setPassword('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not sign in.');
    } finally {
      setSigningIn(false);
    }
  };

  const handlePasswordChange = async () => {
    if (newPassword.length < 15) {
      setError('Use at least 15 characters for your new password.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('The new passwords do not match.');
      return;
    }
    setChangingPassword(true);
    setError(null);
    try {
      await changePartnerPassword(password, newPassword);
      setPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'Could not change the password.',
      );
    } finally {
      setChangingPassword(false);
    }
  };

  return (
    <View style={[styles.screen, {backgroundColor: theme.colors.bg}]}>
      <ScreenHeader
        kicker={partnerSession?.user.organization ?? 'Community partner'}
        title="Report status"
        subtitle={
          partnerSession
            ? `Signed in as ${partnerSession.user.displayName}`
            : 'Check reports your organization sent to the agency'
        }
      />
      <KeyboardAwareScrollViewCompat
        contentContainerStyle={[
          styles.content,
          {paddingBottom: insets.bottom + 104},
        ]}
        refreshControl={
          partnerSession && reports !== null ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void loadStatuses(true)}
              tintColor={theme.colors.accent}
            />
          ) : undefined
        }
      >
        {!hydrated ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color={theme.colors.accent} />
          </View>
        ) : !partnerSession ? (
          <SurfaceCard accentTop={theme.colors.chrome}>
            <Text
              style={[
                styles.sectionTitle,
                {color: theme.colors.ink, fontFamily: headingFont},
              ]}
            >
              Community partner sign-in
            </Text>
            <Text style={[styles.bodyText, {color: theme.colors.muted}]}>
              Use the account provided by your agency. Contact the agency if
              your organization needs an account or you cannot sign in.
            </Text>
            <Text style={[styles.label, {color: theme.colors.ink}]}>
              Username
            </Text>
            <TextInput
              accessibilityLabel="Community partner username"
              autoCapitalize="none"
              autoCorrect={false}
              value={username}
              onChangeText={setUsername}
              placeholder="Enter your username"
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
            <Text style={[styles.label, {color: theme.colors.ink}]}>
              Password
            </Text>
            <TextInput
              accessibilityLabel="Community partner password"
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
              value={password}
              onChangeText={setPassword}
              placeholder="Enter your password"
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
            {error ? <AlertBanner tone="urgent" message={error} /> : null}
            <ActionButton
              label="Sign in"
              icon="log-in"
              loading={signingIn}
              onPress={() => void handleSignIn()}
            />
          </SurfaceCard>
        ) : partnerSession.user.mustChangePassword ? (
          <SurfaceCard accentTop={theme.colors.warm}>
            <Text
              style={[
                styles.sectionTitle,
                {color: theme.colors.ink, fontFamily: headingFont},
              ]}
            >
              Set your password
            </Text>
            <Text style={[styles.bodyText, {color: theme.colors.muted}]}>
              Choose a new password of at least 15 characters before checking
              report status.
            </Text>
            <Text style={[styles.label, {color: theme.colors.ink}]}>
              Temporary password
            </Text>
            <TextInput
              accessibilityLabel="Temporary password"
              secureTextEntry
              autoCapitalize="none"
              value={password}
              onChangeText={setPassword}
              placeholder="Enter the password from the agency"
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
            <Text style={[styles.label, {color: theme.colors.ink}]}>
              New password
            </Text>
            <TextInput
              accessibilityLabel="New password"
              secureTextEntry
              autoCapitalize="none"
              value={newPassword}
              onChangeText={setNewPassword}
              placeholder="At least 15 characters"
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
            <Text style={[styles.label, {color: theme.colors.ink}]}>
              Confirm new password
            </Text>
            <TextInput
              accessibilityLabel="Confirm new password"
              secureTextEntry
              autoCapitalize="none"
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              placeholder="Enter the new password again"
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
            {error ? <AlertBanner tone="urgent" message={error} /> : null}
            <ActionButton
              label="Save new password"
              icon="lock"
              loading={changingPassword}
              onPress={() => void handlePasswordChange()}
            />
            <ActionButton
              label="Sign out"
              variant="secondary"
              icon="log-out"
              onPress={() => void signOutPartner()}
            />
          </SurfaceCard>
        ) : (
          <>
            <SurfaceCard accentTop={theme.colors.accent}>
              <Text
                style={[
                  styles.sectionTitle,
                  {color: theme.colors.ink, fontFamily: headingFont},
                ]}
              >
                Check a case
              </Text>
              <Text style={[styles.bodyText, {color: theme.colors.muted}]}>
                Enter the case number to see reports from your organization. The
                person must have active consent for your organization.
              </Text>
              <Text style={[styles.label, {color: theme.colors.ink}]}>
                Case number
              </Text>
              <TextInput
                accessibilityLabel="Case number"
                autoCapitalize="characters"
                autoCorrect={false}
                value={caseId}
                onChangeText={value => {
                  setCaseId(value);
                  setReports(null);
                  setError(null);
                }}
                placeholder="Enter the case number"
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
              {error ? <AlertBanner tone="urgent" message={error} /> : null}
              <ActionButton
                label="Check report status"
                icon="search"
                loading={loading}
                onPress={() => void loadStatuses(false)}
              />
            </SurfaceCard>

            {reports !== null ? (
              reports.length === 0 ? (
                <SurfaceCard>
                  <View style={styles.emptyBox}>
                    <Feather
                      name="file-text"
                      size={22}
                      color={theme.colors.muted}
                    />
                    <Text
                      style={[
                        styles.bodyText,
                        {color: theme.colors.muted, textAlign: 'center'},
                      ]}
                    >
                      Your organization has no reports for this case.
                    </Text>
                  </View>
                </SurfaceCard>
              ) : (
                reports.map(report => {
                  const status = STATUS_COPY[report.status];
                  return (
                    <SurfaceCard key={report.id}>
                      <View style={styles.rowBetween}>
                        <Text
                          style={[styles.itemTitle, {color: theme.colors.ink}]}
                        >
                          {report.kind === 'activity'
                            ? 'Activity report'
                            : 'Exemption report'}
                        </Text>
                        <StatusTag label={status.label} tone={status.tone} />
                      </View>
                      <Text
                        style={[styles.smallMeta, {color: theme.colors.ink}]}
                      >
                        Agency report {report.id}
                        {report.reportId ? ` · Your ID ${report.reportId}` : ''}
                      </Text>
                      <Text
                        style={[styles.smallMeta, {color: theme.colors.muted}]}
                      >
                        Received {formatDate(report.receivedAt)}
                      </Text>
                      <Text
                        style={[styles.smallMeta, {color: theme.colors.muted}]}
                      >
                        {report.reviewedAt
                          ? `Reviewed ${formatDate(report.reviewedAt)}`
                          : 'The agency has not reviewed this report yet.'}
                      </Text>
                    </SurfaceCard>
                  );
                })
              )
            ) : null}

            <ActionButton
              label="Sign out"
              variant="secondary"
              icon="log-out"
              onPress={() => void signOutPartner()}
            />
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
  sectionTitle: {fontSize: 17, fontWeight: '700'},
  bodyText: {fontSize: 14, lineHeight: 20, fontFamily: 'Inter_400Regular'},
  label: {fontSize: 13, fontFamily: 'Inter_600SemiBold'},
  input: {
    minHeight: 46,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 15,
    fontFamily: 'Inter_500Medium',
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  itemTitle: {fontSize: 15, fontFamily: 'Inter_700Bold', flex: 1},
  smallMeta: {fontSize: 13, lineHeight: 18, fontFamily: 'Inter_400Regular'},
});
