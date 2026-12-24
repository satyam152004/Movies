import React from 'react';
import { describe, it, expect, jest } from '@jest/globals';
import renderer from 'react-test-renderer';
import {
  MovieDownloads,
  normalizeResolution,
  selectPrimaryMovieOptions,
  selectPrimaryEpisodeOptions,
  extractEpisodeLabel,
  isPackLink,
} from '../src/components/movie/MovieDownloads';
import axios from 'axios';
import {
  parseMovieDetail,
  parseDownloadPage,
  parseDirectDownloadPage,
} from '../src/services/detail.parser';
import { parseCatalog } from '../src/services/catalog.parser';
import { ScraperService } from '../src/services/scraper.service';
import { MovieDetail } from '../src/data/models';
import {
  parseUrl,
  getQueryParam,
  resolveRelativeUrl,
  isLikelyAdUrl,
} from '../src/utils/url';

describe('detail.parser downloadLinks deduplication', () => {
  it('deduplicates identical download URLs and normalizes 2160p to 4K', () => {
    const html = `
      <div class="page-body">
        <h1>Test Movie (2026)</h1>
        <a href="https://hubcdn.club/file/1">480p [450 MB]</a>
        <a href="https://hubcdn.club/file/1">480p Mirror [450 MB]</a>
        <a href="https://hubcdn.club/file/2">2160p 4K HEVC [8.2 GB]</a>
      </div>
    `;
    const movie = parseMovieDetail(html, 'https://example.com/movie');
    expect(movie.downloadLinks).toHaveLength(2);
    expect(movie.downloadLinks[0].resolution).toBe('480p');
    expect(movie.downloadLinks[1].resolution).toBe('4K');
  });

  it('ignores same-host related post links and resolves root-relative URLs from origin', () => {
    const html = `
      <div class="page-body">
        <h1>Sacred Jewel (Season 1)</h1>
        <img src="/wp-content/uploads/poster.jpg" />
        <a href="https://hubcdn.club/file/real-ep1">EP 01 480p [210 MB]</a>
        <a href="/family-full-house-with-rohit-sharma-season-1-webrip-hindi-full-series/">
          Family Full House With Rohit Sharma (Season 1) WEB-DL 1080p 720p &amp; 480p
        </a>
        <div class="related-posts">
          <a href="https://other-mirror.com/related">Related Show 1080p</a>
        </div>
      </div>
    `;
    const movie = parseMovieDetail(
      html,
      'https://new19.hdhub4u.cl/sacred-jewel-season-1-webrip-hindi-full-series/',
    );
    expect(movie.imageUrl).toBe(
      'https://new19.hdhub4u.cl/wp-content/uploads/poster.jpg',
    );
    expect(movie.downloadLinks).toHaveLength(1);
    expect(movie.downloadLinks[0].url).toBe('https://hubcdn.club/file/real-ep1');
  });

  it('resolves root-relative catalog links from origin on paginated pages', () => {
    const html = `
      <ul>
        <li class="thumb">
          <figure><a href="/sacred-jewel-season-1/"><img src="/poster.jpg" alt="Sacred Jewel" /></a></figure>
          <figcaption><p>Sacred Jewel (Season 1)</p></figcaption>
        </li>
      </ul>
    `;
    const { items } = parseCatalog(html, 'https://new19.hdhub4u.cl/page/2/');
    expect(items).toHaveLength(1);
    expect(items[0].url).toBe('https://new19.hdhub4u.cl/sacred-jewel-season-1/');
    expect(items[0].imageUrl).toBe('https://new19.hdhub4u.cl/poster.jpg');
  });

  it('filters out poster duplicates, banners, icons, and related thumbnails from screenshots', () => {
    const html = `
      <div class="page-body">
        <h1>Test Movie (2026)</h1>
        <img class="aligncenter" src="/wp-content/uploads/poster.jpg" />
        <a href="https://t.me/channel"><img src="https://cdn.example.com/telegram-join.png" /></a>
        <a href="https://example.com/how-to-download"><img src="https://cdn.example.com/howto-btn.png" /></a>
        <img src="https://cdn.example.com/imdb-star.png" width="24" height="24" />
        <img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" />
        <img src="https://cdn.example.com/random-banner.jpg" />
        <img src="https://catimages.co/images/shot1.th.jpg" />
        <img src="https://catimages.co/images/shot2.th.jpg" />
        <div class="related-posts">
          <img src="https://catimages.co/images/other-movie.th.jpg" />
        </div>
      </div>
    `;
    const movie = parseMovieDetail(
      html,
      'https://new19.hdhub4u.cl/test-movie-2026/',
    );
    expect(movie.screenshots).toEqual([
      'https://catimages.co/images/shot1.th.jpg',
      'https://catimages.co/images/shot2.th.jpg',
    ]);
  });

  it('excludes hubcloud.fans and bare root homepage links in parseDownloadPage', () => {
    const html = `
      <header><a href="https://hubcloud.mov/">HubCloud</a></header>
      <a href="https://hubcloud.fans/">HubCloud Official</a>
      <a href="https://hubdrive.tips/">HubDrive</a>
      <a href="https://gamerxyt.com/hubcloud.php?host=hubcloud&id=abc">Generate Direct Download Link</a>
      <a href="https://pixeldrain.com/u/xyz123">Download PixelDrain</a>
    `;
    const mirrors = parseDownloadPage(
      html,
      'https://hubcloud.mov/drive/fx1wcmstt84xt18',
    );
    expect(mirrors).toEqual([
      {
        label: 'Generate Direct Download Link',
        url: 'https://gamerxyt.com/hubcloud.php?host=hubcloud&id=abc',
      },
      {
        label: 'Download PixelDrain',
        url: 'https://pixeldrain.com/u/xyz123',
      },
    ]);
  });

  it('fast-fails on HTTP 404 without retrying Axios or invoking WebView', async () => {
    const getSpy = jest.spyOn(axios, 'get').mockRejectedValue({
      message: 'Request failed with status code 404',
      response: { status: 404 },
    });
    const webViewTrigger = jest.fn();
    const scraper = ScraperService.getInstance();
    scraper.registerWebViewTrigger(webViewTrigger);

    await expect(
      scraper.scrapeDirectDownloadPage('https://pixeldrain.dev/u/negn6f'),
    ).rejects.toMatchObject({
      type: 'HTTP_NOT_FOUND',
      statusCode: 404,
    });

    expect(getSpy).toHaveBeenCalledTimes(1);
    expect(webViewTrigger).not.toHaveBeenCalled();
    getSpy.mockRestore();
  });
});

