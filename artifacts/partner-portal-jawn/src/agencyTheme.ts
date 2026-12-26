import {useEffect} from 'react';
import {getDesignTheme} from '@workspace/design-tokens';
import type {InstanceScope} from './api';

/** Paints the page in the agency's own colors while it is open. */
export function useAgencyTheme(themeId: InstanceScope['themeId'] | undefined) {
  useEffect(() => {
    const root = document.documentElement;
    if (!themeId) {
      delete root.dataset.agencyTheme;
      return;
    }
    const theme = getDesignTheme(themeId);
    const values: Record<string, string> = {
      '--ink': theme.colors.ink,
      '--muted': theme.colors.muted,
      '--line': theme.colors.line,
      '--paper': theme.colors.surface,
      '--wash': theme.colors.bg,
      '--navy': theme.colors.chrome,
      '--chrome-text': theme.colors.chromeText,
      '--chrome-subtle': theme.colors.chromeSubtle,
      '--teal': theme.colors.accent,
      '--teal-dark': theme.colors.accent,
      '--accent-soft': theme.colors.accentSoft,
      '--accent-ink': theme.colors.accentInk,
      '--gold': theme.colors.warm,
      '--warm-bg': theme.colors.warmBg,
      '--warm-ink': theme.colors.warmInk,
      '--error': theme.colors.urgent,
      '--urgent-bg': theme.colors.urgentBg,
      '--success': theme.colors.good,
      '--good-bg': theme.colors.goodBg,
      '--focus': theme.colors.focus,
      '--focus-halo': `${theme.colors.focus}55`,
      '--card-radius': `${theme.radii.card}px`,
      '--button-radius': `${theme.radii.button}px`,
      '--tag-radius': `${theme.radii.tag}px`,
      '--input-radius': `${theme.radii.input}px`,
      '--banner-border-width': `${theme.typography.bannerBorderWidth}px`,
      '--card-border-top-width': `${theme.typography.cardBorderTopWidth}px`,
      '--font-display':
        theme.typography.headingStyle === 'serif'
          ? 'Georgia, "Times New Roman", serif'
          : 'system-ui, -apple-system, "Segoe UI", sans-serif',
    };
    for (const [name, value] of Object.entries(values))
      root.style.setProperty(name, value);
    root.dataset.agencyTheme = theme.id;
    return () => {
      delete root.dataset.agencyTheme;
      for (const name of Object.keys(values)) root.style.removeProperty(name);
    };
  }, [themeId]);
}
