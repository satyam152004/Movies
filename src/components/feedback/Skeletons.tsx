import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AccessibilityInfo,
  Animated,
  DimensionValue,
  Easing,
  ScrollView,
  StyleProp,
  StyleSheet,
  useWindowDimensions,
  View,
  ViewStyle,
} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import {colors, radius, spacing} from '../../theme';

const SHIMMER_COLORS = [
  'rgba(180, 190, 212, 0)',
  'rgba(180, 190, 212, 0.025)',
  'rgba(199, 210, 232, 0.075)',
  'rgba(180, 190, 212, 0.025)',
  'rgba(180, 190, 212, 0)',
];
const SHIMMER_LOCATIONS = [0, 0.25, 0.5, 0.75, 1];
const PULSE_HIGHLIGHT_COLOR = '#232836';

export type SkeletonMode = 'sheen' | 'pulse';

interface SkeletonContextValue {
  shimmerAnim: Animated.Value;
  reduceMotion: boolean;
  screenWidth: number;
  mode: SkeletonMode;
}

const DEFAULT_ANIM = new Animated.Value(0);

const SkeletonContext = createContext<SkeletonContextValue>({
  shimmerAnim: DEFAULT_ANIM,
  reduceMotion: true,
  screenWidth: 360,
  mode: 'sheen',
});

interface SkeletonProviderProps {
  children: React.ReactNode;
  accessibilityLabel?: string;
  mode?: SkeletonMode;
  style?: StyleProp<ViewStyle>;
}

/**
 * Provides a single synchronized shimmer driver for all descendant skeleton bones.
 * Respects OS reduced-motion preferences and cleans up animations on unmount.
 */
export const SkeletonProvider: React.FC<SkeletonProviderProps> = ({
  children,
  accessibilityLabel = 'Loading content',
  mode = 'sheen',
  style,
}) => {
  const {width: screenWidth} = useWindowDimensions();
  const shimmerAnim = useRef(new Animated.Value(0)).current;
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    let mounted = true;
    if (typeof AccessibilityInfo?.isReduceMotionEnabled === 'function') {
      Promise.resolve(AccessibilityInfo.isReduceMotionEnabled())
        .then(enabled => {
          if (mounted) {
            setReduceMotion(Boolean(enabled));
          }
        })
        .catch(() => {});
    }

    const sub =
      typeof AccessibilityInfo?.addEventListener === 'function'
        ? AccessibilityInfo.addEventListener('reduceMotionChanged', enabled => {
            if (mounted) {
              setReduceMotion(Boolean(enabled));
            }
          })
        : undefined;

    return () => {
      mounted = false;
      sub?.remove?.();
    };
  }, []);

  useEffect(() => {
    if (reduceMotion) {
      shimmerAnim.setValue(0);
      return;
    }

    shimmerAnim.setValue(0);
    const loop =
      mode === 'pulse'
        ? Animated.loop(
            Animated.sequence([
              Animated.timing(shimmerAnim, {
                toValue: 0.38,
                duration: 1100,
                easing: Easing.inOut(Easing.sin),
                useNativeDriver: true,
              }),
              Animated.timing(shimmerAnim, {
                toValue: 0,
                duration: 1100,
                easing: Easing.inOut(Easing.sin),
                useNativeDriver: true,
              }),
            ]),
          )
        : Animated.loop(
            Animated.sequence([
              Animated.timing(shimmerAnim, {
                toValue: 1,
                duration: 1400,
                easing: Easing.bezier(0.35, 0.0, 0.25, 1),
                useNativeDriver: true,
              }),
              Animated.delay(500),
              Animated.timing(shimmerAnim, {
                toValue: 0,
                duration: 0,
                useNativeDriver: true,
              }),
            ]),
          );
    loop.start();
    return () => {
      loop.stop();
    };
  }, [mode, reduceMotion, shimmerAnim]);

  const value = useMemo(
    () => ({shimmerAnim, reduceMotion, screenWidth, mode}),
    [shimmerAnim, reduceMotion, screenWidth, mode],
  );

  return (
    <SkeletonContext.Provider value={value}>
      <View
        style={style}
        accessible={true}
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{busy: true}}>
        {children}
      </View>
    </SkeletonContext.Provider>
  );
};

interface SkeletonBoneProps {
  width?: DimensionValue;
  height?: DimensionValue;
  borderRadius?: number;
  aspectRatio?: number;
  phaseOffset?: number;
  style?: StyleProp<ViewStyle>;
}

/**
 * Base skeleton placeholder bone with soft feathered cool-slate sheen (or calm pulse).
 * Sweeps across a shared screen-width coordinate span so all bones glide at one unified speed.
 */
