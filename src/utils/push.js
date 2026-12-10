// Browser push subscription helpers (Service Worker + PushManager + VAPID).
import { api } from '../api/client';

const SW_URL = '/sw.js';
const DISMISS_KEY = (userId) => `shm_push_prompt_dismissed_${userId}`;

export const pushSupported = () =>
  typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export const pushPermission = () => (pushSupported() ? Notification.permission : 'unsupported'); // default | granted | denied

function urlBase64ToUint8Array(base64) {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

function describeDevice() {
  const ua = navigator.userAgent || '';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Device';
  return { browser, deviceName: `${browser} on ${os}` };
}

async function registration() {
  return navigator.serviceWorker.register(SW_URL, { scope: '/' });
}

async function currentSubscription() {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration('/');
  return reg ? reg.pushManager.getSubscription() : null;
}

/** Ask permission (only from a user click), subscribe and register this device for the logged-in user. */
export async function enablePush() {
  if (!pushSupported()) throw new Error('This browser doesn’t support push notifications.');
  if (Notification.permission === 'denied') throw new Error('Notifications are blocked for this site. Allow them in your browser’s site settings, then try again.');
  const keyRes = await api.get('/push/vapid-public-key');
  if (!keyRes?.publicKey) throw new Error('Push notifications aren’t configured on the server yet.');
  const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Notifications were not allowed.');
  const reg = await registration();
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(keyRes.publicKey) });
  const res = await api.post('/push/subscribe', { subscription: sub.toJSON(), ...describeDevice() });
  return res;
}

/** Stop push on this device (server row removed, browser subscription dropped). */
export async function disablePush({ keepBrowserSubscription = false } = {}) {
  const sub = await currentSubscription().catch(() => null);
  if (!sub) return { removed: 0 };
  const res = await api.post('/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => ({}));
  if (!keepBrowserSubscription) await sub.unsubscribe().catch(() => {});
  return res;
}

/**
 * After login: if this browser already allowed notifications, (re)attach the device to the
 * signed-in user. Never prompts. Returns true when the device is registered.
 */
export async function syncPushForCurrentUser() {
  if (!pushSupported() || Notification.permission !== 'granted') return false;
  try {
    const keyRes = await api.get('/push/vapid-public-key');
    if (!keyRes?.publicKey) return false;
    const reg = await registration();
    await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(keyRes.publicKey) });
    await api.post('/push/subscribe', { subscription: sub.toJSON(), ...describeDevice() });
    return true;
  } catch {
    return false;
  }
}

/**
 * When running inside the native mobile shell (WebView), the native app injects
 * window.__NATIVE_PUSH_TOKEN__ (an Expo push token). Register it for the signed-in
 * user so notifications are delivered straight to the device via FCM through Expo.
 * No browser permission prompt is involved — the native app already asked.
 */
export async function syncNativePushForCurrentUser() {
  try {
    const token = typeof window !== 'undefined' ? window.__NATIVE_PUSH_TOKEN__ : null;
    if (!token) return false;
    await api.post('/push/register-device', {
      token,
      platform: window.__NATIVE_PLATFORM__ || 'android',
      deviceName: window.__NATIVE_DEVICE__ || 'Mobile app',
    });
    return true;
  } catch {
    return false;
  }
}

export async function pushStatus() {
  if (!pushSupported()) return { supported: false, permission: 'unsupported', thisDevice: false, devices: 0 };
  const sub = await currentSubscription().catch(() => null);
  const res = await api.post('/push/status', { endpoint: sub?.endpoint || null }).catch(() => ({}));
  return { supported: true, permission: Notification.permission, thisDevice: Boolean(res.thisDevice), devices: res.devices || 0, configured: res.configured !== false };
}

export const sendTestPush = () => api.post('/push/test', {});

// Prompt bookkeeping: ask once per user; "Maybe later" is remembered on this browser.
export function shouldShowPushPrompt(userId) {
  if (!userId || !pushSupported() || Notification.permission !== 'default') return false;
  try { return !localStorage.getItem(DISMISS_KEY(userId)); } catch { return false; }
}
export function dismissPushPrompt(userId) {
  try { localStorage.setItem(DISMISS_KEY(userId), String(Date.now())); } catch { /* storage unavailable */ }
}

// Return-to after login (a notification opened while the session had expired)
export const RETURN_KEY = 'shm_return_to';
// Same-origin app path only: rejects '//host' and '/\host' (protocol-relative → other origin).
export const isSafeAppPath = (p) => typeof p === 'string' && /^\/(?![/\\])/.test(p);
export function rememberReturnPath(path) {
  if (!isSafeAppPath(path) || path === '/' || path.startsWith('/auth')) return;
  try { sessionStorage.setItem(RETURN_KEY, path); } catch { /* storage unavailable */ }
}
