import nodemailer from 'nodemailer';
import crypto from 'crypto';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import pool from '../config/db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load environment variables from server/.env or root .env
dotenv.config({ path: path.join(__dirname, '..', '.env') });
dotenv.config({ path: path.join(__dirname, '..', '..', '.env') });

/**
 * Resolves active Admin & HR recipient email addresses from DB and optional ENV overrides,
 * strictly excluding the requesting user's email address and ID.
 *
 * @param {Object} options
 * @param {string[]} [options.roles=['Admin', 'HR']]
 * @param {string} [options.excludeUserId]
 * @param {string} [options.excludeEmail]
 * @returns {Promise<string[]>} List of unique valid email addresses
 */
export async function getAdminHrNotificationRecipients({ roles = ['Admin', 'HR'], excludeUserId = null, excludeEmail = null } = {}) {
  const recipients = new Set();

  // 1. Check explicit environment configuration if set (e.g. ADMIN_NOTIFICATION_EMAILS)
  const envEmails = (process.env.ADMIN_NOTIFICATION_EMAILS || process.env.HR_NOTIFICATION_EMAILS || process.env.ADMIN_EMAILS || '')
    .split(',')
    .map(e => e.trim().toLowerCase())
    .filter(e => e && e.includes('@'));

  for (const email of envEmails) {
    recipients.add(email);
  }

  // 2. Query active Admin & HR users from database
  try {
    const placeholders = roles.map(() => '?').join(', ');
    const [adminRows] = await pool.query(
      `SELECT id, email, role FROM users WHERE role IN (${placeholders}) AND status = 'Active'`,
      roles
    );

    for (const user of adminRows) {
      if (user.email && user.email.includes('@')) {
        recipients.add(user.email.trim().toLowerCase());
      }
    }
  } catch (err) {
    console.error('⚠️ [RECIPIENT RESOLUTION ERROR]: Failed to query Admin/HR recipients from DB:', err.message);
  }

  // 3. Strictly exclude requesting employee's email if provided
  if (excludeEmail) {
    recipients.delete(excludeEmail.trim().toLowerCase());
  }

  // 4. Strictly exclude requesting user by ID if provided
  if (excludeUserId) {
    try {
      const [uRows] = await pool.query('SELECT email FROM users WHERE id = ?', [excludeUserId]);
      if (uRows.length > 0 && uRows[0].email) {
        recipients.delete(uRows[0].email.trim().toLowerCase());
      }
    } catch { /* best-effort; failure is non-fatal */ }
  }

  return Array.from(recipients);
}

/**
 * Resolves current SMTP configuration with multiple production fallback variable names
 */
export function getSmtpConfig() {
  const host = process.env.SMTP_HOST || process.env.MAIL_HOST || process.env.EMAIL_HOST || 'smtp.gmail.com';
  const port = parseInt(process.env.SMTP_PORT || process.env.MAIL_PORT || process.env.EMAIL_PORT || '587', 10);
  // Values pasted into a hosting panel often keep their quotes ("abcd efgh ..."), which Gmail rejects as bad credentials
  const unquote = (v) => String(v || '').trim().replace(/^"(.*)"$|^'(.*)'$/, '$1$2');
  const user = unquote(process.env.SMTP_USER || process.env.MAIL_USER || process.env.EMAIL_USER || process.env.SMTP_USERNAME || '').trim();
  const pass = unquote(process.env.SMTP_PASS || process.env.SMTP_PASSWORD || process.env.MAIL_PASS || process.env.EMAIL_PASS || process.env.EMAIL_PASSWORD || '').replace(/\s+/g, '');
  const secure = process.env.SMTP_SECURE === 'true' || port === 465;
  const fromName = process.env.SMTP_FROM_NAME || process.env.MAIL_FROM_NAME || 'Shm Technologies LLP';
  let fromHeader = process.env.MAIL_FROM || process.env.SMTP_FROM || process.env.EMAIL_FROM;
  if (!fromHeader || !fromHeader.includes('@')) {
    fromHeader = `"${fromName}" <${user}>`;
  } else if (!fromHeader.includes('<') && !fromHeader.includes('"')) {
    fromHeader = `"${fromName}" <${fromHeader}>`;
  }

  return {
    host,
    port,
    user,
    pass,
    secure,
    fromName,
    fromEmail: user,
    fromHeader,
    isConfigured: Boolean(user && pass)
  };
}

/**
 * Creates or retrieves a production-ready nodemailer transporter
 */
export function getTransporter() {
  const config = getSmtpConfig();

  if (config.isConfigured) {
    const isGmail = config.host.toLowerCase().includes('gmail');
    const transportOptions = isGmail
      ? {
          service: 'gmail',
          auth: {
            user: config.user,
            pass: config.pass
          },
          tls: {
            rejectUnauthorized: false
          }
        }
      : {
          host: config.host,
          port: config.port,
          secure: config.secure,
          auth: {
            user: config.user,
            pass: config.pass
          },
          tls: {
            rejectUnauthorized: false
          },
          connectionTimeout: 15000
        };

    return nodemailer.createTransport(transportOptions);
  }

  // Safe fallback logger when no SMTP credentials exist
  return nodemailer.createTransport({
    streamTransport: true,
    newline: 'windows',
    buffer: true
  });
}

/**
 * Verifies SMTP connection safely without exposing secrets
 */
// Verification opens a fresh SMTP connection + AUTH. It is reachable from the public health endpoint, so cache
// the result briefly: repeated calls must not hammer the mail server (and risk the account being blocked).
const VERIFY_CACHE_MS = 60 * 1000;
let verifyCache = null; // { at, promise }
export function verifyEmailService() {
  const now = Date.now();
  if (verifyCache && now - verifyCache.at < VERIFY_CACHE_MS) return verifyCache.promise;
  const promise = verifyEmailServiceUncached();
  verifyCache = { at: now, promise };
  return promise;
}

async function verifyEmailServiceUncached() {
  const config = getSmtpConfig();
  if (!config.isConfigured) {
    return {
      configured: false,
      host: config.host,
      port: config.port,
      reason: 'SMTP user or password environment variables missing'
    };
  }

  try {
    const transporter = getTransporter();
    await transporter.verify();
    return {
      configured: true,
      verified: true,
      host: config.host,
      port: config.port,
      secure: config.secure
    };
  } catch (err) {
    return {
      configured: true,
      verified: false,
      host: config.host,
      port: config.port,
      error: err.message
    };
  }
}

// ---- Outbound email guard (in-memory; resets on restart) ----
// Limits are far above what a 50-200 person company sends, so they only bite during abuse.
const EMAIL_MAX_PER_RECIPIENT_PER_HOUR = Number(process.env.EMAIL_MAX_PER_RECIPIENT_PER_HOUR) || 200;
const EMAIL_MAX_PER_HOUR = Number(process.env.EMAIL_MAX_PER_HOUR) || 2000;
const EMAIL_DEDUPE_MS = 20 * 1000; // below the 30 s resend cooldown, so a deliberate resend still goes out
const HOUR_MS = 60 * 60 * 1000;
const recipientSends = new Map(); // address -> timestamps[] (last hour)
const recentMessages = new Map(); // hash(to|subject|body) -> sentAt
let globalSends = []; // timestamps (last hour)

function pruneEmailGuard(now) {
  globalSends = globalSends.filter((t) => now - t < HOUR_MS);
  for (const [addr, list] of recipientSends) {
    const kept = list.filter((t) => now - t < HOUR_MS);
    if (kept.length) recipientSends.set(addr, kept); else recipientSends.delete(addr);
  }
  for (const [k, t] of recentMessages) if (now - t > EMAIL_DEDUPE_MS) recentMessages.delete(k);
}

function applyOutboundEmailGuard(to, subject, html, text) {
  const now = Date.now();
  pruneEmailGuard(now);
  const list = (Array.isArray(to) ? to : String(to || '').split(','))
    .map((a) => String(a || '').trim())
    .filter(Boolean);

  const digest = crypto.createHash('sha256')
    .update(`${list.map((a) => a.toLowerCase()).sort().join(',')}|${subject}|${html || text || ''}`)
    .digest('hex');
  if (recentMessages.has(digest)) {
    return { skip: true, reason: 'identical message sent seconds ago', result: { success: true, deduplicated: true, subject } };
  }
  if (globalSends.length >= EMAIL_MAX_PER_HOUR) {
    return { skip: true, reason: `hourly cap of ${EMAIL_MAX_PER_HOUR} emails reached`, result: { success: false, error: 'Email sending is temporarily rate-limited.' } };
  }
  const allowed = list.filter((addr) => (recipientSends.get(addr.toLowerCase())?.length || 0) < EMAIL_MAX_PER_RECIPIENT_PER_HOUR);
  if (!allowed.length) {
    return { skip: true, reason: 'all recipients reached their hourly cap', result: { success: false, error: 'Email sending is temporarily rate-limited for this recipient.' } };
  }
  recentMessages.set(digest, now);
  globalSends.push(now);
  for (const addr of allowed) {
    const key = addr.toLowerCase();
    const arr = recipientSends.get(key) || [];
    arr.push(now);
    recipientSends.set(key, arr);
  }
  return { skip: false, to: Array.isArray(to) ? allowed : allowed.join(', ') };
}

/**
 * Generic Mail Dispatcher with strict error propagation and logging
 */
export async function sendEmail({ to, subject, html, text }) {
  const config = getSmtpConfig();
  console.log('====================================================');
  console.log(`📨 [SMTP DISPATCH TRIGGERED]`);
  console.log(`From:    ${config.fromHeader}`);
  console.log(`To:      ${to}`);
  console.log(`Subject: ${subject}`);
  console.log(`Host:    ${config.host}:${config.port} (secure: ${config.secure})`);
  console.log('----------------------------------------------------');

  if (!config.isConfigured) {
    console.warn('⚠️ [SMTP NOT CONFIGURED]: Missing SMTP_USER / SMTP_PASS in environment variables.');
    console.log('====================================================');
    return { 
      success: false, 
      error: 'SMTP credentials not configured in environment variables.' 
    };
  }

  // Outbound abuse guard (all callers go through here): drop exact duplicates sent moments ago and cap how many
  // messages any one inbox — and the server as a whole — can be sent per hour, whatever route triggered them.
  const gate = applyOutboundEmailGuard(to, subject, html, text);
  if (gate.skip) {
    console.warn(`⚠️ [SMTP THROTTLED]: ${gate.reason}`);
    console.log('====================================================');
    return gate.result;
  }
  to = gate.to;

  try {
    const transporter = getTransporter();
    const info = await transporter.sendMail({
      from: config.fromHeader,
      to,
      // Subjects interpolate user-entered names: never allow header line breaks (defence in depth;
      // nodemailer also folds/encodes header values)
      subject: String(subject ?? '').replace(/[\r\n]+/g, ' '),
      text: text || (html ? html.replace(/<[^>]*>?/gm, '') : ''),
      html
    });

    console.log(`✅ [SMTP SENT SUCCESSFUL]: MessageId=${info.messageId || 'ok'}`);
    console.log('====================================================');
    return { success: true, messageId: info.messageId || 'ok', subject };
  } catch (err) {
    console.error(`❌ [SMTP DISPATCH FAILED]: ${err.message}`);
    console.log('====================================================');
    return { success: false, error: err.message };
  }
}

/**
 * Safely escapes HTML special characters to prevent HTML/XSS injection in emails
 */
export function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Helper to resolve dynamic portal URL for email links
 */
function getPortalUrl() {
  return process.env.CLIENT_URL || process.env.PORTAL_URL || 'http://localhost:5173';
}

