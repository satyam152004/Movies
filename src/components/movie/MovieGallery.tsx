import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Image,
  TouchableOpacity,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import {colors, radius, typography} from '../../theme';
import {useRetryableImage} from '../../hooks/useRetryableImage';

interface MovieGalleryProps {
  screenshots: string[];
  onScreenshotPress: (index: number) => void;
}

const GalleryThumb: React.FC<{
  src: string;
  index: number;
  onPress: () => void;
}> = ({src, index, onPress}) => {
  const {imageKey, hasValidImage, markFailed} = useRetryableImage(src);

  return (
    <TouchableOpacity
      style={styles.card}
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={`View screenshot ${index + 1}`}>
      {hasValidImage ? (
        <Image
          key={imageKey}
          source={{uri: src}}
          style={styles.image}
          resizeMode="cover"
          onError={markFailed}
        />
      ) : (
        <View style={styles.fallback}>
          <Icon
            name="image-outline"
            size={24}
            color={colors.textMutedAccessible}
          />
        </View>
      )}
    </TouchableOpacity>
  );
};

export const MovieGallery: React.FC<MovieGalleryProps> = ({
  screenshots,
  onScreenshotPress,
}) => {
  if (!screenshots || screenshots.length === 0) {
    return null;
  }

  return (
    <View style={styles.container}>
      <Text style={styles.sectionTitle}>Screenshots</Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}>
        {screenshots.map((src, idx) => (
          <GalleryThumb
            key={idx}
            src={src}
            index={idx}
            onPress={() => onScreenshotPress(idx)}
          />
        ))}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginVertical: 16,
  },
  sectionTitle: {
    ...typography.tokens.sectionLabel,
    color: colors.textMuted,
    paddingHorizontal: 16,
    marginBottom: 12,
  },
  scrollContent: {
    paddingHorizontal: 16,
    gap: 10,
  },
  card: {
    width: 160,
    height: 90,
    borderRadius: radius.compactControl,
    overflow: 'hidden',
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  image: {
    width: '100%',
    height: '100%',
  },
  fallback: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.bgSurfaceHover,
  },
});
