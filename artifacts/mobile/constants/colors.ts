import { DEFAULT_THEME_ID, getDesignTheme } from '@workspace/design-tokens';

const defaultTheme = getDesignTheme(DEFAULT_THEME_ID);

const colors = {
  light: {
    text: defaultTheme.colors.ink,
    tint: defaultTheme.colors.accent,
    background: defaultTheme.colors.bg,
    foreground: defaultTheme.colors.ink,
    card: defaultTheme.colors.surface,
    cardForeground: defaultTheme.colors.ink,
    primary: defaultTheme.colors.accent,
    primaryForeground: defaultTheme.colors.accentInk,
    secondary: defaultTheme.colors.accentSoft,
    secondaryForeground: defaultTheme.colors.ink,
    muted: defaultTheme.colors.bg,
    mutedForeground: defaultTheme.colors.muted,
    accent: defaultTheme.colors.accentSoft,
    accentForeground: defaultTheme.colors.accent,
    destructive: defaultTheme.colors.urgent,
    destructiveForeground: defaultTheme.colors.accentInk,
    border: defaultTheme.colors.line,
    input: defaultTheme.colors.line,
  },
  radius: defaultTheme.radii.card,
};

export default colors;