/**
 * 1. Onboarding Employee Temporary Credentials Email
 */
export async function sendOnboardingEmail({ toEmail, fullName, username, tempPassword, portalUrl }) {
  const loginLink = portalUrl ? `${portalUrl}/auth` : `${getPortalUrl()}/auth`;
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden;">
      <div style="background: linear-gradient(135deg, #0284c7, #2563eb); padding: 32px; text-align: center; color: #ffffff;">
        <h1 style="margin: 0; font-size: 24px; font-weight: 800; letter-spacing: -0.5px;">Shm Technologies</h1>
        <p style="margin: 6px 0 0; font-size: 13px; opacity: 0.9; text-transform: uppercase; letter-spacing: 2px;">Employee Portal Access</p>
      </div>
      <div style="padding: 32px; color: #1e293b; line-height: 1.6;">
        <h2 style="font-size: 18px; margin-top: 0; color: #0f172a;">Welcome to the Team, ${escapeHtml(fullName)}!</h2>
        <p style="font-size: 14px; color: #475569;">
          Your official employee profile has been activated on the Shm Technologies Portal. Please use your credentials below to log in:
        </p>
        <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 12px; padding: 20px; margin: 24px 0;">
          <p style="margin: 0 0 10px; font-size: 13px;"><strong>Username / Email:</strong> <span style="font-family: monospace; color: #0284c7;">${escapeHtml(username)}</span></p>
          <p style="margin: 0; font-size: 13px;"><strong>Temporary Password:</strong> <span style="font-family: monospace; background: #e0f2fe; padding: 4px 8px; border-radius: 6px; color: #0369a1; font-weight: bold;">${escapeHtml(tempPassword)}</span></p>
        </div>
        <p style="font-size: 13px; color: #64748b;">
          ⚠️ <em>On initial login, you will be prompted to set your permanent password and permanently bind your authorized device.</em>
        </p>
        <div style="text-align: center; margin: 30px 0;">
          <a href="${escapeHtml(loginLink)}" style="background: #2563eb; color: #ffffff; text-decoration: none; padding: 14px 32px; border-radius: 10px; font-size: 14px; font-weight: bold; display: inline-block;">Access Employee Portal</a>
        </div>
        <hr style="border: none; border-top: 1px solid #f1f5f9; margin: 24px 0;" />
        <p style="font-size: 11px; color: #94a3b8; text-align: center; margin: 0;">
          &copy; ${new Date().getFullYear()} Shm Technologies Ltd. • Automated Security Dispatcher
        </p>
      </div>
    </div>
  `;

  return sendEmail({
    to: toEmail,
    subject: `🔐 Your Shm Technologies Account Credentials & Onboarding Access`,
    html
  });
}

/**
 * 1b. Admin/HR Onboarding Success Notification Email
 */
export async function sendAdminOnboardingNotificationEmail({
  recipientEmails,
  employeeName,
  employeeId,
  role,
  onboardedDate,
  onboardedTime
}) {
  const to = Array.isArray(recipientEmails) ? recipientEmails.filter(Boolean).join(', ') : recipientEmails;
  if (!to) return { success: false, reason: 'No recipients' };

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.05);">
      <div style="background: linear-gradient(135deg, #059669, #10b981); padding: 28px; text-align: center; color: #ffffff;">
        <h1 style="margin: 0; font-size: 22px; font-weight: 800; letter-spacing: -0.5px;">Personnel Successfully Onboarded</h1>
        <p style="margin: 4px 0 0; font-size: 12px; color: #d1fae5; text-transform: uppercase; letter-spacing: 1.5px;">Shm Technologies Administration</p>
      </div>
      <div style="padding: 30px; color: #1e293b; line-height: 1.6;">
        <p style="font-size: 14px; color: #334155; margin-top: 0;">Hello <strong>Admin / HR Team</strong>,</p>
        <p style="font-size: 14px; color: #475569;">
          <strong>${escapeHtml(employeeName)}</strong> has been successfully onboarded as <strong>${escapeHtml(role)}</strong> on <strong>${escapeHtml(onboardedDate)}</strong> at <strong>${escapeHtml(onboardedTime)}</strong>.
        </p>
        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 18px; margin: 20px 0;">
          <table style="width: 100%; font-size: 13px; color: #334155; border-collapse: collapse;">
            <tr>
              <td style="padding: 6px 0; font-weight: bold; width: 140px; color: #64748b;">Personnel Name:</td>
              <td style="padding: 6px 0; font-weight: 600;">${escapeHtml(employeeName)}</td>
            </tr>
            ${employeeId ? `<tr>
              <td style="padding: 6px 0; font-weight: bold; color: #64748b;">Employee ID:</td>
              <td style="padding: 6px 0; font-family: monospace; font-weight: 600; color: #0284c7;">${escapeHtml(employeeId)}</td>
            </tr>` : ''}
            <tr>
              <td style="padding: 6px 0; font-weight: bold; color: #64748b;">Assigned Role:</td>
              <td style="padding: 6px 0; font-weight: 600;">${escapeHtml(role)}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-weight: bold; color: #64748b;">Onboarded Date:</td>
              <td style="padding: 6px 0;">${escapeHtml(onboardedDate)}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-weight: bold; color: #64748b;">Onboarded Time:</td>
              <td style="padding: 6px 0;">${escapeHtml(onboardedTime)}</td>
            </tr>
          </table>
        </div>
        <p style="font-size: 13px; color: #64748b;">
          Initial login credentials have been dispatched directly to the employee's email.
        </p>
        <hr style="border: none; border-top: 1px solid #f1f5f9; margin: 24px 0;" />
        <p style="font-size: 11px; color: #94a3b8; text-align: center; margin: 0;">
          &copy; ${new Date().getFullYear()} Shm Technologies Ltd. • Automated Administration Notification
        </p>
      </div>
    </div>
  `;

  return sendEmail({
    to,
    subject: `✅ Onboarding Success: ${employeeName} (${role})`,
    html,
    text: `Employee ${employeeName} has been successfully onboarded as ${role}${employeeId ? ` (ID: ${employeeId})` : ''} on ${onboardedDate} at ${onboardedTime}.`
  });
}

/**
 * 2. Task Assigned Notification Email
 */
export async function sendTaskAssignedEmail({ toEmail, employeeName, taskTitle }) {
  const portalUrl = getPortalUrl();
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.05);">
      <div style="background: linear-gradient(135deg, #0284c7, #2563eb); padding: 28px; text-align: center; color: #ffffff;">
        <h1 style="margin: 0; font-size: 22px; font-weight: 800;">New Task Assigned</h1>
        <p style="margin: 4px 0 0; font-size: 12px; color: #e0f2fe; text-transform: uppercase; letter-spacing: 1.5px;">Shm Technologies Portal</p>
      </div>
      <div style="padding: 30px; color: #1e293b; line-height: 1.6;">
        <p style="font-size: 14px; color: #334155; margin-top: 0;">Hello <strong>${escapeHtml(employeeName || 'Team Member')}</strong>,</p>
        <p style="font-size: 14px; color: #475569;">
          You have been assigned a new task: <strong>${escapeHtml(taskTitle || 'Assigned Task')}</strong>. Please login to the portal to view the task details and complete it.
        </p>
        <div style="text-align: center; margin: 28px 0 10px;">
          <a href="${portalUrl}/tasks" style="background: #2563eb; color: #ffffff; text-decoration: none; padding: 12px 28px; border-radius: 10px; font-size: 13px; font-weight: bold; display: inline-block;">View Task in Portal</a>
        </div>
        <hr style="border: none; border-top: 1px solid #f1f5f9; margin: 24px 0;" />
        <p style="font-size: 11px; color: #94a3b8; text-align: center; margin: 0;">
          &copy; ${new Date().getFullYear()} Shm Technologies Ltd. • Automated Workflow System
        </p>
      </div>
    </div>
  `;

  return sendEmail({
    to: toEmail,
    subject: `New Task Assigned: ${taskTitle || 'Task Update'}`,
    html,
    text: `Hello ${employeeName || 'Team Member'},\n\nYou have been assigned a new task: ${taskTitle || 'Assigned Task'}. Please login to the portal to view details.\n\nPortal: ${portalUrl}/tasks`
  });
}

/**
 * 3. Task Report Submitted Email (To Admins / HR)
 */
export async function sendReportSubmittedEmail({ recipientEmails, employeeName, employeeId, taskTitle }) {
  const portalUrl = getPortalUrl();
  const to = Array.isArray(recipientEmails) ? recipientEmails.join(', ') : recipientEmails;
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.05);">
      <div style="background: linear-gradient(135deg, #047857, #10b981); padding: 28px; text-align: center; color: #ffffff;">
        <h1 style="margin: 0; font-size: 22px; font-weight: 800;">Task Deliverable Submitted</h1>
        <p style="margin: 4px 0 0; font-size: 12px; color: #d1fae5; text-transform: uppercase; letter-spacing: 1.5px;">Deliverable Under Review</p>
      </div>
      <div style="padding: 30px; color: #1e293b; line-height: 1.6;">
        <p style="font-size: 14px; color: #334155; margin-top: 0;">Dear HR / Management,</p>
        <p style="font-size: 14px; color: #475569;">
          <strong>${escapeHtml(employeeName)}</strong> (${escapeHtml(employeeId || 'Staff')}) has submitted a task deliverable report for <strong>${escapeHtml(taskTitle || 'Assigned Task')}</strong>. Please login to the portal to review and evaluate the report.
        </p>
        <div style="text-align: center; margin: 28px 0 10px;">
          <a href="${portalUrl}/admin/tasks" style="background: #059669; color: #ffffff; text-decoration: none; padding: 12px 28px; border-radius: 10px; font-size: 13px; font-weight: bold; display: inline-block;">Review in Task Manager</a>
        </div>
        <hr style="border: none; border-top: 1px solid #f1f5f9; margin: 24px 0;" />
        <p style="font-size: 11px; color: #94a3b8; text-align: center; margin: 0;">
          &copy; ${new Date().getFullYear()} Shm Technologies Ltd. • Automated Workflow System
        </p>
      </div>
    </div>
  `;

  return sendEmail({
    to,
    subject: `Task Report Submitted - ${employeeName}`,
    html,
    text: `Dear HR / Management,\n\n${employeeName} has submitted a task deliverable report for ${taskTitle || 'Assigned Task'}. Please login to the portal to review it.\n\nPortal: ${portalUrl}/admin/tasks`
  });
}

/**
 * 4. Payslip Generated Notification Email
 */
