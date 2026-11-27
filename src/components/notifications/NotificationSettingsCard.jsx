import React, { useEffect, useState } from 'react';
import { BellRing, BellOff, Loader2, Send, CheckCircle2, AlertTriangle } from 'lucide-react';
import { enablePush, disablePush, pushStatus, sendTestPush } from '../../utils/push';

const BTN = 'inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg px-4 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-60';

/** Settings card: turn push alerts on/off for THIS browser and send a test. No notification history. */
export default function NotificationSettingsCard() {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null);

  const refresh = () => pushStatus().then(setStatus).catch(() => setStatus({ supported: false }));
  useEffect(() => { refresh(); }, []);

  const run = async (kind, fn, okText) => {
    setBusy(kind); setMsg(null);
    try { const r = await fn(); setMsg({ ok: true, text: r?.message || okText }); }
    catch (err) { setMsg({ ok: false, text: err.message || 'Something went wrong.' }); }
    finally { setBusy(''); refresh(); }
  };

  const on = status?.thisDevice && status?.permission === 'granted';
  const blocked = status?.permission === 'denied';

  return (
    <section className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-4">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-blue-100 bg-blue-50 text-[#246BDE]">
          {on ? <BellRing size={18} aria-hidden="true" /> : <BellOff size={18} aria-hidden="true" />}
        </span>
        <div className="min-w-0">
          <h2 className="font-display text-[16px] font-bold text-[#0B1B3A]">Notifications on this device</h2>
          <p className="text-xs text-slate-500">Instant alerts for requests, approvals, tasks and payslips — even when HRMS is closed.</p>
        </div>
      </div>
      <div className="space-y-3 px-5 py-4 text-xs">
        {!status ? (
          <div className="h-10 animate-pulse rounded-lg bg-slate-100" aria-hidden="true" />
        ) : !status.supported ? (
          <p className="rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2.5 text-slate-600">This browser doesn’t support push notifications. On iPhone/iPad, add HRMS to the Home Screen first (Share → Add to Home Screen), then open it from there.</p>
        ) : (
          <>
            <p className="flex items-center gap-2 text-slate-700">
              <span className={`inline-flex h-2 w-2 rounded-full ${on ? 'bg-emerald-500' : blocked ? 'bg-rose-500' : 'bg-slate-300'}`} aria-hidden="true" />
              {on ? 'On for this device.' : blocked ? 'Blocked in this browser’s site settings.' : 'Off for this device.'}
              <span className="text-slate-400">· {status.devices} device{status.devices === 1 ? '' : 's'} registered to your account</span>
            </p>
            {blocked && <p className="text-slate-500">To turn them on, allow notifications for this site in the browser’s address-bar site settings, then reload.</p>}
            <div className="flex flex-col gap-2 sm:flex-row">
              {on ? (
                <>
                  <button type="button" disabled={Boolean(busy)} onClick={() => run('test', sendTestPush, 'Test sent.')} className={`${BTN} border border-slate-200 bg-white text-slate-700 hover:bg-slate-50`}>
                    {busy === 'test' ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} aria-hidden="true" />}Send test notification
                  </button>
                  <button type="button" disabled={Boolean(busy)} onClick={() => run('off', () => disablePush(), 'Turned off on this device.')} className={`${BTN} border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100`}>
                    {busy === 'off' ? <Loader2 size={14} className="animate-spin" /> : <BellOff size={14} aria-hidden="true" />}Turn off on this device
                  </button>
                </>
              ) : !blocked && (
                <button type="button" disabled={Boolean(busy)} onClick={() => run('on', enablePush, 'Notifications enabled on this device.')} className={`${BTN} bg-[#246BDE] text-white hover:bg-[#1A56B7]`}>
                  {busy === 'on' ? <Loader2 size={14} className="animate-spin" /> : <BellRing size={14} aria-hidden="true" />}Enable notifications
                </button>
              )}
            </div>
            {status.configured === false && <p className="text-amber-700">Push isn’t configured on the server yet (VAPID keys missing); in-app alerts still work.</p>}
          </>
        )}
        {msg && (
          <p role={msg.ok ? 'status' : 'alert'} className={`flex items-start gap-2 rounded-lg border px-3 py-2 ${msg.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-700'}`}>
            {msg.ok ? <CheckCircle2 size={14} className="mt-px shrink-0" /> : <AlertTriangle size={14} className="mt-px shrink-0" />}{msg.text}
          </p>
        )}
      </div>
    </section>
  );
}