describe('MovieDownloads single-option-per-quality selection', () => {
  it('reduces multiple mirrors/codecs down to one best link per resolution', () => {
    const options = selectPrimaryMovieOptions([
      {
        label: '720p x264 [1.35 GB]',
        url: 'https://m1.com/720-x264',
        resolution: '720p',
        size: '1.35 GB',
        type: 'download',
      },
      {
        label: '720p WEB-DL HEVC Dual Audio [890 MB]',
        url: 'https://m2.com/720-hevc',
        resolution: '720p',
        size: '890 MB',
        type: 'download',
      },
      {
        label: '480p x264 [480 MB]',
        url: 'https://m3.com/480',
        resolution: '480p',
        size: '480 MB',
        type: 'download',
      },
      {
        label: '1080p WEB-DL HEVC [1.9 GB]',
        url: 'https://m4.com/1080',
        resolution: '1080p',
        size: '1.9 GB',
        type: 'download',
      },
      {
        label: 'Direct Fast Mirror',
        url: 'https://m5.com/other',
        type: 'download',
      },
    ]);

    expect(options).toHaveLength(3);
    expect(options.map(o => normalizeResolution(o.resolution, o.label))).toEqual([
      '480p',
      '720p',
      '1080p',
    ]);
    // Picks the cleaner HEVC 890 MB option over 1.35 GB x264
    expect(options[1].url).toBe('https://m2.com/720-hevc');
  });

  it('extracts clean episode labels and selects one option per episode', () => {
    expect(extractEpisodeLabel('Episode 1 720p [420 MB]')).toBe('Episode 01');
    expect(extractEpisodeLabel('EP 01-04 1080p')).toBe('Episode 01–04');
    expect(
      isPackLink({
        label: 'Complete Season 1 Zip Pack 720p',
        url: 'https://a.com/p',
        type: 'download',
      }),
    ).toBe(true);

    const eps = selectPrimaryEpisodeOptions(
      [
        {
          label: 'EP 01 480p [210 MB]',
          url: 'https://e1-480',
          resolution: '480p',
          size: '210 MB',
          type: 'download',
        },
        {
          label: 'EP 01 720p WEB-DL [420 MB]',
          url: 'https://e1-720',
          resolution: '720p',
          size: '420 MB',
          type: 'download',
        },
      ],
      '720p',
    );
    expect(eps).toHaveLength(1);
    expect(eps[0].url).toBe('https://e1-720');
  });

  it('renders plain-English quality options without technical clutter or sample rows', () => {
    const movie: MovieDetail = {
      title: 'Scene (2026) DS4K WEB-DL [Hindi & Tamil]',
      url: 'https://example.com/scene',
      date: '2026',
      stars: [],
      genres: [],
      categories: [],
      screenshots: [],
      downloadLinks: [
        {
          label: 'Sample Video [18 MB]',
          url: 'https://hubcdn.club/sample',
          size: '18 MB',
          type: 'download',
        },
        {
          label: '480p x264 [480 MB]',
          url: 'https://hubcdn.club/480',
          resolution: '480p',
          size: '480 MB',
          type: 'download',
        },
        {
          label: '720p HEVC 10Bit [890 MB]',
          url: 'https://hubcdn.club/720-hevc',
          resolution: '720p',
          size: '890 MB',
          type: 'download',
        },
        {
          label: '720p x264 [1.35 GB]',
          url: 'https://hubcdn.club/720-x264',
          resolution: '720p',
          size: '1.35 GB',
          type: 'download',
        },
        {
          label: '1080p x264 [2.5 GB]',
          url: 'https://hubcdn.club/1080',
          resolution: '1080p',
          size: '2.5 GB',
          type: 'download',
        },
      ],
    };

    let tree: renderer.ReactTestRenderer;
    renderer.act(() => {
      tree = renderer.create(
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
        />,
      );
    });

    const json = JSON.stringify(tree!.toJSON());
    expect(json).toContain('Data saver (480p)');
    expect(json).toContain('HD (720p)');
    expect(json).toContain('Full HD (1080p)');
    expect(json).toContain('Recommended');
    expect(json).not.toContain('Preview / Sample');
    expect(json).not.toContain('10-Bit');
    expect(json).not.toContain('1.35 GB');

    renderer.act(() => {
      tree!.unmount();
    });
  });

  it('extracts video-downloads.googleusercontent.com links while excluding Telegram /tg/go and disabled links', () => {
    const directGoogleUrl =
      'https://video-downloads.googleusercontent.com/ADGPM2lDirectVideo';
    const html = `
      <div>
        <a href="https://hubcloud.mov/tg/go?id=abc123">Download via Telegram</a>
        <a href="https://example.com/wait" disabled="disabled">Download Here</a>
        <a href="${directGoogleUrl}">Download Here</a>
      </div>
    `;

    const links = parseDirectDownloadPage(html, 'https://cryptonewz.online/bgmi/');
    expect(links).toEqual([
      {
        label: 'Download Here',
        url: directGoogleUrl,
      },
    ]);

    const scraper = ScraperService.getInstance();
    expect(scraper.isDirectFileUrl(directGoogleUrl)).toBe(true);
    expect(
      scraper.isDirectFileUrl(
        `https://cryptonewz.online/dl.php?link=${encodeURIComponent(
          directGoogleUrl,
        )}`,
      ),
    ).toBe(false);
  });

  it('recognizes r2.dev direct file URLs and resolves query/relative URLs even when RN URL.hostname throws', () => {
    const r2Url =
      'https://pub-473152b005b04008bfed486a9106e129.r2.dev/961c35d5f0afda117e6c431c76abfb58';
    const OriginalURL = (global as any).URL;
    (global as any).URL = class ThrowingRnUrl {
      constructor(_u: string) { }
      get hostname(): string {
        throw new Error('URL.hostname is not implemented');
      }
      get pathname(): string {
        throw new Error('URL.pathname not implemented');
      }
      get searchParams(): any {
        return {
          get: () => {
            throw new Error('URLSearchParams.get is not implemented');
          },
        };
      }
    };

    try {
      const scraper = ScraperService.getInstance();
      expect(scraper.isDirectFileUrl(r2Url)).toBe(true);
      expect(
        getQueryParam(
          `https://hubcdn.wiki/dl/?link=${encodeURIComponent(r2Url)}`,
          'link',
        ),
      ).toBe(r2Url);
      expect(parseUrl(r2Url)?.hostname).toBe(
        'pub-473152b005b04008bfed486a9106e129.r2.dev',
      );
      expect(
        resolveRelativeUrl('/file/abc', 'https://hubcdn.club/movie/123'),
      ).toBe('https://hubcdn.club/file/abc');
      expect(
        isLikelyAdUrl(
          'https://www.xm.com/?utm_source=&utm_content=1183102&utm_medium=affiliate&clickid=30267d04-0f60-4432-bd01-4be016f4947c',
        ),
      ).toBe(true);
      expect(
        isLikelyAdUrl(
          'https://werefilledwit.org/MG5WTVgPDSVwFXVbHywPRywzFSxiOSEbalM4ECgbeAJiGjRfSDcvLA1ecD89VFNnaytdU2d7fltTcDtl%3D',
        ),
      ).toBe(true);
      expect(
        isLikelyAdUrl('https://cdn.example-ad.com/downloads/operasetup.bin'),
      ).toBe(true);
      expect(isLikelyAdUrl('https://greenmotors.cc/homelander/')).toBe(false);
      expect(isLikelyAdUrl('https://inventoryidea.com/homelander/')).toBe(false);
      expect(isLikelyAdUrl(r2Url)).toBe(false);
    } finally {
      (global as any).URL = OriginalURL;
    }
  });

  it('extracts image-button mirrors from hblinks archives while excluding header logo and telegram links', () => {
    const html = `
      <div>
        <header>
          <p class="site-title"><a href="https://hblinks.lol/">HUBLinks</a></p>
        </header>
        <div class="entry-content">
          <a href="https://hdhub4u.tv/?re=telegram">Telegram</a>
          <a href="https://hubcloud.foo/drive/abc123"><img src="https://hblinks.lol/img/hubcloud.png" /></a>
          <a href="https://hubdrive.space/file/xyz987"><img src="https://hblinks.lol/img/hd.png" alt="HubDrive" /></a>
        </div>
      </div>
    `;

    const links = parseDirectDownloadPage(
      html,
      'https://hblinks.lol/archives/123160',
    );
    expect(links).toEqual([
      { label: 'hubcloud.foo', url: 'https://hubcloud.foo/drive/abc123' },
      { label: 'HubDrive', url: 'https://hubdrive.space/file/xyz987' },
    ]);
  });
});
