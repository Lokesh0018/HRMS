import express from 'express';
import compression from 'compression';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { testConnection } from './config/db.js';

import secureFilesRoutes from './routes/secureFiles.js';

// Route imports
import authRoutes, { initAuthTables } from './routes/auth.js';
import employeeRoutes from './routes/employees.js';
import attendanceRoutes from './routes/attendance.js';
import taskRoutes from './routes/tasks.js';
import payrollRoutes from './routes/payroll.js';
import rewardRoutes from './routes/rewards.js';
import geoRoutes from './routes/geo.js';
import securityRoutes from './routes/security.js';
import pushRoutes from './routes/push.js';
import profileRoutes from './routes/profile.js';
import careerRoutes from './routes/careers.js';
import requestRoutes, { runLeaveAutoRejectJob } from './routes/requests.js';
import downloadRoutes from './routes/downloads.js';
import biometricsRoutes from './routes/biometrics.js';
import shiftRoutes from './routes/shifts.js';

import { securityHeaders, scrubSensitiveResponse, apiFloodLimiter, heavyBodyGuard, createRateLimiter } from './middleware/security.js';
import { resolveSessionUser } from './middleware/auth.js';
import { verifyEmailService } from './services/emailService.js';
import { verifyTelegramService } from './services/telegramService.js';
import { checkAndSendBirthdayGreetings } from './services/birthdayService.js';
import { initFaceRecognitionEngine } from './services/nodeFaceRecognitionService.js';
import { checkAndDispatchPendingOnboardingReminders } from './services/onboardingReminderService.js';
import { runMonthlyAllocation } from './services/leaveService.js';
import { reconcilePayrollLeaveHolds } from './services/payrollService.js';
import { scheduleJob, getSchedulerStatus, stopAllJobs } from './services/scheduler.js';
import { initDailyPunchTable } from './services/dailyPunchPhotoService.js';
import { prepareUploadStorage, checkStoredFileKeysOnBoot } from './services/fileSecurityService.js';
import { ensureShiftTablesExist } from './services/shiftService.js';
import { initWebSocketServer } from './services/websocketService.js';
import { runAdminSeedBootstrap } from './seedAdminBootstrap.js';
import { runDbStructureBootstrap } from './dbStructureBootstrap.js';
import { ensureAdminAuditTable } from './services/auditLogService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load environment variables (supports server/.env, root .env, or system environment)
const envPaths = [
  path.join(__dirname, '.env'),
  path.join(__dirname, '..', '.env'),
  path.join(process.cwd(), '.env')
];
for (const envPath of envPaths) {
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath });
    break;
  }
}
dotenv.config(); // fallback to default

const app = express();
const PORT = process.env.PORT || 5000;
const HOST = process.env.HOST || '0.0.0.0';

// Enable Reverse Proxy Trust (Required for Hostinger, Nginx, Apache Passenger, Cloudflare).
// Trust exactly ONE proxy hop (Hostinger's front proxy), so req.ip is the address that proxy saw rather than
// the client-controlled first X-Forwarded-For entry. Rate limiting and IP logging rely on req.ip.
// Override with TRUST_PROXY (hop count, or a list such as "loopback") if the hosting topology differs.
const trustProxyEnv = (process.env.TRUST_PROXY || '').trim();
app.set('trust proxy', trustProxyEnv ? (/^\d+$/.test(trustProxyEnv) ? Number(trustProxyEnv) : trustProxyEnv) : 1);

// Gzip/deflate responses (JSON API payloads + any origin-served static assets).
// The default filter skips already-compressed types (images) and honours a
// `Cache-Control: no-transform` header, so secured file downloads are untouched.
app.use(compression());

// Security Headers Middleware (OWASP A02 & A05)
app.use(securityHeaders);
app.use(scrubSensitiveResponse);

