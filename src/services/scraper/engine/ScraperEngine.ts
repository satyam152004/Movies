import { EventBus } from './EventBus';
import { CommandQueue } from './CommandQueue';
import { BrowserSession } from './BrowserSession';
import { ClickHistory } from './ClickHistory';
import { Diagnostics } from './Diagnostics';
import { RetryManager } from './RetryManager';
import { StrategyRegistry } from './StrategyRegistry';
import { StateMachine } from './StateMachine';
import { BrowserEvent, DownloadEvent } from '../models/Events';
import { getQueryParam } from '../../../utils/url';
import { ScraperCommand } from '../models/Commands';
import { ScraperSessionRequest, ScraperSessionResult } from '../../scraper.types';

import { getAgentCommandAPI } from '../browser/injected';

export class ScraperEngine {
  private eventBus: EventBus;
  private commandQueue: CommandQueue;
  private clickHistory: ClickHistory;
  private retryManager: RetryManager;
  private strategyRegistry: StrategyRegistry;
  private stateMachine: StateMachine;

  private session: BrowserSession | null = null;
  private injectJS: (script: string, commandId?: string) => void;
  private onCompleted: (
    result: ScraperSessionResult | null,
    error?: any,
  ) => void;
  private initTimeout?: ReturnType<typeof setTimeout>;
  private postClickGraceTimeout?: ReturnType<typeof setTimeout>;
  private isActionPending = false;
  private isClickAcknowledged = false;
  private webViewLoading = false;
  private lastStableFingerprint = '';
  private lastProcessedFingerprint = '';
  private lastProcessedUrl = '';
  private activeCommandId: string | null = null;
  private dispatchedCommandId: string | null = null;
  private fpLoopCount: Map<string, number> = new Map();
  private pendingScans: Set<string> = new Set();
  private pendingFingerprintScan = false;
  private isTerminal = false;

  constructor(
    injectJS: (script: string, commandId?: string) => void,
    onCompleted: (result: ScraperSessionResult | null, error?: any) => void,
  ) {
    this.injectJS = injectJS;
    this.onCompleted = onCompleted;

    this.eventBus = new EventBus();
    this.clickHistory = new ClickHistory();
    this.retryManager = new RetryManager();
    this.strategyRegistry = StrategyRegistry.getInstance();
    this.stateMachine = new StateMachine();

    this.commandQueue = new CommandQueue(
      async cmd => this.executeCommandOnAgent(cmd),
      cmd => this.shouldExecuteCommand(cmd),
    );

    this.setupEventHandlers();
  }

  private shouldExecuteCommand(cmd: ScraperCommand): boolean {
    if (this.isTerminal || !this.session) {
      const scraper =
        require('../../scraper.service').ScraperService.getInstance();
      scraper.log(
        `[CommandQueue] DROP commandId=${cmd.id} type=${cmd.type} reason=session_terminal_or_null`,
      );
      return false;
    }
    if (cmd.type === 'GET_FINGERPRINT' || cmd.type === 'NAVIGATE') {
      return true;
    }
    if (cmd.type === 'CLICK') {
      const isCurrentActive =
        this.isActionPending &&
        this.activeCommandId === cmd.id &&
        this.dispatchedCommandId !== cmd.id;

      const scraper =
        require('../../scraper.service').ScraperService.getInstance();

      if (!isCurrentActive) {
        scraper.log(
          `[CommandQueue] DROP commandId=${cmd.id} reason=stale_or_inactive (activeCmdId=${this.activeCommandId}, dispatchedCmdId=${this.dispatchedCommandId}, isActionPending=${this.isActionPending}, state=${this.session.data.currentState})`,
        );
        scraper.log(
          `[ActionLifecycle] CLICK_CANCELLED commandId=${cmd.id} reason=stale_or_inactive`,
        );
        if (
          cmd.selector &&
          this.session &&
          this.activeCommandId === cmd.id &&
          this.dispatchedCommandId !== cmd.id
        ) {
          this.clickHistory.rollbackClick(this.session, cmd.selector, '');
        }
        return false;
      }

      scraper.log(
        `[CommandQueue] VALIDATION commandId=${cmd.id} result=VALID (activeCmdId=${this.activeCommandId}, state=${this.session.data.currentState})`,
      );
      return true;
    }
    return true;
  }

  private startInitTimeout(): void {
    this.clearInitTimeout();
    this.initTimeout = setTimeout(() => {
      if (!this.session) {
        return;
      }
      if (this.session.data.currentState === 'INIT') {
        this.stopSession('WebView initialization timeout');
      }
    }, 25000);
  }

  private clearInitTimeout(): void {
    if (this.initTimeout) {
      clearTimeout(this.initTimeout);
      this.initTimeout = undefined;
    }
  }

  private finishAction(
    reason: string,
    commandId?: string,
  ): void {
    if (!this.isActionPending) {
      return;
    }

    if (
      commandId &&
      this.activeCommandId &&
      commandId !== this.activeCommandId
    ) {
      console.log(
        `[ScraperEngine] Ignoring completion for stale command ${commandId}`,
      );
      return;
    }

    this.isActionPending = false;
    this.isClickAcknowledged = false;
    this.activeCommandId = null;
    this.dispatchedCommandId = null;
    this.clearActionTransitionTimeout();
    this.clearPostClickGraceTimeout();

    const scraper =
      require('../../scraper.service').ScraperService.getInstance();

    scraper.log(`[ScraperEngine] Action finished (${reason}).`);
    this.enqueueSingleFingerprintScan(`action_finished:${reason}`);
  }

