import React from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import {ResizeMode} from 'react-native-video';
import Icon from 'react-native-vector-icons/Ionicons';
import {colors, MIN_TOUCH_SIZE, radius, typography} from '../../theme';

export type ScreenRatioMode = 'fit' | 'fill' | 'original' | 'stretch';
export type StandardRatioMode =
  | '16:9'
  | '4:3'
  | '18:9'
  | '19.5:9'
  | '20:9'
  | '21:9';
export type CinemaRatioMode = '1.85:1' | '2.21:1' | '2.35:1' | '2.39:1';
export type RatioMode = ScreenRatioMode | StandardRatioMode | CinemaRatioMode;

export const STANDARD_RATIOS: StandardRatioMode[] = [
  '16:9',
  '4:3',
  '18:9',
  '19.5:9',
  '20:9',
  '21:9',
];

export const CINEMA_RATIOS: CinemaRatioMode[] = [
  '1.85:1',
  '2.21:1',
  '2.35:1',
  '2.39:1',
];

const SCREEN_OPTIONS: {
  mode: ScreenRatioMode;
  label: string;
  icon: string;
}[] = [
  {mode: 'fit', label: 'Fit', icon: 'scan-outline'},
  {mode: 'fill', label: 'Fill', icon: 'expand-outline'},
  {mode: 'original', label: 'Original', icon: 'film-outline'},
  {mode: 'stretch', label: 'Stretch', icon: 'resize-outline'},
];

export function clampZoomScale(scale: number): number {
  if (!Number.isFinite(scale)) {
    return 1.0;
  }
  return Math.max(1.0, Math.min(2.0, Math.round(scale * 100) / 100));
}

export function parseRatioValue(ratioMode: RatioMode): number | null {
  const parts = ratioMode.split(':');
  if (parts.length !== 2) {
    return null;
  }
  const num = parseFloat(parts[0]);
  const den = parseFloat(parts[1]);
  if (!Number.isFinite(num) || !Number.isFinite(den) || num <= 0 || den <= 0) {
    return null;
  }
  return num / den;
}

export interface ComputedVideoFrame {
  width: number;
  height: number;
  transform: [{scale: number}];
  resizeMode: ResizeMode;
}

export function computeVideoFrameStyle(
  screenW: number,
  screenH: number,
  naturalW: number,
  naturalH: number,
  ratioMode: RatioMode,
  zoomScale: number,
): ComputedVideoFrame {
  const safeScreenW = Math.max(1, screenW);
  const safeScreenH = Math.max(1, screenH);
  const zoom = clampZoomScale(zoomScale);
  const hasNatural = naturalW > 0 && naturalH > 0;
  const srcAspect = hasNatural ? naturalW / naturalH : 16 / 9;

  if (ratioMode === 'fill') {
    return {
      width: Math.round(safeScreenW),
      height: Math.round(safeScreenH),
      transform: [{scale: zoom}],
      resizeMode: ResizeMode.COVER,
    };
  }

  if (ratioMode === 'stretch') {
    return {
      width: Math.round(safeScreenW),
      height: Math.round(safeScreenH),
      transform: [{scale: zoom}],
      resizeMode: ResizeMode.STRETCH,
    };
  }

  if (ratioMode === 'original') {
    if (hasNatural) {
      const clampFactor = Math.min(
        1,
        safeScreenW / naturalW,
        safeScreenH / naturalH,
      );
      return {
        width: Math.round(naturalW * clampFactor),
        height: Math.round(naturalH * clampFactor),
        transform: [{scale: zoom}],
        resizeMode: ResizeMode.CONTAIN,
      };
    }
    const baseW = Math.min(safeScreenW, safeScreenH * srcAspect);
    return {
      width: Math.round(baseW),
      height: Math.round(baseW / srcAspect),
      transform: [{scale: zoom}],
      resizeMode: ResizeMode.CONTAIN,
    };
  }

  const presetAspect = parseRatioValue(ratioMode);
  if (presetAspect !== null) {
    const baseW = Math.min(safeScreenW, safeScreenH * presetAspect);
    return {
      width: Math.round(baseW),
      height: Math.round(baseW / presetAspect),
      transform: [{scale: zoom}],
      resizeMode: ResizeMode.COVER,
    };
  }

  // Default: 'fit'
  const baseW = Math.min(safeScreenW, safeScreenH * srcAspect);
  return {
    width: Math.round(baseW),
    height: Math.round(baseW / srcAspect),
    transform: [{scale: zoom}],
    resizeMode: ResizeMode.CONTAIN,
  };
}

