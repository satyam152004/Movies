import React from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
  TouchableOpacity,
  ImageStyle,
  Dimensions,
} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import Icon from 'react-native-vector-icons/Ionicons';
import {colors, radius, spacing, typography} from '../../theme';
import {AppButton} from '../buttons/AppButton';
import {useRetryableImage} from '../../hooks/useRetryableImage';

const {height: SCREEN_HEIGHT} = Dimensions.get('window');
export const HERO_HEIGHT = Math.min(Math.max(SCREEN_HEIGHT * 0.58, 450), 550);

interface HeroBannerProps {
  title: string;
  imageUrl?: string;
  backdropUrl?: string;
  year?: string;
  rating?: number;
  resolution?: string;
  isDualAudio?: boolean;
  onPlayPress?: () => void;
  onWatchNowPress?: () => void;
  onTrailerPress?: () => void;
  onInfoPress?: () => void;
  isWatchlisted?: boolean;
  onWatchlistPress?: () => void;
  isTrailerLoading?: boolean;
  imageRetryNonce?: number;
}

export const HeroBanner: React.FC<HeroBannerProps> = ({
  title,
  imageUrl,
  backdropUrl,
  year,
  rating,
  resolution,
  isDualAudio,
  onPlayPress,
  onWatchNowPress,
  onTrailerPress,
  onInfoPress,
  isWatchlisted = false,
  onWatchlistPress,
  isTrailerLoading = false,
  imageRetryNonce = 0,
}) => {
  const displayImage = backdropUrl || imageUrl;
  const {
    imageKey,
    hasValidImage,
    markFailed,
  } = useRetryableImage(displayImage, imageRetryNonce);
  const displayRes = resolution
    ? resolution.toLowerCase() === '2160p' || resolution.toLowerCase() === '4k'
      ? '4K'
      : resolution.toUpperCase()
    : undefined;

  return (
    <View style={styles.container}>
      {hasValidImage ? (
        <Image
          key={imageKey}
          source={{uri: displayImage}}
          style={styles.image as ImageStyle}
          resizeMode="cover"
          accessibilityLabel={`${title} banner`}
          onError={markFailed}
        />
      ) : (
        <View style={[styles.image, styles.fallback]}>
          <Icon
            name="film-outline"
            size={40}
            color={colors.textMutedAccessible}
          />
        </View>
      )}
      <LinearGradient
        pointerEvents="none"
        colors={[
          'rgba(9, 9, 11, 0.4)',
          'rgba(9, 9, 11, 0.1)',
          'rgba(9, 9, 11, 0.65)',
          colors.bgApp,
        ]}
        locations={[0, 0.3, 0.75, 1]}
        style={styles.gradientOverlay}
      />

      <View style={styles.details}>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>FEATURED</Text>
        </View>

        <Text style={styles.title} numberOfLines={2}>
          {title}
        </Text>

        <View style={styles.metadataRow}>
          {year && <Text style={styles.metaText}>{year}</Text>}

          {rating !== undefined && rating > 0 && (
            <View style={styles.ratingBadge}>
              <Icon
                name="star"
                size={11}
                color={colors.statusWarning}
                style={styles.starIcon}
              />
              <Text style={styles.ratingText}>{rating.toFixed(1)}</Text>
            </View>
          )}

          {displayRes && (
            <View style={styles.resolutionBadge}>
              <Text style={styles.resolutionText}>{displayRes}</Text>
            </View>
          )}

          {isDualAudio && (
            <View style={styles.dualBadge}>
              <Text style={styles.dualText}>Dual Audio</Text>
            </View>
          )}
        </View>

        <View style={styles.actions}>
          {(onWatchNowPress || onPlayPress || onTrailerPress) && (
            <AppButton
              title="Watch Now"
              onPress={onWatchNowPress || onPlayPress || onTrailerPress!}
              variant="primary"
              size="md"
              loading={isTrailerLoading}
              accessibilityLabel={`Watch ${title} now`}
              leftIcon={
                <Icon name="play" size={18} color={colors.textPrimary} />
              }
              style={styles.heroActionBtn}
            />
          )}
          {onInfoPress && (
            <AppButton
              title="More info"
              onPress={onInfoPress}
              variant="secondary"
              size="md"
              accessibilityLabel={`More info about ${title}`}
              leftIcon={
                <Icon
                  name="information-circle-outline"
                  size={18}
                  color={colors.textPrimary}
                />
              }
              style={styles.heroActionBtn}
            />
          )}
          {onWatchlistPress && (
            <TouchableOpacity
              style={[
                styles.watchlistBtn,
                isWatchlisted && styles.watchlistBtnActive,
              ]}
              onPress={onWatchlistPress}
              activeOpacity={0.85}
              hitSlop={{top: 4, bottom: 4, left: 4, right: 4}}
              accessibilityRole="button"
              accessibilityState={{selected: isWatchlisted}}
              accessibilityLabel={
                isWatchlisted ? 'Remove from watchlist' : 'Add to watchlist'
              }>
              <Icon
                name={isWatchlisted ? 'bookmark' : 'bookmark-outline'}
                size={20}
                color={isWatchlisted ? colors.accentPrimary : colors.textPrimary}
              />
            </TouchableOpacity>
          )}
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    height: HERO_HEIGHT,
    width: '100%',
    position: 'relative',
    backgroundColor: colors.bgApp,
  },
  image: {
    width: '100%',
    height: '100%',
  },
  fallback: {
    backgroundColor: colors.bgSurfaceHover,
    justifyContent: 'center',
    alignItems: 'center',
  },
  gradientOverlay: {
    ...StyleSheet.absoluteFillObject,
  },
  details: {
    position: 'absolute',
    bottom: 20,
    left: spacing.md,
    right: spacing.md,
    gap: spacing.sm,
  },
  badge: {
    backgroundColor: colors.accentPrimaryBg,
    borderWidth: 1,
    borderColor: colors.accentPrimaryBorder,
    alignSelf: 'flex-start',
    borderRadius: radius.xs + 2,
    paddingVertical: 3,
    paddingHorizontal: 8,
  },
  badgeText: {
    ...typography.tokens.sectionLabel,
    color: colors.accentPrimary,
  },
  title: {
    ...typography.tokens.display,
    color: colors.textPrimary,
    textShadowColor: 'rgba(9, 9, 11, 0.7)',
    textShadowOffset: {width: 0, height: 1},
    textShadowRadius: 4,
  },
  metadataRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginVertical: 2,
  },
  metaText: {
    ...typography.tokens.metaMedium,
    color: colors.textMeta,
  },
  ratingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.statusWarningBg,
    borderWidth: 1,
    borderColor: colors.statusWarningBorder,
    borderRadius: radius.xs,
    paddingVertical: 2,
    paddingHorizontal: 6,
  },
  starIcon: {
    marginRight: 3,
  },
  ratingText: {
    ...typography.tokens.microBadge,
    color: colors.statusWarning,
  },
  resolutionBadge: {
    backgroundColor: colors.bgSurfaceHover,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: radius.xs,
    paddingVertical: 2,
    paddingHorizontal: 6,
  },
  resolutionText: {
    ...typography.tokens.microBadge,
    color: colors.textMeta,
  },
  dualBadge: {
    backgroundColor: colors.statusSuccessBg,
    borderWidth: 1,
    borderColor: colors.statusSuccessBorder,
    borderRadius: radius.xs,
    paddingVertical: 2,
    paddingHorizontal: 6,
  },
  dualText: {
    ...typography.tokens.microBadge,
    color: colors.statusSuccess,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.compact,
    marginTop: spacing.sm,
  },
  heroActionBtn: {
    flex: 1,
    minWidth: 0,
  },
  watchlistBtn: {
    width: 44,
    height: 44,
    borderRadius: radius.cardControl,
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    justifyContent: 'center',
    alignItems: 'center',
  },
  watchlistBtnActive: {
    borderColor: colors.accentPrimary,
  },
});
