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
import {movieTheme} from './theme';
import {typography} from '../../theme';
import {DownloadLink, MovieDetail} from '../../data/models';
import {formatDisplayTitle} from '../../utils/formatDisplayTitle';

const {height: SCREEN_HEIGHT} = Dimensions.get('window');

const RESOLUTION_ORDER: string[] = ['480p', '720p', '1080p', '4K', 'Other'];

const QUALITY_COPY: Record<
  string,
  {title: string; subtitle: string; recommended?: boolean}
> = {
  '480p': {
    title: 'Data Saver (480p)',
    subtitle: 'Good quality • Saves mobile data',
  },
  '720p': {
    title: 'HD (720p)',
    subtitle: 'Clear quality • Best balance & size',
    recommended: true,
  },
  '1080p': {
    title: 'Full HD (1080p)',
    subtitle: 'Sharp picture • Larger file size',
  },
  '4K': {
    title: 'Ultra HD (4K)',
    subtitle: 'Maximum detail • Best for large screens',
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
    if (resolvingServerUrl) {
      return 2;
    }
    if (resolvingFinalUrl || resolvingMirrorUrl) {
      return 1;
    }
    return 0;
  };

  const currentStep = getProgressStep();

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
      onRequestClose={onClose}>
      <StatusBar
        barStyle="light-content"
        backgroundColor="rgba(0, 0, 0, 0.8)"
        translucent={true}
        animated={true}
      />
      <View style={styles.overlay}>
        <TouchableWithoutFeedback
          onPress={isAnyResolving ? undefined : onClose}>
          <View style={styles.backdrop} />
        </TouchableWithoutFeedback>

        <Animated.View
          style={[
            styles.sheetContainer,
            {transform: [{translateY: slideAnim}]},
          ]}>
          {!isAnyResolving && <View style={styles.dragIndicator} />}

          {isAnyResolving ? (
            /* PREPARING DOWNLOAD VIEW */
            <View style={styles.preparingContainer}>
              <Text style={styles.preparingTitle}>Preparing download...</Text>
              <Text style={styles.movieTitleText}>
                {formatDisplayTitle(movie.title)}
              </Text>
              {selectedLink && (
                <Text style={styles.movieSubText}>
                  {selectedLink.resolution || 'HD'} •{' '}
                  {selectedLink.size || 'Unknown Size'}
                </Text>
              )}

              <View style={styles.stepperContainer}>
                <View style={styles.stepRow}>
                  <View style={styles.iconCircle}>
                    {currentStep > 0 ? (
                      <Icon
                        name="checkmark-circle"
                        size={22}
                        color={movieTheme.colors.success}
                      />
                    ) : (
                      <ActivityIndicator
                        size="small"
                        color={movieTheme.colors.primary}
                      />
                    )}
                  </View>
                  <View style={styles.stepTextContainer}>
                    <Text
                      style={[
                        styles.stepText,
                        currentStep === 0 && styles.activeStepText,
                        currentStep > 0 && styles.completedStepText,
                      ]}>
                      Preparing source
                    </Text>
                    {currentStep === 0 && (
                      <Text style={styles.stepSubText}>
                        {resolutionStatusText || 'Checking download source...'}
                      </Text>
                    )}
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
                        color={movieTheme.colors.success}
                      />
                    ) : currentStep === 1 ? (
                      <ActivityIndicator
                        size="small"
                        color={movieTheme.colors.primary}
                      />
                    ) : (
                      <Icon
                        name="ellipse-outline"
                        size={20}
                        color={movieTheme.colors.secondary}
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
                      {currentStep === 1 &&
                        countdownSeconds !== undefined &&
                        countdownSeconds !== null &&
                        countdownSeconds > 0 && (
                          <View style={styles.inlineTimerBadge}>
                            <Icon
                              name="time-outline"
                              size={11}
                              color="#A78BFA"
                            />
                            <Text style={styles.inlineTimerText}>
                              {countdownSeconds}s
                            </Text>
                          </View>
                        )}
                    </View>

                    {currentStep === 1 && (
                      <View style={styles.stepDetailWrap}>
                        <Text style={styles.stepSubText}>
                          {resolutionStatusText
                            ? resolutionStatusText.replace(/\s*•\s*\d+s$/, '')
                            : 'Preparing your download link...'}
                        </Text>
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
                                        (((totalCountdownSeconds || 10) -
                                          countdownSeconds) /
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
                    )}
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
                        color={movieTheme.colors.primary}
                      />
                    ) : (
                      <Icon
                        name="ellipse-outline"
                        size={20}
                        color={movieTheme.colors.secondary}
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
                        Download started successfully
                      </Text>
                    )}
                  </View>
                </View>
              </View>
            </View>
          ) : (
            /* CLEAN SINGLE-STEP QUALITY SELECTION */
            <View style={[styles.contentContainer, styles.flexShrinkOne]}>
              <View style={styles.header}>
                <View style={styles.headerTitleBlock}>
                  <Text style={styles.title}>Download</Text>
                  <Text style={styles.movieMeta} numberOfLines={1}>
                    {formatDisplayTitle(movie.title)}
                    {movie.date ? ` • ${movie.date}` : ''}
                  </Text>
                </View>
                <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
                  <Icon name="close" size={22} color={movieTheme.colors.text} />
                </TouchableOpacity>
              </View>

              <ScrollView
                style={styles.scrollBody}
                showsVerticalScrollIndicator={false}>
                {Boolean(error) && (
                  <View style={styles.errorContainer}>
                    <View style={styles.errorHeader}>
                      <View style={styles.errorTitleRow}>
                        <Icon name="alert-circle" size={16} color="#FC8181" />
                        <Text style={styles.errorTitle}>
                          Unable to prepare download
                        </Text>
                      </View>
                      {onClearError && (
                        <TouchableOpacity
                          onPress={onClearError}
                          style={styles.errorCloseBtn}>
                          <Icon name="close" size={16} color="#B4B4B8" />
                        </TouchableOpacity>
                      )}
                    </View>
                    <Text style={styles.errorMessage}>{error}</Text>
                    {onRetry && (
                      <TouchableOpacity
                        style={styles.retryBtn}
                        onPress={onRetry}
                        activeOpacity={0.8}>
                        <Text style={styles.retryText}>Retry</Text>
                      </TouchableOpacity>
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
                                  ? movieTheme.colors.primary
                                  : 'rgba(255, 255, 255, 0.25)'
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
                              {link.size}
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
                    color="#FFFFFF"
                    style={styles.downloadIcon}
                  />
                  <Text style={styles.downloadBtnText}>
                    {selectedLink?.size
                      ? `Download • ${selectedLink.size}`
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
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
  },
  sheetContainer: {
    backgroundColor: '#101217',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: 1,
    borderColor: '#272C38',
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
    backgroundColor: 'rgba(255,255,255,0.15)',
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
    ...typography.tokens.h3,
    fontWeight: movieTheme.typography.weights.bold,
    color: movieTheme.colors.text,
  },
  closeBtn: {
    padding: 4,
  },
  movieMeta: {
    ...typography.tokens.caption,
    color: movieTheme.colors.secondary,
    marginTop: 2,
  },
  seriesTabs: {
    flexDirection: 'row',
    backgroundColor: '#161922',
    borderWidth: 1,
    borderColor: '#272C38',
    borderRadius: 12,
    padding: 4,
    marginBottom: 12,
    gap: 6,
  },
  seriesTabBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 9,
    alignItems: 'center',
  },
  seriesTabBtnActive: {
    backgroundColor: movieTheme.colors.primary,
  },
  seriesTabText: {
    ...typography.tokens.caption,
    fontWeight: '700',
    color: movieTheme.colors.secondary,
  },
  seriesTabTextActive: {
    color: '#FFFFFF',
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
    backgroundColor: '#161922',
    borderWidth: 1,
    borderColor: '#272C38',
  },
  seriesResChipActive: {
    borderColor: movieTheme.colors.primary,
    backgroundColor: 'rgba(139, 92, 246, 0.14)',
  },
  seriesResText: {
    ...typography.tokens.caption,
    fontWeight: '700',
    color: movieTheme.colors.secondary,
  },
  seriesResTextActive: {
    color: '#FFFFFF',
  },
  labelTitle: {
    ...typography.tokens.caption,
    fontSize: 11,
    fontWeight: movieTheme.typography.weights.bold,
    color: '#70798A',
    letterSpacing: 0.6,
    marginBottom: 10,
  },
  optionsList: {
    gap: 10,
    marginBottom: 16,
  },
  optionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#161922',
    borderWidth: 1.5,
    borderColor: '#272C38',
    borderRadius: movieTheme.radius.card,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  optionCardSelected: {
    borderColor: movieTheme.colors.primary,
    backgroundColor: 'rgba(139, 92, 246, 0.08)',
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
    ...typography.tokens.button,
    fontWeight: movieTheme.typography.weights.bold,
    color: movieTheme.colors.text,
  },
  recBadge: {
    backgroundColor: 'rgba(139, 92, 246, 0.18)',
    borderRadius: 6,
    paddingVertical: 2,
    paddingHorizontal: 6,
  },
  recBadgeText: {
    color: '#C4B5FD',
    fontSize: 10,
    fontWeight: '700',
  },
  optionSubText: {
    ...typography.tokens.caption,
    fontSize: 12,
    color: movieTheme.colors.secondary,
  },
  sizeText: {
    ...typography.tokens.button,
    fontWeight: '700',
    color: movieTheme.colors.secondary,
  },
  sizeTextSelected: {
    color: '#C4B5FD',
  },
  noLinksText: {
    color: movieTheme.colors.secondary,
    textAlign: 'center',
    marginVertical: 24,
  },
  footerBlock: {
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.06)',
  },
  downloadBtn: {
    height: 48,
    backgroundColor: movieTheme.colors.primary,
    borderRadius: movieTheme.radius.cardControl,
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
    color: '#FFFFFF',
    fontWeight: movieTheme.typography.weights.bold,
  },
  /* PREPARING STATE STYLES */
  preparingContainer: {
    alignItems: 'center',
    paddingVertical: 30,
  },
  preparingTitle: {
    ...typography.tokens.h3,
    fontWeight: movieTheme.typography.weights.bold,
    color: movieTheme.colors.text,
    marginBottom: 8,
  },
  movieTitleText: {
    ...typography.tokens.body,
    fontWeight: movieTheme.typography.weights.medium,
    color: movieTheme.colors.primary,
    textAlign: 'center',
    marginBottom: 4,
  },
  movieSubText: {
    ...typography.tokens.caption,
    color: movieTheme.colors.secondary,
    marginBottom: 26,
  },
  stepperContainer: {
    width: '100%',
    paddingHorizontal: 20,
    gap: 4,
    marginBottom: 26,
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
    ...typography.tokens.secondary,
    color: movieTheme.colors.secondary,
  },
  activeStepText: {
    color: movieTheme.colors.text,
    fontWeight: movieTheme.typography.weights.bold,
  },
  completedStepText: {
    color: movieTheme.colors.success,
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
    backgroundColor: 'rgba(139, 92, 246, 0.15)',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(139, 92, 246, 0.3)',
  },
  inlineTimerText: {
    ...typography.tokens.caption,
    fontSize: 10,
    fontWeight: '700',
    color: '#A78BFA',
  },
  microProgressTrack: {
    height: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderRadius: 2,
    overflow: 'hidden',
    marginTop: 6,
    maxWidth: 160,
  },
  microProgressFill: {
    height: '100%',
    backgroundColor: '#8A5CF5',
    borderRadius: 2,
  },
  stepSubText: {
    ...typography.tokens.caption,
    fontSize: 11,
    color: '#8A94A6',
    marginTop: 2,
  },
  stepLine: {
    width: 2,
    height: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    marginLeft: 11,
  },
  stepLineActive: {
    backgroundColor: movieTheme.colors.success,
  },
  /* ERROR STYLES */
  errorContainer: {
    backgroundColor: '#1A0E10',
    borderWidth: 1.5,
    borderColor: '#4A1D24',
    borderRadius: movieTheme.radius.card,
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
    color: '#FC8181',
    fontWeight: '700',
  },
  errorCloseBtn: {
    padding: 2,
  },
  errorMessage: {
    ...typography.tokens.caption,
    color: '#E5E7EB',
    lineHeight: 16,
  },
  retryBtn: {
    backgroundColor: '#E53E3E',
    borderRadius: movieTheme.radius.compactControl,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  retryText: {
    ...typography.tokens.caption,
    color: '#FFFFFF',
    fontWeight: '700',
  },
});
