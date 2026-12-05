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
      cardBg: '#FFFFFF',
      textPrimary: '#0F172A',
      textSecondary: '#64748B',
      accent: '#3B82F6',
      border: '#E0E7FF',
    },
  },

  dark: {
    key: 'dark',
    label: 'Dark',
    emoji: '🌑',
    mode: 'dark',
    tokens: {
      cardBg: '#141414',
      textPrimary: '#FFFFFF',
      textSecondary: '#B3B3B3',
      accent: '#8B5CF6',
      border: '#383838',
    },
  },

  greenFresh: {
    key: 'greenFresh',
    label: 'Green Fresh',
    emoji: '🟢',
    mode: 'light',
    tokens: {
      cardBg: '#F0FDF4',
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
      cardBg: '#F3E8FF',
      textPrimary: '#1E1B4B',
      textSecondary: '#6B7280',
      accent: '#7C3AED',
      border: '#C4B5FD',
    },
  },

  orangeWarm: {
    key: 'orangeWarm',
    label: 'Orange Warm',
    emoji: '🟠',
    mode: 'light',
    tokens: {
      cardBg: '#FFF7ED',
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
  THEMES.dark,
  THEMES.greenFresh,
  THEMES.purpleGradient,
  THEMES.orangeWarm,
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
