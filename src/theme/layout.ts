import {Platform, StatusBar} from 'react-native';

export const MIN_TOUCH_SIZE = Platform.OS === 'android' ? 48 : 44;

export const layout = {
  bottomBarHeight: Platform.OS === 'ios' ? 76 : 64,
  // Clears bottom tab bar + floating DownloadPreparationPill cleanly across all scroll views
  bottomBarClearance: Platform.OS === 'ios' ? 116 : 108,
  getTopSafeArea: (extraAndroidOffset = 4): number =>
    Platform.OS === 'ios'
      ? 44
      : (StatusBar.currentHeight || 24) + extraAndroidOffset,
} as const;