interface MovieRatioSheetProps {
  visible: boolean;
  onClose: () => void;
  ratioMode: RatioMode;
  onSelectRatio: (mode: RatioMode) => void;
  zoomScale: number;
  onChangeZoom: (nextZoom: number) => void;
}

export const MovieRatioSheet: React.FC<MovieRatioSheetProps> = ({
  visible,
  onClose,
  ratioMode,
  onSelectRatio,
  zoomScale,
  onChangeZoom,
}) => {
  if (!visible) {
    return null;
  }

  const zoomPercent = Math.round(clampZoomScale(zoomScale) * 100);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <TouchableWithoutFeedback onPress={onClose}>
          <View style={StyleSheet.absoluteFill} />
        </TouchableWithoutFeedback>

        <View style={styles.drawer}>
          <View style={styles.header}>
            <TouchableOpacity
              style={styles.backBtn}
              onPress={onClose}
              hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}
              accessibilityRole="button"
              accessibilityLabel="Close ratio drawer">
              <Icon name="arrow-back" size={20} color={colors.textPrimary} />
            </TouchableOpacity>
            <Text style={styles.headerTitle}>Ratio</Text>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}>
            {/* Screen Row */}
            <Text style={styles.sectionLabel}>Screen</Text>
            <View style={styles.screenRow}>
              {SCREEN_OPTIONS.map(opt => {
                const active = ratioMode === opt.mode;
                return (
                  <TouchableOpacity
                    key={opt.mode}
                    style={styles.screenItem}
                    onPress={() => onSelectRatio(opt.mode)}
                    activeOpacity={0.8}>
                    <View
                      style={[
                        styles.screenCircle,
                        active && styles.circleActive,
                      ]}>
                      <Icon
                        name={opt.icon}
                        size={19}
                        color={colors.textPrimary}
                      />
                    </View>
                    <Text
                      style={[
                        styles.screenItemLabel,
                        active && styles.itemLabelActive,
                      ]}
                      numberOfLines={1}>
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.divider} />

            {/* Standard Row */}
            <Text style={styles.sectionLabel}>Standard</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.circleList}>
              {STANDARD_RATIOS.map(ratio => {
                const active = ratioMode === ratio;
                return (
                  <TouchableOpacity
                    key={ratio}
                    style={[styles.ratioCircle, active && styles.circleActive]}
                    onPress={() => onSelectRatio(ratio)}
                    activeOpacity={0.8}>
                    <Text
                      style={[
                        styles.ratioCircleText,
                        active && styles.itemLabelActive,
                      ]}>
                      {ratio}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <View style={styles.divider} />

            {/* Cinema Row */}
            <Text style={styles.sectionLabel}>Cinema</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.circleList}>
              {CINEMA_RATIOS.map(ratio => {
                const active = ratioMode === ratio;
                return (
                  <TouchableOpacity
                    key={ratio}
                    style={[styles.ratioCircle, active && styles.circleActive]}
                    onPress={() => onSelectRatio(ratio)}
                    activeOpacity={0.8}>
                    <Text
                      style={[
                        styles.ratioCircleText,
                        active && styles.itemLabelActive,
                      ]}>
                      {ratio}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <View style={styles.divider} />

            {/* Zoom Row */}
            <View style={styles.zoomHeader}>
              <Text style={styles.sectionLabel}>Zoom</Text>
              <Text style={styles.zoomReadout}>{zoomPercent}%</Text>
            </View>
            <View style={styles.zoomControls}>
              <TouchableOpacity
                style={styles.zoomStepBtn}
                onPress={() => onChangeZoom(clampZoomScale(zoomScale - 0.1))}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="Zoom out">
                <Icon name="remove" size={18} color={colors.textPrimary} />
              </TouchableOpacity>
              <View style={styles.zoomBarTrack}>
                <View
                  style={[
                    styles.zoomBarFill,
                    {width: `${((clampZoomScale(zoomScale) - 1) / 1) * 100}%`},
                  ]}
                />
              </View>
              <TouchableOpacity
                style={styles.zoomStepBtn}
                onPress={() => onChangeZoom(clampZoomScale(zoomScale + 0.1))}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="Zoom in">
                <Icon name="add" size={18} color={colors.textPrimary} />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.resetChip}
                onPress={() => {
                  onChangeZoom(1.0);
                  onSelectRatio('fit');
                }}
                activeOpacity={0.8}>
                <Text style={styles.resetChipText}>Reset</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  drawer: {
    width: 332,
    minWidth: 320,
    maxWidth: '46%',
    height: '100%',
    backgroundColor: 'rgba(16, 18, 23, 0.94)',
    borderLeftWidth: 1,
    borderLeftColor: colors.borderSubtle,
    paddingHorizontal: 18,
    paddingVertical: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  backBtn: {
    minWidth: MIN_TOUCH_SIZE,
    minHeight: MIN_TOUCH_SIZE,
    borderRadius: MIN_TOUCH_SIZE / 2,
    backgroundColor: colors.bgSurfaceHover,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    ...typography.tokens.cardTitle,
    color: colors.textPrimary,
    includeFontPadding: false,
  },
  scrollContent: {
    paddingTop: 14,
    paddingBottom: 20,
  },
  sectionLabel: {
    ...typography.tokens.metaMedium,
    color: colors.textMeta,
    marginBottom: 10,
    includeFontPadding: false,
  },
  screenRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  screenItem: {
    flex: 1,
    alignItems: 'center',
  },
  screenCircle: {
    minWidth: MIN_TOUCH_SIZE,
    minHeight: MIN_TOUCH_SIZE,
    borderRadius: MIN_TOUCH_SIZE / 2,
    backgroundColor: colors.bgSurfaceHover,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  screenItemLabel: {
    ...typography.tokens.storageStrip,
    color: colors.textMeta,
    marginTop: 6,
    includeFontPadding: false,
  },
  itemLabelActive: {
    color: colors.textPrimary,
  },
  circleList: {
    gap: 10,
    paddingRight: 4,
  },
  ratioCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.bgSurfaceHover,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ratioCircleText: {
    ...typography.tokens.microBadge,
    color: colors.textMeta,
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
  },
  circleActive: {
    backgroundColor: colors.accentPrimarySolid,
    borderColor: colors.accentPrimary,
  },
  divider: {
    height: 1,
    backgroundColor: colors.borderSubtle,
    marginVertical: 14,
  },
  zoomHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  zoomReadout: {
    ...typography.tokens.metaMedium,
    color: colors.accentPrimary,
    fontVariant: ['tabular-nums'],
    marginBottom: 10,
    includeFontPadding: false,
  },
  zoomControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  zoomStepBtn: {
    minWidth: MIN_TOUCH_SIZE,
    minHeight: MIN_TOUCH_SIZE,
    borderRadius: MIN_TOUCH_SIZE / 2,
    backgroundColor: colors.bgSurfaceHover,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomBarTrack: {
    flex: 1,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.borderSubtle,
    overflow: 'hidden',
  },
  zoomBarFill: {
    height: '100%',
    backgroundColor: colors.accentPrimary,
  },
  resetChip: {
    paddingHorizontal: 12,
    minHeight: MIN_TOUCH_SIZE,
    minWidth: MIN_TOUCH_SIZE,
    borderRadius: radius.sm,
    backgroundColor: colors.bgSurfaceHover,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resetChipText: {
    ...typography.tokens.microBadge,
    color: colors.textPrimary,
    includeFontPadding: false,
  },
});
