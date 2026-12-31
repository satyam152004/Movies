import React from 'react';
import {TouchableOpacity, StyleSheet, ViewStyle} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import {colors, radius} from '../../theme';

interface BackButtonProps {
  onPress: () => void;
  color?: string;
  style?: ViewStyle;
  accessibilityLabel?: string;
}

export const BackButton: React.FC<BackButtonProps> = ({
  onPress,
  color = colors.textPrimary,
  style,
  accessibilityLabel = 'Go back',
}) => {
  return (
    <TouchableOpacity
      style={[styles.backButton, style]}
      onPress={onPress}
      activeOpacity={0.7}
      hitSlop={{top: 4, bottom: 4, left: 4, right: 4}}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}>
      <Icon name="chevron-back" size={22} color={color} />
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  backButton: {
    width: 40,
    height: 40,
    borderRadius: radius.round,
    backgroundColor: colors.bgSurface,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    marginLeft: 12,
  },
});

export default BackButton;
