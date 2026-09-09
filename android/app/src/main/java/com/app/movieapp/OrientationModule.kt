package com.app.movieapp

import android.content.pm.ActivityInfo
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
  fun unlockOrientation() {
    val currentActivity = currentActivity ?: return
    currentActivity.runOnUiThread {
      currentActivity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
    }
  }
}
