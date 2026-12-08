import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Messaging, RemoteMessage } from '@react-native-firebase/messaging';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Device from 'expo-device';
import { router } from 'expo-router';
import { Alert, PermissionsAndroid, Platform } from 'react-native';

import { vantaApi } from '@/api/vanta-api';
import type { User } from '@/domain/types';
import { notificationService } from '@/services/notification-service';

const FCM_FID_STORAGE_KEY = '@allpay_fcm_fid';
const FCM_TOKEN_STORAGE_KEY = '@allpay_fcm_token';
const APP_PACKAGE = 'com.allpaybd.app';
const APP_TYPE = 'customer';

let messagingInstance: Messaging | null = null;
let isInitialized = false;
let currentRegisteredFid: string | null = null;
let currentRegisteredToken: string | null = null;
let currentUser: User | null = null;

// Safe lazy import of @react-native-firebase/messaging to guard against web or environments without native modules
/**
 * Native Firebase cannot run in Expo Go (StoreClient) or on web: requiring
 * @react-native-firebase/app registers a TurboModule at evaluation time and
 * throws "Native module NativeRNFBTurboApp is not registered". This check must
 * run BEFORE any require() of the Firebase packages.
 */
function isNativeFirebaseSupported(): boolean {
  if (Platform.OS === 'web') return false;
  if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return false;
  if (Constants.appOwnership === 'expo') return false;
  return true;
}

function getMessagingInstance(): Messaging | null {
  if (!isNativeFirebaseSupported()) return null;
  if (!messagingInstance) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require('@react-native-firebase/messaging');
      if (typeof mod.getMessaging === 'function') {
        messagingInstance = mod.getMessaging();
      } else if (typeof mod.default === 'function') {
        messagingInstance = mod.default();
      } else if (typeof mod === 'function') {
        messagingInstance = mod();
      }
    } catch (err) {
      console.warn('[FCM] Native messaging module not available:', err);
      return null;
    }
  }
  return messagingInstance;
}

/**
 * Register top-level background notification handler for headless Android tasks.
 * Executed at module evaluation time and called on app startup.
 */
export function registerBackgroundHandler(): void {
  if (!isNativeFirebaseSupported()) return;
  const messaging = getMessagingInstance();
  if (!messaging) return;

  try {
    messaging.setBackgroundMessageHandler(async (remoteMessage: RemoteMessage) => {
      console.log('[FCM] Headless background message received:', remoteMessage.messageId);
    });
  } catch (err) {
    console.warn('[FCM] Failed to set background message handler:', err);
  }
}

// Ensure background message handler is registered at top-level module load
registerBackgroundHandler();

/**
 * Request notification permissions (including Android 13+ POST_NOTIFICATIONS).
 */
export async function requestNotificationPermission(): Promise<boolean> {
  if (!isNativeFirebaseSupported()) return false;

  try {
    if (Platform.OS === 'android') {
      const sdkInt = Platform.constants.Version;
      if (typeof sdkInt === 'number' && sdkInt >= 33) {
        const granted = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
          {
            title: 'AllPay BD Notifications',
            message: 'Allow notifications for wallet top-ups, recharge receipts, and security alerts.',
            buttonPositive: 'Allow',
            buttonNegative: 'Not Now',
          },
        );
        if (granted !== PermissionsAndroid.RESULTS.GRANTED) {
          console.log('[FCM] Android 13+ notification permission denied');
          return false;
        }
      }
    }

    const messagingInst = getMessagingInstance();
    if (!messagingInst) return false;

    const authStatus = await messagingInst.requestPermission();
    const enabled =
      authStatus === 1 || // AUTHORIZED
      authStatus === 2; // PROVISIONAL

    return enabled;
  } catch (error) {
    console.warn('[FCM] Permission request failed:', error);
    return false;
  }
}

/**
 * Transmit current Firebase Installation ID (FID) and FCM Registration Token to the backend.
 */
