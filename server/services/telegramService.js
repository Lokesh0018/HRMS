import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import fetch from 'node-fetch';
import pool from '../config/db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load environment variables from server/.env or root .env
dotenv.config({ path: path.join(__dirname, '..', '.env') });
dotenv.config({ path: path.join(__dirname, '..', '..', '.env') });

/**
 * Resolves current Telegram Bot configuration with fallback variable names
 */
export function getTelegramConfig() {
  const token = (process.env.TELEGRAM_BOT_TOKEN || process.env.TELEGRAM_TOKEN || process.env.BOT_TOKEN || '').trim();
  const rawChatIds = (
    process.env.TELEGRAM_ADMIN_CHAT_IDS || 
    process.env.TELEGRAM_CHAT_ID || 
    process.env.TELEGRAM_CHAT_IDS || 
    process.env.ADMIN_CHAT_ID || 
    process.env.ADMIN_CHAT_IDS || 
    '' // no hardcoded fallback: alerts can contain account-unlock codes
  ).toString();

  const chatIds = rawChatIds
    .split(',')
    .map(id => id.trim())
    .filter(Boolean);

  return {
    token,
    chatIds,
    isConfigured: Boolean(token && chatIds.length > 0)
  };
}

// node-fetch network errors embed the full request URL (https://api.telegram.org/bot<TOKEN>/...).
// Strip the bot token from any error text before it is logged, stored in telegram_alert_log or returned.
function redactToken(text) {
  const str = String(text ?? '');
  const { token } = getTelegramConfig();
  let out = token ? str.split(token).join('<redacted>') : str;
  out = out.replace(/\/bot[0-9]+:[A-Za-z0-9_-]+/g, '/bot<redacted>');
  return out;
}

/**
 * Verifies Telegram Bot connectivity safely without exposing tokens
 */
// getMe is reachable from the public health endpoint: cache the result briefly so it can't be used to
// flood the Telegram API with this bot's token (which could get the bot rate-limited).
const VERIFY_CACHE_MS = 60 * 1000;
let verifyCache = null; // { at, promise }
export function verifyTelegramService() {
  const now = Date.now();
  if (verifyCache && now - verifyCache.at < VERIFY_CACHE_MS) return verifyCache.promise;
  const promise = verifyTelegramServiceUncached();
  verifyCache = { at: now, promise };
  return promise;
}

async function verifyTelegramServiceUncached() {
  const config = getTelegramConfig();
  if (!config.token) {
    return {
      configured: false,
      reason: 'TELEGRAM_BOT_TOKEN environment variable is missing'
    };
  }

  try {
    const url = `https://api.telegram.org/bot${config.token}/getMe`;
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
    const data = await res.json();

    if (data.ok) {
      return {
        configured: true,
        verified: true,
        botUsername: data.result.username,
        botId: data.result.id,
        chatIdsCount: config.chatIds.length
      };
    } else {
      return {
        configured: true,
        verified: false,
        error: data.description
      };
    }
  } catch (err) {
    return {
      configured: true,
      verified: false,
      error: redactToken(err.message)
    };
  }
}

/**
 * What the bot is used for (shown on the admin Telegram page). Keep in sync with callers of sendTelegramSecurityAlert.
 */
export const TELEGRAM_FEATURES = [
  { event: 'DEVICE_MISMATCH', title: 'Device mismatch at punch-in', trigger: 'Employee tries to punch in from a device other than their registered one.', sendsCode: true, source: 'Attendance · punch-in' },
  { event: 'GEOMISMATCH', title: 'Location mismatch', trigger: 'Punch-in or login attempted outside the office geofence.', sendsCode: 'login only', source: 'Attendance · Login' },
  { event: 'CONCURRENT_LOGIN_CHALLENGE', title: 'Concurrent login challenge', trigger: 'Someone logs in while the account is already active on another device.', sendsCode: true, source: 'Login' },
  { event: 'NEW_DEVICE_BINDING_REQUEST', title: 'New device binding request', trigger: 'Employee asks to register a new device.', sendsCode: true, source: 'Login · device binding' },
  { event: 'DEVICE_REBIND_RESEND', title: 'Device code resent', trigger: 'Employee asks for the device binding code again.', sendsCode: true, source: 'Login · device binding' },
  { event: 'ADMIN_MANUAL_OVERRIDE_GENERATION', title: 'Manual override code', trigger: 'Admin/HR generates an override code from the employee’s security controls.', sendsCode: true, source: 'Employee directory' },
  { event: 'LOCKOUT_OVERRIDE', title: 'Lockout / security override', trigger: 'Shared lockout handler issues a code and records it in the lockout log.', sendsCode: true, source: 'Security service' }
];

