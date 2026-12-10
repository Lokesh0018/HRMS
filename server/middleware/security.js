// Security Middleware: Headers, Multi-tier Rate Limiting, and File Validation
// OWASP Top 10:2025 Hardened Implementation
import crypto from 'crypto';

// 0. Response safety net: never send credential columns to the browser, even if a handler
//    accidentally returns a full `users` row (defence in depth; handlers already build explicit objects).
const NEVER_SEND = new Set(['password_hash', 'active_session_token', 'otp_hash', 'reset_token', 'token_hash']);
function scrubSecrets(value, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 8 || Buffer.isBuffer(value) || value instanceof Date) return value;
  if (Array.isArray(value)) { value.forEach((v) => scrubSecrets(v, depth + 1)); return value; }
  for (const k of Object.keys(value)) {
    if (NEVER_SEND.has(k)) delete value[k];
    else scrubSecrets(value[k], depth + 1);
  }
  return value;
}
export const scrubSensitiveResponse = (req, res, next) => {
  const json = res.json.bind(res);
  res.json = (body) => json(scrubSecrets(body));
  next();
};

// 1. Production Security Headers Middleware
export const securityHeaders = (req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  // Legacy XSS auditor is removed from browsers and could be abused for info leaks; CSP covers XSS
  res.setHeader('X-XSS-Protection', '0');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(self), microphone=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');

  // API Caching Protection (Prevent caching of authenticated / private API responses)
  if (req.path && (req.path.startsWith('/api') || req.baseUrl?.startsWith('/api'))) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
  }

  // Content Security Policy. The built app ships one external module script (no inline code) and face
  // recognition runs server-side, so scripts need no 'unsafe-inline'/'unsafe-eval'. Extra API/WebSocket
  // origins (e.g. a separate API domain) can be added with CSP_CONNECT_EXTRA="https://api.example.com wss://api.example.com".
  const connectExtra = (process.env.CSP_CONNECT_EXTRA || '').trim();
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; " +
    "script-src 'self' blob:; " +
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " + // React inline style attributes
    "font-src 'self' https://fonts.gstatic.com data:; " +
    "img-src 'self' data: blob: https:; " +
    `connect-src 'self' ws: wss:${connectExtra ? ' ' + connectExtra : ''}; ` +
    "media-src 'self' blob: data:; " +
    "worker-src 'self' blob:; " +
    "object-src 'none'; " +
    "base-uri 'self'; " +
    "form-action 'self'; " +
    "frame-ancestors 'self'; " +
    "upgrade-insecure-requests;"
  );

  if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  }

  // Remove fingerprinting headers
  res.removeHeader('X-Powered-By');
  next();
};

// 2. In-Memory Sliding Window Rate Limiter Store
const rateLimitMap = new Map();

// Memory bound: keys include attacker-controlled parts (IP, typed identifier/email), so cap both the number
// of entries and the length of each key part. When full, expired entries are swept first, then the oldest
// entries (Map keeps insertion order) are evicted.
const RATE_LIMIT_MAX_KEYS = Number(process.env.RATE_LIMIT_MAX_KEYS) || 50000;
function sweepExpired(now = Date.now()) {
  for (const [key, record] of rateLimitMap.entries()) {
    if (now > record.resetTime) rateLimitMap.delete(key);
  }
}
function rlSet(key, record) {
  if (!rateLimitMap.has(key) && rateLimitMap.size >= RATE_LIMIT_MAX_KEYS) {
    sweepExpired();
    if (rateLimitMap.size >= RATE_LIMIT_MAX_KEYS) {
      let toDrop = Math.ceil(RATE_LIMIT_MAX_KEYS / 10);
      for (const k of rateLimitMap.keys()) {
        rateLimitMap.delete(k);
        if (--toDrop <= 0) break;
      }
    }
  }
  rateLimitMap.set(key, record);
}
// Long user-typed key parts (identifier, email) are replaced by a short hash so one request can't park
// megabytes of string in the map.
export function safeKeyPart(value, max = 128) {
  const str = String(value ?? '');
  return str.length <= max ? str : 'h:' + crypto.createHash('sha256').update(str).digest('hex').slice(0, 32);
}

