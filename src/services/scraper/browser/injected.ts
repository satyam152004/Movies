/**
 * Injected JS agent which runs inside the WebView.
 * Exposes observation mechanisms and cmd execution capabilities.
 */
export function getInjectedBeforeContentLoadedScript(): string {
  return `
    (function() {
      if (window.__SCRAPER_AGENT_INITIALIZED__) return;
      window.__SCRAPER_AGENT_INITIALIZED__ = true;

      console.log("[SCRAPER_AGENT] Injected browser agent successfully.");

      window.__isLikelyAdUrl__ = function(rawUrl) {
        if (!rawUrl || typeof rawUrl !== 'string') return false;
        var lower = rawUrl.toLowerCase();
        if (
          lower.indexOf('operasetup') !== -1 ||
          lower.indexOf('opera_setup') !== -1 ||
          lower.indexOf('opera-setup') !== -1 ||
          /\\.(bin|exe|msi|apk|bat|cmd|scr)(\\?|#|$)/i.test(lower)
        ) {
          return true;
        }
        var trusted = [
          'hdhub', 'hubcloud', 'hubcdn', 'hubdrive', 'inventoryidea',
          'gadgetsweb', 'cryptonewz', 'homelane', 'greenmountmotors', 'greenmotors',
          'gamerxyt', 'pixeldrain', 'googleusercontent.com', 'drive.google.com',
          'mega.nz', '.r2.dev', 'cloudflarestorage.com', 'storage.googleapis.com',
          'backblazeb2.com', 's3.amazonaws.com', 'gofile', 'mediafire',
          'krakenfiles', '1fichier', 'buzzheavier', 'bzzhr', 'filepress', 'gdflix', 'gdtot', 'vcloud', 'vikingfile', 'filesdl', 'fastcloud'
        ];
        for (var i = 0; i < trusted.length; i++) {
          if (lower.indexOf(trusted[i]) !== -1) return false;
        }
        if (lower.indexOf('clickid=') !== -1 || lower.indexOf('affid=') !== -1 || lower.indexOf('aff_id=') !== -1 || lower.indexOf('utm_medium=affiliate') !== -1 || lower.indexOf('zoneid=') !== -1 || lower.indexOf('bannerid=') !== -1) {
          return true;
        }
        var pathMatch = rawUrl.match(/^https?:\\/\\/[^/?#]+(\\/[A-Za-z0-9%+/=]{45,})$/);
        if (pathMatch) {
          return true;
        }
        var adDomains = [
          'xm.com', '1xbet', '4rabet', 'parimatch', 'melbet', 'mostbet',
          'betway', 'stake.com', 'stake.dk', 'popads.', 'popcash.', 'propellerads',
          'adsterra', 'exoclick', 'trafficjunky', 'juicyads', 'monetag',
          'clickadu', 'hilltopads', 'acscdn', 'alwingulla', 'galaksion',
          'evadav', 'tsyndicate', 'realsrv', 'doubleclick.', 'googlesyndication.',
          'adservice.', 'mgid.com', 'taboola.com', 'outbrain.com', 'werefilledwit.', 'opera.com'
        ];
        for (var j = 0; j < adDomains.length; j++) {
          if (lower.indexOf(adDomains[j]) !== -1) return true;
        }
        return false;
      };

      // Active AJAX tracking for network-idle detection
      window.__activeAjaxCount__ = 0;
      
      const originalXHR = window.XMLHttpRequest;
      window.XMLHttpRequest = function() {
        const xhr = new originalXHR();
        const originalOpen = xhr.open;
        const originalSend = xhr.send;
        
        xhr.open = function() {
          window.__activeAjaxCount__++;
          window.ReactNativeWebView.postMessage(JSON.stringify({
            type: 'NETWORK_BUSY',
            url: window.location.href,
            timestamp: Date.now(),
            activeRequests: window.__activeAjaxCount__
          }));
          return originalOpen.apply(xhr, arguments);
        };
        
        xhr.addEventListener('readystatechange', function() {
          if (xhr.readyState === 4) {
            window.__activeAjaxCount__ = Math.max(0, window.__activeAjaxCount__ - 1);
            if (window.__activeAjaxCount__ === 0) {
              window.ReactNativeWebView.postMessage(JSON.stringify({
                type: 'NETWORK_IDLE',
                url: window.location.href,
                timestamp: Date.now(),
                activeRequests: 0
              }));
            }
          }
        });
        
        return xhr;
      };

      const originalFetch = window.fetch;
      window.fetch = function() {
        window.__activeAjaxCount__++;
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'NETWORK_BUSY',
          url: window.location.href,
          timestamp: Date.now(),
          activeRequests: window.__activeAjaxCount__
        }));

        return originalFetch.apply(this, arguments)
          .then(res => {
            window.__activeAjaxCount__ = Math.max(0, window.__activeAjaxCount__ - 1);
            if (window.__activeAjaxCount__ === 0) {
              window.ReactNativeWebView.postMessage(JSON.stringify({
                type: 'NETWORK_IDLE',
                url: window.location.href,
                timestamp: Date.now(),
                activeRequests: 0
              }));
            }
            return res;
          })
          .catch(err => {
            window.__activeAjaxCount__ = Math.max(0, window.__activeAjaxCount__ - 1);
            if (window.__activeAjaxCount__ === 0) {
              window.ReactNativeWebView.postMessage(JSON.stringify({
                type: 'NETWORK_IDLE',
                url: window.location.href,
                timestamp: Date.now(),
                activeRequests: 0
              }));
            }
            throw err;
          });
      };

      // Redirect Timers Tracking
      window.__pendingRedirectTimers__ = 0;
      const originalSetTimeout = window.setTimeout;
      window.setTimeout = function(handler, timeout) {
        let isRedirectTimer = false;
        try {
          const handlerStr = typeof handler === 'string' 
            ? handler 
            : (typeof handler === 'function' ? handler.toString() : '');
          
          if (/location|redirect|submit|href|replace|assign|reload/i.test(handlerStr)) {
            isRedirectTimer = true;
            window.__pendingRedirectTimers__++;
            window.ReactNativeWebView.postMessage(JSON.stringify({
              type: 'COUNTDOWN_STARTED',
              url: window.location.href,
              timestamp: Date.now(),
              secondsLeft: Math.round(timeout / 1000)
            }));
          }
        } catch (e) {}

        const wrappedHandler = function() {
          if (isRedirectTimer) {
            window.__pendingRedirectTimers__ = Math.max(0, window.__pendingRedirectTimers__ - 1);
            window.ReactNativeWebView.postMessage(JSON.stringify({
              type: 'COUNTDOWN_FINISHED',
              url: window.location.href,
              timestamp: Date.now()
            }));
          }
          if (typeof handler === 'string') {
            return eval(handler);
          }
          return handler.apply(this, arguments);
        };

        return originalSetTimeout(wrappedHandler, timeout);
      };

      // API Redirect interception (blocking popunder/affiliate ads)
      const originalOpen = window.open;
      window.open = function(url, target, features) {
        if (!url || (window.__isLikelyAdUrl__ && window.__isLikelyAdUrl__(url))) {
          console.log('[SCRAPER_AGENT] Blocked ad popup window.open: ' + (url || 'empty'));
          return null;
        }
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'REDIRECT_ATTEMPT',
          url: url || '',
          timestamp: Date.now(),
          method: 'window.open'
        }));
        window.location.href = url;
        return null;
      };

      const originalAssign = window.location.assign;
      window.location.assign = function(url) {
        if (window.__isLikelyAdUrl__ && window.__isLikelyAdUrl__(url)) {
          console.log('[SCRAPER_AGENT] Blocked ad location.assign: ' + url);
          return;
        }
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'REDIRECT_ATTEMPT',
          url: url || '',
          timestamp: Date.now(),
          method: 'location.assign'
        }));
        return originalAssign.apply(this, arguments);
      };

      const originalReplace = window.location.replace;
      window.location.replace = function(url) {
        if (window.__isLikelyAdUrl__ && window.__isLikelyAdUrl__(url)) {
          console.log('[SCRAPER_AGENT] Blocked ad location.replace: ' + url);
          return;
        }
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'REDIRECT_ATTEMPT',
          url: url || '',
          timestamp: Date.now(),
          method: 'location.replace'
        }));
        return originalReplace.apply(this, arguments);
      };

      // History manipulation wrappers
      const originalPushState = window.history.pushState;
      window.history.pushState = function(state, title, url) {
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'HISTORY_CHANGE',
          url: url || '',
          timestamp: Date.now(),
          method: 'pushState'
        }));
        const ret = originalPushState.apply(this, arguments);
        setTimeout(triggerPageLoadAndStateScan, 100);
        return ret;
      };

      const originalReplaceState = window.history.replaceState;
      window.history.replaceState = function(state, title, url) {
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'HISTORY_CHANGE',
          url: url || '',
          timestamp: Date.now(),
          method: 'replaceState'
        }));
        const ret = originalReplaceState.apply(this, arguments);
        setTimeout(triggerPageLoadAndStateScan, 100);
        return ret;
      };

      window.addEventListener('popstate', function() {
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'URL_CHANGED',
          url: window.location.href,
          timestamp: Date.now(),
          method: 'popstate'
        }));
        setTimeout(triggerPageLoadAndStateScan, 100);
      });

      // HTML Form submission
      const originalSubmit = HTMLFormElement.prototype.submit;
      HTMLFormElement.prototype.submit = function() {
        this.removeAttribute('target'); // Ensure it stays in our WebView
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'FORM_SUBMIT_ATTEMPT',
          url: window.location.href,
          timestamp: Date.now(),
          action: this.action || '',
          method: 'form.submit'
        }));
        return originalSubmit.apply(this, arguments);
      };

      // Handshake initiation
      function triggerPageLoadAndStateScan() {
        try {
          if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
            window.ReactNativeWebView.postMessage(JSON.stringify({
              type: 'HANDSHAKE_REQUEST',
              url: window.location.href || '',
              timestamp: Date.now(),
              title: document.title || ''
            }));
          }
        } catch (err) {}
      }

      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', triggerPageLoadAndStateScan);
      } else {
        triggerPageLoadAndStateScan();
      }

      // Mutation Observer tracking DOM changes
      let lastMutation = Date.now();
      let mutationDebounceTimer = null;
      
      const observer = new MutationObserver(() => {
        lastMutation = Date.now();
        if (mutationDebounceTimer) clearTimeout(mutationDebounceTimer);
        
        mutationDebounceTimer = setTimeout(() => {
          window.ReactNativeWebView.postMessage(JSON.stringify({
            type: 'DOM_MUTATED',
            url: window.location.href,
            timestamp: Date.now()
          }));
        }, 250); // 250ms debounce
      });

      if (document.documentElement) {
        observer.observe(document.documentElement, {
          childList: true,
          subtree: true,
          attributes: true,
          characterData: true
        });
      }
    })();
    true;
  `;
}