export async function sendPayslipGeneratedEmail({ toEmail, employeeName, monthYear }) {
  const portalUrl = getPortalUrl();
  const displayMonthYear = monthYear || new Date().toLocaleString('default', { month: 'long', year: 'numeric' });
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.05);">
      <div style="background: linear-gradient(135deg, #1e3a8a, #3b82f6); padding: 28px; text-align: center; color: #ffffff;">
        <h1 style="margin: 0; font-size: 22px; font-weight: 800;">Payslip Generated</h1>
        <p style="margin: 4px 0 0; font-size: 12px; color: #93c5fd; text-transform: uppercase; letter-spacing: 1.5px;">${escapeHtml(displayMonthYear)}</p>
      </div>
      <div style="padding: 30px; color: #1e293b; line-height: 1.6;">
        <p style="font-size: 14px; color: #334155; margin-top: 0;">Dear <strong>${escapeHtml(employeeName || 'Team Member')}</strong>,</p>
        <p style="font-size: 14px; color: #475569;">
          Your payslip for <strong>${escapeHtml(displayMonthYear)}</strong> has been generated. Please login to the portal to view and download your payslip.
        </p>
        <div style="text-align: center; margin: 28px 0 10px;">
          <a href="${portalUrl}/pay" style="background: #2563eb; color: #ffffff; text-decoration: none; padding: 12px 28px; border-radius: 10px; font-size: 13px; font-weight: bold; display: inline-block;">View & Download Payslip</a>
        </div>
        <hr style="border: none; border-top: 1px solid #f1f5f9; margin: 24px 0;" />
        <p style="font-size: 11px; color: #94a3b8; text-align: center; margin: 0;">
          &copy; ${new Date().getFullYear()} Shm Technologies Ltd. • Automated Payroll System
        </p>
      </div>
    </div>
  `;

  return sendEmail({
    to: toEmail,
    subject: `Payslip Generated - ${displayMonthYear}`,
    html,
    text: `Dear ${employeeName || 'Team Member'},\n\nYour payslip for ${displayMonthYear} has been generated. Please login to the portal to view and download your payslip.\n\nPortal: ${portalUrl}/pay`
  });
}

/**
 * 5. Security Incident Alert Email (To Admins / HR)
 */
export async function sendSecurityAlertEmail({ recipientEmails, toEmail, employeeName, employeeId, employeeRole, eventType, reason, clientIp, clientDevice, coords }) {
  const portalUrl = getPortalUrl();
  const rawTo = recipientEmails || toEmail;
  const to = Array.isArray(rawTo) ? rawTo.filter(Boolean).join(', ') : rawTo;
  if (!to) {
    console.warn('⚠️ [SECURITY EMAIL WARNING]: No recipient emails provided for Admin/HR alert.');
    return { success: false, reason: 'No recipients' };
  }
  
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #fca5a5; border-radius: 16px; overflow: hidden; box-shadow: 0 10px 25px rgba(239,68,68,0.1);">
      <div style="background: linear-gradient(135deg, #991b1b, #dc2626); padding: 28px; text-align: center; color: #ffffff;">
        <h1 style="margin: 0; font-size: 22px; font-weight: 800; letter-spacing: -0.5px;">🚨 SECURITY VIOLATION ALERT</h1>
        <p style="margin: 4px 0 0; font-size: 12px; color: #fecaca; text-transform: uppercase; letter-spacing: 2px;">${escapeHtml(eventType || 'INCIDENT TRIGGERED')}</p>
      </div>
      <div style="padding: 30px; color: #1e293b; line-height: 1.6;">
        <p style="font-size: 14px; color: #334155; margin-top: 0;">Attention <strong>HR & System Administrator</strong>,</p>
        <p style="font-size: 14px; color: #475569;">
          A high-priority security policy violation occurred. The affected employee account has been <strong>LOCKED</strong> and their dashboard frozen until authorized by 4-digit override code.
        </p>

        <div style="background: #fef2f2; border: 1px solid #fecaca; border-radius: 12px; padding: 20px; margin: 20px 0;">
          <h3 style="margin: 0 0 12px; font-size: 15px; color: #991b1b;">Incident Summary:</h3>
          <div style="font-size: 13px; margin-bottom: 6px;">
            <strong style="color: #475569;">Personnel:</strong> <span style="color: #0f172a;">${escapeHtml(employeeName)} (${escapeHtml(employeeId || 'ID Pending')} • ${escapeHtml(employeeRole || 'Staff')})</span>
          </div>
          <div style="font-size: 13px; margin-bottom: 6px;">
            <strong style="color: #475569;">Violation Reason:</strong> <span style="color: #dc2626; font-weight: bold;">${escapeHtml(reason)}</span>
          </div>
          ${coords ? `<div style="font-size: 13px; margin-bottom: 6px;"><strong style="color: #475569;">GPS Coordinates:</strong> <span style="font-family: monospace; color: #0f172a;">${escapeHtml(coords)}</span></div>` : ''}
          <div style="font-size: 12px; color: #64748b; font-family: monospace; margin-top: 10px; border-top: 1px dashed #fca5a5; padding-top: 8px;">
            IP Address: ${escapeHtml(clientIp || 'Unknown')} • Device Fingerprint: ${escapeHtml(clientDevice ? clientDevice.slice(0, 16) + '...' : 'Unknown')}
          </div>
        </div>

        <p style="font-size: 13px; color: #64748b;">
          To verify this personnel's identity, rebind hardware (e.g. repaired laptop), or issue a 4-digit manual override code, navigate to the Security Management console.
        </p>

        <div style="text-align: center; margin: 28px 0 10px;">
          <a href="${portalUrl}/admin/security" style="background: #dc2626; color: #ffffff; text-decoration: none; padding: 12px 28px; border-radius: 10px; font-size: 13px; font-weight: bold; display: inline-block;">Manage in Security Console</a>
        </div>
      </div>
    </div>
  `;

  return sendEmail({
    to,
    subject: `🚨 [SECURITY ALERT] ${eventType}: ${employeeName}`,
    html
  });
}

/**
 * 6. Forgot Password Reset Email
 */
export async function sendPasswordResetEmail({ 
  toEmail, 
  fullName, 
  employeeName, 
  resetToken, 
  resetLink, 
  resetUrl, 
  expiryMinutes = 15 
}) {
  const recipientName = fullName || employeeName || 'Team Member';
  
  // Resolve final URL safely
  let finalResetUrl = resetLink || resetUrl;
  if (!finalResetUrl && resetToken) {
    const portalUrl = getPortalUrl();
    finalResetUrl = `${portalUrl}/update-password?token=${encodeURIComponent(resetToken)}`;
  }

  if (!finalResetUrl || finalResetUrl.includes('undefined')) {
    console.error('CRITICAL: Password reset URL resolution produced invalid token URL:', { finalResetUrl: '[REDACTED]', hasResetToken: Boolean(resetToken) });
    throw new Error('Invalid password reset token or URL generated.');
  }

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; box-shadow: 0 10px 25px rgba(0,0,0,0.05);">
      <div style="background: linear-gradient(135deg, #0284c7, #2563eb); padding: 32px; text-align: center; color: #ffffff;">
        <h1 style="margin: 0; font-size: 24px; font-weight: 800; letter-spacing: -0.5px;">Shm Technologies</h1>
        <p style="margin: 6px 0 0; font-size: 13px; opacity: 0.9; text-transform: uppercase; letter-spacing: 2px;">Password Recovery Dispatch</p>
      </div>
      <div style="padding: 32px; color: #1e293b; line-height: 1.6;">
        <h2 style="font-size: 18px; margin-top: 0; color: #0f172a;">Password Reset Request</h2>
        <p style="font-size: 14px; color: #475569;">
          Hello <strong>${escapeHtml(recipientName)}</strong>,
        </p>
        <p style="font-size: 14px; color: #475569;">
          We received a request to reset the password for your Shm Technologies account (<strong>${escapeHtml(toEmail)}</strong>). Click the secure button below to set your new password:
        </p>
        <div style="text-align: center; margin: 30px 0;">
          <a href="${escapeHtml(finalResetUrl)}" style="background: #2563eb; color: #ffffff; text-decoration: none; padding: 14px 32px; border-radius: 12px; font-size: 14px; font-weight: bold; display: inline-block; box-shadow: 0 4px 14px rgba(37, 99, 235, 0.4);">Reset My Password</a>
        </div>
        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; margin: 20px 0; font-size: 12px; color: #64748b;">
          <p style="margin: 0;">⏱️ <em>This reset link is valid for <strong>${escapeHtml(expiryMinutes)} minutes</strong> and is single-use. If you did not request this, you can safely ignore this email.</em></p>
        </div>
        <p style="font-size: 12px; color: #94a3b8; word-break: break-all;">
          Direct link: <a href="${escapeHtml(finalResetUrl)}" style="color: #2563eb;">${escapeHtml(finalResetUrl)}</a>
        </p>
        <hr style="border: none; border-top: 1px solid #f1f5f9; margin: 24px 0;" />
        <p style="font-size: 11px; color: #94a3b8; text-align: center; margin: 0;">
          &copy; ${new Date().getFullYear()} Shm Technologies Ltd. • Automated Security Dispatcher
        </p>
      </div>
    </div>
  `;

  return sendEmail({
    to: toEmail,
    subject: `🔑 [Password Reset] Reset your Shm Technologies password`,
    html,
    text: `Hello ${recipientName},\n\nWe received a request to reset your password. Open this link to set your new password:\n\n${finalResetUrl}\n\nThis link is valid for ${expiryMinutes} minutes.`
  });
}

/**
 * 6b. Password Reset One-Time Code Email
 */
export async function sendPasswordResetOtpEmail({ toEmail, fullName, otp, expiryMinutes = 10 }) {
  const recipientName = fullName || 'Team Member';
  const code = String(otp || '');
  if (!/^\d{6}$/.test(code)) {
    throw new Error('Invalid password reset code generated.');
  }
  const spaced = code.split('').map(d => `<span style="display:inline-block;width:44px;height:54px;line-height:54px;margin:0 3px;border:1px solid #DCE3EE;border-radius:10px;background:#F7F9FC;font-size:26px;font-weight:700;color:#0A1B3D;font-family:'SFMono-Regular',Consolas,monospace;">${d}</span>`).join('');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; background: #ffffff; border: 1px solid #E6ECF5; border-radius: 16px; overflow: hidden;">
      <div style="background: linear-gradient(160deg, #0B1E45 0%, #071431 60%, #050E22 100%); padding: 28px 32px; color: #ffffff;">
        <p style="margin: 0; font-size: 16px; font-weight: 700; letter-spacing: -0.2px;">SHM Technologies</p>
        <p style="margin: 4px 0 0; font-size: 12px; color: #9FB4D6;">HRMS Portal · Password reset</p>
      </div>
      <div style="padding: 32px; color: #0A1B3D; line-height: 1.6;">
        <p style="font-size: 15px; margin: 0 0 12px;">Hello <strong>${escapeHtml(recipientName)}</strong>,</p>
        <p style="font-size: 14px; color: #5B6B86; margin: 0 0 24px;">
          Use this verification code to reset the password for <strong style="color:#0A1B3D;">${escapeHtml(toEmail)}</strong>:
        </p>
        <div style="text-align: center; margin: 0 0 24px; white-space: nowrap;">${spaced}</div>
        <p style="font-size: 13px; color: #5B6B86; margin: 0 0 8px;">
          The code expires in <strong style="color:#0A1B3D;">${escapeHtml(expiryMinutes)} minutes</strong> and can only be used once.
        </p>
        <p style="font-size: 13px; color: #5B6B86; margin: 0;">
          Never share this code. SHM staff will never ask for it. If you didn't request a reset, you can ignore this email — your password stays the same.
        </p>
        <hr style="border: none; border-top: 1px solid #EDF1F7; margin: 28px 0 16px;" />
        <p style="font-size: 11px; color: #7C8AA5; text-align: center; margin: 0;">
          &copy; ${new Date().getFullYear()} SHM Technologies · Automated security message
        </p>
      </div>
    </div>
  `;

  return sendEmail({
    to: toEmail,
    subject: `${code} is your SHM password reset code`,
    html,
    text: `Hello ${recipientName},

Your SHM password reset code is ${code}.

It expires in ${expiryMinutes} minutes and can only be used once. If you didn't request this, ignore this email.`
  });
}

/**
 * 7. Birthday Celebration & Greetings Email
 */
