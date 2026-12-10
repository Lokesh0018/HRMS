/* SHM HRMS service worker: Web Push only (no caching, no offline data). */

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

// Only same-origin app paths: '/x' is fine, but '//evil.com' or '/\evil.com' would resolve to
// another origin (open redirect from a notification click).
function safeAppPath(u) {
  return typeof u === 'string' && /^\/(?![/\\])/.test(u) ? u : '/';
}

// Push received — works when the app is open, minimised, in the background or closed
// (subject to browser/OS support). The payload only carries a short title/body/link.
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { title: 'SHM HRMS', body: event.data ? event.data.text() : '' }; }
  const title = data.title || 'SHM HRMS';
  const options = {
    body: data.body || '',
    icon: '/icon-192.png',
    badge: '/favicon.png',
    tag: data.tag || undefined,           // same tag replaces an older notification instead of stacking
    renotify: Boolean(data.tag),
    timestamp: data.ts || Date.now(),
    data: { url: safeAppPath(data.url) }
  };
  event.waitUntil((async () => {
    // If an HRMS tab is focused, the app shows its own toast; still show the system notification
    // only when no tab is visible, to avoid double alerts.
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const visible = wins.some((c) => c.visibilityState === 'visible' && c.focused);
    if (visible) {
      wins.forEach((c) => c.postMessage({ type: 'shm-push', payload: { ...data, url: options.data.url } }));
      return;
    }
    await self.registration.showNotification(title, options);
  })());
});

// Click: focus an existing HRMS tab and route it, or open a new one. If the session expired,
// the app sends the user to sign in and returns them to this page afterwards.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const path = safeAppPath(event.notification.data?.url);
  const target = new URL(path, self.location.origin).href;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const sameOrigin = wins.find((c) => new URL(c.url).origin === self.location.origin);
    if (sameOrigin) {
      await sameOrigin.focus();
      sameOrigin.postMessage({ type: 'shm-navigate', url: path });
      return;
    }
    await self.clients.openWindow(target);
  })());
});

// Device credential the API requires on authenticated requests (written by the app in
// src/utils/deviceFingerprint.js). Read-only: never creates the database if it doesn't exist.
function readDeviceCredential() {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open('shm_device_security');
      req.onupgradeneeded = () => { try { req.transaction.abort(); } catch { /* ignore */ } };
      req.onerror = () => resolve(null);
      req.onsuccess = () => {
        const db = req.result;
        try {
          if (!db.objectStoreNames.contains('device_binding')) { db.close(); resolve(null); return; }
          const get = db.transaction('device_binding', 'readonly').objectStore('device_binding').get('credential');
          get.onsuccess = () => { db.close(); const v = get.result; resolve(typeof v === 'string' && v.startsWith('DEV-') && v.length >= 16 ? v : null); };
          get.onerror = () => { db.close(); resolve(null); };
        } catch { db.close(); resolve(null); }
      };
    } catch { resolve(null); }
  });
}

// Browser rotated the subscription: let an open tab re-register it; with no tab open,
// register the new subscription directly (session cookie + the same headers the app sends).
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (wins.length) {
      wins.forEach((c) => c.postMessage({ type: 'shm-resubscribe' }));
      return;
    }
    try {
      let sub = event.newSubscription || await self.registration.pushManager.getSubscription();
      const key = event.oldSubscription?.options?.applicationServerKey;
      if (!sub && key) sub = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      if (!sub) return;
      // Without the device credential the server would treat this as an unknown device: skip and
      // let the app re-register on next open instead.
      const fp = await readDeviceCredential();
      if (!fp) return;
      await fetch('/api/push/subscribe', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'x-requested-with': 'XMLHttpRequest', 'x-device-fingerprint': fp },
        body: JSON.stringify({ subscription: sub.toJSON(), oldEndpoint: event.oldSubscription?.endpoint || null })
      });
    } catch { /* best-effort: the app re-registers the device on next open */ }
  })());
});