  private pendingScanTimeout?: ReturnType<typeof setTimeout>;

  private resetPendingFingerprintScan(): void {
    this.pendingFingerprintScan = false;
    if (this.pendingScanTimeout) {
      clearTimeout(this.pendingScanTimeout);
      this.pendingScanTimeout = undefined;
    }
  }

  private requestFingerprintScan(
    reason: string,
    delayMs?: number,
  ): void {
    if (this.isTerminal || !this.session) {
      return;
    }

    // Force reset pending lock for high-priority page lifecycle transitions,
    // except redundant load_end while already polling a mediator timer
    const isTimerWaiting =
      this.session.data.currentState === 'MEDIATOR_WAITING_TIMER';
    if (reason === 'load_end' && isTimerWaiting && this.pendingFingerprintScan) {
      return;
    }

    const isPriorityLifecycle =
      reason.startsWith('init_scan') ||
      reason.startsWith('load_end') ||
      reason.startsWith('action_finished') ||
      reason.startsWith('retry_scan');

    if (isPriorityLifecycle) {
      this.resetPendingFingerprintScan();
    }

    if (this.pendingFingerprintScan) {
      if (reason !== 'dom_mutation' && reason !== 'idle_scan') {
        const scraper =
          require('../../scraper.service').ScraperService.getInstance();
        scraper.log(
          `[ScraperEngine] Fingerprint scan already pending; skipping (${reason})`,
        );
      }
      return;
    }

    this.pendingFingerprintScan = true;

    // Safety timeout: reset pending lock after 4s if WebView drops in-flight scan during page navigation
    if (this.pendingScanTimeout) {
      clearTimeout(this.pendingScanTimeout);
    }
    this.pendingScanTimeout = setTimeout(() => {
      if (this.pendingFingerprintScan) {
        const scraper =
          require('../../scraper.service').ScraperService.getInstance();
        scraper.log(
          `[ScraperEngine] Pending fingerprint scan timed out (4s); resetting lock.`,
        );
        this.resetPendingFingerprintScan();
      }
    }, 4000);

    const scraper =
      require('../../scraper.service').ScraperService.getInstance();
    scraper.log(`[ScraperEngine] RESCAN_TRIGGERED (${reason})`);

    const id = `fingerprint_${reason}_${Date.now()}`;
    this.commandQueue.enqueue({
      id,
      type: 'GET_FINGERPRINT',
      delayMs,
    });
  }

  private enqueueSingleFingerprintScan(
    reason: string,
    delayMs?: number,
  ): void {
    this.requestFingerprintScan(reason, delayMs);
  }

  private actionTransitionTimeout?: ReturnType<typeof setTimeout>;

  private startActionTransitionTimeout(
    commandId: string,
    actionText: string,
    selector: string,
    fingerprint: string,
  ): void {
    this.clearActionTransitionTimeout();
    const scraper =
      require('../../scraper.service').ScraperService.getInstance();
    scraper.log(
      `[ScraperEngine] ACTION_RUNNING started commandId=${commandId} action="${actionText}" fingerprint=${fingerprint} timeout=6000ms`,
    );

    this.actionTransitionTimeout = setTimeout(() => {
      if (this.session && this.isActionPending) {
        const wasDispatched = this.dispatchedCommandId === commandId;

        if (!wasDispatched) {
          scraper.log(
            `[ScraperEngine] Action timeout before CLICK dispatch; rolling back ClickHistory commandId=${commandId}`,
          );
          this.clickHistory.rollbackClick(this.session, selector, '');
          this.finishAction('action_timeout_before_dispatch', commandId);
          return;
        }

        scraper.log(
          `[ScraperEngine] Bounded action transition timeout (6s) reached action="${actionText}" commandId=${commandId} fingerprint=${fingerprint} resetting isActionPending`,
        );

        if (!this.isClickAcknowledged) {
          this.clickHistory.rollbackClick(this.session, selector, actionText);
        } else {
          this.clickHistory.registerTimedOutAction(
            selector,
            actionText,
            fingerprint,
          );
        }

        const startTime =
          (this.session.data.diagnostics as any)?.startTime || Date.now();
        this.session.addStructuredDiagnostic({
          timestamp: Date.now() - startTime,
          url: this.session.data.currentUrl,
          fingerprint: fingerprint,
          state: this.session.data.currentState,
          strategy: this.session.data.activeStrategyName || 'Unknown',
          action: 'ACTION_TRANSITION_TIMEOUT',
          confidence: 0.1,
          details: `Bounded action transition timeout (6s) reached for action "${actionText}"`,
          pendingCommand: commandId,
          pendingAction: actionText,
          webViewLoading: this.webViewLoading,
          actionTransitionElapsedMs: 6000,
        });

        this.finishAction('action_transition_timeout_6s', commandId);
        if (this.session.data.currentState === 'ACTION_RUNNING') {
          this.session.updateState('CLASSIFYING');
        }
      }
    }, 6000);
  }

  private clearActionTransitionTimeout(): void {
    if (this.actionTransitionTimeout) {
      clearTimeout(this.actionTransitionTimeout);
      this.actionTransitionTimeout = undefined;
    }
  }

