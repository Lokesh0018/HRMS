import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  Send, KeyRound, ShieldAlert, History, Bot, Eye, EyeOff, Copy, Check, RefreshCw,
  Loader2, X, Search, AlertTriangle, CheckCircle2, XCircle, ChevronLeft, ChevronRight, BellRing
} from 'lucide-react';
import { api } from '../../api/client';
import { formatISTDateTime } from '../../utils/timezone';

/* ------------------------------------------------------------------ */
/* Presentation helpers                                                */
/* ------------------------------------------------------------------ */

const CARD = 'rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';
const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#246BDE]';
const TH = 'px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500';
const TD = 'px-4 py-3 align-top';
const INPUT = 'h-9 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] pl-8 pr-3 text-xs text-slate-900 outline-none placeholder:text-slate-400 focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15';
const PAGE_SIZE = 25;

const TONES = {
  emerald: { cls: 'border-emerald-200 bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' },
  amber: { cls: 'border-amber-200 bg-amber-50 text-amber-800', dot: 'bg-amber-500' },
  rose: { cls: 'border-rose-200 bg-rose-50 text-rose-700', dot: 'bg-rose-500' },
  slate: { cls: 'border-slate-200 bg-slate-50 text-slate-600', dot: 'bg-slate-400' },
  blue: { cls: 'border-blue-200 bg-blue-50 text-[#1A56B7]', dot: 'bg-[#246BDE]' }
};

const TABS = [
  { key: 'active', label: 'Active codes', icon: KeyRound },
  { key: 'history', label: 'Code history', icon: History },
  { key: 'alerts', label: 'Telegram alerts', icon: BellRing },
  { key: 'features', label: 'Bot features', icon: Bot }
];

function Pill({ tone = 'slate', children, title }) {
  const t = TONES[tone] || TONES.slate;
  return (
    <span title={title} className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${t.cls}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${t.dot}`} aria-hidden="true" />
      {children}
    </span>
  );
}

function Chip({ mono, children }) {
  return (
    <span className={`inline-flex max-w-full break-all rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-slate-600 ${mono ? 'font-mono' : ''}`}>{children}</span>
  );
}

function EmptyState({ icon, title, hint }) {
  const Icon = icon;
  return (
    <div className="flex flex-col items-center justify-center px-4 py-14 text-center">
      <span className="flex h-11 w-11 items-center justify-center rounded-full border border-blue-100 bg-blue-50 text-[#246BDE]">
        <Icon size={20} aria-hidden="true" />
      </span>
      <p className="mt-3 text-sm font-semibold text-[#0F172A]">{title}</p>
      {hint && <p className="mt-1 max-w-md text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

function SkeletonRows() {
  return (
    <div className="space-y-2 p-5" aria-hidden="true">
      {Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-12 animate-pulse rounded-lg bg-slate-100" />)}
    </div>
  );
}

function Employee({ name, code, sub }) {
  return (
    <div className="min-w-0">
      <p className="truncate text-[13px] font-semibold text-[#0F172A]">{name || 'Unknown'}</p>
      <p className="truncate text-[11px] text-slate-500">{[code, sub].filter(Boolean).join(' · ') || '—'}</p>
    </div>
  );
}

function relativeTime(ts, now) {
  if (!ts) return '';
  const diff = new Date(ts).getTime() - now;
  if (isNaN(diff)) return '';
  const mins = Math.round(Math.abs(diff) / 60000);
  let txt;
  if (mins < 1) txt = 'less than a minute';
  else if (mins < 60) txt = `${mins} min`;
  else if (mins < 1440) txt = `${Math.round(mins / 60)} h`;
  else txt = `${Math.round(mins / 1440)} d`;
  return diff >= 0 ? `in ${txt}` : `${txt} ago`;
}

function CodeCell({ code, revealed, onToggle, copied, onCopy }) {
  if (!code) return <span className="text-xs text-slate-400">—</span>;
  return (
    <div className="flex items-center gap-1">
      <span className="min-w-[4.5rem] font-mono text-[13px] font-semibold tracking-wider text-[#0F172A]">{revealed ? code : '••••'}</span>
      <button type="button" onClick={onToggle} aria-label={revealed ? 'Hide code' : 'Reveal code'} className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#246BDE] ${FOCUS}`}>
        {revealed ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
      </button>
      {onCopy && (
        <button type="button" onClick={onCopy} aria-label="Copy code" className={`flex h-8 cursor-pointer items-center justify-center gap-1 rounded-lg px-2 text-slate-500 hover:bg-slate-100 hover:text-[#246BDE] ${FOCUS}`}>
          {copied ? <><Check size={15} className="text-emerald-600" aria-hidden="true" /><span className="text-[11px] font-semibold text-emerald-700">Copied</span></> : <Copy size={15} aria-hidden="true" />}
        </button>
      )}
    </div>
  );
}

