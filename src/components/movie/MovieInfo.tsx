import React, {useState} from 'react';
import {
  View,
  Text,
  StyleSheet,
  Image,
  TouchableOpacity,
  LayoutAnimation,
  Platform,
  UIManager,
} from 'react-native';
import {movieStyles} from './styles';
import {colors, radius, shadows, typography} from '../../theme';
import {MovieDetail} from '../../data/models';
import {MovieMetadata} from './MovieMetadata';
import {formatDisplayTitle} from '../../utils/formatDisplayTitle';
import {
  sanitizeStoryline,
  isValidStoryline,
} from '../../services/detail.parser';
import {useRetryableImage} from '../../hooks/useRetryableImage';

if (
  Platform.OS === 'android' &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

interface MovieInfoProps {
  movie: MovieDetail;
  onPosterPress: () => void;
  actionSlot?: React.ReactNode;
}

export const MovieInfo: React.FC<MovieInfoProps> = ({
  movie,
  onPosterPress,
  actionSlot,
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const {imageKey, hasValidImage, markFailed} = useRetryableImage(
    movie.imageUrl,
  );

  const toggleExpand = () => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setIsExpanded(!isExpanded);
  };

  const displayTitle = formatDisplayTitle(movie.title);
  const cleanStory = movie.storyline ? sanitizeStoryline(movie.storyline) : '';
  const displayStory = isValidStoryline(cleanStory, movie.title)
    ? cleanStory
    : '';

  return (
    <View style={styles.container}>
      {/* Poster & Title Row */}
      <View style={styles.heroContentRow}>
        {/* Outer shadow wrapper (no overflow: hidden so iOS shadows render cleanly) */}
        <View style={styles.posterShadowWrapper}>
          <TouchableOpacity
            style={styles.posterWrapper}
            onPress={onPosterPress}
            activeOpacity={0.9}>
            {hasValidImage ? (
              <Image
                key={imageKey}
                source={{uri: movie.imageUrl}}
                style={styles.posterImage}
                resizeMode="cover"
                accessibilityLabel={`${displayTitle} poster`}
                onError={markFailed}
              />
            ) : (
              <View style={styles.posterPlaceholder}>
                <Text style={styles.posterPlaceholderText}>🎬</Text>
              </View>
            )}
          </TouchableOpacity>
        </View>

        {/* Title and main metadata */}
        <View style={styles.metaContainer}>
          <Text style={styles.title} numberOfLines={3}>
            {displayTitle}
          </Text>

          {movie.language ? (
            <Text style={styles.languages} numberOfLines={1}>
              {movie.language}
            </Text>
          ) : null}

          {movie.director ? (
            <Text style={styles.director} numberOfLines={1}>
              Director: <Text style={styles.boldText}>{movie.director}</Text>
            </Text>
          ) : null}
        </View>
      </View>

      {/* Premium Pill Metadata Grid */}
      <MovieMetadata movie={movie} />

      {/* Action Buttons (Watch Now, Quality, Watchlist, Download, Trailer, Share) */}
      {actionSlot ? <View style={styles.actionSlotWrap}>{actionSlot}</View> : null}

      {/* Expandable Storyline */}
      {displayStory ? (
        <View style={styles.storyContainer}>
          <Text style={movieStyles.sectionTitle}>Storyline</Text>
          <Text
            style={styles.storyText}
            numberOfLines={isExpanded ? undefined : 4}>
            {displayStory}
          </Text>
          <TouchableOpacity
            onPress={toggleExpand}
            style={styles.readMoreBtn}
            activeOpacity={0.7}>
            <Text style={styles.readMoreText}>
              {isExpanded ? 'Read less ▲' : 'Read more ▼'}
            </Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  actionSlotWrap: {
    marginHorizontal: -16,
  },
  container: {
    paddingHorizontal: 16,
    marginTop: -80,
    zIndex: 2,
  },
  heroContentRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  posterShadowWrapper: {
    borderRadius: radius.cardControl,
    ...shadows.lg,
  },
  posterWrapper: {
    width: 110,
    height: 165,
    borderRadius: radius.cardControl,
    overflow: 'hidden',
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  posterImage: {
    width: '100%',
    height: '100%',
  },
  posterPlaceholder: {
    width: '100%',
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.bgSurfaceHover,
  },
  posterPlaceholderText: {
    fontSize: 28,
  },
  metaContainer: {
    flex: 1,
    marginLeft: 16,
    paddingBottom: 6,
  },
  title: {
    ...typography.tokens.pageTitle,
    color: colors.textPrimary,
    marginBottom: 6,
    textShadowColor: 'rgba(9, 9, 11, 0.7)',
    textShadowOffset: {width: 0, height: 1},
    textShadowRadius: 3,
  },
  languages: {
    ...typography.tokens.metaMedium,
    color: colors.textMeta,
    marginBottom: 4,
  },
  director: {
    ...typography.tokens.meta,
    color: colors.textMeta,
  },
  boldText: {
    ...typography.getInterFontStyle('600'),
    color: colors.textPrimary,
  },
  storyContainer: {
    marginTop: 24,
  },
  storyText: {
    ...typography.tokens.body,
    color: colors.textMeta,
  },
  readMoreBtn: {
    alignSelf: 'flex-start',
    paddingVertical: 6,
    marginTop: 4,
  },
  readMoreText: {
    ...typography.tokens.button,
    color: colors.accentPrimary,
  },
});
