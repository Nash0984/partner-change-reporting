import {useCallback, useEffect, useMemo, useState} from 'react';
import {RefreshControl, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useTheme} from '@/contexts/ThemeContext';
import {
  fetchReferenceData,
  type ExemptionBasisRef,
  type ReferenceDataResponse,
} from '@/lib/api';
import {FilterChips, type FilterChipOption} from '@/components/FilterChips';
import {OfflineBanner} from '@/components/OfflineBanner';
import {QueueCardSkeleton} from '@/components/SkeletonLoader';
import {
  ActionButton,
  AlertBanner,
  StatusTag,
  SurfaceCard,
  useHeadingFont,
} from '@/components/UiPrimitives';

type ProgramTab = 'snap' | 'medicaid';

export default function ProgramReferenceScreen() {
  const {theme} = useTheme();
  const insets = useSafeAreaInsets();
  const headingFont = useHeadingFont();

  const [program, setProgram] = useState<ProgramTab>('snap');
  const [data, setData] = useState<ReferenceDataResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadReference = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const res = await fetchReferenceData();
      setData(res);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load program rules reference.',
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadReference(false);
  }, [loadReference]);

  const filterOptions = useMemo<FilterChipOption<ProgramTab>[]>(
    () => [
      {
        id: 'snap',
        label: 'SNAP (7 CFR 273.24)',
        count: data?.exemptionBases?.length,
      },
      {
        id: 'medicaid',
        label: 'Medicaid (42 CFR 435)',
        count: data?.medicaidExemptionBases?.length,
      },
    ],
    [data],
  );

  const items: ExemptionBasisRef[] =
    program === 'snap'
      ? (data?.exemptionBases ?? [])
      : (data?.medicaidExemptionBases ?? []);

  return (
    <View style={[styles.screen, {backgroundColor: theme.colors.bg}]}>
      <OfflineBanner onRetry={() => void loadReference(true)} />

      <ScrollView
        contentContainerStyle={[
          styles.content,
          {paddingBottom: insets.bottom + 36},
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void loadReference(true)}
            tintColor={theme.colors.accent}
          />
        }
      >
        <SurfaceCard accentTop={theme.colors.accent}>
          <Text
            style={[
              styles.sectionTitle,
              {color: theme.colors.ink, fontFamily: headingFont},
            ]}
          >
            Official exemption & exclusion bases
          </Text>
          <Text style={[styles.bodyText, {color: theme.colors.muted}]}>
            Loaded live from the agency API. The agency checks its own records
            first before using any community organization report, and a
            caseworker reviews every partner submission.
          </Text>
        </SurfaceCard>

        <FilterChips
          options={filterOptions}
          selected={program}
          onSelect={setProgram}
          accessibilityLabel="Select benefit program rules"
        />

        {loading && !data ? (
          <QueueCardSkeleton count={4} />
        ) : error ? (
          <SurfaceCard accentTop={theme.colors.urgent}>
            <AlertBanner
              tone="urgent"
              title="Could not load reference data"
              message={error}
            />
            <ActionButton
              label="Try again"
              icon="refresh-cw"
              onPress={() => void loadReference(false)}
            />
          </SurfaceCard>
        ) : (
          items.map(basis => (
            <SurfaceCard key={`${program}-${basis.id}`}>
              <View style={styles.tagRow}>
                <StatusTag label={basis.id} tone="info" showIcon={false} />
                <StatusTag
                  label={basis.claimable ? 'Partner claimable' : 'Agency only'}
                  tone={basis.claimable ? 'good' : 'muted'}
                />
                {basis.needsStatement ? (
                  <StatusTag label="Statement required" tone="warn" />
                ) : null}
              </View>
              <Text style={[styles.basisLabel, {color: theme.colors.ink}]}>
                {basis.label}
              </Text>
              <Text style={[styles.citation, {color: theme.colors.muted}]}>
                Citation: {basis.citation}
              </Text>
            </SurfaceCard>
          ))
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
  tagRow: {flexDirection: 'row', flexWrap: 'wrap', gap: 6},
  basisLabel: {fontSize: 15, lineHeight: 21, fontFamily: 'Inter_600SemiBold'},
  citation: {fontSize: 12, lineHeight: 17, fontFamily: 'Inter_500Medium'},
});
