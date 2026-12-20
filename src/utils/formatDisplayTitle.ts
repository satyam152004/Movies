/**
 * Extracts a clean display title from raw scraper/catalog names.
 * Example: "The Odyssey (2026) V2 HQ-HDTC [Hindi (LiNE) & English] 1080p..."
 *       -> "The Odyssey (2026)"
 */
export function formatDisplayTitle(rawTitle: string): string {
  if (!rawTitle?.trim()) {
    return rawTitle;
  }

  let title = rawTitle.trim();

  title = title
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const withYear = title.match(/^(.+?\(\d{4}\))/);
  if (withYear) {
    return withYear[1].trim();
  }

  const withSeason = title.match(/^(.+?\((?:Season|S)\s*\d+[^)]*\))/i);
  if (withSeason) {
    return withSeason[1].trim();
  }

  const techPattern =
    /\s+(?=\d{3,4}p\b|2160p|4k\b|8k\b|hevc|webrip|web[- ]?dl|bluray|bdrip|hdrip|hdtc|hdts|camrip|telesync|dvdscr|x264|x265|10bit|dual\s+audio|\bhindi\b|\benglish\b|\btamil\b|\btelugu\b|\bbengali\b|\bhq[-\w]*|\bv\d+\b)/i;
  title = title.split(techPattern)[0].trim();

  title = title
    .replace(
      /\s+(V\d+|HQ[-\w]*|WEB[-\w]*|HDTC|HDTS|CAM|TS|DVDScr|PROPER|REPACK|EXTENDED|UNRATED)\b.*$/i,
      '',
    )
    .trim();

  title = title.replace(/[\s\-–—|&:.,]+$/g, '').trim();

  return title || rawTitle.trim();
}

/**
 * Normalizes scraped release dates like "Dec-18th, 2026" -> "Dec 18, 2026".
 */
export function formatDisplayDate(rawDate?: string): string {
  if (!rawDate) {
    return '';
  }
  return rawDate
    .trim()
    .replace(/\b([A-Za-z]{3,9})-(\d{1,2})(?:st|nd|rd|th)?\b/g, '$1 $2')
    .replace(/\b(\d{1,2})(?:st|nd|rd|th)\b/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Ensures a space before file-size units like "500MB" -> "500 MB", "1.2GB" -> "1.2 GB".
 */
export function formatDisplaySize(rawSize?: string): string {
  if (!rawSize) {
    return '';
  }
  return rawSize
    .trim()
    .replace(/(\d)(KB|MB|GB|TB)\b/gi, (_, num, unit) => `${num} ${unit.toUpperCase()}`);
}