// CORS Whitelist Protection (OWASP A02 & Hardened Production Configuration)
const devOrigins = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:5174',
  'http://127.0.0.1:5174',
  'http://localhost:5175',
  'http://127.0.0.1:5175',
  'http://localhost:3000',
  'http://127.0.0.1:3000'
];

const getCustomAllowedOrigins = () => {
  const custom = [];
  if (process.env.CLIENT_URL) custom.push(process.env.CLIENT_URL);
  if (process.env.PORTAL_URL) custom.push(process.env.PORTAL_URL);
  if (process.env.CORS_ORIGIN) custom.push(process.env.CORS_ORIGIN);
  if (process.env.ALLOWED_ORIGINS) {
    custom.push(...process.env.ALLOWED_ORIGINS.split(',').map(s => s.trim()));
  }
  return custom.filter(Boolean);
};

app.use(cors({
  origin: (origin, callback) => {
    const isProd = process.env.NODE_ENV === 'production';
    const allowedList = getCustomAllowedOrigins();

    // Allow non-browser tools (e.g. mobile apps, automated tests, curl, webhooks)
    if (!origin) return callback(null, true);

    if (isProd) {
      // In production, strictly reject any localhost / loopback origins
      const isLocalhost = (urlStr) => {
        try {
          const hostname = new URL(urlStr).hostname;
          return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '0.0.0.0' || hostname === '::1';
        } catch {
          return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(urlStr);
        }
      };

      if (isLocalhost(origin)) {
        return callback(new Error(`CORS blocked: Origin ${origin} is not permitted in production.`));
      }

      const prodAllowedList = allowedList.filter(o => !isLocalhost(o));

      if (prodAllowedList.length === 0) {
        // Fail CLOSED, not open: an empty allow-list in production almost
        // always means CLIENT_URL/ALLOWED_ORIGINS was never set, not that
        // every origin should be trusted. Previously this let ANY website
        // make credentialed requests to the API. Log it loudly so the
        // misconfiguration is obvious instead of silently "working".
        console.error(
          `⚠️  CORS: blocked origin "${origin}" — no CLIENT_URL/ALLOWED_ORIGINS ` +
          `configured in production. Set one of these env vars to your real ` +
          `frontend domain to allow it through.`
        );
        return callback(new Error('CORS blocked: no allowed origins configured in production.'));
      }

      if (prodAllowedList.includes(origin)) {
        return callback(null, true);
      }
      // Check for exact origin match or wildcard subdomains if configured
      const isAllowed = prodAllowedList.some(allowed => {
        try {
          const o = new URL(origin);
          const a = new URL(allowed);
          // Same scheme required: an http:// page on the same host must not get credentialed access
          if (o.protocol !== a.protocol) return false;
          return o.hostname === a.hostname || o.hostname.endsWith(`.${a.hostname}`);
        } catch {
          return origin === allowed;
        }
      });

      if (isAllowed) return callback(null, true);
      return callback(new Error(`CORS blocked: Origin ${origin} is not permitted in production.`));
    }

    // Development mode
    if (devOrigins.includes(origin) || allowedList.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
      return callback(null, true);
    }

    return callback(new Error(`CORS blocked: Origin ${origin} is not permitted.`));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'x-device-fingerprint', 'x-csrf-token', 'x-requested-with']
}));

app.use(cookieParser());

// Coarse per-IP ceiling for the API (single-host floods); route limiters still apply on top
app.use('/api', apiFloodLimiter);

// Cap the memory held by large bodies being received in parallel (uploads, base64 face frames)
app.use(heavyBodyGuard);

// Body size limits: only the routes that post base64 camera frames need a large JSON body
// (3-4 JPEG frames of ~640x480, well under 10 MB). Everything else is a small form: 1 MB.
// body-parser skips requests already parsed, so the larger parser must be registered first.
const LARGE_JSON_PATHS = [
  '/api/attendance/check-in',
  '/api/attendance/check-out',
  '/api/biometrics/enroll',
  '/api/biometrics/verify-face',
  '/api/auth/verify-concurrent-face',
  '/api/auth/verify-rebinding-face'
];
app.use(LARGE_JSON_PATHS, express.json({ limit: '10mb' }));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb', parameterLimit: 500 }));

