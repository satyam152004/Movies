import {DownloadLink} from '../data/models';
import {ScraperService} from './scraper.service';

export interface PrepMovieInfo {
  title: string;
  url: string;
  imageUrl?: string;
}

export interface DownloadPrepState {
  mode: 'download' | 'stream';
  isPreparing: boolean;
  isSheetVisible: boolean;
  movie: PrepMovieInfo | null;
  link: DownloadLink | null;
  resolvingUrl: string | null;
  resolvingMirrorUrl: string | null;
  resolvingFinalUrl: string | null;
  resolvingServerUrl: string | null;
  statusText: string | null;
  countdownSeconds: number | null;
  totalCountdownSeconds: number | null;
  error: string | null;
  blockedBrowserUrl: string | null;
}

type PrepListener = (state: DownloadPrepState) => void;

const STREAM_USER_AGENT =
  'Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';

/**
 * Checks whether a resolved media URL supports HTTP byte-range seeking (206).
 * HLS (.m3u8) playlists are inherently seekable by segment.
 */
export async function supportsByteRange(url: string): Promise<boolean> {
  if (!url) {
    return false;
  }
  if (/\.m3u8(\?|#|$)/i.test(url)) {
    return true;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Range: 'bytes=0-0',
        'User-Agent': STREAM_USER_AGENT,
      },
      signal: controller.signal,
    });
    const acceptRanges = (res.headers.get('accept-ranges') || '').toLowerCase();
    return res.status === 206 || acceptRanges === 'bytes';
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    try {
      controller.abort();
    } catch {}
  }
}

function raceFirstMatch<T, R>(
  items: T[],
  worker: (item: T) => Promise<R | null>,
): Promise<R | null> {
  if (items.length === 0) {
    return Promise.resolve(null);
  }
  return new Promise(resolve => {
    let remaining = items.length;
    let settled = false;
    items.forEach(item => {
      worker(item)
        .then(res => {
          if (!settled && res) {
            settled = true;
            resolve(res);
            return;
          }
          remaining -= 1;
          if (!settled && remaining === 0) {
            resolve(null);
          }
        })
        .catch(() => {
          remaining -= 1;
          if (!settled && remaining === 0) {
            resolve(null);
          }
        });
    });
  });
}

function toStreamStatusText(raw?: string): string {
  const lower = (raw ?? '').toLowerCase();
  const has = (...words: string[]) => words.some(w => lower.includes(w));

  if (has('retry', 'reconnect')) return 'Reconnecting…';
  if (has('buffer')) return 'Buffering…';
  if (has('starting')) return 'Starting video…';
  if (has('checking', 'source')) return 'Finding video…';
  if (has('getting', 'available', 'server', 'mirror')) return 'Connecting…';

  return 'Loading…';
}

function extractResolutionLabel(link: DownloadLink): string | undefined {
  const combined = `${link.resolution || ''} ${link.label || ''}`.toUpperCase();
  if (combined.includes('2160') || combined.includes('4K')) {
    return '4K';
  }
  if (combined.includes('1080')) {
    return '1080p';
  }
  if (combined.includes('720')) {
    return '720p';
  }
  if (combined.includes('480')) {
    return '480p';
  }
  return link.resolution || undefined;
}

const INITIAL_STATE: DownloadPrepState = {
  mode: 'download',
  isPreparing: false,
  isSheetVisible: false,
  movie: null,
  link: null,
  resolvingUrl: null,
  resolvingMirrorUrl: null,
  resolvingFinalUrl: null,
  resolvingServerUrl: null,
  statusText: null,
  countdownSeconds: null,
  totalCountdownSeconds: null,
  error: null,
  blockedBrowserUrl: null,
};

export class DownloadPreparationService {
  private static instance: DownloadPreparationService;
  private state: DownloadPrepState = {...INITIAL_STATE};
  private listeners = new Set<PrepListener>();
  private sessionIdCounter = 0;
  private activeUnsubscribeProgress: (() => void) | null = null;

  private constructor() {}

  public static getInstance(): DownloadPreparationService {
    if (!DownloadPreparationService.instance) {
      DownloadPreparationService.instance = new DownloadPreparationService();
    }
    return DownloadPreparationService.instance;
  }

