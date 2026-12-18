import {useCallback, useEffect, useState} from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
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
  createAdminPartner,
  createAdminPartnerUser,
  fetchAdminPartners,
  fetchAdminPartnerUsers,
  revokeAdminPartnerKey,
  updateAdminPartnerUserStatus,
  type PartnerAccountUser,
  type PartnerOrgItem,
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

export default function AdminPartnersScreen() {
  const {theme} = useTheme();
  const {hydrated, staffSession} = useAuth();
  const insets = useSafeAreaInsets();
  const headingFont = useHeadingFont();

  const [partners, setPartners] = useState<PartnerOrgItem[]>([]);
  const [partnerTypes, setPartnerTypes] = useState<
    {id: string; label: string}[]
  >([]);
  const [partnerUsers, setPartnerUsers] = useState<
    Record<number, PartnerAccountUser[]>
  >({});
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [partnerName, setPartnerName] = useState('');
  const [dataSharingAgreement, setDataSharingAgreement] = useState(false);
  const [partnerType, setPartnerType] = useState('');
  const [publicKeyPem, setPublicKeyPem] = useState('');
  const [adding, setAdding] = useState(false);
  const [newUsernames, setNewUsernames] = useState<Record<number, string>>({});
  const [newDisplayNames, setNewDisplayNames] = useState<
    Record<number, string>
  >({});
  const [newEmails, setNewEmails] = useState<Record<number, string>>({});
  const [creatingUserFor, setCreatingUserFor] = useState<number | null>(null);
  const [updatingUser, setUpdatingUser] = useState<string | null>(null);

  const isAdmin = staffSession?.user.role === 'admin';

  const loadPartners = useCallback(
    async (isRefresh = false) => {
      if (!staffSession?.token || !isAdmin) return;
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await fetchAdminPartners(staffSession.token);
        setPartners(res.partners ?? []);
        setPartnerTypes(res.partnerTypes ?? []);
        const userLists = await Promise.all(
          (res.partners ?? []).map(async partner => {
            const response = await fetchAdminPartnerUsers(
              staffSession.token,
              partner.id,
            );
            return [partner.id, response.users] as const;
          }),
        );
        setPartnerUsers(Object.fromEntries(userLists));
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Could not load community partners.',
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [staffSession?.token, isAdmin],
  );

  useEffect(() => {
    if (isAdmin) void loadPartners(false);
  }, [isAdmin, loadPartners]);

  const handleAddPartner = async () => {
    if (!staffSession?.token) return;
    if (!partnerName.trim() || !partnerType || !publicKeyPem.trim()) {
      setError('Enter an organization name, partner type, and public key.');
      return;
    }
    setAdding(true);
    setError(null);
    setFeedback(null);
    try {
      await createAdminPartner(staffSession.token, {
        name: partnerName.trim(),
        dataSharingAgreement,
        partnerType,
        publicKeyPem: publicKeyPem.trim(),
      });
      setFeedback(
        `Registered ${partnerName.trim()}. The agency must approve the partner before it can send reports.`,
      );
      setPartnerName('');
      setPartnerType('');
      setPublicKeyPem('');
      await loadPartners(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not register partner organization.',
      );
    } finally {
      setAdding(false);
    }
  };

  const handleAddUser = async (partner: PartnerOrgItem) => {
    if (!staffSession?.token) return;
    const username = (newUsernames[partner.id] ?? '').trim();
    const displayName = (newDisplayNames[partner.id] ?? '').trim();
    const email = (newEmails[partner.id] ?? '').trim().toLowerCase();
    if (!username || !displayName || !email) {
      setError(
        'Enter a username, display name, and email address for the partner account.',
      );
      return;
    }
    setCreatingUserFor(partner.id);
    setError(null);
    setFeedback(null);
    try {
      const response = await createAdminPartnerUser(
        staffSession.token,
        partner.id,
        {username, displayName, email},
      );
      setFeedback(
        response.note || `Created a partner account for ${username}.`,
      );
      setNewUsernames(old => ({...old, [partner.id]: ''}));
      setNewDisplayNames(old => ({...old, [partner.id]: ''}));
      setNewEmails(old => ({...old, [partner.id]: ''}));
      await loadPartners(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not create partner account.',
      );
    } finally {
      setCreatingUserFor(null);
    }
  };

  const togglePartnerUser = async (
    partner: PartnerOrgItem,
    user: PartnerAccountUser,
  ) => {
    if (!staffSession?.token) return;
    const key = `${partner.id}:${user.username}`;
    setUpdatingUser(key);
    setError(null);
    setFeedback(null);
    try {
      await updateAdminPartnerUserStatus(
        staffSession.token,
        partner.id,
        user.username,
        user.status !== 'active',
      );
      setFeedback(
        `${user.username} is now ${user.status === 'active' ? 'turned off' : 'active'}.`,
      );
      await loadPartners(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not update the partner account.',
      );
    } finally {
      setUpdatingUser(null);
    }
  };

  const performRevokeKey = async (
    partnerId: number,
    keyId: number,
    orgName: string,
    reason: string,
  ) => {
    if (!staffSession?.token) return;
    setError(null);
    setFeedback(null);
    try {
      await revokeAdminPartnerKey(staffSession.token, partnerId, keyId, reason);
      setFeedback(`Revoked signing key #${keyId} for ${orgName}.`);
      await loadPartners(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not revoke signing key.',
      );
    }
  };

  const confirmRevokeKey = (
    partnerId: number,
    keyId: number,
    orgName: string,
  ) => {
    // The agency keeps a reason with every revoked key.
    if (Platform.OS === 'web') {
      void performRevokeKey(
        partnerId,
        keyId,
        orgName,
        'Revoked from the mobile app',
      );
      return;
    }
    Alert.alert(
      'Revoke partner signing key?',
      `Key #${keyId} for ${orgName} will stop working immediately for RFC 9421 signed submissions.`,
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Key rotated',
          onPress: () =>
            void performRevokeKey(partnerId, keyId, orgName, 'Key rotated'),
        },
        {
          text: 'Key lost or exposed',
          style: 'destructive',
          onPress: () =>
            void performRevokeKey(
              partnerId,
              keyId,
              orgName,
              'Key lost or exposed',
            ),
        },
      ],
    );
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
              onRefresh={() => void loadPartners(true)}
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
            message="Sign in with an agency administrator account on the Staff tab to manage community partners and Ed25519 signing keys."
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
                Register community partner
              </Text>
              <Text style={[styles.fieldLabel, {color: theme.colors.ink}]}>
                Organization name
              </Text>
              <TextInput
                accessibilityLabel="Organization name"
                value={partnerName}
                onChangeText={setPartnerName}
                placeholder="Organization name"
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
              <Text style={[styles.fieldLabel, {color: theme.colors.ink}]}>
                Partner type
              </Text>
              {partnerTypes.length ? (
                <FilterChips
                  options={partnerTypes.map(type => ({
                    id: type.id,
                    label: type.label,
                  }))}
                  selected={partnerType}
                  onSelect={setPartnerType}
                  accessibilityLabel="Community partner type"
                />
              ) : (
                <Text style={[styles.smallMeta, {color: theme.colors.muted}]}>
                  Partner types are not available.
                </Text>
              )}
              <Text style={[styles.fieldLabel, {color: theme.colors.ink}]}>
                Data sharing agreement
              </Text>
              <FilterChips
                options={[
                  {id: 'active', label: 'Active agreement'},
                  {id: 'inactive', label: 'No active agreement'},
                ]}
                selected={dataSharingAgreement ? 'active' : 'inactive'}
                onSelect={value => setDataSharingAgreement(value === 'active')}
                accessibilityLabel="Data sharing agreement status"
              />
              <Text style={[styles.fieldLabel, {color: theme.colors.ink}]}>
                Partner public key
              </Text>
              <TextInput
                accessibilityLabel="Partner Ed25519 public key in PEM format"
                value={publicKeyPem}
                onChangeText={setPublicKeyPem}
                placeholder="Paste the organization’s Ed25519 public key"
                placeholderTextColor={theme.colors.muted}
                autoCapitalize="none"
                autoCorrect={false}
                multiline
                style={[
                  styles.input,
                  styles.keyInput,
                  {
                    backgroundColor: theme.colors.surface,
                    borderColor: theme.colors.line,
                    borderRadius: theme.radii.input,
                    color: theme.colors.ink,
                  },
                ]}
              />
              <ActionButton
                label="Add partner organization"
                icon="plus-circle"
                loading={adding}
                onPress={() => void handleAddPartner()}
              />
            </SurfaceCard>

            {loading && partners.length === 0 ? (
              <QueueCardSkeleton count={3} />
            ) : (
              partners.map(p => {
                const activeKeys = (p.keys ?? []).filter(
                  key => key.status === 'active',
                );
                const users = partnerUsers[p.id] ?? [];
                return (
                  <SurfaceCard key={p.id}>
                    <View style={styles.rowBetween}>
                      <Text
                        style={[styles.itemTitle, {color: theme.colors.ink}]}
                      >
                        {p.name}
                      </Text>
                      <StatusTag
                        label={
                          p.dataSharingAgreement
                            ? 'Agreement active'
                            : 'Agreement needed'
                        }
                        tone={p.dataSharingAgreement ? 'good' : 'warn'}
                      />
                    </View>
                    <View style={styles.tagRow}>
                      <StatusTag
                        label={
                          p.status === 'pending'
                            ? 'Pending approval'
                            : p.status === 'approved'
                              ? 'Approved'
                              : 'Suspended'
                        }
                        tone={
                          p.status === 'approved'
                            ? 'good'
                            : p.status === 'pending'
                              ? 'warn'
                              : 'urgent'
                        }
                      />
                      {p.partnerType ? (
                        <StatusTag
                          label={p.partnerType.replace(/_/g, ' ')}
                          tone="muted"
                          showIcon={false}
                        />
                      ) : null}
                    </View>
                    <Text
                      style={[styles.smallMeta, {color: theme.colors.muted}]}
                    >
                      Partner #{p.id} · {activeKeys.length} active signing key
                      {activeKeys.length === 1 ? '' : 's'}
                    </Text>
                    {(p.keys ?? []).map(k => (
                      <View
                        key={k.id}
                        style={[
                          styles.keyRow,
                          {
                            backgroundColor: theme.colors.bg,
                            borderColor: theme.colors.line,
                            borderRadius: theme.radii.card,
                          },
                        ]}
                      >
                        <View style={{flex: 1, gap: 2}}>
                          <Text
                            style={[styles.keyTitle, {color: theme.colors.ink}]}
                          >
                            Key #{k.id} · {k.fingerprint.slice(0, 16)}…
                          </Text>
                          <StatusTag
                            label={k.status === 'active' ? 'Active' : 'Revoked'}
                            tone={k.status === 'active' ? 'good' : 'muted'}
                          />
                        </View>
                        {k.status === 'active' ? (
                          <ActionButton
                            label="Revoke"
                            variant="danger"
                            onPress={() => confirmRevokeKey(p.id, k.id, p.name)}
                          />
                        ) : null}
                      </View>
                    ))}

                    <Text
                      style={[
                        styles.sectionTitle,
                        {color: theme.colors.ink, fontFamily: headingFont},
                      ]}
                    >
                      Partner accounts
                    </Text>
                    {users.map(user => (
                      <View
                        key={user.username}
                        style={[
                          styles.userRow,
                          {
                            backgroundColor: theme.colors.bg,
                            borderColor: theme.colors.line,
                            borderRadius: theme.radii.card,
                          },
                        ]}
                      >
                        <View style={{flex: 1, gap: 5}}>
                          <Text
                            style={[styles.keyTitle, {color: theme.colors.ink}]}
                          >
                            {user.displayName} · {user.username}
                          </Text>
                          <StatusTag
                            label={user.status}
                            tone={
                              user.status === 'active'
                                ? 'good'
                                : user.status === 'locked'
                                  ? 'urgent'
                                  : 'muted'
                            }
                          />
                        </View>
                        <ActionButton
                          label={
                            user.status === 'active' ? 'Turn off' : 'Turn on'
                          }
                          variant={
                            user.status === 'active' ? 'danger' : 'secondary'
                          }
                          loading={updatingUser === `${p.id}:${user.username}`}
                          onPress={() => void togglePartnerUser(p, user)}
                        />
                      </View>
                    ))}
                    <Text
                      style={[styles.fieldLabel, {color: theme.colors.ink}]}
                    >
                      Invite a partner user
                    </Text>
                    <TextInput
                      accessibilityLabel={`New username for ${p.name}`}
                      value={newUsernames[p.id] ?? ''}
                      onChangeText={value =>
                        setNewUsernames(old => ({...old, [p.id]: value}))
                      }
                      placeholder="Username"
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
                      accessibilityLabel={`Display name for ${p.name} partner account`}
                      value={newDisplayNames[p.id] ?? ''}
                      onChangeText={value =>
                        setNewDisplayNames(old => ({...old, [p.id]: value}))
                      }
                      placeholder="Display name"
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
                      accessibilityLabel={`Email address for ${p.name} partner account`}
                      value={newEmails[p.id] ?? ''}
                      onChangeText={value =>
                        setNewEmails(old => ({...old, [p.id]: value}))
                      }
                      placeholder="Email address"
                      placeholderTextColor={theme.colors.muted}
                      autoCapitalize="none"
                      autoCorrect={false}
                      keyboardType="email-address"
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
                      label={`Invite user for ${p.name}`}
                      icon="user-plus"
                      loading={creatingUserFor === p.id}
                      onPress={() => void handleAddUser(p)}
                    />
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
  fieldLabel: {fontSize: 13, fontFamily: 'Inter_600SemiBold'},
  input: {
    minHeight: 46,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 15,
    fontFamily: 'Inter_500Medium',
  },
  keyInput: {
    minHeight: 104,
    textAlignVertical: 'top',
    paddingTop: 12,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  tagRow: {flexDirection: 'row', flexWrap: 'wrap', gap: 6},
  itemTitle: {fontSize: 15, fontFamily: 'Inter_700Bold', flex: 1},
  smallMeta: {fontSize: 13, lineHeight: 18, fontFamily: 'Inter_400Regular'},
  keyRow: {
    borderWidth: 1,
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  userRow: {
    borderWidth: 1,
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  keyTitle: {fontSize: 12, fontFamily: 'Inter_600SemiBold'},
});
