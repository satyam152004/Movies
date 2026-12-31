import React, {useState, useEffect, useMemo} from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Modal,
  TouchableWithoutFeedback,
  Dimensions,
  Animated,
  ScrollView,
  Platform,
  StatusBar,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import {colors, MIN_TOUCH_SIZE, radius, typography} from '../../theme';
import {AppButton} from '../buttons/AppButton';
import {DownloadLink, MovieDetail} from '../../data/models';
import {
  formatDisplayTitle,
  formatDisplayDate,
  formatDisplaySize,
} from '../../utils/formatDisplayTitle';

const {height: SCREEN_HEIGHT} = Dimensions.get('window');

const RESOLUTION_ORDER: string[] = ['480p', '720p', '1080p', '4K', 'Other'];

const QUALITY_COPY: Record<
  string,
  {title: string; subtitle: string; recommended?: boolean}
> = {
  '480p': {
    title: 'Data saver (480p)',
    subtitle: 'Good quality · Saves mobile data',
  },
  '720p': {
    title: 'HD (720p)',
    subtitle: 'Clear quality · Best balance & size',
    recommended: true,
  },
  '1080p': {
    title: 'Full HD (1080p)',
    subtitle: 'Sharp picture · Larger file size',
  },
  '4K': {
    title: 'Ultra HD (4K)',
    subtitle: 'Maximum detail · Best for large screens',
  },
  Other: {
    title: 'Standard Quality',
    subtitle: 'Direct movie download',
  },
};

interface MovieDownloadsProps {
  visible: boolean;
  onClose: () => void;
  movie: MovieDetail;
  isAnyResolving: boolean;
  resolvingUrl: string | null;
  resolvingMirrorUrl: string | null;
  resolvingFinalUrl: string | null;
  resolvingServerUrl: string | null;
  handleLinkPress: (link: DownloadLink) => void;
  error?: string | null;
  onRetry?: () => void;
  onOpenBrowser?: () => void;
  onCancelResolution?: () => void;
  onMinimizeToBackground?: () => void;
  onClearError?: () => void;
  resolutionStatusText?: string | null;
  countdownSeconds?: number | null;
  totalCountdownSeconds?: number | null;
}

export function normalizeResolution(
  resolution?: string,
  label?: string,
): string {
  const source = `${resolution || ''} ${label || ''}`;
  const match = source.match(/(480p|720p|1080p|2160p|4K)/i);
  if (!match) {
    return 'Other';
  }
  const val = match[1].toLowerCase();
  if (val === '2160p' || val === '4k') {
    return '4K';
  }
  return val;
}

export function parseSizeToMb(size?: string): number {
  if (!size) {
    return Number.MAX_SAFE_INTEGER;
  }
  const match = size.match(/(\d+(?:\.\d+)?)\s*(GB|MB)/i);
  if (!match) {
    return Number.MAX_SAFE_INTEGER;
  }
  const num = parseFloat(match[1]);
  return match[2].toUpperCase() === 'GB' ? num * 1024 : num;
}

export function extractEpisodeLabel(label?: string): string | null {
  if (!label) {
    return null;
  }
  const rangeMatch = label.match(
    /\b(?:EP|Episode)\s*0*(\d+)\s*[-–]\s*0*(\d+)\b/i,
  );
  if (rangeMatch) {
    return `Episode ${rangeMatch[1].padStart(2, '0')}–${rangeMatch[2].padStart(
      2,
      '0',
    )}`;
  }
  const epMatch = label.match(/\b(?:EP|Episode|E)\s*0*(\d{1,3})\b/i);
  if (epMatch) {
    return `Episode ${epMatch[1].padStart(2, '0')}`;
  }
  const partMatch = label.match(/\b(?:Part|Vol)\s*0*(\d+)\b/i);
  if (partMatch) {
    return `Part ${partMatch[1]}`;
  }
  return null;
}

export function isPackLink(link: DownloadLink): boolean {
  const label = link.label || '';
  return /\b(?:complete|full\s*season|all\s*episodes|zip|batch|pack)\b/i.test(
    label,
  );
}

export function parseLinkLabel(label: string): string[] {
  if (!label) {
    return [];
  }
  const tags: string[] = [];
  const lower = label.toLowerCase();

  if (lower.includes('bluray')) {
    tags.push('BluRay');
  } else if (lower.includes('web-dl') || lower.includes('webdl')) {
    tags.push('WEB-DL');
  } else if (lower.includes('hdrip')) {
    tags.push('HDRip');
  } else if (lower.includes('hdtc') || lower.includes('tc')) {
    tags.push('HDTC');
  } else if (lower.includes('cam')) {
    tags.push('CAM');
  }

  if (lower.includes('hevc') || lower.includes('x265')) {
    tags.push('HEVC');
  } else if (lower.includes('x264')) {
    tags.push('x264');
  }
  if (lower.includes('10bit') || lower.includes('10-bit')) {
    tags.push('10-Bit');
  }

  if (lower.includes('dual')) {
    tags.push('Dual Audio');
  } else if (lower.includes('multi')) {
    tags.push('Multi Audio');
  } else if (lower.includes('hindi')) {
    tags.push('Hindi');
  } else if (lower.includes('english')) {
    tags.push('English');
  }

  return tags;
}

