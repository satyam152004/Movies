import React, {useState, useMemo, useEffect, useRef} from 'react';
import {
  StyleSheet,
  View,
  FlatList,
  ScrollView,
  TouchableOpacity,
  Text,
  TextInput,
  Image,
  Animated,
  Platform,
  StatusBar,
  ImageStyle,
  Modal,
} from 'react-native';
import {CacheStorage} from '../services/storage/cache.storage';
import {CatalogItem} from '../data/models';
import {
  colors as themeColors,
  radius as themeRadius,
  spacing as themeSpacing,
  typography,
  layout,
} from '../theme';
import {MovieCard} from '../components/cards/MovieCard';
import {AppButton} from '../components/buttons/AppButton';
import {
  SkeletonProvider,
  SkeletonBone,
  GridSkeleton,
  ListFooterSkeleton,
} from '../components/feedback/Skeletons';
import {ScraperService} from '../services/scraper.service';
import Icon from 'react-native-vector-icons/Ionicons';
import {formatDisplayTitle} from '../utils/formatDisplayTitle';
import {VoiceSearchService} from '../services/voiceSearch.service';
import {MovieMetadataResolver} from '../services/movieMetadataResolver';
import {MovieGroup} from '../models/movie.types';
import {groupCatalogItems} from '../utils/movieGrouping';
import {LibraryStorage} from '../services/storage/library.storage';

import {useProfile} from '../hooks/useProfile';

const BUILTIN_AVATARS = [
  {id: 'avatar_popcorn', emoji: '🍿'},
  {id: 'avatar_director', emoji: '🎬'},
  {id: 'avatar_camera', emoji: '🎥'},
  {id: 'avatar_theater', emoji: '🎭'},
  {id: 'avatar_superhero', emoji: '🦸'},
  {id: 'avatar_cool', emoji: '🕶️'},
];

interface SearchScreenProps {
  items: CatalogItem[];
  onSelectItem: (item: CatalogItem) => void;
  onExplorePress?: () => void;
  onProfilePress?: () => void;
  onViewAllPress?: (title: string, items: CatalogItem[], type: string) => void;
}

type FilterType = 'all' | '4k' | '1080p' | 'dual' | 'hevc';

// Cinematic Dark tokens alias mapped directly to centralized src/theme/colors
const colors = {
  background: themeColors.bgApp,
  headerBg: themeColors.bgApp,
  card: themeColors.bgSurface,
  primary: themeColors.accentPrimary,
  primarySolid: themeColors.accentPrimarySolid,
  text: themeColors.textPrimary,
  secondaryText: themeColors.textMeta,
  mutedText: themeColors.textMutedAccessible,
  border: themeColors.borderSubtle,
};

const BROWSE_CATEGORIES = [
  {
    label: 'Action',
    keyword: 'Action',
    image:
      'https://images.unsplash.com/photo-1536440136628-849c177e76a1?w=400&q=80',
  },
  {
    label: 'Sci-Fi',
    keyword: 'Sci-Fi',
    image:
      'https://images.unsplash.com/photo-1451187580459-43490279c0fa?w=400&q=80',
  },
  {
    label: 'Comedy',
    keyword: 'Comedy',
    image:
      'https://images.unsplash.com/photo-1514306191717-452ec28c7814?w=400&q=80',
  },
  {
    label: 'Anime',
    keyword: 'Animated',
    image:
      'https://images.unsplash.com/photo-1578632767115-351597cf2477?w=400&q=80',
  },
  {
    label: 'Horror',
    keyword: 'Horror',
    image:
      'https://images.unsplash.com/photo-1505635339358-30582854bdac?w=400&q=80',
  },
  {
    label: 'Romance',
    keyword: 'Romance',
    image:
      'https://images.unsplash.com/photo-1518199266791-5375a83190b7?w=400&q=80',
  },
  {
    label: 'Thriller',
    keyword: 'Thriller',
    image:
      'https://images.unsplash.com/photo-1509248961158-e54f6934749c?w=400&q=80',
  },
];

// Custom spring-scale interactive component for premium press effects
const ScalePressable: React.FC<{
  onPress: () => void;
  style?: any;
  children: React.ReactNode;
}> = ({onPress, style, children}) => {
  const scale = useRef(new Animated.Value(1)).current;

  const handlePressIn = () => {
    Animated.spring(scale, {
      toValue: 0.96,
      speed: 50,
      bounciness: 4,
      useNativeDriver: true,
    }).start();
  };

  const handlePressOut = () => {
    Animated.spring(scale, {
      toValue: 1,
      speed: 50,
      bounciness: 4,
      useNativeDriver: true,
    }).start();
  };

  return (
    <TouchableOpacity
      activeOpacity={1}
      onPress={onPress}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}>
      <Animated.View style={[style, {transform: [{scale}]}]}>
        {children}
      </Animated.View>
    </TouchableOpacity>
  );
};

