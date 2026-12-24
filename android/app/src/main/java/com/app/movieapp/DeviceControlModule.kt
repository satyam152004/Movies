package com.app.movieapp

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioManager
import android.os.Build
import android.provider.Settings
import android.view.WindowManager
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import kotlin.math.roundToInt

class DeviceControlModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

  private var noisyReceiver: BroadcastReceiver? = null

  override fun getName(): String = "DeviceControlModule"

  @ReactMethod
  fun getBrightness(promise: Promise) {
    val activity = currentActivity
    if (activity == null) {
      promise.resolve(0.5f.toDouble())
      return
    }
    activity.runOnUiThread {
      try {
        var brightness = activity.window.attributes.screenBrightness
        if (brightness < 0f) {
          brightness =
              try {
                val sysVal =
                    Settings.System.getInt(
                        activity.contentResolver,
                        Settings.System.SCREEN_BRIGHTNESS,
                    )
                (sysVal / 255f).coerceIn(0.01f, 1.0f)
              } catch (_: Throwable) {
                0.5f
              }
        }
        promise.resolve(brightness.coerceIn(0.01f, 1.0f).toDouble())
      } catch (_: Throwable) {
        promise.resolve(0.5f.toDouble())
      }
    }
  }

  @ReactMethod
  fun setBrightness(value: Float) {
    val activity = currentActivity ?: return
    val clamped = value.coerceIn(0.01f, 1.0f)
    activity.runOnUiThread {
      if (activity.isFinishing || activity.isDestroyed) return@runOnUiThread
      val lp = activity.window.attributes
      lp.screenBrightness = clamped
      activity.window.attributes = lp
    }
  }

  @ReactMethod
  fun resetBrightness() {
    val activity = currentActivity ?: return
    activity.runOnUiThread {
      if (activity.isFinishing || activity.isDestroyed) return@runOnUiThread
      val lp = activity.window.attributes
      lp.screenBrightness = WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
      activity.window.attributes = lp
    }
  }

  @ReactMethod
  fun getVolume(promise: Promise) {
    try {
      val audioManager =
          reactContext.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
      if (audioManager == null) {
        promise.resolve(0.5)
        return
      }
      val maxVol = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
      if (maxVol <= 0) {
        promise.resolve(0.0)
        return
      }
      val curVol = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC)
      promise.resolve((curVol.toFloat() / maxVol.toFloat()).coerceIn(0f, 1f).toDouble())
    } catch (_: Throwable) {
      promise.resolve(0.5)
    }
  }

  @ReactMethod
  fun setVolume(value: Float) {
    try {
      val audioManager =
          reactContext.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
      val maxVol = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
      if (maxVol <= 0) return
      val clamped = value.coerceIn(0f, 1f)
      val targetIndex = (clamped * maxVol).roundToInt().coerceIn(0, maxVol)
      audioManager.setStreamVolume(AudioManager.STREAM_MUSIC, targetIndex, 0)
    } catch (_: Throwable) {
      // Ignore audio service errors
    }
  }

  @ReactMethod
  fun setMediaVolumeStream(enabled: Boolean) {
    val activity = currentActivity ?: return
    activity.runOnUiThread {
      if (activity.isFinishing || activity.isDestroyed) return@runOnUiThread
      activity.volumeControlStream =
          if (enabled) AudioManager.STREAM_MUSIC else AudioManager.USE_DEFAULT_STREAM_TYPE
    }
  }

  @ReactMethod
  fun setNoisyListenerEnabled(enabled: Boolean) {
    if (enabled) {
      if (noisyReceiver != null) return
      val receiver =
          object : BroadcastReceiver() {
            override fun onReceive(context: Context?, intent: Intent?) {
              if (intent?.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY) {
                try {
                  reactContext
                      .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                      .emit("onAudioBecomingNoisy", null)
                } catch (_: Throwable) {
                  // Ignore if catalyst instance is tearing down
                }
              }
            }
          }
      val filter = IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY)
      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          reactContext.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
          reactContext.registerReceiver(receiver, filter)
        }
        noisyReceiver = receiver
      } catch (_: Throwable) {
        noisyReceiver = null
      }
    } else {
      unregisterNoisyReceiver()
    }
  }

  private fun unregisterNoisyReceiver() {
    val receiver = noisyReceiver ?: return
    noisyReceiver = null
    try {
      reactContext.unregisterReceiver(receiver)
    } catch (_: Throwable) {
      // Ignore if already unregistered
    }
  }

  override fun invalidate() {
    unregisterNoisyReceiver()
    super.invalidate()
  }
}
