import React from 'react';
import {View, Text, StyleSheet, ViewStyle, TextStyle, Platform} from 'react-native';
import {colors, radius, typography} from '../../theme';

export type BadgeVariant = 'neutral' | 'accent' | 'success' | 'warning' | 'error';

interface BadgeProps {
  label: string;
  variant?: BadgeVariant;
  icon?: React.ReactNode;
  style?: ViewStyle;
  textStyle?: TextStyle;
}

const VARIANT_STYLES: Record<
  BadgeVariant,
  {container: ViewStyle; textColor: string}
> = {
  neutral: {
    container: {
      backgroundColor: colors.bgSurfaceHover,
      borderColor: colors.borderSubtle,
    },
    textColor: colors.textMeta,
  },
  accent: {
    container: {
      backgroundColor: colors.accentPrimaryBg,
      borderColor: colors.accentPrimaryBorder,
    },
    textColor: colors.accentPrimary,
  },
  success: {
    container: {
      backgroundColor: colors.statusSuccessBg,
      borderColor: colors.statusSuccessBorder,
    },
    textColor: colors.statusSuccess,
  },
  warning: {
    container: {
      backgroundColor: colors.statusWarningBg,
      borderColor: colors.statusWarningBorder,
    },
    textColor: colors.statusWarning,
  },
  error: {
    container: {
      backgroundColor: colors.statusErrorBg,
      borderColor: colors.statusErrorBorder,
    },
    textColor: colors.statusErrorText,
  },
};

export const Badge: React.FC<BadgeProps> = ({
  label,
  variant = 'neutral',
  icon,
  style,
  textStyle,
}) => {
  const palette = VARIANT_STYLES[variant];

  return (
    <View style={[styles.base, palette.container, style]}>
      {icon}
      <Text style={[styles.text, {color: palette.textColor}, textStyle]}>
        {label}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: radius.xs,
    paddingVertical: 2,
    paddingHorizontal: 6,
  },
  text: {
    ...typography.tokens.microBadge,
    ...(Platform.OS === 'android' ? {includeFontPadding: false} : null),
  },
});
