import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import { useAuth } from './AuthContext';

const WebSocketContext = createContext(null);

export function WebSocketProvider({ children }) {
  const { user } = useAuth();
  const [isConnected, setIsConnected] = useState(false);
  const socketRef = useRef(null);
  const reconnectTimeoutRef = useRef(null);
  const listenersRef = useRef(new Map()); // eventName -> Set of callback functions
  const reconnectAttemptRef = useRef(0);

  // Subscribe to a specific real-time event
  const subscribe = useCallback((eventName, callback) => {
    if (!listenersRef.current.has(eventName)) {
      listenersRef.current.set(eventName, new Set());
    }
    listenersRef.current.get(eventName).add(callback);

    // Return un-subscribe function
    return () => {
      const callbacks = listenersRef.current.get(eventName);
      if (callbacks) {
        callbacks.delete(callback);
        if (callbacks.size === 0) {
          listenersRef.current.delete(eventName);
        }
      }
    };
  }, []);

  // Send message through WebSocket
  const sendMessage = useCallback((msg) => {
    if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
      try {
        socketRef.current.send(typeof msg === 'string' ? msg : JSON.stringify(msg));
      } catch (err) {
        console.error('[WEBSOCKET_CLIENT] Failed to send message:', err);
      }
    }
  }, []);

  useEffect(() => {
    if (!user) {
      if (socketRef.current) {
        try {
          socketRef.current.close();
        } catch { /* best-effort; failure is non-fatal */ }
        socketRef.current = null;
      }
      setIsConnected(false);
      return;
    }

    let isMounted = true;

    function connect() {
      if (!isMounted) return;

      // Prevent multiple simultaneous connections
      if (socketRef.current && (socketRef.current.readyState === WebSocket.OPEN || socketRef.current.readyState === WebSocket.CONNECTING)) {
        return;
      }

      let wsUrl;
      const customWs = import.meta.env.VITE_WS_URL;
      if (customWs) {
        const base = customWs.endsWith('/') ? customWs.slice(0, -1) : customWs;
        wsUrl = `${base}/ws`;
      } else {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const host = window.location.host;
        wsUrl = `${protocol}//${host}/ws`;
      }

      try {
        const ws = new WebSocket(wsUrl);
        socketRef.current = ws;

        ws.onopen = () => {
          if (!isMounted) return;
          setIsConnected(true);
          reconnectAttemptRef.current = 0;
          // Notify any reconnect/refresh listeners
          const onConnectCallbacks = listenersRef.current.get('ws:connected');
          if (onConnectCallbacks) {
            onConnectCallbacks.forEach(cb => {
              try { cb(); } catch (e) { console.error(e); }
            });
          }
        };

        ws.onmessage = (event) => {
          if (!isMounted) return;
          try {
            const parsed = JSON.parse(event.data);
            const { event: eventName, data, timestamp } = parsed;

            // Dedicated Real-Time Session Replaced Handler (Pure Session Replacement across all roles)
            if (eventName === 'SESSION_REPLACED') {
              window.dispatchEvent(new CustomEvent('shm:session_replaced', { detail: data }));
              if (socketRef.current) {
                try { socketRef.current.close(4005, 'Session replaced'); } catch { /* best-effort; failure is non-fatal */ }
                socketRef.current = null;
              }
              setIsConnected(false);
              return;
            }

            // Dedicated Real-Time Session Expired Handler (30-minute time limit reached)
            if (eventName === 'SESSION_EXPIRED') {
              window.dispatchEvent(new CustomEvent('shm:session_expired', { detail: data }));
              if (socketRef.current) {
                try { socketRef.current.close(4002, 'Session time limit reached'); } catch { /* best-effort; failure is non-fatal */ }
                socketRef.current = null;
              }
              setIsConnected(false);
              return;
            }

            // Global Lockout Handler for Concurrent Login / Security Alerts
            // Admin has NO lockout challenge flow. HR ONLY receives Out of Office during Punch-In.
            if (eventName === 'lockout:created') {
              if (user?.role === 'Admin') return;
              const isGeo = Boolean(data?.isGeoMismatch || data?.eventType === 'GEO_MISMATCH' || data?.eventType === 'GEOMISMATCH');
              if (user?.role === 'HR' && !isGeo) return;
              if (data && (data.userId === user.id || data.isConcurrentKick)) {
                window.dispatchEvent(new CustomEvent('shm:lockout', {
                  detail: {
                    reason: data.reason || 'Session expired due to concurrent login from another device.',
                    eventType: data.eventType || 'CONCURRENT_LOGIN',
                    userId: data.userId || user.id,
                    fullName: data.fullName || user.full_name,
                    isConcurrentKick: Boolean(data.isConcurrentKick),
                    isDeviceMismatch: Boolean(data.isDeviceMismatch || data.eventType === 'DEVICE_MISMATCH'),
                    isGeoMismatch: Boolean(data.isGeoMismatch || data.eventType === 'GEO_MISMATCH' || data.eventType === 'GEOMISMATCH'),
                    punchAction: data.punchAction || null,
                    distanceMeters: data.distanceMeters || null,
                    allowedRadius: data.allowedRadius || null
                  }
                }));
              }
            }

            // Dispatch to specific event listeners
            if (eventName && listenersRef.current.has(eventName)) {
              listenersRef.current.get(eventName).forEach((cb) => {
                try {
                  cb(data, timestamp);
                } catch (cbErr) {
                  console.error(`[WEBSOCKET_CLIENT] Error in listener for ${eventName}:`, cbErr);
                }
              });
            }

            // Dispatch to wildcard listeners
            if (listenersRef.current.has('*')) {
              listenersRef.current.get('*').forEach((cb) => {
                try {
                  cb({ event: eventName, data, timestamp });
                } catch (cbErr) {
                  console.error('[WEBSOCKET_CLIENT] Error in wildcard listener:', cbErr);
                }
              });
            }

          } catch {
            // non-JSON message
          }
        };

        ws.onclose = (e) => {
          if (!isMounted) return;
          setIsConnected(false);
          socketRef.current = null;

          // Do not reconnect if unauthorized/invalid token, session replaced, or logged out
          if (e.code === 4001 || e.code === 4002 || e.code === 4004 || e.code === 4005) {
            return;
          }

          // Exponential backoff reconnect: 1s, 2s, 4s, 8s, up to 10s
          const backoff = Math.min(1000 * Math.pow(2, reconnectAttemptRef.current), 10000);
          reconnectAttemptRef.current += 1;

          reconnectTimeoutRef.current = setTimeout(() => {
            if (isMounted && user) {
              connect();
            }
          }, backoff);
        };

        ws.onerror = () => {
          try { ws.close(); } catch { /* best-effort; failure is non-fatal */ }
        };

      } catch (err) {
        console.error('[WEBSOCKET_CLIENT] Socket connection failed:', err);
      }
    }

    connect();

    return () => {
      isMounted = false;
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
      if (socketRef.current) {
        try {
          socketRef.current.close();
        } catch { /* best-effort; failure is non-fatal */ }
        socketRef.current = null;
      }
    };
  }, [user]);

  return (
    <WebSocketContext.Provider value={{ isConnected, subscribe, sendMessage }}>
      {children}
    </WebSocketContext.Provider>
  );
}

export function useWebSocket() {
  const context = useContext(WebSocketContext);
  if (!context) {
    return {
      isConnected: false,
      subscribe: () => () => {},
      sendMessage: () => {}
    };
  }
  return context;
}

/**
 * Custom hook to subscribe to a real-time event with automatic cleanup on unmount
 */
export function useRealtimeEvent(eventName, callback, deps = []) {
  const { subscribe } = useWebSocket();
  const savedCallback = useRef(callback);

  useEffect(() => {
    savedCallback.current = callback;
  }, [callback]);

  useEffect(() => {
    if (!eventName) return;
    const unsubscribe = subscribe(eventName, (data, timestamp) => {
      if (savedCallback.current) {
        savedCallback.current(data, timestamp);
      }
    });
    return () => {
      unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventName, subscribe, ...deps]);
}
