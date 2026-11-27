import React, { useState, useEffect, useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { createPortal } from 'react-dom';
import {
  Inbox, CalendarDays, Clock, CheckCircle2, XCircle, Search, X, RefreshCw,
  AlertTriangle, Loader2, ShieldCheck, MapPin, ExternalLink, History, Hourglass, Ban, CalendarClock, Filter
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import { formatISTDate, formatISTTime, formatISTDateTime, getIndianTodayStr } from '../../utils/timezone';
import { ProtectedAvatar } from '../../utils/fileClient';

/* ------------------------------------------------------------------ */
/* Presentation helpers (pure, no behaviour)                           */
/* ------------------------------------------------------------------ */
const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#246BDE]';
const BTN = `inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg px-4 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto ${FOCUS}`;
const BTN_APPROVE = `${BTN} bg-emerald-600 text-white shadow-sm hover:bg-emerald-700`;
const BTN_REJECT = `${BTN} border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100`;
const BTN_DANGER = `${BTN} bg-rose-600 text-white shadow-sm hover:bg-rose-700`;
const BTN_GHOST = `${BTN} border border-slate-200 bg-white text-slate-700 hover:bg-slate-50`;
const FIELD = 'w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 text-[13px] text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15';
const TOOL_INPUT = 'h-9 rounded-lg border border-slate-200 bg-[#F8FAFC] text-xs text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15';
const TH = 'px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500 first:pl-5 last:pr-5';
const TD = 'px-4 py-3 align-top first:pl-5 last:pr-5';
const LINK = `inline-flex cursor-pointer items-center gap-1 rounded font-semibold text-[#246BDE] hover:text-[#1A56B7] hover:underline ${FOCUS}`;

const CATEGORY_META = {
  attendance: {
    label: 'Attendance',
    title: 'Attendance requests',
    subtitle: 'Late punch-in and early check-out exceptions',
    icon: Clock,
    tone: 'border-amber-100 bg-amber-50 text-amber-600'
  },
  leave: {
    label: 'Leave',
    title: 'Leave requests',
    subtitle: 'Time-off applications and reporting times',
    icon: CalendarDays,
    tone: 'border-blue-100 bg-blue-50 text-[#246BDE]'
  },
  field: {
    label: 'Field visits',
    title: 'Field visit requests',
    subtitle: 'Client visits with captured location — Admin only',
    icon: MapPin,
    tone: 'border-indigo-100 bg-indigo-50 text-indigo-600'
  }
};

const TYPE_PILL = {
  attendance: 'border-amber-100 bg-amber-50 text-amber-800',
  leave: 'border-blue-100 bg-blue-50 text-[#1A56B7]',
  field: 'border-indigo-100 bg-indigo-50 text-indigo-700'
};

const DATE_FILTER_LABEL = { all: 'All time', '7days': 'Past 7 days', month: 'Past 30 days', date: 'Specific date' };

const PILL_TONES = {
  emerald: { cls: 'border-emerald-200 bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' },
  rose: { cls: 'border-rose-200 bg-rose-50 text-rose-700', dot: 'bg-rose-500' },
  amber: { cls: 'border-amber-200 bg-amber-50 text-amber-800', dot: 'bg-amber-400' },
  slate: { cls: 'border-slate-200 bg-slate-50 text-slate-600', dot: 'bg-slate-400' }
};

const statusTone = (status = '') => {
  const s = String(status).toLowerCase();
  if (s === 'approved') return PILL_TONES.emerald;
  if (s.includes('pend') || s.includes('review')) return PILL_TONES.amber;
  if (s === 'completed' || s === 'expired') return PILL_TONES.slate;
  return PILL_TONES.rose; // Rejected / declined / anything else (matches previous fallback)
};

function StatusPill({ status }) {
  const t = statusTone(status);
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${t.cls}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${t.dot}`} aria-hidden="true" />
      {status}
    </span>
  );
}

function TypePill({ category, children }) {
  return (
    <span className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${TYPE_PILL[category]}`}>
      {children}
    </span>
  );
}

function ReqAvatar({ name, src, size = 'h-10 w-10 text-sm' }) {
  const initial = name ? name.charAt(0).toUpperCase() : 'U';
  return (
    <span className={`${size} flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-blue-50 font-semibold text-[#1A56B7] ring-1 ring-slate-200`}>
      {src
        ? <ProtectedAvatar src={src} alt={name || 'Employee'} fallback={initial} className="h-full w-full rounded-full object-cover" />
        : <span aria-hidden="true">{initial}</span>}
    </span>
  );
}

function Detail({ label, children, wide = false }) {
  return (
    <div className={`min-w-0 ${wide ? 'col-span-2' : ''}`}>
      <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{label}</dt>
      <dd className="mt-0.5 break-anywhere text-[13px] font-medium text-[#0F172A]">{children}</dd>
    </div>
  );
}

function ReasonBlock({ text }) {
  return (
    <figure className="rounded-lg border border-slate-100 bg-white px-3.5 py-2.5">
      <figcaption className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Reason</figcaption>
      <blockquote className="mt-1 break-anywhere border-l-2 border-[#246BDE]/30 pl-3 text-[13px] leading-relaxed text-slate-700">
        &ldquo;{text}&rdquo;
      </blockquote>
    </figure>
  );
}

function EmptyState({ icon, title, hint }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-full border border-blue-100 bg-blue-50 text-[#246BDE]" aria-hidden="true">
        {React.createElement(icon, { size: 22 })}
      </span>
      <p className="mt-3 text-sm font-semibold text-[#0F172A]">{title}</p>
      <p className="mt-1 max-w-sm text-xs text-slate-500">{hint}</p>
    </div>
  );
}

function CardSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-4 p-4 sm:p-5 xl:grid-cols-2" aria-hidden="true">
      {[0, 1].map((i) => (
        <div key={i} className="space-y-3 rounded-xl border border-[#E2E8F0] p-4 sm:p-5">
          <div className="flex items-center gap-3">
            <span className="h-10 w-10 animate-pulse rounded-full bg-slate-100" />
            <div className="flex-1 space-y-2">
              <span className="block h-3 w-1/3 animate-pulse rounded-lg bg-slate-100" />
              <span className="block h-2.5 w-1/4 animate-pulse rounded-lg bg-slate-100" />
            </div>
          </div>
          <span className="block h-20 animate-pulse rounded-lg bg-slate-100" />
          <span className="block h-10 animate-pulse rounded-lg bg-slate-100" />
        </div>
      ))}
    </div>
  );
}

function RowSkeleton() {
  return (
    <div className="space-y-2.5 p-4 sm:p-5" aria-hidden="true">
      {[0, 1, 2, 3].map((i) => <span key={i} className="block h-12 animate-pulse rounded-lg bg-slate-100" />)}
    </div>
  );
}

