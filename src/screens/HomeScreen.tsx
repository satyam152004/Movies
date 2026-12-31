import React, {useCallback, useEffect, useMemo, useState, useRef} from 'react';
import {
  ScrollView,
  StyleSheet,
  View,
  Animated,
  Text,
  TouchableOpacity,
  Platform,
  StatusBar,
  Dimensions,
  RefreshControl,
  Image,
} from 'react-native';
import {CatalogItem, DownloadLink, TrailerVideo} from '../data/models';
import LinearGradient from 'react-native-linear-gradient';
import {colors, radius, spacing, typography, layout} from '../theme';
import {HeroBanner, HERO_HEIGHT} from '../components/media/HeroBanner';
import {
  SkeletonProvider,
  SkeletonBone,
  FilterPillsSkeleton,
  RowCarouselSkeleton,
  SectionHeaderSkeleton,
  GridSkeleton,
  ListFooterSkeleton,
} from '../components/feedback/Skeletons';
import {TrailerPlayerModal} from '../components/media/TrailerPlayerModal';
import {MovieStreamModal} from '../components/media/MovieStreamModal';
import {getStreamQualityOptions} from '../components/movie/MovieDownloads';
import {ScraperService} from '../services/scraper.service';
import {
  DownloadPreparationService,
  DownloadPrepState,
} from '../services/downloadPreparation.service';
import {SectionHeader} from '../components/layout/SectionHeader';
import {MovieCard} from '../components/cards/MovieCard';
import {EmptyState} from '../components/feedback/EmptyState';
import {FilterPill} from '../components/feedback/FilterPill';
import Icon from 'react-native-vector-icons/Ionicons';
import {formatDisplayTitle} from '../utils/formatDisplayTitle';
import {useProfile} from '../hooks/useProfile';
import {MovieGroup, MovieSection, SectionConfig, WatchProgress} from '../models/movie.types';
import {groupCatalogItems} from '../utils/movieGrouping';
import {TmdbService, getPrimaryTrailerInfo} from '../services/tmdb.service';
import {MovieMetadataResolver} from '../services/movieMetadataResolver';
import {useRetryableImage} from '../hooks/useRetryableImage';

const BUILTIN_AVATARS = [
  {id: 'avatar_popcorn', emoji: '🍿'},
  {id: 'avatar_director', emoji: '🎬'},
  {id: 'avatar_camera', emoji: '🎥'},
  {id: 'avatar_theater', emoji: '🎭'},
  {id: 'avatar_superhero', emoji: '🦸'},
  {id: 'avatar_cool', emoji: '🕶️'},
];

export interface CategoryFilter {
  label: string;
  path: string | null;
}

const CATEGORIES: CategoryFilter[] = [
  {label: 'All', path: null},
  {label: 'Bollywood', path: 'category/bollywood-movies/'},
  {label: 'Hollywood', path: 'category/hollywood-movies/'},
  {label: 'Hindi dubbed', path: 'category/hindi-dubbed/'},
  {label: 'South Hindi', path: 'category/south-hindi-movies/'},
  {label: 'Web Series', path: 'category/web-series/'},
  {label: '18+', path: 'category/adult/'},
  {label: 'Action', path: 'category/action-movies/'},
  {label: 'Adventure', path: 'category/adventure/'},
  {label: 'Animation', path: 'category/animated-movies/'},
  {label: 'Comedy', path: 'category/comedy-movies/'},
  {label: 'Horror', path: 'category/horror-movies/'},
  {label: 'Sci-Fi', path: 'category/sci-fi/'},
  {label: 'Thriller', path: 'category/thriller/'},
];

const HOME_SECTION_CONFIG: SectionConfig[] = [
  { id: 'continue-watching', title: 'Continue Watching', layout: 'landscape' },
  { id: 'trending', title: 'Trending Now', layout: 'poster' },
  { id: 'top10', title: 'Top 10', layout: 'numbered' },
  { id: 'latest', title: 'Latest Releases', layout: 'poster' },
  { id: 'action', title: 'Action Movies', layout: 'poster', genreFilter: 'Action' },
  { id: 'comedy', title: 'Comedy Hits', layout: 'poster', genreFilter: 'Comedy' },
  { id: 'recommended', title: 'Recommended For You', layout: 'poster' },
  { id: 'collections', title: 'Movie Collections', layout: 'featured' },
];

interface ContinueWatchingCardProps {
  movie: MovieGroup;
  percent: number;
  imageRetryNonce: number;
  onPress: () => void;
}

const ContinueWatchingCard: React.FC<ContinueWatchingCardProps> = ({
  movie,
  percent,
  imageRetryNonce,
  onPress,
}) => {
  const {imageKey, hasValidImage, markFailed} = useRetryableImage(
    movie.imageUrl,
    imageRetryNonce,
  );
  return (
    <TouchableOpacity
      style={styles.landscapeCard}
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={movie.title}>
      {hasValidImage ? (
        <Image
          key={imageKey}
          source={{uri: movie.imageUrl}}
          style={styles.landscapeImage}
          onError={markFailed}
        />
      ) : (
        <View style={[styles.landscapeImage, styles.landscapeFallback]}>
          <Icon
            name="film-outline"
            size={24}
            color={colors.textMutedAccessible}
          />
        </View>
      )}
      <View style={styles.landscapeTitleContainer}>
        <Text numberOfLines={2} style={styles.landscapeTitle}>
          {movie.title}
        </Text>
        {movie.year && <Text style={styles.landscapeYear}>{movie.year}</Text>}
      </View>
      <View style={styles.progressContainer}>
        <View style={[styles.progressBar, {width: `${percent}%`}]} />
      </View>
    </TouchableOpacity>
  );
};

