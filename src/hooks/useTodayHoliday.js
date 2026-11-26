import { useCallback, useEffect, useState } from 'react';
import { api } from '../api/client';
import { useRealtimeEvent } from '../context/WebSocketContext';

const fetchToday = () => api.get('/attendance/holidays/today');

/**
 * Today's holiday status: Sunday (weekly off) or an Admin-marked company holiday.
 * Re-checks when Admin/HR changes holidays (WebSocket) and when the tab regains focus.
 */
export function useTodayHoliday() {
  const [state, setState] = useState({ loading: true, holiday: null, date: null });

  const apply = useCallback((res) => {
    setState({ loading: false, holiday: res?.holiday || null, date: res?.date || null });
  }, []);

  const refresh = useCallback(() => {
    fetchToday().then(apply).catch(() => setState((s) => ({ ...s, loading: false })));
  }, [apply]);

  useEffect(() => {
    let alive = true;
    fetchToday()
      .then((res) => { if (alive) apply(res); })
      .catch(() => { if (alive) setState((s) => ({ ...s, loading: false })); });
    window.addEventListener('focus', refresh);
    return () => { alive = false; window.removeEventListener('focus', refresh); };
  }, [apply, refresh]);

  useRealtimeEvent('holidays:updated', refresh);

  return { ...state, refresh };
}
