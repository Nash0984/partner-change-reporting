import { useTheme } from '@/contexts/ThemeContext';

/**
 * Returns semantic color and radius tokens for the currently active shared
 * design theme from @workspace/design-tokens.
 */
export function useColors() {
  const { theme } = useTheme();
  return {
    text: theme.colors.ink,
    tint: theme.colors.accent,
    background: theme.colors.bg,
    foreground: theme.colors.ink,
    card: theme.colors.surface,
    cardForeground: theme.colors.ink,
    primary: theme.colors.accent,
    primaryForeground: theme.colors.accentInk,
    secondary: theme.colors.accentSoft,
    secondaryForeground: theme.colors.ink,
    muted: theme.colors.bg,
    mutedForeground: theme.colors.muted,
    accent: theme.colors.accentSoft,
    accentForeground: theme.colors.accent,
    destructive: theme.colors.urgent,
    destructiveForeground: theme.colors.accentInk,
    border: theme.colors.line,
    input: theme.colors.line,
    radius: theme.radii.card,
  };
}
