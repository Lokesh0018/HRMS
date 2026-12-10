// =========================================================================
// Event-driven push notifications (Web Push + live toast)
// -------------------------------------------------------------------------
// - NO notification storage: nothing about a notification (title, body, event)
//   is written to the database. Only device subscriptions are stored.
// - Call notify* AFTER the business change is committed. Delivery runs on the
//   next tick, so a push failure can never break or slow the HRMS operation.
// - Each notification goes (a) as Web Push to every registered device of the
//   recipient (works with the site closed) and (b) as a live toast over the
//   existing WebSocket if the recipient has the app open.
// - Payloads carry only a short title/body + an in-app link; never reasons,
//   salaries, codes or other confidential details.
// - Temporary failures (429/5xx/network) retry in memory with backoff; 404/410
//   subscriptions are deleted. Duplicate events per user+tag within 30 s are dropped.
// =========================================================================
import webpush from 'web-push';
import pool from '../config/db.js';
import { emitToUser } from './websocketService.js';

const PUBLIC_KEY = (process.env.VAPID_PUBLIC_KEY || '').trim();
const PRIVATE_KEY = (process.env.VAPID_PRIVATE_KEY || '').trim();
const SUBJECT = (process.env.VAPID_SUBJECT || 'mailto:admin@example.com').trim();
export const pushConfigured = Boolean(PUBLIC_KEY && PRIVATE_KEY);
if (pushConfigured) webpush.setVapidDetails(SUBJECT, PUBLIC_KEY, PRIVATE_KEY);
else console.warn('[PUSH] VAPID keys missing (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY): browser push disabled, live toasts still work.');

export const getVapidPublicKey = () => PUBLIC_KEY;

// ---------------- device subscriptions (the only stored data) ----------------
let tableReady = null;
export function ensurePushTable() {
  if (!tableReady) {
    tableReady = pool.query(`
      CREATE TABLE IF NOT EXISTS push_subscriptions (
        id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
        user_id     VARCHAR(36)  NOT NULL,
        endpoint    VARCHAR(700) NOT NULL,
        endpoint_hash CHAR(64)   NOT NULL,
        p256dh      VARCHAR(255) NOT NULL,
        auth        VARCHAR(100) NOT NULL,
        device_name VARCHAR(120) DEFAULT NULL,
        browser     VARCHAR(60)  DEFAULT NULL,
        is_active   TINYINT(1)   NOT NULL DEFAULT 1,
        created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uq_push_endpoint (endpoint_hash),
        KEY idx_push_user (user_id, is_active),
        CONSTRAINT fk_push_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`).catch((e) => { tableReady = null; throw e; });
  }
  return tableReady;
}

// Web Push sends a server-side POST to the subscription endpoint, so only real browser push services
// are accepted (otherwise any user could make the server call arbitrary https hosts, incl. internal ones).
const PUSH_HOST_SUFFIXES = [
  'fcm.googleapis.com', 'android.googleapis.com',        // Chrome / Edge (Chromium) / Android
  'push.services.mozilla.com',                           // Firefox (updates.push.services.mozilla.com)
  'notify.windows.com',                                  // legacy Edge / Windows (*.notify.windows.com)
  'push.apple.com'                                       // Safari (web.push.apple.com)
];
export function isAllowedPushEndpoint(endpoint) {
  let u;
  try { u = new URL(String(endpoint || '')); } catch { return false; }
  if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return false;
  const host = u.hostname.toLowerCase();
  return PUSH_HOST_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
}

const sha256 = async (s) => (await import('crypto')).createHash('sha256').update(s).digest('hex');

/**
 * Register (or move) a device subscription to `userId`. One row per browser endpoint:
 * if another account used this browser before, the device now belongs to the new user,
 * so the previous user's alerts never show on a shared device.
 */
export async function saveSubscription(userId, sub, meta = {}) {
  await ensurePushTable();
  const endpoint = String(sub?.endpoint || '');
  const p256dh = String(sub?.keys?.p256dh || '');
  const auth = String(sub?.keys?.auth || '');
  if (!/^https:\/\/\S{10,690}$/.test(endpoint) || !isAllowedPushEndpoint(endpoint) || !/^[A-Za-z0-9_-]{40,200}$/.test(p256dh) || !/^[A-Za-z0-9_-]{8,80}$/.test(auth)) {
    return { error: 'Invalid push subscription.' };
  }
  const hash = await sha256(endpoint);
  await pool.query(
    `INSERT INTO push_subscriptions (user_id, endpoint, endpoint_hash, p256dh, auth, device_name, browser, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1)
     ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), p256dh = VALUES(p256dh), auth = VALUES(auth),
       device_name = COALESCE(VALUES(device_name), device_name), browser = COALESCE(VALUES(browser), browser), is_active = 1`,
    [userId, endpoint, hash, p256dh, auth, String(meta.deviceName || '').slice(0, 120) || null, String(meta.browser || '').slice(0, 60) || null]);
  await trimDevices('push_subscriptions', userId, MAX_WEB_DEVICES_PER_USER);
  return { ok: true };
}

