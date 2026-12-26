import React, { useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { createPortal } from 'react-dom';
import {
  Inbox, CalendarDays, Clock, CheckCircle2, XCircle, Search, X, RefreshCw,
  AlertTriangle, ShieldCheck, MapPin, ExternalLink, History, Hourglass, Ban, CalendarClock, Filter, Laptop
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import { refreshAttentionCounts } from '../../hooks/useAttentionCounts';
import DeviceBindingRequests from './DeviceBindingRequests';
import { formatISTDate, formatISTDateTime, getIndianTodayStr } from '../../utils/timezone';
import { ProtectedAvatar } from '../../utils/fileClient';
import {
  PageHeader, Card, CardHeader, StatCard, Button, IconButton, Badge, Segmented,
  EmptyState, SkeletonRows, Spinner, Avatar, DescriptionList,
  Table, THead, TH, TR, TD, RowActions, Meter, FIELD, cn, notify
} from '../../components/ui';

/* ------------------------------------------------------------------ */
/* Presentation helpers (pure, no behaviour)                           */
/* ------------------------------------------------------------------ */
const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500';
const LINK = `inline-flex cursor-pointer items-center gap-1 rounded font-medium text-brand-500 hover:text-brand-600 hover:underline underline-offset-4 ${FOCUS}`;
const ACTION_BTN = 'w-full max-sm:h-11 sm:w-auto';
const SECTION_H = 'mb-2 text-[15px] font-semibold text-ink';

const CATEGORY_META = {
  attendance: {
    label: 'Attendance',
    title: 'Attendance requests',
    subtitle: 'Late punch-in and early check-out exceptions',
    icon: Clock,
    tone: 'warning'
  },
  leave: {
    label: 'Leave',
    title: 'Leave requests',
    subtitle: 'Time-off applications and reporting times',
    icon: CalendarDays,
    tone: 'brand'
  },
  field: {
    label: 'Field visits',
    title: 'Field visit requests',
    subtitle: 'Client visits with captured location — Admin only',
    icon: MapPin,
    tone: 'navy'
  },
  device: {
    label: 'Device binding',
    title: 'Device binding requests',
    subtitle: 'Employees asking to sign in on a replacement device',
    icon: Laptop,
    tone: 'neutral'
  }
};

const DATE_FILTER_LABEL = { all: 'All time', '7days': 'Past 7 days', month: 'Past 30 days', date: 'Specific date' };

// Pending = warning (gold) · Approved = success · Rejected = danger · Cancelled / Completed / Expired = neutral
const statusTone = (status = '') => {
  const s = String(status).toLowerCase();
  if (s === 'approved') return 'success';
  if (s.includes('pend') || s.includes('review')) return 'warning';
  if (s === 'completed' || s === 'expired' || s === 'cancelled') return 'neutral';
  return 'danger'; // Rejected / declined / anything else (matches previous fallback)
};

// When the employee raised the request (raised_at is set for geo-verified punch-in requests; created_at otherwise)
const raisedAt = (req) => req?.raised_at || req?.created_at || null;
const formatRaisedAt = (req) => (raisedAt(req) ? formatISTDateTime(raisedAt(req)) : '—');

function StatusPill({ status }) {
  return <Badge tone={statusTone(status)} dot>{status}</Badge>;
}

function TypePill({ category, children }) {
  return <Badge tone={CATEGORY_META[category]?.tone || 'neutral'}>{children}</Badge>;
}

function ReqAvatar({ name, src, size = 'md' }) {
  const initial = name ? name.charAt(0).toUpperCase() : 'U';
  return (
    <Avatar name={name || 'U'} size={size}>
      {src
        ? <ProtectedAvatar src={src} alt={name || 'Employee'} fallback={initial} className="h-full w-full rounded-full object-cover" />
        : <span aria-hidden="true">{initial}</span>}
    </Avatar>
  );
}

function ReasonBlock({ text }) {
  return (
    <figure className="rounded-lg border border-line bg-subtle px-3.5 py-3">
      <figcaption className="text-xs font-medium text-ink-3">Reason</figcaption>
      <blockquote className="mt-1 break-anywhere text-sm leading-6 text-ink-2">
        &ldquo;{text}&rdquo;
      </blockquote>
    </figure>
  );
}

function MetaItem({ icon, label, children, className }) {
  const Icon = icon;
  return (
    <div className={cn('flex min-w-0 items-center gap-1.5', className)}>
      <dt className="sr-only">{label}</dt>
      {Icon && <Icon size={14} className="shrink-0 text-ink-4" aria-hidden="true" />}
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

function ListSkeleton() {
  return <SkeletonRows rows={4} className="p-5" />;
}

function ErrorNote({ children }) {
  return (
    <p role="alert" className="flex items-start gap-2 rounded-lg border border-danger-200 bg-danger-50 px-3 py-2.5 text-[13px] font-medium text-danger-700">
      <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />{children}
    </p>
  );
}

function DecisionModal({ id, icon, title, subtitle, busy, onClose, children }) {
  const Icon = icon;
  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-end justify-center bg-brand-950/50 sm:items-center sm:p-4"
      onMouseDown={(ev) => { if (ev.target === ev.currentTarget && !busy) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        className="shm-sheet glass-strong flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[24px] sm:max-h-[90vh] sm:max-w-xl sm:rounded-card"
      >
        <span className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-line-strong sm:hidden" aria-hidden="true" />
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-500" aria-hidden="true">
              <Icon size={18} />
            </span>
            <div className="min-w-0">
              <h2 id={`${id}-title`} className="truncate text-base font-medium leading-6 tracking-[-0.01em] text-ink">{title}</h2>
              <p className="mt-0.5 truncate text-[13px] leading-5 text-ink-3">{subtitle}</p>
            </div>
          </div>
          <IconButton icon={X} label="Close" size="sm" onClick={onClose} />
        </div>
        {children}
      </div>
    </div>,
    document.body
  );
}

function ModalWho({ request }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-line bg-subtle p-3">
      <ReqAvatar name={request.employee_name} src={request.avatar_url} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-ink">{request.employee_name}</p>
        <p className="truncate text-xs text-ink-3">{[request.employee_id, request.employee_role].filter(Boolean).join(' · ')}</p>
      </div>
    </div>
  );
}

function ModalFooter({ status, busy, spinning, onCancel }) {
  const approve = status === 'Approved';
  return (
    <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-line bg-subtle px-5 py-3 pb-[max(0.75rem,var(--sab))] sm:flex-row sm:justify-end">
      <Button variant="secondary" onClick={onCancel} className={ACTION_BTN}>Cancel</Button>
      <Button
        type="submit"
        variant={approve ? 'success' : 'danger'}
        disabled={busy}
        loading={spinning}
        icon={approve ? CheckCircle2 : XCircle}
        className={ACTION_BTN}
      >
        Confirm {status}
      </Button>
    </div>
  );
}

function RemarkField({ id, label, value, onChange, placeholder, max = 1000 }) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-[13px] font-medium text-ink-2">{label}</label>
        <span className="text-xs tabular-nums text-ink-3" aria-live="polite">{(value || '').length}/{max}</span>
      </div>
      <textarea
        id={id}
        rows={3}
        maxLength={max}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        className={cn(FIELD.textarea, 'resize-none')}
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

const PAY_TONE = { Paid: 'success', Unpaid: 'danger', Pending: 'neutral' };

function LeaveTypePill({ type }) {
  const tone = type === 'Emergency' ? 'danger' : type === 'Unpaid' ? 'neutral' : 'brand';
  return <Badge tone={tone}>{type === 'Emergency' || type === 'Unpaid' ? type : 'Regular'}</Badge>;
}

function LeaveStatusPills({ req }) {
  const isCancelled = req.status === 'Cancelled';
  return (
    <div className="flex flex-wrap items-center gap-1">
      {isCancelled ? <Badge tone="neutral" dot>Cancelled</Badge> : <StatusPill status={req.status} />}
      {req.pay_status && <Badge tone={PAY_TONE[req.pay_status] || PAY_TONE.Pending} dot>{req.pay_status}</Badge>}
    </div>
  );
}

function BalanceStat({ label, value, tone = 'text-ink' }) {
  return (
    <div className="bg-surface px-3 py-2.5">
      <p className="text-xs font-medium text-ink-3">{label}</p>
      <p className={`mt-1 font-serif text-xl font-normal leading-none tabular-nums ${tone}`}>{value ?? '—'}</p>
    </div>
  );
}

function BalanceGrid({ summary }) {
  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-4">
      <BalanceStat label="Available" value={summary?.available} tone="text-brand-500" />
      <BalanceStat label="Carried fwd" value={summary?.carriedForward} />
      <BalanceStat label="Paid used" value={summary?.paidUsed} />
      <BalanceStat label="Unpaid days" value={summary?.unpaidDays} tone="text-danger-600" />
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
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5">
        {request && <ModalWho request={request} />}
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-[13px] text-ink-3">
            <Spinner size={16} label="Loading history" /> Loading history...
          </div>
        ) : error ? (
          <ErrorNote>{error}</ErrorNote>
        ) : (
          <>
            <BalanceGrid summary={d.summary} />
            {d.summary?.emergency && (
              <p className="text-xs text-ink-3">
                Emergency leaves: {d.summary.emergency.total ?? 0} total · {d.summary.emergency.approved ?? 0} paid · {d.summary.emergency.rejected ?? 0} unpaid · {d.summary.emergency.pending ?? 0} pending
              </p>
            )}

            <section>
              <h3 className={SECTION_H}>Allocation history</h3>
              {(d.allocations || []).length === 0 ? <p className="text-[13px] text-ink-3">No allocations yet.</p> : (
                <ul className="divide-y divide-line rounded-lg border border-line">
                  {d.allocations.map((a, i) => (
                    <li key={`${a.alloc_month}-${i}`} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-[13px]">
                      <span className="font-mono text-ink">{a.alloc_month}</span>
                      <span className="text-ink-2">+{a.days} day(s){Number(a.carried_in) ? ` · carried in ${a.carried_in}` : ''}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section>
              <h3 className={SECTION_H}>Ledger</h3>
              {(d.ledger || []).length === 0 ? <p className="text-[13px] text-ink-3">No ledger entries.</p> : (
                <ul className="divide-y divide-line rounded-lg border border-line">
                  {d.ledger.map((l) => {
                    const n = Number(l.days);
                    return (
                      <li key={l.id} className="flex items-start justify-between gap-3 px-3.5 py-2.5 text-[13px]">
                        <div className="min-w-0">
                          <p className="font-semibold text-ink">{LEDGER_LABEL[l.txn_type] || l.txn_type}</p>
                          <p className="break-anywhere text-xs text-ink-3">{l.description || '—'}</p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className={`font-mono font-semibold tabular-nums ${n > 0 ? 'text-success-600' : n < 0 ? 'text-danger-600' : 'text-ink-3'}`}>{n > 0 ? `+${n}` : n}</p>
                          <p className="text-xs text-ink-3">{formatISTDate(l.txn_date || l.created_at)}</p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section>
              <h3 className={SECTION_H}>Leave applications</h3>
              {(d.history || []).length === 0 ? <p className="text-[13px] text-ink-3">No leave applications.</p> : (
                <ul className="divide-y divide-line rounded-lg border border-line">
                  {d.history.map((h) => (
                    <li key={h.id} className="space-y-1.5 px-3.5 py-2.5 text-[13px]">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <LeaveTypePill type={h.leave_type} />
                        <LeaveStatusPills req={h} />
                        <span className="ml-auto font-medium tabular-nums text-ink-2">{leaveDays(h) ?? '—'} day(s)</span>
                      </div>
                      <p className="text-ink-2">{formatISTDate(h.final_from_date || h.requested_from_date)} → {formatISTDate(h.final_to_date || h.requested_to_date)}</p>
                      {h.reason && <p className="truncate text-xs text-ink-3" title={h.reason}>{h.reason}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
      <div className="flex shrink-0 justify-end border-t border-line bg-subtle px-5 py-3 pb-[max(0.75rem,var(--sab))]">
        <Button variant="secondary" onClick={onClose} className={ACTION_BTN}>Close</Button>
      </div>
    </DecisionModal>
  );
}

function LeaveRowActions({ req, canDecide, busy, onReview, onCancel, onHistory }) {
  const cancellable = req.status === 'Pending' || req.status === 'Approved';
  return (
    <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2 md:flex md:flex-wrap md:items-center md:justify-end md:gap-1.5 [&>button]:max-md:h-11 [&>button]:max-md:w-full">
      {req.status === 'Pending' && (canDecide ? (
        <Button size="xs" icon={ShieldCheck} disabled={busy} onClick={() => onReview(req)}>Review</Button>
      ) : (
        <Badge tone="warning" icon={Clock}>Super Admin review</Badge>
      ))}
      {cancellable && canDecide && (
        <Button size="xs" variant="danger-soft" icon={Ban} disabled={busy} onClick={() => onCancel(req)}>Cancel leave</Button>
      )}
      <Button size="xs" variant="secondary" icon={History} onClick={() => onHistory(req)}>History</Button>
    </div>
  );
}

function LeaveTable({ rows, renderPerson, actionProps }) {
  const dates = (r) => [formatISTDate(r.final_from_date || r.requested_from_date), formatISTDate(r.final_to_date || r.requested_to_date)];
  return (
    <>
      <div className="hidden md:block">
        <Table caption="Leave requests" scroll>
          <THead>
            <tr>
              <TH>Employee</TH>
              <TH>Leave type</TH>
              <TH>From</TH>
              <TH>To</TH>
              <TH numeric>Days</TH>
              <TH>Reason</TH>
              <TH>Status</TH>
              <TH className="text-right"><span className="sr-only">Actions</span></TH>
            </tr>
          </THead>
          <tbody>
            {rows.map((req) => {
              const [f, t] = dates(req);
              return (
                <TR key={req.id}>
                  <TD>{renderPerson(req)}</TD>
                  <TD><LeaveTypePill type={req.leave_type} /></TD>
                  <TD className="whitespace-nowrap tabular-nums">{f}</TD>
                  <TD className="whitespace-nowrap tabular-nums">{t}</TD>
                  <TD numeric className="font-semibold text-ink">{leaveDays(req) ?? '—'}</TD>
                  <TD className="max-w-[220px]"><p className="truncate text-ink-3" title={req.reason}>{req.reason}</p></TD>
                  <TD><LeaveStatusPills req={req} /></TD>
                  <TD><RowActions><LeaveRowActions req={req} {...actionProps(req)} /></RowActions></TD>
                </TR>
              );
            })}
          </tbody>
        </Table>
      </div>
      <ul className="divide-y divide-line md:hidden">
        {rows.map((req) => {
          const [f, t] = dates(req);
          return (
            <li key={req.id} className="space-y-2.5 px-5 py-4">
              <div className="flex items-start justify-between gap-3">
                {renderPerson(req)}
                <LeaveTypePill type={req.leave_type} />
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-ink-2">
                <span className="inline-flex items-center gap-1.5"><CalendarDays size={14} className="text-ink-4" aria-hidden="true" />{f} → {t}</span>
                <span className="font-semibold">{leaveDays(req) ?? '—'} day(s)</span>
              </div>
              <LeaveStatusPills req={req} />
              {req.reason && <p className="break-anywhere text-[13px] text-ink-3">&ldquo;{req.reason}&rdquo;</p>}
              {req.hr_remark && <p className="break-anywhere text-xs text-ink-3"><span className="font-medium text-ink-2">Remark:</span> {req.hr_remark}</p>}
              <LeaveRowActions req={req} {...actionProps(req)} />
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** Phones: request categories as a 2×2 grid of large tap targets (no sideways scrolling). */
function CategoryGrid({ options, value, onChange, label }) {
  const onKey = (e, i) => {
    const step = { ArrowRight: 1, ArrowDown: 2, ArrowLeft: -1, ArrowUp: -2 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = options[(i + step + options.length) % options.length];
    onChange(next.value);
    e.currentTarget.parentElement?.querySelectorAll('[role="radio"]')[options.indexOf(next)]?.focus();
  };
  return (
    <div role="radiogroup" aria-label={label} className="grid grid-cols-2 gap-2">
      {options.map((o, i) => {
        const on = o.value === value;
        const Icon = o.icon;
        const odd = options.length % 2 === 1 && i === options.length - 1;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => onKey(e, i)}
            className={cn(
              'flex min-w-0 cursor-pointer flex-col gap-1.5 rounded-control border p-2.5 text-left transition-colors duration-150',
              FOCUS,
              odd && 'col-span-2',
              on ? 'border-brand-200 bg-brand-50 text-brand-700 shadow-[0_1px_3px_rgba(7,31,68,0.08)]' : 'border-line bg-surface text-ink-2 hover:bg-subtle'
            )}
          >
            <span className="flex w-full items-center justify-between gap-2">
              <span className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-lg', on ? 'bg-surface text-brand-500' : 'bg-subtle text-ink-3')} aria-hidden="true">
                <Icon size={15} />
              </span>
              <span
                className={cn('shrink-0 rounded-full px-1.5 text-[11px] font-semibold tabular-nums', o.count > 0 ? 'bg-warning-50 text-warning-700' : on ? 'bg-surface text-brand-600' : 'bg-subtle text-ink-3')}
                aria-label={`${o.count} pending`}
              >
                {o.count}
              </span>
            </span>
            <span className="w-full break-words text-[13px] font-semibold leading-[18px]">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export default function AdminRequests() {
  const { user } = useAuth();
  const location = useLocation();

  const isAdmin = user?.role === 'Admin';

  // Category: 'attendance' (Late Punch / Early Check-out - Admin & HR) | 'leave' (Leave Requests - Admin & HR) | 'field' (Field Visit Requests - Admin Only)
  const resolveInitialCategory = () => {
    try {
      const params = new URLSearchParams(location.search);
      const cat = (params.get('tab') || params.get('category') || location.state?.category || location.state?.tab || '').toLowerCase();
      if (cat === 'leave' || cat === 'leaves' || cat === 'leave-requests' || cat === 'leave_requests') return 'leave';
      if (cat === 'field' || cat === 'field-visit' || cat === 'field_visit' || cat === 'fieldvisit' || cat === 'field-requests') return 'field';
      if (cat === 'attendance' || cat === 'attendance-requests' || cat === 'attendance_requests') return 'attendance';
      if (cat === 'device' || cat === 'device-binding' || cat === 'rebinding') return 'device';
    } catch { /* best-effort; failure is non-fatal */ }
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
    } else if (cat === 'device' || cat === 'device-binding' || cat === 'rebinding') {
      setRequestCategory('device');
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

  // Device binding (rebinding) requests - Admin & HR
  const [rebindRequests, setRebindRequests] = useState([]);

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

  useRealtimeEvent('security:alerts_updated', () => { fetchRebindRequests(); }, []);
  useRealtimeEvent('security:lockout_resolved', () => { fetchRebindRequests(); }, []);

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
        } catch { /* best-effort; failure is non-fatal */ }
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
      fetchPastLeaveRequests(),
      fetchRebindRequests()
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

  const fetchRebindRequests = async () => {
    try {
      const data = await api.get('/security/rebinding-requests');
      setRebindRequests(data.rebindingRequests || []);
    } catch (err) {
      console.warn('Error fetching device binding requests:', err.message);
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
      notify.success(`Attendance request ${status.toLowerCase()}`, request.employee_name);
      setAttModal({ ...attModal, isOpen: false, request: null });

      fetchActiveAttRequests();
      fetchPastAttRequests();
      refreshAttentionCounts();
    } catch (err) {
      showFeedback('error', err.message || 'Failed to update attendance request decision');
      notify.error('Couldn’t save the decision', err.message);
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
      notify.success('Leave cancelled', req.employee_name);
      setCancelDialog({ isOpen: false, request: null, remark: '', error: '' });
      fetchActiveLeaveRequests();
      fetchPastLeaveRequests();
      refreshAttentionCounts();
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
      notify.success('Monthly allocation complete');
    } catch (err) {
      showFeedback('error', err.message || 'Failed to run monthly allocation');
      notify.error('Allocation failed', err.message);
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
      notify.success(`Leave ${status.toLowerCase()}`, request.employee_name);
      setLeaveModal({ ...leaveModal, isOpen: false, request: null });

      fetchActiveLeaveRequests();
      fetchPastLeaveRequests();
      refreshAttentionCounts();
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
      notify.success(`Field visit ${status.toLowerCase()}`, request.employee_name);
      setFieldModal({ ...fieldModal, isOpen: false, request: null });

      fetchActiveFieldRequests();
      fetchPastFieldRequests();
      refreshAttentionCounts();
    } catch (err) {
      showFeedback('error', err.message || 'Failed to update field visit decision');
      notify.error('Couldn’t save the decision', err.message);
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
    field: activeFieldRequests.length,
    device: rebindRequests.filter((r) => r.status === 'Pending').length
  };
  const pastCounts = {
    attendance: pastAttRequests.length,
    leave: pastLeaveRequests.length,
    field: pastFieldRequests.length,
    device: rebindRequests.filter((r) => r.status !== 'Pending').length
  };
  const categoryKeys = isAdmin ? ['attendance', 'leave', 'field', 'device'] : ['attendance', 'leave', 'device'];
  const meta = CATEGORY_META[requestCategory] || CATEGORY_META.attendance;
  const categoryOptions = categoryKeys.map((key) => ({
    value: key,
    label: CATEGORY_META[key].label,
    icon: CATEGORY_META[key].icon,
    count: pendingCounts[key]
  }));
  const totalPending = pendingCounts.attendance + pendingCounts.leave + (isAdmin ? pendingCounts.field : 0) + pendingCounts.device;
  const historyScope = dateFilter === 'date' && specificDate ? formatISTDate(specificDate) : DATE_FILTER_LABEL[dateFilter];

  const statCards = [
    { label: 'Pending attendance', value: pendingCounts.attendance, note: 'Late punch-in / early check-out', icon: Clock, tone: 'warning', share: true },
    { label: 'Pending leave', value: pendingCounts.leave, note: 'Awaiting HR / Admin review', icon: CalendarDays, tone: 'brand', share: true },
    isAdmin
      ? { label: 'Pending field visits', value: pendingCounts.field, note: 'Admin-only approvals', icon: MapPin, tone: 'navy', share: true }
      : { label: 'Total pending', value: totalPending, note: 'Across your review queues', icon: Inbox, tone: 'neutral' },
    { label: `${meta.label} decided`, value: pastCounts[requestCategory] ?? 0, note: `History · ${historyScope}`, icon: History, tone: 'success' }
  ];

  const renderHistoryToolbar = (onEnter, placeholder) => (
    <div className="flex flex-col gap-2 border-b border-line px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="relative w-full sm:max-w-sm">
        <label htmlFor="req-history-search" className="sr-only">Search decision history</label>
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-4" aria-hidden="true" />
        <input
          id="req-history-search"
          type="text"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && onEnter()}
          placeholder={placeholder}
          className={cn(FIELD.input, 'pl-9 max-sm:h-11')}
        />
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <label htmlFor="req-history-range" className="sr-only">Date range</label>
        <select
          id="req-history-range"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
          className={cn(FIELD.select, 'max-sm:h-11 sm:w-auto')}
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
              className={cn(FIELD.input, 'cursor-pointer max-sm:h-11 sm:w-auto')}
            />
          </>
        )}
      </div>
    </div>
  );

  const renderPersonCell = (req) => (
    <div className="flex min-w-0 items-center gap-2.5">
      <ReqAvatar name={req.employee_name} src={req.avatar_url} size="sm" />
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-ink">{req.employee_name}</p>
        <p className="truncate font-mono text-xs text-ink-3">{req.employee_id}</p>
      </div>
    </div>
  );

  const renderCardHead = (req, category, pillLabel) => (
    <div className="min-w-0">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <h3 className="truncate text-sm font-semibold text-ink">{req.employee_name}</h3>
        <TypePill category={category}>{pillLabel}</TypePill>
      </div>
      <p className="mt-0.5 truncate text-xs text-ink-3">
        <span className="font-mono">{req.employee_id}</span> · {req.employee_role}
      </p>
    </div>
  );

  const rowClass = 'flex flex-col gap-3 px-5 py-4 transition-colors hover:bg-subtle/60 lg:flex-row lg:items-center lg:justify-between lg:gap-6';
  const actionRow = 'grid shrink-0 grid-cols-1 min-[420px]:grid-cols-2 gap-2 pl-0 sm:flex sm:items-center sm:justify-end sm:pl-[52px] lg:pl-0 [&>.shm-full]:col-span-2';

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
    <div className="flex flex-col gap-6">

      {/* ================= Page header ================= */}
      <PageHeader
        eyebrow="Approvals queue"
        title="Requests"
        description={`Review attendance exceptions (late punch-in / early check-out), leave requests${isAdmin ? ', field visits' : ''} and device binding.`}
        meta={
          !loading && (
            <Badge tone={totalPending > 0 ? 'warning' : 'success'} dot>
              {totalPending > 0 ? `${totalPending} awaiting decision` : 'All caught up'}
            </Badge>
          )
        }
        actions={
          <Button variant="secondary" icon={RefreshCw} onClick={fetchAllData} disabled={loading} loading={loading} className="max-sm:h-11 max-sm:w-full">
            Refresh queue
          </Button>
        }
        tabs={
          <>
            <div className="sm:hidden">
              <CategoryGrid label="Request category" value={requestCategory} onChange={(key) => setRequestCategory(key)} options={categoryOptions} />
            </div>
            <div className="shm-no-scrollbar -mx-1 overflow-x-auto px-1 max-sm:hidden">
              <Segmented label="Request category" value={requestCategory} onChange={(key) => setRequestCategory(key)} options={categoryOptions} />
            </div>
          </>
        }
      />

      {/* ================= Summary cards ================= */}
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4" aria-label="Requests summary">
        {statCards.map((c) => (
          <StatCard key={c.label} label={c.label} value={c.value} icon={c.icon} tone={c.tone} hint={c.note} loading={loading}
            chart={c.share && totalPending > 0 ? <Meter value={c.value} max={totalPending} tone={c.tone === 'neutral' ? 'brand' : c.tone} label={`${c.label}: share of all pending requests`} /> : null} />
        ))}
      </section>

      {/* ================= Feedback ================= */}
      {feedback.text && (
        <div role="status" className={cn('flex items-start gap-3 rounded-card border px-4 py-3 text-[13px] font-medium leading-5', feedback.type === 'error' ? 'border-danger-200 bg-danger-50 text-danger-700' : 'border-success-200 bg-success-50 text-success-700')}>
          {feedback.type === 'error'
            ? <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            : <CheckCircle2 size={16} className="mt-0.5 shrink-0" aria-hidden="true" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* ================= Requests card ================= */}
      <Card className="overflow-hidden">

        {/* Header + Active / Past */}
        <CardHeader
          icon={meta.icon}
          title={meta.title}
          description={meta.subtitle}
          className="max-sm:[&>div:last-child]:w-full"
          actions={
            <div className="max-w-full max-sm:w-full">
              <Segmented
                size="sm"
                label="Request status"
                value={activeTab}
                onChange={(v) => setActiveTab(v)}
                className="max-sm:flex max-sm:w-full max-sm:[&>button]:flex-1"
                options={[
                  { value: 'active', label: <><span className="sm:hidden">Pending</span><span className="max-sm:hidden">Pending approvals</span></>, icon: Hourglass, count: pendingCounts[requestCategory] ?? 0 },
                  { value: 'past', label: <><span className="sm:hidden">History</span><span className="max-sm:hidden">Decision history</span></>, icon: History }
                ]}
              />
            </div>
          }
        />

        {/* ========================================================================= */}
        {/* 1. ATTENDANCE REQUESTS VIEW */}
        {/* ========================================================================= */}
        {requestCategory === 'attendance' && (
          activeTab === 'active' ? (
            activeAttRequests.length === 0 ? (
              loading ? <ListSkeleton /> : (
                <EmptyState
                  icon={CheckCircle2}
                  title="All caught up"
                  description="There are no pending Late Punch-In or Early Check-Out requests awaiting Admin/HR review."
                />
              )
            ) : (
              <ul className="divide-y divide-line">
                {activeAttRequests.map((req) => {
                  const isOwnerHR = req.employee_role === 'HR';
                  const isSelf = req.user_id === user?.id;
                  // Admin can approve all except self; HR can only approve Staff/Intern/Accountant (not HR, not self)
                  const canApprove = isAdmin ? !isSelf : (user?.role === 'HR' && !isOwnerHR && !isSelf);

                  return (
                    <li key={req.id} className={rowClass}>
                      <article className="flex min-w-0 flex-1 items-start gap-3">
                        <ReqAvatar name={req.employee_name} src={req.avatar_url} />
                        <div className="min-w-0 flex-1 space-y-2">
                          {renderCardHead(req, 'attendance', req.type)}
                          <dl className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] tabular-nums text-ink-2">
                            <MetaItem icon={CalendarDays} label="Requested date">{formatISTDate(req.date)}</MetaItem>
                            <MetaItem icon={Clock} label="Requested time"><span className="font-mono">{req.requested_time}</span></MetaItem>
                            {raisedAt(req) && (
                              <MetaItem icon={CalendarClock} label="Raised at">Raised {formatRaisedAt(req)}</MetaItem>
                            )}
                          </dl>
                          <p className="break-anywhere text-[13px] leading-5 text-ink-3">&ldquo;{req.reason}&rdquo;</p>
                        </div>
                      </article>

                      <div className={actionRow}>
                        {canApprove ? (
                          <>
                            <Button
                              size="sm"
                              variant="danger-soft"
                              icon={XCircle}
                              onClick={() => openAttDecisionModal(req, 'Rejected')}
                              disabled={actionLoadingId === req.id}
                              className={ACTION_BTN}
                            >
                              Reject
                            </Button>
                            <Button
                              size="sm"
                              variant="success"
                              icon={CheckCircle2}
                              onClick={() => openAttDecisionModal(req, 'Approved')}
                              disabled={actionLoadingId === req.id}
                              className={ACTION_BTN}
                            >
                              Approve request
                            </Button>
                          </>
                        ) : (
                          <span className="shm-full inline-flex items-center gap-1.5 text-[13px] text-ink-3">
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-warning-600" aria-hidden="true" />
                            {isOwnerHR ? 'Admin Approval Required' : 'Self-Approval Forbidden'}
                          </span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )
          ) : (
            <>
              {renderHistoryToolbar(fetchPastAttRequests, 'Search by name or ID...')}
              {pastAttRequests.length === 0 ? (
                loading ? <ListSkeleton /> : (
                  <EmptyState icon={History} title="No past attendance decisions found" description="Try a different search or date range." />
                )
              ) : (
                <>
                  {/* Desktop table */}
                  <div className="hidden md:block">
                    <Table caption="Attendance decision history" scroll>
                      <THead>
                        <tr>
                          <TH>Employee</TH>
                          <TH>Type</TH>
                          <TH>Requested time</TH>
                          <TH>Raised at</TH>
                          <TH>Reason</TH>
                          <TH>Status</TH>
                          <TH>Decision note</TH>
                        </tr>
                      </THead>
                      <tbody>
                        {pastAttRequests.map((req) => (
                          <TR key={req.id}>
                            <TD>{renderPersonCell(req)}</TD>
                            <TD><TypePill category="attendance">{req.type}</TypePill></TD>
                            <TD className="whitespace-nowrap tabular-nums">
                              {formatISTDate(req.date)} <span className="font-mono text-ink-3">({req.requested_time})</span>
                            </TD>
                            <TD className="whitespace-nowrap tabular-nums text-ink-2">{formatRaisedAt(req)}</TD>
                            <TD className="max-w-xs"><p className="truncate text-ink-3" title={req.reason}>{req.reason}</p></TD>
                            <TD><StatusPill status={req.status} /></TD>
                            <TD className="max-w-xs text-[13px] text-ink-3">{req.admin_remarks || '—'}</TD>
                          </TR>
                        ))}
                      </tbody>
                    </Table>
                  </div>
                  {/* Mobile rows */}
                  <ul className="divide-y divide-line md:hidden">
                    {pastAttRequests.map((req) => (
                      <li key={req.id} className="space-y-2.5 px-5 py-4">
                        <div className="flex items-start justify-between gap-3">
                          {renderPersonCell(req)}
                          <StatusPill status={req.status} />
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[13px] text-ink-2">
                          <TypePill category="attendance">{req.type}</TypePill>
                          <span>{formatISTDate(req.date)} <span className="font-mono text-ink-3">({req.requested_time})</span></span>
                        </div>
                        <p className="text-xs tabular-nums text-ink-3"><span className="font-medium text-ink-2">Raised:</span> {formatRaisedAt(req)}</p>
                        <p className="break-anywhere text-[13px] text-ink-3">&ldquo;{req.reason}&rdquo;</p>
                        <p className="break-anywhere text-xs text-ink-3"><span className="font-medium text-ink-2">Note:</span> {req.admin_remarks || '—'}</p>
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
            <div className="flex flex-col gap-2 border-b border-line bg-subtle/60 px-5 py-3 lg:flex-row lg:flex-wrap lg:items-center">
              <span className="hidden items-center gap-1.5 text-[13px] font-medium text-ink-3 lg:inline-flex"><Filter size={13} aria-hidden="true" />Filters</span>
              <div className="relative w-full lg:w-56">
                <Search size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-4" aria-hidden="true" />
                <input type="search" aria-label="Filter by employee" placeholder="Employee name or ID" value={lf.search} onChange={setLf('search')} className={cn(FIELD.input, 'pl-8 max-sm:h-11')} />
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:flex">
                <select aria-label="Department" value={lf.role} onChange={setLf('role')} className={cn(FIELD.select, 'min-w-0 max-sm:h-11 lg:w-auto')}>
                  <option value="">All departments</option>
                  {['Staff', 'Intern', 'Accountant', 'HR'].map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
                <input type="text" aria-label="Designation" placeholder="Designation" value={lf.designation} onChange={setLf('designation')} className={cn(FIELD.input, 'min-w-0 max-sm:h-11 lg:w-36')} />
                <select aria-label="Leave type" value={lf.type} onChange={setLf('type')} className={cn(FIELD.select, 'min-w-0 max-sm:h-11 lg:w-auto')}>
                  <option value="">All types</option>
                  <option value="Regular">Regular</option>
                  <option value="Emergency">Emergency</option>
                  <option value="Unpaid">Unpaid</option>
                </select>
                <select aria-label="Status" value={lf.status} onChange={setLf('status')} className={cn(FIELD.select, 'min-w-0 max-sm:h-11 lg:w-auto')}>
                  <option value="">All statuses</option>
                  {(activeTab === 'active' ? ['Pending'] : ['Approved', 'Rejected', 'Cancelled']).map((st) => <option key={st} value={st}>{st}</option>)}
                </select>
              </div>
              <div className="flex flex-wrap items-center gap-2 lg:ml-auto">
                {leaveFiltersOn && (
                  <Button variant="ghost" size="sm" icon={X} onClick={() => setLeaveFilters({ search: '', role: '', designation: '', type: '', status: '' })}>
                    Clear filters
                  </Button>
                )}
                {isAdmin && (
                  <Button variant="secondary" size="sm" icon={CalendarClock} onClick={handleRunAllocation} disabled={allocRunning} loading={allocRunning}>
                    Run monthly allocation
                  </Button>
                )}
              </div>
            </div>
            {leaveRows.length === 0 ? (
              loading ? <ListSkeleton /> : (
                leaveSource.length === 0 ? (
                  activeTab === 'active'
                    ? <EmptyState icon={CheckCircle2} title="All caught up" description="There are no pending Leave Requests awaiting HR/Admin review." />
                    : <EmptyState icon={History} title="No past leave decisions found" description="Try a different search or date range." />
                ) : <EmptyState icon={Filter} title="No leave requests match these filters" description="Adjust or clear the filters to see more." />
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
              loading ? <ListSkeleton /> : (
                <EmptyState
                  icon={CheckCircle2}
                  title="Queue cleared"
                  description="There are no pending Field Visit attendance requests awaiting review."
                />
              )
            ) : (
              <ul className="divide-y divide-line">
                {activeFieldRequests.map((req) => {
                  const latNum = parseFloat(req.latitude) || 0;
                  const lngNum = parseFloat(req.longitude) || 0;
                  const mapUrl = `https://www.google.com/maps?q=${latNum},${lngNum}`;

                  return (
                    <li key={req.id} className={rowClass}>
                      <article className="flex min-w-0 flex-1 items-start gap-3">
                        <ReqAvatar name={req.employee_name} src={req.avatar_url} />
                        <div className="min-w-0 flex-1 space-y-2">
                          {renderCardHead(req, 'field', 'Field Visit')}
                          <dl className="space-y-1 text-[13px]">
                            <div className="min-w-0">
                              <dt className="sr-only">Client / destination</dt>
                              <dd className="break-anywhere font-semibold text-ink">{req.client_name}</dd>
                            </div>
                            {req.client_details && (
                              <div className="min-w-0">
                                <dt className="sr-only">Client details</dt>
                                <dd className="break-anywhere text-ink-2">{req.client_details}</dd>
                              </div>
                            )}
                            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                              <dt className="sr-only">Captured location</dt>
                              <dd className="inline-flex items-center gap-1.5 font-mono text-xs text-ink-2">
                                <MapPin size={14} className="shrink-0 text-ink-4" aria-hidden="true" />
                                [{latNum.toFixed(5)}, {lngNum.toFixed(5)}]
                                {req.location_accuracy && (
                                  <span className="font-sans text-xs text-ink-3">
                                    (±{Math.round(req.location_accuracy)}m)
                                  </span>
                                )}
                              </dd>
                              <dd>
                                <a href={mapUrl} target="_blank" rel="noopener noreferrer" className={`${LINK} text-xs`}>
                                  <span>Open Maps</span>
                                  <ExternalLink size={12} aria-hidden="true" />
                                  <span className="sr-only">(opens in a new tab)</span>
                                </a>
                              </dd>
                            </div>
                            {raisedAt(req) && (
                              <div className="flex min-w-0 items-center gap-1.5 tabular-nums text-ink-2">
                                <dt className="sr-only">Raised at</dt>
                                <dd className="inline-flex items-center gap-1.5">
                                  <CalendarClock size={14} className="shrink-0 text-ink-4" aria-hidden="true" />
                                  Raised {formatRaisedAt(req)}
                                </dd>
                              </div>
                            )}
                          </dl>
                          <p className="break-anywhere text-[13px] leading-5 text-ink-3">&ldquo;{req.reason}&rdquo;</p>
                        </div>
                      </article>

                      <div className={actionRow}>
                        <Button
                          size="sm"
                          variant="danger-soft"
                          icon={XCircle}
                          onClick={() => openFieldDecisionModal(req, 'Rejected')}
                          disabled={actionLoadingId === req.id}
                          className={ACTION_BTN}
                        >
                          Reject
                        </Button>
                        <Button
                          size="sm"
                          variant="success"
                          icon={CheckCircle2}
                          onClick={() => openFieldDecisionModal(req, 'Approved')}
                          disabled={actionLoadingId === req.id}
                          className={ACTION_BTN}
                        >
                          Approve field visit
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )
          ) : (
            <>
              {renderHistoryToolbar(fetchPastFieldRequests, 'Search by employee or client...')}
              {pastFieldRequests.length === 0 ? (
                loading ? <ListSkeleton /> : (
                  <EmptyState icon={History} title="No past field visit decisions found" description="Try a different search or date range." />
                )
              ) : (
                <>
                  <div className="hidden md:block">
                    <Table caption="Field visit decision history" scroll>
                      <THead>
                        <tr>
                          <TH>Employee</TH>
                          <TH>Client / destination</TH>
                          <TH>Date</TH>
                          <TH>Raised at</TH>
                          <TH>Reason</TH>
                          <TH>Location</TH>
                          <TH>Status</TH>
                          <TH>Review remarks</TH>
                        </tr>
                      </THead>
                      <tbody>
                        {pastFieldRequests.map((req) => (
                          <TR key={req.id}>
                            <TD>{renderPersonCell(req)}</TD>
                            <TD className="max-w-[220px]">
                              <p className="truncate font-semibold text-ink">{req.client_name}</p>
                              {req.client_details && <p className="truncate text-xs text-ink-3" title={req.client_details}>{req.client_details}</p>}
                            </TD>
                            <TD className="whitespace-nowrap tabular-nums">{formatISTDate(req.date)}</TD>
                            <TD className="whitespace-nowrap tabular-nums text-ink-2">{formatRaisedAt(req)}</TD>
                            <TD className="max-w-xs"><p className="truncate text-ink-3" title={req.reason}>{req.reason}</p></TD>
                            <TD className="whitespace-nowrap">
                              <a
                                href={`https://www.google.com/maps?q=${req.latitude},${req.longitude}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={`${LINK} font-mono text-xs`}
                              >
                                <span>[{parseFloat(req.latitude).toFixed(4)}, {parseFloat(req.longitude).toFixed(4)}]</span>
                                <ExternalLink size={11} aria-hidden="true" />
                                <span className="sr-only">(opens in a new tab)</span>
                              </a>
                            </TD>
                            <TD><StatusPill status={req.status} /></TD>
                            <TD className="max-w-xs text-[13px] text-ink-3">{req.admin_remarks || '—'}</TD>
                          </TR>
                        ))}
                      </tbody>
                    </Table>
                  </div>
                  <ul className="divide-y divide-line md:hidden">
                    {pastFieldRequests.map((req) => (
                      <li key={req.id} className="space-y-2.5 px-5 py-4">
                        <div className="flex items-start justify-between gap-3">
                          {renderPersonCell(req)}
                          <StatusPill status={req.status} />
                        </div>
                        <div className="text-[13px] text-ink-2">
                          <p className="break-anywhere font-semibold text-ink">{req.client_name} <span className="font-normal text-ink-3">· {formatISTDate(req.date)}</span></p>
                          {req.client_details && <p className="break-anywhere text-xs text-ink-3">{req.client_details}</p>}
                        </div>
                        <p className="text-xs tabular-nums text-ink-3"><span className="font-medium text-ink-2">Raised:</span> {formatRaisedAt(req)}</p>
                        <p className="break-anywhere text-[13px] text-ink-3">&ldquo;{req.reason}&rdquo;</p>
                        <a
                          href={`https://www.google.com/maps?q=${req.latitude},${req.longitude}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`${LINK} font-mono text-xs`}
                        >
                          <MapPin size={12} aria-hidden="true" />
                          <span>[{parseFloat(req.latitude).toFixed(4)}, {parseFloat(req.longitude).toFixed(4)}]</span>
                          <ExternalLink size={11} aria-hidden="true" />
                          <span className="sr-only">(opens in a new tab)</span>
                        </a>
                        <p className="break-anywhere text-xs text-ink-3"><span className="font-medium text-ink-2">Remarks:</span> {req.admin_remarks || '—'}</p>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </>
          )
        )}

        {/* 4. DEVICE BINDING REQUESTS VIEW (Admin & HR) */}
        {requestCategory === 'device' && (
          <DeviceBindingRequests
            requests={rebindRequests}
            loading={loading}
            tab={activeTab}
            currentUserId={user?.id}
            onChanged={fetchRebindRequests}
          />
        )}
      </Card>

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
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5">
              <ModalWho request={attModal.request} />
              <DescriptionList
                columns={2}
                className="grid-cols-2"
                items={[
                  { label: 'Request type', value: attModal.request.type },
                  { label: 'Requested time', value: <span className="font-mono">{attModal.request.requested_time}</span> },
                  { label: 'Raised at', value: <span className="tabular-nums">{formatRaisedAt(attModal.request)}</span> },
                  { label: 'Decision', value: <StatusPill status={attModal.status} /> }
                ]}
              />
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
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5">
              <ModalWho request={leaveModal.request} />
              <DescriptionList
                columns={3}
                className="grid-cols-2"
                items={[
                  { label: 'Leave type', value: <LeaveTypePill type={leaveModal.request.leave_type} /> },
                  { label: 'Requested dates', value: `${formatISTDate(leaveModal.request.requested_from_date)} → ${formatISTDate(leaveModal.request.requested_to_date)}` },
                  { label: 'Days', value: `${reviewDays ?? '—'} day(s)` }
                ]}
              />
              <ReasonBlock text={leaveModal.request.reason} />

              <section aria-label="Leave balance" className="space-y-2.5">
                <p className={SECTION_H}>Current balance</p>
                {leaveInfo.loading ? (
                  <p className="flex items-center gap-2 text-[13px] text-ink-3"><Spinner size={14} label="Loading balance" />Loading balance...</p>
                ) : leaveInfo.error ? (
                  <p className="text-[13px] font-medium text-danger-700">{leaveInfo.error}</p>
                ) : (
                  <>
                    <BalanceGrid summary={infoSummary} />
                    {(leaveModal.request.leave_type || 'Regular') === 'Regular' && infoSummary && (
                      exceedsBalance ? (
                        <p className="flex items-start gap-1.5 text-[13px] font-medium text-danger-700"><AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />Approval would exceed balance: {reviewDays} day(s) requested, {infoSummary.available} available.</p>
                      ) : (
                        <p className="flex items-start gap-1.5 text-[13px] font-medium text-success-700"><CheckCircle2 size={15} className="mt-0.5 shrink-0" aria-hidden="true" />Within balance: {reviewDays ?? '—'} day(s) requested, {infoSummary.available} available.</p>
                      )
                    )}
                  </>
                )}
              </section>

              {leaveModal.request.leave_type === 'Unpaid' && (
                <p role="note" className="flex items-start gap-2.5 rounded-lg border border-line bg-subtle px-3.5 py-3 text-[13px] font-medium leading-5 text-ink-2">
                  <AlertTriangle size={16} className="mt-0.5 shrink-0 text-ink-3" aria-hidden="true" />
                  Unpaid leave: approving records these days as Unpaid Leave (UL). The paid balance is not touched.
                </p>
              )}
              {leaveModal.request.leave_type === 'Emergency' && (
                <p role="note" className="flex items-start gap-2.5 rounded-lg border border-warning-200 bg-warning-50 px-3.5 py-3 text-[13px] font-medium leading-5 text-warning-700">
                  <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                  Approval makes this Paid Emergency Leave. Rejecting means any day the employee is absent is Unpaid.
                </p>
              )}

              <div>
                <p className={FIELD.label}>Decision</p>
                <div role="radiogroup" aria-label="Decision" className="grid grid-cols-2 gap-0.5 rounded-control bg-muted p-0.5 text-[13px]">
                  {['Approved', 'Rejected'].map((st) => {
                    const on = leaveModal.status === st;
                    return (
                      <button key={st} type="button" role="radio" aria-checked={on} onClick={() => setLeaveDecisionStatus(st)}
                        className={`inline-flex h-11 cursor-pointer sm:h-9 items-center justify-center gap-1.5 rounded-[6px] font-medium transition-colors ${FOCUS} ${on ? (st === 'Approved' ? 'bg-surface font-semibold text-success-700 shadow-card' : 'bg-surface font-semibold text-danger-700 shadow-card') : 'text-ink-3 hover:text-ink'}`}>
                        {st === 'Approved' ? <CheckCircle2 size={15} aria-hidden="true" /> : <XCircle size={15} aria-hidden="true" />}
                        {st === 'Approved' ? 'Approve' : 'Reject'}
                      </button>
                    );
                  })}
                </div>
              </div>

              {leaveModal.status === 'Approved' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="leave-from" className={FIELD.label}>Approved from</label>
                      <input
                        id="leave-from"
                        type="date"
                        value={leaveModal.finalFromDate}
                        onChange={(e) => setLeaveModal({ ...leaveModal, finalFromDate: e.target.value })}
                        required
                        className={cn(FIELD.input, 'cursor-pointer')}
                      />
                    </div>
                    <div>
                      <label htmlFor="leave-to" className={FIELD.label}>Approved to</label>
                      <input
                        id="leave-to"
                        type="date"
                        value={leaveModal.finalToDate}
                        min={leaveModal.finalFromDate}
                        onChange={(e) => setLeaveModal({ ...leaveModal, finalToDate: e.target.value })}
                        required
                        className={cn(FIELD.input, 'cursor-pointer')}
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="leave-reporting" className={FIELD.label}>Mandatory reporting time</label>
                    <select
                      id="leave-reporting"
                      value={leaveModal.reportingTime}
                      onChange={(e) => setLeaveModal({ ...leaveModal, reportingTime: e.target.value })}
                      className={FIELD.select}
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
              {leaveDecisionError && <ErrorNote>{leaveDecisionError}</ErrorNote>}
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
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5">
            <ModalWho request={cancelDialog.request} />
            <p className="text-sm leading-6 text-ink-2">
              Cancel this {(cancelDialog.request.leave_type || 'Regular').toLowerCase()} leave ({formatISTDate(cancelDialog.request.final_from_date || cancelDialog.request.requested_from_date)} → {formatISTDate(cancelDialog.request.final_to_date || cancelDialog.request.requested_to_date)})?
              {cancelDialog.request.status === 'Approved' && (cancelDialog.request.leave_type || 'Regular') === 'Regular' ? ' Deducted days will be restored to the balance.' : ''}
            </p>
            <RemarkField id="leave-cancel-remark" label="Remark (optional)" value={cancelDialog.remark} onChange={(e) => setCancelDialog((d) => ({ ...d, remark: e.target.value }))} placeholder="Reason for cancelling" />
            {cancelDialog.error && <ErrorNote>{cancelDialog.error}</ErrorNote>}
          </div>
          <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-line bg-subtle px-5 py-3 pb-[max(0.75rem,var(--sab))] sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => setCancelDialog({ isOpen: false, request: null, remark: '', error: '' })} disabled={modalBusy} className={ACTION_BTN}>Keep leave</Button>
            <Button variant="danger" icon={Ban} onClick={handleCancelLeave} disabled={modalBusy} loading={modalSpinning} className={ACTION_BTN}>
              Cancel leave
            </Button>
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
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5">
              <ModalWho request={fieldModal.request} />
              <DescriptionList
                items={[
                  { label: 'Client / destination', value: fieldModal.request.client_name },
                  fieldModal.request.client_details && { label: 'Client details', value: <span className="font-normal text-ink-2">{fieldModal.request.client_details}</span> },
                  { label: 'Raised at', value: <span className="tabular-nums">{formatRaisedAt(fieldModal.request)}</span> },
                  {
                    label: 'Captured coordinates',
                    value: (
                      <a
                        href={`https://www.google.com/maps?q=${fieldModal.request.latitude},${fieldModal.request.longitude}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`${LINK} font-mono text-[13px]`}
                      >
                        <MapPin size={14} aria-hidden="true" />
                        <span>[{parseFloat(fieldModal.request.latitude).toFixed(5)}, {parseFloat(fieldModal.request.longitude).toFixed(5)}]</span>
                        <ExternalLink size={12} aria-hidden="true" />
                        <span className="sr-only">(opens in a new tab)</span>
                      </a>
                    )
                  },
                  { label: 'Decision', value: <StatusPill status={fieldModal.status} /> }
                ]}
              />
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
