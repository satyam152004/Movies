import React from 'react';
import {View, StyleSheet, Image, Animated, Dimensions} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import Icon from 'react-native-vector-icons/Ionicons';
import {MovieDetail} from '../../data/models';
import {colors} from '../../theme';
import {useRetryableImage} from '../../hooks/useRetryableImage';

const {height: SCREEN_HEIGHT} = Dimensions.get('window');
const HERO_HEIGHT = SCREEN_HEIGHT * 0.5;

interface MovieHeroProps {
  movie: MovieDetail;
  scrollY: Animated.Value;
}

export const MovieHero: React.FC<MovieHeroProps> = ({movie, scrollY}) => {
  const heroUri = movie.backdropUrl || movie.imageUrl;
  const {imageKey, hasValidImage, markFailed} = useRetryableImage(heroUri);

  // Parallax backdrop scale
  const scale = scrollY.interpolate({
    inputRange: [-100, 0, HERO_HEIGHT],
    outputRange: [1.15, 1.08, 1.0],
    extrapolate: 'clamp',
  });

  // Parallax translate
  const translateY = scrollY.interpolate({
    inputRange: [-100, 0, HERO_HEIGHT],
    outputRange: [-20, 0, HERO_HEIGHT * 0.3],
    extrapolate: 'clamp',
  });

  return (
    <View style={styles.heroContainer}>
      {/* Parallax Backdrop Image */}
      <Animated.View
        style={[
          styles.backdropWrapper,
          {
            transform: [{translateY}, {scale}],
          },
        ]}>
        {hasValidImage ? (
          <Image
            key={imageKey}
            source={{uri: heroUri}}
            style={styles.backdropImage}
            resizeMode="cover"
            onError={markFailed}
          />
        ) : (
          <View style={styles.backdropPlaceholder}>
            <Icon
              name="film-outline"
              size={40}
              color={colors.textMutedAccessible}
            />
          </View>
        )}
      </Animated.View>

      {/* Cinematic Layered Gradients */}
      {/* Top Overlay for header contrast */}
      <LinearGradient
        colors={[
          'rgba(9, 9, 11, 0.5)',
          'rgba(9, 9, 11, 0.1)',
          'rgba(9, 9, 11, 0)',
        ]}
        style={styles.gradientTop}
      />
      {/* Bottom Overlay blending to backdrop background */}
      <LinearGradient
        colors={[
          'rgba(9, 9, 11, 0)',
          'rgba(9, 9, 11, 0.4)',
          'rgba(9, 9, 11, 0.85)',
          colors.bgApp,
        ]}
        locations={[0, 0.45, 0.85, 1]}
        style={styles.gradientBottom}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  heroContainer: {
    height: HERO_HEIGHT,
    position: 'relative',
    overflow: 'hidden',
    backgroundColor: colors.bgApp,
  },
  backdropWrapper: {
    ...StyleSheet.absoluteFillObject,
    height: HERO_HEIGHT,
  },
  backdropImage: {
    width: '100%',
    height: '100%',
    opacity: 0.8,
  },
  backdropPlaceholder: {
    width: '100%',
    height: '100%',
    backgroundColor: colors.bgSurfaceHover,
    justifyContent: 'center',
    alignItems: 'center',
  },
  gradientTop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 120,
  },
  gradientBottom: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: HERO_HEIGHT * 0.75,
  },
});
export default MovieHero;
