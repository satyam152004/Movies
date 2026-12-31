import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useState,
} from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import {TrailerVideo} from '../../data/models';
import {colors, MIN_TOUCH_SIZE, radius, typography} from '../../theme';

export interface SheetHandle {
  goBack: () => boolean;
}

export interface TrailerSettingsSheetProps {
  visible: boolean;
  onClose: () => void;
  videos: TrailerVideo[];
  activeKey?: string;
  onSelectVideo: (key: string) => void;
  onOpenOnYouTube: () => void;
  playbackRate?: number;
  onSelectRate?: (rate: number) => void;
  showSpeed?: boolean;
  isLandscape?: boolean;
}

type SubPage = 'root' | 'language' | 'trailer' | 'speed';

const ISO_TO_LANGUAGE: Record<string, string> = {
  en: 'English',
  hi: 'Hindi',
  te: 'Telugu',
  ta: 'Tamil',
  ml: 'Malayalam',
  kn: 'Kannada',
  ko: 'Korean',
  ja: 'Japanese',
  es: 'Spanish',
  fr: 'French',
  bn: 'Bengali',
  mr: 'Marathi',
  pa: 'Punjabi',
  gu: 'Gujarati',
};

const PLAYBACK_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

const getLangCode = (v?: TrailerVideo): string =>
  (v?.language || 'other').toLowerCase();

const getLangLabel = (code: string): string => {
  if (code === 'other') {
    return 'Original';
  }
  return ISO_TO_LANGUAGE[code] || code.toUpperCase();
};

