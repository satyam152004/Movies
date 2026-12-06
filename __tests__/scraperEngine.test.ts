import vm from 'vm';
import {describe, it, expect, jest, beforeEach} from '@jest/globals';
import {
  getAgentCommandAPI,
  getInjectedBeforeContentLoadedScript,
} from '../src/services/scraper/browser/injected';
import {ClickHistory} from '../src/services/scraper/engine/ClickHistory';
import {BrowserSession} from '../src/services/scraper/engine/BrowserSession';
import {ScraperEngine} from '../src/services/scraper/engine/ScraperEngine';

function createMockBrowserEnv() {
  const postedMessages: any[] = [];
  const clickedNodes: string[] = [];

  class MockElement {
    public nodeType = 1;
    public tagName: string;
    public textContent: string;
    public value = '';
    public disabled = false;
    public parentElement: MockElement | null = null;
    public parentNode: any = null;
    public childNodes: MockElement[] = [];
    public children: MockElement[] = [];
    public previousElementSibling: MockElement | null = null;
    public attrs: Record<string, string> = {};
    public rect = {top: 508, left: 20, width: 160, height: 40};
    public styleObj = {
      display: 'block',
      visibility: 'visible',
      cursor: 'pointer',
      pointerEvents: 'auto',
    };
    public classList = {
      contains: () => false,
    };

    constructor(tagName: string, textContent = '', attrs: Record<string, string> = {}) {
      this.tagName = tagName.toUpperCase();
      this.textContent = textContent;
      this.attrs = attrs;
    }

    appendChild(child: MockElement) {
      if (this.children.length > 0) {
        child.previousElementSibling = this.children[this.children.length - 1];
      }
      child.parentElement = this;
      child.parentNode = this;
      this.children.push(child);
      this.childNodes.push(child);
      return child;
    }

    getAttribute(name: string) {
      return this.attrs[name] ?? null;
    }

    setAttribute(name: string, val: string) {
      this.attrs[name] = val;
    }

    hasAttribute(name: string) {
      return Object.prototype.hasOwnProperty.call(this.attrs, name);
    }

    getBoundingClientRect() {
      return this.rect;
    }

    querySelector(sel: string): MockElement | null {
      const wantTags = sel.split(',').map(s => s.trim().toLowerCase());
      for (const child of this.children) {
        if (wantTags.includes(child.tagName.toLowerCase())) {
          return child;
        }
        const nested = child.querySelector(sel);
        if (nested) {
          return nested;
        }
      }
      return null;
    }

    querySelectorAll() {
      return [];
    }

    scrollIntoView() {}
    focus() {}
    dispatchEvent() {
      return true;
    }
    click() {
      clickedNodes.push(this.textContent);
    }
  }

  const body = new MockElement('body');
  const docEl = new MockElement('html');
  docEl.appendChild(body);

  const mockWindow: any = {
    location: {href: 'https://inventoryidea.com/homelander/'},
    ReactNativeWebView: {
      postMessage: (msg: string) => {
        postedMessages.push(JSON.parse(msg));
      },
    },
    getComputedStyle: (node: MockElement) => node.styleObj,
    open: jest.fn(),
  };

  const mockDocument: any = {
    title: 'Mediator Page | Please Wait',
    body,
    documentElement: docEl,
    querySelectorAll: () => [],
  };

  const MockEvent = function (this: any, type: string, opts: any) {
    this.type = type;
    this.opts = opts;
  };

  const context = vm.createContext({
    window: mockWindow,
    document: mockDocument,
    Node: {ELEMENT_NODE: 1},
    MouseEvent: MockEvent,
    PointerEvent: MockEvent,
    setTimeout,
    clearTimeout,
    console,
  });
  vm.runInContext(getAgentCommandAPI(), context);
  const api = mockWindow.__SCRAPER_API__;

  return {api, body, MockElement, postedMessages, clickedNodes, mockWindow};
}

