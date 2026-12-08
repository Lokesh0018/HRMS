import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';
import { useRealtimeEvent } from '../context/WebSocketContext';

/**
 * Items that need an Admin/HR decision: pending leave / attendance / field-visit requests and
 * open security alerts. Reads the same existing endpoints as the dashboard; refreshed live.
 * Returns zeros (and makes no requests) for other roles.
 */
export function useAttentionCounts(role) {
  const enabled = role === 'Admin' || role === 'HR';
  const isAdmin = role === 'Admin';
  const [counts, setCounts] = useState({ leave: 0, attendance: 0, field: 0, alerts: 0 });

  const load = useCallback(async () => {
    if (!enabled) return;
    const safe = (p) => p.catch(() => null);
    const [lv, at, fv, sec] = await Promise.all([
      safe(api.get('/requests/admin/active')),
      safe(api.get('/requests/attendance/admin/active')),
      isAdmin ? safe(api.get('/requests/field-visit/admin/active')) : Promise.resolve(null),
      safe(api.get('/security/alerts'))
    ]);
    const alerts = sec?.alerts || [];
    setCounts({
      leave: lv?.activeRequests?.length || 0,
      attendance: at?.activeRequests?.length || 0,
      field: fv?.activeRequests?.length || 0,
      alerts: typeof sec?.activeCount === 'number' ? sec.activeCount : alerts.filter((a) => !a.is_resolved && !a.resolved).length
    });
  }, [enabled, isAdmin]);

  // Deferred so the page's own first requests go first
  useEffect(() => { const t = setTimeout(load, 300); return () => clearTimeout(t); }, [load]);
  useRealtimeEvent('request:created', load);
  useRealtimeEvent('requests:updated', load);
  useRealtimeEvent('leave-request:created', load);
  useRealtimeEvent('leave-request:updated', load);
  useRealtimeEvent('security:alert_created', load);
  useRealtimeEvent('security:alerts_updated', load);

  const approvals = counts.leave + counts.attendance + counts.field;
  return { ...counts, approvals, total: approvals + counts.alerts, enabled, isAdmin, refresh: load };
}
