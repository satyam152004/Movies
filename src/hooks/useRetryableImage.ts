import {useEffect, useState} from 'react';
import {NetworkService} from '../services/network.service';

let sharedReconnectNonce = 0;
let wasOnline = NetworkService.getInstance().isOnline();
const reconnectListeners = new Set<(nonce: number) => void>();
let unsubscribeNetwork: (() => void) | null = null;

function ensureNetworkSubscription() {
  if (unsubscribeNetwork) {
    return;
  }
  wasOnline = NetworkService.getInstance().isOnline();
  unsubscribeNetwork = NetworkService.getInstance().addListener(isOnline => {
    if (isOnline && !wasOnline) {
      sharedReconnectNonce += 1;
      reconnectListeners.forEach(listener => listener(sharedReconnectNonce));
    }
    wasOnline = isOnline;
  });
}

/**
 * Subscribes to a single shared NetworkService listener and returns a nonce
 * that increments whenever connectivity transitions from offline to online.
 */
export function useNetworkReconnectNonce(): number {
  const [reconnectNonce, setReconnectNonce] = useState(sharedReconnectNonce);

  useEffect(() => {
    ensureNetworkSubscription();
    const listener = (nonce: number) => setReconnectNonce(nonce);
    reconnectListeners.add(listener);
    setReconnectNonce(sharedReconnectNonce);

    return () => {
      reconnectListeners.delete(listener);
      if (reconnectListeners.size === 0 && unsubscribeNetwork) {
        unsubscribeNetwork();
        unsubscribeNetwork = null;
      }
    };
  }, []);

  return reconnectNonce;
}

/**
 * Tracks image load failures and automatically retries when the network
 * reconnects or when `retryNonce` or `uri` changes.
 */
export function useRetryableImage(uri?: string, retryNonce = 0) {
  const reconnectNonce = useNetworkReconnectNonce();
  const [failedKey, setFailedKey] = useState<string | null>(null);

  const imageKey = uri ? `${uri}#${reconnectNonce}:${retryNonce}` : null;
  const hasValidImage = Boolean(uri && imageKey && failedKey !== imageKey);
  const markFailed = () => {
    if (imageKey) {
      setFailedKey(imageKey);
    }
  };

  return {imageKey, hasValidImage, markFailed};
}
