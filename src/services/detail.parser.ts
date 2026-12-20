import * as cheerio from 'cheerio';
import {MovieDetail, DownloadLink} from '../model/movie.model';
import {parseUrl, getUrlHostname, resolveRelativeUrl} from '../utils/url';

function safeResolveUrl(url: string, baseUrl: string): string {
  return resolveRelativeUrl(url, baseUrl);
}

function sanitizeSpecToken(raw: string): string {
  const cleaned = raw
    .replace(/[:|]\s*$/, '')
    .replace(/^["'\s,]+|["'\s,]+$/g, '')
    .trim();
  if (
    !cleaned ||
    !/[\p{L}\p{N}]/u.test(cleaned) ||
    /^(n\/a|na|none|null|undefined)$/i.test(cleaned)
  ) {
    return '';
  }
  return cleaned;
}

/**
 * Parses individual movie detail pages to extract complete metadata and link sheets
 */
export function parseMovieDetail(html: string, pageUrl: string): MovieDetail {
  const $ = cheerio.load(html);

  // 1. Extract Title
  let title =
    $('.page-title .material-text').text().trim() ||
    $('.page-title').text().trim() ||
    $('h1').first().text().trim() ||
    '';
  // Strip icon text if included
  title = title.replace(/^[\s\S]*?(?=\b[A-Za-z0-9])/, '').trim();

  // 2. Date
  const date =
    $('.page-meta em.material-text b').text().trim() ||
    $('.page-meta span').first().text().trim() ||
    '';

  // 3. Categories / Genres from metadata top row
  const categories: string[] = [];
  $('.page-meta a[href*="/category/"]').each((_, el) => {
    const cat =
      $(el).find('em.material-text').text().trim() || $(el).text().trim();
    if (cat && !categories.includes(cat)) {
      categories.push(cat);
    }
  });

  const pageBody = $('.page-body, main, #main, article').first();
  // Exclude inline scripts/styles so JSON/JS tokens never leak into metadata regex matches
  const cleanBody = pageBody.clone();
  cleanBody.find('script, style, noscript, template').remove();
  const bodyText = cleanBody.text();

  const extractBestImageUrl = ($img: cheerio.Cheerio<any>): string => {
    const parentHref = $img.closest('a').attr('href') || '';
    if (
      parentHref &&
      /\.(jpe?g|png|webp)(\?.*)?$/i.test(parentHref) &&
      !/whatsapp\.com|t\.me|telegram\.|how-to-download|instagram\.com|facebook\.com/i.test(
        parentHref,
      )
    ) {
      return safeResolveUrl(parentHref, pageUrl);
    }

    const srcset =
      $img.attr('data-srcset') ||
      $img.attr('data-lazy-srcset') ||
      $img.attr('srcset') ||
      '';
    if (srcset) {
      let bestUrl = '';
      let bestWidth = 0;
      for (const part of srcset.split(',')) {
        const tokens = part.trim().split(/\s+/);
        const candidateUrl = tokens[0];
        if (!candidateUrl || candidateUrl.startsWith('data:')) {
          continue;
        }
        const widthMatch = tokens[1]?.match(/^(\d+)w$/i);
        const width = widthMatch ? parseInt(widthMatch[1], 10) : 0;
        if (!bestUrl || width > bestWidth) {
          bestUrl = candidateUrl;
          bestWidth = width;
        }
      }
      if (bestUrl) {
        return safeResolveUrl(bestUrl, pageUrl);
      }
    }

    const rawSrc =
      $img.attr('data-src') ||
      $img.attr('data-lazy-src') ||
      $img.attr('data-original') ||
      $img.attr('src') ||
      '';
    if (!rawSrc || rawSrc.startsWith('data:')) {
      return '';
    }
    return safeResolveUrl(rawSrc, pageUrl);
  };

  // 4. Poster Image
  const $posterImg = pageBody
    .find('img.aligncenter, img[class*="aligncenter"]')
    .first();
  const imageUrl =
    ($posterImg.length > 0 ? extractBestImageUrl($posterImg) : '') ||
    extractBestImageUrl(pageBody.find('img').first());

  // Helper to extract fields using text matching
  const extractSpec = (regex: RegExp): string => {
    const match = bodyText.match(regex);
    if (match && match[1]) {
      let val = match[1];
      const stopWords = [
        'iMDB Rating:',
        'iMDB:',
        'Genre:',
        'Genres:',
        'Stars:',
        'Cast:',
        'Director:',
        'Language:',
        'Languages:',
        'Quality:',
        'Screen-Shots:',
        'Screen-Shot:',
        'Storyline:',
        'Synopsis:',
        'Screen-S',
      ];
      for (const word of stopWords) {
        const index = val.toLowerCase().indexOf(word.toLowerCase());
        if (index !== -1) {
          val = val.substring(0, index);
        }
      }
      return sanitizeSpecToken(val);
    }
    return '';
  };

  // Genres
  const genresStr = extractSpec(/Genre\s*s?\s*:\s*([^\n]+)/i);
  const genres = genresStr
    ? genresStr
        .split(/[|,/]/)
        .map(sanitizeSpecToken)
        .filter(Boolean)
    : [];

  // Stars
  const starsStr =
    extractSpec(/Stars\s*:\s*([^\n]+)/i) || extractSpec(/Cast\s*:\s*([^\n]+)/i);
  const stars = starsStr
    ? starsStr
        .split(/[,|]/)
        .map(sanitizeSpecToken)
        .filter(Boolean)
    : [];

  // Technical properties
  const director = extractSpec(/Director\s*s?\s*:\s*([^\n]+)/i);
  const language = extractSpec(/Language\s*s?\s*:\s*([^\n]+)/i);
  const quality = extractSpec(/Quality\s*:\s*([^\n]+)/i);

  // 6. Storyline
  let storyline = '';
  // Try search-result description structure
  const descContainer = pageBody.find('.kno-rdesc');
  if (descContainer.length) {
    storyline = descContainer
      .text()
      .replace(/^.*?(Storyline|Description)?\s*:\s*/i, '')
      .trim();
  }
  if (!storyline) {
    // Search body paragraphs containing Storyline
    pageBody.find('p, div').each((_, el) => {
      const text = $(el).text();
      if (/Storyline|Synopsis/i.test(text) && text.length > 20) {
        storyline = text.replace(/^.*?(Storyline|Synopsis)\s*:\s*/i, '').trim();
        return false; // break loop
      }
    });
  }

  if (storyline) {
    storyline = sanitizeStoryline(storyline);
    if (!isValidStoryline(storyline, title)) {
      storyline = '';
    }
  }

  // 7. Screenshots
  const explicitScreenshots: string[] = [];
  const fallbackScreenshots: string[] = [];
  const excludedContainerSelector =
    '.thumb, .related, .related-posts, .post-navigation, .nav-links, .comments, #comments, .sidebar, aside, header, footer, nav, figcaption';
  const nonScreenshotUrlOrAltPattern =
    /whatsapp|telegram|t\.me|join[-_ ]?(?:us|now|group|channel)|promo|banner|logo|icon|emoji|smiley|avatar|how[-_ ]?to[-_ ]?download|download[-_ ]?(?:now|here|button|app)|imdb|placeholder|spinner|loading|wp-includes|wp-content\/themes/i;
  const screenshotHostPattern =
    /\.th\.|catimages|imgshare|imgbb|ibb\.co|postimg|imgbox|pixhost|imagevenue|fastpic|imgur|screenshot/i;

  pageBody.find('img').each((_, el) => {
    const $img = $(el);
    if ($img.closest(excludedContainerSelector).length > 0) {
      return;
    }

    const parentHref = ($img.closest('a').attr('href') || '').toLowerCase();
    if (
      parentHref.includes('whatsapp.com') ||
      parentHref.includes('t.me') ||
      parentHref.includes('telegram.') ||
      parentHref.includes('how-to-download') ||
      parentHref.includes('instagram.com') ||
      parentHref.includes('facebook.com')
    ) {
      return;
    }

    const fullUrl = extractBestImageUrl($img);
    if (!fullUrl || fullUrl === imageUrl) {
      return;
    }

    const lowerUrl = fullUrl.toLowerCase();
    if (lowerUrl.endsWith('.svg') || lowerUrl.endsWith('.gif')) {
      return;
    }

    const cls = ($img.attr('class') || '').toLowerCase();
    const alt = $img.attr('alt') || '';
    const titleAttr = $img.attr('title') || '';
    if (
      cls.includes('smiley') ||
      cls.includes('emoji') ||
      cls.includes('avatar') ||
      cls.includes('logo')
    ) {
      return;
    }

    if (
      nonScreenshotUrlOrAltPattern.test(lowerUrl) ||
      nonScreenshotUrlOrAltPattern.test(alt) ||
      nonScreenshotUrlOrAltPattern.test(titleAttr)
    ) {
      return;
    }

    const widthAttr = parseInt($img.attr('width') || '', 10);
    const heightAttr = parseInt($img.attr('height') || '', 10);
    if (
      (!Number.isNaN(widthAttr) && widthAttr > 0 && widthAttr < 80) ||
      (!Number.isNaN(heightAttr) && heightAttr > 0 && heightAttr < 80)
    ) {
      return;
    }

    if (screenshotHostPattern.test(lowerUrl)) {
      if (!explicitScreenshots.includes(fullUrl)) {
        explicitScreenshots.push(fullUrl);
      }
    } else if (
      fallbackScreenshots.length < 6 &&
      !fallbackScreenshots.includes(fullUrl)
    ) {
      fallbackScreenshots.push(fullUrl);
    }
  });

  const screenshots =
    explicitScreenshots.length > 0
      ? explicitScreenshots.slice(0, 10)
      : fallbackScreenshots;

  // 8. Download & Watch Links
  const downloadLinks: DownloadLink[] = [];
  pageBody.find('a[href]').each((_, el) => {
    const $link = $(el);
    const href = $link.attr('href') || '';
    const label = $link.text().trim();

    if (!href || href === '#' || href.startsWith('javascript:')) {
      return;
    }

    // Filter out internal nav tags, categories, tags, or share banners
    const isExcludedUrl =
      href.includes('whatsapp.com') ||
      href.includes('t.me') ||
      href.includes('telegram.') ||
      href.includes('how-to-download') ||
      href.includes('/category/') ||
      href.includes('disclaimer') ||
      href === pageUrl;

    if (isExcludedUrl) {
      return;
    }

    // Skip links inside related posts, thumbnails, navigation, sidebars, or comments
    if (
      $link.closest(
        '.thumb, .related, .related-posts, .post-navigation, .nav-links, .comments, #comments, .sidebar, aside, header, footer, nav, figure, figcaption',
      ).length > 0
    ) {
      return;
    }

    const fullUrl = safeResolveUrl(href, pageUrl);
    if (!fullUrl || downloadLinks.some(l => l.url === fullUrl)) {
      return;
    }

    // Skip same-host WordPress post permalinks (e.g. related/similar movie links)
    const linkHost = getUrlHostname(fullUrl);
    const pageHost = getUrlHostname(pageUrl);
    const looksLikeDownloadEndpoint =
      /\/(dl|download|file|go|redirect)\b|\.(mkv|mp4|avi|zip|rar)\b|\?(r|link|url|id)=/i.test(
        fullUrl,
      );
    if (linkHost && pageHost && linkHost === pageHost && !looksLikeDownloadEndpoint) {
      return;
    }

    const cleanLabel = label
      .replace(/[\n\t]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    // Check if the label represents a resolution/download link or a stream link
    const isWatch = /watch|stream|player|online|play/i.test(cleanLabel);
    const isDownload =
      /480p|720p|1080p|2160p|4K|10Bit|HEVC|Download|Size|MB|GB|⚡|Link/i.test(
        cleanLabel,
      ) || /hubcdn|hubdrive|gadgetsweb|hdstream/i.test(fullUrl);

    if (isDownload || isWatch) {
      // Determine normalized resolution
      const resMatch = cleanLabel.match(/(480p|720p|1080p|2160p|4K)/i);
      let resolution = resMatch ? resMatch[0] : undefined;
      if (resolution) {
        const lowerRes = resolution.toLowerCase();
        resolution =
          lowerRes === '2160p' || lowerRes === '4k' ? '4K' : lowerRes;
      }

      // Determine size
      const sizeMatch = cleanLabel.match(/(\d+(?:\.\d+)?\s*(?:MB|GB))/i);
      const size = sizeMatch ? sizeMatch[0].replace(/\s+/g, ' ').trim() : undefined;

      downloadLinks.push({
        label: cleanLabel || 'Download Link',
        url: fullUrl,
        type: isWatch ? 'watch' : 'download',
        resolution,
        size,
      });
    }
  });

  const extractYouTubeKey = (rawUrl: string): string | null => {
    if (!rawUrl) {
      return null;
    }
    const match = rawUrl.match(
      /(?:youtube(?:-nocookie)?\.com\/(?:embed\/|watch\?(?:.*&)?v=)|youtu\.be\/)([A-Za-z0-9_-]{11})(?:[?&#/]|$)/i,
    );
    return match ? match[1] : null;
  };

  const scrapedVideos: {
    key: string;
    name: string;
    type: string;
    source: 'scraped';
  }[] = [];
  const excludedTrailerContext =
    /tutorial|how\s*to\s*download|download\s*guide|review|promo|ad-|hubcloud|telegram|t\.me|whatsapp/i;
  const trailerContextPattern = /\b(trailer|teaser)\b/i;

  pageBody.find('iframe[src], a[href]').each((_, el) => {
    const $el = $(el);
    const rawUrl = $el.attr('src') || $el.attr('href') || '';
    const key = extractYouTubeKey(rawUrl);
    if (!key || scrapedVideos.some(v => v.key === key)) {
      return;
    }

    const ownContext = [
      $el.attr('title') || '',
      $el.attr('alt') || '',
      $el.attr('aria-label') || '',
      $el.attr('class') || '',
      $el.attr('id') || '',
      $el.text() || '',
    ].join(' ');
    const prevHeading =
      $el.prev('h1, h2, h3, h4, p, strong').text() ||
      $el
        .closest('p, section, figure, div:not(.page-body)')
        .prev('h1, h2, h3, h4, p, strong')
        .text() ||
      '';
    const localContainerText = $el
      .closest('p, figure, span')
      .text() || '';
    const combinedContext = `${ownContext} ${prevHeading} ${localContainerText}`.trim();

    if (
      excludedTrailerContext.test(rawUrl) ||
      excludedTrailerContext.test(ownContext) ||
      excludedTrailerContext.test(localContainerText)
    ) {
      return;
    }
    if (!trailerContextPattern.test(combinedContext)) {
      return;
    }

    const isTeaser = /\bteaser\b/i.test(combinedContext);
    scrapedVideos.push({
      key,
      name: isTeaser ? 'Teaser' : 'Trailer',
      type: isTeaser ? 'Teaser' : 'Trailer',
      source: 'scraped',
    });
  });

  return {
    title,
    url: pageUrl,
    date,
    imageUrl,
    categories,
    genres,
    stars,
    director: director || undefined,
    language: language || undefined,
    quality: quality || undefined,
    screenshots,
    downloadLinks,
    storyline: storyline || undefined,
    ...(scrapedVideos.length > 0
      ? {
          trailerKey: scrapedVideos[0].key,
          videos: scrapedVideos,
        }
      : {}),
  };
}

function isExcludedMirrorLink(
  fullUrl: string,
  text: string,
  $el: cheerio.Cheerio<any>,
): boolean {
  if (
    $el.closest('header, nav, footer, .navbar, .footer, .logo').length > 0
  ) {
    return true;
  }

  const lower = fullUrl.toLowerCase();
  if (
    lower.includes('hubcloud.fans') ||
    lower.includes('/tg/go') ||
    lower.startsWith('tg:') ||
    lower.startsWith('whatsapp:') ||
    lower.startsWith('intent:') ||
    lower.startsWith('market:') ||
    lower.includes('/drive/admin') ||
    lower.includes('/page/') ||
    lower.includes('privacy-policy') ||
    lower.includes('terms-conditions') ||
    lower.includes('/login') ||
    lower.includes('/register') ||
    lower.includes('/dmca') ||
    lower.includes('/contact') ||
    lower.includes('t.me/') ||
    lower.includes('telegram.me') ||
    lower.includes('telegram.org') ||
    lower.includes('telegram.dog') ||
    lower.includes('re=telegram') ||
    lower.includes('whatsapp.com') ||
    lower.includes('how-to-download') ||
    /\btelegram\b|tutorial|how to/i.test(text)
  ) {
    return true;
  }

  const parsed = parseUrl(fullUrl);
  if (
    parsed &&
    (parsed.pathname === '/' || parsed.pathname === '') &&
    !parsed.search
  ) {
    return true;
  }

  return false;
}

/**
 * Parses a download redirect portal page (e.g. hubdrive) to extract final direct download mirrors
 */
export function parseDownloadPage(
  html: string,
  pageUrl: string,
): {label: string; url: string}[] {
  const $ = cheerio.load(html);
  const links: {label: string; url: string}[] = [];

  $('a[href]').each((_, el) => {
    const $el = $(el);
    const href = $el.attr('href') || '';
    const text = $el.text().trim();

    if (!href || href === '#' || href.startsWith('javascript:')) {
      return;
    }

    const fullUrl = safeResolveUrl(href, pageUrl);
    if (!fullUrl || isExcludedMirrorLink(fullUrl, text, $el)) {
      return;
    }

    // Look for target download platforms or button texts
    const isTargetLink =
      href.includes('hubcloud') ||
      href.includes('hubdrive') ||
      href.includes('hubcdn') ||
      href.includes('hblinks') ||
      href.includes('gdflix') ||
      href.includes('filepress') ||
      href.includes('vcloud') ||
      href.includes('gofile.io') ||
      href.includes('drive.google.com') ||
      href.includes('mega.nz') ||
      href.includes('pixeldrain.') ||
      href.includes('gadgetsweb') ||
      href.includes('greenmountmotors') ||
      href.includes('greenmotors') ||
      href.includes('homelane') ||
      href.includes('cloudflarestorage') ||
      /download|server|gdrive|direct|hubcloud|hubdrive|gdflix|mega|pixeldrain|drive|gdtot|get link|fast|speed|mirror|file/i.test(
        text,
      );

    if (isTargetLink && !links.some(l => l.url === fullUrl)) {
      links.push({
        label: text.replace(/\s+/g, ' ').trim() || 'Download Mirror',
        url: fullUrl,
      });
    }
  });

  // Check forms (e.g., GDrive [Login] redirects)
  $('form[action="/gsign.php"], form[action*="gsign"]').each((_, el) => {
    const $form = $(el);
    const btnText = $form.find('button').text().trim() || 'GDrive [Login]';
    const inputVal = $form.find('input[name="r"]').val();
    if (inputVal && typeof inputVal === 'string') {
      const fullUrl = safeResolveUrl(inputVal, pageUrl);
      if (!links.some(l => l.url === fullUrl)) {
        links.push({
          label: btnText.replace(/\s+/g, ' ').trim(),
          url: fullUrl,
        });
      }
    }
  });

  return links;
}

/**
 * Parses the final file landing page (e.g. hubcloud) to extract direct file download URLs
 */
export function parseDirectDownloadPage(
  html: string,
  pageUrl: string,
): {label: string; url: string}[] {
  const $ = cheerio.load(html);
  const links: {label: string; url: string}[] = [];

  $('a[href]').each((_, el) => {
    const $el = $(el);
    const href = $el.attr('href') || '';
    const text = $el.text().trim();

    if (!href || href === '#' || href.startsWith('javascript:')) {
      return;
    }

    if (
      $el.is('[disabled], [aria-disabled="true"]') ||
      /\bdisabled\b/i.test($el.attr('class') || '')
    ) {
      return;
    }

    const fullUrl = safeResolveUrl(href, pageUrl);
    if (!fullUrl || isExcludedMirrorLink(fullUrl, text, $el)) {
      return;
    }

    // Direct download or link-protector mirror matching (including image buttons)
    const $img = $el.find('img').first();
    const imgHint = [
      $img.attr('alt') || '',
      $img.attr('title') || '',
      $img.attr('src') || '',
    ]
      .join(' ')
      .trim();
    const lowerFullUrl = fullUrl.toLowerCase();
    const combinedText = `${text} ${imgHint}`.trim();
    const isDirect =
      /download|direct|fsl|pixel|server|buzz|hubcloud|hubdrive|gdflix|gdtot|filepress|vcloud|gofile|mega|mediafire|viking|fastcloud/i.test(
        combinedText,
      ) ||
      href.includes('/download.php') ||
      lowerFullUrl.includes('drive.google.com/uc') ||
      lowerFullUrl.includes('video-downloads.googleusercontent.com') ||
      lowerFullUrl.includes('.r2.dev') ||
      lowerFullUrl.includes('cloudflarestorage.com') ||
      lowerFullUrl.includes('pixeldrain.') ||
      lowerFullUrl.includes('hubcloud') ||
      lowerFullUrl.includes('hubcdn') ||
      lowerFullUrl.includes('hubdrive') ||
      lowerFullUrl.includes('gdflix') ||
      lowerFullUrl.includes('gdtot') ||
      lowerFullUrl.includes('filepress') ||
      lowerFullUrl.includes('vcloud') ||
      lowerFullUrl.includes('gofile.io') ||
      lowerFullUrl.includes('mega.nz') ||
      lowerFullUrl.includes('mediafire.com') ||
      lowerFullUrl.includes('vikingfile') ||
      lowerFullUrl.includes('filesdl') ||
      lowerFullUrl.includes('fastcloud') ||
      lowerFullUrl.includes('buzzheavier') ||
      lowerFullUrl.includes('bzzhr') ||
      /mkv|mp4|avi|zip/i.test(href);

    if (isDirect && !links.some(l => l.url === fullUrl)) {
      const cleanAlt = ($img.attr('alt') || $img.attr('title') || '')
        .replace(/\s+/g, ' ')
        .trim();
      const hostLabel = getUrlHostname(fullUrl);
      links.push({
        label:
          text.replace(/\s+/g, ' ').trim() ||
          cleanAlt ||
          hostLabel ||
          'Direct Download Link',
        url: fullUrl,
      });
    }
  });

  return links;
}

/**
 * Parses final hosting websites (e.g., pixeldrain, bzzhr) to get the direct file download URL
 */
export function parseDirectFileHost(
  html: string,
  pageUrl: string,
): string | null {
  const $ = cheerio.load(html);
  let directLink: string | null = null;

  // Auto-bypass for PixelDrain
  if (
    pageUrl.includes('pixeldrain.com') ||
    pageUrl.includes('pixeldrain.dev')
  ) {
    const match = pageUrl.match(
      /(?:pixeldrain\.com|pixeldrain\.dev)\/u\/([a-zA-Z0-9_-]+)/,
    );
    if (match) {
      return `https://pixeldrain.com/api/file/${match[1]}?download`;
    }
  }

  // Scan all links
  $('a[href]').each((_, el) => {
    const $el = $(el);
    const href = $el.attr('href') || '';
    const text = $el.text().trim();

    if (!href || href === '#' || href.startsWith('javascript:')) {
      return;
    }

    const fullUrl = safeResolveUrl(href, pageUrl);

    // Check if it matches direct file types
    const isDirectFile =
      /mkv|mp4|avi|zip|rar/i.test(href) &&
      !href.includes('hubcloud') &&
      !href.includes('gamerxyt');
    const isDownloadText =
      /direct download|download file|download now|click here to download|fsl/i.test(
        text,
      );

    if (isDirectFile || isDownloadText) {
      directLink = fullUrl;
      return false; // Break loop
    }
  });

  // Check forms if no links matched
  if (!directLink) {
    $('form[action]').each((_, el) => {
      const $form = $(el);
      const action = $form.attr('action') || '';
      if (action.includes('download') || action.includes('file')) {
        directLink = safeResolveUrl(action, pageUrl);
        return false;
      }
    });
  }

  return directLink;
}
/**
 * Sanitizes scraped movie storylines to remove typical SEO/download-related link spam and boilerplate
 */
export function sanitizeStoryline(text: string): string {
  if (!text) {
    return '';
  }
  let clean = text;

  // 1. Remove leading scraper/SEO technical repeats at the start of the storyline.
  // Example: "Euphoria (2026) Hindi Dubbed 720p HDRip..."
  // Clean if there's a clear separator (colon, dash, or double dash) after the tech specs:
  const separatorMatch = clean.match(
    /^[A-Za-z0-9\s()\-–—|&:.,]*?\b(?:Hindi|English|Dual|Multi|Dubbed|Lauched|Download|\d{3,4}p|HDRip|Web-DL|BluRay|HQ|HEVC|x264|x265|Full\s+Movie)\b.*?\s*[:–—\-]+\s*(.+)$/i,
  );
  if (separatorMatch) {
    clean = separatorMatch[1];
  } else {
    // If no clean separator, strip known patterns from the beginning
    clean = clean.replace(
      /^[A-Za-z0-9\s\-–—|()]+?\b(?:Hindi|English|Dual|Multi|Dubbed|Lauched|Download|\d{3,4}p|HDRip|Web-DL|BluRay|HQ|HEVC|x264|x265|Full\s+Movie)\b.*?(?:\.|\b(?:is\s+a\s+|story\s+of\s+|about\s+a\s+|follows\s+a\s+|revolves\s+around\s+))\s*/i,
      match => {
        const keepMatch = match.match(
          /\b(?:is\s+a\s+|story\s+of\s+|about\s+a\s+|follows\s+a\s+|revolves\s+around\s+)\s*$/i,
        );
        return keepMatch ? keepMatch[0] : '';
      },
    );
  }

  // 2. Remove trailing SEO / link spam / download prompts at the end of the storyline.
  const spamPattern =
    /(?:\.?\s*\b(?:Download|Watch\s+Online|How\s+to\s+Download|Click\s+Here|Direct\s+Link|Join\s+Telegram|Join\s+WhatsApp|Screenshots|Screen-Shots|Link\s*:\s*|Free\s+Download|Full\s+Movie\s+Download|HDTC\s+Full\s+Movie|Hindi\s+Dubbed|\d{3,4}p|HDRip|Web-DL|BluRay|HQ|HEVC|x264|x265)\b.+)$/i;
  clean = clean.replace(spamPattern, '');

  clean = clean.replace(/\s+/g, ' ').trim();

  // Clean trailing punctuation or ellipses if possible, and ensure it ends naturally
  clean = clean.replace(/[-–—|&:.,\s\s\.]*$/g, '').trim();

  // If it doesn't end with a sentence ender, let's put a period if it looks like a complete-ish sentence,
  // but only if it's not empty.
  if (
    clean &&
    !clean.endsWith('.') &&
    !clean.endsWith('?') &&
    !clean.endsWith('!')
  ) {
    clean += '.';
  }

  return clean;
}

/**
 * Validates if the text is a valid movie synopsis rather than review/opinion or SEO link farm text
 */
export function isValidStoryline(text: string, _movieTitle?: string): boolean {
  if (!text || text.trim().length < 15) {
    return false;
  }

  const lower = text.toLowerCase();

  // Review, rating, download, or comment block indicators
  const blacklist = [
    'must watch',
    'so good',
    'i liked',
    'i loved',
    'overall the movie',
    'watch online',
    'download now',
    'free download',
    'full movie download',
    'click here to',
    'my rating',
    'my review',
    'movie review',
    'parenting is so important',
    'good movie',
  ];

  for (const word of blacklist) {
    if (lower.includes(word)) {
      return false;
    }
  }

  return true;
}
