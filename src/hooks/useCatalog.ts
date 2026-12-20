import {useState, useEffect, useCallback, useRef} from 'react';
import {AppState, AppStateStatus} from 'react-native';
import {CatalogService} from '../services/catalog/catalog.service';
import {CatalogItem} from '../data/models';
import {CacheStorage} from '../services/storage/cache.storage';
import {MovieMetadataResolver} from '../services/movieMetadataResolver';

import {NetworkService} from '../services/network.service';

export type DataState =
  | 'idle'
  | 'loading'
  | 'refreshing'
  | 'success'
  | 'error'
  | 'offline';

export function useCatalog(categoryPath: string | null, enabled: boolean = true) {
  const [movies, setMovies] = useState<CatalogItem[]>([]);
  const [status, setStatus] = useState<DataState>('idle');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(false);
  const [cachedAt, setCachedAt] = useState<number | null>(null);
  const [lastUpdatedMessage, setLastUpdatedMessage] = useState<string>('');

  const catalogService = CatalogService.getInstance();
  const networkService = NetworkService.getInstance();
  const isMountedRef = useRef(true);
  const activeRequestIdRef = useRef(0);
  const prevCategoryRef = useRef<string | null>(categoryPath);

  // Keep track of parameters using refs to avoid re-triggering hooks on prop changes incorrectly
  const categoryPathRef = useRef(categoryPath);
  categoryPathRef.current = categoryPath;

  const updateLastUpdatedMessage = useCallback((timestamp: number | null) => {
    if (!timestamp) {
      setLastUpdatedMessage('');
      return;
    }
    const diffMins = Math.floor((Date.now() - timestamp) / 60000);
    if (diffMins < 1) {
      setLastUpdatedMessage('');
    } else if (diffMins === 1) {
      setLastUpdatedMessage('Updated 1 min ago');
    } else if (diffMins < 60) {
      setLastUpdatedMessage(`Updated ${diffMins} min ago`);
    } else {
      const diffHours = Math.floor(diffMins / 60);
      setLastUpdatedMessage(`Updated ${diffHours} hour${diffHours > 1 ? 's' : ''} ago`);
    }
  }, []);

  // Sync isMounted
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Subscribe to central NetworkService connectivity changes
  useEffect(() => {
    const removeListener = networkService.addListener(isOnline => {
      if (isMountedRef.current) {
        setIsOffline(!isOnline);
        if (isOnline && enabled) {
          console.info('[useCatalog] Network restored. Auto-revalidating catalog...');
          loadData(true, 1, false);
        }
      }
    });
    return () => removeListener();
  }, [networkService, enabled]);

  // Update elapsed time label periodically
  useEffect(() => {
    if (!cachedAt) {return;}
    updateLastUpdatedMessage(cachedAt);
    const interval = setInterval(() => {
      if (isMountedRef.current && cachedAt) {
        updateLastUpdatedMessage(cachedAt);
      }
    }, 30000); // every 30 seconds
    return () => clearInterval(interval);
  }, [cachedAt, updateLastUpdatedMessage]);

  /**
   * Main load/refresh controller
   */
  const loadData = useCallback(
    async (
      isForced: boolean = false,
      page: number = 1,
      append: boolean = false,
    ) => {
      if (!isMountedRef.current || !enabled) {return;}

      const requestId = ++activeRequestIdRef.current;
      const targetCategory = categoryPathRef.current;

      const online = networkService.isOnline();
      if (!online) {
        setIsOffline(true);
        // If we have cached movies, show them; otherwise mark status offline
        if (page === 1 && !targetCategory) {
          const cache = await catalogService.getCachedCatalog();
          if (!isMountedRef.current || requestId !== activeRequestIdRef.current) {
            return;
          }
          if (cache && cache.data && cache.data.length > 0) {
            const hydratedCache = await hydrateMoviesWithRatings(cache.data);
            if (!isMountedRef.current || requestId !== activeRequestIdRef.current) {
              return;
            }
            setMovies(hydratedCache);
            setStatus('success');
            return;
          }
        }
        if (movies.length === 0) {
          setStatus('offline');
          setError('No internet connection. Please check your network.');
        }
        return;
      }

      try {
        // 1. If page 1, try reading local cache first (SWR implementation)
        if (page === 1 && !targetCategory) {
          const cache = await catalogService.getCachedCatalog();
          if (!isMountedRef.current || requestId !== activeRequestIdRef.current) {
            return;
          }
          if (cache && cache.data && cache.data.length > 0) {
            const hydratedCache = await hydrateMoviesWithRatings(cache.data);
            if (!isMountedRef.current || requestId !== activeRequestIdRef.current) {
              return;
            }
            setMovies(hydratedCache);
            setCachedAt(cache.cachedAt);
            setStatus('success');

            // If cache is fresh and not forced, we can skip the immediate network request
            const stale = catalogService.isCacheStale(cache.cachedAt);
            if (!stale && !isForced) {
              console.log(
                '[useCatalog] Cache is fresh, skipping background network revalidation',
              );
              return;
            }

            // If stale, proceed to trigger background revalidation silently
            setIsRefreshing(true);
          } else {
            // No cache available at all, set to primary loading state
            setStatus('loading');
          }
        } else if (page === 1) {
          // Categories do not cache, load directly
          setStatus('loading');
        }

        // 2. Fetch fresh content from scraper
        const freshMovies = await catalogService.fetchCatalog(
          targetCategory,
          page,
          isForced,
        );

        if (!isMountedRef.current || requestId !== activeRequestIdRef.current) {
          return;
        }

        const hydratedFresh = await hydrateMoviesWithRatings(freshMovies);
        if (!isMountedRef.current || requestId !== activeRequestIdRef.current) {
          return;
        }
        if (append) {
          setMovies(prev => [...prev, ...hydratedFresh]);
        } else {
          setMovies(hydratedFresh);
          if (!targetCategory) {
            setCachedAt(Date.now());
          }
        }
        setError(null);
        setIsOffline(false);
        setStatus('success');

        // Trigger background TMDb identity resolution/enrichment after updating catalog state
        MovieMetadataResolver.resolveGroups(hydratedFresh)
          .then(async enrichedGroups => {
            if (
              isMountedRef.current &&
              requestId === activeRequestIdRef.current &&
              enrichedGroups.length > 0
            ) {
              setMovies(prev => {
                return prev.map(item => {
                  const resolved = enrichedGroups.find(g => g.movieId === item.id || g.title.toLowerCase() === item.title.toLowerCase());
                  if (resolved && resolved.rating) {
                    return {
                      ...item,
                      rating: resolved.rating,
                    };
                  }
                  return item;
                });
              });
            }
          })
          .catch(e => {
            console.warn('[useCatalog] Metadata resolution background failed', e);
          });

      } catch (err: any) {
        if (!isMountedRef.current || requestId !== activeRequestIdRef.current) {
          return;
        }

        const errMsg = err.message || 'Failed to fetch movies';
        setError(errMsg);

        const isNetErr =
          !networkService.isOnline() ||
          errMsg.toLowerCase().includes('network') ||
          errMsg.toLowerCase().includes('timeout') ||
          errMsg.toLowerCase().includes('dns') ||
          errMsg.toLowerCase().includes('connection') ||
          errMsg.toLowerCase().includes('unreachable');

        if (isNetErr) {
          setIsOffline(true);
        }

        if (movies.length > 0) {
          setStatus('success');
        } else {
          setStatus(isNetErr ? 'offline' : 'error');
        }
      } finally {
        if (isMountedRef.current) {
          setIsRefreshing(false);
        }
      }
    },
    [catalogService, movies.length, enabled],
  );

  // Pull to refresh trigger
  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    await loadData(true, 1, false);
  }, [loadData]);

  // Load more pages (pagination)
  const handleLoadMore = useCallback(
    async (nextPage: number) => {
      await loadData(false, nextPage, true);
    },
    [loadData],
  );

  // Background refresh when app returns to foreground
  useEffect(() => {
    const handleAppStateChange = async (nextAppState: AppStateStatus) => {
      if (nextAppState === 'active' && enabled) {
        const cache = await catalogService.getCachedCatalog();
        if (cache && catalogService.isCacheStale(cache.cachedAt)) {
          console.info(
            '[useCatalog] App returned to foreground with stale cache. Revalidating...',
          );
          handleRefresh();
        }
      }
    };

    const subscription = AppState.addEventListener(
      'change',
      handleAppStateChange,
    );
    return () => subscription.remove();
  }, [catalogService, handleRefresh, enabled]);

  // Initial trigger when category changes or enabled toggles
  useEffect(() => {
    if (categoryPath !== prevCategoryRef.current) {
      prevCategoryRef.current = categoryPath;
      setMovies([]);
      setError(null);
      setStatus('loading');
    }
    if (enabled) {
      loadData(false, 1, false);
    }
  }, [categoryPath, enabled]);

  return {
    movies,
    status,
    isRefreshing,
    error,
    isOffline,
    lastUpdatedMessage,
    refresh: handleRefresh,
    loadMore: handleLoadMore,
  };
}

async function hydrateMoviesWithRatings(items: CatalogItem[]): Promise<CatalogItem[]> {
  try {
    const hydrated = await Promise.all(
      items.map(async item => {
        const cache = await CacheStorage.getTmdbCache(item.url);
        if (cache && cache.rating) {
          return {
            ...item,
            rating: cache.rating,
          };
        }
        return item;
      })
    );
    return hydrated;
  } catch (e) {
    console.warn('[useCatalog] Failed to hydrate ratings', e);
    return items;
  }
}