function DecisionModal({ id, icon, title, subtitle, busy, onClose, children }) {
  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-end justify-center bg-[#07152F]/60 backdrop-blur-[3px] sm:items-center sm:p-4"
      onMouseDown={(ev) => { if (ev.target === ev.currentTarget && !busy) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        className="shm-menu flex max-h-[94vh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl border border-[#E2E8F0] bg-white shadow-[0_24px_60px_-20px_rgba(7,21,47,0.55)] sm:rounded-2xl"
      >
        <div className="relative shrink-0 overflow-hidden px-5 py-4 text-white sm:px-6" style={{ background: 'linear-gradient(110deg, #07152F 0%, #0B1B3A 60%, #102A5A 100%)' }}>
          <div className="pointer-events-none absolute -right-12 -top-16 h-44 w-44 rounded-full bg-[#246BDE]/25 blur-2xl" aria-hidden="true" />
          <div className="relative flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-blue-200 ring-1 ring-white/15" aria-hidden="true">
                {React.createElement(icon, { size: 19 })}
              </span>
              <div className="min-w-0">
                <h2 id={`${id}-title`} className="truncate font-display text-lg font-bold leading-tight">{title}</h2>
                <p className="truncate text-xs text-slate-300">{subtitle}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-300 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        </div>
        {children}
      </div>
    </div>,
    document.body
  );
}

function ModalWho({ request }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
      <ReqAvatar name={request.employee_name} src={request.avatar_url} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-semibold text-[#0F172A]">{request.employee_name}</p>
        <p className="truncate text-xs text-slate-500">{[request.employee_id, request.employee_role].filter(Boolean).join(' · ')}</p>
      </div>
    </div>
  );
}

function ModalFooter({ status, busy, spinning, onCancel }) {
  const approve = status === 'Approved';
  return (
    <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-slate-100 bg-[#F8FAFC] px-5 py-3.5 sm:flex-row sm:justify-end sm:px-6">
      <button type="button" onClick={onCancel} className={BTN_GHOST}>Cancel</button>
      <button type="submit" disabled={busy} aria-busy={spinning} className={approve ? BTN_APPROVE : BTN_DANGER}>
        {spinning
          ? <Loader2 size={15} className="animate-spin" aria-hidden="true" />
          : approve ? <CheckCircle2 size={15} aria-hidden="true" /> : <XCircle size={15} aria-hidden="true" />}
        <span>Confirm {status}</span>
      </button>
    </div>
  );
}

function RemarkField({ id, label, value, onChange, placeholder, max = 1000 }) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-xs font-medium text-slate-700">{label}</label>
        <span className="text-[11px] tabular-nums text-slate-400" aria-live="polite">{(value || '').length}/{max}</span>
      </div>
      <textarea
        id={id}
        rows={3}
        maxLength={max}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        className={`${FIELD} resize-none py-2.5 leading-relaxed`}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Leave management helpers                                            */
/* ------------------------------------------------------------------ */
const leaveDays = (req) => {
  if (req.leave_days !== null && req.leave_days !== undefined && req.leave_days !== '') return Number(req.leave_days);
  const from = req.final_from_date || req.requested_from_date;
  const to = req.final_to_date || req.requested_to_date;
  if (!from || !to) return null;
  const diff = Math.round((new Date(to) - new Date(from)) / 86400000) + 1;
  return diff > 0 ? diff : null;
};

const PAY_TONE = {
  Paid: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  Unpaid: 'border-rose-200 bg-rose-50 text-rose-700',
  Pending: 'border-slate-200 bg-slate-50 text-slate-600'
};

function LeaveTypePill({ type }) {
  const cls = type === 'Emergency' ? 'border-amber-200 bg-amber-50 text-amber-800' : type === 'Unpaid' ? 'border-slate-200 bg-slate-100 text-slate-700' : 'border-blue-100 bg-blue-50 text-[#1A56B7]';
  return (
    <span className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${cls}`}>
      {type === 'Emergency' || type === 'Unpaid' ? type : 'Regular'}
    </span>
  );
}

function LeaveStatusPills({ req }) {
  const isCancelled = req.status === 'Cancelled';
  return (
    <div className="flex flex-wrap items-center gap-1">
      {isCancelled ? (
        <span className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${PILL_TONES.slate.cls}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${PILL_TONES.slate.dot}`} aria-hidden="true" />Cancelled
        </span>
      ) : <StatusPill status={req.status} />}
      {req.pay_status && (
        <span className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${PAY_TONE[req.pay_status] || PAY_TONE.Pending}`}>
          {req.pay_status}
        </span>
      )}
    </div>
  );
}

function BalanceStat({ label, value, tone = 'text-[#0F172A]' }) {
  return (
    <div className="rounded-lg border border-[#E2E8F0] bg-white p-3">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">{label}</p>
      <p className={`mt-0.5 font-display text-lg font-bold tabular-nums ${tone}`}>{value ?? '—'}</p>
    </div>
  );
}

function BalanceGrid({ summary }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      <BalanceStat label="Available" value={summary?.available} tone="text-[#246BDE]" />
      <BalanceStat label="Carried fwd" value={summary?.carriedForward} />
      <BalanceStat label="Paid used" value={summary?.paidUsed} />
      <BalanceStat label="Unpaid days" value={summary?.unpaidDays} tone="text-rose-600" />
    </div>
  );
}

const LEDGER_LABEL = {
  ALLOCATION: 'Allocation',
  DEDUCTION: 'Deduction',
  RESTORE: 'Restored',
  EMERGENCY_PAID: 'Emergency (paid)',
  EMERGENCY_UNPAID: 'Emergency (unpaid)'
};

function LeaveHistoryModal({ state, onClose }) {
  const { request, loading, data, error } = state;
  const d = data || {};
  return (
    <DecisionModal id="leave-history" icon={History} title="Leave history" subtitle={request?.employee_name || 'Employee'} busy={false} onClose={onClose}>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4 sm:px-6">
        {request && <ModalWho request={request} />}
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-xs text-slate-500">
            <Loader2 size={16} className="animate-spin" aria-hidden="true" /> Loading history...
          </div>
        ) : error ? (
          <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-medium text-rose-800">{error}</p>
        ) : (
          <>
            <BalanceGrid summary={d.summary} />
            {d.summary?.emergency && (
              <p className="text-[11px] text-slate-500">
                Emergency leaves: {d.summary.emergency.total ?? 0} total · {d.summary.emergency.approved ?? 0} paid · {d.summary.emergency.rejected ?? 0} unpaid · {d.summary.emergency.pending ?? 0} pending
              </p>
            )}

            <section>
              <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Allocation history</h3>
              {(d.allocations || []).length === 0 ? <p className="text-xs text-slate-500">No allocations yet.</p> : (
                <ul className="divide-y divide-slate-100 rounded-lg border border-[#E2E8F0]">
                  {d.allocations.map((a, i) => (
                    <li key={`${a.alloc_month}-${i}`} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
                      <span className="font-mono text-slate-700">{a.alloc_month}</span>
                      <span className="text-slate-600">+{a.days} day(s){Number(a.carried_in) ? ` · carried in ${a.carried_in}` : ''}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section>
              <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Ledger</h3>
              {(d.ledger || []).length === 0 ? <p className="text-xs text-slate-500">No ledger entries.</p> : (
                <ul className="divide-y divide-slate-100 rounded-lg border border-[#E2E8F0]">
                  {d.ledger.map((l) => {
                    const n = Number(l.days);
                    return (
                      <li key={l.id} className="flex items-start justify-between gap-3 px-3 py-2 text-xs">
                        <div className="min-w-0">
                          <p className="font-semibold text-[#0F172A]">{LEDGER_LABEL[l.txn_type] || l.txn_type}</p>
                          <p className="break-anywhere text-[11px] text-slate-500">{l.description || '—'}</p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className={`font-mono font-semibold tabular-nums ${n > 0 ? 'text-emerald-600' : n < 0 ? 'text-rose-600' : 'text-slate-500'}`}>{n > 0 ? `+${n}` : n}</p>
                          <p className="text-[11px] text-slate-400">{formatISTDate(l.txn_date || l.created_at)}</p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section>
              <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Leave applications</h3>
              {(d.history || []).length === 0 ? <p className="text-xs text-slate-500">No leave applications.</p> : (
                <ul className="divide-y divide-slate-100 rounded-lg border border-[#E2E8F0]">
                  {d.history.map((h) => (
                    <li key={h.id} className="space-y-1 px-3 py-2 text-xs">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <LeaveTypePill type={h.leave_type} />
                        <LeaveStatusPills req={h} />
                        <span className="ml-auto text-slate-600">{leaveDays(h) ?? '—'} day(s)</span>
                      </div>
                      <p className="text-slate-700">{formatISTDate(h.final_from_date || h.requested_from_date)} → {formatISTDate(h.final_to_date || h.requested_to_date)}</p>
                      {h.reason && <p className="truncate text-[11px] text-slate-500" title={h.reason}>{h.reason}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
      <div className="flex shrink-0 justify-end border-t border-slate-100 bg-[#F8FAFC] px-5 py-3.5 sm:px-6">
        <button type="button" onClick={onClose} className={BTN_GHOST}>Close</button>
      </div>
    </DecisionModal>
  );
}

function LeaveRowActions({ req, canDecide, busy, onReview, onCancel, onHistory }) {
  const cancellable = req.status === 'Pending' || req.status === 'Approved';
  const small = `inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border px-2.5 text-[11px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS}`;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {req.status === 'Pending' && (canDecide ? (
        <button type="button" disabled={busy} onClick={() => onReview(req)} className={`${small} border-[#246BDE] bg-[#246BDE] text-white hover:bg-[#1A56B7]`}>
          <ShieldCheck size={13} aria-hidden="true" />Review
        </button>
      ) : (
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700"><Clock size={12} aria-hidden="true" />Super Admin review</span>
      ))}
      {cancellable && canDecide && (
        <button type="button" disabled={busy} onClick={() => onCancel(req)} className={`${small} border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100`}>
          <Ban size={13} aria-hidden="true" />Cancel leave
        </button>
      )}
      <button type="button" onClick={() => onHistory(req)} className={`${small} border-slate-200 bg-white text-slate-700 hover:bg-slate-50`}>
        <History size={13} aria-hidden="true" />History
      </button>
    </div>
  );
}

