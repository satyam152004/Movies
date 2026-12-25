import AsyncStorage from '@react-native-async-storage/async-storage';
import {CacheStorage} from './storage/cache.storage';
import {Image} from 'react-native';
import {MovieDetail, TrailerVideo} from '../data/models';
import {formatDisplayTitle} from '../utils/formatDisplayTitle';
import {isValidStoryline, sanitizeStoryline} from './detail.parser';
// @ts-ignore
import {TMDB_API_KEY} from '@env';

function mergeStoryline(
  scraperStoryline: string | undefined,
  tmdbOverview: string | undefined,
  title?: string,
): string | undefined {
  if (tmdbOverview && isValidStoryline(tmdbOverview, title)) {
    return sanitizeStoryline(tmdbOverview);
  }
  if (scraperStoryline && isValidStoryline(scraperStoryline, title)) {
    return sanitizeStoryline(scraperStoryline);
  }
  return undefined;
}

const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days in milliseconds
const MISSING_TRAILER_CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours when trailer is missing
const TMDB_BASE_URL = 'https://api.tmdb.org/3';
const INCLUDE_VIDEO_LANGUAGES = 'hi,en,ta,te,ml,kn,mr,gu,pa,bn,null';
const INDIAN_REGIONAL_ISOS = new Set([
  'ta',
  'te',
  'ml',
  'kn',
  'mr',
  'gu',
  'pa',
  'bn',
]);

export const YOUTUBE_KEY_REGEX = /^[A-Za-z0-9_-]{11}$/;

export function isValidYouTubeKey(key?: string): key is string {
  return typeof key === 'string' && YOUTUBE_KEY_REGEX.test(key);
}

export function extractSeasonNumber(title?: string): number | undefined {
  if (!title) {
    return undefined;
  }
  const match =
    title.match(/\b(?:Season|S)\s*0*(\d{1,2})\b/i) ||
    title.match(/\bS0*(\d{1,2})E\d{1,2}\b/i);
  if (!match) {
    return undefined;
  }
  const num = parseInt(match[1], 10);
  return Number.isFinite(num) && num >= 1 ? num : undefined;
}

export function getPrimaryTrailerInfo(
  movie?: {trailerKey?: string; videos?: TrailerVideo[]} | null,
): {primaryVideo: TrailerVideo | null; activeTrailerKey?: string} {
  const primaryVideo = movie?.videos?.[0] ?? null;
  const activeTrailerKey = movie?.trailerKey || primaryVideo?.key;
  return {primaryVideo, activeTrailerKey};
}

const LANGUAGE_NAME_TO_ISO: Record<string, string> = {
  hindi: 'hi',
  telugu: 'te',
  tamil: 'ta',
  malayalam: 'ml',
  kannada: 'kn',
  english: 'en',
  korean: 'ko',
  japanese: 'ja',
  spanish: 'es',
  french: 'fr',
  bengali: 'bn',
  marathi: 'mr',
  punjabi: 'pa',
  gujarati: 'gu',
};

export function extractLanguageCodes(
  movieLanguage?: string,
  originalLanguage?: string,
): string[] {
  const codes: string[] = [];
  if (movieLanguage) {
    const lower = movieLanguage.toLowerCase();
    for (const [name, iso] of Object.entries(LANGUAGE_NAME_TO_ISO)) {
      if (lower.includes(name) && !codes.includes(iso)) {
        codes.push(iso);
      }
    }
  }
  if (originalLanguage && !codes.includes(originalLanguage.toLowerCase())) {
    codes.push(originalLanguage.toLowerCase());
  }
  if (!codes.includes('en')) {
    codes.push('en');
  }
  return codes;
}

export interface TmdbVideo {
  id: string;
  key: string;
  name: string;
  site: string;
  type: string;
  official?: boolean;
  iso_639_1?: string;
  published_at?: string;
  seasonNumber?: number;
}

const JUNK_VIDEO_STRICT_REGEX =
  /\b(reaction|review|fan[\s-]?made|fan[\s-]?trailer|concept|parody|spoof|deleted\s+scene|scene|clip|song|lyrical|jukebox|audio|behind\s+the\s+scenes|bts|making\s+of|bloopers|interview|featurette|promo|recap|explained|ending\s+explained)\b/i;

const JUNK_VIDEO_RELAXED_REGEX =
  /\b(reaction|review|fan[\s-]?made|fan[\s-]?trailer|concept|parody|spoof|song|lyrical|jukebox|audio|behind\s+the\s+scenes|bts|making\s+of)\b/i;

