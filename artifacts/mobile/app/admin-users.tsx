import {useCallback, useEffect, useState} from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useTheme} from '@/contexts/ThemeContext';
import {useAuth} from '@/contexts/AuthContext';
import {
  createAdminUser,
  fetchAdminUsers,
  updateAdminUserPrograms,
  updateAdminUserStatus,
  type StaffUser,
} from '@/lib/api';
import {FilterChips} from '@/components/FilterChips';
import {KeyboardAwareScrollViewCompat} from '@/components/KeyboardAwareScrollViewCompat';
import {QueueCardSkeleton} from '@/components/SkeletonLoader';
import {
  ActionButton,
  AlertBanner,
  StatusTag,
  SurfaceCard,
  useHeadingFont,
} from '@/components/UiPrimitives';

export default function AdminUsersScreen() {
  const {theme} = useTheme();
  const {hydrated, staffSession} = useAuth();
  const insets = useSafeAreaInsets();
  const headingFont = useHeadingFont();

  const [users, setUsers] = useState<StaffUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newRole, setNewRole] = useState<'caseworker' | 'admin'>('caseworker');
  const [newScope, setNewScope] = useState<'both' | 'snap' | 'medicaid'>(
    'both',
  );
  const [creating, setCreating] = useState(false);

  const isAdmin = staffSession?.user.role === 'admin';

  const loadUsers = useCallback(
    async (isRefresh = false) => {
      if (!staffSession?.token || !isAdmin) return;
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await fetchAdminUsers(staffSession.token);
        setUsers(res.users ?? []);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Could not load staff accounts.',
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [staffSession?.token, isAdmin],
  );

  useEffect(() => {
    if (isAdmin) void loadUsers(false);
  }, [isAdmin, loadUsers]);

  const handleCreate = async () => {
    if (!staffSession?.token) return;
    if (!newUsername.trim() || !newDisplayName.trim() || !newEmail.trim()) {
      setError('Enter a username, display name, and email address.');
      return;
    }
    setCreating(true);
    setError(null);
    setFeedback(null);
    const programs: ('snap' | 'medicaid')[] =
      newScope === 'both' ? ['snap', 'medicaid'] : [newScope];
    try {
      const res = await createAdminUser(staffSession.token, {
        username: newUsername.trim(),
        displayName: newDisplayName.trim(),
        email: newEmail.trim().toLowerCase(),
        role: newRole,
        programs,
      });
      setFeedback(
        res.note || `Invited ${newRole} account ${newUsername.trim()}.`,
      );
      setNewUsername('');
      setNewDisplayName('');
      setNewEmail('');
      await loadUsers(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not create staff account.',
      );
    } finally {
      setCreating(false);
    }
  };

  const toggleStatus = async (user: StaffUser) => {
    if (!staffSession?.token) return;
    const nextStatus = user.status === 'active' ? 'disabled' : 'active';
    setError(null);
    setFeedback(null);
    try {
      const result = await updateAdminUserStatus(
        staffSession.token,
        user.username,
        nextStatus,
      );
      setFeedback(result.note || `${user.username} is now ${nextStatus}.`);
      await loadUsers(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not update account status.',
      );
    }
  };

  const cyclePrograms = async (user: StaffUser) => {
    if (!staffSession?.token) return;
    const hasSnap = user.programs.includes('snap');
    const hasMedicaid = user.programs.includes('medicaid');
    const nextPrograms: ('snap' | 'medicaid')[] =
      hasSnap && hasMedicaid
        ? ['snap']
        : hasSnap
          ? ['medicaid']
          : ['snap', 'medicaid'];
    setError(null);
    setFeedback(null);
    try {
      await updateAdminUserPrograms(
        staffSession.token,
        user.username,
        nextPrograms,
      );
      setFeedback(
        `Updated program scope for ${user.username} to ${nextPrograms.join(', ').toUpperCase()}.`,
      );
      await loadUsers(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not update program access.',
      );
    }
  };

  return (
    <View style={[styles.screen, {backgroundColor: theme.colors.bg}]}>
      <KeyboardAwareScrollViewCompat
        contentContainerStyle={[
          styles.content,
          {paddingBottom: insets.bottom + 36},
        ]}
        refreshControl={
          isAdmin ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void loadUsers(true)}
              tintColor={theme.colors.accent}
            />
          ) : undefined
        }
      >
        {!hydrated ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color={theme.colors.accent} />
          </View>
        ) : !isAdmin ? (
          <AlertBanner
            tone="warn"
            title="Administrator access required"
            message="Sign in with an agency administrator account on the Staff tab to manage staff accounts and program assignments."
          />
        ) : (
          <>
            {feedback ? <AlertBanner tone="good" message={feedback} /> : null}
            {error ? <AlertBanner tone="urgent" message={error} /> : null}

            <SurfaceCard accentTop={theme.colors.accent}>
              <Text
                style={[
                  styles.sectionTitle,
                  {color: theme.colors.ink, fontFamily: headingFont},
                ]}
              >
                Add staff account
              </Text>
              <TextInput
                accessibilityLabel="New staff username"
                value={newUsername}
                onChangeText={setNewUsername}
                placeholder="Username (e.g. j.chen)"
                placeholderTextColor={theme.colors.muted}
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
              <TextInput
                accessibilityLabel="New staff display name"
                value={newDisplayName}
                onChangeText={setNewDisplayName}
                placeholder="Display name (e.g. J. Chen)"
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
                accessibilityLabel="New staff email address"
                value={newEmail}
                onChangeText={setNewEmail}
                placeholder="Email address (e.g. j.chen@agency.gov)"
                placeholderTextColor={theme.colors.muted}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                textContentType="emailAddress"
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
              <FilterChips
                options={[
                  {id: 'caseworker', label: 'Caseworker'},
                  {id: 'admin', label: 'Admin'},
                ]}
                selected={newRole}
                onSelect={setNewRole}
                accessibilityLabel="Staff role"
              />
              <FilterChips
                options={[
                  {id: 'both', label: 'SNAP + Medicaid'},
                  {id: 'snap', label: 'SNAP only'},
                  {id: 'medicaid', label: 'Medicaid only'},
                ]}
                selected={newScope}
                onSelect={setNewScope}
                accessibilityLabel="Program scope"
              />
              <ActionButton
                label="Invite staff account"
                icon="user-plus"
                loading={creating}
                onPress={() => void handleCreate()}
              />
            </SurfaceCard>

            {loading && users.length === 0 ? (
              <QueueCardSkeleton count={3} />
            ) : (
              users.map(u => {
                const isSelf = u.username === staffSession?.user.username;
                const locked = u.isOwner || isSelf;
                return (
                  <SurfaceCard key={u.username}>
                    <View style={styles.rowBetween}>
                      <Text
                        style={[styles.itemTitle, {color: theme.colors.ink}]}
                      >
                        {u.displayName} ({u.username})
                      </Text>
                      <StatusTag
                        label={u.isOwner ? 'Protected owner' : u.status}
                        tone={u.status === 'active' ? 'good' : 'muted'}
                      />
                    </View>
                    <View style={styles.tagRow}>
                      <StatusTag label={u.role} tone="info" showIcon={false} />
                      {u.programs.map(p => (
                        <StatusTag
                          key={p}
                          label={p.toUpperCase()}
                          tone="muted"
                          showIcon={false}
                        />
                      ))}
                    </View>
                    {!locked ? (
                      <View style={styles.actionRow}>
                        <ActionButton
                          label="Change programs"
                          variant="secondary"
                          style={{flex: 1}}
                          onPress={() => void cyclePrograms(u)}
                        />
                        <ActionButton
                          label={
                            u.status === 'active' ? 'Disable' : 'Reactivate'
                          }
                          variant={
                            u.status === 'active' ? 'danger' : 'secondary'
                          }
                          style={{flex: 1}}
                          onPress={() => void toggleStatus(u)}
                        />
                      </View>
                    ) : null}
                  </SurfaceCard>
                );
              })
            )}
          </>
        )}
      </KeyboardAwareScrollViewCompat>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {flex: 1},
  content: {padding: 16, gap: 12},
  centerBox: {paddingVertical: 40, alignItems: 'center'},
  sectionTitle: {fontSize: 17, fontWeight: '700'},
  input: {
    minHeight: 46,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 15,
    fontFamily: 'Inter_500Medium',
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  itemTitle: {fontSize: 15, fontFamily: 'Inter_700Bold', flex: 1},
  tagRow: {flexDirection: 'row', flexWrap: 'wrap', gap: 6},
  actionRow: {flexDirection: 'row', gap: 8, marginTop: 4},
});