// Periodic cleanup of expired rate limit windows every 5 minutes
setInterval(() => sweepExpired(), 5 * 60 * 1000).unref?.();

export const clearRateLimitKey = (key) => {
  if (key) rateLimitMap.delete(key);
};

export const clearAllRateLimits = () => {
  rateLimitMap.clear();
};

// Rate-limit key IP. Never read X-Forwarded-For directly: its first entry is client-controlled and would let
// anyone rotate keys at will. req.ip honours app.set('trust proxy', ...) in index.js (one trusted hop).
const rateLimitIp = (req) => req.ip || req.socket?.remoteAddress || '127.0.0.1';

// Failed logins allowed per IP (all accounts combined) per auth window; an office NAT shares one IP, so keep it generous
const AUTH_IP_FAILURE_CAP = Number(process.env.AUTH_IP_FAILURE_CAP) || 60;

export const createRateLimiter = ({
  windowMs = 15 * 60 * 1000,
  max = 50,
  message = 'Too many requests, please try again later.',
  keyGenerator = null,
  isAuthLimiter = false,
  // Count the attempt up front (so parallel bursts are still capped) but give it back when the request
  // ends in an error. Used for "create" endpoints where only successful submissions should consume quota.
  refundOnError = false
}) => {
  return (req, res, next) => {
    const ip = rateLimitIp(req);

    let key;
    if (typeof keyGenerator === 'function') {
      key = safeKeyPart(keyGenerator(req), 256);
    } else if (isAuthLimiter) {
      const identifier = safeKeyPart(String(req.body?.identifier || req.body?.email || req.body?.username || 'anon').trim().toLowerCase());
      key = `auth:${ip}:${identifier}`;
    } else {
      // Use the route PATTERN (e.g. /apply/:jobId), not the concrete URL: otherwise every distinct id or
      // junk path gets its own counter, which both bypasses the limit and grows the map without bound.
      key = `${req.baseUrl || ''}${req.route?.path || req.path}:${ip}`;
    }

    const now = Date.now();
    const record = rateLimitMap.get(key);

    if (record && now <= record.resetTime && record.count >= max) {
      const retryAfter = Math.ceil((record.resetTime - now) / 1000);
      res.setHeader('Retry-After', retryAfter);
      res.setHeader('X-RateLimit-Limit', max);
      res.setHeader('X-RateLimit-Remaining', 0);
      res.setHeader('X-RateLimit-Reset', Math.ceil(record.resetTime / 1000));
      return res.status(429).json({
        // The web client displays `error`, so carry the limiter's specific message there
        error: message,
        message,
        retryAfterSeconds: retryAfter
      });
    }

    // Attach response finish listener for Auth rate limiters:
    if (isAuthLimiter) {
      // Password-spraying guard: the per-account key above lets one IP try a few passwords on MANY accounts,
      // so also cap failed attempts per IP across all identifiers.
      const sprayKey = 'authip:' + ip;
      const spray = rateLimitMap.get(sprayKey);
      if (spray && now <= spray.resetTime && spray.count >= AUTH_IP_FAILURE_CAP) {
        const retryAfter = Math.ceil((spray.resetTime - now) / 1000);
        res.setHeader('Retry-After', retryAfter);
        return res.status(429).json({ error: 'Too many requests. Please try again later.', message, retryAfterSeconds: retryAfter });
      }
      res.on('finish', () => {
        if (res.statusCode === 401 || res.statusCode === 400) {
          const s2 = rateLimitMap.get(sprayKey);
          if (!s2 || Date.now() > s2.resetTime) rlSet(sprayKey, { count: 1, resetTime: Date.now() + windowMs });
          else s2.count += 1;
        }
      });
      res.on('finish', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          rateLimitMap.delete(key);
        } else if (res.statusCode === 401 || res.statusCode === 400) {
          // Increment failed attempt counter
          const existing = rateLimitMap.get(key);
          if (!existing || Date.now() > existing.resetTime) {
            rlSet(key, { count: 1, resetTime: Date.now() + windowMs });
          } else {
            existing.count += 1;
          }
        }
      });
      return next();
    }

    // Standard rate limiter flow
    let current = record;
    if (!record || now > record.resetTime) {
      current = { count: 1, resetTime: now + windowMs };
      rlSet(key, current);
    } else {
      record.count += 1;
    }
    res.setHeader('X-RateLimit-Limit', max);
    res.setHeader('X-RateLimit-Remaining', Math.max(0, max - current.count));
    res.setHeader('X-RateLimit-Reset', Math.ceil(current.resetTime / 1000));

    if (refundOnError) {
      let settled = false;
      const settle = () => {
        if (settled) return;
        settled = true;
        // Refund failed/aborted attempts (validation errors, conflicts, client disconnects)
        if (!res.writableFinished || res.statusCode >= 400) {
          const rec = rateLimitMap.get(key);
          if (rec === current && rec.count > 0) rec.count -= 1;
        }
      };
      res.on('finish', settle);
      res.on('close', settle);
    }

    next();
  };
};