function SearchBox({ id, value, onChange, placeholder }) {
  return (
    <div className="relative w-full sm:max-w-xs">
      <label htmlFor={id} className="sr-only">Search</label>
      <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
      <input id={id} type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className={INPUT} />
    </div>
  );
}

function Pager({ page, total, onPage }) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (total <= PAGE_SIZE) return null;
  const btn = `flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS}`;
  return (
    <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
      <span className="tabular-nums">{(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, total)} of {total}</span>
      <div className="flex items-center gap-2">
        <button type="button" className={btn} disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page"><ChevronLeft size={16} aria-hidden="true" /></button>
        <span className="tabular-nums">{page} / {pages}</span>
        <button type="button" className={btn} disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page"><ChevronRight size={16} aria-hidden="true" /></button>
      </div>
    </div>
  );
}

function SecurityNote() {
  return (
    <div role="note" className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-800">
      <ShieldAlert size={16} className="mt-px shrink-0 text-amber-600" aria-hidden="true" />
      Codes unlock employee accounts. Share them only with the verified employee.
    </div>
  );
}

function sendsCodePill(v) {
  if (v === true) return <Pill tone="emerald">Sends override code</Pill>;
  if (v === 'login only') return <Pill tone="amber">Code: login only</Pill>;
  return <Pill tone="slate">No override code</Pill>;
}

function deliveryPill(d) {
  const ok = Number(d.delivered) || 0;
  const bad = Number(d.failed) || 0;
  const total = ok + bad;
  if (bad > 0 && ok === 0) return <Pill tone="rose" title={d.error || undefined}>Failed{total > 1 ? ` 0/${total}` : ''}</Pill>;
  if (bad > 0) return <Pill tone="amber" title={d.error || undefined}>Delivered {ok}/{total}</Pill>;
  if (ok > 0) return <Pill tone="emerald">Delivered {ok}/{total}</Pill>;
  return <Pill tone="slate" title={d.error || undefined}>Not sent{d.error ? '' : ' — not configured'}</Pill>;
}

