import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  DeviceEventEmitter,
  GestureResponderEvent,
  Linking,
  Modal,
  NativeModules,
  PanResponder,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import Video, {
  OnLoadData,
  OnProgressData,
  SelectedTrack,
  SelectedTrackType,
  VideoRef,
  ViewType,
} from 'react-native-video';
import Icon from 'react-native-vector-icons/Ionicons';
import {colors, radius, typography} from '../../theme';
import {DownloadLink} from '../../data/models';
import {StreamQualityOption} from '../movie/MovieDownloads';
import {
  clampZoomScale,
  computeVideoFrameStyle,
  MovieRatioSheet,
  RatioMode,
} from './MovieRatioSheet';

const {OrientationModule, DeviceControlModule} = NativeModules;

export interface StreamTrackInfo {
  index: number;
  title?: string;
  language?: string;
}

export interface MovieStreamModalProps {
  visible: boolean;
  streamUrl: string | null;
  title: string;
  subtitle?: string;
  qualityOptions?: StreamQualityOption[];
  selectedQualityUrl?: string | null;
  selectedSourceLink?: DownloadLink;
  onSelectQuality?: (link: DownloadLink) => void;
  qualitySwitchFailedNonce?: number;
  onPlaybackTimeChange?: (seconds: number) => void;
  onQualitySwitchRollback?: (fallback: {
    url: string;
    subtitle?: string;
    sourceLink?: DownloadLink;
  }) => void;
  isResolvingStream?: boolean;
  resolvingStatusText?: string | null;
  prepError?: string | null;
  blockedBrowserUrl?: string | null;
  onRetryPrep?: () => void;
  onOpenExternal?: () => void;
  onClose: () => void;
}

const SPEED_OPTIONS = [0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0];
const SLEEP_OPTIONS: {label: string; minutes: number | 'end' | null}[] = [
  {label: 'Off', minutes: null},
  {label: '15 min', minutes: 15},
  {label: '30 min', minutes: 30},
  {label: '60 min', minutes: 60},
  {label: 'End of video', minutes: 'end'},
];

type ActivePopup =
  | 'settings'
  | 'quality'
  | 'audio'
  | 'subtitles'
  | 'speed'
  | 'sleep'
  | null;

type HudState =
  | {type: 'brightness'; value: number}
  | {type: 'volume'; value: number}
  | {type: 'seek'; targetTime: number; delta: number}
  | {type: 'zoom'; percent: number}
  | null;

