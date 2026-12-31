import {NativeModules, PermissionsAndroid, Platform} from 'react-native';
import {ScraperService} from './scraper.service';

export interface DownloadRecord {
  id: string; // Native DownloadManager ID
  movieTitle: string;
  fileSize: string;
  downloadUrl: string;
  fileName: string;
  progress: number;
  downloadSpeed: string;
  downloadedSize: string;
  eta: string;
  status:
    | 'pending'
    | 'downloading'
    | 'paused'
    | 'completed'
    | 'cancelled'
    | 'failed';
  logs: string[];
  addedAt: number;
  lastBytesDownloaded: number;
  lastUpdated: number;
  imageUrl?: string;
  moviePageUrl?: string;
  resolution?: string;
}

export type StartDownloadOutcome =
  | 'started'
  | 'already_active'
  | 'already_completed';

export interface StartDownloadResult {
  id: string;
  outcome: StartDownloadOutcome;
  existingStatus: DownloadRecord['status'];
  resolution?: string;
}

export interface StartDownloadOptions {
  resolution?: string;
  forceRedownload?: boolean;
}

type DownloadListener = (records: DownloadRecord[]) => void;

const hashUrlShort = (url: string): string => {
  let hash = 2166136261;
  for (let i = 0; i < url.length; i++) {
    hash ^= url.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return ('000000' + (hash >>> 0).toString(16)).slice(-6);
};

const normalizeQualityTag = (resolution?: string): string => {
  if (!resolution) {
    return '';
  }
  const upper = resolution.toUpperCase();
  if (upper.includes('2160') || upper.includes('4K')) {
    return '4K';
  }
  if (upper.includes('1080')) {
    return '1080p';
  }
  if (upper.includes('720')) {
    return '720p';
  }
  if (upper.includes('480')) {
    return '480p';
  }
  return resolution.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 12);
};

const formatSize = (bytes: number): string => {
  if (bytes <= 0) return '0.0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1000) {
    return `${(mb / 1024).toFixed(2)} GB`;
  }
  return `${mb.toFixed(1)} MB`;
};

const SEC_PER_MIN = 60;
const SEC_PER_HOUR = 3600;
const SEC_PER_DAY = 86400;
const SEC_PER_MONTH = 30 * SEC_PER_DAY;
const SEC_PER_YEAR = 365 * SEC_PER_DAY;

/**
 * Formats remaining download seconds into a compact, human-readable ETA
 * covering seconds, minutes, hours, days, months, and years.
 */
export function formatDownloadEta(remainingSeconds: number): string {
  if (!Number.isFinite(remainingSeconds) || remainingSeconds < 0) {
    return '--:--';
  }

  const totalSec = Math.floor(remainingSeconds);
  if (totalSec < SEC_PER_MIN) {
    return `${totalSec}s`;
  }

  if (totalSec >= SEC_PER_YEAR) {
    const years = Math.floor(totalSec / SEC_PER_YEAR);
    const months = Math.min(
      11,
      Math.floor((totalSec % SEC_PER_YEAR) / SEC_PER_MONTH),
    );
    return months > 0 ? `${years}y ${months}mo` : `${years}y`;
  }

  if (totalSec >= SEC_PER_MONTH) {
    const months = Math.floor(totalSec / SEC_PER_MONTH);
    const days = Math.floor((totalSec % SEC_PER_MONTH) / SEC_PER_DAY);
    return days > 0 ? `${months}mo ${days}d` : `${months}mo`;
  }

  if (totalSec >= SEC_PER_DAY) {
    const days = Math.floor(totalSec / SEC_PER_DAY);
    const hours = Math.floor((totalSec % SEC_PER_DAY) / SEC_PER_HOUR);
    return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  }

  if (totalSec >= SEC_PER_HOUR) {
    const hours = Math.floor(totalSec / SEC_PER_HOUR);
    const minutes = Math.floor((totalSec % SEC_PER_HOUR) / SEC_PER_MIN);
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }

  const minutes = Math.floor(totalSec / SEC_PER_MIN);
  const seconds = totalSec % SEC_PER_MIN;
  return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
}

export class DownloadService {
  private static instance: DownloadService;
  private downloads: DownloadRecord[] = [];
  private listeners = new Set<DownloadListener>();
  private syncTimer: NodeJS.Timeout | null = null;
  private scraper = ScraperService.getInstance();
  private lastStartOutcome: StartDownloadResult | null = null;

  private constructor() {
    this.init();
  }

  public static getInstance(): DownloadService {
    if (!DownloadService.instance) {
      DownloadService.instance = new DownloadService();
    }
    return DownloadService.instance;
  }