// Dedicated 130x195 Horizontal Movie Poster Card (prevents layout stretching)
const HorizontalPosterCard: React.FC<{
  item: CatalogItem;
  onPress: () => void;
}> = ({item, onPress}) => {
  return (
    <ScalePressable onPress={onPress} style={styles.horizontalCardContainer}>
      {item.imageUrl ? (
        <Image
          source={{uri: item.imageUrl}}
          style={styles.horizontalCardPoster}
        />
      ) : (
        <View style={[styles.horizontalCardPoster, styles.posterFallback]} />
      )}
      <View style={styles.horizontalCardMeta}>
        <Text style={styles.horizontalCardTitle} numberOfLines={1}>
          {formatDisplayTitle(item.title)}
        </Text>
        <View style={styles.horizontalCardMetaRow}>
          <Text style={styles.horizontalCardSubText}>
            {item.year || '2026'}
          </Text>
        </View>
      </View>
    </ScalePressable>
  );
};

export const SearchScreen: React.FC<SearchScreenProps> = ({
  items,
  onSelectItem,
  onExplorePress,
  onProfilePress,
  onViewAllPress,
}) => {
  const {profile, getInitials} = useProfile();
  const [search, setSearch] = useState('');
  const [searchResults, setSearchResults] = useState<CatalogItem[]>([]);
  const [enrichedSearchGroups, setEnrichedSearchGroups] = useState<MovieGroup[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [searchPage, setSearchPage] = useState(1);
  const [hasMoreSearch, setHasMoreSearch] = useState(true);
  const [isSearchingMore, setIsSearchingMore] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [isVoiceModalVisible, setIsVoiceModalVisible] = useState(false);
  const [voiceText, setVoiceText] = useState('Listening...');
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const pulseOpacity = useRef(new Animated.Value(0.4)).current;
  const voiceService = useRef(VoiceSearchService.getInstance()).current;

  useEffect(() => {
    let pulseSequence: Animated.CompositeAnimation | null = null;
    if (isVoiceModalVisible) {
      pulseSequence = Animated.loop(
        Animated.parallel([
          Animated.sequence([
            Animated.timing(pulseAnim, {
              toValue: 1.25,
              duration: 1000,
              useNativeDriver: true,
            }),
            Animated.timing(pulseAnim, {
              toValue: 1.0,
              duration: 1000,
              useNativeDriver: true,
            }),
          ]),
          Animated.sequence([
            Animated.timing(pulseOpacity, {
              toValue: 1.0,
              duration: 1000,
              useNativeDriver: true,
            }),
            Animated.timing(pulseOpacity, {
              toValue: 0.4,
              duration: 1000,
              useNativeDriver: true,
            }),
          ]),
        ]),
      );
      pulseSequence.start();
    } else {
      pulseAnim.setValue(1);
      pulseOpacity.setValue(0.4);
    }

    return () => {
      if (pulseSequence) {
        pulseSequence.stop();
      }
    };
  }, [isVoiceModalVisible]);

  useEffect(() => {
    voiceService.setCallbacks({
      onStart: () => {
        setVoiceText('Listening...');
      },
      onEnd: () => {
        // Recognition ended
      },
      onPartialResult: (text: string) => {
        if (text) {
          setVoiceText(text);
        }
      },
      onFinalResult: (text: string) => {
        const clean = text.trim();
        if (clean) {
          setVoiceText(`Recognized: "${clean}"`);
          setTimeout(() => {
            setSearch(clean);
            setIsVoiceModalVisible(false);
          }, 800);
        }
      },
      onError: (errorMsg: string) => {
        setVoiceText(errorMsg);
      },
    });

    return () => {
      voiceService.destroy();
    };
  }, [voiceService]);

  const voiceSuggestions = useMemo(() => {
    if (!items || items.length === 0) {
      return ['Inception', 'Action', 'Batman'];
    }
    const cleanTitles = items
      .map(item => formatDisplayTitle(item.title).split(' (')[0].trim())
      .filter(t => t.length > 0 && t.length < 25);
    return [...new Set(cleanTitles)].slice(0, 3);
  }, [items]);

  const startVoiceSearch = async () => {
    setIsVoiceModalVisible(true);
    setVoiceText('Requesting mic access...');
    const hasPermission = await voiceService.requestPermission();
    if (!hasPermission) {
      setVoiceText('Microphone permission denied.');
      return;
    }

    const available = await voiceService.checkAvailability();
    if (!available) {
      setVoiceText("Voice search isn't available on this device.");
      return;
    }

    setVoiceText('Listening...');
    await voiceService.start();
  };

  const cancelVoiceSearch = async () => {
    await voiceService.cancel();
    setIsVoiceModalVisible(false);
  };

  const focusAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(focusAnim, {
      toValue: isFocused ? 1 : 0,
      duration: 180,
      useNativeDriver: true,
    }).start();
  }, [isFocused]);

  const searchScale = focusAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.02],
  });

  // Load recent searches on mount
  useEffect(() => {
    const loadRecents = async () => {
      try {
        const stored = await CacheStorage.getSearchRecents();
        setRecentSearches(stored);
      } catch (e) {
        console.error('Failed to load recent searches', e);
      }
    };
    loadRecents();
  }, []);

  const fetchSearchPage = async (
    query: string,
    pageNum: number,
    append: boolean,
    signal?: AbortSignal,
  ) => {
    try {
      const results = await ScraperService.getInstance().searchMovies(
        query,
        pageNum,
        signal,
      );
      if (results.length < 15) {
        setHasMoreSearch(false);
      }
      if (append) {
        setSearchResults(prev => [...prev, ...results]);
      } else {
        setSearchResults(results);
      }
    } catch (err: any) {
      if (
        err.name === 'AbortError' ||
        err.message === 'canceled' ||
        err.message?.includes('aborted')
      ) {
        return;
      }
      console.warn('Live search error:', err);
    }
  };

  // Debounced live search
  useEffect(() => {
    if (!search.trim()) {
      setSearchResults([]);
      setSearchPage(1);
      setHasMoreSearch(false);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setSearchPage(1);
    setHasMoreSearch(true);

    const controller = new AbortController();

    const delayDebounceFn = setTimeout(async () => {
      await fetchSearchPage(search, 1, false, controller.signal);
      setIsLoading(false);
      saveRecentSearch(search);
    }, 600); // 600ms debounce

    return () => {
      clearTimeout(delayDebounceFn);
      controller.abort();
    };
  }, [search]);

  const loadMoreSearch = async () => {
    if (isLoading || isSearchingMore || !hasMoreSearch || !search.trim()) {
      return;
    }
    setIsSearchingMore(true);
    const nextPage = searchPage + 1;
    await fetchSearchPage(search, nextPage, true);
    setSearchPage(nextPage);
    setIsSearchingMore(false);
  };

  const saveRecentSearch = async (term: string) => {
    const clean = term.trim();
    if (!clean) {
      return;
    }
    try {
      const filtered = recentSearches.filter(
        s => s.toLowerCase() !== clean.toLowerCase(),
      );
      const updated = [clean, ...filtered].slice(0, 10);
      setRecentSearches(updated);
      await CacheStorage.saveSearchRecents(updated);
    } catch (e) {
      console.error('Failed to save search term', e);
    }
  };

  const deleteRecentSearch = async (term: string) => {
    try {
      const updated = recentSearches.filter(s => s !== term);
      setRecentSearches(updated);
      await CacheStorage.saveSearchRecents(updated);
    } catch (e) {
      console.error('Failed to delete search term', e);
    }
  };

  const clearAllRecentSearches = async () => {
    try {
      setRecentSearches([]);
      await CacheStorage.removeSearchRecents();
    } catch (e) {
      console.error('Failed to clear recent searches', e);
    }
  };

  useEffect(() => {
    let active = true;
    if (searchResults.length > 0) {
      MovieMetadataResolver.resolveGroups(searchResults).then(resolved => {
        if (active && resolved && resolved.length > 0) {
          setEnrichedSearchGroups(resolved);
        }
      });
    } else {
      setEnrichedSearchGroups([]);
    }
    return () => {
      active = false;
    };
  }, [searchResults]);

  const [continueWatchingData, setContinueWatchingData] = useState<
    Array<{item: CatalogItem; progress: number}>
  >([]);

  useEffect(() => {
    let active = true;
    LibraryStorage.getContinueWatching()
      .then(entries => {
        if (!active || !Array.isArray(entries)) return;
        const mapped = entries
          .filter(
            (e: any) =>
              e &&
              e.item &&
              typeof e.progress === 'number' &&
              e.progress > 0,
          )
          .map((e: any) => ({item: e.item as CatalogItem, progress: e.progress}));
        setContinueWatchingData(mapped);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const enrichedSearchResults = useMemo(() => {
    if (enrichedSearchGroups.length > 0) {
      return enrichedSearchGroups.map(group => ({
        ...group.representativeItem,
        imageUrl: group.imageUrl || group.representativeItem.imageUrl,
        rating:
          group.rating !== undefined
            ? group.rating
            : group.representativeItem.rating,
        year: group.year || group.representativeItem.year,
      }));
    }
    return groupCatalogItems(searchResults).map(
      group => group.representativeItem,
    );
  }, [enrichedSearchGroups, searchResults]);

  const displayItems = search ? enrichedSearchResults : items;

  const filteredItems = displayItems;

  const topMatchItem = null as any;

  const gridResults = useMemo(() => {
    return filteredItems;
  }, [filteredItems]);

  const trendingItems = useMemo(() => {
    return items.slice(0, 6);
  }, [items]);

  const popularItems = useMemo(() => items.slice(6, 18), [items]);

  const renderGridCard = ({item}: {item: CatalogItem}) => (
    <View style={styles.gridCardWrapper}>
      <MovieCard item={item} rating={item.rating} onPress={() => onSelectItem(item)} />
    </View>
  );

  const highlightText = (text: string, query: string) => {
    if (!query) {
      return <Text style={styles.suggestionTitleText}>{text}</Text>;
    }
    const parts = text.split(new RegExp(`(${query})`, 'gi'));
    return (
      <Text style={styles.suggestionTitleText}>
        {parts.map((part, i) =>
          part.toLowerCase() === query.toLowerCase() ? (
            <Text key={i} style={styles.highlightText}>
              {part}
            </Text>
          ) : (
            <Text key={i} style={styles.suggestionTitleText}>
              {part}
            </Text>
          ),
        )}
      </Text>
    );
  };

  const renderSuggestions = () => {
    const suggestions = searchResults.slice(0, 6);
    return (
      <View style={styles.suggestionsContainer}>
        <View style={styles.titleWithSubtitle}>
          <Text style={styles.sectionTitle}>Suggestions</Text>
        </View>
        {suggestions.map((item, index) => (
          <TouchableOpacity
            key={`${item.url}-${index}`}
            style={styles.suggestionItem}
            activeOpacity={0.85}
            onPress={() => onSelectItem(item)}>
            {item.imageUrl ? (
              <Image
                source={{uri: item.imageUrl}}
                style={styles.suggestionPoster}
              />
            ) : (
              <View style={[styles.suggestionPoster, styles.posterFallback]} />
            )}
            <View style={styles.suggestionDetails}>
              {highlightText(formatDisplayTitle(item.title), search)}
              <Text style={styles.suggestionMeta}>
                {item.year ? `${item.year}` : 'Movie'}
                {item.resolution ? ` · ${item.resolution}` : ''}
              </Text>
            </View>
            <Icon
              name="arrow-forward-outline"
              size={18}
              color={colors.secondaryText}
              style={styles.suggestionArrow}
            />
          </TouchableOpacity>
        ))}
      </View>
    );
  };

  const renderFooter = () => {
    if (!isSearchingMore) {
      return <View style={{height: 40}} />;
    }
    return (
      <SkeletonProvider accessibilityLabel="Loading more search results">
        <ListFooterSkeleton />
      </SkeletonProvider>
    );
  };

  const renderIdleState = () => {
    if (isFocused && recentSearches.length > 0) {
      return (
        <View style={styles.idleStateContainer}>
          {/* Recent Searches (Netflix Style list) */}
          <View style={styles.recentSection}>
            <View style={styles.sectionHeaderRow}>
              <View style={styles.titleWithSubtitle}>
                <Text style={styles.sectionTitle}>Recent searches</Text>
              </View>
              <TouchableOpacity onPress={clearAllRecentSearches}>
                <Text style={styles.clearAllBtn}>Clear all</Text>
              </TouchableOpacity>
            </View>
            <View style={styles.recentList}>
              {recentSearches.map((term, index) => (
                <View key={`${term}-${index}`} style={styles.recentItem}>
                  <TouchableOpacity
                    style={styles.recentItemLeft}
                    activeOpacity={0.8}
                    onPress={() => setSearch(term)}>
                    <Icon
                      name="time-outline"
                      size={18}
                      color={colors.secondaryText}
                      style={styles.clockIcon}
                    />
                    <Text style={styles.recentText} numberOfLines={1}>
                      {term}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.recentDeleteBtn}
                    onPress={() => deleteRecentSearch(term)}>
                    <Icon name="close" size={18} color={colors.secondaryText} />
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          </View>
        </View>
      );
    }

    return (
      <View style={styles.idleStateContainer}>
        {/* Trending Searches Rank Cards */}
        {trendingItems.length > 0 && (
          <View style={styles.trendingSection}>
            <View style={styles.sectionHeaderRow}>
              <View style={styles.titleWithSubtitle}>
                <Text style={styles.sectionTitle}>Trending today</Text>
                <Text style={styles.sectionSubtitle}>
                  Most searched this week
                </Text>
              </View>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.trendingScroll}>
              {trendingItems.map((item, index) => (
                <View key={item.url} style={styles.trendingCardGap}>
                  <MovieCard
                    item={item}
                    rating={item.rating}
                    width={150}
                    rank={index + 1}
                    onPress={() => onSelectItem(item)}
                  />
                </View>
              ))}
            </ScrollView>
          </View>
        )}

        {/* Browse Categories */}
        <View style={styles.categoriesSection}>
          <View style={styles.sectionHeaderRow}>
            <View style={styles.titleWithSubtitle}>
              <Text style={styles.sectionTitle}>Browse</Text>
              <Text style={styles.sectionSubtitle}>
                Discover movies by genre
              </Text>
            </View>
            {onViewAllPress && (
              <TouchableOpacity
                onPress={() =>
                  onViewAllPress('All Movie Catalog', items, 'latest')
                }
                style={styles.viewAllRow}
                hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}
                accessibilityRole="button"
                accessibilityLabel="View all movies">
                <Text style={styles.clearAllBtn}>View all</Text>
                <Icon
                  name="chevron-forward"
                  size={14}
                  color={colors.primary}
                  style={styles.viewAllChevron}
                />
              </TouchableOpacity>
            )}
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.categoriesScroll}>
            {BROWSE_CATEGORIES.map(cat => (
              <ScalePressable
                key={cat.label}
                onPress={() => setSearch(cat.keyword)}
                style={styles.categoryCard}>
                <Image
                  source={{uri: cat.image}}
                  style={styles.categoryImage as ImageStyle}
                  resizeMode="cover"
                />
                <View style={styles.categoryOverlay} />
                <Text style={styles.categoryText}>{cat.label}</Text>
              </ScalePressable>
            ))}
          </ScrollView>
        </View>

        {/* Continue Watching Section (only rendered when real progress exists) */}
        {continueWatchingData.length > 0 && (
          <View style={styles.trendingSection}>
            <View style={styles.sectionHeaderRow}>
              <View style={styles.titleWithSubtitle}>
                <Text style={styles.sectionTitle}>Continue watching</Text>
                <Text style={styles.sectionSubtitle}>
                  Pick up where you left off
                </Text>
              </View>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.trendingScroll}>
              {continueWatchingData.map(({item, progress}) => (
                <ScalePressable
                  key={item.url}
                  onPress={() => onSelectItem(item)}
                  style={styles.horizontalCardContainer}>
                  <View style={styles.continuePosterWrap}>
                    {item.imageUrl ? (
                      <Image
                        source={{uri: item.imageUrl}}
                        style={styles.horizontalCardPoster}
                      />
                    ) : (
                      <View
                        style={[
                          styles.horizontalCardPoster,
                          styles.posterFallback,
                        ]}
                      />
                    )}
                    <View style={styles.continueProgressTrack}>
                      <View
                        style={[
                          styles.continueProgressFill,
                          {width: `${Math.min(100, Math.max(4, progress))}%`},
                        ]}
                      />
                    </View>
                  </View>
                  <View style={styles.horizontalCardMeta}>
                    <Text style={styles.horizontalCardTitle} numberOfLines={1}>
                      {formatDisplayTitle(item.title)}
                    </Text>
                  </View>
                </ScalePressable>
              ))}
            </ScrollView>
          </View>
        )}

        {/* Popular This Week Section */}
        {popularItems.length > 0 && (
          <View style={styles.trendingSection}>
            <View style={styles.sectionHeaderRow}>
              <View style={styles.titleWithSubtitle}>
                <Text style={styles.sectionTitle}>Popular this week</Text>
                <Text style={styles.sectionSubtitle}>
                  Top rated movies globally
                </Text>
              </View>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.trendingScroll}>
              {popularItems.map(item => (
                <View key={item.url} style={styles.trendingCardGap}>
                  <MovieCard
                    item={item}
                    rating={item.rating}
                    width={130}
                    onPress={() => onSelectItem(item)}
                  />
                </View>
              ))}
            </ScrollView>
          </View>
        )}
      </View>
    );
  };

  const renderResults = () => {
    if (isLoading) {
      return (
        <SkeletonProvider
          accessibilityLabel="Searching catalog"
          style={styles.resultsContainer}>
          <View style={styles.resultsHeaderRow}>
            <SkeletonBone width={80} height={14} borderRadius={4} />
            <SkeletonBone width={110} height={12} borderRadius={4} />
          </View>
          <GridSkeleton count={6} />
        </SkeletonProvider>
      );
    }

    if (filteredItems.length === 0) {
      return (
        <View style={styles.emptyStateContainer}>
          <Icon name="search-outline" size={54} color={colors.secondaryText} />
          <Text style={styles.emptyTitle}>No results found</Text>
          <Text style={styles.emptySubtitle}>
            Try searching for other movies, series, actors, or genres.
          </Text>
          <AppButton
            title="Explore trending"
            variant="secondary"
            size="md"
            onPress={() => setSearch('')}
            style={styles.exploreBtn}
          />
        </View>
      );
    }

    return (
      <View style={styles.resultsContainer}>
        <View style={styles.resultsHeaderRow}>
          <Text style={styles.resultsCount}>
            {filteredItems.length}{' '}
            {filteredItems.length === 1 ? 'result' : 'results'}
          </Text>
          <Text style={styles.sortByText}>Sorted by relevance</Text>
        </View>
        {gridResults.length > 0 && (
          <FlatList
            data={gridResults}
            keyExtractor={(item, index) => `${item.url}-${index}`}
            renderItem={renderGridCard}
            numColumns={3}
            columnWrapperStyle={styles.gridRowWrapper}
            contentContainerStyle={styles.gridListContent}
            showsVerticalScrollIndicator={false}
            onEndReached={loadMoreSearch}
            onEndReachedThreshold={3.0}
            ListFooterComponent={renderFooter}
            scrollEnabled={false} // Nested inside parent ScrollView
          />
        )}
      </View>
    );
  };

  const isTypingState = search.length > 0 && isLoading;
  const safeAreaTop = layout.getTopSafeArea();

  const HEADER_HEIGHT = safeAreaTop + 56 + 48 + 16;

  return (
    <View style={styles.container}>
      {/*
        PREMIUM STICKY HEADER CONTAINER (Fixed top vertical block)
        Keeps Header and Search Bar strictly sticky and fixed.
        Opaque background (#050506) completely covers background content.
      */}
      <View
        style={[
          styles.stickyHeaderBlock,
          {height: HEADER_HEIGHT, paddingTop: safeAreaTop},
        ]}>
        {/* Header */}
        <View style={styles.header}>
          <Text style={styles.headerTitle}>Search</Text>
          <TouchableOpacity
            onPress={onProfilePress}
            activeOpacity={0.7}
            hitSlop={{top: 6, bottom: 6, left: 6, right: 6}}
            style={styles.avatarButton}
            accessibilityRole="button"
            accessibilityLabel="Open profile">
            <View style={styles.avatarCircle}>
              {profile?.avatarId ? (
                <Text style={styles.avatarEmoji}>
                  {BUILTIN_AVATARS.find(a => a.id === profile.avatarId)?.emoji || '🍿'}
                </Text>
              ) : (
                <Text style={styles.avatarText}>{getInitials()}</Text>
              )}
            </View>
          </TouchableOpacity>
        </View>

        {/* Search Bar Container */}
        <View style={styles.searchBarWrapper}>
          <View
            style={[
              styles.searchBar,
              isFocused && styles.searchBarFocused,
            ]}>
            <Icon
              name="search-outline"
              size={18}
              color={isFocused ? colors.primary : colors.mutedText}
              style={styles.searchIcon}
            />
            <TextInput
              style={styles.searchInput}
              value={search}
              onChangeText={setSearch}
              placeholder="Movie, series, shows..."
              placeholderTextColor={colors.mutedText}
              selectionColor={colors.primary}
              onFocus={() => setIsFocused(true)}
              onBlur={() => setIsFocused(false)}
              accessibilityLabel="Search movies, series, or shows"
            />
            {search.length > 0 ? (
              <TouchableOpacity
                onPress={() => setSearch('')}
                style={styles.clearBtn}
                hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}
                accessibilityRole="button"
                accessibilityLabel="Clear search">
                <Icon name="close-circle" size={18} color={colors.secondaryText} />
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                onPress={startVoiceSearch}
                style={styles.micBtn}
                hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="Voice search">
                <Icon
                  name="mic-outline"
                  size={18}
                  color={colors.mutedText}
                  style={styles.micIcon}
                />
              </TouchableOpacity>
            )}
          </View>
        </View>
      </View>

      {/* Main Scroll Content (Starts exactly below the sticky header blocks) */}
      <ScrollView
        style={styles.container}
        contentContainerStyle={[
          styles.scrollContainer,
          {
            paddingTop: HEADER_HEIGHT,
            paddingBottom: layout.bottomBarClearance,
          },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        {/* Search Screen States Switch */}
        {search.length === 0
          ? renderIdleState()
          : isTypingState
          ? renderSuggestions()
          : renderResults()}
      </ScrollView>

      {/* Voice Search Simulation Modal */}
      <Modal
        visible={isVoiceModalVisible}
        transparent
        animationType="fade"
        onRequestClose={cancelVoiceSearch}>
        <View style={styles.voiceModalOverlay}>
          <View style={styles.voiceModalContent}>
            <Text style={styles.voiceListeningStatus}>{voiceText}</Text>
            
            <View style={styles.voiceMicContainer}>
              <Animated.View
                style={[
                  styles.voicePulseCircle,
                  {
                    transform: [{scale: pulseAnim}],
                    opacity: pulseOpacity,
                  },
                ]}
              />
              <View style={styles.voiceMicCircle}>
                <Icon name="mic" size={32} color={themeColors.textPrimary} />
              </View>
            </View>

            <Text style={styles.voiceHelpText}>
              Try saying a movie title, genre, or TV show
            </Text>

            <View style={styles.voiceSuggestionsRow}>
              {voiceSuggestions.map(suggestion => (
                <TouchableOpacity
                  key={suggestion}
                  style={styles.voiceSuggestionTag}
                  onPress={() => {
                    voiceService.cancel();
                    setSearch(suggestion);
                    setIsVoiceModalVisible(false);
                  }}>
                  <Text style={styles.voiceSuggestionTagText}>{suggestion}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <TouchableOpacity
              style={styles.voiceCloseButton}
              onPress={cancelVoiceSearch}
              hitSlop={{top: 6, bottom: 6, left: 6, right: 6}}
              accessibilityRole="button"
              accessibilityLabel="Cancel voice search">
              <Icon
                name="close"
                size={28}
                color={colors.secondaryText}
              />
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: themeColors.background,
  },
  scrollContainer: {
    paddingBottom: layout.bottomBarClearance,
  },
  stickyHeaderBlock: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    backgroundColor: themeColors.background,
    zIndex: 999,
    elevation: 20,
    borderBottomWidth: 1,
    borderBottomColor: themeColors.border,
  },
  header: {
    height: 56,
    paddingHorizontal: 20,
    marginTop: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTitle: {
    ...typography.tokens.pageTitle,
    color: themeColors.textPrimary,
  },
  avatarCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: themeColors.accentPrimary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarText: {
    ...typography.tokens.button,
    color: themeColors.textPrimary,
  },
  avatarButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarEmoji: {
    fontSize: 18,
  },
  searchBarWrapper: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 8,
  },
  searchBar: {
    height: 48,
    borderRadius: themeRadius.search,
    backgroundColor: themeColors.bgSurface,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: themeColors.borderSubtle,
  },
  searchBarFocused: {
    borderColor: themeColors.accentPrimary,
  },
  searchIcon: {
    marginRight: 10,
  },
  searchInput: {
    ...typography.getInterFontStyle('500'),
    fontSize: typography.sizes.sm,
    flex: 1,
    color: themeColors.textPrimary,
    padding: 0,
  },
  micIcon: {
    marginLeft: 10,
  },
  clearBtn: {
    padding: 4,
  },
  idleStateContainer: {
    paddingTop: 12,
  },
  recentSection: {
    marginBottom: 32,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    paddingHorizontal: 20,
    marginBottom: 12, // Gap between title and cards
  },
  titleWithSubtitle: {
    gap: 2,
  },
  sectionTitle: {
    ...typography.tokens.pageTitle,
    color: themeColors.textPrimary,
  },
  sectionSubtitle: {
    ...typography.tokens.metaMedium,
    color: themeColors.textMeta,
  },
  clearAllBtn: {
    ...typography.tokens.button,
    color: themeColors.accentPrimary,
  },
  viewAllRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  viewAllChevron: {
    marginTop: 1,
  },
  continuePosterWrap: {
    position: 'relative',
    width: 130,
    height: 195,
  },
  continueProgressTrack: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 3,
    backgroundColor: themeColors.bgSurfaceHover,
  },
  continueProgressFill: {
    height: '100%',
    backgroundColor: themeColors.accentPrimary,
  },
  recentList: {
    paddingHorizontal: 20,
    gap: 0,
  },
  recentItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 4,
    height: 44,
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: themeColors.borderSubtle,
  },
  recentItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  clockIcon: {
    marginRight: 10,
  },
  recentText: {
    ...typography.tokens.button,

    color: colors.text,
    
  },
  recentDeleteBtn: {
    padding: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trendingSection: {
    marginBottom: 32,
  },
  trendingScroll: {
    paddingHorizontal: 20,
  },
  trendingCardGap: {
    marginRight: 12,
  },
  trendingCard: {
    width: 150, // 150px poster width
    backgroundColor: colors.card,
    borderRadius: themeRadius.card, // Premium card radius
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    position: 'relative',
    marginRight: 16,
  },
  trendingPoster: {
    width: 150,
    height: 220, // 220px poster height
  },
  posterFallback: {
    width: '100%',
    height: '100%',
    backgroundColor: themeColors.elevated,
    justifyContent: 'center',
    alignItems: 'center',
  },
  rankBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: themeColors.bgApp,
    borderWidth: 1.5,
    borderColor: themeColors.accentPrimary,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 5,
  },
  rankText: {
    ...typography.tokens.microBadge,
    color: themeColors.accentPrimary,
  },
  trendingMeta: {
    padding: 10,
    gap: 4,
  },
  trendingTitle: {
    ...typography.tokens.cardTitle,
    fontSize: 12,
    lineHeight: 16,
    color: themeColors.textPrimary,
  },
  trendingMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  trendingSubtitleText: {
    ...typography.tokens.microBadge,
    color: themeColors.textMeta,
  },
  trendingRating: {
    ...typography.tokens.microBadge,
    color: themeColors.statusWarning,
  },
  categoriesSection: {
    marginBottom: 32,
  },
  categoriesScroll: {
    paddingHorizontal: 20,
  },
  categoryCard: {
    width: 150,
    height: 90,
    borderRadius: themeRadius.card, // Premium card radius
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
    borderWidth: 1,
    borderColor: colors.border,
    marginRight: 16,
  },
  categoryImage: {
    ...StyleSheet.absoluteFillObject,
  },
  categoryOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(9, 9, 11, 0.45)',
  },
  categoryText: {
    ...typography.tokens.body,
    fontWeight: '700',

    color: colors.text,
    
    zIndex: 2,
  },
  horizontalCardContainer: {
    width: 130, // Fixed 130px width for horizontal cards
    backgroundColor: colors.card,
    borderRadius: themeRadius.card,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    marginRight: 16,
  },
  horizontalCardPoster: {
    width: 130,
    height: 195, // Fixed 195px height for horizontal cards (130x195)
  },
  horizontalCardMeta: {
    padding: 8,
    gap: 2,
  },
  horizontalCardTitle: {
    ...typography.tokens.cardTitle,
    fontSize: 12,
    lineHeight: 16,
    color: themeColors.textPrimary,
  },
  horizontalCardMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  horizontalCardSubText: {
    ...typography.tokens.microBadge,
    color: themeColors.textMeta,
  },
  horizontalCardRatingText: {
    ...typography.tokens.microBadge,
    color: themeColors.statusWarning,
  },
  suggestionsContainer: {
    paddingHorizontal: 20,
    gap: 14,
    paddingTop: 16,
  },
  suggestionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderRadius: 14,
    padding: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  suggestionPoster: {
    width: 40,
    height: 60,
    borderRadius: 6,
    marginRight: 12,
  },
  suggestionDetails: {
    flex: 1,
    gap: 4,
  },
  suggestionTitleText: {
    ...typography.tokens.button,

    color: colors.text,
    
  },
  highlightText: {
    ...typography.getInterFontStyle('700'),
    color: themeColors.accentPrimary,
  },
  suggestionMeta: {
    ...typography.tokens.caption,
    fontSize: 11,

    color: colors.secondaryText,
    
  },
  suggestionArrow: {
    marginRight: 4,
  },
  resultsContainer: {
    gap: 12,
    paddingTop: 16,
  },
  resultsHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    marginBottom: 4,
  },
  resultsCount: {
    ...typography.tokens.button,
    fontWeight: '700',

    color: colors.text,
    
  },
  sortByText: {
    ...typography.tokens.caption,
    fontSize: 11,
    fontWeight: '700',

    color: colors.secondaryText,
    
  },
  topMatchSection: {
    paddingHorizontal: 20,
    gap: 10,
    marginBottom: 10,
  },
  topMatchBadge: {
    alignSelf: 'flex-start',
    backgroundColor: themeColors.accentPrimaryBg,
    borderWidth: 1,
    borderColor: themeColors.accentPrimaryBorder,
    borderRadius: themeRadius.round,
    paddingVertical: 4,
    paddingHorizontal: 10,
  },
  topMatchBadgeText: {
    ...typography.tokens.sectionLabel,
    color: themeColors.accentPrimary,
  },
  topMatchCard: {
    flexDirection: 'row',
    backgroundColor: colors.card,
    borderRadius: themeRadius.card,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },
  topMatchPoster: {
    width: 130, // 130px Top Match Poster
    height: 190, // 190px Top Match Poster
    borderRadius: themeRadius.cardControl,
    marginRight: 16,
  },
  topMatchDetails: {
    flex: 1,
    justifyContent: 'space-between',
  },
  topMatchTitle: {
    ...typography.tokens.pageTitle,
    color: colors.text,
  },
  topMatchBadgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginVertical: 4,
  },
  yellowBadge: {
    backgroundColor: themeColors.statusWarningBg,
    borderWidth: 1,
    borderColor: themeColors.statusWarningBorder,
    borderRadius: 4,
    paddingVertical: 2,
    paddingHorizontal: 6,
  },
  yellowBadgeText: {
    ...typography.tokens.microBadge,
    color: themeColors.statusWarning,
  },
  borderBadge: {
    backgroundColor: themeColors.bgSurfaceHover,
    borderWidth: 1,
    borderColor: themeColors.borderSubtle,
    borderRadius: 4,
    paddingVertical: 2,
    paddingHorizontal: 6,
  },
  borderBadgeText: {
    ...typography.tokens.microBadge,
    color: themeColors.textMeta,
  },
  topMatchDescription: {
    ...typography.tokens.meta,
    color: colors.secondaryText,
    marginBottom: 6,
  },
  topMatchActions: {
    flexDirection: 'row',
    gap: 8,
  },
  topMatchPlayBtn: {
    flex: 1,
    backgroundColor: themeColors.accentPrimarySolid,
    borderRadius: themeRadius.compactControl,
    height: 44,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
  },
  playIcon: {
    marginRight: 4,
  },
  playText: {
    ...typography.tokens.button,
    color: colors.text,
  },
  topMatchMoreBtn: {
    flex: 1,
    backgroundColor: themeColors.bgSurfaceHover,
    borderWidth: 1,
    borderColor: themeColors.borderSubtle,
    borderRadius: themeRadius.compactControl,
    height: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  moreText: {
    ...typography.tokens.button,
    color: colors.text,
  },
  gridListContent: {
    paddingHorizontal: 8,
    paddingBottom: layout.bottomBarClearance,
  },
  gridRowWrapper: {
    justifyContent: 'flex-start',
    marginBottom: themeSpacing.sm,
    paddingHorizontal: 8,
  },
  gridCardWrapper: {
    flex: 1,
    paddingHorizontal: 4,
    alignItems: 'center',
    maxWidth: '33.33%',
  },
  emptyStateContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 50,
    paddingHorizontal: 32,
    gap: 16,
  },
  emptyTitle: {
    ...typography.tokens.h3,

    color: colors.text,
    
  },
  emptySubtitle: {
    ...typography.tokens.secondary,
    fontWeight: '600',

    color: colors.secondaryText,
    
    textAlign: 'center',
    lineHeight: 18,
  },
  exploreBtn: {
    minWidth: 160,
    marginTop: 8,
  },
  micBtn: {
    padding: 4,
    justifyContent: 'center',
    alignItems: 'center',
  },
  voiceModalOverlay: {
    flex: 1,
    backgroundColor: themeColors.overlay,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  voiceModalContent: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: themeColors.bgSurface,
    borderRadius: themeRadius.large,
    borderWidth: 1,
    borderColor: themeColors.borderSubtle,
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 24,
  },
  voiceListeningStatus: {
    ...typography.tokens.pageTitle,
    color: themeColors.textPrimary,
    textAlign: 'center',
  },
  voiceMicContainer: {
    width: 140,
    height: 140,
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  voicePulseCircle: {
    position: 'absolute',
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: themeColors.accentPrimaryBg,
  },
  voiceMicCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: themeColors.accentPrimary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  voiceHelpText: {
    ...typography.tokens.meta,
    color: themeColors.textMeta,
    textAlign: 'center',
  },
  voiceSuggestionsRow: {
    flexDirection: 'row',
    gap: 10,
    justifyContent: 'center',
    flexWrap: 'wrap',
    marginTop: 4,
  },
  voiceSuggestionTag: {
    backgroundColor: themeColors.bgSurfaceHover,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: themeRadius.round,
    borderWidth: 1,
    borderColor: themeColors.borderSubtle,
  },
  voiceSuggestionTagText: {
    ...typography.tokens.button,
    color: themeColors.textPrimary,
  },
  voiceCloseButton: {
    marginTop: 8,
    minWidth: 44,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
});

export default SearchScreen;
