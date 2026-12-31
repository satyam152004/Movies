import React from 'react';
import {
  Text,
  TouchableOpacity,
  StyleSheet,
  ViewStyle,
  TextStyle,
  Insets,
} from 'react-native';
import {colors, MIN_TOUCH_SIZE, radius, typography} from '../../theme';

interface IconButtonProps {
  icon: string;
  onPress: () => void;
  style?: ViewStyle;
  iconStyle?: TextStyle;
  disabled?: boolean;
  accessibilityLabel?: string;
  hitSlop?: Insets;
}

export const IconButton: React.FC<IconButtonProps> = ({
  icon,
  onPress,
  style,
  iconStyle,
  disabled = false,
  accessibilityLabel,
  hitSlop,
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
    minWidth: MIN_TOUCH_SIZE,
    minHeight: MIN_TOUCH_SIZE,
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