const formatShortDate = (isoDate?: string): string => {
  if (!isoDate) {
    return '';
  }
  const timestamp = Date.parse(isoDate);
  if (Number.isNaN(timestamp)) {
    return '';
  }
  const d = new Date(timestamp);
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  return `${months[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
};

export const TrailerSettingsSheet = forwardRef<
  SheetHandle,
  TrailerSettingsSheetProps
>(
  (
    {
      visible,
      onClose,
      videos,
      activeKey,
      onSelectVideo,
      onOpenOnYouTube,
      playbackRate = 1,
      onSelectRate,
      showSpeed = false,
      isLandscape: isLandscapeProp,
    },
    ref,
  ) => {
    const [subPage, setSubPage] = useState<SubPage>('root');
    const {width, height} = useWindowDimensions();
    const isLandscape = isLandscapeProp ?? width > height;

    useEffect(() => {
      if (visible) {
        setSubPage('root');
      }
    }, [visible]);

    useImperativeHandle(
      ref,
      () => ({
        goBack: () => {
          if (subPage !== 'root') {
            setSubPage('root');
            return true;
          }
          return false;
        },
      }),
      [subPage],
    );

    const activeVideo = useMemo(
      () => videos.find(v => v.key === activeKey) || videos[0],
      [videos, activeKey],
    );

    const activeLangCode = getLangCode(activeVideo);

    const languages = useMemo(() => {
      const seen = new Set<string>();
      const list: {code: string; label: string; firstVideoKey: string}[] = [];
      for (const v of videos) {
        const code = getLangCode(v);
        if (!seen.has(code)) {
          seen.add(code);
          list.push({
            code,
            label: getLangLabel(code),
            firstVideoKey: v.key,
          });
        }
      }
      return list;
    }, [videos]);

    const clipsForActiveLanguage = useMemo(
      () => videos.filter(v => getLangCode(v) === activeLangCode),
      [videos, activeLangCode],
    );

    if (!visible) {
      return null;
    }

    const headerTitle =
      subPage === 'language'
        ? 'Language'
        : subPage === 'trailer'
          ? 'Trailer'
          : subPage === 'speed'
            ? 'Playback speed'
            : 'Trailer options';

    const showLanguageRow = languages.length > 1;
    const showTrailerRow = clipsForActiveLanguage.length > 1;

    return (
      <Pressable
        style={[styles.backdrop, isLandscape && styles.backdropLandscape]}
        onPress={onClose}
        accessibilityLabel="Close trailer options">
        <Pressable
          style={[
            styles.sheet,
            isLandscape ? styles.sheetLandscape : styles.sheetPortrait,
          ]}
          onPress={e => e.stopPropagation()}>
          {/* Header */}
          <View style={styles.header}>
            {subPage !== 'root' ? (
              <TouchableOpacity
                style={styles.headerIconBtn}
                onPress={() => setSubPage('root')}
                accessibilityRole="button"
                accessibilityLabel="Back to trailer options">
                <Icon
                  name="chevron-back"
                  size={20}
                  color={colors.textPrimary}
                />
              </TouchableOpacity>
            ) : (
              <View style={styles.headerSpacer} />
            )}

            <Text style={styles.headerTitle} numberOfLines={1}>
              {headerTitle}
            </Text>

            <TouchableOpacity
              style={styles.headerIconBtn}
              hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close trailer options">
              <Icon name="close" size={20} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}>
            {subPage === 'root' && (
              <>
                {(showLanguageRow || showTrailerRow || showSpeed) && (
                  <View style={styles.groupCard}>
                    {showLanguageRow && (
                      <TouchableOpacity
                        style={[
                          styles.row,
                          (showTrailerRow || showSpeed) && styles.rowBorder,
                        ]}
                        activeOpacity={0.75}
                        accessibilityRole="button"
                        accessibilityLabel={`Language, ${getLangLabel(activeLangCode)}`}
                        onPress={() => setSubPage('language')}>
                        <Text style={styles.rowLabel}>Language</Text>
                        <View style={styles.rowRight}>
                          <Text style={styles.rowValue} numberOfLines={1}>
                            {getLangLabel(activeLangCode)}
                          </Text>
                          <Icon
                            name="chevron-forward"
                            size={16}
                            color={colors.textMutedAccessible}
                          />
                        </View>
                      </TouchableOpacity>
                    )}

                    {showTrailerRow && (
                      <TouchableOpacity
                        style={[styles.row, showSpeed && styles.rowBorder]}
                        activeOpacity={0.75}
                        accessibilityRole="button"
                        accessibilityLabel={`Trailer, ${activeVideo?.name || 'Trailer'}`}
                        onPress={() => setSubPage('trailer')}>
                        <Text style={styles.rowLabel}>Trailer</Text>
                        <View style={styles.rowRight}>
                          <Text style={styles.rowValue} numberOfLines={1}>
                            {activeVideo?.name || activeVideo?.type || 'Trailer'}
                          </Text>
                          <Icon
                            name="chevron-forward"
                            size={16}
                            color={colors.textMutedAccessible}
                          />
                        </View>
                      </TouchableOpacity>
                    )}

                    {showSpeed && (
                      <TouchableOpacity
                        style={styles.row}
                        activeOpacity={0.75}
                        accessibilityRole="button"
                        accessibilityLabel={`Playback speed, ${playbackRate}x`}
                        onPress={() => setSubPage('speed')}>
                        <Text style={styles.rowLabel}>Playback speed</Text>
                        <View style={styles.rowRight}>
                          <Text style={[styles.rowValue, styles.tabularText]}>
                            {`${playbackRate}x`}
                          </Text>
                          <Icon
                            name="chevron-forward"
                            size={16}
                            color={colors.textMutedAccessible}
                          />
                        </View>
                      </TouchableOpacity>
                    )}
                  </View>
                )}

                {/* Group 2: External Action */}
                <View style={styles.groupCard}>
                  <TouchableOpacity
                    style={styles.row}
                    activeOpacity={0.75}
                    accessibilityRole="button"
                    accessibilityLabel="Open on YouTube"
                    onPress={() => {
                      onClose();
                      onOpenOnYouTube();
                    }}>
                    <Text style={styles.rowLabel}>Open on YouTube</Text>
                    <Icon
                      name="open-outline"
                      size={18}
                      color={colors.textMeta}
                    />
                  </TouchableOpacity>
                </View>
              </>
            )}

            {subPage === 'language' && (
              <View style={styles.groupCard}>
                {languages.map((lang, idx) => {
                  const selected = lang.code === activeLangCode;
                  const isLast = idx === languages.length - 1;
                  return (
                    <TouchableOpacity
                      key={lang.code}
                      style={[styles.row, !isLast && styles.rowBorder]}
                      activeOpacity={0.75}
                      accessibilityRole="button"
                      accessibilityLabel={`Select ${lang.label}`}
                      accessibilityState={{selected}}
                      onPress={() => {
                        onSelectVideo(lang.firstVideoKey);
                        setSubPage('root');
                      }}>
                      <Text
                        style={[
                          styles.rowLabel,
                          selected && styles.rowLabelSelected,
                        ]}>
                        {lang.label}
                      </Text>
                      {selected && (
                        <Icon
                          name="checkmark"
                          size={18}
                          color={colors.accentPrimary}
                        />
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            {subPage === 'trailer' && (
              <View style={styles.groupCard}>
                {clipsForActiveLanguage.map((clip, idx) => {
                  const selected = clip.key === activeVideo?.key;
                  const isLast = idx === clipsForActiveLanguage.length - 1;
                  const dateLabel = formatShortDate(clip.publishedAt);
                  const metaLine = [clip.type || 'Trailer', dateLabel]
                    .filter(Boolean)
                    .join(' · ');
                  return (
                    <TouchableOpacity
                      key={clip.key}
                      style={[styles.row, !isLast && styles.rowBorder]}
                      activeOpacity={0.75}
                      accessibilityRole="button"
                      accessibilityLabel={`Select ${clip.name}`}
                      accessibilityState={{selected}}
                      onPress={() => {
                        onSelectVideo(clip.key);
                        onClose();
                      }}>
                      <View style={styles.clipInfo}>
                        <View style={styles.clipTitleRow}>
                          <Text
                            style={[
                              styles.rowLabel,
                              styles.clipTitleText,
                              selected && styles.rowLabelSelected,
                            ]}
                            numberOfLines={1}>
                            {clip.name}
                          </Text>
                          {clip.official && (
                            <View style={styles.officialBadge}>
                              <Text style={styles.officialBadgeText}>
                                Official
                              </Text>
                            </View>
                          )}
                        </View>
                        {metaLine ? (
                          <Text style={styles.clipMeta} numberOfLines={1}>
                            {metaLine}
                          </Text>
                        ) : null}
                      </View>
                      {selected && (
                        <Icon
                          name="checkmark"
                          size={18}
                          color={colors.accentPrimary}
                        />
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            {subPage === 'speed' && showSpeed && (
              <View style={styles.groupCard}>
                {PLAYBACK_SPEEDS.map((rate, idx) => {
                  const selected = playbackRate === rate;
                  const isLast = idx === PLAYBACK_SPEEDS.length - 1;
                  return (
                    <TouchableOpacity
                      key={rate}
                      style={[styles.row, !isLast && styles.rowBorder]}
                      activeOpacity={0.75}
                      accessibilityRole="button"
                      accessibilityLabel={`Playback speed ${rate}x`}
                      accessibilityState={{selected}}
                      onPress={() => {
                        onSelectRate?.(rate);
                        setSubPage('root');
                      }}>
                      <Text
                        style={[
                          styles.rowLabel,
                          styles.tabularText,
                          selected && styles.rowLabelSelected,
                        ]}>
                        {`${rate}x`}
                      </Text>
                      {selected && (
                        <Icon
                          name="checkmark"
                          size={18}
                          color={colors.accentPrimary}
                        />
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
          </ScrollView>
        </Pressable>
      </Pressable>
    );
  },
);

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: colors.overlay,
    justifyContent: 'flex-end',
    zIndex: 30,
  },
  backdropLandscape: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'stretch',
  },
  sheet: {
    backgroundColor: colors.bgSurface,
    borderColor: colors.borderSubtle,
  },
  sheetPortrait: {
    width: '100%',
    maxHeight: '60%',
    borderTopLeftRadius: radius.large,
    borderTopRightRadius: radius.large,
    borderTopWidth: 1,
    paddingBottom: 24,
  },
  sheetLandscape: {
    width: '42%',
    minWidth: 320,
    maxWidth: 360,
    height: '100%',
    borderLeftWidth: 1,
    paddingBottom: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  headerIconBtn: {
    minWidth: MIN_TOUCH_SIZE,
    minHeight: MIN_TOUCH_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerSpacer: {
    width: MIN_TOUCH_SIZE,
    height: MIN_TOUCH_SIZE,
  },
  headerTitle: {
    ...typography.tokens.cardTitle,
    color: colors.textPrimary,
    flex: 1,
    textAlign: 'center',
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 16,
    gap: 12,
  },
  groupCard: {
    backgroundColor: colors.bgSurfaceHover,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    overflow: 'hidden',
  },
  row: {
    minHeight: 56,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  rowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  rowLabel: {
    ...typography.tokens.metaMedium,
    fontSize: 14,
    color: colors.textPrimary,
  },
  rowLabelSelected: {
    color: colors.accentPrimary,
  },
  rowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    justifyContent: 'flex-end',
  },
  rowValue: {
    ...typography.tokens.meta,
    color: colors.textMeta,
    maxWidth: 160,
  },
  tabularText: {
    fontVariant: ['tabular-nums'],
  },
  clipInfo: {
    flex: 1,
    gap: 3,
  },
  clipTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  clipTitleText: {
    flexShrink: 1,
  },
  officialBadge: {
    backgroundColor: colors.accentPrimaryBg,
    borderColor: colors.accentPrimaryBorder,
    borderWidth: 1,
    borderRadius: radius.xs,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  officialBadgeText: {
    ...typography.tokens.microBadge,
    color: colors.accentPrimary,
    includeFontPadding: false,
  },
  clipMeta: {
    ...typography.tokens.storageStrip,
    color: colors.textMutedAccessible,
  },
});
