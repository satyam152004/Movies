import React from 'react';
import {TouchableOpacity, Text, StyleSheet, ViewStyle, Platform} from 'react-native';
import {colors, radius, spacing, typography} from '../../theme';

interface FilterPillProps {
  label: string;
  active: boolean;
  onPress: () => void;
  count?: number;
  style?: ViewStyle;
}

export const FilterPill: React.FC<FilterPillProps> = ({
  label,
  active,
  onPress,
  count,
  style,
}) => {
  const displayLabel =
    count !== undefined ? `${label} (${count})` : label;

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.75}
      hitSlop={{top: 4, bottom: 4, left: 2, right: 2}}
      style={[
        styles.pill,
        active ? styles.pillActive : styles.pillInactive,
        style,
      ]}
      accessibilityRole="tab"
      accessibilityState={{selected: active}}
      accessibilityLabel={displayLabel}>
      <Text style={[styles.text, active ? styles.textActive : styles.textInactive]}>
        {displayLabel}
      </Text>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  pill: {
    minHeight: 36,
    paddingHorizontal: spacing.md,
    borderRadius: radius.round,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  pillInactive: {
    backgroundColor: colors.bgSurface,
    borderColor: colors.borderSubtle,
  },
  pillActive: {
    backgroundColor: colors.accentPrimaryBg,
    borderColor: colors.accentPrimary,
  },
  text: {
    ...typography.tokens.button,
    ...typography.tabularNums,
    ...(Platform.OS === 'android' ? {includeFontPadding: false} : null),
  },
  textInactive: {
    color: colors.textMeta,
  },
  textActive: {
    color: colors.textPrimary,
  },
});