  private async init() {
    try {
      this.scraper.log('Initializing DownloadService...', 'info');
      const data = await NativeModules.DownloadModule.loadDownloadsData();
      if (data) {
        this.downloads = JSON.parse(data);
        this.scraper.log(
          `Loaded ${this.downloads.length} downloads from persistent storage`,
          'success',
        );
      } else {
        this.downloads = [];
      }
      this.notifyListeners();

      // Start background sync interval
      this.startSync();
    } catch (e: any) {
      this.scraper.log(
        `Failed to initialize DownloadService: ${e.message}`,
        'error',
      );
      this.downloads = [];
    }
  }

  public async reloadDownloads() {
    try {
      const data = await NativeModules.DownloadModule.loadDownloadsData();
      if (data) {
        this.downloads = JSON.parse(data);
      } else {
        this.downloads = [];
      }
      this.notifyListeners();
    } catch (e: any) {
      this.scraper.log(`Failed to reload downloads: ${e.message}`, 'error');
    }
  }

  public addListener(listener: DownloadListener) {
    this.listeners.add(listener);
    // Send initial update
    listener(this.downloads);
  }

  public removeListener(listener: DownloadListener) {
    this.listeners.delete(listener);
  }

  public getDownloads(): DownloadRecord[] {
    return [...this.downloads];
  }

  private notifyListeners() {
    this.listeners.forEach(listener => {
      try {
        listener([...this.downloads]);
      } catch (err: any) {
        this.scraper.log(
          `Listener notification error: ${err.message}`,
          'error',
        );
      }
    });
  }

  private async persist() {
    try {
      const data = JSON.stringify(this.downloads);
      await NativeModules.DownloadModule.saveDownloadsData(data);
    } catch (err: any) {
      this.scraper.log(
        `Failed to persist downloads state: ${err.message}`,
        'error',
      );
    }
  }

  public getDownloadByUrl(url: string): DownloadRecord | undefined {
    return this.downloads.find(d => d.downloadUrl === url);
  }

  public getLastStartOutcome(): StartDownloadResult | null {
    return this.lastStartOutcome;
  }

  public async startDownload(
    movieTitle: string,
    fileSize: string,
    downloadUrl: string,
    imageUrl?: string,
    moviePageUrl?: string,
    options?: StartDownloadOptions,
  ): Promise<string> {
    // 1. Prevent duplicates for active or completed tasks
    const existing = this.downloads.find(d => d.downloadUrl === downloadUrl);
    if (existing) {
      if (
        existing.status === 'downloading' ||
        existing.status === 'pending' ||
        existing.status === 'paused'
      ) {
        this.scraper.log(
          `Download already active for "${movieTitle}". Directing to current task.`,
          'warn',
        );
        this.lastStartOutcome = {
          id: existing.id,
          outcome: 'already_active',
          existingStatus: existing.status,
          resolution: existing.resolution,
        };
        return existing.id;
      }
      if (existing.status === 'completed' && !options?.forceRedownload) {
        this.scraper.log(
          `Download already completed for "${movieTitle}". Preserving existing file.`,
          'info',
        );
        this.lastStartOutcome = {
          id: existing.id,
          outcome: 'already_completed',
          existingStatus: 'completed',
          resolution: existing.resolution,
        };
        return existing.id;
      }
      // If failed/cancelled (or explicit forceRedownload), replace old record
      this.downloads = this.downloads.filter(
        d => d.downloadUrl !== downloadUrl,
      );
    }

    // 2. Normalize protocol-relative URLs (e.g. //site.com -> https://site.com)
    let finalUrl = downloadUrl;
    if (finalUrl.startsWith('//')) {
      finalUrl = 'https:' + finalUrl;
    }

    // 3. Clean unique filename (title + quality + size + short URL hash)
    const sanitizedTitle =
      movieTitle
        .replace(/[^a-zA-Z0-9_\-\s]/g, '')
        .trim()
        .replace(/\s+/g, '_') || 'Movie';
    const qualityTag = normalizeQualityTag(options?.resolution);
    const sizeTag =
      fileSize && fileSize.trim().toLowerCase() !== 'unknown size'
        ? fileSize.replace(/[^a-zA-Z0-9._-]/g, '')
        : '';
    const urlHash = hashUrlShort(finalUrl);
    const extension = this.getFileExtension(finalUrl);
    const fileName =
      [sanitizedTitle, qualityTag, sizeTag, urlHash]
        .filter(Boolean)
        .join('_') + extension;

    this.scraper.log(
      `Enqueuing download via system manager: ${fileName}`,
      'info',
    );

    // 3b. Request notification permission on Android 13+ (best-effort)
    if (Platform.OS === 'android' && Number(Platform.Version) >= 33) {
      try {
        await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
        );
      } catch {
        // Non-fatal: download still proceeds without notification permission
      }
    }

