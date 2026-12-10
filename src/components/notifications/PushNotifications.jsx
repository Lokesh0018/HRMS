import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BellRing, X, CheckCircle2, AlertTriangle, Info, Loader2, Clock, CalendarDays, ShieldCheck, Megaphone } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import { buttonClass } from '../ui';
import { enablePush, syncPushForCurrentUser, syncNativePushForCurrentUser, shouldShowPushPrompt, dismissPushPrompt, RETURN_KEY } from '../../utils/push';

const TOAST_MS = 7000;
const TONE = {
  success: { icon: CheckCircle2, cls: 'text-success-700', accent: 'bg-success-600' },
  error: { icon: AlertTriangle, cls: 'text-danger-700', accent: 'bg-danger-600' },
  warning: { icon: AlertTriangle, cls: 'text-warning-700', accent: 'bg-warning-600' },
  info: { icon: Info, cls: 'text-brand-500', accent: 'bg-brand-500' }
};

function Toast({ t, onClose, onOpen }) {
  const tone = TONE[t.type] || TONE.info;
  const Icon = tone.icon;
  return (
    <div role="status" className="shm-menu pointer-events-auto relative flex w-full items-start gap-3 overflow-hidden rounded-card border border-line bg-surface py-3 pl-4 pr-2.5 shadow-pop">
      <span className={`absolute inset-y-0 left-0 w-1 ${tone.accent}`} aria-hidden="true" />
      <Icon size={18} className={`mt-px shrink-0 ${tone.cls}`} aria-hidden="true" />
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 cursor-pointer rounded-sm text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500">
        <p className="text-sm font-semibold leading-5 text-ink">{t.title}</p>
        {t.body && <p className="mt-0.5 text-[13px] leading-5 text-ink-3">{t.body}</p>}
      </button>
      <button type="button" onClick={onClose} aria-label="Dismiss notification" className="-mt-0.5 flex h-7 w-7 max-sm:-my-1 max-sm:h-9 max-sm:w-9 shrink-0 cursor-pointer items-center justify-center rounded-control text-ink-3 transition-colors duration-150 hover:bg-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500">
        <X size={15} aria-hidden="true" />
      </button>
    </div>
  );
}

