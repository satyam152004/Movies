import React from 'react';
import {describe, it, expect, jest, beforeEach, afterEach} from '@jest/globals';
import renderer from 'react-test-renderer';
import {parseMovieDetail} from '../src/services/detail.parser';
import {TmdbService} from '../src/services/tmdb.service';
import {MovieCast} from '../src/components/movie/MovieCast';

describe('Cast and TMDB season matching fixes', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.restoreAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('strips parenthesized season markers in findTmdbMovie and matches TV show', async () => {
    const mockFetch = jest.fn(async (url: string) => {
      if (url.includes('/search/tv') && /query=Call%20Me%20Bae(?:&|$)/.test(url)) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            results: [
              {
                id: 245927,
                name: 'Call Me Bae',
                original_name: 'Call Me Bae',
                first_air_date: '2024-09-06',
                original_language: 'hi',
              },
            ],
          }),
        } as any;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({results: []}),
      } as any;
    });
    global.fetch = mockFetch as any;

    const tmdb = TmdbService.getInstance();
    const match = await tmdb.findTmdbMovie(
      {title: 'Call Me Bae (Season 2) [Hindi] 1080p WEB-DL'},
      'test-key',
    );

    expect(match).toEqual({
      id: 245927,
      type: 'tv',
      confidence: 90,
    });
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringMatching(/query=Call%20Me%20Bae(?:&|$)/),
      expect.anything(),
    );
  });

  it('retries TV search without year when season post carries newer year', async () => {
    const mockFetch = jest.fn(async (url: string) => {
      if (url.includes('first_air_date_year=2026')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({results: []}),
        } as any;
      }
      if (url.includes('/search/tv') && !url.includes('first_air_date_year=')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            results: [
              {
                id: 245927,
                name: 'Call Me Bae',
                original_name: 'Call Me Bae',
                first_air_date: '2024-09-06',
                original_language: 'hi',
              },
            ],
          }),
        } as any;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({results: []}),
      } as any;
    });
    global.fetch = mockFetch as any;

    const tmdb = TmdbService.getInstance();
    const match = await tmdb.findTmdbMovie(
      {title: 'Call Me Bae (2026) Season 2 Hindi'},
      'test-key',
    );

    expect(match).toEqual({
      id: 245927,
      type: 'tv',
      confidence: 90,
    });
  });

  it('falls back to api.themoviedb.org when api.tmdb.org fails', async () => {
    const mockFetch = jest.fn(async (url: string) => {
      if (url.includes('api.tmdb.org')) {
        throw new Error('Network timeout');
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          results: [
            {
              id: 245927,
              name: 'Call Me Bae',
              original_name: 'Call Me Bae',
              first_air_date: '2024-09-06',
              original_language: 'hi',
            },
          ],
        }),
      } as any;
    });
    global.fetch = mockFetch as any;

    const tmdb = TmdbService.getInstance();
    const match = await tmdb.findTmdbMovie(
      {title: 'Call Me Bae (Season 2)'},
      'test-key',
    );

    expect(match).toEqual({
      id: 245927,
      type: 'tv',
      confidence: 90,
    });
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('api.themoviedb.org'),
      expect.anything(),
    );
  });

  it('ignores script text and punctuation-only metadata in parseMovieDetail', () => {
    const html = `
      <html>
        <body>
          <h1 class="page-title">Call Me Bae (Season 2)</h1>
          <div class="page-body">
            <script>
              var data = {
                Language: ",
                Director: ",
                Stars: ",
              };
            </script>
            <p>
              Language: ",<br/>
              Director: ",<br/>
              Stars: ",<br/>
            </p>
          </div>
        </body>
      </html>
    `;

    const detail = parseMovieDetail(html, 'https://example.com/call-me-bae');
    expect(detail.stars).toEqual([]);
    expect(detail.director).toBeUndefined();
    expect(detail.language).toBeUndefined();
  });

  it('preserves valid scraped cast and metadata in parseMovieDetail', () => {
    const html = `
      <html>
        <body>
          <h1 class="page-title">Call Me Bae (Season 2)</h1>
          <div class="page-body">
            <script>var ignored = { Stars: "Fake Script Actor" };</script>
            <p>
              Language: Hindi<br/>
              Director: Collin D'Cunha<br/>
              Stars: Ananya Panday, Vir Das, Gurfateh Pirzada<br/>
            </p>
          </div>
        </body>
      </html>
    `;

    const detail = parseMovieDetail(html, 'https://example.com/call-me-bae');
    expect(detail.stars).toEqual([
      'Ananya Panday',
      'Vir Das',
      'Gurfateh Pirzada',
    ]);
    expect(detail.director).toBe("Collin D'Cunha");
    expect(detail.language).toBe('Hindi');
  });

  it('does not render MovieCast when stars only contain punctuation', () => {
    let tree!: renderer.ReactTestRenderer;
    renderer.act(() => {
      tree = renderer.create(<MovieCast stars={['"', '",']} />);
    });
    expect(tree.toJSON()).toBeNull();
  });
});
