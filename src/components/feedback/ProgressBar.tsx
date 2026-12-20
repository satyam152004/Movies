import React from 'react';
import {View, StyleSheet, ViewStyle} from 'react-native';
import {colors, radius} from '../../theme';

export type ProgressStatus = 'active' | 'warning' | 'success' | 'error';

interface ProgressBarProps {
  progress: number; // 0 to 100
  status?: ProgressStatus;
  height?: number;
  style?: ViewStyle;
}

const STATUS_COLORS: Record<ProgressStatus, string> = {
  active: colors.accentPrimary,
  warning: colors.statusWarning,
  success: colors.statusSuccess,
  error: colors.statusErrorBorder,
};

export const ProgressBar: React.FC<ProgressBarProps> = ({
  progress,
  status = 'active',
  height = 6,
  style,
}) => {
  const clamped = Math.max(0, Math.min(100, progress));

  return (
    <View
      style={[styles.track, {height, borderRadius: height / 2}, style]}
      accessibilityRole="progressbar"
      accessibilityValue={{min: 0, max: 100, now: Math.round(clamped)}}>
      <View
        style={[
          styles.fill,
          {
            width: `${clamped}%`,
            backgroundColor: STATUS_COLORS[status],
            borderRadius: height / 2,
          },
        ]}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  track: {
    width: '100%',
    backgroundColor: colors.bgSurfaceHover,
    overflow: 'hidden',
    borderRadius: radius.xs,
  },
  fill: {
    height: '100%',
  },
});