export async function sendBirthdayGreetingEmail({ toEmail, employeeName, designation }) {
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #fed7aa; border-radius: 20px; overflow: hidden; box-shadow: 0 12px 30px rgba(249,115,22,0.12);">
      <div style="background: linear-gradient(135deg, #ea580c, #f97316, #fbbf24); padding: 36px 24px; text-align: center; color: #ffffff;">
        <div style="font-size: 42px; margin-bottom: 8px;">🎂🎉✨</div>
        <h1 style="margin: 0; font-size: 26px; font-weight: 900; letter-spacing: -0.5px;">Happy Birthday, ${escapeHtml(employeeName)}!</h1>
        <p style="margin: 6px 0 0; font-size: 13px; opacity: 0.95; text-transform: uppercase; letter-spacing: 2px;">From all of us at Shm Technologies</p>
      </div>
      <div style="padding: 32px; color: #1e293b; line-height: 1.7; text-align: center;">
        <h2 style="font-size: 18px; margin-top: 0; color: #0f172a;">Wishing you a fantastic day and an extraordinary year ahead!</h2>
        <p style="font-size: 14px; color: #475569; max-width: 480px; margin: 0 auto 20px;">
          Dear <strong>${escapeHtml(employeeName)}</strong> (${escapeHtml(designation || 'Valued Team Member')}), thank you for your incredible contributions, positive energy, and dedication to our mission. May your year be filled with success, good health, and joyful moments.
        </p>
        <div style="background: #fff7ed; border: 1px dashed #fdba74; border-radius: 14px; padding: 18px; margin: 24px auto; max-width: 440px;">
          <p style="margin: 0; font-size: 13px; color: #c2410c; font-weight: bold;">
            🎁 Enjoy your special day! Here's to another milestone year of excellence together.
          </p>
        </div>
        <hr style="border: none; border-top: 1px solid #f1f5f9; margin: 24px 0;" />
        <p style="font-size: 11px; color: #94a3b8; margin: 0;">
          &copy; ${new Date().getFullYear()} Shm Technologies Ltd. • Automated Employee Engagement System
        </p>
      </div>
    </div>
  `;

  return sendEmail({
    to: toEmail,
    subject: `🎂 [Happy Birthday!] Warm Wishes from Shm Technologies, ${employeeName}! 🎉`,
    html
  });
}

/**
 * 8. Leave Request Submitted Notification (To HR / Admin)
 */
export async function sendLeaveRequestSubmittedEmail({ recipientEmails, employeeName, employeeId }) {
  const portalUrl = getPortalUrl();
  const to = Array.isArray(recipientEmails) ? recipientEmails.filter(Boolean).join(', ') : recipientEmails;
  if (!to) {
    console.warn('⚠️ [LEAVE EMAIL WARNING]: No recipient emails provided for Admin/HR alert.');
    return { success: false, reason: 'No recipients' };
  }
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.05);">
      <div style="background: linear-gradient(135deg, #0284c7, #2563eb); padding: 28px; text-align: center; color: #ffffff;">
        <h1 style="margin: 0; font-size: 22px; font-weight: 800;">New Leave Request</h1>
        <p style="margin: 4px 0 0; font-size: 12px; color: #e0f2fe; text-transform: uppercase; letter-spacing: 1.5px;">Requests Management</p>
      </div>
      <div style="padding: 30px; color: #1e293b; line-height: 1.6;">
        <p style="font-size: 14px; color: #334155; margin-top: 0;">Dear HR / Management,</p>
        <p style="font-size: 14px; color: #475569;">
          A new leave request has been submitted by <strong>${escapeHtml(employeeName)}</strong> (${escapeHtml(employeeId || 'Staff')}). Please login to the portal to review and take action.
        </p>
        <div style="text-align: center; margin: 28px 0 10px;">
          <a href="${portalUrl}/admin/requests" style="background: #2563eb; color: #ffffff; text-decoration: none; padding: 12px 28px; border-radius: 10px; font-size: 13px; font-weight: bold; display: inline-block;">Review in Requests Portal</a>
        </div>
        <hr style="border: none; border-top: 1px solid #f1f5f9; margin: 24px 0;" />
        <p style="font-size: 11px; color: #94a3b8; text-align: center; margin: 0;">
          &copy; ${new Date().getFullYear()} Shm Technologies Ltd. • Automated Requests Dispatcher
        </p>
      </div>
    </div>
  `;

  return sendEmail({
    to,
    subject: `New Leave Request - ${employeeName}`,
    html,
    text: `Dear HR / Management,\n\nA new leave request has been submitted by ${employeeName} (${employeeId || 'Staff'}). Please login to the portal to review and take action.\n\nPortal: ${portalUrl}/admin/requests`
  });
}

/**
 * 9. Leave Request Approved Notification (To Employee / Intern)
 */
export async function sendLeaveRequestApprovedEmail({ toEmail, employeeName, fromDate, toDate }) {
  const portalUrl = getPortalUrl();
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.05);">
      <div style="background: linear-gradient(135deg, #059669, #10b981); padding: 28px; text-align: center; color: #ffffff;">
        <h1 style="margin: 0; font-size: 22px; font-weight: 800;">Leave Request Approved</h1>
        <p style="margin: 4px 0 0; font-size: 12px; color: #d1fae5; text-transform: uppercase; letter-spacing: 1.5px;">Approved by HR Operations</p>
      </div>
      <div style="padding: 30px; color: #1e293b; line-height: 1.6;">
        <p style="font-size: 14px; color: #334155; margin-top: 0;">Dear <strong>${escapeHtml(employeeName || 'Team Member')}</strong>,</p>
        <p style="font-size: 14px; color: #475569;">
          Your leave request has been approved for <strong>${escapeHtml(fromDate)}</strong> to <strong>${escapeHtml(toDate)}</strong>. Please login to the portal to view the complete details.
        </p>
        <div style="text-align: center; margin: 28px 0 10px;">
          <a href="${portalUrl}/requests" style="background: #059669; color: #ffffff; text-decoration: none; padding: 12px 28px; border-radius: 10px; font-size: 13px; font-weight: bold; display: inline-block;">View in Employee Portal</a>
        </div>
        <hr style="border: none; border-top: 1px solid #f1f5f9; margin: 24px 0;" />
        <p style="font-size: 11px; color: #94a3b8; text-align: center; margin: 0;">
          &copy; ${new Date().getFullYear()} Shm Technologies Ltd. • Automated Requests Dispatcher
        </p>
      </div>
    </div>
  `;

  return sendEmail({
    to: toEmail,
    subject: `Leave Request Approved`,
    html,
    text: `Dear ${employeeName || 'Team Member'},\n\nYour leave request has been approved for ${fromDate} to ${toDate}. Please login to the portal to view the complete details.\n\nPortal: ${portalUrl}/requests`
  });
}

/**
 * 10. Leave Request Rejected Notification (To Employee / Intern)
 */
export async function sendLeaveRequestRejectedEmail({ toEmail, employeeName, fromDate, toDate }) {
  const portalUrl = getPortalUrl();
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.05);">
      <div style="background: linear-gradient(135deg, #dc2626, #ef4444); padding: 28px; text-align: center; color: #ffffff;">
        <h1 style="margin: 0; font-size: 22px; font-weight: 800;">Leave Request Update</h1>
        <p style="margin: 4px 0 0; font-size: 12px; color: #fee2e2; text-transform: uppercase; letter-spacing: 1.5px;">Reviewed by HR Operations</p>
      </div>
      <div style="padding: 30px; color: #1e293b; line-height: 1.6;">
        <p style="font-size: 14px; color: #334155; margin-top: 0;">Dear <strong>${escapeHtml(employeeName || 'Team Member')}</strong>,</p>
        <p style="font-size: 14px; color: #475569;">
          Your leave request for <strong>${escapeHtml(fromDate)}</strong> to <strong>${escapeHtml(toDate)}</strong> has been rejected. Please login to the portal to view the details and remark.
        </p>
        <div style="text-align: center; margin: 28px 0 10px;">
          <a href="${portalUrl}/requests" style="background: #dc2626; color: #ffffff; text-decoration: none; padding: 12px 28px; border-radius: 10px; font-size: 13px; font-weight: bold; display: inline-block;">View in Employee Portal</a>
        </div>
        <hr style="border: none; border-top: 1px solid #f1f5f9; margin: 24px 0;" />
        <p style="font-size: 11px; color: #94a3b8; text-align: center; margin: 0;">
          &copy; ${new Date().getFullYear()} Shm Technologies Ltd. • Automated Requests Dispatcher
        </p>
      </div>
    </div>
  `;

  return sendEmail({
    to: toEmail,
    subject: `Leave Request Update`,
    html,
    text: `Dear ${employeeName || 'Team Member'},\n\nYour leave request for ${fromDate} to ${toDate} has been rejected. Please login to the portal to view the details and remark.\n\nPortal: ${portalUrl}/requests`
  });
}

/**
 * 11. Late Punch-In Request Notification (To Admin Only)
 */
export async function sendLatePunchInRequestEmail({ recipientEmails, employeeName }) {
  const portalUrl = getPortalUrl();
  const to = Array.isArray(recipientEmails) ? recipientEmails.filter(Boolean).join(', ') : recipientEmails;
  if (!to) {
    console.warn('⚠️ [LATE PUNCH EMAIL WARNING]: No recipient emails provided for Admin alert.');
    return { success: false, reason: 'No recipients' };
  }
  const text = `An attendance punch-in request has been submitted by ${employeeName}. Please login to the portal to review the request.`;
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.05);">
      <div style="background: linear-gradient(135deg, #0284c7, #2563eb); padding: 28px; text-align: center; color: #ffffff;">
        <h1 style="margin: 0; font-size: 22px; font-weight: 800;">Attendance Request</h1>
        <p style="margin: 4px 0 0; font-size: 12px; color: #e0f2fe; text-transform: uppercase; letter-spacing: 1.5px;">Late Punch-In Authorization</p>
      </div>
      <div style="padding: 30px; color: #1e293b; line-height: 1.6;">
        <p style="font-size: 14px; color: #334155; margin-top: 0;">Dear Administrator,</p>
        <p style="font-size: 14px; color: #475569;">
          An attendance punch-in request has been submitted by <strong>${escapeHtml(employeeName)}</strong>. Please login to the portal to review the request.
        </p>
        <div style="text-align: center; margin: 28px 0 10px;">
          <a href="${portalUrl}/admin/requests" style="background: #2563eb; color: #ffffff; text-decoration: none; padding: 12px 28px; border-radius: 10px; font-size: 13px; font-weight: bold; display: inline-block;">Review Attendance Request</a>
        </div>
        <hr style="border: none; border-top: 1px solid #f1f5f9; margin: 24px 0;" />
        <p style="font-size: 11px; color: #94a3b8; text-align: center; margin: 0;">
          &copy; ${new Date().getFullYear()} Shm Technologies Ltd. • Automated Attendance Dispatcher
        </p>
      </div>
    </div>
  `;

  return sendEmail({
    to,
    subject: `Attendance Request - ${employeeName}`,
    html,
    text
  });
}

/**
 * 12. Early Check-Out Request Notification (To Admin Only)
 */
export async function sendEarlyCheckoutRequestEmail({ recipientEmails, employeeName }) {
  const portalUrl = getPortalUrl();
  const to = Array.isArray(recipientEmails) ? recipientEmails.filter(Boolean).join(', ') : recipientEmails;
  if (!to) {
    console.warn('⚠️ [EARLY CHECKOUT EMAIL WARNING]: No recipient emails provided for Admin alert.');
    return { success: false, reason: 'No recipients' };
  }
  const text = `${employeeName} has submitted an early check-out request. Please login to the portal to review the request.`;
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.05);">
      <div style="background: linear-gradient(135deg, #d97706, #f59e0b); padding: 28px; text-align: center; color: #ffffff;">
        <h1 style="margin: 0; font-size: 22px; font-weight: 800;">Early Check-Out Request</h1>
        <p style="margin: 4px 0 0; font-size: 12px; color: #fef3c7; text-transform: uppercase; letter-spacing: 1.5px;">Attendance Authorization</p>
      </div>
      <div style="padding: 30px; color: #1e293b; line-height: 1.6;">
        <p style="font-size: 14px; color: #334155; margin-top: 0;">Dear Administrator,</p>
        <p style="font-size: 14px; color: #475569;">
          <strong>${escapeHtml(employeeName)}</strong> has submitted an early check-out request. Please login to the portal to review the request.
        </p>
        <div style="text-align: center; margin: 28px 0 10px;">
          <a href="${portalUrl}/admin/requests" style="background: #d97706; color: #ffffff; text-decoration: none; padding: 12px 28px; border-radius: 10px; font-size: 13px; font-weight: bold; display: inline-block;">Review Attendance Request</a>
        </div>
        <hr style="border: none; border-top: 1px solid #f1f5f9; margin: 24px 0;" />
        <p style="font-size: 11px; color: #94a3b8; text-align: center; margin: 0;">
          &copy; ${new Date().getFullYear()} Shm Technologies Ltd. • Automated Attendance Dispatcher
        </p>
      </div>
    </div>
  `;

  return sendEmail({
    to,
    subject: `Early Check-Out Request - ${employeeName}`,
    html,
    text
  });
}