// Every notification is sent to every registered device of the user, so an account registering thousands of
// (fake) subscriptions would turn each notification into thousands of outbound requests. Keep only the most
// recently used devices per user; real people have a handful of browsers/phones.
const MAX_WEB_DEVICES_PER_USER = Number(process.env.PUSH_MAX_WEB_DEVICES_PER_USER) || 15;
const MAX_EXPO_DEVICES_PER_USER = Number(process.env.PUSH_MAX_EXPO_DEVICES_PER_USER) || 10;
async function trimDevices(table, userId, keep) {
  try {
    const [rows] = await pool.query(
      `SELECT id FROM ${table} WHERE user_id = ? ORDER BY updated_at DESC, id DESC LIMIT 1000 OFFSET ?`,
      [userId, keep]
    );
    if (rows.length) await pool.query(`DELETE FROM ${table} WHERE id IN (?)`, [rows.map((r) => r.id)]);
  } catch (err) {
    console.warn('[PUSH] device trim failed:', err.message);
  }
}

/** Remove a device subscription — only if it belongs to `userId` (ownership check). */
export async function removeSubscription(userId, endpoint) {
  await ensurePushTable();
  const [r] = await pool.query('DELETE FROM push_subscriptions WHERE endpoint_hash = ? AND user_id = ?', [await sha256(String(endpoint || '')), userId]);
  return { ok: true, removed: r.affectedRows };
}

export async function countDevices(userId) {
  await ensurePushTable();
  const [[r]] = await pool.query('SELECT COUNT(*) n FROM push_subscriptions WHERE user_id = ? AND is_active = 1', [userId]);
  return Number(r.n);
}

export async function isDeviceRegistered(userId, endpoint) {
  await ensurePushTable();
  const [[r]] = await pool.query('SELECT 1 x FROM push_subscriptions WHERE endpoint_hash = ? AND user_id = ? AND is_active = 1', [await sha256(String(endpoint || '')), userId]);
  return Boolean(r);
}

// ---------------- Expo push devices (native mobile app) ----------------
// Separate from web push: the mobile app registers an Expo push token instead of
// a Web Push subscription. Delivery goes through Expo's push service (FCM/APNs).
let expoTableReady = null;
export function ensureExpoTable() {
  if (!expoTableReady) {
    expoTableReady = pool.query(`
      CREATE TABLE IF NOT EXISTS expo_push_devices (
        id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
        user_id     VARCHAR(36)  NOT NULL,
        token       VARCHAR(255) NOT NULL,
        platform    VARCHAR(20)  DEFAULT NULL,
        device_name VARCHAR(120) DEFAULT NULL,
        is_active   TINYINT(1)   NOT NULL DEFAULT 1,
        created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uq_expo_token (token),
        KEY idx_expo_user (user_id, is_active),
        CONSTRAINT fk_expo_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`).catch((e) => { expoTableReady = null; throw e; });
  }
  return expoTableReady;
}

const isExpoToken = (t) => typeof t === 'string' && /^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,200}\]$/.test(t.trim());

/** Register (or move) an Expo push token to `userId`. One row per token, so a shared
 *  device moves to the latest user and never shows the previous user's alerts. */
export async function saveExpoDevice(userId, token, meta = {}) {
  if (!isExpoToken(token)) { const e = new Error('Invalid Expo push token'); e.status = 400; throw e; }
  await ensureExpoTable();
  await pool.query(
    `INSERT INTO expo_push_devices (user_id, token, platform, device_name, is_active)
       VALUES (?, ?, ?, ?, 1)
     ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), platform = COALESCE(VALUES(platform), platform),
       device_name = COALESCE(VALUES(device_name), device_name), is_active = 1`,
    [userId, token.trim(), meta.platform ? String(meta.platform).slice(0, 20) : null, meta.deviceName ? String(meta.deviceName).slice(0, 120) : null]
  );
  await trimDevices('expo_push_devices', userId, MAX_EXPO_DEVICES_PER_USER);
}

export async function removeExpoDevice(userId, token) {
  if (!token) return;
  await ensureExpoTable();
  await pool.query('DELETE FROM expo_push_devices WHERE token = ? AND user_id = ?', [String(token).trim(), userId]);
}

export async function countExpoDevices(userId) {
  await ensureExpoTable();
  const [[r]] = await pool.query('SELECT COUNT(*) n FROM expo_push_devices WHERE user_id = ? AND is_active = 1', [userId]);
  return r?.n || 0;
}

/** Send one message to every registered Expo device of the given users. */
async function sendExpoToUsers(userIds, msg) {
  try {
    await ensureExpoTable();
    const [rows] = await pool.query('SELECT id, token FROM expo_push_devices WHERE is_active = 1 AND user_id IN (?)', [userIds]);
    if (!rows.length) return;
    const messages = rows.map((row) => ({
      to: row.token,
      title: msg.title,
      body: msg.body,
      sound: 'default',
      priority: 'high',
      channelId: 'default',
      data: { url: msg.url, type: msg.type, ts: Date.now() },
    }));
    // Expo accepts up to 100 messages per request.
    for (let i = 0; i < messages.length; i += 100) {
      const batch = messages.slice(i, i + 100);
      const res = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(batch),
        signal: AbortSignal.timeout(15000),
      });
      const json = await res.json().catch(() => ({}));
      const tickets = Array.isArray(json?.data) ? json.data : [];
      tickets.forEach((t, idx) => {
        if (t?.status === 'error' && t?.details?.error === 'DeviceNotRegistered') {
          const dead = rows[i + idx];
          if (dead) pool.query('DELETE FROM expo_push_devices WHERE id = ?', [dead.id]).catch(() => {});
        }
      });
    }
  } catch (err) {
    console.warn('[PUSH] Expo delivery failed:', err.message);
  }
}