export const SkeletonBone: React.FC<SkeletonBoneProps> = ({
  width,
  height,
  borderRadius = radius.sm,
  aspectRatio,
  phaseOffset = 0,
  style,
}) => {
  const {shimmerAnim, reduceMotion, screenWidth, mode} =
    useContext(SkeletonContext);

  const beamWidth = Math.max(Math.round(screenWidth * 0.7), 240);
  const isThinLine = typeof height === 'number' && height <= 14;

  const translateX = shimmerAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [
      -beamWidth - phaseOffset,
      screenWidth + beamWidth - phaseOffset,
    ],
  });

  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={[
        styles.boneBase,
        {borderRadius},
        width !== undefined ? {width} : null,
        height !== undefined ? {height} : null,
        aspectRatio !== undefined ? {aspectRatio} : null,
        style,
      ]}>
      {!reduceMotion &&
        (mode === 'pulse' ? (
          <Animated.View
            pointerEvents="none"
            style={[styles.pulseOverlay, {opacity: shimmerAnim}]}
          />
        ) : (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.shimmerBand,
              isThinLine && styles.shimmerBandThin,
              {
                width: beamWidth,
                transform: [{translateX}],
              },
            ]}>
            <LinearGradient
              colors={SHIMMER_COLORS}
              locations={SHIMMER_LOCATIONS}
              start={{x: 0, y: 0.2}}
              end={{x: 1, y: 0.5}}
              style={StyleSheet.absoluteFillObject}
            />
          </Animated.View>
        ))}
    </View>
  );
};

interface MovieCardSkeletonProps {
  width?: number;
  showRank?: boolean;
  phaseOffset?: number;
}

export const MovieCardSkeleton: React.FC<MovieCardSkeletonProps> = ({
  width,
  showRank = false,
  phaseOffset = 0,
}) => {
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={[styles.movieCard, width ? {width} : styles.fullWidth]}>
      <View style={styles.movieCardInner}>
        <SkeletonBone
          width="100%"
          height="100%"
          borderRadius={0}
          phaseOffset={phaseOffset}
          style={StyleSheet.absoluteFillObject}
        />

        {showRank ? (
          <View style={styles.rankSlot} />
        ) : (
          <View style={styles.ratingSlot} />
        )}
        <View style={styles.bookmarkSlot} />

        <View style={styles.movieCardFooter}>
          <SkeletonBone
            width="78%"
            height={12}
            borderRadius={4}
            phaseOffset={phaseOffset}
          />
          <SkeletonBone
            width="48%"
            height={10}
            borderRadius={4}
            phaseOffset={phaseOffset}
          />
        </View>
      </View>
    </View>
  );
};

interface LandscapeCardSkeletonProps {
  phaseOffset?: number;
}

export const LandscapeCardSkeleton: React.FC<LandscapeCardSkeletonProps> = ({
  phaseOffset = 0,
}) => {
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={styles.landscapeCard}>
      <SkeletonBone
        width="100%"
        height={100}
        borderRadius={0}
        phaseOffset={phaseOffset}
      />
      <View style={styles.landscapeFooter}>
        <SkeletonBone
          width="75%"
          height={12}
          borderRadius={4}
          phaseOffset={phaseOffset}
        />
        <SkeletonBone
          width="35%"
          height={10}
          borderRadius={4}
          phaseOffset={phaseOffset}
        />
      </View>
      <View style={styles.progressTrack} />
    </View>
  );
};

interface SectionHeaderSkeletonProps {
  showSeeAll?: boolean;
}

export const SectionHeaderSkeleton: React.FC<SectionHeaderSkeletonProps> = ({
  showSeeAll = true,
}) => {
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={styles.sectionHeader}>
      <SkeletonBone width={140} height={18} borderRadius={radius.xs} />
      {showSeeAll && (
        <SkeletonBone width={58} height={14} borderRadius={radius.xs} />
      )}
    </View>
  );
};

export const FilterPillsSkeleton: React.FC = () => {
  const pillWidths = [48, 86, 88, 102, 92];
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={styles.filterPillsRow}>
      {pillWidths.map((w, idx) => (
        <SkeletonBone
          key={idx}
          width={w}
          height={36}
          borderRadius={radius.round}
        />
      ))}
    </View>
  );
};

interface RowCarouselSkeletonProps {
  variant?: 'poster' | 'landscape';
  showRank?: boolean;
  cardWidth?: number;
  count?: number;
}

export const RowCarouselSkeleton: React.FC<RowCarouselSkeletonProps> = ({
  variant = 'poster',
  showRank = false,
  cardWidth = 130,
  count = 4,
}) => {
  const items = Array.from({length: count}, (_, i) => i);
  return (
    <View style={styles.rowSection}>
      <SectionHeaderSkeleton />
      <ScrollView
        horizontal
        scrollEnabled={false}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.horizontalScroll}>
        {items.map(idx =>
          variant === 'landscape' ? (
            <LandscapeCardSkeleton key={idx} phaseOffset={idx * 140} />
          ) : (
            <MovieCardSkeleton
              key={idx}
              width={cardWidth}
              showRank={showRank}
              phaseOffset={idx * 110}
            />
          ),
        )}
      </ScrollView>
    </View>
  );
};

