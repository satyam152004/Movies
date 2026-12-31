import React, {useState, useEffect, useCallback, useRef} from 'react';
import {
  StatusBar,
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  Alert,
  FlatList,
  Image,
  BackHandler,
  Platform,
  Animated,
  Easing,
  Linking,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Icon from 'react-native-vector-icons/Ionicons';
import {PreferencesStorage} from './src/services/storage/preferences.storage';
import {LibraryStorage} from './src/services/storage/library.storage';
import {useCatalog} from './src/hooks/useCatalog';
import {HomeScreen} from './src/screens/HomeScreen';
import {SearchScreen} from './src/screens/SearchScreen';
import {MovieDetailScreen} from './src/screens/MovieDetail';
// @ts-ignore
import {TMDB_API_KEY} from '@env';
import {CollectionScreen} from './src/screens/CollectionScreen';
import {DownloadManagerScreen} from './src/screens/DownloadManager';
import {ProfileScreen} from './src/screens/ProfileScreen';
import {HiddenWebView} from './src/components/HiddenWebView';
import {CatalogItem, MovieDetail} from './src/data/models';
import {ScraperService} from './src/services/scraper.service';
import {DownloadService} from './src/services/download.service';
import {
  DownloadPreparationService,
  DownloadPrepState,
} from './src/services/downloadPreparation.service';
import {DownloadPreparationPill} from './src/components/feedback/DownloadPreparationPill';
import {MovieDownloads} from './src/components/movie/MovieDownloads';
import {TmdbService} from './src/services/tmdb.service';
import {colors, radius, spacing, zIndex, layout} from './src/theme';
import {MovieCard} from './src/components/cards/MovieCard';
import {EmptyState} from './src/components/feedback/EmptyState';
import {typography} from './src/theme';

type ActiveTab = 'home' | 'search' | 'downloads' | 'watchlist' | 'profile';
type ActiveScreen = 'main' | 'detail' | 'collection';
interface NavigationEntry {
  activeTab: ActiveTab;
  screen: ActiveScreen;
  selectedMovie: MovieDetail | null;
  collectionParams: {
    title: string;
    items: CatalogItem[];
    type: string;
  } | null;
}

function App(): React.JSX.Element {
  const [activeTab, setActiveTab] = useState<ActiveTab>('home');
  const [screen, setScreen] = useState<ActiveScreen>('main');
  const [selectedMovie, setSelectedMovie] = useState<MovieDetail | null>(null);
  const [autoPlayStreamUrl, setAutoPlayStreamUrl] = useState<string | null>(
    null,
  );
  const [collectionParams, setCollectionParams] = useState<{
    title: string;
    items: CatalogItem[];
    type: string;
  } | null>(null);

  // Navigation History Stack
  const [history, setHistory] = useState<NavigationEntry[]>([]);
  const historyRef = useRef<NavigationEntry[]>([]);
  historyRef.current = history;

  // Ref to allow child screens (like MovieDetailsScreen) to intercept Back press
  const childBackHandlerRef = useRef<(() => boolean) | null>(null);
  const homeScrollToTopRef = useRef<(() => void) | null>(null);
  const detailRequestIdRef = useRef<number>(0);
  const screenRef = useRef<ActiveScreen>('main');
  screenRef.current = screen;
  const activeTabRef = useRef<ActiveTab>('home');
  activeTabRef.current = activeTab;
  const selectedMovieRef = useRef<MovieDetail | null>(null);
  selectedMovieRef.current = selectedMovie;
  const collectionParamsRef = useRef<{
    title: string;
    items: CatalogItem[];
    type: string;
  } | null>(null);
  collectionParamsRef.current = collectionParams;

  // Smooth native-driver enter/exit transitions for MovieDetails & Collection overlays
  const detailEnterOpacity = useRef(new Animated.Value(1)).current;
  const detailEnterTranslateY = useRef(new Animated.Value(0)).current;
  const [closingMovie, setClosingMovie] = useState<MovieDetail | null>(null);
  const closingOpacity = useRef(new Animated.Value(0)).current;
  const closingTranslateY = useRef(new Animated.Value(0)).current;

  const collectionEnterOpacity = useRef(new Animated.Value(1)).current;
  const collectionEnterTranslateY = useRef(new Animated.Value(0)).current;
  const [closingCollection, setClosingCollection] = useState<{
    title: string;
    items: CatalogItem[];
    type: string;
  } | null>(null);
  const closingCollectionOpacity = useRef(new Animated.Value(0)).current;
  const closingCollectionTranslateY = useRef(new Animated.Value(0)).current;

  const isSameNavigationEntry = (
    a?: NavigationEntry | null,
    b?: NavigationEntry | null,
  ) => {
    if (!a || !b) {
      return false;
    }
    return (
      a.activeTab === b.activeTab &&
      a.screen === b.screen &&
      a.selectedMovie?.url === b.selectedMovie?.url &&
      a.collectionParams?.title === b.collectionParams?.title
    );
  };

  const navigateTo = (nextState: Partial<NavigationEntry>) => {
    const curTab = activeTabRef.current;
    const curScreen = screenRef.current;
    const curMovie = selectedMovieRef.current;
    const curCollection = collectionParamsRef.current;

    const currentState: NavigationEntry = {
      activeTab: curTab,
      screen: curScreen,
      selectedMovie: curMovie ? {...curMovie} : null,
      collectionParams: curCollection ? {...curCollection} : null,
    };

    // Clear any lingering exit transition when opening a new screen
    setClosingMovie(null);
    setClosingCollection(null);

    // Determine if this is tab switching or tab tapping
    if (nextState.activeTab !== undefined) {
      if (nextState.activeTab !== curTab) {
        // Tab changed: clear history
        historyRef.current = [];
        setHistory([]);
      } else if (nextState.screen === 'main') {
        // Active tab tapped again: pop to root
        historyRef.current = [];
        setHistory([]);
      }
    } else if (
      curScreen === 'detail' &&
      nextState.screen === 'detail' &&
      nextState.selectedMovie?.url &&
      curMovie?.url === nextState.selectedMovie.url
    ) {
      // Refreshing/retrying the same movie detail screen: update in place without pushing duplicate history
    } else {
      const lastEntry = historyRef.current[historyRef.current.length - 1];
      if (!isSameNavigationEntry(lastEntry, currentState)) {
        const updated = [...historyRef.current, currentState];
        historyRef.current = updated;
        setHistory(updated);
      }
    }

    // Apply the navigation target states
    const targetScreen = nextState.screen ?? curScreen;
    const isOpeningDetail =
      targetScreen === 'detail' &&
      (curScreen !== 'detail' ||
        nextState.selectedMovie?.url !== curMovie?.url);
    const isOpeningCollection =
      targetScreen === 'collection' &&
      (curScreen !== 'collection' ||
        nextState.collectionParams?.title !== curCollection?.title);

    if (nextState.activeTab !== undefined) {
      activeTabRef.current = nextState.activeTab;
      setActiveTab(nextState.activeTab);
    }
    if (nextState.screen !== undefined) {
      screenRef.current = nextState.screen;
      setScreen(nextState.screen);
    }
    if (nextState.selectedMovie !== undefined) {
      selectedMovieRef.current = nextState.selectedMovie;
      setSelectedMovie(nextState.selectedMovie);
    }
    if (nextState.collectionParams !== undefined) {
      collectionParamsRef.current = nextState.collectionParams;
      setCollectionParams(nextState.collectionParams);
    }

    if (isOpeningDetail) {
      detailEnterOpacity.setValue(0);
      detailEnterTranslateY.setValue(24);
      Animated.parallel([
        Animated.timing(detailEnterOpacity, {
          toValue: 1,
          duration: 180,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(detailEnterTranslateY, {
          toValue: 0,
          duration: 210,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start();
    }

    if (isOpeningCollection) {
      collectionEnterOpacity.setValue(0);
      collectionEnterTranslateY.setValue(20);
      Animated.parallel([
        Animated.timing(collectionEnterOpacity, {
          toValue: 1,
          duration: 180,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(collectionEnterTranslateY, {
          toValue: 0,
          duration: 210,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start();
    }
  };

  const triggerCollectionExitAnimation = useCallback(
    (
      collectionSnapshot: {
        title: string;
        items: CatalogItem[];
        type: string;
      } | null,
    ) => {
      if (!collectionSnapshot) {
        return;
      }
      setClosingCollection(collectionSnapshot);
      closingCollectionOpacity.setValue(1);
      closingCollectionTranslateY.setValue(0);
      Animated.parallel([
        Animated.timing(closingCollectionOpacity, {
          toValue: 0,
          duration: 170,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(closingCollectionTranslateY, {
          toValue: 24,
          duration: 170,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start(({finished}) => {
        if (finished) {
          setClosingCollection(prev =>
            prev?.title === collectionSnapshot.title ? null : prev,
          );
        }
      });
    },
    [closingCollectionOpacity, closingCollectionTranslateY],
  );

  const triggerDetailExitAnimation = useCallback(
    (movieSnapshot: MovieDetail | null) => {
      if (!movieSnapshot) {
        return;
      }
      setClosingMovie(movieSnapshot);
      closingOpacity.setValue(1);
      closingTranslateY.setValue(0);
      Animated.parallel([
        Animated.timing(closingOpacity, {
          toValue: 0,
          duration: 170,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(closingTranslateY, {
          toValue: 28,
          duration: 170,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start(({finished}) => {
        if (finished) {
          setClosingMovie(prev =>
            prev?.url === movieSnapshot.url ? null : prev,
          );
        }
      });
    },
    [closingOpacity, closingTranslateY],
  );

  const goBack = useCallback(() => {
    // 1. Check if child screen intercepts back press (modals, sheet, etc.)
    if (childBackHandlerRef.current && childBackHandlerRef.current()) {
      return true;
    }

    const wasDetail = screenRef.current === 'detail';
    const departingMovie = wasDetail ? selectedMovieRef.current : null;
    const wasCollection = screenRef.current === 'collection';
    const departingCollection = wasCollection
      ? collectionParamsRef.current
      : null;

    // Invalidate any in-flight detail fetch so it cannot resurrect or overwrite state after backing out
    if (wasDetail) {
      detailRequestIdRef.current += 1;
      setIsDetailLoading(false);
    }

    // 2. Pop history stack synchronously (avoid nested setState inside another setState updater)
    if (historyRef.current.length > 0) {
      const updated = historyRef.current.slice(0, -1);
      const prevState = historyRef.current[historyRef.current.length - 1];
      historyRef.current = updated;
      setHistory(updated);

      if (prevState) {
        activeTabRef.current = prevState.activeTab;
        screenRef.current = prevState.screen;
        selectedMovieRef.current = prevState.selectedMovie;
        collectionParamsRef.current = prevState.collectionParams;
        setActiveTab(prevState.activeTab);
        setScreen(prevState.screen);
        setSelectedMovie(prevState.selectedMovie);
        setCollectionParams(prevState.collectionParams);

        if (wasDetail && prevState.screen !== 'detail') {
          triggerDetailExitAnimation(departingMovie);
        } else if (wasCollection && prevState.screen !== 'collection') {
          triggerCollectionExitAnimation(departingCollection);
        }
      }
      return true;
    }

    // 3. Fallback: if not on root home screen, go back to home tab root
    if (activeTabRef.current !== 'home' || screenRef.current !== 'main') {
      activeTabRef.current = 'home';
      screenRef.current = 'main';
      selectedMovieRef.current = null;
      collectionParamsRef.current = null;
      historyRef.current = [];
      setActiveTab('home');
      setScreen('main');
      setSelectedMovie(null);
      setCollectionParams(null);
      setHistory([]);
      if (wasDetail) {
        triggerDetailExitAnimation(departingMovie);
      } else if (wasCollection) {
        triggerCollectionExitAnimation(departingCollection);
      }
      return true;
    }

    // 4. Let app exit
    return false;
  }, [triggerDetailExitAnimation, triggerCollectionExitAnimation]);

  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- reserved for debug console toggle
  const [isConsoleVisible, setIsConsoleVisible] = useState(false);
  const [isDetailLoading, setIsDetailLoading] = useState(false);
  const [prepState, setPrepState] = useState<DownloadPrepState>(() =>
    DownloadPreparationService.getInstance().getState(),
  );

  useEffect(() => {
    return DownloadPreparationService.getInstance().subscribe(setPrepState);
  }, []);
  const [watchlist, setWatchlist] = useState<CatalogItem[]>([]);
  // Unfinished preferences: persisted & restored in PreferencesStorage, not yet wired to UI/player/downloader
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [videoQuality, setVideoQuality] = useState<'high' | 'medium' | 'low'>(
    'high',
  );
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [downloadQuality, setDownloadQuality] = useState<
    '1080p' | '720p' | '480p'
  >('1080p');
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [wifiOnly, setWifiOnly] = useState<boolean>(true);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [isConfigLoaded, setIsConfigLoaded] = useState(false);

  // useCatalog SWR hook
  const {
    movies: catalogItems,
    status: catalogStatus,
    isRefreshing: isCatalogRefreshing,
    error: catalogError,
    isOffline: isCatalogOffline,
    lastUpdatedMessage,
    refresh: refreshCatalog,
    loadMore: loadMoreCatalog,
  } = useCatalog(selectedCategory, isConfigLoaded);

  const [isDomainResolving, setIsDomainResolving] = useState(true);
  useEffect(() => {
    if (catalogStatus !== 'idle' && catalogStatus !== 'loading') {
      setIsDomainResolving(false);
    }
  }, [catalogStatus]);

  // Track catalog page locally for loadMoreCatalogHook pagination
  const [catalogPage, setCatalogPage] = useState(1);
  useEffect(() => {
    setCatalogPage(1);
  }, [selectedCategory]);

  const loadMoreCatalogHook = async () => {
    if (catalogStatus === 'loading' || isCatalogRefreshing) {
      return;
    }
    const nextPage = catalogPage + 1;
    await loadMoreCatalog(nextPage);
    setCatalogPage(nextPage);
  };

  // Initialize download service
  DownloadService.getInstance();
  const scraper = ScraperService.getInstance();

  useEffect(() => {
    const loadSettings = async () => {
      try {
        console.info('[Config] Resolving runtime environment variables...');
        // Safe check to seed environment TMDB API key override at runtime
        const processEnv = process.env as any;
        const envKey = processEnv.TMDB_API_KEY || processEnv.REACT_APP_TMDB_API_KEY || TMDB_API_KEY;
        console.info(`[Config Debug] process.env.TMDB_API_KEY: "${processEnv.TMDB_API_KEY ? '******' : 'undefined'}"`);
        console.info(`[Config Debug] Imported TMDB_API_KEY from @env: "${TMDB_API_KEY ? '******' : 'undefined'}"`);
        if (envKey && envKey.trim().length > 0) {
          await AsyncStorage.setItem('@tmdb_api_key_override', envKey.trim());
          console.info('[Config] TMDb configuration override key written.');
        } else {
          console.info('[Config Debug] No envKey found to write to AsyncStorage override.');
        }

        const storedWatchlist = await LibraryStorage.getWatchlist();
        setWatchlist(storedWatchlist);

        const storedVideo = await PreferencesStorage.getVideoQuality();
        setVideoQuality(storedVideo);

        const storedDownload = await PreferencesStorage.getDownloadQuality();
        setDownloadQuality(storedDownload);

        const storedWifi = await PreferencesStorage.getWifiOnly();
        setWifiOnly(storedWifi);

        console.info('[Config] Runtime configuration initialized.');
      } catch (e) {
        console.error('Failed to load initial settings', e);
      } finally {
        setIsConfigLoaded(true);
      }
    };
    loadSettings();
  }, []);

  // Unfinished preference handlers kept intact for future Settings integration
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const handleUpdateVideoQuality = async (val: 'high' | 'medium' | 'low') => {
    setVideoQuality(val);
    await PreferencesStorage.saveVideoQuality(val);
  };

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const handleUpdateDownloadQuality = async (
    val: '1080p' | '720p' | '480p',
  ) => {
    setDownloadQuality(val);
    await PreferencesStorage.saveDownloadQuality(val);
  };

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const handleToggleWifiOnly = async (val: boolean) => {
    setWifiOnly(val);
    await PreferencesStorage.saveWifiOnly(val);
  };

  useEffect(() => {
    const handleHardwareBack = () => {
      return goBack();
    };

    const backHandler = BackHandler.addEventListener(
      'hardwareBackPress',
      handleHardwareBack,
    );

    return () => backHandler.remove();
  }, [goBack]);

  const handleSelectItem = async (
    item: CatalogItem,
    options?: {autoPlayStream?: boolean},
  ) => {
    setAutoPlayStreamUrl(options?.autoPlayStream ? item.url : null);
    detailRequestIdRef.current += 1;
    const requestId = detailRequestIdRef.current;

    scraper.log(
      `Selected item: "${item.title}". Fetching details in background...`,
      'info',
    );

    // Set a partial representation in state and navigate to details instantly!
    const partialMovie: MovieDetail = {
      title: item.title,
      url: item.url,
      imageUrl: item.imageUrl,
      date: '',
      quality: '',
      language: '',
      storyline: '',
      director: '',
      stars: [],
      genres: [],
      screenshots: [],
      categories: [],
      downloadLinks: [],
    };
    navigateTo({
      screen: 'detail',
      selectedMovie: partialMovie,
    });
    setIsDetailLoading(true);
    try {
      const detail = await scraper.scrapeMovieDetail(item.url);
      if (requestId !== detailRequestIdRef.current || screenRef.current !== 'detail') {
        return;
      }
      if (!detail.imageUrl && item.imageUrl) {
        detail.imageUrl = item.imageUrl;
      }

      // Perform TMDB / IMDb enrichment first before displaying details
      console.info(`[App Debug] Performing TMDB/IMDb enrichment 1st for: "${detail.title}"`);
      let finalDetail = detail;
      try {
        finalDetail = await TmdbService.getInstance().enrichMovie(detail);
        if (requestId !== detailRequestIdRef.current || screenRef.current !== 'detail') {
          return;
        }
        if (!finalDetail.imageUrl && item.imageUrl) {
          finalDetail.imageUrl = item.imageUrl;
        }
      } catch (e) {
        console.warn('TMDb enrichment error, using scraped HDHub4u details as fallback', e);
      }
      finalDetail.enrichmentPending = false;

      if (requestId !== detailRequestIdRef.current || screenRef.current !== 'detail') {
        return;
      }
      selectedMovieRef.current = finalDetail;
      setSelectedMovie(finalDetail);
    } catch (err: any) {
      if (requestId !== detailRequestIdRef.current || screenRef.current !== 'detail') {
        return;
      }
      scraper.log(
        `Failed to fetch details for: ${item.title}. Error: ${err.message}`,
        'error',
      );
      const errMovie = {
        ...partialMovie,
        loadError: err.message || 'Failed to load details. Check internet connection.',
      } as MovieDetail;
      selectedMovieRef.current = errMovie;
      setSelectedMovie(errMovie);
    } finally {
      if (requestId === detailRequestIdRef.current) {
        setIsDetailLoading(false);
      }
    }
  };

  const handleToggleWatchlist = async (item: CatalogItem) => {
    try {
      let updatedWatchlist = [...watchlist];
      const isAlreadyAdded = watchlist.some(w => w.url === item.url);

      if (isAlreadyAdded) {
        updatedWatchlist = watchlist.filter(w => w.url !== item.url);
      } else {
        updatedWatchlist.push(item);
      }

      setWatchlist(updatedWatchlist);
      await LibraryStorage.saveWatchlist(updatedWatchlist);
      scraper.log(
        `${isAlreadyAdded ? 'Removed from' : 'Added to'} watchlist: ${
          item.title
        }`,
        'info',
      );
    } catch (e) {
      scraper.log('Failed to save watchlist change', 'error');
    }
  };

  const renderTabContent = () => {
    switch (activeTab) {
      case 'home':
        return (
          <HomeScreen
            items={catalogItems}
            onSelectItem={handleSelectItem}
            onWatchNowItem={item =>
              handleSelectItem(item, {autoPlayStream: true})
            }
            onExplorePress={() => setActiveTab('search')}
            onLoadMore={loadMoreCatalogHook}
            isLoading={catalogStatus === 'loading'}
            selectedCategory={selectedCategory}
            onSelectCategory={setSelectedCategory}
            onSearchPress={() => setActiveTab('search')}
            onProfilePress={() => setActiveTab('profile')}
            watchlist={watchlist}
            onToggleWatchlist={handleToggleWatchlist}
            onViewAllPress={(title, items, type) => {
              navigateTo({
                screen: 'collection',
                collectionParams: {title, items, type},
              });
            }}
            isRefreshing={isCatalogRefreshing}
            onRefresh={refreshCatalog}
            lastUpdatedMessage={lastUpdatedMessage}
            isOffline={isCatalogOffline}
            error={catalogError}
            scrollToTopRef={homeScrollToTopRef}
          />
        );
      case 'search':
        return (
          <SearchScreen
            items={catalogItems}
            onSelectItem={handleSelectItem}
            onProfilePress={() => setActiveTab('profile')}
            onViewAllPress={(title, items, type) => {
              navigateTo({
                screen: 'collection',
                collectionParams: {title, items, type},
              });
            }}
          />
        );
      case 'downloads':
        return (
          <DownloadManagerScreen
            onBack={goBack}
            onSelectItem={handleSelectItem}
            onBrowsePress={() =>
              navigateTo({screen: 'main', activeTab: 'home'})
            }
          />
        );
      case 'watchlist':
        return renderWatchlistScreen();
      case 'profile':
        return renderProfileScreen();
      default:
        return null;
    }
  };

  const renderWatchlistScreen = () => {
    const safeAreaTop = layout.getTopSafeArea();
    return (
      <View style={styles.tabContainer}>
        <View
          style={[
            styles.screenHeader,
            {paddingTop: safeAreaTop, height: 56 + safeAreaTop},
          ]}>
          <Text style={styles.screenTitle}>My Watchlist</Text>
          <View style={styles.countBadge}>
            <Text style={styles.countText}>
              {watchlist.length} {watchlist.length === 1 ? 'item' : 'items'}
            </Text>
          </View>
        </View>

        {watchlist.length === 0 ? (
          <EmptyState
            icon={
              <Icon
                name="bookmark-outline"
                size={28}
                color={colors.accentPrimary}
              />
            }
            title="Your watchlist is empty"
            description="Save movies and shows you want to watch later."
            actionTitle="Browse movies"
            actionVariant="secondary"
            onAction={() => navigateTo({screen: 'main', activeTab: 'home'})}
          />
        ) : (
          <FlatList
            data={watchlist}
            keyExtractor={item => item.url}
            renderItem={({item}) => (
              <View style={styles.gridCardWrapper}>
                <MovieCard
                  item={item}
                  onPress={() => handleSelectItem(item)}
                  isWatchlisted={true}
                  onWatchlistPress={() => handleToggleWatchlist(item)}
                />
              </View>
            )}
            numColumns={3}
            columnWrapperStyle={styles.gridRowWrapper}
            contentContainerStyle={styles.gridListContent}
            showsVerticalScrollIndicator={false}
          />
        )}
      </View>
    );
  };

  const renderProfileScreen = () => {
    return <ProfileScreen onSwitchTab={setActiveTab} />;
  };

  const handleStartDownloadGlobal = useCallback(
    async (
      title: string,
      size: string,
      url: string,
      imageUrl?: string,
      moviePageUrl?: string,
      resolution?: string,
    ) => {
      try {
        const service = DownloadService.getInstance();
        await service.startDownload(
          title,
          size,
          url,
          imageUrl,
          moviePageUrl,
          {resolution},
        );
        const startOutcome = service.getLastStartOutcome();

        if (screenRef.current === 'detail') {
          const detailSnapshot: NavigationEntry = {
            activeTab: activeTabRef.current,
            screen: screenRef.current,
            selectedMovie: selectedMovieRef.current
              ? {...selectedMovieRef.current}
              : null,
            collectionParams: collectionParamsRef.current
              ? {...collectionParamsRef.current}
              : null,
          };
          const updated = [...historyRef.current, detailSnapshot];
          historyRef.current = updated;
          setHistory(updated);
        }
        activeTabRef.current = 'downloads';
        screenRef.current = 'main';
        setActiveTab('downloads');
        setScreen('main');

        if (startOutcome?.outcome === 'already_active') {
          const statusTitle =
            startOutcome.existingStatus === 'pending'
              ? 'Already in queue'
              : startOutcome.existingStatus === 'paused'
              ? 'Download paused'
              : 'Already downloading';
          const qualityNote = resolution
            ? ` (${resolution} resolved to the same source URL)`
            : '';
          Alert.alert(
            statusTitle,
            `This movie is already in your Downloads list${qualityNote}.`,
          );
        } else if (startOutcome?.outcome === 'already_completed') {
          Alert.alert(
            'Already downloaded',
            'This file is already downloaded and saved in your offline library.',
          );
        }
      } catch (err: any) {
        Alert.alert(
          'Download Error',
          `Failed to enqueue download: ${err.message}`,
        );
      }
    },
    [],
  );

  const renderDetailOverlay = () => {
    const activeMovie =
      screen === 'detail' && selectedMovie ? selectedMovie : null;
    const displayMovie = activeMovie || closingMovie;
    if (!displayMovie) {
      return null;
    }

    const isExiting = !activeMovie && Boolean(closingMovie);
    const isAlreadyWatchlist = watchlist.some(
      w => w.url === displayMovie.url,
    );
    const catalogItemRepresentation: CatalogItem = {
      title: displayMovie.title,
      url: displayMovie.url,
      imageUrl: displayMovie.imageUrl || '',
    };

    const animStyle = isExiting
      ? {
          opacity: closingOpacity,
          transform: [{translateY: closingTranslateY}],
        }
      : {
          opacity: detailEnterOpacity,
          transform: [{translateY: detailEnterTranslateY}],
        };

    return (
      <Animated.View
        pointerEvents={isExiting ? 'none' : 'auto'}
        style={[styles.overlayScreen, styles.detailOverlayZ, animStyle]}>
        <MovieDetailScreen
          key={displayMovie.url}
          movie={displayMovie}
          onBack={goBack}
          onSelectItem={handleSelectItem}
          autoPlayStream={Boolean(
            autoPlayStreamUrl && displayMovie.url === autoPlayStreamUrl,
          )}
          onAutoPlayHandled={() => setAutoPlayStreamUrl(null)}
          onRetryLoad={() => {
            if (displayMovie) {
              handleSelectItem({
                title: displayMovie.title,
                url: displayMovie.url,
                imageUrl: displayMovie.imageUrl || '',
              });
            }
          }}
          childBackHandlerRef={childBackHandlerRef}
          onStartDownload={(
            title,
            size,
            url,
            imageUrl,
            moviePageUrl,
            resolution,
          ) =>
            handleStartDownloadGlobal(
              title,
              size,
              url,
              imageUrl || displayMovie.imageUrl,
              moviePageUrl || displayMovie.url,
              resolution,
            )
          }
          isWatchlisted={isAlreadyWatchlist}
          onToggleWatchlist={() =>
            handleToggleWatchlist(catalogItemRepresentation)
          }
          isLoading={isExiting ? false : isDetailLoading}
          activeTab={activeTab}
          onNavigateTab={tab => {
            navigateTo({
              screen: 'main',
              activeTab: tab,
            });
          }}
        />
      </Animated.View>
    );
  };

  const renderCollectionOverlay = () => {
    const isActiveCollection =
      Boolean(collectionParams) &&
      (screen === 'collection' ||
        (screen === 'detail' &&
          history.some(entry => entry.screen === 'collection')));
    const displayCollection = isActiveCollection
      ? collectionParams
      : closingCollection;

    if (!displayCollection) {
      return null;
    }

    const isExiting = !isActiveCollection && Boolean(closingCollection);

    const handleLoadMoreCollection = () => {
      if (displayCollection.type === 'latest') {
        loadMoreCatalogHook();
      }
    };

    const collectionItems =
      displayCollection.type === 'latest'
        ? catalogItems
        : displayCollection.items;

    const animStyle = isExiting
      ? {
          opacity: closingCollectionOpacity,
          transform: [{translateY: closingCollectionTranslateY}],
        }
      : {
          opacity: collectionEnterOpacity,
          transform: [{translateY: collectionEnterTranslateY}],
        };

    return (
      <Animated.View
        style={[styles.overlayScreen, styles.collectionOverlayZ, animStyle]}
        pointerEvents={
          !isExiting && screen === 'collection' ? 'auto' : 'none'
        }>
        <CollectionScreen
          title={displayCollection.title}
          items={collectionItems}
          onSelectItem={handleSelectItem}
          onBack={goBack}
          onLoadMore={handleLoadMoreCollection}
          isLoadingMore={catalogStatus === 'loading' && catalogPage > 1}
        />
      </Animated.View>
    );
  };

  const renderContent = () => {
    return (
      <View style={styles.flexOne}>
        <View
          style={styles.flexOne}
          pointerEvents={screen === 'main' ? 'auto' : 'none'}>
          {renderTabContent()}
        </View>
        {renderCollectionOverlay()}
        {renderDetailOverlay()}
      </View>
    );
  };

  if (isDomainResolving) {
    return (
      <View style={styles.splashContainer}>
        <StatusBar
          barStyle="light-content"
          backgroundColor="transparent"
          translucent={true}
        />
        <View style={styles.splashContent}>
          <Image
            source={require('./src/assets/images/logo.png')}
            style={styles.splashIcon}
            resizeMode="contain"
          />
        </View>
        <HiddenWebView />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar
        barStyle="light-content"
        backgroundColor="transparent"
        translucent={true}
      />

      {/* Primary Content Render */}
      <View style={styles.screenWrapper}>{renderContent()}</View>

      {/* Floating Background Download Preparation Pill */}
      <DownloadPreparationPill
        prepState={prepState}
        onPress={() => {
          DownloadPreparationService.getInstance().expandSheet();
        }}
        onCancel={() => {
          DownloadPreparationService.getInstance().cancelPreparation();
        }}
      />

      {/* Global Preparation Modal when user expanded pill away from the movie's detail screen */}
      {prepState.isSheetVisible &&
        prepState.movie &&
        (screen !== 'detail' || selectedMovie?.url !== prepState.movie.url) && (
          <MovieDownloads
            visible={true}
            onClose={() => {
              DownloadPreparationService.getInstance().minimizeToBackground();
            }}
            movie={{
              title: prepState.movie.title,
              url: prepState.movie.url,
              imageUrl: prepState.movie.imageUrl,
              stars: [],
              genres: [],
              categories: [],
              screenshots: [],
              downloadLinks: prepState.link ? [prepState.link] : [],
            }}
            isAnyResolving={prepState.isPreparing}
            resolvingUrl={prepState.resolvingUrl}
            resolvingMirrorUrl={prepState.resolvingMirrorUrl}
            resolvingFinalUrl={prepState.resolvingFinalUrl}
            resolvingServerUrl={prepState.resolvingServerUrl}
            handleLinkPress={link => {
              if (prepState.movie) {
                DownloadPreparationService.getInstance().startPreparation(
                  prepState.movie,
                  link,
                  handleStartDownloadGlobal,
                );
              }
            }}
            error={prepState.error}
            onRetry={() => {
              if (prepState.movie && prepState.link) {
                DownloadPreparationService.getInstance().startPreparation(
                  prepState.movie,
                  prepState.link,
                  handleStartDownloadGlobal,
                );
              }
            }}
            onCancelResolution={() => {
              DownloadPreparationService.getInstance().cancelPreparation();
            }}
            onMinimizeToBackground={() => {
              DownloadPreparationService.getInstance().minimizeToBackground();
            }}
            onOpenBrowser={
              prepState.blockedBrowserUrl
                ? () => {
                    const targetUrl = prepState.blockedBrowserUrl!;
                    DownloadPreparationService.getInstance().clearError();
                    DownloadPreparationService.getInstance().minimizeToBackground();
                    Linking.openURL(targetUrl).catch(() => {});
                  }
                : undefined
            }
            onClearError={() => {
              DownloadPreparationService.getInstance().clearError();
            }}
            resolutionStatusText={prepState.statusText}
            countdownSeconds={prepState.countdownSeconds}
            totalCountdownSeconds={prepState.totalCountdownSeconds}
          />
        )}

      {/* Always Visible Bottom Tab Navigation */}
      <View style={styles.bottomTabBar}>
        {(
          ['home', 'search', 'downloads', 'watchlist', 'profile'] as ActiveTab[]
        ).map(tab => {
          const isActive = activeTab === tab;
          const tabLabel =
            tab === 'home'
              ? 'Home'
              : tab === 'search'
              ? 'Search'
              : tab === 'downloads'
              ? 'Downloads'
              : tab === 'watchlist'
              ? 'Watchlist'
              : 'Profile';
          const iconName =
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
                ? 'arrow-down-circle'
                : 'arrow-down-circle-outline'
              : tab === 'watchlist'
              ? isActive
                ? 'bookmark'
                : 'bookmark-outline'
              : isActive
              ? 'person'
              : 'person-outline';

          return (
            <TouchableOpacity
              key={tab}
              style={styles.tabItem}
              onPress={() => {
                if (tab === 'home' && activeTab === 'home' && screen === 'main') {
                  homeScrollToTopRef.current?.();
                  return;
                }
                navigateTo({
                  screen: 'main',
                  activeTab: tab,
                });
              }}
              activeOpacity={0.8}
              accessibilityRole="tab"
              accessibilityState={{selected: isActive}}
              accessibilityLabel={tabLabel}>
              <Icon
                name={iconName}
                size={21}
                color={
                  isActive ? colors.accentPrimary : colors.textMutedAccessible
                }
              />
              <Text
                style={[
                  styles.tabLabel,
                  isActive ? styles.tabLabelActive : styles.tabLabelInactive,
                ]}
                numberOfLines={1}>
                {tabLabel}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Headless WebView crawler engine */}
      <HiddenWebView />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  splashContainer: {
    flex: 1,
    backgroundColor: colors.background,
    justifyContent: 'center',
    alignItems: 'center',
  },
  splashContent: {
    alignItems: 'center',
    gap: 16,
  },
  splashLogo: {
    ...typography.getInterFontStyle('700'),
    fontSize: 32,
    lineHeight: 38,
    color: colors.textPrimary,
    letterSpacing: -0.3,
  },
  splashIcon: {
    width: 120,
    height: 120,
    borderRadius: 60,
  },
  splashSubtitle: {
    ...typography.tokens.cardTitle,
    color: colors.textMeta,
    marginBottom: 40,
  },
  splashLoader: {
    alignItems: 'center',
    gap: 12,
  },
  splashLoadingText: {
    ...typography.tokens.button,
    color: colors.textMeta,
    textAlign: 'center',
  },
  topNav: {
    height: 56,
    backgroundColor: colors.bgSurface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  navTitle: {
    ...typography.tokens.pageTitle,
    color: colors.textPrimary,
  },
  primaryText: {
    color: colors.accentPrimary,
  },
  consoleBtn: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: radius.sm,
    backgroundColor: colors.accentPrimaryBg,
    borderWidth: 1,
    borderColor: colors.accentPrimaryBorder,
  },
  consoleBtnText: {
    ...typography.tokens.microBadge,
    color: colors.accentPrimary,
  },
  screenWrapper: {
    flex: 1,
  },
  overlayScreen: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: colors.background,
  },
  collectionOverlayZ: {
    zIndex: 10,
    elevation: 10,
  },
  detailOverlayZ: {
    zIndex: 20,
    elevation: 20,
  },
  flexOne: {
    flex: 1,
  },
  spacerWidth: {
    width: 60,
  },
  tabContainer: {
    flex: 1,
    backgroundColor: colors.background,
  },
  screenHeader: {
    height: 56,
    backgroundColor: colors.bgApp,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
  },
  screenTitle: {
    ...typography.tokens.pageTitle,
    color: colors.textPrimary,
  },
  countBadge: {
    backgroundColor: colors.accentPrimaryBg,
    borderWidth: 1,
    borderColor: colors.accentPrimaryBorder,
    borderRadius: radius.xs + 2,
    paddingVertical: 3,
    paddingHorizontal: 8,
  },
  countText: {
    ...typography.tokens.microBadge,
    color: colors.accentPrimary,
  },
  gridListContent: {
    paddingHorizontal: 8,
    paddingTop: spacing.md,
    paddingBottom: layout.bottomBarClearance,
  },
  gridRowWrapper: {
    justifyContent: 'flex-start',
    marginBottom: spacing.sm,
    paddingHorizontal: 8,
  },
  gridCardWrapper: {
    flex: 1,
    paddingHorizontal: 4,
    maxWidth: '33.33%',
  },
  devHeader: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
    backgroundColor: colors.bgSurface,
  },
  devBackBtn: {
    minHeight: 40,
    justifyContent: 'center',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: radius.sm,
    backgroundColor: colors.bgSurfaceHover,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  devBackBtnText: {
    ...typography.tokens.button,
    color: colors.textMeta,
  },
  devHeaderTitle: {
    ...typography.tokens.pageTitle,
    color: colors.textPrimary,
    flex: 1,
    textAlign: 'center',
  },
  bottomTabBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: Platform.OS === 'ios' ? 76 : 64,
    paddingBottom: Platform.OS === 'ios' ? 16 : 6,
    paddingTop: 6,
    backgroundColor: colors.bgSurface,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 8,
  },
  tabItem: {
    minWidth: 56,
    minHeight: 48,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 3,
  },
  tabLabel: {
    ...typography.getInterFontStyle('600'),
    fontSize: 11,
    lineHeight: 13,
  },
  tabLabelActive: {
    color: colors.accentPrimary,
  },
  tabLabelInactive: {
    color: colors.textMutedAccessible,
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: colors.overlay,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: zIndex.loader,
    gap: 16,
  },
  loadingText: {
    ...typography.tokens.metaMedium,
    color: colors.accentPrimary,
  },
  topNavSafeArea: {
    backgroundColor: colors.surface,
  },
  safeContentWrapper: {
    flex: 1,
    backgroundColor: colors.background,
  },
});

export default App;