// Per-user limiter for authenticated "create" endpoints that notify reviewers (email / push / Telegram).
// Generous enough that real employees never hit it; stops one account from flooding admins' inboxes.
export const createUserActionLimiter = ({ name, windowMs, max, message }) => createRateLimiter({
  windowMs,
  max,
  refundOnError: true,
  keyGenerator: (req) => `${name}:${req.user?.id || rateLimitIp(req)}`,
  message
});

// Coarse per-IP ceiling for the whole API (single-host floods). Office NAT shares one IP, so it is high.
export const apiFloodLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: Number(process.env.API_IP_MAX_PER_MINUTE) || 1500,
  keyGenerator: (req) => `apiflood:${rateLimitIp(req)}`,
  message: 'Too many requests from this network. Please slow down.'
});

// Concurrent long-lived stream slots (SSE / WebSocket) per key with a global ceiling.
// acquire() returns a release function, or null when the cap is reached.
export function createConnectionSlots({ perKey, total }) {
  const counts = new Map();
  let all = 0;
  return {
    acquire(key) {
      const k = safeKeyPart(key, 128);
      const n = counts.get(k) || 0;
      if (n >= perKey || all >= total) return null;
      counts.set(k, n + 1);
      all += 1;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        all = Math.max(0, all - 1);
        const left = (counts.get(k) || 1) - 1;
        if (left <= 0) counts.delete(k); else counts.set(k, left);
      };
    },
    count(key) { return counts.get(safeKeyPart(key, 128)) || 0; },
    get total() { return all; }
  };
}

// In-flight budget for large request bodies (multipart uploads, base64 face frames). Bodies are buffered in
// memory (multer memoryStorage / express.json), so many parallel big uploads could exhaust the host's RAM.
// Requests whose declared size is <= SMALL_BODY_BYTES are never counted.
const SMALL_BODY_BYTES = 1024 * 1024;
const HEAVY_BODY_BUDGET = Number(process.env.MAX_INFLIGHT_UPLOAD_BYTES) || 256 * 1024 * 1024;
const UNKNOWN_LENGTH_WEIGHT = 100 * 1024 * 1024; // chunked bodies without Content-Length
let heavyInFlight = 0;
export const heavyBodyGuard = (req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  const declared = req.headers['content-length'];
  const isChunked = declared === undefined && /chunked/i.test(String(req.headers['transfer-encoding'] || ''));
  const size = declared !== undefined ? Number(declared) : (isChunked ? UNKNOWN_LENGTH_WEIGHT : 0);
  if (!Number.isFinite(size) || size <= SMALL_BODY_BYTES) return next();
  if (heavyInFlight + size > HEAVY_BODY_BUDGET && heavyInFlight > 0) {
    res.setHeader('Retry-After', 10);
    res.setHeader('Connection', 'close');
    return res.status(503).json({ error: 'The server is busy processing other uploads. Please try again in a few seconds.' });
  }
  heavyInFlight += size;
  let released = false;
  const release = () => { if (!released) { released = true; heavyInFlight = Math.max(0, heavyInFlight - size); } };
  res.on('finish', release);
  res.on('close', release);
  next();
};