async function syncTokensToBackend(
  tokens: { fid?: string | null; fcmToken?: string | null },
  user: User | null,
): Promise<void> {
  if (!user) return;

  const fid =
    tokens.fid ||
    currentRegisteredFid ||
    (await AsyncStorage.getItem(FCM_FID_STORAGE_KEY).catch(() => null));
  const fcmToken =
    tokens.fcmToken ||
    currentRegisteredToken ||
    (await AsyncStorage.getItem(FCM_TOKEN_STORAGE_KEY).catch(() => null));

  if (!fid && !fcmToken) return;

  const previousFid = await AsyncStorage.getItem(FCM_FID_STORAGE_KEY).catch(() => null);
  const deviceModel = `${Device.manufacturer || ''} ${Device.modelName || ''}`.trim();

  try {
    await vantaApi.registerFcm({
      fid: fid || fcmToken || '',
      fcmToken: fcmToken || null,
      previousFid: previousFid !== fid ? previousFid : null,
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
      appPackage: APP_PACKAGE,
      appType: APP_TYPE,
      deviceModel: deviceModel || 'Android Device',
    });

    if (fid) {
      await AsyncStorage.setItem(FCM_FID_STORAGE_KEY, fid);
      currentRegisteredFid = fid;
    }
    if (fcmToken) {
      await AsyncStorage.setItem(FCM_TOKEN_STORAGE_KEY, fcmToken);
      currentRegisteredToken = fcmToken;
    }

    console.log('[FCM] Device registration synchronized with backend:', {
      fid,
      hasToken: Boolean(fcmToken),
    });
  } catch (error) {
    console.warn('[FCM] Failed to register tokens with backend:', error);
  }
}

/**
 * Initialize FCM, FID + Token registration, and message listeners for the customer app.
 */
export function initFcmManager(): () => void {
  if (isInitialized || !isNativeFirebaseSupported()) {
    return () => {};
  }

  const messagingInst = getMessagingInstance();
  if (!messagingInst) {
    return () => {};
  }

  isInitialized = true;
  const unsubscribers: (() => void)[] = [];

  void (async () => {
    // 1. Request OS notification permission
    const hasPermission = await requestNotificationPermission();
    if (!hasPermission) {
      console.log('[FCM] Notification permissions not granted');
    }

    // 2. Register device for remote messages
    if (typeof messagingInst.registerDeviceForRemoteMessages === 'function') {
      try {
        await messagingInst.registerDeviceForRemoteMessages();
        console.log('[FCM] Registered device for remote messages');
      } catch (regErr) {
        console.warn('[FCM] registerDeviceForRemoteMessages warning:', regErr);
      }
    }

    // 3. Listen for FID registration events (Firebase FID API)
    try {
      const unsubRegistered = messagingInst.onRegistered(async (fid: string) => {
        console.log('[FCM] onRegistered FID event received:', fid);
        currentRegisteredFid = fid;
        if (currentUser) {
          await syncTokensToBackend({ fid }, currentUser);
        } else {
          await AsyncStorage.setItem(FCM_FID_STORAGE_KEY, fid);
        }
      });
      unsubscribers.push(unsubRegistered);

      await messagingInst.register().catch((err: unknown) => {
        console.warn('[FCM] messaging.register() warning:', err);
      });
    } catch (err) {
      console.warn('[FCM] onRegistered listener failed to attach:', err);
    }

    // 4. Capture standard FCM Registration Token via getToken()
    try {
      const fcmToken = await messagingInst.getToken();
      if (fcmToken) {
        console.log('[FCM] Standard FCM token acquired:', fcmToken.slice(0, 16) + '...');
        currentRegisteredToken = fcmToken;
        if (currentUser) {
          await syncTokensToBackend({ fcmToken }, currentUser);
        } else {
          await AsyncStorage.setItem(FCM_TOKEN_STORAGE_KEY, fcmToken);
        }
      }
    } catch (tokenErr) {
      console.warn('[FCM] getToken() failed:', tokenErr);
    }

    // 5. Listen for FCM token refresh events
    try {
      const unsubTokenRefresh = messagingInst.onTokenRefresh(async (newToken: string) => {
        console.log('[FCM] onTokenRefresh event received:', newToken.slice(0, 16) + '...');
        currentRegisteredToken = newToken;
        if (currentUser) {
          await syncTokensToBackend({ fcmToken: newToken }, currentUser);
        } else {
          await AsyncStorage.setItem(FCM_TOKEN_STORAGE_KEY, newToken);
        }
      });
      unsubscribers.push(unsubTokenRefresh);
    } catch (refreshErr) {
      console.warn('[FCM] onTokenRefresh listener failed to attach:', refreshErr);
    }

    // 6. Foreground message listener (in-app alerts)
    try {
      const unsubMessage = messagingInst.onMessage(async (remoteMessage: RemoteMessage) => {
        console.log('[FCM] Foreground notification received:', remoteMessage.notification?.title);
        if (currentUser) {
          notificationService.sync(currentUser.id, true);
        }

        const title = remoteMessage.notification?.title || 'AllPay BD';
        const body = remoteMessage.notification?.body || '';

        if (title && body) {
          Alert.alert(title, body, [
            { text: 'Dismiss', style: 'cancel' },
            {
              text: 'View',
              onPress: () => {
                router.push('/notifications');
              },
            },
          ]);
        }
      });
      unsubscribers.push(unsubMessage);
    } catch (err) {
      console.warn('[FCM] onMessage listener failed to attach:', err);
    }

    // 7. Background notification tap (app resumed from background)
    try {
      const unsubOpened = messagingInst.onNotificationOpenedApp((remoteMessage: RemoteMessage) => {
        console.log('[FCM] App opened from background notification:', remoteMessage.data);
        if (currentUser) {
          notificationService.sync(currentUser.id, true);
        }
        router.push('/notifications');
      });
      unsubscribers.push(unsubOpened);
    } catch (err) {
      console.warn('[FCM] onNotificationOpenedApp listener failed to attach:', err);
    }

    // 8. Cold boot notification tap (app launched from killed state)
    try {
      const initialMessage = await messagingInst.getInitialNotification();
      if (initialMessage) {
        console.log('[FCM] App launched from cold notification:', initialMessage.data);
        setTimeout(() => {
          router.push('/notifications');
        }, 600);
      }
    } catch (err) {
      console.warn('[FCM] getInitialNotification failed:', err);
    }
  })();

  return () => {
    unsubscribers.forEach((unsub) => {
      try {
        unsub();
      } catch {
        // ignore
      }
    });
    isInitialized = false;
  };
}