export class TmdbService {
  private static instance: TmdbService;
  private preferredHost: 'api.tmdb.org' | 'api.themoviedb.org' = 'api.tmdb.org';
  private inFlightEnrichments = new Map<string, Promise<MovieDetail>>();

  private constructor() {}

  public static getInstance(): TmdbService {
    if (!TmdbService.instance) {
      TmdbService.instance = new TmdbService();
    }
    return TmdbService.instance;
  }

  /**
   * Retrieves TMDB API Key based on configuration priority
   */
  public async getApiKey(): Promise<string | null> {
    try {
      // 1. Check AsyncStorage override
      const overrideKey = await AsyncStorage.getItem('@tmdb_api_key_override');
      if (overrideKey && overrideKey.trim().length > 0) {
        return overrideKey.trim();
      }

      // 2. Check process.env (react-native env configurations)
      const processEnv = process.env as any;
      const envKey = processEnv.TMDB_API_KEY || processEnv.REACT_APP_TMDB_API_KEY || TMDB_API_KEY;
      if (envKey && envKey.trim().length > 0) {
        return envKey.trim();
      }

      console.info('TMDB API Key override or process env key not found.');
    } catch (e) {
      console.info('Failed to resolve TMDB API key', e);
    }
    return null;
  }

  /**
   * Checks local AsyncStorage cache for enriched movie data
   */
  private async getCachedData(movieUrl: string): Promise<any | null> {
    return await CacheStorage.getTmdbCache(movieUrl);
  }

  /**
   * Saves enriched movie details to cache
   */
  private async setCachedData(
    movieUrl: string,
    data: any,
    ttlMs: number = CACHE_TTL_MS,
  ): Promise<void> {
    await CacheStorage.saveTmdbCache(movieUrl, data, ttlMs);
  }

  /**
   * Main entry point to enrich a scraped MovieDetail
   */
  public async enrichMovie(movie: MovieDetail): Promise<MovieDetail> {
    const cacheKey = movie.url || movie.title;
    const existing = this.inFlightEnrichments.get(cacheKey);
    if (existing) {
      return existing;
    }
    const promise = this.enrichMovieInternal(movie).finally(() => {
      this.inFlightEnrichments.delete(cacheKey);
    });
    this.inFlightEnrichments.set(cacheKey, promise);
    return promise;
  }

  /**
   * Cross-checks scraped director & stars against TMDb cast/crew so an
   * unrelated movie with the same title/year cannot overwrite real metadata.
   */
  private verifyTmdbCreditsMatch(
    movie: {title?: string; director?: string; stars?: string | string[]},
    enrichedCast?: Array<{name: string}>,
    enrichedCrew?: Array<{name: string; job: string}>,
  ): boolean {
    const normalizeTokens = (raw?: string | string[]): string[] => {
      const joined = Array.isArray(raw) ? raw.join(',') : raw || '';
      return joined
        .split(/[,&/|]+/)
        .map(s => s.trim().toLowerCase())
        .filter(s => s.length >= 3 && s !== 'n/a' && s !== 'unknown');
    };

    const nameMatchesList = (
      scrapedNames: string[],
      tmdbNames: string[],
    ): boolean => {
      if (scrapedNames.length === 0 || tmdbNames.length === 0) {
        return true;
      }
      const lowerTmdb = tmdbNames.map(n => n.toLowerCase());
      return scrapedNames.some(scraped =>
        lowerTmdb.some(
          tmdb =>
            tmdb === scraped ||
            tmdb.includes(scraped) ||
            scraped.includes(tmdb),
        ),
      );
    };

    const scrapedDirectors = normalizeTokens(movie.director);
    const tmdbDirectors = (enrichedCrew || [])
      .filter(c => c.job?.toLowerCase() === 'director' && c.name)
      .map(c => c.name);

    const scrapedStars = normalizeTokens(movie.stars);
    const tmdbCastNames = (enrichedCast || [])
      .map(c => c.name)
      .filter(Boolean);

    const directorMismatch =
      scrapedDirectors.length > 0 &&
      tmdbDirectors.length > 0 &&
      !nameMatchesList(scrapedDirectors, tmdbDirectors);

    const castMismatch =
      scrapedStars.length > 0 &&
      tmdbCastNames.length > 0 &&
      !nameMatchesList(scrapedStars, tmdbCastNames);

    if (
      directorMismatch &&
      (castMismatch ||
        scrapedStars.length === 0 ||
        tmdbCastNames.length === 0)
    ) {
      return false;
    }
    if (
      castMismatch &&
      scrapedStars.length >= 2 &&
      tmdbCastNames.length >= 3
    ) {
      return false;
    }
    return true;
  }

