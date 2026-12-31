export const colors = {
  // Canonical Cinematic Dark Palette Tokens
  bgApp: '#09090B',
  bgSurface: '#101217',
  bgSurfaceHover: '#161922',
  borderSubtle: '#272C38',

  textPrimary: '#FFFFFF',
  textMeta: '#B4B4B8',
  textMuted: '#70798A',
  // WCAG AA guardrail (>= 4.5:1) for tiny captions/links (<12px) on #101217, #161922, and #1A0E10
  textMutedAccessible: '#8A93A5',

  accentPrimary: '#8B5CF6',
  accentPrimarySolid: '#7C3AED',
  accentPrimaryBg: 'rgba(139, 92, 246, 0.14)',
  accentPrimaryBorder: 'rgba(139, 92, 246, 0.35)',

  statusSuccess: '#10B981',
  statusSuccessBg: 'rgba(16, 185, 129, 0.14)',
  statusSuccessBorder: 'rgba(16, 185, 129, 0.35)',

  statusWarning: '#F59E0B',
  statusWarningBg: 'rgba(245, 158, 11, 0.14)',
  statusWarningBorder: 'rgba(245, 158, 11, 0.35)',

  statusErrorBg: '#1A0E10',
  statusErrorText: '#F87171',
  statusErrorBorder: '#EF4444',

  // Semantic compatibility aliases mapped 1:1 to locked tokens
  background: '#09090B',
  surface: '#101217',
  elevated: '#161922',
  border: '#272C38',
  textSecondary: '#B4B4B8',
  brand: '#8B5CF6',
  focus: '#A78BFA',
  primary: '#8B5CF6',
  success: '#10B981',
  warning: '#F59E0B',
  error: '#EF4444',
  danger: '#EF4444',

  black: '#000000',
  white: '#FFFFFF',
  overlay: 'rgba(9, 9, 11, 0.85)',
  scrimDark: 'rgba(9, 9, 11, 0.75)',
} as const;