    // 4. Trigger native enqueue with persistent ID
    const id =
      Date.now().toString() + '_' + Math.floor(Math.random() * 1000).toString();
    try {
      await NativeModules.DownloadModule.enqueueDownload(id, finalUrl, movieTitle, fileName);
      const newRecord: DownloadRecord = {
        id,
        movieTitle,
        fileSize,
        downloadUrl: finalUrl,
        fileName,
        progress: 0,
        downloadSpeed: '0.0 MB/s',
        downloadedSize: '0.0 MB',
        eta: '--:--',
        status: 'pending',
        logs: [
          `[${new Date().toLocaleTimeString()}] Download enqueued via system DownloadManager (ID: ${id})`,
        ],
        addedAt: Date.now(),
        lastBytesDownloaded: 0,
        lastUpdated: Date.now(),
        imageUrl,
        moviePageUrl,
        resolution: options?.resolution,
      };

      this.downloads = [newRecord, ...this.downloads];
      this.lastStartOutcome = {
        id,
        outcome: 'started',
        existingStatus: 'pending',
        resolution: options?.resolution,
      };
      await this.persist();
      this.notifyListeners();
      setTimeout(() => {
        this.syncStatus();
      }, 250);
      return id;
    } catch (err: any) {
      this.scraper.log(`Native enqueue failed: ${err.message}`, 'error');
      throw err;
    }
  }

  public async pauseDownload(id: string) {
    const record = this.downloads.find(d => d.id === id);
    if (!record || record.status === 'paused') {
      return;
    }

    this.scraper.log(`Pausing download: "${record.movieTitle}"`, 'info');
    try {
      await NativeModules.DownloadModule.pauseDownload(id);
      record.status = 'paused';
      record.downloadSpeed = '0.0 MB/s';
      record.eta = 'Paused';
      record.logs.unshift(
        `[${new Date().toLocaleTimeString()}] Download paused (keeping partial file and task record)`,
      );

      await this.persist();
      this.notifyListeners();
      setTimeout(() => {
        this.syncStatus();
      }, 250);
    } catch (err: any) {
      this.scraper.log(
        `Failed to pause download task: ${err.message}`,
        'error',
      );
    }
  }

  public async resumeDownload(id: string) {
    const record = this.downloads.find(d => d.id === id);
    if (
      !record ||
      (record.status !== 'paused' &&
        record.status !== 'cancelled' &&
        record.status !== 'failed')
    ) {
      return;
    }

    const actionText = record.status === 'paused' ? 'Resuming' : 'Retrying';
    this.scraper.log(`${actionText} download: "${record.movieTitle}"`, 'info');
    try {
      await NativeModules.DownloadModule.enqueueDownload(
        record.id,
        record.downloadUrl,
        record.movieTitle,
        record.fileName,
      );
      record.status = 'pending';
      record.lastBytesDownloaded = 0;
      record.lastUpdated = Date.now();
      record.logs.unshift(
        `[${new Date().toLocaleTimeString()}] ${actionText} download. Resumed task (ID: ${
          record.id
        })`,
      );

      await this.persist();
      this.notifyListeners();
      setTimeout(() => {
        this.syncStatus();
      }, 250);
    } catch (err: any) {
      this.scraper.log(
        `Failed to resume download task: ${err.message}`,
        'error',
      );
    }
  }

  public async cancelDownload(id: string) {
    const record = this.downloads.find(d => d.id === id);
    if (!record) {
      return;
    }

    this.scraper.log(`Cancelling download: "${record.movieTitle}"`, 'info');
    try {
      await NativeModules.DownloadModule.cancelDownload(id);
      record.status = 'cancelled';
      record.progress = 0;
      record.downloadSpeed = '0.0 MB/s';
      record.eta = '--:--';
      record.logs.unshift(
        `[${new Date().toLocaleTimeString()}] Download cancelled by user.`,
      );

      await this.persist();
      this.notifyListeners();
      setTimeout(() => {
        this.syncStatus();
      }, 250);
    } catch (err: any) {
      this.scraper.log(
        `Failed to cancel download task: ${err.message}`,
        'error',
      );
    }
  }

  public async removeDownloadRecord(id: string) {
    const record = this.downloads.find(d => d.id === id);
    if (record) {
      try {
        // Always attempt to cancel/remove the task natively from the system DownloadManager database,
        // which deletes the associated file (even if completed or paused).
        await NativeModules.DownloadModule.cancelDownload(id);
      } catch (e) {}
    }
    this.downloads = this.downloads.filter(d => d.id !== id);
    await this.persist();
    this.notifyListeners();
  }

  private startSync() {
    if (this.syncTimer) {
      clearInterval(this.syncTimer);
    }
    this.syncTimer = setInterval(() => this.syncStatus(), 2000);
  }

  private async syncStatus() {
    let changed = false;

    for (const record of this.downloads) {
      if (
        record.status === 'completed' ||
        record.status === 'failed' ||
        record.status === 'cancelled'
      ) {
        continue;
      }

      try {
        const nativeStatus = await NativeModules.DownloadModule.getDownloadStatus(record.id);

        // Anti-race condition check: verify if the record was paused, cancelled, completed,
        // or deleted during the asynchronous native status call.
        const currentRecord = this.downloads.find(d => d.id === record.id);
        if (
          !currentRecord ||
          currentRecord.status === 'completed' ||
          currentRecord.status === 'failed' ||
          currentRecord.status === 'cancelled'
        ) {
          continue;
        }

        const now = Date.now();
        const timeDiffSec = (now - record.lastUpdated) / 1000;

        if (nativeStatus.status === 'RUNNING') {
          record.status = 'downloading';
          const totalBytes = nativeStatus.bytesTotal;
          const currentBytes = nativeStatus.bytesDownloaded;

          if (totalBytes > 0) {
            record.progress = (currentBytes / totalBytes) * 100;
          }

          // Calculate speed
          if (timeDiffSec > 0.5) {
            if (
              record.lastBytesDownloaded === 0 ||
              record.lastBytesDownloaded > currentBytes
            ) {
              record.lastBytesDownloaded = currentBytes;
            }
            const bytesDiff = Math.max(
              0,
              currentBytes - record.lastBytesDownloaded,
            );
            const speedBytesPerSec = bytesDiff / timeDiffSec;

            // Format speed
            if (speedBytesPerSec > 1024 * 1024) {
              record.downloadSpeed = `${(
                speedBytesPerSec /
                (1024 * 1024)
              ).toFixed(1)} MB/s`;
            } else {
              record.downloadSpeed = `${(speedBytesPerSec / 1024).toFixed(
                1,
              )} KB/s`;
            }

            // Calculate ETA
            if (totalBytes > 0 && speedBytesPerSec > 100) {
              const remainingBytes = Math.max(0, totalBytes - currentBytes);
              const remainingSec = remainingBytes / speedBytesPerSec;
              record.eta = formatDownloadEta(remainingSec);
            } else {
              record.eta = '--:--';
            }

            record.lastBytesDownloaded = currentBytes;
            record.lastUpdated = now;
          }

           record.downloadedSize = formatSize(currentBytes);
          changed = true;
        } else if (nativeStatus.status === 'SUCCESSFUL') {
          record.status = 'completed';
          record.progress = 100;
          record.downloadSpeed = '0.0 MB/s';
          record.eta = 'Finished';

          record.downloadedSize =
            nativeStatus.bytesTotal > 0
              ? formatSize(nativeStatus.bytesTotal)
              : 'Unknown';
          record.logs.unshift(
            `[${new Date().toLocaleTimeString()}] Download completed successfully!`,
          );

          changed = true;
        } else if (nativeStatus.status === 'FAILED') {
          record.status = 'failed';
          record.downloadSpeed = '0.0 MB/s';
          record.eta = '--:--';
          record.logs.unshift(
            `[${new Date().toLocaleTimeString()}] Download task failed natively (Reason code: ${
              nativeStatus.reason
            })`,
          );

          changed = true;
        } else if (nativeStatus.status === 'PENDING') {
          record.status = 'pending';
          record.downloadSpeed = '0.0 MB/s';
          record.eta = 'Waiting in queue...';
          changed = true;
        } else if (nativeStatus.status === 'RETRYING') {
          record.status = 'pending';
          record.downloadSpeed = '0.0 MB/s';
          record.eta = 'Retrying connection...';
          changed = true;
        } else if (nativeStatus.status === 'PAUSED') {
          record.status = 'paused';
          record.downloadSpeed = '0.0 MB/s';
          record.eta = 'Waiting for network...';
          changed = true;
        } else if (nativeStatus.status === 'UNKNOWN') {
          // If it was downloading/pending but native says UNKNOWN (meaning removed or deleted), mark it failed
          record.status = 'failed';
          record.logs.unshift(
            `[${new Date().toLocaleTimeString()}] Download cancelled or disappeared from system queue.`,
          );
          changed = true;
        }
      } catch (err: any) {
        this.scraper.log(
          `Failed to sync download ID ${record.id}: ${err.message}`,
          'error',
        );
      }
    }

    if (changed) {
      await this.persist();
      this.notifyListeners();
    }
  }

  private getFileExtension(url: string): string {
    const lowerUrl = url.toLowerCase();
    if (lowerUrl.includes('.mp4')) {
      return '.mp4';
    }
    if (lowerUrl.includes('.mkv')) {
      return '.mkv';
    }
    if (lowerUrl.includes('.avi')) {
      return '.avi';
    }
    if (lowerUrl.includes('.zip')) {
      return '.zip';
    }
    return '.mkv'; // Default movie fallback
  }
}