  private clearPostClickGraceTimeout(): void {
    if (this.postClickGraceTimeout) {
      clearTimeout(this.postClickGraceTimeout);
      this.postClickGraceTimeout = undefined;
    }
  }

  private exhaustedPageUrls: Set<string> = new Set();

  public startSession(request: ScraperSessionRequest): void {
    this.isTerminal = false;
    this.session = new BrowserSession(
      request.id,
      request.url,
      request.targetType,
      request.maxRedirects || 25,
      request.maxClicks || 40,
      request.maxRuntime || 90000,
      request.maxIdleWait || 5000,
    );

    this.isActionPending = false;
    this.isClickAcknowledged = false;
    this.webViewLoading = false;
    this.lastStableFingerprint = '';
    this.activeCommandId = null;
    this.dispatchedCommandId = null;
    this.fpLoopCount.clear();
    this.exhaustedPageUrls.clear();
    this.clickHistory.clearSessionHistory();

    console.log(
      `[ScraperEngine] Started session ${request.id} for target: ${request.targetType}`,
    );

    this.startInitTimeout();
  }

  public handleWebViewLoadStart(url: string): void {
    if (!this.session) {
      return;
    }
    this.clearInitTimeout();
    this.resetPendingFingerprintScan();
    if (this.session.data.currentState === 'ACTION_RUNNING') {
      const scraper =
        require('../../scraper.service').ScraperService.getInstance();
      scraper.log(
        `[ScraperEngine] ACTION_RUNNING navigation detected url=${url}`,
      );
    }
    if (url && url !== this.session.data.currentUrl) {
      this.clearActionTransitionTimeout();
    }
    this.webViewLoading = true;
    console.log('[ScraperEngine] onLoadStart:', url);
    this.eventBus.emit({
      type: 'WEBVIEW_LOAD_START',
      url: url || this.session.data.currentUrl,
      timestamp: Date.now(),
    });
  }

  public handleWebViewLoadEnd(url: string): void {
    if (!this.session || this.isTerminal) {
      return;
    }
    this.clearInitTimeout();
    this.webViewLoading = false;
    console.log('[ScraperEngine] onLoadEnd:', url);
    this.eventBus.emit({
      type: 'WEBVIEW_LOAD_END',
      url: url || this.session.data.currentUrl,
      timestamp: Date.now(),
    });

    console.log('[ScraperEngine] Injecting page analyzer');
    this.injectJS(getAgentCommandAPI());
    this.enqueueSingleFingerprintScan('load_end');
  }

  public handleWebViewNavigation(url: string, loading: boolean): void {
    if (!this.session) {
      return;
    }
    this.clearInitTimeout();
    this.webViewLoading = loading;
    console.log('[ScraperEngine] onNavigationStateChange:', { url, loading });
    this.eventBus.emit({
      type: 'WEBVIEW_NAVIGATION',
      url: url || this.session.data.currentUrl,
      loading,
      timestamp: Date.now(),
    });
  }

  public handleWebViewError(nativeEvent: any): void {
    if (!this.session) {
      return;
    }
    console.warn('[ScraperEngine] WebView error:', nativeEvent);
    this.eventBus.emit({
      type: 'WEBVIEW_ERROR',
      url: nativeEvent.url || this.session.data.currentUrl,
      timestamp: Date.now(),
      message: nativeEvent.description || 'WebView content load error',
    });
  }

  public handleWebViewHttpError(nativeEvent: any): void {
    if (!this.session) {
      return;
    }
    console.warn('[ScraperEngine] WebView HTTP error:', nativeEvent);
  }

  public handleDirectFileCaptured(
    url: string,
    label = 'Direct Download',
  ): void {
    if (!this.session || this.isTerminal || !url) {
      return;
    }
    this.clearInitTimeout();
    this.session.updateUrl(url);
    this.session.addStructuredDiagnostic({
      action: 'EXTRACT',
      mirrors: [{label, url}],
      html: '',
    });
    this.eventBus.emit({
      type: 'SUCCESS',
      url,
      timestamp: Date.now(),
      mirrors: [{label, url}],
      html: '',
    } as DownloadEvent);
  }

  public handleBrowserMessage(messageStr: string): void {
    if (!this.session) {
      return;
    }
    this.clearInitTimeout();

    try {
      const parsed = JSON.parse(messageStr);
      if (parsed && parsed.type) {
        const event: BrowserEvent = {
          url: this.session.data.currentUrl,
          timestamp: Date.now(),
          ...parsed,
        };
        this.eventBus.emit(event);
      }
    } catch (err: any) {
      console.error(
        '[ScraperEngine] Failed to parse browser event message:',
        err,
      );
    }
  }

