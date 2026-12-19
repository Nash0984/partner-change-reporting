import {useEffect, useState} from 'react';
import {Alert, StyleSheet, Text, TextInput, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useTheme} from '@/contexts/ThemeContext';
import {useAuth} from '@/contexts/AuthContext';
import {changeStaffPassword, fetchMinimumPasswordLength} from '@/lib/api';
import {
  DEFAULT_MINIMUM_PASSWORD_LENGTH,
  passwordHint,
  passwordTooShortMessage,
} from '@/lib/passwordPolicy';
import {KeyboardAwareScrollViewCompat} from '@/components/KeyboardAwareScrollViewCompat';
import {
  ActionButton,
  AlertBanner,
  StatusTag,
  SurfaceCard,
  useHeadingFont,
} from '@/components/UiPrimitives';

export default function StaffAccountScreen() {
  const {theme} = useTheme();
  const {staffSession, signOutStaff} = useAuth();
  const insets = useSafeAreaInsets();
  const headingFont = useHeadingFont();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [minimumLength, setMinimumLength] = useState(
    DEFAULT_MINIMUM_PASSWORD_LENGTH,
  );

  useEffect(() => {
    let active = true;
    void fetchMinimumPasswordLength().then(value => {
      if (active) setMinimumLength(value);
    });
    return () => {
      active = false;
    };
  }, []);

  const handlePasswordChange = async () => {
    if (!staffSession?.token) return;
    if (!currentPassword || !newPassword) {
      setError('Enter both your current password and a new password.');
      return;
    }
    if (newPassword.length < minimumLength) {
      setError(passwordTooShortMessage(minimumLength));
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      await changeStaffPassword(
        staffSession.token,
        currentPassword,
        newPassword,
      );
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setFeedback('Password updated.');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not change password.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={[styles.screen, {backgroundColor: theme.colors.bg}]}>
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
            message="Sign in on the Staff tab to manage your account and password."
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
                {staffSession.user.displayName}
              </Text>
              <View style={styles.tagRow}>
                <StatusTag label={staffSession.user.role} tone="info" />
                {staffSession.user.isOwner ? (
                  <StatusTag label="Protected owner" tone="good" />
                ) : null}
                {staffSession.user.programs.map(p => (
                  <StatusTag
                    key={p}
                    label={p.toUpperCase()}
                    tone="muted"
                    showIcon={false}
                  />
                ))}
              </View>
              <Text style={[styles.smallMeta, {color: theme.colors.muted}]}>
                Username: {staffSession.user.username} · Status:{' '}
                {staffSession.user.status}
              </Text>
            </SurfaceCard>

            {feedback ? <AlertBanner tone="good" message={feedback} /> : null}
            {error ? <AlertBanner tone="urgent" message={error} /> : null}

            <SurfaceCard>
              <Text
                style={[
                  styles.sectionTitle,
                  {color: theme.colors.ink, fontFamily: headingFont},
                ]}
              >
                Change password
              </Text>
              <Text style={[styles.bodyText, {color: theme.colors.muted}]}>
                {passwordHint(minimumLength)}
              </Text>
              <TextInput
                accessibilityLabel="Current password"
                value={currentPassword}
                onChangeText={setCurrentPassword}
                placeholder="Current password"
                placeholderTextColor={theme.colors.muted}
                secureTextEntry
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
                accessibilityLabel="New password"
                value={newPassword}
                onChangeText={setNewPassword}
                placeholder="New password"
                placeholderTextColor={theme.colors.muted}
                secureTextEntry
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
                accessibilityLabel="Confirm new password"
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                placeholder="Confirm new password"
                placeholderTextColor={theme.colors.muted}
                secureTextEntry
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
                label="Update password"
                icon="lock"
                loading={saving}
                onPress={() => void handlePasswordChange()}
              />
            </SurfaceCard>

            <ActionButton
              label="Sign out of staff workspace"
              variant="danger"
              icon="log-out"
              onPress={() =>
                void signOutStaff().catch(() => {
                  Alert.alert(
                    'Sign-out incomplete',
                    'This device could not confirm that all saved account data was removed. Retry before another person uses this device.',
                  );
                })
              }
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
  sectionTitle: {fontSize: 17, fontWeight: '700'},
  bodyText: {fontSize: 14, lineHeight: 20, fontFamily: 'Inter_400Regular'},
  smallMeta: {fontSize: 13, lineHeight: 18, fontFamily: 'Inter_400Regular'},
  tagRow: {flexDirection: 'row', flexWrap: 'wrap', gap: 6},
  input: {
    minHeight: 46,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 15,
    fontFamily: 'Inter_500Medium',
  },
});
