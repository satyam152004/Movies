import React, {useState, useEffect, useRef} from 'react';
import {StyleSheet, View} from 'react-native';
import {WebView} from 'react-native-webview';
import {ScraperService} from '../services/scraper.service';
import {
  ScraperSessionRequest,
  ScraperSessionResult,
} from '../services/scraper.types';
import {getInjectedBeforeContentLoadedScript} from '../services/scraper/browser/injected';
import {ScraperEngine} from '../services/scraper/engine/ScraperEngine';
import {isLikelyAdUrl} from '../utils/url';

export const HiddenWebView: React.FC = () => {
  const [activeUrl, setActiveUrl] = useState<string | null>(null);

  const webViewRef = useRef<any>(null);
  const timerRef = useRef<any>(null);
  const scraper = ScraperService.getInstance();

  const sessionRequestRef = useRef<ScraperSessionRequest | null>(null);
  const onSessionCompletedRef = useRef<
    ((result: ScraperSessionResult | null, error?: string) => void) | null
  >(null);
  const scraperEngineRef = useRef<ScraperEngine | null>(null);
  const activeUrlRef = useRef<string | null>(null);
  activeUrlRef.current = activeUrl;

  useEffect(() => {
    // Register trigger callback with the service
    scraper.registerWebViewTrigger((request, onCompleted) => {
      if (scraper.isDirectFileUrl(request.url)) {
        scraper.log(
          `[HiddenWebView] Direct download URL detected before launch; skipping WebView: ${request.url}`,
          'success',
        );
        onCompleted({
          html: '',
          finalUrl: request.url,
          pageType: 'SUCCESS',
          redirectCount: 0,
          clickCount: 0,
          mirrorCount: 1,
          duration: 0,
          history: [],
          diagnostics: {
            visitedUrls: [request.url],
            detectedStrategies: [],
            stateTransitions: ['SUCCESS'],
            warnings: [],
          },
          mirrors: [{label: 'Direct Download', url: request.url}],
        });
        return;
      }

      // Initialize active session refs
      sessionRequestRef.current = request;
      onSessionCompletedRef.current = onCompleted;

      const engine = new ScraperEngine(
        (script, cmdId) => {
          console.log(
            `[HiddenWebView] injectJS commandId=${cmdId || 'n/a'} activeUrl="${
              activeUrlRef.current || ''
            }" loading=${Boolean(
              scraperEngineRef.current &&
                (scraperEngineRef.current as any).webViewLoading,
            )}`,
          );
          webViewRef.current?.injectJavaScript(script);
        },
        (result, error) => {
          terminateSession(result, error);
        },
      );

      scraperEngineRef.current = engine;
      engine.startSession(request);

      scraper.log(
        `=== Multi-Stage WebView Scraper Session Started (ID: ${request.id}) ===`,
        'info',
      );
      setActiveUrl(request.url);
    }, () => {
      if (scraperEngineRef.current) {
        scraperEngineRef.current.stopSession('Cancelled by user');
      } else if (onSessionCompletedRef.current) {
        terminateSession(null, 'Cancelled by user');
      }
    });
  }, [scraper]);

  // Clean-up and termination helper
  const terminateSession = (
    result: ScraperSessionResult | null,
    error?: any,
  ) => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (onSessionCompletedRef.current) {
      const errorPayload =
        typeof error === 'object' && error !== null
          ? JSON.stringify(error)
          : error;
      onSessionCompletedRef.current(result, errorPayload);
      onSessionCompletedRef.current = null;
    }
    sessionRequestRef.current = null;
    scraperEngineRef.current = null;
    setActiveUrl(null);
  };

  const handleSessionFailure = (reason: string) => {
    scraper.log(`FAILURE: ${reason}`, 'warn');
    if (scraperEngineRef.current) {
      scraperEngineRef.current.stopSession(reason);
    } else {
      terminateSession(null, {
        type: 'WEBVIEW_SCRAPER_ERROR',
        message: reason,
      });
    }
  };

  const reportPortalAccessDenied = (errorDetail: {
    type: 'PORTAL_ACCESS_DENIED';
    statusCode: number;
    retryable: boolean;
    url: string;
    message?: string;
  }) => {
    scraper.log(
      `Portal rejected WebView request: HTTP ${errorDetail.statusCode}`,
      'warn',
    );
    scraper.log('Closing WebView scraper session cleanly', 'info');

    terminateSession(null, {
      type: 'PORTAL_ACCESS_DENIED',
      statusCode: errorDetail.statusCode,
      retryable: errorDetail.retryable,
      url: errorDetail.url,
      message: errorDetail.message || 'Portal rejected automated request',
    });
  };

  const reportHttpError = (errorDetail: {
    type: 'WEBVIEW_HTTP_ERROR';
    statusCode: number;
    retryable: boolean;
    message?: string;
  }) => {
    scraper.log(
      `WebView HTTP status error: Code ${errorDetail.statusCode}`,
      'warn',
    );

    terminateSession(null, {
      type: 'WEBVIEW_HTTP_ERROR',
      statusCode: errorDetail.statusCode,
      retryable: errorDetail.retryable,
      message:
        errorDetail.message ||
        `WebView HTTP status error: Code ${errorDetail.statusCode}`,
    });
  };

  // Enforce Max Runtime global limit
  useEffect(() => {
    if (activeUrl) {
      console.log('[ScraperEngine] WebView created');
      const maxRuntime = sessionRequestRef.current?.maxRuntime || 90000;
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
      timerRef.current = setTimeout(() => {
        handleSessionFailure(
          `Scraper execution timed out (exceeded maxRuntime of ${maxRuntime}ms)`,
        );
      }, maxRuntime);
    }
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeUrl]);

  if (!activeUrl) {
    return null;
  }

  const injectedJSBeforeContent = getInjectedBeforeContentLoadedScript();
  const WebViewComp = WebView as any;

  return (
    <View style={styles.container}>
      <WebViewComp
        key={activeUrl}
        ref={webViewRef}
        source={{uri: activeUrl}}
        userAgent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
        injectedJavaScriptBeforeContentLoaded={injectedJSBeforeContent}
        javaScriptEnabled={true}
        domStorageEnabled={true}
        setSupportMultipleWindows={false}
        onOpenWindow={(syntheticEvent: any) => {
          const {targetUrl} = syntheticEvent.nativeEvent || {};
          if (!targetUrl) {
            return;
          }
          if (isLikelyAdUrl(targetUrl)) {
            console.warn(
              '[ScraperEngine] Blocked ad/affiliate popup window:',
              targetUrl,
            );
            return;
          }
          if (webViewRef.current) {
            console.log(
              '[ScraperEngine] Popup window requested; redirecting main frame to:',
              targetUrl,
            );
            webViewRef.current.injectJavaScript(
              `window.location.href = ${JSON.stringify(targetUrl)}; true;`,
            );
          }
        }}
        startInLoadingState={true}
        mixContentMode="always"
        onShouldStartLoadWithRequest={(request: any) => {
          const reqUrl = String(request?.url || '');
          if (
            !reqUrl ||
            reqUrl === 'about:blank' ||
            reqUrl.startsWith('data:') ||
            reqUrl.startsWith('blob:')
          ) {
            return true;
          }

          if (!/^https?:\/\//i.test(reqUrl)) {
            const scheme = reqUrl.split(':')[0] || 'unknown';
            console.warn(
              '[ScraperEngine] Blocked non-HTTP URL scheme in WebView:',
              reqUrl,
            );
            handleSessionFailure(`Unsupported URL scheme blocked: ${scheme}://`);
            return false;
          }

          if (isLikelyAdUrl(reqUrl)) {
            console.warn(
              '[ScraperEngine] Blocked ad/affiliate navigation in WebView:',
              reqUrl,
            );
            return false;
          }

          if (scraper.isDirectFileUrl(reqUrl) && scraperEngineRef.current) {
            scraper.log(
              `[ScraperEngine] Intercepted direct file navigation: ${reqUrl}`,
              'success',
            );
            scraperEngineRef.current.handleDirectFileCaptured(reqUrl);
            return false;
          }

          return true;
        }}
        onFileDownload={(syntheticEvent: any) => {
          const downloadUrl = syntheticEvent?.nativeEvent?.downloadUrl;
          if (downloadUrl && isLikelyAdUrl(downloadUrl)) {
            console.warn(
              '[ScraperEngine] Ignored ad/binary download in WebView:',
              downloadUrl,
            );
            return;
          }
          if (downloadUrl && scraperEngineRef.current) {
            scraper.log(
              `[ScraperEngine] Captured file download from WebView: ${downloadUrl}`,
              'success',
            );
            scraperEngineRef.current.handleDirectFileCaptured(downloadUrl);
          }
        }}
        onLoadStart={({nativeEvent}: any) => {
          if (scraperEngineRef.current) {
            scraperEngineRef.current.handleWebViewLoadStart(
              nativeEvent.url || activeUrl || '',
            );
          }
        }}
        onLoad={({nativeEvent}: any) => {
          console.log(
            '[ScraperEngine] onLoad:',
            nativeEvent.url || activeUrl || '',
          );
        }}
        onLoadEnd={({nativeEvent}: any) => {
          if (scraperEngineRef.current) {
            scraperEngineRef.current.handleWebViewLoadEnd(
              nativeEvent.url || activeUrl || '',
            );
          }
        }}
        onNavigationStateChange={({url, loading}: any) => {
          if (scraperEngineRef.current) {
            scraperEngineRef.current.handleWebViewNavigation(
              url || activeUrl || '',
              loading,
            );
          }
        }}
        onMessage={(event: any) => {
          if (scraperEngineRef.current) {
            scraperEngineRef.current.handleBrowserMessage(
              event.nativeEvent.data,
            );
          }
        }}
        onError={(err: any) => {
          console.warn('[ScraperEngine] WebView error:', err.nativeEvent);
          if (scraperEngineRef.current) {
            scraperEngineRef.current.handleWebViewError(err.nativeEvent);
          } else {
            handleSessionFailure(
              `WebView content load error: ${
                err.nativeEvent.description || 'Load failed'
              }`,
            );
          }
        }}
        onHttpError={(err: any) => {
          console.warn('[ScraperEngine] WebView HTTP error:', err.nativeEvent);
          if (scraperEngineRef.current) {
            scraperEngineRef.current.handleWebViewHttpError(err.nativeEvent);
          }
          const statusCode = err.nativeEvent.statusCode;
          const currentUrl = err.nativeEvent.url || activeUrl || '';

          if (statusCode === 401 || statusCode === 403) {
            reportPortalAccessDenied({
              type: 'PORTAL_ACCESS_DENIED',
              statusCode,
              retryable: false,
              url: currentUrl,
            });
            return;
          }

          if (statusCode >= 400) {
            reportHttpError({
              type: 'WEBVIEW_HTTP_ERROR',
              statusCode,
              retryable: statusCode >= 500,
            });
          }
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: 0,
    height: 0,
    position: 'absolute',
    opacity: 0,
  },
});

export default HiddenWebView;
