import React, {useState, useRef, useCallback, useEffect, useMemo} from 'react';
import {
  StyleSheet,
  View,
  Animated,
  Modal,
  TouchableOpacity,
  Text,
  SafeAreaView,
  ActivityIndicator,
  Linking,
  StatusBar,
  Platform,
  Share,
  FlatList,
  Dimensions,
  Image,
} from 'react-native';
import {WebView} from 'react-native-webview';
import Icon from 'react-native-vector-icons/Ionicons';
import LinearGradient from 'react-native-linear-gradient';
import {CacheStorage} from '../services/storage/cache.storage';

const {width: SCREEN_WIDTH} = Dimensions.get('window');

import {colors, MIN_TOUCH_SIZE, radius, spacing, typography, layout} from '../theme';
import {MovieHero} from '../components/movie/MovieHero';
import {MovieInfo} from '../components/movie/MovieInfo';
import {MovieActionButtons} from '../components/movie/MovieActionButtons';
import {MovieCast} from '../components/movie/MovieCast';
import {MovieCrew} from '../components/movie/MovieCrew';
import {
  getStreamQualityOptions,
  MovieDownloads,
} from '../components/movie/MovieDownloads';
import {MovieGallery} from '../components/movie/MovieGallery';
import {MovieRecommendations} from '../components/movie/MovieRecommendations';
import {MovieSkeleton} from '../components/movie/MovieSkeleton';
import {TrailerPlayerModal, ActiveTab} from '../components/media/TrailerPlayerModal';
import {MovieStreamModal} from '../components/media/MovieStreamModal';

import {MovieDetail, DownloadLink, CatalogItem} from '../data/models';
import {ScraperService} from '../services/scraper.service';
import {getPrimaryTrailerInfo} from '../services/tmdb.service';
import {
  DownloadPreparationService,
  DownloadPrepState,
  supportsByteRange,
} from '../services/downloadPreparation.service';
import {formatDisplayTitle} from '../utils/formatDisplayTitle';
import {BackButton} from '../components/navigation/BackButton';

interface MovieDetailsScreenProps {
  movie: MovieDetail & { loadError?: string };
  onBack: () => void;
  onStartDownload: (
    title: string,
    size: string,
    url: string,
    imageUrl?: string,
    moviePageUrl?: string,
    resolution?: string,
  ) => void;
  isWatchlisted?: boolean;
  onToggleWatchlist?: () => void;
  isLoading?: boolean;
  onSelectItem?: (item: CatalogItem) => void;
  onRetryLoad?: () => void;
  childBackHandlerRef?: React.MutableRefObject<(() => boolean) | null>;
  activeTab?: ActiveTab;
  onNavigateTab?: (tab: ActiveTab) => void;
  autoPlayStream?: boolean;
  onAutoPlayHandled?: () => void;
}

