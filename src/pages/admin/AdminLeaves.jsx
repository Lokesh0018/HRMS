import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  CalendarDays, RefreshCw, Search, X, Users, Clock, CheckCircle2, AlertTriangle,
  CalendarOff, Wallet, Paperclip, ArrowRight, ChevronLeft, ChevronRight, History, Loader2, FileText,
  Plus, Minus, SlidersHorizontal
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import { ProtectedAvatar, viewProtectedFile } from '../../utils/fileClient';

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const PAGE_SIZE = 25;
const ROLES = ['Staff', 'Intern', 'Accountant', 'HR'];
const STATUSES = ['Pending', 'Approved', 'Rejected', 'Cancelled'];
const TYPES = ['Regular', 'Emergency', 'Unpaid'];

const INPUT = 'h-9 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 text-xs text-slate-900 outline-none placeholder:text-slate-400 focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15';
const SEARCH_INPUT = 'h-9 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] pl-8 pr-3 text-xs text-slate-900 outline-none placeholder:text-slate-400 focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15';
const TH = 'px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500';
const TD = 'px-4 py-3 align-middle text-[13px] text-slate-700';
const CARD = 'rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';
const GHOST_BTN = 'inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-[#246BDE]';

const d10 = (v) => (v ? String(v).slice(0, 10) : '');
const localToday = () => {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
};
const fmtDate = (v) => {
  const s = d10(v);
  if (!s) return '-';
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
};
const fmtDateTime = (v) => {
  if (!v) return '-';
  const dt = new Date(v);
  return Number.isNaN(dt.getTime()) ? String(v) : dt.toLocaleString(undefined, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};
const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const fmtNum = (v) => {
  const n = num(v);
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
};
const monthRange = (ym) => {
  const [y, m] = ym.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  return [`${ym}-01`, `${ym}-${String(last).padStart(2, '0')}`];
};

const STATUS_STYLE = {
  Approved: { cls: 'border-emerald-200 bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' },
  Pending: { cls: 'border-amber-200 bg-amber-50 text-amber-800', dot: 'bg-amber-400' },
  Rejected: { cls: 'border-rose-200 bg-rose-50 text-rose-700', dot: 'bg-rose-500' },
  Cancelled: { cls: 'border-slate-200 bg-slate-50 text-slate-600', dot: 'bg-slate-400' },
  Paid: { cls: 'border-emerald-200 bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' },
  Unpaid: { cls: 'border-rose-200 bg-rose-50 text-rose-700', dot: 'bg-rose-500' }
};

function Pill({ value, prefix = '' }) {
  if (!value) return null;
  const s = STATUS_STYLE[value] || STATUS_STYLE.Cancelled;
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${s.cls}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} aria-hidden="true" />
      {prefix}{value}
    </span>
  );
}

function PayPill({ value }) {
  if (!value) return null;
  if (value === 'Pending') return <Pill value="Pending" prefix="Pay " />;
  return <Pill value={value} />;
}

function TypePill({ type }) {
  const cls = type === 'Emergency' ? 'border-rose-100 bg-rose-50 text-rose-700' : type === 'Unpaid' ? 'border-slate-200 bg-slate-100 text-slate-700' : 'border-blue-100 bg-blue-50 text-[#1A56B7]';
  return <span className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${cls}`}>{type || 'Regular'}</span>;
}

function Avatar({ src, name, size = 'h-9 w-9' }) {
  const initial = (name || 'E').charAt(0).toUpperCase();
  return (
    <span className={`flex ${size} shrink-0 items-center justify-center overflow-hidden rounded-full bg-blue-50 text-xs font-semibold text-[#1A56B7] ring-1 ring-slate-200`}>
      {src ? <ProtectedAvatar src={src} alt={name} fallback={initial} className="h-full w-full rounded-full object-cover" /> : initial}
    </span>
  );
}

function EmployeeCell({ name, empId, role, avatar }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Avatar src={avatar} name={name} />
      <div className="min-w-0">
        <p className="truncate text-[13px] font-semibold text-[#0F172A]">{name || 'Unknown'}</p>
        <p className="truncate text-[11px] text-slate-500">{[empId, role].filter(Boolean).join(' · ')}</p>
      </div>
    </div>
  );
}

const TONES = {
  blue: 'bg-blue-50 text-[#246BDE] border-blue-100',
  amber: 'bg-amber-50 text-amber-700 border-amber-100',
  emerald: 'bg-emerald-50 text-emerald-700 border-emerald-100',
  rose: 'bg-rose-50 text-rose-700 border-rose-100',
  indigo: 'bg-indigo-50 text-indigo-700 border-indigo-100'
};

