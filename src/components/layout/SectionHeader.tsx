import React from 'react';
import {View, Text, StyleSheet, TouchableOpacity} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import {colors, spacing, typography} from '../../theme';

interface SectionHeaderProps {
  title: string;
  onPressSeeAll?: () => void;
  seeAllText?: string;
  variant?: 'heading' | 'label';
}

export const SectionHeader: React.FC<SectionHeaderProps> = ({
  title,
  onPressSeeAll,
  seeAllText = 'View all',
  variant = 'heading',
}) => {
  return (
    <View style={styles.container}>
      <Text style={variant === 'label' ? styles.labelTitle : styles.title}>
        {title}
      </Text>
      {onPressSeeAll && (
        <TouchableOpacity
          onPress={onPressSeeAll}
          activeOpacity={0.7}
          style={styles.seeAllBtn}
          hitSlop={{top: 10, bottom: 10, left: 8, right: 8}}
          accessibilityRole="button"
          accessibilityLabel={`${seeAllText} ${title}`}>
          <Text style={styles.seeAll}>{seeAllText}</Text>
          <Icon
            name="chevron-forward"
            size={14}
            color={colors.accentPrimary}
            style={styles.chevron}
          />
        </TouchableOpacity>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    marginBottom: spacing.xs,
  },
  title: {
    ...typography.tokens.pageTitle,
    color: colors.textPrimary,
  },
  labelTitle: {
    ...typography.tokens.sectionLabel,
    color: colors.textMuted,
  },
  seeAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 32,
    gap: 2,
  },
  seeAll: {
    ...typography.tokens.button,
    color: colors.accentPrimary,
  },
  chevron: {
    marginTop: 1,
  },
});
