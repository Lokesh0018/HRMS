import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  CalendarDays, RefreshCw, Search, X, Users, Clock, CheckCircle2, AlertTriangle,
  CalendarOff, Wallet, Paperclip, ArrowRight, ChevronLeft, ChevronRight, History, FileText,
  Plus, Minus, SlidersHorizontal
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import { ProtectedAvatar, viewProtectedFile } from '../../utils/fileClient';
import {
  PageHeader, Card, CardHeader, CardFooter, StatCard, Button, IconButton, Badge, Segmented,
  EmptyState, SkeletonRows, Avatar, DescriptionList, SectionLabel, Toolbar,
  Table, THead, TH, TR, TD, RowActions, Meter, FIELD, cn, notify
} from '../../components/ui';

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const PAGE_SIZE = 25;
const ROLES = ['Staff', 'Intern', 'Accountant', 'HR'];
const STATUSES = ['Pending', 'Approved', 'Rejected', 'Cancelled'];
const TYPES = ['Regular', 'Emergency', 'Unpaid'];

const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500';
const SEARCH_INPUT = cn(FIELD.input, 'pl-8');

const d10 = (v) => (v ? String(v).slice(0, 10) : '');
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

// Status / pay status → Badge tone (Pending gold, Approved/Paid green, Rejected/Unpaid red, Cancelled neutral)
const STATUS_TONE = {
  Approved: 'success',
  Pending: 'warning',
  Rejected: 'danger',
  Cancelled: 'neutral',
  Paid: 'success',
  Unpaid: 'danger'
};

function Pill({ value, prefix = '' }) {
  if (!value) return null;
  return <Badge tone={STATUS_TONE[value] || 'neutral'} dot>{prefix}{value}</Badge>;
}

function PayPill({ value }) {
  if (!value) return null;
  if (value === 'Pending') return <Pill value="Pending" prefix="Pay " />;
  return <Pill value={value} />;
}

function TypePill({ type }) {
  const tone = type === 'Emergency' ? 'danger' : type === 'Unpaid' ? 'neutral' : 'brand';
  return <Badge tone={tone}>{type || 'Regular'}</Badge>;
}

function PersonAvatar({ src, name, size = 'md' }) {
  const initial = (name || 'E').charAt(0).toUpperCase();
  return (
    <Avatar name={name || 'E'} size={size}>
      {src ? <ProtectedAvatar src={src} alt={name} fallback={initial} className="h-full w-full rounded-full object-cover" /> : null}
    </Avatar>
  );
}

function EmployeeCell({ name, empId, role, avatar }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <PersonAvatar src={avatar} name={name} />
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-ink">{name || 'Unknown'}</p>
        <p className="truncate text-xs text-ink-3">{[empId, role].filter(Boolean).join(' · ')}</p>
      </div>
    </div>
  );
}

function ErrorNote({ children }) {
  return (
    <p role="alert" className="flex items-start gap-2 rounded-lg border border-danger-200 bg-danger-50 px-3 py-2.5 text-[13px] font-medium text-danger-700">
      <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />{children}
    </p>
  );
}

function Drawer({ title, subtitle, onClose, children, footer, labelId }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-end justify-center bg-brand-950/50 sm:items-center sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby={labelId} className="shm-sheet glass-strong flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[24px] sm:max-h-[90vh] sm:rounded-card sm:max-w-3xl">
        <span className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-line-strong sm:hidden" aria-hidden="true" />
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-500" aria-hidden="true"><CalendarDays size={18} /></span>
            <div className="min-w-0">
              <h2 id={labelId} className="truncate text-base font-medium leading-6 tracking-[-0.01em] text-ink">{title}</h2>
              {subtitle && <p className="mt-0.5 truncate text-[13px] leading-5 text-ink-3">{subtitle}</p>}
            </div>
          </div>
          <IconButton icon={X} label="Close" size="sm" onClick={onClose} />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5">{children}</div>
        {footer && <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-line bg-subtle px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end [&>*]:max-sm:h-11 [&>*]:max-sm:w-full">{footer}</div>}
      </div>
    </div>,
    document.body
  );
}

