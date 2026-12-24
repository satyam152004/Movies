import React from 'react';
import {describe, it, expect, jest, beforeEach, afterEach} from '@jest/globals';
import {act, create} from 'react-test-renderer';
import {DeviceEventEmitter, NativeModules} from 'react-native';
import {ResizeMode} from 'react-native-video';

const mockOrientationModule = {
  lockToLandscape: jest.fn(),
  lockToPortrait: jest.fn(),
  unlockOrientation: jest.fn(),
  setImmersiveMode: jest.fn(),
};

const mockDeviceControlModule = {
  getBrightness: jest.fn<() => Promise<number>>().mockResolvedValue(0.6),
  setBrightness: jest.fn(),
  resetBrightness: jest.fn(),
  getVolume: jest.fn<() => Promise<number>>().mockResolvedValue(0.7),
  setVolume: jest.fn(),
  setMediaVolumeStream: jest.fn(),
  setNoisyListenerEnabled: jest.fn(),
};

NativeModules.OrientationModule = mockOrientationModule;
NativeModules.DeviceControlModule = mockDeviceControlModule;

import {
  clampZoomScale,
  computeVideoFrameStyle,
} from '../src/components/media/MovieRatioSheet';
const {
  cleanStreamTitle,
  extractQualityBadge,
  isGestureInDeadZone,
  MovieStreamModal,
} = require('../src/components/media/MovieStreamModal');

jest.mock('react-native-video', () => {
  const ReactActual = require('react');
  const {View} = require('react-native');
  const MockVideo = ReactActual.forwardRef((props: any, _ref: any) =>
    ReactActual.createElement(View, {testID: 'mock-rn-video', ...props}),
  );
  return {
    __esModule: true,
    default: MockVideo,
    ResizeMode: {
      CONTAIN: 'contain',
      COVER: 'cover',
      STRETCH: 'stretch',
    },
    SelectedTrackType: {
      SYSTEM: 'system',
      DISABLED: 'disabled',
      INDEX: 'index',
    },
    ViewType: {
      TEXTURE: 0,
      SURFACE: 1,
      SURFACE_SECURE: 2,
    },
  };
});

describe('MovieStreamModal & MovieRatioSheet', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockDeviceControlModule.getBrightness.mockResolvedValue(0.6);
    mockDeviceControlModule.getVolume.mockResolvedValue(0.7);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  it('computes video frame styles for Fit, Fill, Original, Stretch, presets, and clamped zoom', () => {
    // 20:9 landscape screen (900x405), 16:9 natural video (1920x1080)
    const fit = computeVideoFrameStyle(900, 405, 1920, 1080, 'fit', 1.0);
    expect(fit.width).toBe(720);
    expect(fit.height).toBe(405);
    expect(fit.resizeMode).toBe(ResizeMode.CONTAIN);
    expect(fit.transform).toEqual([{scale: 1}]);

    const fill = computeVideoFrameStyle(900, 405, 1920, 1080, 'fill', 1.0);
    expect(fill.width).toBe(900);
    expect(fill.height).toBe(405);
    expect(fill.resizeMode).toBe(ResizeMode.COVER);

    const stretch = computeVideoFrameStyle(900, 405, 1920, 1080, 'stretch', 1.0);
    expect(stretch.width).toBe(900);
    expect(stretch.height).toBe(405);
    expect(stretch.resizeMode).toBe(ResizeMode.STRETCH);

    const origSmall = computeVideoFrameStyle(900, 405, 640, 360, 'original', 1.0);
    expect(origSmall.width).toBe(640);
    expect(origSmall.height).toBe(360);

    const ratio20x9 = computeVideoFrameStyle(900, 405, 1920, 1080, '20:9', 1.45);
    expect(ratio20x9.width).toBe(900);
    expect(ratio20x9.height).toBe(405);
    expect(ratio20x9.transform).toEqual([{scale: 1.45}]);

    const cinema = computeVideoFrameStyle(900, 405, 1920, 1080, '2.39:1', 3.5);
    expect(cinema.width).toBe(900);
    expect(cinema.height).toBe(377);
    expect(cinema.transform).toEqual([{scale: 2.0}]);

    expect(clampZoomScale(0.5)).toBe(1.0);
    expect(clampZoomScale(2.8)).toBe(2.0);
  });

  it('classifies gesture dead zones accurately', () => {
    expect(isGestureInDeadZone(20, 200, 900, 405, false)).toBe(true); // left 36dp
    expect(isGestureInDeadZone(880, 200, 900, 405, false)).toBe(true); // right 36dp
    expect(isGestureInDeadZone(450, 40, 900, 405, false)).toBe(true); // top 64dp
    expect(isGestureInDeadZone(450, 350, 900, 405, false)).toBe(true); // bottom 88dp
    expect(isGestureInDeadZone(450, 200, 900, 405, true)).toBe(true); // locked
    expect(isGestureInDeadZone(450, 200, 900, 405, false)).toBe(false); // active center
  });

  it('cleans release filenames and extracts quality badge', () => {
    expect(
      cleanStreamTitle(
        'Ramayana (2026) DS4K WEB-DL [Hindi DD5.1] 4K 1080p 720p & Full Movie',
      ),
    ).toBe('Ramayana (2026)');
    expect(extractQualityBadge('720p', 'Ramayana')).toBe('720p');
    expect(extractQualityBadge(undefined, 'Movie 2160p WEB-DL')).toBe('4K');
  });

  it('wires DeviceControlModule lifecycle and pauses on headphone unplug', () => {
    let renderer: ReturnType<typeof create>;
    act(() => {
      renderer = create(
        <MovieStreamModal
          visible={true}
          streamUrl="https://example.com/movie.mp4"
          title="Ramayana (2026) 720p WEB-DL"
          subtitle="720p"
          onClose={jest.fn()}
        />,
      );
    });

    expect(NativeModules.DeviceControlModule.getBrightness).toHaveBeenCalled();
    expect(NativeModules.DeviceControlModule.getVolume).toHaveBeenCalled();
    expect(
      NativeModules.DeviceControlModule.setNoisyListenerEnabled,
    ).toHaveBeenCalledWith(true);

    const videoEl = renderer!.root.findByProps({testID: 'mock-rn-video'});
    expect(videoEl.props.paused).toBe(false);
    expect(videoEl.props.preventsDisplaySleepDuringVideoPlayback).toBe(true);

    // Simulate headphone unplug
    act(() => {
      DeviceEventEmitter.emit('onAudioBecomingNoisy');
    });
    expect(
      renderer!.root.findByProps({testID: 'mock-rn-video'}).props.paused,
    ).toBe(true);

    // Closing resets brightness and disables noisy listener
    act(() => {
      renderer!.update(
        <MovieStreamModal
          visible={false}
          streamUrl="https://example.com/movie.mp4"
          title="Ramayana (2026) 720p WEB-DL"
          subtitle="720p"
          onClose={jest.fn()}
        />,
      );
    });

    expect(NativeModules.DeviceControlModule.resetBrightness).toHaveBeenCalled();
    expect(
      NativeModules.DeviceControlModule.setNoisyListenerEnabled,
    ).toHaveBeenCalledWith(false);
    expect(NativeModules.OrientationModule.unlockOrientation).toHaveBeenCalled();
  });
});
