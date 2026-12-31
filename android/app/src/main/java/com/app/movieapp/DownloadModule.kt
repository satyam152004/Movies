package com.app.movieapp

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Environment
import android.util.Log
import com.facebook.react.bridge.*
import java.io.*
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.Future

class DownloadModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "DownloadModule"

    override fun initialize() {
        super.initialize()
        recoverTasks()
    }

    private val downloadsFile: File by lazy {
        File(reactApplicationContext.filesDir, "downloads_state.json")
    }

    companion object {
        private const val TAG = "DownloadModule"
        private const val NOTIFICATION_THROTTLE_MS = 800L
        val executor = Executors.newFixedThreadPool(4)
        val activeTasks = ConcurrentHashMap<String, DownloadTask>()
        @Volatile private var lastNotificationUpdateMs: Long = 0L

        private fun formatBytes(bytes: Long): String {
            if (bytes <= 0L) return "0 MB"
            val mb = bytes / (1024.0 * 1024.0)
            return if (mb >= 1024.0) {
                String.format(java.util.Locale.US, "%.2f GB", mb / 1024.0)
            } else {
                String.format(java.util.Locale.US, "%.1f MB", mb)
            }
        }

        private fun buildNotificationPayload(context: Context): Pair<String, Triple<String, Int, String?>> {
            val runningTasks = activeTasks.values.filter {
                it.status == "RUNNING" || it.status == "PENDING" || it.status == "RETRYING"
            }
            if (runningTasks.isEmpty()) {
                return Pair("Downloading Movies", Triple("Preparing…", -1, null))
            }

            val primary = runningTasks.firstOrNull { it.status == "RUNNING" } ?: runningTasks.first()
            val title = if (runningTasks.size == 1) {
                primary.title.ifBlank { "Downloading Movie" }
            } else {
                "Downloading ${runningTasks.size} movies"
            }

            val totalBytes = runningTasks.sumOf { if (it.bytesTotal > 0L) it.bytesTotal else 0L }
            val downloadedBytes = runningTasks.sumOf { it.bytesDownloaded }
            val totalSpeed = runningTasks.sumOf { it.speedBytesPerSec }

            val progress = if (runningTasks.size == 1) {
                if (primary.bytesTotal > 0L) {
                    ((primary.bytesDownloaded * 100L) / primary.bytesTotal).toInt().coerceIn(0, 100)
                } else {
                    -1
                }
            } else if (totalBytes > 0L) {
                ((downloadedBytes * 100L) / totalBytes).toInt().coerceIn(0, 100)
            } else {
                -1
            }

            val subtext = when {
                primary.status == "RETRYING" && runningTasks.size == 1 ->
                    "Retrying connection…"
                progress >= 0 && runningTasks.size == 1 -> {
                    val speedPart = if (primary.speedBytesPerSec > 0L) {
                        " · ${formatBytes(primary.speedBytesPerSec)}/s"
                    } else {
                        ""
                    }
                    "$progress% · ${formatBytes(primary.bytesDownloaded)} / ${formatBytes(primary.bytesTotal)}$speedPart"
                }
                progress >= 0 -> {
                    val speedPart = if (totalSpeed > 0L) " · ${formatBytes(totalSpeed)}/s" else ""
                    "$progress% · ${formatBytes(downloadedBytes)} / ${formatBytes(totalBytes)}$speedPart"
                }
                downloadedBytes > 0L -> "Downloaded ${formatBytes(downloadedBytes)}…"
                else -> "Connecting…"
            }

            val actionTaskId = if (runningTasks.size == 1) primary.id else null
            return Pair(title, Triple(subtext, progress, actionTaskId))
        }

        fun updateServiceState(context: Context) {
            val hasActive = activeTasks.values.any {
                it.status == "RUNNING" || it.status == "PENDING" || it.status == "RETRYING"
            }
            if (hasActive) {
                val (title, details) = buildNotificationPayload(context)
                val (subtext, progress, taskId) = details
                val intent = Intent(context, DownloadForegroundService::class.java).apply {
                    action = DownloadForegroundService.ACTION_START
                    putExtra(DownloadForegroundService.EXTRA_TITLE, title)
                    putExtra(DownloadForegroundService.EXTRA_SUBTEXT, subtext)
                    putExtra(DownloadForegroundService.EXTRA_PROGRESS, progress)
                    if (taskId != null) {
                        putExtra(DownloadForegroundService.EXTRA_TASK_ID, taskId)
                    }
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(intent)
                } else {
                    context.startService(intent)
                }
            } else {
                val intent = Intent(context, DownloadForegroundService::class.java).apply {
                    action = DownloadForegroundService.ACTION_STOP
                }
                context.startService(intent)
            }
        }

        fun pushProgressNotification(context: Context, force: Boolean = false) {
            val now = System.currentTimeMillis()
            if (!force && now - lastNotificationUpdateMs < NOTIFICATION_THROTTLE_MS) {
                return
            }
            val hasActive = activeTasks.values.any {
                it.status == "RUNNING" || it.status == "PENDING" || it.status == "RETRYING"
            }
            if (!hasActive) {
                return
            }
            lastNotificationUpdateMs = now
            val (title, details) = buildNotificationPayload(context)
            val (subtext, progress, taskId) = details
            val intent = Intent(context, DownloadForegroundService::class.java).apply {
                action = DownloadForegroundService.ACTION_UPDATE_PROGRESS
                putExtra(DownloadForegroundService.EXTRA_TITLE, title)
                putExtra(DownloadForegroundService.EXTRA_SUBTEXT, subtext)
                putExtra(DownloadForegroundService.EXTRA_PROGRESS, progress)
                if (taskId != null) {
                    putExtra(DownloadForegroundService.EXTRA_TASK_ID, taskId)
                }
            }
            try {
                context.startService(intent)
            } catch (e: Exception) {
                Log.w(TAG, "Failed to push progress notification: ${e.message}")
            }
        }

        fun notifyTaskFinished(context: Context, task: DownloadTask, isSuccess: Boolean) {
            val intent = Intent(context, DownloadForegroundService::class.java).apply {
                action = DownloadForegroundService.ACTION_NOTIFY_FINISHED
                putExtra(DownloadForegroundService.EXTRA_TASK_ID, task.id)
                putExtra(DownloadForegroundService.EXTRA_TITLE, task.title.ifBlank { task.filename })
                putExtra(DownloadForegroundService.EXTRA_IS_SUCCESS, isSuccess)
            }
            try {
                context.startService(intent)
            } catch (e: Exception) {
                Log.w(TAG, "Failed to post finished notification: ${e.message}")
            }
        }

        fun pauseTaskFromNotification(context: Context, id: String) {
            val task = activeTasks[id] ?: return
            task.isPaused = true
            task.future?.cancel(true)
            task.status = "PAUSED"
            task.speedBytesPerSec = 0L
            DownloadTaskPersistence.saveTasks(context, activeTasks)
            updateServiceState(context)
        }

        fun cancelTaskFromNotification(context: Context, id: String) {
            val task = activeTasks[id]
            if (task != null) {
                task.isCancelled = true
                task.future?.cancel(true)
                task.status = "CANCELLED"
                task.speedBytesPerSec = 0L
                activeTasks.remove(id)
                DownloadTaskPersistence.saveTasks(context, activeTasks)
                task.temporaryFile.let { if (it.exists()) it.delete() }
                task.destinationFile.let { if (it.exists()) it.delete() }
            }
            updateServiceState(context)
        }
    }

    private fun updateServiceState() {
        updateServiceState(reactApplicationContext)
    }

    private fun recoverTasks() {
        try {
            val persisted = DownloadTaskPersistence.loadTasks(reactApplicationContext)
            Log.d(TAG, "Loaded ${persisted.size} persisted tasks from disk")
            for (task in persisted) {
                activeTasks[task.id] = task
                if (task.status == "RUNNING" || task.status == "PENDING" || task.status == "RETRYING") {
                    Log.d(TAG, "[DOWNLOAD_RESUME] Recovering and resuming task: ${task.id} (status: ${task.status})")
                    task.isPaused = false
                    task.isCancelled = false
                    task.future = executor.submit {
                        runDownload(task)
                    }
                }
            }
            updateServiceState()
        } catch (e: Exception) {
            Log.e(TAG, "Error recovering tasks: ${e.message}", e)
        }
    }

    class DownloadTask(
        val id: String,
        val url: String,
        val title: String,
        val filename: String,
        val destinationFile: File,
        val temporaryFile: File
    ) {
        @Volatile var bytesDownloaded: Long = 0L
        @Volatile var bytesTotal: Long = 0L
        @Volatile var status: String = "PENDING"
        @Volatile var reason: Int = 0
        @Volatile var retryCount: Int = 0
        @Volatile var lastUpdated: Long = System.currentTimeMillis()
        @Volatile var addedAt: Long = System.currentTimeMillis()
        @Volatile var speedBytesPerSec: Long = 0L

        var future: Future<*>? = null
        @Volatile var isPaused: Boolean = false
        @Volatile var isCancelled: Boolean = false
    }

    @ReactMethod
    fun enqueueDownload(id: String, url: String, title: String, filename: String, promise: Promise) {
        try {
            activeTasks[id]?.let { existingTask ->
                existingTask.isCancelled = true
                existingTask.future?.cancel(true)
                activeTasks.remove(id)
            }

            val appDownloadsDir = reactApplicationContext.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: reactApplicationContext.filesDir
            val cineAppDir = File(appDownloadsDir, "CineApp")
            if (!cineAppDir.exists()) {
                cineAppDir.mkdirs()
            }
            val destinationFile = File(cineAppDir, filename)
            val temporaryFile = File(cineAppDir, "$filename.part")

            Log.d(TAG, "[DOWNLOAD_START] Enqueuing new download: $filename (ID: $id)")

            val task = DownloadTask(id, url, title, filename, destinationFile, temporaryFile)
            activeTasks[id] = task
            DownloadTaskPersistence.saveTasks(reactApplicationContext, activeTasks)

            val future = executor.submit {
                runDownload(task)
            }
            task.future = future

            updateServiceState()
            promise.resolve(id)
        } catch (e: Exception) {
            promise.reject("ENQUEUE_ERROR", e.message, e)
        }
    }

    private fun runDownload(task: DownloadTask) {
        val maxRetries = 5
        task.status = "RUNNING"
        DownloadTaskPersistence.saveTasks(reactApplicationContext, activeTasks)

        while (task.retryCount < maxRetries && !task.isPaused && !task.isCancelled) {
            var connection: HttpURLConnection? = null
            var inputStream: InputStream? = null
            var outputStream: RandomAccessFile? = null
            var success = false

            try {
                task.status = "RUNNING"
                // authorative check of .part file size on disk
                val existingLength = if (task.temporaryFile.exists()) task.temporaryFile.length() else 0L
                task.bytesDownloaded = existingLength
                task.lastUpdated = System.currentTimeMillis()

                Log.d(TAG, "[RANGE_REQUEST] Task ${task.id} connecting. Local offset = $existingLength bytes")

                var currentUrl = task.url
                var redirects = 0
                var responseCode = 0

                while (redirects < 5) {
                    val url = URL(currentUrl)
                    connection = url.openConnection() as HttpURLConnection
                    connection.connectTimeout = 15000
                    connection.readTimeout = 20000
                    connection.instanceFollowRedirects = false
                    connection.setRequestProperty(
                        "User-Agent",
                        "Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36"
                    )

                    if (existingLength > 0) {
                        connection.setRequestProperty("Range", "bytes=$existingLength-")
                    }

                    connection.connect()
                    responseCode = connection.responseCode

                    if (responseCode == HttpURLConnection.HTTP_MOVED_PERM ||
                        responseCode == HttpURLConnection.HTTP_MOVED_TEMP ||
                        responseCode == HttpURLConnection.HTTP_SEE_OTHER ||
                        responseCode == 307 ||
                        responseCode == 308
                    ) {
                        val location = connection.getHeaderField("Location")
                        connection.disconnect()
                        if (location.isNullOrEmpty()) {
                            break
                        }
                        currentUrl = URL(url, location).toString()
                        redirects++
                    } else {
                        break
                    }
                }

                val activeConnection = connection ?: throw IOException("Failed to establish HTTP connection")

                // Fast-fail check on permanent errors
                val isPermanentError = when (responseCode) {
                    400, 401, 403, 404, 405, 410 -> true
                    else -> false
                }
                if (isPermanentError) {
                    Log.e(TAG, "[HTTP_ERROR] Permanent error response: $responseCode for task ${task.id}")
                    task.status = "FAILED"
                    task.reason = responseCode
                    DownloadTaskPersistence.saveTasks(reactApplicationContext, activeTasks)
                    break
                }

                var isResume = false
                // Handle HTTP 416 (Range Not Satisfiable)
                if (responseCode == HttpURLConnection.HTTP_REQ_TOO_LONG || responseCode == 416) {
                    val contentRange = activeConnection.getHeaderField("Content-Range")
                    var totalFromServer = 0L
                    if (contentRange != null) {
                        val parts = contentRange.split("/")
                        if (parts.size == 2) {
                            totalFromServer = parts[1].trim().toLongOrNull() ?: 0L
                        }
                    }
                    val targetTotal = if (totalFromServer > 0) totalFromServer else task.bytesTotal
                    
                    if (targetTotal > 0 && existingLength >= targetTotal) {
                        Log.d(TAG, "Reconciled range. Local .part is already complete ($existingLength / $targetTotal bytes)")
                        task.bytesTotal = targetTotal
                        task.bytesDownloaded = targetTotal
                        task.status = "SUCCESSFUL"
                        success = true
                    } else {
                        Log.e(TAG, "Range error 416 but local file is not complete. Truncating and starting over.")
                        task.temporaryFile.delete()
                        task.bytesDownloaded = 0L
                        throw IOException("HTTP 416 Range Not Satisfiable recovery triggered restart")
                    }
                } else {
                    if (responseCode == HttpURLConnection.HTTP_PARTIAL) {
                        isResume = true
                        Log.d(TAG, "[DOWNLOAD_RESUME] Server accepted range request (HTTP 206) for task ${task.id}")
                    } else if (responseCode != HttpURLConnection.HTTP_OK && responseCode != HttpURLConnection.HTTP_CREATED) {
                        throw IOException("Unexpected HTTP response code: $responseCode")
                    }

                    outputStream = RandomAccessFile(task.temporaryFile, "rw")
                    if (isResume) {
                        outputStream.seek(existingLength)
                        task.bytesDownloaded = existingLength
                    } else {
                        outputStream.setLength(0)
                        task.bytesDownloaded = 0L
                    }

                    val contentLength = activeConnection.contentLengthLong
                    if (contentLength != -1L) {
                        task.bytesTotal = if (isResume) existingLength + contentLength else contentLength
                    } else if (task.bytesTotal == 0L) {
                        task.bytesTotal = 0L
                    }

                    inputStream = BufferedInputStream(activeConnection.inputStream)
                    val buffer = ByteArray(8192)
                    var bytesRead: Int
                    var speedSampleTimeMs = System.currentTimeMillis()
                    var speedSampleBytes = task.bytesDownloaded
                    pushProgressNotification(reactApplicationContext, force = true)

                    while (true) {
                        if (task.isPaused) {
                            Log.d(TAG, "[DOWNLOAD_PAUSED] Task ${task.id} was paused manually")
                            task.status = "PAUSED"
                            task.speedBytesPerSec = 0L
                            success = true
                            break
                        }
                        if (task.isCancelled) {
                            Log.d(TAG, "[DOWNLOAD_CANCELLED] Task ${task.id} was cancelled manually")
                            task.status = "CANCELLED"
                            task.speedBytesPerSec = 0L
                            success = true
                            break
                        }
                        bytesRead = inputStream.read(buffer)
                        if (bytesRead == -1) {
                            Log.d(TAG, "[DOWNLOAD_COMPLETE] Stream EOF reached for task ${task.id}")
                            task.status = "SUCCESSFUL"
                            task.speedBytesPerSec = 0L
                            success = true
                            break
                        }
                        outputStream.write(buffer, 0, bytesRead)
                        task.bytesDownloaded += bytesRead
                        val now = System.currentTimeMillis()
                        task.lastUpdated = now
                        val elapsedMs = now - speedSampleTimeMs
                        if (elapsedMs >= 1000L) {
                            val deltaBytes = task.bytesDownloaded - speedSampleBytes
                            task.speedBytesPerSec = (deltaBytes * 1000L) / elapsedMs
                            speedSampleTimeMs = now
                            speedSampleBytes = task.bytesDownloaded
                        }
                        pushProgressNotification(reactApplicationContext, force = false)
                    }
                }
            } catch (e: Exception) {
                Log.e(TAG, "[NETWORK_ERROR] Task ${task.id} encountered exception: ${e.message}", e)
                
                // Exponential backoff logic: 2s -> 4s -> 8s -> 16s -> 30s
                val delays = listOf(2000L, 4000L, 8000L, 16000L, 30000L)
                val delay = if (task.retryCount < delays.size) delays[task.retryCount] else 30000L
                task.retryCount++

                if (task.retryCount >= maxRetries) {
                    if (!task.isPaused && !task.isCancelled) {
                        Log.e(TAG, "[DOWNLOAD_FAILED] Task ${task.id} failed after maximum retries")
                        task.status = "FAILED"
                        task.reason = 1
                    }
                } else {
                    Log.d(TAG, "[RETRY] Retrying task ${task.id} in ${delay / 1000} seconds...")
                    task.status = "RETRYING"
                    task.speedBytesPerSec = 0L
                    DownloadTaskPersistence.saveTasks(reactApplicationContext, activeTasks)
                    pushProgressNotification(reactApplicationContext, force = true)
                    try {
                        Thread.sleep(delay)
                    } catch (ie: InterruptedException) {
                        break
                    }
                }
            } finally {
                try { inputStream?.close() } catch (e: Exception) {}
                try { outputStream?.close() } catch (e: Exception) {}
                try { connection?.disconnect() } catch (e: Exception) {}
            }

            if (success) {
                break
            }
        }

        // Finalize completed download: rename .part to final target file & publish to MediaStore / Public Downloads
        if (task.status == "SUCCESSFUL") {
            try {
                if (task.temporaryFile.exists()) {
                    if (task.destinationFile.exists()) {
                        task.destinationFile.delete()
                    }
                    if (!task.temporaryFile.renameTo(task.destinationFile)) {
                        // Rename failure workaround (copy and delete)
                        task.temporaryFile.inputStream().use { input ->
                            task.destinationFile.outputStream().use { output ->
                                input.copyTo(output)
                            }
                        }
                        task.temporaryFile.delete()
                    }
                    Log.d(TAG, "Local file finalized successfully: ${task.destinationFile.absolutePath}")

                    // Publish completed file to user-accessible public Downloads / MediaStore
                    publishToPublicDownloads(task)
                }
            } catch (e: Exception) {
                Log.e(TAG, "Error renaming completed .part file: ${e.message}", e)
                task.status = "FAILED"
                task.reason = 2
            }
        }

        DownloadTaskPersistence.saveTasks(reactApplicationContext, activeTasks)
        updateServiceState()
        if (task.status == "SUCCESSFUL") {
            notifyTaskFinished(reactApplicationContext, task, isSuccess = true)
        } else if (task.status == "FAILED") {
            notifyTaskFinished(reactApplicationContext, task, isSuccess = false)
        }
    }

    private fun getMimeType(filename: String): String {
        val ext = filename.substringAfterLast('.', "").toLowerCase()
        return when (ext) {
            "mp4" -> "video/mp4"
            "mkv" -> "video/x-matroska"
            "avi" -> "video/x-msvideo"
            "webm" -> "video/webm"
            "mov" -> "video/quicktime"
            else -> "video/*"
        }
    }

    private fun publishToPublicDownloads(task: DownloadTask) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try {
                val contentValues = android.content.ContentValues().apply {
                    put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, task.filename)
                    put(android.provider.MediaStore.MediaColumns.MIME_TYPE, getMimeType(task.filename))
                    put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/CineApp")
                    put(android.provider.MediaStore.MediaColumns.IS_PENDING, 1)
                }
                val resolver = reactApplicationContext.contentResolver
                val uri = resolver.insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, contentValues)
                if (uri != null) {
                    resolver.openOutputStream(uri)?.use { outputStream ->
                        task.destinationFile.inputStream().use { inputStream ->
                            inputStream.copyTo(outputStream)
                        }
                    }
                    contentValues.clear()
                    contentValues.put(android.provider.MediaStore.MediaColumns.IS_PENDING, 0)
                    resolver.update(uri, contentValues, null, null)
                    Log.d(TAG, "[MEDIA_STORE] Successfully published to MediaStore.Downloads: $uri")
                } else {
                    fallbackPublicSave(task)
                }
            } catch (e: Exception) {
                Log.e(TAG, "Error publishing to MediaStore on Android 10+: ${e.message}", e)
                fallbackPublicSave(task)
            }
        } else {
            fallbackPublicSave(task)
        }
    }

    private fun fallbackPublicSave(task: DownloadTask) {
        try {
            val publicDownloadsDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
            val publicCineAppDir = File(publicDownloadsDir, "CineApp")
            if (!publicCineAppDir.exists()) publicCineAppDir.mkdirs()
            val publicFile = File(publicCineAppDir, task.filename)
            if (task.destinationFile.exists()) {
                if (publicFile.exists()) publicFile.delete()
                task.destinationFile.inputStream().use { input ->
                    publicFile.outputStream().use { output ->
                        input.copyTo(output)
                    }
                }
                Log.d(TAG, "File copied to public Downloads/CineApp: ${publicFile.absolutePath}")
                android.media.MediaScannerConnection.scanFile(
                    reactApplicationContext,
                    arrayOf(publicFile.absolutePath),
                    null
                ) { path, uri ->
                    Log.d(TAG, "MediaScanner scanned public download file: $path -> URI: $uri")
                }
            }
        } catch (e: Exception) {
            Log.e(TAG, "Error saving to public storage fallback: ${e.message}", e)
        }
    }

    @ReactMethod
    fun getDownloadStatus(id: String, promise: Promise) {
        try {
            val task = activeTasks[id]
            if (task != null) {
                val map = Arguments.createMap().apply {
                    putString("status", task.status)
                    putDouble("bytesDownloaded", task.bytesDownloaded.toDouble())
                    putDouble("bytesTotal", task.bytesTotal.toDouble())
                    putInt("reason", task.reason)
                }
                promise.resolve(map)
            } else {
                val map = Arguments.createMap().apply {
                    putString("status", "UNKNOWN")
                    putDouble("bytesDownloaded", 0.0)
                    putDouble("bytesTotal", 0.0)
                    putInt("reason", 0)
                }
                promise.resolve(map)
            }
        } catch (e: Exception) {
            promise.reject("QUERY_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun pauseDownload(id: String, promise: Promise) {
        try {
            val task = activeTasks[id]
            if (task != null) {
                task.isPaused = true
                task.future?.cancel(true)
                task.status = "PAUSED"
                DownloadTaskPersistence.saveTasks(reactApplicationContext, activeTasks)
                updateServiceState()
                promise.resolve(true)
            } else {
                promise.resolve(false)
            }
        } catch (e: Exception) {
            promise.reject("PAUSE_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun cancelDownload(id: String, promise: Promise) {
        try {
            val task = activeTasks[id]
            if (task != null) {
                task.isCancelled = true
                task.future?.cancel(true)
                task.status = "CANCELLED"
                activeTasks.remove(id)
                DownloadTaskPersistence.saveTasks(reactApplicationContext, activeTasks)
            }
            task?.temporaryFile?.let { file ->
                if (file.exists()) {
                    file.delete()
                }
            }
            task?.destinationFile?.let { file ->
                if (file.exists()) {
                    file.delete()
                }
            }
            updateServiceState()
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("CANCEL_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun saveDownloadsData(jsonData: String, promise: Promise) {
        try {
            FileOutputStream(downloadsFile).use { fos ->
                fos.write(jsonData.toByteArray())
            }
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("SAVE_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun loadDownloadsData(promise: Promise) {
        try {
            if (!downloadsFile.exists()) {
                promise.resolve("")
                return
            }
            val size = downloadsFile.length().toInt()
            val bytes = ByteArray(size)
            FileInputStream(downloadsFile).use { fis ->
                fis.read(bytes)
            }
            promise.resolve(String(bytes))
        } catch (e: Exception) {
            promise.reject("LOAD_ERROR", e.message, e)
        }
    }

    private fun resolveVideoFile(filename: String): File? {
        val appDownloadsDir = reactApplicationContext.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)
            ?: reactApplicationContext.filesDir
        val appFile = File(File(appDownloadsDir, "CineApp"), filename)
        if (appFile.exists()) return appFile

        val publicDownloadsDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
        val publicFile = File(File(publicDownloadsDir, "CineApp"), filename)
        if (publicFile.exists()) return publicFile

        return null
    }

    private fun buildViewIntent(targetFile: File, filename: String): Intent {
        try {
            val m = android.os.StrictMode::class.java.getMethod("disableDeathOnFileUriExposure")
            m.invoke(null)
        } catch (e: Exception) {
            Log.e(TAG, "Failed to disable StrictMode file exposure check: ${e.message}")
        }
        val uri = android.net.Uri.fromFile(targetFile)
        return Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, getMimeType(filename))
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
    }

    @ReactMethod
    fun getVideoFileUri(filename: String, promise: Promise) {
        try {
            val targetFile = resolveVideoFile(filename)
            if (targetFile == null) {
                promise.reject("FILE_NOT_FOUND", "File does not exist: $filename")
                return
            }
            promise.resolve(android.net.Uri.fromFile(targetFile).toString())
        } catch (e: Exception) {
            promise.reject("URI_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun getExternalVideoPlayers(filename: String, promise: Promise) {
        try {
            val targetFile = resolveVideoFile(filename)
            if (targetFile == null) {
                promise.reject("FILE_NOT_FOUND", "File does not exist: $filename")
                return
            }
            val pm = reactApplicationContext.packageManager
            val intent = buildViewIntent(targetFile, filename)
            val resolved = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.queryIntentActivities(intent, PackageManager.ResolveInfoFlags.of(PackageManager.MATCH_DEFAULT_ONLY.toLong()))
            } else {
                @Suppress("DEPRECATION")
                pm.queryIntentActivities(intent, PackageManager.MATCH_DEFAULT_ONLY)
            }

            val myPackage = reactApplicationContext.packageName
            val seen = HashSet<String>()
            val list = Arguments.createArray()
            val items = resolved
                .filter { info ->
                    val pkg = info.activityInfo?.packageName ?: return@filter false
                    pkg != myPackage && seen.add(pkg)
                }
                .map { info ->
                    val pkg = info.activityInfo.packageName
                    val label = info.loadLabel(pm)?.toString()?.trim().takeUnless { it.isNullOrEmpty() } ?: pkg
                    Pair(pkg, label)
                }
                .sortedBy { it.second.lowercase() }

            for ((pkg, label) in items) {
                val map = Arguments.createMap()
                map.putString("packageName", pkg)
                map.putString("appName", label)
                list.pushMap(map)
            }
            promise.resolve(list)
        } catch (e: Exception) {
            promise.reject("QUERY_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun openWithPackage(filename: String, packageName: String?, promise: Promise) {
        try {
            val targetFile = resolveVideoFile(filename)
            if (targetFile == null) {
                promise.reject("FILE_NOT_FOUND", "File does not exist: $filename")
                return
            }
            val intent = buildViewIntent(targetFile, filename)
            if (!packageName.isNullOrBlank()) {
                intent.setPackage(packageName)
                reactApplicationContext.startActivity(intent)
            } else {
                val chooser = Intent.createChooser(intent, "Open with Other Apps").apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                reactApplicationContext.startActivity(chooser)
            }
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("PLAY_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun playVideo(filename: String, promise: Promise) {
        try {
            val targetFile = resolveVideoFile(filename)
            if (targetFile == null) {
                promise.reject("FILE_NOT_FOUND", "File does not exist: $filename")
                return
            }
            val intent = buildViewIntent(targetFile, filename)
            reactApplicationContext.startActivity(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("PLAY_ERROR", e.message, e)
        }
    }
}