interface GridSkeletonProps {
  count?: number;
}

export const GridSkeleton: React.FC<GridSkeletonProps> = ({count = 6}) => {
  const rows: number[][] = [];
  for (let i = 0; i < count; i += 3) {
    rows.push([i, i + 1, i + 2].filter(idx => idx < count));
  }

  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={styles.gridContainer}>
      {rows.map((row, rowIdx) => (
        <View key={rowIdx} style={styles.gridRowWrapper}>
          {row.map((itemIdx, colIdx) => (
            <View key={itemIdx} style={styles.gridCardWrapper}>
              <MovieCardSkeleton phaseOffset={colIdx * 105 + rowIdx * 35} />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
};

export const DownloadCardSkeleton: React.FC = () => {
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={styles.downloadCard}>
      <View style={styles.downloadCardRow}>
        <SkeletonBone width={56} height={84} borderRadius={radius.sm} />
        <View style={styles.downloadInfoCol}>
          <View style={styles.downloadTitleRow}>
            <SkeletonBone width="65%" height={15} borderRadius={4} />
            <SkeletonBone width={68} height={18} borderRadius={radius.xs} />
          </View>
          <SkeletonBone width="45%" height={12} borderRadius={4} />
          <SkeletonBone width="100%" height={4} borderRadius={2} />
          <View style={styles.downloadActionsRow}>
            <SkeletonBone width="50%" height={12} borderRadius={4} />
            <View style={styles.downloadActionBtns}>
              <SkeletonBone width={32} height={32} borderRadius={16} />
              <SkeletonBone width={32} height={32} borderRadius={16} />
            </View>
          </View>
        </View>
      </View>
    </View>
  );
};

export const ListFooterSkeleton: React.FC = () => {
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={styles.footerSkeleton}>
      <SkeletonBone width={44} height={10} borderRadius={radius.round} />
      <SkeletonBone width={76} height={10} borderRadius={radius.round} />
      <SkeletonBone width={44} height={10} borderRadius={radius.round} />
    </View>
  );
};

const styles = StyleSheet.create({
  boneBase: {
    backgroundColor: colors.bgSurfaceHover,
    overflow: 'hidden',
  },
  shimmerBand: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
  },
  shimmerBandThin: {
    opacity: 0.72,
  },
  pulseOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: PULSE_HIGHLIGHT_COLOR,
  },
  fullWidth: {
    width: '100%',
  },
  movieCard: {
    backgroundColor: colors.bgSurface,
    borderRadius: radius.card,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  movieCardInner: {
    width: '100%',
    aspectRatio: 2 / 3,
    position: 'relative',
    justifyContent: 'flex-end',
  },
  rankSlot: {
    position: 'absolute',
    top: 6,
    left: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.bgApp,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  ratingSlot: {
    position: 'absolute',
    top: 6,
    left: 6,
    width: 38,
    height: 18,
    borderRadius: radius.xs,
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  bookmarkSlot: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  movieCardFooter: {
    paddingHorizontal: 8,
    paddingBottom: 8,
    paddingTop: 12,
    gap: 5,
    backgroundColor: 'rgba(9, 9, 11, 0.72)',
  },
  landscapeCard: {
    width: 180,
    backgroundColor: colors.bgSurface,
    borderRadius: radius.md,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  landscapeFooter: {
    padding: spacing.xs,
    gap: 4,
  },
  progressTrack: {
    height: 4,
    backgroundColor: colors.bgSurfaceHover,
    width: '100%',
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    marginBottom: spacing.xs,
  },
  filterPillsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    gap: 8,
    height: 60,
  },
  rowSection: {
    gap: 12,
  },
  horizontalScroll: {
    paddingHorizontal: spacing.md,
    gap: 12,
  },
  gridContainer: {
    paddingHorizontal: 8,
  },
  gridRowWrapper: {
    flexDirection: 'row',
    justifyContent: 'flex-start',
    marginBottom: spacing.sm,
    paddingHorizontal: 8,
  },
  gridCardWrapper: {
    flex: 1,
    paddingHorizontal: 4,
    maxWidth: '33.33%',
  },
  downloadCard: {
    backgroundColor: colors.bgSurface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: 12,
    minHeight: 112,
  },
  downloadCardRow: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
  },
  downloadInfoCol: {
    flex: 1,
    gap: 8,
  },
  downloadTitleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  downloadActionsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  downloadActionBtns: {
    flexDirection: 'row',
    gap: 8,
  },
  footerSkeleton: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: spacing.md,
    gap: 8,
  },
});
