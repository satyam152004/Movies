import React from 'react';
import {TouchableOpacity} from 'react-native';
import {describe, it, expect, jest, beforeEach, afterEach} from '@jest/globals';
import axios from 'axios';
import renderer from 'react-test-renderer';
import {ScraperService} from '../src/services/scraper.service';
import {ScraperEngine} from '../src/services/scraper/engine/ScraperEngine';
import {MovieDownloads} from '../src/components/movie/MovieDownloads';
import {
  DownloadService,
  formatDownloadEta,
} from '../src/services/download.service';
import {NativeModules} from 'react-native';
import {DownloadCard} from '../src/components/cards/DownloadCard';
import {MovieSkeleton} from '../src/components/movie/MovieSkeleton';
import {DownloadPreparationPill} from '../src/components/feedback/DownloadPreparationPill';

describe('Download resolution speed optimizations', () => {
  const scraper = ScraperService.getInstance();

  beforeEach(() => {
    jest.restoreAllMocks();
    (scraper as any).dynamicHostCache.clear();
    (scraper as any).resolutionCache.clear();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('prioritizes direct and instant-rewrite hosts ahead of slower mirrors', () => {
    const input = [
      {label: 'Slow Mirror', url: 'https://unknown-host.example/step1'},
      {label: 'HubCloud', url: 'https://hubcloud.foo/drive/123'},
      {label: 'PixelDrain', url: 'https://pixeldrain.com/u/abc123'},
      {label: 'Direct MKV', url: 'https://pub.r2.dev/movie.mkv'},
    ];

    const ranked = scraper.prioritizeLinks(input);
    expect(ranked.map(l => l.label)).toEqual([
      'Direct MKV',
      'PixelDrain',
      'HubCloud',
      'Slow Mirror',
    ]);
  });

  it('rewrites PixelDrain /u/ URLs instantaneously without network calls', () => {
    expect(
      scraper.tryInstantDirectUrl('https://pixeldrain.dev/u/XyZ987'),
    ).toBe('https://pixeldrain.com/api/file/XyZ987?download');

    expect(
      scraper.tryInstantDirectUrl('https://example.r2.dev/file.mkv'),
    ).toBe('https://example.r2.dev/file.mkv');

    expect(
      scraper.tryInstantDirectUrl('https://hubcloud.foo/drive/abc'),
    ).toBeNull();
  });

  it('staticOnly skips WebView and caches dynamic hosts so subsequent static probes skip Axios', async () => {
    const getSpy = jest.spyOn(axios, 'get').mockResolvedValue({
      status: 200,
      data: '<html><body><p>Please wait...</p></body></html>',
    } as any);
    const webViewTrigger = jest.fn();
    scraper.registerWebViewTrigger(webViewTrigger);

    const first = await scraper.scrapeDirectDownloadPage(
      'https://js-only-host.test/file/1',
      false,
      true,
    );
    expect(first).toEqual([]);
    expect(getSpy).toHaveBeenCalledTimes(1);
    expect(webViewTrigger).not.toHaveBeenCalled();

    // Second staticOnly call on same host skips Axios completely via dynamicHostCache
    const second = await scraper.scrapeDirectDownloadPage(
      'https://js-only-host.test/file/2',
      false,
      true,
    );
    expect(second).toEqual([]);
    expect(getSpy).toHaveBeenCalledTimes(1);
  });

  it('caches non-empty direct download page results across repeat calls', async () => {
    const getSpy = jest.spyOn(axios, 'get').mockResolvedValue({
      status: 200,
      data: '<html><body><a href="https://pixeldrain.com/u/fast99">PixelDrain</a></body></html>',
    } as any);

    const url = 'https://static-mirror.test/page/1';
    const first = await scraper.scrapeDirectDownloadPage(url);
    const second = await scraper.scrapeDirectDownloadPage(url);

    expect(first).toHaveLength(1);
    expect(second).toEqual(first);
    expect(getSpy).toHaveBeenCalledTimes(1);
  });

  it('finishes post-click action quickly on DOM_MUTATED instead of waiting full grace period', async () => {
    jest.useFakeTimers();
    const injectedScripts: string[] = [];
    const engine = new ScraperEngine(script => {
      injectedScripts.push(script);
    }, jest.fn());

    engine.startSession({
      id: 'sess_fast_click',
      url: 'https://inventoryidea.com/homelander/',
      targetType: 'mirrors',
    });

    engine.handleBrowserMessage(
      JSON.stringify({
        type: 'DOM_CHANGED',
        url: 'https://inventoryidea.com/homelander/',
        fingerprint: 'fp_1',
        candidates: [
          {
            tagName: 'a',
            text: 'Click To Continue',
            href: 'javascript:void(0)',
            label: 'a_Click To Continue_div[1]>a[1]',
            score: 100,
          },
        ],
        bodyText: 'Click To Continue',
        title: 'Mediator Page',
        html: '<a href="#">Click To Continue</a>',
      }),
    );

    await jest.advanceTimersByTimeAsync(250);
    const cmdId = (engine as any).activeCommandId;
    expect(cmdId).toBeTruthy();

    engine.handleBrowserMessage(
      JSON.stringify({
        type: 'BUTTON_CLICKED',
        url: 'https://inventoryidea.com/homelander/',
        buttonSelector: 'a_Click To Continue_div[1]>a[1]',
        buttonText: 'Click To Continue',
        commandId: cmdId,
      }),
    );

    // Simulate an in-page DOM mutation shortly after click
    engine.handleBrowserMessage(
      JSON.stringify({
        type: 'DOM_MUTATED',
        url: 'https://inventoryidea.com/homelander/',
      }),
    );

    await jest.advanceTimersByTimeAsync(200);
    expect((engine as any).isActionPending).toBe(false);

    engine.stopSession();
  });

  it('does not freeze in CLASSIFYING across 3+ consecutive MEDIATOR_WAITING_TIMER polls', async () => {
    jest.useFakeTimers();
    const injectedScripts: string[] = [];
    const onCompleted = jest.fn();
    const engine = new ScraperEngine(script => {
      injectedScripts.push(script);
    }, onCompleted);

    engine.startSession({
      id: 'sess_no_classifying_freeze',
      url: 'https://greenmotors.cc/homelander/',
      targetType: 'mirrors',
    });

    const waitPayload = JSON.stringify({
      type: 'DOM_CHANGED',
      url: 'https://greenmotors.cc/homelander/',
      fingerprint: '669d29da',
      candidates: [],
      bodyText: 'Mediator Page | Please Wait... Please wait...',
      title: 'Mediator Page.. | Please Wait.. | greenmountmotors',
      html: '<a href="javascript:void(0)">Please wait...</a>',
    });

    // Poll 1 -> Poll 2 -> Poll 3 -> Poll 4 with identical unchanged fingerprint
    for (let poll = 1; poll <= 4; poll++) {
      const before = injectedScripts.length;
      engine.handleBrowserMessage(waitPayload);
      expect((engine as any).session.data.currentState).toBe(
        'MEDIATOR_WAITING_TIMER',
      );
      await jest.advanceTimersByTimeAsync(1100);
      expect(injectedScripts.length).toBeGreaterThan(before);
    }

    // Finally "Get Links" appears -> must click it cleanly
    const beforeClick = injectedScripts.length;
    engine.handleBrowserMessage(
      JSON.stringify({
        type: 'DOM_CHANGED',
        url: 'https://greenmotors.cc/homelander/',
        fingerprint: 'fp_get_links',
        candidates: [
          {
            tagName: 'a',
            text: 'Get Links',
            href: 'javascript:void(0)',
            label: 'a_Get Links_div[1]>a[1]',
            score: 120,
          },
        ],
        bodyText: 'Get Links',
        title: 'Mediator Page.. | greenmountmotors',
        html: '<a href="javascript:void(0)">Get Links</a>',
      }),
    );

    await jest.advanceTimersByTimeAsync(300);
    expect(injectedScripts.length).toBeGreaterThan(beforeClick);
    expect(injectedScripts.some(s => s.includes('Get Links'))).toBe(true);

    engine.stopSession();
  });

  it('renders Step 0 countdown badge, Cancel button, and Open in Browser fallback in MovieDownloads', () => {
    const onCancelResolution = jest.fn();
    const movie: any = {
      title: 'Call Me Bae (Season 2)',
      url: 'https://example.com/bae',
      stars: [],
      genres: [],
      categories: [],
      screenshots: [],
      downloadLinks: [
        {label: '480p [1.2 GB]', url: 'https://greenmotors.club/?id=1', resolution: '480p', size: '1.2 GB', type: 'download'},
      ],
    };

    let tree!: renderer.ReactTestRenderer;
    renderer.act(() => {
      tree = renderer.create(
        <MovieDownloads
          visible={true}
          onClose={jest.fn()}
          movie={movie}
          isAnyResolving={true}
          resolvingUrl="https://greenmotors.club/?id=1"
          resolvingMirrorUrl={null}
          resolvingFinalUrl={null}
          resolvingServerUrl={null}
          handleLinkPress={jest.fn()}
          resolutionStatusText="Link is being generated • 4s"
          countdownSeconds={4}
          totalCountdownSeconds={10}
          onCancelResolution={onCancelResolution}
        />,
      );
    });

    const texts = tree.root.findAllByType('Text' as any).map((n: any) =>
      Array.isArray(n.props.children) ? n.props.children.join('') : String(n.props.children),
    );
    expect(texts).toContain('4s');
    expect(texts).toContain('Cancel');

    const cancelBtn = tree.root.findAll(
      (node: any) => typeof node.props.onPress === 'function' && node.findAllByType('Text' as any).some((t: any) => t.props.children === 'Cancel'),
    )[0];
    renderer.act(() => {
      cancelBtn.props.onPress();
    });
    expect(onCancelResolution).toHaveBeenCalledTimes(1);

    const onOpenBrowser = jest.fn();
    renderer.act(() => {
      tree.update(
        <MovieDownloads
          visible={true}
          onClose={jest.fn()}
          movie={movie}
          isAnyResolving={false}
          resolvingUrl={null}
          resolvingMirrorUrl={null}
          resolvingFinalUrl={null}
          resolvingServerUrl={null}
          handleLinkPress={jest.fn()}
          error="Source took too long to respond."
          onRetry={jest.fn()}
          onOpenBrowser={onOpenBrowser}
        />,
      );
    });

    const errorTexts = tree.root.findAllByType('Text' as any).map((n: any) =>
      Array.isArray(n.props.children) ? n.props.children.join('') : String(n.props.children),
    );
    expect(errorTexts).toContain('Open in browser');
    expect(errorTexts).toContain('Retry');

    renderer.act(() => {
      tree.unmount();
    });
  });

  it('formats download ETA across seconds, minutes, hours, days, months, and years', () => {
    expect(formatDownloadEta(-5)).toBe('--:--');
    expect(formatDownloadEta(Number.NaN)).toBe('--:--');
    expect(formatDownloadEta(45)).toBe('45s');
    expect(formatDownloadEta(125)).toBe('2m 5s');
    expect(formatDownloadEta(3600)).toBe('1h');
    expect(formatDownloadEta(3600 * 2 + 60 * 15)).toBe('2h 15m');
    expect(formatDownloadEta(86400 * 3 + 3600 * 4)).toBe('3d 4h');
    expect(formatDownloadEta(86400 * 30 * 2 + 86400 * 5)).toBe('2mo 5d');
    expect(formatDownloadEta(86400 * 365 + 86400 * 30 * 3)).toBe('1y 3mo');
  });

  it('renders speed and human-readable ETA on DownloadCard and triggers onPressMovie from poster & title', () => {
    const onPressMovie = jest.fn();
    let tree!: renderer.ReactTestRenderer;
    renderer.act(() => {
      tree = renderer.create(
        <DownloadCard
          onPressMovie={onPressMovie}
          task={{
            id: 'dl_1',
            movieTitle: 'Call Me Bae (Season 2)',
            fileSize: '38.4 GB',
            downloadUrl: 'https://example.com/movie.mkv',
            progress: 12.5,
            status: 'downloading',
            downloadSpeed: '2.4 MB/s',
            downloadedSize: '4.80 GB',
            eta: '4h 10m',
            logs: [],
            resolution: '4K',
          }}
        />,
      );
    });

    const texts = tree.root.findAllByType('Text' as any).map((n: any) =>
      Array.isArray(n.props.children) ? n.props.children.join('') : String(n.props.children),
    );
    expect(texts).toContain('12% · 2.4 MB/s');
    expect(texts).toContain('4.80 GB / 38.4 GB · 4h 10m left');

    const detailButtons = tree.root
      .findAllByType(TouchableOpacity)
      .filter(
        node =>
          node.props.accessibilityLabel ===
          'Open Call Me Bae (Season 2) details',
      );
    expect(detailButtons).toHaveLength(2);
    renderer.act(() => {
      detailButtons[0].props.onPress();
      detailButtons[1].props.onPress();
    });
    expect(onPressMovie).toHaveBeenCalledTimes(2);

    renderer.act(() => {
      tree.unmount();
    });
  });

  it('allows immediate back navigation while MovieSkeleton is loading', () => {
    jest.useFakeTimers();
    const onBack = jest.fn();
    let tree!: renderer.ReactTestRenderer;
    renderer.act(() => {
      tree = renderer.create(<MovieSkeleton onBack={onBack} />);
    });

    const backBtns = tree.root
      .findAllByType(TouchableOpacity)
      .filter(
        node =>
          typeof node.props.accessibilityLabel === 'string' &&
          /^go back$/i.test(node.props.accessibilityLabel),
      );
    expect(backBtns).toHaveLength(1);

    renderer.act(() => {
      backBtns[0].props.onPress();
    });
    expect(onBack).toHaveBeenCalledTimes(1);

    renderer.act(() => {
      tree.unmount();
    });
  });

  it('renders DownloadPreparationPill when background link generation is minimized and handles expand/cancel', () => {
    const onPress = jest.fn();
    const onCancel = jest.fn();
    const baseState: any = {
      isPreparing: true,
      isSheetVisible: false,
      movie: {title: 'Dune: Part Three (2026)', url: 'https://example.com/dune'},
      link: {label: '480p [500 MB]', url: 'https://m.com/1', resolution: '480p', type: 'download'},
      resolvingUrl: 'https://m.com/1',
      resolvingMirrorUrl: null,
      resolvingFinalUrl: null,
      resolvingServerUrl: null,
      statusText: 'Link is being generated • 4s',
      countdownSeconds: 4,
      totalCountdownSeconds: 10,
      error: null,
      blockedBrowserUrl: null,
    };

    let tree!: renderer.ReactTestRenderer;
    renderer.act(() => {
      tree = renderer.create(
        <DownloadPreparationPill
          prepState={baseState}
          onPress={onPress}
          onCancel={onCancel}
        />,
      );
    });

    const texts = tree.root.findAllByType('Text' as any).map((n: any) =>
      Array.isArray(n.props.children) ? n.props.children.join('') : String(n.props.children),
    );
    expect(texts).toContain('Dune: Part Three (2026)');
    expect(texts).toContain('480p');
    expect(texts).toContain('Link is being generated • 4s');

    const expandBtn = tree.root
      .findAllByType(TouchableOpacity)
      .find(
        node =>
          node.props.accessibilityLabel ===
          'Download preparation status for Dune: Part Three (2026)',
      )!;
    const cancelBtn = tree.root
      .findAllByType(TouchableOpacity)
      .find(
        node =>
          node.props.accessibilityLabel ===
          'Cancel background link generation',
      )!;

    renderer.act(() => {
      expandBtn.props.onPress();
      cancelBtn.props.onPress();
    });
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(onCancel).toHaveBeenCalledTimes(1);

    // Hidden when sheet is visible
    renderer.act(() => {
      tree.update(
        <DownloadPreparationPill
          prepState={{...baseState, isSheetVisible: true}}
          onPress={onPress}
          onCancel={onCancel}
        />,
      );
    });
    expect(tree.toJSON()).toBeNull();

    renderer.act(() => {
      tree.unmount();
    });
  });

  it('supports Run in Background and top-right cross cancel in MovieDownloads', () => {
    const onCancel = jest.fn();
    const onMinimize = jest.fn();
    const movie: any = {
      title: 'Dune: Part Three (2026)',
      url: 'https://example.com/dune',
      stars: [],
      genres: [],
      categories: [],
      screenshots: [],
      downloadLinks: [
        {label: '480p [500 MB]', url: 'https://m.com/1', resolution: '480p', size: '500 MB', type: 'download'},
      ],
    };

    let tree!: renderer.ReactTestRenderer;
    renderer.act(() => {
      tree = renderer.create(
        <MovieDownloads
          visible={true}
          onClose={jest.fn()}
          movie={movie}
          isAnyResolving={true}
          resolvingUrl="https://m.com/1"
          resolvingMirrorUrl={null}
          resolvingFinalUrl={null}
          resolvingServerUrl={null}
          handleLinkPress={jest.fn()}
          onCancelResolution={onCancel}
          onMinimizeToBackground={onMinimize}
        />,
      );
    });

    const texts = tree.root.findAllByType('Text' as any).map((n: any) =>
      Array.isArray(n.props.children) ? n.props.children.join('') : String(n.props.children),
    );
    expect(texts).toContain('Run in background');

    const crossBtn = tree.root
      .findAllByType(TouchableOpacity)
      .find(
        node =>
          node.props.accessibilityLabel === 'Cancel download preparation',
      )!;
    const bgBtn = tree.root
      .findAllByType(TouchableOpacity)
      .find(
        node => node.props.accessibilityLabel === 'Run in background',
      )!;

    renderer.act(() => {
      crossBtn.props.onPress();
      bgBtn.props.onPress();
    });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onMinimize).toHaveBeenCalledTimes(1);

    renderer.act(() => {
      tree.unmount();
    });
  });

  it('protects completed downloads from duplicate startDownload, ensures unique filenames for Unknown Size, and preserves per-quality resolution', async () => {
    jest.useFakeTimers();
    const mockDownloadModule = {
      enqueueDownload: jest.fn(async (id: string) => id),
      pauseDownload: jest.fn(async () => true),
      cancelDownload: jest.fn(async () => true),
      getDownloadStatus: jest.fn(async () => ({status: 'PENDING', bytesDownloaded: 0, bytesTotal: 0, reason: 0})),
      saveDownloadsData: jest.fn(async () => true),
      loadDownloadsData: jest.fn(async () => ''),
    };
    NativeModules.DownloadModule = mockDownloadModule;

    // Reset singleton cleanly for isolated test
    (DownloadService as any).instance = undefined;
    const service = DownloadService.getInstance();
    await Promise.resolve();
    await Promise.resolve();
    // Clear any interval started by init()
    if ((service as any).syncTimer) {
      clearInterval((service as any).syncTimer);
      (service as any).syncTimer = null;
    }

    // Seed a completed download
    (service as any).downloads = [
      {
        id: 'completed_1',
        movieTitle: 'Test Movie',
        fileSize: '1.2 GB',
        downloadUrl: 'https://cdn.example.com/movie-720p.mkv',
        fileName: 'Test_Movie_720p_1.2GB_abc123.mkv',
        progress: 100,
        downloadSpeed: '0.0 MB/s',
        downloadedSize: '1.2 GB',
        eta: 'Finished',
        status: 'completed',
        logs: [],
        addedAt: 1000,
        lastBytesDownloaded: 0,
        lastUpdated: 1000,
        resolution: '720p',
      },
    ];

    // 1. Same URL while completed should NOT remove record or re-enqueue
    const returnedId = await service.startDownload(
      'Test Movie',
      '1.2 GB',
      'https://cdn.example.com/movie-720p.mkv',
      undefined,
      undefined,
      {resolution: '720p'},
    );
    expect(returnedId).toBe('completed_1');
    expect(service.getLastStartOutcome()?.outcome).toBe('already_completed');
    expect(mockDownloadModule.enqueueDownload).not.toHaveBeenCalled();
    expect(service.getDownloads()).toHaveLength(1);
    expect(service.getDownloads()[0].status).toBe('completed');

    // 2. Two different URLs with 'Unknown Size' produce two distinct fileNames
    const id480 = await service.startDownload(
      'Test Movie',
      'Unknown Size',
      'https://cdn.example.com/movie-480p.mkv',
      undefined,
      undefined,
      {resolution: '480p'},
    );
    const id1080 = await service.startDownload(
      'Test Movie',
      'Unknown Size',
      'https://cdn.example.com/movie-1080p.mkv',
      undefined,
      undefined,
      {resolution: '1080p'},
    );

    const rec480 = service.getDownloads().find(d => d.id === id480)!;
    const rec1080 = service.getDownloads().find(d => d.id === id1080)!;
    expect(rec480.fileName).not.toBe(rec1080.fileName);
    expect(rec480.resolution).toBe('480p');
    expect(rec1080.resolution).toBe('1080p');

    // 3. DownloadCard displays per-quality resolution and formatted size cleanly
    let cardTree!: renderer.ReactTestRenderer;
    renderer.act(() => {
      cardTree = renderer.create(
        <DownloadCard
          task={{
            id: id480,
            movieTitle: 'Test Movie',
            fileSize: '500MB',
            downloadUrl: 'https://cdn.example.com/movie-480p.mkv',
            progress: 0,
            status: 'pending',
            downloadSpeed: '0.0 MB/s',
            downloadedSize: '0.0 MB',
            eta: '--:--',
            logs: [],
            resolution: rec480.resolution || '480p',
          }}
        />,
      );
    });
    const cardTexts = cardTree.root.findAllByType('Text' as any).map((n: any) =>
      Array.isArray(n.props.children) ? n.props.children.join('') : String(n.props.children),
    );
    expect(cardTexts).toContain('480p · 500 MB');

    renderer.act(() => {
      cardTree.unmount();
    });
    if ((service as any).syncTimer) {
      clearInterval((service as any).syncTimer);
      (service as any).syncTimer = null;
    }
  });
});