// ---- Delivery log (what was sent, to how many chats, whether it failed) ----
let logReady = null;
function ensureTelegramLog() {
  if (!logReady) {
    logReady = pool.query(`
      CREATE TABLE IF NOT EXISTS telegram_alert_log (
        id             INT UNSIGNED NOT NULL AUTO_INCREMENT,
        event_type     VARCHAR(60)  NOT NULL,
        employee_name  VARCHAR(255) DEFAULT NULL,
        employee_code  VARCHAR(50)  DEFAULT NULL,
        employee_email VARCHAR(255) DEFAULT NULL,
        reason         TEXT         DEFAULT NULL,
        override_code  VARCHAR(20)  DEFAULT NULL,
        delivered      TINYINT UNSIGNED NOT NULL DEFAULT 0,
        failed         TINYINT UNSIGNED NOT NULL DEFAULT 0,
        error          VARCHAR(255) DEFAULT NULL,
        is_test        TINYINT(1)   NOT NULL DEFAULT 0,
        created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_tg_log_created (created_at),
        KEY idx_tg_log_event (event_type, created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`).catch((e) => { logReady = null; throw e; });
  }
  return logReady;
}
async function logTelegramAlert(row) {
  try {
    await ensureTelegramLog();
    await pool.query(
      `INSERT INTO telegram_alert_log (event_type, employee_name, employee_code, employee_email, reason, override_code, delivered, failed, error, is_test)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [String(row.eventType || 'SECURITY_POLICY_VIOLATION').slice(0, 60), row.employeeName || null, row.employeeId || null, row.employeeEmail || null,
       row.reason ? String(row.reason).slice(0, 2000) : null, row.overrideCode || null, row.delivered || 0, row.failed || 0,
       row.error ? String(row.error).slice(0, 255) : null, row.isTest ? 1 : 0]);
  } catch (e) {
    console.warn('[TELEGRAM] could not write delivery log:', e.message);
  }
}

export async function getTelegramLog(limit = 200) {
  await ensureTelegramLog();
  const [rows] = await pool.query('SELECT * FROM telegram_alert_log ORDER BY created_at DESC, id DESC LIMIT ?', [limit]);
  return rows;
}

/** Admin-triggered test message (no employee data, no code) */
export async function sendTelegramTestMessage(actorName) {
  const config = getTelegramConfig();
  if (!config.isConfigured) {
    await logTelegramAlert({ eventType: 'TEST_MESSAGE', reason: `Test by ${actorName}`, error: 'Configuration missing', isTest: true });
    return { success: false, reason: 'Configuration missing' };
  }
  const text = `✅ <b>SHM HRMS · Telegram test</b>\nSent by ${escapeHtml(actorName || 'Admin')} at ${escapeHtml(new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }))}.\nSecurity alerts will arrive in this chat.`;
  const results = await Promise.all(config.chatIds.map(async (chatId) => {
    try {
      const r = await fetch(`https://api.telegram.org/bot${config.token}/sendMessage`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML' }), signal: AbortSignal.timeout(10000)
      });
      const d = await r.json();
      return { success: Boolean(d.ok), error: d.ok ? null : d.description };
    } catch (e) { return { success: false, error: redactToken(e.message) }; }
  }));
  const delivered = results.filter((r) => r.success).length;
  await logTelegramAlert({ eventType: 'TEST_MESSAGE', reason: `Test by ${actorName}`, delivered, failed: results.length - delivered,
    error: results.find((r) => r.error)?.error, isTest: true });
  return { success: delivered > 0, delivered, total: results.length, error: results.find((r) => r.error)?.error || null };
}

/**
 * Escapes text for Telegram HTML mode
 */
function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// ---- Outbound alert guard (in-memory) ----
// The same alert (same event, employee and code) repeated within a few seconds is delivered once, and the
// bot sends at most TELEGRAM_MAX_ALERTS_PER_HOUR alerts per hour, so no request loop can flood admin chats
// or get the bot rate-limited by Telegram. Real security events are a handful per day.
const TELEGRAM_MAX_ALERTS_PER_HOUR = Number(process.env.TELEGRAM_MAX_ALERTS_PER_HOUR) || 200;
const TELEGRAM_DEDUPE_MS = 20 * 1000;
const recentAlerts = new Map(); // signature -> sentAt
let alertTimes = [];
function telegramAlertGate({ eventType, employeeId, employeeEmail, overrideCode, reason }) {
  const now = Date.now();
  alertTimes = alertTimes.filter((t) => now - t < 60 * 60 * 1000);
  for (const [k, t] of recentAlerts) if (now - t > TELEGRAM_DEDUPE_MS) recentAlerts.delete(k);
  const sig = [eventType, employeeId, employeeEmail, overrideCode, String(reason || '').slice(0, 200)].join('|');
  if (recentAlerts.has(sig)) return { reason: 'identical alert sent seconds ago', result: { success: true, deduplicated: true, results: [] } };
  if (alertTimes.length >= TELEGRAM_MAX_ALERTS_PER_HOUR) {
    return { reason: `hourly cap of ${TELEGRAM_MAX_ALERTS_PER_HOUR} alerts reached`, result: { success: false, reason: 'Rate limited', results: [] } };
  }
  recentAlerts.set(sig, now);
  alertTimes.push(now);
  return null;
}