// Rate limiter for Login: max 10 failed attempts per 15 min window
export const authRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10,
  isAuthLimiter: true,
  message: 'Too many failed login attempts. Please try again later.'
});

// Dual-layer Rate limiter for Forgot-Password:
// Layer 1: Max 3 requests per IP per hour
// Layer 2: Max 5 requests per email/identifier per 24 hours
export const forgotPasswordRateLimiter = (req, res, next) => {
  const ip = rateLimitIp(req);
  const email = String(req.body?.email || '').trim().toLowerCase();

  const ipKey = `fp:ip:${ip}`;
  const emailKey = email ? `fp:email:${safeKeyPart(email)}` : null;
  const now = Date.now();

  // 1. Check IP limit (max 3/hour)
  const ipRecord = rateLimitMap.get(ipKey);
  if (ipRecord && now <= ipRecord.resetTime && ipRecord.count >= 3) {
    const retryAfter = Math.ceil((ipRecord.resetTime - now) / 1000);
    res.setHeader('Retry-After', retryAfter);
    return res.status(429).json({
      error: 'Too many password reset requests. Please try again later.',
      retryAfterSeconds: retryAfter
    });
  }

  // 2. Check Email limit (max 5/24 hours)
  if (emailKey) {
    const emailRecord = rateLimitMap.get(emailKey);
    if (emailRecord && now <= emailRecord.resetTime && emailRecord.count >= 5) {
      const retryAfter = Math.ceil((emailRecord.resetTime - now) / 1000);
      res.setHeader('Retry-After', retryAfter);
      return res.status(429).json({
        error: 'Too many password reset requests. Please try again later.',
        retryAfterSeconds: retryAfter
      });
    }
  }

  // Increment IP tracker
  if (!ipRecord || now > ipRecord.resetTime) {
    rlSet(ipKey, { count: 1, resetTime: now + 60 * 60 * 1000 }); // 1 hour
  } else {
    ipRecord.count += 1;
  }

  // Increment Email tracker
  if (emailKey) {
    const emailRecord = rateLimitMap.get(emailKey);
    if (!emailRecord || now > emailRecord.resetTime) {
      rlSet(emailKey, { count: 1, resetTime: now + 24 * 60 * 60 * 1000 }); // 24 hours
    } else {
      emailRecord.count += 1;
    }
  }

  next();
};

// Rate limiter for Reset-Password token submissions: max 10 requests per 15 min window
export const passwordResetRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Too many password reset attempts. Please try again later.'
});

// Rate limiter for Lockout Code Verification submissions: max 50 requests per 15 min window per IP
export const unlockOverrideRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 50,
  message: 'Too many override verification attempts. Please try again later.'
});

// 3. Safe File Upload Filter for Multer
const ALLOWED_EXTENSIONS = new Set([
  '.pdf', '.png', '.jpg', '.jpeg', '.webp',
  '.doc', '.docx', '.xls', '.xlsx', '.csv', '.txt'
]);

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv',
  'text/plain'
]);

// Upload rejections are user-facing 400s (the global error handler only echoes errors marked `expose`)
const uploadRejection = (message) => Object.assign(new Error(message), { status: 400, expose: true });

export const safeFileFilter = (req, file, cb) => {
  const ext = (file.originalname || '').toLowerCase().match(/\.[^.]+$/)?.[0] || '';

  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return cb(uploadRejection(`File type ${ext || 'unknown'} is not permitted. Only documents, images, and spreadsheets are allowed.`), false);
  }

  if (file.mimetype && !ALLOWED_MIME_TYPES.has(file.mimetype) && file.mimetype !== 'application/octet-stream') {
    return cb(uploadRejection('This file type is not permitted.'), false);
  }

  cb(null, true);
};
