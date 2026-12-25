import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Platform,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import {DownloadPrepState} from '../../services/downloadPreparation.service';
import {formatDisplayTitle} from '../../utils/formatDisplayTitle';
import {colors, radius, shadows, typography} from '../../theme';

interface DownloadPreparationPillProps {
  prepState: DownloadPrepState;
  onPress: () => void;
  onCancel: () => void;
}

export const DownloadPreparationPill: React.FC<
  DownloadPreparationPillProps
> = ({prepState, onPress, onCancel}) => {
  const shouldShow =
    prepState.mode !== 'stream' &&
    !prepState.isSheetVisible &&
    Boolean(prepState.movie) &&
    (prepState.isPreparing || Boolean(prepState.error));

  if (!shouldShow || !prepState.movie) {
    return null;
  }

  const isError = !prepState.isPreparing && Boolean(prepState.error);
  const title = formatDisplayTitle(prepState.movie.title);
  const res = prepState.link?.resolution;
  const subText = isError
    ? 'Could not prepare link · Tap to retry or open'
    : prepState.statusText || 'Preparing download link in background…';

  const hasTimer =
    !isError &&
    prepState.countdownSeconds !== undefined &&
    prepState.countdownSeconds !== null &&
    prepState.countdownSeconds > 0;

  const progressPct = hasTimer
    ? Math.min(
        100,
        Math.max(
          10,
          (((prepState.totalCountdownSeconds || 10) -
            (prepState.countdownSeconds || 0)) /
            (prepState.totalCountdownSeconds || 10)) *
            100,
        ),
      )
    : 0;

  return (
    <View style={styles.wrapper} pointerEvents="box-none">
      <View style={styles.pillShadow}>
        <TouchableOpacity
          style={[styles.pill, isError && styles.pillError]}
          onPress={onPress}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={`Download preparation status for ${title}`}>
        <View style={styles.leftIcon}>
          {isError ? (
            <Icon name="alert-circle" size={18} color={colors.statusErrorText} />
          ) : (
            <ActivityIndicator size="small" color={colors.accentPrimary} />
          )}
        </View>

        <View style={styles.textCol}>
          <View style={styles.topRow}>
            <Text style={styles.titleText} numberOfLines={1}>
              {title}
            </Text>
            {res ? (
              <View style={styles.resBadge}>
                <Text style={styles.resBadgeText}>{res}</Text>
              </View>
            ) : null}
          </View>
          <Text
            style={[styles.subText, isError && styles.subTextError]}
            numberOfLines={1}>
            {subText}
          </Text>
        </View>

        <TouchableOpacity
          style={styles.closeBtn}
          onPress={onCancel}
          activeOpacity={0.75}
          hitSlop={{top: 10, bottom: 10, left: 10, right: 10}}
          accessibilityRole="button"
          accessibilityLabel="Cancel background link generation">
          <Icon name="close" size={16} color={colors.textPrimary} />
        </TouchableOpacity>

        {hasTimer && (
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, {width: `${progressPct}%`}]} />
          </View>
        )}
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    bottom: Platform.OS === 'ios' ? 104 : 96,
    left: 16,
    right: 16,
    zIndex: 35,
    elevation: 16,
  },
  pillShadow: {
    borderRadius: radius.large,
    ...shadows.lg,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bgSurface,
    borderRadius: radius.large,
    borderWidth: 1,
    borderColor: colors.accentPrimaryBorder,
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 10,
    overflow: 'hidden',
  },
  pillError: {
    borderColor: colors.statusErrorBorder,
    backgroundColor: colors.statusErrorBg,
  },
  leftIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.accentPrimaryBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textCol: {
    flex: 1,
    gap: 2,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  titleText: {
    ...typography.tokens.cardTitle,
    fontSize: 13,
    color: colors.textPrimary,
    flexShrink: 1,
  },
  resBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
    backgroundColor: colors.accentPrimaryBg,
    borderWidth: 1,
    borderColor: colors.accentPrimaryBorder,
  },
  resBadgeText: {
    ...typography.tokens.microBadge,
    color: colors.accentPrimary,
  },
  subText: {
    ...typography.tokens.storageStrip,
    color: colors.textMeta,
  },
  subTextError: {
    color: colors.statusErrorText,
  },
  closeBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.bgSurfaceHover,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressTrack: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 3,
    backgroundColor: colors.bgSurfaceHover,
  },
  progressFill: {
    height: '100%',
    backgroundColor: colors.accentPrimary,
  },
});