function scoreLinkQuality(link: DownloadLink): number {
  const lower = (link.label || '').toLowerCase();
  let score = 0;
  if (
    lower.includes('web-dl') ||
    lower.includes('webdl') ||
    lower.includes('bluray') ||
    lower.includes('hdrip')
  ) {
    score += 20;
  }
  if (lower.includes('cam') || lower.includes('hdtc')) {
    score -= 20;
  }
  if (lower.includes('hevc') || lower.includes('x265')) {
    score += 10;
  }
  if (lower.includes('dual') || lower.includes('hindi')) {
    score += 5;
  }
  if (link.size) {
    score += 2;
  }
  return score;
}

function pickBestCandidate(links: DownloadLink[]): DownloadLink {
  return [...links].sort((a, b) => {
    const scoreDiff = scoreLinkQuality(b) - scoreLinkQuality(a);
    if (scoreDiff !== 0) {
      return scoreDiff;
    }
    return parseSizeToMb(a.size) - parseSizeToMb(b.size);
  })[0];
}

/**
 * Reduces scraped movie links down to at most ONE clean option per resolution
 * (480p, 720p, 1080p, 4K) so users only see simple, familiar quality choices.
 */
export function selectPrimaryMovieOptions(
  links: DownloadLink[],
): DownloadLink[] {
  const byResolution: Record<string, DownloadLink[]> = {};

  for (const link of links) {
    if (!link.url) {
      continue;
    }
    const res = normalizeResolution(link.resolution, link.label);
    if (!byResolution[res]) {
      byResolution[res] = [];
    }
    byResolution[res].push(link);
  }

  const ordered: DownloadLink[] = [];
  for (const res of RESOLUTION_ORDER) {
    const group = byResolution[res];
    if (group && group.length > 0) {
      // Avoid showing a vague 'Other' row when standard resolutions are already present
      if (res === 'Other' && ordered.length > 0) {
        continue;
      }
      ordered.push(pickBestCandidate(group));
    }
  }

  return ordered;
}

export interface StreamQualityOption {
  id: string;
  resolution: string;
  sizeText: string;
  tags: string[];
  episodeLabel: string | null;
  isRecommended: boolean;
  link: DownloadLink;
}

/**
 * Returns true only if the scraped link can actually be streamed in-app
 * via MovieStreamModal (ExoPlayer) — excludes packs, archives, samples,
 * trailers, and non-direct external watch pages.
 */