function LeaveTable({ rows, renderPerson, actionProps }) {
  const dates = (r) => [formatISTDate(r.final_from_date || r.requested_from_date), formatISTDate(r.final_to_date || r.requested_to_date)];
  return (
    <>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-xs">
          <thead className="bg-[#F8FAFC]">
            <tr>
              <th scope="col" className={TH}>Employee</th>
              <th scope="col" className={TH}>Leave type</th>
              <th scope="col" className={TH}>From</th>
              <th scope="col" className={TH}>To</th>
              <th scope="col" className={TH}>Days</th>
              <th scope="col" className={TH}>Reason</th>
              <th scope="col" className={TH}>Status</th>
              <th scope="col" className={TH}>Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((req) => {
              const [f, t] = dates(req);
              return (
                <tr key={req.id} className="transition-colors hover:bg-slate-50/70">
                  <td className={TD}>{renderPerson(req)}</td>
                  <td className={TD}><LeaveTypePill type={req.leave_type} /></td>
                  <td className={`${TD} whitespace-nowrap text-slate-800`}>{f}</td>
                  <td className={`${TD} whitespace-nowrap text-slate-800`}>{t}</td>
                  <td className={`${TD} font-semibold tabular-nums text-slate-800`}>{leaveDays(req) ?? '—'}</td>
                  <td className={`${TD} max-w-[220px]`}><p className="truncate text-slate-600" title={req.reason}>{req.reason}</p></td>
                  <td className={TD}><LeaveStatusPills req={req} /></td>
                  <td className={TD}><LeaveRowActions req={req} {...actionProps(req)} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <ul className="divide-y divide-slate-100 md:hidden">
        {rows.map((req) => {
          const [f, t] = dates(req);
          return (
            <li key={req.id} className="space-y-2.5 px-4 py-3.5">
              <div className="flex items-start justify-between gap-3">
                {renderPerson(req)}
                <LeaveTypePill type={req.leave_type} />
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-700">
                <span className="inline-flex items-center gap-1"><CalendarDays size={13} className="text-slate-400" aria-hidden="true" />{f} → {t}</span>
                <span className="font-semibold">{leaveDays(req) ?? '—'} day(s)</span>
              </div>
              <LeaveStatusPills req={req} />
              {req.reason && <p className="break-anywhere text-xs text-slate-600">&ldquo;{req.reason}&rdquo;</p>}
              {req.hr_remark && <p className="break-anywhere text-[11px] text-slate-500"><span className="font-semibold text-slate-400">Remark:</span> {req.hr_remark}</p>}
              <LeaveRowActions req={req} {...actionProps(req)} />
            </li>
          );
        })}
      </ul>
    </>
  );
}

export default function AdminRequests() {
  const { user, token } = useAuth();
  const location = useLocation();

  const isAdmin = user?.role === 'Admin';
  const isHR = user?.role === 'HR';
  const isPrivileged = isAdmin || isHR;

  // Category: 'attendance' (Late Punch / Early Check-out - Admin & HR) | 'leave' (Leave Requests - Admin & HR) | 'field' (Field Visit Requests - Admin Only)
  const resolveInitialCategory = () => {
    try {
      const params = new URLSearchParams(location.search);
      const cat = (params.get('tab') || params.get('category') || location.state?.category || location.state?.tab || '').toLowerCase();
      if (cat === 'leave' || cat === 'leaves' || cat === 'leave-requests' || cat === 'leave_requests') return 'leave';
      if (cat === 'field' || cat === 'field-visit' || cat === 'field_visit' || cat === 'fieldvisit' || cat === 'field-requests') return 'field';
      if (cat === 'attendance' || cat === 'attendance-requests' || cat === 'attendance_requests') return 'attendance';
    } catch (e) {}
    return 'attendance';
  };

  const [requestCategory, setRequestCategory] = useState(resolveInitialCategory);

  // Sync requestCategory whenever location search or state changes
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const cat = (params.get('tab') || params.get('category') || location.state?.category || location.state?.tab || '').toLowerCase();
    if (cat === 'leave' || cat === 'leaves' || cat === 'leave-requests' || cat === 'leave_requests') {
      setRequestCategory('leave');
    } else if (cat === 'field' || cat === 'field-visit' || cat === 'field_visit' || cat === 'fieldvisit' || cat === 'field-requests') {
      if (isAdmin) setRequestCategory('field');
    } else if (cat === 'attendance' || cat === 'attendance-requests' || cat === 'attendance_requests') {
      setRequestCategory('attendance');
    }
  }, [location.search, location.state, isAdmin]);

  // If user is not Admin and currently on 'field', fallback to 'attendance'
  useEffect(() => {
    if (!isAdmin && requestCategory === 'field') {
      setRequestCategory('attendance');
    }
  }, [isAdmin, requestCategory]);

  // Tabs: 'active' (Pending Requests) | 'past' (Approved, Rejected, Completed)
  const [activeTab, setActiveTab] = useState('active');

  // Attendance Requests Data
  const [activeAttRequests, setActiveAttRequests] = useState([]);
  const [pastAttRequests, setPastAttRequests] = useState([]);

  // Leave Requests Data
  const [activeLeaveRequests, setActiveLeaveRequests] = useState([]);
  const [pastLeaveRequests, setPastLeaveRequests] = useState([]);

  // Field Visit Requests Data (Admin Only)
  const [activeFieldRequests, setActiveFieldRequests] = useState([]);
  const [pastFieldRequests, setPastFieldRequests] = useState([]);

  const [loading, setLoading] = useState(true);
  const [actionLoadingId, setActionLoadingId] = useState(null);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  // Filters for Past Requests
  const [searchTerm, setSearchTerm] = useState('');
  const [dateFilter, setDateFilter] = useState('all'); // 'all' | '7days' | 'month' | 'date'
  const [specificDate, setSpecificDate] = useState(getIndianTodayStr());

  // Attendance Decision Modal State
  const [attModal, setAttModal] = useState({
    isOpen: false,
    request: null,
    status: 'Approved',
    adminRemarks: ''
  });

  // Leave Decision Modal State
  const [leaveModal, setLeaveModal] = useState({
    isOpen: false,
    request: null,
    status: 'Approved', // 'Approved' | 'Rejected'
    finalFromDate: '',
    finalToDate: '',
    reportingTime: '',
    hrRemark: ''
  });

  // Leave management: balance info for decision modal, filters, cancel + history dialogs
  const [leaveInfo, setLeaveInfo] = useState({ loading: false, data: null, error: '' });
  const [leaveDecisionError, setLeaveDecisionError] = useState('');
  const [leaveFilters, setLeaveFilters] = useState({ search: '', role: '', designation: '', type: '', status: '' });
  const [cancelDialog, setCancelDialog] = useState({ isOpen: false, request: null, remark: '', error: '' });
  const [historyModal, setHistoryModal] = useState({ isOpen: false, request: null, loading: false, data: null, error: '' });
  const [allocRunning, setAllocRunning] = useState(false);

  // Field Visit Decision Modal State (Admin Only)
  const [fieldModal, setFieldModal] = useState({
    isOpen: false,
    request: null,
    status: 'Approved',
    adminRemarks: ''
  });

  const TIME_OPTIONS = [
    '09:00 AM', '09:30 AM', '10:00 AM', '10:30 AM',
    '11:00 AM', '12:00 PM', '01:00 PM', '02:00 PM'
  ];

  useEffect(() => {
    fetchAllData();
  }, [isAdmin]);

  // WebSocket Real-Time Synchronization Listeners (Newest always on top with deduplication)
  useRealtimeEvent('request:created', (data) => {
    if (data?.request) {
      setActiveAttRequests(prev => [data.request, ...prev.filter(r => r.id !== data.request.id)]);
    }
    fetchActiveAttRequests();
  }, [isAdmin]);

  useRealtimeEvent('request:approved', (data) => {
    if (data?.requestId) {
      setActiveAttRequests(prev => prev.filter(r => r.id !== data.requestId));
      fetchPastAttRequests();
    } else {
      fetchAllData();
    }
  }, [isAdmin]);

  useRealtimeEvent('request:rejected', (data) => {
    if (data?.requestId) {
      setActiveAttRequests(prev => prev.filter(r => r.id !== data.requestId));
      fetchPastAttRequests();
    } else {
      fetchAllData();
    }
  }, [isAdmin]);

  useRealtimeEvent('request:updated', () => { fetchAllData(); }, [isAdmin]);

  useRealtimeEvent('field-request:created', (data) => {
    if (data?.request) {
      setActiveFieldRequests(prev => [data.request, ...prev.filter(r => r.id !== data.request.id)]);
    }
    fetchActiveFieldRequests();
    if (isAdmin) {
      setFeedback({
        type: 'success',
        text: `🔔 New Field Visit Request submitted: ${data.request?.employee_name || 'Employee'} for ${data.request?.client_name || 'Client'}.`
      });
    }
  }, [isAdmin]);

  useRealtimeEvent('field-request:approved', (data) => {
    if (data?.requestId) {
      setActiveFieldRequests(prev => prev.filter(r => r.id !== data.requestId));
      fetchPastFieldRequests();
    } else {
      fetchAllData();
    }
  }, [isAdmin]);

  useRealtimeEvent('field-request:rejected', (data) => {
    if (data?.requestId) {
      setActiveFieldRequests(prev => prev.filter(r => r.id !== data.requestId));
      fetchPastFieldRequests();
    } else {
      fetchAllData();
    }
  }, [isAdmin]);

  useRealtimeEvent('field-request:updated', () => { fetchAllData(); }, [isAdmin]);

  useRealtimeEvent('leave-request:created', (data) => {
    if (data?.request) {
      setActiveLeaveRequests(prev => [data.request, ...prev.filter(r => r.id !== data.request.id)]);
    }
    fetchActiveLeaveRequests();
  }, [isAdmin]);

  useRealtimeEvent('leave-request:approved', (data) => {
    if (data?.requestId) {
      setActiveLeaveRequests(prev => prev.filter(r => r.id !== data.requestId));
      fetchPastLeaveRequests();
    } else {
      fetchAllData();
    }
  }, [isAdmin]);

  useRealtimeEvent('leave-request:rejected', (data) => {
    if (data?.requestId) {
      setActiveLeaveRequests(prev => prev.filter(r => r.id !== data.requestId));
      fetchPastLeaveRequests();
    } else {
      fetchAllData();
    }
  }, [isAdmin]);

  useRealtimeEvent('leave-request:updated', () => { fetchAllData(); }, [isAdmin]);

  // Real-Time Requests SSE Stream for Fallback Compatibility
  useEffect(() => {
    if (!user) return;

    let eventSource = null;
    try {
      const sseUrl = `/api/requests/realtime-stream`;
      eventSource = new EventSource(sseUrl);

      eventSource.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          fetchAllData();
          if (isAdmin && data.type === 'FIELD_VISIT_REQUEST_CREATED') {
            setFeedback({
              type: 'success',
              text: `🔔 New Field Visit Request submitted: ${data.request?.employee_name || 'Employee'} for ${data.request?.client_name || 'Client'}.`
            });
          }
        } catch (e) {}
      };
    } catch (err) {
      console.warn('Admin requests SSE stream notice:', err.message);
    }

    return () => {
      if (eventSource) {
        eventSource.close();
      }
    };
  }, [user, isAdmin]);

  useEffect(() => {
    if (activeTab === 'past') {
      if (requestCategory === 'leave') {
        fetchPastLeaveRequests();
      } else if (requestCategory === 'field' && isAdmin) {
        fetchPastFieldRequests();
      } else {
        fetchPastAttRequests();
      }
    }
  }, [dateFilter, specificDate, activeTab, requestCategory, isAdmin]);

  const fetchAllData = async () => {
    setLoading(true);
    const promises = [
      fetchActiveAttRequests(),
      fetchPastAttRequests(),
      fetchActiveLeaveRequests(),
      fetchPastLeaveRequests()
    ];
    if (isAdmin) {
      promises.push(
        fetchActiveFieldRequests(),
        fetchPastFieldRequests()
      );
    }
    await Promise.all(promises);
    setLoading(false);
  };

  const fetchActiveAttRequests = async () => {
    try {
      const data = await api.get('/requests/attendance/admin/active');
      setActiveAttRequests(data.activeRequests || []);
    } catch (err) {
      console.warn('Error fetching active attendance requests:', err.message);
    }
  };

  const fetchPastAttRequests = async () => {
    try {
      let url = `/requests/attendance/admin/past?dateFilter=${dateFilter}`;
      if (dateFilter === 'date' && specificDate) {
        url += `&specificDate=${specificDate}`;
      }
      if (searchTerm.trim()) {
        url += `&search=${encodeURIComponent(searchTerm.trim())}`;
      }
      const data = await api.get(url);
      setPastAttRequests(data.pastRequests || []);
    } catch (err) {
      console.warn('Error fetching past attendance requests:', err.message);
    }
  };

  const fetchActiveLeaveRequests = async () => {
    try {
      const data = await api.get('/requests/admin/active');
      setActiveLeaveRequests(data.activeRequests || []);
    } catch (err) {
      console.warn('Error fetching active leave requests:', err.message);
    }
  };

  const fetchPastLeaveRequests = async () => {
    try {
      let url = `/requests/admin/past?dateFilter=${dateFilter}`;
      if (dateFilter === 'date' && specificDate) {
        url += `&specificDate=${specificDate}`;
      }
      if (searchTerm.trim()) {
        url += `&search=${encodeURIComponent(searchTerm.trim())}`;
      }
      const data = await api.get(url);
      setPastLeaveRequests(data.pastRequests || []);
    } catch (err) {
      console.warn('Error fetching past leave requests:', err.message);
    }
  };

  const fetchActiveFieldRequests = async () => {
    try {
      const data = await api.get('/requests/field-visit/admin/active');
      setActiveFieldRequests(data.activeRequests || []);
    } catch (err) {
      console.warn('Error fetching active field requests:', err.message);
    }
  };

  const fetchPastFieldRequests = async () => {
    try {
      let url = `/requests/field-visit/admin/past?dateFilter=${dateFilter}`;
      if (dateFilter === 'date' && specificDate) {
        url += `&specificDate=${specificDate}`;
      }
      if (searchTerm.trim()) {
        url += `&search=${encodeURIComponent(searchTerm.trim())}`;
      }
      const data = await api.get(url);
      setPastFieldRequests(data.pastRequests || []);
    } catch (err) {
      console.warn('Error fetching past field requests:', err.message);
    }
  };

  const showFeedback = (type, text) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback({ type: '', text: '' }), 5000);
  };

  // -------------------------------------------------------------
  // Attendance Request Decisions (Admin & HR)
  // -------------------------------------------------------------
  const openAttDecisionModal = (req, targetStatus) => {
    const approverName = user?.full_name?.trim() || (isAdmin ? 'Admin' : 'HR');
    setAttModal({
      isOpen: true,
      request: req,
      status: targetStatus,
      adminRemarks: targetStatus === 'Approved' ? `Approved by ${approverName}.` : `Declined by ${approverName}.`
    });
  };

  const handleAttDecisionSubmit = async (e) => {
    e.preventDefault();
    const { request, status, adminRemarks } = attModal;
    if (!request) return;

    setActionLoadingId(request.id);
    try {
      const res = await api.put(`/requests/attendance/${request.id}/decision`, {
        status,
        adminRemarks: adminRemarks.trim()
      });

      showFeedback('success', res.message || `Attendance request marked as ${status}!`);
      setAttModal({ ...attModal, isOpen: false, request: null });

      fetchActiveAttRequests();
      fetchPastAttRequests();
    } catch (err) {
      showFeedback('error', err.message || 'Failed to update attendance request decision');
    } finally {
      setActionLoadingId(null);
    }
  };

  // -------------------------------------------------------------
  // Leave Request Decisions (HR & Admin)
  // -------------------------------------------------------------
  const openLeaveDecisionModal = (req, targetStatus) => {
    const fromStr = req.requested_from_date ? new Date(req.requested_from_date).toISOString().slice(0, 10) : '';
    const toStr = req.requested_to_date ? new Date(req.requested_to_date).toISOString().slice(0, 10) : '';

    setLeaveModal({
      isOpen: true,
      request: req,
      status: targetStatus,
      finalFromDate: fromStr,
      finalToDate: toStr,
      reportingTime: req.reporting_time || '09:30 AM',
      hrRemark: targetStatus === 'Approved' ? 'Approved. Please report on schedule.' : 'Unable to approve due to sprint schedule requirements.'
    });
  };

  const loadEmployeeLeave = (userId) => api.get(`/requests/leave/admin/employee/${userId}`);

  const openLeaveReview = (req) => {
    setLeaveDecisionError('');
    openLeaveDecisionModal(req, 'Approved');
    setLeaveInfo({ loading: true, data: null, error: '' });
    loadEmployeeLeave(req.user_id)
      .then((data) => setLeaveInfo({ loading: false, data, error: '' }))
      .catch((err) => setLeaveInfo({ loading: false, data: null, error: err.message || 'Could not load leave balance' }));
  };

  const setLeaveDecisionStatus = (status) => {
    setLeaveModal((m) => ({
      ...m,
      status,
      hrRemark: status === 'Approved' ? 'Approved. Please report on schedule.' : 'Unable to approve due to sprint schedule requirements.'
    }));
  };

  const openLeaveHistory = (req) => {
    setHistoryModal({ isOpen: true, request: req, loading: true, data: null, error: '' });
    loadEmployeeLeave(req.user_id)
      .then((data) => setHistoryModal((m) => ({ ...m, loading: false, data })))
      .catch((err) => setHistoryModal((m) => ({ ...m, loading: false, error: err.message || 'Could not load leave history' })));
  };

  const openCancelLeave = (req) => setCancelDialog({ isOpen: true, request: req, remark: '', error: '' });

  const handleCancelLeave = async () => {
    const req = cancelDialog.request;
    if (!req) return;
    setActionLoadingId(req.id);
    try {
      const res = await api.post(`/requests/leave/${req.id}/cancel`, { remark: cancelDialog.remark.trim() || undefined });
      const restored = Number(res.restored) || 0;
      showFeedback('success', `${res.message || 'Leave cancelled.'}${restored ? ` ${restored} day(s) restored to balance.` : ''}`);
      setCancelDialog({ isOpen: false, request: null, remark: '', error: '' });
      fetchActiveLeaveRequests();
      fetchPastLeaveRequests();
    } catch (err) {
      setCancelDialog((d) => ({ ...d, error: err.message || 'Failed to cancel leave' }));
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleRunAllocation = async () => {
    setAllocRunning(true);
    try {
      const res = await api.post('/requests/leave/admin/run-allocation');
      showFeedback('success', res.message || `Allocation for ${res.month}: ${res.granted ?? 0} of ${res.eligible ?? 0} employees granted.`);
    } catch (err) {
      showFeedback('error', err.message || 'Failed to run monthly allocation');
    } finally {
      setAllocRunning(false);
    }
  };

  const handleLeaveDecisionSubmit = async (e) => {
    e.preventDefault();
    const { request, status, finalFromDate, finalToDate, reportingTime, hrRemark } = leaveModal;
    if (!request) return;

    const start = new Date(finalFromDate);
    const end = new Date(finalToDate);
    if (start > end) {
      showFeedback('error', 'Approved From Date cannot be after Approved To Date.');
      return;
    }

    setActionLoadingId(request.id);
    try {
      const res = await api.put(`/requests/leave/${request.id}/decision`, {
        status,
        finalFromDate,
        finalToDate,
        reportingTime,
        hrRemark: hrRemark.trim() || undefined
      });

      showFeedback('success', `${res.message || `Leave request ${status} successfully!`}${res.payStatus ? ` (${res.payStatus})` : ''}`);
      setLeaveModal({ ...leaveModal, isOpen: false, request: null });

      fetchActiveLeaveRequests();
      fetchPastLeaveRequests();
    } catch (err) {
      setLeaveDecisionError(err.message || 'Failed to update leave request');
    } finally {
      setActionLoadingId(null);
    }
  };

  // -------------------------------------------------------------
  // Field Visit Decisions (HR & Admin)
  // -------------------------------------------------------------
  const openFieldDecisionModal = (req, targetStatus) => {
    setFieldModal({
      isOpen: true,
      request: req,
      status: targetStatus,
      adminRemarks: targetStatus === 'Approved' ? 'Approved for client field visit.' : 'Field visit request declined.'
    });
  };

  const handleFieldDecisionSubmit = async (e) => {
    e.preventDefault();
    const { request, status, adminRemarks } = fieldModal;
    if (!request) return;

    setActionLoadingId(request.id);
    try {
      const res = await api.put(`/requests/field-visit/${request.id}/decision`, {
        status,
        adminRemarks: adminRemarks.trim()
      });

      showFeedback('success', res.message || `Field Visit marked as ${status}!`);
      setFieldModal({ ...fieldModal, isOpen: false, request: null });

      fetchActiveFieldRequests();
      fetchPastFieldRequests();
    } catch (err) {
      showFeedback('error', err.message || 'Failed to update field visit decision');
    } finally {
      setActionLoadingId(null);
    }
  };

  // -------------------------------------------------------------
  // Escape closes whichever decision modal is open (not while submitting)
  // -------------------------------------------------------------
  const anyModalOpen = attModal.isOpen || leaveModal.isOpen || fieldModal.isOpen || cancelDialog.isOpen || historyModal.isOpen;
  useEffect(() => {
    if (!anyModalOpen) return undefined;
    const onKey = (ev) => {
      if (ev.key !== 'Escape' || actionLoadingId !== null) return;
      setAttModal((m) => (m.isOpen ? { ...m, isOpen: false, request: null } : m));
      setLeaveModal((m) => (m.isOpen ? { ...m, isOpen: false, request: null } : m));
      setFieldModal((m) => (m.isOpen ? { ...m, isOpen: false, request: null } : m));
      setCancelDialog((m) => (m.isOpen ? { ...m, isOpen: false, request: null } : m));
      setHistoryModal((m) => (m.isOpen ? { ...m, isOpen: false } : m));
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [anyModalOpen, actionLoadingId]);

  // -------------------------------------------------------------
  // Pure view derivations (from state already loaded)
  // -------------------------------------------------------------
  const modalBusy = actionLoadingId !== null;
  const modalSpinning = Boolean(actionLoadingId);
  const pendingCounts = {
    attendance: activeAttRequests.length,
    leave: activeLeaveRequests.length,
    field: activeFieldRequests.length
  };
  const pastCounts = {
    attendance: pastAttRequests.length,
    leave: pastLeaveRequests.length,
    field: pastFieldRequests.length
  };
  const categoryKeys = isAdmin ? ['attendance', 'leave', 'field'] : ['attendance', 'leave'];
  const meta = CATEGORY_META[requestCategory] || CATEGORY_META.attendance;
  const totalPending = pendingCounts.attendance + pendingCounts.leave + (isAdmin ? pendingCounts.field : 0);
  const historyScope = dateFilter === 'date' && specificDate ? formatISTDate(specificDate) : DATE_FILTER_LABEL[dateFilter];

  const statCards = [
    { label: 'Pending attendance', value: pendingCounts.attendance, note: 'Late punch-in / early check-out', icon: Clock, tone: 'bg-amber-50 text-amber-600 border-amber-100' },
    { label: 'Pending leave', value: pendingCounts.leave, note: 'Awaiting HR / Admin review', icon: CalendarDays, tone: 'bg-blue-50 text-[#246BDE] border-blue-100' },
    isAdmin
      ? { label: 'Pending field visits', value: pendingCounts.field, note: 'Admin-only approvals', icon: MapPin, tone: 'bg-indigo-50 text-indigo-600 border-indigo-100' }
      : { label: 'Total pending', value: totalPending, note: 'Across your review queues', icon: Inbox, tone: 'bg-slate-50 text-slate-600 border-slate-200' },
    { label: `${meta.label} decided`, value: pastCounts[requestCategory] ?? 0, note: `History · ${historyScope}`, icon: History, tone: 'bg-emerald-50 text-emerald-600 border-emerald-100' }
  ];

  const renderHistoryToolbar = (onEnter, placeholder) => (
    <div className="flex flex-col gap-2.5 border-b border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
      <div className="relative w-full sm:max-w-sm">
        <label htmlFor="req-history-search" className="sr-only">Search decision history</label>
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
        <input
          id="req-history-search"
          type="text"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && onEnter()}
          placeholder={placeholder}
          className={`${TOOL_INPUT} w-full pl-9 pr-3`}
        />
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <label htmlFor="req-history-range" className="sr-only">Date range</label>
        <select
          id="req-history-range"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
          className={`${TOOL_INPUT} w-full cursor-pointer px-3 sm:w-auto`}
        >
          <option value="all">All Time</option>
          <option value="7days">Past 7 Days</option>
          <option value="month">Past 30 Days</option>
          <option value="date">Specific Date</option>
        </select>
        {dateFilter === 'date' && (
          <>
            <label htmlFor="req-history-date" className="sr-only">Specific date</label>
            <input
              id="req-history-date"
              type="date"
              value={specificDate}
              onChange={(e) => setSpecificDate(e.target.value)}
              className={`${TOOL_INPUT} w-full cursor-pointer px-3 sm:w-auto`}
            />
          </>
        )}
      </div>
    </div>
  );

  const renderPersonCell = (req) => (
    <div className="flex min-w-0 items-center gap-2.5">
      <ReqAvatar name={req.employee_name} src={req.avatar_url} size="h-8 w-8 text-xs" />
      <div className="min-w-0">
        <p className="truncate text-[13px] font-semibold text-[#0F172A]">{req.employee_name}</p>
        <p className="truncate font-mono text-[11px] text-slate-500">{req.employee_id}</p>
      </div>
    </div>
  );

  const renderCardHead = (req, category, pillLabel) => (
    <div className="flex items-start justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <ReqAvatar name={req.employee_name} src={req.avatar_url} />
        <div className="min-w-0">
          <h3 className="truncate text-[13px] font-semibold text-[#0F172A]">{req.employee_name}</h3>
          <p className="truncate text-[11px] text-slate-500">
            <span className="font-mono">{req.employee_id}</span> · {req.employee_role}
          </p>
        </div>
      </div>
      <TypePill category={category}>{pillLabel}</TypePill>
    </div>
  );

  const cardClass = 'flex flex-col gap-4 rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors hover:border-slate-300 sm:p-5';
  const actionRow = 'mt-auto flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-end';
  const noticePill = 'inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-800 sm:w-auto';

  // Leave management: client-side filters over loaded rows
  const lf = leaveFilters;
  const leaveSource = activeTab === 'active' ? activeLeaveRequests : pastLeaveRequests;
  const leaveRows = leaveSource.filter((r) => {
    if (lf.search) {
      const q = lf.search.trim().toLowerCase();
      if (q && !`${r.employee_name || ''} ${r.employee_id || ''}`.toLowerCase().includes(q)) return false;
    }
    if (lf.role && r.employee_role !== lf.role) return false;
    if (lf.designation && !String(r.designation || '').toLowerCase().includes(lf.designation.trim().toLowerCase())) return false;
    if (lf.type && (r.leave_type || 'Regular') !== lf.type) return false;
    if (lf.status && r.status !== lf.status) return false;
    return true;
  });
  const leaveFiltersOn = Object.values(lf).some(Boolean);
  const setLf = (k) => (e) => setLeaveFilters((f) => ({ ...f, [k]: e.target.value }));
  const leaveActionProps = (req) => ({
    canDecide: isAdmin || req.employee_role !== 'HR',
    busy: actionLoadingId === req.id,
    onReview: openLeaveReview,
    onCancel: openCancelLeave,
    onHistory: openLeaveHistory
  });
  const infoSummary = leaveInfo.data?.summary;
  const reviewDays = leaveModal.request ? leaveDays(leaveModal.request) : null;
  const exceedsBalance = (leaveModal.request?.leave_type || 'Regular') === 'Regular' && infoSummary && reviewDays !== null && Number(reviewDays) > Number(infoSummary.available);

  return (
    <div className="mx-auto flex w-full max-w-[1480px] flex-col gap-6 pb-8">

      {/* ================= Banner ================= */}
      <section className="relative overflow-hidden rounded-2xl border border-[#1E3A6E] p-6 text-white shadow-sm" style={{ background: 'linear-gradient(90deg, #07152F 0%, #0B1B3A 50%, #102A5A 100%)' }}>
        <div className="pointer-events-none absolute -right-16 -top-24 h-96 w-96 rounded-full bg-[#246BDE]/20 blur-3xl" aria-hidden="true" />
        <div className="pointer-events-none absolute -bottom-20 right-1/3 h-64 w-64 rounded-full bg-indigo-500/10 blur-2xl" aria-hidden="true" />

        <div className="relative z-10 flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
          <div className="max-w-2xl space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-blue-200">
              <Inbox size={12} className="text-blue-300" aria-hidden="true" />
              Approvals queue
            </div>
            <h1 className="font-display text-[26px] font-extrabold leading-tight sm:text-[30px]">Requests</h1>
            <p className="text-xs text-slate-300 lg:text-sm">
              Review attendance exceptions (late punch-in / early check-out), leave requests{isAdmin ? ' and field visits' : ''}.
            </p>
          </div>

          <div className="flex w-full flex-col gap-2.5 sm:flex-row sm:items-center lg:w-auto">
            <div role="tablist" aria-label="Request category" className="shm-no-scrollbar flex w-full overflow-x-auto rounded-lg border border-white/15 bg-white/10 p-0.5 text-xs sm:inline-flex sm:w-auto">
              {categoryKeys.map((key) => {
                const on = requestCategory === key;
                const Icon = CATEGORY_META[key].icon;
                return (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    onClick={() => setRequestCategory(key)}
                    className={`inline-flex h-9 flex-1 shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:flex-none sm:px-3.5 ${on ? 'bg-white font-semibold text-[#0B1B3A] shadow-sm' : 'font-medium text-slate-200 hover:bg-white/10 hover:text-white'}`}
                  >
                    <Icon size={14} className={on ? 'text-[#246BDE]' : 'text-slate-300'} aria-hidden="true" />
                    {CATEGORY_META[key].label}
                    <span className={`min-w-[20px] rounded-full px-1.5 text-center text-[10px] font-bold leading-[18px] tabular-nums ${on ? 'bg-[#246BDE] text-white' : 'bg-white/15 text-slate-100'}`}>
                      {pendingCounts[key]}
                    </span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={fetchAllData}
              disabled={loading}
              className="inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/10 px-4 text-xs font-semibold text-white transition-colors hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
              <span>Refresh queue</span>
            </button>
          </div>
        </div>
      </section>

      {/* ================= Summary cards ================= */}
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4 lg:gap-5" aria-label="Requests summary">
        {statCards.map((c) => (
          <div key={c.label} className="flex flex-col justify-between rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{c.label}</span>
                {loading
                  ? <span className="mt-1.5 block h-7 w-12 animate-pulse rounded-lg bg-slate-100" />
                  : <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#0F172A]">{c.value}</p>}
              </div>
              <span className={`hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg border sm:flex ${c.tone}`}>
                {React.createElement(c.icon, { size: 19, 'aria-hidden': true })}
              </span>
            </div>
            <p className="mt-3 truncate border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">{c.note}</p>
          </div>
        ))}
      </section>

      {/* ================= Feedback ================= */}
      {feedback.text && (
        <div role="status" className={`flex items-start gap-2.5 rounded-lg border px-4 py-3 text-xs font-medium ${feedback.type === 'error' ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
          {feedback.type === 'error'
            ? <AlertTriangle size={16} className="mt-px shrink-0 text-rose-600" aria-hidden="true" />
            : <CheckCircle2 size={16} className="mt-px shrink-0 text-emerald-600" aria-hidden="true" />}
          <span className="leading-relaxed">{feedback.text}</span>
        </div>
      )}

      {/* ================= Requests card ================= */}
      <section className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">

        {/* Header + Active / Past */}
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div className="flex min-w-0 items-center gap-3">
            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${meta.tone}`} aria-hidden="true">
              {React.createElement(meta.icon, { size: 17 })}
            </span>
            <div className="min-w-0">
              <h2 className="font-display text-[16px] font-bold leading-snug text-[#0B1B3A]">{meta.title}</h2>
              <p className="mt-0.5 text-xs text-slate-500">{meta.subtitle}</p>
            </div>
          </div>

          <div role="tablist" aria-label="Request status" className="shm-no-scrollbar flex w-full overflow-x-auto rounded-lg bg-slate-100 p-0.5 text-xs sm:inline-flex sm:w-auto">
            {[
              { value: 'active', label: 'Pending approvals', icon: Hourglass, count: pendingCounts[requestCategory] ?? 0 },
              { value: 'past', label: 'Decision history', icon: History }
            ].map((t) => {
              const on = activeTab === t.value;
              return (
                <button
                  key={t.value}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => setActiveTab(t.value)}
                  className={`inline-flex h-9 flex-1 shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 transition-colors sm:flex-none ${FOCUS} ${on ? 'bg-white font-semibold text-[#246BDE] shadow-[0_1px_2px_rgba(15,23,42,0.08)]' : 'font-medium text-slate-600 hover:text-slate-900'}`}
                >
                  {React.createElement(t.icon, { size: 14, 'aria-hidden': true })}
                  {t.label}
                  {t.count !== undefined && (
                    <span className={`min-w-[20px] rounded-full px-1.5 text-center text-[10px] font-bold leading-[18px] tabular-nums ${on ? 'bg-[#246BDE] text-white' : 'bg-slate-200 text-slate-600'}`}>
                      {t.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* ========================================================================= */}
        {/* 1. ATTENDANCE REQUESTS VIEW */}
        {/* ========================================================================= */}
        {requestCategory === 'attendance' && (
          activeTab === 'active' ? (
            activeAttRequests.length === 0 ? (
              loading ? <CardSkeleton /> : (
                <EmptyState
                  icon={CheckCircle2}
                  title="All caught up"
                  hint="There are no pending Late Punch-In or Early Check-Out requests awaiting Admin/HR review."
                />
              )
            ) : (
              <div className="grid grid-cols-1 gap-4 p-4 sm:p-5 xl:grid-cols-2">
                {activeAttRequests.map((req) => {
                  const isOwnerHR = req.employee_role === 'HR';
                  const isSelf = req.user_id === user?.id;
                  // Admin can approve all except self; HR can only approve Staff/Intern/Accountant (not HR, not self)
                  const canApprove = isAdmin ? !isSelf : (user?.role === 'HR' && !isOwnerHR && !isSelf);

                  return (
                    <article key={req.id} className={cardClass}>
                      {renderCardHead(req, 'attendance', req.type)}

                      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg bg-[#F8FAFC] p-3.5">
                        <Detail label="Requested date">{formatISTDate(req.date)}</Detail>
                        <Detail label="Requested time"><span className="font-mono">{req.requested_time}</span></Detail>
                        {req.created_at && (
                          <Detail label="Submitted" wide>
                            <span className="text-xs font-normal text-slate-600">{formatISTDateTime(req.created_at)}</span>
                          </Detail>
                        )}
                      </dl>

                      <ReasonBlock text={req.reason} />

                      <div className={actionRow}>
                        {canApprove ? (
                          <>
                            <button
                              type="button"
                              onClick={() => openAttDecisionModal(req, 'Rejected')}
                              disabled={actionLoadingId === req.id}
                              className={BTN_REJECT}
                            >
                              <XCircle size={15} aria-hidden="true" />
                              <span>Reject</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openAttDecisionModal(req, 'Approved')}
                              disabled={actionLoadingId === req.id}
                              className={BTN_APPROVE}
                            >
                              <CheckCircle2 size={15} aria-hidden="true" />
                              <span>Approve request</span>
                            </button>
                          </>
                        ) : (
                          <span className={noticePill}>
                            <ShieldCheck size={14} className="shrink-0 text-amber-600" aria-hidden="true" />
                            <span>{isOwnerHR ? 'Admin Approval Required' : 'Self-Approval Forbidden'}</span>
                          </span>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )
          ) : (
            <>
              {renderHistoryToolbar(fetchPastAttRequests, 'Search by name or ID...')}
              {pastAttRequests.length === 0 ? (
                loading ? <RowSkeleton /> : (
                  <EmptyState icon={History} title="No past attendance decisions found" hint="Try a different search or date range." />
                )
              ) : (
                <>
                  {/* Desktop table */}
                  <div className="hidden overflow-x-auto md:block">
                    <table className="w-full text-xs">
                      <thead className="bg-[#F8FAFC]">
                        <tr>
                          <th scope="col" className={TH}>Employee</th>
                          <th scope="col" className={TH}>Type</th>
                          <th scope="col" className={TH}>Requested time</th>
                          <th scope="col" className={TH}>Reason</th>
                          <th scope="col" className={TH}>Status</th>
                          <th scope="col" className={TH}>Decision note</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {pastAttRequests.map((req) => (
                          <tr key={req.id} className="transition-colors hover:bg-slate-50/70">
                            <td className={TD}>{renderPersonCell(req)}</td>
                            <td className={TD}><TypePill category="attendance">{req.type}</TypePill></td>
                            <td className={`${TD} whitespace-nowrap text-slate-800`}>
                              {formatISTDate(req.date)} <span className="font-mono text-slate-500">({req.requested_time})</span>
                            </td>
                            <td className={`${TD} max-w-xs`}><p className="truncate text-slate-600" title={req.reason}>{req.reason}</p></td>
                            <td className={TD}><StatusPill status={req.status} /></td>
                            <td className={`${TD} max-w-xs text-[11px] text-slate-500`}>{req.admin_remarks || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {/* Mobile rows */}
                  <ul className="divide-y divide-slate-100 md:hidden">
                    {pastAttRequests.map((req) => (
                      <li key={req.id} className="space-y-2.5 px-4 py-3.5">
                        <div className="flex items-start justify-between gap-3">
                          {renderPersonCell(req)}
                          <StatusPill status={req.status} />
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-700">
                          <TypePill category="attendance">{req.type}</TypePill>
                          <span>{formatISTDate(req.date)} <span className="font-mono text-slate-500">({req.requested_time})</span></span>
                        </div>
                        <p className="break-anywhere text-xs text-slate-600">&ldquo;{req.reason}&rdquo;</p>
                        <p className="text-[11px] text-slate-500"><span className="font-semibold text-slate-400">Note:</span> {req.admin_remarks || '—'}</p>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </>
          )
        )}

        {/* ========================================================================= */}
        {/* 2. LEAVE REQUESTS VIEW */}
        {/* ========================================================================= */}
        {requestCategory === 'leave' && (
          <>
            {activeTab === 'past' && renderHistoryToolbar(fetchPastLeaveRequests, 'Search by name or ID...')}
            <div className="flex flex-col gap-2 border-b border-slate-100 px-4 py-3 sm:px-5 lg:flex-row lg:flex-wrap lg:items-center">
              <span className="hidden items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400 lg:inline-flex"><Filter size={12} aria-hidden="true" />Filters</span>
              <div className="relative w-full lg:w-56">
                <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                <input type="search" aria-label="Filter by employee" placeholder="Employee name or ID" value={lf.search} onChange={setLf('search')} className={`${TOOL_INPUT} w-full pl-8 pr-3`} />
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:flex">
                <select aria-label="Department" value={lf.role} onChange={setLf('role')} className={`${TOOL_INPUT} w-full min-w-0 cursor-pointer px-2.5 lg:w-auto`}>
                  <option value="">All departments</option>
                  {['Staff', 'Intern', 'Accountant', 'HR'].map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
                <input type="text" aria-label="Designation" placeholder="Designation" value={lf.designation} onChange={setLf('designation')} className={`${TOOL_INPUT} w-full min-w-0 px-2.5 lg:w-36`} />
                <select aria-label="Leave type" value={lf.type} onChange={setLf('type')} className={`${TOOL_INPUT} w-full min-w-0 cursor-pointer px-2.5 lg:w-auto`}>
                  <option value="">All types</option>
                  <option value="Regular">Regular</option>
                  <option value="Emergency">Emergency</option>
                  <option value="Unpaid">Unpaid</option>
                </select>
                <select aria-label="Status" value={lf.status} onChange={setLf('status')} className={`${TOOL_INPUT} w-full min-w-0 cursor-pointer px-2.5 lg:w-auto`}>
                  <option value="">All statuses</option>
                  {(activeTab === 'active' ? ['Pending'] : ['Approved', 'Rejected', 'Cancelled']).map((st) => <option key={st} value={st}>{st}</option>)}
                </select>
              </div>
              <div className="flex flex-wrap items-center gap-2 lg:ml-auto">
                {leaveFiltersOn && (
                  <button type="button" onClick={() => setLeaveFilters({ search: '', role: '', designation: '', type: '', status: '' })} className={`inline-flex h-9 cursor-pointer items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 ${FOCUS}`}>
                    <X size={13} aria-hidden="true" />Clear filters
                  </button>
                )}
                {isAdmin && (
                  <button type="button" onClick={handleRunAllocation} disabled={allocRunning} className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS}`}>
                    {allocRunning ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <CalendarClock size={13} aria-hidden="true" />}
                    Run monthly allocation
                  </button>
                )}
              </div>
            </div>
            {leaveRows.length === 0 ? (
              loading ? (activeTab === 'active' ? <CardSkeleton /> : <RowSkeleton />) : (
                leaveSource.length === 0 ? (
                  activeTab === 'active'
                    ? <EmptyState icon={CheckCircle2} title="All caught up" hint="There are no pending Leave Requests awaiting HR/Admin review." />
                    : <EmptyState icon={History} title="No past leave decisions found" hint="Try a different search or date range." />
                ) : <EmptyState icon={Filter} title="No leave requests match these filters" hint="Adjust or clear the filters to see more." />
              )
            ) : (
              <LeaveTable rows={leaveRows} renderPerson={renderPersonCell} actionProps={leaveActionProps} />
            )}
          </>
        )}

        {/* ========================================================================= */}
        {/* 3. FIELD VISIT REQUESTS VIEW (ADMIN ONLY) */}
        {/* ========================================================================= */}
        {isAdmin && requestCategory === 'field' && (
          activeTab === 'active' ? (
            activeFieldRequests.length === 0 ? (
              loading ? <CardSkeleton /> : (
                <EmptyState
                  icon={CheckCircle2}
                  title="Queue cleared"
                  hint="There are no pending Field Visit attendance requests awaiting review."
                />
              )
            ) : (
              <div className="grid grid-cols-1 gap-4 p-4 sm:p-5 xl:grid-cols-2">
                {activeFieldRequests.map((req) => {
                  const latNum = parseFloat(req.latitude) || 0;
                  const lngNum = parseFloat(req.longitude) || 0;
                  const mapUrl = `https://www.google.com/maps?q=${latNum},${lngNum}`;

                  return (
                    <article key={req.id} className={cardClass}>
                      {renderCardHead(req, 'field', 'Field Visit')}

                      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg bg-[#F8FAFC] p-3.5">
                        <Detail label="Client / destination" wide>{req.client_name}</Detail>
                        {req.client_details && (
                          <Detail label="Client details" wide>
                            <span className="text-xs font-normal text-slate-700">{req.client_details}</span>
                          </Detail>
                        )}
                        <Detail label="Captured location" wide>
                          <span className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1 font-mono text-xs text-slate-700">
                              <MapPin size={13} className="shrink-0 text-indigo-600" aria-hidden="true" />
                              [{latNum.toFixed(5)}, {lngNum.toFixed(5)}]
                              {req.location_accuracy && (
                                <span className="font-sans text-[11px] font-normal text-slate-400">
                                  (±{Math.round(req.location_accuracy)}m)
                                </span>
                              )}
                            </span>
                            <a href={mapUrl} target="_blank" rel="noopener noreferrer" className={`${LINK} text-xs`}>
                              <span>Open Maps</span>
                              <ExternalLink size={12} aria-hidden="true" />
                              <span className="sr-only">(opens in a new tab)</span>
                            </a>
                          </span>
                        </Detail>
                      </dl>

                      <ReasonBlock text={req.reason} />

                      <div className={actionRow}>
                        <button
                          type="button"
                          onClick={() => openFieldDecisionModal(req, 'Rejected')}
                          disabled={actionLoadingId === req.id}
                          className={BTN_REJECT}
                        >
                          <XCircle size={15} aria-hidden="true" />
                          <span>Reject</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openFieldDecisionModal(req, 'Approved')}
                          disabled={actionLoadingId === req.id}
                          className={BTN_APPROVE}
                        >
                          <CheckCircle2 size={15} aria-hidden="true" />
                          <span>Approve field visit</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )
          ) : (
            <>
              {renderHistoryToolbar(fetchPastFieldRequests, 'Search by employee or client...')}
              {pastFieldRequests.length === 0 ? (
                loading ? <RowSkeleton /> : (
                  <EmptyState icon={History} title="No past field visit decisions found" hint="Try a different search or date range." />
                )
              ) : (
                <>
                  <div className="hidden overflow-x-auto md:block">
                    <table className="w-full text-xs">
                      <thead className="bg-[#F8FAFC]">
                        <tr>
                          <th scope="col" className={TH}>Employee</th>
                          <th scope="col" className={TH}>Client / destination</th>
                          <th scope="col" className={TH}>Date</th>
                          <th scope="col" className={TH}>Reason</th>
                          <th scope="col" className={TH}>Location</th>
                          <th scope="col" className={TH}>Status</th>
                          <th scope="col" className={TH}>Review remarks</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {pastFieldRequests.map((req) => (
                          <tr key={req.id} className="transition-colors hover:bg-slate-50/70">
                            <td className={TD}>{renderPersonCell(req)}</td>
                            <td className={`${TD} max-w-[220px]`}>
                              <p className="truncate font-semibold text-slate-800">{req.client_name}</p>
                              {req.client_details && <p className="truncate text-[11px] text-slate-500" title={req.client_details}>{req.client_details}</p>}
                            </td>
                            <td className={`${TD} whitespace-nowrap text-slate-800`}>{formatISTDate(req.date)}</td>
                            <td className={`${TD} max-w-xs`}><p className="truncate text-slate-600" title={req.reason}>{req.reason}</p></td>
                            <td className={`${TD} whitespace-nowrap`}>
                              <a
                                href={`https://www.google.com/maps?q=${req.latitude},${req.longitude}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={`${LINK} font-mono text-[11px]`}
                              >
                                <span>[{parseFloat(req.latitude).toFixed(4)}, {parseFloat(req.longitude).toFixed(4)}]</span>
                                <ExternalLink size={11} aria-hidden="true" />
                                <span className="sr-only">(opens in a new tab)</span>
                              </a>
                            </td>
                            <td className={TD}><StatusPill status={req.status} /></td>
                            <td className={`${TD} max-w-xs text-[11px] text-slate-500`}>{req.admin_remarks || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <ul className="divide-y divide-slate-100 md:hidden">
                    {pastFieldRequests.map((req) => (
                      <li key={req.id} className="space-y-2.5 px-4 py-3.5">
                        <div className="flex items-start justify-between gap-3">
                          {renderPersonCell(req)}
                          <StatusPill status={req.status} />
                        </div>
                        <div className="text-xs text-slate-700">
                          <p className="font-semibold text-slate-800">{req.client_name} <span className="font-normal text-slate-500">· {formatISTDate(req.date)}</span></p>
                          {req.client_details && <p className="text-[11px] text-slate-500">{req.client_details}</p>}
                        </div>
                        <p className="break-anywhere text-xs text-slate-600">&ldquo;{req.reason}&rdquo;</p>
                        <a
                          href={`https://www.google.com/maps?q=${req.latitude},${req.longitude}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`${LINK} font-mono text-[11px]`}
                        >
                          <MapPin size={12} aria-hidden="true" />
                          <span>[{parseFloat(req.latitude).toFixed(4)}, {parseFloat(req.longitude).toFixed(4)}]</span>
                          <ExternalLink size={11} aria-hidden="true" />
                          <span className="sr-only">(opens in a new tab)</span>
                        </a>
                        <p className="text-[11px] text-slate-500"><span className="font-semibold text-slate-400">Remarks:</span> {req.admin_remarks || '—'}</p>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </>
          )
        )}
      </section>

      {/* ========================================================================= */}
      {/* Attendance Request Decision Modal */}
      {/* ========================================================================= */}
      {attModal.isOpen && attModal.request && (
        <DecisionModal
          id="att-decision"
          icon={Clock}
          title={`${attModal.status === 'Approved' ? 'Approve' : 'Reject'} attendance request`}
          subtitle="Attendance authorization review"
          busy={modalBusy}
          onClose={() => setAttModal({ ...attModal, isOpen: false, request: null })}
        >
          <form onSubmit={handleAttDecisionSubmit} className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 sm:px-6">
              <ModalWho request={attModal.request} />
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg bg-[#F8FAFC] p-3.5">
                <Detail label="Request type">{attModal.request.type}</Detail>
                <Detail label="Requested time"><span className="font-mono">{attModal.request.requested_time}</span></Detail>
                <Detail label="Decision" wide><StatusPill status={attModal.status} /></Detail>
              </dl>
              <ReasonBlock text={attModal.request.reason} />
              <RemarkField
                id="att-remarks"
                label="Admin remarks / notes"
                value={attModal.adminRemarks}
                onChange={(e) => setAttModal({ ...attModal, adminRemarks: e.target.value })}
                placeholder="e.g. Approved. Proceed with facial check-in."
              />
            </div>
            <ModalFooter
              status={attModal.status}
              busy={modalBusy}
              spinning={modalSpinning}
              onCancel={() => setAttModal({ ...attModal, isOpen: false, request: null })}
            />
          </form>
        </DecisionModal>
      )}

      {/* ========================================================================= */}
      {/* Leave Request Decision Modal */}
      {/* ========================================================================= */}
      {leaveModal.isOpen && leaveModal.request && (
        <DecisionModal
          id="leave-decision"
          icon={CalendarDays}
          title="Review leave request"
          subtitle={`${['Emergency', 'Unpaid'].includes(leaveModal.request.leave_type) ? leaveModal.request.leave_type : 'Regular'} leave · ${reviewDays ?? '—'} day(s)`}
          busy={modalBusy}
          onClose={() => setLeaveModal({ ...leaveModal, isOpen: false, request: null })}
        >
          <form onSubmit={handleLeaveDecisionSubmit} className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 sm:px-6">
              <ModalWho request={leaveModal.request} />
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-700">
                <LeaveTypePill type={leaveModal.request.leave_type} />
                <span>{formatISTDate(leaveModal.request.requested_from_date)} → {formatISTDate(leaveModal.request.requested_to_date)}</span>
                <span className="font-semibold">{reviewDays ?? '—'} day(s)</span>
              </div>
              <ReasonBlock text={leaveModal.request.reason} />

              <section aria-label="Leave balance" className="space-y-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Current balance</p>
                {leaveInfo.loading ? (
                  <p className="flex items-center gap-2 text-xs text-slate-500"><Loader2 size={14} className="animate-spin" aria-hidden="true" />Loading balance...</p>
                ) : leaveInfo.error ? (
                  <p className="text-xs font-medium text-rose-700">{leaveInfo.error}</p>
                ) : (
                  <>
                    <BalanceGrid summary={infoSummary} />
                    {(leaveModal.request.leave_type || 'Regular') === 'Regular' && infoSummary && (
                      exceedsBalance ? (
                        <p className="flex items-start gap-1.5 text-xs font-medium text-rose-700"><AlertTriangle size={14} className="mt-px shrink-0" aria-hidden="true" />Approval would exceed balance: {reviewDays} day(s) requested, {infoSummary.available} available.</p>
                      ) : (
                        <p className="flex items-start gap-1.5 text-xs font-medium text-emerald-700"><CheckCircle2 size={14} className="mt-px shrink-0" aria-hidden="true" />Within balance: {reviewDays ?? '—'} day(s) requested, {infoSummary.available} available.</p>
                      )
                    )}
                  </>
                )}
              </section>

              {leaveModal.request.leave_type === 'Unpaid' && (
                <p role="note" className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-medium text-slate-700">
                  <AlertTriangle size={15} className="mt-px shrink-0 text-slate-500" aria-hidden="true" />
                  Unpaid leave: approving records these days as Unpaid Leave (UL). The paid balance is not touched.
                </p>
              )}
              {leaveModal.request.leave_type === 'Emergency' && (
                <p role="note" className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs font-medium text-amber-800">
                  <AlertTriangle size={15} className="mt-px shrink-0 text-amber-600" aria-hidden="true" />
                  Approval makes this Paid Emergency Leave. Rejecting means any day the employee is absent is Unpaid.
                </p>
              )}

              <div role="radiogroup" aria-label="Decision" className="flex rounded-lg bg-slate-100 p-0.5 text-xs">
                {['Approved', 'Rejected'].map((st) => {
                  const on = leaveModal.status === st;
                  return (
                    <button key={st} type="button" role="radio" aria-checked={on} onClick={() => setLeaveDecisionStatus(st)}
                      className={`inline-flex h-9 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md transition-colors ${FOCUS} ${on ? (st === 'Approved' ? 'bg-white font-semibold text-emerald-700 shadow-sm' : 'bg-white font-semibold text-rose-700 shadow-sm') : 'font-medium text-slate-600 hover:text-slate-900'}`}>
                      {st === 'Approved' ? <CheckCircle2 size={14} aria-hidden="true" /> : <XCircle size={14} aria-hidden="true" />}
                      {st === 'Approved' ? 'Approve' : 'Reject'}
                    </button>
                  );
                })}
              </div>

              {leaveModal.status === 'Approved' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="leave-from" className="mb-1.5 block text-xs font-medium text-slate-700">Approved from</label>
                      <input
                        id="leave-from"
                        type="date"
                        value={leaveModal.finalFromDate}
                        onChange={(e) => setLeaveModal({ ...leaveModal, finalFromDate: e.target.value })}
                        required
                        className={`${FIELD} h-10 cursor-pointer`}
                      />
                    </div>
                    <div>
                      <label htmlFor="leave-to" className="mb-1.5 block text-xs font-medium text-slate-700">Approved to</label>
                      <input
                        id="leave-to"
                        type="date"
                        value={leaveModal.finalToDate}
                        min={leaveModal.finalFromDate}
                        onChange={(e) => setLeaveModal({ ...leaveModal, finalToDate: e.target.value })}
                        required
                        className={`${FIELD} h-10 cursor-pointer`}
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="leave-reporting" className="mb-1.5 block text-xs font-medium text-slate-700">Mandatory reporting time</label>
                    <select
                      id="leave-reporting"
                      value={leaveModal.reportingTime}
                      onChange={(e) => setLeaveModal({ ...leaveModal, reportingTime: e.target.value })}
                      className={`${FIELD} h-10 cursor-pointer`}
                    >
                      {TIME_OPTIONS.map((t) => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              <RemarkField
                id="leave-remark"
                label="Admin comment (optional)"
                value={leaveModal.hrRemark}
                onChange={(e) => setLeaveModal({ ...leaveModal, hrRemark: e.target.value })}
                placeholder="e.g. Approved. Please report on schedule."
              />
              {leaveDecisionError && (
                <p role="alert" className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-medium text-rose-800">
                  <AlertTriangle size={15} className="mt-px shrink-0 text-rose-600" aria-hidden="true" />{leaveDecisionError}
                </p>
              )}
            </div>
            <ModalFooter
              status={leaveModal.status}
              busy={modalBusy}
              spinning={modalSpinning}
              onCancel={() => setLeaveModal({ ...leaveModal, isOpen: false, request: null })}
            />
          </form>
        </DecisionModal>
      )}

      {/* Cancel leave confirm */}
      {cancelDialog.isOpen && cancelDialog.request && (
        <DecisionModal
          id="leave-cancel"
          icon={Ban}
          title="Cancel leave"
          subtitle={`${cancelDialog.request.status} · ${leaveDays(cancelDialog.request) ?? '—'} day(s)`}
          busy={modalBusy}
          onClose={() => setCancelDialog({ isOpen: false, request: null, remark: '', error: '' })}
        >
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 sm:px-6">
            <ModalWho request={cancelDialog.request} />
            <p className="text-xs text-slate-600">
              Cancel this {(cancelDialog.request.leave_type || 'Regular').toLowerCase()} leave ({formatISTDate(cancelDialog.request.final_from_date || cancelDialog.request.requested_from_date)} → {formatISTDate(cancelDialog.request.final_to_date || cancelDialog.request.requested_to_date)})?
              {cancelDialog.request.status === 'Approved' && (cancelDialog.request.leave_type || 'Regular') === 'Regular' ? ' Deducted days will be restored to the balance.' : ''}
            </p>
            <RemarkField id="leave-cancel-remark" label="Remark (optional)" value={cancelDialog.remark} onChange={(e) => setCancelDialog((d) => ({ ...d, remark: e.target.value }))} placeholder="Reason for cancelling" />
            {cancelDialog.error && (
              <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-medium text-rose-800">{cancelDialog.error}</p>
            )}
          </div>
          <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-slate-100 bg-[#F8FAFC] px-5 py-3.5 sm:flex-row sm:justify-end sm:px-6">
            <button type="button" onClick={() => setCancelDialog({ isOpen: false, request: null, remark: '', error: '' })} disabled={modalBusy} className={BTN_GHOST}>Keep leave</button>
            <button type="button" onClick={handleCancelLeave} disabled={modalBusy} className={BTN_DANGER}>
              {modalSpinning ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Ban size={15} aria-hidden="true" />}
              <span>Cancel leave</span>
            </button>
          </div>
        </DecisionModal>
      )}

      {historyModal.isOpen && (
        <LeaveHistoryModal state={historyModal} onClose={() => setHistoryModal((m) => ({ ...m, isOpen: false }))} />
      )}

      {/* ========================================================================= */}
      {/* Field Visit Decision Modal (ADMIN ONLY) */}
      {/* ========================================================================= */}
      {isAdmin && fieldModal.isOpen && fieldModal.request && (
        <DecisionModal
          id="field-decision"
          icon={MapPin}
          title={`${fieldModal.status === 'Approved' ? 'Approve' : 'Reject'} field visit`}
          subtitle="Field visit permission review"
          busy={modalBusy}
          onClose={() => setFieldModal({ ...fieldModal, isOpen: false, request: null })}
        >
          <form onSubmit={handleFieldDecisionSubmit} className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 sm:px-6">
              <ModalWho request={fieldModal.request} />
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg bg-[#F8FAFC] p-3.5">
                <Detail label="Client / destination" wide>{fieldModal.request.client_name}</Detail>
                {fieldModal.request.client_details && (
                  <Detail label="Client details" wide>
                    <span className="text-xs font-normal text-slate-700">{fieldModal.request.client_details}</span>
                  </Detail>
                )}
                <Detail label="Captured coordinates" wide>
                  <a
                    href={`https://www.google.com/maps?q=${fieldModal.request.latitude},${fieldModal.request.longitude}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`${LINK} font-mono text-xs`}
                  >
                    <MapPin size={13} aria-hidden="true" />
                    <span>[{parseFloat(fieldModal.request.latitude).toFixed(5)}, {parseFloat(fieldModal.request.longitude).toFixed(5)}]</span>
                    <ExternalLink size={12} aria-hidden="true" />
                    <span className="sr-only">(opens in a new tab)</span>
                  </a>
                </Detail>
              </dl>
              <ReasonBlock text={fieldModal.request.reason} />
              <RemarkField
                id="field-remarks"
                label="Review remarks / notes (optional)"
                value={fieldModal.adminRemarks}
                onChange={(e) => setFieldModal({ ...fieldModal, adminRemarks: e.target.value })}
                placeholder={fieldModal.status === 'Approved' ? 'e.g. Approved for onsite client deployment.' : 'e.g. Client visit not authorized for today.'}
              />
            </div>
            <ModalFooter
              status={fieldModal.status}
              busy={modalBusy}
              spinning={modalSpinning}
              onCancel={() => setFieldModal({ ...fieldModal, isOpen: false, request: null })}
            />
          </form>
        </DecisionModal>
      )}

    </div>
  );
}
