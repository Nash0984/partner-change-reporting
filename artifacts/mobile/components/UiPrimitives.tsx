import React from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {Feather} from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import type {NoActionConfirmation} from '@workspace/design-tokens';
import {useTheme} from '@/contexts/ThemeContext';

export function useHeadingFont(): string {
  const {theme} = useTheme();
  if (theme.typography.headingStyle === 'serif') {
    return (
      Platform.select({ios: 'Georgia', android: 'serif', default: 'Georgia'}) ??
      'Georgia'
    );
  }
  return 'Inter_700Bold';
}

function ProductWordmark({productName}: {productName: string}) {
  const {theme, jawnWordmarkEnabled} = useTheme();
  const [expanded, setExpanded] = React.useState(false);
  const activatedByPress = React.useRef(false);
  // The switch hides only the JAWN suffix and its note. The product name always shows.
  if (jawnWordmarkEnabled !== true)
    return (
      <View style={styles.productWordmark}>
        <Text
          style={[styles.productWordmarkName, {color: theme.colors.chromeText}]}
        >
          {productName.toUpperCase()}
        </Text>
      </View>
    );

  const showNote = () => {
    activatedByPress.current = false;
    setExpanded(true);
  };
  const hideNote = () => {
    activatedByPress.current = false;
    setExpanded(false);
  };
  const handlePress = () => {
    if (expanded && activatedByPress.current) {
      hideNote();
      return;
    }
    activatedByPress.current = true;
    setExpanded(true);
  };

  return (
    <View style={styles.productWordmark}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${productName} JAWN product mark`}
        accessibilityHint="Shows what JAWN means."
        accessibilityState={{expanded}}
        onPress={handlePress}
        onHoverIn={showNote}
        onHoverOut={hideNote}
        onFocus={showNote}
        onBlur={hideNote}
        style={[
          styles.productWordmarkButton,
          {borderBottomColor: theme.colors.chromeSubtle},
        ]}
      >
        <Text
          style={[styles.productWordmarkName, {color: theme.colors.chromeText}]}
        >
          {productName.toUpperCase()}{' '}
          <Text
            style={[styles.productWordmarkJawn, {color: theme.colors.warm}]}
          >
            JAWN
          </Text>
        </Text>
      </Pressable>
      {expanded ? (
        <Text
          accessibilityRole="text"
          style={[
            styles.productWordmarkNote,
            {color: theme.colors.chromeSubtle},
          ]}
        >
          Jawn is Philadelphia slang for “thing.” {productName} Jawn is one of
          the JAWN (Joint Access Welfare Network) family of benefit and tax
          products.
        </Text>
      ) : null}
    </View>
  );
}

export function ScreenHeader({
  kicker,
  title,
  subtitle,
  rightSlot,
}: {
  kicker?: string;
  title: string;
  subtitle?: string;
  rightSlot?: React.ReactNode;
}) {
  const {theme} = useTheme();
  const insets = useSafeAreaInsets();
  const headingFont = useHeadingFont();
  const topInset =
    Platform.OS === 'web' ? Math.max(insets.top, 67) : insets.top;

  return (
    <View
      style={[
        styles.header,
        {
          backgroundColor: theme.colors.chrome,
          paddingTop: topInset + 14,
          borderBottomWidth: theme.typography.bannerBorderWidth,
          borderBottomColor: theme.colors.accent,
        },
      ]}
    >
      <View style={styles.headerRow}>
        <View style={styles.headerTextCol}>
          <ProductWordmark productName="Benefits" />
          {kicker ? (
            <Text style={[styles.kicker, {color: theme.colors.chromeSubtle}]}>
              {kicker.toUpperCase()}
            </Text>
          ) : null}
          <Text
            accessibilityRole="header"
            style={[
              styles.headerTitle,
              {color: theme.colors.chromeText, fontFamily: headingFont},
            ]}
          >
            {title}
          </Text>
          {subtitle ? (
            <Text
              style={[styles.headerSub, {color: theme.colors.chromeSubtle}]}
            >
              {subtitle}
            </Text>
          ) : null}
        </View>
        {rightSlot ? <View style={styles.headerRight}>{rightSlot}</View> : null}
      </View>
    </View>
  );
}

export function SurfaceCard({
  children,
  style,
  accentTop,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  accentTop?: string;
}) {
  const {theme} = useTheme();
  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: theme.colors.surface,
          borderColor: theme.colors.line,
          borderRadius: theme.radii.card,
          borderTopWidth: accentTop ? 4 : theme.typography.cardBorderTopWidth,
          borderTopColor:
            accentTop ??
            (theme.id === 'govuk' ? theme.colors.ink : theme.colors.line),
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export type TagTone = 'good' | 'warn' | 'urgent' | 'info' | 'muted';

const TONE_ICONS: Record<TagTone, keyof typeof Feather.glyphMap> = {
  good: 'check-circle',
  warn: 'clock',
  urgent: 'alert-triangle',
  info: 'info',
  muted: 'minus-circle',
};

/**
 * Status badge pairing a semantic icon and label so status never relies on
 * color alone (WCAG 2.2 1.4.1).
 */
export function StatusTag({
  label,
  tone,
  showIcon = true,
}: {
  label: string;
  tone: TagTone;
  showIcon?: boolean;
}) {
  const {theme} = useTheme();
  const palette: Record<TagTone, {bg: string; fg: string}> = {
    good: {bg: theme.colors.goodBg, fg: theme.colors.good},
    warn: {bg: theme.colors.warmBg, fg: theme.colors.warmInk},
    urgent: {bg: theme.colors.urgentBg, fg: theme.colors.urgent},
    info: {bg: theme.colors.accentSoft, fg: theme.colors.accent},
    muted: {bg: theme.colors.bg, fg: theme.colors.muted},
  };
  const colors = palette[tone];

  return (
    <View
      accessibilityRole="text"
      accessibilityLabel={label}
      style={[
        styles.tag,
        {backgroundColor: colors.bg, borderRadius: theme.radii.tag},
      ]}
    >
      {showIcon ? (
        <Feather name={TONE_ICONS[tone]} size={12} color={colors.fg} />
      ) : null}
      <Text style={[styles.tagText, {color: colors.fg}]}>{label}</Text>
    </View>
  );
}

/**
 * Left-accented alert banner modeled on USWDS / JAWN Field Mobile alert rules
 * with semantic icon, title/message hierarchy, and polite live-region updates.
 */
export function AlertBanner({
  tone,
  title,
  message,
  testID,
}: {
  tone: Exclude<TagTone, 'muted'>;
  title?: string;
  message: string;
  testID?: string;
}) {
  const {theme} = useTheme();
  const palette: Record<
    Exclude<TagTone, 'muted'>,
    {bg: string; border: string; fg: string}
  > = {
    good: {
      bg: theme.colors.goodBg,
      border: theme.colors.good,
      fg: theme.colors.good,
    },
    warn: {
      bg: theme.colors.warmBg,
      border: theme.colors.warm,
      fg: theme.colors.warmInk,
    },
    urgent: {
      bg: theme.colors.urgentBg,
      border: theme.colors.urgent,
      fg: theme.colors.urgent,
    },
    info: {
      bg: theme.colors.accentSoft,
      border: theme.colors.accent,
      fg: theme.colors.accent,
    },
  };
  const colors = palette[tone];

  return (
    <View
      testID={testID}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={[
        styles.alertBanner,
        {
          backgroundColor: colors.bg,
          borderColor: colors.border,
          borderLeftColor: colors.border,
          borderRadius: theme.radii.card,
        },
      ]}
    >
      <Feather
        name={TONE_ICONS[tone]}
        size={18}
        color={colors.fg}
        style={styles.alertIcon}
      />
      <View style={styles.alertBody}>
        {title ? (
          <Text style={[styles.alertTitle, {color: colors.fg}]}>{title}</Text>
        ) : null}
        <Text
          style={[
            styles.alertMessage,
            {color: title ? theme.colors.ink : colors.fg},
          ]}
        >
          {message}
        </Text>
      </View>
    </View>
  );
}

/**
 * Accessible progress bar with tone and explicit numeric text label (inspired
 * by the JAWN Design System progress bar component).
 */
export function ProgressBar({
  label,
  value,
  max,
  tone = 'info',
  detail,
}: {
  label: string;
  value: number;
  max: number;
  tone?: Exclude<TagTone, 'muted'>;
  detail?: string;
}) {
  const {theme} = useTheme();
  const safeMax = max > 0 ? max : 1;
  const pct = Math.max(0, Math.min(100, Math.round((value / safeMax) * 100)));
  const fillColors: Record<Exclude<TagTone, 'muted'>, string> = {
    good: theme.colors.good,
    warn: theme.colors.warm,
    urgent: theme.colors.urgent,
    info: theme.colors.accent,
  };

  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{min: 0, max: safeMax, now: Math.min(value, safeMax)}}
      style={styles.progressWrap}
    >
      <View style={styles.progressHead}>
        <Text style={[styles.progressLabel, {color: theme.colors.ink}]}>
          {label}
        </Text>
        <Text style={[styles.progressPct, {color: fillColors[tone]}]}>
          {pct}%
        </Text>
      </View>
      <View
        style={[
          styles.progressTrack,
          {backgroundColor: theme.colors.line, borderRadius: theme.radii.tag},
        ]}
      >
        <View
          style={[
            styles.progressFill,
            {
              width: `${pct}%`,
              backgroundColor: fillColors[tone],
              borderRadius: theme.radii.tag,
            },
          ]}
        />
      </View>
      {detail ? (
        <Text style={[styles.progressDetail, {color: theme.colors.muted}]}>
          {detail}
        </Text>
      ) : null}
    </View>
  );
}

export interface VerificationStepItem {
  label: string;
  status: 'done' | 'current' | 'pending';
  note?: string;
}

/**
 * Compact step checklist reinforcing consent-first, agency-records-first review
 * order on mobile staff triage cards.
 */
export function VerificationSteps({steps}: {steps: VerificationStepItem[]}) {
  const {theme} = useTheme();
  return (
    <View
      style={[
        styles.stepsBox,
        {
          backgroundColor: theme.colors.bg,
          borderColor: theme.colors.line,
          borderRadius: theme.radii.card,
        },
      ]}
    >
      <Text style={[styles.stepsTitle, {color: theme.colors.ink}]}>
        Review order
      </Text>
      {steps.map((step, idx) => {
        const icon: keyof typeof Feather.glyphMap =
          step.status === 'done'
            ? 'check-circle'
            : step.status === 'current'
              ? 'arrow-right-circle'
              : 'circle';
        const tint =
          step.status === 'done'
            ? theme.colors.good
            : step.status === 'current'
              ? theme.colors.accent
              : theme.colors.muted;
        return (
          <View key={step.label} style={styles.stepRow}>
            <Feather
              name={icon}
              size={15}
              color={tint}
              style={styles.stepIcon}
            />
            <View style={{flex: 1}}>
              <Text style={[styles.stepLabel, {color: theme.colors.ink}]}>
                {idx + 1}. {step.label}
              </Text>
              {step.note ? (
                <Text style={[styles.stepNote, {color: theme.colors.muted}]}>
                  {step.note}
                </Text>
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

export function ActionButton({
  label,
  onPress,
  variant = 'primary',
  disabled = false,
  loading = false,
  icon,
  testID,
  accessibilityHint,
  style,
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger';
  disabled?: boolean;
  loading?: boolean;
  icon?: keyof typeof Feather.glyphMap;
  testID?: string;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const {theme} = useTheme();

  const bg = variant === 'primary' ? theme.colors.accent : theme.colors.surface;
  const fg =
    variant === 'primary'
      ? theme.colors.accentInk
      : variant === 'danger'
        ? theme.colors.urgent
        : theme.colors.ink;
  const border =
    variant === 'primary'
      ? theme.colors.accent
      : variant === 'danger'
        ? theme.colors.urgent
        : theme.colors.line;

  const handlePress = () => {
    if (disabled || loading) return;
    if (Platform.OS !== 'web') {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }
    onPress();
  };

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{disabled: disabled || loading, busy: loading}}
      onPress={handlePress}
      disabled={disabled || loading}
      style={({pressed}) => [
        styles.button,
        {
          backgroundColor: bg,
          borderColor: border,
          borderRadius: theme.radii.button,
          opacity: disabled ? 0.5 : pressed ? 0.82 : 1,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={fg} />
      ) : (
        <View style={styles.buttonInner}>
          {icon ? <Feather name={icon} size={17} color={fg} /> : null}
          <Text style={[styles.buttonText, {color: fg}]}>{label}</Text>
        </View>
      )}
    </Pressable>
  );
}

export function NoActionNoticeCard({notice}: {notice: NoActionConfirmation}) {
  const {theme} = useTheme();
  const headingFont = useHeadingFont();

  return (
    <View
      accessibilityRole="summary"
      style={[
        styles.noticeCard,
        {
          backgroundColor: theme.colors.goodBg,
          borderColor: theme.colors.good,
          borderRadius: theme.radii.card,
        },
      ]}
    >
      <View style={styles.noticeHeader}>
        <Feather name="check-circle" size={20} color={theme.colors.good} />
        <Text
          style={[
            styles.noticeTitle,
            {color: theme.colors.good, fontFamily: headingFont},
          ]}
        >
          {notice.title}
        </Text>
      </View>
      <Text style={[styles.noticeBodyStrong, {color: theme.colors.ink}]}>
        {notice.coverageStatus}
      </Text>
      <View style={styles.noticeList}>
        {[
          notice.noAction,
          notice.coveragePeriod,
          notice.contactIfWrong,
          notice.contactAndAccess,
        ].map(line => (
          <View key={line} style={styles.noticeBulletRow}>
            <Text style={[styles.noticeDot, {color: theme.colors.good}]}>
              •
            </Text>
            <Text style={[styles.noticeBulletText, {color: theme.colors.ink}]}>
              {line}
            </Text>
          </View>
        ))}
      </View>
      <View
        style={[styles.noticeScopeBox, {borderTopColor: theme.colors.line}]}
      >
        <Text style={[styles.noticeScopeText, {color: theme.colors.muted}]}>
          {notice.scopeNote}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: 18,
    paddingBottom: 16,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 12,
  },
  headerTextCol: {
    flex: 1,
    gap: 3,
  },
  headerRight: {
    flexShrink: 0,
  },
  kicker: {
    fontSize: 11,
    fontFamily: 'Inter_700Bold',
    letterSpacing: 0.9,
  },
  headerTitle: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '700',
  },
  headerSub: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: 'Inter_400Regular',
    marginTop: 2,
  },
  productWordmark: {
    alignSelf: 'flex-start',
    marginBottom: 3,
  },
  productWordmarkButton: {
    alignSelf: 'flex-start',
    borderBottomWidth: 1,
    borderStyle: 'dotted',
    paddingBottom: 2,
  },
  productWordmarkName: {
    fontSize: 10,
    fontFamily: 'Inter_700Bold',
    letterSpacing: 0.8,
  },
  productWordmarkJawn: {
    fontSize: 8,
    letterSpacing: 1.2,
  },
  productWordmarkNote: {
    maxWidth: 280,
    fontSize: 10,
    lineHeight: 14,
    marginTop: 4,
  },
  card: {
    borderWidth: 1,
    padding: 16,
    gap: 10,
  },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    alignSelf: 'flex-start',
  },
  tagText: {
    fontSize: 11,
    fontFamily: 'Inter_700Bold',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  alertBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    borderWidth: 1,
    borderLeftWidth: 5,
    padding: 12,
  },
  alertIcon: {
    marginTop: 1,
  },
  alertBody: {
    flex: 1,
    gap: 2,
  },
  alertTitle: {
    fontSize: 14,
    fontFamily: 'Inter_700Bold',
  },
  alertMessage: {
    fontSize: 13,
    lineHeight: 19,
    fontFamily: 'Inter_500Medium',
  },
  progressWrap: {
    gap: 5,
    marginTop: 2,
  },
  progressHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  progressLabel: {
    fontSize: 13,
    fontFamily: 'Inter_600SemiBold',
    flex: 1,
  },
  progressPct: {
    fontSize: 12,
    fontFamily: 'Inter_700Bold',
  },
  progressTrack: {
    height: 8,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
  },
  progressDetail: {
    fontSize: 12,
    lineHeight: 17,
    fontFamily: 'Inter_400Regular',
  },
  stepsBox: {
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  stepsTitle: {
    fontSize: 12,
    fontFamily: 'Inter_700Bold',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  stepIcon: {
    marginTop: 2,
  },
  stepLabel: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: 'Inter_600SemiBold',
  },
  stepNote: {
    fontSize: 12,
    lineHeight: 17,
    fontFamily: 'Inter_400Regular',
  },
  button: {
    minHeight: 46,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  buttonText: {
    fontSize: 15,
    fontFamily: 'Inter_600SemiBold',
  },
  noticeCard: {
    borderWidth: 1,
    borderLeftWidth: 6,
    padding: 16,
    gap: 8,
  },
  noticeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  noticeTitle: {
    fontSize: 17,
    fontWeight: '700',
    flex: 1,
  },
  noticeBodyStrong: {
    fontSize: 15,
    lineHeight: 21,
    fontFamily: 'Inter_600SemiBold',
  },
  noticeList: {
    gap: 6,
    marginTop: 2,
  },
  noticeBulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  noticeDot: {
    fontSize: 16,
    lineHeight: 20,
    fontFamily: 'Inter_700Bold',
  },
  noticeBulletText: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Inter_400Regular',
  },
  noticeScopeBox: {
    borderTopWidth: 1,
    paddingTop: 8,
    marginTop: 4,
  },
  noticeScopeText: {
    fontSize: 12,
    lineHeight: 17,
    fontFamily: 'Inter_500Medium',
  },
});