/**
 * 13. Attendance Request Decision Notification (To Employee / Intern)
 */
export async function sendAttendanceRequestDecisionEmail({ toEmail, employeeName, requestType, status, date, requestedTime }) {
  const portalUrl = getPortalUrl();
  const isApproved = status === 'Approved';
  const text = `Dear ${employeeName || 'Team Member'},\n\nYour ${requestType} request for ${date} (${requestedTime}) has been ${status.toLowerCase()} by Admin. Please login to the portal to view details.\n\nPortal: ${portalUrl}/attendance`;
  
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.05);">
      <div style="background: ${isApproved ? 'linear-gradient(135deg, #059669, #10b981)' : 'linear-gradient(135deg, #dc2626, #ef4444)'}; padding: 28px; text-align: center; color: #ffffff;">
        <h1 style="margin: 0; font-size: 22px; font-weight: 800;">${escapeHtml(requestType)} ${escapeHtml(status)}</h1>
        <p style="margin: 4px 0 0; font-size: 12px; color: #ffffff; opacity: 0.9; text-transform: uppercase; letter-spacing: 1.5px;">Reviewed by Administrator</p>
      </div>
      <div style="padding: 30px; color: #1e293b; line-height: 1.6;">
        <p style="font-size: 14px; color: #334155; margin-top: 0;">Dear <strong>${escapeHtml(employeeName || 'Team Member')}</strong>,</p>
        <p style="font-size: 14px; color: #475569;">
          Your <strong>${escapeHtml(requestType)}</strong> request for <strong>${escapeHtml(date)}</strong> (${escapeHtml(requestedTime)}) has been <strong>${escapeHtml(status.toLowerCase())}</strong> by Admin.
          ${isApproved ? '<br/>You may now proceed with biometric authentication on the attendance portal.' : '<br/>Please contact administration if you have questions.'}
        </p>
        <div style="text-align: center; margin: 28px 0 10px;">
          <a href="${portalUrl}/attendance" style="background: ${isApproved ? '#059669' : '#dc2626'}; color: #ffffff; text-decoration: none; padding: 12px 28px; border-radius: 10px; font-size: 13px; font-weight: bold; display: inline-block;">Open Attendance Portal</a>
        </div>
        <hr style="border: none; border-top: 1px solid #f1f5f9; margin: 24px 0;" />
        <p style="font-size: 11px; color: #94a3b8; text-align: center; margin: 0;">
          &copy; ${new Date().getFullYear()} Shm Technologies Ltd. • Automated Attendance Dispatcher
        </p>
      </div>
    </div>
  `;

  return sendEmail({
    to: toEmail,
    subject: `${requestType} Request ${status}`,
    html,
    text
  });
}

/**
 * 14. Pending Onboarding Reminder Email (3 Working Days Exceeded)
 */
export async function sendPendingOnboardingReminderEmail({
  recipientEmails,
  employeeName,
  employeeEmail,
  employeeRole,
  employeeId,
  addedDateStr,
  workingDaysElapsed
}) {
  const portalUrl = getPortalUrl();
  const onboardUrl = `${portalUrl}/admin/onboard-employee`;

  const recipients = Array.isArray(recipientEmails) ? recipientEmails.filter(Boolean).join(', ') : recipientEmails;
  if (!recipients) return { success: false, reason: 'No recipients' };

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 620px; margin: 0 auto; background: #ffffff; border: 1px solid #fed7aa; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.05);">
      <div style="background: linear-gradient(135deg, #ea580c, #f59e0b); padding: 28px; text-align: center; color: #ffffff;">
        <h1 style="margin: 0; font-size: 22px; font-weight: 800; letter-spacing: -0.5px;">Shm Technologies</h1>
        <p style="margin: 6px 0 0; font-size: 13px; opacity: 0.95; text-transform: uppercase; letter-spacing: 2px;">Onboarding Operations Alert</p>
      </div>
      <div style="padding: 32px; color: #1e293b; line-height: 1.6;">
        <div style="background: #fff7ed; border: 1px solid #ffedd5; border-left: 4px solid #ea580c; border-radius: 8px; padding: 14px 18px; margin-bottom: 20px;">
          <h2 style="font-size: 16px; margin: 0; color: #9a3412;">⚠️ Action Required: Pending Onboarding Deadline Exceeded</h2>
        </div>
        <p style="font-size: 14px; color: #334155;">
          A <strong>${escapeHtml(employeeRole)}</strong> has been added to the system, but the onboarding process is still pending after <strong>${escapeHtml(workingDaysElapsed)} working days</strong>. Please complete the onboarding process.
        </p>

        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 18px; margin: 20px 0;">
          <table style="width: 100%; font-size: 13px; border-collapse: collapse;">
            <tr>
              <td style="padding: 6px 0; color: #64748b; width: 140px;"><strong>Candidate Name:</strong></td>
              <td style="padding: 6px 0; color: #0f172a; font-weight: bold;">${escapeHtml(employeeName)}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>Role / ID:</strong></td>
              <td style="padding: 6px 0; color: #0f172a;">${escapeHtml(employeeRole)} (${escapeHtml(employeeId || 'N/A')})</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>Corporate Email:</strong></td>
              <td style="padding: 6px 0; color: #0f172a; font-family: monospace;">${escapeHtml(employeeEmail)}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>Added Date:</strong></td>
              <td style="padding: 6px 0; color: #0f172a;">${escapeHtml(addedDateStr)}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>Status:</strong></td>
              <td style="padding: 6px 0; color: #ea580c; font-weight: bold;">Pending Onboarding</td>
            </tr>
          </table>
        </div>

        <div style="text-align: center; margin: 28px 0 16px 0;">
          <a href="${onboardUrl}" style="background: #ea580c; color: #ffffff; text-decoration: none; padding: 14px 32px; border-radius: 10px; font-size: 14px; font-weight: bold; display: inline-block;">Complete Candidate Onboarding</a>
        </div>

        <hr style="border: none; border-top: 1px solid #f1f5f9; margin: 24px 0;" />
        <p style="font-size: 11px; color: #94a3b8; text-align: center; margin: 0;">
          &copy; ${new Date().getFullYear()} Shm Technologies Ltd. • HR & Onboarding Automated Monitor
        </p>
      </div>
    </div>
  `;

  return sendEmail({
    to: recipients,
    subject: `⚠️ [ONBOARDING PENDING] ${employeeName} (${employeeRole}) — 3 Working Days Exceeded`,
    html
  });
}

/**
 * 15. New Device / Rebinding Request Notification (To Admin & HR)
 */
