import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';
import { useRealtimeEvent } from '../context/WebSocketContext';

const REFRESH_EVENT = 'shm:attention-refresh';
/** Ask every mounted useAttentionCounts to reload now (call after an Admin/HR decision). */
export function refreshAttentionCounts() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(REFRESH_EVENT));
}

/**
 * Items that need an Admin/HR decision: pending leave / attendance / field-visit / device binding requests and
 * open security alerts. Reads the same existing endpoints as the dashboard; refreshed live.
 * Returns zeros (and makes no requests) for other roles.
 */
export function useAttentionCounts(role) {
  const enabled = role === 'Admin' || role === 'HR';
  const isAdmin = role === 'Admin';
  const [counts, setCounts] = useState({ leave: 0, attendance: 0, field: 0, device: 0, alerts: 0 });

  const load = useCallback(async () => {
    if (!enabled) return;
    const safe = (p) => p.catch(() => null);
    const [lv, at, fv, sec, rb] = await Promise.all([
      safe(api.get('/requests/admin/active')),
      safe(api.get('/requests/attendance/admin/active')),
      isAdmin ? safe(api.get('/requests/field-visit/admin/active')) : Promise.resolve(null),
      safe(api.get('/security/alerts')),
      safe(api.get('/security/rebinding-requests'))
    ]);
    const alerts = sec?.alerts || [];
    setCounts({
      leave: lv?.activeRequests?.length || 0,
      attendance: at?.activeRequests?.length || 0,
      field: fv?.activeRequests?.length || 0,
      device: (rb?.rebindingRequests || []).filter((r) => r.status === 'Pending').length,
      // Open alerts this viewer hasn't seen yet: opening the Security log or resolving clears them
      alerts: typeof sec?.unseenCount === 'number' ? sec.unseenCount
        : typeof sec?.activeCount === 'number' ? sec.activeCount : alerts.filter((a) => !a.is_resolved && !a.resolved).length
    });
  }, [enabled, isAdmin]);

  // Deferred so the page's own first requests go first
  useEffect(() => { const t = setTimeout(load, 300); return () => clearTimeout(t); }, [load]);
  // Decisions arrive as request:updated / field-request:updated (approved/rejected go to the employee);
  // listen to every request event so the badge clears without a reload.
  useRealtimeEvent('request:created', load);
  useRealtimeEvent('request:updated', load);
  useRealtimeEvent('request:approved', load);
  useRealtimeEvent('request:rejected', load);
  useRealtimeEvent('leave-request:created', load);
  useRealtimeEvent('leave-request:updated', load);
  useRealtimeEvent('leave-request:approved', load);
  useRealtimeEvent('leave-request:rejected', load);
  useRealtimeEvent('field-request:created', load);
  useRealtimeEvent('field-request:updated', load);
  useRealtimeEvent('field-request:approved', load);
  useRealtimeEvent('field-request:rejected', load);
  useRealtimeEvent('security:alert', load);
  useRealtimeEvent('security:alert_created', load);
  useRealtimeEvent('security:alerts_updated', load);
  useRealtimeEvent('security:lockout_resolved', load);
  useRealtimeEvent('security:alerts_seen', load);
  // Same-tab decisions refresh immediately, even if the socket is reconnecting
  useEffect(() => {
    if (!enabled) return undefined;
    window.addEventListener(REFRESH_EVENT, load);
    return () => window.removeEventListener(REFRESH_EVENT, load);
  }, [enabled, load]);

  const approvals = counts.leave + counts.attendance + counts.field + counts.device;
  return { ...counts, approvals, total: approvals + counts.alerts, enabled, isAdmin, refresh: load };
}
