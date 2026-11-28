import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import { api } from './api';

// Show notifications while the app is foregrounded too.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/**
 * Ask for permission, get the Expo push token, and register it with the backend
 * so notifications are delivered straight to this device (via FCM/APNs through Expo).
 * Returns the token, or null if unavailable / denied.
 */
export async function registerForPush(): Promise<string | null> {
  try {
    if (!Device.isDevice) return null; // push doesn't work on simulators

    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'HRMS notifications',
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#246BDE',
      });
    }

    const existing = await Notifications.getPermissionsAsync();
    let status = existing.status;
    if (status !== 'granted') {
      const req = await Notifications.requestPermissionsAsync();
      status = req.status;
    }
    if (status !== 'granted') return null;

    const projectId =
      Constants.expoConfig?.extra?.eas?.projectId || Constants.easConfig?.projectId;
    const tokenResp = await Notifications.getExpoPushTokenAsync(
      projectId ? { projectId } : undefined
    );
    const token = tokenResp.data;
    if (!token) return null;

    await api('/api/push/register-device', {
      method: 'POST',
      body: { token, platform: Platform.OS, deviceName: Device.modelName || undefined },
    });
    return token;
  } catch (e) {
    console.warn('[push] registration failed', e);
    return null;
  }
}

export async function unregisterPush(token: string | null) {
  if (!token) return;
  try {
    await api('/api/push/unregister-device', { method: 'POST', body: { token } });
  } catch {
    /* ignore */
  }
}