// Uploads directory (persistent across deploys on Hostinger) is created by config/storage.js

// Protected / Authenticated Secure Uploads Route (AES-256-GCM Decryption + IDOR Protection)
app.use('/uploads', secureFilesRoutes);
app.use('/api/uploads', secureFilesRoutes);

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'Shm Technologies EMS Backend',
    hostinger_ready: true,
    timestamp: new Date().toISOString()
  });
});

// Services diagnostic endpoint. Anonymous callers get only up/down flags; full details (provider error text,
// bot identity, scheduler runs) are limited to a signed-in Admin/HR session to avoid information disclosure.
// Each call probes SMTP + Telegram (results are cached for a minute in the services); still cap it per IP
const healthServicesLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 20, message: 'Too many health checks. Please wait a minute.' });
app.get('/api/health/services', healthServicesLimiter, async (req, res) => {
  const session = req.cookies?.shm_session ? await resolveSessionUser(req.cookies.shm_session).catch(() => ({})) : {};
  const isPrivileged = ['Admin', 'HR'].includes(session.user?.role);
  const [emailStatus, telegramStatus] = await Promise.all([
    verifyEmailService(),
    verifyTelegramService()
  ]);

  // Public endpoint: job status and times only (no error text, results or host names)
  const schedulers = await getSchedulerStatus()
    .then((rows) => rows.map((r) => ({ task: r.task, status: r.last_status, lastStartedAt: r.last_started_at, lastFinishedAt: r.last_finished_at, runCount: r.run_count, intervalMinutes: r.interval_minutes, overdue: r.overdue })))
    .catch(() => []);
  if (!isPrivileged) {
    return res.json({
      timestamp: new Date().toISOString(),
      email: { configured: Boolean(emailStatus.configured), verified: Boolean(emailStatus.verified) },
      telegram: { configured: Boolean(telegramStatus.configured), verified: Boolean(telegramStatus.verified) },
      schedulers: schedulers.map((s) => ({ task: s.task, status: s.status, overdue: s.overdue }))
    });
  }
  res.json({
    nodeEnv: process.env.NODE_ENV || 'development',
    timestamp: new Date().toISOString(),
    email: emailStatus,
    telegram: telegramStatus,
    schedulers
  });
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/employees', employeeRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/tasks', taskRoutes);
app.use('/api/payroll', payrollRoutes);
app.use('/api/rewards', rewardRoutes);
app.use('/api/geo', geoRoutes);
app.use('/api/security', securityRoutes);
app.use('/api/push', pushRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api/careers', careerRoutes);
app.use('/api/requests', requestRoutes);
app.use('/api/downloads', downloadRoutes);
app.use('/api/biometrics', biometricsRoutes);
app.use('/api/shifts', shiftRoutes);

// Unknown API paths: JSON 404 instead of Express's default HTML page (which echoes the path)
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// Global Error Handler (Multer limits, upload errors, uncaught errors)
const MULTER_ERROR_MESSAGES = {
  LIMIT_FILE_SIZE: 'File size exceeds maximum allowed limit (PDF/DOC: max 10MB, Images: max 5MB).',
  LIMIT_FILE_COUNT: 'Too many files in one upload.',
  LIMIT_UNEXPECTED_FILE: 'Unexpected upload field.',
  LIMIT_PART_COUNT: 'Too many parts in the upload form.',
  LIMIT_FIELD_KEY: 'An upload form field name is too long.',
  LIMIT_FIELD_VALUE: 'An upload form field value is too long.',
  LIMIT_FIELD_COUNT: 'Too many fields in the upload form.'
};
app.use((err, req, res, next) => {
  if (err.name === 'MulterError' || err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ error: MULTER_ERROR_MESSAGES[err.code] || `Upload error: ${err.message || 'invalid upload.'}` });
  }
  if (err && typeof err.message === 'string' && err.message.startsWith('CORS blocked')) {
    return res.status(403).json({ error: 'Origin not allowed.' });
  }
  // Only client errors that are explicitly safe to show (body-parser 4xx, upload rejections) echo their message;
  // anything else goes to the sanitized handler below so DB/internal error text never reaches the client.
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'The request is too large. Please send a smaller file or shorter text.' });
  }
  if (err && (err.expose || (err.status >= 400 && err.status < 500))) {
    return res.status(err.status || 400).json({ error: err.message || 'Request error' });
  }
  next(err);
});