function PermissionPrompt({ onEnable, onLater, busy, error }) {
  const items = [
    [Clock, 'Attendance updates and punch-in approvals'],
    [CalendarDays, 'Leave requests and decisions'],
    [ShieldCheck, 'Verification and account updates'],
    [Megaphone, 'Important HR updates']
  ];
  return (
    <div className="fixed inset-x-0 bottom-0 z-[9998] flex justify-center p-3 max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:bottom-4 sm:right-4 sm:left-auto sm:p-0">
      <div role="dialog" aria-labelledby="push-prompt-title" className="shm-menu w-full max-w-sm overflow-hidden rounded-card border border-line bg-surface shadow-pop">
        <div className="flex items-start gap-3 px-4 pt-4">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-500"><BellRing size={18} aria-hidden="true" /></span>
          <div className="min-w-0">
            <h2 id="push-prompt-title" className="font-display text-[15px] font-semibold leading-6 text-ink">Stay updated with HRMS</h2>
            <p className="text-[13px] leading-5 text-ink-3">Instant alerts on this device, even when HRMS is closed.</p>
          </div>
        </div>
        <ul className="space-y-1.5 px-4 pb-4 pt-3 sm:pl-16">
          {items.map(([Icon, label]) => (
            <li key={label} className="flex items-center gap-2 text-[13px] text-ink-2">
              {React.createElement(Icon, { size: 14, className: 'shrink-0 text-ink-4', 'aria-hidden': true })}{label}
            </li>
          ))}
        </ul>
        {error && <p role="alert" className="mx-4 mb-3 rounded-control border border-danger-200 bg-danger-50 px-3 py-2 text-xs font-medium text-danger-700">{error}</p>}
        <div className="flex flex-col-reverse gap-2 border-t border-line bg-subtle px-4 py-3 sm:flex-row sm:justify-end">
          <button type="button" onClick={onLater} disabled={busy} className={buttonClass({ variant: 'ghost', size: 'sm', className: 'max-sm:min-h-11' })}>Maybe later</button>
          <button type="button" onClick={onEnable} disabled={busy} className={buttonClass({ variant: 'primary', size: 'sm', className: 'max-sm:min-h-11' })}>
            {busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <BellRing size={14} aria-hidden="true" />}Enable notifications
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Mounted once inside the authenticated layout. No storage of notifications: toasts live
 * only in memory for a few seconds; nothing is kept after they disappear.
 */
export default function PushNotifications() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [toasts, setToasts] = useState([]);
  const [prompt, setPrompt] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const seen = useRef(new Map()); // tag -> time (de-duplicates WebSocket + service-worker copies)

  const pushToast = useCallback((msg) => {
    if (!msg?.title) return;
    const key = msg.tag || `${msg.title}|${msg.body}`;
    const now = Date.now();
    for (const [k, at] of seen.current) if (now - at > 30000) seen.current.delete(k);
    if (!msg.local) {
      if (seen.current.has(key)) return;
      seen.current.set(key, now);
    }
    const id = `${now}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((list) => [...list.slice(-3), { ...msg, id }]);
    setTimeout(() => setToasts((list) => list.filter((x) => x.id !== id)), msg.local ? 4500 : TOAST_MS);
  }, []);

  // In-app toasts fired with notify() from any page
  useEffect(() => {
    const onLocal = (e) => pushToast(e.detail || {});
    window.addEventListener('shm:toast', onLocal);
    return () => window.removeEventListener('shm:toast', onLocal);
  }, [pushToast]);

  // Live toast for events while the app is open
  useRealtimeEvent('notify:toast', (msg) => pushToast(msg), [pushToast]);

  // Messages from the service worker: navigate on click, toast when focused, re-subscribe on rotation
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return undefined;
    const onMsg = (e) => {
      const d = e.data || {};
      if (d.type === 'shm-navigate' && typeof d.url === 'string' && d.url.startsWith('/')) navigate(d.url);
      else if (d.type === 'shm-push') pushToast(d.payload);
      else if (d.type === 'shm-resubscribe') syncPushForCurrentUser();
    };
    navigator.serviceWorker.addEventListener('message', onMsg);
    return () => navigator.serviceWorker.removeEventListener('message', onMsg);
  }, [navigate, pushToast]);

  // On login: return to the page a notification opened before sign-in; attach this device to the user;
  // offer the one-time permission prompt (browser permission is only requested from the button click).
  useEffect(() => {
    if (!user?.id) return undefined;
    let back = null;
    try { back = sessionStorage.getItem(RETURN_KEY); sessionStorage.removeItem(RETURN_KEY); } catch { /* storage unavailable */ }
    if (back) navigate(back, { replace: true });
    syncPushForCurrentUser();
    syncNativePushForCurrentUser();
    const t = setTimeout(() => setPrompt(shouldShowPushPrompt(user.id)), 2500);
    return () => clearTimeout(t);
  }, [user?.id, navigate]);

  const enable = async () => {
    setBusy(true); setError('');
    try {
      await enablePush();
      setPrompt(false);
      pushToast({ title: 'Notifications enabled', body: 'You’ll get HRMS alerts on this device.', type: 'success', tag: 'push-enabled' });
    } catch (err) {
      setError(err.message || 'Could not enable notifications.');
      if (typeof Notification !== 'undefined' && Notification.permission === 'denied') { dismissPushPrompt(user.id); }
    } finally {
      setBusy(false);
    }
  };
  const later = () => { dismissPushPrompt(user?.id); setPrompt(false); };

  return (
    <>
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 top-3 max-sm:top-[max(0.75rem,env(safe-area-inset-top))] z-[9999] mx-auto flex w-full max-w-sm flex-col gap-2 px-3 sm:inset-x-auto sm:right-4 sm:top-4 sm:px-0">
        {toasts.map((t) => (
          <Toast key={t.id} t={t}
            onClose={() => setToasts((l) => l.filter((x) => x.id !== t.id))}
            onOpen={() => { setToasts((l) => l.filter((x) => x.id !== t.id)); if (t.url) navigate(t.url); }} />
        ))}
      </div>
      {prompt && <PermissionPrompt onEnable={enable} onLater={later} busy={busy} error={error} />}
    </>
  );
}

