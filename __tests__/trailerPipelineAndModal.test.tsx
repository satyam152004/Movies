import React from 'react';
import {describe, it, expect, jest, beforeEach, afterEach} from '@jest/globals';
import renderer, {act} from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  TmdbService,
  TmdbVideo,
  isValidYouTubeKey,
} from '../src/services/tmdb.service';
import {CacheStorage} from '../src/services/storage/cache.storage';
import {parseMovieDetail} from '../src/services/detail.parser';
import {
  TrailerPlayerModal,
  handleWebViewNavigationRequest,
  computeLockPillLayout,
} from '../src/components/media/TrailerPlayerModal';
import {
  TrailerSettingsSheet,
  SheetHandle,
} from '../src/components/media/TrailerSettingsSheet';
import {MovieActionButtons} from '../src/components/movie/MovieActionButtons';
import {MovieDetail} from '../src/data/models';

jest.mock('react-native-webview', () => {
  const ReactMock = require('react');
  const {View} = require('react-native');
  return {
    WebView: ReactMock.forwardRef((props: any, _ref: any) =>
      ReactMock.createElement(View, {testID: 'mock-webview', ...props}),
    ),
  };
});

describe('Hindi-first trailer pipeline, cache recovery & modal', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.restoreAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('validates 11-char YouTube keys strictly', () => {
    expect(isValidYouTubeKey('dQw4w9WgXcQ')).toBe(true);
    expect(isValidYouTubeKey('abc_123-XYZ')).toBe(true);
    expect(isValidYouTubeKey('too-short')).toBe(false);
    expect(isValidYouTubeKey('https://youtube.com/watch?v=dQw4w9WgXcQ')).toBe(
      false,
    );
    expect(isValidYouTubeKey('')).toBe(false);
  });

  it('1. selects Bollywood Hindi trailer (iso_639_1: hi) over English', () => {
    const tmdb = TmdbService.getInstance();
    const videos: TmdbVideo[] = [
      {
        id: '1',
        key: 'enOffic1111',
        name: 'Official English Trailer',
        site: 'YouTube',
        type: 'Trailer',
        official: true,
        iso_639_1: 'en',
        published_at: '2025-06-01T00:00:00Z',
      },
      {
        id: '2',
        key: 'hiOfficNew2',
        name: 'Official Hindi Trailer',
        site: 'YouTube',
        type: 'Trailer',
        official: true,
        iso_639_1: 'hi',
        published_at: '2025-05-01T00:00:00Z',
      },
    ];

    expect(tmdb.extractTrailerKey(videos, ['en'])).toBe('hiOfficNew2');
  });

  it('2. selects title-tagged Hindi trailer (iso_639_1: en with "Official Hindi Trailer" in name) over standard English trailer', () => {
    const tmdb = TmdbService.getInstance();
    const videos: TmdbVideo[] = [
      {
        id: '1',
        key: 'enStand1111',
        name: 'Official Trailer',
        site: 'YouTube',
        type: 'Trailer',
        official: true,
        iso_639_1: 'en',
        published_at: '2025-06-15T00:00:00Z',
      },
      {
        id: '2',
        key: 'hiDubbd2222',
        name: 'Mufasa | Official Hindi Trailer',
        site: 'YouTube',
        type: 'Trailer',
        official: true,
        iso_639_1: 'en',
        published_at: '2025-06-10T00:00:00Z',
      },
    ];

    expect(tmdb.extractTrailerKey(videos, ['hi', 'en'])).toBe('hiDubbd2222');
  });

  it('3. does NOT let "Hindi Song / Interview Clip" (type: Clip) beat an official English trailer', () => {
    const tmdb = TmdbService.getInstance();
    const videos: TmdbVideo[] = [
      {
        id: '1',
        key: 'hiSongClip1',
        name: 'Hindi Song / Interview Clip',
        site: 'YouTube',
        type: 'Clip',
        official: true,
        iso_639_1: 'hi',
      },
      {
        id: '2',
        key: 'enOffic2222',
        name: 'Official English Trailer',
        site: 'YouTube',
        type: 'Trailer',
        official: true,
        iso_639_1: 'en',
      },
    ];

    expect(tmdb.extractTrailerKey(videos, ['hi', 'en'])).toBe('enOffic2222');
  });

  it('4. regional original-language fallback (te / ta) beats English when no Hindi trailer exists', () => {
    const tmdb = TmdbService.getInstance();
    const videos: TmdbVideo[] = [
      {
        id: '1',
        key: 'enOffic1111',
        name: 'English Trailer',
        site: 'YouTube',
        type: 'Trailer',
        official: true,
        iso_639_1: 'en',
      },
      {
        id: '2',
        key: 'teOffic2222',
        name: 'Telugu Official Trailer',
        site: 'YouTube',
        type: 'Trailer',
        official: true,
        iso_639_1: 'te',
      },
    ];

    expect(tmdb.extractTrailerKey(videos, ['te', 'en'])).toBe('teOffic2222');
  });

  it('5. merges web series season videos (prefers Season 3 trailer; keeps series trailer if season 404s)', async () => {
    const tmdb = TmdbService.getInstance();

    // Case A: Season 3 returns a season-specific Hindi trailer
    global.fetch = jest.fn(async (url: string) => {
      if (url.includes('/tv/999/season/3/videos')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            results: [
              {
                id: 's3',
                key: 'mirzapurS31',
                name: 'Mirzapur Season 3 Official Trailer',
                site: 'YouTube',
                type: 'Trailer',
                official: true,
                iso_639_1: 'hi',
              },
            ],
          }),
        } as any;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          id: 999,
          videos: {
            results: [
              {
                id: 's1',
                key: 'mirzapurS11',
                name: 'Mirzapur Season 1 Official Trailer',
                site: 'YouTube',
                type: 'Trailer',
                official: true,
                iso_639_1: 'hi',
              },
            ],
          },
        }),
      } as any;
    }) as any;

    const detailsWithSeason = await tmdb.getTmdbDetails(999, 'tv', 'test-key', 3);
    const ranked = tmdb.normalizeVideos(
      detailsWithSeason.videos.results,
      ['hi', 'en'],
      3,
    );
    expect(ranked[0].key).toBe('mirzapurS31');
    expect(ranked[0].seasonNumber).toBe(3);

    // Case B: Season 404 still preserves series-level trailer
    global.fetch = jest.fn(async (url: string) => {
      if (url.includes('/tv/999/season/3/videos')) {
        return {ok: false, status: 404, json: async () => ({})} as any;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          id: 999,
          videos: {
            results: [
              {
                id: 's1',
                key: 'mirzapurS11',
                name: 'Series Trailer',
                site: 'YouTube',
                type: 'Trailer',
                official: true,
                iso_639_1: 'hi',
              },
            ],
          },
        }),
      } as any;
    }) as any;

    const detailsSeason404 = await tmdb.getTmdbDetails(999, 'tv', 'test-key', 3);
    expect(detailsSeason404.videos.results).toHaveLength(1);
    expect(detailsSeason404.videos.results[0].key).toBe('mirzapurS11');

    // Case C: Two different seasons both titled "Official Trailer" are NOT collapsed
    const multiSeason = tmdb.normalizeVideos(
      [
        {
          id: 's3',
          key: 'mirzapurS31',
          name: 'Official Trailer',
          site: 'YouTube',
          type: 'Trailer',
          official: true,
          iso_639_1: 'hi',
          seasonNumber: 3,
        },
        {
          id: 's2',
          key: 'mirzapurS21',
          name: 'Official Trailer',
          site: 'YouTube',
          type: 'Trailer',
          official: true,
          iso_639_1: 'hi',
          seasonNumber: 2,
        },
      ],
      ['hi', 'en'],
      3,
    );
    expect(multiSeason.map(v => v.key)).toEqual(['mirzapurS31', 'mirzapurS21']);
  });

  it('6. triggers unfiltered /videos fallback, invalidates old cache schema, and preserves scraped fallback when TMDB fails', async () => {
    const tmdb = TmdbService.getInstance();

    // Unfiltered /videos fallback when initial append_to_response returns []
    const fetchMock = jest.fn(async (url: string) => {
      if (url.includes('/movie/555/videos')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            results: [
              {
                id: 'fb',
                key: 'fallback123',
                name: 'Fallback Trailer',
                site: 'YouTube',
                type: 'Trailer',
                official: true,
                iso_639_1: 'hi',
              },
            ],
          }),
        } as any;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          id: 555,
          videos: {results: []},
        }),
      } as any;
    });
    global.fetch = fetchMock as any;

    const details = await tmdb.getTmdbDetails(555, 'movie', 'test-key');
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/movie/555/videos?api_key=test-key'),
      expect.anything(),
    );
    expect(details.videos.results[0].key).toBe('fallback123');

    // Old cache without videoSchemaVersion: 2 returns null
    jest.spyOn(AsyncStorage, 'getItem').mockResolvedValueOnce(
      JSON.stringify({
        expiresAt: Date.now() + 60000,
        data: {tmdbId: '555', trailerKey: undefined},
      }),
    );
    const staleCache = await CacheStorage.getTmdbCache('https://example.com/movie');
    expect(staleCache).toBeNull();

    // Scraped YouTube trailer extraction & preservation on TMDB network failure
    const html = `
      <div class="page-body">
        <h1>Test Movie (2025)</h1>
        <h3>Official Trailer</h3>
        <iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ" title="Official Trailer"></iframe>
        <a href="https://www.youtube.com/watch?v=abc_123-XYZ">How to Download Tutorial</a>
      </div>
    `;
    const parsed = parseMovieDetail(html, 'https://example.com/test-movie');
    expect(parsed.trailerKey).toBe('dQw4w9WgXcQ');
    expect(parsed.videos).toHaveLength(1);
    expect(parsed.videos?.[0].source).toBe('scraped');

    jest.spyOn(tmdb, 'getApiKey').mockResolvedValueOnce('test-key');
    jest.spyOn(CacheStorage, 'getTmdbCache').mockResolvedValueOnce(null);
    global.fetch = jest.fn(async () => {
      throw new Error('Network error');
    }) as any;

    const enrichedOnFailure = await tmdb.enrichMovie(parsed as MovieDetail);
    expect(enrichedOnFailure.trailerKey).toBe('dQw4w9WgXcQ');
    expect(enrichedOnFailure.videos?.[0].key).toBe('dQw4w9WgXcQ');
  });

  it('7. MovieActionButtons handles loading, videos[0].key fallback, and disabled when resolved empty', () => {
    const baseMovie: MovieDetail = {
      title: 'Test Movie',
      url: 'https://example.com/test',
      stars: [],
      genres: [],
      categories: [],
      screenshots: [],
      downloadLinks: [],
    };

    // Loading state
    let tree: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <MovieActionButtons
          movie={{...baseMovie, enrichmentPending: true}}
          isWatchlisted={false}
          onToggleWatchlist={jest.fn()}
          onDownloadPress={jest.fn()}
        />,
      );
    });
    expect(
      tree!.root.findAllByType(require('react-native').ActivityIndicator),
    ).toHaveLength(1);

    // Enabled via videos[0].key even when trailerKey is undefined
    const onTrailerPress = jest.fn();
    act(() => {
      tree = renderer.create(
        <MovieActionButtons
          movie={{
            ...baseMovie,
            enrichmentPending: false,
            videos: [{key: 'dQw4w9WgXcQ', name: 'Trailer', type: 'Trailer'}],
          }}
          isWatchlisted={false}
          onToggleWatchlist={jest.fn()}
          onDownloadPress={jest.fn()}
          onTrailerPress={onTrailerPress}
        />,
      );
    });
    const enabledJson = JSON.stringify(tree!.toJSON());
    expect(enabledJson).not.toContain('"opacity":0.4');

    // Disabled when resolved with zero trailers
    act(() => {
      tree = renderer.create(
        <MovieActionButtons
          movie={{...baseMovie, enrichmentPending: false, videos: []}}
          isWatchlisted={false}
          onToggleWatchlist={jest.fn()}
          onDownloadPress={jest.fn()}
        />,
      );
    });
    const disabledJson = JSON.stringify(tree!.toJSON());
    expect(disabledJson).toContain('"opacity":0.4');
  });

  it('renders fallback error card when trailerKey is invalid and switches More videos in place', () => {
    jest.useFakeTimers();
    let errTree: renderer.ReactTestRenderer | undefined;
    let modalTree: renderer.ReactTestRenderer | undefined;
    try {
      act(() => {
        errTree = renderer.create(
          <TrailerPlayerModal
            visible={true}
            trailerKey="invalid"
            movieTitle="Test Movie"
            onClose={jest.fn()}
          />,
        );
      });
      expect(JSON.stringify(errTree!.toJSON())).toContain(
        'This trailer is unavailable for in-app playback.',
      );

      const videos = [
        {
          key: 'hiTeaser111',
          name: 'Official Hindi Teaser',
          type: 'Teaser',
          official: true,
          language: 'hi',
          publishedAt: '2025-06-10T00:00:00Z',
        },
        {
          key: 'enTrailr222',
          name: 'English Trailer',
          type: 'Trailer',
          official: false,
          language: 'en',
          publishedAt: '2025-06-12T00:00:00Z',
        },
      ];

      act(() => {
        modalTree = renderer.create(
          <TrailerPlayerModal
            visible={true}
            trailerKey="hiTeaser111"
            videos={videos}
            movieTitle="Coolie (2025)"
            storyline="A gripping action drama storyline."
            year="2025"
            runtime={152}
            certification="UA"
            rating={8.4}
            posterUrl="https://image.tmdb.org/t/p/w780/poster.jpg"
            primaryCtaMode="download"
            onClose={jest.fn()}
            onDownloadPress={jest.fn()}
          />,
        );
      });

      const initialJson = JSON.stringify(modalTree!.toJSON());
      expect(initialJson).toContain('Official teaser · Hindi · Jun 10, 2025');
      expect(initialJson).not.toContain('Download movie');
      expect(initialJson).toContain('Storyline');
      expect(initialJson).toContain('More Videos');
      expect(initialJson).toContain('Hindi · Jun 10, 2025');
      expect(initialJson).toContain('English · Jun 12, 2025');
      expect(initialJson).not.toContain('2025 · 2h 32m · UA · ★ 8.4');

      // Assert YouTube default fullscreen embed (controls: 1, fs: 1, cc_load_policy: 0, no modestbranding, no RN seek/lock overlays)
      const webView = modalTree!.root.findByProps({testID: 'mock-webview'});
      expect(webView.props.source.html).toContain('controls: 1');
      expect(webView.props.source.html).toContain('fs: 1');
      expect(webView.props.allowsFullscreenVideo).toBe(true);
      expect(webView.props.source.html).toContain('cc_load_policy: 0');
      expect(webView.props.source.html).not.toContain('modestbranding');
      expect(webView.props.setSupportMultipleWindows).toBe(false);
      expect(
        modalTree!.root.findAllByProps({accessibilityLabel: 'Enter fullscreen mode'}),
      ).toHaveLength(0);
      expect(
        modalTree!.root.findAllByProps({accessibilityLabel: 'Seek back 10 seconds'}),
      ).toHaveLength(0);
      expect(
        modalTree!.root.findAllByProps({accessibilityLabel: 'Lock controls'}),
      ).toHaveLength(0);

      // Simulate YouTube IFrame API onReady -> Trailer options button (options-outline, not settings-outline) is accessible
      act(() => {
        webView.props.onMessage({
          nativeEvent: {data: JSON.stringify({type: 'ready'})},
        });
      });
      const optionsBtns = modalTree!.root.findAllByProps({
        accessibilityLabel: 'Trailer options',
      });
      expect(optionsBtns.length).toBeGreaterThan(0);
      expect(
        modalTree!.root.findAllByProps({name: 'settings-outline'}),
      ).toHaveLength(0);

      // Open Trailer options sheet -> grouped drill-down, no dead Fit/Auto rows, no speed row by default
      act(() => {
        optionsBtns[0].props.onPress();
      });
      const sheetJson = JSON.stringify(modalTree!.toJSON());
      expect(sheetJson).toContain('Trailer options');
      expect(sheetJson).toContain('Language');
      expect(sheetJson).toContain('Open on YouTube');
      expect(sheetJson).not.toContain('Fit · 16:9');
      expect(sheetJson).not.toContain('Auto · Managed by YouTube');
      expect(sheetJson).not.toContain('Playback speed');

      // Test safe navigation guard
      const externalCalls: string[] = [];
      const onExt = (url: string) => externalCalls.push(url);
      expect(
        handleWebViewNavigationRequest(
          {url: 'https://www.youtube-nocookie.com/'},
          onExt,
        ),
      ).toBe(true);
      expect(
        handleWebViewNavigationRequest(
          {url: 'https://www.youtube-nocookie.com/embed/hiTeaser111'},
          onExt,
        ),
      ).toBe(true);
      expect(
        handleWebViewNavigationRequest(
          {url: 'https://www.youtube.com/watch?v=hiTeaser111', isTopFrame: true},
          onExt,
        ),
      ).toBe(false);
      expect(
        handleWebViewNavigationRequest(
          {url: 'https://youtu.be/hiTeaser111', isTopFrame: true},
          onExt,
        ),
      ).toBe(false);
      expect(externalCalls).toEqual([
        'https://www.youtube.com/watch?v=hiTeaser111',
        'https://youtu.be/hiTeaser111',
      ]);

      const switchBtn = modalTree!.root.findByProps({
        accessibilityLabel: 'Play English Trailer',
      });
      act(() => {
        switchBtn.props.onPress();
      });

      expect(JSON.stringify(modalTree!.toJSON())).toContain(
        'Trailer · English · Jun 12, 2025',
      );
    } finally {
      act(() => {
        errTree?.unmount();
        modalTree?.unmount();
      });
      jest.clearAllTimers();
      jest.useRealTimers();
    }
  });

  it('Hindi official trailer ranks first; junk and clips are dropped', () => {
    const tmdb = TmdbService.getInstance();
    const v = (o: Partial<TmdbVideo>): TmdbVideo =>
      ({
        key: ('k' + Math.random().toString(36).slice(2, 12)).padEnd(11, 'x').slice(0, 11),
        site: 'YouTube',
        type: 'Trailer',
        name: 'Trailer',
        official: false,
        iso_639_1: 'en',
        published_at: '2024-01-01T00:00:00.000Z',
        ...o,
      }) as TmdbVideo;

    const out = tmdb.normalizeVideos([
      v({name: 'Movie Reaction', official: true}),
      v({type: 'Clip', name: 'Opening scene'}),
      v({name: 'Official Trailer', iso_639_1: 'en', official: true}),
      v({name: 'Official Trailer Hindi', iso_639_1: 'hi', official: true}),
      v({type: 'Teaser', name: 'Teaser', iso_639_1: 'hi', official: true}),
    ]);
    expect(out.map(x => x.name)).toEqual([
      'Official Trailer Hindi',
      'Official Trailer',
      'Teaser',
    ]);
  });

  it('relaxed pass returns Official Promo when strict filter removes everything', () => {
    const tmdb = TmdbService.getInstance();
    const out = tmdb.normalizeVideos([
      {
        id: 'p1',
        key: 'promo123456',
        site: 'YouTube',
        type: 'Trailer',
        name: 'Official Promo',
        official: true,
        iso_639_1: 'hi',
      },
    ]);
    expect(out.length).toBe(1);
    expect(out[0].key).toBe('promo123456');
  });

  it('retries once on transient error (code 2/5), then advances to next candidate on embed error (150)', () => {
    jest.useFakeTimers();
    let modalTree: renderer.ReactTestRenderer | undefined;
    try {
      const videos = [
        {key: 'firstVid111', name: 'First Trailer', type: 'Trailer', language: 'hi'},
        {key: 'secondVd222', name: 'Second Trailer', type: 'Trailer', language: 'en'},
      ];
      act(() => {
        modalTree = renderer.create(
          <TrailerPlayerModal
            visible={true}
            trailerKey="firstVid111"
            videos={videos}
            movieTitle="Fallback Test"
            onClose={jest.fn()}
          />,
        );
      });

      const webView = modalTree!.root.findByProps({testID: 'mock-webview'});
      expect(webView.props.source.html).toContain("videoId: 'firstVid111'");

      // First transient error (code 5) retries the same video once
      act(() => {
        webView.props.onMessage({
          nativeEvent: {data: JSON.stringify({type: 'error', code: 5})},
        });
      });
      const webViewAfterRetry = modalTree!.root.findByProps({testID: 'mock-webview'});
      expect(webViewAfterRetry.props.source.html).toContain("videoId: 'firstVid111'");

      // Second error (code 150) advances to secondVid222
      act(() => {
        webViewAfterRetry.props.onMessage({
          nativeEvent: {data: JSON.stringify({type: 'error', code: 150})},
        });
      });
      const webViewAdvanced = modalTree!.root.findByProps({testID: 'mock-webview'});
      expect(webViewAdvanced.props.source.html).toContain("videoId: 'secondVd222'");
    } finally {
      act(() => {
        modalTree?.unmount();
      });
      jest.clearAllTimers();
      jest.useRealTimers();
    }
  });

  it('TrailerSettingsSheet auto-hides single-option rows, supports goBack(), switches language, and adapts portrait/landscape', () => {
    const sheetRef = React.createRef<SheetHandle>();
    const onSelectVideo = jest.fn();
    const onClose = jest.fn();
    const singleVideo = [
      {key: 'hi111111111', name: 'Hindi Trailer', type: 'Trailer', language: 'hi'},
    ];

    let tree: renderer.ReactTestRenderer | undefined;
    try {
      // Single video -> Language & Trailer rows auto-hide
      act(() => {
        tree = renderer.create(
          <TrailerSettingsSheet
            ref={sheetRef}
            visible={true}
            onClose={onClose}
            videos={singleVideo}
            activeKey="hi111111111"
            onSelectVideo={onSelectVideo}
            onOpenOnYouTube={jest.fn()}
          />,
        );
      });
      const singleJson = JSON.stringify(tree!.toJSON());
      expect(singleJson).toContain('Open on YouTube');
      expect(
        tree!.root.findAllByProps({accessibilityLabel: 'Language, Hindi'}),
      ).toHaveLength(0);

      // Multiple languages & clips -> drill down, goBack(), switch language, and landscape side panel
      const multiVideos = [
        {key: 'hi111111111', name: 'Hindi Official', type: 'Trailer', official: true, language: 'hi'},
        {key: 'hi222222222', name: 'Hindi Teaser', type: 'Teaser', official: false, language: 'hi'},
        {key: 'en111111111', name: 'English Official', type: 'Trailer', official: true, language: 'en'},
      ];
      act(() => {
        tree!.update(
          <TrailerSettingsSheet
            ref={sheetRef}
            visible={true}
            onClose={onClose}
            videos={multiVideos}
            activeKey="hi111111111"
            onSelectVideo={onSelectVideo}
            onOpenOnYouTube={jest.fn()}
            isLandscape={true}
          />,
        );
      });
      expect(JSON.stringify(tree!.toJSON())).toContain('"minWidth":320');
      expect(sheetRef.current?.goBack()).toBe(false);

      const langRow = tree!.root.findByProps({accessibilityLabel: 'Language, Hindi'});
      act(() => {
        langRow.props.onPress();
      });
      expect(JSON.stringify(tree!.toJSON())).toContain('English');

      // goBack() returns true when stepping back from sub-page to root
      let steppedBack = false;
      act(() => {
        steppedBack = Boolean(sheetRef.current?.goBack());
      });
      expect(steppedBack).toBe(true);
      expect(JSON.stringify(tree!.toJSON())).toContain('Trailer options');

      // Drill into Language again and pick English -> selects highest-ranked English video
      act(() => {
        tree!.root.findByProps({accessibilityLabel: 'Language, Hindi'}).props.onPress();
      });
      act(() => {
        tree!.root.findByProps({accessibilityLabel: 'Select English'}).props.onPress();
      });
      expect(onSelectVideo).toHaveBeenCalledWith('en111111111');
    } finally {
      act(() => {
        tree?.unmount();
      });
    }
  });

  it('uses YouTube default fullscreen without custom expand button and preserves orientation lock across fullscreenChange & close', () => {
    const {NativeModules, Platform} = require('react-native');
    const origOs = Platform.OS;
    Platform.OS = 'android';
    const lockToLandscape = jest.fn();
    const lockToPortrait = jest.fn();
    const lockCurrentOrientation = jest.fn();
    const enableAutoOrientation = jest.fn();
    const unlockOrientation = jest.fn();
    const setImmersiveMode = jest.fn();
    const setTrailerPlaying = jest.fn();
    NativeModules.OrientationModule = {
      lockToLandscape,
      lockToPortrait,
      lockCurrentOrientation,
      enableAutoOrientation,
      unlockOrientation,
      setImmersiveMode,
      setTrailerPlaying,
    };

    jest.useFakeTimers();
    let modalTree: renderer.ReactTestRenderer | undefined;
    try {
      act(() => {
        modalTree = renderer.create(
          <TrailerPlayerModal
            visible={true}
            trailerKey="hiTeaser111"
            movieTitle="Orientation Test"
            onClose={jest.fn()}
          />,
        );
      });
      // Screen 1 inline Portrait stays locked to Portrait (no rotation on tilt)
      expect(lockToPortrait).toHaveBeenCalledTimes(1);

      lockCurrentOrientation.mockClear();
      enableAutoOrientation.mockClear();
      unlockOrientation.mockClear();
      lockToPortrait.mockClear();
      lockToLandscape.mockClear();
      setImmersiveMode.mockClear();

      expect(
        modalTree!.root.findAllByProps({accessibilityLabel: 'Enter fullscreen mode'}),
      ).toHaveLength(0);

      const webView = modalTree!.root.findByProps({testID: 'mock-webview'});
      expect(webView.props.source.html).toContain('fs: 1');
      expect(webView.props.allowsFullscreenVideo).toBe(true);

      // YouTube fullscreen enter -> immersive mode on + auto orientation enabled
      act(() => {
        webView.props.onMessage({
          nativeEvent: {
            data: JSON.stringify({type: 'fullscreenChange', isFullscreen: true}),
          },
        });
      });
      expect(setImmersiveMode).toHaveBeenCalledWith(true);
      expect(enableAutoOrientation).toHaveBeenCalledTimes(1);
      expect(lockToLandscape).not.toHaveBeenCalled();

      // YouTube fullscreen exit -> returns to Portrait (Screen 1) & disables immersive mode
      act(() => {
        webView.props.onMessage({
          nativeEvent: {
            data: JSON.stringify({type: 'fullscreenChange', isFullscreen: false}),
          },
        });
      });
      expect(lockToPortrait).toHaveBeenCalledTimes(1);
      expect(setImmersiveMode).toHaveBeenCalledWith(false);

      // Close modal -> restores normal app orientation (unlockOrientation) & disables immersive mode
      act(() => {
        modalTree!.update(
          <TrailerPlayerModal
            visible={false}
            trailerKey="hiTeaser111"
            movieTitle="Orientation Test"
            onClose={jest.fn()}
          />,
        );
      });
      expect(unlockOrientation).toHaveBeenCalled();
      expect(setImmersiveMode).toHaveBeenCalledWith(false);
    } finally {
      Platform.OS = origOs;
      act(() => {
        modalTree?.unmount();
      });
      jest.clearAllTimers();
      jest.useRealTimers();
    }
  });

  it('computes responsive centerline Lock pill layout for 360dp, 412dp, landscape, and tablet sizes', () => {
    const p360 = computeLockPillLayout(360, 202.5, false);
    expect(p360.pillSize).toBe(32);
    expect(p360.bottom).toBeGreaterThanOrEqual(64);
    expect(p360.right).toBe(48);

    const p412 = computeLockPillLayout(412, 232, false);
    expect(p412.pillSize).toBe(35);
    expect(p412.bottom).toBe(Math.max(64, Math.round(232 * 0.375) - Math.round(35 / 2)));
    expect(p412.right).toBe(52);

    const land = computeLockPillLayout(693, 390, true);
    expect(land.pillSize).toBe(40);
    expect(land.bottom).toBe(Math.max(72, Math.round(390 * 0.34) - 20));
    expect(land.right).toBe(55);

    const tablet = computeLockPillLayout(1024, 576, true);
    expect(tablet.pillSize).toBe(40);
    expect(tablet.bottom).toBe(Math.round(576 * 0.34) - 20);
    expect(tablet.right).toBe(72);
  });

  it('Screen 1 hides Lock pill; Screen 3 inline Landscape shows it with pointerEvents none when hidden; native fs:1 hides RN pill & syncs DeviceEventEmitter', () => {
    const {
      NativeModules,
      Platform,
      Dimensions,
      DeviceEventEmitter,
    } = require('react-native');
    const origOs = Platform.OS;
    Platform.OS = 'android';
    const lockToLandscape = jest.fn();
    const lockToPortrait = jest.fn();
    const lockCurrentOrientation = jest.fn();
    const enableAutoOrientation = jest.fn();
    const unlockOrientation = jest.fn();
    const setImmersiveMode = jest.fn();
    const setTrailerPlaying = jest.fn();
    NativeModules.OrientationModule = {
      lockToLandscape,
      lockToPortrait,
      lockCurrentOrientation,
      enableAutoOrientation,
      unlockOrientation,
      setImmersiveMode,
      setTrailerPlaying,
    };

    jest.spyOn(Dimensions, 'get').mockReturnValue({
      width: 390,
      height: 844,
      scale: 2,
      fontScale: 1,
    });
    let changeHandler: ((e: {window: any}) => void) | undefined;
    jest
      .spyOn(Dimensions, 'addEventListener')
      .mockImplementation(((_event: any, cb: any) => {
        changeHandler = cb;
        return {remove: jest.fn()} as any;
      }) as any);

    jest.useFakeTimers();
    let modalTree: renderer.ReactTestRenderer | undefined;
    try {
      act(() => {
        modalTree = renderer.create(
          <TrailerPlayerModal
            visible={true}
            trailerKey="hiTeaser111"
            movieTitle="Lock Pill Test"
            onClose={jest.fn()}
          />,
        );
      });

      const webView = modalTree!.root.findByProps({testID: 'mock-webview'});
      const initialHtml = webView.props.source.html;
      act(() => {
        webView.props.onMessage({
          nativeEvent: {data: JSON.stringify({type: 'ready'})},
        });
      });

      // Screen 1 (inline Portrait, !isNativeFullscreen): RN Lock pill is NOT rendered
      expect(
        modalTree!.root.findAllByProps({accessibilityLabel: 'Lock rotation'}),
      ).toHaveLength(0);

      // Screen 3 (inline Landscape, !isNativeFullscreen): RN Lock pill IS rendered & embedHtml unchanged
      act(() => {
        changeHandler?.({
          window: {width: 844, height: 390, scale: 2, fontScale: 1},
        });
      });
      expect(
        modalTree!.root.findByProps({testID: 'mock-webview'}).props.source.html,
      ).toBe(initialHtml);
      enableAutoOrientation.mockClear();

      const lockBtn = modalTree!.root.findByProps({
        accessibilityLabel: 'Lock rotation',
      });
      expect(lockBtn.props.hitSlop).toEqual({
        top: 6,
        bottom: 0,
        left: 6,
        right: 6,
      });

      // Native fs:1 active -> RN Lock pill hides so native overlay owns it (no duplicate icons)
      act(() => {
        DeviceEventEmitter.emit('onWebViewFullscreenChange', {active: true});
      });
      expect(
        modalTree!.root.findAllByProps({accessibilityLabel: 'Lock rotation'}),
      ).toHaveLength(0);

      // Native onOrientationModeChange syncs JS lock state
      act(() => {
        DeviceEventEmitter.emit('onOrientationModeChange', {mode: 'landscape'});
      });
      act(() => {
        DeviceEventEmitter.emit('onWebViewFullscreenChange', {active: false});
      });
      expect(
        modalTree!.root.findAllByProps({accessibilityLabel: 'Unlock rotation'})
          .length,
      ).toBeGreaterThan(0);

      // Press Unlock -> re-enables automatic orientation detection
      act(() => {
        modalTree!.root
          .findByProps({accessibilityLabel: 'Unlock rotation'})
          .props.onPress();
      });
      expect(enableAutoOrientation).toHaveBeenCalledTimes(1);

      // Playing (state 1) switches wrapper pointerEvents to 'none' after 3000ms; Pause (state 2) restores 'box-none'
      const getWrapperPointerEvents = () => {
        const btn = modalTree!.root.findByProps({
          accessibilityLabel: 'Lock rotation',
        });
        let curr: any = btn.parent;
        while (curr && !curr.props?.pointerEvents) {
          curr = curr.parent;
        }
        return curr?.props?.pointerEvents;
      };

      act(() => {
        webView.props.onMessage({
          nativeEvent: {data: JSON.stringify({type: 'stateChange', playerState: 1})},
        });
      });
      expect(setTrailerPlaying).toHaveBeenCalledWith(true);
      expect(getWrapperPointerEvents()).toBe('box-none');
      act(() => {
        jest.advanceTimersByTime(3000);
      });
      expect(getWrapperPointerEvents()).toBe('none');
      act(() => {
        webView.props.onMessage({
          nativeEvent: {data: JSON.stringify({type: 'stateChange', playerState: 2})},
        });
      });
      expect(setTrailerPlaying).toHaveBeenCalledWith(false);
      expect(getWrapperPointerEvents()).toBe('box-none');

      // Ended (state 0) -> setTrailerPlaying(false)
      setTrailerPlaying.mockClear();
      act(() => {
        webView.props.onMessage({
          nativeEvent: {data: JSON.stringify({type: 'stateChange', playerState: 0})},
        });
      });
      expect(setTrailerPlaying).toHaveBeenCalledWith(false);

      // Close modal -> restores unlockOrientation, setImmersiveMode(false), and setTrailerPlaying(false)
      unlockOrientation.mockClear();
      setImmersiveMode.mockClear();
      setTrailerPlaying.mockClear();
      act(() => {
        modalTree!.update(
          <TrailerPlayerModal
            visible={false}
            trailerKey="hiTeaser111"
            movieTitle="Lock Pill Test"
            onClose={jest.fn()}
          />,
        );
      });
      expect(unlockOrientation).toHaveBeenCalled();
      expect(setImmersiveMode).toHaveBeenCalledWith(false);
      expect(setTrailerPlaying).toHaveBeenCalledWith(false);
    } finally {
      Platform.OS = origOs;
      act(() => {
        modalTree?.unmount();
      });
      jest.clearAllTimers();
      jest.useRealTimers();
    }
  });
});
