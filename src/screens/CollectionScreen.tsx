import React, {useState, useMemo, useRef} from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  TextInput,
  Animated,
  Platform,
  StatusBar,
  ScrollView,
  TouchableWithoutFeedback,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import {CatalogItem} from '../data/models';
import {MovieCard} from '../components/cards/MovieCard';
import {FilterPill} from '../components/feedback/FilterPill';
import {EmptyState} from '../components/feedback/EmptyState';
import {
  SkeletonProvider,
  ListFooterSkeleton,
} from '../components/feedback/Skeletons';
import {BackButton} from '../components/navigation/BackButton';
import {colors as themeColors, spacing, radius, shadows, typography, layout} from '../theme';

interface CollectionScreenProps {
  title: string;
  items: CatalogItem[];
  onSelectItem: (item: CatalogItem) => void;
  onBack: () => void;
  onLoadMore?: () => void;
  isLoadingMore?: boolean;
}

type FilterType = 'all' | 'movies' | 'tv' | '4k' | 'dual';
type SortType = 'popular' | 'latest' | 'az';

const colors = {
  background: themeColors.bgApp,
  headerBg: themeColors.bgApp,
  card: themeColors.bgSurface,
  elevated: themeColors.bgSurfaceHover,
  primary: themeColors.accentPrimary,
  text: themeColors.textPrimary,
  secondaryText: themeColors.textMeta,
  mutedText: themeColors.textMutedAccessible,
  border: themeColors.borderSubtle,
};