// Robust Single-Deployment Static Frontend Support (Hostinger cPanel/VPS dist fallback)
const candidateDistDirs = [
  path.join(__dirname, '..', 'dist'),
  path.join(__dirname, 'dist'),
  path.join(process.cwd(), 'dist'),
  path.join(process.cwd(), 'server', 'dist')
];

const resolvedDistDir = candidateDistDirs.find(d => fs.existsSync(d) && fs.existsSync(path.join(d, 'index.html')));

if (resolvedDistDir) {
  console.log(`✅ [STATIC] Serving frontend from: ${resolvedDistDir}`);
  app.use(express.static(resolvedDistDir, {
    // Content-hashed files under /assets never change for a given name — cache them
    // for a year. Everything else (index.html, sw.js) must always be revalidated so
    // a new deploy is picked up immediately.
    etag: true,
    setHeaders: (res, filePath) => {
      if (/[\\/]assets[\\/]/.test(filePath)) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      } else {
        res.setHeader('Cache-Control', 'no-cache');
      }
    },
  }));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) {
      return next();
    }
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(resolvedDistDir, 'index.html'));
  });
} else {
  console.warn('⚠️ [STATIC] No dist folder with index.html found. Checked:', candidateDistDirs);
}


// Global Error Handler (Sanitized for OWASP A10) — Express needs all 4 parameters to treat it as an error handler
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error('Server error event:', err.message || err);
  const status = err.status || 500;
  const isProd = process.env.NODE_ENV === 'production';
  res.status(status).json({ 
    error: isProd && status === 500 ? 'An internal server error occurred.' : (err.message || 'Internal Server Error')
  });
});