  public stopSession(errorReason?: string): void {
    if (this.isTerminal) {
      return;
    }
    this.isTerminal = true;

    if (!this.session) {
      return;
    }

    this.clearInitTimeout();

    const report = Diagnostics.generateStructuredReport(
      this.session,
      errorReason || 'Success',
    );

    if (errorReason) {
      this.onCompleted(null, errorReason);
    } else {
      console.log(
        `[ScraperEngine] Session completed successfully in ${report.duration}ms`,
      );
      const result: ScraperSessionResult = {
        html:
          this.session.data.diagnostics.structuredDiagnostics[0]?.html || '',
        finalUrl: this.session.data.currentUrl,
        pageType: 'SUCCESS',
        redirectCount: this.session.data.navigationCount,
        clickCount: this.session.data.clickHistory.length,
        mirrorCount:
          this.session.data.diagnostics.structuredDiagnostics.find(
            (d: any) => d.mirrors,
          )?.mirrors?.length || 0,
        duration: report.duration,
        history: this.session.data.diagnostics.stateTransitions,
        diagnostics: this.session.data.diagnostics,
        mirrors: this.session.data.diagnostics.structuredDiagnostics.find(
          (d: any) => d.mirrors,
        )?.mirrors,
      };
      this.onCompleted(result);
    }

    this.commandQueue.clear();
    this.eventBus.clear();
    this.session = null;
    this.clearActionTransitionTimeout();
    this.clearPostClickGraceTimeout();
    this.resetPendingFingerprintScan();
    this.clickHistory.clearTimedOutAction();
    this.isActionPending = false;
    this.isClickAcknowledged = false;
    this.activeCommandId = null;
    this.dispatchedCommandId = null;
    this.pendingScans.clear();
    this.fpLoopCount.clear();
    this.webViewLoading = false;
  }