export const CollectionScreen: React.FC<CollectionScreenProps> = ({
  title,
  items,
  onSelectItem,
  onBack,
  onLoadMore,
  isLoadingMore,
}) => {
  const [search, setSearch] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [filter, setFilter] = useState<FilterType>('all');
  const [sortBy, setSortBy] = useState<SortType>('popular');
  const [showSortDropdown, setShowSortDropdown] = useState(false);
  const [headerHeight, setHeaderHeight] = useState(
    Platform.OS === 'ios' ? 240 : 236,
  );

  const scrollY = useRef(new Animated.Value(0)).current;

  const headerBorderOpacity = scrollY.interpolate({
    inputRange: [0, 50],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });

  // Filter items
  const filteredItems = useMemo(() => {
    let result = items;

    // Search query local filtering
    if (search.trim()) {
      const q = search.toLowerCase();
      result = result.filter(item => item.title.toLowerCase().includes(q));
    }

    // Filter Chips
    if (filter === 'movies') {
      result = result.filter(item => {
        const titleLower = item.title.toLowerCase();
        return (
          !titleLower.includes('s01') &&
          !titleLower.includes('s02') &&
          !titleLower.includes('s03') &&
          !titleLower.includes('season') &&
          !titleLower.includes('series') &&
          !titleLower.includes('complete')
        );
      });
    } else if (filter === 'tv') {
      result = result.filter(item => {
        const titleLower = item.title.toLowerCase();
        return (
          titleLower.includes('s01') ||
          titleLower.includes('s02') ||
          titleLower.includes('s03') ||
          titleLower.includes('season') ||
          titleLower.includes('series') ||
          titleLower.includes('complete')
        );
      });
    } else if (filter === '4k') {
      result = result.filter(item => {
        const titleLower = item.title.toLowerCase();
        return titleLower.includes('2160p') || titleLower.includes('4k');
      });
    } else if (filter === 'dual') {
      result = result.filter(item => {
        const titleLower = item.title.toLowerCase();
        return titleLower.includes('dual') || titleLower.includes('hindi');
      });
    }

    // Sorting
    const sorted = [...result];
    if (sortBy === 'latest') {
      sorted.sort((a, b) => {
        const yA = parseInt(a.year || '0', 10);
        const yB = parseInt(b.year || '0', 10);
        return yB - yA;
      });
    } else if (sortBy === 'az') {
      sorted.sort((a, b) => a.title.localeCompare(b.title));
    }

    return sorted;
  }, [items, search, filter, sortBy]);

  const renderCard = ({item}: {item: CatalogItem}) => (
    <View style={styles.gridCardWrapper}>
      <MovieCard item={item} onPress={() => onSelectItem(item)} />
    </View>
  );

  const renderHeader = () => {
    const safeAreaTop = layout.getTopSafeArea();
    return (
      <Animated.View
        onLayout={e => {
          const nextHeight = Math.ceil(e.nativeEvent.layout.height);
          if (nextHeight > 0 && nextHeight !== headerHeight) {
            setHeaderHeight(nextHeight);
          }
        }}
        style={[
          styles.stickyHeader,
          {
            paddingTop: safeAreaTop,
          },
        ]}>
        <View style={styles.headerTopRow}>
          <BackButton onPress={onBack} color={colors.text} />

          {!showSearch ? (
            <View style={styles.titleContainer}>
              <Text style={styles.headerTitle} numberOfLines={1}>
                {title}
              </Text>
              <Text style={styles.headerSubtitle}>
                {filteredItems.length}{' '}
                {filteredItems.length === 1 ? 'result' : 'results'}
              </Text>
            </View>
          ) : (
            <View style={styles.searchBarWrapper}>
              <Icon
                name="search-outline"
                size={18}
                color={colors.secondaryText}
                style={styles.searchBarIcon}
              />
              <TextInput
                style={styles.searchInput}
                value={search}
                onChangeText={setSearch}
                placeholder="Search in collection..."
                placeholderTextColor={colors.secondaryText}
                autoFocus
              />
              {search.length > 0 && (
                <TouchableOpacity onPress={() => setSearch('')}>
                  <Icon name="close-circle" size={16} color={colors.text} />
                </TouchableOpacity>
              )}
            </View>
          )}

          <TouchableOpacity
            onPress={() => {
              if (showSearch) {
                setSearch('');
              }
              setShowSearch(!showSearch);
            }}
            style={styles.iconBtn}
            hitSlop={{top: 6, bottom: 6, left: 6, right: 6}}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={showSearch ? 'Close search' : 'Search collection'}>
            <Icon
              name={showSearch ? 'close' : 'search-outline'}
              size={22}
              color={colors.text}
            />
          </TouchableOpacity>
        </View>

        {/* Sticky Filters row */}
        <View style={styles.filtersWrapper}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterScroll}>
            {(['all', 'movies', 'tv', '4k', 'dual'] as FilterType[]).map(
              type => (
                <FilterPill
                  key={type}
                  label={
                    type === 'all'
                      ? 'All'
                      : type === 'movies'
                      ? 'Movies'
                      : type === 'tv'
                      ? 'TV Shows'
                      : type === '4k'
                      ? '4K UHD'
                      : 'Dual Audio'
                  }
                  active={filter === type}
                  onPress={() => setFilter(type)}
                />
              ),
            )}
          </ScrollView>
        </View>

        {/* Sorting header row */}
        <View style={styles.sortHeaderRow}>
          <TouchableOpacity
            onPress={() => setShowSortDropdown(!showSortDropdown)}
            style={styles.sortDropdownSelector}
            hitSlop={{top: 6, bottom: 6, left: 8, right: 8}}
            activeOpacity={0.8}>
            <Text style={styles.sortDropdownLabel}>
              Sort:{' '}
              {sortBy === 'popular'
                ? 'Popularity'
                : sortBy === 'latest'
                ? 'Latest'
                : 'A-Z'}
            </Text>
            <Icon
              name="chevron-down"
              size={14}
              color={colors.secondaryText}
              style={styles.chevronIcon}
            />
          </TouchableOpacity>
        </View>

        {/* Sort Dropdown Popup + Tap-Outside Backdrop */}
        {showSortDropdown && (
          <>
            <TouchableWithoutFeedback onPress={() => setShowSortDropdown(false)}>
              <View style={styles.sortBackdrop} />
            </TouchableWithoutFeedback>
            <View style={styles.sortDropdownMenu}>
              {(['popular', 'latest', 'az'] as SortType[]).map(sortOption => (
                <TouchableOpacity
                  key={sortOption}
                  style={[
                    styles.sortOptionItem,
                    sortBy === sortOption && styles.sortOptionItemActive,
                  ]}
                  onPress={() => {
                    setSortBy(sortOption);
                    setShowSortDropdown(false);
                  }}
                  activeOpacity={0.85}>
                  <Text
                    style={[
                      styles.sortOptionText,
                      sortBy === sortOption && styles.sortOptionTextActive,
                    ]}>
                    {sortOption === 'popular'
                      ? 'Popularity'
                      : sortOption === 'latest'
                      ? 'Latest Releases'
                      : 'Alphabetical (A-Z)'}
                  </Text>
                  {sortBy === sortOption && (
                    <Icon name="checkmark" size={16} color={colors.primary} />
                  )}
                </TouchableOpacity>
              ))}
            </View>
          </>
        )}
        <Animated.View
          style={[
            styles.headerBorderLine,
            {
              opacity: headerBorderOpacity,
            },
          ]}
        />
      </Animated.View>
    );
  };

  const renderFooter = () => {
    if (!isLoadingMore) {
      return <View style={styles.footerSpacing} />;
    }
    return (
      <SkeletonProvider accessibilityLabel="Loading more titles">
        <ListFooterSkeleton />
      </SkeletonProvider>
    );
  };

  return (
    <View style={styles.container}>
      <StatusBar
        barStyle="light-content"
        backgroundColor="transparent"
        translucent={true}
      />
      {renderHeader()}

      {filteredItems.length === 0 ? (
        <EmptyState
          icon={
            <Icon
              name="film-outline"
              size={54}
              color={colors.secondaryText}
            />
          }
          title="No matching results"
          description="Try adjusting your search queries or filter categories."
        />
      ) : (
        <Animated.FlatList
          data={filteredItems}
          keyExtractor={(item, index) => `${item.url}-${index}`}
          renderItem={renderCard}
          numColumns={3}
          columnWrapperStyle={styles.gridRowWrapper}
          contentContainerStyle={[
            styles.scrollContent,
            {paddingTop: headerHeight},
          ]}
          showsVerticalScrollIndicator={false}
          onScroll={Animated.event(
            [{nativeEvent: {contentOffset: {y: scrollY}}}],
            {useNativeDriver: true},
          )}
          onEndReached={onLoadMore}
          onEndReachedThreshold={0.5}
          ListFooterComponent={renderFooter}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  stickyHeader: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    backgroundColor: colors.headerBg,
    zIndex: 999,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerTopRow: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    justifyContent: 'space-between',
  },

  titleContainer: {
    flex: 1,
    marginLeft: 12,
  },
  headerTitle: {
    ...typography.tokens.pageTitle,
    color: colors.text,
  },
  headerSubtitle: {
    ...typography.tokens.metaMedium,
    color: colors.secondaryText,
    marginTop: 2,
  },
  searchBarWrapper: {
    flex: 1,
    height: 44,
    borderRadius: radius.search,
    backgroundColor: themeColors.bgSurface,
    borderWidth: 1,
    borderColor: themeColors.accentPrimary,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    marginLeft: 12,
    marginRight: 10,
  },
  searchBarIcon: {
    marginRight: 8,
  },
  searchInput: {
    ...typography.getInterFontStyle('500'),
    flex: 1,
    color: colors.text,
    fontSize: typography.sizes.sm,
    padding: 0,
  },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: themeColors.bgSurface,
    borderWidth: 1,
    borderColor: themeColors.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sortBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: -1000,
    zIndex: 998,
  },
  filtersWrapper: {
    minHeight: 42,
    marginTop: 8,
  },
  filterScroll: {
    paddingHorizontal: 16,
    gap: 8,
    alignItems: 'center',
  },
  sortHeaderRow: {
    minHeight: 40,
    borderTopWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  sortDropdownSelector: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingVertical: 6,
  },
  sortDropdownLabel: {
    ...typography.tokens.metaMedium,
    color: colors.secondaryText,
  },
  chevronIcon: {
    marginLeft: 4,
  },
  sortDropdownMenu: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 164 : 144,
    left: 16,
    right: 16,
    backgroundColor: themeColors.bgSurfaceHover,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 6,
    ...shadows.lg,
  },
  sortOptionItem: {
    minHeight: 44,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: radius.compactControl,
  },
  sortOptionItemActive: {
    backgroundColor: themeColors.accentPrimaryBg,
  },
  sortOptionText: {
    ...typography.tokens.button,
    color: colors.secondaryText,
  },
  sortOptionTextActive: {
    color: colors.text,
  },
  scrollContent: {
    paddingHorizontal: 8,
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
  footerSpacing: {
    height: 40,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 32,
    gap: 16,
  },
  emptyTitle: {
    ...typography.tokens.pageTitle,
    color: colors.text,
  },
  emptySubtitle: {
    ...typography.tokens.meta,
    color: colors.secondaryText,
    textAlign: 'center',
  },
  headerBorderLine: {
    height: 1,
    backgroundColor: themeColors.borderSubtle,
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
  },
});
