// =============================================================================
// Theme palettes used by ThemeProvider, the navbar picker, and Ant Design.
//
// Token roles:
//   cardBg        – surface / card background
//   textPrimary   – headings, KPI values, main body text
//   textSecondary – labels, captions, muted text
//   accent        – primary buttons, active states, links, chart primary
//   border        – card borders, dividers, input outlines
// =============================================================================

export const THEMES = {
  blueLight: {
    key: 'blueLight',
    label: 'Blue Light',
    emoji: '🔵',
    mode: 'light',
    tokens: {
      cardBg: '#F8FBFD',
      pageBg: '#EAF1F6',
      textPrimary: '#0F172A',
      textSecondary: '#64748B',
      accent: '#3B82F6',
      border: '#D5E3EE',
    },
  },

  dark: {
    key: 'dark',
    label: 'Dark',
    emoji: '🌑',
    mode: 'dark',
    tokens: {
      cardBg: '#000000',
      pageBg: '#000000',
      textPrimary: '#FFFFFF',
      textSecondary: '#FFFFFF',
      accent: '#A78BFA',
      border: '#404040',
    },
  },

  greenFresh: {
    key: 'greenFresh',
    label: 'Green Fresh',
    emoji: '🟢',
    mode: 'light',
    tokens: {
      cardBg: '#F0FDF4',
      pageBg: '#ECFDF3',
      textPrimary: '#0F172A',
      textSecondary: '#475569',
      accent: '#22C55E',
      border: '#BBF7D0',
    },
  },

  purpleGradient: {
    key: 'purpleGradient',
    label: 'Purple Gradient',
    emoji: '🟣',
    mode: 'light',
    tokens: {
      cardBg: '#FAF7FF',
      pageBg: '#F3ECFF',
      textPrimary: '#21143F',
      textSecondary: '#625774',
      accent: '#7C3AED',
      border: '#D8C8F8',
    },
  },

  orangeWarm: {
    key: 'orangeWarm',
    label: 'Orange Warm',
    emoji: '🟠',
    mode: 'light',
    tokens: {
      cardBg: '#FFF7ED',
      pageBg: '#FFF9F0',
      textPrimary: '#1F2937',
      textSecondary: '#6B7280',
      accent: '#F97316',
      border: '#FED7AA',
    },
  },
};

// Ordered list for pickers / previews.
export const THEME_LIST = [
  THEMES.blueLight,
  THEMES.purpleGradient,
  THEMES.dark,
];

// Default to the clean light palette so the app opens in plain, neutral light mode.
export const DEFAULT_THEME_KEY = 'blueLight';

// Helper: flat { '--theme-card-bg': '#FFFFFF', ... } for a given theme key —
// handy when wiring to CSS custom properties later.
export function themeCssVars(key) {
  const t = THEMES[key] || THEMES[DEFAULT_THEME_KEY];
  return {
    '--theme-card-bg': t.tokens.cardBg,
    '--theme-text-primary': t.tokens.textPrimary,
    '--theme-text-secondary': t.tokens.textSecondary,
    '--theme-accent': t.tokens.accent,
    '--theme-border': t.tokens.border,
  };
}

export default THEMES;
