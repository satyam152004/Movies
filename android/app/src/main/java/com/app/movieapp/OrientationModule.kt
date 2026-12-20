package com.app.movieapp

import android.content.pm.ActivityInfo
import android.os.Build
import android.view.View
import android.view.Window
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class OrientationModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "OrientationModule"

  @ReactMethod
  fun lockToLandscape() {
    val currentActivity = currentActivity ?: return
    currentActivity.runOnUiThread {
      currentActivity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
    }
  }

  @ReactMethod
  fun lockToPortrait() {
    val currentActivity = currentActivity ?: return
    currentActivity.runOnUiThread {
      currentActivity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_USER_PORTRAIT
    }
  }

  @ReactMethod
  fun lockCurrentOrientation() {
    val currentActivity = currentActivity ?: return
    currentActivity.runOnUiThread {
      currentActivity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_LOCKED
    }
  }

  @ReactMethod
  fun enableAutoOrientation() {
    val currentActivity = currentActivity ?: return
    currentActivity.runOnUiThread {
      currentActivity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR
    }
  }

  @ReactMethod
  fun unlockOrientation() {
    val currentActivity = currentActivity ?: return
    currentActivity.runOnUiThread {
      currentActivity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
    }
  }

  @ReactMethod
  fun setTrailerPlaying(playing: Boolean) {
    android.os.Handler(android.os.Looper.getMainLooper()).post {
      com.reactnativecommunity.webview.RNCWebViewManagerImpl.setTrailerPlaying(playing)
    }
  }

  @ReactMethod
  fun setImmersiveMode(enabled: Boolean) {
    val currentActivity = currentActivity ?: return
    currentActivity.runOnUiThread {
      applyImmersiveToWindow(currentActivity.window, enabled)
      applyImmersiveToDialogViews(enabled)
    }
  }

  private fun applyImmersiveToWindow(window: Window?, enabled: Boolean) {
    if (window == null) return

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      val lp = window.attributes
      lp.layoutInDisplayCutoutMode =
          if (enabled) {
            WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
          } else {
            WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT
          }
      window.attributes = lp
    }

    WindowCompat.setDecorFitsSystemWindows(window, !enabled)
    val controller = WindowInsetsControllerCompat(window, window.decorView)
    controller.systemBarsBehavior =
        WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
    if (enabled) {
      controller.hide(WindowInsetsCompat.Type.systemBars())
    } else {
      controller.show(WindowInsetsCompat.Type.systemBars())
    }

    @Suppress("DEPRECATION")
    window.decorView.systemUiVisibility =
        if (enabled) {
          (View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or
              View.SYSTEM_UI_FLAG_FULLSCREEN or
              View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or
              View.SYSTEM_UI_FLAG_LAYOUT_STABLE or
              View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION or
              View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN)
        } else {
          View.SYSTEM_UI_FLAG_VISIBLE
        }
  }

  private fun applyImmersiveToDialogViews(enabled: Boolean) {
    try {
      val wmgClass = Class.forName("android.view.WindowManagerGlobal")
      val getInstance = wmgClass.getMethod("getInstance")
      val wmgInstance = getInstance.invoke(null) ?: return
      val viewsField = wmgClass.getDeclaredField("mViews")
      viewsField.isAccessible = true
      @Suppress("UNCHECKED_CAST")
      val views = viewsField.get(wmgInstance) as? List<View> ?: return

      for (view in views) {
        if (!view.javaClass.name.contains("DecorView")) continue

        var handledViaWindow = false
        try {
          val windowField = view.javaClass.getDeclaredField("mWindow")
          windowField.isAccessible = true
          val dialogWindow = windowField.get(view) as? Window
          if (dialogWindow != null) {
            dialogWindow.setBackgroundDrawable(
                android.graphics.drawable.ColorDrawable(
                    if (enabled) android.graphics.Color.BLACK else 0xFF09090B.toInt()))
            applyImmersiveToWindow(dialogWindow, enabled)
            handledViaWindow = true
          }
        } catch (_: Throwable) {
          // Fall back to direct DecorView styling below
        }

        if (!handledViaWindow) {
          view.setBackgroundColor(
              if (enabled) android.graphics.Color.BLACK else 0xFF09090B.toInt())

          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val controller = view.windowInsetsController
            if (controller != null) {
              controller.systemBarsBehavior =
                  WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
              if (enabled) {
                controller.hide(WindowInsets.Type.systemBars())
              } else {
                controller.show(WindowInsets.Type.systemBars())
              }
            }
          }

          @Suppress("DEPRECATION")
          view.systemUiVisibility =
              if (enabled) {
                (View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or
                    View.SYSTEM_UI_FLAG_FULLSCREEN or
                    View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or
                    View.SYSTEM_UI_FLAG_LAYOUT_STABLE or
                    View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION or
                    View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN)
              } else {
                View.SYSTEM_UI_FLAG_VISIBLE
              }
        }
      }
    } catch (_: Throwable) {
      // Fallback safely if internal WindowManagerGlobal reflection is unavailable
    }
  }
}
