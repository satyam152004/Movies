import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Image,
  TouchableOpacity,
} from 'react-native';
import {colors, radius, typography} from '../../theme';

interface MovieGalleryProps {
  screenshots: string[];
  onScreenshotPress: (index: number) => void;
}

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
          <TouchableOpacity
            key={idx}
            style={styles.card}
            onPress={() => onScreenshotPress(idx)}
            activeOpacity={0.8}>
            <Image
              source={{uri: src}}
              style={styles.image}
              resizeMode="cover"
            />
          </TouchableOpacity>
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
});
