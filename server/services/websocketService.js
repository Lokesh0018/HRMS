import { WebSocketServer, WebSocket } from 'ws';
import jwt from 'jsonwebtoken';
import { JWT_SECRET } from '../config/index.js';
import pool from '../config/db.js';

let wss = null;
const connectedClients = new Map(); // ws -> { userId, role, email, full_name, employee_id, token, isAlive }

function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader) return cookies;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx !== -1) {
      const key = pair.substring(0, idx).trim();
      const val = pair.substring(idx + 1).trim();
      try {
        cookies[key] = decodeURIComponent(val);
      } catch {
        cookies[key] = val;
      }
    }
  }
  return cookies;
}

const IS_PRODUCTION = process.env.NODE_ENV === 'production';

// Browser origins allowed to open the WebSocket. Mirrors the HTTP CORS allow-list
// (CLIENT_URL + ALLOWED_ORIGINS). Validating Origin on the handshake prevents
// Cross-Site WebSocket Hijacking (CSWSH): a malicious page cannot forge Origin,
// so it can no longer open this cookie-authenticated socket on a victim's behalf.
function getAllowedOrigins() {
  const list = new Set();
  const add = (v) => {
    if (!v || !v.trim()) return;
    const trimmed = v.trim().replace(/\/+$/, ''); // env value (trusted, short)
    list.add(trimmed);
    try { list.add(new URL(trimmed).origin); } catch { /* keep raw value only */ }
  };
  add(process.env.CLIENT_URL);
  (process.env.ALLOWED_ORIGINS || '').split(',').forEach(add);
  return list;
}

