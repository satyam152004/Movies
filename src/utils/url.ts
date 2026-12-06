export interface ParsedUrl {
  protocol: string;
  host: string;
  hostname: string;
  origin: string;
  pathname: string;
  search: string;
  hash: string;
}

const URL_REGEX =
  /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\/(?:[^/?#@]+@)?([^/:?#]+(?::\d+)?)([^?#]*)(\?[^#]*)?(#.*)?$/;

/**
 * Pure-JS URL parser safe in React Native Hermes (where global URL.hostname,
 * URL.pathname, URL.search, URL.origin, and URLSearchParams.get throw).
 */
export function parseUrl(rawUrl: string): ParsedUrl | null {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return null;
  }
  const trimmed = rawUrl.trim();
  const match = URL_REGEX.exec(trimmed);
  if (!match) {
    return null;
  }
  const protocol = `${match[1].toLowerCase()}:`;
  const host = match[2];
  const hostname = host.replace(/:\d+$/, '').toLowerCase();
  const origin = `${protocol}//${host}`;
  const pathname = match[3] || '/';
  const search = match[4] || '';
  const hash = match[5] || '';
  return {
    protocol,
    host,
    hostname,
    origin,
    pathname,
    search,
    hash,
  };
}

export function getUrlHostname(rawUrl: string): string {
  return parseUrl(rawUrl)?.hostname || '';
}

export function getQueryParam(rawUrl: string, key: string): string | null {
  const parsed = parseUrl(rawUrl);
  const search = parsed ? parsed.search : (() => {
    const qIdx = rawUrl.indexOf('?');
    if (qIdx === -1) {
      return '';
    }
    const hashIdx = rawUrl.indexOf('#', qIdx);
    return hashIdx === -1 ? rawUrl.slice(qIdx) : rawUrl.slice(qIdx, hashIdx);
  })();

  if (!search || search.length <= 1) {
    return null;
  }

  const pairs = search.slice(1).split('&');
  for (const pair of pairs) {
    if (!pair) {
      continue;
    }
    const eqIdx = pair.indexOf('=');
    const rawKey = eqIdx === -1 ? pair : pair.slice(0, eqIdx);
    let decodedKey = rawKey;
    try {
      decodedKey = decodeURIComponent(rawKey.replace(/\+/g, ' '));
    } catch {
      // keep rawKey
    }
    if (decodedKey === key) {
      if (eqIdx === -1) {
        return '';
      }
      const rawVal = pair.slice(eqIdx + 1);
      try {
        return decodeURIComponent(rawVal.replace(/\+/g, ' '));
      } catch {
        return rawVal;
      }
    }
  }

  return null;
}

export function stripHashAndParams(
  rawUrl: string,
  paramsToStrip: string[],
): string {
  if (!rawUrl) {
    return '';
  }
  const hashIdx = rawUrl.indexOf('#');
  const withoutHash = hashIdx === -1 ? rawUrl : rawUrl.slice(0, hashIdx);
  const qIdx = withoutHash.indexOf('?');
  if (qIdx === -1) {
    return withoutHash;
  }

  const base = withoutHash.slice(0, qIdx);
  const query = withoutHash.slice(qIdx + 1);
  if (!query) {
    return base;
  }

  const stripSet = new Set(paramsToStrip.map(p => p.toLowerCase()));
  const kept = query.split('&').filter(pair => {
    if (!pair) {
      return false;
    }
    const eqIdx = pair.indexOf('=');
    const rawKey = eqIdx === -1 ? pair : pair.slice(0, eqIdx);
    let decodedKey = rawKey;
    try {
      decodedKey = decodeURIComponent(rawKey.replace(/\+/g, ' '));
    } catch {
      // ignore
    }
    return !stripSet.has(decodedKey.toLowerCase());
  });

  return kept.length > 0 ? `${base}?${kept.join('&')}` : base;
}

export function resolveRelativeUrl(href: string, baseUrl: string): string {
  const trimmed = (href || '').trim();
  if (!trimmed) {
    return '';
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    return trimmed;
  }

  const parsedBase = parseUrl(baseUrl);
  if (!parsedBase) {
    return trimmed;
  }

  if (trimmed.startsWith('//')) {
    return `${parsedBase.protocol}${trimmed}`;
  }
  if (trimmed.startsWith('/')) {
    return `${parsedBase.origin}${trimmed}`;
  }
  if (trimmed.startsWith('?')) {
    return `${parsedBase.origin}${parsedBase.pathname}${trimmed}`;
  }
  if (trimmed.startsWith('#')) {
    return `${parsedBase.origin}${parsedBase.pathname}${parsedBase.search}${trimmed}`;
  }

  const lastSlash = parsedBase.pathname.lastIndexOf('/');
  const baseDir =
    lastSlash >= 0 ? parsedBase.pathname.slice(0, lastSlash + 1) : '/';
  return `${parsedBase.origin}${baseDir}${trimmed}`;
}

const TRUSTED_DOWNLOAD_HOST_KEYWORDS = [
  'hdhub',
  'hubcloud',
  'hubcdn',
  'hubdrive',
  'inventoryidea',
  'gadgetsweb',
  'cryptonewz',
  'homelane',
  'greenmountmotors',
  'greenmotors',
  'gamerxyt',
  'pixeldrain',
  'googleusercontent.com',
  'drive.google.com',
  'mega.nz',
  '.r2.dev',
  'cloudflarestorage.com',
  'storage.googleapis.com',
  'backblazeb2.com',
  's3.amazonaws.com',
  'gofile',
  'mediafire',
  'krakenfiles',
  '1fichier',
  'buzzheavier',
  'bzzhr',
  'filepress',
  'gdflix',
  'gdtot',
  'vcloud',
  'vikingfile',
  'filesdl',
  'fastcloud',
];

const AD_DOMAIN_KEYWORDS = [
  'xm.com',
  '1xbet',
  '4rabet',
  'parimatch',
  'melbet',
  'mostbet',
  'betway',
  'stake.com',
  'stake.dk',
  'popads.',
  'popcash.',
  'propellerads',
  'adsterra',
  'exoclick',
  'trafficjunky',
  'juicyads',
  'monetag',
  'clickadu',
  'hilltopads',
  'acscdn',
  'alwingulla',
  'galaksion',
  'evadav',
  'tsyndicate',
  'realsrv',
  'doubleclick.',
  'googlesyndication.',
  'adservice.',
  'mgid.com',
  'taboola.com',
  'outbrain.com',
  'werefilledwit.',
  'opera.com',
];

const AD_BINARY_KEYWORDS = ['operasetup', 'opera_setup', 'opera-setup'];

/**
 * Returns true if the URL looks like a popunder ad, obfuscated ad payload,
 * affiliate redirect, or unwanted installer drop (e.g. operasetup.bin).
 */
export function isLikelyAdUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return false;
  }
  const lower = rawUrl.toLowerCase();
  const parsed = parseUrl(rawUrl);
  const host = parsed?.hostname || '';
  const pathname = parsed?.pathname || '';

  // Block unwanted binary/installer drops even on CDNs
  if (
    AD_BINARY_KEYWORDS.some(k => lower.includes(k)) ||
    /\.(bin|exe|msi|apk|bat|cmd|scr)(\?|#|$)/i.test(lower)
  ) {
    return true;
  }

  if (
    TRUSTED_DOWNLOAD_HOST_KEYWORDS.some(k => host.includes(k)) ||
    /[?&](link|r)=/i.test(lower) ||
    /\.(mkv|mp4|avi|zip|rar|7z|mov)(\?|#|$)/i.test(lower)
  ) {
    return false;
  }

  if (
    /[?&](clickid|click_id|clickidts|affid|aff_id|affidts|zoneid|bannerid)=/i.test(
      lower,
    ) ||
    /[?&]utm_medium=affiliate\b/i.test(lower)
  ) {
    return true;
  }

  // Obfuscated single-segment XOR/base64 ad payloads on untrusted domains (e.g. werefilledwit.org/MG5W...)
  if (!parsed?.search && /^\/[A-Za-z0-9%+/=]{45,}$/.test(pathname)) {
    return true;
  }

  return AD_DOMAIN_KEYWORDS.some(
    d => host === d || host.endsWith(`.${d}`) || host.includes(d),
  );
}
