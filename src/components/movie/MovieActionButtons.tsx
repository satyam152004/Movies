import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  View,
  Text,
  StyleSheet,
  Animated,
  TouchableWithoutFeedback,
  TouchableOpacity,
  Modal,
  ScrollView,
  Share,
  ActivityIndicator,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import {DownloadLink, MovieDetail} from '../../data/models';
import {getPrimaryTrailerInfo} from '../../services/tmdb.service';
import {colors, MIN_TOUCH_SIZE, radius, typography} from '../../theme';
import {
  getStreamQualityOptions,
  StreamQualityOption,
} from './MovieDownloads';

interface MovieActionButtonsProps {
  movie: MovieDetail;
  isWatchlisted: boolean;
  onToggleWatchlist: () => void;
  onDownloadPress: () => void;
  onWatchNowPress?: (link: DownloadLink) => void;
  isStreamPreparing?: boolean;
  onTrailerPress?: () => void;
}

const ScalePressable: React.FC<{
  onPress?: () => void;
  disabled?: boolean;
  style?: any;
  children: React.ReactNode;
}> = ({onPress, disabled, style, children}) => {
  const scale = useRef(new Animated.Value(1)).current;

  const handlePressIn = () => {
    if (disabled) {
      return;
    }
    Animated.spring(scale, {
      toValue: 0.95,
      useNativeDriver: true,
    }).start();
  };

  const handlePressOut = () => {
    if (disabled) {
      return;
    }
    Animated.spring(scale, {
      toValue: 1,
      friction: 4,
      tension: 40,
      useNativeDriver: true,
    }).start();
  };

  return (
    <TouchableWithoutFeedback
      onPress={disabled ? undefined : onPress}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}>
      <Animated.View style={[{transform: [{scale}]}, style]}>
        {children}
      </Animated.View>
    </TouchableWithoutFeedback>
  );
};

