import React from 'react';
import {
  Text,
  View,
  StyleSheet,
  Image,
  TouchableOpacity,
  ImageStyle,
} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import Icon from 'react-native-vector-icons/Ionicons';
import {CatalogItem} from '../../data/models';
import {colors, radius, typography} from '../../theme';
import {formatDisplayTitle} from '../../utils/formatDisplayTitle';
import {useRetryableImage} from '../../hooks/useRetryableImage';

interface MovieCardProps {
  item: CatalogItem;
  onPress: () => void;
  width?: number;
  rating?: number;
  onWatchlistPress?: () => void;
  isWatchlisted?: boolean;
  rank?: number;
  imageRetryNonce?: number;
}

export const MovieCard: React.FC<MovieCardProps> = React.memo(
  ({
    item,
    onPress,
    width,
    rating,
    onWatchlistPress,
    isWatchlisted,
    rank,
    imageRetryNonce = 0,
  }) => {
    const {
      imageKey,
      hasValidImage,
      markFailed,
    } = useRetryableImage(item.imageUrl, imageRetryNonce);
    const displayTitle = formatDisplayTitle(item.title).trim();
    const effectiveRating =
      rating !== undefined && rating > 0 ? rating : item.rating;
    const upperRes = item.resolution ? item.resolution.toUpperCase() : 'HD';
    const displayRes =
      upperRes === '2160P'
        ? '4K'
        : upperRes === '1080P'
        ? '1080p'
        : upperRes === '720P'
        ? '720p'
        : upperRes === '480P'
        ? '480p'
        : upperRes;

    return (
      <TouchableOpacity
        style={[styles.card, width ? {width} : styles.defaultWidth]}
        onPress={onPress}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel={displayTitle}>
        <View style={styles.imageWrapper}>
          {hasValidImage ? (
            <Image
              key={imageKey}
              source={{uri: item.imageUrl}}
              style={styles.poster as ImageStyle}
              resizeMode="cover"
              onError={markFailed}
            />
          ) : (
            <View style={styles.posterFallback}>
              <Icon
                name="film-outline"
                size={26}
                color={colors.textMutedAccessible}
              />
            </View>
          )}

          {onWatchlistPress && (
            <TouchableOpacity
              style={styles.watchlistCardBtn}
              onPress={onWatchlistPress}
              activeOpacity={0.7}
              hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}
              accessibilityRole="button"
              accessibilityLabel={
                isWatchlisted
                  ? `Remove ${displayTitle} from watchlist`
                  : `Add ${displayTitle} to watchlist`
              }>
              <Icon
                name={isWatchlisted ? 'bookmark' : 'bookmark-outline'}
                size={15}
                color={isWatchlisted ? colors.accentPrimary : colors.textPrimary}
              />
            </TouchableOpacity>
          )}

          {rank !== undefined && (
            <View style={styles.rankBadge}>
              <Text style={styles.rankBadgeText}>{rank}</Text>
            </View>
          )}

          <View style={[styles.badgeRow, rank !== undefined && styles.badgeRowWithRank]}>
            {effectiveRating !== undefined && effectiveRating > 0 && (
              <View style={[styles.badgeItem, styles.badgeRating]}>
                <Icon
                  name="star"
                  size={10}
                  color={colors.statusWarning}
                  style={styles.ratingIcon}
                />
                <Text style={styles.ratingText}>
                  {effectiveRating.toFixed(1)}
                </Text>
              </View>
            )}
          </View>

          <LinearGradient
            pointerEvents="none"
            colors={[
              'rgba(9, 9, 11, 0)',
              'rgba(9, 9, 11, 0.45)',
              colors.bgApp,
            ]}
            locations={[0, 0.45, 1]}
            style={styles.gradientOverlay}
          />

          <View style={styles.cardInfo}>
            <Text style={styles.cardTitle} numberOfLines={1}>
              {displayTitle}
            </Text>
            <Text style={styles.cardSubtitle} numberOfLines={1}>
              {item.year ? `${item.year} · ` : ''}
              {displayRes}
              {item.isDualAudio ? ' · Dual' : ''}
            </Text>
          </View>
        </View>
      </TouchableOpacity>
    );
  },
);

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.bgSurface,
    borderRadius: radius.card,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  defaultWidth: {
    width: '100%',
  },
  imageWrapper: {
    width: '100%',
    aspectRatio: 2 / 3,
    backgroundColor: colors.bgSurfaceHover,
    position: 'relative',
  },
  poster: {
    width: '100%',
    height: '100%',
  },
  posterFallback: {
    width: '100%',
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.bgSurfaceHover,
  },
  badgeRow: {
    position: 'absolute',
    top: 6,
    left: 6,
    right: 36,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    zIndex: 5,
  },
  badgeRowWithRank: {
    left: 34,
  },
  rankBadge: {
    position: 'absolute',
    top: 6,
    left: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.bgApp,
    borderWidth: 1,
    borderColor: colors.accentPrimary,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
  },
  rankBadgeText: {
    ...typography.tokens.microBadge,
    color: colors.textPrimary,
  },
  badgeItem: {
    paddingVertical: 2,
    paddingHorizontal: 5,
    borderRadius: radius.xs,
    borderWidth: 1,
  },
  badgeNeutral: {
    backgroundColor: colors.bgSurfaceHover,
    borderColor: colors.borderSubtle,
  },
  badgeText: {
    ...typography.tokens.microBadge,
    color: colors.textPrimary,
  },
  badge4K: {
    backgroundColor: colors.accentPrimaryBg,
    borderColor: colors.accentPrimaryBorder,
  },
  badge4KText: {
    ...typography.tokens.microBadge,
    color: colors.textPrimary,
  },
  badgeDual: {
    backgroundColor: colors.statusSuccessBg,
    borderColor: colors.statusSuccessBorder,
  },
  badgeDualText: {
    ...typography.tokens.microBadge,
    color: colors.statusSuccess,
  },
  badgeRating: {
    backgroundColor: 'rgba(16, 18, 23, 0.88)',
    borderColor: colors.statusWarningBorder,
    flexDirection: 'row',
    alignItems: 'center',
  },
  ratingIcon: {
    marginRight: 2,
  },
  ratingText: {
    ...typography.tokens.microBadge,
    color: colors.statusWarning,
  },
  gradientOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '60%',
    zIndex: 2,
  },
  cardInfo: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    padding: 8,
    gap: 2,
    zIndex: 3,
  },
  cardTitle: {
    ...typography.getInterFontStyle('700'),
    fontSize: 12,
    lineHeight: 16,
    color: colors.textPrimary,
  },
  cardSubtitle: {
    ...typography.getInterFontStyle('500', {tabularNums: true}),
    fontSize: 10,
    lineHeight: 13,
    color: colors.textMeta,
  },
  watchlistCardBtn: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(16, 18, 23, 0.85)',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
  },
});
