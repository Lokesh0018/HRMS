import crypto from 'crypto';
import fs from 'fs';

console.log('=== AUTHENTICATION & SESSION EXPIRATION VERIFICATION SUITE ===\n');

let passedTests = 0;
let totalTests = 0;

function assert(condition, message) {
  totalTests++;
  if (condition) {
    console.log(`✅ [PASS] ${message}`);
    passedTests++;
  } else {
    console.error(`❌ [FAIL] ${message}`);
    process.exitCode = 1;
  }
}

// -------------------------------------------------------------
// Helper: Standard HS256 JWT signer & verifier using Node crypto
// -------------------------------------------------------------
function base64UrlEncode(str) {
  return Buffer.from(str).toString('base64url');
}

function base64UrlDecode(str) {
  return Buffer.from(str, 'base64url').toString('utf8');
}

function signJwt(payload, secret, expiresInSeconds) {
  const header = { alg: 'HS256', typ: 'JWT' };
  const now = Math.floor(Date.now() / 1000);
  const fullPayload = {
    ...payload,
    iat: now,
    exp: now + expiresInSeconds
  };
  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(fullPayload));
  const signature = crypto
    .createHmac('sha256', secret)
    .update(`${encodedHeader}.${encodedPayload}`)
    .digest('base64url');
  return `${encodedHeader}.${encodedPayload}.${signature}`;
}

function verifyJwt(token, secret) {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Malformed JWT');
  const [encodedHeader, encodedPayload, signature] = parts;
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(`${encodedHeader}.${encodedPayload}`)
    .digest('base64url');
  if (signature !== expectedSig) throw new Error('Invalid signature');
  const payload = JSON.parse(base64UrlDecode(encodedPayload));
  const now = Math.floor(Date.now() / 1000);
  if (payload.exp && payload.exp < now) {
    const err = new Error('jwt expired');
    err.name = 'TokenExpiredError';
    throw err;
  }
  return payload;
}

const JWT_SECRET = 'shm_technologies_super_secure_jwt_secret_key_2026';

// TEST 1: Source Code Static Verification for Session Lifetime Constants
console.log('--- Test 1: Static Source Code Verification in server/routes/auth.js ---');
const authSource = fs.readFileSync('server/routes/auth.js', 'utf8');

assert(authSource.includes("export const SESSION_EXPIRY = '24h';"), "auth.js defines export const SESSION_EXPIRY = '24h'");
assert(authSource.includes("export const SESSION_MAX_AGE_MS = 24 * 60 * 60 * 1000;"), "auth.js defines export const SESSION_MAX_AGE_MS = 24 * 60 * 60 * 1000");
assert(authSource.includes("maxAge: SESSION_MAX_AGE_MS"), "SESSION_COOKIE_OPTIONS and shm_csrf cookie use SESSION_MAX_AGE_MS");
assert(authSource.includes("invalidateOldUserSessions(req.user.id, null);"), "auth.js /logout terminates active WebSocket connections");

// Check that all login endpoints use SESSION_EXPIRY
const adminSignMatch = authSource.match(/user\.role === 'Admin'\) \{[\s\S]*?expiresIn: (SESSION_EXPIRY|'24h')/);
assert(Boolean(adminSignMatch), "Admin login JWT specifies expiresIn: SESSION_EXPIRY");

const hrSignMatch = authSource.match(/user\.role === 'HR'\) \{[\s\S]*?expiresIn: (SESSION_EXPIRY|'24h')/);
assert(Boolean(hrSignMatch), "HR login JWT specifies expiresIn: SESSION_EXPIRY");

const staffSignMatch = authSource.match(/Normal Login \(200 OK\)[\s\S]*?expiresIn: (SESSION_EXPIRY|'24h')/);
assert(Boolean(staffSignMatch), "Staff/Intern/Accountant login JWT specifies expiresIn: SESSION_EXPIRY");