export async function sendDeviceRebindingRequestEmail({
  recipientEmails,
  employeeName,
  employeeId,
  employeeRole,
  requestDate,
  requestTime,
  reason,
  requestId,
  overrideCode,
  verificationStatus = '✅ Biometric Face ID Verified',
  oldDeviceStatus = 'Bound (Previously Registered)',
  newDeviceStatus = 'Pending Authorization',
  clientIp,
  clientDevice
}) {
  const portalUrl = getPortalUrl();
  const securityUrl = `${portalUrl}/admin/security`;

  const recipients = Array.isArray(recipientEmails) 
    ? recipientEmails.filter(Boolean).join(', ') 
    : recipientEmails;

  if (!recipients) {
    console.warn('⚠️ [REBINDING EMAIL WARNING]: No recipient emails provided for Admin/HR alert.');
    return { success: false, reason: 'No recipients' };
  }

  const codeDisplay = overrideCode ? String(overrideCode) : null;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #cbd5e1; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 14px rgba(0,0,0,0.06);">
      <div style="background: linear-gradient(135deg, #0f172a, #1e293b); padding: 28px; text-align: center; color: #ffffff;">
        <h1 style="margin: 0; font-size: 22px; font-weight: 800; letter-spacing: -0.5px;">New Device Binding Request</h1>
        <p style="margin: 6px 0 0; font-size: 12px; color: #94a3b8; text-transform: uppercase; letter-spacing: 1.8px;">Shm Technologies • Security Operations</p>
      </div>
      <div style="padding: 30px; color: #1e293b; line-height: 1.6;">
        <p style="font-size: 14px; color: #334155; margin-top: 0;">Attention <strong>HR & System Administrator</strong>,</p>
        <p style="font-size: 14px; color: #475569;">
          A new device binding authorization request has been submitted by <strong>${escapeHtml(employeeName)}</strong> (${escapeHtml(employeeRole || 'Staff Member')}) after passing biometric facial identity verification on the unrecognized machine.
        </p>

        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 18px; margin: 20px 0;">
          <table style="width: 100%; font-size: 13px; color: #334155; border-collapse: collapse;">
            ${requestId ? `
            <tr>
              <td style="padding: 6px 0; color: #64748b; width: 150px;"><strong>Request ID:</strong></td>
              <td style="padding: 6px 0; font-family: monospace; font-weight: bold; color: #64748b;">#REQ-${escapeHtml(requestId)}</td>
            </tr>` : ''}
            <tr>
              <td style="padding: 6px 0; color: #64748b; width: 150px;"><strong>Employee Name:</strong></td>
              <td style="padding: 6px 0; font-weight: bold; color: #0f172a;">${escapeHtml(employeeName)}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>Employee ID:</strong></td>
              <td style="padding: 6px 0; font-family: monospace; font-weight: 600; color: #0284c7;">${escapeHtml(employeeId || 'N/A')}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>Role:</strong></td>
              <td style="padding: 6px 0; font-weight: 600; color: #334155;">${escapeHtml(employeeRole || 'Staff')}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>Verification Status:</strong></td>
              <td style="padding: 6px 0; font-weight: bold; color: #16a34a;">${escapeHtml(verificationStatus)}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>Request Date & Time:</strong></td>
              <td style="padding: 6px 0; color: #0f172a;">${escapeHtml(requestDate)} at ${escapeHtml(requestTime)}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b; vertical-align: top;"><strong>Reason Provided:</strong></td>
              <td style="padding: 6px 0; color: #0f172a; font-weight: 500; font-style: italic;">"${escapeHtml(reason || 'New hardware authorization requested')}"</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>Previous Device:</strong></td>
              <td style="padding: 6px 0; color: #64748b;">${escapeHtml(oldDeviceStatus)}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>New Device ID:</strong></td>
              <td style="padding: 6px 0; color: #0284c7; font-family: monospace; font-size: 11px;">${escapeHtml(clientDevice ? (clientDevice.length > 20 ? clientDevice.slice(0, 20) + '...' : clientDevice) : newDeviceStatus)}</td>
            </tr>
            ${clientIp ? `
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>Network IP:</strong></td>
              <td style="padding: 6px 0; font-family: monospace; font-size: 12px; color: #64748b;">${escapeHtml(clientIp)}</td>
            </tr>` : ''}
          </table>
        </div>

        ${codeDisplay ? `
        <!-- One-Time Rebinding Code Block for Admin -->
        <div style="background: linear-gradient(135deg, #f0fdf4, #dcfce7); border: 2px dashed #16a34a; border-radius: 12px; padding: 20px; margin: 24px 0; text-align: center;">
          <p style="margin: 0 0 6px; font-size: 11px; font-weight: 800; color: #166534; text-transform: uppercase; letter-spacing: 1.5px;">
            🔑 ONE-TIME NEW DEVICE BINDING CODE
          </p>
          <div style="font-family: monospace; font-size: 32px; font-weight: 900; letter-spacing: 8px; color: #14532d; padding: 8px 0;">
            ${escapeHtml(codeDisplay)}
          </div>
          <p style="margin: 6px 0 0; font-size: 12px; color: #166534;">
            ⏱️ <strong>Expiration:</strong> Valid for 30 minutes. Share this code with <strong>${escapeHtml(employeeName)}</strong> only after reviewing and approving their hardware binding request.
          </p>
        </div>` : ''}

        <div style="text-align: center; margin: 28px 0 12px;">
          <a href="${securityUrl}" style="background: #0f172a; color: #ffffff; text-decoration: none; padding: 13px 30px; border-radius: 10px; font-size: 13px; font-weight: bold; display: inline-block; box-shadow: 0 4px 12px rgba(15,23,42,0.15);">Review in Security Console</a>
        </div>

        <hr style="border: none; border-top: 1px solid #f1f5f9; margin: 24px 0;" />
        <p style="font-size: 11px; color: #94a3b8; text-align: center; margin: 0;">
          &copy; ${new Date().getFullYear()} Shm Technologies Ltd. • Automated Security Dispatcher
        </p>
      </div>
    </div>
  `;

  const text = `New Device Binding Request\n\n` +
    (requestId ? `Request ID: #REQ-${requestId}\n` : '') +
    `Employee: ${employeeName} (${employeeId || 'N/A'} - ${employeeRole || 'Staff'})\n` +
    `Verification Status: ${verificationStatus}\n` +
    `Date & Time: ${requestDate} at ${requestTime}\n` +
    `Reason: ${reason || 'N/A'}\n` +
    `Old Device: ${oldDeviceStatus}\n` +
    `New Device ID: ${clientDevice || newDeviceStatus}\n` +
    (clientIp ? `IP Address: ${clientIp}\n` : '') +
    (codeDisplay ? `\n🔑 ONE-TIME BINDING CODE: ${codeDisplay}\n⏱️ Expiration: Valid for 30 minutes\n\n` : '\n') +
    `Portal URL: ${securityUrl}`;

  return sendEmail({
    to: recipients,
    subject: `New Device Binding Request - ${employeeName}`,
    html,
    text
  });
}

/**
 * 16. Concurrent Login Security Challenge Email (For Registered Device A)
 */
export async function sendConcurrentLoginChallengeEmail({
  recipientEmails,
  employeeName,
  employeeId,
  employeeRole,
  securityCode,
  clientIp,
  clientDevice,
  requestDate,
  requestTime
}) {
  const portalUrl = getPortalUrl();
  const securityUrl = `${portalUrl}/admin/security`;

  const recipients = Array.isArray(recipientEmails) 
    ? recipientEmails.filter(Boolean).join(', ') 
    : recipientEmails;

  if (!recipients) {
    console.warn('⚠️ [CONCURRENT CHALLENGE EMAIL WARNING]: No recipient emails provided for Admin/HR alert.');
    return { success: false, reason: 'No recipients' };
  }

  const codeDisplay = securityCode ? String(securityCode) : null;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #cbd5e1; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 14px rgba(0,0,0,0.06);">
      <div style="background: linear-gradient(135deg, #7c2d12, #991b1b); padding: 28px; text-align: center; color: #ffffff;">
        <h1 style="margin: 0; font-size: 22px; font-weight: 800; letter-spacing: -0.5px;">Concurrent Login Security Challenge</h1>
        <p style="margin: 6px 0 0; font-size: 12px; color: #fca5a5; text-transform: uppercase; letter-spacing: 1.8px;">Shm Technologies • Security Enforcement</p>
      </div>
      <div style="padding: 30px; color: #1e293b; line-height: 1.6;">
        <p style="font-size: 14px; color: #334155; margin-top: 0;">Attention <strong>HR & System Administrator</strong>,</p>
        <p style="font-size: 14px; color: #475569;">
          A concurrent login security challenge was initiated on the <strong>authorized registered device</strong> for <strong>${escapeHtml(employeeName)}</strong> (${escapeHtml(employeeRole || 'Staff Member')}) following biometric Face ID verification.
        </p>

        <div style="background: #fef2f2; border: 1px solid #fecaca; border-radius: 12px; padding: 18px; margin: 20px 0;">
          <table style="width: 100%; font-size: 13px; color: #334155; border-collapse: collapse;">
            <tr>
              <td style="padding: 6px 0; color: #991b1b; width: 150px;"><strong>Event:</strong></td>
              <td style="padding: 6px 0; font-weight: bold; color: #991b1b;">Concurrent Login Security Challenge</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>Employee Name:</strong></td>
              <td style="padding: 6px 0; font-weight: bold; color: #0f172a;">${escapeHtml(employeeName)}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>Employee ID:</strong></td>
              <td style="padding: 6px 0; font-family: monospace; font-weight: 600; color: #0284c7;">${escapeHtml(employeeId || 'N/A')}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>Device Status:</strong></td>
              <td style="padding: 6px 0; font-weight: bold; color: #16a34a;">Authorized Registered Device (Device A)</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>Biometric Verification:</strong></td>
              <td style="padding: 6px 0; font-weight: bold; color: #16a34a;">✅ Live Face ID Verified</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>Date & Time:</strong></td>
              <td style="padding: 6px 0; color: #0f172a;">${escapeHtml(requestDate)} at ${escapeHtml(requestTime)}</td>
            </tr>
            ${clientDevice ? `
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>Device ID:</strong></td>
              <td style="padding: 6px 0; color: #0284c7; font-family: monospace; font-size: 11px;">${escapeHtml(clientDevice)}</td>
            </tr>` : ''}
            ${clientIp ? `
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>Network IP:</strong></td>
              <td style="padding: 6px 0; font-family: monospace; font-size: 12px; color: #64748b;">${escapeHtml(clientIp)}</td>
            </tr>` : ''}
          </table>
        </div>

        ${codeDisplay ? `
        <!-- One-Time 30-Second Security Code -->
        <div style="background: linear-gradient(135deg, #fff7ed, #ffedd5); border: 2px dashed #f97316; border-radius: 12px; padding: 20px; margin: 24px 0; text-align: center;">
          <p style="margin: 0 0 6px; font-size: 11px; font-weight: 800; color: #9a3412; text-transform: uppercase; letter-spacing: 1.5px;">
            ⚡ 30-SECOND SECURITY CHALLENGE CODE
          </p>
          <div style="font-family: monospace; font-size: 32px; font-weight: 900; letter-spacing: 8px; color: #c2410c; padding: 8px 0;">
            ${escapeHtml(codeDisplay)}
          </div>
          <p style="margin: 6px 0 0; font-size: 12px; color: #9a3412;">
            ⏱️ <strong>Strict Expiration:</strong> Valid for <strong>30 seconds</strong> only. Single-use unlock for registered machine.
          </p>
        </div>` : ''}

        <div style="text-align: center; margin: 28px 0 12px;">
          <a href="${securityUrl}" style="background: #0f172a; color: #ffffff; text-decoration: none; padding: 13px 30px; border-radius: 10px; font-size: 13px; font-weight: bold; display: inline-block; box-shadow: 0 4px 12px rgba(15,23,42,0.15);">View Security Log</a>
        </div>

        <hr style="border: none; border-top: 1px solid #f1f5f9; margin: 24px 0;" />
        <p style="font-size: 11px; color: #94a3b8; text-align: center; margin: 0;">
          &copy; ${new Date().getFullYear()} Shm Technologies Ltd. • Automated Security Dispatcher
        </p>
      </div>
    </div>
  `;

  const text = `Concurrent Login Security Challenge\n\n` +
    `Employee: ${employeeName} (${employeeId || 'N/A'} - ${employeeRole || 'Staff'})\n` +
    `Device: Authorized Registered Device (Device A)\n` +
    `Biometric Status: ✅ Live Face ID Verified\n` +
    `Date & Time: ${requestDate} at ${requestTime}\n` +
    (codeDisplay ? `\n⚡ 30-SECOND SECURITY CODE: ${codeDisplay}\n⏱️ Expiration: 30 Seconds\n\n` : '\n') +
    `Portal URL: ${securityUrl}`;

  return sendEmail({
    to: recipients,
    subject: `🚨 [SECURITY CHALLENGE] Concurrent Login - ${employeeName}`,
    html,
    text
  });
}

/**
 * 17. Notification #1 — Immediate Geofence Mismatch Alert (To Admin & HR, NO CODE)
 */
export async function sendGeofenceMismatchAlertEmail({
  recipientEmails,
  employeeName,
  employeeId,
  employeeRole,
  action = 'Punch-In',
  officeLocation = 'Shm Technologies HQ',
  allowedRadius = '200m',
  distanceMeters,
  clientIp,
  requestDate,
  requestTime
}) {
  const portalUrl = getPortalUrl();
  const securityUrl = `${portalUrl}/admin/security`;

  const recipients = Array.isArray(recipientEmails) 
    ? recipientEmails.filter(Boolean).join(', ') 
    : recipientEmails;

  if (!recipients) {
    console.warn('⚠️ [GEOMISMATCH ALERT EMAIL WARNING]: No recipient emails provided for Admin/HR alert.');
    return { success: false, reason: 'No recipients' };
  }

  const locationDesc = distanceMeters 
    ? `Outside Authorized Geofence (${distanceMeters}m away from ${officeLocation})`
    : 'Outside Authorized Geofence';

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #cbd5e1; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 14px rgba(0,0,0,0.06);">
      <div style="background: linear-gradient(135deg, #4c0519, #881337); padding: 28px; text-align: center; color: #ffffff;">
        <h1 style="margin: 0; font-size: 22px; font-weight: 800; letter-spacing: -0.5px;">Geofence Mismatch Alert</h1>
        <p style="margin: 6px 0 0; font-size: 12px; color: #fecdd3; text-transform: uppercase; letter-spacing: 1.8px;">Shm Technologies • Security Operations</p>
      </div>
      <div style="padding: 30px; color: #1e293b; line-height: 1.6;">
        <p style="font-size: 14px; color: #334155; margin-top: 0;">Attention <strong>HR & System Administrator</strong>,</p>
        <p style="font-size: 14px; color: #475569;">
          <strong>${escapeHtml(employeeName)}</strong> (${escapeHtml(employeeRole || 'Staff Member')}) attempted an attendance <strong>${escapeHtml(action)}</strong> from outside the authorized office geofence. The attendance operation was stopped and the security challenge modal was presented to the employee.
        </p>

        <div style="background: #fff1f2; border: 1px solid #fecdd3; border-radius: 12px; padding: 18px; margin: 20px 0;">
          <table style="width: 100%; font-size: 13px; color: #334155; border-collapse: collapse;">
            <tr>
              <td style="padding: 6px 0; color: #9f1239; width: 160px;"><strong>Event:</strong></td>
              <td style="padding: 6px 0; font-weight: bold; color: #9f1239;">Geofence Location Mismatch</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>Security Event:</strong></td>
              <td style="padding: 6px 0; font-family: monospace; font-weight: 700; color: #e11d48;">GEOMISMATCH</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>Action Attempted:</strong></td>
              <td style="padding: 6px 0; font-weight: 700; color: #0f172a;">${escapeHtml(action)}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>Employee Name:</strong></td>
              <td style="padding: 6px 0; font-weight: bold; color: #0f172a;">${escapeHtml(employeeName)}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>Employee ID:</strong></td>
              <td style="padding: 6px 0; font-family: monospace; font-weight: 600; color: #0284c7;">${escapeHtml(employeeId || 'N/A')}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>Role:</strong></td>
              <td style="padding: 6px 0; font-weight: 600; color: #334155;">${escapeHtml(employeeRole || 'Staff')}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>Location Status:</strong></td>
              <td style="padding: 6px 0; font-weight: bold; color: #e11d48;">${escapeHtml(locationDesc)}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>Office Location:</strong></td>
              <td style="padding: 6px 0; color: #334155;">${escapeHtml(officeLocation)}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>Allowed Radius:</strong></td>
              <td style="padding: 6px 0; color: #334155;">${escapeHtml(allowedRadius)}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>Date & Time:</strong></td>
              <td style="padding: 6px 0; color: #0f172a;">${escapeHtml(requestDate)} at ${escapeHtml(requestTime)}</td>
            </tr>
            ${clientIp ? `
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>Network IP:</strong></td>
              <td style="padding: 6px 0; font-family: monospace; font-size: 12px; color: #64748b;">${escapeHtml(clientIp)}</td>
            </tr>` : ''}
          </table>
        </div>

        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px; margin: 18px 0; font-size: 12px; color: #64748b;">
          ℹ️ <strong>Status:</strong> Awaiting employee biometric facial verification on their device. A single-use verification code will be generated and dispatched only if facial verification succeeds.
        </div>

        <div style="text-align: center; margin: 28px 0 12px;">
          <a href="${securityUrl}" style="background: #0f172a; color: #ffffff; text-decoration: none; padding: 13px 30px; border-radius: 10px; font-size: 13px; font-weight: bold; display: inline-block; box-shadow: 0 4px 12px rgba(15,23,42,0.15);">View in Security Console</a>
        </div>

        <hr style="border: none; border-top: 1px solid #f1f5f9; margin: 24px 0;" />
        <p style="font-size: 11px; color: #94a3b8; text-align: center; margin: 0;">
          &copy; ${new Date().getFullYear()} Shm Technologies Ltd. • Automated Security Dispatcher
        </p>
      </div>
    </div>
  `;

  const text = `Geofence Mismatch Alert\n\n` +
    `Security Event: GEOMISMATCH\n` +
    `Action Attempted: ${action}\n` +
    `Employee: ${employeeName} (${employeeId || 'N/A'} - ${employeeRole || 'Staff'})\n` +
    `Location Status: ${locationDesc}\n` +
    `Office Location: ${officeLocation} (Radius: ${allowedRadius})\n` +
    `Date & Time: ${requestDate} at ${requestTime}\n` +
    `Status: Awaiting facial biometric verification on device before security code is generated.\n\n` +
    `Portal URL: ${securityUrl}`;

  return sendEmail({
    to: recipients,
    subject: `[SECURITY ALERT] Geofence Mismatch - ${employeeName}`,
    html,
    text
  });
}

