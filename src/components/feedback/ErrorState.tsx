import React from 'react';
import {View, Text, StyleSheet} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import {colors, spacing, typography} from '../../theme';
import {AppButton} from '../buttons/AppButton';

interface ErrorStateProps {
  message: string;
  onRetry: () => void;
  title?: string;
}

export const ErrorState: React.FC<ErrorStateProps> = ({
  message,
  onRetry,
  title = 'Something went wrong',
}) => {
  return (
    <View style={styles.container}>
      <View style={styles.iconBadge}>
        <Icon
          name="alert-circle-outline"
          size={32}
          color={colors.statusErrorText}
        />
      </View>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.message}>{message}</Text>
      <AppButton
        title="Try again"
        onPress={onRetry}
        variant="danger"
        style={styles.btn}
      />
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
  iconBadge: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.statusErrorBg,
    borderWidth: 1,
    borderColor: colors.statusErrorBorder,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  title: {
    ...typography.tokens.cardTitle,
    color: colors.textPrimary,
    marginBottom: spacing.xs,
    textAlign: 'center',
  },
  message: {
    ...typography.tokens.meta,
    color: colors.statusErrorText,
    textAlign: 'center',
    maxWidth: 280,
    marginBottom: spacing.lg,
  },
  btn: {
    minWidth: 140,
  },
});
