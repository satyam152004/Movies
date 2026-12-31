import React, {useEffect, useRef} from 'react';
import {
  StyleSheet,
  View,
  Animated,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import {colors, shadows} from '../../theme';
import {AppButton} from '../buttons/AppButton';

interface MovieStickyCTAProps {
  visible: boolean;
  hasWatchLink: boolean;
  onPlayPress?: () => void;
  onDownloadPress?: () => void;
}

export const MovieStickyCTA: React.FC<MovieStickyCTAProps> = ({
  visible,
  hasWatchLink,
  onPlayPress,
  onDownloadPress,
}) => {
  const slideAnim = useRef(new Animated.Value(80)).current;

  useEffect(() => {
    Animated.spring(slideAnim, {
      toValue: visible ? 0 : 80,
      useNativeDriver: true,
      bounciness: 4,
    }).start();
  }, [visible, slideAnim]);

  if (!hasWatchLink) {
    return null;
  }

  return (
    <Animated.View
      style={[
        styles.container,
        {
          transform: [{translateY: slideAnim}],
        },
      ]}>
      <View style={styles.content}>
        <AppButton
          title="Play movie"
          onPress={onPlayPress || (() => {})}
          variant="primary"
          size="lg"
          leftIcon={<Icon name="play" size={18} color={colors.textPrimary} />}
          style={styles.ctaButton}
        />

        {onDownloadPress && (
          <AppButton
            title="Download"
            onPress={onDownloadPress}
            variant="secondary"
            size="lg"
            leftIcon={
              <Icon name="download" size={18} color={colors.textPrimary} />
            }
            accessibilityLabel="Download movie"
            style={styles.ctaButton}
          />
        )}
      </View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 80,
    backgroundColor: colors.bgSurface,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    paddingHorizontal: 16,
    justifyContent: 'center',
    zIndex: 100,
    ...shadows.lg,
  },
  content: {
    flexDirection: 'row',
    gap: 12,
  },
  ctaButton: {
    flex: 1,
    minWidth: 0,
  },
});