export function isGestureInDeadZone(
  x: number,
  y: number,
  screenW: number,
  screenH: number,
  isLocked: boolean,
): boolean {
  if (isLocked) {
    return true;
  }
  if (x < 36 || x > screenW - 36) {
    return true;
  }
  if (y < 64 || y > screenH - 88) {
    return true;
  }
  return false;
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return '00:00';
  }
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatClock(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

export function cleanStreamTitle(rawTitle: string): string {
  if (!rawTitle) {
    return 'Movie Stream';
  }
  const cleaned = rawTitle
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(
      /\b(DS4K|4K|2160p|1080p|720p|480p|360p|WEB-DL|WEBRip|HDRip|BluRay|BDRip|DVDRip|HDTC|HDCam|PreDVD|CAMRip|x264|x265|HEVC|H\.?264|H\.?265|10bit|8bit|DDP?5\.1|DD5\.1|AAC|AC3|DTS|ESub|ESubs|HC|Dual\s*Audio|Multi\s*Audio|Full\s*Movie|Full\s*Series|Web\s*Series|Hindi|English|Tamil|Telugu|ORG|HQ)\b/gi,
      ' ',
    )
    .replace(/\(\s*\)/g, ' ')
    .replace(/[|_+]+/g, ' ')
    .replace(/\s*[&,-]\s*$/g, '')
    .replace(/\s+&\s+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return cleaned || rawTitle.trim();
}

export function extractQualityBadge(
  subtitle?: string,
  rawTitle?: string,
): string | null {
  const source = `${subtitle || ''} ${rawTitle || ''}`;
  const match = source.match(/\b(2160p|4K|1080p|720p|480p|360p)\b/i);
  if (!match) {
    return null;
  }
  const val = match[1].toLowerCase();
  return val === '2160p' || val === '4k' ? '4K' : val;
}

export const MovieStreamModal: React.FC<MovieStreamModalProps> = ({
  visible,
  streamUrl,
  title,
  subtitle,
  qualityOptions = [],
  selectedQualityUrl = null,
  selectedSourceLink,
  onSelectQuality,
  qualitySwitchFailedNonce = 0,
  onPlaybackTimeChange,
  onQualitySwitchRollback,
  isResolvingStream = false,
  resolvingStatusText = null,
  prepError = null,
  blockedBrowserUrl = null,
  onRetryPrep,
  onOpenExternal,
  onClose,
}) => {
  const {width: winW, height: winH} = useWindowDimensions();
  const [rootSize, setRootSize] = useState({width: 0, height: 0});
  const stageW = rootSize.width > 0 ? rootSize.width : winW;
  const stageH = rootSize.height > 0 ? rootSize.height : winH;
  const videoRef = useRef<VideoRef>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const immersiveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sleepTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrubberWidthRef = useRef<number>(1);
  const seekLockUntilRef = useRef<number>(0);
  const lastRequestedSeekRef = useRef<number>(0);
  const seekNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevStreamRef = useRef<{
    url: string;
    subtitle?: string;
    sourceLink?: DownloadLink;
  } | null>(null);
  const rollbackTargetRef = useRef<{
    url: string;
    subtitle?: string;
    sourceLink?: DownloadLink;
    resumeTime: number;
  } | null>(null);
  const pendingResumeTimeRef = useRef<number | null>(null);
  const isRollingBackRef = useRef<boolean>(false);
  const switchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [paused, setPaused] = useState(false);
  const [isBuffering, setIsBuffering] = useState(true);
  const [isQualitySwitching, setIsQualitySwitching] = useState(false);
  const [isStreamSeekable, setIsStreamSeekable] = useState(true);
  const [seekNotice, setSeekNotice] = useState<string | null>(null);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [naturalSize, setNaturalSize] = useState({width: 0, height: 0});
  const [isSeeking, setIsSeeking] = useState(false);
  const [seekPreviewTime, setSeekPreviewTime] = useState(0);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [playbackRate, setPlaybackRate] = useState(1.0);
  const [isLongPressSpeed, setIsLongPressSpeed] = useState(false);
  const [ratioMode, setRatioMode] = useState<RatioMode>('fit');
  const [zoomScale, setZoomScale] = useState(1.0);
  const [isRatioVisible, setIsRatioVisible] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [loopEnabled, setLoopEnabled] = useState(false);
  const [sleepOption, setSleepOption] = useState<number | 'end' | null>(null);
  const [isInfoVisible, setIsInfoVisible] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [audioTracks, setAudioTracks] = useState<StreamTrackInfo[]>([]);
  const [selectedAudioIndex, setSelectedAudioIndex] = useState<number>(0);
  const [textTracks, setTextTracks] = useState<StreamTrackInfo[]>([]);
  const [selectedTextIndex, setSelectedTextIndex] = useState<number | null>(
    null,
  );
  const [activePopup, setActivePopup] = useState<ActivePopup>(null);
  const [hudState, setHudState] = useState<HudState>(null);
  const [doubleTapRipple, setDoubleTapRipple] = useState<{
    side: 'left' | 'right';
    delta: number;
  } | null>(null);
  const [clockText, setClockText] = useState(formatClock);

  const brightnessRef = useRef(0.5);
  const volumeRef = useRef(0.5);
  const lastTapRef = useRef<{time: number; side: 'left' | 'right' | 'center'}>({
    time: 0,
    side: 'center',
  });
  const rippleAccumRef = useRef(0);
  const rippleClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  // Latest state refs for PanResponder
  const stateRef = useRef({
    winW: stageW,
    winH: stageH,
    duration,
    currentTime,
    paused,
    isLocked,
    zoomScale,
    controlsVisible,
    activePopup,
    isRatioVisible,
    isStreamSeekable,
  });
  stateRef.current = {
    winW: stageW,
    winH: stageH,
    duration,
    currentTime,
    paused,
    isLocked,
    zoomScale,
    controlsVisible,
    activePopup,
    isRatioVisible,
    isStreamSeekable,
  };

  // Seeking capability is determined dynamically from ExoPlayer onSeek behavior
  useEffect(() => {
    setIsStreamSeekable(true);
    setSeekNotice(null);
    lastRequestedSeekRef.current = 0;
  }, [visible, streamUrl]);

  const displayTitle = useMemo(() => cleanStreamTitle(title), [title]);
  const qualityBadge = useMemo(
    () => extractQualityBadge(subtitle, title),
    [subtitle, title],
  );
  const activeQualityOption = useMemo(
    () =>
      qualityOptions.find(opt => opt.link.url === selectedQualityUrl) ||
      qualityOptions.find(opt => opt.resolution === qualityBadge) ||
      null,
    [qualityOptions, selectedQualityUrl, qualityBadge],
  );

  const videoFrame = useMemo(
    () =>
      computeVideoFrameStyle(
        stageW,
        stageH,
        naturalSize.width,
        naturalSize.height,
        ratioMode,
        zoomScale,
      ),
    [
      stageW,
      stageH,
      naturalSize.width,
      naturalSize.height,
      ratioMode,
      zoomScale,
    ],
  );

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const scheduleAutoHide = useCallback(() => {
    clearHideTimer();
    if (
      !paused &&
      !isSeeking &&
      !errorMessage &&
      !activePopup &&
      !isRatioVisible &&
      !isInfoVisible
    ) {
      hideTimerRef.current = setTimeout(() => {
        setControlsVisible(false);
      }, 3500);
    }
  }, [
    clearHideTimer,
    paused,
    isSeeking,
    errorMessage,
    activePopup,
    isRatioVisible,
    isInfoVisible,
  ]);

  const revealControls = useCallback(() => {
    setControlsVisible(true);
    scheduleAutoHide();
  }, [scheduleAutoHide]);

  const revealRef = useRef(revealControls);
  revealRef.current = revealControls;

  const showHud = useCallback((nextHud: HudState, autoClearMs = 900) => {
    if (hudTimerRef.current) {
      clearTimeout(hudTimerRef.current);
      hudTimerRef.current = null;
    }
    setHudState(nextHud);
    if (nextHud && autoClearMs > 0) {
      hudTimerRef.current = setTimeout(() => {
        setHudState(null);
      }, autoClearMs);
    }
  }, []);

  // Clock updater while visible
  useEffect(() => {
    if (!visible) {
      return;
    }
    setClockText(formatClock());
    const id = setInterval(() => {
      setClockText(formatClock());
    }, 30000);
    return () => clearInterval(id);
  }, [visible]);

  // Sleep timer
  useEffect(() => {
    if (sleepTimerRef.current) {
      clearTimeout(sleepTimerRef.current);
      sleepTimerRef.current = null;
    }
    if (!visible || !sleepOption || sleepOption === 'end') {
      return;
    }
    sleepTimerRef.current = setTimeout(() => {
      setPaused(true);
      setSleepOption(null);
      setControlsVisible(true);
    }, sleepOption * 60 * 1000);
    return () => {
      if (sleepTimerRef.current) {
        clearTimeout(sleepTimerRef.current);
        sleepTimerRef.current = null;
      }
    };
  }, [visible, sleepOption]);

  // Lifecycle, orientation, brightness/volume init, and headphone unplug
  useEffect(() => {
    if (immersiveTimerRef.current) {
      clearTimeout(immersiveTimerRef.current);
      immersiveTimerRef.current = null;
    }

    if (!visible) {
      clearHideTimer();
      setPaused(false);
      setIsBuffering(true);
      setDuration(0);
      setCurrentTime(0);
      setNaturalSize({width: 0, height: 0});
      setErrorMessage(null);
      setIsLocked(false);
      setIsLongPressSpeed(false);
      setRatioMode('fit');
      setZoomScale(1.0);
      setIsRatioVisible(false);
      setIsInfoVisible(false);
      setSleepOption(null);
      setLoopEnabled(false);
      setActivePopup(null);
      setHudState(null);
      setDoubleTapRipple(null);
      setAudioTracks([]);
      setSelectedAudioIndex(0);
      setTextTracks([]);
      setSelectedTextIndex(null);
      DeviceControlModule?.resetBrightness?.();
      DeviceControlModule?.setNoisyListenerEnabled?.(false);
      DeviceControlModule?.setMediaVolumeStream?.(false);
      OrientationModule?.unlockOrientation?.();
      OrientationModule?.setImmersiveMode?.(false);
      return;
    }

    setControlsVisible(true);
    DeviceControlModule?.getBrightness?.()
      ?.then((b: number) => {
        if (typeof b === 'number' && Number.isFinite(b)) {
          brightnessRef.current = b;
        }
      })
      ?.catch(() => {});
    DeviceControlModule?.getVolume?.()
      ?.then((v: number) => {
        if (typeof v === 'number' && Number.isFinite(v)) {
          volumeRef.current = v;
        }
      })
      ?.catch(() => {});
    DeviceControlModule?.setMediaVolumeStream?.(true);
    DeviceControlModule?.setNoisyListenerEnabled?.(true);

    const noisySub = DeviceEventEmitter.addListener(
      'onAudioBecomingNoisy',
      () => {
        setPaused(true);
        setControlsVisible(true);
      },
    );

    const isLandscape = stageW >= stageH;
    const rafId = requestAnimationFrame(() => {
      // Follow how the phone is held (system auto-rotate / portrait by default)
      OrientationModule?.unlockOrientation?.();
      OrientationModule?.setImmersiveMode?.(isLandscape);
    });
    immersiveTimerRef.current = setTimeout(() => {
      OrientationModule?.setImmersiveMode?.(isLandscape);
    }, 150);

    return () => {
      cancelAnimationFrame(rafId);
      noisySub.remove();
      clearHideTimer();
      if (immersiveTimerRef.current) {
        clearTimeout(immersiveTimerRef.current);
        immersiveTimerRef.current = null;
      }
    };
    // stageW/stageH are read only when opening to set initial immersive mode;
    // rotating during playback must not re-run brightness/volume/noisy setup or cleanup.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, clearHideTimer]);

  useEffect(() => {
    return () => {
      clearHideTimer();
      if (hudTimerRef.current) {
        clearTimeout(hudTimerRef.current);
      }
      if (tapTimerRef.current) {
        clearTimeout(tapTimerRef.current);
      }
      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current);
      }
      if (rippleClearTimerRef.current) {
        clearTimeout(rippleClearTimerRef.current);
      }
      if (sleepTimerRef.current) {
        clearTimeout(sleepTimerRef.current);
      }
      DeviceControlModule?.resetBrightness?.();
      DeviceControlModule?.setNoisyListenerEnabled?.(false);
      DeviceControlModule?.setMediaVolumeStream?.(false);
      OrientationModule?.unlockOrientation?.();
      OrientationModule?.setImmersiveMode?.(false);
    };
  }, [clearHideTimer]);

  useEffect(() => {
    scheduleAutoHide();
    return clearHideTimer;
  }, [
    paused,
    isSeeking,
    activePopup,
    isRatioVisible,
    isInfoVisible,
    scheduleAutoHide,
    clearHideTimer,
  ]);

  useEffect(() => {
    if (!visible) {
      return;
    }
    OrientationModule?.setImmersiveMode?.(stageW >= stageH);
  }, [visible, stageW, stageH]);

  useEffect(() => {
    if (!visible) {
      return;
    }
    const sub = AppState.addEventListener('change', nextState => {
      if (nextState !== 'active') {
        setPaused(true);
        setControlsVisible(true);
      }
    });
    return () => sub.remove();
  }, [visible]);

  const handleBackPress = useCallback(() => {
    if (isInfoVisible) {
      setIsInfoVisible(false);
      return true;
    }
    if (isRatioVisible) {
      setIsRatioVisible(false);
      return true;
    }
    if (activePopup) {
      setActivePopup(null);
      return true;
    }
    if (isLocked) {
      revealControls();
      return true;
    }
    if (stateRef.current.winW > stateRef.current.winH) {
      OrientationModule?.lockToPortrait?.();
      revealControls();
      return true;
    }
    onClose();
    return true;
  }, [
    isInfoVisible,
    isRatioVisible,
    activePopup,
    isLocked,
    revealControls,
    onClose,
  ]);

  useEffect(() => {
    if (!visible) {
      return;
    }
    const backSub = BackHandler.addEventListener(
      'hardwareBackPress',
      handleBackPress,
    );
    return () => backSub.remove();
  }, [visible, handleBackPress]);

  const handleLoad = useCallback((data: OnLoadData) => {
    if (switchTimeoutRef.current) {
      clearTimeout(switchTimeoutRef.current);
      switchTimeoutRef.current = null;
    }
    setIsBuffering(false);
    setIsQualitySwitching(false);
    const willResume = (pendingResumeTimeRef.current ?? 0) > 0;
    if (!willResume) {
      rollbackTargetRef.current = null;
    }
    setErrorMessage(null);
    setDuration(data.duration || 0);
    if (
      pendingResumeTimeRef.current !== null &&
      pendingResumeTimeRef.current > 0
    ) {
      const resumeTo = pendingResumeTimeRef.current;
      pendingResumeTimeRef.current = null;
      lastRequestedSeekRef.current = resumeTo;
      seekLockUntilRef.current = Date.now() + 900;
      videoRef.current?.seek(resumeTo);
      setCurrentTime(resumeTo);
    }
    if (data.naturalSize?.width && data.naturalSize?.height) {
      setNaturalSize({
        width: data.naturalSize.width,
        height: data.naturalSize.height,
      });
    }
    if (Array.isArray(data.audioTracks) && data.audioTracks.length > 0) {
      setAudioTracks(
        data.audioTracks.map((track, idx) => ({
          index: typeof track.index === 'number' ? track.index : idx,
          title: track.title,
          language: track.language,
        })),
      );
      setSelectedAudioIndex(0);
    }
    if (Array.isArray(data.textTracks) && data.textTracks.length > 0) {
      setTextTracks(
        data.textTracks.map((track, idx) => ({
          index: typeof track.index === 'number' ? track.index : idx,
          title: track.title,
          language: track.language,
        })),
      );
    }
  }, []);

  const showSeekNotice = useCallback((msg: string) => {
    setSeekNotice(msg);
    if (seekNoticeTimerRef.current) {
      clearTimeout(seekNoticeTimerRef.current);
    }
    seekNoticeTimerRef.current = setTimeout(() => {
      setSeekNotice(null);
    }, 2600);
  }, []);

  useEffect(() => {
    if (qualitySwitchFailedNonce > 0) {
      showSeekNotice("Couldn't change quality");
    }
  }, [qualitySwitchFailedNonce, showSeekNotice]);

  // Handle seamless quality swap: capture currentTime at the exact swap moment,
  // retain previous stream for rollback until the new quality starts playing, and guard with timeout.
  useEffect(() => {
    const clearSwitchTimer = () => {
      if (switchTimeoutRef.current) {
        clearTimeout(switchTimeoutRef.current);
        switchTimeoutRef.current = null;
      }
    };

    if (!visible || !streamUrl) {
      clearSwitchTimer();
      if (!visible) {
        prevStreamRef.current = null;
        rollbackTargetRef.current = null;
        pendingResumeTimeRef.current = null;
        isRollingBackRef.current = false;
        setIsQualitySwitching(false);
      }
      return;
    }

    const prev = prevStreamRef.current;
    if (prev && prev.url !== streamUrl) {
      clearSwitchTimer();
      const resumeAt = stateRef.current.currentTime || 0;
      if (isRollingBackRef.current) {
        isRollingBackRef.current = false;
        setIsQualitySwitching(true);
      } else {
        rollbackTargetRef.current ??= {
          ...prev,
          resumeTime: resumeAt,
        };
        pendingResumeTimeRef.current = resumeAt > 1 ? resumeAt : null;
        setIsQualitySwitching(true);
        switchTimeoutRef.current = setTimeout(() => {
          const fallback = rollbackTargetRef.current;
          if (fallback && onQualitySwitchRollback) {
            rollbackTargetRef.current = null;
            isRollingBackRef.current = true;
            pendingResumeTimeRef.current =
              fallback.resumeTime > 1 ? fallback.resumeTime : null;
            onQualitySwitchRollback(fallback);
          }
        }, 12000);
      }
    }

    prevStreamRef.current = {
      url: streamUrl,
      subtitle,
      sourceLink: selectedSourceLink,
    };
  }, [visible, streamUrl, subtitle, selectedSourceLink, onQualitySwitchRollback]);

  const commitSeek = useCallback(
    (targetSeconds: number) => {
      const dur = stateRef.current.duration || 0;
      const cur = stateRef.current.currentTime || 0;
      const clamped =
        dur > 0
          ? Math.max(0, Math.min(dur, targetSeconds))
          : Math.max(0, targetSeconds);

      if (!stateRef.current.isStreamSeekable) {
        // Allow short backward seeks within ExoPlayer's 60s back-buffer
        const isSafeBackSeek = clamped < cur && cur - clamped <= 55;
        if (!isSafeBackSeek) {
          showSeekNotice('Seeking not supported on this stream');
          return;
        }
      }

      lastRequestedSeekRef.current = clamped;
      seekLockUntilRef.current = Date.now() + 700;
      videoRef.current?.seek(clamped);
      setCurrentTime(clamped);
    },
    [showSeekNotice],
  );

  const handleProgress = useCallback(
    (data: OnProgressData) => {
      if (!isSeeking && Date.now() >= seekLockUntilRef.current) {
        setCurrentTime(data.currentTime);
        onPlaybackTimeChange?.(data.currentTime);
      }
    },
    [isSeeking, onPlaybackTimeChange],
  );

  const handleSeekBy = useCallback(
    (delta: number) => {
      const dur = stateRef.current.duration || 0;
      const cur = stateRef.current.currentTime || 0;
      const rawTarget = cur + delta;
      const target =
        dur > 0 ? Math.max(0, Math.min(dur, rawTarget)) : Math.max(0, rawTarget);
      commitSeek(target);
      revealControls();
    },
    [commitSeek, revealControls],
  );

  const handleToggleLock = useCallback(() => {
    setActivePopup(null);
    setIsRatioVisible(false);
    setIsLocked(prev => {
      const next = !prev;
      if (next) {
        if (OrientationModule?.lockCurrentOrientation) {
          OrientationModule.lockCurrentOrientation();
        } else if (stateRef.current.winW >= stateRef.current.winH) {
          OrientationModule?.lockToLandscape?.();
        } else {
          OrientationModule?.lockToPortrait?.();
        }
      } else {
        OrientationModule?.unlockOrientation?.();
      }
      return next;
    });
    revealControls();
  }, [revealControls]);

  const handleToggleRotate = useCallback(() => {
    if (isLocked) {
      return;
    }
    if (stateRef.current.winW >= stateRef.current.winH) {
      OrientationModule?.lockToPortrait?.();
    } else {
      OrientationModule?.lockToLandscape?.();
    }
    revealControls();
  }, [isLocked, revealControls]);

  // Stage Gesture Responder (brightness, volume, horizontal seek, pinch zoom, double-tap, long-press 2x)
  const gestureSessionRef = useRef<{
    mode: 'pending' | 'brightness' | 'volume' | 'seek' | 'pinch' | 'longpress' | 'ignored';
    startX: number;
    startY: number;
    startBrightness: number;
    startVolume: number;
    startSeekTime: number;
    seekTargetTime: number;
    pinchStartDist: number;
    pinchStartZoom: number;
  }>({
    mode: 'pending',
    startX: 0,
    startY: 0,
    startBrightness: 0.5,
    startVolume: 0.5,
    startSeekTime: 0,
    seekTargetTime: 0,
    pinchStartDist: 0,
    pinchStartZoom: 1,
  });

  const getTouchDistance = (evt: GestureResponderEvent): number => {
    const t = evt.nativeEvent.touches;
    if (!t || t.length < 2) {
      return 0;
    }
    const dx = t[0].pageX - t[1].pageX;
    const dy = t[0].pageY - t[1].pageY;
    return Math.sqrt(dx * dx + dy * dy);
  };

  const stagePanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: evt => {
        const {
          winW: w,
          winH: h,
          isLocked: locked,
          currentTime: curTime,
          zoomScale: z,
          activePopup: popup,
          isRatioVisible: ratioOpen,
        } = stateRef.current;

        if (popup || ratioOpen) {
          gestureSessionRef.current.mode = 'ignored';
          return;
        }

        const x = evt.nativeEvent.locationX;
        const y = evt.nativeEvent.locationY;
        const dead = isGestureInDeadZone(x, y, w, h, locked);

        if (longPressTimerRef.current) {
          clearTimeout(longPressTimerRef.current);
          longPressTimerRef.current = null;
        }

        gestureSessionRef.current = {
          mode: dead ? 'ignored' : 'pending',
          startX: x,
          startY: y,
          startBrightness: brightnessRef.current,
          startVolume: volumeRef.current,
          startSeekTime: curTime,
          seekTargetTime: curTime,
          pinchStartDist: getTouchDistance(evt),
          pinchStartZoom: z,
        };

        if (!dead && evt.nativeEvent.touches.length === 1) {
          longPressTimerRef.current = setTimeout(() => {
            if (
              gestureSessionRef.current.mode === 'pending' &&
              !stateRef.current.paused
            ) {
              gestureSessionRef.current.mode = 'longpress';
              setIsLongPressSpeed(true);
            }
          }, 480);
        }
      },
      onPanResponderMove: (evt, gestureState) => {
        const sess = gestureSessionRef.current;
        if (sess.mode === 'ignored') {
          return;
        }

        const touches = evt.nativeEvent.touches;
        if (touches && touches.length >= 2) {
          if (longPressTimerRef.current) {
            clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
          }
          const dist = getTouchDistance(evt);
          if (sess.mode !== 'pinch' || sess.pinchStartDist <= 0) {
            sess.mode = 'pinch';
            sess.pinchStartDist = dist;
            sess.pinchStartZoom = stateRef.current.zoomScale;
          } else if (dist > 0) {
            const nextZoom = clampZoomScale(
              sess.pinchStartZoom * (dist / sess.pinchStartDist),
            );
            setZoomScale(nextZoom);
            showHud({type: 'zoom', percent: Math.round(nextZoom * 100)}, 900);
          }
          return;
        }

        if (sess.mode === 'longpress') {
          return;
        }

        const {dx, dy} = gestureState;
        const absDx = Math.abs(dx);
        const absDy = Math.abs(dy);

        if (sess.mode === 'pending') {
          if (absDx < 12 && absDy < 12) {
            return;
          }
          if (longPressTimerRef.current) {
            clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
          }
          if (absDy >= absDx) {
            sess.mode =
              sess.startX < stateRef.current.winW * 0.5
                ? 'brightness'
                : 'volume';
          } else if (stateRef.current.duration > 0) {
            sess.mode = 'seek';
          } else {
            sess.mode = 'ignored';
            return;
          }
        }

        const dragRange = Math.max(160, stateRef.current.winH * 0.55);
        if (sess.mode === 'brightness') {
          const next = Math.max(
            0.01,
            Math.min(1.0, sess.startBrightness - dy / dragRange),
          );
          brightnessRef.current = next;
          DeviceControlModule?.setBrightness?.(next);
          showHud({type: 'brightness', value: next}, 900);
        } else if (sess.mode === 'volume') {
          const next = Math.max(
            0.0,
            Math.min(1.0, sess.startVolume - dy / dragRange),
          );
          volumeRef.current = next;
          DeviceControlModule?.setVolume?.(next);
          showHud({type: 'volume', value: next}, 900);
        } else if (sess.mode === 'seek') {
          const maxSpan = Math.min(180, Math.max(60, stateRef.current.duration * 0.25));
          const delta = (dx / Math.max(200, stateRef.current.winW * 0.7)) * maxSpan;
          const target = Math.max(
            0,
            Math.min(stateRef.current.duration, sess.startSeekTime + delta),
          );
          sess.seekTargetTime = target;
          showHud(
            {type: 'seek', targetTime: target, delta: target - sess.startSeekTime},
            900,
          );
        }
      },
      onPanResponderRelease: () => {
        if (longPressTimerRef.current) {
          clearTimeout(longPressTimerRef.current);
          longPressTimerRef.current = null;
        }
        const sess = gestureSessionRef.current;

        if (sess.mode === 'longpress') {
          setIsLongPressSpeed(false);
          return;
        }

        if (sess.mode === 'seek') {
          commitSeek(sess.seekTargetTime);
          return;
        }

        if (sess.mode === 'brightness' || sess.mode === 'volume' || sess.mode === 'pinch') {
          return;
        }

        if (stateRef.current.activePopup) {
          setActivePopup(null);
          return;
        }
        if (stateRef.current.isRatioVisible) {
          setIsRatioVisible(false);
          return;
        }

        // Locked tap -> toggle minimal Unlock pill
        if (stateRef.current.isLocked) {
          if (stateRef.current.controlsVisible) {
            setControlsVisible(false);
            clearHideTimer();
          } else {
            revealRef.current();
          }
          return;
        }

        // Single / double tap detection
        const now = Date.now();
        const w = stateRef.current.winW;
        const side: 'left' | 'right' | 'center' =
          sess.startX < w * 0.42
            ? 'left'
            : sess.startX > w * 0.58
              ? 'right'
              : 'center';

        if (
          side !== 'center' &&
          now - lastTapRef.current.time < 280 &&
          lastTapRef.current.side === side
        ) {
          if (tapTimerRef.current) {
            clearTimeout(tapTimerRef.current);
            tapTimerRef.current = null;
          }
          const step = side === 'left' ? -10 : 10;
          rippleAccumRef.current += step;
          handleSeekBy(step);
          setDoubleTapRipple({side, delta: rippleAccumRef.current});
          if (rippleClearTimerRef.current) {
            clearTimeout(rippleClearTimerRef.current);
          }
          rippleClearTimerRef.current = setTimeout(() => {
            rippleAccumRef.current = 0;
            setDoubleTapRipple(null);
          }, 700);
          lastTapRef.current = {time: now, side};
          return;
        }

        lastTapRef.current = {time: now, side};
        if (tapTimerRef.current) {
          clearTimeout(tapTimerRef.current);
        }
        tapTimerRef.current = setTimeout(() => {
          if (stateRef.current.controlsVisible) {
            setControlsVisible(false);
            clearHideTimer();
          } else {
            revealRef.current();
          }
        }, side === 'center' ? 0 : 220);
      },
      onPanResponderTerminate: () => {
        if (longPressTimerRef.current) {
          clearTimeout(longPressTimerRef.current);
          longPressTimerRef.current = null;
        }
        setIsLongPressSpeed(false);
      },
    }),
  ).current;

  const scrubberPanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => stateRef.current.duration > 0,
      onMoveShouldSetPanResponder: () => stateRef.current.duration > 0,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: evt => {
        setIsSeeking(true);
        const dur = stateRef.current.duration;
        const ratio = Math.max(
          0,
          Math.min(
            1,
            evt.nativeEvent.locationX / Math.max(1, scrubberWidthRef.current),
          ),
        );
        setSeekPreviewTime(ratio * dur);
      },
      onPanResponderMove: evt => {
        const dur = stateRef.current.duration;
        const ratio = Math.max(
          0,
          Math.min(
            1,
            evt.nativeEvent.locationX / Math.max(1, scrubberWidthRef.current),
          ),
        );
        setSeekPreviewTime(ratio * dur);
      },
      onPanResponderRelease: evt => {
        const dur = stateRef.current.duration;
        const ratio = Math.max(
          0,
          Math.min(
            1,
            evt.nativeEvent.locationX / Math.max(1, scrubberWidthRef.current),
          ),
        );
        const target = ratio * dur;
        commitSeek(target);
        setIsSeeking(false);
      },
      onPanResponderTerminate: evt => {
        const dur = stateRef.current.duration;
        const ratio = Math.max(
          0,
          Math.min(
            1,
            evt.nativeEvent.locationX / Math.max(1, scrubberWidthRef.current),
          ),
        );
        commitSeek(ratio * dur);
        setIsSeeking(false);
      },
    }),
  ).current;

  const isLoading =
    (isBuffering || (isResolvingStream && !streamUrl)) &&
    !errorMessage &&
    !prepError;

  const displayedTime = isSeeking ? seekPreviewTime : currentTime;
  const progressRatio =
    duration > 0 ? Math.max(0, Math.min(1, displayedTime / duration)) : 0;

  const selectedAudioTrack: SelectedTrack | undefined =
    audioTracks.length > 0
      ? {
          type: SelectedTrackType.INDEX,
          value: audioTracks[selectedAudioIndex]?.index ?? 0,
        }
      : undefined;

  const selectedTextTrack: SelectedTrack =
    selectedTextIndex !== null && textTracks[selectedTextIndex]
      ? {
          type: SelectedTrackType.INDEX,
          value: textTracks[selectedTextIndex].index,
        }
      : {type: SelectedTrackType.DISABLED};

  const activeRate = isLongPressSpeed ? 2.0 : playbackRate;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      {...(Platform.OS === 'android' ? {navigationBarTranslucent: true} : {})}
      supportedOrientations={['portrait', 'landscape']}
      onRequestClose={handleBackPress}>
      <StatusBar
        hidden={visible && stageW >= stageH}
        animated
        barStyle="light-content"
        translucent
        backgroundColor="transparent"
      />
      <View
        style={styles.root}
        onLayout={e => {
          const {width: w, height: h} = e.nativeEvent.layout;
          setRootSize(prev =>
            prev.width === w && prev.height === h ? prev : {width: w, height: h},
          );
        }}>
        {streamUrl && !errorMessage ? (
          <View
            style={[
              styles.videoFrameWrap,
              {
                width: videoFrame.width,
                height: videoFrame.height,
                transform: videoFrame.transform,
              },
            ]}>
            <Video
              key={`${streamUrl}-${retryNonce}`}
              ref={videoRef}
              source={{uri: streamUrl}}
              style={styles.video}
              viewType={ViewType.TEXTURE}
              resizeMode={videoFrame.resizeMode}
              paused={paused}
              rate={activeRate}
              repeat={loopEnabled}
              controls={false}
              preventsDisplaySleepDuringVideoPlayback={true}
              bufferConfig={{
                minBufferMs: 15000,
                maxBufferMs: 50000,
                bufferForPlaybackMs: 2500,
                bufferForPlaybackAfterRebufferMs: 5000,
                backBufferDurationMs: 30000,
              }}
              selectedAudioTrack={selectedAudioTrack}
              selectedTextTrack={selectedTextTrack}
              progressUpdateInterval={500}
              onLoadStart={() => setIsBuffering(true)}
              onLoad={handleLoad}
              onBuffer={e => setIsBuffering(Boolean(e.isBuffering))}
              onProgress={handleProgress}
              onSeek={e => {
                seekLockUntilRef.current = 0;
                const fallback = rollbackTargetRef.current;
                rollbackTargetRef.current = null;
                if (
                  fallback &&
                  onQualitySwitchRollback &&
                  lastRequestedSeekRef.current > 10 &&
                  e.currentTime < 1.5
                ) {
                  isRollingBackRef.current = true;
                  pendingResumeTimeRef.current = fallback.resumeTime;
                  onQualitySwitchRollback(fallback);
                  showSeekNotice("Couldn't change quality");
                  return;
                }
                if (
                  lastRequestedSeekRef.current > 10 &&
                  typeof e.currentTime === 'number' &&
                  e.currentTime < 1.5
                ) {
                  setIsStreamSeekable(false);
                  showSeekNotice('Seeking not supported on this stream');
                }
                if (
                  typeof e.currentTime === 'number' &&
                  !Number.isNaN(e.currentTime)
                ) {
                  setCurrentTime(e.currentTime);
                }
              }}
              onEnd={() => {
                if (sleepOption === 'end') {
                  setSleepOption(null);
                  setPaused(true);
                  setControlsVisible(true);
                  return;
                }
                if (!loopEnabled) {
                  setPaused(true);
                  setControlsVisible(true);
                }
              }}
              onError={e => {
                console.warn('[MovieStreamModal] Video playback error:', e);
                if (switchTimeoutRef.current) {
                  clearTimeout(switchTimeoutRef.current);
                  switchTimeoutRef.current = null;
                }
                const fallback = rollbackTargetRef.current;
                if (fallback && onQualitySwitchRollback) {
                  rollbackTargetRef.current = null;
                  isRollingBackRef.current = true;
                  pendingResumeTimeRef.current =
                    fallback.resumeTime > 1 ? fallback.resumeTime : null;
                  onQualitySwitchRollback(fallback);
                  return;
                }
                setIsBuffering(false);
                setIsQualitySwitching(false);
                setErrorMessage(
                  'Unable to stream this link directly. Try another server or open it in your browser.',
                );
              }}
            />
          </View>
        ) : null}

        {/* Gesture Stage (above Video, below controls) */}
        <View
          style={StyleSheet.absoluteFill}
          {...stagePanResponder.panHandlers}
        />

        {/* Double-tap ripple feedback */}
        {doubleTapRipple ? (
          <View
            pointerEvents="none"
            style={[
              styles.rippleBadge,
              doubleTapRipple.side === 'left'
                ? styles.rippleLeft
                : styles.rippleRight,
            ]}>
            <Icon
              name={
                doubleTapRipple.delta < 0 ? 'play-back' : 'play-forward'
              }
              size={20}
              color={colors.textPrimary}
            />
            <Text style={styles.rippleText}>
              {doubleTapRipple.delta > 0
                ? `+${doubleTapRipple.delta}s`
                : `${doubleTapRipple.delta}s`}
            </Text>
          </View>
        ) : null}

        {/* 2x Long-press speed badge */}
        {isLongPressSpeed ? (
          <View pointerEvents="none" style={styles.topCenterPill}>
            <Text style={styles.topCenterPillText}>2.0x {'>>'}</Text>
          </View>
        ) : seekNotice ? (
          <View pointerEvents="none" style={styles.topCenterPill}>
            <Text style={styles.topCenterPillText}>{seekNotice}</Text>
          </View>
        ) : null}

        {/* Gesture HUD (Brightness / Volume / Seek / Zoom) */}
        {hudState ? (
          <View pointerEvents="none" style={styles.hudWrap}>
            {hudState.type === 'brightness' || hudState.type === 'volume' ? (
              <View style={styles.hudMeterPill}>
                <Icon
                  name={
                    hudState.type === 'brightness'
                      ? 'sunny-outline'
                      : hudState.value === 0
                        ? 'volume-mute-outline'
                        : 'volume-high-outline'
                  }
                  size={20}
                  color={colors.textPrimary}
                />
                <View style={styles.hudBarTrack}>
                  <View
                    style={[
                      styles.hudBarFill,
                      {width: `${Math.round(hudState.value * 100)}%`},
                    ]}
                  />
                </View>
                <Text style={styles.hudPercentText}>
                  {Math.round(hudState.value * 100)}%
                </Text>
              </View>
            ) : hudState.type === 'seek' ? (
              <View style={styles.hudCenterPill}>
                <Text style={styles.hudSeekMain}>
                  {formatDuration(hudState.targetTime)}
                </Text>
                <Text style={styles.hudSeekDelta}>
                  {hudState.delta >= 0 ? '+' : '-'}
                  {formatDuration(Math.abs(hudState.delta))}
                </Text>
              </View>
            ) : (
              <View style={styles.hudCenterPill}>
                <Text style={styles.hudSeekMain}>{hudState.percent}%</Text>
              </View>
            )}
          </View>
        ) : null}

        {isLoading ? (
          <View style={styles.bufferingOverlay} pointerEvents="none">
            <ActivityIndicator size="large" color={colors.accentPrimary} />
            {!isQualitySwitching ? (
              <Text style={styles.bufferingText}>
                {isResolvingStream && !streamUrl
                  ? resolvingStatusText || 'Connecting to stream…'
                  : 'Buffering stream…'}
              </Text>
            ) : null}
          </View>
        ) : null}

        {errorMessage || (!streamUrl && prepError) ? (
          <View style={styles.errorCard}>
            <Icon
              name="alert-circle-outline"
              size={34}
              color={colors.statusErrorText}
            />
            <Text style={styles.errorTitle}>
              {!streamUrl && prepError
                ? 'Stream unavailable'
                : 'Stream playback failed'}
            </Text>
            <Text style={styles.errorBody}>{errorMessage || prepError}</Text>
            <View style={styles.errorActions}>
              <TouchableOpacity
                style={styles.retryBtn}
                onPress={() => {
                  if (!streamUrl && prepError && onRetryPrep) {
                    onRetryPrep();
                    return;
                  }
                  setErrorMessage(null);
                  setIsBuffering(true);
                  setRetryNonce(n => n + 1);
                }}
                activeOpacity={0.8}>
                <Text style={styles.retryBtnText}>Retry</Text>
              </TouchableOpacity>
              {onOpenExternal ? (
                <TouchableOpacity
                  style={styles.browserBtn}
                  onPress={onOpenExternal}
                  activeOpacity={0.8}>
                  <Text style={styles.browserBtnText}>Open with Other Apps</Text>
                </TouchableOpacity>
              ) : streamUrl || blockedBrowserUrl ? (
                <TouchableOpacity
                  style={styles.browserBtn}
                  onPress={() =>
                    Linking.openURL((streamUrl || blockedBrowserUrl)!)
                  }
                  activeOpacity={0.8}>
                  <Text style={styles.browserBtnText}>Open in Browser</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                style={styles.browserBtn}
                onPress={onClose}
                activeOpacity={0.8}>
                <Text style={styles.browserBtnText}>Close</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : null}

        {/* Locked minimal overlay */}
        {controlsVisible && isLocked && !errorMessage ? (
          <View style={styles.lockedOverlay} pointerEvents="box-none">
            <TouchableOpacity
              style={styles.unlockPill}
              onPress={handleToggleLock}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel="Unlock screen">
              <Icon name="lock-closed" size={18} color={colors.accentPrimary} />
              <Text style={styles.unlockPillText}>Unlock</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* Unlocked Full Player Chrome */}
        {controlsVisible && !isLocked && !errorMessage ? (
          <View
            style={[
              styles.controlsOverlay,
              stageH > stageW && styles.controlsOverlayPortrait,
              stageH > stageW && {
                paddingTop:
                  (Platform.OS === 'android'
                    ? StatusBar.currentHeight || 28
                    : 48) + 8,
              },
            ]}
            pointerEvents="box-none">
            <LinearGradient
              pointerEvents="none"
              colors={['rgba(0,0,0,0.78)', 'rgba(0,0,0,0.32)', 'transparent']}
              style={styles.topScrim}
            />
            <LinearGradient
              pointerEvents="none"
              colors={['transparent', 'rgba(0,0,0,0.42)', 'rgba(0,0,0,0.82)']}
              style={styles.bottomScrim}
            />

            {/* Top Header Bar */}
            <View style={styles.topBar}>
              <TouchableOpacity
                style={styles.headerBackBtn}
                onPress={handleBackPress}
                hitSlop={{top: 10, bottom: 10, left: 10, right: 10}}
                accessibilityRole="button"
                accessibilityLabel="Back">
                <Icon name="chevron-back" size={22} color={colors.textPrimary} />
              </TouchableOpacity>
              <Text style={styles.titleText} numberOfLines={1}>
                {displayTitle}
              </Text>
              <View style={styles.headerRight}>
                {stageW >= stageH ? (
                  <Text style={styles.clockText}>{clockText}</Text>
                ) : null}
                {qualityOptions.length > 0 && onSelectQuality ? (
                  <TouchableOpacity
                    style={[
                      styles.qualityPill,
                      activePopup === 'quality' && styles.qualityPillActive,
                    ]}
                    onPress={() =>
                      setActivePopup(prev =>
                        prev === 'quality' ? null : 'quality',
                      )
                    }
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel="Stream quality">
                    <Text style={styles.qualityPillText}>
                      {activeQualityOption?.resolution ||
                        qualityBadge ||
                        'Quality'}
                    </Text>
                    <Icon
                      name="chevron-down"
                      size={12}
                      color={colors.accentPrimary}
                    />
                  </TouchableOpacity>
                ) : qualityBadge ? (
                  <View style={styles.qualityPill}>
                    <Text style={styles.qualityPillText}>{qualityBadge}</Text>
                  </View>
                ) : null}
                <TouchableOpacity
                  style={styles.headerIconBtn}
                  onPress={() =>
                    setActivePopup(prev =>
                      prev === 'settings' ? null : 'settings',
                    )
                  }
                  hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}
                  accessibilityRole="button"
                  accessibilityLabel="Player settings">
                  <Icon
                    name="settings-outline"
                    size={20}
                    color={colors.textPrimary}
                  />
                </TouchableOpacity>
              </View>
            </View>

            {/* Center Playback Controls */}
            <View style={styles.centerRow} pointerEvents="box-none">
              <TouchableOpacity
                style={styles.centerSeekBtn}
                onPress={() => handleSeekBy(-10)}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="Rewind 10 seconds">
                <Icon name="play-back" size={22} color={colors.textPrimary} />
                <Text style={styles.seekDeltaText}>-10s</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.playPauseBtn, isLoading && styles.playPauseBtnHidden]}
                disabled={isLoading}
                onPress={() => {
                  setPaused(p => !p);
                  revealControls();
                }}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={paused ? 'Play' : 'Pause'}>
                <Icon
                  name={paused ? 'play' : 'pause'}
                  size={30}
                  color={colors.textPrimary}
                />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.centerSeekBtn}
                onPress={() => handleSeekBy(10)}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="Forward 10 seconds">
                <Icon name="play-forward" size={22} color={colors.textPrimary} />
                <Text style={styles.seekDeltaText}>+10s</Text>
              </TouchableOpacity>
            </View>

            {/* Bottom Seek Bar & Balanced Toolbar */}
            <View style={styles.bottomBar}>
              <View style={styles.timeRow}>
                <Text style={styles.timeText}>
                  {formatDuration(displayedTime)}
                </Text>
                <Text style={styles.timeText}>{formatDuration(duration)}</Text>
              </View>

              <View
                style={styles.scrubberHitArea}
                onLayout={e => {
                  scrubberWidthRef.current = e.nativeEvent.layout.width;
                }}
                {...scrubberPanResponder.panHandlers}>
                <View style={styles.scrubberTrack} pointerEvents="none">
                  <View
                    style={[
                      styles.scrubberFill,
                      {width: `${progressRatio * 100}%`},
                    ]}
                  />
                  <View
                    style={[
                      styles.scrubberThumb,
                      {left: `${progressRatio * 100}%`},
                    ]}
                  />
                </View>
              </View>

              <View style={styles.toolbarRow}>
                <TouchableOpacity
                  style={[
                    styles.toolbarBtn,
                    stageH > stageW && styles.toolbarBtnStacked,
                  ]}
                  onPress={handleToggleLock}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel="Lock rotation">
                  <Icon
                    name="lock-open-outline"
                    size={18}
                    color={colors.textPrimary}
                  />
                  <Text style={styles.toolbarLabel}>Lock</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.toolbarBtn,
                    stageH > stageW && styles.toolbarBtnStacked,
                  ]}
                  onPress={() =>
                    setActivePopup(prev => (prev === 'audio' ? null : 'audio'))
                  }
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel="Audio tracks">
                  <Icon
                    name="musical-notes-outline"
                    size={18}
                    color={
                      activePopup === 'audio'
                        ? colors.accentPrimary
                        : colors.textPrimary
                    }
                  />
                  <Text
                    style={[
                      styles.toolbarLabel,
                      activePopup === 'audio' && styles.toolbarLabelActive,
                    ]}>
                    Audio
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.toolbarBtn,
                    stageH > stageW && styles.toolbarBtnStacked,
                  ]}
                  onPress={() =>
                    setActivePopup(prev =>
                      prev === 'subtitles' ? null : 'subtitles',
                    )
                  }
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel="Subtitles">
                  <Icon
                    name="logo-closed-captioning"
                    size={18}
                    color={
                      selectedTextIndex !== null || activePopup === 'subtitles'
                        ? colors.accentPrimary
                        : colors.textPrimary
                    }
                  />
                  <Text
                    style={[
                      styles.toolbarLabel,
                      (selectedTextIndex !== null ||
                        activePopup === 'subtitles') &&
                        styles.toolbarLabelActive,
                    ]}>
                    CC
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.toolbarBtn,
                    stageH > stageW && styles.toolbarBtnStacked,
                  ]}
                  onPress={() =>
                    setActivePopup(prev => (prev === 'speed' ? null : 'speed'))
                  }
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel="Playback speed">
                  <Icon
                    name="speedometer-outline"
                    size={18}
                    color={
                      playbackRate !== 1.0 || activePopup === 'speed'
                        ? colors.accentPrimary
                        : colors.textPrimary
                    }
                  />
                  <Text
                    style={[
                      styles.toolbarLabel,
                      (playbackRate !== 1.0 || activePopup === 'speed') &&
                        styles.toolbarLabelActive,
                    ]}>
                    {playbackRate}x
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.toolbarBtn,
                    stageH > stageW && styles.toolbarBtnStacked,
                  ]}
                  onPress={() => {
                    setActivePopup(null);
                    setIsRatioVisible(true);
                  }}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel="Ratio and zoom">
                  <Icon
                    name="scan-outline"
                    size={18}
                    color={
                      ratioMode !== 'fit' || zoomScale !== 1.0
                        ? colors.accentPrimary
                        : colors.textPrimary
                    }
                  />
                  <Text
                    style={[
                      styles.toolbarLabel,
                      (ratioMode !== 'fit' || zoomScale !== 1.0) &&
                        styles.toolbarLabelActive,
                    ]}>
                    Ratio
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.toolbarBtn,
                    stageH > stageW && styles.toolbarBtnStacked,
                  ]}
                  onPress={handleToggleRotate}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel="Rotate screen">
                  <Icon
                    name={
                      stageW >= stageH
                        ? 'phone-portrait-outline'
                        : 'phone-landscape-outline'
                    }
                    size={18}
                    color={colors.textPrimary}
                  />
                  <Text style={styles.toolbarLabel}>Rotate</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        ) : null}

        {/* Settings / Track / Speed / Sleep Popup */}
        {activePopup && !errorMessage ? (
          <View style={styles.popupCard}>
            <View style={styles.popupHeader}>
              <Text style={styles.popupTitle}>
                {activePopup === 'settings'
                  ? 'Playback options'
                  : activePopup === 'quality'
                    ? 'Stream quality'
                    : activePopup === 'audio'
                      ? 'Audio track'
                      : activePopup === 'subtitles'
                        ? 'Subtitles'
                        : activePopup === 'sleep'
                          ? 'Sleep timer'
                          : 'Playback speed'}
              </Text>
              <TouchableOpacity
                onPress={() => setActivePopup(null)}
                hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}>
                <Icon name="close" size={18} color={colors.textMeta} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              {activePopup === 'settings' ? (
                <>
                  {onOpenExternal ? (
                    <TouchableOpacity
                      style={styles.popupRow}
                      onPress={() => {
                        setActivePopup(null);
                        setPaused(true);
                        onOpenExternal();
                      }}>
                      <Text style={styles.popupRowText}>Open with Other Apps</Text>
                      <Icon
                        name="open-outline"
                        size={18}
                        color={colors.textMeta}
                      />
                    </TouchableOpacity>
                  ) : null}
                  <TouchableOpacity
                    style={styles.popupRow}
                    onPress={() => setActivePopup('sleep')}>
                    <Text style={styles.popupRowText}>Sleep timer</Text>
                    <Text style={styles.popupValueText}>
                      {sleepOption === 'end'
                        ? 'End'
                        : sleepOption
                          ? `${sleepOption}m`
                          : 'Off'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.popupRow}
                    onPress={() => setLoopEnabled(l => !l)}>
                    <Text style={styles.popupRowText}>Loop video</Text>
                    <Text
                      style={[
                        styles.popupValueText,
                        loopEnabled && styles.popupValueActive,
                      ]}>
                      {loopEnabled ? 'On' : 'Off'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.popupRow}
                    onPress={() => {
                      setActivePopup(null);
                      setIsInfoVisible(true);
                    }}>
                    <Text style={styles.popupRowText}>Media info</Text>
                    <Icon
                      name="information-circle-outline"
                      size={18}
                      color={colors.textMeta}
                    />
                  </TouchableOpacity>
                </>
              ) : null}

              {activePopup === 'quality'
                ? qualityOptions.map(opt => {
                    const selected = activeQualityOption?.id === opt.id;
                    const metaText = [
                      opt.sizeText,
                      ...opt.tags.slice(0, 2),
                    ]
                      .filter(Boolean)
                      .join(' · ');
                    return (
                      <TouchableOpacity
                        key={opt.id}
                        style={[
                          styles.popupRow,
                          selected && styles.popupRowSelected,
                        ]}
                        onPress={() => {
                          setActivePopup(null);
                          if (!selected && onSelectQuality) {
                            onSelectQuality(opt.link);
                          }
                        }}>
                        <View style={styles.popupRowTextCol}>
                          <Text
                            style={[
                              styles.popupRowText,
                              selected && styles.popupRowTextSelected,
                            ]}>
                            {opt.resolution}
                          </Text>
                          {metaText ? (
                            <Text style={styles.popupValueText} numberOfLines={1}>
                              {metaText}
                            </Text>
                          ) : null}
                        </View>
                        {selected ? (
                          <Icon
                            name="checkmark"
                            size={18}
                            color={colors.accentPrimary}
                          />
                        ) : null}
                      </TouchableOpacity>
                    );
                  })
                : null}

              {activePopup === 'speed'
                ? SPEED_OPTIONS.map(rate => {
                    const selected = playbackRate === rate;
                    return (
                      <TouchableOpacity
                        key={rate}
                        style={[
                          styles.popupRow,
                          selected && styles.popupRowSelected,
                        ]}
                        onPress={() => {
                          setPlaybackRate(rate);
                          setActivePopup(null);
                        }}>
                        <Text
                          style={[
                            styles.popupRowText,
                            selected && styles.popupRowTextSelected,
                          ]}>
                          {rate === 1.0 ? 'Normal (1x)' : `${rate}x`}
                        </Text>
                        {selected ? (
                          <Icon
                            name="checkmark"
                            size={18}
                            color={colors.accentPrimary}
                          />
                        ) : null}
                      </TouchableOpacity>
                    );
                  })
                : null}

              {activePopup === 'sleep'
                ? SLEEP_OPTIONS.map(opt => {
                    const selected = sleepOption === opt.minutes;
                    return (
                      <TouchableOpacity
                        key={opt.label}
                        style={[
                          styles.popupRow,
                          selected && styles.popupRowSelected,
                        ]}
                        onPress={() => {
                          setSleepOption(opt.minutes);
                          setActivePopup(null);
                        }}>
                        <Text
                          style={[
                            styles.popupRowText,
                            selected && styles.popupRowTextSelected,
                          ]}>
                          {opt.label}
                        </Text>
                        {selected ? (
                          <Icon
                            name="checkmark"
                            size={18}
                            color={colors.accentPrimary}
                          />
                        ) : null}
                      </TouchableOpacity>
                    );
                  })
                : null}

              {activePopup === 'audio' ? (
                audioTracks.length > 0 ? (
                  audioTracks.map((track, idx) => {
                    const selected = selectedAudioIndex === idx;
                    const label =
                      track.title ||
                      (track.language ? track.language.toUpperCase() : '') ||
                      `Track ${idx + 1}`;
                    return (
                      <TouchableOpacity
                        key={`${track.index}-${idx}`}
                        style={[
                          styles.popupRow,
                          selected && styles.popupRowSelected,
                        ]}
                        onPress={() => {
                          setSelectedAudioIndex(idx);
                          setActivePopup(null);
                        }}>
                        <Text
                          style={[
                            styles.popupRowText,
                            selected && styles.popupRowTextSelected,
                          ]}>
                          {label}
                        </Text>
                        {selected ? (
                          <Icon
                            name="checkmark"
                            size={18}
                            color={colors.accentPrimary}
                          />
                        ) : null}
                      </TouchableOpacity>
                    );
                  })
                ) : (
                  <Text style={styles.popupEmptyText}>
                    Default stream audio
                  </Text>
                )
              ) : null}

              {activePopup === 'subtitles' ? (
                <>
                  <TouchableOpacity
                    style={[
                      styles.popupRow,
                      selectedTextIndex === null && styles.popupRowSelected,
                    ]}
                    onPress={() => {
                      setSelectedTextIndex(null);
                      setActivePopup(null);
                    }}>
                    <Text
                      style={[
                        styles.popupRowText,
                        selectedTextIndex === null &&
                          styles.popupRowTextSelected,
                      ]}>
                      Off
                    </Text>
                    {selectedTextIndex === null ? (
                      <Icon
                        name="checkmark"
                        size={18}
                        color={colors.accentPrimary}
                      />
                    ) : null}
                  </TouchableOpacity>
                  {textTracks.map((track, idx) => {
                    const selected = selectedTextIndex === idx;
                    const label =
                      track.title ||
                      (track.language ? track.language.toUpperCase() : '') ||
                      `Subtitle ${idx + 1}`;
                    return (
                      <TouchableOpacity
                        key={`${track.index}-${idx}`}
                        style={[
                          styles.popupRow,
                          selected && styles.popupRowSelected,
                        ]}
                        onPress={() => {
                          setSelectedTextIndex(idx);
                          setActivePopup(null);
                        }}>
                        <Text
                          style={[
                            styles.popupRowText,
                            selected && styles.popupRowTextSelected,
                          ]}>
                          {label}
                        </Text>
                        {selected ? (
                          <Icon
                            name="checkmark"
                            size={18}
                            color={colors.accentPrimary}
                          />
                        ) : null}
                      </TouchableOpacity>
                    );
                  })}
                </>
              ) : null}
            </ScrollView>
          </View>
        ) : null}

        {/* Media Info Modal */}
        {isInfoVisible ? (
          <View style={styles.infoBackdrop}>
            <View style={styles.infoCard}>
              <View style={styles.popupHeader}>
                <Text style={styles.popupTitle}>Media Info</Text>
                <TouchableOpacity onPress={() => setIsInfoVisible(false)}>
                  <Icon name="close" size={18} color={colors.textMeta} />
                </TouchableOpacity>
              </View>
              <Text style={styles.infoLine}>Title: {displayTitle}</Text>
              <Text style={styles.infoLine}>
                Resolution:{' '}
                {naturalSize.width > 0
                  ? `${naturalSize.width} × ${naturalSize.height}`
                  : qualityBadge || 'Auto'}
              </Text>
              <Text style={styles.infoLine}>
                Duration: {formatDuration(duration)}
              </Text>
              <Text style={styles.infoLine}>
                Audio Tracks: {audioTracks.length || 1} | Subtitles:{' '}
                {textTracks.length}
              </Text>
              <Text style={styles.infoLine} numberOfLines={2}>
                Source: {streamUrl || 'N/A'}
              </Text>
            </View>
          </View>
        ) : null}

        {/* Right-side Ratio & Zoom Drawer */}
        <MovieRatioSheet
          visible={isRatioVisible}
          onClose={() => setIsRatioVisible(false)}
          ratioMode={ratioMode}
          onSelectRatio={setRatioMode}
          zoomScale={zoomScale}
          onChangeZoom={setZoomScale}
        />
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    width: '100%',
    height: '100%',
    backgroundColor: colors.black,
    justifyContent: 'center',
    alignItems: 'center',
    margin: 0,
    padding: 0,
    overflow: 'hidden',
  },
  videoFrameWrap: {
    overflow: 'hidden',
    backgroundColor: colors.black,
  },
  video: {
    width: '100%',
    height: '100%',
  },
  bufferingOverlay: {
    position: 'absolute',
    alignItems: 'center',
    gap: 10,
  },
  bufferingText: {
    ...typography.tokens.metaMedium,
    color: colors.textMeta,
  },
  rippleBadge: {
    position: 'absolute',
    top: '44%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 22,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
  },
  rippleLeft: {
    left: '16%',
  },
  rippleRight: {
    right: '16%',
  },
  rippleText: {
    ...typography.tokens.metaMedium,
    color: colors.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  topCenterPill: {
    position: 'absolute',
    top: 24,
    alignSelf: 'center',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
  },
  topCenterPillText: {
    ...typography.tokens.metaMedium,
    color: colors.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  hudWrap: {
    position: 'absolute',
    top: '22%',
    alignSelf: 'center',
  },
  hudMeterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 22,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
  },
  hudBarTrack: {
    width: 96,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.borderSubtle,
    overflow: 'hidden',
  },
  hudBarFill: {
    height: '100%',
    backgroundColor: colors.accentPrimary,
  },
  hudPercentText: {
    ...typography.tokens.metaMedium,
    color: colors.textPrimary,
    fontVariant: ['tabular-nums'],
    minWidth: 38,
    textAlign: 'right',
  },
  hudCenterPill: {
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 16,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
  },
  hudSeekMain: {
    ...typography.tokens.cardTitle,
    color: colors.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  hudSeekDelta: {
    ...typography.tokens.storageStrip,
    color: colors.accentPrimary,
    fontVariant: ['tabular-nums'],
    marginTop: 2,
  },
  controlsOverlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'space-between',
    paddingHorizontal: 28,
    paddingTop: 14,
    paddingBottom: 16,
  },
  topScrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 96,
  },
  bottomScrim: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 140,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  headerBackBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleText: {
    flex: 1,
    ...typography.tokens.cardTitle,
    color: colors.textPrimary,
    includeFontPadding: false,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  clockText: {
    ...typography.tokens.storageStrip,
    color: colors.textMeta,
    fontVariant: ['tabular-nums'],
    marginRight: 2,
  },
  qualityPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
  },
  qualityPillActive: {
    backgroundColor: 'rgba(124, 58, 237, 0.55)',
  },
  qualityPillText: {
    ...typography.tokens.microBadge,
    color: colors.textPrimary,
    includeFontPadding: false,
  },
  headerIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 40,
  },
  centerSeekBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  seekDeltaText: {
    ...typography.tokens.microBadge,
    color: colors.textPrimary,
    marginTop: 1,
    includeFontPadding: false,
  },
  playPauseBtn: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomBar: {
    gap: 4,
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  timeText: {
    ...typography.tokens.metaMedium,
    color: colors.textPrimary,
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
  },
  scrubberHitArea: {
    height: 26,
    justifyContent: 'center',
  },
  scrubberTrack: {
    height: 3.5,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.28)',
    position: 'relative',
  },
  scrubberFill: {
    height: 3.5,
    borderRadius: 2,
    backgroundColor: colors.accentPrimary,
  },
  scrubberThumb: {
    position: 'absolute',
    top: -5,
    width: 14,
    height: 14,
    borderRadius: 7,
    marginLeft: -7,
    backgroundColor: colors.textPrimary,
  },
  toolbarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingTop: 4,
  },
  toolbarBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.sm,
  },
  toolbarBtnStacked: {
    flex: 1,
    flexDirection: 'column',
    gap: 4,
    paddingHorizontal: 0,
  },
  toolbarLabel: {
    ...typography.tokens.metaMedium,
    color: colors.textPrimary,
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
  },
  toolbarLabelActive: {
    color: colors.accentPrimary,
  },
  lockedOverlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingBottom: 28,
  },
  unlockPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 22,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
  },
  unlockPillText: {
    ...typography.tokens.metaMedium,
    color: colors.textPrimary,
    includeFontPadding: false,
  },
  popupCard: {
    position: 'absolute',
    bottom: 72,
    right: 28,
    width: 260,
    maxHeight: 240,
    backgroundColor: colors.bgSurface,
    borderRadius: radius.large,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  popupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
    marginBottom: 4,
  },
  popupTitle: {
    ...typography.tokens.metaMedium,
    color: colors.textPrimary,
  },
  popupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 9,
    paddingHorizontal: 6,
    borderRadius: radius.sm,
  },
  popupRowSelected: {
    backgroundColor: colors.bgSurfaceHover,
  },
  popupRowText: {
    ...typography.tokens.metaMedium,
    color: colors.textMeta,
  },
  popupRowTextSelected: {
    color: colors.textPrimary,
  },
  popupValueText: {
    ...typography.tokens.storageStrip,
    color: colors.textMeta,
    fontVariant: ['tabular-nums'],
  },
  popupValueActive: {
    color: colors.accentPrimary,
  },
  popupEmptyText: {
    ...typography.tokens.metaMedium,
    color: colors.textMutedAccessible,
    paddingVertical: 10,
    textAlign: 'center',
  },
  infoBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  infoCard: {
    width: '82%',
    maxWidth: 380,
    backgroundColor: colors.bgSurface,
    borderRadius: radius.large,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: 16,
    gap: 8,
  },
  infoLine: {
    ...typography.tokens.storageStrip,
    color: colors.textMeta,
    fontVariant: ['tabular-nums'],
  },
  errorCard: {
    position: 'absolute',
    width: '86%',
    maxWidth: 400,
    backgroundColor: colors.bgSurface,
    borderRadius: radius.large,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: 20,
    alignItems: 'center',
    gap: 10,
  },
  errorTitle: {
    ...typography.tokens.cardTitle,
    color: colors.textPrimary,
  },
  errorBody: {
    ...typography.tokens.metaMedium,
    color: colors.textMeta,
    textAlign: 'center',
  },
  errorActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 10,
    marginTop: 6,
  },
  retryBtn: {
    backgroundColor: colors.accentPrimary,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  retryBtnText: {
    ...typography.tokens.metaMedium,
    color: colors.textPrimary,
  },
  browserBtn: {
    backgroundColor: colors.bgSurfaceHover,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  browserBtnText: {
    ...typography.tokens.metaMedium,
    color: colors.textPrimary,
  },
  controlsOverlayPortrait: {
    paddingHorizontal: 16,
    paddingBottom: Platform.OS === 'android' ? 24 : 34,
  },
  playPauseBtnHidden: {
    opacity: 0,
  },
  popupRowTextCol: {
    flex: 1,
    marginRight: 8,
  },
});