  private async enrichMovieInternal(movie: MovieDetail): Promise<MovieDetail> {
    const apiKey = await this.getApiKey();
    if (!apiKey) {
      console.info(
        'TMDB API Key not configured. Gracefully skipping enrichment.',
      );
      return movie;
    }

    // Check Cache (reject stale cache if scraped director/stars conflict with cached TMDb credits)
    const cached = await this.getCachedData(movie.url);
    if (
      cached &&
      this.verifyTmdbCreditsMatch(movie, cached.enrichedCast, cached.enrichedCrew)
    ) {
      console.info(`Using cached enrichment for movie: "${movie.title}"`);
      const mergedStoryline = mergeStoryline(
        movie.storyline,
        cached.overview,
        movie.title,
      );
      const cachedHasTrailer = Boolean(
        cached.trailerKey || (Array.isArray(cached.videos) && cached.videos.length > 0),
      );
      return {
        ...movie,
        ...cached,
        ...(!cachedHasTrailer && (movie.trailerKey || movie.videos?.length)
          ? {trailerKey: movie.trailerKey, videos: movie.videos}
          : {}),
        storyline: mergedStoryline,
      };
    }

    try {
      console.info('[TMDB Debug] Before findTmdbMovie()');
      console.info(`Searching TMDB for enrichment: "${movie.title}"...`);
      const matchResult = await this.findTmdbMovie(movie, apiKey);
      console.info('[TMDB Debug] After findTmdbMovie()');
      if (!matchResult || matchResult.confidence < 70) {
        console.info(
          `TMDB match confidence too low (${
            matchResult?.confidence || 0
          }%). Skipping.`,
        );
        return movie;
      }

      const tmdbId = matchResult.id;
      const mediaType = matchResult.type;
      const seasonNumber =
        mediaType === 'tv' ? extractSeasonNumber(movie.title) : undefined;

      console.info('[TMDB Debug] Before getTmdbDetails()');
      console.info(`Fetching TMDB full details for ID: ${tmdbId} (${mediaType})...`);
      const details = await this.getTmdbDetails(
        tmdbId,
        mediaType,
        apiKey,
        seasonNumber,
      );
      console.info('[TMDB Debug] After getTmdbDetails()');
      if (!details) {
        return movie;
      }

      // Extract details
      const backdropUrl = details.backdrop_path
        ? `https://image.tmdb.org/t/p/w1280${details.backdrop_path}`
        : undefined;
      const posterUrl = details.poster_path
        ? `https://image.tmdb.org/t/p/w780${details.poster_path}`
        : undefined;
      const logoUrl = this.extractLogoUrl(details.images?.logos);
      const runtime = mediaType === 'movie'
        ? (details.runtime || undefined)
        : (details.episode_run_time && details.episode_run_time.length > 0 ? details.episode_run_time[0] : undefined);
      const country =
        details.origin_country && details.origin_country.length > 0
          ? details.origin_country[0]
          : undefined;
      const budget = details.budget || undefined;
      const revenue = details.revenue || undefined;
      const studios = details.production_companies
        ? details.production_companies.map((c: any) => c.name)
        : [];
      const homepage = details.homepage || undefined;

      // US certification rating
      const certification = mediaType === 'movie'
        ? this.extractCertification(details.release_dates?.results, false)
        : this.extractCertification(details.content_ratings?.results, true);

      // Cast processing (using optimized w185 profiles)
      const enrichedCast = details.credits?.cast
        ? details.credits.cast.slice(0, 15).map((actor: any) => ({
            name: actor.name,
            character: actor.character,
            profileUrl: actor.profile_path
              ? `https://image.tmdb.org/t/p/w185${actor.profile_path}`
              : '',
          }))
        : [];

      // Crew processing
      const crewJobs = [
        'Director',
        'Screenplay',
        'Writer',
        'Producer',
        'Music',
      ];
      let enrichedCrew = details.credits?.crew
        ? details.credits.crew
            .filter((person: any) => crewJobs.includes(person.job))
            .map((person: any) => ({
              name: person.name,
              job: person.job,
            }))
            .slice(0, 8)
        : [];
      if (
        enrichedCrew.length === 0 &&
        mediaType === 'tv' &&
        Array.isArray(details.created_by) &&
        details.created_by.length > 0
      ) {
        enrichedCrew = details.created_by
          .filter((person: any) => person?.name)
          .map((person: any) => ({
            name: person.name,
            job: 'Creator',
          }))
          .slice(0, 8);
      }

      // Cross-check TMDb credits against scraped director & stars before applying
      if (!this.verifyTmdbCreditsMatch(movie, enrichedCast, enrichedCrew)) {
        console.warn(
          `[TMDB Validation] Rejected TMDb match (${tmdbId}) for "${movie.title}" — scraped director="${movie.director || ''}" / stars="${movie.stars || ''}" did not match TMDb credits.`,
        );
        return movie;
      }

      const overview = details.overview || undefined;
      const rating = details.vote_average || undefined;
      const preferredLanguages = extractLanguageCodes(
        movie.language,
        details.original_language,
      );
      const tmdbVideos = this.normalizeVideos(
        details.videos?.results,
        preferredLanguages,
        seasonNumber,
      );
      const scrapedVideos = (movie.videos || []).filter(
        v => isValidYouTubeKey(v.key) && !tmdbVideos.some(tv => tv.key === v.key),
      );
      const videos = [...tmdbVideos, ...scrapedVideos];
      const trailerKey = videos[0]?.key || movie.trailerKey;

      const enrichedFields = {
        videoSchemaVersion: CacheStorage.VIDEO_SCHEMA_VERSION,
        tmdbId: String(tmdbId),
        backdropUrl,
        ...(posterUrl ? { imageUrl: posterUrl } : {}),
        logoUrl,
        runtime,
        certification,
        country,
        budget,
        revenue,
        studios,
        homepage,
        enrichedCast,
        enrichedCrew,
        overview,
        rating,
        trailerKey,
        videos,
      };

      // Prefetch images in background
      this.prefetchEnrichedImages(backdropUrl, logoUrl, enrichedCast);

      // Update Cache (shorter TTL when trailer is missing so new releases pick up trailers sooner)
      const cacheTtl = trailerKey ? CACHE_TTL_MS : MISSING_TRAILER_CACHE_TTL_MS;
      await this.setCachedData(movie.url, enrichedFields, cacheTtl);

      console.info('[TMDB Debug] Before returning from enrichMovie()');
      const mergedStoryline = mergeStoryline(
        movie.storyline,
        overview,
        movie.title,
      );
      return {
        ...movie,
        ...enrichedFields,
        storyline: mergedStoryline,
      };
    } catch (error) {
      console.warn('Failed to enrich movie from TMDB', error);
      return movie;
    }
  }