describe('WebView injected scraper agent', () => {
  it('preserves letter "s" in text and matches "Get Links" and countdown filters properly', () => {
    const {api, body, MockElement} = createMockBrowserEnv();

    const container = new MockElement('div');
    const waitBtn = new MockElement('a', 'Please Wait 5s');
    const getLinksBtn = new MockElement('a', 'Get Links', {
      href: 'https://hubcdn.club/dl/?link=https://example.r2.dev/movie.mkv',
    });
    const serverBtn = new MockElement('a', 'Fastest Server');
    container.appendChild(waitBtn);
    container.appendChild(getLinksBtn);
    container.appendChild(serverBtn);
    body.appendChild(container);

    const {candidates} = api.findCandidates();
    const texts = candidates.map((c: any) => c.text);

    expect(texts).toContain('Get Links');
    expect(texts).toContain('Fastest Server');
    expect(texts).not.toContain('Please Wait 5s');

    const getLinksCandidate = candidates.find((c: any) => c.text === 'Get Links');
    expect(getLinksCandidate.score).toBe(120);
  });

  it('clicks target node even after viewport rect coordinates shift during delayMs', () => {
    const {api, body, MockElement, postedMessages, clickedNodes} =
      createMockBrowserEnv();

    const wrapper = new MockElement('div');
    const continueBtn = new MockElement('a', 'Click To Continue', {
      href: '#continue',
      target: '_blank',
    });
    wrapper.appendChild(continueBtn);
    body.appendChild(wrapper);

    const {candidates} = api.findCandidates();
    expect(candidates).toHaveLength(1);
    const chosen = candidates[0];

    // Simulate layout shift after images/ads load before CLICK executes
    continueBtn.rect = {top: 742, left: 36, width: 160, height: 40};

    const ok = api.executeCommand({
      id: 'ho8onr',
      type: 'CLICK',
      selector: chosen.label,
      text: chosen.text,
      tagName: chosen.tagName,
      href: chosen.href,
    });

    expect(ok).toBe(true);
    expect(clickedNodes).toEqual(['Click To Continue']);
    expect(continueBtn.getAttribute('target')).toBe('_self');
    expect(postedMessages.some(m => m.type === 'BUTTON_CLICKED')).toBe(true);
  });

  it('falls back to text/tag/href match when sibling DOM insertion shifts domPath', () => {
    const {api, body, MockElement, clickedNodes} = createMockBrowserEnv();

    const wrapper = new MockElement('div');
    const continueBtn = new MockElement('a', 'Click To Continue', {
      href: 'https://inventoryidea.com/step2',
    });
    wrapper.appendChild(continueBtn);
    body.appendChild(wrapper);

    const {candidates} = api.findCandidates();
    const chosen = candidates[0];

    // Insert a preceding <a> sibling so nth-of-type index shifts from a[1] to a[2]
    const adLink = new MockElement('a', 'Join Telegram', {
      href: 'https://t.me/channel',
    });
    wrapper.children.unshift(adLink);
    wrapper.childNodes.unshift(adLink);
    continueBtn.previousElementSibling = adLink;

    const ok = api.executeCommand({
      id: 'cmd2',
      type: 'CLICK',
      selector: chosen.label,
      text: chosen.text,
      tagName: chosen.tagName,
      href: chosen.href,
    });

    expect(ok).toBe(true);
    expect(clickedNodes).toEqual(['Click To Continue']);
  });

  it('emits CLICK_FAILED when target disappears instead of failing silently', () => {
    const {api, postedMessages} = createMockBrowserEnv();

    const ok = api.executeCommand({
      id: 'cmd_missing',
      type: 'CLICK',
      selector: 'a_Click To Continue_div[1]>a[1]',
      text: 'Click To Continue',
      tagName: 'a',
    });

    expect(ok).toBe(false);
    const failedEvent = postedMessages.find(m => m.type === 'CLICK_FAILED');
    expect(failedEvent).toBeDefined();
    expect(failedEvent.commandId).toBe('cmd_missing');
    expect(failedEvent.reason).toBe('target_not_found');
  });
});

