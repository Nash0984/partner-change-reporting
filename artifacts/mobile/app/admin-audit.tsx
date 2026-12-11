import {useCallback, useEffect, useState} from 'react';
import {RefreshControl, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useTheme} from '@/contexts/ThemeContext';
import {useAuth} from '@/contexts/AuthContext';
import {
  fetchAdminAudit,
  fetchPublicAuditCheckpoint,
  type AdminAuditResponse,
} from '@/lib/api';
import {QueueCardSkeleton} from '@/components/SkeletonLoader';
import {
  AlertBanner,
  StatusTag,
  SurfaceCard,
  useHeadingFont,
} from '@/components/UiPrimitives';

export default function AdminAuditScreen() {
  const {theme} = useTheme();
  const {staffSession} = useAuth();
  const insets = useSafeAreaInsets();
  const headingFont = useHeadingFont();

  const [auditData, setAuditData] = useState<AdminAuditResponse | null>(null);
  const [checkpointStatus, setCheckpointStatus] = useState<string | null>(null);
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
        const [auditRes, cpRes] = await Promise.all([
          fetchAdminAudit(staffSession.token),
          fetchPublicAuditCheckpoint().catch(() => null),
        ]);
        setAuditData(auditRes);
        setCheckpointStatus(
          cpRes
            ? 'Signed RFC 9162 checkpoint available'
            : 'No signed checkpoint published yet',
        );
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
        {!isAdmin ? (
          <AlertBanner
            tone="warn"
            title="Administrator access required"
            message="Sign in with an agency administrator account on the Staff tab to inspect the tamper-evident audit log and signed checkpoints."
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
                auditData?.verified === false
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
                  Audit chain integrity
                </Text>
                <StatusTag
                  label={
                    auditData?.verified === false ? 'Mismatch' : 'Verified'
                  }
                  tone={auditData?.verified === false ? 'urgent' : 'good'}
                />
              </View>
              <Text style={[styles.smallMeta, {color: theme.colors.muted}]}>
                {checkpointStatus ?? 'Checking checkpoint status...'}
              </Text>
            </SurfaceCard>

            {entries.length === 0 ? (
              <SurfaceCard>
                <Text style={[styles.bodyText, {color: theme.colors.muted}]}>
                  No audit entries recorded yet.
                </Text>
              </SurfaceCard>
            ) : (
              entries.slice(0, 50).map((entry, idx) => (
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
                    {entry.createdAt || entry.created_at
                      ? new Date(
                          String(entry.createdAt || entry.created_at),
                        ).toLocaleString()
                      : 'Recorded'}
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
