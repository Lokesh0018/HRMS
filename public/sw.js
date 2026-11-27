/* SHM HRMS service worker: Web Push only (no caching, no offline data). */

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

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
    data: { url: typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/' }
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
  const target = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const sameOrigin = wins.find((c) => new URL(c.url).origin === self.location.origin);
    if (sameOrigin) {
      await sameOrigin.focus();
      sameOrigin.postMessage({ type: 'shm-navigate', url: event.notification.data?.url || '/' });
      return;
    }
    await self.clients.openWindow(target);
  })());
});

// Browser rotated the subscription: tell an open tab to re-register it with the server
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    wins.forEach((c) => c.postMessage({ type: 'shm-resubscribe' }));
  })());
});