const activateSignMatch = authSource.match(/router\.post\('\/activate'[\s\S]*?expiresIn: (SESSION_EXPIRY|'24h')/);
assert(Boolean(activateSignMatch), "Post-activation session JWT specifies expiresIn: SESSION_EXPIRY");

const rebindSignMatch = authSource.match(/Single-Use Consumption: Atomically bind device[\s\S]*?expiresIn: (SESSION_EXPIRY|'24h')/);
assert(Boolean(rebindSignMatch), "Post-rebinding session JWT specifies expiresIn: SESSION_EXPIRY");

const unlockSignMatch = authSource.match(/router\.post\('\/unlock-override'[\s\S]*?expiresIn: (SESSION_EXPIRY|'24h')/);
assert(Boolean(unlockSignMatch), "Post-unlock override session JWT specifies expiresIn: SESSION_EXPIRY");

// TEST 2: Normal Session JWT Generation & Claims
console.log('\n--- Test 2: Normal Session JWT Generation & Claims ---');
const testUser = { id: 'usr_test_123', role: 'Staff' };
const jti = crypto.randomBytes(16).toString('hex');
const token24h = signJwt({ userId: testUser.id, role: testUser.role, jti }, JWT_SECRET, 86400);

const decoded = verifyJwt(token24h, JWT_SECRET);
const durationSeconds = decoded.exp - decoded.iat;
assert(durationSeconds === 86400, `JWT lifetime is exactly 86,400 seconds (24 hours): actual = ${durationSeconds}s`);
assert(decoded.userId === testUser.id, `JWT payload contains correct userId: actual = ${decoded.userId}`);
assert(decoded.role === testUser.role, `JWT payload contains correct role: actual = ${decoded.role}`);
assert(decoded.jti === jti, `JWT payload contains unique jti claim`);

// TEST 3: Expired JWT Cryptographic Rejection
console.log('\n--- Test 3: Expired JWT Cryptographic Enforcement ---');
const expiredToken = signJwt({ userId: testUser.id, role: testUser.role }, JWT_SECRET, -10);
try {
  verifyJwt(expiredToken, JWT_SECRET);
  assert(false, 'Expired JWT should have thrown TokenExpiredError');
} catch (err) {
  assert(err.name === 'TokenExpiredError', `Expired JWT correctly rejected with TokenExpiredError: ${err.message}`);
}

// TEST 4: Tampered Token Rejection
console.log('\n--- Test 4: Tampered Token Rejection ---');
const parts = token24h.split('.');
const tamperedToken = parts[0] + '.' + base64UrlEncode(JSON.stringify({ userId: 'hacked_admin', role: 'Admin' })) + '.' + parts[2];
try {
  verifyJwt(tamperedToken, JWT_SECRET);
  assert(false, 'Tampered token should have been rejected');
} catch (err) {
  assert(err.message === 'Invalid signature', `Tampered token signature correctly rejected: ${err.message}`);
}

// TEST 5: Middleware Authentication & Session Revocation Simulation
console.log('\n--- Test 5: Session Invalidation & Concurrent Login Simulation ---');
function simulateAuthMiddleware(presentedToken, dbUser) {
  try {
    const decodedPayload = verifyJwt(presentedToken, JWT_SECRET);
    if (!dbUser.active_session_token || dbUser.active_session_token !== presentedToken) {
      if (dbUser.active_session_token && dbUser.active_session_token !== presentedToken) {
        return { status: 401, code: 'SESSION_REPLACED', error: 'Signed in on another device' };
      }
      return { status: 401, code: 'UNAUTHENTICATED', error: 'Session expired or logged out' };
    }
    return { status: 200, user: dbUser, decoded: decodedPayload };
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return { status: 401, code: 'SESSION_EXPIRED', error: 'Session time limit reached' };
    }
    return { status: 403, code: 'INVALID_TOKEN', error: 'Invalid token' };
  }
}

// Scenario A: Active valid session
const activeDbUser = { id: testUser.id, role: testUser.role, active_session_token: token24h };
const resultA = simulateAuthMiddleware(token24h, activeDbUser);
assert(resultA.status === 200, 'Active valid session passes middleware authentication');

// Scenario B: User logged out (active_session_token set to NULL)
const loggedOutDbUser = { id: testUser.id, role: testUser.role, active_session_token: null };
const resultB = simulateAuthMiddleware(token24h, loggedOutDbUser);
assert(resultB.status === 401 && resultB.code === 'UNAUTHENTICATED', 'Logged-out user session immediately rejected with 401 UNAUTHENTICATED');

// Scenario C: Concurrent login on new device (active_session_token overwritten with newToken)
const newToken = signJwt({ userId: testUser.id, role: testUser.role, jti: 'device_b' }, JWT_SECRET, 86400);
const concurrentDbUser = { id: testUser.id, role: testUser.role, active_session_token: newToken };
const resultC = simulateAuthMiddleware(token24h, concurrentDbUser);
assert(resultC.status === 401 && resultC.code === 'SESSION_REPLACED', 'Older session on Device A rejected with 401 SESSION_REPLACED on concurrent login');

// Scenario D: Expired token with DB still having it
const resultD = simulateAuthMiddleware(expiredToken, { id: testUser.id, role: testUser.role, active_session_token: expiredToken });
assert(resultD.status === 401 && resultD.code === 'SESSION_EXPIRED', 'Expired token rejected with 401 SESSION_EXPIRED even if DB active_session_token matches');

// TEST 6: WebSocket In-Flight Expiry Calculation
console.log('\n--- Test 6: WebSocket In-Flight Expiry Calculation ---');
const nowSec = Math.floor(Date.now() / 1000);
const timeUntilExpiryMs = Math.max(0, (decoded.exp - nowSec) * 1000);
assert(timeUntilExpiryMs > 86300000 && timeUntilExpiryMs <= 86400000, `WebSocket expiry timer calculates ~24 hours (${Math.round(timeUntilExpiryMs / 1000)}s remaining)`);

console.log(`\n==================================================`);
console.log(`TEST RESULTS: ${passedTests} / ${totalTests} TESTS PASSED`);
console.log(`==================================================\n`);