function StatCard({ label, value, icon, tone, foot }) {
  return (
    <div className={`${CARD} p-4 sm:p-5`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</p>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#0F172A]">{value}</p>
        </div>
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${TONES[tone]}`}>{React.createElement(icon, { size: 18 })}</span>
      </div>
      {foot && <p className="mt-3 truncate border-t border-slate-100 pt-2.5 text-[11px] text-slate-500" title={foot}>{foot}</p>}
    </div>
  );
}

function EmptyState({ icon = CalendarOff, title, hint }) {
  return (
    <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
      <span className="flex h-11 w-11 items-center justify-center rounded-full border border-blue-100 bg-blue-50 text-[#246BDE]">{React.createElement(icon, { size: 18 })}</span>
      <p className="mt-3 text-sm font-semibold text-[#0F172A]">{title}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

function SkeletonRows({ rows = 6 }) {
  return (
    <div className="space-y-3 p-4" aria-hidden="true">
      {Array.from({ length: rows }).map((_, i) => <div key={i} className="h-12 animate-pulse rounded-lg bg-slate-100" />)}
    </div>
  );
}

function Field({ label, children }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</p>
      <div className="mt-1 break-words text-[13px] text-[#0F172A]">{children || '-'}</div>
    </div>
  );
}

function Drawer({ title, subtitle, onClose, children, footer, labelId }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-end justify-center bg-[#07152F]/60 backdrop-blur-[3px] sm:items-center sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby={labelId} className="shm-menu flex max-h-[94vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl border border-[#E2E8F0] bg-white shadow-[0_24px_60px_-20px_rgba(7,21,47,0.55)] sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3 px-5 py-4 text-white sm:px-6" style={{ background: 'linear-gradient(110deg, #07152F 0%, #0B1B3A 60%, #102A5A 100%)' }}>
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/10 ring-1 ring-white/15"><CalendarDays size={18} /></span>
            <div className="min-w-0">
              <h2 id={labelId} className="truncate font-display text-lg font-bold">{title}</h2>
              {subtitle && <p className="truncate text-xs text-slate-300">{subtitle}</p>}
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-200 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white"><X size={18} /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6">{children}</div>
        {footer && <div className="flex flex-col-reverse gap-2 border-t border-slate-100 bg-[#F8FAFC] px-5 py-3.5 sm:flex-row sm:justify-end sm:px-6">{footer}</div>}
      </div>
    </div>,
    document.body
  );
}

function SectionTitle({ icon, children }) {
  return <h3 className="mb-2 mt-5 flex items-center gap-2 font-display text-[14px] font-bold text-[#0B1B3A]">{React.createElement(icon, { size: 15, className: "text-[#246BDE]" })}{children}</h3>;
}

function LeaveDetails({ leave, onClose, onReview }) {
  const [history, setHistory] = useState(null);
  const [histError, setHistError] = useState('');
  const [opening, setOpening] = useState(false);

  useEffect(() => {
    let alive = true;
    api.get(`/requests/leave/${leave.id}/history`)
      .then((data) => { if (alive) setHistory(data?.history || []); })
      .catch((err) => { if (alive) { setHistory([]); setHistError(err?.response?.data?.error || 'Could not load history.'); } });
    return () => { alive = false; };
  }, [leave.id]);

  const openDoc = async () => {
    setOpening(true);
    try { await viewProtectedFile(leave.document_url, `leave-${leave.id}`); } finally { setOpening(false); }
  };

  return (
    <Drawer
      labelId="leave-details-title"
      title={leave.employee_name || 'Leave details'}
      subtitle={`${leave.employee_id || ''} · ${leave.leave_type || 'Regular'} leave`}
      onClose={onClose}
      footer={<>
        <button type="button" onClick={onClose} className={GHOST_BTN}>Close</button>
        {leave.status === 'Pending' && (
          <button type="button" onClick={onReview} className="inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#246BDE] px-4 text-xs font-semibold text-white hover:bg-[#1A56B7] focus-visible:outline-2 focus-visible:outline-[#246BDE]">
            Review in Requests <ArrowRight size={14} />
          </button>
        )}
      </>}
    >
      <div className="flex flex-wrap items-center gap-2">
        <TypePill type={leave.leave_type} /><Pill value={leave.status} /><PayPill value={leave.pay_status} />
      </div>
      <div className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-3">
        <Field label="From">{fmtDate(leave.from_date)}</Field>
        <Field label="To">{fmtDate(leave.to_date)}</Field>
        <Field label="Days">{fmtNum(leave.leave_days)}</Field>
        <Field label="Role">{[leave.employee_role, leave.designation].filter(Boolean).join(' · ')}</Field>
        <Field label="Applied">{fmtDateTime(leave.created_at)}</Field>
        <Field label="Decided">{leave.decision_at ? fmtDateTime(leave.decision_at) : null}</Field>
        <Field label="Decided by">{leave.action_by_name}</Field>
        <Field label="Cancelled">{leave.cancelled_at ? fmtDateTime(leave.cancelled_at) : null}</Field>
        <Field label="Balance policy">{leave.balance_policy}</Field>
      </div>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <Field label="Reason"><p className="whitespace-pre-wrap">{leave.reason}</p></Field>
        <Field label="HR remark"><p className="whitespace-pre-wrap">{leave.hr_remark}</p></Field>
      </div>
      {leave.document_url && (
        <button type="button" onClick={openDoc} disabled={opening} className={`${GHOST_BTN} mt-4`}>
          {opening ? <Loader2 size={14} className="animate-spin" /> : <Paperclip size={14} />} View document
        </button>
      )}
      <SectionTitle icon={History}>Approval history</SectionTitle>
      {history === null ? <SkeletonRows rows={2} /> : histError ? (
        <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">{histError}</p>
      ) : history.length === 0 ? <p className="text-xs text-slate-500">No history recorded.</p> : (
        <ol className="space-y-2">
          {history.map((h, i) => (
            <li key={i} className="rounded-lg border border-slate-100 bg-[#F8FAFC] px-3 py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[13px] font-semibold text-[#0F172A]">{h.action}{h.actor_name ? ` by ${h.actor_name}` : ''}{h.actor_role ? ` (${h.actor_role})` : ''}</p>
                <span className="text-[11px] text-slate-500">{fmtDateTime(h.created_at)}</span>
              </div>
              <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">
                {h.pay_status && <span>Pay: {h.pay_status}</span>}
                {h.balance_before != null && <span>Balance {fmtNum(h.balance_before)} to {fmtNum(h.balance_after)}</span>}
              </div>
              {h.remark && <p className="mt-1 text-xs text-slate-600">{h.remark}</p>}
            </li>
          ))}
        </ol>
      )}
    </Drawer>
  );
}

function EmployeeLeaveDrawer({ emp, onClose, onOpenLeave }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    api.get(`/requests/leave/admin/employee/${emp.id}`)
      .then((res) => { if (alive) setData(res || {}); })
      .catch((err) => { if (alive) setError(err?.response?.data?.error || 'Could not load employee leave data.'); });
    return () => { alive = false; };
  }, [emp.id]);

  const s = data?.summary || {};
  const allocations = data?.allocations || [];
  const ledger = data?.ledger || [];
  const leaves = data?.history || [];

  return (
    <Drawer labelId="emp-leave-title" title={emp.full_name || 'Employee'} subtitle={[emp.employee_id, emp.role, emp.designation].filter(Boolean).join(' · ')} onClose={onClose}
      footer={<button type="button" onClick={onClose} className={GHOST_BTN}>Close</button>}>
      {error ? (
        <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">{error}</p>
      ) : !data ? <SkeletonRows rows={5} /> : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              ['Available', s.available], ['This month', s.currentMonthAllocation], ['Carried forward', s.carriedForward], ['Total allocated', s.totalAllocated],
              ['Paid used', s.paidUsed], ['Unpaid days', s.unpaidDays], ['Emergency', s.emergency?.total], ['Emergency pending', s.emergency?.pending]
            ].map(([l, v]) => (
              <div key={l} className="rounded-lg border border-slate-100 bg-[#F8FAFC] px-3 py-2.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{l}</p>
                <p className="mt-0.5 font-display text-lg font-bold tabular-nums text-[#0F172A]">{fmtNum(v)}</p>
              </div>
            ))}
          </div>

          <SectionTitle icon={CalendarDays}>Allocation history</SectionTitle>
          {allocations.length === 0 ? <p className="text-xs text-slate-500">No allocations yet.</p> : (
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-100">
              {allocations.map((a, i) => (
                <li key={i} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
                  <span className="font-semibold text-[#0F172A]">{a.alloc_month}</span>
                  <span className="text-slate-600">+{fmtNum(a.days)} day(s){num(a.carried_in) ? ` · carried in ${fmtNum(a.carried_in)}` : ''}</span>
                </li>
              ))}
            </ul>
          )}

          <SectionTitle icon={Wallet}>Ledger</SectionTitle>
          {ledger.length === 0 ? <p className="text-xs text-slate-500">No ledger entries.</p> : (
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-100">
              {ledger.map((t) => (
                <li key={t.id} className="flex items-start justify-between gap-3 px-3 py-2 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-[#0F172A]">{t.txn_type}</p>
                    <p className="truncate text-slate-500" title={t.description}>{fmtDate(t.txn_date)}{t.description ? ` · ${t.description}` : ''}</p>
                  </div>
                  <span className={`shrink-0 font-semibold tabular-nums ${num(t.days) < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>{num(t.days) > 0 ? '+' : ''}{fmtNum(t.days)}</span>
                </li>
              ))}
            </ul>
          )}

          <SectionTitle icon={FileText}>All leaves</SectionTitle>
          {leaves.length === 0 ? <p className="text-xs text-slate-500">No leave applications.</p> : (
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-100">
              {leaves.map((l) => (
                <li key={l.id}>
                  <button type="button" onClick={() => onOpenLeave({ ...l, employee_name: emp.full_name, employee_id: emp.employee_id, employee_role: emp.role, designation: emp.designation, avatar_url: emp.avatar_url, from_date: l.from_date || l.final_from_date || l.requested_from_date, to_date: l.to_date || l.final_to_date || l.requested_to_date })}
                    className="flex w-full cursor-pointer flex-wrap items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-slate-50">
                    <span className="flex items-center gap-2"><TypePill type={l.leave_type} /><span className="text-slate-700">{fmtDate(l.from_date || l.final_from_date || l.requested_from_date)} - {fmtDate(l.to_date || l.final_to_date || l.requested_to_date)} · {fmtNum(l.leave_days)} d</span></span>
                    <span className="flex gap-1.5"><Pill value={l.status} /><PayPill value={l.pay_status} /></span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Drawer>
  );
}

function Pager({ page, pages, total, onPage }) {
  if (total <= PAGE_SIZE) return null;
  return (
    <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-xs text-slate-500">
      <span>{(page - 1) * PAGE_SIZE + 1}-{Math.min(page * PAGE_SIZE, total)} of {total}</span>
      <div className="flex gap-2">
        <button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => onPage(page - 1)} className={`${GHOST_BTN} disabled:opacity-50`}><ChevronLeft size={14} /></button>
        <button type="button" aria-label="Next page" disabled={page >= pages} onClick={() => onPage(page + 1)} className={`${GHOST_BTN} disabled:opacity-50`}><ChevronRight size={14} /></button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

const ADJ_REASONS = ['Compensatory off', 'Correction', 'Joining bonus leave', 'Policy adjustment'];

function AdjustLeaveModal({ emp, onClose, onDone }) {
  const [mode, setMode] = useState('add');
  const [days, setDays] = useState(1);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const available = num(emp.available);
  const delta = mode === 'add' ? days : -days;
  const after = available + delta;
  const invalid = !(days > 0) || days > 60 || after < 0 || !reason.trim();

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !saving) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, saving]);

  const step = (d) => setDays((v) => Math.min(60, Math.max(0.5, Math.round((v + d) * 2) / 2)));

  const submit = async (e) => {
    e.preventDefault();
    if (invalid || saving) return;
    setSaving(true); setError('');
    try {
      const res = await api.post(`/requests/leave/admin/employee/${emp.id}/adjust`, { delta, reason: reason.trim() });
      onDone(res?.message || 'Balance updated.');
    } catch (err) {
      setError(err?.response?.data?.error || err?.message || 'Could not update the balance.');
      setSaving(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-end justify-center bg-[#07152F]/60 backdrop-blur-[3px] sm:items-center sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget && !saving) onClose(); }}>
      <form onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="adj-title" className="shm-menu flex max-h-[94vh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl border border-[#E2E8F0] bg-white shadow-[0_24px_60px_-20px_rgba(7,21,47,0.55)] sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3 px-5 py-4 text-white" style={{ background: 'linear-gradient(110deg, #07152F 0%, #0B1B3A 60%, #102A5A 100%)' }}>
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/10 ring-1 ring-white/15"><SlidersHorizontal size={18} /></span>
            <div className="min-w-0">
              <h2 id="adj-title" className="font-display text-lg font-bold">Adjust paid leave</h2>
              <p className="truncate text-xs text-slate-300">{emp.full_name} · {emp.employee_id}</p>
            </div>
          </div>
          <button type="button" onClick={onClose} disabled={saving} aria-label="Close" className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white"><X size={18} /></button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4">
          <div className="grid grid-cols-3 gap-2 text-center">
            {[['Left now', available], ['Change', delta], ['After', after]].map(([l, v], i) => (
              <div key={l} className={`rounded-lg border px-2 py-2.5 ${i === 2 ? (after < 0 ? 'border-rose-200 bg-rose-50' : 'border-blue-100 bg-blue-50') : 'border-slate-200 bg-[#F8FAFC]'}`}>
                <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">{l}</p>
                <p className={`font-display text-xl font-bold tabular-nums ${i === 1 ? (v > 0 ? 'text-emerald-600' : 'text-rose-600') : i === 2 && after < 0 ? 'text-rose-600' : 'text-[#0F172A]'}`}>{i === 1 && v > 0 ? '+' : ''}{fmtNum(v)}</p>
              </div>
            ))}
          </div>

          <div role="radiogroup" aria-label="Adjustment type" className="grid grid-cols-2 rounded-lg bg-slate-100 p-0.5 text-xs">
            {[['add', 'Add days', Plus], ['remove', 'Remove days', Minus]].map(([k, l, Ic]) => (
              <button key={k} type="button" role="radio" aria-checked={mode === k} onClick={() => setMode(k)}
                className={`inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-md ${mode === k ? `bg-white font-semibold shadow-[0_1px_2px_rgba(15,23,42,0.08)] ${k === 'add' ? 'text-emerald-700' : 'text-rose-700'}` : 'text-slate-600 hover:text-slate-900'}`}>
                {React.createElement(Ic, { size: 14 })}{l}
              </button>
            ))}
          </div>

          <div>
            <label htmlFor="adj-days" className="mb-1.5 block text-xs font-semibold text-slate-700">Days</label>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => step(-0.5)} aria-label="Decrease by half a day" className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"><Minus size={16} /></button>
              <input id="adj-days" type="number" inputMode="decimal" min="0.5" max="60" step="0.5" value={days}
                onChange={(e) => setDays(e.target.value === '' ? 0 : Number(e.target.value))}
                className="h-10 min-w-0 flex-1 rounded-lg border border-slate-200 bg-[#F8FAFC] text-center text-[15px] font-semibold tabular-nums text-slate-900 outline-none focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15" />
              <button type="button" onClick={() => step(0.5)} aria-label="Increase by half a day" className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"><Plus size={16} /></button>
            </div>
            {after < 0 && <p className="mt-1.5 text-[11px] font-medium text-rose-600">Can’t remove more than the {fmtNum(available)} day{available === 1 ? '' : 's'} left.</p>}
          </div>

          <div>
            <label htmlFor="adj-reason" className="mb-1.5 block text-xs font-semibold text-slate-700">Reason <span className="text-rose-600">*</span></label>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {ADJ_REASONS.map((r) => (
                <button key={r} type="button" onClick={() => setReason(r)} className={`cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-medium ${reason === r ? 'border-[#246BDE] bg-blue-50 text-[#1A56B7]' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}>{r}</button>
              ))}
            </div>
            <input id="adj-reason" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="Why is this being changed?"
              className="h-10 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 text-[13px] text-slate-900 outline-none placeholder:text-slate-400 focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15" />
            <p className="mt-1 text-[11px] text-slate-500">Recorded in the employee’s leave history with your name.</p>
          </div>

          {error && <div role="alert" className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-medium text-rose-700"><AlertTriangle size={14} className="mt-0.5 shrink-0" />{error}</div>}
        </div>

        <div className="flex flex-col-reverse gap-2 border-t border-slate-100 bg-[#F8FAFC] px-5 py-3.5 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} disabled={saving} className="inline-flex h-10 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
          <button type="submit" disabled={invalid || saving}
            className={`inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg px-4 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50 ${mode === 'add' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-rose-600 hover:bg-rose-700'}`}>
            {saving && <Loader2 size={14} className="animate-spin" />}
            {mode === 'add' ? `Add ${fmtNum(days || 0)} day${days === 1 ? '' : 's'}` : `Remove ${fmtNum(days || 0)} day${days === 1 ? '' : 's'}`}
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}

export default function AdminLeaves() {
  const navigate = useNavigate();
  const [tab, setTab] = useState('leaves');
  const [leaves, setLeaves] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const [search, setSearch] = useState('');
  const [role, setRole] = useState('');
  const [type, setType] = useState('');
  const [status, setStatus] = useState('');
  const [month, setMonth] = useState('');
  const [page, setPage] = useState(1);
  const [empSearch, setEmpSearch] = useState('');

  const [selectedLeave, setSelectedLeave] = useState(null);
  const [selectedEmp, setSelectedEmp] = useState(null);
  const [adjustEmp, setAdjustEmp] = useState(null);
  const [notice, setNotice] = useState('');
  const { user } = useAuth();
  const canAdjust = (e) => e.id !== user?.id && (user?.role === 'Admin' || (user?.role === 'HR' && e.role !== 'HR'));

  const fetchData = useCallback(async () => {
    try {
      const data = await api.get('/requests/leave/admin/all');
      setLeaves(data?.leaves || []);
      setEmployees(data?.employees || []);
      setError('');
    } catch (err) {
      setError(err?.response?.data?.error || 'Could not load leave data.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  useRealtimeEvent('leave-request:created', () => fetchData());
  useRealtimeEvent('leave-request:approved', () => fetchData());
  useRealtimeEvent('leave-request:rejected', () => fetchData());
  useRealtimeEvent('leave-request:updated', () => fetchData());

  const refresh = () => { setRefreshing(true); fetchData(); };
  const retry = () => { setLoading(true); fetchData(); };

  const today = localToday();

  const stats = useMemo(() => {
    const ym = today.slice(0, 7);
    const [ms, me] = monthRange(ym);
    let pending = 0; let paidMonth = 0; let unpaid = 0;
    const onLeave = [];
    leaves.forEach((l) => {
      const f = d10(l.from_date); const t = d10(l.to_date) || f;
      if (l.status === 'Pending') pending += 1;
      if (l.status === 'Approved' && f >= ms && f <= me) paidMonth += num(l.leave_days);
      if (l.status === 'Approved' && f <= today && t >= today) onLeave.push(l.employee_name);
    });
    unpaid = employees.reduce((sum, e) => sum + num(e.unpaid_days), 0);
    return { total: leaves.length, pending, paidMonth, unpaid, onLeave, ms, me };
  }, [leaves, employees, today]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const range = month ? monthRange(month) : null;
    return leaves
      .filter((l) => {
        if (q && !`${l.employee_name || ''} ${l.employee_id || ''}`.toLowerCase().includes(q)) return false;
        if (role && l.employee_role !== role) return false;
        if (type && (l.leave_type || 'Regular') !== type) return false;
        if (status && l.status !== status) return false;
        if (range) {
          const f = d10(l.from_date); const t = d10(l.to_date) || f;
          if (f > range[1] || t < range[0]) return false;
        }
        return true;
      })
      .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0) || num(b.id) - num(a.id));
  }, [leaves, search, role, type, status, month]);

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const curPage = Math.min(page, pages);
  const pageRows = filtered.slice((curPage - 1) * PAGE_SIZE, curPage * PAGE_SIZE);
  const hasFilters = search || role || type || status || month;
  const clearFilters = () => { setSearch(''); setRole(''); setType(''); setStatus(''); setMonth(''); setPage(1); };
  const withReset = (setter) => (e) => { setter(e.target.value); setPage(1); };

  const filteredEmps = useMemo(() => {
    const q = empSearch.trim().toLowerCase();
    return employees
      .filter((e) => !q || `${e.full_name || ''} ${e.employee_id || ''}`.toLowerCase().includes(q))
      .sort((a, b) => (a.full_name || '').localeCompare(b.full_name || ''));
  }, [employees, empSearch]);

  const goReview = () => { setSelectedLeave(null); navigate('/admin/requests?category=leave'); };

  const onLeaveFoot = stats.onLeave.length
    ? stats.onLeave.slice(0, 3).join(', ') + (stats.onLeave.length > 3 ? ` +${stats.onLeave.length - 3} more` : '')
    : 'Nobody is on leave today';

  return (
    <div className="mx-auto flex w-full max-w-[1480px] flex-col gap-6 pb-8">
      {/* Banner */}
      <section className="relative overflow-hidden rounded-2xl border border-[#1E3A6E] p-6 text-white shadow-sm" style={{ background: 'linear-gradient(90deg, #07152F 0%, #0B1B3A 50%, #102A5A 100%)' }}>
        <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-[#246BDE]/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-20 left-1/3 h-48 w-48 rounded-full bg-[#246BDE]/20 blur-3xl" />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-blue-200"><CalendarDays size={12} /> Leave management</span>
            <h1 className="mt-3 font-display text-[26px] font-extrabold leading-tight sm:text-[30px]">Leaves</h1>
            <p className="mt-1 max-w-2xl text-xs text-slate-300 lg:text-sm">Every leave application across the company, with paid balances per employee. Decisions are made in Requests.</p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div role="tablist" aria-label="Leave views" className="inline-flex rounded-lg border border-white/15 bg-white/10 p-0.5 text-xs">
              {[['leaves', 'All leaves', leaves.length], ['balances', 'Employee balances', employees.length]].map(([key, label, count]) => (
                <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}
                  className={`inline-flex flex-1 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-md px-3 py-2 sm:flex-none ${tab === key ? 'bg-white font-semibold text-[#0B1B3A] shadow-sm' : 'text-slate-200 hover:bg-white/10'}`}>
                  {label}<span className={`rounded-full px-1.5 text-[10px] tabular-nums ${tab === key ? 'bg-blue-50 text-[#246BDE]' : 'bg-white/10'}`}>{count}</span>
                </button>
              ))}
            </div>
            <button type="button" onClick={refresh} disabled={refreshing || loading} className="inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg border border-white/20 bg-white/10 px-4 text-xs font-semibold text-white hover:bg-white/15 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-white">
              <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} /> Refresh
            </button>
          </div>
        </div>
      </section>

      {/* Stats */}
      {loading ? (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-5 lg:gap-5">{Array.from({ length: 5 }).map((_, i) => <div key={i} className="h-28 animate-pulse rounded-xl bg-slate-100" />)}</div>
      ) : !error && (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-5 lg:gap-5">
          <StatCard label="Applications" value={stats.total} icon={FileText} tone="blue" />
          <StatCard label="Pending" value={stats.pending} icon={Clock} tone="amber" />
          <StatCard label="Approved days this month" value={fmtNum(stats.paidMonth)} icon={CheckCircle2} tone="emerald" />
          <StatCard label="Unpaid days" value={fmtNum(stats.unpaid)} icon={AlertTriangle} tone="rose" />
          <div className="col-span-2 lg:col-span-1">
            <StatCard label="On leave today" value={stats.onLeave.length} icon={Users} tone="indigo" foot={onLeaveFoot} />
          </div>
        </div>
      )}

      {error && !loading && (
        <div role="alert" className="flex flex-col gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700 sm:flex-row sm:items-center sm:justify-between">
          <span className="flex items-center gap-2"><AlertTriangle size={14} /> {error}</span>
          <button type="button" onClick={retry} className="inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-lg border border-rose-200 bg-white px-3 font-semibold text-rose-700 hover:bg-rose-100">
            <RefreshCw size={14} /> Retry
          </button>
        </div>
      )}

      {tab === 'leaves' ? (
        <section className={CARD}>
          <div className="grid grid-cols-1 gap-3 border-b border-slate-100 p-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))_auto]">
            <div className="relative">
              <label htmlFor="lv-search" className="sr-only">Search by name or ID</label>
              <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input id="lv-search" type="search" value={search} onChange={withReset(setSearch)} placeholder="Search name or employee ID" className={SEARCH_INPUT} />
            </div>
            <div>
              <label htmlFor="lv-role" className="sr-only">Role</label>
              <select id="lv-role" value={role} onChange={withReset(setRole)} className={INPUT}>
                <option value="">All roles</option>{ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="lv-type" className="sr-only">Leave type</label>
              <select id="lv-type" value={type} onChange={withReset(setType)} className={INPUT}>
                <option value="">All types</option>{TYPES.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="lv-status" className="sr-only">Status</label>
              <select id="lv-status" value={status} onChange={withReset(setStatus)} className={INPUT}>
                <option value="">All statuses</option>{STATUSES.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="lv-month" className="sr-only">Month</label>
              <input id="lv-month" type="month" value={month} onChange={withReset(setMonth)} className={INPUT} />
            </div>
            <button type="button" onClick={clearFilters} disabled={!hasFilters} className={`${GHOST_BTN} disabled:opacity-50`}><X size={14} /> Clear</button>
          </div>

          {loading ? <SkeletonRows /> : filtered.length === 0 ? (
            <EmptyState title={hasFilters ? 'No leaves match these filters' : 'No leave applications yet'} hint={hasFilters ? 'Try clearing a filter or picking another month.' : 'Applications will appear here as employees submit them.'} />
          ) : (
            <>
              {/* Desktop table */}
              <div className="hidden lg:block">
                <table className="w-full table-fixed">
                  <thead className="bg-[#F8FAFC]">
                    <tr>
                      <th className={`${TH} w-[22%]`}>Employee</th>
                      <th className={`${TH} w-[9%]`}>Type</th>
                      <th className={`${TH} w-[10%]`}>From</th>
                      <th className={`${TH} w-[10%]`}>To</th>
                      <th className={`${TH} w-[6%]`}>Days</th>
                      <th className={TH}>Reason</th>
                      <th className={`${TH} w-[15%]`}>Status</th>
                      <th className={`${TH} w-[12%]`}>Decided by</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pageRows.map((l) => (
                      <tr key={l.id} tabIndex={0} onClick={() => setSelectedLeave(l)} onKeyDown={(e) => { if (e.key === 'Enter') setSelectedLeave(l); }} className="cursor-pointer hover:bg-slate-50/70 focus-visible:outline-2 focus-visible:outline-[#246BDE]">
                        <td className={TD}><EmployeeCell name={l.employee_name} empId={l.employee_id} role={l.employee_role} avatar={l.avatar_url} /></td>
                        <td className={TD}><TypePill type={l.leave_type} /></td>
                        <td className={`${TD} whitespace-nowrap`}>{fmtDate(l.from_date)}</td>
                        <td className={`${TD} whitespace-nowrap`}>{fmtDate(l.to_date)}</td>
                        <td className={`${TD} tabular-nums`}>{fmtNum(l.leave_days)}</td>
                        <td className={TD}><p className="truncate" title={l.reason}>{l.reason || '-'}</p></td>
                        <td className={TD}><div className="flex flex-wrap gap-1.5"><Pill value={l.status} /><PayPill value={l.pay_status} /></div></td>
                        <td className={TD}><p className="truncate" title={l.action_by_name}>{l.action_by_name || '-'}</p></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {/* Mobile cards */}
              <ul className="divide-y divide-slate-100 lg:hidden">
                {pageRows.map((l) => (
                  <li key={l.id}>
                    <button type="button" onClick={() => setSelectedLeave(l)} className="flex w-full cursor-pointer flex-col gap-2.5 px-4 py-3.5 text-left hover:bg-slate-50/70">
                      <div className="flex w-full items-start justify-between gap-3">
                        <EmployeeCell name={l.employee_name} empId={l.employee_id} role={l.employee_role} avatar={l.avatar_url} />
                        <TypePill type={l.leave_type} />
                      </div>
                      <p className="text-xs text-slate-600">{fmtDate(l.from_date)} - {fmtDate(l.to_date)} · {fmtNum(l.leave_days)} day(s)</p>
                      {l.reason && <p className="line-clamp-2 text-xs text-slate-500">{l.reason}</p>}
                      <div className="flex flex-wrap items-center gap-1.5"><Pill value={l.status} /><PayPill value={l.pay_status} />{l.action_by_name && <span className="text-[11px] text-slate-500">by {l.action_by_name}</span>}</div>
                    </button>
                  </li>
                ))}
              </ul>
              <Pager page={curPage} pages={pages} total={filtered.length} onPage={setPage} />
            </>
          )}
        </section>
      ) : (
        <section className={CARD}>
          {notice && (
            <div role="status" className="m-4 mb-0 flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-700">
              <span className="inline-flex items-center gap-2"><CheckCircle2 size={14} />{notice}</span>
              <button type="button" onClick={() => setNotice('')} aria-label="Dismiss" className="cursor-pointer rounded p-1 hover:bg-emerald-100"><X size={13} /></button>
            </div>
          )}
          <div className="border-b border-slate-100 p-4">
            <div className="relative sm:max-w-sm">
              <label htmlFor="emp-search" className="sr-only">Search employees</label>
              <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input id="emp-search" type="search" value={empSearch} onChange={(e) => setEmpSearch(e.target.value)} placeholder="Search name or employee ID" className={SEARCH_INPUT} />
            </div>
          </div>
          {loading ? <SkeletonRows /> : filteredEmps.length === 0 ? (
            <EmptyState icon={Users} title="No employees found" hint={empSearch ? 'Try a different search.' : 'No employees have leave balances yet.'} />
          ) : (
            <>
              <div className="hidden md:block">
                <table className="w-full table-fixed">
                  <thead className="bg-[#F8FAFC]">
                    <tr>
                      <th className={`${TH} w-[24%]`}>Employee</th>
                      <th className={TH}>Left</th>
                      <th className={TH}>Used</th>
                      <th className={TH}>Carried fwd</th>
                      <th className={TH}>This month</th>
                      <th className={TH}>Adjusted</th>
                      <th className={TH}>Unpaid</th>
                      <th className={TH}>Pending</th>
                      <th className={`${TH} w-[96px] text-right`}><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredEmps.map((e) => (
                      <tr key={e.id} tabIndex={0} onClick={() => setSelectedEmp(e)} onKeyDown={(ev) => { if (ev.key === 'Enter') setSelectedEmp(e); }} className="cursor-pointer hover:bg-slate-50/70 focus-visible:outline-2 focus-visible:outline-[#246BDE]">
                        <td className={TD}><EmployeeCell name={e.full_name} empId={e.employee_id} role={e.role} avatar={e.avatar_url} /></td>
                        <td className={TD}><span className={`inline-flex h-7 min-w-9 items-center justify-center rounded-md px-2 text-[13px] font-bold tabular-nums ${num(e.available) > 0 ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100' : 'bg-slate-100 text-slate-500'}`}>{fmtNum(e.available)}</span></td>
                        <td className={`${TD} tabular-nums`}>{fmtNum(e.total_used)}</td>
                        <td className={`${TD} tabular-nums`}>{fmtNum(e.carried_forward)}</td>
                        <td className={`${TD} tabular-nums`}>{num(e.this_month) > 0 ? `+${fmtNum(e.this_month)}` : '0'}</td>
                        <td className={`${TD} tabular-nums ${num(e.adjustments) > 0 ? 'text-emerald-700' : num(e.adjustments) < 0 ? 'text-rose-700' : ''}`}>{num(e.adjustments) > 0 ? '+' : ''}{fmtNum(e.adjustments)}</td>
                        <td className={`${TD} tabular-nums ${num(e.unpaid_days) > 0 ? 'font-semibold text-rose-700' : ''}`}>{fmtNum(e.unpaid_days)}</td>
                        <td className={TD}>{num(e.pending_count) > 0 ? <Pill value="Pending" prefix={`${num(e.pending_count)} `} /> : <span className="tabular-nums">0</span>}</td>
                        <td className={`${TD} text-right`}>
                          {canAdjust(e) && (
                            <button type="button" onClick={(ev) => { ev.stopPropagation(); setAdjustEmp(e); }} onKeyDown={(ev) => ev.stopPropagation()}
                              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:border-[#246BDE] hover:text-[#246BDE] focus-visible:outline-2 focus-visible:outline-[#246BDE]">
                              <SlidersHorizontal size={13} />Adjust
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <ul className="divide-y divide-slate-100 md:hidden">
                {filteredEmps.map((e) => (
                  <li key={e.id}>
                    <div className="flex w-full flex-col gap-2.5 px-4 py-3.5">
                     <div className="flex items-center justify-between gap-2">
                      <button type="button" onClick={() => setSelectedEmp(e)} className="min-w-0 flex-1 cursor-pointer text-left"><EmployeeCell name={e.full_name} empId={e.employee_id} role={e.role} avatar={e.avatar_url} /></button>
                      {canAdjust(e) && (
                        <button type="button" onClick={() => setAdjustEmp(e)} aria-label={`Adjust leave for ${e.full_name}`} className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:border-[#246BDE] hover:text-[#246BDE]"><SlidersHorizontal size={13} />Adjust</button>
                      )}
                     </div>
                      <div className="grid w-full grid-cols-3 gap-2 text-center sm:grid-cols-6">
                        {[['Left', e.available], ['Used', e.total_used], ['Carried', e.carried_forward], ['This month', e.this_month], ['Adjusted', e.adjustments], ['Unpaid', e.unpaid_days]].map(([l, v]) => (
                          <div key={l} className="rounded-md bg-[#F8FAFC] px-1 py-1.5">
                            <p className="text-[10px] font-semibold uppercase text-slate-500">{l}</p>
                            <p className="text-[13px] font-bold tabular-nums text-[#0F172A]">{fmtNum(v)}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      {adjustEmp && <AdjustLeaveModal emp={adjustEmp} onClose={() => setAdjustEmp(null)} onDone={(msg) => { setAdjustEmp(null); setNotice(msg); fetchData(); }} />}
      {selectedEmp && <EmployeeLeaveDrawer emp={selectedEmp} onClose={() => setSelectedEmp(null)} onOpenLeave={(l) => { setSelectedEmp(null); setSelectedLeave(l); }} />}
      {selectedLeave && <LeaveDetails key={selectedLeave.id} leave={selectedLeave} onClose={() => setSelectedLeave(null)} onReview={goReview} />}
    </div>
  );
}
