package com.app.movieapp

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat

class DownloadForegroundService : Service() {

    private var wakeLock: PowerManager.WakeLock? = null

    companion object {
        private const val TAG = "DownloadForeground"
        const val CHANNEL_ID = "download_channel"
        const val STATUS_CHANNEL_ID = "download_status_channel"
        const val NOTIFICATION_ID = 1001

        const val ACTION_START = "com.movieapp.ACTION_START"
        const val ACTION_UPDATE_PROGRESS = "com.movieapp.ACTION_UPDATE_PROGRESS"
        const val ACTION_PAUSE_TASK = "com.movieapp.ACTION_PAUSE_TASK"
        const val ACTION_CANCEL_TASK = "com.movieapp.ACTION_CANCEL_TASK"
        const val ACTION_NOTIFY_FINISHED = "com.movieapp.ACTION_NOTIFY_FINISHED"
        const val ACTION_STOP = "com.movieapp.ACTION_STOP"

        const val EXTRA_TASK_ID = "extra_task_id"
        const val EXTRA_TITLE = "extra_title"
        const val EXTRA_SUBTEXT = "extra_subtext"
        const val EXTRA_PROGRESS = "extra_progress"
        const val EXTRA_IS_SUCCESS = "extra_is_success"
    }

    override fun onCreate() {
        super.onCreate()
        createNotificationChannels()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_START -> {
                Log.d(TAG, "[SERVICE_START] Foreground service start requested")
                val notification = buildProgressNotification(
                    title = intent.getStringExtra(EXTRA_TITLE) ?: "Downloading Movies",
                    subtext = intent.getStringExtra(EXTRA_SUBTEXT) ?: "Starting download…",
                    progress = intent.getIntExtra(EXTRA_PROGRESS, -1),
                    taskId = intent.getStringExtra(EXTRA_TASK_ID)
                )
                startForegroundCompat(notification)
                acquireWakeLock()
            }
            ACTION_UPDATE_PROGRESS -> {
                val notification = buildProgressNotification(
                    title = intent.getStringExtra(EXTRA_TITLE) ?: "Downloading Movies",
                    subtext = intent.getStringExtra(EXTRA_SUBTEXT) ?: "Downloading…",
                    progress = intent.getIntExtra(EXTRA_PROGRESS, -1),
                    taskId = intent.getStringExtra(EXTRA_TASK_ID)
                )
                notifySafely(NOTIFICATION_ID, notification)
            }
            ACTION_PAUSE_TASK -> {
                val taskId = intent.getStringExtra(EXTRA_TASK_ID)
                if (!taskId.isNullOrEmpty()) {
                    DownloadModule.pauseTaskFromNotification(applicationContext, taskId)
                }
            }
            ACTION_CANCEL_TASK -> {
                val taskId = intent.getStringExtra(EXTRA_TASK_ID)
                if (!taskId.isNullOrEmpty()) {
                    DownloadModule.cancelTaskFromNotification(applicationContext, taskId)
                }
            }
            ACTION_NOTIFY_FINISHED -> {
                val taskId = intent.getStringExtra(EXTRA_TASK_ID) ?: ""
                val title = intent.getStringExtra(EXTRA_TITLE) ?: "Movie"
                val isSuccess = intent.getBooleanExtra(EXTRA_IS_SUCCESS, true)
                val notification = buildFinishedNotification(title, isSuccess)
                val finishedId = 2000 + (taskId.hashCode() and 0x0FFF)
                notifySafely(finishedId, notification)
            }
            ACTION_STOP -> {
                Log.d(TAG, "[SERVICE_STOP] Foreground service stop requested")
                releaseWakeLock()
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    stopForeground(STOP_FOREGROUND_REMOVE)
                } else {
                    @Suppress("DEPRECATION")
                    stopForeground(true)
                }
                stopSelf()
            }
        }
        return START_NOT_STICKY
    }

    private fun startForegroundCompat(notification: Notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    private fun createOpenAppPendingIntent(): PendingIntent {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        } else {
            PendingIntent.FLAG_UPDATE_CURRENT
        }
        return PendingIntent.getActivity(this, 0, openIntent, flags)
    }

    private fun createServiceActionPendingIntent(
        action: String,
        taskId: String,
        requestCode: Int
    ): PendingIntent {
        val actionIntent = Intent(this, DownloadForegroundService::class.java).apply {
            this.action = action
            putExtra(EXTRA_TASK_ID, taskId)
        }
        val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        } else {
            PendingIntent.FLAG_UPDATE_CURRENT
        }
        return PendingIntent.getService(this, requestCode, actionIntent, flags)
    }

    private fun buildProgressNotification(
        title: String,
        subtext: String,
        progress: Int,
        taskId: String?
    ): Notification {
        val indeterminate = progress < 0
        val clampedProgress = if (indeterminate) 0 else progress.coerceIn(0, 100)

        val builder = NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle(title)
            .setContentText(subtext)
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setProgress(100, clampedProgress, indeterminate)
            .setContentIntent(createOpenAppPendingIntent())

        if (!taskId.isNullOrEmpty()) {
            builder.addAction(
                android.R.drawable.ic_media_pause,
                "Pause",
                createServiceActionPendingIntent(ACTION_PAUSE_TASK, taskId, 101)
            )
            builder.addAction(
                android.R.drawable.ic_menu_close_clear_cancel,
                "Cancel",
                createServiceActionPendingIntent(ACTION_CANCEL_TASK, taskId, 102)
            )
        }

        return builder.build()
    }

    private fun buildFinishedNotification(title: String, isSuccess: Boolean): Notification {
        val statusTitle = if (isSuccess) "Download complete" else "Download failed"
        val icon = if (isSuccess) {
            android.R.drawable.stat_sys_download_done
        } else {
            android.R.drawable.stat_notify_error
        }

        return NotificationCompat.Builder(this, STATUS_CHANNEL_ID)
            .setContentTitle(statusTitle)
            .setContentText(title)
            .setSmallIcon(icon)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setAutoCancel(true)
            .setContentIntent(createOpenAppPendingIntent())
            .build()
    }

    private fun notifySafely(id: Int, notification: Notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                this,
                android.Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                return
            }
        }
        try {
            val manager = getSystemService(NotificationManager::class.java)
            manager?.notify(id, notification)
        } catch (se: SecurityException) {
            Log.w(TAG, "Notification permission denied: ${se.message}")
        }
    }

    private fun acquireWakeLock() {
        if (wakeLock == null) {
            try {
                val powerManager = getSystemService(Context.POWER_SERVICE) as PowerManager
                wakeLock = powerManager.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "MovieApp::DownloadWakeLock")
                wakeLock?.acquire()
                Log.d(TAG, "[WAKELOCK_ACQUIRE] WakeLock acquired successfully")
            } catch (e: Exception) {
                Log.e(TAG, "Failed to acquire WakeLock: ${e.message}", e)
            }
        }
    }

    private fun releaseWakeLock() {
        try {
            if (wakeLock?.isHeld == true) {
                wakeLock?.release()
                Log.d(TAG, "[WAKELOCK_RELEASE] WakeLock released successfully")
            }
        } catch (e: Exception) {
            Log.e(TAG, "Failed to release WakeLock: ${e.message}", e)
        } finally {
            wakeLock = null
        }
    }

    private fun createNotificationChannels() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = getSystemService(NotificationManager::class.java) ?: return

            val progressChannel = NotificationChannel(
                CHANNEL_ID,
                "Active Downloads",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Shows progress for active background downloads"
                setShowBadge(false)
            }
            manager.createNotificationChannel(progressChannel)

            val statusChannel = NotificationChannel(
                STATUS_CHANNEL_ID,
                "Download Alerts",
                NotificationManager.IMPORTANCE_DEFAULT
            ).apply {
                description = "Notifies when downloads finish or fail"
            }
            manager.createNotificationChannel(statusChannel)
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onDestroy() {
        Log.d(TAG, "[SERVICE_STOP] Service onDestroy invoked, cleaning up resources")
        releaseWakeLock()
        super.onDestroy()
    }
}