interface HomeScreenProps {
  items: CatalogItem[];
  onSelectItem: (item: CatalogItem) => void;
  onWatchNowItem?: (item: CatalogItem) => void;
  onExplorePress?: () => void;
  onLoadMore?: () => void;
  isLoadingMore?: boolean;
  isLoading?: boolean;
  selectedCategory: string | null;
  onSelectCategory: (categoryPath: string | null) => void;
  onSearchPress?: () => void;
  onProfilePress?: () => void;
  watchlist?: CatalogItem[];
  onToggleWatchlist?: (item: CatalogItem) => void;
  onViewAllPress?: (title: string, items: CatalogItem[], type: string) => void;
  // SWR fields:
  isRefreshing?: boolean;
  onRefresh?: () => void;
  lastUpdatedMessage?: string;
  isOffline?: boolean;
  error?: string | null;
  scrollToTopRef?: React.MutableRefObject<(() => void) | null>;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  items,
  onSelectItem,
  onWatchNowItem: _onWatchNowItem,
  onExplorePress,
  onLoadMore,
  isLoadingMore = false,
  isLoading = false,
  selectedCategory,
  onSelectCategory,
  onSearchPress,
  onProfilePress,
  watchlist = [],
  onToggleWatchlist,
  onViewAllPress,
  isRefreshing = false,
  onRefresh,
  lastUpdatedMessage: _lastUpdatedMessage = '',
  isOffline = false,
  error = null,
  scrollToTopRef,
}) => {
  const {profile, getInitials} = useProfile();
  const scrollY = useRef(new Animated.Value(0)).current;
  const flatListRef = useRef<any>(null);
  const [imageRetryNonce, setImageRetryNonce] = useState(0);

  const handleRefresh = useCallback(() => {
    setImageRetryNonce(n => n + 1);
    onRefresh?.();
  }, [onRefresh]);

  React.useEffect(() => {
    if (!scrollToTopRef) {
      return;
    }
    scrollToTopRef.current = () => {
      flatListRef.current?.scrollToOffset({offset: 0, animated: true});
    };
    return () => {
      scrollToTopRef.current = null;
    };
  }, [scrollToTopRef]);

  // Mock watch progress for demo curation logic
  const [watchProgress] = useState<WatchProgress[]>([
    { movieId: '7-dogs-2026', position: 1200, duration: 7200, updatedAt: Date.now() },
  ]);

  const [trendingSectionMovies, setTrendingSectionMovies] = useState<MovieGroup[]>([]);
  const [top10SectionMovies, setTop10SectionMovies] = useState<MovieGroup[]>([]);
  const [actionSectionMovies, setActionSectionMovies] = useState<MovieGroup[]>([]);
  const [comedySectionMovies, setComedySectionMovies] = useState<MovieGroup[]>([]);
  const [collectionsSectionMovies, setCollectionsSectionMovies] = useState<MovieGroup[]>([]);
  const [enrichedCatalogGroups, setEnrichedCatalogGroups] = useState<MovieGroup[]>([]);
  const [isDiscoveryLoading, setIsDiscoveryLoading] = useState(true);

  React.useEffect(() => {
    let active = true;
    if (items.length > 0) {
      MovieMetadataResolver.resolveGroups(items).then(resolved => {
        if (active && resolved && resolved.length > 0) {
          setEnrichedCatalogGroups(resolved);
        }
      });
    }
    return () => {
      active = false;
    };
  }, [items]);

  // TMDB Primary Featured Movie Group (Trending #1 movie from TMDB)
  const featuredGroup = useMemo(() => {
    if (trendingSectionMovies.length > 0) {
      return trendingSectionMovies[0];
    }
    return null;
  }, [trendingSectionMovies]);

  const featuredMovie = useMemo(() => {
    if (featuredGroup) {
      return featuredGroup.representativeItem;
    }
    return items.length > 0 ? items[0] : null;
  }, [featuredGroup, items]);

  const isFeaturedWatchlisted = useMemo(() => {
    if (!featuredMovie) {
      return false;
    }
    return watchlist.some(w => w.url === featuredMovie.url);
  }, [featuredMovie, watchlist]);

  const [isTrailerModalVisible, setIsTrailerModalVisible] = useState(false);
  const [trailerMovieData, setTrailerMovieData] = useState<{
    trailerKey: string;
    videos?: TrailerVideo[];
    title: string;
    storyline?: string;
    resolution?: string;
    runtime?: number | string;
    posterUrl?: string;
    year?: string;
    rating?: number;
  } | null>(null);
  const [isTrailerLoading, setIsTrailerLoading] = useState(false);
  const heroTrailerReqRef = useRef(0);

  const [homeStreamState, setHomeStreamState] = useState<{
    url: string | null;
    title: string;
    subtitle?: string;
    sourceLink?: DownloadLink;
    movieUrl: string;
    imageUrl?: string;
  } | null>(null);
  const [homeStreamLinks, setHomeStreamLinks] = useState<DownloadLink[]>([]);
  const [homeStreamDetailError, setHomeStreamDetailError] = useState<
    string | null
  >(null);
  const [isFetchingHomeStreamDetail, setIsFetchingHomeStreamDetail] =
    useState(false);
  const [homePrepState, setHomePrepState] = useState<DownloadPrepState>(() =>
    DownloadPreparationService.getInstance().getState(),
  );
  const heroWatchReqRef = useRef(0);

  useEffect(() => {
    return DownloadPreparationService.getInstance().subscribe(setHomePrepState);
  }, []);

  const homeStreamQualityOptions = useMemo(
    () => getStreamQualityOptions(homeStreamLinks),
    [homeStreamLinks],
  );

  const startHomeStreamLink = useCallback(
    async (
      targetMovie: {title: string; url: string; imageUrl?: string},
      link: DownloadLink,
    ) => {
      const prep = DownloadPreparationService.getInstance();
      setHomeStreamDetailError(null);
      setHomeStreamState(prev => ({
        url: prev?.url ?? null,
        title: targetMovie.title,
        subtitle: link.resolution || link.label,
        sourceLink: link,
        movieUrl: targetMovie.url,
        imageUrl: targetMovie.imageUrl,
      }));

      await prep.startPreparation(
        targetMovie,
        link,
        (resolvedTitle, _size, resolvedUrl, _img, _pageUrl, resolution) => {
          setHomeStreamState(prev =>
            prev
              ? {
                  ...prev,
                  url: resolvedUrl,
                  title: resolvedTitle,
                  subtitle: resolution || link.resolution || prev.subtitle,
                  sourceLink: link,
                }
              : null,
          );
        },
        'stream',
      );
    },
    [],
  );

  const handleHeroWatchNowPress = useCallback(async () => {
    if (!featuredMovie) {
      return;
    }
    const reqId = ++heroWatchReqRef.current;
    const movieTitle = featuredGroup?.title || featuredMovie.title;
    const movieImage = featuredGroup?.imageUrl || featuredMovie.imageUrl;

    setHomeStreamDetailError(null);
    setHomeStreamLinks([]);
    setIsFetchingHomeStreamDetail(true);
    setHomeStreamState({
      url: null,
      title: movieTitle,
      movieUrl: featuredMovie.url,
      imageUrl: movieImage,
    });

    try {
      const details = await ScraperService.getInstance().scrapeMovieDetail(
        featuredMovie.url,
      );
      if (reqId !== heroWatchReqRef.current) {
        return;
      }
      setIsFetchingHomeStreamDetail(false);
      const links = details?.downloadLinks || [];
      setHomeStreamLinks(links);
      const options = getStreamQualityOptions(links);
      if (options.length === 0) {
        setHomeStreamDetailError('No streamable sources found for this title.');
        return;
      }
      const preferred =
        options.find(opt => opt.isRecommended) ||
        options.find(opt => opt.resolution.startsWith('720p')) ||
        options.find(opt => opt.resolution.startsWith('1080p')) ||
        options[0];
      await startHomeStreamLink(
        {title: movieTitle, url: featuredMovie.url, imageUrl: movieImage},
        preferred.link,
      );
    } catch {
      if (reqId !== heroWatchReqRef.current) {
        return;
      }
      setIsFetchingHomeStreamDetail(false);
      setHomeStreamDetailError(
        'Unable to load stream sources. Please try again.',
      );
    }
  }, [featuredMovie, featuredGroup, startHomeStreamLink]);

  const handleHeroTrailerPress = async () => {
    if (!featuredMovie) {
      return;
    }
    const reqId = ++heroTrailerReqRef.current;

    const initialInfo = getPrimaryTrailerInfo(
      featuredGroup || (featuredMovie as any),
    );
    let key = initialInfo.activeTrailerKey;
    let videos = featuredGroup?.videos || (featuredMovie as any).videos;
    let storyline = (featuredMovie as any).storyline;
    let runtime = (featuredMovie as any).runtime;

    if (key) {
      setTrailerMovieData({
        trailerKey: key,
        videos,
        title: featuredGroup?.title || featuredMovie.title,
        storyline,
        resolution: featuredMovie.resolution,
        runtime,
        posterUrl: featuredGroup?.imageUrl || featuredMovie.imageUrl,
        year: featuredGroup?.year || featuredMovie.year,
        rating: featuredGroup?.rating ?? featuredMovie.rating,
      });
      setIsTrailerModalVisible(true);
      return;
    }

    setIsTrailerLoading(true);
    try {
      const tmdb = TmdbService.getInstance();
      const enriched = await tmdb.enrichMovie(featuredMovie as any);
      if (reqId !== heroTrailerReqRef.current) {
        return;
      }
      const {activeTrailerKey: enrichedKey} = getPrimaryTrailerInfo(enriched);
      if (enrichedKey) {
        setTrailerMovieData({
          trailerKey: enrichedKey,
          videos: enriched.videos,
          title: enriched.title,
          storyline: enriched.storyline,
          resolution: enriched.quality || featuredMovie.resolution,
          runtime: enriched.runtime,
          posterUrl: enriched.imageUrl || featuredMovie.imageUrl,
          year: featuredGroup?.year || featuredMovie.year,
          rating: enriched.rating ?? featuredMovie.rating,
        });
        setIsTrailerModalVisible(true);
      } else {
        onSelectItem(featuredMovie);
      }
    } catch (err) {
      if (reqId !== heroTrailerReqRef.current) {
        return;
      }
      console.warn('Failed to load hero movie trailer', err);
      onSelectItem(featuredMovie);
    } finally {
      if (reqId === heroTrailerReqRef.current) {
        setIsTrailerLoading(false);
      }
    }
  };

  React.useEffect(() => {
    let active = true;
    const loadHomeSections = async () => {
      setIsDiscoveryLoading(true);
      try {
        const tmdb = TmdbService.getInstance();

        // 1. Fetch TMDB candidates concurrently
        const [trendingList, topRatedList, actionList, comedyList, collectionsList] = await Promise.all([
          tmdb.getTrendingMovies(),
          tmdb.getTopRatedMovies(),
          tmdb.getDiscoverMovies({ withGenres: [28], sortBy: 'popularity.desc' }),
          tmdb.getDiscoverMovies({ withGenres: [35], sortBy: 'popularity.desc' }),
          tmdb.getDiscoverMovies({ sortBy: 'revenue.desc' }),
        ]);

        if (!active) {
          return;
        }

        // 2. Resolve candidates against targeted catalog searches
        const [trending, top10, action, comedy, collections] = await Promise.all([
          MovieMetadataResolver.resolveDiscoverySection(trendingList, 10),
          MovieMetadataResolver.resolveDiscoverySection(topRatedList, 10),
          MovieMetadataResolver.resolveDiscoverySection(actionList, 10),
          MovieMetadataResolver.resolveDiscoverySection(comedyList, 10),
          MovieMetadataResolver.resolveDiscoverySection(collectionsList, 5),
        ]);

        if (!active) {
          return;
        }

        setTrendingSectionMovies(trending);
        setTop10SectionMovies(top10);
        setActionSectionMovies(action);
        setComedySectionMovies(comedy);
        setCollectionsSectionMovies(collections);
      } catch (err) {
        console.warn('[HomeScreen] Failed to prepare targeted discovery sections', err);
      } finally {
        if (active) {
          setIsDiscoveryLoading(false);
        }
      }
    };

    loadHomeSections();
    return () => {
      active = false;
    };
  }, []);

  const latestMovies = useMemo(() => {
    if (enrichedCatalogGroups.length > 0) {
      return enrichedCatalogGroups.slice(0, 10);
    }
    return groupCatalogItems(items).slice(0, 10);
  }, [enrichedCatalogGroups, items]);

  const enrichedItems = useMemo(() => {
    const baseItems =
      enrichedCatalogGroups.length > 0
        ? items.map(item => {
            const group = enrichedCatalogGroups.find(
              g =>
                g.releases.some(r => r.url === item.url) ||
                g.representativeItem.url === item.url,
            );
            if (group) {
              return {
                ...item,
                imageUrl: group.imageUrl || item.imageUrl,
                rating: group.rating !== undefined ? group.rating : item.rating,
                year: group.year || item.year,
              };
            }
            return item;
          })
        : items;

    return groupCatalogItems(baseItems).map(g => g.representativeItem);
  }, [enrichedCatalogGroups, items]);

  const continueWatchingMovies = useMemo(() => {
    const continueWatchingProgress = watchProgress
      .filter(p => p.position > 0 && p.duration > 0 && p.position < p.duration * 0.90)
      .sort((a, b) => b.updatedAt - a.updatedAt);

    const catalogGroups = groupCatalogItems(items);
    const resolved = continueWatchingProgress
      .map(p => catalogGroups.find(m => m.movieId === p.movieId) ||
                trendingSectionMovies.find(m => m.movieId === p.movieId) ||
                top10SectionMovies.find(m => m.movieId === p.movieId))
      .filter((m): m is MovieGroup => !!m);

    const unique = new Map<string, MovieGroup>();
    for (const m of resolved) {
      if (!unique.has(m.movieId)) {
        unique.set(m.movieId, m);
      }
    }
    return Array.from(unique.values());
  }, [items, watchProgress, trendingSectionMovies, top10SectionMovies]);

  const recommendedMovies = useMemo(() => {
    const watchedGenres = new Set<string>();
    continueWatchingMovies.forEach(m => {
      m.genres?.forEach(g => watchedGenres.add(g));
    });
    if (watchedGenres.size > 0) {
      const allScraperGroups = [
        ...groupCatalogItems(items),
        ...trendingSectionMovies,
        ...top10SectionMovies,
        ...actionSectionMovies,
        ...comedySectionMovies,
        ...collectionsSectionMovies,
      ];
      const uniqueGroupsMap = new Map<string, MovieGroup>();
      allScraperGroups.forEach(g => uniqueGroupsMap.set(g.movieId, g));
      const uniqueGroups = Array.from(uniqueGroupsMap.values());

      return uniqueGroups
        .filter(m => !continueWatchingMovies.some(cw => cw.movieId === m.movieId))
        .filter(m => m.genres?.some(g => watchedGenres.has(g)))
        .slice(0, 8);
    }
    return [];
  }, [items, continueWatchingMovies, trendingSectionMovies, top10SectionMovies, actionSectionMovies, comedySectionMovies, collectionsSectionMovies]);

  const sections = useMemo(() => {
    const resultSections: MovieSection[] = [];

    for (const config of HOME_SECTION_CONFIG) {
      let sectionMovies: MovieGroup[] = [];

      switch (config.id) {
        case 'continue-watching':
          sectionMovies = continueWatchingMovies;
          break;
        case 'trending':
          sectionMovies = trendingSectionMovies;
          break;
        case 'top10':
          sectionMovies = top10SectionMovies;
          break;
        case 'latest':
          sectionMovies = latestMovies;
          break;
        case 'recommended':
          sectionMovies = recommendedMovies;
          break;
        case 'collections':
          sectionMovies = collectionsSectionMovies;
          break;
        case 'action':
          sectionMovies = actionSectionMovies;
          break;
        case 'comedy':
          sectionMovies = comedySectionMovies;
          break;
        default:
          break;
      }

      if (sectionMovies.length > 0) {
        resultSections.push({
          id: config.id,
          title: config.title,
          layout: config.layout,
          movies: sectionMovies,
        });
      }
    }

    return resultSections;
  }, [
    continueWatchingMovies,
    trendingSectionMovies,
    top10SectionMovies,
    latestMovies,
    recommendedMovies,
    collectionsSectionMovies,
    actionSectionMovies,
    comedySectionMovies,
  ]);

  // Show skeleton during initial catalog page load OR while discovery search is resolving
  const isSkeletonActive =
    (isLoading && items.length === 0) ||
    (!selectedCategory && isDiscoveryLoading);
  if (isSkeletonActive && !selectedCategory) {
    return (
      <View style={styles.container}>
        <ScrollView
          style={styles.container}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.skeletonScrollContent}>
          <SkeletonProvider accessibilityLabel="Loading home catalog">
            {/* 1:1 HeroBanner Skeleton */}
            <View style={styles.heroSkeletonBox}>
              <SkeletonBone width="100%" height="100%" borderRadius={0} />
              <View style={styles.heroSkeletonOverlay}>
                <SkeletonBone width={78} height={20} borderRadius={radius.xs + 2} />
                <SkeletonBone width="78%" height={26} borderRadius={6} />
                <SkeletonBone width="52%" height={26} borderRadius={6} />
                <View style={styles.heroSkeletonMetaRow}>
                  <SkeletonBone width={42} height={18} borderRadius={radius.xs} />
                  <SkeletonBone width={46} height={18} borderRadius={radius.xs} />
                  <SkeletonBone width={36} height={18} borderRadius={radius.xs} />
                </View>
                <View style={styles.heroSkeletonActions}>
                  <SkeletonBone
                    height={44}
                    borderRadius={radius.cardControl}
                    style={styles.heroSkeletonBtn}
                  />
                  <SkeletonBone
                    height={44}
                    borderRadius={radius.cardControl}
                    style={styles.heroSkeletonBtn}
                  />
                  <SkeletonBone
                    width={44}
                    height={44}
                    borderRadius={radius.cardControl}
                  />
                </View>
              </View>
            </View>

            <FilterPillsSkeleton />

            <View style={styles.skeletonContent}>
              <RowCarouselSkeleton count={4} />
              <RowCarouselSkeleton showRank count={4} />
              <RowCarouselSkeleton variant="landscape" count={3} />
              <View style={styles.sectionHeaderSpacing}>
                <SectionHeaderSkeleton showSeeAll={false} />
              </View>
              <GridSkeleton count={6} />
            </View>
          </SkeletonProvider>
        </ScrollView>

        {/* Keep top floating header interactive */}
        <View style={styles.floatingHeader}>
          <LinearGradient
            colors={['rgba(9, 9, 11, 0.72)', 'rgba(9, 9, 11, 0)']}
            style={styles.headerTopScrim}
            pointerEvents="none"
          />
          <View style={styles.headerContent}>
            <Text style={styles.logoText}>
              Cine<Text style={styles.logoTextPurple}>App</Text>
            </Text>
            <View style={styles.floatingHeaderRight}>
              <TouchableOpacity
                onPress={onSearchPress}
                style={styles.iconButton}
                hitSlop={{top: 4, bottom: 4, left: 4, right: 4}}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="Search movies">
                <Icon name="search-outline" size={22} color={colors.textPrimary} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={onProfilePress}
                style={styles.avatarButton}
                hitSlop={{top: 4, bottom: 4, left: 4, right: 4}}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="Open profile">
                {profile?.avatarId ? (
                  <Text style={styles.avatarEmoji}>
                    {BUILTIN_AVATARS.find(a => a.id === profile.avatarId)?.emoji || '🍿'}
                  </Text>
                ) : (
                  <Text style={styles.avatarText}>{getInitials()}</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </View>
    );
  }

  if (items.length === 0 && !isLoading && !selectedCategory) {
    if (isOffline || error) {
      return (
        <EmptyState
          icon={
            <Icon
              name="cloud-offline-outline"
              size={28}
              color={colors.accentPrimary}
            />
          }
          title={isOffline ? 'Connection offline' : "Couldn't load movies"}
          description={
            isOffline
              ? 'Check your connection and try again'
              : error || 'An error occurred while loading catalog.'
          }
          onAction={handleRefresh}
          actionTitle="Retry"
        />
      );
    }

    return (
      <EmptyState
        icon={<Icon name="film-outline" size={28} color={colors.accentPrimary} />}
        title="Movie library ready"
        description="Go to Profile -> Settings and toggle Developer Mode to start the scraper and sync movie catalogs."
        onAction={onExplorePress}
        actionTitle="Go to browse"
      />
    );
  }

  const headerHeight =
    Platform.OS === 'ios' ? 104 : (StatusBar.currentHeight || 24) + 62;
  const bannerHeight = Math.min(
    Math.max(Dimensions.get('window').height * 0.58, 450),
    550,
  );

  const handleSelectCategory = (path: string | null) => {
    if (path === selectedCategory) {
      flatListRef.current?.scrollToOffset({offset: 0, animated: true});
      return;
    }
    flatListRef.current?.scrollToOffset({offset: 0, animated: false});
    onSelectCategory(path);
  };

  const renderHeader = () => (
    <View style={styles.headerContainer}>
      {(featuredGroup || featuredMovie) && !selectedCategory && (
        <View style={styles.bannerWrapper}>
          <HeroBanner
            title={featuredGroup ? featuredGroup.title : formatDisplayTitle(featuredMovie!.title)}
            backdropUrl={featuredGroup?.backdropUrl}
            imageUrl={featuredGroup?.imageUrl || featuredMovie?.imageUrl}
            year={featuredGroup?.year || featuredMovie?.year}
            rating={featuredGroup?.rating || featuredMovie?.rating}
            resolution={featuredMovie?.resolution}
            isDualAudio={featuredMovie?.isDualAudio}
            imageRetryNonce={imageRetryNonce}
            onWatchNowPress={handleHeroWatchNowPress}
            onPlayPress={handleHeroTrailerPress}
            onTrailerPress={handleHeroTrailerPress}
            isTrailerLoading={isTrailerLoading}
            onInfoPress={() => onSelectItem(featuredMovie!)}
            isWatchlisted={isFeaturedWatchlisted}
            onWatchlistPress={
              onToggleWatchlist && featuredMovie
                ? () => onToggleWatchlist(featuredMovie)
                : undefined
            }
          />
        </View>
      )}



      <View
        style={[
          styles.content,
          selectedCategory ? styles.contentFiltered : styles.contentUnfiltered,
        ]}>
        {!selectedCategory &&
          sections.map(section => (
            <View key={section.id} style={styles.section}>
              <SectionHeader
                title={section.title}
                seeAllText="View all"
                onPressSeeAll={() => {
                  const rawList = section.movies.map(m => m.representativeItem);
                  onViewAllPress?.(section.title, rawList, section.id);
                }}
              />
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.horizontalScroll}>
                {section.movies.map((movie, index) => {
                  if (section.layout === 'numbered') {
  return (
    <MovieCard
      key={movie.movieId}
      item={movie.representativeItem}
      rating={movie.rating}
      rank={index + 1}
      onPress={() => onSelectItem(movie.representativeItem)}
      width={130}
      imageRetryNonce={imageRetryNonce}
      isWatchlisted={watchlist.some(
        w => w.url === movie.representativeItem.url,
      )}
      onWatchlistPress={
        onToggleWatchlist
          ? () => onToggleWatchlist(movie.representativeItem)
          : undefined
      }
    />
  );
}

                  if (section.layout === 'landscape') {
                    const progress = watchProgress.find(p => p.movieId === movie.movieId);
                    const percent = progress ? (progress.position / progress.duration) * 100 : 0;
                    return (
                      <ContinueWatchingCard
                        key={movie.movieId}
                        movie={movie}
                        percent={percent}
                        imageRetryNonce={imageRetryNonce}
                        onPress={() => onSelectItem(movie.representativeItem)}
                      />
                    );
                  }

                  if (section.layout === 'featured') {
                    // Match card layout width with the standard lists
                    return (
                      <MovieCard
                        key={movie.movieId}
                        item={movie.representativeItem}
                        rating={movie.rating}
                        onPress={() => onSelectItem(movie.representativeItem)}
                        width={130}
                        imageRetryNonce={imageRetryNonce}
                        isWatchlisted={watchlist.some(w => w.url === movie.representativeItem.url)}
                        onWatchlistPress={onToggleWatchlist ? () => onToggleWatchlist(movie.representativeItem) : undefined}
                      />
                    );
                  }

                  // Default Poster layouts (e.g. Trending, Genres, etc)
                  return (
                    <MovieCard
                      key={movie.movieId}
                      item={movie.representativeItem}
                      rating={movie.rating}
                      onPress={() => onSelectItem(movie.representativeItem)}
                      width={130}
                      imageRetryNonce={imageRetryNonce}
                      isWatchlisted={watchlist.some(w => w.url === movie.representativeItem.url)}
                      onWatchlistPress={onToggleWatchlist ? () => onToggleWatchlist(movie.representativeItem) : undefined}
                    />
                  );
                })}
              </ScrollView>
            </View>
          ))}

        <View style={styles.sectionHeaderSpacing}>
          <SectionHeader
            title={
              selectedCategory
                ? (CATEGORIES.find(c => c.path === selectedCategory)?.label ||
                    'Category') + ' catalog'
                : 'Browse all'
            }
          />
        </View>
      </View>
    </View>
  );

  const renderFooter = () => {
    if (!isLoadingMore) {
      return <View style={styles.footerSpacing} />;
    }
    return (
      <SkeletonProvider accessibilityLabel="Loading more movies">
        <ListFooterSkeleton />
      </SkeletonProvider>
    );
  };

  // Animated Transitions for top header blending on scroll
  const headerBgOpacity = scrollY.interpolate({
    inputRange: [0, 80],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });

  const headerBorderOpacity = scrollY.interpolate({
    inputRange: [0, 80],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });

  const currentBannerHeight = featuredMovie && !selectedCategory ? bannerHeight : 0;
  const startTranslateY = Math.max(currentBannerHeight - headerHeight, 0);

  const categoryTranslateY = scrollY.interpolate({
    inputRange: [0, Math.max(startTranslateY, 1)],
    outputRange: [startTranslateY, 0],
    extrapolate: 'clamp',
  });

  return (
    <View style={styles.container}>
      <Animated.FlatList
        ref={flatListRef}
        style={styles.container}
        data={enrichedItems}
        keyExtractor={(item, index) => `${item.url}-${index}`}
        initialNumToRender={12}
        maxToRenderPerBatch={12}
        windowSize={7}
        removeClippedSubviews={Platform.OS === 'android'}
        renderItem={({item}) => (
          <View style={styles.gridCardWrapper}>
            <MovieCard
              item={item}
              rating={item.rating}
              onPress={() => onSelectItem(item)}
              imageRetryNonce={imageRetryNonce}
              isWatchlisted={watchlist.some(w => w.url === item.url)}
              onWatchlistPress={onToggleWatchlist ? () => onToggleWatchlist(item) : undefined}
            />
          </View>
        )}
        numColumns={3}
        columnWrapperStyle={styles.gridRowWrapper}
        contentContainerStyle={[
          styles.gridListContent,
          selectedCategory ? {paddingTop: headerHeight + 60 + 4} : null,
        ]}
        ListHeaderComponent={renderHeader}
        ListFooterComponent={
          isLoading && selectedCategory && items.length === 0 ? (
            <SkeletonProvider accessibilityLabel="Loading category movies">
              <GridSkeleton count={6} />
            </SkeletonProvider>
          ) : selectedCategory && items.length === 0 && !isLoading ? (
            <EmptyState
              icon={
                <Icon
                  name={isOffline || error ? 'cloud-offline-outline' : 'film-outline'}
                  size={28}
                  color={colors.accentPrimary}
                />
              }
              title={
                isOffline
                  ? 'Connection offline'
                  : error
                  ? "Couldn't load category"
                  : 'No movies found'
              }
              description={
                isOffline
                  ? 'Check your connection and try again.'
                  : error || 'No titles available in this category right now.'
              }
              actionTitle={isOffline || error ? 'Retry' : 'Show all movies'}
              onAction={
                isOffline || error
                  ? handleRefresh
                  : () => handleSelectCategory(null)
              }
            />
          ) : (
            renderFooter
          )
        }
        onEndReached={onLoadMore}
        onEndReachedThreshold={3.0}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={Animated.event(
          [{nativeEvent: {contentOffset: {y: scrollY}}}],
          {useNativeDriver: true},
        )}
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={handleRefresh}
              tintColor={colors.primary}
              colors={[colors.primary]}
            />
          ) : undefined
        }
      />

      {/* Sticky Categories Filter Bar */}
      <Animated.View
        style={[
          styles.stickyCategoryContainer,
          {
            transform: [{translateY: categoryTranslateY}],
          },
        ]}>
        <ScrollView
          horizontal
          nestedScrollEnabled={true}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterScroll}
          keyboardShouldPersistTaps="handled">
          {CATEGORIES.map(cat => (
            <FilterPill
              key={cat.label}
              label={cat.label}
              active={selectedCategory === cat.path}
              onPress={() => handleSelectCategory(cat.path)}
            />
          ))}
        </ScrollView>
      </Animated.View>

      {/* Floating Header */}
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
          <Text style={styles.logoText}>
            Cine<Text style={styles.logoTextPurple}>App</Text>
          </Text>
          <View style={styles.floatingHeaderRight}>
            <TouchableOpacity
              onPress={onSearchPress}
              style={styles.iconButton}
              hitSlop={{top: 4, bottom: 4, left: 4, right: 4}}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Search movies">
              <Icon name="search-outline" size={22} color={colors.textPrimary} />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={onProfilePress}
              style={styles.avatarButton}
              hitSlop={{top: 4, bottom: 4, left: 4, right: 4}}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Open profile">
              {profile?.avatarId ? (
                <Text style={styles.avatarEmoji}>
                  {BUILTIN_AVATARS.find(a => a.id === profile.avatarId)?.emoji || '🍿'}
                </Text>
              ) : (
                <Text style={styles.avatarText}>{getInitials()}</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>

      {/* Hero Movie Trailer Player Modal */}
      {trailerMovieData && (
        <TrailerPlayerModal
          visible={isTrailerModalVisible}
          trailerKey={trailerMovieData.trailerKey}
          videos={trailerMovieData.videos}
          movieTitle={trailerMovieData.title}
          storyline={trailerMovieData.storyline}
          quality={trailerMovieData.resolution || 'HD'}
          runtime={trailerMovieData.runtime}
          posterUrl={trailerMovieData.posterUrl}
          year={trailerMovieData.year}
          rating={trailerMovieData.rating}
          primaryCtaMode="details"
          isWatchlisted={isFeaturedWatchlisted}
          activeTab="home"
          onClose={() => setIsTrailerModalVisible(false)}
          onWatchlistPress={
            onToggleWatchlist && featuredMovie
              ? () => onToggleWatchlist(featuredMovie)
              : undefined
          }
          onDownloadPress={() => {
            setIsTrailerModalVisible(false);
            if (featuredMovie) {
              onSelectItem(featuredMovie);
            }
          }}
          onOpenDetails={() => {
            setIsTrailerModalVisible(false);
            if (featuredMovie) {
              onSelectItem(featuredMovie);
            }
          }}
        />
      )}

      {/* Direct Hero Watch Now Stream Modal */}
      <MovieStreamModal
        visible={homeStreamState !== null}
        streamUrl={homeStreamState?.url ?? null}
        title={homeStreamState?.title ?? ''}
        subtitle={homeStreamState?.subtitle}
        qualityOptions={homeStreamQualityOptions}
        selectedQualityUrl={homeStreamState?.sourceLink?.url ?? null}
        selectedSourceLink={homeStreamState?.sourceLink}
        onSelectQuality={link => {
          if (homeStreamState) {
            startHomeStreamLink(
              {
                title: homeStreamState.title,
                url: homeStreamState.movieUrl,
                imageUrl: homeStreamState.imageUrl,
              },
              link,
            );
          }
        }}
        isResolvingStream={
          !homeStreamState?.url &&
          (isFetchingHomeStreamDetail ||
            (homePrepState.mode === 'stream' && homePrepState.isPreparing))
        }
        resolvingStatusText={
          isFetchingHomeStreamDetail
            ? 'Finding video…'
            : homePrepState.mode === 'stream'
              ? homePrepState.statusText
              : null
        }
        prepError={
          homeStreamDetailError ||
          (homePrepState.mode === 'stream' ? homePrepState.error : null)
        }
        blockedBrowserUrl={
          homePrepState.mode === 'stream'
            ? homePrepState.blockedBrowserUrl
            : null
        }
        onRetryPrep={handleHeroWatchNowPress}
        onClose={() => {
          heroWatchReqRef.current += 1;
          setIsFetchingHomeStreamDetail(false);
          if (homePrepState.mode === 'stream' && homePrepState.isPreparing) {
            DownloadPreparationService.getInstance().cancelPreparation();
          }
          setHomeStreamState(null);
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  headerContainer: {
    backgroundColor: colors.background,
  },
  bannerWrapper: {
    position: 'relative',
    width: '100%',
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
  logoText: {
    ...typography.getInterFontStyle('700'),
    color: colors.textPrimary,
    fontSize: 20,
    letterSpacing: -0.2,
  },
  logoTextPurple: {
    color: colors.accentPrimary,
  },
  floatingHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.accentPrimary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarText: {
    ...typography.tokens.button,
    color: colors.textPrimary,
  },
  avatarEmoji: {
    fontSize: 18,
  },
  content: {
    backgroundColor: colors.background,
    gap: 16,
  },
  contentUnfiltered: {
    paddingTop: 52,
    paddingBottom: 8,
  },
  contentFiltered: {
    paddingTop: 12,
    paddingBottom: 4,
  },
  categoryContainer: {
    paddingVertical: 12,
    backgroundColor: colors.background,
  },
  stickyCategoryContainer: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: Platform.OS === 'ios' ? 104 : (StatusBar.currentHeight || 24) + 62,
    height: 52,
    backgroundColor: colors.bgApp,
    zIndex: 9,
    elevation: 9,
    justifyContent: 'center',
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  filterScroll: {
    paddingHorizontal: spacing.md,
    gap: 8,
    alignItems: 'center',
  },
  chip: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: radius.round,
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  chipActive: {
    backgroundColor: colors.accentPrimaryBg,
    borderColor: colors.accentPrimary,
  },
  chipText: {
    ...typography.tokens.button,
    color: colors.textMeta,
  },
  chipTextActive: {
    color: colors.textPrimary,
  },
  section: {
    gap: 8,
  },
  horizontalScroll: {
    paddingHorizontal: spacing.md,
    gap: 12,
  },
  sectionHeaderSpacing: {
    paddingHorizontal: 0,
    marginTop: 0,
    marginBottom: 4,
  },
  gridListContent: {
    backgroundColor: colors.background,
    paddingBottom: layout.bottomBarClearance,
  },
  gridCardWrapper: {
    flex: 1,
    paddingHorizontal: 4,
    alignItems: 'center',
    maxWidth: '33.33%',
  },
  gridRowWrapper: {
    justifyContent: 'flex-start',
    marginBottom: spacing.sm,
    paddingHorizontal: 8,
  },
  footerSpacing: {
    height: 40,
  },
  skeletonScrollContent: {
    paddingBottom: layout.bottomBarClearance,
  },
  heroSkeletonBox: {
    height: HERO_HEIGHT,
    width: '100%',
    position: 'relative',
    backgroundColor: colors.bgApp,
  },
  heroSkeletonOverlay: {
    position: 'absolute',
    bottom: 20,
    left: 16,
    right: 16,
    gap: 8,
  },
  heroSkeletonMetaRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 2,
  },
  heroSkeletonActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 8,
  },
  heroSkeletonBtn: {
    flex: 1,
  },
  skeletonContent: {
    paddingTop: 8,
    gap: 20,
  },
  statusBanner: {
    backgroundColor: colors.bgSurface,
    borderRadius: 8,
    marginHorizontal: spacing.md,
    marginTop: 8,
    marginBottom: 12,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  statusDotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusText: {
    ...typography.tokens.metaMedium,
    color: colors.textMeta,
  },
  landscapeCard: {
    width: 180,
    backgroundColor: colors.bgSurface,
    borderRadius: radius.md,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  landscapeImage: {
    width: '100%',
    height: 100,
    resizeMode: 'cover',
  },
  landscapeFallback: {
    backgroundColor: colors.bgSurfaceHover,
    justifyContent: 'center',
    alignItems: 'center',
  },
  landscapeTitleContainer: {
    padding: spacing.xs,
  },
  landscapeTitle: {
    ...typography.tokens.button,
    color: colors.textPrimary,
    fontSize: 12,
  },
  landscapeYear: {
    ...typography.tokens.microBadge,
    color: colors.textMeta,
    marginTop: 2,
  },
  progressContainer: {
    height: 4,
    backgroundColor: colors.bgSurfaceHover,
    width: '100%',
  },
  progressBar: {
    height: '100%',
    backgroundColor: colors.accentPrimary,
  },
});
