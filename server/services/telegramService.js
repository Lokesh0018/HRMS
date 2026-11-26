import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import fetch from 'node-fetch';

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
    '1223001064'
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

/**
 * Verifies Telegram Bot connectivity safely without exposing tokens
 */
export async function verifyTelegramService() {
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
      error: err.message
    };
  }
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
    return { success: false, reason: 'Configuration missing' };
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
💻 <b>Device ID:</b> <code>${escapeHtml(clientDevice ? clientDevice.slice(0, 16) + '...' : 'Unknown')}</code>
${coords ? `📍 <b>Location:</b> <code>${escapeHtml(coords)}</code>\n` : ''}${codeBlock}━━━━━━━━━━━━━━━━━━━━
🕒 <i>${escapeHtml(timestamp)}</i>`;

  console.log('====================================================');
  console.log('📱 [TELEGRAM ALERT DISPATCH TRIGGERED]');
  console.log(`Recipients: ${config.chatIds.join(', ')}`);
  console.log(`Override Code: ${overrideCode || 'None (Informational Alert)'}`);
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
      console.warn(`⚠️ [TELEGRAM NETWORK ERROR]: ChatId=${chatId}, Error=${err.message}`);
      return { chatId, success: false, error: err.message };
    }
  });

  const results = await Promise.all(dispatchPromises);
  console.log('====================================================');
  return { success: results.some(r => r.success), results };
}