  private setupEventHandlers(): void {
    // 1. Wildcard observer to trace state changes & log
    this.eventBus.subscribe('*', event => {
      if (!this.session) {
        return;
      }

      if (this.session.data.currentState !== 'INIT') {
        this.clearInitTimeout();
      }

      // Update URL if changed
      if (event.url && event.url !== this.session.data.currentUrl) {
        this.session.updateUrl(event.url);
        this.lastStableFingerprint = '';
      }

      // If payload contains fingerprint, update and check for stable fingerprint transition
      if ('fingerprint' in event && event.fingerprint) {
        const fp = event.fingerprint as string;
        this.session.setFingerprint(fp);
        const hasStableFingerprint = Boolean(fp) && fp !== 'none';
        if (hasStableFingerprint) {
          this.webViewLoading = false;
          if (fp !== this.lastStableFingerprint) {
            this.lastStableFingerprint = fp;
            this.clickHistory.clearTimedOutAction();
          }
        }
      }

      // If payload is log, print
      if (event.type === 'LOG') {
        const logEvt = event as any;
        console.log(
          `[BrowserAgent] [${logEvt.logType || 'info'}] ${logEvt.message}`,
        );
      }
    });

    // 1a. Button click acknowledgment subscriber with post-click grace period
    this.eventBus.subscribe('BUTTON_CLICKED', event => {
      const btnEv = event as any;
      const commandId = this.activeCommandId;
      this.isClickAcknowledged = true;
      const scraper =
        require('../../scraper.service').ScraperService.getInstance();
      scraper.log(
        `[ActionLifecycle] CLICK_ACKNOWLEDGED commandId=${commandId || 'unknown'} selector="${btnEv.buttonSelector}"`,
      );
      scraper.log(
        `[ScraperEngine] Button click acknowledged by agent: selector="${btnEv.buttonSelector}" text="${btnEv.buttonText}".`,
      );
      this.clearPostClickGraceTimeout();
      this.postClickGraceTimeout = setTimeout(() => {
        if (this.isActionPending && this.activeCommandId === commandId) {
          this.finishAction('post_click_grace_period', commandId || undefined);
          if (
            this.session &&
            this.session.data.currentState === 'ACTION_RUNNING'
          ) {
            this.session.updateState('CLASSIFYING');
          }
        }
      }, 700);
    });

    this.eventBus.subscribe('CLICK_FAILED', event => {
      if (!this.session || !this.isActionPending) {
        return;
      }
      const btnEv = event as any;
      const commandId = btnEv.commandId || this.activeCommandId;
      if (this.activeCommandId && commandId !== this.activeCommandId) {
        return;
      }
      const scraper =
        require('../../scraper.service').ScraperService.getInstance();
      scraper.log(
        `[ActionLifecycle] CLICK_FAILED commandId=${commandId || 'unknown'} selector="${btnEv.buttonSelector || ''}" reason=${btnEv.reason || 'unknown'}; rolling back ClickHistory and rescanning.`,
      );
      if (btnEv.buttonSelector) {
        this.clickHistory.rollbackClick(
          this.session,
          btnEv.buttonSelector,
          btnEv.buttonText || '',
        );
      }
      this.finishAction('click_target_not_found', commandId || undefined);
      if (
        this.session &&
        this.session.data.currentState === 'ACTION_RUNNING'
      ) {
        this.session.updateState('CLASSIFYING');
      }
    });

    // 1b. Direct WebView Lifecycle Event Subscribers
    this.eventBus.subscribe('WEBVIEW_LOAD_START', event => {
      if (!this.session) {
        return;
      }
      if (
        this.isActionPending &&
        this.activeCommandId &&
        this.dispatchedCommandId !== this.activeCommandId
      ) {
        return;
      }
      this.stateMachine.transition(this.session, event, () => ({
        type: 'PAGE_LOADING',
        confidence: 0.8,
        details: 'WebView load started',
      }));
    });

    this.eventBus.subscribe('WEBVIEW_LOAD_END', event => {
      if (!this.session) {
        return;
      }
      if (
        this.isActionPending &&
        this.activeCommandId &&
        this.dispatchedCommandId !== this.activeCommandId
      ) {
        return;
      }
      this.stateMachine.transition(this.session, event, () => ({
        type: 'PAGE_LOADING',
        confidence: 0.8,
        details: 'WebView load finished',
      }));
    });

    this.eventBus.subscribe('WEBVIEW_NAVIGATION', event => {
      if (!this.session) {
        return;
      }
      if (
        this.isActionPending &&
        this.activeCommandId &&
        this.dispatchedCommandId !== this.activeCommandId
      ) {
        return;
      }
      this.stateMachine.transition(this.session, event, () => ({
        type: 'PAGE_LOADING',
        confidence: 0.8,
        details: 'WebView navigation updated',
      }));
    });

    this.eventBus.subscribe('WEBVIEW_ERROR', event => {
      const errEv = event as any;
      this.stopSession(`WebView load error: ${errEv.message || 'Unknown error'}`);
    });

    // 2. Handshake registration: inject command API and get initial fingerprint
    this.eventBus.subscribe('HANDSHAKE_REQUEST', event => {
      if (!this.session) {
        return;
      }
      this.session.updateUrl(event.url);

      // Resolve strategy
      const strategy = this.strategyRegistry.resolve(event.url);
      this.session.setStrategy(strategy.name);

      // Inject API scripts
      this.injectJS(getAgentCommandAPI());

      // Trigger state scan
      this.enqueueSingleFingerprintScan('init_scan');
    });

    this.eventBus.subscribe('DOM_MUTATED', () => {
      if (this.isActionPending && this.isClickAcknowledged && !this.webViewLoading) {
        const commandId = this.activeCommandId;
        this.clearPostClickGraceTimeout();
        this.postClickGraceTimeout = setTimeout(() => {
          if (this.isActionPending && this.activeCommandId === commandId) {
            this.finishAction('post_click_dom_mutated', commandId || undefined);
            if (
              this.session &&
              this.session.data.currentState === 'ACTION_RUNNING'
            ) {
              this.session.updateState('CLASSIFYING');
            }
          }
        }, 150);
        return;
      }
      this.requestFingerprintScan('dom_mutation');
    });

    // 3. Process DOM/Mutation events to trigger classification and run actions
    this.eventBus.subscribe('DOM_CHANGED', event => {
      if (!this.session) {
        return;
      }

      this.pendingFingerprintScan = false;
      this.pendingScans.delete('fingerprint');
      const ev = event as any;

      if (!ev.candidates && !ev.fingerprint) {
        this.requestFingerprintScan('dom_change_empty');
        return;
      }

      const strategy = this.strategyRegistry.resolve(
        this.session.data.currentUrl,
      );
      const scraper =
        require('../../scraper.service').ScraperService.getInstance();

      const currentFp = ev.fingerprint || 'none';
      const currentUrl = this.session.data.currentUrl;
      const changed =
        currentUrl !== this.lastProcessedUrl ||
        (currentFp !== 'none' && currentFp !== this.lastProcessedFingerprint);

      if (changed) {
        scraper.log(
          `[ScraperEngine] DOM changed on URL: ${currentUrl} (Fingerprint: ${currentFp})`,
        );
      } else {
        scraper.log(
          `[ScraperEngine] DOM unchanged on URL: ${currentUrl} (Fingerprint: ${currentFp})`,
        );
      }

      const shouldVerboseLog =
        changed ||
        this.session.data.currentState !== 'MEDIATOR_WAITING_TIMER';

      if (shouldVerboseLog && ev.candidateLogs && ev.candidateLogs.length > 0) {
        scraper.log('[ScraperEngine] Candidate scan details:');
        ev.candidateLogs.forEach((l: any) => {
          scraper.log(
            `  - Element <${l.tagName}> text="${l.text}" accepted=${l.accepted
            } score=${l.score || 0} reason: ${l.reason}`,
          );
        });
      }

      if (!ev.candidates || ev.candidates.length === 0) {
        if (shouldVerboseLog) {
          scraper.log(
            '[ScraperEngine] No actionable candidate elements discovered.',
          );
          if (ev.compactSnapshot) {
            scraper.log(
              `[ScraperEngine] Compact DOM Snapshot:\n${JSON.stringify(
                ev.compactSnapshot,
                null,
                2,
              )}`,
            );
          }
        }
      } else {
        scraper.log(
          `[ScraperEngine] Discovered ${ev.candidates.length} actionable candidates.`,
        );
      }

      scraper.log(
        `[ScraperEngine] Diagnostics [DOM_CHANGED]: state="${this.session.data.currentState}", isActionPending=${this.isActionPending}, activeCommandId=${this.activeCommandId}, candidatesCount=${ev.candidates?.length || 0}, changed=${changed}`,
      );

      // CRITICAL ARCHITECTURAL GUARANTEE 1 & 7:
      // An observation scan MUST NEVER mutate state away from ACTION_RUNNING while an active action/click is pending!
      if (this.isActionPending && this.activeCommandId) {
        scraper.log(
          `[ScraperEngine] Early return in DOM_CHANGED: Observation scan during active action (${this.activeCommandId}); preserving state ACTION_RUNNING.`,
        );
        return;
      }

      // An unchanged fingerprint must not cause a state-machine transition if state is already classified AND no actionable candidates exist,
      // except while loading or waiting on a countdown timer where we must classify/keep polling.
      const hasActionableCandidates = Boolean(ev.candidates && ev.candidates.length > 0);
      if (
        !changed &&
        !hasActionableCandidates &&
        this.session.data.currentState !== 'INIT' &&
        this.session.data.currentState !== 'PAGE_LOADING' &&
        this.session.data.currentState !== 'MEDIATOR_WAITING_TIMER'
      ) {
        scraper.log(
          `[ScraperEngine] Early return in DOM_CHANGED: DOM unchanged on URL ${currentUrl} and no candidates discovered; suppressing redundant state transition.`,
        );
        return;
      }

      this.lastProcessedFingerprint = currentFp;
      this.lastProcessedUrl = currentUrl;

      let classificationDetails = '';

      // Transition State Machine
      const nextState = this.stateMachine.transition(
        this.session,
        event,
        () => {
          const bodyText = ev.bodyText || '';
          const title = ev.title || '';
          const html = ev.html || '';

          // Strategy classification
          const classification = strategy.classify(
            this.session!.data,
            bodyText,
            title,
            html,
          );
          if (classification) {
            classificationDetails = classification.details || '';
            scraper.log(
              `[ScraperEngine] Strategy "${strategy.name}" classified page as ${classification.type} (confidence: ${classification.confidence})`,
            );
            return classification;
          }

          // Generic classification
          const hasAction = (ev.candidates || []).some(
            (c: any) => c.score >= 20,
          );
          if (hasAction) {
            classificationDetails = 'Action candidates discovered in DOM';
            return {
              type: 'MEDIATOR_READY',
              confidence: 0.7,
              details: classificationDetails,
            };
          }

          classificationDetails = 'No actionable elements found';
          return {
            type: 'MEDIATOR_IDLE',
            confidence: 0.5,
            details: classificationDetails,
          };
        },
      );

      scraper.log(`[ScraperEngine] State transition: -> ${nextState}`);
      this.processDecision(nextState, {
        ...ev,
        details: ev.details || classificationDetails,
      });
    });

    // 4. Handle countdown events
    this.eventBus.subscribe('COUNTDOWN_STARTED', event => {
      const timerEv = event as any;
      const secs = timerEv.secondsLeft;
      const scraper = require('../../scraper.service').ScraperService.getInstance();
      if (secs !== undefined && secs !== null) {
        scraper.emitResolutionProgress({
          state: 'WAITING_FOR_SOURCE',
          statusText: `Link is being generated • ${secs}s`,
          countdownSeconds: secs,
          totalCountdownSeconds: 10,
        });
      }
    });

    this.eventBus.subscribe('COUNTDOWN_UPDATED', event => {
      const timerEv = event as any;
      const secs = timerEv.secondsLeft;
      const scraper = require('../../scraper.service').ScraperService.getInstance();
      if (secs !== undefined && secs !== null) {
        scraper.emitResolutionProgress({
          state: 'WAITING_FOR_SOURCE',
          statusText: `Link is being generated • ${secs}s`,
          countdownSeconds: secs,
          totalCountdownSeconds: 10,
        });
      }
    });

    // 5. Handle success event
    this.eventBus.subscribe('SUCCESS', _event => {
      this.stopSession();
    });

    // 5. Handle errors
    this.eventBus.subscribe('ERROR', event => {
      const errEv = event as any;
      if (
        this.session &&
        this.retryManager.shouldRetry(this.session, errEv.message)
      ) {
        this.session.incrementRetry();
        console.warn(
          `[ScraperEngine] Retry attempt ${this.session.data.retryCount} for error: ${errEv.message}`,
        );
        this.enqueueSingleFingerprintScan('retry_scan', 2000);
      } else {
        this.stopSession(errEv.message || 'Scraper failed');
      }
    });
  }

