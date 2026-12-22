import { useEffect, useRef, useState } from 'react';

const THRESHOLD = 72;  // px the indicator must travel to trigger a refresh
const MAX_PULL = 120;
const RESISTANCE = 0.5; // finger travel → indicator travel

/**
 * Pull-to-refresh for an inner scroll container (the app shell scrolls <main>, not the page,
 * so neither the browser's nor the Android WebView's native pull-to-refresh can fire).
 * Starts only when the container and every scrollable ancestor of the touch target are at the
 * top, and only for a mostly-vertical downward drag (horizontal swipes, e.g. charts, are ignored).
 */
export function usePullToRefresh(ref, onRefresh, { enabled = true } = {}) {
  const [pull, setPull] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const state = useRef({ startX: 0, startY: 0, active: false, decided: false, pull: 0 });
  const busy = useRef(false);
  const callback = useRef(onRefresh);
  useEffect(() => { callback.current = onRefresh; }, [onRefresh]);

  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return undefined;

    const atTop = (target) => {
      if (el.scrollTop > 0) return false;
      for (let n = target; n && n !== el; n = n.parentElement) {
        if (n.scrollTop > 0) return false;
      }
      return true;
    };

    const onStart = (e) => {
      if (busy.current || e.touches.length !== 1) { state.current.active = false; return; }
      const target = e.target;
      // Never inside dialogs/sheets that happen to render within <main>
      if (target?.closest?.('[role="dialog"], [aria-modal="true"]')) { state.current.active = false; return; }
      const t = e.touches[0];
      state.current = { startX: t.clientX, startY: t.clientY, active: atTop(target), decided: false, pull: 0 };
    };

    const onMove = (e) => {
      const s = state.current;
      if (!s.active) return;
      const t = e.touches[0];
      const dy = t.clientY - s.startY;
      const dx = t.clientX - s.startX;
      if (!s.decided) {
        if (Math.abs(dy) < 6 && Math.abs(dx) < 6) return;
        s.decided = true;
        if (dy <= 0 || Math.abs(dx) > Math.abs(dy) || el.scrollTop > 0) { s.active = false; return; }
        setDragging(true);
      }
      if (dy <= 0) { s.pull = 0; setPull(0); return; }
      if (e.cancelable) e.preventDefault(); // hold the page still while pulling
      s.pull = Math.min(MAX_PULL, dy * RESISTANCE);
      setPull(s.pull);
    };

    const onEnd = async () => {
      const s = state.current;
      if (!s.active) return;
      s.active = false;
      setDragging(false);
      if (s.pull < THRESHOLD) { setPull(0); return; }
      busy.current = true;
      setRefreshing(true);
      try {
        // Keep the spinner up briefly so the refresh is visible even when data comes back instantly
        await Promise.all([Promise.resolve(callback.current?.()).catch(() => {}), new Promise((r) => setTimeout(r, 650))]);
      } finally {
        busy.current = false;
        setRefreshing(false);
        setPull(0);
      }
    };

    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onEnd);
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
    };
  }, [ref, enabled]);

  return { pull, dragging, refreshing, threshold: THRESHOLD };
}