export function isStreamableLink(link: DownloadLink): boolean {
  if (!link.url) {
    return false;
  }
  const lowerLabel = (link.label || '').toLowerCase();
  const lowerRes = (link.resolution || '').toLowerCase();
  const lowerUrl = link.url.toLowerCase();

  if (
    lowerLabel.includes('sample') ||
    lowerRes.includes('sample') ||
    lowerLabel.includes('trailer') ||
    isPackLink(link) ||
    /\.(zip|rar|7z|tar|gz|iso)(\?|#|$)/i.test(lowerUrl)
  ) {
    return false;
  }

  if (link.type === 'watch') {
    return /\.(m3u8|mp4|mkv|webm)(\?|#|$)/i.test(link.url);
  }

  return link.type === 'download';
}

/**
 * Extracts only genuinely streamable quality options from scraped links
 * for the Watch Now bar & Stream Quality dropdown.
 */
export function getStreamQualityOptions(
  links?: DownloadLink[],
): StreamQualityOption[] {
  if (!links || links.length === 0) {
    return [];
  }

  const streamable = links.filter(isStreamableLink);
  if (streamable.length === 0) {
    return [];
  }

  // For series, scope to the first available episode so Watch Now offers clean per-quality choices
  const episodeLinks = streamable.filter(
    l => extractEpisodeLabel(l.label) !== null,
  );
  let targetPool = streamable;
  if (episodeLinks.length > 0) {
    const firstEp = extractEpisodeLabel(episodeLinks[0].label);
    const firstEpLinks = episodeLinks.filter(
      l => extractEpisodeLabel(l.label) === firstEp,
    );
    if (firstEpLinks.length > 0) {
      targetPool = firstEpLinks;
    }
  }

  // Deduplicate identical URLs or identical resolution+tags+size variants
  const seenKeys = new Set<string>();
  const uniqueLinks: DownloadLink[] = [];
  for (const link of targetPool) {
    const res = normalizeResolution(link.resolution, link.label);
    const tagsKey = parseLinkLabel(link.label).join('|');
    const sizeKey = link.size ? formatDisplaySize(link.size) : '';
    const dedupeKey = `${res}::${tagsKey}::${sizeKey}`;
    if (!seenKeys.has(link.url) && !seenKeys.has(dedupeKey)) {
      seenKeys.add(link.url);
      seenKeys.add(dedupeKey);
      uniqueLinks.push(link);
    }
  }

  const hasStandardRes = uniqueLinks.some(
    l => normalizeResolution(l.resolution, l.label) !== 'Other',
  );
  const filteredLinks = hasStandardRes
    ? uniqueLinks.filter(
        l => normalizeResolution(l.resolution, l.label) !== 'Other',
      )
    : uniqueLinks;

  // Sort by resolution order (480p -> 720p -> 1080p -> 4K), then by size
  filteredLinks.sort((a, b) => {
    const resA = normalizeResolution(a.resolution, a.label);
    const resB = normalizeResolution(b.resolution, b.label);
    const orderDiff =
      RESOLUTION_ORDER.indexOf(resA) - RESOLUTION_ORDER.indexOf(resB);
    if (orderDiff !== 0) {
      return orderDiff;
    }
    return parseSizeToMb(a.size) - parseSizeToMb(b.size);
  });

  return filteredLinks.map((link, index) => {
    const res = normalizeResolution(link.resolution, link.label);
    const displayRes = res === 'Other' ? 'Auto' : res;
    const tags = parseLinkLabel(link.label);
    const isHevc = tags.includes('HEVC');
    return {
      id: `${link.url}-${index}`,
      resolution: isHevc && displayRes !== 'Auto' ? `${displayRes} HEVC` : displayRes,
      sizeText: link.size ? formatDisplaySize(link.size) : '',
      tags,
      episodeLabel: extractEpisodeLabel(link.label),
      isRecommended: res === '720p' && !isHevc,
      link,
    };
  });
}

/**
 * Keeps one clean option per episode (preferring the selected or best resolution).
 */
export function selectPrimaryEpisodeOptions(
  links: DownloadLink[],
  preferredResolution?: string,
): DownloadLink[] {
  const byEpisode: Record<string, DownloadLink[]> = {};

  for (const link of links) {
    if (!link.url) {
      continue;
    }
    const ep = extractEpisodeLabel(link.label);
    if (!ep) {
      continue;
    }
    if (!byEpisode[ep]) {
      byEpisode[ep] = [];
    }
    byEpisode[ep].push(link);
  }

  return Object.keys(byEpisode).map(ep => {
    const group = byEpisode[ep];
    if (preferredResolution) {
      const matching = group.filter(
        l => normalizeResolution(l.resolution, l.label) === preferredResolution,
      );
      if (matching.length > 0) {
        return pickBestCandidate(matching);
      }
    }
    return pickBestCandidate(group);
  });
}

export const MovieDownloads: React.FC<MovieDownloadsProps> = ({
  visible,
  onClose,
  movie,
  isAnyResolving,
  resolvingUrl: _resolvingUrl,
  resolvingMirrorUrl,
  resolvingFinalUrl,
  resolvingServerUrl,
  handleLinkPress,
  error,
  onRetry,
  onOpenBrowser,
  onCancelResolution,
  onMinimizeToBackground,
  onClearError,
  resolutionStatusText,
  countdownSeconds,
  totalCountdownSeconds,
}) => {
  const [selectedLink, setSelectedLink] = useState<DownloadLink | null>(null);
  const [seriesTab, setSeriesTab] = useState<'episodes' | 'packs'>('episodes');
  const [episodeResFilter, setEpisodeResFilter] = useState<string>('720p');
  const slideAnim = React.useRef(new Animated.Value(SCREEN_HEIGHT)).current;

  const downloadLinks = useMemo(
    () =>
      (movie.downloadLinks || []).filter(link => link.type === 'download'),
    [movie.downloadLinks],
  );

  const nonSampleLinks = useMemo(
    () =>
      downloadLinks.filter(
        link =>
          !link.label?.toLowerCase().includes('sample') &&
          !link.resolution?.toLowerCase().includes('sample'),
      ),
    [downloadLinks],
  );

  const sampleLinks = useMemo(
    () =>
      downloadLinks.filter(
        link =>
          link.label?.toLowerCase().includes('sample') ||
          link.resolution?.toLowerCase().includes('sample'),
      ),
    [downloadLinks],
  );

  const rawEpisodeLinks = useMemo(
    () =>
      nonSampleLinks.filter(
        l => extractEpisodeLabel(l.label) !== null && !isPackLink(l),
      ),
    [nonSampleLinks],
  );

  const rawPackLinks = useMemo(
    () => nonSampleLinks.filter(l => isPackLink(l)),
    [nonSampleLinks],
  );

  const isSeries = rawEpisodeLinks.length > 0;
  const hasSeriesTabs = rawEpisodeLinks.length > 0 && rawPackLinks.length > 0;

  const episodeResolutions = useMemo(() => {
    const set = new Set<string>();
    for (const l of rawEpisodeLinks) {
      const r = normalizeResolution(l.resolution, l.label);
      if (r !== 'Other') {
        set.add(r);
      }
    }
    return RESOLUTION_ORDER.filter(r => set.has(r));
  }, [rawEpisodeLinks]);

  const displayOptions = useMemo(() => {
    if (isSeries) {
      if (hasSeriesTabs && seriesTab === 'packs') {
        return selectPrimaryMovieOptions(rawPackLinks);
      }
      const activeRes = episodeResolutions.includes(episodeResFilter)
        ? episodeResFilter
        : episodeResolutions[0];
      return selectPrimaryEpisodeOptions(rawEpisodeLinks, activeRes);
    }

    const movieOptions = selectPrimaryMovieOptions(nonSampleLinks);
    if (movieOptions.length > 0) {
      return movieOptions;
    }
    return sampleLinks.slice(0, 1);
  }, [
    isSeries,
    hasSeriesTabs,
    seriesTab,
    rawPackLinks,
    rawEpisodeLinks,
    episodeResolutions,
    episodeResFilter,
    nonSampleLinks,
    sampleLinks,
  ]);

  // Default to Recommended (720p) or first option whenever sheet opens / movie changes
  useEffect(() => {
    if (!visible) {
      return;
    }

    if (episodeResolutions.length > 0) {
      setEpisodeResFilter(prev =>
        episodeResolutions.includes(prev)
          ? prev
          : episodeResolutions.includes('720p')
            ? '720p'
            : episodeResolutions[0],
      );
    }

    setSelectedLink(prev => {
      if (prev && displayOptions.some(o => o.url === prev.url)) {
        return prev;
      }
      const preferred =
        displayOptions.find(
          o => normalizeResolution(o.resolution, o.label) === '720p',
        ) || displayOptions[0];
      return preferred || null;
    });
  }, [visible, movie.url, displayOptions, episodeResolutions]);

  useEffect(() => {
    if (visible) {
      Animated.spring(slideAnim, {
        toValue: 0,
        tension: 45,
        friction: 8,
        useNativeDriver: true,
      }).start();
    } else {
      Animated.timing(slideAnim, {
        toValue: SCREEN_HEIGHT,
        duration: 250,
        useNativeDriver: true,
      }).start();
    }
  }, [visible, slideAnim]);

  if (!visible) {
    return null;
  }

  const handleConfirmDownload = () => {
    if (selectedLink) {
      handleLinkPress(selectedLink);
    }
  };

  const getProgressStep = () => {
    if (resolutionStatusText === 'Starting download…') {
      return 2;
    }
    if (resolvingMirrorUrl || resolvingFinalUrl || resolvingServerUrl) {
      return 1;
    }
    return 0;
  };

  const currentStep = getProgressStep();

  const getFallbackStatusText = (step: number) => {
    if (step === 0) {
      return 'Checking download source…';
    }
    if (resolvingServerUrl) {
      return 'Connecting to file server…';
    }
    if (resolvingFinalUrl) {
      return 'Extracting direct file link…';
    }
    return 'Resolving download mirror…';
  };

  const renderStepTimerBadge = (step: number) => {
    if (
      currentStep !== step ||
      countdownSeconds === undefined ||
      countdownSeconds === null ||
      countdownSeconds <= 0
    ) {
      return null;
    }
    return (
      <View style={styles.inlineTimerBadge}>
        <Icon name="time-outline" size={11} color={colors.accentPrimary} />
        <Text style={styles.inlineTimerText}>{countdownSeconds}s</Text>
      </View>
    );
  };

  const renderActiveStepDetails = (step: number) => {
    if (currentStep !== step) {
      return null;
    }
    const cleanStatus = resolutionStatusText
      ? resolutionStatusText.replace(/\s*•\s*\d+s$/, '')
      : getFallbackStatusText(step);
    return (
      <View style={styles.stepDetailWrap}>
        <Text style={styles.stepSubText}>{cleanStatus}</Text>
        {countdownSeconds !== undefined &&
          countdownSeconds !== null &&
          countdownSeconds > 0 && (
            <View style={styles.microProgressTrack}>
              <View
                style={[
                  styles.microProgressFill,
                  {
                    width: `${Math.min(
                      100,
                      Math.max(
                        10,
                        (((totalCountdownSeconds || 10) - countdownSeconds) /
                          (totalCountdownSeconds || 10)) *
                          100,
                      ),
                    )}%`,
                  },
                ]}
              />
            </View>
          )}
      </View>
    );
  };

  const getOptionPresentation = (link: DownloadLink) => {
    const res = normalizeResolution(link.resolution, link.label);
    const ep = extractEpisodeLabel(link.label);

    if (isSeries && ep && !(hasSeriesTabs && seriesTab === 'packs')) {
      return {
        title: ep,
        subtitle: res !== 'Other' ? `${res} Video Quality` : 'Standard Quality',
        isRecommended: false,
      };
    }

    const copy = QUALITY_COPY[res] || QUALITY_COPY.Other;
    return {
      title:
        isSeries && isPackLink(link)
          ? `Full Season (${res === 'Other' ? 'HD' : res})`
          : copy.title,
      subtitle: copy.subtitle,
      isRecommended: Boolean(copy.recommended),
    };
  };

  return (
    <Modal
      transparent
      visible={visible}
      animationType="fade"
      statusBarTranslucent={true}
      onRequestClose={() => {
        if (isAnyResolving) {
          if (onMinimizeToBackground) {
            onMinimizeToBackground();
          } else {
            onCancelResolution?.();
          }
        } else {
          onClose();
        }
      }}>
      <StatusBar
        barStyle="light-content"
        backgroundColor={colors.scrimDark}
        translucent={true}
        animated={true}
      />
      <View style={styles.overlay}>
        <TouchableWithoutFeedback
          onPress={
            isAnyResolving
              ? onMinimizeToBackground || undefined
              : onClose
          }>
          <View style={styles.backdrop} />
        </TouchableWithoutFeedback>

        <Animated.View
          style={[
            styles.sheetContainer,
            {transform: [{translateY: slideAnim}]},
          ]}>
          <View style={styles.dragIndicator} />

          {isAnyResolving ? (
            /* PREPARING DOWNLOAD VIEW */
            <View style={styles.preparingContainer}>
              <View style={styles.preparingHeaderRow}>
                <View style={styles.headerTitleBlock}>
                  <Text style={styles.preparingTitle}>
                    Preparing download...
                  </Text>
                  <Text style={styles.movieTitleText} numberOfLines={1}>
                    {formatDisplayTitle(movie.title)}
                    {selectedLink
                      ? ` · ${selectedLink.resolution || 'HD'} · ${
                          selectedLink.size
                            ? formatDisplaySize(selectedLink.size)
                            : 'Unknown size'
                        }`
                      : ''}
                  </Text>
                </View>

                <View style={styles.preparingHeaderActions}>
                  {onMinimizeToBackground && (
                    <TouchableOpacity
                      onPress={onMinimizeToBackground}
                      style={styles.closeBtn}
                      hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}
                      activeOpacity={0.75}
                      accessibilityRole="button"
                      accessibilityLabel="Run in background">
                      <Icon
                        name="chevron-down"
                        size={20}
                        color={colors.textPrimary}
                      />
                    </TouchableOpacity>
                  )}
                  {onCancelResolution && (
                    <TouchableOpacity
                      onPress={onCancelResolution}
                      style={styles.cancelCrossBtn}
                      hitSlop={{top: 6, bottom: 6, left: 6, right: 6}}
                      activeOpacity={0.75}
                      accessibilityRole="button"
                      accessibilityLabel="Cancel download preparation">
                      <Icon name="close" size={20} color={colors.statusErrorText} />
                    </TouchableOpacity>
                  )}
                </View>
              </View>

              <View style={styles.stepperContainer}>
                <View style={styles.stepRow}>
                  <View style={styles.iconCircle}>
                    {currentStep > 0 ? (
                      <Icon
                        name="checkmark-circle"
                        size={22}
                        color={colors.statusSuccess}
                      />
                    ) : (
                      <ActivityIndicator
                        size="small"
                        color={colors.accentPrimary}
                      />
                    )}
                  </View>
                  <View style={styles.stepTextContainer}>
                    <View style={styles.stepHeaderRow}>
                      <Text
                        style={[
                          styles.stepText,
                          currentStep === 0 && styles.activeStepText,
                          currentStep > 0 && styles.completedStepText,
                        ]}>
                        Preparing source
                      </Text>
                      {renderStepTimerBadge(0)}
                    </View>
                    {renderActiveStepDetails(0)}
                  </View>
                </View>

                <View
                  style={[
                    styles.stepLine,
                    currentStep > 0 && styles.stepLineActive,
                  ]}
                />

                <View style={styles.stepRow}>
                  <View style={styles.iconCircle}>
                    {currentStep > 1 ? (
                      <Icon
                        name="checkmark-circle"
                        size={22}
                        color={colors.statusSuccess}
                      />
                    ) : currentStep === 1 ? (
                      <ActivityIndicator
                        size="small"
                        color={colors.accentPrimary}
                      />
                    ) : (
                      <Icon
                        name="ellipse-outline"
                        size={20}
                        color={colors.textMeta}
                      />
                    )}
                  </View>
                  <View style={styles.stepTextContainer}>
                    <View style={styles.stepHeaderRow}>
                      <Text
                        style={[
                          styles.stepText,
                          currentStep === 1 && styles.activeStepText,
                          currentStep > 1 && styles.completedStepText,
                        ]}>
                        Resolving source
                      </Text>
                      {renderStepTimerBadge(1)}
                    </View>
                    {renderActiveStepDetails(1)}
                  </View>
                </View>

                <View
                  style={[
                    styles.stepLine,
                    currentStep > 1 && styles.stepLineActive,
                  ]}
                />

                <View style={styles.stepRow}>
                  <View style={styles.iconCircle}>
                    {currentStep === 2 ? (
                      <ActivityIndicator
                        size="small"
                        color={colors.accentPrimary}
                      />
                    ) : (
                      <Icon
                        name="ellipse-outline"
                        size={20}
                        color={colors.textMeta}
                      />
                    )}
                  </View>
                  <View style={styles.stepTextContainer}>
                    <Text
                      style={[
                        styles.stepText,
                        currentStep === 2 && styles.activeStepText,
                      ]}>
                      Downloading
                    </Text>
                    {currentStep === 2 && (
                      <Text style={styles.stepSubText}>
                        Starting download…
                      </Text>
                    )}
                  </View>
                </View>
              </View>

              {onMinimizeToBackground ? (
                <View style={styles.preparingFooterRow}>
                  <TouchableOpacity
                    style={styles.runBackgroundBtn}
                    onPress={onMinimizeToBackground}
                    activeOpacity={0.8}>
                    <Icon
                      name="arrow-down-circle-outline"
                      size={17}
                      color={colors.accentPrimary}
                    />
                    <Text style={styles.runBackgroundText}>
                      Run in background
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : (
                onCancelResolution && (
                  <AppButton
                    title="Cancel"
                    onPress={onCancelResolution}
                    variant="secondary"
                    size="md"
                    style={styles.cancelPreparingBtn}
                  />
                )
              )}
            </View>
          ) : (
            /* CLEAN SINGLE-STEP QUALITY SELECTION */
            <View style={[styles.contentContainer, styles.flexShrinkOne]}>
              <View style={styles.header}>
                <View style={styles.headerTitleBlock}>
                  <Text style={styles.title}>Download</Text>
                  <Text style={styles.movieMeta} numberOfLines={1}>
                    {formatDisplayTitle(movie.title)}
                    {movie.date ? ` · ${formatDisplayDate(movie.date)}` : ''}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={onClose}
                  style={styles.closeBtn}
                  hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}
                  accessibilityRole="button"
                  accessibilityLabel="Close download sheet">
                  <Icon name="close" size={22} color={colors.textPrimary} />
                </TouchableOpacity>
              </View>

              <ScrollView
                style={styles.scrollBody}
                showsVerticalScrollIndicator={false}>
                {Boolean(error) && (
                  <View style={styles.errorContainer}>
                    <View style={styles.errorHeader}>
                      <View style={styles.errorTitleRow}>
                        <Icon
                          name="alert-circle"
                          size={16}
                          color={colors.statusErrorText}
                        />
                        <Text style={styles.errorTitle}>
                          Unable to prepare download
                        </Text>
                      </View>
                      {onClearError && (
                        <TouchableOpacity
                          onPress={onClearError}
                          style={styles.errorCloseBtn}
                          hitSlop={{top: 10, bottom: 10, left: 10, right: 10}}
                          accessibilityRole="button"
                          accessibilityLabel="Dismiss error">
                          <Icon name="close" size={16} color={colors.textMeta} />
                        </TouchableOpacity>
                      )}
                    </View>
                    <Text style={styles.errorMessage}>{error}</Text>
                    {(onRetry || onOpenBrowser) && (
                      <View style={styles.errorActionsRow}>
                        {onRetry && (
                          <AppButton
                            title="Retry"
                            onPress={onRetry}
                            variant="danger"
                            size="sm"
                            accessibilityLabel="Retry download preparation"
                            style={styles.errorActionFlex}
                          />
                        )}
                        {onOpenBrowser && (
                          <AppButton
                            title="Open in browser"
                            onPress={onOpenBrowser}
                            variant="secondary"
                            size="sm"
                            accessibilityLabel="Open link in browser"
                            style={styles.errorActionFlex}
                          />
                        )}
                      </View>
                    )}
                  </View>
                )}

                {/* Series Switcher only if both episodes and season packs exist */}
                {hasSeriesTabs && (
                  <View style={styles.seriesTabs}>
                    <TouchableOpacity
                      style={[
                        styles.seriesTabBtn,
                        seriesTab === 'episodes' && styles.seriesTabBtnActive,
                      ]}
                      onPress={() => setSeriesTab('episodes')}
                      activeOpacity={0.8}>
                      <Text
                        style={[
                          styles.seriesTabText,
                          seriesTab === 'episodes' &&
                            styles.seriesTabTextActive,
                        ]}>
                        Episodes
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.seriesTabBtn,
                        seriesTab === 'packs' && styles.seriesTabBtnActive,
                      ]}
                      onPress={() => setSeriesTab('packs')}
                      activeOpacity={0.8}>
                      <Text
                        style={[
                          styles.seriesTabText,
                          seriesTab === 'packs' && styles.seriesTabTextActive,
                        ]}>
                        Full Season
                      </Text>
                    </TouchableOpacity>
                  </View>
                )}

                {/* Compact resolution selector only for series episodes */}
                {isSeries &&
                  seriesTab === 'episodes' &&
                  episodeResolutions.length > 1 && (
                    <View style={styles.seriesResRow}>
                      {episodeResolutions.map(res => {
                        const active = res === episodeResFilter;
                        return (
                          <TouchableOpacity
                            key={res}
                            style={[
                              styles.seriesResChip,
                              active && styles.seriesResChipActive,
                            ]}
                            onPress={() => setEpisodeResFilter(res)}
                            activeOpacity={0.8}>
                            <Text
                              style={[
                                styles.seriesResText,
                                active && styles.seriesResTextActive,
                              ]}>
                              {res}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  )}

                <Text style={styles.labelTitle}>
                  {isSeries && seriesTab === 'episodes'
                    ? 'CHOOSE EPISODE'
                    : 'CHOOSE QUALITY'}
                </Text>

                {displayOptions.length === 0 ? (
                  <Text style={styles.noLinksText}>
                    No download options available for this title.
                  </Text>
                ) : (
                  <View style={styles.optionsList}>
                    {displayOptions.map((link, idx) => {
                      const isSelected = selectedLink?.url === link.url;
                      const info = getOptionPresentation(link);

                      return (
                        <TouchableOpacity
                          key={`${link.url}-${idx}`}
                          style={[
                            styles.optionCard,
                            isSelected && styles.optionCardSelected,
                          ]}
                          onPress={() => setSelectedLink(link)}
                          activeOpacity={0.8}>
                          <View style={styles.radioWrapper}>
                            <Icon
                              name={
                                isSelected
                                  ? 'radio-button-on'
                                  : 'radio-button-off'
                              }
                              size={20}
                              color={
                                isSelected
                                  ? colors.accentPrimary
                                  : colors.textMutedAccessible
                              }
                            />
                          </View>

                          <View style={styles.optionDetails}>
                            <View style={styles.optionTitleRow}>
                              <Text
                                style={styles.optionResolution}
                                numberOfLines={1}>
                                {info.title}
                              </Text>
                              {info.isRecommended &&
                                displayOptions.length > 1 && (
                                  <View style={styles.recBadge}>
                                    <Text style={styles.recBadgeText}>
                                      Recommended
                                    </Text>
                                  </View>
                                )}
                            </View>
                            <Text style={styles.optionSubText} numberOfLines={1}>
                              {info.subtitle}
                            </Text>
                          </View>

                          {link.size && (
                            <Text
                              style={[
                                styles.sizeText,
                                isSelected && styles.sizeTextSelected,
                              ]}>
                              {formatDisplaySize(link.size)}
                            </Text>
                          )}
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}
              </ScrollView>

              <View style={styles.footerBlock}>
                <TouchableOpacity
                  style={[
                    styles.downloadBtn,
                    !selectedLink && styles.downloadBtnDisabled,
                  ]}
                  disabled={!selectedLink}
                  onPress={handleConfirmDownload}
                  activeOpacity={0.8}>
                  <Icon
                    name="arrow-down-outline"
                    size={20}
                    color={colors.textPrimary}
                    style={styles.downloadIcon}
                  />
                  <Text style={styles.downloadBtnText}>
                    {selectedLink?.size
                      ? `Download · ${formatDisplaySize(selectedLink.size)}`
                      : 'Download'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </Animated.View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: colors.scrimDark,
  },
  sheetContainer: {
    backgroundColor: colors.bgSurface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    paddingBottom: Platform.OS === 'ios' ? 34 : 20,
    paddingHorizontal: 20,
    maxHeight:
      SCREEN_HEIGHT -
      (Platform.OS === 'android' ? StatusBar.currentHeight || 24 : 44) -
      20,
  },
  dragIndicator: {
    width: 36,
    height: 4,
    backgroundColor: colors.borderSubtle,
    borderRadius: 2,
    alignSelf: 'center',
    marginTop: 10,
    marginBottom: 8,
  },
  contentContainer: {
    paddingTop: 6,
  },
  flexShrinkOne: {
    flexShrink: 1,
  },
  scrollBody: {
    flexGrow: 0,
    flexShrink: 1,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 14,
  },
  headerTitleBlock: {
    flex: 1,
    paddingRight: 12,
  },
  title: {
    ...typography.tokens.pageTitle,
    color: colors.textPrimary,
  },
  closeBtn: {
    minWidth: MIN_TOUCH_SIZE,
    minHeight: MIN_TOUCH_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  movieMeta: {
    ...typography.tokens.meta,
    color: colors.textMeta,
    marginTop: 2,
  },
  seriesTabs: {
    flexDirection: 'row',
    backgroundColor: colors.bgSurfaceHover,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 12,
    padding: 4,
    marginBottom: 12,
    gap: 6,
  },
  seriesTabBtn: {
    flex: 1,
    minHeight: MIN_TOUCH_SIZE,
    justifyContent: 'center',
    paddingVertical: 7,
    borderRadius: 9,
    alignItems: 'center',
  },
  seriesTabBtnActive: {
    backgroundColor: colors.accentPrimary,
  },
  seriesTabText: {
    ...typography.tokens.button,
    color: colors.textMeta,
  },
  seriesTabTextActive: {
    color: colors.textPrimary,
  },
  seriesResRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  seriesResChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: colors.bgSurfaceHover,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  seriesResChipActive: {
    borderColor: colors.accentPrimary,
    backgroundColor: colors.accentPrimaryBg,
  },
  seriesResText: {
    ...typography.tokens.button,
    color: colors.textMeta,
  },
  seriesResTextActive: {
    color: colors.textPrimary,
  },
  labelTitle: {
    ...typography.tokens.sectionLabel,
    color: colors.textMutedAccessible,
    marginBottom: 10,
  },
  optionsList: {
    gap: 10,
    marginBottom: 16,
  },
  optionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bgSurfaceHover,
    borderWidth: 1.5,
    borderColor: colors.borderSubtle,
    borderRadius: radius.card,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  optionCardSelected: {
    borderColor: colors.accentPrimary,
    backgroundColor: colors.accentPrimaryBg,
  },
  radioWrapper: {
    marginRight: 12,
  },
  optionDetails: {
    flex: 1,
    gap: 3,
    paddingRight: 10,
  },
  optionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  optionResolution: {
    ...typography.tokens.cardTitle,
    color: colors.textPrimary,
  },
  recBadge: {
    backgroundColor: colors.accentPrimaryBg,
    borderWidth: 1,
    borderColor: colors.accentPrimaryBorder,
    borderRadius: 6,
    paddingVertical: 2,
    paddingHorizontal: 6,
  },
  recBadgeText: {
    ...typography.tokens.microBadge,
    color: colors.accentPrimary,
  },
  optionSubText: {
    ...typography.tokens.meta,
    color: colors.textMeta,
  },
  sizeText: {
    ...typography.tokens.button,
    ...typography.tabularNums,
    color: colors.textMeta,
  },
  sizeTextSelected: {
    color: colors.accentPrimary,
  },
  noLinksText: {
    ...typography.tokens.meta,
    color: colors.textMeta,
    textAlign: 'center',
    marginVertical: 24,
  },
  footerBlock: {
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  downloadBtn: {
    height: 48,
    backgroundColor: colors.accentPrimarySolid,
    borderRadius: radius.cardControl,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  downloadBtnDisabled: {
    opacity: 0.5,
  },
  downloadIcon: {
    marginRight: 6,
  },
  downloadBtnText: {
    ...typography.tokens.button,
    ...typography.tabularNums,
    color: colors.textPrimary,
  },
  /* PREPARING STATE STYLES */
  preparingContainer: {
    paddingTop: 6,
    paddingBottom: 16,
  },
  preparingHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
    gap: 12,
  },
  preparingHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cancelCrossBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.statusErrorBg,
    borderWidth: 1,
    borderColor: colors.statusErrorBorder,
    justifyContent: 'center',
    alignItems: 'center',
  },
  preparingTitle: {
    ...typography.tokens.pageTitle,
    color: colors.textPrimary,
  },
  movieTitleText: {
    ...typography.tokens.metaMedium,
    color: colors.accentPrimary,
    marginTop: 3,
  },
  stepperContainer: {
    width: '100%',
    paddingHorizontal: 8,
    gap: 4,
    marginBottom: 22,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconCircle: {
    width: 24,
    height: 24,
    justifyContent: 'center',
    alignItems: 'center',
  },
  stepText: {
    ...typography.tokens.meta,
    color: colors.textMeta,
  },
  activeStepText: {
    ...typography.getInterFontStyle('700'),
    color: colors.textPrimary,
  },
  completedStepText: {
    color: colors.statusSuccess,
  },
  stepTextContainer: {
    flex: 1,
  },
  stepHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepDetailWrap: {
    marginTop: 2,
  },
  inlineTimerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    backgroundColor: colors.accentPrimaryBg,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.accentPrimaryBorder,
  },
  inlineTimerText: {
    ...typography.tokens.microBadge,
    color: colors.accentPrimary,
  },
  microProgressTrack: {
    height: 3,
    backgroundColor: colors.bgSurfaceHover,
    borderRadius: 2,
    overflow: 'hidden',
    marginTop: 6,
    maxWidth: 160,
  },
  microProgressFill: {
    height: '100%',
    backgroundColor: colors.accentPrimary,
    borderRadius: 2,
  },
  stepSubText: {
    ...typography.tokens.storageStrip,
    color: colors.textMutedAccessible,
    marginTop: 2,
  },
  stepLine: {
    width: 2,
    height: 18,
    backgroundColor: colors.borderSubtle,
    marginLeft: 11,
  },
  stepLineActive: {
    backgroundColor: colors.statusSuccess,
  },
  /* ERROR STYLES */
  errorContainer: {
    backgroundColor: colors.statusErrorBg,
    borderWidth: 1,
    borderColor: colors.statusErrorBorder,
    borderRadius: radius.card,
    padding: 12,
    marginBottom: 14,
    gap: 8,
  },
  errorHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  errorTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  errorTitle: {
    ...typography.tokens.button,
    color: colors.statusErrorText,
  },
  errorCloseBtn: {
    minWidth: MIN_TOUCH_SIZE,
    minHeight: MIN_TOUCH_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorMessage: {
    ...typography.tokens.meta,
    color: colors.statusErrorText,
  },
  errorActionsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 2,
  },
  errorActionFlex: {
    flex: 1,
    minWidth: 0,
  },
  preparingFooterRow: {
    alignItems: 'center',
  },
  runBackgroundBtn: {
    minHeight: MIN_TOUCH_SIZE,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    width: '100%',
    height: 48,
    borderRadius: radius.cardControl,
    borderWidth: 1,
    borderColor: colors.accentPrimaryBorder,
    backgroundColor: colors.accentPrimaryBg,
  },
  runBackgroundText: {
    ...typography.tokens.button,
    color: colors.accentPrimary,
  },
  cancelPreparingBtn: {
    alignSelf: 'center',
    minWidth: 140,
  },
});
