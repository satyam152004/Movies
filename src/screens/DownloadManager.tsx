import React, {useState, useEffect} from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  Alert,
  FlatList,
  Platform,
  TextInput,
  NativeModules,
} from 'react-native';
import {CacheStorage} from '../services/storage/cache.storage';
import {DownloadService, DownloadRecord} from '../services/download.service';
import {ScraperService} from '../services/scraper.service';
import {colors, radius, spacing, typography, layout} from '../theme';
import Icon from 'react-native-vector-icons/Ionicons';
import {DownloadCard} from '../components/cards/DownloadCard';
import {FilterPill} from '../components/feedback/FilterPill';
import {EmptyState} from '../components/feedback/EmptyState';
import {Container} from '../components/layout/Container';
import {CatalogItem} from '../data/models';
import {formatDisplayTitle} from '../utils/formatDisplayTitle';
import {MovieStreamModal} from '../components/media/MovieStreamModal';
import {ExternalPlayerSheet} from '../components/media/ExternalPlayerSheet';

interface DownloadManagerProps {
  onBack: () => void;
  onSelectItem?: (item: CatalogItem) => void;
  onBrowsePress?: () => void;
}

type TabType = 'all' | 'downloading' | 'completed' | 'failed';

export const DownloadManagerScreen: React.FC<DownloadManagerProps> = ({
  onBack,
  onSelectItem,
  onBrowsePress,
}) => {
  const [downloads, setDownloads] = useState<DownloadRecord[]>([]);
  const [activeTab, setActiveTab] = useState<TabType>('all');
  const [offlinePlayerState, setOfflinePlayerState] = useState<{
    url: string | null;
    title: string;
    subtitle?: string;
    fileName: string;
    error?: string | null;
  } | null>(null);
  const [externalTarget, setExternalTarget] = useState<{
    fileName: string;
    title: string;
  } | null>(null);
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);
  const [catalogCache, setCatalogCache] = useState<CatalogItem[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    const service = DownloadService.getInstance();
    const unsubscribe = (list: DownloadRecord[]) => {
      setDownloads(list);
    };

    service.addListener(unsubscribe);

    const loadCatalogCache = async () => {
      try {
        const cache = await CacheStorage.getCatalogCache();
        if (cache && cache.data) {
          setCatalogCache(cache.data);
        }
      } catch (e) {
        console.log('Failed to load catalog cache in downloads screen', e);
      }
    };
    loadCatalogCache();

    return () => {
      service.removeListener(unsubscribe);
    };
  }, []);

  const handlePause = (id: string) => {
    DownloadService.getInstance().pauseDownload(id);
  };

  const handleResume = (id: string) => {
    DownloadService.getInstance().resumeDownload(id);
  };

  const handleCancel = (id: string) => {
    Alert.alert(
      'Cancel Download',
      'Are you sure you want to cancel this download?',
      [
        {text: 'No', style: 'cancel'},
        {
          text: 'Yes',
          onPress: () => {
            DownloadService.getInstance().cancelDownload(id);
          },
        },
      ],
    );
  };

  const handleRemove = (id: string) => {
    Alert.alert(
      'Delete download?',
      'This will remove the downloaded file from your device.',
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            DownloadService.getInstance().removeDownloadRecord(id);
          },
        },
      ],
    );
  };

  const handleOpenExternal = (task: any) => {
    setExternalTarget({
      fileName: task.fileName,
      title: formatDisplayTitle(task.movieTitle),
    });
  };

  const handlePlayOffline = async (task: any) => {
    const displayTitle = formatDisplayTitle(task.movieTitle);
    setOfflinePlayerState({
      url: null,
      title: displayTitle,
      subtitle: task.resolution,
      fileName: task.fileName,
      error: null,
    });

    try {
      let localUrl: string;
      if (Platform.OS === 'android') {
        const {DownloadModule} = NativeModules;
        localUrl = await DownloadModule.getVideoFileUri(task.fileName);
      } else {
        localUrl = `file:///storage/emulated/0/Download/CineApp/${task.fileName}`;
      }
      setOfflinePlayerState(prev =>
        prev && prev.fileName === task.fileName
          ? {...prev, url: localUrl, error: null}
          : prev,
      );
    } catch {
      setOfflinePlayerState(prev =>
        prev && prev.fileName === task.fileName
          ? {
              ...prev,
              error:
                'Downloaded file could not be found on device storage.',
            }
          : prev,
      );
    }
  };

  // Map Service Record to Domain Task type
  const mapRecordToTask = (record: DownloadRecord) => {
    const matchedItem = catalogCache.find(item => {
      const cleanRecordTitle = record.movieTitle
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')
        .trim();
      const cleanItemTitle = item.title
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')
        .trim();
      return (
        cleanRecordTitle.startsWith(cleanItemTitle) ||
        cleanItemTitle.startsWith(cleanRecordTitle)
      );
    });

    return {
      id: record.id,
      movieTitle: record.movieTitle,
      fileSize: record.fileSize,
      downloadUrl: record.downloadUrl,
      fileName: record.fileName,
      progress: record.progress,
      status: record.status as any,
      downloadSpeed: record.downloadSpeed,
      downloadedSize: record.downloadedSize,
      eta: record.eta,
      logs: record.logs,
      imageUrl: record.imageUrl || matchedItem?.imageUrl,
      moviePageUrl: record.moviePageUrl || matchedItem?.url,
      resolution: record.resolution || matchedItem?.resolution || 'HD',
    };
  };

  const allTasks = downloads.map(mapRecordToTask);

  const downloadingTasks = allTasks.filter(
    task =>
      task.status === 'downloading' ||
      task.status === 'paused' ||
      task.status === 'pending',
  );

  const completedTasks = allTasks.filter(task => task.status === 'completed');

  const failedTasks = allTasks.filter(
    task => task.status === 'failed' || task.status === 'cancelled',
  );

  const counts = {
    all: downloads.length,
    downloading: downloadingTasks.length,
    completed: completedTasks.length,
    failed: failedTasks.length,
  };

  // Status bar offset calculation
  const safeAreaTop = layout.getTopSafeArea();

  const handleOpenMovieDetails = async (task: any) => {
    if (!onSelectItem) {
      return;
    }

    if (task.moviePageUrl) {
      onSelectItem({
        title: task.movieTitle,
        url: task.moviePageUrl,
        imageUrl: task.imageUrl || '',
      });
      return;
    }

    const cleanTarget = task.movieTitle
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .trim();
    const matchedItem = catalogCache.find(item => {
      const cleanItem = item.title
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')
        .trim();
      return (
        cleanTarget.startsWith(cleanItem) || cleanItem.startsWith(cleanTarget)
      );
    });
    if (matchedItem) {
      onSelectItem(matchedItem);
      return;
    }

    // Fallback for older downloads started from Search before moviePageUrl was saved
    try {
      const query = formatDisplayTitle(task.movieTitle).replace(
        /\(\d{4}\)/g,
        '',
      ).trim();
      if (query) {
        const results = await ScraperService.getInstance().searchMovies(query);
        if (results && results.length > 0) {
          onSelectItem(results[0]);
        }
      }
    } catch (e) {
      console.warn('Failed resolving movie detail page from download card', e);
    }
  };

  // Search Filter utility
  const filterBySearch = (tasks: any[]) => {
    if (!searchQuery.trim()) {
      return tasks;
    }
    const q = searchQuery.toLowerCase();
    return tasks.filter(task => task.movieTitle.toLowerCase().includes(q));
  };

  const renderEmptyState = (message: string) => {
    return (
      <EmptyState
        icon={
          <Icon
            name="arrow-down-outline"
            size={28}
            color={colors.accentPrimary}
          />
        }
        title="No downloads"
        description={message}
        actionTitle="Browse movies"
        actionVariant="secondary"
        onAction={onBrowsePress || onBack}
      />
    );
  };

  // Render components for list header (Downloading tasks & headers)
  const renderListHeader = () => {
    const activeDownloading = filterBySearch(downloadingTasks);
    const activeCompleted = filterBySearch(completedTasks);

    return (
      <View style={styles.listHeaderContainer}>
        {/* Render Downloading Section if items exist and "All" or "Downloading" filter is active */}
        {(activeTab === 'all' || activeTab === 'downloading') &&
          activeDownloading.length > 0 && (
            <View style={styles.sectionContainer}>
              <View style={styles.sectionHeaderRow}>
                <Text style={styles.sectionHeaderTitle}>Downloading</Text>
                {activeTab === 'all' && (
                  <TouchableOpacity
                    onPress={() => setActiveTab('downloading')}
                    style={styles.viewAllBtn}
                    hitSlop={{top: 6, bottom: 6, left: 6, right: 6}}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityLabel="View all downloading">
                    <Text style={styles.viewAllText}>View all</Text>
                    <Icon
                      name="chevron-forward"
                      size={14}
                      color={colors.primary}
                    />
                  </TouchableOpacity>
                )}
              </View>
              <View style={styles.sectionListGap}>
                {activeDownloading.map(task => (
                  <DownloadCard
                    key={task.id}
                    task={task}
                    onPause={() => handlePause(task.id)}
                    onResume={() => handleResume(task.id)}
                    onCancel={() => handleCancel(task.id)}
                    onRemove={() => handleRemove(task.id)}
                    onPressMovie={() => handleOpenMovieDetails(task)}
                    onToggleLogs={() =>
                      setExpandedLogId(
                        expandedLogId === task.id ? null : task.id,
                      )
                    }
                    isLogsExpanded={expandedLogId === task.id}
                  />
                ))}
              </View>
            </View>
          )}

        {/* Section Header for Completed items */}
        {activeTab === 'all' && activeCompleted.length > 0 && (
          <Text style={styles.sectionHeaderDownloaded}>Downloaded</Text>
        )}
      </View>
    );
  };

  return (
    <Container style={styles.container}>
      {/* Header with workable search toggle */}
      <View
        style={[
          styles.header,
          {paddingTop: safeAreaTop, height: 56 + safeAreaTop},
        ]}>
        {isSearching ? (
          <>
            <View style={styles.headerLeft}>
              <TextInput
                style={styles.headerSearchInput}
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Search downloads..."
                placeholderTextColor={colors.textSecondary}
                returnKeyType="search"
                accessibilityLabel="Search downloads"
                autoFocus
              />
            </View>
            <View style={styles.headerRight}>
              <TouchableOpacity
                style={styles.headerIconBtn}
                hitSlop={{top: 4, bottom: 4, left: 4, right: 4}}
                onPress={() => {
                  setIsSearching(false);
                  setSearchQuery('');
                }}
                activeOpacity={0.7}
                accessibilityLabel="Close search"
                accessibilityRole="button">
                <Icon
                  name="close"
                  size={22}
                  color={colors.textPrimary}
                />
              </TouchableOpacity>
            </View>
          </>
        ) : (
          <>
            <View style={styles.headerLeft}>
              <Text style={styles.headerTitle}>Downloads</Text>
            </View>
            <View style={styles.headerRight}>
              <TouchableOpacity
                style={styles.headerIconBtn}
                hitSlop={{top: 4, bottom: 4, left: 4, right: 4}}
                onPress={() => setIsSearching(true)}
                activeOpacity={0.7}
                accessibilityLabel="Search downloads"
                accessibilityRole="button">
                <Icon
                  name="search-outline"
                  size={22}
                  color={colors.textPrimary}
                />
              </TouchableOpacity>
            </View>
          </>
        )}
      </View>

      {/* Filter Tabs */}
      <View style={styles.tabsContainer}>
        <View style={styles.tabsScrollContent}>
          {(['all', 'downloading', 'completed', 'failed'] as TabType[]).map(
            tab => {
              const tabLabel =
                tab === 'all'
                  ? 'All'
                  : tab === 'downloading'
                  ? 'Active'
                  : tab === 'completed'
                  ? 'Done'
                  : 'Failed';
              return (
                <FilterPill
                  key={tab}
                  label={tabLabel}
                  count={counts[tab] || 0}
                  active={activeTab === tab}
                  style={styles.compactPill}
                  onPress={() => {
                    setActiveTab(tab);
                    const clickTime = new Date().toLocaleTimeString();
                    ScraperService.getInstance().log(
                      `Download Tab clicked: "${tab}" at ${clickTime}`,
                      'info',
                    );
                  }}
                />
              );
            },
          )}
        </View>
      </View>

      {/* Populated State Renderer */}
      {activeTab === 'downloading' ? (
        // Only show downloading list
        <FlatList
          key="downloading-list"
          data={filterBySearch(downloadingTasks)}
          keyExtractor={item => item.id}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={renderEmptyState(
            'You do not have any active downloads right now.',
          )}
          renderItem={({item}) => (
            <DownloadCard
              task={item}
              onPause={() => handlePause(item.id)}
              onResume={() => handleResume(item.id)}
              onCancel={() => handleCancel(item.id)}
              onRemove={() => handleRemove(item.id)}
              onPressMovie={() => handleOpenMovieDetails(item)}
              onToggleLogs={() =>
                setExpandedLogId(expandedLogId === item.id ? null : item.id)
              }
              isLogsExpanded={expandedLogId === item.id}
            />
          )}
        />
      ) : activeTab === 'failed' ? (
        // Only show failed list
        <FlatList
          key="failed-list"
          data={filterBySearch(failedTasks)}
          keyExtractor={item => item.id}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={renderEmptyState(
            'No failed or cancelled downloads found.',
          )}
          renderItem={({item}) => (
            <DownloadCard
              task={item}
              onPause={() => handlePause(item.id)}
              onResume={() => handleResume(item.id)}
              onCancel={() => handleCancel(item.id)}
              onRemove={() => handleRemove(item.id)}
              onPressMovie={() => handleOpenMovieDetails(item)}
              onToggleLogs={() =>
                setExpandedLogId(expandedLogId === item.id ? null : item.id)
              }
              isLogsExpanded={expandedLogId === item.id}
            />
          )}
        />
      ) : activeTab === 'completed' ? (
        // Only show completed list
        <FlatList
          key="completed-list"
          data={filterBySearch(completedTasks)}
          keyExtractor={item => item.id}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={renderEmptyState(
            'Download movies and shows to watch them offline.',
          )}
          renderItem={({item}) => (
            <DownloadCard
              task={item}
              onPlay={() => handlePlayOffline(item)}
              onOpenExternal={() => handleOpenExternal(item)}
              onRemove={() => handleRemove(item.id)}
              onPressMovie={() => handleOpenMovieDetails(item)}
            />
          )}
        />
      ) : (
        // "All" tab: Combined Layout (Downloading list + Completed list)
        <FlatList
          key="all-list"
          data={filterBySearch(completedTasks)}
          keyExtractor={item => item.id}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={renderListHeader}
          ListEmptyComponent={
            downloadingTasks.length === 0
              ? renderEmptyState(
                  'Download movies and shows to watch them offline.',
                )
              : null
          }
          renderItem={({item}) => (
            <DownloadCard
              task={item}
              onPlay={() => handlePlayOffline(item)}
              onOpenExternal={() => handleOpenExternal(item)}
              onRemove={() => handleRemove(item.id)}
              onPressMovie={() => handleOpenMovieDetails(item)}
            />
          )}
        />
      )}

      {/* Unified In-App Video Player for Downloaded Movies */}
      <MovieStreamModal
        visible={offlinePlayerState !== null}
        streamUrl={offlinePlayerState?.url ?? null}
        title={offlinePlayerState?.title ?? ''}
        subtitle={offlinePlayerState?.subtitle}
        isResolvingStream={
          Boolean(offlinePlayerState) &&
          !offlinePlayerState?.url &&
          !offlinePlayerState?.error
        }
        resolvingStatusText="Loading video…"
        prepError={offlinePlayerState?.error ?? null}
        onOpenExternal={
          offlinePlayerState
            ? () => {
                const target = {
                  fileName: offlinePlayerState.fileName,
                  title: offlinePlayerState.title,
                };
                setOfflinePlayerState(null);
                setExternalTarget(target);
              }
            : undefined
        }
        onClose={() => setOfflinePlayerState(null)}
      />

      {/* Open with Other Apps Sheet */}
      <ExternalPlayerSheet
        visible={externalTarget !== null}
        fileName={externalTarget?.fileName ?? null}
        movieTitle={externalTarget?.title}
        onClose={() => setExternalTarget(null)}
      />
    </Container>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    backgroundColor: colors.background,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerLeft: {
    flex: 1,
    justifyContent: 'center',
  },
  headerTitle: {
    ...typography.tokens.pageTitle,
    color: colors.textPrimary,
  },
  headerSubtitle: {
    ...typography.tokens.meta,
    color: colors.textMeta,
    marginTop: 4,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  headerIconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerSearchInput: {
    ...typography.getInterFontStyle('500'),
    fontSize: typography.sizes.sm,
    color: colors.textPrimary,
    padding: 0,
  },
  tabsContainer: {
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  tabsScrollContent: {
    paddingHorizontal: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  compactPill: {
    flex: 1,
    paddingHorizontal: spacing.xs,
    minHeight: 34,
  },
  emptyBrowseBtn: {
    minWidth: 160,
  },
  emptyScroll: {
    flexGrow: 1,
    paddingBottom: layout.bottomBarClearance,
  },
  emptyStateContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    marginTop: 48,
  },
  emptyIconCircle: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: colors.accentPrimaryBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 24,
    borderWidth: 1,
    borderColor: colors.accentPrimaryBorder,
  },
  emptyTitle: {
    ...typography.tokens.pageTitle,
    color: colors.textPrimary,
    marginBottom: 8,
    textAlign: 'center',
  },
  emptyDesc: {
    ...typography.tokens.meta,
    color: colors.textMeta,
    textAlign: 'center',
    marginBottom: 24,
  },
  browseBtn: {
    height: 48,
    paddingHorizontal: 28,
    borderRadius: radius.round,
    backgroundColor: colors.accentPrimarySolid,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 36,
  },
  browseBtnText: {
    ...typography.tokens.button,
    color: colors.textPrimary,
  },
  infoSection: {
    width: '100%',
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    paddingTop: 24,
    gap: 16,
  },
  infoSectionTitle: {
    ...typography.tokens.cardTitle,
    color: colors.textPrimary,
    marginBottom: 4,
  },
  infoRow: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'flex-start',
  },
  infoTextCol: {
    flex: 1,
    gap: 2,
  },
  infoRowTitle: {
    ...typography.tokens.cardTitle,
    color: colors.textPrimary,
  },
  infoRowDesc: {
    ...typography.tokens.meta,
    color: colors.textMeta,
  },
  listHeaderContainer: {
    paddingTop: spacing.xxs,
  },
  sectionContainer: {
    marginBottom: spacing.compact,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.xs,
  },
  sectionHeaderTitle: {
    ...typography.tokens.pageTitle,
    color: colors.textPrimary,
  },
  viewAllBtn: {
    minHeight: 32,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xxs,
  },
  viewAllText: {
    ...typography.tokens.button,
    color: colors.accentPrimary,
  },
  sectionListGap: {
    gap: spacing.compact,
  },
  emptyTabContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 60,
  },
  listContent: {
    flexGrow: 1,
    padding: spacing.md,
    gap: spacing.md,
    paddingBottom: layout.bottomBarClearance,
  },
  gridListContent: {
    flexGrow: 1,
    paddingVertical: spacing.md,
    paddingBottom: layout.bottomBarClearance,
  },
  horizontalCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.bgSurface,
    borderRadius: radius.card,
    padding: 12,
    marginVertical: 4,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    minHeight: 138,
  },
  cardMainClickable: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  thumbnailContainer: {
    width: 76,
    height: 114,
    borderRadius: radius.compactControl,
    backgroundColor: colors.bgSurfaceHover,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    overflow: 'hidden',
    position: 'relative',
  },
  thumbnailImage: {
    width: '100%',
    height: '100%',
  },
  thumbnailPlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbnailCheckBadge: {
    position: 'absolute',
    bottom: 4,
    right: 4,
    backgroundColor: colors.bgSurface,
    borderRadius: 8,
    padding: 2,
  },
  infoContainer: {
    flex: 1,
    marginLeft: 12,
    justifyContent: 'center',
  },
  completedTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  completedStatusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: colors.statusSuccessBg,
    borderWidth: 1,
    borderColor: colors.statusSuccessBorder,
    marginLeft: 6,
  },
  completedStatusText: {
    ...typography.tokens.microBadge,
    color: colors.statusSuccess,
  },
  cardTitle: {
    ...typography.tokens.cardTitle,
    color: colors.textPrimary,
    flex: 1,
  },
  cardSubtitle: {
    ...typography.tokens.meta,
    color: colors.textMeta,
    marginBottom: 4,
  },
  cardDetails: {
    ...typography.tokens.storageStrip,
    color: colors.textMutedAccessible,
  },
  rightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  playButton: {
    padding: 4,
  },
  deleteButton: {
    padding: 8,
  },
  sectionHeaderDownloaded: {
    ...typography.tokens.pageTitle,
    color: colors.textPrimary,
    marginBottom: -spacing.xs,
    marginTop: spacing.xs,
  },
});

export default DownloadManagerScreen;