  public getState(): DownloadPrepState {
    return {...this.state};
  }

  public subscribe(listener: PrepListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private updateState(patch: Partial<DownloadPrepState>): void {
    this.state = {...this.state, ...patch};
    const snapshot = this.getState();
    this.listeners.forEach(listener => {
      try {
        listener(snapshot);
      } catch (e) {
        console.warn('[DownloadPrepService] Listener error:', e);
      }
    });
  }

  public minimizeToBackground(): void {
    if (this.state.isSheetVisible) {
      this.updateState({isSheetVisible: false});
    }
  }

  public expandSheet(): void {
    if (this.state.isPreparing || this.state.error) {
      this.updateState({isSheetVisible: true});
    }
  }

  public clearError(): void {
    this.updateState({
      error: null,
      blockedBrowserUrl: null,
    });
  }

  public dismissAll(): void {
    if (this.state.isPreparing) {
      this.minimizeToBackground();
      return;
    }
    this.updateState({...INITIAL_STATE});
  }

  public cancelPreparation(): void {
    this.sessionIdCounter += 1;
    if (this.activeUnsubscribeProgress) {
      this.activeUnsubscribeProgress();
      this.activeUnsubscribeProgress = null;
    }
    ScraperService.getInstance().cancelActiveWebViewSession();
    this.updateState({...INITIAL_STATE});
  }

  public async startPreparation(
    movie: PrepMovieInfo,
    link: DownloadLink,
    onResolvedDownload: (
      title: string,
      size: string,
      resolvedUrl: string,
      imageUrl?: string,
      moviePageUrl?: string,
      resolution?: string,
    ) => Promise<void> | void,
    mode: 'download' | 'stream' = 'download',
  ): Promise<void> {
    if (this.state.isPreparing) {
      if (mode === 'stream' && this.state.mode === 'stream') {
        // Supersede older quality request when user taps a new quality quickly
        this.cancelPreparation();
      } else {
        if (mode === 'download') {
          this.updateState({isSheetVisible: true});
        }
        return;
      }
    }

    this.sessionIdCounter += 1;
    const sessionId = this.sessionIdCounter;
    const scraper = ScraperService.getInstance();
    const originalPortalUrl = link.url;
    const size = link.size || 'Unknown Size';
    const resolution = extractResolutionLabel(link);

    if (this.activeUnsubscribeProgress) {
      this.activeUnsubscribeProgress();
      this.activeUnsubscribeProgress = null;
    }

    this.updateState({
      mode,
      isPreparing: true,
      isSheetVisible: mode === 'download',
      movie,
      link,
      resolvingUrl: originalPortalUrl,
      resolvingMirrorUrl: null,
      resolvingFinalUrl: null,
      resolvingServerUrl: null,
      statusText:
        mode === 'stream'
          ? 'Connecting to stream…'
          : 'Checking download source…',
      countdownSeconds: null,
      totalCountdownSeconds: null,
      error: null,
      blockedBrowserUrl: null,
    });

    this.activeUnsubscribeProgress = scraper.onResolutionProgress(event => {
      if (sessionId !== this.sessionIdCounter) {
        return;
      }
      const patch: Partial<DownloadPrepState> = {};
      const nextStatus =
        mode === 'stream'
          ? toStreamStatusText(event.statusText)
          : event.statusText;
      if (nextStatus !== this.state.statusText) {
        patch.statusText = nextStatus;
      }
      if (
        event.countdownSeconds !== undefined &&
        event.countdownSeconds !== this.state.countdownSeconds
      ) {
        patch.countdownSeconds = event.countdownSeconds;
      }
      if (
        event.totalCountdownSeconds !== undefined &&
        event.totalCountdownSeconds !== this.state.totalCountdownSeconds
      ) {
        patch.totalCountdownSeconds = event.totalCountdownSeconds;
      }
      if (Object.keys(patch).length > 0) {
        this.updateState(patch);
      }
    });

    const completeWithDownload = async (resolvedUrl: string) => {
      if (sessionId !== this.sessionIdCounter) {
        return;
      }
      this.updateState({
        statusText:
          mode === 'stream' ? 'Starting playback…' : 'Starting download…',
      });
      scraper.log(`[DownloadFlow] Resolution successful: ${resolvedUrl}`, 'success');
      scraper.log(`[DownloadFlow] Starting download: ${movie.title}`, 'success');
      await onResolvedDownload(
        movie.title,
        size,
        resolvedUrl,
        movie.imageUrl,
        movie.url,
        resolution,
      );
      if (sessionId === this.sessionIdCounter) {
        this.updateState({...INITIAL_STATE});
      }
    };

    const failWith = (message: string, browserUrl: string) => {
      if (sessionId !== this.sessionIdCounter) {
        return;
      }
      this.updateState({
        isPreparing: false,
        resolvingUrl: null,
        resolvingMirrorUrl: null,
        resolvingFinalUrl: null,
        resolvingServerUrl: null,
        error: message,
        blockedBrowserUrl: browserUrl,
      });
    };

    try {
      // Step 1: Resolve mirrors page
      const scrapedMirrors = await scraper.scrapeDownloadPage(originalPortalUrl);
      if (sessionId !== this.sessionIdCounter) {
        return;
      }

      if (!scrapedMirrors || scrapedMirrors.length === 0) {
        if (scraper.isDirectFileUrl(originalPortalUrl)) {
          await completeWithDownload(originalPortalUrl);
          return;
        }
        scraper.log(
          `[DownloadFlow] Resolution failed for portal URL: ${originalPortalUrl}`,
          'warn',
        );
        failWith(
          mode === 'stream'
            ? 'Unable to load this stream.\nTry another quality or open in browser.'
            : 'Unable to prepare download.\nThis source requires additional verification.',
          originalPortalUrl,
        );
        return;
      }

      const findInstantUrl = (
        candidates: {label: string; url: string}[],
      ): string | null => {
        for (const candidate of candidates) {
          const instant = scraper.tryInstantDirectUrl(candidate.url);
          if (instant) {
            return instant;
          }
        }
        return null;
      };

      const rankedMirrors = scraper.prioritizeLinks(scrapedMirrors);
      const instantMirror = findInstantUrl(rankedMirrors);
      if (instantMirror) {
        await completeWithDownload(instantMirror);
        return;
      }

      // Step 2: Try up to 3 prioritized mirrors (parallel static race first, then sequential WebView fallback)
      const topMirrors = rankedMirrors.slice(0, 3);
      let resolvedMirrorForStep3: {label: string; url: string} | null = null;
      let scrapedDirect: {label: string; url: string}[] = [];
      let lastMirrorError: any = null;

      this.updateState({
        resolvingUrl: null,
        resolvingMirrorUrl: topMirrors[0]?.url || originalPortalUrl,
      });

      const staticMirrorMatch = await raceFirstMatch(
        topMirrors,
        async candidateMirror => {
          const directCandidates = await scraper.scrapeDirectDownloadPage(
            candidateMirror.url,
            false,
            true,
          );
          if (directCandidates && directCandidates.length > 0) {
            return {mirror: candidateMirror, links: directCandidates};
          }
          return null;
        },
      );
      if (sessionId !== this.sessionIdCounter) {
        return;
      }

      if (staticMirrorMatch) {
        resolvedMirrorForStep3 = staticMirrorMatch.mirror;
        scrapedDirect = staticMirrorMatch.links;
      } else {
        for (const candidateMirror of topMirrors) {
          if (sessionId !== this.sessionIdCounter) {
            return;
          }
          this.updateState({resolvingMirrorUrl: candidateMirror.url});
          scraper.log(
            `[DownloadFlow] Mirror received: ${candidateMirror.url}`,
            'info',
          );

          const instantCandidate = scraper.tryInstantDirectUrl(
            candidateMirror.url,
          );
          if (instantCandidate) {
            await completeWithDownload(instantCandidate);
            return;
          }

          scraper.log(
            `[DownloadFlow] Resolving mirror: ${candidateMirror.url}`,
            'info',
          );
          try {
            const directCandidates = await scraper.scrapeDirectDownloadPage(
              candidateMirror.url,
            );
            if (sessionId !== this.sessionIdCounter) {
              return;
            }
            if (directCandidates && directCandidates.length > 0) {
              resolvedMirrorForStep3 = candidateMirror;
              scrapedDirect = directCandidates;
              break;
            }
          } catch (mirrorErr: any) {
            if (sessionId !== this.sessionIdCounter) {
              return;
            }
            lastMirrorError = mirrorErr;
            scraper.log(
              `[DownloadFlow] Mirror attempt failed (${candidateMirror.url}): ${
                mirrorErr?.message || 'Unknown error'
              }`,
              'warn',
            );
          }
        }
      }

      if (!resolvedMirrorForStep3 || scrapedDirect.length === 0) {
        if (lastMirrorError) {
          throw lastMirrorError;
        }
        scraper.log(
          `[DownloadFlow] Resolution failed: ${
            rankedMirrors[0]?.url || originalPortalUrl
          }`,
          'warn',
        );
        failWith(
          'Unable to prepare download.\nThis source requires additional verification.',
          rankedMirrors[0]?.url || originalPortalUrl,
        );
        return;
      }

      // Step 3–5: Check instant URLs -> parallel static race -> sequential WebView fallback
      const rankedDirect = scraper.prioritizeLinks(scrapedDirect);
      const instantDirect = findInstantUrl(rankedDirect);
      if (instantDirect) {
        await completeWithDownload(instantDirect);
        return;
      }

      const topDirect = rankedDirect.slice(0, 4);
      this.updateState({
        resolvingMirrorUrl: null,
        resolvingServerUrl: null,
        resolvingFinalUrl: topDirect[0]?.url || null,
      });

      let fallbackStreamUrl: string | null = null;
      const staticResolvedFile = await raceFirstMatch(
        topDirect,
        async directLink => {
          const scrapedFinal = await scraper.scrapeDirectDownloadPage(
            directLink.url,
            false,
            true,
          );
          if (!scrapedFinal || scrapedFinal.length === 0) {
            return null;
          }
          const rankedFinal = scraper.prioritizeLinks(scrapedFinal);
          const instantFinal = findInstantUrl(rankedFinal);
          if (instantFinal) {
            if (mode === 'stream') {
              const seekable = await supportsByteRange(instantFinal);
              if (!seekable) {
                if (!fallbackStreamUrl) {
                  fallbackStreamUrl = instantFinal;
                }
                return null;
              }
            }
            return instantFinal;
          }
          return await raceFirstMatch(
            rankedFinal.slice(0, 3),
            async serverLink => {
              const resolvedDirect = await scraper.scrapeDirectFileHost(
                serverLink.url,
                false,
                true,
              );
              if (!resolvedDirect || !scraper.isDirectFileUrl(resolvedDirect)) {
                return null;
              }
              if (mode === 'stream') {
                const seekable = await supportsByteRange(resolvedDirect);
                if (!seekable) {
                  if (!fallbackStreamUrl) {
                    fallbackStreamUrl = resolvedDirect;
                  }
                  return null;
                }
              }
              return resolvedDirect;
            },
          );
        },
      );
      if (sessionId !== this.sessionIdCounter) {
        return;
      }
      if (staticResolvedFile) {
        await completeWithDownload(staticResolvedFile);
        return;
      }

      let lastDirectError: any = null;
      for (const directLink of topDirect) {
        if (sessionId !== this.sessionIdCounter) {
          return;
        }
        this.updateState({
          resolvingMirrorUrl: null,
          resolvingServerUrl: null,
          resolvingFinalUrl: directLink.url,
        });

        const instantDirectItem = scraper.tryInstantDirectUrl(directLink.url);
        if (instantDirectItem) {
          await completeWithDownload(instantDirectItem);
          return;
        }

        scraper.log(
          `[DownloadFlow] Resolving intermediate link: ${directLink.url}`,
          'info',
        );
        let scrapedFinal: {label: string; url: string}[] = [];
        try {
          scrapedFinal = await scraper.scrapeDirectDownloadPage(directLink.url);
        } catch (directErr: any) {
          if (sessionId !== this.sessionIdCounter) {
            return;
          }
          lastDirectError = directErr;
          scraper.log(
            `[DownloadFlow] Direct candidate failed (${directLink.url}): ${
              directErr?.message || 'Unknown error'
            }`,
            'warn',
          );
          continue;
        }

        if (sessionId !== this.sessionIdCounter) {
          return;
        }
        if (!scrapedFinal || scrapedFinal.length === 0) {
          scraper.log(
            `[DownloadFlow] No links extracted from: ${directLink.url}`,
            'warn',
          );
          continue;
        }

        const rankedFinal = scraper.prioritizeLinks(scrapedFinal);
        const instantFinalUrl = findInstantUrl(rankedFinal);
        if (instantFinalUrl) {
          await completeWithDownload(instantFinalUrl);
          return;
        }

        for (const serverLink of rankedFinal.slice(0, 3)) {
          if (sessionId !== this.sessionIdCounter) {
            return;
          }
          this.updateState({
            resolvingFinalUrl: null,
            resolvingServerUrl: serverLink.url,
          });

          const instantServerUrl = scraper.tryInstantDirectUrl(serverLink.url);
          if (instantServerUrl) {
            await completeWithDownload(instantServerUrl);
            return;
          }

          try {
            const resolvedDirect = await scraper.scrapeDirectFileHost(
              serverLink.url,
            );
            if (sessionId !== this.sessionIdCounter) {
              return;
            }
            if (resolvedDirect && scraper.isDirectFileUrl(resolvedDirect)) {
              if (mode === 'stream') {
                const seekable = await supportsByteRange(resolvedDirect);
                if (!seekable) {
                  if (!fallbackStreamUrl) {
                    fallbackStreamUrl = resolvedDirect;
                  }
                  scraper.log(
                    `[StreamFlow] Host does not support 206 Range seeking, trying next mirror...`,
                    'warn',
                  );
                  continue;
                }
              }
              await completeWithDownload(resolvedDirect);
              return;
            }
          } catch (hostErr: any) {
            if (sessionId !== this.sessionIdCounter) {
              return;
            }
            lastDirectError = hostErr;
            scraper.log(
              `[DownloadFlow] File host failed (${serverLink.url}): ${
                hostErr?.message || 'Unknown error'
              }`,
              'warn',
            );
          }
        }
      }

      if (fallbackStreamUrl) {
        await completeWithDownload(fallbackStreamUrl);
        return;
      }

      if (lastDirectError) {
        throw lastDirectError;
      }
      scraper.log(
        '[DownloadFlow] Resolution failed: Could not obtain direct download URL',
        'warn',
      );
      failWith(
        mode === 'stream'
          ? 'Unable to load this stream.\nTry another quality or open in browser.'
          : 'Unable to prepare download.\nThis source requires additional verification.',
        originalPortalUrl,
      );
    } catch (err: any) {
      if (sessionId !== this.sessionIdCounter) {
        return;
      }
      const rawMessage = String(err?.message || '');
      let errorMsg = rawMessage || 'Unable to prepare download.';
      if (
        mode === 'stream' &&
        /timeout|timed out|webview initialization/i.test(rawMessage)
      ) {
        errorMsg = 'Connection timed out while loading stream. Please retry.';
      } else if (
        err &&
        (err.type === 'PORTAL_ACCESS_DENIED' ||
          err.type === 'INTERACTIVE_BROWSER_REQUIRED' ||
          err.type === 'EXTERNAL_BROWSER_REQUIRED' ||
          err.statusCode === 403)
      ) {
        errorMsg =
          'Unable to prepare download.\nThis source requires additional verification.';
      } else if (/timed out|maxRuntime/i.test(rawMessage)) {
        errorMsg =
          'Source took too long to respond.\nPlease retry or open in browser.';
      } else if (
        /ACTION_LOOP_DETECTED|No actionable download controls/i.test(rawMessage)
      ) {
        errorMsg =
          'Could not auto-resolve this source.\nPlease retry or open in browser.';
      }
      failWith(errorMsg, err?.url || originalPortalUrl);
    } finally {
      if (sessionId === this.sessionIdCounter && this.activeUnsubscribeProgress) {
        this.activeUnsubscribeProgress();
        this.activeUnsubscribeProgress = null;
      }
    }
  }
}
