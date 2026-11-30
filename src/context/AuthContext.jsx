import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { api } from '../api/client';
import { getDeviceFingerprint } from '../utils/deviceFingerprint';
import { disablePush } from '../utils/push';

const AuthContext = createContext(null);

// Device-rebinding request id survives a page reload (the server also falls back to the latest open request)
const REBIND_REQUEST_KEY = 'shm_rebind_request_id';
const readStoredRebindRequestId = () => {
  try { return sessionStorage.getItem(REBIND_REQUEST_KEY) || null; } catch { return null; }
};
const storeRebindRequestId = (id) => {
  try {
    if (id) sessionStorage.setItem(REBIND_REQUEST_KEY, String(id));
    else sessionStorage.removeItem(REBIND_REQUEST_KEY);
  } catch { /* best-effort; failure is non-fatal */ }
};

const TERMINATED_NOTICE = 'Your account has been terminated and your access has been revoked. Please contact HR for details.';
const isTerminatedError = (err) => err?.status === 403 && (err.data?.code === 'ACCOUNT_TERMINATED' || err.data?.isTerminated);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [lockout, setLockout] = useState({
    isLocked: false,
    reason: '',
    eventType: '',
    userId: null,
    fullName: null,
    isDeviceMismatch: false,
    isFaceEnrolled: false,
    isConcurrentKick: false
  });
  const [rebindingRequestId, setRebindingRequestIdState] = useState(readStoredRebindRequestId);
  const setRebindingRequestId = (id) => {
    storeRebindRequestId(id);
    setRebindingRequestIdState(id);
  };
  const heartbeatIntervalRef = useRef(null);

  // Derived session state for backwards compatibility
  const token = user ? 'authenticated-cookie-session' : null;

  // Listen for global 423 Lockout events from api/client.js
  useEffect(() => {
    const handleLockoutEvent = (e) => {
      // Admin has NO lockout challenge flow.
      if (user?.role === 'Admin') return;
      const { 
        reason, 
        eventType, 
        userId, 
        fullName, 
        isDeviceMismatch, 
        isRegisteredDevice, 
        isFaceEnrolled, 
        isConcurrentKick,
        isGeoMismatch,
        punchAction,
        distanceMeters,
        allowedRadius
      } = e.detail || {};

      const isGeo = Boolean(isGeoMismatch || eventType === 'GEO_MISMATCH' || eventType === 'GEOMISMATCH');
      // HR only receives the Out of Office modal during Punch-In
      if (user?.role === 'HR' && !isGeo) return;
      setLockout({
        isLocked: true,
        reason: reason || 'Hardware, Network or Geofence security mismatch.',
        eventType: eventType || 'SECURITY_MISMATCH',
        userId: userId || user?.id || null,
        fullName: fullName || user?.full_name || null,
        isDeviceMismatch: Boolean(isDeviceMismatch),
        isRegisteredDevice: Boolean(isRegisteredDevice),
        isFaceEnrolled: Boolean(isFaceEnrolled),
        isConcurrentKick: Boolean(isConcurrentKick),
        isGeoMismatch: Boolean(isGeoMismatch || eventType === 'GEO_MISMATCH' || eventType === 'GEOMISMATCH'),
        punchAction: punchAction || null,
        distanceMeters: distanceMeters || null,
        allowedRadius: allowedRadius || null
      });
    };

    window.addEventListener('shm:lockout', handleLockoutEvent);
    return () => window.removeEventListener('shm:lockout', handleLockoutEvent);
  }, [user]);

  // Dedicated Real-Time Session Replaced Listener
  useEffect(() => {
    const handleSessionReplaced = (e) => {
      // 1. Immediately clear authenticated frontend state
      setUser(null);
      // 2. Clear any lockout state (Session Replacement is NOT a lockout)
      setLockout({
        isLocked: false,
        reason: '',
        eventType: '',
        userId: null,
        fullName: null,
        isDeviceMismatch: false,
        isFaceEnrolled: false,
        isConcurrentKick: false
      });
      // 3. Store the user-friendly notification message
      const message = e?.detail?.message || 'Your session was ended because this account was signed in on another device.';
      try {
        sessionStorage.setItem('shm_session_notice', message);
      } catch { /* best-effort; failure is non-fatal */ }
      // 4. Cleanly redirect to login page
      if (window.location.pathname !== '/auth') {
        window.location.href = '/auth?notice=session_replaced';
      }
    };

    window.addEventListener('shm:session_replaced', handleSessionReplaced);
    return () => window.removeEventListener('shm:session_replaced', handleSessionReplaced);
  }, []);

  // Dedicated Real-Time Session Expired Listener (30-minute session time limit)
  useEffect(() => {
    const handleSessionExpired = (e) => {
      // 1. Immediately clear authenticated frontend state
      setUser(null);
      // 2. Clear any lockout state (Session Expiration is NOT a lockout)
      setLockout({
        isLocked: false,
        reason: '',
        eventType: '',
        userId: null,
        fullName: null,
        isDeviceMismatch: false,
        isFaceEnrolled: false,
        isConcurrentKick: false
      });
      // 3. Store the user-friendly notification message
      const message = e?.detail?.message || 'Your session was ended because this account reached its session time limit.';
      try {
        sessionStorage.setItem('shm_session_notice', message);
      } catch { /* best-effort; failure is non-fatal */ }
      // 4. Cleanly redirect to login page
      if (window.location.pathname !== '/auth') {
        window.location.href = '/auth?notice=session_expired';
      }
    };

    window.addEventListener('shm:session_expired', handleSessionExpired);
    return () => window.removeEventListener('shm:session_expired', handleSessionExpired);
  }, []);

  // Terminated account: sign out locally and show the reason on the login page
  const handleTerminated = (message) => {
    setUser(null);
    setLockout({ isLocked: false, reason: '', eventType: '', userId: null, fullName: null, isDeviceMismatch: false, isFaceEnrolled: false, isConcurrentKick: false });
    try {
      sessionStorage.setItem('shm_session_notice', message || TERMINATED_NOTICE);
    } catch { /* best-effort; failure is non-fatal */ }
    if (window.location.pathname !== '/auth') {
      window.location.href = '/auth?notice=terminated';
    }
  };

  // Initial session restoration via HttpOnly cookie
  useEffect(() => {
    async function loadUser() {
      try {
        const data = await api.get('/auth/me');
        if (data && data.user) {
          if (data.user.status === 'Locked' && data.user.role !== 'Admin') {
            setLockout({
              isLocked: true,
              reason: 'Account is currently frozen by corporate security protocol.',
              eventType: 'LOCKED',
              userId: data.user.id,
              fullName: data.user.full_name,
              isFaceEnrolled: Boolean(data.user.is_face_enrolled)
            });
          }
          setUser(data.user);
        } else {
          setUser(null);
        }
      } catch (err) {
        if (err.status === 423) {
          // Handled by client event
        } else if (isTerminatedError(err)) {
          handleTerminated();
        } else if (err.status === 401) {
          // Expected unauthenticated session state — silently proceed to login view
          setUser(null);
        } else {
          setUser(null);
        }
      } finally {
        setLoading(false);
      }
    }

    loadUser();
  }, []);

  // ----------------------------------------------------------------
  // Reactive 4-Second Session Heartbeat
  // Validates backend session validity and concurrent login state in real-time
  // ----------------------------------------------------------------
  useEffect(() => {
    if (!user) {
      if (heartbeatIntervalRef.current) clearInterval(heartbeatIntervalRef.current);
      return;
    }

    // Skip heartbeat session checks for Admin/HR
    if (user.role === 'Admin' || user.role === 'HR') {
      return;
    }

    const checkHeartbeat = async () => {
      try {
        const res = await api.get('/auth/session-heartbeat');
        if (res.status === 'Locked') {
          setLockout(prev => ({
            ...prev,
            isLocked: true,
            reason: 'Account has been placed in a locked security state.',
            userId: user.id
          }));
        }
      } catch (err) {
        if (err.status === 423 || err.data?.is_locked) {
          setLockout({
            isLocked: true,
            reason: err.data?.reason || 'Account is currently in a security lockout state.',
            eventType: err.data?.eventType || 'SECURITY_MISMATCH',
            userId: user.id,
            fullName: user.full_name,
            isDeviceMismatch: Boolean(err.data?.isDeviceMismatch),
            isRegisteredDevice: Boolean(err.data?.isRegisteredDevice),
            isFaceEnrolled: Boolean(err.data?.isFaceEnrolled),
            isConcurrentKick: Boolean(err.data?.isConcurrentKick)
          });
        } else if (isTerminatedError(err)) {
          handleTerminated();
        } else if (err.status === 401) {
          if (err.data?.code === 'SESSION_EXPIRED' || err.data?.isSessionExpired) {
            window.dispatchEvent(new CustomEvent('shm:session_expired', {
              detail: {
                type: 'SESSION_EXPIRED',
                reason: 'TIME_LIMIT_REACHED',
                message: 'Your session was ended because this account reached its session time limit.'
              }
            }));
          } else if (err.data?.code === 'SESSION_REPLACED' || err.data?.isSessionReplaced) {
            window.dispatchEvent(new CustomEvent('shm:session_replaced', {
              detail: {
                type: 'SESSION_REPLACED',
                reason: 'NEW_LOGIN',
                message: 'Your session was ended because this account was signed in on another device.'
              }
            }));
          } else {
            setUser(null);
          }
        }
      }
    };

    // Only poll while the tab is actually in the foreground. A backgrounded tab
    // is checked the moment the user returns to it, so we never waste requests
    // (or mobile battery) heartbeating a tab nobody is looking at.
    const HEARTBEAT_MS = 15000;

    const startPolling = () => {
      if (heartbeatIntervalRef.current) return;
      heartbeatIntervalRef.current = setInterval(checkHeartbeat, HEARTBEAT_MS);
    };
    const stopPolling = () => {
      if (heartbeatIntervalRef.current) {
        clearInterval(heartbeatIntervalRef.current);
        heartbeatIntervalRef.current = null;
      }
    };

    const onVisibility = () => {
      if (document.hidden) {
        stopPolling();
      } else {
        checkHeartbeat();   // immediate check on returning to the tab
        startPolling();
      }
    };

    // Kick off straight away so a lockout/termination is caught on load, not after a full interval.
    checkHeartbeat();
    if (!document.hidden) startPolling();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', checkHeartbeat);

    return () => {
      stopPolling();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', checkHeartbeat);
    };
  }, [user]);

  const login = async (identifier, password) => {
    const deviceFp = await getDeviceFingerprint();
    const data = await api.post('/auth/login', {
      identifier,
      password,
      deviceFingerprint: deviceFp
    });

    if (data.requiresActivation || data.requiresRebinding) {
      return data;
    }

    if (data.user) {
      setUser(data.user);
      setLockout({ isLocked: false, reason: '', eventType: '', userId: null, isConcurrentKick: false });
    }

    return data;
  };

  const activate = async (tempToken, newPassword) => {
    const deviceFp = await getDeviceFingerprint();
    const data = await api.post('/auth/activate', {
      tempToken,
      newPassword,
      deviceFingerprint: deviceFp
    });

    if (data.user) {
      setUser(data.user);
      setLockout({ isLocked: false, reason: '', eventType: '', userId: null });
    }

    return data;
  };

  const unlockOverride = async (code, customUserId) => {
    const deviceFp = await getDeviceFingerprint();
    const targetUserId = customUserId || lockout.userId || user?.id || localStorage.getItem('shm_locked_userId');
    const data = await api.post('/auth/unlock-override', {
      userId: targetUserId,
      code: String(code).trim(),
      deviceFingerprint: deviceFp
    });

    if (data.user) {
      setUser(data.user);
      setLockout({ isLocked: false, reason: '', eventType: '', userId: null });
    }
    return data;
  };

  const requestRebinding = async (reason, customUserId, customDevice) => {
    const targetUserId = customUserId || lockout.userId || user?.id;
    const deviceFp = customDevice || await getDeviceFingerprint();
    const data = await api.post('/auth/request-rebinding', {
      userId: targetUserId,
      reason,
      newDevice: deviceFp
    });
    return data;
  };

  const verifyConcurrentFace = async (imageBase64, customUserId, customDevice, punchAction) => {
    const targetUserId = customUserId || lockout.userId || user?.id || localStorage.getItem('shm_locked_userId');
    const deviceFp = customDevice || await getDeviceFingerprint();
    const data = await api.post('/auth/verify-concurrent-face', {
      userId: targetUserId,
      image: imageBase64,
      deviceFingerprint: deviceFp,
      eventType: lockout.eventType,
      punchAction: punchAction || lockout.punchAction
    });
    return data;
  };

  const resendSecurityCode = async (customUserId, customDevice, punchAction) => {
    const targetUserId = customUserId || lockout.userId || user?.id || localStorage.getItem('shm_locked_userId');
    const deviceFp = customDevice || await getDeviceFingerprint();
    const data = await api.post('/auth/resend-security-code', {
      userId: targetUserId,
      deviceFingerprint: deviceFp,
      eventType: lockout.eventType,
      punchAction: punchAction || lockout.punchAction
    });
    return data;
  };

  const verifyRebindFace = async (imageBase64, reason, customUserId, customDevice) => {
    const targetUserId = customUserId || lockout.userId || user?.id || localStorage.getItem('shm_locked_userId');
    const deviceFp = customDevice || await getDeviceFingerprint();
    const data = await api.post('/auth/verify-rebinding-face', {
      userId: targetUserId,
      image: imageBase64,
      reason,
      newDevice: deviceFp
    });
    if (data && data.requestId) {
      setRebindingRequestId(data.requestId);
    }
    return data;
  };

  const resendRebindCode = async (customUserId, customDevice) => {
    const targetUserId = customUserId || lockout.userId || user?.id || localStorage.getItem('shm_locked_userId');
    const deviceFp = customDevice || await getDeviceFingerprint();
    const data = await api.post('/auth/resend-rebinding-code', {
      userId: targetUserId,
      newDevice: deviceFp
    });
    return data;
  };

  const confirmRebinding = async (code, customUserId, customDevice) => {
    const targetUserId = customUserId || lockout.userId || user?.id || localStorage.getItem('shm_locked_userId');
    const deviceFp = customDevice || await getDeviceFingerprint();
    const data = await api.post('/auth/confirm-rebinding', {
      userId: targetUserId,
      code: String(code).trim(),
      requestId: rebindingRequestId,
      newDevice: deviceFp
    });

    if (data.user) {
      setUser(data.user);
      setLockout({ isLocked: false, reason: '', eventType: '', userId: null });
      setRebindingRequestId(null);
    }
    return data;
  };

  const logout = async () => {
    try {
      sessionStorage.removeItem('shm_session_notice');
    } catch { /* best-effort; failure is non-fatal */ }
    // Shared-device safety: detach this browser from the user's alerts (permission is kept, so the
    // next person who signs in here gets their own alerts without being asked again).
    try { await disablePush({ keepBrowserSubscription: true }); } catch { /* best-effort */ }
    try {
      await api.post('/auth/logout', {});
    } catch {
      // Ignore logout errors
    } finally {
      try {
        sessionStorage.removeItem('shm_session_notice');
      } catch { /* best-effort; failure is non-fatal */ }
      setUser(null);
      setLockout({ isLocked: false, reason: '', eventType: '', userId: null });
      setRebindingRequestId(null);
    }
  };

  const updateUser = (updatedData) => {
    if (!updatedData) return;
    setUser((prev) => ({ ...prev, ...updatedData }));
  };

  const refreshUser = async () => {
    try {
      const data = await api.get('/auth/me');
      if (data && data.user) {
        setUser(data.user);
      }
    } catch (err) {
      if (isTerminatedError(err)) {
        handleTerminated();
      } else if (err.status === 401) {
        // Session expired or invalidated - reset user state silently
        setUser(null);
      } else if (err.status !== 423) {
        console.error('Refresh user error:', err);
      }
    }
  };

  const dismissLockoutLocal = () => {
    setLockout({ isLocked: false, reason: '', eventType: '', userId: null });
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        setUser,
        updateUser,
        token,
        loading,
        lockout,
        login,
        activate,
        unlockOverride,
        requestRebinding,
        verifyConcurrentFace,
        resendSecurityCode,
        verifyRebindFace,
        resendRebindCode,
        confirmRebinding,
        logout,
        refreshUser,
        dismissLockoutLocal
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components -- the hook intentionally lives next to its provider
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