/**
 * 18. Notification #2 — Geofence Mismatch Verification Code (To Admin & HR, AFTER FACE VERIFICATION)
 */
export async function sendGeofenceMismatchChallengeEmail({
  recipientEmails,
  employeeName,
  employeeId,
  employeeRole,
  action = 'Punch-In',
  securityCode,
  codeExpiresIn = '30 Seconds',
  officeLocation = 'Shm Technologies HQ',
  distanceMeters,
  clientIp,
  requestDate,
  requestTime,
  biometricStatus = '✅ Live Face ID Verified (1:1 ArcFace)',
  deviceStatus = 'Authorized Registered Device'
}) {
  const portalUrl = getPortalUrl();
  const securityUrl = `${portalUrl}/admin/security`;

  const recipients = Array.isArray(recipientEmails) 
    ? recipientEmails.filter(Boolean).join(', ') 
    : recipientEmails;

  if (!recipients) {
    console.warn('⚠️ [GEOMISMATCH CODE EMAIL WARNING]: No recipient emails provided for Admin/HR alert.');
    return { success: false, reason: 'No recipients' };
  }

  const codeDisplay = securityCode ? String(securityCode) : null;
  const locationDesc = distanceMeters 
    ? `Outside Authorized Geofence (${distanceMeters}m away from ${officeLocation})`
    : 'Outside Authorized Geofence';

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #cbd5e1; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 14px rgba(0,0,0,0.06);">
      <div style="background: linear-gradient(135deg, #881337, #9f1239); padding: 28px; text-align: center; color: #ffffff;">
        <h1 style="margin: 0; font-size: 22px; font-weight: 800; letter-spacing: -0.5px;">Geofence Verification Code</h1>
        <p style="margin: 6px 0 0; font-size: 12px; color: #fecdd3; text-transform: uppercase; letter-spacing: 1.8px;">Shm Technologies • Attendance Security Verification</p>
      </div>
      <div style="padding: 30px; color: #1e293b; line-height: 1.6;">
        <p style="font-size: 14px; color: #334155; margin-top: 0;">Attention <strong>HR & System Administrator</strong>,</p>
        <p style="font-size: 14px; color: #475569;">
          <strong>${escapeHtml(employeeName)}</strong> (${escapeHtml(employeeRole || 'Staff Member')}) has successfully passed 1:1 Live Biometric Face ID verification for their out-of-geofence <strong>${escapeHtml(action)}</strong> attempt on their registered device.
        </p>

        <div style="background: #fff1f2; border: 1px solid #fecdd3; border-radius: 12px; padding: 18px; margin: 20px 0;">
          <table style="width: 100%; font-size: 13px; color: #334155; border-collapse: collapse;">
            <tr>
              <td style="padding: 6px 0; color: #9f1239; width: 160px;"><strong>Event:</strong></td>
              <td style="padding: 6px 0; font-weight: bold; color: #9f1239;">Geofence Location Mismatch</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>Security Event:</strong></td>
              <td style="padding: 6px 0; font-family: monospace; font-weight: 700; color: #e11d48;">GEOMISMATCH</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>Action:</strong></td>
              <td style="padding: 6px 0; font-weight: 700; color: #0f172a;">${escapeHtml(action)}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>Employee Name:</strong></td>
              <td style="padding: 6px 0; font-weight: bold; color: #0f172a;">${escapeHtml(employeeName)}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>Employee ID:</strong></td>
              <td style="padding: 6px 0; font-family: monospace; font-weight: 600; color: #0284c7;">${escapeHtml(employeeId || 'N/A')}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>Role:</strong></td>
              <td style="padding: 6px 0; font-weight: 600; color: #334155;">${escapeHtml(employeeRole || 'Staff')}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>Location Status:</strong></td>
              <td style="padding: 6px 0; font-weight: bold; color: #e11d48;">${escapeHtml(locationDesc)}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>Biometric Verification:</strong></td>
              <td style="padding: 6px 0; font-weight: bold; color: #16a34a;">${escapeHtml(biometricStatus)}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>Device Status:</strong></td>
              <td style="padding: 6px 0; font-weight: 600; color: #16a34a;">${escapeHtml(deviceStatus)}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>Date & Time:</strong></td>
              <td style="padding: 6px 0; color: #0f172a;">${escapeHtml(requestDate)} at ${escapeHtml(requestTime)}</td>
            </tr>
            ${clientIp ? `
            <tr>
              <td style="padding: 6px 0; color: #64748b;"><strong>Network IP:</strong></td>
              <td style="padding: 6px 0; font-family: monospace; font-size: 12px; color: #64748b;">${escapeHtml(clientIp)}</td>
            </tr>` : ''}
          </table>
        </div>

        ${codeDisplay ? `
        <!-- Attendance Verification Code Block -->
        <div style="background: linear-gradient(135deg, #fff1f2, #ffe4e6); border: 2px dashed #f43f5e; border-radius: 12px; padding: 20px; margin: 24px 0; text-align: center;">
          <p style="margin: 0 0 6px; font-size: 11px; font-weight: 800; color: #9f1239; text-transform: uppercase; letter-spacing: 1.5px;">
            🔑 ONE-TIME GEOMISMATCH VERIFICATION CODE
          </p>
          <div style="font-family: monospace; font-size: 32px; font-weight: 900; letter-spacing: 8px; color: #be123c; padding: 8px 0;">
            ${escapeHtml(codeDisplay)}
          </div>
          <p style="margin: 6px 0 0; font-size: 12px; color: #9f1239;">
            ⏱️ <strong>Strict Expiration:</strong> Valid for <strong>${escapeHtml(codeExpiresIn)}</strong>. Single-use verification code for ${escapeHtml(action)}.
          </p>
        </div>` : ''}

        <div style="text-align: center; margin: 28px 0 12px;">
          <a href="${securityUrl}" style="background: #0f172a; color: #ffffff; text-decoration: none; padding: 13px 30px; border-radius: 10px; font-size: 13px; font-weight: bold; display: inline-block; box-shadow: 0 4px 12px rgba(15,23,42,0.15);">Review in Security Console</a>
        </div>

        <hr style="border: none; border-top: 1px solid #f1f5f9; margin: 24px 0;" />
        <p style="font-size: 11px; color: #94a3b8; text-align: center; margin: 0;">
          &copy; ${new Date().getFullYear()} Shm Technologies Ltd. • Automated Security Dispatcher
        </p>
      </div>
    </div>
  `;

  const text = `Geofence Verification Code\n\n` +
    `Security Event: GEOMISMATCH\n` +
    `Action: ${action}\n` +
    `Employee: ${employeeName} (${employeeId || 'N/A'} - ${employeeRole || 'Staff'})\n` +
    `Location Status: ${locationDesc}\n` +
    `Biometric Status: ${biometricStatus}\n` +
    `Device Status: ${deviceStatus}\n` +
    `Date & Time: ${requestDate} at ${requestTime}\n` +
    (codeDisplay ? `\n🔑 VERIFICATION CODE: ${codeDisplay}\n⏱️ Expiration: ${codeExpiresIn}\n\n` : '\n') +
    `Portal URL: ${securityUrl}`;

  return sendEmail({
    to: recipients,
    subject: `[SECURITY VERIFICATION CODE] Geofence Mismatch - ${employeeName}`,
    html,
    text
  });
}

/**
 * Dispatches notification to Admin/HR when an employee submits a Field Visit attendance request
 */
export async function sendFieldVisitSubmittedEmail({
  recipientEmails,
  employeeName,
  employeeId,
  employeeRole = 'Staff',
  clientName,
  clientDetails = '',
  reason,
  requestDate,
  requestTime,
  latitude,
  longitude,
  accuracy,
  requestId
}) {
  const recipients = Array.isArray(recipientEmails) ? recipientEmails.join(', ') : recipientEmails;
  if (!recipients) return null;

  const latNum = parseFloat(latitude) || 0;
  const lngNum = parseFloat(longitude) || 0;
  const mapLink = `https://www.google.com/maps?q=${latNum},${lngNum}`;
  const portalUrl = process.env.PORTAL_URL || process.env.CLIENT_URL || 'http://localhost:5173';

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; background-color: #f8fafc; padding: 24px;">
      <div style="background-color: #ffffff; border-radius: 16px; padding: 32px; border: 1px solid #e2e8f0; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
        
        <!-- Header Badge -->
        <div style="display: flex; align-items: center; margin-bottom: 20px;">
          <span style="background-color: #eff6ff; color: #1d4ed8; padding: 6px 12px; border-radius: 9999px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; border: 1px solid #dbeafe;">
            📍 Field Visit Attendance Request
          </span>
        </div>

        <h2 style="color: #0f172a; font-size: 20px; font-weight: 800; margin: 0 0 12px; line-height: 1.3;">
          Field Visit Permission Request
        </h2>
        
        <p style="color: #475569; font-size: 14px; line-height: 1.6; margin: 0 0 24px;">
          <strong>${escapeHtml(employeeName)}</strong> (${escapeHtml(employeeId || 'ID N/A')} • ${escapeHtml(employeeRole)}) has submitted a Field Visit Attendance Request and is requesting administrative permission to punch in/out from the specified client location.
        </p>

        <!-- Request Details Table -->
        <div style="background-color: #f8fafc; border-radius: 12px; border: 1px solid #e2e8f0; padding: 20px; margin-bottom: 24px;">
          <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
            <tr>
              <td style="padding: 6px 0; color: #64748b; font-weight: 600; width: 40%;">Request ID:</td>
              <td style="padding: 6px 0; color: #0f172a; font-weight: 700; font-family: monospace;">#FVR-${escapeHtml(requestId || 'N/A')}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b; font-weight: 600;">Client / Destination:</td>
              <td style="padding: 6px 0; color: #0f172a; font-weight: 800;">${escapeHtml(clientName)}</td>
            </tr>
            ${clientDetails ? `
            <tr>
              <td style="padding: 6px 0; color: #64748b; font-weight: 600;">Client Details:</td>
              <td style="padding: 6px 0; color: #334155;">${escapeHtml(clientDetails)}</td>
            </tr>` : ''}
            <tr>
              <td style="padding: 6px 0; color: #64748b; font-weight: 600;">Visit Reason:</td>
              <td style="padding: 6px 0; color: #334155; font-style: italic;">"${escapeHtml(reason)}"</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b; font-weight: 600;">Requested Date & Time:</td>
              <td style="padding: 6px 0; color: #0f172a; font-weight: 600;">${escapeHtml(requestDate)} at ${escapeHtml(requestTime)}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b; font-weight: 600;">Captured GPS Location:</td>
              <td style="padding: 6px 0; color: #0f172a; font-family: monospace; font-size: 12px;">
                [${latNum.toFixed(6)}, ${lngNum.toFixed(6)}] (±${accuracy ? Math.round(accuracy) : 'N/A'}m)
              </td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b; font-weight: 600;">Request Status:</td>
              <td style="padding: 6px 0;">
                <span style="background-color: #fef3c7; color: #92400e; padding: 2px 8px; border-radius: 6px; font-weight: 800; font-size: 11px; text-transform: uppercase;">
                  PENDING APPROVAL
                </span>
              </td>
            </tr>
          </table>
        </div>

        <!-- Action Links -->
        <div style="text-align: center; margin: 28px 0 16px;">
          <a href="${mapLink}" target="_blank" style="background: #f1f5f9; color: #1e293b; text-decoration: none; padding: 11px 20px; border-radius: 10px; font-size: 12px; font-weight: 700; display: inline-block; margin-right: 10px; border: 1px solid #cbd5e1;">
            🗺️ Open in Google Maps
          </a>
          <a href="${portalUrl}/admin/requests" style="background: #2563eb; color: #ffffff; text-decoration: none; padding: 11px 24px; border-radius: 10px; font-size: 12px; font-weight: 700; display: inline-block; box-shadow: 0 2px 4px rgba(37,99,235,0.2);">
            Review in Admin Console →
          </a>
        </div>

        <hr style="border: none; border-top: 1px solid #f1f5f9; margin: 24px 0;" />
        <p style="font-size: 11px; color: #94a3b8; text-align: center; margin: 0;">
          &copy; ${new Date().getFullYear()} Shm Technologies Ltd. • Automated Field Request Dispatcher
        </p>
      </div>
    </div>
  `;

  const text = `Field Visit Attendance Request\n\n` +
    `Employee: ${employeeName} (${employeeId || 'ID N/A'} • ${employeeRole})\n` +
    `Client: ${clientName}\n` +
    `Client Details: ${clientDetails || 'N/A'}\n` +
    `Reason: ${reason}\n` +
    `Date & Time: ${requestDate} at ${requestTime}\n` +
    `Coordinates: [${latNum.toFixed(6)}, ${lngNum.toFixed(6)}] (±${accuracy ? Math.round(accuracy) : 'N/A'}m)\n` +
    `Status: PENDING\n\n` +
    `Map: ${mapLink}\n` +
    `Portal: ${portalUrl}/admin/requests`;

  return sendEmail({
    to: recipients,
    subject: `[FIELD VISIT REQUEST] New Field Visit Attendance Request - ${employeeName}`,
    html,
    text
  });
}

/**
 * Dispatches notification to Employee when their Field Visit attendance request is Approved or Rejected
 */
export async function sendFieldVisitDecisionEmail({
  toEmail,
  employeeName,
  clientName,
  status,
  approvedDate,
  latitude,
  longitude,
  adminRemarks = '',
  requestId
}) {
  if (!toEmail) return null;

  const isApproved = status === 'Approved';
  const latNum = parseFloat(latitude) || 0;
  const lngNum = parseFloat(longitude) || 0;
  const portalUrl = process.env.PORTAL_URL || process.env.CLIENT_URL || 'http://localhost:5173';

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; background-color: #f8fafc; padding: 24px;">
      <div style="background-color: #ffffff; border-radius: 16px; padding: 32px; border: 1px solid #e2e8f0; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
        
        <!-- Header Badge -->
        <div style="margin-bottom: 20px;">
          <span style="background-color: ${isApproved ? '#ecfdf5' : '#fef2f2'}; color: ${isApproved ? '#047857' : '#b91c1c'}; padding: 6px 12px; border-radius: 9999px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; border: 1px solid ${isApproved ? '#a7f3d0' : '#fecaca'};">
            ${isApproved ? '✅ Field Visit Punch-In Approved' : '❌ Field Visit Request Declined'}
          </span>
        </div>

        <h2 style="color: #0f172a; font-size: 20px; font-weight: 800; margin: 0 0 12px; line-height: 1.3;">
          ${isApproved ? 'Field Visit Punch-In Approved' : 'Field Visit Request Status Update'}
        </h2>
        
        <p style="color: #475569; font-size: 14px; line-height: 1.6; margin: 0 0 24px;">
          Hello <strong>${escapeHtml(employeeName)}</strong>,<br />
          ${isApproved 
            ? `Your Field Visit attendance request for <strong>${escapeHtml(clientName)}</strong> on <strong>${escapeHtml(approvedDate)}</strong> has been <strong>approved</strong> by management. You may now perform biometric Face Punch-In and Punch-Out directly from your approved field-visit location.`
            : `Your Field Visit attendance request for <strong>${escapeHtml(clientName)}</strong> on <strong>${escapeHtml(approvedDate)}</strong> was not approved.`
          }
        </p>

        <!-- Details Summary -->
        <div style="background-color: #f8fafc; border-radius: 12px; border: 1px solid #e2e8f0; padding: 20px; margin-bottom: 24px;">
          <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
            <tr>
              <td style="padding: 6px 0; color: #64748b; font-weight: 600; width: 40%;">Request ID:</td>
              <td style="padding: 6px 0; color: #0f172a; font-weight: 700; font-family: monospace;">#FVR-${escapeHtml(requestId || 'N/A')}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b; font-weight: 600;">Client Destination:</td>
              <td style="padding: 6px 0; color: #0f172a; font-weight: 800;">${escapeHtml(clientName)}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b; font-weight: 600;">Validity Date:</td>
              <td style="padding: 6px 0; color: #0f172a; font-weight: 700;">${escapeHtml(approvedDate)} (One-Day Only)</td>
            </tr>
            ${isApproved ? `
            <tr>
              <td style="padding: 6px 0; color: #64748b; font-weight: 600;">Approved Location:</td>
              <td style="padding: 6px 0; color: #0f172a; font-family: monospace; font-size: 12px;">[${latNum.toFixed(6)}, ${lngNum.toFixed(6)}]</td>
            </tr>` : ''}
            ${adminRemarks ? `
            <tr>
              <td style="padding: 6px 0; color: #64748b; font-weight: 600;">Admin Remarks:</td>
              <td style="padding: 6px 0; color: #334155; font-style: italic;">"${escapeHtml(adminRemarks)}"</td>
            </tr>` : ''}
          </table>
        </div>

        ${isApproved ? `
        <div style="background-color: #f0fdf4; border-radius: 12px; border: 1px solid #bbf7d0; padding: 14px; margin-bottom: 24px; font-size: 12px; color: #166534;">
          📌 <strong>Important Reminder:</strong> When punching in/out, ensure your mobile/laptop GPS is active. The system will verify that you are at the approved client location.
        </div>` : ''}

        <div style="text-align: center; margin: 24px 0 12px;">
          <a href="${portalUrl}/attendance" style="background: #0f172a; color: #ffffff; text-decoration: none; padding: 12px 28px; border-radius: 10px; font-size: 13px; font-weight: 700; display: inline-block;">
            Go to Attendance Portal →
          </a>
        </div>

        <hr style="border: none; border-top: 1px solid #f1f5f9; margin: 24px 0;" />
        <p style="font-size: 11px; color: #94a3b8; text-align: center; margin: 0;">
          &copy; ${new Date().getFullYear()} Shm Technologies Ltd. • Employee Attendance Services
        </p>
      </div>
    </div>
  `;

  const text = `${isApproved ? 'Field Visit Punch-In Approved' : 'Field Visit Request Status Update'}\n\n` +
    `Hello ${employeeName},\n` +
    `${isApproved 
      ? `Your Field Visit attendance request for ${clientName} on ${approvedDate} has been APPROVED.`
      : `Your Field Visit attendance request for ${clientName} on ${approvedDate} was REJECTED.`
    }\n\n` +
    `Client: ${clientName}\n` +
    `Validity Date: ${approvedDate}\n` +
    (adminRemarks ? `Remarks: ${adminRemarks}\n` : '') +
    `Portal: ${portalUrl}/attendance`;

  return sendEmail({
    to: toEmail,
    subject: isApproved ? `[APPROVED] Field Visit Punch-In Approved - ${clientName}` : `[UPDATE] Field Visit Request Status - ${clientName}`,
    html,
    text
  });
}




