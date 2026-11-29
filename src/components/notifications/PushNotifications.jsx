import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BellRing, X, CheckCircle2, AlertTriangle, Info, Loader2, Clock, CalendarDays, ShieldCheck, Megaphone } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import { enablePush, syncPushForCurrentUser, syncNativePushForCurrentUser, shouldShowPushPrompt, dismissPushPrompt, RETURN_KEY } from '../../utils/push';

const TOAST_MS = 7000;
const TONE = {
  success: { icon: CheckCircle2, cls: 'text-emerald-600 bg-emerald-50 ring-emerald-100' },
  error: { icon: AlertTriangle, cls: 'text-rose-600 bg-rose-50 ring-rose-100' },
  warning: { icon: AlertTriangle, cls: 'text-amber-600 bg-amber-50 ring-amber-100' },
  info: { icon: Info, cls: 'text-[#246BDE] bg-blue-50 ring-blue-100' }
};

function Toast({ t, onClose, onOpen }) {
  const tone = TONE[t.type] || TONE.info;
  const Icon = tone.icon;
  return (
    <div role="status" className="pointer-events-auto flex w-full items-start gap-3 rounded-xl border border-[#E2E8F0] bg-white p-3.5 shadow-[0_12px_32px_-12px_rgba(7,21,47,0.35)]">
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ring-1 ${tone.cls}`}><Icon size={17} aria-hidden="true" /></span>
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 cursor-pointer text-left">
        <p className="text-[13px] font-semibold text-[#0F172A]">{t.title}</p>
        {t.body && <p className="mt-0.5 text-xs leading-snug text-slate-600">{t.body}</p>}
      </button>
      <button type="button" onClick={onClose} aria-label="Dismiss notification" className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700">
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
    <div className="fixed inset-x-0 bottom-0 z-[9998] flex justify-center p-3 sm:bottom-4 sm:right-4 sm:left-auto sm:p-0">
      <div role="dialog" aria-labelledby="push-prompt-title" className="w-full max-w-sm overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_24px_60px_-20px_rgba(7,21,47,0.55)]">
        <div className="flex items-center gap-3 px-5 py-4 text-white" style={{ background: 'linear-gradient(110deg, #07152F 0%, #0B1B3A 60%, #102A5A 100%)' }}>
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/10 ring-1 ring-white/15"><BellRing size={19} aria-hidden="true" /></span>
          <div>
            <h2 id="push-prompt-title" className="font-display text-[16px] font-bold">Stay updated with HRMS</h2>
            <p className="text-xs text-slate-300">Instant alerts on this device, even when HRMS is closed.</p>
          </div>
        </div>
        <ul className="space-y-2 px-5 py-4">
          {items.map(([Icon, label]) => (
            <li key={label} className="flex items-center gap-2.5 text-[13px] text-slate-700">
              {React.createElement(Icon, { size: 15, className: 'shrink-0 text-[#246BDE]', 'aria-hidden': true })}{label}
            </li>
          ))}
        </ul>
        {error && <p role="alert" className="mx-5 mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}
        <div className="flex flex-col-reverse gap-2 border-t border-slate-100 bg-[#F8FAFC] px-5 py-3.5 sm:flex-row sm:justify-end">
          <button type="button" onClick={onLater} disabled={busy} className="inline-flex h-10 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50">Maybe later</button>
          <button type="button" onClick={onEnable} disabled={busy} className="inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#246BDE] px-4 text-xs font-semibold text-white hover:bg-[#1A56B7] disabled:opacity-60">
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
    if (seen.current.has(key)) return;
    seen.current.set(key, now);
    const id = `${now}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((list) => [...list.slice(-3), { ...msg, id }]);
    setTimeout(() => setToasts((list) => list.filter((x) => x.id !== id)), TOAST_MS);
  }, []);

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
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 top-3 z-[9999] mx-auto flex w-full max-w-sm flex-col gap-2 px-3 sm:inset-x-auto sm:right-4 sm:top-4 sm:px-0">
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