  private processDecision(state: string, eventDetails: any): void {
    if (!this.session) {
      return;
    }

    const strategy = this.strategyRegistry.resolve(
      this.session.data.currentUrl,
    );
    const scraper =
      require('../../scraper.service').ScraperService.getInstance();

    scraper.log(
      `[ScraperEngine] Diagnostics [processDecision]: state="${state}", isActionPending=${this.isActionPending}, activeCommandId=${this.activeCommandId}, webViewLoading=${this.webViewLoading}, strategy="${strategy.name}"`,
    );

    if (state === 'FAILED') {
      const reason =
        eventDetails.details || 'Download host returned an unavailable page';
      scraper.log(`[ScraperEngine] Failing session immediately: ${reason}`, 'warn');
      this.stopSession(reason);
      return;
    }

    if (state === 'MEDIATOR_WAITING_TIMER') {
      const details = eventDetails.details || '';
      const match = details.match(/(\d+)s/);
      const secs = match ? parseInt(match[1], 10) : null;
      const timerFp =
        eventDetails.fingerprint || this.session.data.pageFingerprint || '';
      const timerKey = `timer_${this.session.data.currentUrl}_${timerFp}`;
      const timerPolls = (this.fpLoopCount.get(timerKey) || 0) + 1;
      this.fpLoopCount.set(timerKey, timerPolls);

      if (timerPolls > 30) {
        this.stopSession('Mediator countdown timed out without enabling links');
        return;
      }

      scraper.emitResolutionProgress({
        state: 'WAITING_FOR_SOURCE',
        statusText: secs ? `Link is being generated • ${secs}s` : 'Link is being generated…',
        countdownSeconds: secs,
        totalCountdownSeconds: 10,
      });

      scraper.log(
        `[ScraperEngine] State is MEDIATOR_WAITING_TIMER (poll ${timerPolls}/30). Suppressing candidate clicks while countdown timer is running.`,
      );

      if (this.isActionPending) {
        this.finishAction('mediator_timer_started');
      }

      // Periodically rescan timer DOM every 1s while waiting
      this.enqueueSingleFingerprintScan('timer_scan', 1000);

      return;
    } else if (state === 'MEDIATOR_IDLE') {
      const currentFp = eventDetails.fingerprint || this.session.data.pageFingerprint || '';
      const idleKey = `idle_${this.session.data.currentUrl}_${currentFp}`;
      const idleCount = (this.fpLoopCount.get(idleKey) || 0) + 1;
      this.fpLoopCount.set(idleKey, idleCount);

      if (idleCount <= 3) {
        scraper.log(
          `[ScraperEngine] State is MEDIATOR_IDLE. Scheduling rescan (${idleCount}/3)...`,
        );
        this.enqueueSingleFingerprintScan('idle_scan', 750);
      } else {
        scraper.log(
          `[ScraperEngine] State MEDIATOR_IDLE unchanged after 3 scans on ${this.session.data.currentUrl} (fp: ${currentFp}). Suppressing further idle scans.`,
        );
      }
    } else if (state === 'MEDIATOR_READY') {
      scraper.emitResolutionProgress({
        state: 'RESOLVING_SOURCE',
        statusText: 'Preparing your download link…',
      });

      if (this.isActionPending) {
        scraper.log(
          `[ScraperEngine] Early return in processDecision [MEDIATOR_READY]: Action pending (isActionPending=true, activeCmd=${this.activeCommandId}); suppressing candidate selection.`,
        );
        return;
      }

      if (this.webViewLoading) {
        scraper.log(
          '[ScraperEngine] Early return in processDecision [MEDIATOR_READY]: WebView loading (webViewLoading=true); suppressing candidate selection.',
        );
        return;
      }

      const fp =
        eventDetails.fingerprint || this.session.data.pageFingerprint || '';
      if (!fp || fp === 'none') {
        scraper.log(
          `[ScraperEngine] Early return in processDecision [MEDIATOR_READY]: Transient DOM state without fingerprint (Fingerprint: "${fp || 'none'}"); suppressing candidate selection.`,
        );
        return;
      }

      const candidates = eventDetails.candidates || [];

      const normalizedUrl = this.clickHistory.normalizeUrl(
        this.session.data.currentUrl,
      );

      const allowedCandidates = candidates.filter((c: any) =>
        this.clickHistory.isClickAllowed(
          this.session!,
          c.label,
          c.text,
          this.session!.data.pageFingerprint,
          c.tagName || 'a',
          c.rect?.href || c.href || '',
        ),
      );

      // If MEDIATOR_READY has 0 candidates, retry briefly for dynamic buttons then fail fast instead of hanging 90s
      if (candidates.length === 0) {
        const emptyKey = `empty_${normalizedUrl}|${fp}`;
        const emptyCount = (this.fpLoopCount.get(emptyKey) || 0) + 1;
        this.fpLoopCount.set(emptyKey, emptyCount);

        if (emptyCount <= 4) {
          scraper.log(
            `[ScraperEngine] MEDIATOR_READY with 0 candidates on ${normalizedUrl}. Rescanning (${emptyCount}/4)...`,
          );
          this.enqueueSingleFingerprintScan('idle_scan', 750);
          return;
        }

        this.stopSession(
          `No actionable download controls found on ${normalizedUrl}`,
        );
        return;
      }

      // Check if candidates exist but ALL were previously clicked
      if (candidates.length > 0 && allowedCandidates.length === 0) {
        const fpKey = `${normalizedUrl}|${fp}`;
        const currentCount = (this.fpLoopCount.get(fpKey) || 0) + 1;
        this.fpLoopCount.set(fpKey, currentCount);

        if (currentCount === 2) {
          const navTarget = candidates.find(
            (c: any) =>
              c.href &&
              /^https?:\/\//i.test(c.href) &&
              c.href.split('#')[0] !== normalizedUrl.split('#')[0],
          );
          if (navTarget?.href) {
            scraper.log(
              `[ScraperEngine] Click did not navigate; forcing direct navigation to ${navTarget.href}`,
              'info',
            );
            this.commandQueue.enqueue({
              id: `nav_${Date.now()}`,
              type: 'NAVIGATE',
              href: navTarget.href,
            });
            this.session.updateState('PAGE_LOADING');
            this.enqueueSingleFingerprintScan('idle_loop_wait', 1500);
            return;
          }
        }

        if (currentCount <= 4) {
          scraper.log(
            `[ScraperEngine] Candidates on ${normalizedUrl} previously clicked. Waiting for DOM update/timer (attempt ${currentCount}/4)...`,
          );
          this.session.updateState('MEDIATOR_IDLE');
          this.enqueueSingleFingerprintScan('idle_loop_wait', 800);
          return;
        }

        scraper.log(
          `[ScraperEngine] ACTION_LOOP_DETECTED: All ${candidates.length} candidates on ${normalizedUrl} unchanged after 4 checks. Failing session.`,
        );
        this.session.addWarning(
          `ACTION_LOOP_DETECTED: All candidates on ${normalizedUrl} have been previously clicked.`,
        );
        this.stopSession(
          `ACTION_LOOP_DETECTED: All candidates on ${normalizedUrl} have been previously clicked.`,
        );
        return;
      }

      this.fpLoopCount.delete(`${normalizedUrl}|${fp}`);

      scraper.log(
        `[ScraperEngine] Invoking strategy "${strategy.name}.findPrimaryAction" with ${allowedCandidates.length} allowed candidates (out of ${candidates.length} discovered)...`,
      );

      const cmd = strategy.findPrimaryAction(
        this.session.data,
        allowedCandidates,
      );

      if (cmd && cmd.selector) {
        if (!cmd.id) {
          cmd.id = 'cmd_' + Math.random().toString(36).substring(7);
        }
        const candidateInfo = candidates.find(
          (c: any) => c.label === cmd.selector,
        );
        const text = candidateInfo ? candidateInfo.text : '';
        const tagName = candidateInfo ? candidateInfo.tagName || 'a' : 'a';
        const href = candidateInfo
          ? candidateInfo.rect?.href || candidateInfo.href || ''
          : '';

        scraper.log(
          `[ScraperEngine] Strategy selected action candidate (commandId=${cmd.id}): text="${text}" selector="${cmd.selector}"`,
        );

        const allowed = this.clickHistory.isClickAllowed(
          this.session,
          cmd.selector,
          text,
          this.session.data.pageFingerprint,
          tagName,
          href,
        );

        if (allowed) {
          this.isActionPending = true;
          this.isClickAcknowledged = false;
          this.activeCommandId = cmd.id;
          cmd.text = text;
          cmd.tagName = tagName;
          cmd.href = href;
          this.session.updateState('ACTION_RUNNING');
          this.startActionTransitionTimeout(
            cmd.id || 'cmd_click',
            text,
            cmd.selector,
            this.session.data.pageFingerprint || '',
          );
          scraper.log(
            `[ActionLifecycle] ACTION_CREATED commandId=${cmd.id} selector="${cmd.selector}" text="${text}"`,
          );
          scraper.log(
            `[ActionLifecycle] CLICK_QUEUED commandId=${cmd.id} selector="${cmd.selector}"`,
          );
          scraper.log(
            `[ScraperEngine] Click allowed. Setting isActionPending=true, state->ACTION_RUNNING, registering click in history, and enqueuing CLICK commandId=${cmd.id}.`,
          );
          this.clickHistory.registerClick(
            this.session,
            cmd.selector,
            text,
            this.session.data.pageFingerprint,
            tagName,
            href,
          );
          console.log(
            `[ScraperEngine] Enqueue command (commandId=${cmd.id}): type=${cmd.type} selector=${cmd.selector}`,
          );
          this.commandQueue.enqueue(cmd);
        } else {
          scraper.log(
            `[ScraperEngine] Selected candidate "${text}" BLOCKED by ClickHistory rules. Changing state to MEDIATOR_IDLE.`,
          );
          this.finishAction('candidate_blocked');
          this.session.updateState('MEDIATOR_IDLE');
        }
      } else {
        scraper.log(
          `[ScraperEngine] Strategy selection result: NONE (strategy "${strategy.name}" failed to pick a primary action from candidate list).`,
        );
      }
    } else if (state === 'DOWNLOAD_SELECTION' || state === 'DOWNLOAD_READY') {
      // Perform extraction
      const html = eventDetails.html || '';
      const finalUrl = this.session.data.currentUrl;

      // Strategy extraction
      let mirrors = strategy.extract(this.session.data, html, finalUrl);

      // Generic fallback DOM mirror extraction if strategy returned null/empty
      if (!mirrors || mirrors.length === 0) {
        mirrors = [];
        const linkParam =
          getQueryParam(finalUrl, 'link') ||
          getQueryParam(finalUrl, 'r') ||
          getQueryParam(finalUrl, 'url');
        if (linkParam && linkParam.startsWith('http')) {
          mirrors.push({
            label: 'Fast Download Mirror',
            url: linkParam,
          });
        }

        if (mirrors.length === 0) {
          mirrors.push({
            label: 'Direct Download Mirror',
            url: finalUrl,
          });
        }
      }

      this.session.addStructuredDiagnostic({
        action: 'EXTRACT',
        mirrors,
        html,
      });

      this.eventBus.emit({
        type: 'SUCCESS',
        url: finalUrl,
        timestamp: Date.now(),
        mirrors,
        html,
      } as DownloadEvent);
    }
  }

  private async executeCommandOnAgent(
    command: ScraperCommand,
  ): Promise<boolean> {
    if (!this.session) {
      return false;
    }

    const cmdId = command.id || 'unknown_cmd';
    const scraper =
      require('../../scraper.service').ScraperService.getInstance();

    if (command.type === 'CLICK') {
      this.dispatchedCommandId = cmdId;
      scraper.log(
        `[ActionLifecycle] CLICK_DISPATCHED commandId=${cmdId} selector="${command.selector || 'n/a'}"`,
      );
    }
    console.log(
      `[ScraperEngine] Dispatching command to WebView (commandId=${cmdId}): type=${command.type} selector=${command.selector || 'n/a'
      }`,
    );

    const script = `
      (function() {
        if (window.__SCRAPER_API__) {
          return window.__SCRAPER_API__.executeCommand(${JSON.stringify(
      command,
    )});
        }
        return false;
      })();
    `;

    this.injectJS(script, cmdId);
    return true;
  }
}
