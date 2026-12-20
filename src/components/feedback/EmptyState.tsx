import React from 'react';
import {View, Text, StyleSheet, ViewStyle} from 'react-native';
import {colors, spacing, typography} from '../../theme';
import {AppButton} from '../buttons/AppButton';

interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description: string;
  onAction?: () => void;
  actionTitle?: string;
  actionVariant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  actionSize?: 'lg' | 'md' | 'sm';
  style?: ViewStyle;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  onAction,
  actionTitle = 'Retry',
  actionVariant = 'secondary',
  actionSize = 'md',
  style,
}) => {
  return (
    <View style={[styles.container, style]}>
      {icon && (
        <View style={styles.iconCircle}>
          {typeof icon === 'string' ? (
            <Text style={styles.emojiIcon}>{icon}</Text>
          ) : (
            icon
          )}
        </View>
      )}
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.description}>{description}</Text>
      {onAction && (
        <AppButton
          title={actionTitle}
          onPress={onAction}
          variant={actionVariant}
          size={actionSize}
          style={styles.btn}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
    backgroundColor: colors.bgApp,
  },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.accentPrimaryBg,
    borderWidth: 1,
    borderColor: colors.accentPrimaryBorder,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  emojiIcon: {
    fontSize: 28,
  },
  title: {
    ...typography.tokens.pageTitle,
    color: colors.textPrimary,
    marginBottom: spacing.xs,
    textAlign: 'center',
  },
  description: {
    ...typography.tokens.meta,
    color: colors.textMeta,
    textAlign: 'center',
    maxWidth: 280,
    marginBottom: spacing.lg,
  },
  btn: {
    minWidth: 160,
  },
});