export const MovieActionButtons: React.FC<MovieActionButtonsProps> = ({
  movie,
  isWatchlisted,
  onToggleWatchlist,
  onDownloadPress,
  onWatchNowPress,
  isStreamPreparing = false,
  onTrailerPress,
}) => {
  const [isQualitySheetOpen, setIsQualitySheetOpen] = useState(false);

  const streamOptions = useMemo(
    () => getStreamQualityOptions(movie.downloadLinks),
    [movie.downloadLinks],
  );

  const defaultOptionId = useMemo(() => {
    if (streamOptions.length === 0) {
      return null;
    }
    const recommended =
      streamOptions.find(opt => opt.isRecommended) ||
      streamOptions.find(opt => opt.resolution.startsWith('720p')) ||
      streamOptions.find(opt => opt.resolution.startsWith('1080p')) ||
      streamOptions[0];
    return recommended.id;
  }, [streamOptions]);

  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(
    defaultOptionId,
  );

  useEffect(() => {
    setSelectedOptionId(defaultOptionId);
  }, [defaultOptionId]);

  const activeStreamOption: StreamQualityOption | null = useMemo(() => {
    if (streamOptions.length === 0) {
      return null;
    }
    return (
      streamOptions.find(opt => opt.id === selectedOptionId) ||
      streamOptions[0]
    );
  }, [streamOptions, selectedOptionId]);

  const handleShare = async () => {
    try {
      await Share.share({
        message: `Check out "${movie.title}" on CineApp!\n${movie.url}`,
        title: movie.title,
      });
    } catch (error) {
      console.log('Error sharing:', error);
    }
  };

  const isTrailerLoading = !!movie.enrichmentPending;
  const {activeTrailerKey} = getPrimaryTrailerInfo(movie);
  const hasTrailer = !!activeTrailerKey;

  return (
    <View style={styles.container}>
      {activeStreamOption && onWatchNowPress && (
        <View style={styles.watchRow}>
          <ScalePressable
            onPress={() => onWatchNowPress(activeStreamOption.link)}
            disabled={isStreamPreparing}
            style={[
              styles.watchNowBtn,
              isStreamPreparing && styles.watchNowBtnBusy,
            ]}>
            {isStreamPreparing ? (
              <ActivityIndicator size="small" color={colors.textPrimary} />
            ) : (
              <Icon name="play" size={18} color={colors.textPrimary} />
            )}
            <Text style={styles.watchNowText} numberOfLines={1}>
              {isStreamPreparing
                ? 'Preparing Stream...'
                : activeStreamOption.episodeLabel
                  ? `Watch ${activeStreamOption.episodeLabel}`
                  : 'Watch Now'}
            </Text>
          </ScalePressable>

          <ScalePressable
            onPress={() => setIsQualitySheetOpen(true)}
            style={styles.qualityPillBtn}>
            <Text style={styles.qualityPillText} numberOfLines={1}>
              {activeStreamOption.resolution}
            </Text>
            <Icon
              name="chevron-down"
              size={14}
              color={colors.textSecondary}
            />
          </ScalePressable>
        </View>
      )}

      <View style={styles.primaryRow}>
        <ScalePressable
          onPress={onToggleWatchlist}
          style={[styles.largeButton, styles.outlineButton]}>
          <Icon
            name={isWatchlisted ? 'bookmark' : 'bookmark-outline'}
            size={20}
            color={colors.textPrimary}
            style={styles.btnIconSpacing}
          />
          <Text style={styles.buttonText}>Watchlist</Text>
        </ScalePressable>

        {movie.downloadLinks && movie.downloadLinks.length > 0 && (
          <ScalePressable
            onPress={onDownloadPress}
            style={[styles.largeButton, styles.downloadButton]}>
            <Icon
              name="arrow-down-outline"
              size={20}
              color={colors.accentPrimary}
              style={styles.btnIconSpacing}
            />
            <Text style={styles.downloadButtonText}>Download</Text>
          </ScalePressable>
        )}

        {/* Trailer Button with 3 states */}
        <ScalePressable
          onPress={hasTrailer ? onTrailerPress : undefined}
          disabled={isTrailerLoading || !hasTrailer}
          style={[
            styles.largeButton,
            styles.outlineButton,
            !isTrailerLoading && !hasTrailer && styles.outlineButtonDisabled,
          ]}>
          {isTrailerLoading ? (
            <ActivityIndicator
              size="small"
              color={colors.accentPrimary}
              style={styles.btnIconSpacing}
            />
          ) : (
            <Icon
              name="play-circle-outline"
              size={20}
              color={hasTrailer ? colors.textPrimary : colors.textMeta}
              style={styles.btnIconSpacing}
            />
          )}
          <Text
            style={[
              styles.buttonText,
              !isTrailerLoading && !hasTrailer && {color: colors.textMeta},
            ]}>
            Trailer
          </Text>
        </ScalePressable>

        <ScalePressable
          onPress={handleShare}
          style={[styles.largeButton, styles.outlineButton]}>
          <Icon
            name="share-social-outline"
            size={20}
            color={colors.textPrimary}
            style={styles.btnIconSpacing}
          />
          <Text style={styles.buttonText}>Share</Text>
        </ScalePressable>
      </View>

      {/* Real Scraped Stream Quality Picker */}
      <Modal
        visible={isQualitySheetOpen}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setIsQualitySheetOpen(false)}>
        <TouchableWithoutFeedback onPress={() => setIsQualitySheetOpen(false)}>
          <View style={styles.sheetBackdrop}>
            <TouchableWithoutFeedback>
              <View style={styles.sheetCard}>
                <View style={styles.sheetHeader}>
                  <View>
                    <Text style={styles.sheetTitle}>Stream Quality</Text>
                    <Text style={styles.sheetSubtitle}>
                      Real scraped sources for this title
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => setIsQualitySheetOpen(false)}
                    style={styles.sheetCloseBtn}
                    hitSlop={{top: 7, bottom: 7, left: 7, right: 7}}
                    accessibilityRole="button"
                    accessibilityLabel="Close quality selector">
                    <Icon name="close" size={20} color={colors.textSecondary} />
                  </TouchableOpacity>
                </View>

                <ScrollView
                  style={styles.sheetList}
                  contentContainerStyle={styles.sheetListContent}
                  showsVerticalScrollIndicator={false}>
                  {streamOptions.map(option => {
                    const isSelected = activeStreamOption?.id === option.id;
                    const metaParts = [
                      option.sizeText,
                      ...option.tags.slice(0, 3),
                    ].filter(Boolean);
                    return (
                      <TouchableOpacity
                        key={option.id}
                        activeOpacity={0.8}
                        onPress={() => {
                          setSelectedOptionId(option.id);
                          setIsQualitySheetOpen(false);
                        }}
                        style={[
                          styles.qualityRow,
                          isSelected && styles.qualityRowSelected,
                        ]}>
                        <View style={styles.qualityRowLeft}>
                          <View style={styles.qualityTitleRow}>
                            <Text style={styles.qualityRowTitle}>
                              {option.resolution}
                            </Text>
                            {option.isRecommended && (
                              <View style={styles.recommendedBadge}>
                                <Text style={styles.recommendedBadgeText}>
                                  Best
                                </Text>
                              </View>
                            )}
                          </View>
                          <Text style={styles.qualityRowMeta} numberOfLines={1}>
                            {metaParts.length > 0
                              ? metaParts.join(' · ')
                              : option.link.label || 'Direct Stream'}
                          </Text>
                        </View>

                        <View style={styles.qualityRowRight}>
                          {isSelected && (
                            <Icon
                              name="checkmark-circle"
                              size={20}
                              color={colors.accentPrimary}
                            />
                          )}
                          {onWatchNowPress && (
                            <TouchableOpacity
                              activeOpacity={0.8}
                              onPress={() => {
                                setSelectedOptionId(option.id);
                                setIsQualitySheetOpen(false);
                                onWatchNowPress(option.link);
                              }}
                              style={styles.quickPlayBtn}
                              hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}
                              accessibilityLabel={`Play ${option.resolution}`}>
                              <Icon
                                name="play"
                                size={14}
                                color={colors.textPrimary}
                              />
                            </TouchableOpacity>
                          )}
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 16,
    marginVertical: 14,
    gap: 12,
  },
  watchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  watchNowBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: radius.cardControl,
    backgroundColor: colors.accentPrimarySolid,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  watchNowBtnBusy: {
    opacity: 0.75,
  },
  watchNowText: {
    ...typography.tokens.button,
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  qualityPillBtn: {
    minHeight: 44,
    minWidth: 82,
    paddingHorizontal: 12,
    borderRadius: radius.cardControl,
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  qualityPillText: {
    ...typography.tokens.button,
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  primaryRow: {
    flexDirection: 'row',
    gap: 8,
  },
  largeButton: {
    flex: 1,
    minHeight: 52,
    borderRadius: radius.cardControl,
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
  },
  playButton: {
    backgroundColor: colors.accentPrimarySolid,
  },
  playButtonText: {
    ...typography.tokens.button,
    color: colors.textPrimary,
  },
  downloadButton: {
    backgroundColor: 'transparent',
    borderWidth: 0,
  },
  downloadButtonText: {
    ...typography.tokens.microBadge,
    fontSize: 11,
    color: colors.accentPrimary,
  },
  secondaryRow: {
    flexDirection: 'row',
    gap: 8,
  },
  auxButton: {
    flex: 1,
    minHeight: 42,
    borderRadius: radius.compactControl,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  glassButton: {
    backgroundColor: 'transparent',
    borderWidth: 0,
  },
  outlineButton: {
    backgroundColor: 'transparent',
    borderWidth: 0,
  },
  outlineButtonDisabled: {
    opacity: 0.4,
  },
  buttonText: {
    ...typography.tokens.microBadge,
    fontSize: 11,
    color: colors.textPrimary,
  },
  btnIconSpacing: {
    marginBottom: 4,
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'flex-end',
  },
  sheetCard: {
    backgroundColor: colors.bgSurface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    borderColor: colors.borderSubtle,
    paddingTop: 16,
    paddingBottom: 24,
    paddingHorizontal: 16,
    maxHeight: '65%',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  sheetTitle: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  sheetSubtitle: {
    fontSize: 12,
    color: colors.textMeta,
    marginTop: 2,
  },
  sheetCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.bgSurfaceHover,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetList: {
    maxHeight: 340,
  },
  sheetListContent: {
    gap: 10,
    paddingBottom: 8,
  },
  qualityRow: {
    minHeight: MIN_TOUCH_SIZE,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: radius.cardControl,
    backgroundColor: colors.bgSurfaceHover,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  qualityRowSelected: {
    borderColor: colors.accentPrimary,
    backgroundColor: colors.accentPrimaryBg,
  },
  qualityRowLeft: {
    flex: 1,
    marginRight: 12,
  },
  qualityTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  qualityRowTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  recommendedBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: colors.accentPrimaryBg,
    borderWidth: 1,
    borderColor: colors.accentPrimaryBorder,
  },
  recommendedBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.accentPrimary,
  },
  qualityRowMeta: {
    fontSize: 12,
    color: colors.textMeta,
    marginTop: 3,
  },
  qualityRowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  quickPlayBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.accentPrimarySolid,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