function SectionTitle({ icon, children }) {
  const Icon = icon;
  return (
    <SectionLabel className="mb-2.5 mt-6">
      <span className="inline-flex items-center gap-2"><Icon size={14} className="text-brand-500" aria-hidden="true" />{children}</span>
    </SectionLabel>
  );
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
        <Button variant="secondary" onClick={onClose}>Close</Button>
        {leave.status === 'Pending' && (
          <Button onClick={onReview} iconRight={ArrowRight}>Review in Requests</Button>
        )}
      </>}
    >
      <div className="flex flex-wrap items-center gap-2">
        <TypePill type={leave.leave_type} /><Pill value={leave.status} /><PayPill value={leave.pay_status} />
      </div>
      <DescriptionList
        columns={3}
        className="mt-5 grid-cols-2"
        items={[
          { label: 'From', value: fmtDate(leave.from_date) },
          { label: 'To', value: fmtDate(leave.to_date) },
          { label: 'Days', value: fmtNum(leave.leave_days) },
          { label: 'Role', value: [leave.employee_role, leave.designation].filter(Boolean).join(' · ') || null },
          { label: 'Applied', value: fmtDateTime(leave.created_at) },
          { label: 'Decided', value: leave.decision_at ? fmtDateTime(leave.decision_at) : null },
          { label: 'Decided by', value: leave.action_by_name || null },
          { label: 'Cancelled', value: leave.cancelled_at ? fmtDateTime(leave.cancelled_at) : null },
          { label: 'Balance policy', value: leave.balance_policy || null }
        ]}
      />
      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <div className="min-w-0 rounded-lg border border-line bg-subtle px-3.5 py-3">
          <p className="text-xs font-medium text-ink-3">Reason</p>
          <p className="mt-1 whitespace-pre-wrap break-words text-sm text-ink-2">{leave.reason || '-'}</p>
        </div>
        <div className="min-w-0 rounded-lg border border-line bg-subtle px-3.5 py-3">
          <p className="text-xs font-medium text-ink-3">HR remark</p>
          <p className="mt-1 whitespace-pre-wrap break-words text-sm text-ink-2">{leave.hr_remark || '-'}</p>
        </div>
      </div>
      {leave.document_url && (
        <Button variant="secondary" size="sm" icon={Paperclip} onClick={openDoc} disabled={opening} loading={opening} className="mt-4">
          View document
        </Button>
      )}
      <SectionTitle icon={History}>Approval history</SectionTitle>
      {history === null ? <SkeletonRows rows={2} /> : histError ? (
        <ErrorNote>{histError}</ErrorNote>
      ) : history.length === 0 ? <p className="text-[13px] text-ink-3">No history recorded.</p> : (
        <ol className="divide-y divide-line rounded-lg border border-line">
          {history.map((h, i) => (
            <li key={i} className="px-3.5 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-ink">{h.action}{h.actor_name ? ` by ${h.actor_name}` : ''}{h.actor_role ? ` (${h.actor_role})` : ''}</p>
                <span className="text-xs text-ink-3">{fmtDateTime(h.created_at)}</span>
              </div>
              <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-3">
                {h.pay_status && <span>Pay: {h.pay_status}</span>}
                {h.balance_before != null && <span>Balance {fmtNum(h.balance_before)} to {fmtNum(h.balance_after)}</span>}
              </div>
              {h.remark && <p className="mt-1 break-anywhere text-[13px] text-ink-2">{h.remark}</p>}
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
      footer={<Button variant="secondary" onClick={onClose}>Close</Button>}>
      {error ? (
        <ErrorNote>{error}</ErrorNote>
      ) : !data ? <SkeletonRows rows={5} /> : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              ['Available', s.available], ['This month', s.currentMonthAllocation], ['Carried forward', s.carriedForward], ['Total allocated', s.totalAllocated],
              ['Paid used', s.paidUsed], ['Used by payroll', s.payrollUsed ?? 0], ['Unpaid days', s.unpaidDays], ['Emergency', s.emergency?.total], ['Emergency pending', s.emergency?.pending]
            ].map(([l, v]) => (
              <div key={l} className="rounded-lg border border-line bg-subtle px-3.5 py-3">
                <p className="text-xs font-medium text-ink-3">{l}</p>
                <p className={cn('mt-1 font-serif text-[22px] font-normal leading-none tabular-nums', l === 'Available' ? 'text-brand-500' : 'text-ink')}>{fmtNum(v)}</p>
              </div>
            ))}
          </div>

          <SectionTitle icon={CalendarDays}>Allocation history</SectionTitle>
          {allocations.length === 0 ? <p className="text-[13px] text-ink-3">No allocations yet.</p> : (
            <ul className="divide-y divide-line rounded-lg border border-line">
              {allocations.map((a, i) => (
                <li key={i} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-[13px]">
                  <span className="font-semibold text-ink">{a.alloc_month}</span>
                  <span className="text-ink-2">+{fmtNum(a.days)} day(s){num(a.carried_in) ? ` · carried in ${fmtNum(a.carried_in)}` : ''}</span>
                </li>
              ))}
            </ul>
          )}

          <SectionTitle icon={Wallet}>Ledger</SectionTitle>
          {ledger.length === 0 ? <p className="text-[13px] text-ink-3">No ledger entries.</p> : (
            <ul className="divide-y divide-line rounded-lg border border-line">
              {ledger.map((t) => (
                <li key={t.id} className="flex items-start justify-between gap-3 px-3.5 py-2.5 text-[13px]">
                  <div className="min-w-0">
                    <p className="font-semibold text-ink">{t.txn_type}</p>
                    <p className="truncate text-xs text-ink-3" title={t.description}>{fmtDate(t.txn_date)}{t.description ? ` · ${t.description}` : ''}</p>
                  </div>
                  <span className={`shrink-0 font-semibold tabular-nums ${num(t.days) < 0 ? 'text-danger-600' : 'text-success-600'}`}>{num(t.days) > 0 ? '+' : ''}{fmtNum(t.days)}</span>
                </li>
              ))}
            </ul>
          )}

          <SectionTitle icon={FileText}>All leaves</SectionTitle>
          {leaves.length === 0 ? <p className="text-[13px] text-ink-3">No leave applications.</p> : (
            <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line">
              {leaves.map((l) => (
                <li key={l.id}>
                  <button type="button" onClick={() => onOpenLeave({ ...l, employee_name: emp.full_name, employee_id: emp.employee_id, employee_role: emp.role, designation: emp.designation, avatar_url: emp.avatar_url, from_date: l.from_date || l.final_from_date || l.requested_from_date, to_date: l.to_date || l.final_to_date || l.requested_to_date })}
                    className={`flex w-full cursor-pointer flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-left text-[13px] transition-colors hover:bg-subtle focus-visible:outline-offset-[-2px] ${FOCUS}`}>
                    <span className="flex min-w-0 flex-wrap items-center gap-2"><TypePill type={l.leave_type} /><span className="text-ink-2">{fmtDate(l.from_date || l.final_from_date || l.requested_from_date)} - {fmtDate(l.to_date || l.final_to_date || l.requested_to_date)} · {fmtNum(l.leave_days)} d</span></span>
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
    <CardFooter>
      <span className="tabular-nums">{(page - 1) * PAGE_SIZE + 1}-{Math.min(page * PAGE_SIZE, total)} of {total}</span>
      <div className="flex gap-2">
        <IconButton icon={ChevronLeft} label="Previous page" variant="secondary" size="sm" className="max-sm:h-11 max-sm:w-11" disabled={page <= 1} onClick={() => onPage(page - 1)} />
        <IconButton icon={ChevronRight} label="Next page" variant="secondary" size="sm" className="max-sm:h-11 max-sm:w-11" disabled={page >= pages} onClick={() => onPage(page + 1)} />
      </div>
    </CardFooter>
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
    <div className="fixed inset-0 z-[9999] flex items-end justify-center bg-brand-950/50 sm:items-center sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget && !saving) onClose(); }}>
      <form onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="adj-title" className="shm-sheet glass-strong flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[24px] sm:max-h-[90vh] sm:rounded-card sm:max-w-md">
        <span className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-line-strong sm:hidden" aria-hidden="true" />
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-500" aria-hidden="true"><SlidersHorizontal size={18} /></span>
            <div className="min-w-0">
              <h2 id="adj-title" className="text-base font-medium leading-6 tracking-[-0.01em] text-ink">Adjust paid leave</h2>
              <p className="mt-0.5 truncate text-[13px] leading-5 text-ink-3">{emp.full_name} · {emp.employee_id}</p>
            </div>
          </div>
          <IconButton icon={X} label="Close" size="sm" onClick={onClose} disabled={saving} />
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 py-5">
          <div className="grid grid-cols-3 divide-x divide-line overflow-hidden rounded-lg border border-line text-center">
            {[['Left now', available], ['Change', delta], ['After', after]].map(([l, v], i) => (
              <div key={l} className={cn('px-2 py-3', i === 2 ? (after < 0 ? 'bg-danger-50' : 'bg-brand-50') : 'bg-subtle')}>
                <p className="text-xs font-medium text-ink-3">{l}</p>
                <p className={`mt-1 font-serif text-[22px] font-normal leading-none tabular-nums ${i === 1 ? (v > 0 ? 'text-success-600' : 'text-danger-600') : i === 2 && after < 0 ? 'text-danger-600' : 'text-ink'}`}>{i === 1 && v > 0 ? '+' : ''}{fmtNum(v)}</p>
              </div>
            ))}
          </div>

          <div role="radiogroup" aria-label="Adjustment type" className="grid grid-cols-2 gap-0.5 rounded-control bg-muted p-0.5 text-[13px]">
            {[['add', 'Add days', Plus], ['remove', 'Remove days', Minus]].map(([k, l, Ic]) => (
              <button key={k} type="button" role="radio" aria-checked={mode === k} onClick={() => setMode(k)}
                className={`inline-flex h-11 cursor-pointer items-center justify-center gap-1.5 rounded-[6px] sm:h-8 font-medium transition-colors ${FOCUS} ${mode === k ? `bg-surface shadow-card ${k === 'add' ? 'text-success-700' : 'text-danger-700'}` : 'text-ink-3 hover:text-ink'}`}>
                {React.createElement(Ic, { size: 14, 'aria-hidden': true })}{l}
              </button>
            ))}
          </div>

          <div>
            <label htmlFor="adj-days" className={FIELD.label}>Days</label>
            <div className="flex items-center gap-2">
              <IconButton icon={Minus} label="Decrease by half a day" variant="secondary" onClick={() => step(-0.5)} />
              <input id="adj-days" type="number" inputMode="decimal" min="0.5" max="60" step="0.5" value={days}
                onChange={(e) => setDays(e.target.value === '' ? 0 : Number(e.target.value))}
                className={cn(FIELD.input, 'min-w-0 flex-1 text-center text-[15px] font-semibold tabular-nums')} />
              <IconButton icon={Plus} label="Increase by half a day" variant="secondary" onClick={() => step(0.5)} />
            </div>
            {after < 0 && <p className={FIELD.error}>Can’t remove more than the {fmtNum(available)} day{available === 1 ? '' : 's'} left.</p>}
          </div>

          <div>
            <label htmlFor="adj-reason" className={FIELD.label}>Reason <span className="text-danger-600">*</span></label>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {ADJ_REASONS.map((r) => (
                <button key={r} type="button" onClick={() => setReason(r)} className={`min-h-9 cursor-pointer rounded-full border px-3 py-1 text-xs font-medium sm:min-h-0 sm:px-2.5 transition-colors ${FOCUS} ${reason === r ? 'border-brand-200 bg-brand-50 text-brand-600' : 'border-line bg-surface text-ink-2 hover:bg-subtle'}`}>{r}</button>
              ))}
            </div>
            <input id="adj-reason" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="Why is this being changed?"
              className={FIELD.input} />
            <p className={FIELD.hint}>Recorded in the employee’s leave history with your name.</p>
          </div>

          {error && <ErrorNote>{error}</ErrorNote>}
        </div>

        <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-line bg-subtle px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end [&>*]:max-sm:h-11 [&>*]:max-sm:w-full">
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" variant={mode === 'add' ? 'success' : 'danger'} disabled={invalid || saving} loading={saving}>
            {mode === 'add' ? `Add ${fmtNum(days || 0)} day${days === 1 ? '' : 's'}` : `Remove ${fmtNum(days || 0)} day${days === 1 ? '' : 's'}`}
          </Button>
        </div>
      </form>
    </div>,
    document.body
  );
}

export default function AdminLeaves() {
  const navigate = useNavigate();
  const [tab, setTab] = useState('leaves');
  const [leaves, setLeaves] = useState([]);          // current page only (server-side filtering + pagination)
  const [total, setTotal] = useState(0);              // rows matching the filters
  const [serverStats, setServerStats] = useState(null); // summary over all leaves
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

  // Search is sent to the server 300 ms after typing stops
  const [debouncedSearch, setDebouncedSearch] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const fetchData = useCallback(async () => {
    try {
      const qs = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
      if (debouncedSearch) qs.set('search', debouncedSearch);
      if (role) qs.set('role', role);
      if (type) qs.set('type', type);
      if (status) qs.set('status', status);
      if (month) qs.set('month', month);
      const data = await api.get(`/requests/leave/admin/all?${qs.toString()}`);
      setLeaves(data?.leaves || []);
      setTotal(Number(data?.total) || 0);
      setServerStats(data?.stats || null);
      setEmployees(data?.employees || []);
      setError('');
    } catch (err) {
      setError(err?.response?.data?.error || 'Could not load leave data.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [page, debouncedSearch, role, type, status, month]);

  useEffect(() => { fetchData(); }, [fetchData]);

  useRealtimeEvent('leave-request:created', () => fetchData());
  useRealtimeEvent('leave-request:approved', () => fetchData());
  useRealtimeEvent('leave-request:rejected', () => fetchData());
  useRealtimeEvent('leave-request:updated', () => fetchData());

  const refresh = () => { setRefreshing(true); fetchData(); };
  const retry = () => { setLoading(true); fetchData(); };


  // Summary cards come from the server (over all leaves, not just the loaded page)
  const stats = useMemo(() => ({
    total: serverStats?.total ?? 0,
    pending: serverStats?.pending ?? 0,
    paidMonth: serverStats?.paidMonthDays ?? 0,
    unpaid: employees.reduce((sum, e) => sum + num(e.unpaid_days), 0),
    onLeave: serverStats?.onLeaveToday || []
  }), [serverStats, employees]);

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const curPage = Math.min(page, pages);
  const pageRows = leaves;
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
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Leave management"
        title="Leaves"
        description="Every leave application across the company, with paid balances per employee. Decisions are made in Requests."
        actions={
          <Button variant="secondary" icon={RefreshCw} onClick={refresh} disabled={refreshing || loading} loading={refreshing} className="max-sm:h-11 max-sm:w-full">
            Refresh
          </Button>
        }
        tabs={
          <div className="shm-no-scrollbar overflow-x-auto">
            <Segmented
              label="Leave views"
              value={tab}
              onChange={(key) => setTab(key)}
              options={[
                { value: 'leaves', label: 'All leaves', icon: FileText, count: stats.total },
                { value: 'balances', label: 'Employee balances', icon: Wallet, count: employees.length }
              ]}
            />
          </div>
        }
      />

      {/* Stats */}
      {(loading || !error) && (
        <section className="grid grid-cols-2 gap-4 lg:grid-cols-5" aria-label="Leave summary">
          <StatCard label="Applications" value={stats.total} icon={FileText} tone="brand" loading={loading} />
          <StatCard label="Pending" value={stats.pending} icon={Clock} tone="warning" loading={loading}
            hint={stats.pending > 0 ? 'Awaiting decision' : 'Nothing waiting'}
            chart={stats.total > 0 ? <Meter value={stats.pending} max={stats.total} tone="warning" label="Pending share of applications" /> : null} />
          <StatCard label="Approved days this month" value={fmtNum(stats.paidMonth)} icon={CheckCircle2} tone="success" loading={loading} />
          <StatCard label="Unpaid days" value={fmtNum(stats.unpaid)} icon={AlertTriangle} tone="danger" loading={loading} />
          <StatCard
            className="col-span-2 lg:col-span-1"
            label="On leave today" value={stats.onLeave.length} icon={Users} tone="navy" loading={loading}
            footer={!loading ? <span className="block truncate" title={onLeaveFoot}>{onLeaveFoot}</span> : null}
          />
        </section>
      )}

      {error && !loading && (
        <div role="alert" className="flex flex-col gap-3 rounded-card border border-danger-200 bg-danger-50 px-4 py-3 text-[13px] font-medium text-danger-700 sm:flex-row sm:items-center sm:justify-between">
          <span className="flex items-center gap-2"><AlertTriangle size={16} aria-hidden="true" /> {error}</span>
          <Button variant="secondary" size="sm" icon={RefreshCw} onClick={retry}>Retry</Button>
        </div>
      )}

      {tab === 'leaves' ? (
        <Card className="overflow-hidden">
          <CardHeader
            icon={CalendarDays}
            title="Leave applications"
            description={loading ? 'Loading applications…' : `${total} ${total === 1 ? 'application' : 'applications'}${hasFilters ? ' match these filters' : ''}`}
          />
          <div className="grid grid-cols-1 gap-2 border-b border-line px-5 py-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))_auto]">
            <div className="relative sm:col-span-2 lg:col-span-1">
              <label htmlFor="lv-search" className="sr-only">Search by name or ID</label>
              <Search size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-4" aria-hidden="true" />
              <input id="lv-search" type="search" value={search} onChange={withReset(setSearch)} placeholder="Search name or employee ID" className={cn(SEARCH_INPUT, 'max-sm:h-11')} />
            </div>
            <div>
              <label htmlFor="lv-role" className="sr-only">Role</label>
              <select id="lv-role" value={role} onChange={withReset(setRole)} className={cn(FIELD.select, 'max-sm:h-11')}>
                <option value="">All roles</option>{ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="lv-type" className="sr-only">Leave type</label>
              <select id="lv-type" value={type} onChange={withReset(setType)} className={cn(FIELD.select, 'max-sm:h-11')}>
                <option value="">All types</option>{TYPES.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="lv-status" className="sr-only">Status</label>
              <select id="lv-status" value={status} onChange={withReset(setStatus)} className={cn(FIELD.select, 'max-sm:h-11')}>
                <option value="">All statuses</option>{STATUSES.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="lv-month" className="sr-only">Month</label>
              <input id="lv-month" type="month" value={month} onChange={withReset(setMonth)} className={cn(FIELD.input, 'max-sm:h-11')} />
            </div>
            <Button variant="ghost" icon={X} onClick={clearFilters} disabled={!hasFilters} className="max-sm:h-11">Clear</Button>
          </div>

          {loading ? <SkeletonRows rows={6} className="p-5" /> : total === 0 ? (
            <EmptyState icon={CalendarOff} title={hasFilters ? 'No leaves match these filters' : 'No leave applications yet'} description={hasFilters ? 'Try clearing a filter or picking another month.' : 'Applications will appear here as employees submit them.'} />
          ) : (
            <>
              {/* Desktop table */}
              <div className="hidden lg:block">
                <Table className="table-fixed" caption="Leave applications" scroll>
                  <THead>
                    <tr>
                      <TH className="w-[22%]">Employee</TH>
                      <TH className="w-[9%]">Type</TH>
                      <TH className="w-[10%]">From</TH>
                      <TH className="w-[10%]">To</TH>
                      <TH numeric className="w-[6%]">Days</TH>
                      <TH>Reason</TH>
                      <TH className="w-[15%]">Status</TH>
                      <TH className="w-[12%]">Decided by</TH>
                    </tr>
                  </THead>
                  <tbody>
                    {pageRows.map((l) => (
                      <TR key={l.id} tabIndex={0} onClick={() => setSelectedLeave(l)} onKeyDown={(e) => { if (e.key === 'Enter') setSelectedLeave(l); }} className={`cursor-pointer focus-visible:outline-offset-[-2px] ${FOCUS}`}>
                        <TD><EmployeeCell name={l.employee_name} empId={l.employee_id} role={l.employee_role} avatar={l.avatar_url} /></TD>
                        <TD><TypePill type={l.leave_type} /></TD>
                        <TD className="whitespace-nowrap tabular-nums">{fmtDate(l.from_date)}</TD>
                        <TD className="whitespace-nowrap tabular-nums">{fmtDate(l.to_date)}</TD>
                        <TD numeric className="font-semibold text-ink">{fmtNum(l.leave_days)}</TD>
                        <TD><p className="truncate text-ink-3" title={l.reason}>{l.reason || '-'}</p></TD>
                        <TD><div className="flex flex-wrap gap-1.5"><Pill value={l.status} /><PayPill value={l.pay_status} /></div></TD>
                        <TD><p className="truncate" title={l.action_by_name}>{l.action_by_name || '-'}</p></TD>
                      </TR>
                    ))}
                  </tbody>
                </Table>
              </div>
              {/* Mobile list */}
              <ul className="divide-y divide-line lg:hidden">
                {pageRows.map((l) => (
                  <li key={l.id}>
                    <button type="button" onClick={() => setSelectedLeave(l)} className={`flex w-full cursor-pointer flex-col gap-2.5 px-5 py-4 text-left transition-colors hover:bg-subtle focus-visible:outline-offset-[-2px] ${FOCUS}`}>
                      <div className="flex w-full items-start justify-between gap-3">
                        <EmployeeCell name={l.employee_name} empId={l.employee_id} role={l.employee_role} avatar={l.avatar_url} />
                        <TypePill type={l.leave_type} />
                      </div>
                      <p className="text-[13px] text-ink-2">{fmtDate(l.from_date)} - {fmtDate(l.to_date)} · <span className="font-semibold">{fmtNum(l.leave_days)} day(s)</span></p>
                      {l.reason && <p className="line-clamp-2 text-[13px] text-ink-3">{l.reason}</p>}
                      <div className="flex flex-wrap items-center gap-1.5"><Pill value={l.status} /><PayPill value={l.pay_status} />{l.action_by_name && <span className="text-xs text-ink-3">by {l.action_by_name}</span>}</div>
                    </button>
                  </li>
                ))}
              </ul>
              <Pager page={curPage} pages={pages} total={total} onPage={setPage} />
            </>
          )}
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <CardHeader
            icon={Wallet}
            title="Employee balances"
            description="Paid leave left, used and carried forward per employee. Select a row for the full ledger."
          />
          {notice && (
            <div role="status" className="mx-5 mt-4 flex items-center justify-between gap-2 rounded-lg border border-success-200 bg-success-50 px-4 py-2.5 text-[13px] font-medium text-success-700">
              <span className="inline-flex min-w-0 items-center gap-2"><CheckCircle2 size={15} className="shrink-0" aria-hidden="true" /><span className="min-w-0 break-words">{notice}</span></span>
              <button type="button" onClick={() => setNotice('')} aria-label="Dismiss" className={`shrink-0 cursor-pointer rounded p-1 max-sm:p-2.5 hover:bg-success-200/40 ${FOCUS}`}><X size={14} aria-hidden="true" /></button>
            </div>
          )}
          <Toolbar className={notice ? 'mt-4 border-t' : ''}>
            <div className="relative w-full sm:max-w-sm">
              <label htmlFor="emp-search" className="sr-only">Search employees</label>
              <Search size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-4" aria-hidden="true" />
              <input id="emp-search" type="search" value={empSearch} onChange={(e) => setEmpSearch(e.target.value)} placeholder="Search name or employee ID" className={cn(SEARCH_INPUT, 'max-sm:h-11')} />
            </div>
          </Toolbar>
          {loading ? <SkeletonRows rows={6} className="p-5" /> : filteredEmps.length === 0 ? (
            <EmptyState icon={Users} title="No employees found" description={empSearch ? 'Try a different search.' : 'No employees have leave balances yet.'} />
          ) : (
            <>
              <div className="hidden md:block">
                <Table className="table-fixed" caption="Employee leave balances" scroll>
                  <THead>
                    <tr>
                      <TH className="w-[24%]">Employee</TH>
                      <TH numeric>Left</TH>
                      <TH numeric>Used</TH>
                      <TH numeric>Carried fwd</TH>
                      <TH numeric>This month</TH>
                      <TH numeric>Adjusted</TH>
                      <TH numeric>Unpaid</TH>
                      <TH>Pending</TH>
                      <TH className="w-[104px] text-right"><span className="sr-only">Actions</span></TH>
                    </tr>
                  </THead>
                  <tbody>
                    {filteredEmps.map((e) => (
                      <TR key={e.id} tabIndex={0} onClick={() => setSelectedEmp(e)} onKeyDown={(ev) => { if (ev.key === 'Enter') setSelectedEmp(e); }} className={`cursor-pointer focus-visible:outline-offset-[-2px] ${FOCUS}`}>
                        <TD><EmployeeCell name={e.full_name} empId={e.employee_id} role={e.role} avatar={e.avatar_url} /></TD>
                        <TD className="text-right"><span className={`inline-flex h-7 min-w-9 items-center justify-center rounded-md px-2 text-[13px] font-bold tabular-nums ${num(e.available) > 0 ? 'bg-success-50 text-success-700 ring-1 ring-inset ring-success-200' : 'bg-muted text-ink-3'}`}>{fmtNum(e.available)}</span></TD>
                        <TD className="text-right tabular-nums">{fmtNum(e.total_used)}</TD>
                        <TD className="text-right tabular-nums">{fmtNum(e.carried_forward)}</TD>
                        <TD className="text-right tabular-nums">{num(e.this_month) > 0 ? `+${fmtNum(e.this_month)}` : '0'}</TD>
                        <TD className={`text-right tabular-nums ${num(e.adjustments) > 0 ? 'text-success-700' : num(e.adjustments) < 0 ? 'text-danger-700' : ''}`}>{num(e.adjustments) > 0 ? '+' : ''}{fmtNum(e.adjustments)}</TD>
                        <TD className={`text-right tabular-nums ${num(e.unpaid_days) > 0 ? 'font-semibold text-danger-700' : ''}`}>{fmtNum(e.unpaid_days)}</TD>
                        <TD>{num(e.pending_count) > 0 ? <Pill value="Pending" prefix={`${num(e.pending_count)} `} /> : <span className="tabular-nums text-ink-3">0</span>}</TD>
                        <TD className="text-right">
                          {canAdjust(e) && (
                            <RowActions>
                              <Button variant="secondary" size="xs" icon={SlidersHorizontal} onClick={(ev) => { ev.stopPropagation(); setAdjustEmp(e); }} onKeyDown={(ev) => ev.stopPropagation()}>
                                Adjust
                              </Button>
                            </RowActions>
                          )}
                        </TD>
                      </TR>
                    ))}
                  </tbody>
                </Table>
              </div>
              <ul className="divide-y divide-line md:hidden">
                {filteredEmps.map((e) => (
                  <li key={e.id}>
                    <div className="flex w-full flex-col gap-3 px-5 py-4">
                      <div className="flex items-center justify-between gap-2">
                        <button type="button" onClick={() => setSelectedEmp(e)} className={`min-w-0 flex-1 cursor-pointer rounded-md text-left ${FOCUS}`}><EmployeeCell name={e.full_name} empId={e.employee_id} role={e.role} avatar={e.avatar_url} /></button>
                        {canAdjust(e) && (
                          <Button variant="secondary" size="sm" icon={SlidersHorizontal} onClick={() => setAdjustEmp(e)} aria-label={`Adjust leave for ${e.full_name}`} className="max-sm:h-11">Adjust</Button>
                        )}
                      </div>
                      <div className="grid w-full grid-cols-3 gap-2 text-center sm:grid-cols-6">
                        {[['Left', e.available], ['Used', e.total_used], ['Carried', e.carried_forward], ['This month', e.this_month], ['Adjusted', e.adjustments], ['Unpaid', e.unpaid_days]].map(([l, v]) => (
                          <div key={l} className="rounded-lg border border-line bg-subtle px-1 py-2">
                            <p className="text-[11px] font-medium text-ink-3">{l}</p>
                            <p className="mt-0.5 font-serif text-base tabular-nums text-ink">{fmtNum(v)}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      )}

      {adjustEmp && <AdjustLeaveModal emp={adjustEmp} onClose={() => setAdjustEmp(null)} onDone={(msg) => { setAdjustEmp(null); setNotice(msg); notify.success('Leave balance updated', msg); fetchData(); }} />}
      {selectedEmp && <EmployeeLeaveDrawer emp={selectedEmp} onClose={() => setSelectedEmp(null)} onOpenLeave={(l) => { setSelectedEmp(null); setSelectedLeave(l); }} />}
      {selectedLeave && <LeaveDetails key={selectedLeave.id} leave={selectedLeave} onClose={() => setSelectedLeave(null)} onReview={goReview} />}
    </div>
  );
}
