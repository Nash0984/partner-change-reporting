import {useCallback, useEffect, useState} from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useTheme} from '@/contexts/ThemeContext';
import {useAuth} from '@/contexts/AuthContext';
import {fetchAdminAudit, type AdminAuditResponse} from '@/lib/api';
import {QueueCardSkeleton} from '@/components/SkeletonLoader';
import {
  AlertBanner,
  StatusTag,
  SurfaceCard,
  useHeadingFont,
} from '@/components/UiPrimitives';

function formatTimestamp(value: string | null | undefined): string {
  if (!value) return 'Recorded';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? 'Date unavailable'
    : parsed.toLocaleString();
}

export default function AdminAuditScreen() {
  const {theme} = useTheme();
  const {hydrated, staffSession} = useAuth();
  const insets = useSafeAreaInsets();
  const headingFont = useHeadingFont();

  const [auditData, setAuditData] = useState<AdminAuditResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isAdmin = staffSession?.user.role === 'admin';

  const loadAudit = useCallback(
    async (isRefresh = false) => {
      if (!staffSession?.token || !isAdmin) return;
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        setAuditData(await fetchAdminAudit(staffSession.token));
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Could not load audit log.',
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [staffSession?.token, isAdmin],
  );

  useEffect(() => {
    if (isAdmin) void loadAudit(false);
  }, [isAdmin, loadAudit]);

  const entries = auditData?.entries ?? [];
  const check = auditData?.check;
  const changedIds = check?.changedEntryIds ?? [];
  const checkpoint = check?.checkpoint ?? null;
  const entryHashesVerified = Boolean(check) && changedIds.length === 0;
  const checkpointLabel = !checkpoint
    ? 'Not available'
    : check?.checkpointMatches === true
      ? 'Verified'
      : check?.checkpointMatches === false
        ? 'Mismatch found'
        : 'Not verified';
  const checkpointTone =
    checkpointLabel === 'Verified'
      ? 'good'
      : checkpointLabel === 'Mismatch found'
        ? 'urgent'
        : 'muted';

  return (
    <View style={[styles.screen, {backgroundColor: theme.colors.bg}]}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          {paddingBottom: insets.bottom + 36},
        ]}
        refreshControl={
          isAdmin ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void loadAudit(true)}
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
            message="Sign in with an agency administrator account on the Staff tab to inspect the audit log and signed checkpoints."
          />
        ) : loading && !auditData ? (
          <QueueCardSkeleton count={4} />
        ) : error ? (
          <AlertBanner
            tone="urgent"
            title="Could not load audit log"
            message={error}
          />
        ) : (
          <>
            <SurfaceCard
              accentTop={
                check && changedIds.length > 0
                  ? theme.colors.urgent
                  : theme.colors.good
              }
            >
              <View style={styles.rowBetween}>
                <Text
                  style={[
                    styles.sectionTitle,
                    {color: theme.colors.ink, fontFamily: headingFont},
                  ]}
                >
                  Audit entry hashes
                </Text>
                <StatusTag
                  label={
                    !check
                      ? 'Not checked'
                      : entryHashesVerified
                        ? 'Verified'
                        : 'Mismatch found'
                  }
                  tone={
                    !check ? 'muted' : entryHashesVerified ? 'good' : 'urgent'
                  }
                />
              </View>
              <Text style={[styles.smallMeta, {color: theme.colors.muted}]}>
                {!check
                  ? 'The service did not return an integrity check.'
                  : changedIds.length === 0
                    ? `${check.entriesChecked} entries match their recorded hashes.`
                    : `${changedIds.length} entries do not match their recorded hashes.`}
              </Text>
              <View style={styles.rowBetween}>
                <Text
                  style={[
                    styles.sectionTitle,
                    {color: theme.colors.ink, fontFamily: headingFont},
                  ]}
                >
                  Signed checkpoint
                </Text>
                <StatusTag label={checkpointLabel} tone={checkpointTone} />
              </View>
              <Text style={[styles.smallMeta, {color: theme.colors.muted}]}>
                {!checkpoint
                  ? 'No signed checkpoint has been returned.'
                  : check?.checkpointMatches === true
                    ? `The signed checkpoint matches ${checkpoint.treeSize ?? 'an unknown number of'} entries.`
                    : check?.checkpointMatches === false
                      ? 'The signed checkpoint does not match the audit log.'
                      : 'The service returned a checkpoint but could not verify it.'}
              </Text>
            </SurfaceCard>

            {entries.length === 0 ? (
              <SurfaceCard>
                <Text style={[styles.bodyText, {color: theme.colors.muted}]}>
                  No audit entries recorded yet.
                </Text>
              </SurfaceCard>
            ) : (
              entries.map((entry, idx) => (
                <SurfaceCard key={entry.seq ?? entry.id ?? idx}>
                  <View style={styles.rowBetween}>
                    <StatusTag
                      label={`#${entry.seq ?? entry.id ?? idx + 1}`}
                      tone="info"
                      showIcon={false}
                    />
                    <StatusTag
                      label={entry.action}
                      tone="muted"
                      showIcon={false}
                    />
                  </View>
                  <Text style={[styles.itemTitle, {color: theme.colors.ink}]}>
                    {entry.actor}
                  </Text>
                  <Text style={[styles.smallMeta, {color: theme.colors.muted}]}>
                    {formatTimestamp(
                      entry.at ?? entry.createdAt ?? entry.created_at,
                    )}
                  </Text>
                </SurfaceCard>
              ))
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {flex: 1},
  content: {padding: 16, gap: 12},
  centerBox: {paddingVertical: 40, alignItems: 'center'},
  sectionTitle: {fontSize: 17, fontWeight: '700'},
  bodyText: {fontSize: 14, lineHeight: 20, fontFamily: 'Inter_400Regular'},
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  itemTitle: {fontSize: 14, fontFamily: 'Inter_700Bold'},
  smallMeta: {fontSize: 12, lineHeight: 17, fontFamily: 'Inter_400Regular'},
});