// ---------------- delivery ----------------
const recent = new Map(); // `${userId}|${tag}` -> timestamp (in-memory de-duplication only)
const DEDUPE_MS = 30 * 1000;
function isDuplicate(userId, tag) {
  if (!tag) return false;
  const key = `${userId}|${tag}`;
  const now = Date.now();
  for (const [k, t] of recent) if (now - t > DEDUPE_MS) recent.delete(k);
  if (recent.has(key)) return true;
  recent.set(key, now);
  return false;
}

async function sendToDevice(row, payload, attempt = 1) {
  if (!isAllowedPushEndpoint(row.endpoint)) {
    // Stored before the endpoint allow-list existed (or tampered): never POST to it, drop it
    await pool.query('DELETE FROM push_subscriptions WHERE id = ?', [row.id]).catch(() => {});
    return;
  }
  try {
    await webpush.sendNotification(
      { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
      payload,
      { TTL: 24 * 60 * 60, urgency: 'high' });
  } catch (err) {
    const code = err?.statusCode;
    if (code === 404 || code === 410) {
      await pool.query('DELETE FROM push_subscriptions WHERE id = ?', [row.id]).catch(() => {}); // permanently gone
    } else if ((code === 429 || (code >= 500 && code < 600) || !code) && attempt < 3) {
      setTimeout(() => sendToDevice(row, payload, attempt + 1), attempt * 3000); // transient: retry in memory
    } else {
      console.warn(`[PUSH] delivery failed (${code || err?.code || 'network'}) after ${attempt} attempt(s)`);
    }
  }
}

/**
 * Notify specific users. message: { title, body, url, tag, type }.
 * Fire-and-forget: returns immediately; never throws into the caller.
 */
export function notifyUsers(userIds, message, { excludeUserId = null } = {}) {
  const ids = [...new Set((userIds || []).filter(Boolean).map(String))].filter((id) => id !== excludeUserId);
  if (!ids.length || !message?.title) return;
  setImmediate(async () => {
    try {
      const msg = {
        title: String(message.title).slice(0, 80),
        body: String(message.body || '').slice(0, 180),
        url: typeof message.url === 'string' && message.url.startsWith('/') && !message.url.startsWith('//') && !message.url.startsWith('/\\') ? message.url : '/',
        tag: message.tag ? String(message.tag).slice(0, 80) : undefined,
        type: message.type || 'info'
      };
      const targets = ids.filter((id) => !isDuplicate(id, msg.tag));
      if (!targets.length) return;
      // (b) live toast for anyone with the app open
      for (const id of targets) { try { emitToUser(id, 'notify:toast', msg); } catch { /* best-effort */ } }
      // (c) native mobile app push via Expo
      sendExpoToUsers(targets, msg);
      // (a) web push to every registered browser device
      if (!pushConfigured) return;
      await ensurePushTable();
      const [rows] = await pool.query('SELECT id, user_id, endpoint, p256dh, auth FROM push_subscriptions WHERE is_active = 1 AND user_id IN (?)', [targets]);
      const payload = JSON.stringify({ ...msg, ts: Date.now() });
      await Promise.all(rows.map((row) => sendToDevice(row, payload)));
    } catch (err) {
      console.warn('[PUSH] notify failed:', err.message);
    }
  });
}

/** Notify everyone active in the given roles (e.g. ['Admin','HR']), optionally excluding the actor. */
export function notifyRoles(roles, message, { excludeUserId = null } = {}) {
  if (!roles?.length) return;
  setImmediate(async () => {
    try {
      const [rows] = await pool.query("SELECT id FROM users WHERE role IN (?) AND status IN ('Active','Locked')", [roles]);
      notifyUsers(rows.map((r) => r.id), message, { excludeUserId });
    } catch (err) {
      console.warn('[PUSH] role lookup failed:', err.message);
    }
  });
}

/** Reviewers for an employee's request: HR requests go to Admin only (existing rule), others to Admin + HR. */
export function reviewerRolesFor(requesterRole) {
  return requesterRole === 'HR' ? ['Admin'] : ['Admin', 'HR'];
}

/** Display first name only (no other personal data in push payloads). */
export const firstName = (fullName) => String(fullName || 'An employee').trim().split(/\s+/)[0];

/** '2026-11-28' -> '28 Nov' (IST calendar date, no time). */
export const shortDate = (d) => {
  const str = String(d instanceof Date ? new Date(d.getTime() + 5.5 * 3600 * 1000).toISOString() : d || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) return '';
  return new Date(`${str}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
};
