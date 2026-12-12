import {useCallback, useEffect, useState} from 'react';
import {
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
  fetchAdminPartners,
  revokeAdminPartnerKey,
  type PartnerOrgItem,
} from '@/lib/api';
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
  const {staffSession} = useAuth();
  const insets = useSafeAreaInsets();
  const headingFont = useHeadingFont();

  const [partners, setPartners] = useState<PartnerOrgItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [partnerName, setPartnerName] = useState('');
  const [adding, setAdding] = useState(false);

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
    if (!partnerName.trim()) {
      setError('Enter the community organization name.');
      return;
    }
    setAdding(true);
    setError(null);
    setFeedback(null);
    try {
      await createAdminPartner(staffSession.token, partnerName.trim(), true);
      setFeedback(`Registered partner organization: ${partnerName.trim()}.`);
      setPartnerName('');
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
        {!isAdmin ? (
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
                const activeKeys = (p.keys ?? []).filter(k => k.active);
                return (
                  <SurfaceCard key={p.id}>
                    <View style={styles.rowBetween}>
                      <Text
                        style={[styles.itemTitle, {color: theme.colors.ink}]}
                      >
                        {p.name}
                      </Text>
                      <StatusTag
                        label={p.dsaActive ? 'DSA active' : 'DSA inactive'}
                        tone={p.dsaActive ? 'good' : 'warn'}
                      />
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
                            label={k.active ? 'Active' : 'Revoked'}
                            tone={k.active ? 'good' : 'muted'}
                          />
                        </View>
                        {k.active ? (
                          <ActionButton
                            label="Revoke"
                            variant="danger"
                            onPress={() => confirmRevokeKey(p.id, k.id, p.name)}
                          />
                        ) : null}
                      </View>
                    ))}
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
  smallMeta: {fontSize: 13, lineHeight: 18, fontFamily: 'Inter_400Regular'},
  keyRow: {
    borderWidth: 1,
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  keyTitle: {fontSize: 12, fontFamily: 'Inter_600SemiBold'},
});
