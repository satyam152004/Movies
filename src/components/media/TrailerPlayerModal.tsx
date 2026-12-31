import React, {useEffect, useCallback, useState, useMemo, useRef} from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  StatusBar,
  SafeAreaView,
  BackHandler,
  Platform,
  ScrollView,
  Share,
  useWindowDimensions,
  NativeModules,
  Linking,
  AppState,
  Image,
  Dimensions,
  DeviceEventEmitter,
  Animated,
} from 'react-native';
import {WebView} from 'react-native-webview';
import Icon from 'react-native-vector-icons/Ionicons';
import {formatDisplayTitle} from '../../utils/formatDisplayTitle';
import {colors, radius, typography} from '../../theme';
import {AppButton} from '../buttons/AppButton';
import {SkeletonProvider, SkeletonBone} from '../feedback/Skeletons';
import {TrailerVideo} from '../../data/models';
import {isValidYouTubeKey} from '../../services/tmdb.service';
import {DownloadService, DownloadRecord} from '../../services/download.service';
import {TrailerSettingsSheet, SheetHandle} from './TrailerSettingsSheet';
import {useRetryableImage} from '../../hooks/useRetryableImage';

const VideoThumbImage: React.FC<{videoKey: string; title: string}> = ({
  videoKey,
  title,
}) => {
  const thumbUri = `https://img.youtube.com/vi/${videoKey}/hqdefault.jpg`;
  const {imageKey, hasValidImage, markFailed} = useRetryableImage(thumbUri);

  return hasValidImage ? (
    <Image
      key={imageKey}
      source={{uri: thumbUri}}
      style={styles.videoThumbImage}
      resizeMode="cover"
      accessibilityLabel={`${title} thumbnail`}
      onError={markFailed}
    />
  ) : (
    <View style={styles.videoThumbFallback}>
      <Icon
        name="videocam-outline"
        size={22}
        color={colors.textMutedAccessible}
      />
    </View>
  );
};

export type ActiveTab =
  | 'home'
  | 'search'
  | 'downloads'
  | 'watchlist'
  | 'profile';

export interface TrailerPlayerModalProps {
  visible: boolean;
  trailerKey?: string;
  videos?: TrailerVideo[];
  movieTitle: string;
  storyline?: string;
  quality?: string;
  runtime?: number | string;
  posterUrl?: string;
  year?: string;
  certification?: string;
  rating?: number;
  moviePageUrl?: string;
  primaryCtaMode?: 'download' | 'details';
  isWatchlisted?: boolean;
  activeTab?: ActiveTab;
  onClose: () => void;
  onWatchlistPress?: () => void;
  onDownloadPress?: () => void;
  onOpenDetails?: () => void;
  onSharePress?: () => void;
  onNavigateTab?: (tab: ActiveTab) => void;
}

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

const formatVideoTypeLabel = (video?: TrailerVideo): string => {
  if (!video) {
    return 'Trailer';
  }
  const typeLower = (video.type || '').toLowerCase();
  if (typeLower === 'trailer') {
    return video.official ? 'Official trailer' : 'Trailer';
  }
  if (typeLower === 'teaser') {
    return video.official ? 'Official teaser' : 'Teaser';
  }
  return video.type || 'Video';
};