/**
 * Inform the FCM manager of the currently authenticated user.
 */
export async function setFcmUser(user: User | null): Promise<void> {
  currentUser = user;
  if (!user) return;

  const fid =
    currentRegisteredFid ||
    (await AsyncStorage.getItem(FCM_FID_STORAGE_KEY).catch(() => null));
  const fcmToken =
    currentRegisteredToken ||
    (await AsyncStorage.getItem(FCM_TOKEN_STORAGE_KEY).catch(() => null));

  if (fid || fcmToken) {
    await syncTokensToBackend({ fid, fcmToken }, user);
  }
}

/**
 * Handle unregistration on logout.
 */
export async function unregisterFcmOnLogout(): Promise<void> {
  const fid =
    currentRegisteredFid ||
    (await AsyncStorage.getItem(FCM_FID_STORAGE_KEY).catch(() => null));
  const fcmToken =
    currentRegisteredToken ||
    (await AsyncStorage.getItem(FCM_TOKEN_STORAGE_KEY).catch(() => null));
  currentUser = null;

  try {
    if (fid || fcmToken) {
      await vantaApi.unregisterFcm(fid || fcmToken || '').catch(() => null);
    }
    const messagingInst = getMessagingInstance();
    if (messagingInst) {
      if (typeof messagingInst.deleteToken === 'function') {
        await messagingInst.deleteToken().catch(() => null);
      }
      await messagingInst.unregister().catch(() => null);
    }
  } catch (error) {
    console.warn('[FCM] Unregister on logout failed:', error);
  } finally {
    currentRegisteredFid = null;
    currentRegisteredToken = null;
    await AsyncStorage.removeItem(FCM_FID_STORAGE_KEY).catch(() => null);
    await AsyncStorage.removeItem(FCM_TOKEN_STORAGE_KEY).catch(() => null);
  }
}
