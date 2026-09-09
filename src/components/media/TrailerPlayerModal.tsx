import React, {useEffect, useCallback, useState} from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  StatusBar,
  SafeAreaView,
  BackHandler,
  Platform,
  ScrollView,
  Share,
  useWindowDimensions,
  NativeModules,
} from 'react-native';
import {WebView} from 'react-native-webview';
import Icon from 'react-native-vector-icons/Ionicons';
import {formatDisplayTitle} from '../../utils/formatDisplayTitle';
import {colors} from '../../theme';

export type ActiveTab = 'home' | 'search' | 'downloads' | 'watchlist' | 'profile';

export interface TrailerPlayerModalProps {
  visible: boolean;
  trailerKey?: string;
  movieTitle: string;
  storyline?: string;
  quality?: string;
  runtime?: number | string;
  channelName?: string;
  isWatchlisted?: boolean;
  activeTab?: ActiveTab;
  onClose: () => void;
  onWatchlistPress?: () => void;
  onDownloadPress?: () => void;
  onSharePress?: () => void;
  onNavigateTab?: (tab: ActiveTab) => void;
}

export const TrailerPlayerModal: React.FC<TrailerPlayerModalProps> = ({
  visible,
  trailerKey,
  movieTitle,
  storyline,
  quality = 'HD',
  runtime,
  channelName,
  isWatchlisted = false,
  activeTab = 'home',
  onClose,
  onWatchlistPress,
  onDownloadPress,
  onSharePress,
  onNavigateTab,
}) => {
  const [isExpanded, setIsExpanded] = useState<boolean>(false);
  const {width, height} = useWindowDimensions();
  const isLandscape = width > height;
  const isFullScreen = isExpanded || isLandscape;

  const handleClose = useCallback(() => {
    if (Platform.OS === 'android' && NativeModules.OrientationModule?.lockToPortrait) {
      NativeModules.OrientationModule.lockToPortrait();
    }
    setIsExpanded(false);
    onClose();
  }, [onClose]);

  const handleToggleLandscape = useCallback(() => {
    if (isFullScreen) {
      if (Platform.OS === 'android' && NativeModules.OrientationModule?.lockToPortrait) {
        NativeModules.OrientationModule.lockToPortrait();
      }
      setIsExpanded(false);
    } else {
      if (Platform.OS === 'android' && NativeModules.OrientationModule?.lockToLandscape) {
        NativeModules.OrientationModule.lockToLandscape();
      }
      setIsExpanded(true);
    }
  }, [isFullScreen]);

  const handleBackPress = useCallback(() => {
    if (visible) {
      if (isFullScreen) {
        handleToggleLandscape();
        return true;
      }
      handleClose();
      return true;
    }
    return false;
  }, [visible, isFullScreen, handleToggleLandscape, handleClose]);

  useEffect(() => {
    if (visible) {
      const backSubscription = BackHandler.addEventListener(
        'hardwareBackPress',
        handleBackPress,
      );
      return () => backSubscription.remove();
    }
  }, [visible, handleBackPress]);

  const handleShare = async () => {
    if (onSharePress) {
      onSharePress();
      return;
    }
    try {
      await Share.share({
        message: `Watch trailer for "${movieTitle}": https://www.youtube.com/watch?v=${trailerKey}`,
        title: movieTitle,
      });
    } catch (error) {
      // ignore share error
    }
  };

  if (!visible || !trailerKey) {
    return null;
  }

  const formattedRuntime = typeof runtime === 'number' 
    ? `${Math.floor(runtime / 60)}:${(runtime % 60).toString().padStart(2, '0')}`
    : (runtime || '2:00');

  const embedHtml = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
      <style>
        * { margin: 0; padding: 0; box-sizing: border-box; background-color: #000000; }
        html, body { width: 100%; height: 100%; overflow: hidden; display: flex; align-items: center; justify-content: center; }
        .video-container { position: relative; width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; }
        iframe { width: 100%; height: 100%; border: none; }
      </style>
    </head>
    <body>
      <div class="video-container">
        <iframe 
          src="https://www.youtube-nocookie.com/embed/${trailerKey}?autoplay=1&playsinline=1&controls=1&rel=0&modestbranding=1&enablejsapi=1" 
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen" 
          allowfullscreen>
        </iframe>
      </div>
    </body>
    </html>
  `;

  return (
    <Modal
      visible={visible}
      animationType="fade"
      statusBarTranslucent={true}
      transparent={false}
      onRequestClose={handleBackPress}>
      <StatusBar
        barStyle="light-content"
        backgroundColor="#090C10"
        translucent={true}
        hidden={isLandscape}
        animated={true}
      />
      <SafeAreaView style={styles.container}>
        {/* Top Header */}
        {!isLandscape && (
          <View style={styles.header}>
            <TouchableOpacity
              style={styles.headerIconBtn}
              onPress={handleClose}
              activeOpacity={0.7}
              accessibilityLabel="Back button">
              <Icon name="chevron-back" size={20} color="#FFFFFF" />
            </TouchableOpacity>

            <View style={styles.headerTitleWrapper}>
              <Text style={styles.headerMovieTitle} numberOfLines={1}>
                {formatDisplayTitle(movieTitle)}
              </Text>
              <Text style={styles.headerSubtitle}>Official Trailer</Text>
            </View>

            <TouchableOpacity
              style={styles.headerIconBtn}
              onPress={handleToggleLandscape}
              activeOpacity={0.7}
              accessibilityLabel="Toggle fullscreen mode">
              <Icon
                name={isExpanded ? 'contract-outline' : 'expand-outline'}
                size={18}
                color="#FFFFFF"
              />
            </TouchableOpacity>
          </View>
        )}

        {/* Video Player Section */}
        <View style={[styles.playerContainer, isFullScreen && styles.playerExpanded]}>
          <WebView
            style={styles.webView}
            source={{html: embedHtml, baseUrl: 'https://www.youtube-nocookie.com'}}
            javaScriptEnabled={true}
            domStorageEnabled={true}
            allowsInlineMediaPlayback={true}
            allowsFullscreenVideo={true}
            mediaPlaybackRequiresUserAction={false}
            originWhitelist={['*']}
            onShouldStartLoadWithRequest={request => {
              const url = request.url;
              if (
                url.startsWith('about:blank') ||
                url.startsWith('data:') ||
                url.includes('youtube-nocookie.com') ||
                url.includes('youtube.com') ||
                url.includes('googlevideo.com') ||
                url.includes('ytimg.com')
              ) {
                return true;
              }
              return false;
            }}
          />
        </View>

        {/* Details Section (Directly shown on background without card wrapper) */}
        {!isFullScreen && (
          <ScrollView
            style={styles.detailsScrollView}
            contentContainerStyle={styles.detailsContent}
            showsVerticalScrollIndicator={false}>
            {/* Title & Subtitle */}
            <Text style={styles.cardTitle}>{formatDisplayTitle(movieTitle)}</Text>
            <Text style={styles.cardSubtitle}>Official Trailer</Text>

            {/* Chips / Badges Row */}
            <View style={styles.chipsRow}>
              <View style={styles.chip}>
                <Text style={styles.chipText}>{quality}</Text>
              </View>
              <View style={styles.chip}>
                <Text style={styles.chipText}>{formattedRuntime}</Text>
              </View>
              <View style={styles.chip}>
                <Text style={styles.chipText}>{channelName || 'Official'}</Text>
              </View>
            </View>

            {/* Synopsis / Storyline */}
            <Text style={styles.storylineText}>
              {storyline ||
                `A heartwarming journey of love, culture and new beginnings in ${formatDisplayTitle(
                  movieTitle,
                )}.`}
            </Text>

            {/* Action Buttons Row */}
            <View style={styles.actionButtonsRow}>
              <TouchableOpacity
                style={styles.actionBtn}
                onPress={onWatchlistPress}
                activeOpacity={0.7}>
                <Icon
                  name={isWatchlisted ? 'bookmark' : 'bookmark-outline'}
                  size={20}
                  color={isWatchlisted ? colors.primary : '#FFFFFF'}
                />
                <Text
                  style={[
                    styles.actionLabel,
                    isWatchlisted && styles.actionLabelActive,
                  ]}>
                  Watchlist
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.actionBtn}
                onPress={onDownloadPress}
                activeOpacity={0.7}>
                <Icon name="arrow-down-outline" size={20} color="#FFFFFF" />
                <Text style={styles.actionLabel}>Download</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.actionBtn}
                onPress={handleShare}
                activeOpacity={0.7}>
                <Icon name="share-social-outline" size={20} color="#FFFFFF" />
                <Text style={styles.actionLabel}>Share</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        )}

        {/* Floating Back Button in Landscape Mode */}
        {isLandscape && (
          <TouchableOpacity
            style={styles.floatingBackBtn}
            onPress={handleToggleLandscape}
            activeOpacity={0.7}
            accessibilityLabel="Exit landscape mode">
            <Icon name="chevron-back" size={20} color="#FFFFFF" />
          </TouchableOpacity>
        )}

        {/* Bottom Tab Navigation Bar */}
        {!isFullScreen && (
          <View style={styles.bottomTabBar}>
            {(
              ['home', 'search', 'downloads', 'watchlist', 'profile'] as ActiveTab[]
            ).map(tab => {
              const isActive = activeTab === tab;
              return (
                <TouchableOpacity
                  key={tab}
                  style={styles.tabItem}
                  onPress={() => {
                    if (tab === 'downloads') {
                      // Open download sheet directly over the trailer, no redirect
                      if (onDownloadPress) {
                        onDownloadPress();
                      }
                      return;
                    }
                    onClose();
                    if (onNavigateTab) {
                      onNavigateTab(tab);
                    }
                  }}
                  activeOpacity={0.85}>
                  <View
                    style={[
                      styles.iconContainer,
                      isActive && styles.iconContainerActive,
                    ]}>
                    <Icon
                      name={
                        tab === 'home'
                          ? isActive
                            ? 'home'
                            : 'home-outline'
                          : tab === 'search'
                          ? isActive
                            ? 'search'
                            : 'search-outline'
                          : tab === 'downloads'
                          ? isActive
                            ? 'arrow-down'
                            : 'arrow-down-outline'
                          : tab === 'watchlist'
                          ? isActive
                            ? 'bookmark'
                            : 'bookmark-outline'
                          : isActive
                          ? 'person'
                          : 'person-outline'
                      }
                      size={22}
                      color={isActive ? colors.white : 'rgba(255, 255, 255, 0.6)'}
                    />
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#090C10',
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 24) : 0,
  },
  header: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
  },
  headerIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitleWrapper: {
    flex: 1,
    paddingHorizontal: 12,
  },
  headerMovieTitle: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  headerSubtitle: {
    color: 'rgba(255, 255, 255, 0.5)',
    fontSize: 11,
    fontWeight: '500',
    marginTop: 1,
  },
  playerContainer: {
    width: '100%',
    aspectRatio: 16 / 9,
    backgroundColor: '#000000',
  },
  playerExpanded: {
    flex: 1,
    aspectRatio: undefined,
  },
  webView: {
    flex: 1,
    backgroundColor: '#000000',
  },
  detailsScrollView: {
    flex: 1,
  },
  detailsContent: {
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 110,
  },
  cardTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 2,
  },
  cardSubtitle: {
    color: 'rgba(255, 255, 255, 0.5)',
    fontSize: 12,
    marginBottom: 14,
  },
  chipsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 16,
  },
  chip: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 14,
  },
  chipText: {
    color: 'rgba(255, 255, 255, 0.75)',
    fontSize: 11,
    fontWeight: '600',
  },
  storylineText: {
    color: 'rgba(255, 255, 255, 0.7)',
    fontSize: 13.5,
    lineHeight: 20,
    marginBottom: 22,
  },
  actionButtonsRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.08)',
  },
  actionBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  actionLabel: {
    color: 'rgba(255, 255, 255, 0.75)',
    fontSize: 11,
    fontWeight: '500',
    marginTop: 4,
  },
  actionLabelActive: {
    color: colors.primary,
  },
  bottomTabBar: {
    position: 'absolute',
    bottom: Platform.OS === 'ios' ? 28 : 20,
    left: 24,
    right: 24,
    height: 68,
    borderRadius: 34,
    backgroundColor: 'rgba(23, 23, 28, 0.92)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 8,
    shadowColor: '#000000',
    shadowOffset: {width: 0, height: 8},
    shadowOpacity: 0.45,
    shadowRadius: 16,
    elevation: 8,
  },
  tabItem: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  iconContainer: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  iconContainerActive: {
    backgroundColor: colors.primary,
    borderRadius: 24,
  },
  floatingBackBtn: {
    position: 'absolute',
    top: 16,
    left: 16,
    zIndex: 10,
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
  },
});

