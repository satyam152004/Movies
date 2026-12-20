import React from 'react';
import {View, Text, StyleSheet} from 'react-native';
import {colors, radius, typography} from '../../theme';

interface ProgressRingProps {
  progress: number; // 0 to 100
  size?: number;
}

export const ProgressRing: React.FC<ProgressRingProps> = ({
  progress,
  size = 40,
}) => {
  const clamped = Math.max(0, Math.min(100, Math.round(progress)));
  return (
    <View
      style={[styles.container, {width: size, height: size}]}
      accessibilityRole="progressbar"
      accessibilityValue={{min: 0, max: 100, now: clamped}}>
      <View
        style={[
          styles.ring,
          {
            borderColor:
              clamped >= 100 ? colors.statusSuccess : colors.accentPrimary,
          },
        ]}
      />
      <Text style={styles.text}>{clamped}%</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  ring: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: radius.round,
    borderWidth: 3,
    opacity: 0.9,
  },
  text: {
    ...typography.tokens.microBadge,
    color: colors.textPrimary,
  },
});