/**
 * Dispatches simultaneous direct Telegram messages to all Admin/HR Chat IDs
 */
export async function sendTelegramSecurityAlert({
  employeeName,
  employeeEmail,
  employeeId,
  employeeRole,
  eventType,
  reason,
  overrideCode,
  clientIp,
  clientDevice,
  coords
}) {
  const config = getTelegramConfig();

  if (!config.isConfigured) {
    console.warn('⚠️ [TELEGRAM SERVICE]: No bot token or admin chat IDs configured in environment variables.');
    await logTelegramAlert({ employeeName, employeeEmail, employeeId, eventType, reason, overrideCode, error: 'Configuration missing' });
    return { success: false, reason: 'Configuration missing' };
  }

  const gate = telegramAlertGate({ eventType, employeeId, employeeEmail, overrideCode, reason });
  if (gate) {
    console.warn(`⚠️ [TELEGRAM THROTTLED]: ${gate.reason}`);
    if (!gate.result.deduplicated) {
      await logTelegramAlert({ employeeName, employeeEmail, employeeId, eventType, reason, overrideCode, error: 'Throttled: ' + gate.reason });
    }
    return gate.result;
  }

  const timestamp = new Date().toLocaleString('en-US', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'medium'
  });

  const codeBlock = overrideCode ? `
🔑 <b>AUTO-GENERATED OVERRIDE CODE:</b>
👉 <code>${escapeHtml(overrideCode)}</code> 👈
<i>(Single-use code. Share this 4-digit code with the employee to authorize this security exception)</i>
` : `
ℹ️ <i>Biometric Face ID verification is required on device before a security code is generated.</i>
`;

  const formattedHtml = `🚨 <b>SHM TECHNOLOGIES LLP - SECURITY ALERT</b>
━━━━━━━━━━━━━━━━━━━━
👤 <b>Employee:</b> ${escapeHtml(employeeName || 'Staff Member')}
📧 <b>Email:</b> <code>${escapeHtml(employeeEmail || 'N/A')}</code>
🆔 <b>ID:</b> <code>${escapeHtml(employeeId || 'N/A')}</code> (${escapeHtml(employeeRole || 'Staff')})

⚠️ <b>Event:</b> <b>${escapeHtml(eventType || 'SECURITY_POLICY_VIOLATION')}</b>
📋 <b>Details:</b> ${escapeHtml(reason || 'Security Event Triggered')}
🌐 <b>IP Address:</b> <code>${escapeHtml(clientIp || 'Unknown')}</code>
💻 <b>Device ID:</b> <code>${escapeHtml(clientDevice ? String(clientDevice).slice(0, 16) + '...' : 'Unknown')}</code>
${coords ? `📍 <b>Location:</b> <code>${escapeHtml(coords)}</code>\n` : ''}${codeBlock}━━━━━━━━━━━━━━━━━━━━
🕒 <i>${escapeHtml(timestamp)}</i>`;

  console.log('====================================================');
  console.log('📱 [TELEGRAM ALERT DISPATCH TRIGGERED]');
  console.log(`Recipients: ${config.chatIds.length} chat(s) · event ${eventType || 'SECURITY_POLICY_VIOLATION'} · ${overrideCode ? 'includes override code' : 'informational'}`); // never log the code itself
  console.log('----------------------------------------------------');

  const dispatchPromises = config.chatIds.map(async (chatId) => {
    try {
      const url = `https://api.telegram.org/bot${config.token}/sendMessage`;
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: formattedHtml,
          parse_mode: 'HTML'
        }),
        signal: AbortSignal.timeout(10000)
      });

      const data = await response.json();
      if (data.ok) {
        console.log(`✅ [TELEGRAM SENT SUCCESSFUL]: ChatId=${chatId}, MsgId=${data.result.message_id}`);
        return { chatId, success: true, messageId: data.result.message_id };
      } else {
        console.warn(`⚠️ [TELEGRAM API REJECTED]: ChatId=${chatId}, Error=${data.description}`);
        return { chatId, success: false, error: data.description };
      }
    } catch (err) {
      const safeMsg = redactToken(err.message);
      console.warn(`⚠️ [TELEGRAM NETWORK ERROR]: ChatId=${chatId}, Error=${safeMsg}`);
      return { chatId, success: false, error: safeMsg };
    }
  });

  const results = await Promise.all(dispatchPromises);
  console.log('====================================================');
  const delivered = results.filter((r) => r.success).length;
  await logTelegramAlert({ employeeName, employeeEmail, employeeId, eventType, reason, overrideCode,
    delivered, failed: results.length - delivered, error: results.find((r) => !r.success)?.error });
  return { success: results.some(r => r.success), results };
}
