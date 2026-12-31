import React from 'react';
import {
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  ViewStyle,
  TextStyle,
  Platform,
} from 'react-native';
import {colors, radius, spacing, typography} from '../../theme';

interface AppButtonProps {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  size?: 'lg' | 'md' | 'sm';
  leftIcon?: React.ReactNode;
  loading?: boolean;
  disabled?: boolean;
  style?: ViewStyle;
  textStyle?: TextStyle;
  accessibilityLabel?: string;
}

export const AppButton: React.FC<AppButtonProps> = ({
  title,
  onPress,
  variant = 'primary',
  size = 'lg',
  leftIcon,
  loading = false,
  disabled = false,
  style,
  textStyle,
  accessibilityLabel,
}) => {
  const getButtonStyles = (): ViewStyle => {
    switch (variant) {
      case 'secondary':
        return styles.secondary;
      case 'danger':
        return styles.danger;
      case 'ghost':
        return styles.ghost;
      case 'primary':
      default:
        return styles.primary;
    }
  };

  const getTextStyles = (): TextStyle => {
    switch (variant) {
      case 'ghost':
        return styles.textGhost;
      case 'secondary':
        return styles.textSecondary;
      case 'danger':
        return styles.textDanger;
      case 'primary':
      default:
        return styles.textPrimary;
    }
  };

  const spinnerColor =
    variant === 'danger'
      ? colors.statusErrorText
      : variant === 'ghost'
      ? colors.textMeta
      : colors.textPrimary;

  const getSizeStyles = (): ViewStyle => {
    switch (size) {
      case 'sm':
        return styles.sizeSm;
      case 'md':
        return styles.sizeMd;
      case 'lg':
      default:
        return styles.sizeLg;
    }
  };

  return (
    <TouchableOpacity
      style={[
        styles.base,
        getSizeStyles(),
        getButtonStyles(),
        style,
        (disabled || loading) && styles.disabled,
      ]}
      onPress={onPress}
      disabled={disabled || loading}
      activeOpacity={0.8}
      hitSlop={size === 'sm' ? {top: 6, bottom: 6, left: 4, right: 4} : undefined}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || title}
      accessibilityState={{disabled: disabled || loading}}>
      {loading ? (
        <ActivityIndicator size="small" color={spinnerColor} />
      ) : (
        <>
          {leftIcon}
          <Text style={[styles.text, getTextStyles(), textStyle]} numberOfLines={1}>
            {title}
          </Text>
        </>
      )}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  base: {
    minWidth: 120,
    borderRadius: radius.cardControl,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    flexDirection: 'row',
    gap: 8,
  },
  sizeLg: {
    minHeight: 48,
    paddingVertical: spacing.xs,
  },
  sizeMd: {
    minHeight: 44,
    paddingVertical: spacing.xs,
  },
  sizeSm: {
    minHeight: 36,
    paddingHorizontal: spacing.sm + 4,
    paddingVertical: spacing.xxs,
  },
  primary: {
    backgroundColor: colors.accentPrimarySolid,
  },
  secondary: {
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  danger: {
    backgroundColor: colors.statusErrorBg,
    borderWidth: 1,
    borderColor: colors.statusErrorBorder,
  },
  ghost: {
    backgroundColor: 'transparent',
  },
  text: {
    ...typography.tokens.button,
    ...(Platform.OS === 'android' ? {includeFontPadding: false} : {}),
  },
  textPrimary: {
    color: colors.textPrimary,
  },
  textSecondary: {
    color: colors.textPrimary,
  },
  textDanger: {
    color: colors.statusErrorText,
  },
  textGhost: {
    color: colors.textMeta,
  },
  disabled: {
    opacity: 0.5,
  },
});
