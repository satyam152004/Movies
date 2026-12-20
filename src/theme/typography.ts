import {Platform, TextStyle} from 'react-native';

export type InterWeight = '400' | '500' | '600' | '700';

const INTER_FONT_MAP: Record<InterWeight, string> = {
  '400': 'Inter-Regular',
  '500': 'Inter-Medium',
  '600': 'Inter-SemiBold',
  '700': 'Inter-Bold',
};

/**
 * Returns platform-safe Inter font styling.
 * On Android, omits `fontWeight` so React Native binds directly to the static
 * TTF weight without applying synthetic faux-bold.
 */
export const getInterFontStyle = (
  weight: InterWeight = '400',
  options?: {tabularNums?: boolean},
): TextStyle => {
  const family = INTER_FONT_MAP[weight] || INTER_FONT_MAP['400'];
  const base: TextStyle =
    Platform.OS === 'android'
      ? {fontFamily: family}
      : {fontFamily: family, fontWeight: weight};

  if (options?.tabularNums) {
    return {...base, fontVariant: ['tabular-nums']};
  }
  return base;
};

export const tabularNumsStyle: TextStyle = {
  fontVariant: ['tabular-nums'],
};

const WEIGHT_REGULAR: InterWeight = '400';
const WEIGHT_MEDIUM: InterWeight = '500';
const WEIGHT_SEMIBOLD: InterWeight = '600';
const WEIGHT_BOLD: InterWeight = '700';

export const typography = {
  fontFamily: {
    primary: 'Inter',
    regular: 'Inter-Regular',
    medium: 'Inter-Medium',
    semibold: 'Inter-SemiBold',
    bold: 'Inter-Bold',
    monospace: Platform.select({ios: 'Menlo', default: 'monospace'}) as string,
  },
  sizes: {
    micro: 10,
    xxs: 10,
    sectionLabel: 11,
    badge: 11,
    xs: 12,
    meta: 12,
    button: 13,
    sm: 14,
    cardTitle: 14,
    md: 16,
    lg: 18,
    pageTitle: 18,
    xl: 20,
    xxl: 24,
  },
  weights: {
    regular: WEIGHT_REGULAR as TextStyle['fontWeight'],
    medium: WEIGHT_MEDIUM as TextStyle['fontWeight'],
    semibold: WEIGHT_SEMIBOLD as TextStyle['fontWeight'],
    bold: WEIGHT_BOLD as TextStyle['fontWeight'],
  },
  getInterFontStyle,
  tabularNums: tabularNumsStyle,
  tokens: {
    // Locked Cinematic Dark typography scale tokens
    pageTitle: {
      fontSize: 18,
      lineHeight: 23,
      letterSpacing: -0.18,
      ...getInterFontStyle('700'),
    } as TextStyle,
    cardTitle: {
      fontSize: 14,
      lineHeight: 19,
      letterSpacing: 0,
      ...getInterFontStyle('700'),
    } as TextStyle,
    button: {
      fontSize: 13,
      lineHeight: 16,
      letterSpacing: 0,
      ...getInterFontStyle('600'),
    } as TextStyle,
    meta: {
      fontSize: 12,
      lineHeight: 17,
      letterSpacing: 0,
      ...getInterFontStyle('400', {tabularNums: true}),
    } as TextStyle,
    metaMedium: {
      fontSize: 12,
      lineHeight: 17,
      letterSpacing: 0,
      ...getInterFontStyle('500', {tabularNums: true}),
    } as TextStyle,
    sectionLabel: {
      fontSize: 11,
      lineHeight: 13,
      letterSpacing: 0.5,
      textTransform: 'capitalize',
      ...getInterFontStyle('700'),
    } as TextStyle,
    storageStrip: {
      fontSize: 11,
      lineHeight: 14,
      letterSpacing: 0,
      ...getInterFontStyle('500', {tabularNums: true}),
    } as TextStyle,
    microBadge: {
      fontSize: 10,
      lineHeight: 12,
      letterSpacing: 0,
      ...getInterFontStyle('700', {tabularNums: true}),
    } as TextStyle,

    // Compatibility tokens aligned to Inter + 10px floor + 700 max weight
    display: {
      fontSize: 24,
      lineHeight: 30,
      letterSpacing: -0.24,
      ...getInterFontStyle('700'),
    } as TextStyle,
    h1: {
      fontSize: 22,
      lineHeight: 28,
      letterSpacing: -0.2,
      ...getInterFontStyle('700'),
    } as TextStyle,
    h2: {
      fontSize: 18,
      lineHeight: 24,
      letterSpacing: -0.18,
      ...getInterFontStyle('700', {tabularNums: true}),
    } as TextStyle,
    h3: {
      fontSize: 18,
      lineHeight: 23,
      letterSpacing: -0.18,
      ...getInterFontStyle('700'),
    } as TextStyle,
    body: {
      fontSize: 14,
      lineHeight: 20,
      ...getInterFontStyle('400'),
    } as TextStyle,
    bodyMedium: {
      fontSize: 14,
      lineHeight: 19,
      ...getInterFontStyle('700'),
    } as TextStyle,
    secondary: {
      fontSize: 12,
      lineHeight: 17,
      ...getInterFontStyle('400'),
    } as TextStyle,
    caption: {
      fontSize: 12,
      lineHeight: 16,
      ...getInterFontStyle('400', {tabularNums: true}),
    } as TextStyle,
    label: {
      fontSize: 10,
      lineHeight: 12,
      ...getInterFontStyle('700', {tabularNums: true}),
    } as TextStyle,
    navigation: {
      fontSize: 12,
      lineHeight: 15,
      ...getInterFontStyle('600'),
    } as TextStyle,
    metadata: {
      fontSize: 12,
      lineHeight: 17,
      ...getInterFontStyle('400', {tabularNums: true}),
    } as TextStyle,
  },
};
