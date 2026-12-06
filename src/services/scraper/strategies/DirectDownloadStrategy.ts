import {BaseStrategy} from './BaseStrategy';
import {BrowserSession} from '../models/Session';
import {ScraperCommand} from '../models/Commands';
import {ScraperState} from '../models/States';
import {parseDirectDownloadPage} from '../../detail.parser';
import {parseUrl} from '../../../utils/url';

export class DirectDownloadStrategy implements BaseStrategy {
  public readonly name = 'DirectDownload';

  public supports(_url: string): boolean {
    return true; // Catch-all fallback strategy
  }

  public classify(
    session: BrowserSession,
    bodyText: string,
    title: string,
    html: string,
  ): {type: ScraperState; confidence: number; details?: string} | null {
    const titleLower = title.toLowerCase();
    const bodyTextLower = bodyText.toLowerCase();

    // 1. Cloudflare Check
    if (
      titleLower.includes('cloudflare') ||
      titleLower.includes('just a moment') ||
      html.includes('cf-challenge') ||
      html.includes('challenge-form')
    ) {
      return {
        type: 'PAGE_LOADING',
        confidence: 0.95,
        details: 'Cloudflare security challenge active',
      };
    }

    // 2. Verification Check
    if (
      html.includes('g-recaptcha') ||
      html.includes('h-captcha') ||
      html.includes('cf-turnstile') ||
      /verify you are human|i am human|confirm you are human/i.test(
        bodyTextLower,
      )
    ) {
      return {
        type: 'MEDIATOR_READY',
        confidence: 0.85,
        details: 'Verification captcha page detected',
      };
    }

    // 3. Server/Direct file check on current URL or already-rendered direct links in DOM
    const isDirectUrl = this.isDirectFileUrl(session.currentUrl);
    if (session.targetType === 'direct-file' && isDirectUrl) {
      return {
        type: 'DOWNLOAD_READY',
        confidence: 0.95,
        details: 'Final direct download URL reached',
      };
    }

    const directLinks = this.extractDirectLinks(
      html,
      session.currentUrl,
      session.targetType === 'direct-links',
    );
    if (directLinks.length > 0) {
      return {
        type: 'DOWNLOAD_READY',
        confidence: 0.95,
        details: `Extracted ${directLinks.length} direct download link(s) from DOM`,
      };
    }

    // 4. Countdown / waiting state check
    const hasWaitKeywords = /wait\s*\d+|please wait|seconds|sec|timer/i.test(
      bodyTextLower,
    );
    const countdownMatch = bodyTextLower.match(
      /\b(\d+)\s*(?:s|sec|second|seconds)\b/i,
    );
    if (hasWaitKeywords && countdownMatch) {
      return {
        type: 'MEDIATOR_WAITING_TIMER',
        confidence: 0.85,
        details: `Countdown timer found (${countdownMatch[1]}s)`,
      };
    }

    if (
      /please\s*wait\s*\.{2,}|generating\s+(?:your\s+)?(?:download\s+)?link|preparing\s+(?:your\s+)?download/i.test(
        bodyTextLower,
      )
    ) {
      return {
        type: 'MEDIATOR_WAITING_TIMER',
        confidence: 0.8,
        details: 'Link generation wait indicator active',
      };
    }

    return {
      type: 'MEDIATOR_READY',
      confidence: 0.5,
      details: 'Generic mediator fallback',
    };
  }

  public findPrimaryAction(
    session: BrowserSession,
    candidates: any[],
  ): ScraperCommand | null {
    const sorted = [...candidates].sort((a, b) => b.score - a.score);
    const best = sorted[0];
    if (best && best.score >= 20) {
      return {
        id: Math.random().toString(36).substring(7),
        type: 'CLICK',
        selector: best.label,
        delayMs: 1000,
      };
    }
    return null;
  }

  public extract(
    session: BrowserSession,
    html: string,
    finalUrl: string,
  ): {label: string; url: string}[] | null {
    const directLinks = this.extractDirectLinks(
      html,
      finalUrl,
      session.targetType === 'direct-links',
    );
    if (directLinks.length > 0) {
      return directLinks;
    }
    return null; // fallback to generic DOM link extraction in engine
  }

  private extractDirectLinks(
    html: string,
    pageUrl: string,
    includeMirrorHosts = false,
  ): {label: string; url: string}[] {
    if (!html || !pageUrl) {
      return [];
    }
    try {
      const pageHost = parseUrl(pageUrl)?.hostname || '';
      const parsed = parseDirectDownloadPage(html, pageUrl);
      return parsed.filter(
        link =>
          this.isDirectFileUrl(link.url) ||
          (includeMirrorHosts && this.isKnownMirrorHostUrl(link.url, pageHost)),
      );
    } catch {
      return [];
    }
  }

  private isKnownMirrorHostUrl(url: string, pageHost: string): boolean {
    const host = parseUrl(url)?.hostname || '';
    if (!host || host === pageHost) {
      return false;
    }
    return (
      host.includes('hubcloud') ||
      host.includes('hubcdn') ||
      host.includes('hubdrive') ||
      host.includes('gdflix') ||
      host.includes('gdtot') ||
      host.includes('filepress') ||
      host.includes('vcloud') ||
      host.includes('gofile.io') ||
      host.includes('mega.nz') ||
      host.includes('pixeldrain') ||
      host.includes('drive.google.com') ||
      host.includes('mediafire.com') ||
      host.includes('vikingfile') ||
      host.includes('filesdl') ||
      host.includes('fastcloud') ||
      host.includes('buzzheavier') ||
      host.includes('bzzhr')
    );
  }

  private isDirectFileUrl(url: string): boolean {
    if (!url) {
      return false;
    }
    const lower = url.toLowerCase();
    const parsed = parseUrl(url);
    const host = parsed?.hostname || '';
    const pathname = parsed?.pathname.toLowerCase() || '';

    return (
      host.includes('cloudflarestorage.com') ||
      host.endsWith('.r2.dev') ||
      host.includes('backblazeb2.com') ||
      host.includes('storage.googleapis.com') ||
      host.includes('video-downloads.googleusercontent.com') ||
      host.includes('s3.amazonaws.com') ||
      lower.includes('pixeldrain.com/api/file/') ||
      lower.includes('drive.google.com/uc') ||
      pathname.endsWith('/download.php') ||
      /\.(mkv|mp4|avi|zip|rar|tar|gz|mov|wmv|7z|dmg|iso|mp3|m4a|epub|pdf)(\?|#|$)/i.test(
        lower,
      )
    );
  }
}
