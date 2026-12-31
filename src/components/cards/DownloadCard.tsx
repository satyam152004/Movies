import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Image,
  ScrollView,
} from 'react-native';
import {DownloadStatus} from '../../data/models';
import {colors, radius, spacing, typography} from '../../theme';
import Icon from 'react-native-vector-icons/Ionicons';
import {formatDisplaySize} from '../../utils/formatDisplayTitle';
import {useRetryableImage} from '../../hooks/useRetryableImage';

interface DownloadTaskWithDetails {
  id: string;
  movieTitle: string;
  fileSize: string;
  downloadUrl: string;
  progress: number;
  status: DownloadStatus;
  downloadSpeed: string;
  downloadedSize: string;
  eta: string;
  logs: string[];
  imageUrl?: string;
  moviePageUrl?: string;
  resolution: string;
}

interface DownloadCardProps {
  task: DownloadTaskWithDetails;
  onPause?: () => void;
  onResume?: () => void;
  onCancel?: () => void;
  onRemove?: () => void;
  onToggleLogs?: () => void;
  isLogsExpanded?: boolean;
  onPlay?: () => void;
  onOpenExternal?: () => void;
  onPressMovie?: () => void;
}

export const DownloadCard: React.FC<DownloadCardProps> = ({
  task,
  onPause,
  onResume,
  onCancel,
  onRemove,
  onToggleLogs: _onToggleLogs,
  isLogsExpanded,
  onPlay,
  onOpenExternal,
  onPressMovie,
}) => {
  const {
    imageKey,
    hasValidImage: hasValidPoster,
    markFailed,
  } = useRetryableImage(task.imageUrl);
  const getStatusLabel = () => {
    switch (task.status) {
      case 'completed':
        return 'Completed';
      case 'paused':
        return 'Paused';
      case 'cancelled':
        return 'Cancelled';
      case 'failed':
        return 'Failed';
      case 'pending':
        return 'Queued';
      case 'downloading':
        return 'Downloading';
      default:
        return 'Pending';
    }
  };

  const getStatusColor = () => {
    switch (task.status) {
      case 'completed':
        return colors.success;
      case 'paused':
        return colors.warning;
      case 'failed':
        return colors.danger;
      case 'cancelled':
      case 'pending':
        return colors.textMutedAccessible;
      default:
        return colors.primary;
    }
  };

  const statusColor = getStatusColor();

  const isErrorState = task.status === 'failed';

  return (
    <View style={[styles.card, isErrorState && styles.cardFailed]}>
      <View style={styles.cardMain}>
        {/* Poster image (2:3 aspect ratio) */}
        <TouchableOpacity
          style={styles.posterWrapper}
          onPress={onPressMovie}
          disabled={!onPressMovie}
          activeOpacity={0.8}
          accessibilityRole={onPressMovie ? 'button' : undefined}
          accessibilityLabel={`Open ${task.movieTitle} details`}>
          {hasValidPoster ? (
            <Image
              key={imageKey}
              source={{uri: task.imageUrl}}
              style={styles.poster}
              resizeMode="cover"
              accessibilityLabel={`${task.movieTitle} poster`}
              onError={markFailed}
            />
          ) : (
            <View style={styles.posterPlaceholder}>
              <Icon
                name="film-outline"
                size={24}
                color={colors.textMutedAccessible}
              />
            </View>
          )}
        </TouchableOpacity>

        {/* Title, Details, Actions */}
        <View style={styles.detailsContainer}>
          <View style={styles.titleRow}>
            <TouchableOpacity
              style={styles.titleTouch}
              onPress={onPressMovie}
              disabled={!onPressMovie}
              activeOpacity={0.75}
              accessibilityRole={onPressMovie ? 'button' : undefined}
              accessibilityLabel={`Open ${task.movieTitle} details`}>
              <Text
                style={styles.movieTitle}
                numberOfLines={2}
                ellipsizeMode="tail">
                {task.movieTitle}
              </Text>
            </TouchableOpacity>
            <View style={styles.statusAndMenuRow}>
              <View
                style={[
                  styles.statusBadge,
                  {backgroundColor: `${statusColor}1A`},
                ]}>
                <Text style={[styles.statusBadgeText, {color: statusColor}]}>
                  {getStatusLabel()}
                </Text>
              </View>
            </View>
          </View>

          <Text style={styles.metaText}>
            {task.resolution} · {formatDisplaySize(task.fileSize)}
          </Text>

          {/* Render state-specific details */}
          <View style={styles.progressAndButtonsRow}>
            <View style={styles.progressColumn}>
              {task.status === 'downloading' && (
                <>
                  <Text style={[styles.percentText, {color: colors.primary}]}>
                    {Math.floor(task.progress)}%
                    {task.downloadSpeed &&
                    task.downloadSpeed !== '0.0 MB/s' &&
                    task.downloadSpeed !== '0.0 KB/s'
                      ? ` · ${task.downloadSpeed}`
                      : ''}
                  </Text>
                  <View style={styles.progressBarBg}>
                    <View
                      style={[
                        styles.progressBarFill,
                        {
                          width: `${task.progress}%`,
                          backgroundColor: colors.primary,
                        },
                      ]}
                    />
                  </View>
                  <Text style={styles.progressText}>
                    {task.downloadedSize} / {task.fileSize} ·{' '}
                    {task.eta && task.eta !== '--:--'
                      ? `${task.eta} left`
                      : 'calculating...'}
                  </Text>
                </>
              )}

              {task.status === 'paused' && (
                <>
                  <Text style={[styles.percentText, {color: colors.warning}]}>
                    {Math.floor(task.progress)}% (Paused)
                  </Text>
                  <View style={styles.progressBarBg}>
                    <View
                      style={[
                        styles.progressBarFill,
                        {
                          width: `${task.progress}%`,
                          backgroundColor: colors.warning,
                        },
                      ]}
                    />
                  </View>
                  <Text style={styles.progressText}>
                    {task.downloadedSize} / {task.fileSize}
                  </Text>
                </>
              )}

              {task.status === 'pending' && (
                <>
                  <Text
                    style={[
                      styles.percentText,
                      {color: colors.textMutedAccessible},
                    ]}>
                    Queued...
                  </Text>
                  <View style={styles.progressBarBg}>
                    <View
                      style={[
                        styles.progressBarFill,
                        styles.progressBarZero,
                      ]}
                    />
                  </View>
                  <Text style={styles.progressText}>
                    {task.eta && task.eta !== '--:--'
                      ? task.eta
                      : 'Preparing download'}
                  </Text>
                </>
              )}

              {task.status === 'completed' && (
                <View style={styles.completedStatusWrapper}>
                  <Icon
                    name="checkmark-circle"
                    size={16}
                    color={colors.success}
                  />
                  <Text style={styles.completedStatusText}>
                    Downloaded successfully
                  </Text>
                </View>
              )}

              {task.status === 'failed' && (
                <View style={styles.completedStatusWrapper}>
                  <Icon
                    name="alert-circle"
                    size={16}
                    color={colors.statusErrorText}
                  />
                  <Text
                    style={[
                      styles.completedStatusText,
                      {color: colors.statusErrorText},
                    ]}>
                    Download failed
                  </Text>
                </View>
              )}

              {task.status === 'cancelled' && (
                <View style={styles.completedStatusWrapper}>
                  <Icon
                    name="close-circle-outline"
                    size={16}
                    color={colors.textMutedAccessible}
                  />
                  <Text
                    style={[
                      styles.completedStatusText,
                      {color: colors.textMutedAccessible},
                    ]}>
                    Download cancelled
                  </Text>
                </View>
              )}
            </View>

            {/* Circular buttons aligned horizontally on the right side */}
            <View style={styles.actionButtons}>
              {task.status === 'downloading' && (
                <>
                  <TouchableOpacity
                    onPress={onPause}
                    style={[
                      styles.circleButton,
                      {borderColor: colors.accentPrimaryBorder},
                    ]}
                    hitSlop={{top: 4, bottom: 4, left: 4, right: 4}}
                    accessibilityLabel="Pause download"
                    accessibilityRole="button">
                    <Icon name="pause" size={16} color={colors.accentPrimary} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={onCancel}
                    style={[
                      styles.circleButton,
                      {borderColor: colors.borderSubtle},
                    ]}
                    hitSlop={{top: 4, bottom: 4, left: 4, right: 4}}
                    accessibilityLabel="Cancel download"
                    accessibilityRole="button">
                    <Icon name="close" size={16} color={colors.textMeta} />
                  </TouchableOpacity>
                </>
              )}

              {task.status === 'paused' && (
                <>
                  <TouchableOpacity
                    onPress={onResume}
                    style={[
                      styles.circleButton,
                      {borderColor: colors.statusWarningBorder},
                    ]}
                    hitSlop={{top: 4, bottom: 4, left: 4, right: 4}}
                    accessibilityLabel="Resume download"
                    accessibilityRole="button">
                    <Icon name="play" size={16} color={colors.statusWarning} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={onCancel}
                    style={[
                      styles.circleButton,
                      {borderColor: colors.borderSubtle},
                    ]}
                    hitSlop={{top: 4, bottom: 4, left: 4, right: 4}}
                    accessibilityLabel="Cancel download"
                    accessibilityRole="button">
                    <Icon name="close" size={16} color={colors.textMeta} />
                  </TouchableOpacity>
                </>
              )}

              {task.status === 'pending' && (
                <TouchableOpacity
                  onPress={onCancel}
                  style={[
                    styles.circleButton,
                    {borderColor: colors.borderSubtle},
                  ]}
                  hitSlop={{top: 4, bottom: 4, left: 4, right: 4}}
                  accessibilityLabel="Cancel download"
                  accessibilityRole="button">
                  <Icon
                    name="close"
                    size={16}
                    color={colors.textMutedAccessible}
                  />
                </TouchableOpacity>
              )}

              {task.status === 'completed' && (
                <>
                  <TouchableOpacity
                    onPress={onPlay}
                    style={[
                      styles.circleButton,
                      {borderColor: colors.statusSuccessBorder},
                    ]}
                    hitSlop={{top: 4, bottom: 4, left: 4, right: 4}}
                    accessibilityLabel="Play download"
                    accessibilityRole="button">
                    <Icon name="play" size={16} color={colors.statusSuccess} />
                  </TouchableOpacity>
                  {onOpenExternal ? (
                    <TouchableOpacity
                      onPress={onOpenExternal}
                      style={[
                        styles.circleButton,
                        {borderColor: colors.borderSubtle},
                      ]}
                      hitSlop={{top: 4, bottom: 4, left: 4, right: 4}}
                      accessibilityLabel="Open with other apps"
                      accessibilityRole="button">
                      <Icon
                        name="open-outline"
                        size={16}
                        color={colors.textPrimary}
                      />
                    </TouchableOpacity>
                  ) : null}
                  <TouchableOpacity
                    onPress={onRemove}
                    style={[
                      styles.circleButton,
                      {borderColor: colors.statusErrorBorder},
                    ]}
                    hitSlop={{top: 4, bottom: 4, left: 4, right: 4}}
                    accessibilityLabel="Delete download"
                    accessibilityRole="button">
                    <Icon
                      name="trash-outline"
                      size={16}
                      color={colors.statusErrorText}
                    />
                  </TouchableOpacity>
                </>
              )}

              {(task.status === 'failed' || task.status === 'cancelled') && (
                <>
                  <TouchableOpacity
                    onPress={onResume}
                    style={[
                      styles.circleButton,
                      {borderColor: colors.accentPrimaryBorder},
                    ]}
                    hitSlop={{top: 4, bottom: 4, left: 4, right: 4}}
                    accessibilityLabel="Retry download"
                    accessibilityRole="button">
                    <Icon name="refresh" size={16} color={colors.accentPrimary} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={onRemove}
                    style={[
                      styles.circleButton,
                      {borderColor: colors.statusErrorBorder},
                    ]}
                    hitSlop={{top: 4, bottom: 4, left: 4, right: 4}}
                    accessibilityLabel="Delete download"
                    accessibilityRole="button">
                    <Icon
                      name="trash-outline"
                      size={16}
                      color={colors.statusErrorText}
                    />
                  </TouchableOpacity>
                </>
              )}
            </View>
          </View>
        </View>
      </View>

      {/* Collapsible Scraper Logs */}
      {isLogsExpanded && (
        <View style={styles.logsBox}>
          <Text style={styles.logsTitle}>Scraper Debug Logs</Text>
          <ScrollView nestedScrollEnabled style={styles.logsScroll}>
            {task.logs.map((log, idx) => (
              <Text key={idx} style={styles.logRow}>
                {log}
              </Text>
            ))}
          </ScrollView>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.bgSurface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: spacing.compact,
    position: 'relative',
  },
  cardFailed: {
    backgroundColor: colors.statusErrorBg,
    borderColor: colors.statusErrorBorder,
  },
  cardMain: {
    flexDirection: 'row',
    gap: spacing.compact,
    minHeight: 114,
  },
  posterWrapper: {
    width: 76,
    height: 114,
    borderRadius: radius.compactControl,
    backgroundColor: colors.bgSurfaceHover,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    overflow: 'hidden',
  },
  poster: {
    width: '100%',
    height: '100%',
  },
  posterPlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailsContainer: {
    flex: 1,
    minHeight: 114,
    justifyContent: 'space-between',
  },
  titleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  titleTouch: {
    flex: 1,
    minHeight: 36,
    justifyContent: 'center',
  },
  movieTitle: {
    ...typography.tokens.cardTitle,
    color: colors.textPrimary,
  },
  statusAndMenuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  statusBadgeText: {
    ...typography.tokens.microBadge,
  },
  moreBtn: {
    padding: 4,
  },
  metaText: {
    ...typography.tokens.meta,
    color: colors.textMeta,
    marginTop: 2,
    marginBottom: 4,
  },
  progressAndButtonsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    minHeight: 40,
  },
  progressColumn: {
    flex: 1,
    minWidth: 120,
  },
  percentText: {
    ...typography.tokens.metaMedium,
    ...typography.getInterFontStyle('700', {tabularNums: true}),
    marginBottom: 4,
  },
  progressBarBg: {
    height: 5,
    backgroundColor: colors.bgSurfaceHover,
    borderRadius: 2.5,
    overflow: 'hidden',
    marginBottom: 6,
  },
  progressBarFill: {
    height: '100%',
    borderRadius: 2.5,
  },
  progressBarZero: {
    width: '0%',
    backgroundColor: colors.textMutedAccessible,
  },
  progressText: {
    ...typography.tokens.storageStrip,
    color: colors.textMutedAccessible,
  },
  completedStatusWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },
  completedStatusText: {
    ...typography.tokens.metaMedium,
    color: colors.statusSuccess,
    flexShrink: 1,
  },
  actionButtons: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'center',
  },
  circleButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.bgSurfaceHover,
  },
  menuOverlay: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: colors.bgSurface,
    borderRadius: radius.card,
    justifyContent: 'center',
    paddingHorizontal: 20,
    gap: 0,
    zIndex: 10,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 18,
  },
  menuItemText: {
    ...typography.tokens.button,
    color: colors.textPrimary,
  },
  menuItemClose: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 18,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  menuItemCloseText: {
    ...typography.tokens.button,
    color: colors.textMeta,
  },
  logsBox: {
    marginTop: 10,
    backgroundColor: colors.bgApp,
    borderRadius: radius.compactControl,
    padding: 10,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  logsTitle: {
    ...typography.tokens.sectionLabel,
    color: colors.textMutedAccessible,
    marginBottom: 6,
  },
  logsScroll: {
    maxHeight: 90,
  },
  logRow: {
    fontSize: 10,
    color: colors.textMeta,
    fontFamily: typography.fontFamily.monospace,
    lineHeight: 14,
    marginBottom: 2,
  },
});
