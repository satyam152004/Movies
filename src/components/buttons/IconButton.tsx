import React from 'react';
import {
  Text,
  TouchableOpacity,
  StyleSheet,
  ViewStyle,
  TextStyle,
  Insets,
} from 'react-native';
import {colors, radius, typography} from '../../theme';

interface IconButtonProps {
  icon: string;
  onPress: () => void;
  style?: ViewStyle;
  iconStyle?: TextStyle;
  disabled?: boolean;
  accessibilityLabel?: string;
  hitSlop?: Insets;
}

const DEFAULT_HIT_SLOP: Insets = {top: 4, bottom: 4, left: 4, right: 4};

export const IconButton: React.FC<IconButtonProps> = ({
  icon,
  onPress,
  style,
  iconStyle,
  disabled = false,
  accessibilityLabel,
  hitSlop = DEFAULT_HIT_SLOP,
}) => {
  return (
    <TouchableOpacity
      style={[styles.base, style, disabled && styles.disabled]}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.7}
      hitSlop={hitSlop}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || icon}
      accessibilityState={{disabled}}>
      <Text style={[styles.iconText, iconStyle]}>{icon}</Text>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  base: {
    width: 44,
    height: 44,
    borderRadius: radius.compactControl,
    backgroundColor: colors.bgSurface,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  iconText: {
    ...typography.getInterFontStyle('600'),
    fontSize: 18,
    color: colors.textPrimary,
  },
  disabled: {
    opacity: 0.5,
  },
});
