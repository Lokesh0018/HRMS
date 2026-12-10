// Security Middleware: Headers, Multi-tier Rate Limiting, and File Validation
// OWASP Top 10:2025 Hardened Implementation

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

// Periodic cleanup of expired rate limit windows every 5 minutes
setInterval(() => {
  const now = Date.now();
  for (const [key, record] of rateLimitMap.entries()) {
    if (now > record.resetTime) {
      rateLimitMap.delete(key);
    }
  }
}, 5 * 60 * 1000);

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
  isAuthLimiter = false
}) => {
  return (req, res, next) => {
    const ip = rateLimitIp(req);

    let key;
    if (typeof keyGenerator === 'function') {
      key = keyGenerator(req);
    } else if (isAuthLimiter) {
      const identifier = String(req.body?.identifier || req.body?.email || req.body?.username || 'anon').trim().toLowerCase();
      key = `auth:${ip}:${identifier}`;
    } else {
      key = `${req.baseUrl || ''}${req.path}:${ip}`;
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
        error: 'Too many requests. Please try again later.',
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
          if (!s2 || Date.now() > s2.resetTime) rateLimitMap.set(sprayKey, { count: 1, resetTime: Date.now() + windowMs });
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
            rateLimitMap.set(key, { count: 1, resetTime: Date.now() + windowMs });
          } else {
            existing.count += 1;
          }
        }
      });
      return next();
    }

    // Standard rate limiter flow
    if (!record || now > record.resetTime) {
      rateLimitMap.set(key, {
        count: 1,
        resetTime: now + windowMs
      });
      res.setHeader('X-RateLimit-Limit', max);
      res.setHeader('X-RateLimit-Remaining', max - 1);
      return next();
    }

    record.count += 1;
    const remaining = Math.max(0, max - record.count);
    res.setHeader('X-RateLimit-Limit', max);
    res.setHeader('X-RateLimit-Remaining', remaining);
    res.setHeader('X-RateLimit-Reset', Math.ceil(record.resetTime / 1000));

    next();
  };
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
  const emailKey = email ? `fp:email:${email}` : null;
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
    rateLimitMap.set(ipKey, { count: 1, resetTime: now + 60 * 60 * 1000 }); // 1 hour
  } else {
    ipRecord.count += 1;
  }

  // Increment Email tracker
  if (emailKey) {
    const emailRecord = rateLimitMap.get(emailKey);
    if (!emailRecord || now > emailRecord.resetTime) {
      rateLimitMap.set(emailKey, { count: 1, resetTime: now + 24 * 60 * 60 * 1000 }); // 24 hours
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
