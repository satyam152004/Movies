import NetInfo, {NetInfoState} from '@react-native-community/netinfo';

type NetworkListener = (isOnline: boolean) => void;

export class NetworkService {
  private static instance: NetworkService;
  private isOnlineState: boolean = true;
  private listeners: Set<NetworkListener> = new Set();
  private unsubscribeNetInfo: (() => void) | null = null;

  private constructor() {
    this.init();
  }

  public static getInstance(): NetworkService {
    if (!NetworkService.instance) {
      NetworkService.instance = new NetworkService();
    }
    return NetworkService.instance;
  }

  private init() {
    this.unsubscribeNetInfo = NetInfo.addEventListener(
      (state: NetInfoState) => {
        const isConnected = Boolean(state.isConnected);
        const isInternetReachable = state.isInternetReachable;
        const online =
          isConnected &&
          (isInternetReachable === null || isInternetReachable === true);

        if (this.isOnlineState !== online) {
          this.isOnlineState = online;
          this.notifyListeners(online);
        }
      },
    );

    // Initial check
    NetInfo.fetch().then((state: NetInfoState) => {
      const isConnected = Boolean(state.isConnected);
      const isInternetReachable = state.isInternetReachable;
      this.isOnlineState =
        isConnected &&
        (isInternetReachable === null || isInternetReachable === true);
    });
  }

  public isOnline(): boolean {
    return this.isOnlineState;
  }

  public addListener(listener: NetworkListener): () => void {
    this.listeners.add(listener);
    // Notify immediately with current state
    listener(this.isOnlineState);

    return () => {
      this.listeners.delete(listener);
    };
  }

  private notifyListeners(isOnline: boolean) {
    this.listeners.forEach(listener => {
      try {
        listener(isOnline);
      } catch (e) {
        console.error('[NetworkService] Listener error:', e);
      }
    });
  }
}
