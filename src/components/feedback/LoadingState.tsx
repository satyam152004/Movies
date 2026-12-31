import React from 'react';
import {View, Text, ActivityIndicator, StyleSheet} from 'react-native';
import {colors, spacing, typography} from '../../theme';

interface LoadingStateProps {
  message?: string;
}

export const LoadingState: React.FC<LoadingStateProps> = ({
  message = 'Loading media catalog...',
}) => {
  return (
    <View style={styles.container} accessibilityRole="progressbar">
      <ActivityIndicator size="large" color={colors.accentPrimary} />
      {message && (
        <Text style={styles.text}>
          {message.charAt(0).toUpperCase() + message.slice(1)}
        </Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.bgApp,
    gap: spacing.md,
  },
  text: {
    ...typography.tokens.metaMedium,
    color: colors.textMeta,
    textAlign: 'center',
  },
});