const formatPublishedDate = (isoDate?: string): string => {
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

export function computeLockPillLayout(
  stageWidth: number,
  stageHeight: number,
  isLandscape: boolean,
): {bottom: number; right: number; pillSize: number} {
  const clamp = (val: number, min: number, max: number) =>
    Math.max(min, Math.min(max, val));
  const safeW = stageWidth > 0 ? stageWidth : isLandscape ? 640 : 360;
  const safeH = stageHeight > 0 ? stageHeight : isLandscape ? 360 : 202.5;
  const pillSize = clamp(Math.round(safeW * 0.085), 32, 40);
  const centerYFromBottom = Math.round(
    safeH * (isLandscape ? 0.34 : 0.375),
  );
  const minBottom = isLandscape ? 68 : 64;
  const bottom = Math.max(
    minBottom,
    centerYFromBottom - Math.round(pillSize / 2),
  );
  const right = isLandscape
    ? clamp(Math.round(safeW * 0.08), 52, 72)
    : clamp(Math.round(safeW * 0.125), 48, 60);
  return {bottom, right, pillSize};
}

export function handleWebViewNavigationRequest(
  request: {url?: string; isTopFrame?: boolean},
  onExternalUrl: (url: string) => void,
): boolean {
  const rawUrl = (request?.url || '').trim();
  if (!rawUrl) {
    return false;
  }
  if (rawUrl.startsWith('about:blank') || rawUrl.startsWith('data:')) {
    return true;
  }

  const urlMatch = rawUrl.match(/^(https?):\/\/([^/?#]+)([^?#]*)/i);
  if (!urlMatch) {
    // Block unknown/native schemes such as intent:// or vnd.youtube://
    return false;
  }

  const host = urlMatch[2].toLowerCase().split(':')[0];
  const path = urlMatch[3] || '/';

  // Allow exact baseUrl, embed frames, IFrame API, player assets, and video CDNs
  if (
    host === 'www.youtube-nocookie.com' ||
    host === 'youtube-nocookie.com'
  ) {
    if (path === '/' || path.startsWith('/embed/') || path.startsWith('/s/player/')) {
      return true;
    }
    return false;
  }

  if (host === 'www.youtube.com' || host === 'youtube.com') {
    if (
      path === '/iframe_api' ||
      path.startsWith('/embed/') ||
      path.startsWith('/s/player/')
    ) {
      return true;
    }
    if (path.startsWith('/watch') || path.startsWith('/shorts/')) {
      if (request.isTopFrame !== false) {
        onExternalUrl(rawUrl);
      }
      return false;
    }
    return false;
  }

  if (host === 'm.youtube.com' || host === 'youtu.be') {
    if (request.isTopFrame !== false) {
      onExternalUrl(rawUrl);
    }
    return false;
  }

  if (
    host === 'googlevideo.com' ||
    host.endsWith('.googlevideo.com') ||
    host === 'ytimg.com' ||
    host.endsWith('.ytimg.com')
  ) {
    return true;
  }

  return false;
}

export const TrailerPlayerModal: React.FC<TrailerPlayerModalProps> = ({
  visible,
  trailerKey,
  videos,
  movieTitle,
  storyline,
  year,
  moviePageUrl,
  primaryCtaMode = 'details',
  isWatchlisted = false,
  onClose,
  onWatchlistPress,
  onDownloadPress,
  onSharePress,
}) => {
  const [isPlayerLoading, setIsPlayerLoading] = useState<boolean>(true);
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState<number>(0);
  const [isStorylineExpanded, setIsStorylineExpanded] =
    useState<boolean>(false);
  const [activeKey, setActiveKey] = useState<string | undefined>(trailerKey);
  const [downloadRecords, setDownloadRecords] = useState<DownloadRecord[]>([]);

  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [speedToastText, setSpeedToastText] = useState<string | null>(null);
  const [isSettingsVisible, setIsSettingsVisible] = useState<boolean>(false);
  const [statusBarHidden, setStatusBarHidden] = useState<boolean>(false);
  const [isRotationLocked, setIsRotationLocked] = useState<boolean>(false);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState<boolean>(false);
  const [playerState, setPlayerState] = useState<number>(-1);
  const [controlsVisible, setControlsVisible] = useState<boolean>(true);
  const [windowDims, setWindowDims] = useState<{width: number; height: number}>(
    () => Dimensions.get('window'),
  );
  const [stageSize, setStageSize] = useState<{width: number; height: number}>({
    width: 0,
    height: 0,
  });
  const [frameSize, setFrameSize] = useState<{width: number; height: number}>({
    width: 0,
    height: 0,
  });

  const webViewRef = useRef<any>(null);
  const sheetRef = useRef<SheetHandle>(null);
  const controlsOpacityAnim = useRef(new Animated.Value(1)).current;
  const speedToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const controlsHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lockedOrientationRef = useRef<'portrait' | 'landscape' | null>(null);
  const preFullscreenLockRef = useRef<'unlocked' | 'portrait' | 'landscape'>(
    'unlocked',
  );
  const triedKeysRef = useRef<Set<string>>(new Set());
  const retriedTransientRef = useRef<Set<string>>(new Set());

  const hookDims = useWindowDimensions();
  const width = windowDims.width || hookDims.width;
  const height = windowDims.height || hookDims.height;
  const isLandscape = width > height;
  const isTablet = Math.min(width, height) >= 600;
  const isFullScreen = isLandscape && !isTablet;

  // Build normalized video list (falling back cleanly to legacy trailerKey)
  const videoList = useMemo<TrailerVideo[]>(() => {
    const list: TrailerVideo[] = [];
    const seenSignatures = new Set<string>();
    const pushIfUnique = (v: TrailerVideo) => {
      if (!isValidYouTubeKey(v.key) || list.some(x => x.key === v.key)) {
        return;
      }
      const sig = `${(v.name || '').toLowerCase().trim()}|${(v.type || '').toLowerCase()}|${(v.language || '').toLowerCase()}|${v.seasonNumber ?? ''}`;
      if (seenSignatures.has(sig)) {
        return;
      }
      seenSignatures.add(sig);
      list.push(v);
    };

    if (Array.isArray(videos) && videos.length > 0) {
      for (const v of videos) {
        pushIfUnique(v);
      }
    }
    if (
      trailerKey &&
      isValidYouTubeKey(trailerKey) &&
      !list.some(x => x.key === trailerKey)
    ) {
      list.unshift({
        key: trailerKey,
        name: 'Trailer',
        type: 'Trailer',
      });
    }
    return list;
  }, [videos, trailerKey]);

  // Effect 1: Reset state and set initial activeKey when modal opens or trailerKey prop changes
  useEffect(() => {
    if (visible) {
      triedKeysRef.current.clear();
      retriedTransientRef.current.clear();
      setActiveKey(trailerKey || videoList[0]?.key);
      setIsStorylineExpanded(false);
      setIsSettingsVisible(false);
      setPlaybackRate(1);
      setPlayerState(-1);
      setControlsVisible(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, trailerKey]);

  // Effect 2: Only reset activeKey if videoList updates and current activeKey is no longer in the list
  useEffect(() => {
    if (!visible || videoList.length === 0) {
      return;
    }
    setActiveKey(prev =>
      prev && videoList.some(v => v.key === prev) ? prev : videoList[0].key,
    );
  }, [visible, videoList]);

  const activeVideo = useMemo(
    () => videoList.find(v => v.key === activeKey),
    [videoList, activeKey],
  );

  const hasValidKey = isValidYouTubeKey(activeKey);

  // Subscribe to DownloadService for live download CTA state
  useEffect(() => {
    if (!visible || primaryCtaMode !== 'download') {
      return;
    }
    const ds = DownloadService.getInstance();
    const listener = (records: DownloadRecord[]) => {
      setDownloadRecords(records);
    };
    ds.addListener(listener);
    return () => {
      ds.removeListener(listener);
    };
  }, [visible, primaryCtaMode]);

  const activeDownload = useMemo(() => {
    if (primaryCtaMode !== 'download' || downloadRecords.length === 0) {
      return undefined;
    }
    const normalizedTitle = formatDisplayTitle(movieTitle).toLowerCase();
    return downloadRecords.find(r => {
      if (moviePageUrl && r.moviePageUrl === moviePageUrl) {
        return true;
      }
      return (
        formatDisplayTitle(r.movieTitle).toLowerCase() === normalizedTitle
      );
    });
  }, [primaryCtaMode, downloadRecords, moviePageUrl, movieTitle]);

  const sendPlayerCmd = useCallback((cmd: string, arg?: number) => {
    const argStr = arg !== undefined ? String(arg) : 'undefined';
    try {
      webViewRef.current?.injectJavaScript(
        `try { if (window.playerCmd) { window.playerCmd('${cmd}', ${argStr}); } } catch(e) {} true;`,
      );
    } catch {
      // ignore injection error when unmounting
    }
  }, []);

  const pauseWebViewPlayback = useCallback(() => {
    sendPlayerCmd('pause');
  }, [sendPlayerCmd]);

  // Sync Dimensions immediately on rotation
  useEffect(() => {
    setWindowDims({width: hookDims.width, height: hookDims.height});
  }, [hookDims.width, hookDims.height]);

  useEffect(() => {
    const sub = Dimensions.addEventListener('change', ({window}) => {
      setWindowDims({width: window.width, height: window.height});
    });
    return () => sub?.remove?.();
  }, []);

  // Lock Screen 1 inline preview to Portrait; restore normal app orientation on close/unmount
  useEffect(() => {
    if (visible) {
      lockedOrientationRef.current = null;
      preFullscreenLockRef.current = 'unlocked';
      setIsRotationLocked(false);
      if (Platform.OS === 'android') {
        NativeModules.OrientationModule?.lockToPortrait?.();
      }
    } else {
      lockedOrientationRef.current = null;
      preFullscreenLockRef.current = 'unlocked';
      setIsSettingsVisible(false);
      setStatusBarHidden(false);
      setIsRotationLocked(false);
      setIsNativeFullscreen(false);
      if (Platform.OS === 'android') {
        NativeModules.OrientationModule?.setTrailerPlaying?.(false);
        NativeModules.OrientationModule?.setImmersiveMode?.(false);
        NativeModules.OrientationModule?.unlockOrientation?.();
      }
    }
    return () => {
      if (controlsHideTimerRef.current) {
        clearTimeout(controlsHideTimerRef.current);
        controlsHideTimerRef.current = null;
      }
      if (Platform.OS === 'android') {
        NativeModules.OrientationModule?.setTrailerPlaying?.(false);
        NativeModules.OrientationModule?.setImmersiveMode?.(false);
        NativeModules.OrientationModule?.unlockOrientation?.();
      }
    };
  }, [visible]);

  // Sync native WebChromeClient fullscreen & Lock/Unlock pill state with JS
  useEffect(() => {
    if (!visible) {
      return;
    }
    const fsSub = DeviceEventEmitter.addListener(
      'onWebViewFullscreenChange',
      (payload?: {active?: boolean}) => {
        setIsNativeFullscreen(Boolean(payload?.active));
      },
    );
    const orientSub = DeviceEventEmitter.addListener(
      'onOrientationModeChange',
      (payload?: {mode?: 'auto' | 'portrait' | 'landscape'}) => {
        const mode = payload?.mode;
        if (mode === 'portrait' || mode === 'landscape') {
          lockedOrientationRef.current = mode;
          setIsRotationLocked(true);
        } else if (mode === 'auto') {
          lockedOrientationRef.current = null;
          setIsRotationLocked(false);
        }
      },
    );
    return () => {
      fsSub.remove();
      orientSub.remove();
    };
  }, [visible]);

  useEffect(() => {
    Animated.timing(controlsOpacityAnim, {
      toValue: controlsVisible ? 1 : 0,
      duration: controlsVisible ? 150 : 200,
      useNativeDriver: true,
    }).start();
  }, [controlsVisible, controlsOpacityAnim]);

  const scheduleControlsAutoHide = useCallback((state: number) => {
    if (controlsHideTimerRef.current) {
      clearTimeout(controlsHideTimerRef.current);
      controlsHideTimerRef.current = null;
    }
    if (state === 1) {
      controlsHideTimerRef.current = setTimeout(() => {
        setControlsVisible(false);
      }, 3000);
    }
  }, []);

  const handlePlayerTapPeek = useCallback(() => {
    if (playerState === 1) {
      setControlsVisible(prev => {
        const next = !prev;
        if (next) {
          scheduleControlsAutoHide(1);
        } else if (controlsHideTimerRef.current) {
          clearTimeout(controlsHideTimerRef.current);
          controlsHideTimerRef.current = null;
        }
        return next;
      });
    } else {
      setControlsVisible(true);
    }
  }, [playerState, scheduleControlsAutoHide]);

  useEffect(() => {
    return () => {
      if (speedToastTimerRef.current) {
        clearTimeout(speedToastTimerRef.current);
      }
    };
  }, []);

  // Pause video when app goes to background or becomes inactive
  useEffect(() => {
    if (!visible) {
      return;
    }
    const subscription = AppState.addEventListener('change', nextState => {
      if (nextState === 'background' || nextState === 'inactive') {
        pauseWebViewPlayback();
      }
    });
    return () => subscription.remove();
  }, [visible, pauseWebViewPlayback]);

  // Loading & timeout lifecycle per active video / retry
  useEffect(() => {
    if (!visible) {
      return;
    }
    if (!hasValidKey) {
      setIsPlayerLoading(false);
      setPlayerError('This trailer is unavailable for in-app playback.');
      return;
    }
    setPlayerError(null);
    setIsPlayerLoading(true);
    const timeout = setTimeout(() => {
      setIsPlayerLoading(false);
    }, 7000);
    return () => clearTimeout(timeout);
  }, [visible, activeKey, hasValidKey, retryNonce]);

  const handleToggleRotationLock = useCallback(() => {
    if (isRotationLocked) {
      lockedOrientationRef.current = null;
      setIsRotationLocked(false);
      if (Platform.OS === 'android') {
        if (NativeModules.OrientationModule?.enableAutoOrientation) {
          NativeModules.OrientationModule.enableAutoOrientation();
        } else {
          NativeModules.OrientationModule?.unlockOrientation?.();
        }
      }
    } else {
      const current: 'portrait' | 'landscape' = isLandscape
        ? 'landscape'
        : 'portrait';
      lockedOrientationRef.current = current;
      setIsRotationLocked(true);
      if (Platform.OS === 'android') {
        if (NativeModules.OrientationModule?.lockCurrentOrientation) {
          NativeModules.OrientationModule.lockCurrentOrientation();
        } else if (current === 'landscape') {
          NativeModules.OrientationModule?.lockToLandscape?.();
        } else {
          NativeModules.OrientationModule?.lockToPortrait?.();
        }
      }
    }
  }, [isRotationLocked, isLandscape]);

  const handleClose = useCallback(() => {
    pauseWebViewPlayback();
    setIsSettingsVisible(false);
    setStatusBarHidden(false);
    if (Platform.OS === 'android') {
      NativeModules.OrientationModule?.setTrailerPlaying?.(false);
      NativeModules.OrientationModule?.setImmersiveMode?.(false);
      NativeModules.OrientationModule?.unlockOrientation?.();
    }
    onClose();
  }, [onClose, pauseWebViewPlayback]);

  // BackHandler order: Step back / close Settings sheet -> Close Modal
  const handleBackPress = useCallback(() => {
    if (!visible) {
      return false;
    }
    if (isSettingsVisible) {
      if (!sheetRef.current?.goBack()) {
        setIsSettingsVisible(false);
      }
      return true;
    }
    handleClose();
    return true;
  }, [visible, isSettingsVisible, handleClose]);

  useEffect(() => {
    if (visible) {
      const backSubscription = BackHandler.addEventListener(
        'hardwareBackPress',
        handleBackPress,
      );
      return () => backSubscription.remove();
    }
  }, [visible, handleBackPress]);

  const handleOpenExternalUrl = useCallback((url: string) => {
    Linking.openURL(url).catch(() => {});
  }, []);

  const handleOpenOnYouTube = useCallback(() => {
    if (!activeKey) {
      return;
    }
    pauseWebViewPlayback();
    handleOpenExternalUrl(`https://www.youtube.com/watch?v=${activeKey}`);
  }, [activeKey, pauseWebViewPlayback, handleOpenExternalUrl]);

  const handleShare = useCallback(async () => {
    if (onSharePress) {
      onSharePress();
      return;
    }
    if (!activeKey) {
      return;
    }
    try {
      await Share.share({
        message: `Watch trailer for "${movieTitle}": https://www.youtube.com/watch?v=${activeKey}`,
        title: movieTitle,
      });
    } catch {
      // ignore share error
    }
  }, [onSharePress, activeKey, movieTitle]);

  const handleSelectVideo = useCallback(
    (key: string) => {
      if (key === activeKey) {
        return;
      }
      pauseWebViewPlayback();
      setActiveKey(key);
      setIsSettingsVisible(false);
      setRetryNonce(n => n + 1);
    },
    [activeKey, pauseWebViewPlayback],
  );

  const handleRetry = useCallback(() => {
    setPlayerError(null);
    setIsPlayerLoading(true);
    setRetryNonce(n => n + 1);
  }, []);

  const handleSelectSpeed = useCallback(
    (rate: number) => {
      setPlaybackRate(rate);
      sendPlayerCmd('setPlaybackRate', rate);
      setSpeedToastText(`${rate}x`);
      if (speedToastTimerRef.current) {
        clearTimeout(speedToastTimerRef.current);
      }
      speedToastTimerRef.current = setTimeout(() => {
        setSpeedToastText(null);
      }, 1200);
    },
    [sendPlayerCmd],
  );

  const stageFitStyle = useMemo(() => {
    if (!isFullScreen) {
      return styles.playerFlexFill;
    }
    const isSplitScreen =
      stageSize.width > 0 && stageSize.width < width - 20;
    const availW = isSplitScreen ? stageSize.width : width;
    const availH = Math.max(
      200,
      isSplitScreen && stageSize.height > 0 ? stageSize.height : height,
    );
    if (availW > 0 && availH > 0) {
      const fitWidth = Math.min(availW, (availH * 16) / 9);
      const fitHeight = (fitWidth * 9) / 16;
      return {width: fitWidth, height: fitHeight};
    }
    return isLandscape ? styles.playerFlexFill : styles.playerCentered16x9;
  }, [isFullScreen, isLandscape, width, height, stageSize.width, stageSize.height]);

  const seededStageW =
    frameSize.width > 0
      ? frameSize.width
      : typeof (stageFitStyle as any)?.width === 'number'
        ? (stageFitStyle as any).width
        : width;
  const seededStageH =
    frameSize.height > 0
      ? frameSize.height
      : typeof (stageFitStyle as any)?.height === 'number'
        ? (stageFitStyle as any).height
        : Math.round((seededStageW * 9) / 16);

  const lockPillLayout = useMemo(
    () => computeLockPillLayout(seededStageW, seededStageH, isLandscape),
    [seededStageW, seededStageH, isLandscape],
  );

  useEffect(() => {
    if (__DEV__ && visible && seededStageW > 0 && seededStageH > 0) {
      console.log('[TrailerLockPill]', {
        isLandscape,
        stageSize: {width: Math.round(seededStageW), height: Math.round(seededStageH)},
        bottom: lockPillLayout.bottom,
        right: lockPillLayout.right,
        pillSize: lockPillLayout.pillSize,
      });
    }
  }, [visible, isLandscape, seededStageW, seededStageH, lockPillLayout]);

  if (!visible || (!trailerKey && videoList.length === 0)) {
    return null;
  }

  // Honest trailer metadata strip (strictly from activeVideo)
  const typeLabel = formatVideoTypeLabel(activeVideo);
  const langLabel = activeVideo?.language
    ? ISO_TO_LANGUAGE[activeVideo.language.toLowerCase()] ||
      activeVideo.language.toUpperCase()
    : '';
  const dateLabel = formatPublishedDate(activeVideo?.publishedAt);
  const metaParts = [typeLabel, langLabel, dateLabel].filter(Boolean);
  const trailerMetaText = metaParts.join(' · ');

  const normalizedVideoName = (activeVideo?.name || '').trim().toLowerCase();
  const showDistinctVideoTitle = Boolean(
    normalizedVideoName &&
      normalizedVideoName !== typeLabel.toLowerCase() &&
      ![
        'official trailer',
        'trailer',
        'official teaser',
        'teaser',
        'clip',
        'featurette',
      ].includes(normalizedVideoName),
  );

  const movieYear = year
    ? String(year).match(/\b(19|20)\d{2}\b/)?.[0] || year
    : '';
  const headerSubtitle =
    [langLabel, movieYear].filter(Boolean).join(' · ') || 'Trailer';

  // Live Download CTA label
  let primaryCtaTitle = 'Open movie details';
  if (primaryCtaMode === 'download') {
    if (
      activeDownload &&
      (activeDownload.status === 'downloading' ||
        activeDownload.status === 'pending')
    ) {
      primaryCtaTitle = `Downloading ${Math.round(activeDownload.progress)}%`;
    } else if (activeDownload && activeDownload.status === 'completed') {
      primaryCtaTitle = 'Downloaded';
    } else {
      primaryCtaTitle = 'Download movie';
    }
  }

  const embedHtml = hasValidKey
    ? `
    <!DOCTYPE html>
    <html>
    <head>
      <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover">
      <meta name="referrer" content="strict-origin-when-cross-origin" />
      <style>
        * { margin: 0; padding: 0; box-sizing: border-box; background-color: #000000; }
        html, body, #player, iframe { margin: 0; padding: 0; width: 100%; height: 100%; background: #000000; border: none; overflow: hidden; }
        body { display: flex; align-items: center; justify-content: center; }
      </style>
    </head>
    <body>
      <div id="player"></div>
      <script src="https://www.youtube.com/iframe_api"></script>
      <script>
        function postMsg(payload) {
          try {
            if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
              window.ReactNativeWebView.postMessage(JSON.stringify(payload));
            }
          } catch (e) {}
        }
        window.playerCmd = function(cmd, arg) {
          var p = window.ytPlayer;
          if (!p) return;
          if (cmd === 'pause' && p.pauseVideo) p.pauseVideo();
          else if (cmd === 'setPlaybackRate' && p.setPlaybackRate) p.setPlaybackRate(arg);
        };
        var resizeKickTimer = null;
        function scheduleResizeKick() {
          if (resizeKickTimer) clearTimeout(resizeKickTimer);
          resizeKickTimer = setTimeout(function() {
            window.dispatchEvent(new Event('resize'));
          }, 180);
        }
        window.addEventListener('orientationchange', scheduleResizeKick);
        function onFullscreenEvent() {
          var isFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
          postMsg({ type: 'fullscreenChange', isFullscreen: isFs });
          scheduleResizeKick();
        }
        document.addEventListener('fullscreenchange', onFullscreenEvent);
        document.addEventListener('webkitfullscreenchange', onFullscreenEvent);
        function onYouTubeIframeAPIReady() {
          try {
            window.ytPlayer = new YT.Player('player', {
              host: 'https://www.youtube-nocookie.com',
              videoId: '${activeKey}',
              playerVars: {
                autoplay: 1,
                playsinline: 1,
                controls: 1,
                rel: 0,
                fs: 1,
                iv_load_policy: 3,
                cc_load_policy: 0,
                enablejsapi: 1,
                origin: 'https://www.youtube-nocookie.com'
              },
              events: {
                onReady: function() {
                  postMsg({ type: 'ready' });
                },
                onStateChange: function(e) {
                  postMsg({ type: 'stateChange', playerState: e && e.data });
                },
                onPlaybackRateChange: function(e) {
                  postMsg({ type: 'rateChange', playbackRate: e && e.data });
                },
                onError: function(event) {
                  postMsg({ type: 'error', code: event && event.data });
                }
              }
            });
          } catch (err) {
            postMsg({ type: 'error', code: -1 });
          }
        }
      </script>
    </body>
    </html>
  `
    : '';

  const showReadMoreToggle = Boolean(storyline && storyline.length > 140);

  return (
    <Modal
      visible={visible}
      animationType="fade"
      statusBarTranslucent={true}
      {...(Platform.OS === 'android' ? {navigationBarTranslucent: false} : {})}
      supportedOrientations={['portrait', 'landscape']}
      transparent={false}
      onRequestClose={handleBackPress}>
      <StatusBar
        barStyle="light-content"
        backgroundColor={isFullScreen ? colors.black : colors.bgApp}
        translucent={true}
        hidden={statusBarHidden}
        animated={true}
      />
      <SafeAreaView
        style={[
          styles.container,
          isFullScreen && styles.containerFullscreen,
          !isFullScreen &&
            Platform.OS === 'android' && {
              paddingTop: StatusBar.currentHeight || 24,
            },
        ]}>
        {/* Header (YouTube's default fullscreen button handles fullscreen) */}
        {!isFullScreen && (
          <View style={styles.header}>
            <TouchableOpacity
              style={styles.headerIconBtn}
              hitSlop={{top: 4, bottom: 4, left: 4, right: 4}}
              onPress={handleClose}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Close trailer">
              <Icon name="chevron-back" size={20} color={colors.textPrimary} />
            </TouchableOpacity>

            <View style={styles.headerTitleWrapper}>
              <Text style={styles.headerMovieTitle} numberOfLines={1}>
                {formatDisplayTitle(movieTitle)}
              </Text>
              <Text style={styles.headerSubtitle} numberOfLines={1}>
                {headerSubtitle}
              </Text>
            </View>

            <View style={styles.headerRightActions}>
              <TouchableOpacity
                style={styles.headerIconBtn}
                hitSlop={{top: 4, bottom: 4, left: 4, right: 4}}
                onPress={() => setIsSettingsVisible(true)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="Trailer options">
                <Icon
                  name="options-outline"
                  size={18}
                  color={colors.textPrimary}
                />
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* Video Player Stage */}
        <View
          onStartShouldSetResponderCapture={() => {
            if (isLandscape && !isNativeFullscreen) {
              handlePlayerTapPeek();
            }
            return false;
          }}
          onLayout={e => {
            const {width: w, height: h} = e.nativeEvent.layout;
            setStageSize(prev =>
              prev.width === w && prev.height === h ? prev : {width: w, height: h},
            );
          }}
          style={[
            styles.playerContainer,
            isFullScreen && styles.playerExpanded,
          ]}>
          <View
            style={stageFitStyle}
            onLayout={e => {
              const {width: fw, height: fh} = e.nativeEvent.layout;
              setFrameSize(prev =>
                prev.width === fw && prev.height === fh
                  ? prev
                  : {width: fw, height: fh},
              );
            }}>
            {hasValidKey && !playerError ? (
              <WebView
                key={`${activeKey}-${retryNonce}`}
                ref={webViewRef}
                style={styles.webView}
                source={{
                  html: embedHtml,
                  baseUrl: 'https://www.youtube-nocookie.com',
                }}
                javaScriptEnabled={true}
                domStorageEnabled={true}
                allowsInlineMediaPlayback={true}
                allowsFullscreenVideo={true}
                mediaPlaybackRequiresUserAction={false}
                setSupportMultipleWindows={false}
                scrollEnabled={false}
                bounces={false}
                originWhitelist={['https://*', 'about:blank', 'data:*']}
                onMessage={event => {
                  try {
                    const data = JSON.parse(event.nativeEvent.data);
                    if (data.type === 'ready') {
                      setIsPlayerLoading(false);
                      setPlayerError(null);
                      setControlsVisible(true);
                    } else if (data.type === 'stateChange') {
                      if (typeof data.playerState === 'number') {
                        setPlayerState(data.playerState);
                        if (data.playerState === 1) {
                          setControlsVisible(true);
                          scheduleControlsAutoHide(1);
                          if (Platform.OS === 'android') {
                            NativeModules.OrientationModule?.setTrailerPlaying?.(
                              true,
                            );
                          }
                        } else if (
                          data.playerState === 2 ||
                          data.playerState === 0 ||
                          data.playerState === 3
                        ) {
                          setControlsVisible(true);
                          scheduleControlsAutoHide(data.playerState);
                          if (Platform.OS === 'android') {
                            NativeModules.OrientationModule?.setTrailerPlaying?.(
                              false,
                            );
                          }
                        }
                      }
                    } else if (data.type === 'fullscreenChange') {
                      const entering = Boolean(data.isFullscreen);
                      setStatusBarHidden(entering);
                      if (entering) {
                        lockedOrientationRef.current = null;
                        setIsRotationLocked(false);
                        if (Platform.OS === 'android') {
                          NativeModules.OrientationModule?.setImmersiveMode?.(
                            true,
                          );
                          if (
                            NativeModules.OrientationModule?.enableAutoOrientation
                          ) {
                            NativeModules.OrientationModule.enableAutoOrientation();
                          } else {
                            NativeModules.OrientationModule?.unlockOrientation?.();
                          }
                        }
                      } else {
                        lockedOrientationRef.current = null;
                        setIsRotationLocked(false);
                        if (Platform.OS === 'android') {
                          NativeModules.OrientationModule?.setImmersiveMode?.(
                            false,
                          );
                          NativeModules.OrientationModule?.lockToPortrait?.();
                        }
                      }
                    } else if (data.type === 'rateChange') {
                      if (typeof data.playbackRate === 'number') {
                        setPlaybackRate(data.playbackRate);
                      }
                    } else if (data.type === 'error') {
                      const errorCode = Number(data.code);
                      if (
                        activeKey &&
                        (errorCode === 2 || errorCode === 5) &&
                        !retriedTransientRef.current.has(activeKey)
                      ) {
                        retriedTransientRef.current.add(activeKey);
                        setPlayerError(null);
                        setIsPlayerLoading(true);
                        setRetryNonce(n => n + 1);
                        return;
                      }

                      if (
                        ![2, 5, 100, 101, 150, 153].includes(errorCode)
                      ) {
                        console.warn(
                          '[TrailerPlayerModal] Unknown YouTube player error code:',
                          errorCode,
                        );
                      }

                      if (activeKey) {
                        triedKeysRef.current.add(activeKey);
                      }
                      const nextVideo = videoList.find(
                        v => !triedKeysRef.current.has(v.key),
                      );
                      if (nextVideo) {
                        setActiveKey(nextVideo.key);
                        setPlayerError(null);
                        setIsPlayerLoading(true);
                        setRetryNonce(n => n + 1);
                        return;
                      }

                      setIsPlayerLoading(false);
                      setPlayerError(
                        errorCode === 101 ||
                          errorCode === 150 ||
                          errorCode === 153
                          ? 'Embedding is disabled for this trailer by the uploader.'
                          : errorCode === 100
                            ? 'This trailer is unavailable or has been removed.'
                            : errorCode === 2 || errorCode === 5
                              ? 'Temporary playback error. Tap Retry or open on YouTube.'
                              : 'This trailer cannot be played inside the app.',
                      );
                    }
                  } catch {
                    // ignore non-JSON messages
                  }
                }}
                onError={() => {
                  setIsPlayerLoading(false);
                  setPlayerError(
                    'Unable to load trailer. Check your connection or open on YouTube.',
                  );
                }}
                onHttpError={() => {
                  setIsPlayerLoading(false);
                  setPlayerError(
                    'Trailer failed to load. Try again or open on YouTube.',
                  );
                }}
                onShouldStartLoadWithRequest={request =>
                  handleWebViewNavigationRequest(request, handleOpenExternalUrl)
                }
              />
            ) : (
              <View style={styles.playerErrorCard}>
                <Icon
                  name="alert-circle-outline"
                  size={28}
                  color={colors.textMutedAccessible}
                />
                <Text style={styles.playerErrorText}>
                  {playerError || 'Trailer playback unavailable here.'}
                </Text>
                <View style={styles.playerErrorActions}>
                  {hasValidKey && (
                    <AppButton
                      title="Retry"
                      onPress={handleRetry}
                      variant="secondary"
                      size="sm"
                      accessibilityLabel="Retry loading trailer"
                    />
                  )}
                  {activeKey && (
                    <AppButton
                      title="Open on YouTube"
                      onPress={handleOpenOnYouTube}
                      variant="primary"
                      size="sm"
                      accessibilityLabel="Open trailer on YouTube"
                    />
                  )}
                </View>
              </View>
            )}

            {/* Transparent YouTube-style Rotation Lock/Unlock Button (ONLY on Screen 3 inline Landscape; hidden on Screen 1 & native fs:1) */}
            {isLandscape &&
              !isNativeFullscreen &&
              !playerError &&
              !isPlayerLoading && (
              <Animated.View
                pointerEvents={controlsVisible ? 'box-none' : 'none'}
                style={[
                  styles.orientationOverlay,
                  {
                    right: lockPillLayout.right,
                    bottom: lockPillLayout.bottom,
                    opacity: controlsOpacityAnim,
                  },
                ]}>
                <TouchableOpacity
                  style={[
                    styles.transparentLockBtn,
                    {
                      width: lockPillLayout.pillSize,
                      height: lockPillLayout.pillSize,
                      borderRadius: lockPillLayout.pillSize / 2,
                    },
                    isRotationLocked && styles.transparentLockBtnLocked,
                  ]}
                  hitSlop={{top: 6, bottom: 0, left: 6, right: 6}}
                  onPress={handleToggleRotationLock}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={
                    isRotationLocked ? 'Unlock rotation' : 'Lock rotation'
                  }>
                  <Icon
                    name={
                      isRotationLocked ? 'lock-closed' : 'lock-open-outline'
                    }
                    size={18}
                    color={
                      isRotationLocked
                        ? '#C4B5FD'
                        : 'rgba(255, 255, 255, 0.95)'
                    }
                  />
                </TouchableOpacity>
              </Animated.View>
            )}
          </View>

          {isPlayerLoading && !playerError && (
            <View pointerEvents="none" style={styles.playerSkeletonOverlay}>
              <SkeletonProvider
                mode="pulse"
                accessibilityLabel="Loading trailer"
                style={styles.playerSkeletonFill}>
                <SkeletonBone width="100%" height="100%" borderRadius={0} />
              </SkeletonProvider>
            </View>
          )}

          {/* Speed Change Toast Badge */}
          {speedToastText && (
            <View pointerEvents="none" style={styles.speedToastBadge}>
              <Text style={styles.speedToastText}>{speedToastText}</Text>
            </View>
          )}
        </View>

        {/* Portrait Details Section (kept mounted with display: 'none' in fullscreen to prevent thumbnail flash) */}
        <ScrollView
          style={[
            styles.detailsScrollView,
            isFullScreen && styles.hiddenPortraitScroll,
          ]}
          contentContainerStyle={styles.detailsContent}
          showsVerticalScrollIndicator={false}>
            {/* Honest Trailer Metadata Strip */}
            <View style={styles.metaStrip}>
              {showDistinctVideoTitle && activeVideo?.name ? (
                <Text style={styles.videoTitleText} numberOfLines={2}>
                  {activeVideo.name}
                </Text>
              ) : null}
              <Text style={styles.trailerMetaText}>{trailerMetaText}</Text>
            </View>

            {/* Primary #7C3AED CTA (HomeScreen -> Open movie details; hide Download button on trailer page) */}
            {onDownloadPress && primaryCtaMode !== 'download' && (
              <AppButton
                title={primaryCtaTitle}
                onPress={onDownloadPress}
                variant="primary"
                size="lg"
                style={styles.primaryCtaBtn}
                textStyle={styles.tabularText}
                accessibilityLabel={primaryCtaTitle}
              />
            )}

            {/* Borderless Action Row (matches MovieActionButtons UI) */}
            <View style={styles.actionButtonsRow}>
              <TouchableOpacity
                style={styles.actionBtn}
                hitSlop={{top: 4, bottom: 4, left: 4, right: 4}}
                onPress={onWatchlistPress}
                disabled={!onWatchlistPress}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={
                  isWatchlisted ? 'Remove from watchlist' : 'Add to watchlist'
                }>
                <Icon
                  name={isWatchlisted ? 'bookmark' : 'bookmark-outline'}
                  size={20}
                  color={
                    isWatchlisted ? colors.accentPrimary : colors.textPrimary
                  }
                  style={styles.actionIconSpacing}
                />
                <Text
                  style={[
                    styles.actionLabel,
                    isWatchlisted && styles.actionLabelActive,
                  ]}>
                  Watchlist
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.actionBtn}
                hitSlop={{top: 4, bottom: 4, left: 4, right: 4}}
                onPress={handleOpenOnYouTube}
                disabled={!activeKey}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="Open trailer on YouTube">
                <Icon
                  name="logo-youtube"
                  size={20}
                  color={colors.textPrimary}
                  style={styles.actionIconSpacing}
                />
                <Text style={styles.actionLabel}>YouTube</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.actionBtn}
                hitSlop={{top: 4, bottom: 4, left: 4, right: 4}}
                onPress={handleShare}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="Share trailer">
                <Icon
                  name="share-social-outline"
                  size={20}
                  color={colors.textPrimary}
                  style={styles.actionIconSpacing}
                />
                <Text style={styles.actionLabel}>Share</Text>
              </TouchableOpacity>
            </View>

            {/* Collapsible Storyline */}
            {storyline ? (
              <View style={styles.storylineSection}>
                <Text style={styles.sectionHeading}>Storyline</Text>
                <Text
                  style={styles.storylineText}
                  numberOfLines={isStorylineExpanded ? undefined : 3}>
                  {storyline}
                </Text>
                {showReadMoreToggle && (
                  <TouchableOpacity
                    style={styles.readMoreBtn}
                    onPress={() => setIsStorylineExpanded(prev => !prev)}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityLabel={
                      isStorylineExpanded
                        ? 'Collapse storyline'
                        : 'Expand storyline'
                    }>
                    <Text style={styles.readMoreText}>
                      {isStorylineExpanded ? 'Read less' : 'Read more'}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            ) : null}

            {/* More Videos Switcher */}
            {videoList.length > 1 && (
              <View style={styles.moreVideosSection}>
                <Text style={styles.sectionHeading}>More Videos</Text>
                <View style={styles.moreVideosList}>
                  {videoList.map(item => {
                    const isActive = item.key === activeKey;
                    const itemLang = item.language
                      ? ISO_TO_LANGUAGE[item.language.toLowerCase()] ||
                        item.language.toUpperCase()
                      : '';
                    const itemDate = formatPublishedDate(item.publishedAt);
                    const itemSubMeta = [itemLang, itemDate]
                      .filter(Boolean)
                      .join(' · ');
                    return (
                      <TouchableOpacity
                        key={item.key}
                        style={[
                          styles.videoThumbCard,
                          isActive && styles.videoThumbCardActive,
                        ]}
                        onPress={() => handleSelectVideo(item.key)}
                        activeOpacity={0.8}
                        accessibilityRole="button"
                        accessibilityLabel={`Play ${item.name}`}>
                        <View style={styles.videoThumbImageWrap}>
                          <VideoThumbImage
                            videoKey={item.key}
                            title={item.name}
                          />
                          <View style={styles.videoThumbBadge}>
                            <Text style={styles.videoThumbBadgeText}>
                              {item.type || 'Trailer'}
                            </Text>
                          </View>
                        </View>
                        <View style={styles.videoThumbFooter}>
                          <Text
                            style={[
                              styles.videoThumbTitle,
                              isActive && styles.videoThumbTitleActive,
                            ]}
                            numberOfLines={2}>
                            {item.name}
                          </Text>
                          <View style={styles.videoThumbMetaRow}>
                            {item.official ? (
                              <View style={styles.videoOfficialPill}>
                                <Text style={styles.videoOfficialPillText}>
                                  Official
                                </Text>
                              </View>
                            ) : null}
                            {itemSubMeta ? (
                              <Text
                                style={styles.videoThumbSubMeta}
                                numberOfLines={1}>
                                {itemSubMeta}
                              </Text>
                            ) : null}
                          </View>
                        </View>
                        {isActive ? (
                          <Icon
                            name="play-circle"
                            size={20}
                            color={colors.accentPrimary}
                            style={styles.videoActiveIcon}
                          />
                        ) : null}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            )}
        </ScrollView>

        <TrailerSettingsSheet
          ref={sheetRef}
          visible={isSettingsVisible}
          onClose={() => setIsSettingsVisible(false)}
          videos={videoList}
          activeKey={activeKey}
          onSelectVideo={handleSelectVideo}
          onOpenOnYouTube={handleOpenOnYouTube}
          playbackRate={playbackRate}
          onSelectRate={handleSelectSpeed}
          showSpeed={false}
          isLandscape={isLandscape}
        />
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bgApp,
  },
  containerFullscreen: {
    backgroundColor: colors.black,
    padding: 0,
    margin: 0,
  },
  header: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
  },
  headerRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerIconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitleWrapper: {
    flex: 1,
    paddingHorizontal: 12,
  },
  headerMovieTitle: {
    ...typography.tokens.cardTitle,
    color: colors.textPrimary,
  },
  headerSubtitle: {
    ...typography.tokens.storageStrip,
    color: colors.textMutedAccessible,
    marginTop: 1,
  },
  playerContainer: {
    width: '100%',
    minHeight: 200,
    aspectRatio: 16 / 9,
    backgroundColor: colors.black,
    overflow: 'hidden',
    position: 'relative',
  },
  playerExpanded: {
    flex: 1,
    width: '100%',
    minHeight: 200,
    aspectRatio: undefined,
    borderTopWidth: 0,
    borderBottomWidth: 0,
    padding: 0,
    margin: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.black,
  },
  playerFlexFill: {
    flex: 1,
    width: '100%',
  },
  playerCentered16x9: {
    width: '100%',
    aspectRatio: 16 / 9,
  },
  webView: {
    flex: 1,
    backgroundColor: colors.black,
  },
  fullscreenTopBar: {
    height: 46,
    backgroundColor: colors.black,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  fullscreenTitleWrap: {
    flex: 1,
  },
  fullscreenTitle: {
    ...typography.tokens.metaMedium,
    color: colors.textPrimary,
  },
  fullscreenRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  landscapePillBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(16, 18, 23, 0.72)',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orientationOverlay: {
    position: 'absolute',
    zIndex: 8,
  },
  transparentLockBtn: {
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  transparentLockBtnLocked: {
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
  },
  speedToastBadge: {
    position: 'absolute',
    top: '45%',
    alignSelf: 'center',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: radius.round,
    backgroundColor: 'rgba(16, 18, 23, 0.86)',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    zIndex: 9,
  },
  speedToastText: {
    ...typography.tokens.metaMedium,
    color: colors.textPrimary,
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
  },
  playerSkeletonOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: colors.bgSurface,
    zIndex: 10,
    elevation: 10,
  },
  playerSkeletonFill: {
    flex: 1,
  },
  playerErrorCard: {
    flex: 1,
    backgroundColor: colors.bgSurface,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.statusErrorBorder,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    gap: 12,
  },
  playerErrorText: {
    ...typography.tokens.meta,
    color: colors.textMeta,
    textAlign: 'center',
  },
  playerErrorActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  detailsScrollView: {
    flex: 1,
  },
  hiddenPortraitScroll: {
    display: 'none',
  },
  detailsContent: {
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 36,
  },
  metaStrip: {
    marginBottom: 14,
  },
  videoTitleText: {
    ...typography.tokens.cardTitle,
    color: colors.textPrimary,
    marginBottom: 4,
  },
  trailerMetaText: {
    ...typography.tokens.meta,
    color: colors.textMutedAccessible,
  },
  primaryCtaBtn: {
    marginBottom: 14,
  },
  tabularText: {
    fontVariant: ['tabular-nums'],
  },
  actionButtonsRow: {
    flexDirection: 'row',
    gap: 8,
    marginVertical: 4,
  },
  actionBtn: {
    flex: 1,
    height: 52,
    borderRadius: radius.cardControl,
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
    borderWidth: 0,
  },
  actionIconSpacing: {
    marginBottom: 4,
  },
  actionLabel: {
    ...typography.tokens.microBadge,
    fontSize: 11,
    color: colors.textPrimary,
    includeFontPadding: false,
  },
  actionLabelActive: {
    color: colors.accentPrimary,
  },
  storylineSection: {
    marginTop: 18,
  },
  sectionHeading: {
    ...typography.tokens.sectionLabel,
    textTransform: 'capitalize',
    color: colors.textMutedAccessible,
    marginBottom: 8,
  },
  storylineText: {
    ...typography.tokens.body,
    color: colors.textMeta,
  },
  readMoreBtn: {
    alignSelf: 'flex-start',
    paddingVertical: 12,
    minHeight: 48,
    justifyContent: 'center',
  },
  readMoreText: {
    ...typography.tokens.metaMedium,
    color: colors.accentPrimary,
    includeFontPadding: false,
  },
  moreVideosSection: {
    marginTop: 18,
  },
  moreVideosList: {
    gap: 10,
  },
  videoThumbCard: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    padding: 8,
    gap: 12,
    borderRadius: radius.md,
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  videoThumbCardActive: {
    borderColor: colors.accentPrimary,
    backgroundColor: colors.bgSurfaceHover,
  },
  videoThumbImageWrap: {
    width: 128,
    aspectRatio: 16 / 9,
    borderRadius: radius.sm,
    backgroundColor: colors.bgSurfaceHover,
    overflow: 'hidden',
    position: 'relative',
  },
  videoThumbImage: {
    width: '100%',
    height: '100%',
  },
  videoThumbFallback: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.bgSurfaceHover,
  },
  videoThumbBadge: {
    position: 'absolute',
    top: 5,
    left: 5,
    backgroundColor: colors.scrimDark,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.xs,
  },
  videoThumbBadgeText: {
    ...typography.tokens.microBadge,
    color: colors.textPrimary,
    includeFontPadding: false,
  },
  videoThumbFooter: {
    flex: 1,
    justifyContent: 'center',
    gap: 5,
  },
  videoThumbTitle: {
    ...typography.tokens.metaMedium,
    color: colors.textMeta,
    includeFontPadding: false,
  },
  videoThumbTitleActive: {
    color: colors.textPrimary,
  },
  videoThumbMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  videoOfficialPill: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radius.xs,
    backgroundColor: 'rgba(139, 92, 246, 0.16)',
  },
  videoOfficialPillText: {
    ...typography.tokens.microBadge,
    color: colors.accentPrimary,
    includeFontPadding: false,
  },
  videoThumbSubMeta: {
    ...typography.tokens.storageStrip,
    color: colors.textMutedAccessible,
    flexShrink: 1,
    includeFontPadding: false,
  },
  videoActiveIcon: {
    marginRight: 2,
  },
});
