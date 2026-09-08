import React, {useState, useRef, useCallback, useEffect} from 'react';
import {
  StyleSheet,
  View,
  ScrollView,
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
import {CacheStorage} from '../services/storage/cache.storage';

const {width: SCREEN_WIDTH} = Dimensions.get('window');

import {movieTheme} from '../components/movie/theme';
import {MovieHero} from '../components/movie/MovieHero';
import {MovieInfo} from '../components/movie/MovieInfo';
import {MovieActionButtons} from '../components/movie/MovieActionButtons';
import {MovieCast} from '../components/movie/MovieCast';
import {MovieCrew} from '../components/movie/MovieCrew';
import {MovieDownloads} from '../components/movie/MovieDownloads';
import {MovieGallery} from '../components/movie/MovieGallery';
import {MovieRecommendations} from '../components/movie/MovieRecommendations';
import {MovieSkeleton} from '../components/movie/MovieSkeleton';

import {MovieDetail, DownloadLink, CatalogItem} from '../data/models';
import {ScraperService} from '../services/scraper.service';
import {formatDisplayTitle} from '../utils/formatDisplayTitle';
import {BackButton} from '../components/navigation/BackButton';
import {typography} from '../theme';

interface MovieDetailsScreenProps {
  movie: MovieDetail & { loadError?: string };
  onBack: () => void;
  onStartDownload: (title: string, size: string, url: string) => void;
  isWatchlisted?: boolean;
  onToggleWatchlist?: () => void;
  isLoading?: boolean;
  onSelectItem?: (item: CatalogItem) => void;
  onRetryLoad?: () => void;
  childBackHandlerRef?: React.MutableRefObject<(() => boolean) | null>;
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
}) => {
  // Scraper State Preservation & Downloads Visibility
  const [isDownloadsVisible, setIsDownloadsVisible] = useState<boolean>(false);
  const [resolvingUrl, setResolvingUrl] = useState<string | null>(null);
  const [resolvingMirrorUrl, setResolvingMirrorUrl] = useState<string | null>(
    null,
  );
  const [resolvingFinalUrl, setResolvingFinalUrl] = useState<string | null>(
    null,
  );
  const [resolvingServerUrl, setResolvingServerUrl] = useState<string | null>(
    null,
  );
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [lastSelectedLink, setLastSelectedLink] = useState<DownloadLink | null>(
    null,
  );
  const [resolutionStatusText, setResolutionStatusText] = useState<
    string | null
  >(null);
  const [countdownSeconds, setCountdownSeconds] = useState<number | null>(
    null,
  );
  const [totalCountdownSeconds, setTotalCountdownSeconds] = useState<
    number | null
  >(null);

  const browserFallbackTriggered = useRef<boolean>(false);
  const interactiveBrowserTriggered = useRef<boolean>(false);
  const interactiveDownloadTriggeredRef = useRef<boolean>(false);
  const resolutionSessionIdRef = useRef<number>(0);

  const [interactiveUrl, setInteractiveUrl] = useState<string | null>(null);
  const [canGoBack, setCanGoBack] = useState<boolean>(false);
  const [currentUrl, setCurrentUrl] = useState<string>('');
  const [isBrowserLoading, setIsBrowserLoading] = useState<boolean>(false);
  const [preservedSize, setPreservedSize] = useState<string>('Unknown Size');

  const [galleryIndex, setGalleryIndex] = useState<number | null>(null);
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
  const scrollViewRef = useRef<ScrollView>(null);

  const headerBgOpacity = scrollY.interpolate({
    inputRange: [0, 120],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });

  const headerBorderOpacity = scrollY.interpolate({
    inputRange: [0, 120],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });

  const titleOpacity = scrollY.interpolate({
    inputRange: [60, 120],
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
      useNativeDriver: false,
      listener: (event: any) => {
        const currentY = event.nativeEvent.contentOffset.y;
        lastScrollY.current = currentY;
      },
    },
  );

  const isAnyResolving = !!(
    resolvingUrl ||
    resolvingMirrorUrl ||
    resolvingFinalUrl ||
    resolvingServerUrl
  );

  // Scraper core operations
  const handleClose = useCallback(() => {
    setInteractiveUrl(null);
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
        if (galleryIndex !== null) {
          setGalleryIndex(null);
          return true;
        }

        // C. Downloads bottom sheet
        if (isDownloadsVisible) {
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
    galleryIndex,
    isDownloadsVisible,
    handleClose,
  ]);

  const openInteractiveBrowser = useCallback(
    (url: string, size?: string, _label?: string) => {
      if (interactiveBrowserTriggered.current) {
        return;
      }
      interactiveBrowserTriggered.current = true;

      setPreservedSize(size || 'Unknown Size');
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
      if (isAnyResolving) {
        return;
      }

      if (link.type === 'watch') {
        Linking.canOpenURL(link.url).then(supported => {
          if (supported) {
            Linking.openURL(link.url);
          }
        });
        return;
      }

      setDownloadError(null);
      setLastSelectedLink(link);
      setResolutionStatusText('Checking download source…');
      setCountdownSeconds(null);
      setTotalCountdownSeconds(null);
      browserFallbackTriggered.current = false;
      interactiveBrowserTriggered.current = false;
      interactiveDownloadTriggeredRef.current = false;
      resolutionSessionIdRef.current += 1;
      const sessionId = resolutionSessionIdRef.current;

      const originalPortalUrl = link.url;
      setResolvingUrl(originalPortalUrl);
      const scraper = ScraperService.getInstance();
      const size = link.size || 'Unknown Size';

      const unsubscribeProgress = scraper.onResolutionProgress(event => {
        if (sessionId === resolutionSessionIdRef.current) {
          setResolutionStatusText(event.statusText);
          if (event.countdownSeconds !== undefined) {
            setCountdownSeconds(event.countdownSeconds);
          }
          if (event.totalCountdownSeconds !== undefined) {
            setTotalCountdownSeconds(event.totalCountdownSeconds);
          }
        }
      });

      try {
        // Step 1: Resolve mirrors page
        const scrapedMirrors = await scraper.scrapeDownloadPage(
          originalPortalUrl,
        );
        if (sessionId !== resolutionSessionIdRef.current) {
          return;
        }

        if (!scrapedMirrors || scrapedMirrors.length === 0) {
          if (scraper.isDirectFileUrl(originalPortalUrl)) {
            scraper.log(
              `[DownloadFlow] Direct URL detected: ${originalPortalUrl}`,
              'info',
            );
            scraper.log(
              `[DownloadFlow] Starting download: ${movie.title}`,
              'success',
            );
            onStartDownload(movie.title, size, originalPortalUrl);
            setIsDownloadsVisible(false);
          } else {
            scraper.log(
              `[DownloadFlow] Resolution failed for portal URL: ${originalPortalUrl}`,
              'warn',
            );
            setDownloadError(
              'Unable to prepare download.\nThis source requires additional verification.',
            );
          }
          setResolvingUrl(null);
          return;
        }

        // Step 2: Grab first mirror and resolve direct links page
        const mirror = scrapedMirrors[0];
        setResolvingUrl(null);
        setResolvingMirrorUrl(mirror.url);
        scraper.log(`[DownloadFlow] Mirror received: ${mirror.url}`, 'info');

        if (scraper.isDirectFileUrl(mirror.url)) {
          scraper.log(
            `[DownloadFlow] Direct URL detected: ${mirror.url}`,
            'info',
          );
          scraper.log(
            `[DownloadFlow] Starting download: ${movie.title}`,
            'success',
          );
          onStartDownload(movie.title, size, mirror.url);
          setIsDownloadsVisible(false);
          setResolvingMirrorUrl(null);
          return;
        }

        scraper.log(`[DownloadFlow] Resolving mirror: ${mirror.url}`, 'info');
        const scrapedDirect = await scraper.scrapeDirectDownloadPage(
          mirror.url,
        );
        if (sessionId !== resolutionSessionIdRef.current) {
          return;
        }

        if (!scrapedDirect || scrapedDirect.length === 0) {
          if (scraper.isDirectFileUrl(mirror.url)) {
            scraper.log(
              `[DownloadFlow] Direct URL detected: ${mirror.url}`,
              'info',
            );
            scraper.log(
              `[DownloadFlow] Starting download: ${movie.title}`,
              'success',
            );
            onStartDownload(movie.title, size, mirror.url);
            setIsDownloadsVisible(false);
          } else {
            scraper.log(
              `[DownloadFlow] Resolution failed: ${mirror.url}`,
              'warn',
            );
            setDownloadError(
              'Unable to prepare download.\nThis source requires additional verification.',
            );
          }
          setResolvingMirrorUrl(null);
          return;
        }

        // Step 3: Grab first direct link candidate
        const directLink = scrapedDirect[0];
        setResolvingMirrorUrl(null);
        setResolvingFinalUrl(directLink.url);

        if (scraper.isDirectFileUrl(directLink.url)) {
          scraper.log(
            `[DownloadFlow] Direct URL detected: ${directLink.url}`,
            'info',
          );
          scraper.log(
            `[DownloadFlow] Resolution successful: ${directLink.url}`,
            'success',
          );
          scraper.log(
            `[DownloadFlow] Starting download: ${movie.title}`,
            'success',
          );
          onStartDownload(movie.title, size, directLink.url);
          setIsDownloadsVisible(false);
          setResolvingFinalUrl(null);
          return;
        }

        // Step 4: Resolve intermediate cloud servers / generator page
        scraper.log(
          `[DownloadFlow] Resolving intermediate link: ${directLink.url}`,
          'info',
        );
        const scrapedFinal = await scraper.scrapeDirectDownloadPage(
          directLink.url,
        );
        if (sessionId !== resolutionSessionIdRef.current) {
          return;
        }

        if (!scrapedFinal || scrapedFinal.length === 0) {
          if (scraper.isDirectFileUrl(directLink.url)) {
            scraper.log(
              `[DownloadFlow] Direct URL detected: ${directLink.url}`,
              'info',
            );
            scraper.log(
              `[DownloadFlow] Resolution successful: ${directLink.url}`,
              'success',
            );
            scraper.log(
              `[DownloadFlow] Starting download: ${movie.title}`,
              'success',
            );
            onStartDownload(movie.title, size, directLink.url);
            setIsDownloadsVisible(false);
          } else {
            scraper.log(
              `[DownloadFlow] Resolution failed: ${directLink.url}`,
              'warn',
            );
            setDownloadError(
              'Unable to prepare download.\nThis source requires additional verification.',
            );
          }
          setResolvingFinalUrl(null);
          return;
        }

        // Step 5: Resolve final direct file host URL
        const serverLink = scrapedFinal[0];
        setResolvingFinalUrl(null);
        setResolvingServerUrl(serverLink.url);

        if (scraper.isDirectFileUrl(serverLink.url)) {
          scraper.log(
            `[DownloadFlow] Direct URL detected: ${serverLink.url}`,
            'info',
          );
          scraper.log(
            `[DownloadFlow] Resolution successful: ${serverLink.url}`,
            'success',
          );
          scraper.log(
            `[DownloadFlow] Starting download: ${movie.title}`,
            'success',
          );
          onStartDownload(movie.title, size, serverLink.url);
          setIsDownloadsVisible(false);
          setResolvingServerUrl(null);
          return;
        }

        let resolvedDirect: string | null = null;
        try {
          resolvedDirect = await scraper.scrapeDirectFileHost(serverLink.url);
        } catch (err: any) {
          if (sessionId !== resolutionSessionIdRef.current) {
            return;
          }
          if (scraper.isDirectFileUrl(serverLink.url)) {
            scraper.log(
              `[DownloadFlow] Direct URL detected: ${serverLink.url}`,
              'info',
            );
            scraper.log(
              `[DownloadFlow] Resolution successful: ${serverLink.url}`,
              'success',
            );
            scraper.log(
              `[DownloadFlow] Starting download: ${movie.title}`,
              'success',
            );
            onStartDownload(movie.title, size, serverLink.url);
            setIsDownloadsVisible(false);
          } else {
            scraper.log(
              `[DownloadFlow] Resolution failed: ${serverLink.url}`,
              'warn',
            );
            setDownloadError(
              'Unable to prepare download.\nThis source requires additional verification.',
            );
          }
          setResolvingServerUrl(null);
          return;
        }

        if (sessionId !== resolutionSessionIdRef.current) {
          return;
        }

        if (resolvedDirect && scraper.isDirectFileUrl(resolvedDirect)) {
          scraper.log(
            `[DownloadFlow] Resolution successful: ${resolvedDirect}`,
            'success',
          );
          scraper.log(
            `[DownloadFlow] Starting download: ${movie.title}`,
            'success',
          );
          onStartDownload(movie.title, size, resolvedDirect);
          setIsDownloadsVisible(false);
        } else if (scraper.isDirectFileUrl(serverLink.url)) {
          scraper.log(
            `[DownloadFlow] Direct URL detected: ${serverLink.url}`,
            'info',
          );
          scraper.log(
            `[DownloadFlow] Resolution successful: ${serverLink.url}`,
            'success',
          );
          scraper.log(
            `[DownloadFlow] Starting download: ${movie.title}`,
            'success',
          );
          onStartDownload(movie.title, size, serverLink.url);
          setIsDownloadsVisible(false);
        } else {
          scraper.log(
            '[DownloadFlow] Resolution failed: Could not obtain direct download URL',
            'warn',
          );
          setDownloadError(
            'Unable to prepare download.\nThis source requires additional verification.',
          );
        }
        setResolvingServerUrl(null);
      } catch (err: any) {
        if (sessionId !== resolutionSessionIdRef.current) {
          return;
        }

        let errorMsg = err?.message || 'Unable to prepare download.';
        if (
          err &&
          (err.type === 'PORTAL_ACCESS_DENIED' ||
            err.type === 'INTERACTIVE_BROWSER_REQUIRED' ||
            err.type === 'EXTERNAL_BROWSER_REQUIRED' ||
            err.statusCode === 403)
        ) {
          errorMsg =
            'Unable to prepare download.\nThis source requires additional verification.';
        }

        setDownloadError(errorMsg);
        setResolvingUrl(null);
        setResolvingMirrorUrl(null);
        setResolvingFinalUrl(null);
        setResolvingServerUrl(null);
      } finally {
        unsubscribeProgress();
      }
    },
    [
      isAnyResolving,
      movie.title,
      onStartDownload,
    ],
  );

  if (isLoading) {
    return <MovieSkeleton />;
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
      <ScrollView
        ref={scrollViewRef}
        style={styles.body}
        contentContainerStyle={styles.bodyContent}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={handleScroll}>
        {/* Parallax Hero Banner */}
        <MovieHero movie={movie} scrollY={scrollY} />

        {/* Inline Load Error Banner */}
        {Boolean(movie.loadError) && (
          <View style={styles.loadErrorCard}>
            <Icon name="cloud-offline-outline" size={24} color="#f59e0b" />
            <View style={styles.flexOne}>
              <Text style={styles.loadErrorTitle}>Could not load full details</Text>
              <Text style={styles.loadErrorSub}>{movie.loadError}</Text>
            </View>
            {onRetryLoad && (
              <TouchableOpacity
                style={styles.retryBtn}
                onPress={onRetryLoad}
                activeOpacity={0.8}>
                <Text style={styles.retryBtnText}>Retry</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* Info & Expandable story */}
        <MovieInfo
          movie={movie}
          onPosterPress={() => {
            if (movie.screenshots && movie.screenshots.length > 0) {
              setGalleryIndex(0);
            }
          }}
        />

        {/* Pressable scale action buttons */}
        <MovieActionButtons
          movie={movie}
          isWatchlisted={isWatchlisted}
          onToggleWatchlist={onToggleWatchlist || (() => {})}
          onDownloadPress={() => setIsDownloadsVisible(true)}
        />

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
          onScreenshotPress={index => setGalleryIndex(index)}
        />

        {/* Bottom Sheet Download Selector Modal */}
        <MovieDownloads
          visible={isDownloadsVisible}
          onClose={() => setIsDownloadsVisible(false)}
          movie={movie}
          isAnyResolving={isAnyResolving}
          resolvingUrl={resolvingUrl}
          resolvingMirrorUrl={resolvingMirrorUrl}
          resolvingFinalUrl={resolvingFinalUrl}
          resolvingServerUrl={resolvingServerUrl}
          handleLinkPress={handleLinkPress}
          error={downloadError}
          onRetry={() => lastSelectedLink && handleLinkPress(lastSelectedLink)}
          onClearError={() => setDownloadError(null)}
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
      </ScrollView>

      {/* Floating Header Overlay */}
      <View style={styles.floatingHeader}>
        <Animated.View style={[styles.headerBg, {opacity: headerBgOpacity}]} />
        <Animated.View
          style={[styles.headerBorder, {opacity: headerBorderOpacity}]}
        />
        <View style={styles.headerContent}>
          <BackButton onPress={onBack} color={movieTheme.colors.text} />

          {/* Header Title (Fades in on scroll) */}
          <Animated.Text
            style={[styles.headerTitle, {opacity: titleOpacity}]}
            numberOfLines={1}>
            {formatDisplayTitle(movie.title)}
          </Animated.Text>

          <View style={styles.headerRightActions}>
            <TouchableOpacity
              style={styles.headerButton}
              onPress={handleShare}
              activeOpacity={0.7}
              accessibilityLabel="Share Movie">
              <Icon
                name="share-social-outline"
                size={20}
                color={movieTheme.colors.text}
              />
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.headerButton,
                isWatchlisted && styles.headerButtonActive,
              ]}
              onPress={onToggleWatchlist}
              activeOpacity={0.7}
              accessibilityLabel="Add to Watchlist">
              <Icon
                name={isWatchlisted ? 'bookmark' : 'bookmark-outline'}
                size={20}
                color={
                  isWatchlisted
                    ? movieTheme.colors.primary
                    : movieTheme.colors.text
                }
              />
            </TouchableOpacity>
          </View>
        </View>
      </View>

      {/* Professional Full-Screen Image Gallery / Slider Modal */}
      <Modal
        visible={galleryIndex !== null}
        transparent
        animationType="fade"
        statusBarTranslucent={true}
        onRequestClose={() => setGalleryIndex(null)}>
        <StatusBar
          barStyle="light-content"
          backgroundColor="rgba(0, 0, 0, 0.95)"
          translucent={true}
          animated={true}
        />
        <View style={styles.galleryModalContainer}>
          {/* Header Bar */}
          <View style={styles.galleryHeader}>
            <View style={styles.galleryCounterBadge}>
              <Text style={styles.galleryCounterText}>
                {galleryIndex !== null && movie.screenshots
                  ? `${galleryIndex + 1} / ${movie.screenshots.length}`
                  : ''}
              </Text>
            </View>
            <TouchableOpacity
              style={styles.galleryCloseBtn}
              onPress={() => setGalleryIndex(null)}
              activeOpacity={0.7}
              accessibilityLabel="Close gallery preview">
              <Icon name="close" size={24} color="#FFFFFF" />
            </TouchableOpacity>
          </View>

          {/* Full Screen Image Slider */}
          {galleryIndex !== null && movie.screenshots && (
            <FlatList
              ref={galleryFlatListRef}
              data={movie.screenshots}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              keyExtractor={(_, idx) => `screenshot-${idx}`}
              initialScrollIndex={galleryIndex}
              getItemLayout={(_, idx) => ({
                length: SCREEN_WIDTH,
                offset: SCREEN_WIDTH * idx,
                index: idx,
              })}
              onMomentumScrollEnd={e => {
                const newIndex = Math.round(
                  e.nativeEvent.contentOffset.x / SCREEN_WIDTH,
                );
                setGalleryIndex(newIndex);
              }}
              renderItem={({item}) => (
                <View style={styles.gallerySlide}>
                  <Image
                    source={{uri: item}}
                    style={styles.galleryImage}
                    resizeMode="contain"
                  />
                </View>
              )}
            />
          )}

          {/* Left Nav Arrow */}
          {galleryIndex !== null && galleryIndex > 0 && (
            <TouchableOpacity
              style={[styles.galleryNavBtn, styles.galleryNavLeft]}
              onPress={() => {
                const prevIndex = galleryIndex - 1;
                setGalleryIndex(prevIndex);
                galleryFlatListRef.current?.scrollToIndex({
                  index: prevIndex,
                  animated: true,
                });
              }}
              activeOpacity={0.7}>
              <Icon name="chevron-back" size={24} color="#FFFFFF" />
            </TouchableOpacity>
          )}

          {/* Right Nav Arrow */}
          {galleryIndex !== null &&
            movie.screenshots &&
            galleryIndex < movie.screenshots.length - 1 && (
              <TouchableOpacity
                style={[styles.galleryNavBtn, styles.galleryNavRight]}
                onPress={() => {
                  const nextIndex = galleryIndex + 1;
                  setGalleryIndex(nextIndex);
                  galleryFlatListRef.current?.scrollToIndex({
                    index: nextIndex,
                    animated: true,
                  });
                }}
                activeOpacity={0.7}>
                <Icon name="chevron-forward" size={24} color="#FFFFFF" />
              </TouchableOpacity>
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
          backgroundColor="#101217"
          translucent={true}
          animated={true}
        />
        <SafeAreaView style={styles.modalContainer}>
          <View style={styles.browserHeader}>
            <TouchableOpacity
              style={styles.browserHeaderBtn}
              onPress={handleClose}>
              <Text style={styles.browserHeaderBtnText}>✕ Close</Text>
            </TouchableOpacity>

            <View style={styles.browserHeaderNav}>
              <TouchableOpacity
                style={[
                  styles.browserHeaderBtn,
                  !canGoBack && styles.browserHeaderBtnDisabled,
                  {marginLeft: 12},
                ]}
                disabled={!canGoBack}
                onPress={handleBack}
                hitSlop={{top: 12, bottom: 12, left: 4, right: 20}}>
                <View
                  style={{flexDirection: 'row', alignItems: 'center', gap: 4}}>
                  <Icon name="chevron-back" size={14} color="#FFFFFF" />
                  <Text style={styles.browserHeaderBtnText}>Back</Text>
                </View>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.browserHeaderBtn}
                onPress={handleReload}>
                <View
                  style={{flexDirection: 'row', alignItems: 'center', gap: 4}}>
                  <Icon name="reload" size={12} color="#FFFFFF" />
                  <Text style={styles.browserHeaderBtnText}>Reload</Text>
                </View>
              </TouchableOpacity>

              {isBrowserLoading && (
                <ActivityIndicator
                  size="small"
                  color={movieTheme.colors.primary}
                  style={styles.loaderIcon}
                />
              )}
            </View>

            <TouchableOpacity
              style={styles.browserHeaderBtn}
              onPress={handleOpenExternal}>
              <View
                style={{flexDirection: 'row', alignItems: 'center', gap: 4}}>
                <Icon name="globe-outline" size={12} color="#FFFFFF" />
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
                  openExternalBrowserOnce(
                    syntheticEvent.nativeEvent.url || interactiveUrl,
                  );
                }}
              />
            </View>
          ) : null}
        </SafeAreaView>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: movieTheme.colors.background,
  },
  floatingHeader: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: Platform.OS === 'ios' ? 100 : (StatusBar.currentHeight || 24) + 56,
    zIndex: 10,
  },
  headerBg: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#09090B',
  },
  headerBorder: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  headerContent: {
    flex: 1,
    paddingTop:
      Platform.OS === 'ios' ? 44 : (StatusBar.currentHeight || 24) + 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
  },
  headerTitle: {
    color: movieTheme.colors.text,
    fontSize: 20,
    fontWeight: '800',
    flex: 1,
    textAlign: 'center',
    marginHorizontal: 12,
  },
  headerButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  headerButtonActive: {
    backgroundColor: 'rgba(139, 92, 246, 0.15)',
    borderColor: movieTheme.colors.primary,
  },
  headerRightActions: {
    flexDirection: 'row',
    gap: 8,
  },
  body: {
    flex: 1,
  },
  bodyContent: {
    paddingBottom: 90,
  },
  galleryModalContainer: {
    flex: 1,
    backgroundColor: '#000000',
    justifyContent: 'center',
    alignItems: 'center',
  },
  galleryHeader: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 44 : (StatusBar.currentHeight || 24) + 10,
    left: 16,
    right: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    zIndex: 20,
  },
  galleryCounterBadge: {
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
  },
  galleryCounterText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  galleryCloseBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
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
  galleryNavBtn: {
    position: 'absolute',
    top: '50%',
    marginTop: -22,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    zIndex: 20,
  },
  galleryNavLeft: {
    left: 16,
  },
  galleryNavRight: {
    right: 16,
  },
  modalContainer: {
    flex: 1,
    backgroundColor: movieTheme.colors.background,
  },
  browserHeader: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: movieTheme.colors.card,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: movieTheme.colors.border,
  },
  browserHeaderBtn: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: movieTheme.radius.sm,
    backgroundColor: 'rgba(255,255,255,0.03)',
  },
  browserHeaderBtnDisabled: {
    opacity: 0.3,
  },
  browserHeaderBtnText: {
    ...typography.tokens.label,

    color: movieTheme.colors.text,
    
  },
  browserHeaderNav: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  loaderIcon: {
    marginLeft: 8,
  },
  webViewWrapper: {
    flex: 1,
  },
  flexOne: {
    flex: 1,
  },
  loadErrorCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(245, 158, 11, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.3)',
    borderRadius: movieTheme.radius.md,
    marginHorizontal: 16,
    marginTop: 12,
    padding: 12,
    gap: 12,
  },
  loadErrorTitle: {
    ...typography.tokens.bodyMedium,
    color: '#fbbf24',
    fontWeight: '700',
    fontSize: 14,
  },
  loadErrorSub: {
    ...typography.tokens.caption,
    color: 'rgba(255, 255, 255, 0.7)',
    fontSize: 12,
    marginTop: 2,
  },
  retryBtn: {
    backgroundColor: '#f59e0b',
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: movieTheme.radius.sm,
  },
  retryBtnText: {
    ...typography.tokens.button,
    color: '#000000',
    fontWeight: '800',
    fontSize: 12,
  },
});
export default MovieDetailsScreen;