  /**
   * Helper to perform matching and score confidence
   */
  public async findTmdbMovie(
    movie: { title: string; language?: string; imdbId?: string },
    apiKey: string,
  ): Promise<{id: number; type: 'movie' | 'tv'; confidence: number} | null> {
    // 0. Exact IMDb ID lookup if available from the scraped page
    if (movie.imdbId && /^tt\d+$/i.test(movie.imdbId.trim())) {
      try {
        const findUrl = `${TMDB_BASE_URL}/find/${movie.imdbId.trim()}?api_key=${apiKey}&external_source=imdb_id`;
        const findData = await this.testFetch(findUrl);
        if (
          Array.isArray(findData?.movie_results) &&
          findData.movie_results.length > 0
        ) {
          return {
            id: findData.movie_results[0].id,
            type: 'movie',
            confidence: 100,
          };
        }
        if (
          Array.isArray(findData?.tv_results) &&
          findData.tv_results.length > 0
        ) {
          return {
            id: findData.tv_results[0].id,
            type: 'tv',
            confidence: 100,
          };
        }
      } catch (e) {
        console.warn(
          '[TMDB] IMDb find lookup failed, falling back to title search',
          e,
        );
      }
    }
    const rawClean = formatDisplayTitle(movie.title);
    const yearMatch = rawClean.match(/\((\d{4})\)/);
    const year = yearMatch ? yearMatch[1] : undefined;
    const cleanTitle = rawClean.replace(/\(\d{4}\)/g, '').trim();

    const isTvMarker =
      /(?:\b(?:Season|Complete|Series|Show|Episode)\b|\bS\d{1,2}(?:E\d{1,2})?\b)/i.test(
        cleanTitle,
      );

    // Strip both parenthesized markers like "(Season 2)" / "(S02)" and trailing markers like "Season 2"
    const queryTitle = cleanTitle
      .replace(
        /\(\s*(?:Season\s*\d*[^)]*|S\s*\d+[^)]*|Complete[^)]*|Series[^)]*|Episode\s*\d*[^)]*)\)/gi,
        ' ',
      )
      .replace(
        /(?:\s*[-–—:|]\s*|\s+)(?:Season\s+\d+.*|S\d{1,2}(?:E\d{1,2})?\b.*|Complete\b.*|Series\b.*|Show\b.*|Episode\s+\d+.*)$/i,
        '',
      )
      .replace(/\s+/g, ' ')
      .replace(/[\s\-–—:|]+$/g, '')
      .trim();

    if (!queryTitle) {
      return null;
    }

    const trySearch = async (type: 'movie' | 'tv'): Promise<{id: number; type: 'movie' | 'tv'; confidence: number} | null> => {
      try {
        const buildSearchUrl = (includeYear: boolean) => {
          let url = `${TMDB_BASE_URL}/search/${type}?api_key=${apiKey}&query=${encodeURIComponent(
            queryTitle,
          )}`;
          if (includeYear && year) {
            url +=
              type === 'movie'
                ? `&year=${year}`
                : `&first_air_date_year=${year}`;
          }
          return url;
        };

        let data = await this.testFetch(buildSearchUrl(true));
        let results = data.results || [];
        // Season posts often carry the new season's year rather than the series premiere year
        if (results.length === 0 && year && type === 'tv') {
          data = await this.testFetch(buildSearchUrl(false));
          results = data.results || [];
        }
        if (results.length === 0) {
          return null;
        }

        // Prefer a result whose original_language matches the scraped movie's language
        const langMap: Array<[string, string]> = [
          ['hindi', 'hi'],
          ['malayalam', 'ml'],
          ['tamil', 'ta'],
          ['telugu', 'te'],
          ['kannada', 'kn'],
          ['marathi', 'mr'],
          ['bengali', 'bn'],
          ['punjabi', 'pa'],
          ['english', 'en'],
          ['spanish', 'es'],
          ['korean', 'ko'],
          ['japanese', 'ja'],
        ];
        const movieLangLower = (movie.language || '').toLowerCase();
        const allowsForeignDub =
          movieLangLower.includes('english') ||
          movieLangLower.includes('dub');
        const expectedCodes = langMap
          .filter(([name]) => movieLangLower.includes(name))
          .map(([, code]) => code);

        const langMatched =
          expectedCodes.length > 0
            ? results.find(
                (r: any) =>
                  r.original_language &&
                  expectedCodes.includes(r.original_language.toLowerCase()),
              )
            : null;

        const chosenResult = langMatched || results[0];
        const resultTitle =
          type === 'movie' ? chosenResult.title : chosenResult.name;
        const resultOrgTitle =
          type === 'movie'
            ? chosenResult.original_title
            : chosenResult.original_name;
        const resultDate =
          type === 'movie'
            ? chosenResult.release_date
            : chosenResult.first_air_date;

        // Guard against attaching a Hollywood/foreign movie to a non-English regional movie
        const chosenLang = (chosenResult.original_language || '').toLowerCase();
        if (
          expectedCodes.length > 0 &&
          !allowsForeignDub &&
          chosenLang &&
          !expectedCodes.includes(chosenLang)
        ) {
          return {id: chosenResult.id, type, confidence: 50};
        }

        if (year && resultDate && resultDate.startsWith(year)) {
          return {id: chosenResult.id, type, confidence: 95};
        }

        if (
          (resultTitle &&
            resultTitle.toLowerCase() === queryTitle.toLowerCase()) ||
          (resultOrgTitle &&
            resultOrgTitle.toLowerCase() === queryTitle.toLowerCase())
        ) {
          return {id: chosenResult.id, type, confidence: 90};
        }

        if (langMatched) {
          return {id: chosenResult.id, type, confidence: 90};
        }

        return {id: chosenResult.id, type, confidence: 70};
      } catch (e) {
        console.warn(`${type} search failed`, e);
        return null;
      }
    };

    if (isTvMarker) {
      const tvRes = await trySearch('tv');
      if (tvRes) return tvRes;
      return await trySearch('movie');
    } else {
      const movieRes = await trySearch('movie');
      if (movieRes) return movieRes;
      return await trySearch('tv');
    }
  }

  /**
   * Queries full movie/TV show details including credits, videos, and images
   */
  public async getTmdbDetails(
    tmdbId: number,
    type: 'movie' | 'tv',
    apiKey: string,
    seasonNumber?: number,
  ): Promise<any | null> {
    try {
      const appendParams =
        type === 'movie'
          ? 'videos,credits,images,release_dates'
          : 'videos,credits,images,content_ratings';
      const detailsUrl = `${TMDB_BASE_URL}/${type}/${tmdbId}?api_key=${apiKey}&append_to_response=${appendParams}&include_video_language=${INCLUDE_VIDEO_LANGUAGES}`;

      let data: any = null;
      let seasonResults: TmdbVideo[] = [];

      if (type === 'tv' && seasonNumber && seasonNumber >= 1) {
        const seasonUrl = `${TMDB_BASE_URL}/tv/${tmdbId}/season/${seasonNumber}/videos?api_key=${apiKey}&include_video_language=${INCLUDE_VIDEO_LANGUAGES}`;
        const [detailsOutcome, seasonOutcome] = await Promise.allSettled([
          this.testFetch(detailsUrl),
          this.testFetch(seasonUrl),
        ]);
        if (detailsOutcome.status === 'fulfilled') {
          data = detailsOutcome.value;
        }
        if (
          seasonOutcome.status === 'fulfilled' &&
          Array.isArray(seasonOutcome.value?.results)
        ) {
          seasonResults = seasonOutcome.value.results.map((v: TmdbVideo) => ({
            ...v,
            seasonNumber,
          }));
        }
      } else {
        data = await this.testFetch(detailsUrl);
      }

      if (!data) {
        return null;
      }

      let mergedVideos: TmdbVideo[] = [
        ...seasonResults,
        ...(Array.isArray(data.videos?.results) ? data.videos.results : []),
      ];

      if (mergedVideos.length === 0) {
        try {
          const unfilteredUrl = `${TMDB_BASE_URL}/${type}/${tmdbId}/videos?api_key=${apiKey}`;
          const fallbackData = await this.testFetch(unfilteredUrl);
          if (Array.isArray(fallbackData?.results)) {
            mergedVideos = fallbackData.results;
          }
        } catch {
          // Ignore fallback videos failure
        }
      }

      data.videos = {
        ...(data.videos || {}),
        results: mergedVideos,
      };
      return data;
    } catch (e: any) {
      if (e?.name === 'AbortError') {
        console.info(`TMDB ${type} details request timed out`);
      } else {
        console.warn(`Failed to retrieve full TMDB ${type} details`, e);
      }
    }
    return null;
  }

  public normalizeVideos(
    videos?: TmdbVideo[],
    preferredLanguages: string[] = ['hi', 'en'],
    targetSeason?: number,
  ): TrailerVideo[] {
    if (!videos || !Array.isArray(videos) || videos.length === 0) {
      return [];
    }

    const validYouTube = videos.filter(
      v => v.site === 'YouTube' && isValidYouTubeKey(v.key),
    );
    if (validYouTube.length === 0) {
      return [];
    }

    // 3-tier filtering: strict (Trailer/Teaser, no junk) -> relaxed (allow Promo, drop obvious junk) -> unfiltered
    let filtered = validYouTube.filter(v => {
      const typeLower = (v.type || '').toLowerCase();
      return (
        (typeLower === 'trailer' || typeLower === 'teaser') &&
        !JUNK_VIDEO_STRICT_REGEX.test(v.name || '')
      );
    });

    if (filtered.length === 0) {
      filtered = validYouTube.filter(v => {
        const typeLower = (v.type || '').toLowerCase();
        return (
          (typeLower === 'trailer' ||
            typeLower === 'teaser' ||
            typeLower === 'promo') &&
          !JUNK_VIDEO_RELAXED_REGEX.test(v.name || '')
        );
      });
    }

    if (filtered.length === 0) {
      filtered = validYouTube;
    }

    const dedupedMap = new Map<string, TmdbVideo>();
    for (const v of filtered) {
      const existing = dedupedMap.get(v.key);
      if (
        !existing ||
        (targetSeason !== undefined &&
          v.seasonNumber === targetSeason &&
          existing.seasonNumber !== targetSeason)
      ) {
        dedupedMap.set(v.key, v);
      }
    }

    const normalizedPrefs = preferredLanguages.map(l => l.toLowerCase());
    const preferredRegional = normalizedPrefs.filter(
      l => l !== 'hi' && l !== 'en',
    );

    const getPriorityTier = (v: TmdbVideo): number => {
      const type = (v.type || '').toLowerCase();
      const iso = (v.iso_639_1 || '').toLowerCase();
      const name = v.name || '';
      const isTrailer = type === 'trailer';
      const isTeaser = type === 'teaser';
      const isOfficial =
        Boolean(v.official) || /\bofficial\s+(?:trailer|teaser)\b/i.test(name);
      const isHindi = iso === 'hi' || /\bhindi\b/i.test(name);
      const isRegional =
        preferredRegional.includes(iso) || INDIAN_REGIONAL_ISOS.has(iso);
      const isEnglish = iso === 'en';

      if (isTrailer) {
        if (isHindi && isOfficial) return 1;
        if (isHindi) return 2;
        if (isRegional && isOfficial) return 3;
        if (isRegional) return 4;
        if (isEnglish && isOfficial) return 5;
        if (isEnglish) return 6;
        return 7;
      }

      if (isTeaser) {
        if (isHindi && isOfficial) return 8;
        if (isHindi) return 9;
        if (isRegional && isOfficial) return 10;
        if (isRegional) return 11;
        if (isEnglish && isOfficial) return 12;
        if (isEnglish) return 13;
        return 14;
      }

      return 15;
    };

    const sorted = Array.from(dedupedMap.values())
      .sort((a, b) => {
        const tierDiff = getPriorityTier(a) - getPriorityTier(b);
        if (tierDiff !== 0) return tierDiff;

        if (targetSeason !== undefined) {
          const aMatch = a.seasonNumber === targetSeason ? 0 : 1;
          const bMatch = b.seasonNumber === targetSeason ? 0 : 1;
          if (aMatch !== bMatch) return aMatch - bMatch;
        }

        const officialDiff = (b.official ? 1 : 0) - (a.official ? 1 : 0);
        if (officialDiff !== 0) return officialDiff;

        const nameOfficialA = /\bofficial\b/i.test(a.name || '') ? 1 : 0;
        const nameOfficialB = /\bofficial\b/i.test(b.name || '') ? 1 : 0;
        if (nameOfficialB !== nameOfficialA) {
          return nameOfficialB - nameOfficialA;
        }

        const timeA = a.published_at ? Date.parse(a.published_at) || 0 : 0;
        const timeB = b.published_at ? Date.parse(b.published_at) || 0 : 0;
        return timeB - timeA;
      })
      .map(v => ({
        key: v.key,
        name: (v.name || '').trim() || v.type || 'Trailer',
        type: v.type || 'Video',
        official: Boolean(v.official),
        language: v.iso_639_1 || undefined,
        publishedAt: v.published_at || undefined,
        ...(v.seasonNumber !== undefined ? {seasonNumber: v.seasonNumber} : {}),
        source: 'tmdb' as const,
      }));

    // Deduplicate identical re-uploads that share the same title, type, language, and season
    const seenSignatures = new Set<string>();
    return sorted.filter(v => {
      const sig = `${v.name.toLowerCase().trim()}|${v.type.toLowerCase()}|${(v.language || '').toLowerCase()}|${v.seasonNumber ?? ''}`;
      if (seenSignatures.has(sig)) {
        return false;
      }
      seenSignatures.add(sig);
      return true;
    });
  }

  public extractTrailerKey(
    videos?: TmdbVideo[],
    preferredLanguages: string[] = ['en'],
    targetSeason?: number,
  ): string | undefined {
    return this.normalizeVideos(videos, preferredLanguages, targetSeason)[0]?.key;
  }

  private extractLogoUrl(logos?: any[]): string | undefined {
    if (!logos || logos.length === 0) {
      return undefined;
    }
    const enLogo = logos.find((l: any) => l.iso_639_1 === 'en' && l.file_path);
    const selectedLogo = enLogo || logos.find((l: any) => l.file_path);
    if (!selectedLogo?.file_path) {
      return undefined;
    }
    return `https://image.tmdb.org/t/p/w300${selectedLogo.file_path}`;
  }

  private extractCertification(results?: any[], isTv: boolean = false): string | undefined {
    if (!results) {
      return undefined;
    }
    if (isTv) {
      const usRating = results.find((r: any) => r.iso_3166_1 === 'US');
      return usRating?.rating;
    }
    const usRelease = results.find((r: any) => r.iso_3166_1 === 'US');
    if (
      usRelease &&
      usRelease.release_dates &&
      usRelease.release_dates.length > 0
    ) {
      const dates = usRelease.release_dates;
      for (const d of dates) {
        if (d.certification) {
          return d.certification;
        }
      }
    }
    return undefined;
  }

  private prefetchEnrichedImages(
    backdropUrl?: string,
    logoUrl?: string,
    cast?: any[],
  ) {
    try {
      if (backdropUrl) {
        Image.prefetch(backdropUrl);
      }
      if (logoUrl) {
        Image.prefetch(logoUrl);
      }
      if (cast) {
        cast.forEach(actor => {
          if (actor.profileUrl) {
            Image.prefetch(actor.profileUrl);
          }
        });
      }
    } catch (e) {
      console.warn('Image prefetching error', e);
    }
  }

  private async testFetch(url: string): Promise<any> {
    let targetUrl = url.replace('api.tmdb.org', this.preferredHost);
    const timeoutMs = 10000;
    try {
      const isConfigured = !!(await this.getApiKey());
      console.info(`[TMDB Log] Fetch Request. TMDb configuration available: ${isConfigured}`);

      let response;
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

        response = await fetch(targetUrl, {
          headers: {
            Accept: 'application/json',
          },
          signal: controller.signal,
        });
        clearTimeout(timeoutId);
      } catch (fetchErr: any) {
        const fallbackHost =
          this.preferredHost === 'api.tmdb.org'
            ? 'api.themoviedb.org'
            : 'api.tmdb.org';
        const fallbackUrl = targetUrl.includes(this.preferredHost)
          ? targetUrl.replace(this.preferredHost, fallbackHost)
          : null;

        if (fallbackUrl) {
          console.info(
            `[TMDB Log] Primary TMDB request failed. Retrying with fallback host...`,
          );
          targetUrl = fallbackUrl;

          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

          response = await fetch(targetUrl, {
            headers: {
              Accept: 'application/json',
            },
            signal: controller.signal,
          });
          clearTimeout(timeoutId);
          if (response.ok) {
            this.preferredHost = fallbackHost;
          }
        } else {
          throw fetchErr;
        }
      }

      console.info(`[TMDB Log] Fetch Response Status: ${response.status}`);
      if (!response.ok) {
        throw new Error(`HTTP Error Status: ${response.status}`);
      }

      const data = await response.json();
      return data;
    } catch (e: any) {
      if (e?.name === 'AbortError') {
        console.info(`[TMDB Log] Fetch Request Timed Out`, {
          message: e.message,
          name: e.name,
        });
      } else {
        console.warn(`[TMDB Log] Fetch Network Request Failed`, {
          message: e.message,
          name: e.name,
        });
      }
      throw e;
    }
  }

  /**
   * Fetches trending movies (weekly) from TMDB
   */
  public async getTrendingMovies(): Promise<any[]> {
    const apiKey = await this.getApiKey();
    if (!apiKey) return [];

    const cacheKey = 'tmdb_trending_list_v2';
    const cached = await this.getCachedData(cacheKey);
    if (cached) return cached;

    try {
      const url = `${TMDB_BASE_URL}/trending/movie/week?api_key=${apiKey}`;
      const data = await this.testFetch(url);
      const results = data.results || [];
      await this.setCachedData(cacheKey, results);
      return results;
    } catch (e) {
      console.warn('Failed to fetch trending movie list', e);
      return [];
    }
  }

  /**
   * Fetches top rated movies from TMDB
   */
  public async getTopRatedMovies(): Promise<any[]> {
    const apiKey = await this.getApiKey();
    if (!apiKey) return [];

    const cacheKey = 'tmdb_top_rated_list_v2';
    const cached = await this.getCachedData(cacheKey);
    if (cached) return cached;

    try {
      const url = `${TMDB_BASE_URL}/movie/top_rated?api_key=${apiKey}`;
      const data = await this.testFetch(url);
      const results = data.results || [];
      await this.setCachedData(cacheKey, results);
      return results;
    } catch (e) {
      console.warn('Failed to fetch top rated movie list', e);
      return [];
    }
  }

  /**
   * Generic method to discover movies using TMDB Discover API
   */
  public async getDiscoverMovies(params: {
    withGenres?: number[];
    sortBy?: string;
    year?: string;
    language?: string;
    page?: number;
  }): Promise<any[]> {
    const apiKey = await this.getApiKey();
    if (!apiKey) return [];

    const cacheKey = `tmdb_discover_${JSON.stringify(params)}`;
    const cached = await this.getCachedData(cacheKey);
    if (cached) return cached;

    try {
      let url = `${TMDB_BASE_URL}/discover/movie?api_key=${apiKey}`;
      if (params.withGenres && params.withGenres.length > 0) {
        url += `&with_genres=${params.withGenres.join(',')}`;
      }
      if (params.sortBy) {
        url += `&sort_by=${params.sortBy}`;
      }
      if (params.year) {
        url += `&primary_release_year=${params.year}`;
      }
      if (params.language) {
        url += `&with_original_language=${params.language}`;
      }
      if (params.page) {
        url += `&page=${params.page}`;
      }

      const data = await this.testFetch(url);
      const results = data.results || [];
      await this.setCachedData(cacheKey, results);
      return results;
    } catch (e) {
      console.warn('Failed to fetch TMDb discover list', e);
      return [];
    }
  }
}