function isAllowedWsOrigin(origin, req) {
  // Non-browser clients (native/CLI) don't send an Origin header; they can't be a
  // CSWSH vector (no ambient cookie from a victim's browser), so allow them through
  // to the token check below.
  if (!origin) return true;
  // A real Origin is scheme://host[:port]; refuse oversized values before any parsing
  if (origin.length > 300) return false;
  let parsed;
  try { parsed = new URL(origin); } catch { return false; }
  const host = parsed.host;

  // Same-origin request (Origin host matches the Host the request arrived on).
  const reqHost = req.headers['x-forwarded-host'] || req.headers.host;
  if (reqHost && host === reqHost) return true;

  // Compare the normalised origin (URL.origin never has a trailing slash). Stripping slashes with /\/+$/ on the
  // raw header was quadratic: a 16 KB Origin of slashes blocked the event loop for seconds per handshake.
  const allowed = getAllowedOrigins();
  if (allowed.has(parsed.origin)) return true;

  // Localhost is permitted for local development only.
  if (!IS_PRODUCTION && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true;

  return false;
}

// ---- Connection caps (memory / file-descriptor exhaustion) ----
// Per IP counts every open socket (an office NAT shares one IP, so it is generous); per user keeps the newest
// few tabs and closes the oldest; the global ceiling protects the single shared-hosting process.
const WS_MAX_PER_IP = Number(process.env.WS_MAX_PER_IP) || 300;
const WS_MAX_PER_USER = Number(process.env.WS_MAX_PER_USER) || 8;
const WS_MAX_TOTAL = Number(process.env.WS_MAX_TOTAL) || 3000;
const WS_MAX_MESSAGES_PER_MINUTE = 120; // the client sends almost nothing; this only stops floods
const WS_MAX_BUFFERED_BYTES = 1024 * 1024; // a client that never reads is dropped instead of buffering forever
const ipSocketCounts = new Map();

// Same notion of client IP as Express with `trust proxy` = 1: the last X-Forwarded-For hop (added by the
// hosting proxy), else the socket address.
function wsClientIp(req) {
  const xff = String(req.headers['x-forwarded-for'] || '');
  const last = xff.split(',').map((s) => s.trim()).filter(Boolean).pop();
  return (last || req.socket?.remoteAddress || 'unknown').slice(0, 64);
}

/**
 * Initialize WebSocket Server attached to the existing HTTP server instance
 */
export function initWebSocketServer(httpServer) {
  wss = new WebSocketServer({
    server: httpServer,
    path: '/ws',
    // Clients only send tiny {type:'ping'} frames; cap frame size (ws default is 100 MiB) to block memory-exhaustion DoS
    maxPayload: 16 * 1024,
    verifyClient: (info, done) => {
      const origin = info.origin || info.req.headers.origin;
      if (!isAllowedWsOrigin(origin, info.req)) {
        console.warn(`⚠️ [WEBSOCKET] Rejected handshake from disallowed Origin: ${origin}`);
        return done(false, 403, 'Forbidden origin');
      }
      return done(true);
    }
  });

  console.log('✅ [WEBSOCKET] Real-Time WebSocket Server initialized on path /ws');

  wss.on('connection', async (ws, req) => {
    // Count the socket against its IP for its whole lifetime (authenticated or not)
    const clientIp = wsClientIp(req);
    const ipCount = ipSocketCounts.get(clientIp) || 0;
    if (ipCount >= WS_MAX_PER_IP || wss.clients.size > WS_MAX_TOTAL) {
      try { ws.close(1013, 'Too many connections. Try again later.'); } catch { /* best-effort */ }
      return;
    }
    ipSocketCounts.set(clientIp, ipCount + 1);
    let ipReleased = false;
    const releaseIp = () => {
      if (ipReleased) return;
      ipReleased = true;
      const left = (ipSocketCounts.get(clientIp) || 1) - 1;
      if (left <= 0) ipSocketCounts.delete(clientIp); else ipSocketCounts.set(clientIp, left);
    };
    ws.once('close', releaseIp);

    try {
      const cookies = parseCookies(req.headers.cookie);
      // Strictly authenticate via HttpOnly session cookie or explicit Sec-WebSocket-Protocol header
      const token = cookies['shm_session'] || req.headers['sec-websocket-protocol'];

      if (!token) {
        ws.close(4001, 'Authentication token required.');
        return;
      }

      let decoded;
      try {
        decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
      } catch {
        ws.close(4002, 'Invalid or expired session token.');
        return;
      }

      const userId = decoded?.userId;
      // Activation (temp) tokens are never session tokens
      if (!userId || decoded.isTemp) {
        ws.close(4003, 'Invalid token payload.');
        return;
      }

      // Verify active user in database
      const [uRows] = await pool.query(
        'SELECT id, email, full_name, role, designation, employee_id, status, active_session_token FROM users WHERE id = ?',
        [userId]
      );

      if (uRows.length === 0 || uRows[0].status === 'Terminated') {
        ws.close(4004, 'User account is inactive or not found.');
        return;
      }

      const user = uRows[0];

      // Global single active session check (Applies to ALL roles)
      if (!user.active_session_token || user.active_session_token !== token) {
        ws.close(4005, 'Session expired or invalidated.');
        return;
      }

      ws.isAlive = true;
      ws.userId = user.id;
      ws.userRole = user.role;
      ws.userEmail = user.email;
      ws.userFullName = user.full_name;
      ws.userEmployeeId = user.employee_id;
      ws.token = token;

      // Server-side session time limit enforcement (30-minute lifetime tracking)
      let expiryTimer = null;
      if (decoded.exp) {
        const nowSec = Math.floor(Date.now() / 1000);
        const timeUntilExpiryMs = Math.max(0, (decoded.exp - nowSec) * 1000);

        expiryTimer = setTimeout(() => {
          const payload = JSON.stringify({
            event: 'SESSION_EXPIRED',
            data: {
              type: 'SESSION_EXPIRED',
              reason: 'TIME_LIMIT_REACHED',
              message: 'Your session was ended because this account reached its session time limit.'
            },
            timestamp: new Date().toISOString()
          });
          safeSend(ws, payload);
          setTimeout(() => {
            try {
              ws.close(4002, 'Session time limit reached.');
            } catch { /* best-effort; failure is non-fatal */ }
          }, 200);
        }, timeUntilExpiryMs);
      }

      // The socket may have closed while the DB lookup was running: don't register a dead socket
      if (ws.readyState !== WebSocket.OPEN) {
        if (expiryTimer) clearTimeout(expiryTimer);
        return;
      }

      // Per-user cap: keep the newest WS_MAX_PER_USER sockets, close the oldest ones (4004 = no auto-reconnect)
      const sameUser = [];
      for (const [otherWs, meta] of connectedClients.entries()) {
        if (meta.userId === user.id) sameUser.push(otherWs);
      }
      while (sameUser.length >= WS_MAX_PER_USER) {
        const oldest = sameUser.shift();
        const meta = connectedClients.get(oldest);
        if (meta?.expiryTimer) clearTimeout(meta.expiryTimer);
        connectedClients.delete(oldest);
        try { oldest.close(4004, 'Too many open tabs for this account.'); } catch { /* best-effort */ }
      }

      connectedClients.set(ws, {
        userId: user.id,
        role: user.role,
        email: user.email,
        full_name: user.full_name,
        employee_id: user.employee_id,
        token,
        expiryTimer
      });

      // Internal WebSocket pong handler
      ws.on('pong', () => {
        ws.isAlive = true;
      });

      let msgWindowStart = Date.now();
      let msgCount = 0;
      ws.on('message', (raw) => {
        const nowMs = Date.now();
        if (nowMs - msgWindowStart > 60000) { msgWindowStart = nowMs; msgCount = 0; }
        if (++msgCount > WS_MAX_MESSAGES_PER_MINUTE) {
          try { ws.close(1008, 'Too many messages.'); } catch { /* best-effort */ }
          return;
        }
        try {
          const parsed = JSON.parse(raw.toString());
          if (parsed.type === 'ping') {
            safeSend(ws, JSON.stringify({ type: 'pong', timestamp: Date.now() }));
          }
        } catch {
          // ignore non-json messages
        }
      });

      ws.on('close', () => {
        if (expiryTimer) clearTimeout(expiryTimer);
        connectedClients.delete(ws);
      });

      ws.on('error', (err) => {
        console.error(`[WEBSOCKET] Client error for user ${user.id}:`, err.message);
        if (expiryTimer) clearTimeout(expiryTimer);
        connectedClients.delete(ws);
      });

      // Send initial connection acknowledgement
      ws.send(JSON.stringify({
        event: 'connection:established',
        data: {
          userId: user.id,
          role: user.role,
          serverTime: new Date().toISOString()
        }
      }));

    } catch (err) {
      console.error('[WEBSOCKET] Connection error:', err.message);
      try {
        ws.close(4000, 'Server connection error.');
      } catch { /* best-effort; failure is non-fatal */ }
    }
  });

  // Internal connection health check every 30 seconds (no external HTTP endpoints)
  const pingInterval = setInterval(() => {
    if (!wss) return;
    revalidateSessions().catch((err) => console.error('[WEBSOCKET] Session revalidation error:', err.message));
    wss.clients.forEach((ws) => {
      if (ws.isAlive === false) {
        connectedClients.delete(ws);
        return ws.terminate();
      }
      ws.isAlive = false;
      try {
        ws.ping();
      } catch {
        connectedClients.delete(ws);
      }
    });
  }, 30000);

  wss.on('close', () => {
    clearInterval(pingInterval);
  });

  return wss;
}

/**
 * Close sockets whose session was revoked server-side since the handshake (password reset, termination,
 * admin-forced logout, a newer login on another node...). Otherwise a socket opened with a revoked token
 * would keep receiving that user's real-time events until it disconnects on its own.
 */
async function revalidateSessions() {
  if (connectedClients.size === 0) return;
  const userIds = [...new Set(Array.from(connectedClients.values()).map((m) => m.userId))];
  const [rows] = await pool.query(
    'SELECT id, status, active_session_token FROM users WHERE id IN (?)',
    [userIds]
  );
  const byId = new Map(rows.map((r) => [String(r.id), r]));
  for (const [ws, meta] of connectedClients.entries()) {
    const row = byId.get(String(meta.userId));
    if (!row || row.status === 'Terminated' || !row.active_session_token || row.active_session_token !== meta.token) {
      if (meta.expiryTimer) clearTimeout(meta.expiryTimer);
      connectedClients.delete(ws);
      try {
        ws.close(4004, 'Session ended.');
      } catch { /* best-effort; failure is non-fatal */ }
    }
  }
}

/**
 * Safely send an event payload to a WebSocket client
 */
function safeSend(ws, payloadString) {
  if (ws.readyState === WebSocket.OPEN) {
    if (ws.bufferedAmount > WS_MAX_BUFFERED_BYTES) {
      // Slow / non-reading client: drop it rather than letting its send buffer grow without bound
      connectedClients.delete(ws);
      try { ws.terminate(); } catch { /* best-effort */ }
      return;
    }
    try {
      ws.send(payloadString);
    } catch (err) {
      console.error('[WEBSOCKET] Failed to send message:', err.message);
    }
  }
}

/**
 * Emit an event to a specific user by userId
 */
export function emitToUser(userId, event, data = {}) {
  const payload = JSON.stringify({
    event,
    data,
    timestamp: new Date().toISOString()
  });

  for (const [ws, meta] of connectedClients.entries()) {
    if (meta.userId === userId) {
      safeSend(ws, payload);
    }
  }
}

/**
 * Emit an event to users matching specific roles (e.g. ['Admin'], ['Admin', 'HR'])
 */
export function emitToRoles(roles = [], event, data = {}) {
  const allowedRoles = Array.isArray(roles) ? roles : [roles];
  const payload = JSON.stringify({
    event,
    data,
    timestamp: new Date().toISOString()
  });

  for (const [ws, meta] of connectedClients.entries()) {
    if (allowedRoles.includes(meta.role)) {
      safeSend(ws, payload);
    }
  }
}

/**
 * Broadcast an event to all authenticated connected clients
 */
export function emitToAll(event, data = {}) {
  const payload = JSON.stringify({
    event,
    data,
    timestamp: new Date().toISOString()
  });

  for (const ws of connectedClients.keys()) {
    safeSend(ws, payload);
  }
}

/**
 * Invalidate previous active sessions for a user on concurrent login (Pure Session Replacement)
 * Sends SESSION_REPLACED event to the old session connection specifically, then closes cleanly.
 */
export function invalidateOldUserSessions(userId, newSessionToken) {
  const payload = JSON.stringify({
    event: 'SESSION_REPLACED',
    data: {
      type: 'SESSION_REPLACED',
      reason: 'NEW_LOGIN',
      message: 'Your session was ended because this account was signed in on another device.'
    },
    timestamp: new Date().toISOString()
  });

  for (const [ws, meta] of connectedClients.entries()) {
    if (meta.userId === userId && meta.token !== newSessionToken) {
      // Deliver realtime notification directly to the superseded connection
      safeSend(ws, payload);
      setTimeout(() => {
        try {
          ws.close(4005, 'Session superseded by newer login.');
        } catch { /* best-effort; failure is non-fatal */ }
      }, 200);
    }
  }
}


/**
 * Close a user's sockets after a voluntary logout.
 * Unlike invalidateOldUserSessions, this sends no SESSION_REPLACED event,
 * so the client doesn't show the "signed in on another device" notice.
 * Close code 4004 is on the client's no-reconnect list.
 */
export function closeUserSessionsOnLogout(userId) {
  for (const [ws, meta] of connectedClients.entries()) {
    if (meta.userId === userId) {
      try {
        ws.close(4004, 'Logged out.');
      } catch { /* best-effort; failure is non-fatal */ }
    }
  }
}

/**
 * Retrieve current connection metrics
 */
export function getWebSocketMetrics() {
  return {
    totalClients: connectedClients.size,
    clients: Array.from(connectedClients.values()).map(c => ({
      userId: c.userId,
      role: c.role,
      email: c.email
    }))
  };
}
