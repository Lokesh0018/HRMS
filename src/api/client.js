import { getDeviceFingerprint } from '../utils/deviceFingerprint';

const API_BASE = '/api';

function getCsrfToken() {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(/(?:^|;\s*)shm_csrf=([^;]*)/);
  return match ? decodeURIComponent(match[1]) : null;
}

async function request(endpoint, options = {}) {
  const deviceFp = await getDeviceFingerprint();
  const csrfToken = getCsrfToken();

  const headers = {
    'x-device-fingerprint': deviceFp,
    'x-requested-with': 'XMLHttpRequest',
    ...(csrfToken ? { 'x-csrf-token': csrfToken } : {}),
    ...(options.headers || {})
  };

  // Handle FormData vs JSON
  let body = options.body;
  if (body && !(body instanceof FormData) && typeof body === 'object') {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }

  // Abort any request that stalls for too long so the UI (and the initial
  // /auth/me gate) can never hang indefinitely. Upload/large requests can opt
  // out with options.noTimeout.
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs || 25000;
  const timer = options.noTimeout ? null : setTimeout(() => controller.abort(), timeoutMs);

  let response;
  try {
    response = await fetch(`${API_BASE}${endpoint}`, {
      credentials: 'include',
      signal: controller.signal,
      ...options,
      headers,
      body
    });
  } finally {
    if (timer) clearTimeout(timer);
  }

  const data = await response.json().catch(() => ({}));

  if (response.status === 423 || data.is_locked) {
    // Dispatch global security lockout event
    window.dispatchEvent(new CustomEvent('shm:lockout', {
      detail: {
        reason: data.reason || 'Security Policy Violation',
        eventType: data.eventType || 'SECURITY_MISMATCH',
        userId: data.userId || null,
        fullName: data.fullName || null,
        isDeviceMismatch: Boolean(data.isDeviceMismatch || data.eventType === 'DEVICE_MISMATCH'),
        isRegisteredDevice: Boolean(data.isRegisteredDevice),
        isFaceEnrolled: Boolean(data.isFaceEnrolled),
        isConcurrentKick: Boolean(data.isConcurrentKick),
        isGeoMismatch: Boolean(data.isGeoMismatch || data.eventType === 'GEO_MISMATCH' || data.eventType === 'GEOMISMATCH'),
        punchAction: data.punchAction || null,
        distanceMeters: data.distanceMeters || null,
        allowedRadius: data.allowedRadius || null
      }
    }));
    const lockError = new Error(data.error || 'Account Locked due to security mismatch');
    lockError.status = 423;
    lockError.data = data;
    throw lockError;
  }

  if (response.status === 401) {
    if (data?.isSessionReplaced || data?.code === 'SESSION_REPLACED') {
      window.dispatchEvent(new CustomEvent('shm:session_replaced', {
        detail: {
          type: 'SESSION_REPLACED',
          reason: 'NEW_LOGIN',
          message: data.error || 'Your session was ended because this account was signed in on another device.'
        }
      }));
    } else if (data?.isSessionExpired || data?.code === 'SESSION_EXPIRED') {
      window.dispatchEvent(new CustomEvent('shm:session_expired', {
        detail: {
          type: 'SESSION_EXPIRED',
          reason: 'TIME_LIMIT_REACHED',
          message: data.error || 'Your session was ended because this account reached its session time limit.'
        }
      }));
    }
  }

  if (!response.ok) {
    const err = new Error(data.error || `HTTP Error ${response.status}`);
    err.status = response.status;
    err.data = data;
    throw err;
  }

  return data;
}

export const api = {
  get: (endpoint, options = {}) => {
    let url = endpoint;
    if (options.params && typeof options.params === 'object') {
      const searchParams = new URLSearchParams();
      Object.entries(options.params).forEach(([key, val]) => {
        if (val !== undefined && val !== null && val !== '') {
          searchParams.append(key, val);
        }
      });
      const queryString = searchParams.toString();
      if (queryString) {
        url += (url.includes('?') ? '&' : '?') + queryString;
      }
    }
    return request(url, { method: 'GET', ...options });
  },
  post: (endpoint, body, options = {}) => request(endpoint, { method: 'POST', body, ...options }),
  put: (endpoint, body, options = {}) => request(endpoint, { method: 'PUT', body, ...options }),
  delete: (endpoint, options = {}) => request(endpoint, { method: 'DELETE', ...options }),
  upload: (endpoint, formData, options = {}) => request(endpoint, { method: 'POST', body: formData, ...options }),
  uploadPut: (endpoint, formData, options = {}) => request(endpoint, { method: 'PUT', body: formData, ...options })
};

export {
  fetchProtectedBlob,
  downloadProtectedFile,
  viewProtectedFile,
  useProtectedImage,
  ProtectedAvatar,
  ProtectedImage,
  invalidateImageCache
} from '../utils/fileClient';

export default api;