describe('ClickHistory & ScraperEngine click failure recovery', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  it('rolls back ClickHistory properly even when rollbackClick is called without text', () => {
    const history = new ClickHistory();
    const session = new BrowserSession(
      'sess1',
      'https://inventoryidea.com/homelander/',
      'mirrors',
    );

    const selector = 'a_Click To Continue_div[1]>a[1]';
    history.registerClick(
      session,
      selector,
      'Click To Continue',
      '6a7dd236',
      'a',
      '',
    );

    expect(
      history.isClickAllowed(
        session,
        selector,
        'Click To Continue',
        '6a7dd236',
        'a',
        '',
      ),
    ).toBe(false);

    history.rollbackClick(session, selector);

    expect(
      history.isClickAllowed(
        session,
        selector,
        'Click To Continue',
        '6a7dd236',
        'a',
        '',
      ),
    ).toBe(true);
  });

  it('recovers immediately on CLICK_FAILED without hitting ACTION_LOOP_DETECTED', async () => {
    const injectedScripts: string[] = [];
    const onCompleted = jest.fn();
    const engine = new ScraperEngine(script => {
      injectedScripts.push(script);
    }, onCompleted);

    engine.startSession({
      id: 'sess_recover',
      url: 'https://inventoryidea.com/homelander/',
      targetType: 'mirrors',
    });

    const candidate = {
      tagName: 'a',
      text: 'Click To Continue',
      href: '',
      label: 'a_Click To Continue_div[1]>a[1]',
      score: 100,
    };

    // Simulate initial DOM_CHANGED discovering the candidate
    engine.handleBrowserMessage(
      JSON.stringify({
        type: 'DOM_CHANGED',
        url: 'https://inventoryidea.com/homelander/',
        fingerprint: '6a7dd236',
        candidates: [candidate],
        bodyText: 'Click To Continue',
        title: 'Mediator Page',
        html: '<a href="#">Click To Continue</a>',
      }),
    );

    // Advance past InventoryIdeaStrategy's 500ms delayMs so CLICK is dispatched
    await jest.advanceTimersByTimeAsync(600);
    expect(injectedScripts.some(s => s.includes('CLICK'))).toBe(true);

    // Extract active commandId from engine and simulate CLICK_FAILED from WebView
    const activeCommandId = (engine as any).activeCommandId;
    expect(activeCommandId).toBeTruthy();

    engine.handleBrowserMessage(
      JSON.stringify({
        type: 'CLICK_FAILED',
        url: 'https://inventoryidea.com/homelander/',
        buttonSelector: candidate.label,
        buttonText: candidate.text,
        commandId: activeCommandId,
        reason: 'target_not_found',
      }),
    );

    // Engine should clear isActionPending immediately and allow re-clicking on next DOM_CHANGED
    expect((engine as any).isActionPending).toBe(false);

    const prevCount = injectedScripts.length;
    engine.handleBrowserMessage(
      JSON.stringify({
        type: 'DOM_CHANGED',
        url: 'https://inventoryidea.com/homelander/',
        fingerprint: '6a7dd236',
        candidates: [candidate],
        bodyText: 'Click To Continue',
        title: 'Mediator Page',
        html: '<a href="#">Click To Continue</a>',
      }),
    );

    await jest.advanceTimersByTimeAsync(600);
    expect(injectedScripts.length).toBeGreaterThan(prevCount);
    expect(onCompleted).not.toHaveBeenCalled();

    jest.useRealTimers();
    engine.stopSession();
  });

  it('keeps polling InventoryIdea "Please wait..." without digits until Get Links appears', async () => {
    const injectedScripts: string[] = [];
    const onCompleted = jest.fn();
    const engine = new ScraperEngine(script => {
      injectedScripts.push(script);
    }, onCompleted);

    engine.startSession({
      id: 'sess_wait',
      url: 'https://inventoryidea.com/homelander/',
      targetType: 'mirrors',
    });

    // 1st scan: "Please wait..." with 0 candidates
    engine.handleBrowserMessage(
      JSON.stringify({
        type: 'DOM_CHANGED',
        url: 'https://inventoryidea.com/homelander/',
        fingerprint: '5e43f4a9',
        candidates: [],
        bodyText: 'Mediator Page | Please Wait... Please wait...',
        title: 'Mediator Page.. | Please Wait.. | Inventoryidea',
        html: '<a href="javascript:void(0)">Please wait...</a>',
      }),
    );

    expect((engine as any).session.data.currentState).toBe(
      'MEDIATOR_WAITING_TIMER',
    );

    // Advance 1s so timer_scan fires
    const beforePoll = injectedScripts.length;
    await jest.advanceTimersByTimeAsync(1100);
    expect(injectedScripts.length).toBeGreaterThan(beforePoll);

    // 2nd scan: unchanged fingerprint while still waiting — must STILL schedule next timer_scan
    const beforeSecondPoll = injectedScripts.length;
    engine.handleBrowserMessage(
      JSON.stringify({
        type: 'DOM_CHANGED',
        url: 'https://inventoryidea.com/homelander/',
        fingerprint: '5e43f4a9',
        candidates: [],
        bodyText: 'Mediator Page | Please Wait... Please wait...',
        title: 'Mediator Page.. | Please Wait.. | Inventoryidea',
        html: '<a href="javascript:void(0)">Please wait...</a>',
      }),
    );
    await jest.advanceTimersByTimeAsync(1100);
    expect(injectedScripts.length).toBeGreaterThan(beforeSecondPoll);

    // 3rd scan: "Get Links" becomes active -> engine should click it
    const beforeClick = injectedScripts.length;
    engine.handleBrowserMessage(
      JSON.stringify({
        type: 'DOM_CHANGED',
        url: 'https://inventoryidea.com/homelander/',
        fingerprint: '99aabbcc',
        candidates: [
          {
            tagName: 'a',
            text: 'Get Links',
            href: 'javascript:void(0)',
            label: 'a_Get Links_div[1]>a[1]',
            score: 120,
          },
        ],
        bodyText: 'Get Links',
        title: 'Mediator Page.. | Inventoryidea',
        html: '<a href="javascript:void(0)">Get Links</a>',
      }),
    );

    await jest.advanceTimersByTimeAsync(600);
    expect(injectedScripts.length).toBeGreaterThan(beforeClick);
    expect(injectedScripts.some(s => s.includes('Get Links'))).toBe(true);

    jest.useRealTimers();
    engine.stopSession();
  });

  it('fails fast on HubCloud "Something went wrong .." instead of hanging for 90s', () => {
    const onCompleted = jest.fn();
    const engine = new ScraperEngine(() => {}, onCompleted);

    engine.startSession({
      id: 'sess_err',
      url: 'https://hubcdn.wiki/file/WGp6k8CKK9DekC3rm7fCa1nSK',
      targetType: 'mirrors',
    });

    engine.handleBrowserMessage(
      JSON.stringify({
        type: 'DOM_CHANGED',
        url: 'https://hubcdn.wiki/file/WGp6k8CKK9DekC3rm7fCa1nSK',
        fingerprint: '6d33ab76',
        candidates: [],
        bodyText: 'Something went wrong ..',
        title: 'Something went wrong ..',
        html: '<html><head><title>Something went wrong ..</title></head><body></body></html>',
      }),
    );

    expect(onCompleted).toHaveBeenCalledTimes(1);
    expect(onCompleted.mock.calls[0][0]).toBeNull();
    expect(String(onCompleted.mock.calls[0][1])).toContain(
      'Something went wrong',
    );
    jest.useRealTimers();
  });

  it('extracts video-downloads.googleusercontent.com directly from cryptonewz /bgmi/ without ACTION_LOOP_DETECTED', () => {
    const onCompleted = jest.fn();
    const engine = new ScraperEngine(() => {}, onCompleted);
    const directFileUrl =
      'https://video-downloads.googleusercontent.com/ADGPM2lSampleToken123';

    engine.startSession({
      id: 'sess_cryptonewz',
      url: 'https://gpdl.hubcloud.mov/?id=abc',
      targetType: 'direct-file',
    });

    engine.handleBrowserMessage(
      JSON.stringify({
        type: 'DOM_CHANGED',
        url: 'https://cryptonewz.online/bgmi/',
        fingerprint: 'bgmi_fp_1',
        candidates: [
          {
            tagName: 'a',
            text: 'Download Here',
            href: directFileUrl,
            label: 'a_Download Here_div[1]>a[1]',
            score: 120,
          },
        ],
        bodyText: 'Download Here',
        title: 'Download',
        html: `<html><body><div><a href="${directFileUrl}">Download Here</a></div></body></html>`,
      }),
    );

    expect(onCompleted).toHaveBeenCalledTimes(1);
    const [result, err] = onCompleted.mock.calls[0] as [any, any];
    expect(err).toBeUndefined();
    expect(result).toBeTruthy();
    expect(result.mirrors).toEqual([
      {
        label: 'Download Here',
        url: directFileUrl,
      },
    ]);
  });

  it('waits on cryptonewz /dl.php "Please wait......" without prematurely extracting mediator query URL', () => {
    jest.useFakeTimers();
    const onCompleted = jest.fn();
    const engine = new ScraperEngine(() => {}, onCompleted);

    engine.startSession({
      id: 'sess_dl_php',
      url: 'https://gpdl.hubcloud.mov/?id=abc',
      targetType: 'direct-file',
    });

    engine.handleBrowserMessage(
      JSON.stringify({
        type: 'DOM_CHANGED',
        url: 'https://cryptonewz.online/dl.php?link=https%3A%2F%2Fvideo-downloads.googleusercontent.com%2FADGPM2lSampleToken123',
        fingerprint: 'dlphp_fp_1',
        candidates: [],
        bodyText: 'Please wait...... Download Here',
        title: 'Download',
        html: '<html><body><p>Please wait......</p><a class="disabled" href="#">Download Here</a></body></html>',
      }),
    );

    expect((engine as any).session.data.currentState).toBe(
      'MEDIATOR_WAITING_TIMER',
    );
    expect(onCompleted).not.toHaveBeenCalled();

    jest.useRealTimers();
    engine.stopSession();
  });

  it('completes session immediately when HiddenWebView captures onFileDownload URL', () => {
    const onCompleted = jest.fn();
    const engine = new ScraperEngine(() => {}, onCompleted);
    const capturedUrl =
      'https://video-downloads.googleusercontent.com/ADGPM2lCaptured999';

    engine.startSession({
      id: 'sess_file_dl',
      url: 'https://cryptonewz.online/bgmi/',
      targetType: 'direct-file',
    });

    engine.handleDirectFileCaptured(capturedUrl);

    expect(onCompleted).toHaveBeenCalledTimes(1);
    const [result, err] = onCompleted.mock.calls[0] as [any, any];
    expect(err).toBeUndefined();
    expect(result.finalUrl).toBe(capturedUrl);
    expect(result.mirrors).toEqual([
      {
        label: 'Direct Download',
        url: capturedUrl,
      },
    ]);
  });

  it('blocks ad/affiliate popunder window.open redirects during injected click and page load', () => {
    const openedUrls: string[] = [];
    const env = createMockBrowserEnv();
    const clickTarget = new env.MockElement('a', 'Click To Continue', {
      href: 'javascript:void(0)',
    });
    const wrapper = new env.MockElement('div', '', {});
    wrapper.appendChild(clickTarget);
    env.body.appendChild(wrapper);

    const mockDoc: any = {
      title: 'Mediator Page',
      body: env.body,
      documentElement: env.body.parentElement || env.body,
      addEventListener: () => {},
      querySelectorAll: () => [],
    };
    const mockWin: any = {
      location: {href: 'https://inventoryidea.com/homelander/'},
      ReactNativeWebView: env.mockWindow.ReactNativeWebView,
      getComputedStyle: env.mockWindow.getComputedStyle,
      history: {pushState: () => {}, replaceState: () => {}},
      addEventListener: () => {},
      document: mockDoc,
      open: (url: string) => {
        openedUrls.push(url);
        return null;
      },
    };
    const MockEvent = function (this: any, type: string, opts: any) {
      this.type = type;
      this.opts = opts;
    };
    const ctx = vm.createContext({
      window: mockWin,
      document: mockDoc,
      location: mockWin.location,
      console,
      navigator: {userAgent: 'jest'},
      Node: {ELEMENT_NODE: 1},
      MutationObserver: class {
        observe() {}
        disconnect() {}
      },
      XMLHttpRequest: function (this: any) {
        this.open = () => {};
        this.addEventListener = () => {};
      },
      fetch: () => Promise.resolve(),
      MouseEvent: MockEvent,
      PointerEvent: MockEvent,
      HTMLFormElement: {prototype: {submit: () => {}}},
      setTimeout: (fn: any) => fn,
      clearTimeout: () => {},
    });

    vm.runInContext(getInjectedBeforeContentLoadedScript(), ctx);
    vm.runInContext(getAgentCommandAPI(), ctx);

    // Direct call to window.open with XM affiliate URL must be blocked
    mockWin.open(
      'https://www.xm.com/?utm_source=&utm_content=1183102&utm_medium=affiliate&clickid=30267d04',
    );
    expect(openedUrls).toEqual([]);

    // Obfuscated ad payload & operasetup.bin must also be blocked on window.open / location.replace
    expect(
      mockWin.__isLikelyAdUrl__(
        'https://werefilledwit.org/MG5WTVgPDSVwFXVbHywPRywzFSxiOSEbalM4ECgbeAJiGjRfSDcvLA1ecD89VFNnaytdU2d7fltTcDtl%3D',
      ),
    ).toBe(true);
    expect(
      mockWin.__isLikelyAdUrl__('https://example-ad.com/dl/operasetup.bin'),
    ).toBe(true);
    expect(
      mockWin.__isLikelyAdUrl__('https://greenmotors.cc/homelander/'),
    ).toBe(false);

    // Clicking a javascript:void(0) button whose listener triggers window.open must not redirect main frame
    clickTarget.click = () => {
      mockWin.open('https://example-popunder.test/offer');
    };
    const res = mockWin.__SCRAPER_API__.findCandidates();
    expect(res.candidates).toHaveLength(1);
    mockWin.__SCRAPER_API__.executeCommand({
      id: 'cmd_ad_block',
      type: 'CLICK',
      selector: res.candidates[0].label,
    });
    expect(mockWin.location.href).toBe(
      'https://inventoryidea.com/homelander/',
    );
  });

  it('extracts mirror links from hblinks archive HTML and skips header chrome links', () => {
    const onCompleted = jest.fn();
    const engine = new ScraperEngine(() => {}, onCompleted);

    engine.startSession({
      id: 'sess_hblinks',
      url: 'https://hblinks.lol/archives/123160',
      targetType: 'direct-links',
    });

    engine.handleBrowserMessage(
      JSON.stringify({
        type: 'DOM_CHANGED',
        url: 'https://hblinks.lol/archives/123160',
        fingerprint: 'hblinks_fp_1',
        candidates: [],
        bodyText: 'HUBLinks Links Protector',
        title: 'Hunger Games | HUBLinks',
        html: `
          <html><body>
            <header><a href="https://hblinks.lol/">HUBLinks</a></header>
            <div class="entry-content">
              <a href="https://hubcloud.foo/drive/abc123"><img src="hubcloud.png" alt="HubCloud" /></a>
            </div>
          </body></html>
        `,
      }),
    );

    expect(onCompleted).toHaveBeenCalledTimes(1);
    const [result, err] = onCompleted.mock.calls[0] as [any, any];
    expect(err).toBeUndefined();
    expect(result.mirrors).toEqual([
      {
        label: 'HubCloud',
        url: 'https://hubcloud.foo/drive/abc123',
      },
    ]);
  });
});