/**
 * Returns helper functions executing dynamic DOM evaluations and actions.
 */
export function getAgentCommandAPI(): string {
  return `
    (function() {
      window.__SCRAPER_API__ = {
        getFingerprint: function() {
          try {
            const url = window.location.href;
            const title = document.title;
            const buttons = Array.from(document.querySelectorAll('a, button, input[type="button"], input[type="submit"]'));
            const buttonTexts = buttons.map(b => (b.textContent || b.value || '').trim()).filter(Boolean).join('|');
            const buttonCount = buttons.length;
            const formCount = document.querySelectorAll('form').length;
            const domHash = document.body ? document.body.innerHTML.length : 0;
            
            // Simple string hashing
            let str = [url, title, buttonCount, formCount, domHash, buttonTexts].join('_');
            let hash = 0;
            for (let i = 0; i < str.length; i++) {
              hash = (hash << 5) - hash + str.charCodeAt(i);
              hash |= 0;
            }
            return Math.abs(hash).toString(16);
          } catch (e) {
            return 'error-fingerprint';
          }
        },

        getDomPath: function(node) {
          const parts = [];
          let current = node;
          while (
            current &&
            current.nodeType === Node.ELEMENT_NODE &&
            current !== document.body &&
            current !== document.documentElement
          ) {
            const tag = current.tagName.toLowerCase();
            let index = 1;
            let sibling = current.previousElementSibling;
            while (sibling) {
              if (sibling.tagName && sibling.tagName.toLowerCase() === tag) {
                index++;
              }
              sibling = sibling.previousElementSibling;
            }
            parts.unshift(tag + '[' + index + ']');
            if (current.parentElement) {
              current = current.parentElement;
            } else if (current.parentNode && current.parentNode.host) {
              parts.unshift('shadow');
              current = current.parentNode.host;
            } else {
              break;
            }
          }
          return parts.join('>');
        },

        _scanCandidates: function() {
          const self = this;
          const candidates = [];
          const candidateLogs = [];
          const nodesByLabel = Object.create(null);
          const priorities = [
            { score: 120, regex: /get\\s*links?/i },
            { score: 100, regex: /continue|proceed/i },
            { score: 90, regex: /verify|captcha|confirm|human/i },
            { score: 80, regex: /next/i },
            { score: 65, regex: /download/i },
            { score: 50, regex: /watch|stream|play/i },
            { score: 40, regex: /server|mirror|buzz|fsl/i }
          ];

          function scan(node) {
            if (!node) return;
            if (node.nodeType === Node.ELEMENT_NODE) {
              const tagName = node.tagName.toLowerCase();
              const role = node.getAttribute('role') || '';
              const onclick = node.getAttribute('onclick') || '';
              const isClickableTag = ['a', 'button', 'input'].includes(tagName);
              
              let style = null;
              try {
                style = window.getComputedStyle(node);
              } catch(e) {}
              
              const hasCursorPointer = style && style.cursor === 'pointer';
              const hasClickAttr = onclick || node.hasAttribute('ng-click') || node.hasAttribute('@click') || node.hasAttribute('v-on:click');
              
              const isCandidateTag = isClickableTag || ['div', 'span', 'li', 'p'].includes(tagName);
              const isInteractive = isClickableTag || role === 'button' || role === 'link' || hasCursorPointer || hasClickAttr;

              if (isCandidateTag) {
                try {
                  const rect = node.getBoundingClientRect();
                  const visible = rect.width > 0 && rect.height > 0 && style && style.display !== 'none' && style.visibility !== 'hidden';
                  const disabled = node.disabled || node.classList.contains('disabled') || node.getAttribute('aria-disabled') === 'true' || (style && style.pointerEvents === 'none');
                  const inChrome = node.closest && node.closest('header, nav, footer, .navbar, .footer, .logo') !== null;
                  let text = (node.textContent || node.value || '').trim().replace(/\\s+/g, ' ');
                  if (!text && tagName === 'a' && node.querySelector) {
                    const imgEl = node.querySelector('img');
                    if (imgEl) {
                      text = (imgEl.getAttribute('alt') || imgEl.getAttribute('title') || '').trim().replace(/\\s+/g, ' ');
                    }
                  }

                  if (inChrome) {
                    if (isInteractive && text) {
                      candidateLogs.push({ tagName, text, accepted: false, reason: 'Skipped navigation/header/footer chrome element' });
                    }
                  } else if (!visible) {
                    if (isInteractive && text) {
                      candidateLogs.push({ tagName, text, accepted: false, reason: 'Element is not visible or has zero size' });
                    }
                  } else if (disabled) {
                    if (isInteractive && text) {
                      candidateLogs.push({ tagName, text, accepted: false, reason: 'Element is disabled or pointer-events: none' });
                    }
                  } else if (!text && !onclick && !isClickableTag) {
                    // skip empty containers
                  } else {
                    // Prevent selecting parent containers if they contain any child element that is also interactive
                    let hasInteractiveChild = false;
                    try {
                      hasInteractiveChild = node.querySelector('a, button, input, [role="button"], [role="link"]') !== null;
                    } catch(e) {}

                    if (hasInteractiveChild && !isClickableTag) {
                      candidateLogs.push({ tagName, text: text.substring(0, 30) + '...', accepted: false, reason: 'Skipped container because it has interactive child elements' });
                    } else if (!isInteractive) {
                      candidateLogs.push({ tagName, text: text.substring(0, 30) + '...', accepted: false, reason: 'Skipped non-interactive tag (plain div/p/span without click handler or pointer cursor)' });
                    } else {
                      let cleanLink = true;
                      const href = tagName === 'a' ? (node.getAttribute('href') || '') : '';
                      if (tagName === 'a') {
                        if (/ad-|popads|propeller|clicktrack|promo|tinyurl\\.com|youtube\\.com|youtu\\.be|t\\.me\\//i.test(href)) {
                          cleanLink = false;
                          candidateLogs.push({ tagName, text, accepted: false, reason: 'Link matches ad/tutorial/social pattern: ' + href });
                        }
                      }
                      if (cleanLink && /how to download|watch tutorial|\\btutorial\\b|copy link/i.test(text)) {
                        cleanLink = false;
                        candidateLogs.push({ tagName, text, accepted: false, reason: 'Skipped tutorial/copy helper element' });
                      }

                      if (cleanLink) {
                        const safeText = text.substring(0, 20).replace(/_/g, ' ');
                        const domPath = self.getDomPath(node);
                        const uniqueLabel = [tagName, safeText, domPath].join('_');
                        let score = 0;
                        let matchedRegex = '';
                        
                        for (let priority of priorities) {
                          if (priority.regex.test(text) || (role && priority.regex.test(role))) {
                            score = priority.score;
                            matchedRegex = priority.regex.toString();
                            break;
                          }
                        }
                        
                        if (score === 0 && (onclick || hasCursorPointer || isClickableTag)) {
                          if (/continue|proceed|verify|next|link|download|server|mirror/i.test(text || onclick)) {
                            score = 20;
                            matchedRegex = 'fallback keyword';
                          }
                        }
                        
                        if (/please wait\\s*\\d+|generating link\\b|wait\\s*\\d+\\s*s/i.test(text)) {
                          score = 0;
                          candidateLogs.push({ tagName, text, accepted: false, reason: 'Element is in waiting/countdown state' });
                        }

                        // Penalize non-genuine interactive tags if they are large or have huge texts
                        if (score > 0 && !isInteractive) {
                          if (text.length > 50 || rect.width > 250 || rect.height > 80) {
                            score -= 50; // Heavily penalize large informational containers
                            matchedRegex += ' (penalized due to size/non-interactive tag)';
                          }
                        }

                        if (score > 0) {
                          nodesByLabel[uniqueLabel] = node;
                          candidates.push({
                            tagName: tagName,
                            text: text,
                            href: href,
                            label: uniqueLabel,
                            score: score,
                            rect: { x: rect.left, y: rect.top, width: rect.width, height: rect.height }
                          });
                          candidateLogs.push({
                            tagName,
                            text,
                            label: uniqueLabel,
                            accepted: true,
                            score,
                            reason: 'Matched ' + matchedRegex
                          });
                        } else if (isInteractive && text) {
                          candidateLogs.push({
                            tagName,
                            text,
                            accepted: false,
                            reason: 'No keywords matched interactive element'
                          });
                        }
                      }
                    }
                  }
                } catch(e) {}
              }

              if (node.shadowRoot) scan(node.shadowRoot);
              if (tagName === 'iframe') {
                try {
                  if (node.contentDocument) scan(node.contentDocument.body || node.contentDocument.documentElement);
                } catch(e) {}
              }
            }
            for (let child of node.childNodes) {
              scan(child);
            }
          }

          if (document.body) scan(document.body);
          
          console.log("[SCRAPER_AGENT] Candidate evaluation log: " + JSON.stringify(candidateLogs));
          return { candidates, logs: candidateLogs, nodesByLabel };
        },

        findCandidates: function() {
          const res = this._scanCandidates();
          return { candidates: res.candidates, logs: res.logs };
        },

        getCompactSnapshot: function() {
          const snapshot = {
            title: document.title,
            visibleButtons: [],
            visibleLinks: [],
            forms: [],
            inputs: []
          };
          
          try {
            document.querySelectorAll('button, a, form, input').forEach(el => {
              const rect = el.getBoundingClientRect();
              if (rect.width > 0 && rect.height > 0) {
                const tag = el.tagName.toLowerCase();
                const text = (el.textContent || el.value || '').trim().replace(/\\s+/g, ' ');
                
                if (tag === 'button' || (tag === 'input' && ['button', 'submit'].includes(el.type))) {
                  snapshot.visibleButtons.push({ text, type: el.type, rect: { x: rect.left, y: rect.top } });
                } else if (tag === 'a') {
                  snapshot.visibleLinks.push({ text, href: el.getAttribute('href'), rect: { x: rect.left, y: rect.top } });
                } else if (tag === 'form') {
                  snapshot.forms.push({ action: el.getAttribute('action'), method: el.getAttribute('method') });
                } else if (tag === 'input') {
                  snapshot.inputs.push({ type: el.type, name: el.name, placeholder: el.placeholder });
                }
              }
            });
          } catch(e) {}
          
          return snapshot;
        },

        executeCommand: function(cmd) {
          try {
            const cmdId = cmd.id || 'unknown_cmd';
            window.ReactNativeWebView.postMessage(JSON.stringify({
              type: 'LOG',
              logType: 'info',
              message: '[SCRAPER_AGENT] WebView received RN command (' + cmdId + '): ' + cmd.type + ' selector=' + (cmd.selector || 'n/a')
            }));

            if (cmd.type === 'CLICK') {
              const result = this._scanCandidates();
              let target = result.candidates.find(c => c.label === cmd.selector);
              if (!target && cmd.text) {
                const wantText = cmd.text.trim().replace(/\\s+/g, ' ').toLowerCase();
                const textMatches = result.candidates.filter(c => {
                  const candText = (c.text || '').trim().replace(/\\s+/g, ' ').toLowerCase();
                  return candText === wantText && (!cmd.tagName || c.tagName === cmd.tagName);
                });
                if (textMatches.length > 0) {
                  target = (cmd.href ? textMatches.find(c => c.href === cmd.href) : null) || textMatches[0];
                }
              }
              const nodeToClick = target ? result.nodesByLabel[target.label] : null;
              if (target && nodeToClick) {
                  // Normalize target="_blank" to "_self" so react-native-webview navigates in-place
                  if (nodeToClick.tagName && nodeToClick.tagName.toLowerCase() === 'a') {
                    if (nodeToClick.getAttribute('target') === '_blank') {
                      nodeToClick.setAttribute('target', '_self');
                    }
                  }

                  // Override window.open temporarily: drop popunder ads and JS-button popups
                  const origWindowOpen = window.open;
                  const candHref = (nodeToClick.getAttribute && (nodeToClick.getAttribute('href') || '').trim().toLowerCase()) || '';
                  const isJsButton = !candHref || candHref === '#' || candHref.indexOf('javascript:') === 0;
                  window.open = function(url) {
                    if (!url || isJsButton || (window.__isLikelyAdUrl__ && window.__isLikelyAdUrl__(url))) {
                      console.log('[SCRAPER_AGENT] Blocked popup window.open during click: ' + (url || 'empty'));
                      return null;
                    }
                    window.location.href = url;
                    return window;
                  };

                  // High-fidelity human-like click sequence
                  nodeToClick.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  
                  window.ReactNativeWebView.postMessage(JSON.stringify({
                    type: 'LOG',
                    logType: 'info',
                    message: '[SCRAPER_AGENT] Executing click (' + cmdId + ') on: "' + target.text + '" selector=' + target.label
                  }));
                  
                  const opts = { bubbles: true, cancelable: true, view: window };
                  nodeToClick.dispatchEvent(new MouseEvent('mouseover', opts));
                  nodeToClick.dispatchEvent(new PointerEvent('pointerover', opts));
                  nodeToClick.dispatchEvent(new PointerEvent('pointerdown', opts));
                  nodeToClick.dispatchEvent(new MouseEvent('mousedown', opts));
                  try {
                    nodeToClick.focus();
                  } catch(e) {}
                  nodeToClick.dispatchEvent(new PointerEvent('pointerup', opts));
                  nodeToClick.dispatchEvent(new MouseEvent('mouseup', opts));
                  
                  if (
                    nodeToClick.tagName &&
                    nodeToClick.tagName.toUpperCase() === 'A' &&
                    nodeToClick.getAttribute('target') === '_blank'
                  ) {
                    nodeToClick.removeAttribute('target');
                  }
                  nodeToClick.click();
                  
                  // Restore window.open after short delay
                  setTimeout(function() {
                    window.open = origWindowOpen;
                  }, 1000);

                  // Allow native browser navigation or in-page JS event execution without forcing a page reload

                  window.ReactNativeWebView.postMessage(JSON.stringify({
                    type: 'LOG',
                    logType: 'info',
                    message: '[SCRAPER_AGENT] Click execution complete (' + cmdId + ') on: "' + target.text + '"'
                  }));

                  window.ReactNativeWebView.postMessage(JSON.stringify({
                    type: 'BUTTON_CLICKED',
                    url: window.location.href,
                    timestamp: Date.now(),
                    buttonSelector: cmd.selector,
                    buttonText: target.text,
                    commandId: cmdId
                  }));
                  return true;
              }
              window.ReactNativeWebView.postMessage(JSON.stringify({
                type: 'LOG',
                logType: 'warn',
                message: '[SCRAPER_AGENT] Failed to find target node (' + cmdId + ') for selector: ' + cmd.selector
              }));
              window.ReactNativeWebView.postMessage(JSON.stringify({
                type: 'CLICK_FAILED',
                url: window.location.href,
                timestamp: Date.now(),
                buttonSelector: cmd.selector,
                buttonText: cmd.text || '',
                commandId: cmdId,
                reason: 'target_not_found'
              }));
              return false;
            } else if (cmd.type === 'NAVIGATE' && (cmd.href || cmd.url)) {
              window.location.href = cmd.href || cmd.url;
              return true;
            } else if (cmd.type === 'SCROLL') {
              window.scrollBy({ top: 300, behavior: 'smooth' });
              return true;
            } else if (cmd.type === 'GET_FINGERPRINT') {
              window.ReactNativeWebView.postMessage(JSON.stringify({
                type: 'LOG',
                logType: 'info',
                message: '[SCRAPER_AGENT] Executing GET_FINGERPRINT (' + cmdId + ')'
              }));

              const fingerprint = this.getFingerprint();
              const result = this.findCandidates();
              const bodyText = document.body ? document.body.innerText : '';
              
              let snapshot = null;
              if (result.candidates.length === 0) {
                snapshot = this.getCompactSnapshot();
              }
              
              window.ReactNativeWebView.postMessage(JSON.stringify({
                type: 'LOG',
                logType: 'info',
                message: '[SCRAPER_AGENT] GET_FINGERPRINT complete (' + cmdId + ') fingerprint=' + fingerprint
              }));

              window.ReactNativeWebView.postMessage(JSON.stringify({
                type: 'DOM_CHANGED',
                url: window.location.href,
                timestamp: Date.now(),
                fingerprint: fingerprint,
                candidates: result.candidates,
                candidateLogs: result.logs,
                compactSnapshot: snapshot,
                bodyText: bodyText,
                title: document.title,
                html: document.documentElement ? document.documentElement.outerHTML : ''
              }));
              return true;
            }
            return false;
          } catch (e) {
            window.ReactNativeWebView.postMessage(JSON.stringify({
              type: 'ERROR',
              url: window.location.href,
              timestamp: Date.now(),
              message: 'API error: ' + e.message
            }));
            return false;
          }
        }

      };
    })();
    true;
  `;
}
