import {BrowserSession} from './BrowserSession';
import {ClickRecord} from '../models/Session';
import {stripHashAndParams} from '../../../utils/url';

export class ClickHistory {
  private readonly cooldownMs = 3000; // 3s cooldown between identical clicks
  private sessionClickedActions: Set<string> = new Set();
  private lastTimedOutAction: {
    selector: string;
    text: string;
    fingerprint: string;
    timestamp: number;
  } | null = null;

  public normalizeUrl(rawUrl: string): string {
    if (!rawUrl) {
      return '';
    }
    const volatileParams = [
      'utm_source',
      'utm_medium',
      'utm_campaign',
      'utm_term',
      'utm_content',
      'scrwidth',
      'scrheight',
      'tz',
      'ship',
      'sub3',
      'res',
      'dev',
      'ifid',
      'ibid',
      'uidm',
    ];
    return stripHashAndParams(rawUrl, volatileParams);
  }

  private normalizeText(text: string): string {
    return text.trim().toLowerCase().replace(/\s+/g, ' ');
  }

  public getActionKey(
    url: string,
    text: string,
    tagName: string,
    href = '',
  ): string {
    const normalizedUrl = this.normalizeUrl(url);
    const normalizedText = this.normalizeText(text);
    const normalizedHref = href ? this.normalizeUrl(href) : '';
    return [
      normalizedUrl,
      (tagName || 'a').toLowerCase(),
      normalizedText,
      normalizedHref,
    ].join('|');
  }

  public clearSessionHistory(): void {
    this.sessionClickedActions.clear();
    this.lastTimedOutAction = null;
    console.log('[ClickHistory] Session action history cleared for new session.');
  }

  public registerTimedOutAction(
    selector: string,
    text: string,
    fingerprint: string,
  ): void {
    this.lastTimedOutAction = {
      selector,
      text,
      fingerprint,
      timestamp: Date.now(),
    };
  }

  public clearTimedOutAction(): void {
    this.lastTimedOutAction = null;
  }

  public rollbackClick(
    session: BrowserSession,
    selector: string,
    text = '',
    tagName = 'a',
    href = '',
  ): void {
    // Reconstruct the exact key from the recorded ClickRecord if caller did not supply text
    const recorded = session.data.clickHistory
      .slice()
      .reverse()
      .find(c => c.selector === selector);

    const resolvedText = text || recorded?.text || '';
    const resolvedTag = recorded?.tagName || tagName || 'a';
    const resolvedHref = href || recorded?.href || '';

    const actionKey = this.getActionKey(
      session.data.currentUrl,
      resolvedText,
      resolvedTag,
      resolvedHref,
    );
    this.sessionClickedActions.delete(actionKey);
    session.removeLastClickRecord(selector);
  }

  public isClickAllowed(
    session: BrowserSession,
    selector: string,
    text: string,
    fingerprint: string,
    tagName = 'a',
    href = '',
  ): boolean {
    const history = session.data.clickHistory;
    const now = Date.now();
    const actionKey = this.getActionKey(
      session.data.currentUrl,
      text,
      tagName,
      href,
    );

    // Check if action was already clicked in this download session
    if (this.sessionClickedActions.has(actionKey)) {
      const lastClickOnKey = history
        .slice()
        .reverse()
        .find(c => {
          const k = this.getActionKey(
            c.url,
            c.text,
            c.tagName || 'a',
            c.href || '',
          );
          return k === actionKey;
        });

      const hasNavigated =
        lastClickOnKey &&
        session.data.navigationCount > (lastClickOnKey.navigationCount || 0);

      if (!hasNavigated) {
        const scraper =
          require('../../scraper.service').ScraperService.getInstance();
        scraper.log(
          `[ClickHistory] ACTION_SKIPPED: Previously clicked action "${actionKey}" on ${session.data.currentUrl} without navigation transition — blocking to prevent loop.`,
        );
        session.addWarning(
          `ACTION_SKIPPED: Disallowed repeat click of "${text}" on ${session.data.currentUrl}`,
        );
        return false;
      }
    }

    // Check if action timed out on the exact same fingerprint
    if (this.lastTimedOutAction) {
      const isSameFp = this.lastTimedOutAction.fingerprint === fingerprint;
      const isSameSel =
        this.lastTimedOutAction.selector === selector ||
        (this.lastTimedOutAction.text === text && text.length > 0);
      if (isSameFp && isSameSel) {
        session.addWarning(
          `Timed-out action protection: Disallowed immediate re-click of timed-out button "${text}" on unchanged fingerprint "${fingerprint}"`,
        );
        return false;
      }
    }

    // Check if exact same button was clicked recently on the SAME fingerprint
    const recentClick = history.find(click => {
      const isSameFingerprint = click.fingerprint === fingerprint;
      const isSameButton =
        click.selector === selector || (click.text === text && text.length > 0);
      const isWithinCooldown = now - click.timestamp < this.cooldownMs;
      return isSameFingerprint && isSameButton && isWithinCooldown;
    });

    if (recentClick) {
      session.addWarning(
        `Cooldown active: Blocked duplicate click on button "${text}"`,
      );
      return false;
    }

    // Loop protection: Check if we have clicked the exact same fingerprint too many times
    const fingerprintClicks = history.filter(
      click => click.fingerprint === fingerprint && click.selector === selector,
    );
    if (fingerprintClicks.length >= 3) {
      session.addWarning(
        `Loop protection: Fingerprint "${fingerprint}" has already been clicked ${fingerprintClicks.length} times`,
      );
      return false;
    }

    return true;
  }

  public registerClick(
    session: BrowserSession,
    selector: string,
    text: string,
    fingerprint: string,
    tagName = 'a',
    href = '',
    xpath = '',
  ): void {
    const actionKey = this.getActionKey(
      session.data.currentUrl,
      text,
      tagName,
      href,
    );
    this.sessionClickedActions.add(actionKey);

    const scraper =
      require('../../scraper.service').ScraperService.getInstance();
    scraper.log(`[ScraperEngine] ACTION_RECORDED: ${actionKey}`);

    const record: Omit<ClickRecord, 'clickCount'> = {
      url: session.data.currentUrl,
      xpath,
      selector,
      text,
      fingerprint,
      timestamp: Date.now(),
      stateBeforeClick: session.data.currentState,
      navigationCount: session.data.navigationCount,
      tagName,
      href,
    };
    session.addClickRecord(record);
  }
}