export const MovieDetailsScreen: React.FC<MovieDetailsScreenProps> = ({
  movie,
  onBack,
  onStartDownload,
  isWatchlisted = false,
  onToggleWatchlist,
  isLoading = false,
  onSelectItem,
  onRetryLoad,
  childBackHandlerRef,
  activeTab,
  onNavigateTab,
  autoPlayStream = false,
  onAutoPlayHandled,
}) => {
  // Scraper State Preservation & Downloads Visibility
  const [isDownloadsVisible, setIsDownloadsVisible] = useState<boolean>(false);
  const [streamState, setStreamState] = useState<{
    url: string | null;
    title: string;
    subtitle?: string;
    sourceLink?: DownloadLink;
  } | null>(null);
  const [qualitySwitchFailedNonce, setQualitySwitchFailedNonce] = useState(0);
  const qualitySwitchNonceRef = useRef(0);
  const latestPlayerTimeRef = useRef(0);
  const [prepState, setPrepState] = useState<DownloadPrepState>(() =>
    DownloadPreparationService.getInstance().getState(),
  );

  useEffect(() => {
    const prep = DownloadPreparationService.getInstance();
    const unsub = prep.subscribe(setPrepState);
    return () => {
      unsub();
      if (prep.getState().isPreparing) {
        prep.minimizeToBackground();
      }
    };
  }, []);

  const isThisMoviePrep = prepState.movie?.url === movie.url;

  // If a background quality switch fails while another quality is playing,
  // keep the current stream playing and trigger the brief failure notice.
  useEffect(() => {
    if (
      isThisMoviePrep &&
      prepState.mode === 'stream' &&
      prepState.error &&
      streamState?.url
    ) {
      setQualitySwitchFailedNonce(n => n + 1);
      DownloadPreparationService.getInstance().clearError();
    }
  }, [isThisMoviePrep, prepState.mode, prepState.error, streamState?.url]);
  const isAnyResolving = prepState.isPreparing;
  const resolvingUrl = isThisMoviePrep ? prepState.resolvingUrl : null;
  const resolvingMirrorUrl = isThisMoviePrep
    ? prepState.resolvingMirrorUrl
    : null;
  const resolvingFinalUrl = isThisMoviePrep
    ? prepState.resolvingFinalUrl
    : null;
  const resolvingServerUrl = isThisMoviePrep
    ? prepState.resolvingServerUrl
    : null;
  const downloadError = isThisMoviePrep ? prepState.error : null;
  const blockedBrowserUrl = isThisMoviePrep
    ? prepState.blockedBrowserUrl
    : null;
  const lastSelectedLink = isThisMoviePrep ? prepState.link : null;
  const resolutionStatusText = isThisMoviePrep ? prepState.statusText : null;
  const countdownSeconds = isThisMoviePrep ? prepState.countdownSeconds : null;
  const totalCountdownSeconds = isThisMoviePrep
    ? prepState.totalCountdownSeconds
    : null;

  const browserFallbackTriggered = useRef<boolean>(false);
  const interactiveBrowserTriggered = useRef<boolean>(false);
  const interactiveDownloadTriggeredRef = useRef<boolean>(false);

  const [interactiveUrl, setInteractiveUrl] = useState<string | null>(null);
  const [canGoBack, setCanGoBack] = useState<boolean>(false);
  const [currentUrl, setCurrentUrl] = useState<string>('');
  const [isBrowserLoading, setIsBrowserLoading] = useState<boolean>(false);
  const [webViewError, setWebViewError] = useState<string | null>(null);
  const [preservedSize, setPreservedSize] = useState<string>('Unknown Size');

  const [galleryState, setGalleryState] = useState<{
    images: string[];
    index: number;
  } | null>(null);
  const [failedGalleryImages, setFailedGalleryImages] = useState<
    Record<string, boolean>
  >({});

  useEffect(() => {
    setFailedGalleryImages({});
  }, [movie.url]);
  const [isTrailerVisible, setIsTrailerVisible] = useState<boolean>(false);
  const galleryFlatListRef = useRef<FlatList>(null);
  const [allCatalogItems, setAllCatalogItems] = useState<CatalogItem[]>([]);
  const [renderRecommendations, setRenderRecommendations] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setRenderRecommendations(true);
    }, 500);
    return () => clearTimeout(timer);
  }, []);



  console.info(`[UI Debug] During render() for: "${movie.title}"`, {
    backdropUrl: movie.backdropUrl,
    castCount: movie.enrichedCast?.length,
    crewCount: movie.enrichedCrew?.length,
  });


  const interactiveWebViewRef = useRef<any>(null);

  // Animation values
  const scrollY = useRef(new Animated.Value(0)).current;
  const lastScrollY = useRef(0);
  const scrollViewRef = useRef<any>(null);

  const headerBgOpacity = scrollY.interpolate({
    inputRange: [80, 180],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });

  const headerBorderOpacity = scrollY.interpolate({
    inputRange: [120, 180],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });

  const titleOpacity = scrollY.interpolate({
    inputRange: [170, 230],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });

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

  // Load all catalog items for related recommendations
  useEffect(() => {
    const loadCatalog = async () => {
      try {
        const cache = await CacheStorage.getCatalogCache();
        if (cache && cache.data) {
          setAllCatalogItems(cache.data);
        }
      } catch (err) {
        console.log('Failed loading catalog cache', err);
      }
    };
    loadCatalog();
  }, []);

  const handleScroll = Animated.event(
    [{nativeEvent: {contentOffset: {y: scrollY}}}],
    {
      useNativeDriver: true,
      listener: (event: any) => {
        const currentY = event.nativeEvent.contentOffset.y;
        lastScrollY.current = currentY;
      },
    },
  );

  const streamQualityOptions = useMemo(
    () => getStreamQualityOptions(movie.downloadLinks),
    [movie.downloadLinks],
  );

  const isDownloadsModalVisible =
    isDownloadsVisible ||
    (prepState.isSheetVisible && isThisMoviePrep && prepState.mode !== 'stream');

  // Scraper core operations
  const handleClose = useCallback(() => {
    setInteractiveUrl(null);
    setWebViewError(null);
    interactiveBrowserTriggered.current = false;
    interactiveDownloadTriggeredRef.current = false;
  }, []);

  // Register child back handler on mount, unregister on unmount or updates
  useEffect(() => {
    if (childBackHandlerRef) {
      childBackHandlerRef.current = () => {
        // A. Active WebView/resolver modal
        if (interactiveUrl !== null) {
          handleClose();
          return true;
        }

        // B. Image gallery slider modal
        if (galleryState !== null) {
          setGalleryState(null);
          return true;
        }

        // C. Trailer player modal
        if (isTrailerVisible) {
          setIsTrailerVisible(false);
          return true;
        }

        // D. Downloads bottom sheet
        if (isDownloadsModalVisible) {
          if (prepState.isPreparing) {
            DownloadPreparationService.getInstance().minimizeToBackground();
          }
          setIsDownloadsVisible(false);
          return true;
        }

        return false;
      };
    }

    return () => {
      if (childBackHandlerRef) {
        childBackHandlerRef.current = null;
      }
    };
  }, [
    childBackHandlerRef,
    interactiveUrl,
    galleryState,
    isTrailerVisible,
    isDownloadsModalVisible,
    prepState.isPreparing,
    handleClose,
  ]);

  const openInteractiveBrowser = useCallback(
    (url: string, size?: string, _label?: string) => {
      if (interactiveBrowserTriggered.current) {
        return;
      }
      interactiveBrowserTriggered.current = true;

      setPreservedSize(size || 'Unknown Size');
      setWebViewError(null);
      setInteractiveUrl(url);
      setCurrentUrl(url);
      setCanGoBack(false);
    },
    [],
  );

  const openExternalBrowserOnce = useCallback((originalUrl: string) => {
    if (browserFallbackTriggered.current) {
      return;
    }
    browserFallbackTriggered.current = true;
    Linking.openURL(originalUrl);
  }, []);

  // Scraper core operations
  const handleInteractiveDownloadCandidate = useCallback(
    (url: string) => {
      if (!url.startsWith('http://') && !url.startsWith('https://')) {
        return;
      }
      if (interactiveDownloadTriggeredRef.current) {
        return;
      }

      const scraper = ScraperService.getInstance();
      if (!scraper.isDirectFileUrl(url)) {
        return;
      }

      interactiveDownloadTriggeredRef.current = true;
      scraper.log(
        '[InteractiveBrowser] Direct download candidate confirmed',
        'success',
      );

      onStartDownload(movie.title, preservedSize || 'Unknown Size', url);
      handleClose();
    },
    [movie.title, preservedSize, onStartDownload, handleClose],
  );

  const handleBack = useCallback(() => {
    if (canGoBack && interactiveWebViewRef.current) {
      interactiveWebViewRef.current.goBack();
    }
  }, [canGoBack]);

  const handleReload = useCallback(() => {
    setWebViewError(null);
    interactiveWebViewRef.current?.reload();
  }, []);

  const handleOpenExternal = useCallback(() => {
    const urlToOpen = currentUrl || interactiveUrl || '';
    if (urlToOpen) {
      openExternalBrowserOnce(urlToOpen);
    }
  }, [currentUrl, interactiveUrl, openExternalBrowserOnce]);

  const handleLinkPress = useCallback(
    async (link: DownloadLink) => {
      if (link.type === 'watch') {
        Linking.canOpenURL(link.url).then(supported => {
          if (supported) {
            Linking.openURL(link.url);
          }
        });
        return;
      }

      const prep = DownloadPreparationService.getInstance();
      if (prep.getState().isPreparing) {
        setIsDownloadsVisible(true);
        prep.expandSheet();
        return;
      }

      browserFallbackTriggered.current = false;
      interactiveBrowserTriggered.current = false;
      interactiveDownloadTriggeredRef.current = false;

      await prep.startPreparation(
        {
          title: movie.title,
          url: movie.url,
          imageUrl: movie.imageUrl,
        },
        link,
        (title, size, resolvedUrl, imageUrl, moviePageUrl, resolution) => {
          setIsDownloadsVisible(false);
          onStartDownload(
            title,
            size,
            resolvedUrl,
            imageUrl,
            moviePageUrl,
            resolution,
          );
        },
      );
    },
    [movie.title, movie.url, movie.imageUrl, onStartDownload],
  );

  const handleStreamLink = useCallback(
    async (link: DownloadLink) => {
      const isSwitchingWhilePlaying = Boolean(streamState?.url);
      const switchId = isSwitchingWhilePlaying
        ? ++qualitySwitchNonceRef.current
        : qualitySwitchNonceRef.current;

      if (link.type === 'watch') {
        if (/\.(m3u8|mp4|mkv)(\?|#|$)/i.test(link.url)) {
          if (isSwitchingWhilePlaying && latestPlayerTimeRef.current > 10) {
            const canSeek = await supportsByteRange(link.url);
            if (switchId !== qualitySwitchNonceRef.current) {
              return;
            }
            if (!canSeek) {
              setQualitySwitchFailedNonce(n => n + 1);
              return;
            }
          }
          setIsDownloadsVisible(false);
          setStreamState({
            url: link.url,
            title: movie.title,
            subtitle: link.resolution || link.label,
            sourceLink: link,
          });
        } else if (!isSwitchingWhilePlaying) {
          Linking.canOpenURL(link.url).then(supported => {
            if (supported) {
              Linking.openURL(link.url);
            }
          });
        } else {
          setQualitySwitchFailedNonce(n => n + 1);
        }
        return;
      }

      const prep = DownloadPreparationService.getInstance();
      if (prep.getState().isPreparing && !isSwitchingWhilePlaying) {
        if (prep.getState().mode === 'stream') {
          setStreamState({
            url: null,
            title: movie.title,
            subtitle: link.resolution || link.label,
            sourceLink: link,
          });
        } else {
          setIsDownloadsVisible(true);
          prep.expandSheet();
        }
        return;
      }

      browserFallbackTriggered.current = false;
      interactiveBrowserTriggered.current = false;
      interactiveDownloadTriggeredRef.current = false;

      if (!isSwitchingWhilePlaying) {
        // Initial play: open the full-screen stream player immediately
        setIsDownloadsVisible(false);
        latestPlayerTimeRef.current = 0;
        setStreamState({
          url: null,
          title: movie.title,
          subtitle: link.resolution || link.label,
          sourceLink: link,
        });
      }

      await prep.startPreparation(
        {
          title: movie.title,
          url: movie.url,
          imageUrl: movie.imageUrl,
        },
        link,
        async (title, _size, resolvedUrl, _imageUrl, _moviePageUrl, resolution) => {
          if (isSwitchingWhilePlaying) {
            if (switchId !== qualitySwitchNonceRef.current) {
              return; // Ignore stale result from older tap
            }
            if (latestPlayerTimeRef.current > 10) {
              const canSeek = await supportsByteRange(resolvedUrl);
              if (switchId !== qualitySwitchNonceRef.current) {
                return;
              }
              if (!canSeek) {
                setQualitySwitchFailedNonce(n => n + 1);
                return; // Stay on current quality instead of restarting from 00:00
              }
            }
          }

          setStreamState(prev => ({
            url: resolvedUrl,
            title,
            subtitle: resolution || link.resolution || prev?.subtitle,
            sourceLink: link,
          }));
        },
        'stream',
      );
    },
    [movie.title, movie.url, movie.imageUrl, streamState?.url],
  );

  const handleMinimizeToBackground = useCallback(() => {
    DownloadPreparationService.getInstance().minimizeToBackground();
    setIsDownloadsVisible(false);
  }, []);

  const autoPlayTriggeredRef = useRef<string | null>(null);
  useEffect(() => {
    if (
      autoPlayStream &&
      !isLoading &&
      streamQualityOptions.length > 0 &&
      autoPlayTriggeredRef.current !== movie.url
    ) {
      autoPlayTriggeredRef.current = movie.url;
      onAutoPlayHandled?.();
      const preferred =
        streamQualityOptions.find(opt => opt.isRecommended) ||
        streamQualityOptions.find(opt => opt.resolution.startsWith('720p')) ||
        streamQualityOptions.find(opt => opt.resolution.startsWith('1080p')) ||
        streamQualityOptions[0];
      if (preferred) {
        handleStreamLink(preferred.link);
      }
    }
  }, [
    autoPlayStream,
    isLoading,
    streamQualityOptions,
    movie.url,
    onAutoPlayHandled,
    handleStreamLink,
  ]);

  const handleCancelResolution = useCallback(() => {
    DownloadPreparationService.getInstance().cancelPreparation();
  }, []);

  if (isLoading) {
    return <MovieSkeleton onBack={onBack} />;
  }

  const handleSelectItemRepresentation = (item: CatalogItem) => {
    if (onSelectItem) {
      onSelectItem(item);
    } else {
      // Trigger catalog navigation or movie change
      movie.title = item.title;
      movie.url = item.url;
      movie.imageUrl = item.imageUrl;
      onBack();
    }
  };

  return (
    <View style={styles.container}>
      <StatusBar
        barStyle="light-content"
        translucent={true}
        backgroundColor="transparent"
      />

      {/* Screen Scrolling Core */}
      <Animated.ScrollView
        ref={scrollViewRef}
        style={styles.body}
        contentContainerStyle={styles.bodyContent}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={handleScroll}>
        {/* Parallax Hero Banner */}
        <MovieHero movie={movie} scrollY={scrollY} />

        {/* Info, Action Buttons & Expandable story */}
        <MovieInfo
          movie={movie}
          onPosterPress={() => {
            if (movie.imageUrl) {
              setGalleryState({images: [movie.imageUrl], index: 0});
            }
          }}
          actionSlot={
            <MovieActionButtons
              movie={movie}
              isWatchlisted={isWatchlisted}
              onToggleWatchlist={onToggleWatchlist || (() => {})}
              onDownloadPress={() => setIsDownloadsVisible(true)}
              onWatchNowPress={handleStreamLink}
              isStreamPreparing={isThisMoviePrep && prepState.isPreparing}
              onTrailerPress={() => setIsTrailerVisible(true)}
            />
          }
        />

        {/* Inline Load Error Banner */}
        {Boolean(movie.loadError) && (
          <View style={styles.loadErrorCard}>
            <Icon
              name="cloud-offline-outline"
              size={24}
              color={colors.statusWarning}
            />
            <View style={styles.flexOne}>
              <Text style={styles.loadErrorTitle}>Could not load full details</Text>
              <Text style={styles.loadErrorSub}>{movie.loadError}</Text>
            </View>
            {onRetryLoad && (
              <TouchableOpacity
                style={styles.retryBtn}
                onPress={onRetryLoad}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="Retry loading movie details">
                <Text style={styles.retryBtnText}>Retry</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* Cast listing (Horizontal Scroll) */}
        <MovieCast
          stars={movie.stars}
          enrichedCast={movie.enrichedCast}
          enrichmentPending={movie.enrichmentPending}
        />

        {/* Production Crew chips */}
        <MovieCrew
          crew={movie.enrichedCrew}
          fallbackDirector={movie.director}
        />

        {/* Screenshots Gallery */}
        <MovieGallery
          screenshots={movie.screenshots}
          onScreenshotPress={index => {
            if (movie.screenshots && movie.screenshots.length > 0) {
              setGalleryState({images: movie.screenshots, index});
            }
          }}
        />

        {/* Bottom Sheet Download Selector Modal */}
        <MovieDownloads
          visible={isDownloadsModalVisible}
          onClose={() => {
            DownloadPreparationService.getInstance().minimizeToBackground();
            setIsDownloadsVisible(false);
          }}
          movie={movie}
          isAnyResolving={isAnyResolving}
          resolvingUrl={resolvingUrl}
          resolvingMirrorUrl={resolvingMirrorUrl}
          resolvingFinalUrl={resolvingFinalUrl}
          resolvingServerUrl={resolvingServerUrl}
          handleLinkPress={handleLinkPress}
          error={downloadError}
          onRetry={() => lastSelectedLink && handleLinkPress(lastSelectedLink)}
          onCancelResolution={handleCancelResolution}
          onMinimizeToBackground={handleMinimizeToBackground}
          onOpenBrowser={
            blockedBrowserUrl
              ? () => {
                  const targetUrl = blockedBrowserUrl;
                  const size = lastSelectedLink?.size || 'Unknown Size';
                  DownloadPreparationService.getInstance().clearError();
                  setIsDownloadsVisible(false);
                  openInteractiveBrowser(targetUrl, size);
                }
              : undefined
          }
          onClearError={() => {
            DownloadPreparationService.getInstance().clearError();
          }}
          resolutionStatusText={resolutionStatusText}
          countdownSeconds={countdownSeconds}
          totalCountdownSeconds={totalCountdownSeconds}
        />

        {/* More Like This Carousel */}
        {renderRecommendations && (
          <MovieRecommendations
            currentMovie={movie}
            allCatalogItems={allCatalogItems}
            onSelectItem={handleSelectItemRepresentation}
          />
        )}
      </Animated.ScrollView>

      {/* Floating Header Overlay */}
      <View style={styles.floatingHeader}>
        <LinearGradient
          colors={['rgba(9, 9, 11, 0.72)', 'rgba(9, 9, 11, 0)']}
          style={styles.headerTopScrim}
          pointerEvents="none"
        />
        <Animated.View
          pointerEvents="none"
          style={[styles.headerBg, {opacity: headerBgOpacity}]}
        />
        <Animated.View
          pointerEvents="none"
          style={[styles.headerBorder, {opacity: headerBorderOpacity}]}
        />
        <View style={styles.headerContent}>
          <BackButton onPress={onBack} color={colors.textPrimary} />

          {/* Header Title (Fades in on scroll) */}
          <Animated.Text
            style={[styles.headerTitle, {opacity: titleOpacity}]}
            numberOfLines={1}>
            {formatDisplayTitle(movie.title)}
          </Animated.Text>

          <View style={styles.headerRightActions}>
            <TouchableOpacity
              style={styles.headerButton}
              hitSlop={{top: 4, bottom: 4, left: 4, right: 4}}
              onPress={handleShare}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Share movie">
              <Icon
                name="share-social-outline"
                size={20}
                color={colors.textPrimary}
              />
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.headerButton,
                isWatchlisted && styles.headerButtonActive,
              ]}
              hitSlop={{top: 4, bottom: 4, left: 4, right: 4}}
              onPress={onToggleWatchlist}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityState={{selected: isWatchlisted}}
              accessibilityLabel={
                isWatchlisted ? 'Remove from watchlist' : 'Add to watchlist'
              }>
              <Icon
                name={isWatchlisted ? 'bookmark' : 'bookmark-outline'}
                size={20}
                color={
                  isWatchlisted
                    ? colors.accentPrimary
                    : colors.textPrimary
                }
              />
            </TouchableOpacity>
          </View>
        </View>
      </View>

      {/* Professional Full-Screen Image Gallery / Slider Modal */}
      <Modal
        visible={galleryState !== null}
        transparent
        animationType="fade"
        statusBarTranslucent={true}
        onRequestClose={() => setGalleryState(null)}>
        <StatusBar
          barStyle="light-content"
          backgroundColor={colors.overlay}
          translucent={true}
          animated={true}
        />
        <View style={styles.galleryModalContainer}>
          {/* Header Bar */}
          <View style={styles.galleryHeader}>
            {galleryState && galleryState.images.length > 1 ? (
              <View style={styles.galleryCounterBadge}>
                <Text style={styles.galleryCounterText}>
                  {`${galleryState.index + 1} / ${galleryState.images.length}`}
                </Text>
              </View>
            ) : (
              <View />
            )}
            <TouchableOpacity
              style={styles.galleryCloseBtn}
              hitSlop={{top: 4, bottom: 4, left: 4, right: 4}}
              onPress={() => setGalleryState(null)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Close gallery preview">
              <Icon name="close" size={24} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>

          {/* Full Screen Image Slider */}
          {galleryState !== null && (
            <FlatList
              ref={galleryFlatListRef}
              data={galleryState.images}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              keyExtractor={(item, idx) => `gallery-${idx}-${item}`}
              initialScrollIndex={galleryState.index}
              getItemLayout={(_, idx) => ({
                length: SCREEN_WIDTH,
                offset: SCREEN_WIDTH * idx,
                index: idx,
              })}
              onMomentumScrollEnd={e => {
                const newIndex = Math.round(
                  e.nativeEvent.contentOffset.x / SCREEN_WIDTH,
                );
                setGalleryState(prev =>
                  prev ? {...prev, index: newIndex} : null,
                );
              }}
              renderItem={({item}) => (
                <View style={styles.gallerySlide}>
                  {item && !failedGalleryImages[item] ? (
                    <Image
                      source={{uri: item}}
                      style={styles.galleryImage}
                      resizeMode="contain"
                      accessibilityLabel={`${formatDisplayTitle(movie.title)} image`}
                      onError={() =>
                        setFailedGalleryImages(prev =>
                          prev[item] ? prev : {...prev, [item]: true},
                        )
                      }
                    />
                  ) : (
                    <View style={styles.galleryFallback}>
                      <Icon
                        name="image-outline"
                        size={48}
                        color={colors.textMutedAccessible}
                      />
                      <Text style={styles.galleryFallbackText}>
                        Image unavailable
                      </Text>
                    </View>
                  )}
                </View>
              )}
            />
          )}


        </View>
      </Modal>

      {/* Interactive WebView Scraper Modal */}
      <Modal
        visible={interactiveUrl !== null}
        animationType="slide"
        statusBarTranslucent={true}
        onRequestClose={handleClose}>
        <StatusBar
          barStyle="light-content"
          backgroundColor={colors.bgSurface}
          translucent={true}
          animated={true}
        />
        <SafeAreaView style={styles.modalContainer}>
          <View style={styles.browserHeader}>
            <TouchableOpacity
              style={styles.browserHeaderBtn}
              onPress={handleClose}
              hitSlop={{top: 6, bottom: 6, left: 6, right: 6}}
              accessibilityRole="button"
              accessibilityLabel="Close browser">
              <View style={styles.browserBtnRow}>
                <Icon name="close" size={14} color={colors.textPrimary} />
                <Text style={styles.browserHeaderBtnText}>Close</Text>
              </View>
            </TouchableOpacity>

            <View style={styles.browserHeaderNav}>
              <TouchableOpacity
                style={[
                  styles.browserHeaderBtn,
                  !canGoBack && styles.browserHeaderBtnDisabled,
                ]}
                disabled={!canGoBack}
                onPress={handleBack}
                hitSlop={{top: 6, bottom: 6, left: 6, right: 6}}
                accessibilityRole="button"
                accessibilityState={{disabled: !canGoBack}}
                accessibilityLabel="Go back">
                <View style={styles.browserBtnRow}>
                  <Icon name="chevron-back" size={14} color={colors.textPrimary} />
                  <Text style={styles.browserHeaderBtnText}>Back</Text>
                </View>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.browserHeaderBtn}
                onPress={handleReload}
                hitSlop={{top: 6, bottom: 6, left: 6, right: 6}}
                accessibilityRole="button"
                accessibilityLabel="Reload page">
                <View style={styles.browserBtnRow}>
                  <Icon name="reload" size={12} color={colors.textPrimary} />
                  <Text style={styles.browserHeaderBtnText}>Reload</Text>
                </View>
              </TouchableOpacity>

              {isBrowserLoading && (
                <ActivityIndicator
                  size="small"
                  color={colors.accentPrimary}
                  style={styles.loaderIcon}
                />
              )}
            </View>

            <TouchableOpacity
              style={styles.browserHeaderBtn}
              onPress={handleOpenExternal}
              hitSlop={{top: 6, bottom: 6, left: 6, right: 6}}
              accessibilityRole="button"
              accessibilityLabel="Open in external browser">
              <View style={styles.browserBtnRow}>
                <Icon name="globe-outline" size={12} color={colors.textPrimary} />
                <Text style={styles.browserHeaderBtnText}>Browser</Text>
              </View>
            </TouchableOpacity>
          </View>

          {interactiveUrl ? (
            <View style={styles.webViewWrapper}>
              <WebView
                ref={interactiveWebViewRef}
                style={styles.flexOne}
                source={{uri: interactiveUrl}}
                javaScriptEnabled
                domStorageEnabled
                startInLoadingState
                mixContentMode="always"
                onNavigationStateChange={navState => {
                  setCanGoBack(navState.canGoBack);
                  setCurrentUrl(navState.url);
                  setIsBrowserLoading(navState.loading);
                  handleInteractiveDownloadCandidate(navState.url);
                }}
                onLoadStart={event => {
                  setIsBrowserLoading(true);
                  setWebViewError(null);
                  handleInteractiveDownloadCandidate(event.nativeEvent.url);
                }}
                onLoadEnd={() => setIsBrowserLoading(false)}
                onShouldStartLoadWithRequest={request => {
                  handleInteractiveDownloadCandidate(request.url);
                  return true;
                }}
                onHttpError={() => setIsBrowserLoading(false)}
                onFileDownload={syntheticEvent => {
                  handleInteractiveDownloadCandidate(
                    syntheticEvent.nativeEvent.downloadUrl,
                  );
                }}
                onError={syntheticEvent => {
                  setIsBrowserLoading(false);
                  setWebViewError(
                    syntheticEvent.nativeEvent.description ||
                      'Could not load page. Check your connection and try again.',
                  );
                  openExternalBrowserOnce(
                    syntheticEvent.nativeEvent.url || interactiveUrl,
                  );
                }}
              />
              {webViewError && (
                <View style={styles.webViewErrorOverlay}>
                  <Icon
                    name="cloud-offline-outline"
                    size={40}
                    color={colors.statusWarning}
                  />
                  <Text style={styles.webViewErrorTitle}>Page failed to load</Text>
                  <Text style={styles.webViewErrorSub}>{webViewError}</Text>
                  <TouchableOpacity
                    style={styles.webViewRetryBtn}
                    onPress={handleReload}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel="Retry loading page">
                    <Text style={styles.retryBtnText}>Retry</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          ) : null}
        </SafeAreaView>
      </Modal>

      {/* Embedded In-App Trailer Player Modal */}
      <TrailerPlayerModal
        visible={isTrailerVisible}
        trailerKey={getPrimaryTrailerInfo(movie).activeTrailerKey}
        videos={movie.videos}
        movieTitle={movie.title}
        storyline={movie.storyline}
        quality={movie.quality}
        runtime={movie.runtime}
        posterUrl={movie.imageUrl}
        year={movie.date}
        certification={movie.certification}
        rating={movie.rating}
        moviePageUrl={movie.url}
        primaryCtaMode={
          movie.downloadLinks && movie.downloadLinks.length > 0
            ? 'download'
            : 'details'
        }
        isWatchlisted={isWatchlisted}
        onClose={() => setIsTrailerVisible(false)}
        onWatchlistPress={onToggleWatchlist}
        onDownloadPress={() => {
          setIsTrailerVisible(false);
          if (movie.downloadLinks && movie.downloadLinks.length > 0) {
            setTimeout(() => {
              setIsDownloadsVisible(true);
            }, 250);
          }
        }}
        onOpenDetails={() => setIsTrailerVisible(false)}
        activeTab={activeTab}
        onNavigateTab={tab => {
          setIsTrailerVisible(false);
          onNavigateTab?.(tab);
        }}
      />

      {/* Native ExoPlayer Live Stream Modal */}
      <MovieStreamModal
        visible={streamState !== null}
        streamUrl={streamState?.url ?? null}
        title={streamState?.title ?? movie.title}
        subtitle={streamState?.subtitle}
        qualityOptions={streamQualityOptions}
        selectedQualityUrl={streamState?.sourceLink?.url ?? null}
        selectedSourceLink={streamState?.sourceLink}
        onSelectQuality={handleStreamLink}
        qualitySwitchFailedNonce={qualitySwitchFailedNonce}
        onPlaybackTimeChange={sec => {
          latestPlayerTimeRef.current = sec;
        }}
        onQualitySwitchRollback={fallback => {
          setStreamState({
            url: fallback.url,
            title: movie.title,
            subtitle: fallback.subtitle,
            sourceLink: fallback.sourceLink,
          });
          setQualitySwitchFailedNonce(n => n + 1);
        }}
        isResolvingStream={
          !streamState?.url &&
          isThisMoviePrep &&
          prepState.mode === 'stream' &&
          prepState.isPreparing
        }
        resolvingStatusText={
          !streamState?.url && isThisMoviePrep && prepState.mode === 'stream'
            ? prepState.statusText
            : null
        }
        prepError={
          !streamState?.url && isThisMoviePrep && prepState.mode === 'stream'
            ? prepState.error
            : null
        }
        blockedBrowserUrl={
          isThisMoviePrep && prepState.mode === 'stream'
            ? prepState.blockedBrowserUrl
            : null
        }
        onRetryPrep={() => {
          if (streamState?.sourceLink) {
            handleStreamLink(streamState.sourceLink);
          }
        }}
        onClose={() => {
          if (
            isThisMoviePrep &&
            prepState.mode === 'stream' &&
            prepState.isPreparing
          ) {
            DownloadPreparationService.getInstance().cancelPreparation();
          }
          setStreamState(null);
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bgApp,
  },
  floatingHeader: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: Platform.OS === 'ios' ? 104 : (StatusBar.currentHeight || 24) + 62,
    zIndex: 10,
    elevation: 10,
  },
  headerTopScrim: {
    ...StyleSheet.absoluteFillObject,
  },
  headerBg: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: colors.bgApp,
  },
  headerBorder: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 1,
    backgroundColor: colors.borderSubtle,
  },
  headerContent: {
    flex: 1,
    paddingTop: layout.getTopSafeArea(6),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
  },
  headerTitle: {
    ...typography.tokens.pageTitle,
    color: colors.textPrimary,
    flex: 1,
    textAlign: 'center',
    marginHorizontal: spacing.compact,
  },
  headerButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.bgSurface,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  headerButtonActive: {
    backgroundColor: colors.accentPrimaryBg,
    borderColor: colors.accentPrimary,
  },
  headerRightActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  body: {
    flex: 1,
  },
  bodyContent: {
    paddingBottom: layout.bottomBarClearance,
  },
  galleryModalContainer: {
    flex: 1,
    backgroundColor: colors.bgApp,
    justifyContent: 'center',
    alignItems: 'center',
  },
  galleryHeader: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 44 : (StatusBar.currentHeight || 24) + 10,
    left: spacing.md,
    right: spacing.md,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    zIndex: 20,
  },
  galleryCounterBadge: {
    backgroundColor: colors.bgSurface,
    paddingHorizontal: spacing.compact,
    paddingVertical: spacing.xs,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  galleryCounterText: {
    ...typography.tokens.metaMedium,
    color: colors.textPrimary,
  },
  galleryCloseBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.bgSurface,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  gallerySlide: {
    width: SCREEN_WIDTH,
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
  },
  galleryImage: {
    width: SCREEN_WIDTH,
    height: '80%',
  },
  galleryFallback: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  galleryFallbackText: {
    ...typography.tokens.metaMedium,
    color: colors.textMeta,
  },
  galleryNavBtn: {
    position: 'absolute',
    top: '50%',
    marginTop: -MIN_TOUCH_SIZE / 2,
    minWidth: MIN_TOUCH_SIZE,
    minHeight: MIN_TOUCH_SIZE,
    borderRadius: MIN_TOUCH_SIZE / 2,
    backgroundColor: colors.bgSurface,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    zIndex: 20,
  },
  galleryNavLeft: {
    left: spacing.md,
  },
  galleryNavRight: {
    right: spacing.md,
  },
  modalContainer: {
    flex: 1,
    backgroundColor: colors.bgApp,
  },
  browserHeader: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.bgSurface,
    paddingHorizontal: spacing.compact,
    paddingVertical: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  browserHeaderBtn: {
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.compact,
    borderRadius: radius.sm,
    backgroundColor: colors.bgSurfaceHover,
  },
  browserBtnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  browserHeaderBtnDisabled: {
    opacity: 0.3,
  },
  browserHeaderBtnText: {
    ...typography.tokens.microBadge,
    color: colors.textPrimary,
  },
  browserHeaderNav: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  loaderIcon: {
    marginStart: spacing.sm,
  },
  webViewWrapper: {
    flex: 1,
  },
  webViewErrorOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: colors.bgApp,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
    gap: spacing.sm,
  },
  webViewErrorTitle: {
    ...typography.tokens.cardTitle,
    color: colors.textPrimary,
    textAlign: 'center',
  },
  webViewErrorSub: {
    ...typography.tokens.meta,
    color: colors.textMeta,
    textAlign: 'center',
  },
  webViewRetryBtn: {
    marginTop: spacing.sm,
    backgroundColor: colors.accentPrimary,
    minHeight: MIN_TOUCH_SIZE,
    minWidth: MIN_TOUCH_SIZE,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.sm,
  },
  flexOne: {
    flex: 1,
  },
  loadErrorCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.statusWarningBg,
    borderWidth: 1,
    borderColor: colors.statusWarningBorder,
    borderRadius: radius.md,
    marginHorizontal: spacing.md,
    marginTop: spacing.compact,
    padding: spacing.compact,
    gap: spacing.compact,
  },
  loadErrorTitle: {
    ...typography.tokens.cardTitle,
    color: colors.statusWarning,
  },
  loadErrorSub: {
    ...typography.tokens.meta,
    color: colors.textMeta,
    marginTop: spacing.xxs,
  },
  retryBtn: {
    backgroundColor: colors.statusWarning,
    minHeight: MIN_TOUCH_SIZE,
    justifyContent: 'center',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
  },
  retryBtnText: {
    ...typography.tokens.button,
    color: colors.bgApp,
  },
});
export default MovieDetailsScreen;