// Start Server
const server = app.listen(PORT, HOST, async () => {
  console.log(`🚀 Shm Technologies Backend Server running on http://${HOST}:${PORT}`);
  
  // Attach unified WebSocket Server
  try {
    initWebSocketServer(server);
  } catch (wsErr) {
    console.error('WebSocket server initialization error:', wsErr.message);
  }

  await testConnection();

  // Auth tables/columns (device_rebinding_requests, password_reset_otps, override-attempt columns) are created
  // only once the DB is reachable; retry with backoff instead of failing once at import time.
  (async function initAuthTablesWithRetry(attempt = 1) {
    try {
      await initAuthTables();
      if (attempt > 1) console.log(`✅ [AUTH] Auth tables initialized (attempt ${attempt})`);
    } catch (authInitErr) {
      const delayMs = Math.min(60000, 5000 * attempt);
      console.error(`Error initializing auth tables (attempt ${attempt}): ${authInitErr.message}. Retrying in ${delayMs / 1000}s`);
      if (attempt < 10) setTimeout(() => initAuthTablesWithRetry(attempt + 1), delayMs);
    }
  })();

  // Persistent uploads: recover files left in earlier build folders, encrypt any pending imports.
  try { await prepareUploadStorage(); } catch (e) { console.error('[STORAGE] prepare error:', e.message); }
  // Read-only: warn loudly if stored files need a legacy key or cannot be decrypted (key changed/missing)
  checkStoredFileKeysOnBoot().catch(() => {});

  await initDailyPunchTable();
  await ensureShiftTablesExist();
  // Append-only audit trail for destructive / sensitive Admin & HR actions
  try { await ensureAdminAuditTable(); } catch (e) { console.error('[AUDIT] table init error:', e.message); }

  // Idempotent DB structure sync (unique employee_id key, drop attendance audit columns).
  try { await runDbStructureBootstrap(); } catch (e) { console.error('[DB] structure bootstrap error:', e.message); }

  // One-time admin bootstrap (runs only if a .admin-seed.json file was shipped; self-deletes).
  try { await runAdminSeedBootstrap(); } catch (e) { console.error('[SEED] bootstrap error:', e.message); }

  // Safe Diagnostic Verification on Boot
  try {
    const emailHealth = await verifyEmailService();
    if (emailHealth.verified) {
      console.log(`📧 [EMAIL SERVICE] SMTP Online: ${emailHealth.host}:${emailHealth.port} (secure: ${emailHealth.secure})`);
    } else {
      console.warn(`⚠️ [EMAIL SERVICE] SMTP Notice: ${emailHealth.error || emailHealth.reason || 'Unverified'}`);
    }

    const tgHealth = await verifyTelegramService();
    if (tgHealth.verified) {
      console.log(`📱 [TELEGRAM SERVICE] Bot Online: @${tgHealth.botUsername} (Recipients: ${tgHealth.chatIdsCount})`);
    } else {
      console.warn(`⚠️ [TELEGRAM SERVICE] Bot Notice: ${tgHealth.error || tgHealth.reason || 'Unverified'}`);
    }
  } catch (diagErr) {
    console.error('Service diagnostic notice:', diagErr.message);
  }

  // Pre-load Node.js Face Recognition Engine into WASM memory
  try {
    await initFaceRecognitionEngine();
  } catch (faceErr) {
    console.error('Face recognition initialization warning:', faceErr.message);
  }

  // Background jobs: one runner, DB-locked per job, skipped if another instance ran it recently,
  // last run recorded in scheduler_runs (see services/scheduler.js). All jobs are idempotent.
  scheduleJob({ task: 'leave_allocation', intervalMs: 6 * 60 * 60 * 1000, initialDelayMs: 4000, fn: runMonthlyAllocation });
  scheduleJob({ task: 'onboarding_reminders', intervalMs: 60 * 60 * 1000, initialDelayMs: 10000, fn: checkAndDispatchPendingOnboardingReminders });
  scheduleJob({ task: 'birthday_greetings', intervalMs: 12 * 60 * 60 * 1000, initialDelayMs: 3000, fn: checkAndSendBirthdayGreetings });
  scheduleJob({ task: 'leave_auto_reject', intervalMs: 5 * 60 * 1000, initialDelayMs: 8000, fn: runLeaveAutoRejectJob });
  // After allocation (4s): give back paid leave payroll holds beyond the rules (current month / later months' leave)
  scheduleJob({ task: 'payroll_leave_reconcile', intervalMs: 6 * 60 * 60 * 1000, initialDelayMs: 20000, fn: reconcilePayrollLeaveHolds });
  console.log('✅ [SCHEDULER] Background jobs registered: leave_allocation (6h), onboarding_reminders (1h), birthday_greetings (12h), leave_auto_reject (5m), payroll_leave_reconcile (6h)');
});

// Graceful Shutdown for Hostinger / PM2 / Passenger Lifecycle
const handleGracefulShutdown = (signal) => {
  console.log(`Received ${signal}. Shutting down gracefully...`);
  stopAllJobs();
  server.close(() => {
    console.log('HTTP server closed.');
    process.exit(0);
  });
};

// Safety net: Express 4 doesn't catch errors thrown in async route handlers, and Node exits on an unhandled
// rejection, so one malformed request could take the whole API down. Log it and keep serving.
process.on('unhandledRejection', (reason) => {
  console.error('[UNHANDLED REJECTION]', reason instanceof Error ? reason.stack : reason);
});
process.on('SIGTERM', () => handleGracefulShutdown('SIGTERM'));
process.on('SIGINT', () => handleGracefulShutdown('SIGINT'));

export default app;