function codeStatus(expiresAt, now) {
  const t = new Date(expiresAt).getTime();
  if (!expiresAt || isNaN(t)) return <Pill tone="blue">Active</Pill>;
  if (t <= now) return <Pill tone="slate">Expired</Pill>;
  if (t - now < 5 * 60000) return <Pill tone="amber">Expiring soon</Pill>;
  return <Pill tone="emerald">Active</Pill>;
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function AdminTelegram() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('active');
  const [now, setNow] = useState(() => Date.now());
  const [revealed, setRevealed] = useState({});
  const [copiedKey, setCopiedKey] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [histQuery, setHistQuery] = useState('');
  const [histPage, setHistPage] = useState(1);
  const [alertQuery, setAlertQuery] = useState('');
  const [alertEvent, setAlertEvent] = useState('');
  const [alertPage, setAlertPage] = useState(1);

  const fetchData = useCallback(async () => {
    try {
      const res = await api.get('/security/telegram');
      setData(res || {});
      setError('');
    } catch (err) {
      setError(err?.message || 'Failed to load Telegram data');
    } finally {
      setLoading(false);
      setNow(Date.now());
    }
  }, []);

  useEffect(() => {
    fetchData();
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, [fetchData]);

  useEffect(() => {
    if (!confirmOpen) return undefined;
    const onKey = (e) => { if (e.key === 'Escape' && !testing) setConfirmOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirmOpen, testing]);

  const refresh = () => { setLoading(true); fetchData(); };

  const sendTest = async () => {
    setTesting(true);
    try {
      const res = await api.post('/security/telegram/test', {});
      setTestResult({ ok: true, text: res?.message || 'Test message sent.' });
    } catch (err) {
      setTestResult({ ok: false, text: err?.message || 'Failed to send test message.' });
    } finally {
      setTesting(false);
      setConfirmOpen(false);
      fetchData();
    }
  };

  const toggleReveal = (key) => setRevealed((r) => ({ ...r, [key]: !r[key] }));
  const copy = async (key, code) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((k) => (k === key ? '' : k)), 1500);
    } catch {
      setTestResult({ ok: false, text: 'Could not copy to clipboard.' });
    }
  };

  const config = data?.config || {};
  const features = useMemo(() => data?.features || [], [data]);
  const activeCodes = useMemo(() => data?.activeCodes || [], [data]);
  const codeHistory = useMemo(() => data?.codeHistory || [], [data]);
  const deliveries = useMemo(() => data?.deliveries || [], [data]);
  const chatCount = Number(config.chatCount) || 0;

  const eventLabels = useMemo(() => Object.fromEntries(features.map((f) => [f.event, f.title])), [features]);
  const eventOptions = useMemo(() => {
    const set = new Set([...features.map((f) => f.event), ...deliveries.map((d) => d.event_type)].filter(Boolean));
    return [...set];
  }, [features, deliveries]);

  const filteredHistory = useMemo(() => {
    const q = histQuery.trim().toLowerCase();
    if (!q) return codeHistory;
    return codeHistory.filter((h) => [h.full_name, h.employee_id, h.reason].some((v) => String(v || '').toLowerCase().includes(q)));
  }, [codeHistory, histQuery]);

  const filteredAlerts = useMemo(() => {
    const q = alertQuery.trim().toLowerCase();
    return deliveries.filter((d) => {
      if (alertEvent && d.event_type !== alertEvent) return false;
      if (!q) return true;
      return [d.employee_name, d.employee_code, d.employee_email, d.reason, d.event_type, eventLabels[d.event_type]]
        .some((v) => String(v || '').toLowerCase().includes(q));
    });
  }, [deliveries, alertQuery, alertEvent, eventLabels]);

  const histRows = filteredHistory.slice((histPage - 1) * PAGE_SIZE, histPage * PAGE_SIZE);
  const alertRows = filteredAlerts.slice((alertPage - 1) * PAGE_SIZE, alertPage * PAGE_SIZE);

  const stats = [
    { label: 'Active codes now', value: activeCodes.length, icon: KeyRound, tone: 'bg-blue-50 text-[#246BDE] border-blue-100', note: 'Unexpired override codes' },
    { label: 'Codes issued', value: codeHistory.length, icon: History, tone: 'bg-indigo-50 text-indigo-600 border-indigo-100', note: 'From the lockout log' },
    { label: 'Telegram alerts sent', value: deliveries.filter((d) => !d.is_test).length, icon: Send, tone: 'bg-emerald-50 text-emerald-600 border-emerald-100', note: 'Excluding test messages' },
    { label: 'Failed deliveries', value: deliveries.filter((d) => Number(d.failed) > 0).length, icon: XCircle, tone: 'bg-rose-50 text-rose-600 border-rose-100', note: 'At least one chat failed' }
  ];

  const status = !config.configured
    ? { tone: 'rose', label: 'Not configured', icon: XCircle, tile: 'bg-rose-50 text-rose-600 border-rose-100' }
    : config.verified
      ? { tone: 'emerald', label: 'Connected', icon: CheckCircle2, tile: 'bg-emerald-50 text-emerald-600 border-emerald-100' }
      : { tone: 'amber', label: 'Not verified', icon: AlertTriangle, tile: 'bg-amber-50 text-amber-600 border-amber-100' };
  const StatusIcon = status.icon;

  const tabCounts = { active: activeCodes.length, history: codeHistory.length, alerts: deliveries.length, features: features.length };

  return (
    <div className="mx-auto flex w-full max-w-[1480px] flex-col gap-6 pb-8">
      {/* Banner */}
      <section className="relative overflow-hidden rounded-2xl border border-[#1E3A6E] p-6 text-white shadow-sm" style={{ background: 'linear-gradient(90deg, #07152F 0%, #0B1B3A 50%, #102A5A 100%)' }}>
        <div className="pointer-events-none absolute -right-16 -top-24 h-96 w-96 rounded-full bg-[#246BDE]/20 blur-3xl" aria-hidden="true" />
        <div className="pointer-events-none absolute -bottom-20 right-1/3 h-64 w-64 rounded-full bg-[#246BDE]/10 blur-2xl" aria-hidden="true" />
        <div className="relative z-10 flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
          <div className="max-w-2xl space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-blue-200">
              <Bot size={12} className="text-blue-300" aria-hidden="true" /> Telegram bot
            </div>
            <h1 className="font-display text-[26px] font-extrabold leading-tight sm:text-[30px]">Telegram &amp; override codes</h1>
            <p className="text-xs text-slate-300 lg:text-sm">Security alerts and account-unlock codes sent to admins via the Telegram bot.</p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <button type="button" onClick={refresh} disabled={loading} className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-white/20 bg-white/10 px-4 text-xs font-semibold text-white transition-colors hover:bg-white/15 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:w-auto">
              <RefreshCw size={15} className={loading ? 'animate-spin' : ''} aria-hidden="true" /> Refresh
            </button>
            <button type="button" onClick={() => { setTestResult(null); setConfirmOpen(true); }} disabled={loading || !config.configured} className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#246BDE] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#1A56B7] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:w-auto">
              <Send size={15} aria-hidden="true" /> Send test message
            </button>
          </div>
        </div>
      </section>

      {testResult && (
        <div role={testResult.ok ? 'status' : 'alert'} className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-xs font-medium ${testResult.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-800'}`}>
          <span className="flex min-w-0 items-center gap-2.5">
            {testResult.ok ? <CheckCircle2 size={16} className="shrink-0 text-emerald-600" aria-hidden="true" /> : <XCircle size={16} className="shrink-0 text-rose-600" aria-hidden="true" />}
            <span className="break-words">{testResult.text}</span>
          </span>
          <button type="button" onClick={() => setTestResult(null)} aria-label="Dismiss" className={`flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg hover:bg-black/5 ${FOCUS}`}>
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      )}

      {error && !loading ? (
        <div role="alert" className={`${CARD} flex flex-col items-center px-4 py-12 text-center`}>
          <span className="flex h-11 w-11 items-center justify-center rounded-full border border-rose-100 bg-rose-50 text-rose-600"><AlertTriangle size={20} aria-hidden="true" /></span>
          <p className="mt-3 text-sm font-semibold text-[#0F172A]">Could not load Telegram data</p>
          <p className="mt-1 max-w-md text-xs text-slate-500">{error}</p>
          <button type="button" onClick={refresh} className={`mt-4 inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-[#246BDE] px-4 text-xs font-semibold text-white hover:bg-[#1A56B7] ${FOCUS}`}>
            <RefreshCw size={14} aria-hidden="true" /> Retry
          </button>
        </div>
      ) : (
        <>
          {/* Bot status */}
          <section className={`${CARD} p-5`} aria-label="Bot status">
            {loading && !data ? (
              <div className="h-14 animate-pulse rounded-lg bg-slate-100" aria-hidden="true" />
            ) : (
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-start gap-3">
                  <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${status.tile}`}><StatusIcon size={18} aria-hidden="true" /></span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-display text-[16px] font-bold text-[#0B1B3A]">Bot status</h2>
                      <Pill tone={status.tone}>{status.label}</Pill>
                    </div>
                    {!config.configured ? (
                      <p className="mt-1 text-xs text-slate-500">
                        Telegram is not set up. Set <code className="rounded bg-slate-100 px-1 font-mono text-[11px]">TELEGRAM_BOT_TOKEN</code> and <code className="rounded bg-slate-100 px-1 font-mono text-[11px]">TELEGRAM_ADMIN_CHAT_IDS</code> in <code className="rounded bg-slate-100 px-1 font-mono text-[11px]">server/.env</code>, then restart the server.
                      </p>
                    ) : config.verified ? (
                      <p className="mt-1 text-xs text-slate-500">Alerts and codes are delivered to the admin chats.</p>
                    ) : (
                      <p className="mt-1 break-words text-xs text-amber-700">{config.error || 'The bot token could not be verified with Telegram.'}</p>
                    )}
                  </div>
                </div>
                <dl className="grid shrink-0 grid-cols-2 gap-4 text-xs sm:flex sm:gap-6">
                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Bot</dt>
                    <dd className="mt-0.5 font-semibold text-[#0F172A]">{config.botUsername ? `@${config.botUsername}` : '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Admin chats</dt>
                    <dd className="mt-0.5 font-semibold tabular-nums text-[#0F172A]">{chatCount}</dd>
                  </div>
                </dl>
              </div>
            )}
          </section>

          {/* Stats */}
          <section className="grid grid-cols-2 gap-4 lg:grid-cols-4 lg:gap-5" aria-label="Telegram summary">
            {stats.map((c) => {
              const Icon = c.icon;
              return (
                <div key={c.label} className={`${CARD} flex flex-col justify-between p-4 sm:p-5`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{c.label}</span>
                      {loading && !data
                        ? <span className="mt-1.5 block h-7 w-10 animate-pulse rounded-md bg-slate-100" />
                        : <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#0F172A]">{c.value}</p>}
                    </div>
                    <span className={`hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg border sm:flex ${c.tone}`}><Icon size={18} aria-hidden="true" /></span>
                  </div>
                  <p className="mt-3 truncate border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">{c.note}</p>
                </div>
              );
            })}
          </section>

          {/* Tabs */}
          <div className="flex flex-wrap gap-0.5 rounded-lg bg-slate-100 p-0.5 sm:inline-flex sm:self-start" role="tablist" aria-label="Telegram views">
            {TABS.map((t) => {
              const on = tab === t.key;
              const Icon = t.icon;
              return (
                <button key={t.key} type="button" role="tab" aria-selected={on} onClick={() => setTab(t.key)}
                  className={`inline-flex h-9 flex-1 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-md px-3 text-xs transition-colors sm:flex-none ${FOCUS} ${on ? 'bg-white font-semibold text-[#246BDE] shadow-[0_1px_2px_rgba(15,23,42,0.08)]' : 'font-medium text-slate-600 hover:text-[#0F172A]'}`}>
                  <Icon size={14} aria-hidden="true" /> {t.label}
                  {data && <span className={`rounded-full px-1.5 py-px text-[10.5px] font-semibold tabular-nums ${on ? 'bg-blue-50 text-[#1A56B7]' : 'bg-white text-slate-500'}`}>{tabCounts[t.key]}</span>}
                </button>
              );
            })}
          </div>

          {(tab === 'active' || tab === 'history') && <SecurityNote />}

          <section className={CARD} role="tabpanel">
            {loading && !data ? <SkeletonRows /> : (
              <>
                {tab === 'active' && (
                  activeCodes.length === 0 ? (
                    <EmptyState icon={KeyRound} title="No active override codes" hint="Codes appear here while they are valid." />
                  ) : (
                    <>
                      <div className="hidden lg:block">
                        <table className="w-full text-xs">
                          <thead className="bg-[#F8FAFC]"><tr><th className={TH}>Employee</th><th className={TH}>Code</th><th className={TH}>Expires</th><th className={TH}>Status</th></tr></thead>
                          <tbody className="divide-y divide-slate-100">
                            {activeCodes.map((c) => {
                              const k = `a${c.id}`;
                              return (
                                <tr key={k} className="hover:bg-slate-50/70">
                                  <td className={TD}><Employee name={c.full_name} code={c.employee_id} sub={c.role} /></td>
                                  <td className={TD}><CodeCell code={c.override_code} revealed={revealed[k]} onToggle={() => toggleReveal(k)} copied={copiedKey === k} onCopy={() => copy(k, c.override_code)} /></td>
                                  <td className={TD}><p className="font-semibold text-[#0F172A]">{relativeTime(c.override_code_expires_at, now) || '—'}</p><p className="text-[11px] text-slate-500">{formatISTDateTime(c.override_code_expires_at)}</p></td>
                                  <td className={TD}>{codeStatus(c.override_code_expires_at, now)}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                      <ul className="divide-y divide-slate-100 lg:hidden">
                        {activeCodes.map((c) => {
                          const k = `a${c.id}`;
                          return (
                            <li key={k} className="space-y-2 px-4 py-3">
                              <div className="flex items-start justify-between gap-3"><Employee name={c.full_name} code={c.employee_id} sub={c.role} />{codeStatus(c.override_code_expires_at, now)}</div>
                              <CodeCell code={c.override_code} revealed={revealed[k]} onToggle={() => toggleReveal(k)} copied={copiedKey === k} onCopy={() => copy(k, c.override_code)} />
                              <p className="text-[11px] text-slate-500">Expires {relativeTime(c.override_code_expires_at, now)} · {formatISTDateTime(c.override_code_expires_at)}</p>
                            </li>
                          );
                        })}
                      </ul>
                    </>
                  )
                )}

                {tab === 'history' && (
                  <>
                    <div className="border-b border-slate-100 px-4 py-3 sm:px-5">
                      <SearchBox id="tg-hist-search" value={histQuery} onChange={(v) => { setHistQuery(v); setHistPage(1); }} placeholder="Search name, ID or reason" />
                    </div>
                    {filteredHistory.length === 0 ? (
                      <EmptyState icon={History} title={codeHistory.length ? 'No matching codes' : 'No codes issued yet'} hint={codeHistory.length ? 'Try a different search.' : 'Codes generated on lockout appear here.'} />
                    ) : (
                      <>
                        <div className="hidden lg:block">
                          <table className="w-full table-fixed text-xs">
                            <thead className="bg-[#F8FAFC]"><tr><th className={`${TH} w-48`}>When</th><th className={`${TH} w-60`}>Employee</th><th className={`${TH} w-40`}>Code</th><th className={TH}>Reason</th></tr></thead>
                            <tbody className="divide-y divide-slate-100">
                              {histRows.map((h) => {
                                const k = `h${h.id}`;
                                return (
                                  <tr key={k} className="hover:bg-slate-50/70">
                                    <td className={`${TD} text-slate-600`}>{formatISTDateTime(h.created_at)}</td>
                                    <td className={TD}><Employee name={h.full_name} code={h.employee_id} sub={h.role} /></td>
                                    <td className={TD}><CodeCell code={h.generated_code} revealed={revealed[k]} onToggle={() => toggleReveal(k)} /></td>
                                    <td className={TD}><p className="truncate text-slate-600" title={h.reason || ''}>{h.reason || '—'}</p></td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                        <ul className="divide-y divide-slate-100 lg:hidden">
                          {histRows.map((h) => {
                            const k = `h${h.id}`;
                            return (
                              <li key={k} className="space-y-1.5 px-4 py-3">
                                <div className="flex items-start justify-between gap-3"><Employee name={h.full_name} code={h.employee_id} sub={h.role} /><span className="shrink-0 text-[11px] text-slate-500">{formatISTDateTime(h.created_at)}</span></div>
                                <CodeCell code={h.generated_code} revealed={revealed[k]} onToggle={() => toggleReveal(k)} />
                                {h.reason && <p className="line-clamp-2 text-xs text-slate-600" title={h.reason}>{h.reason}</p>}
                              </li>
                            );
                          })}
                        </ul>
                        <Pager page={histPage} total={filteredHistory.length} onPage={setHistPage} />
                      </>
                    )}
                  </>
                )}

                {tab === 'alerts' && (
                  <>
                    <div className="flex flex-col gap-2 border-b border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:px-5">
                      <div className="w-full sm:w-56">
                        <label htmlFor="tg-event" className="sr-only">Event type</label>
                        <select id="tg-event" value={alertEvent} onChange={(e) => { setAlertEvent(e.target.value); setAlertPage(1); }} className="h-9 w-full cursor-pointer rounded-lg border border-slate-200 bg-[#F8FAFC] px-2.5 text-xs text-slate-900 outline-none focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15">
                          <option value="">All events</option>
                          {eventOptions.map((ev) => <option key={ev} value={ev}>{eventLabels[ev] || ev}</option>)}
                        </select>
                      </div>
                      <SearchBox id="tg-alert-search" value={alertQuery} onChange={(v) => { setAlertQuery(v); setAlertPage(1); }} placeholder="Search employee, email or reason" />
                    </div>
                    {filteredAlerts.length === 0 ? (
                      <EmptyState icon={BellRing} title={deliveries.length ? 'No matching alerts' : 'No Telegram alerts logged yet'} hint={deliveries.length ? 'Try a different filter or search.' : 'Delivery logging has just started. New security alerts sent to Telegram will appear here from now on.'} />
                    ) : (
                      <>
                        <div className="hidden xl:block">
                          <table className="w-full table-fixed text-xs">
                            <thead className="bg-[#F8FAFC]"><tr><th className={`${TH} w-40`}>When</th><th className={`${TH} w-44`}>Event</th><th className={`${TH} w-56`}>Employee</th><th className={TH}>Reason</th><th className={`${TH} w-36`}>Code</th><th className={`${TH} w-36`}>Delivery</th></tr></thead>
                            <tbody className="divide-y divide-slate-100">
                              {alertRows.map((d) => {
                                const k = `d${d.id}`;
                                return (
                                  <tr key={k} className="hover:bg-slate-50/70">
                                    <td className={`${TD} text-slate-600`}>{formatISTDateTime(d.created_at)}</td>
                                    <td className={TD}><div className="flex flex-wrap gap-1"><Pill tone="blue">{eventLabels[d.event_type] || d.event_type || '—'}</Pill>{d.is_test ? <Pill tone="slate">Test</Pill> : null}</div></td>
                                    <td className={TD}><Employee name={d.employee_name} code={d.employee_code} sub={d.employee_email} /></td>
                                    <td className={TD}><p className="truncate text-slate-600" title={d.reason || ''}>{d.reason || '—'}</p></td>
                                    <td className={TD}><CodeCell code={d.override_code} revealed={revealed[k]} onToggle={() => toggleReveal(k)} /></td>
                                    <td className={TD}>{deliveryPill(d)}</td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                        <ul className="divide-y divide-slate-100 xl:hidden">
                          {alertRows.map((d) => {
                            const k = `d${d.id}`;
                            return (
                              <li key={k} className="space-y-2 px-4 py-3">
                                <div className="flex flex-wrap items-center gap-1.5"><Pill tone="blue">{eventLabels[d.event_type] || d.event_type || '—'}</Pill>{d.is_test ? <Pill tone="slate">Test</Pill> : null}{deliveryPill(d)}</div>
                                <div className="flex items-start justify-between gap-3"><Employee name={d.employee_name} code={d.employee_code} sub={d.employee_email} /><span className="shrink-0 text-[11px] text-slate-500">{formatISTDateTime(d.created_at)}</span></div>
                                {d.reason && <p className="line-clamp-2 text-xs text-slate-600" title={d.reason}>{d.reason}</p>}
                                {d.override_code && <CodeCell code={d.override_code} revealed={revealed[k]} onToggle={() => toggleReveal(k)} />}
                              </li>
                            );
                          })}
                        </ul>
                        <Pager page={alertPage} total={filteredAlerts.length} onPage={setAlertPage} />
                      </>
                    )}
                  </>
                )}

                {tab === 'features' && (
                  features.length === 0 ? (
                    <EmptyState icon={Bot} title="No bot features listed" />
                  ) : (
                    <div className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5 xl:grid-cols-3">
                      {features.map((f) => (
                        <article key={f.event} className="flex flex-col gap-2.5 rounded-xl border border-[#E2E8F0] bg-white p-4">
                          <div className="flex items-start gap-3">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-blue-100 bg-blue-50 text-[#246BDE]"><Send size={16} aria-hidden="true" /></span>
                            <div className="min-w-0">
                              <h3 className="font-display text-sm font-bold text-[#0B1B3A]">{f.title}</h3>
                              <div className="mt-1"><Chip mono>{f.event}</Chip></div>
                            </div>
                          </div>
                          {f.trigger && <p className="text-xs text-slate-600">{f.trigger}</p>}
                          <div className="mt-auto flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2.5">
                            {sendsCodePill(f.sendsCode)}
                            {f.source && <Chip>{f.source}</Chip>}
                          </div>
                        </article>
                      ))}
                    </div>
                  )
                )}
              </>
            )}
          </section>
        </>
      )}

      {confirmOpen && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-end justify-center bg-[#07152F]/60 backdrop-blur-[3px] sm:items-center sm:p-4" onClick={() => { if (!testing) setConfirmOpen(false); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="tg-test-title" onClick={(e) => e.stopPropagation()} className="shm-menu flex w-full max-w-md flex-col overflow-hidden rounded-t-2xl border border-[#E2E8F0] bg-white shadow-[0_24px_60px_-20px_rgba(7,21,47,0.55)] sm:rounded-2xl">
            <div className="flex items-center justify-between gap-3 px-5 py-4 text-white sm:px-6" style={{ background: 'linear-gradient(110deg, #07152F 0%, #0B1B3A 60%, #102A5A 100%)' }}>
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/10 ring-1 ring-white/15"><Send size={18} aria-hidden="true" /></span>
                <div>
                  <h2 id="tg-test-title" className="font-display text-lg font-bold">Send test message</h2>
                  <p className="text-xs text-slate-300">Checks the bot can reach the admin chats.</p>
                </div>
              </div>
              <button type="button" onClick={() => setConfirmOpen(false)} disabled={testing} aria-label="Close" className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-white">
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <div className="px-5 py-4 text-sm text-slate-700 sm:px-6">
              Sends a test message to {chatCount} admin chat{chatCount === 1 ? '' : 's'}.
            </div>
            <div className="flex flex-col-reverse gap-2 border-t border-slate-100 bg-[#F8FAFC] px-5 py-3.5 sm:flex-row sm:justify-end sm:px-6">
              <button type="button" onClick={() => setConfirmOpen(false)} disabled={testing} className={`inline-flex h-10 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 ${FOCUS}`}>Cancel</button>
              <button type="button" onClick={sendTest} disabled={testing} className={`inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#246BDE] px-4 text-xs font-semibold text-white hover:bg-[#1A56B7] disabled:opacity-60 ${FOCUS}`}>
                {testing ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Send size={15} aria-hidden="true" />} Send test
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
