import React from 'react';
import {
  View,
  Image,
  StyleSheet,
  ImageStyle,
  ViewStyle,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import {colors, radius} from '../../theme';

interface PosterProps {
  url?: string;
  style?: ViewStyle;
  imageStyle?: ImageStyle;
}

export const Poster: React.FC<PosterProps> = ({url, style, imageStyle}) => {
  return (
    <View style={[styles.container, style]}>
      {url ? (
        <Image
          source={{uri: url}}
          style={[styles.image, imageStyle]}
          resizeMode="cover"
        />
      ) : (
        <View style={styles.fallback}>
          <Icon
            name="film-outline"
            size={24}
            color={colors.textMutedAccessible}
          />
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.bgSurfaceHover,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    overflow: 'hidden',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  fallback: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
