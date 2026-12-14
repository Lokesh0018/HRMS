import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  Calendar, Clock, FileText, Send, AlertCircle, CheckCircle2, Loader2,
  RefreshCw, Info, Wallet, CalendarPlus, History, ListChecks, Siren,
  CircleSlash, Paperclip, X, Eye, Undo2, ChevronDown, ChevronUp, Upload, AlertTriangle,
  BookOpen, CalendarClock, AlarmClock, Timer
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import { viewProtectedFile } from '../../utils/fileClient';
import { formatISTDate, formatISTDateTime } from '../../utils/timezone';
import {
  PageHeader, Card, CardHeader, CardBody, CardFooter, StatCard, Button, IconButton, Badge, Callout,
  EmptyState as UIEmptyState, Skeleton, Field, Table, THead, TH, TR, TD, FIELD, FormSection, Meter, cn
} from '../../components/ui';

// ---------- module-level helpers ----------

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ACCEPTED_EXT = ['pdf', 'jpg', 'jpeg', 'png', 'doc', 'docx'];
const REASON_MAX = 1000;

const localTodayStr = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

const emptyForm = () => ({ leaveType: 'Regular', fromDate: localTodayStr(), toDate: localTodayStr(), reason: '' });

const formatMonth = (m) => {
  if (!m) return '-';
  const [y, mo] = String(m).slice(0, 7).split('-').map(Number);
  if (!y || !mo) return String(m);
  return new Date(y, mo - 1, 1).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
};

const INPUT_CLS = FIELD.input;

const STATUS_TONE = { Pending: 'warning', Approved: 'success', Rejected: 'danger', Cancelled: 'neutral' };
const PAY_TONE = { Paid: 'success', Unpaid: 'danger', Pending: 'warning' };

function Pill({ tone = 'neutral', children }) {
  return <Badge tone={tone || 'neutral'} dot>{children}</Badge>;
}

function TypePill({ type }) {
  if (type === 'Emergency') return <Badge tone="navy">Emergency</Badge>;
  if (type === 'Unpaid') return <Badge tone="neutral">Unpaid</Badge>;
  return <Badge tone="brand">Regular</Badge>;
}

function StatSkeleton() {
  return (
    <Card className="p-5">
      <Skeleton className="h-3 w-24" />
      <Skeleton className="mt-3 h-7 w-14" />
      <Skeleton className="mt-4 h-3 w-full" />
    </Card>
  );
}

function EmptyState({ icon, title, hint }) {
  return <UIEmptyState icon={icon} title={title} description={hint} />;
}

function Alert({ type, children }) {
  const map = {
    error: { tone: 'danger', icon: AlertCircle },
    warning: { tone: 'warning', icon: AlertTriangle },
    info: { tone: 'info', icon: Info },
    success: { tone: 'success', icon: CheckCircle2 }
  };
  const m = map[type] || map.info;
  return (
    <Callout tone={m.tone} icon={m.icon}>
      <span className="break-words">{children}</span>
    </Callout>
  );
}

function ConfirmWithdrawDialog({ request, busy, error, onCancel, onConfirm }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !busy) onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onCancel]);

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-end justify-center bg-brand-950/50 sm:items-center sm:p-4"
      onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onCancel(); }}
    >
      <div role="dialog" aria-modal="true" aria-labelledby="withdraw-title" className="shm-menu flex max-h-[92dvh] w-full sm:max-h-[94vh] flex-col overflow-hidden rounded-t-card border border-line bg-surface shadow-pop sm:max-w-[420px] sm:rounded-card">
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4 max-sm:px-4">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-danger-50 text-danger-600" aria-hidden="true"><Undo2 size={18} /></span>
            <div className="min-w-0">
              <h3 id="withdraw-title" className="font-display text-base font-semibold leading-6 text-ink">Withdraw request?</h3>
              <p className="mt-0.5 text-[13px] leading-5 text-ink-3">This cannot be undone.</p>
            </div>
          </div>
          <IconButton icon={X} label="Close" size="sm" disabled={busy} onClick={onCancel} />
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-5 py-4 text-sm leading-6 text-ink-2 max-sm:px-4">
          <p>
            Your pending {request.leave_type === 'Emergency' ? 'emergency' : request.leave_type === 'Unpaid' ? 'unpaid' : 'regular'} leave for{' '}
            <strong className="font-semibold text-ink">{formatISTDate(request.final_from_date || request.requested_from_date)}</strong> to{' '}
            <strong className="font-semibold text-ink">{formatISTDate(request.final_to_date || request.requested_to_date)}</strong> will be withdrawn and any reserved days released.
          </p>
          {error && <Alert type="error">{error}</Alert>}
        </div>
        <div className="flex flex-col-reverse gap-2 border-t border-line bg-subtle px-5 py-3 max-sm:px-4 max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end">
          <Button variant="secondary" disabled={busy} onClick={onCancel}>Keep request</Button>
          <Button variant="danger" disabled={busy} loading={busy} onClick={onConfirm} icon={Undo2}>
            Withdraw
          </Button>
        </div>
      </div>
    </div>,
    document.body
  );
}

function HistoryPanel({ entry }) {
  if (!entry || entry.loading) {
    return <div className="space-y-2"><Skeleton className="h-4 w-2/3" /><Skeleton className="h-4 w-1/2" /></div>;
  }
  if (entry.error) return <Alert type="error">{entry.error}</Alert>;
  if (!entry.items.length) return <p className="text-[13px] text-ink-3">No history recorded.</p>;
  return (
    <ol className="space-y-3 border-l border-line pl-4">
      {entry.items.map((h, i) => (
        <li key={i} className="relative text-[13px]">
          <span className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-surface bg-brand-500" aria-hidden="true" />
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-semibold text-ink">{h.action}</span>
            {h.pay_status && <Pill tone={PAY_TONE[h.pay_status]}>{h.pay_status}</Pill>}
            <span className="text-xs text-ink-3">{formatISTDateTime(h.created_at)}</span>
          </div>
          <p className="mt-0.5 text-xs text-ink-3">
            {h.actor_name ? `${h.actor_name}${h.actor_role ? ` (${h.actor_role})` : ''}` : (h.actor_role || 'System')}
            {h.balance_before != null && h.balance_after != null && ` · Balance ${h.balance_before} → ${h.balance_after}`}
          </p>
          {h.remark && <p className="mt-0.5 break-words text-xs italic text-ink-2">"{h.remark}"</p>}
        </li>
      ))}
    </ol>
  );
}

function RowActions({ req, expanded, onToggleHistory, onWithdraw }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {req.document_url && (
        <Button variant="secondary" size="xs" icon={Eye} className="max-sm:h-11 max-sm:px-3" onClick={() => viewProtectedFile(req.document_url, 'leave-document')}>
          Document
        </Button>
      )}
      <Button variant="secondary" size="xs" icon={History} iconRight={expanded ? ChevronUp : ChevronDown} className="max-sm:h-11 max-sm:px-3" aria-expanded={expanded} onClick={onToggleHistory}>
        History
      </Button>
      {req.status === 'Pending' && (
        <Button variant="danger-soft" size="xs" icon={Undo2} className="max-sm:h-11 max-sm:px-3" onClick={onWithdraw}>
          Withdraw
        </Button>
      )}
    </div>
  );
}

// ---------- leave policy (terms shown to the employee) ----------

const penaltyLabel = (d) => {
  const n = Number(d);
  if (n === 0.5) return 'half a day';
  return `${n} day${n === 1 ? '' : 's'}`;
};

function Term({ children }) {
  return (
    <li className="flex gap-2 text-[13px] leading-5 text-ink-2">
      <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-ink-4" aria-hidden="true" />
      <span className="min-w-0">{children}</span>
    </li>
  );
}

function TermGroup({ icon, iconCls, title, children }) {
  return (
    <section className="min-w-0 rounded-lg border border-line bg-surface p-4 max-sm:p-3.5">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
        <span className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-md', iconCls)} aria-hidden="true">{React.createElement(icon, { size: 15 })}</span>
        {title}
      </h3>
      <ul className="mt-3 space-y-2">{children}</ul>
    </section>
  );
}

function DeadlineTile({ icon, time, label }) {
  return (
    <div className="flex items-start gap-3 rounded-lg border border-warning-200 bg-warning-50 px-4 py-3">
      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-surface text-warning-700" aria-hidden="true">{React.createElement(icon, { size: 16 })}</span>
      <div className="min-w-0">
        <p className="font-display text-[15px] font-semibold leading-6 text-ink">{time}</p>
        <p className="text-[13px] leading-5 text-ink-2">{label}</p>
      </div>
    </div>
  );
}

/** The leave terms themselves. Shared by the agreement dialog and the policy card. */
function LeavePolicyTerms({ rules, wide = true }) {
  const late = rules?.latePolicy;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <DeadlineTile icon={CalendarClock} time="5:00 PM, the day before" label="Last time to apply for paid leave. Paid leave can't be requested for today." />
        <DeadlineTile icon={AlarmClock} time="9:00 AM, on the leave day" label="Paid leave not approved by then is rejected automatically." />
      </div>

      <div className={cn('grid grid-cols-1 gap-3 md:grid-cols-2', wide && 'xl:grid-cols-4')}>
        <TermGroup icon={Wallet} iconCls="bg-brand-50 text-brand-500" title="Paid leave">
          <Term>You earn <strong className="font-semibold text-ink">1 paid leave every month</strong>. Unused days carry forward.</Term>
          <Term>Apply <strong className="font-semibold text-ink">by 5:00 PM the day before</strong> the leave starts.</Term>
          <Term>If it isn't approved <strong className="font-semibold text-ink">by 9:00 AM on the leave day</strong>, it is <strong className="font-semibold text-ink">rejected automatically</strong>.</Term>
          <Term>Days are deducted from your balance only when approved.</Term>
        </TermGroup>

        <TermGroup icon={Siren} iconCls="bg-danger-50 text-danger-600" title="Emergency leave">
          <Term>Available only when your <strong className="font-semibold text-ink">paid balance is 0</strong>. Can be requested for today.</Term>
          <Term><strong className="font-semibold text-ink">A supporting document is required</strong>: PDF, JPG, JPEG, PNG, DOC or DOCX, up to 5 MB.</Term>
          <Term>Approved = <strong className="font-semibold text-ink">paid</strong>. Rejected = <strong className="font-semibold text-ink">unpaid</strong> for days you were absent.</Term>
        </TermGroup>

        <TermGroup icon={CircleSlash} iconCls="bg-muted text-ink-2" title="Unpaid leave">
          <Term>Time off without pay. Needs approval.</Term>
          <Term>Never uses your paid leave balance.</Term>
          <Term>A supporting document is optional.</Term>
        </TermGroup>

        <TermGroup icon={Timer} iconCls="bg-warning-50 text-warning-700" title="Late arrivals">
          {late && !late.enabled ? (
            <Term>No late-arrival penalty applies to your role.</Term>
          ) : (
            <>
              <Term>
                Every <strong className="font-semibold text-ink">{late?.threshold ?? 3} late arrivals</strong> in a month ={' '}
                <strong className="font-semibold text-ink">{penaltyLabel(late?.penaltyDays ?? 0.5)}</strong> deducted.
              </Term>
              <Term>The penalty uses your paid leave balance first; if none is left, it is deducted from salary.</Term>
              <Term>{late?.carryForward ? 'Leftover late arrivals carry into the next month.' : 'The late count starts again each month.'}</Term>
            </>
          )}
        </TermGroup>
      </div>

      <p className="flex items-start gap-2 text-xs leading-5 text-ink-3">
        <Info size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
        Sundays and company holidays are never counted as leave days. Pending requests can be withdrawn; ask HR to cancel an approved leave. All times are IST.
      </p>
    </div>
  );
}

function LeavePolicyCard({ rules }) {
  const [open, setOpen] = useState(false);
  return (
    <Card>
      <button
        type="button"
        aria-expanded={open}
        aria-controls="leave-policy-body"
        onClick={() => setOpen(o => !o)}
        className="flex w-full cursor-pointer items-start justify-between gap-3 rounded-card px-5 py-4 text-left transition-colors duration-150 hover:bg-subtle/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 max-sm:px-4"
      >
        <span className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-500" aria-hidden="true"><BookOpen size={16} /></span>
          <span className="min-w-0">
            <span className="flex flex-wrap items-center gap-2 font-display text-[15px] font-semibold leading-6 text-ink">
              Leave policy <Badge tone="success" dot>Agreed</Badge>
            </span>
            <span className="mt-0.5 block text-[13px] leading-5 text-ink-3">Tap to read the terms again.</span>
          </span>
        </span>
        {open ? <ChevronUp size={16} className="mt-2 shrink-0 text-ink-3" aria-hidden="true" /> : <ChevronDown size={16} className="mt-2 shrink-0 text-ink-3" aria-hidden="true" />}
      </button>

      {open && (
        <div id="leave-policy-body" className="border-t border-line bg-subtle p-5 max-sm:p-4">
          <LeavePolicyTerms rules={rules} />
        </div>
      )}
    </Card>
  );
}

/**
 * Required agreement shown every time the leave page opens. The page behind stays
 * inert until the employee ticks the box and agrees. Escape / backdrop do not dismiss it.
 */
function LeaveAgreementDialog({ rules, onAgree, onLeave }) {
  const [checked, setChecked] = useState(false);
  const panelRef = useRef(null);
  const scrollRef = useRef(null);
  const [scrolledToEnd, setScrolledToEnd] = useState(false);

  // Lock background scroll and move focus into the dialog
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panelRef.current?.focus();
    return () => { document.body.style.overflow = prev; };
  }, []);

  // Short screens: tell the user there is more to read below
  const checkScroll = useCallback(() => {
    const el = scrollRef.current;
    if (el) setScrolledToEnd(el.scrollTop + el.clientHeight >= el.scrollHeight - 8);
  }, []);
  useEffect(() => {
    checkScroll();
    window.addEventListener('resize', checkScroll);
    return () => window.removeEventListener('resize', checkScroll);
  }, [checkScroll]);

  // Keep keyboard focus inside the dialog; Escape is intentionally ignored (agreement is required)
  const onKeyDown = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); return; }
    if (e.key !== 'Tab') return;
    const items = panelRef.current?.querySelectorAll('button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])');
    if (!items?.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === panelRef.current)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-end justify-center bg-brand-950/60 backdrop-blur-[2px] sm:items-center sm:p-4">
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="leave-agree-title"
        aria-describedby="leave-agree-desc"
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className="shm-menu flex max-h-[94dvh] w-full flex-col overflow-hidden rounded-t-card border border-line bg-surface shadow-pop outline-none sm:max-w-[760px] sm:rounded-card"
      >
        {/* Header */}
        <div className="relative border-b border-line bg-gradient-to-br from-brand-50 via-surface to-surface px-6 pb-5 pt-6 max-sm:px-4 max-sm:pt-5">
          <div className="flex items-start gap-4">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-500 text-white shadow-card" aria-hidden="true">
              <BookOpen size={20} />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="leave-agree-title" className="font-display text-lg font-semibold leading-7 text-ink sm:text-xl">Leave policy</h2>
                <Badge tone="warning">Agreement required</Badge>
              </div>
              <p id="leave-agree-desc" className="mt-1 text-[13px] leading-5 text-ink-2 sm:text-sm">
                Please read these terms carefully. You need to agree before you can view or apply for leave.
              </p>
            </div>
          </div>
        </div>

        {/* Terms */}
        <div className="relative flex min-h-0 flex-1 flex-col">
          <div ref={scrollRef} onScroll={checkScroll} className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-subtle px-6 py-5 max-sm:px-4">
            <LeavePolicyTerms rules={rules} wide={false} />
          </div>
          {!scrolledToEnd && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 flex h-14 items-end justify-center bg-gradient-to-t from-subtle to-transparent pb-2">
              <span className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-1 text-xs font-medium text-ink-3 shadow-card">
                <ChevronDown size={13} aria-hidden="true" /> Scroll to read all terms
              </span>
            </div>
          )}
        </div>

        {/* Agreement */}
        <div className="space-y-3 border-t border-line bg-surface px-6 py-4 max-sm:px-4 max-sm:pb-[max(1rem,env(safe-area-inset-bottom))]">
          <label
            htmlFor="leave-agree-check"
            className={cn(
              'flex cursor-pointer items-start gap-3 rounded-lg border px-3.5 py-3 transition-colors duration-150',
              checked ? 'border-brand-300 bg-brand-50/60' : 'border-line hover:border-line-strong hover:bg-subtle'
            )}
          >
            <input
              id="leave-agree-check"
              type="checkbox"
              checked={checked}
              onChange={(e) => setChecked(e.target.checked)}
              className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer accent-brand-500"
            />
            <span className="text-sm leading-6 text-ink">
              I have read and agree to the leave policy, including the <strong className="font-semibold">5:00 PM application deadline</strong>, the{' '}
              <strong className="font-semibold">9:00 AM auto-rejection</strong> and the <strong className="font-semibold">late-arrival penalty</strong>.
            </span>
          </label>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
            <Button variant="secondary" icon={Undo2} onClick={onLeave} className="h-11 sm:h-10">Go back</Button>
            <Button icon={CheckCircle2} disabled={!checked} onClick={onAgree} className="h-11 sm:h-10">
              Agree &amp; continue
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

const reqFrom = (r) => r.final_from_date || r.requested_from_date;
const reqTo = (r) => r.final_to_date || r.requested_to_date;

// ---------- page ----------

export default function LeaveRequests() {
  const { user } = useAuth();
  const navigate = useNavigate();
  // Terms must be accepted every time the page is opened
  const [agreed, setAgreed] = useState(false);

  const [listTab, setListTab] = useState('active');
  const [activeRequests, setActiveRequests] = useState([]);
  const [pastRequests, setPastRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');

  const [balance, setBalance] = useState(null);
  const [balanceLoading, setBalanceLoading] = useState(true);
  const [balanceError, setBalanceError] = useState('');
  const [allocOpen, setAllocOpen] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [formError, setFormError] = useState('');
  const [form, setForm] = useState(emptyForm);
  const [file, setFile] = useState(null);
  const [fileError, setFileError] = useState('');
  const fileInputRef = useRef(null);

  const [preview, setPreview] = useState({ key: '', days: null, error: '' });

  const [withdrawTarget, setWithdrawTarget] = useState(null);
  const [withdrawing, setWithdrawing] = useState(false);
  const [withdrawError, setWithdrawError] = useState('');

  const [expanded, setExpanded] = useState({});
  const [historyMap, setHistoryMap] = useState({});

  const feedbackTimer = useRef(null);
  const showFeedback = useCallback((type, text) => {
    setFeedback({ type, text });
    clearTimeout(feedbackTimer.current);
    feedbackTimer.current = setTimeout(() => setFeedback({ type: '', text: '' }), 6000);
  }, []);
  useEffect(() => () => clearTimeout(feedbackTimer.current), []);

  const fetchRequests = useCallback(async () => {
    try {
      const data = await api.get('/requests/my');
      setActiveRequests(data.active || []);
      setPastRequests(data.past || []);
      setListError('');
    } catch (err) {
      console.error('Error fetching leave requests:', err);
      setListError(err.message || 'Failed to load requests');
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchBalance = useCallback(async () => {
    try {
      const data = await api.get('/requests/leave/balance');
      setBalance(data || null);
      setBalanceError('');
    } catch (err) {
      setBalanceError(err.message || 'Failed to load leave balance');
    } finally {
      setBalanceLoading(false);
    }
  }, []);

  const refreshAll = useCallback(() => {
    setLoading(true);
    setBalanceLoading(true);
    fetchRequests();
    fetchBalance();
  }, [fetchRequests, fetchBalance]);

  useEffect(() => {
    fetchRequests();
    fetchBalance();
  }, [fetchRequests, fetchBalance]);

  // Real-time leave request state synchronization
  useRealtimeEvent('leave-request:approved', (data) => {
    if (data?.requestId) setActiveRequests(prev => prev.filter(r => r.id !== data.requestId));
    fetchRequests();
    fetchBalance();
    showFeedback('success', `🎉 Your leave request for ${formatISTDate(data?.finalFromDate)} has been Approved!`);
  });

  useRealtimeEvent('leave-request:rejected', (data) => {
    if (data?.requestId) setActiveRequests(prev => prev.filter(r => r.id !== data.requestId));
    fetchRequests();
    fetchBalance();
    showFeedback('info', `Notice: Your leave request for ${formatISTDate(data?.finalFromDate)} was Declined.`);
  });

  useRealtimeEvent('leave-request:updated', () => {
    fetchRequests();
    fetchBalance();
  });

  useRealtimeEvent('leave:balance-updated', () => {
    fetchBalance();
    fetchRequests();
  });

  // Debounced server-side day preview
  const previewKey = form.fromDate && form.toDate && form.fromDate <= form.toDate ? `${form.fromDate}|${form.toDate}` : '';
  useEffect(() => {
    if (!previewKey) return undefined;
    let cancelled = false;
    const [from, to] = previewKey.split('|');
    const t = setTimeout(async () => {
      try {
        const res = await api.get('/requests/leave/preview', { params: { from, to } });
        if (!cancelled) setPreview({ key: previewKey, days: Number(res?.days ?? 0), error: '' });
      } catch (err) {
        if (!cancelled) setPreview({ key: previewKey, days: null, error: err.message || 'Could not calculate days' });
      }
    }, 250);
    return () => { cancelled = true; clearTimeout(t); };
  }, [previewKey]);

  const previewReady = previewKey && preview.key === previewKey;
  const days = previewReady ? preview.days : null;
  const summary = balance?.summary || null;
  const available = summary ? Number(summary.available ?? 0) : null;
  const earliestPaid = balance?.rules?.earliestPaidLeaveDate || '';
  const isRegular = form.leaveType === 'Regular';
  const isEmergency = form.leaveType === 'Emergency';

  // Paid leave can't start before the server's earliest allowed date (5:00 PM IST deadline the day before)
  useEffect(() => {
    if (form.leaveType !== 'Regular' || !earliestPaid) return;
    setForm(f => (f.fromDate && f.fromDate >= earliestPaid ? f : {
      ...f, fromDate: earliestPaid, toDate: f.toDate && f.toDate >= earliestPaid ? f.toDate : earliestPaid
    }));
  }, [form.leaveType, earliestPaid]);

  let blockHint = '';
  if (isRegular && earliestPaid && form.fromDate && form.fromDate < earliestPaid) {
    blockHint = `Paid leave must be requested by 5:00 PM the day before. The earliest date you can choose now is ${formatISTDate(earliestPaid)}. For today, apply for emergency or unpaid leave.`;
  } else if (summary && form.leaveType === 'Regular' && days != null && days > available) {
    blockHint = available > 0
      ? `This request needs ${days} day${days === 1 ? '' : 's'} but you have only ${available} paid leave${available === 1 ? '' : 's'} available.`
      : 'You have no paid leaves available. Apply for emergency or unpaid leave instead.';
  } else if (summary && form.leaveType === 'Emergency' && available > 0) {
    blockHint = `Use your ${available} paid leave${available === 1 ? '' : 's'} first. Emergency leave is only available when your paid balance is 0.`;
  }
  const dateOrderError = form.fromDate && form.toDate && form.fromDate > form.toDate ? 'From date cannot be after To date.' : '';
  const missingDoc = isEmergency && !file;
  const canSubmit = !submitting && !blockHint && !dateOrderError && !missingDoc && form.reason.trim() && days != null && days > 0;

  const handleFile = (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const ext = f.name.split('.').pop()?.toLowerCase();
    if (!ACCEPTED_EXT.includes(ext)) {
      setFileError('Unsupported file type. Use PDF, JPG, JPEG, PNG, DOC or DOCX.');
      return;
    }
    if (f.size > MAX_FILE_BYTES) {
      setFileError('File is larger than 5 MB.');
      return;
    }
    setFileError('');
    setFile(f);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');

    if (!form.reason.trim()) {
      setFormError('Please describe the reason for your leave request.');
      return;
    }
    if (dateOrderError) {
      setFormError(dateOrderError);
      return;
    }
    if (missingDoc) {
      setFormError('Emergency leave needs a supporting document. Attach a PDF, JPG, JPEG, PNG, DOC or DOCX file.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = { leaveType: form.leaveType, fromDate: form.fromDate, toDate: form.toDate, reason: form.reason.trim() };
      let body = payload;
      if (file) {
        body = new FormData();
        Object.entries(payload).forEach(([k, v]) => body.append(k, v));
        body.append('document', file);
      }
      const res = await api.post('/requests/leave', body);
      showFeedback('success', res.message || 'Leave request submitted successfully with status Pending!');

      const newReqObj = {
        id: res.requestId,
        user_id: user?.id,
        leave_type: payload.leaveType,
        leave_days: res.days ?? days,
        reason: payload.reason,
        requested_from_date: payload.fromDate,
        requested_to_date: payload.toDate,
        final_from_date: payload.fromDate,
        final_to_date: payload.toDate,
        status: 'Pending',
        pay_status: payload.leaveType === 'Emergency' ? 'Pending' : null,
        created_at: new Date().toISOString()
      };
      setActiveRequests(prev => [newReqObj, ...prev.filter(r => r.id !== newReqObj.id)]);

      setForm(emptyForm());
      setFile(null);
      setFileError('');
      setListTab('active');
      fetchRequests();
      fetchBalance();
    } catch (err) {
      setFormError(err.message || 'Failed to submit leave request');
    } finally {
      setSubmitting(false);
    }
  };

  const openWithdraw = (req) => { setWithdrawError(''); setWithdrawTarget(req); };
  const closeWithdraw = useCallback(() => { setWithdrawTarget(null); setWithdrawError(''); }, []);

  const confirmWithdraw = async () => {
    if (!withdrawTarget) return;
    setWithdrawing(true);
    setWithdrawError('');
    try {
      const res = await api.post(`/requests/leave/${withdrawTarget.id}/cancel`, {});
      showFeedback('success', res.message || 'Leave request withdrawn.');
      const id = withdrawTarget.id;
      setWithdrawTarget(null);
      setActiveRequests(prev => prev.filter(r => r.id !== id));
      setHistoryMap(prev => { const n = { ...prev }; delete n[id]; return n; });
      fetchRequests();
      fetchBalance();
    } catch (err) {
      setWithdrawError(err.message || 'Failed to withdraw request');
    } finally {
      setWithdrawing(false);
    }
  };

  const toggleHistory = async (id) => {
    const willOpen = !expanded[id];
    setExpanded(prev => ({ ...prev, [id]: willOpen }));
    if (!willOpen || (historyMap[id] && !historyMap[id].error)) return;
    setHistoryMap(prev => ({ ...prev, [id]: { loading: true, items: [], error: '' } }));
    try {
      const res = await api.get(`/requests/leave/${id}/history`);
      setHistoryMap(prev => ({ ...prev, [id]: { loading: false, items: res?.history || [], error: '' } }));
    } catch (err) {
      setHistoryMap(prev => ({ ...prev, [id]: { loading: false, items: [], error: err.message || 'Failed to load history' } }));
    }
  };

  const rows = listTab === 'active' ? activeRequests : pastRequests;
  const allocations = balance?.allocations || [];
  const emergency = summary?.emergency || { total: 0, pending: 0, approved: 0, rejected: 0 };


  const segBtn = (active) =>
    cn(
      'inline-flex cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-[6px] font-medium transition-colors duration-150',
      'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500',
      active ? 'bg-surface text-ink shadow-card' : 'text-ink-3 hover:text-ink'
    );

  return (
    <>
    {!agreed && (
      <LeaveAgreementDialog
        rules={balance?.rules}
        onAgree={() => setAgreed(true)}
        onLeave={() => navigate('/')}
      />
    )}
    <div
      className={cn('flex flex-col gap-6 transition-[filter] duration-200', !agreed && 'pointer-events-none select-none blur-[3px]')}
      inert={!agreed}
      aria-hidden={!agreed || undefined}
    >

      <PageHeader
        eyebrow="Leave management"
        title="Leave requests"
        description="You earn 1 paid leave each month and unused days carry forward. Sundays and company holidays are not counted."
        actions={
          <Button variant="secondary" onClick={refreshAll} icon={RefreshCw} className={cn('w-full sm:w-auto', (loading || balanceLoading) && '[&>svg]:animate-spin')}>
            Refresh
          </Button>
        }
      />

      {feedback.text && <Alert type={feedback.type === 'error' ? 'error' : feedback.type === 'success' ? 'success' : 'info'}>{feedback.text}</Alert>}

      {/* Balance cards */}
      {balanceError && !summary ? (
        <Card className="items-center gap-3 px-4 py-8 text-center">
          <span className="flex h-10 w-10 items-center justify-center rounded-full border border-danger-200 bg-danger-50 text-danger-600" aria-hidden="true"><AlertCircle size={18} /></span>
          <div role="alert">
            <p className="text-sm font-semibold text-ink">Couldn't load your leave balance</p>
            <p className="mt-1 text-[13px] text-ink-3">{balanceError}</p>
          </div>
          <Button variant="secondary" size="sm" icon={RefreshCw} onClick={() => { setBalanceLoading(true); setBalanceError(''); fetchBalance(); }}>
            Retry
          </Button>
        </Card>
      ) : balanceLoading && !summary ? (
        <section className="grid grid-cols-2 gap-4 max-sm:gap-3 md:grid-cols-3 xl:grid-cols-6" aria-label="Loading leave balance">
          {Array.from({ length: 6 }).map((_, i) => <StatSkeleton key={i} />)}
        </section>
      ) : summary ? (
        <section className="shm-stagger grid grid-cols-2 gap-4 max-sm:gap-3 md:grid-cols-3 xl:grid-cols-6" aria-label="Leave balance">
          <StatCard label="Available paid leaves" value={summary.available ?? 0} icon={Wallet} tone="navy" className="border-brand-200 ring-1 ring-brand-100" footer={`As of ${formatMonth(summary.month)}`} />
          <StatCard label="This month" value={summary.currentMonthAllocation ?? 0} icon={CalendarPlus} tone="success" footer="Allocated this month" />
          <StatCard label="Carried forward" value={summary.carriedForward ?? 0} icon={History} tone="brand" footer="From earlier months" />
          <StatCard label="Paid leaves used" value={summary.paidUsed ?? 0} icon={CheckCircle2} tone="neutral" footer={Number(summary.payrollUsed) > 0
              ? `Of ${summary.totalAllocated ?? 0} allocated · ${summary.payrollUsed} for absences / lates`
              : `Of ${summary.totalAllocated ?? 0} allocated in total`}
            chart={Number(summary.totalAllocated) > 0 ? <Meter value={Number(summary.paidUsed) || 0} max={Number(summary.totalAllocated)} label="Paid leaves used of total allocated" /> : null} />
          <StatCard label="Emergency requests" value={emergency.total ?? 0} icon={Siren} tone="danger" footer={`${emergency.pending ?? 0} pending · ${emergency.approved ?? 0} approved · ${emergency.rejected ?? 0} rejected`} />
          <StatCard label="Unpaid leaves" value={summary.unpaidDays ?? 0} icon={CircleSlash} tone="neutral" footer="Days marked unpaid" />
        </section>
      ) : null}

      <LeavePolicyCard rules={balance?.rules} />

      {/* Apply form */}
      <Card as="form" onSubmit={handleSubmit} noValidate>
        <CardHeader icon={Send} title="Apply for leave" description="Requests are reviewed by HR." />
        <CardBody>

          <FormSection title="Leave and dates" description="Choose the kind of leave and the days you need. Sundays and company holidays are excluded." icon={Calendar} columns={2}>
            <div className="sm:col-span-2">
              <span className="mb-1.5 block text-[13px] font-medium text-ink-2">Leave type</span>
              <div role="radiogroup" aria-label="Leave type" className="grid grid-cols-3 gap-0.5 rounded-control bg-muted p-0.5">
                {[['Regular', 'Paid leave'], ['Emergency', 'Emergency'], ['Unpaid', 'Unpaid leave']].map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    role="radio"
                    aria-checked={form.leaveType === val}
                    onClick={() => setForm(f => ({ ...f, leaveType: val }))}
                    className={cn(segBtn(form.leaveType === val), 'h-10 px-2 text-[13px] max-sm:min-h-10 max-sm:h-auto max-sm:whitespace-normal max-sm:px-1 max-sm:py-1 max-sm:leading-tight sm:h-9')}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className={FIELD.hint}>
                {form.leaveType === 'Regular'
                  ? 'Uses your paid leave balance. Apply by 5:00 PM the day before. If it isn’t approved by 9:00 AM on the leave day, it is rejected automatically.'
                  : form.leaveType === 'Emergency'
                  ? 'Only when your paid balance is 0. A supporting document is required. Approved is paid; rejected is recorded as unpaid.'
                  : 'Time off without pay. Needs approval and never uses your paid leave balance.'}
              </p>
            </div>

            <Field label="From date" htmlFor="leave-from" required>
              <input
                id="leave-from"
                type="date"
                required
                min={isRegular && earliestPaid ? earliestPaid : undefined}
                value={form.fromDate}
                onChange={(e) => setForm(f => ({ ...f, fromDate: e.target.value, toDate: f.toDate && f.toDate < e.target.value ? e.target.value : f.toDate }))}
                className={`${INPUT_CLS} cursor-pointer`}
              />
            </Field>
            <Field label="To date" htmlFor="leave-to" required>
              <input
                id="leave-to"
                type="date"
                required
                min={(isRegular && earliestPaid && (!form.fromDate || form.fromDate < earliestPaid) ? earliestPaid : form.fromDate) || undefined}
                value={form.toDate}
                onChange={(e) => setForm(f => ({ ...f, toDate: e.target.value }))}
                className={`${INPUT_CLS} cursor-pointer`}
              />
            </Field>

            <div className="sm:col-span-2">
              <label htmlFor="leave-days" className={FIELD.label}>Number of days</label>
              <div className="relative sm:max-w-[200px]">
                <input
                  id="leave-days"
                  readOnly
                  tabIndex={-1}
                  value={!previewKey ? '-' : previewReady ? (preview.error ? '-' : String(days)) : 'Calculating...'}
                  className={cn(INPUT_CLS, 'cursor-default bg-subtle font-semibold tabular-nums shadow-none hover:border-line-strong focus:ring-0')}
                />
                {previewKey && !previewReady && <Loader2 size={14} className="absolute right-3 top-2.5 animate-spin text-ink-3 max-sm:top-[15px]" aria-hidden="true" />}
              </div>
              <p className={FIELD.hint}>Sundays and company holidays are excluded.</p>
              {previewReady && preview.error && <p className={FIELD.error}>{preview.error}</p>}
              {previewReady && !preview.error && days === 0 && <p className="mt-1 text-xs font-medium text-warning-700">The selected range has no working days.</p>}
            </div>
          </FormSection>

          <FormSection title="Reason" description="A short note for HR. Required." icon={FileText} columns={1}>
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label htmlFor="leave-reason" className="text-[13px] font-medium text-ink-2">Reason <span className="text-danger-600" aria-hidden="true">*</span></label>
                <span className="text-xs tabular-nums text-ink-3">{form.reason.length}/{REASON_MAX}</span>
              </div>
              <textarea
                id="leave-reason"
                required
                rows={4}
                maxLength={REASON_MAX}
                value={form.reason}
                onChange={(e) => setForm(f => ({ ...f, reason: e.target.value }))}
                placeholder="e.g. Medical appointment, family emergency, personal commitment..."
                className={cn(FIELD.textarea, 'resize-none')}
              />
            </div>
          </FormSection>

          <FormSection title="Supporting document" description={isEmergency ? 'Required for emergency leave. PDF, JPG, JPEG, PNG, DOC or DOCX, up to 5 MB.' : 'Optional. PDF, JPG, JPEG, PNG, DOC or DOCX, up to 5 MB.'} icon={Paperclip} columns={1}>
            <div>
              <span className="mb-1.5 block text-[13px] font-medium text-ink-2">
                Supporting document{' '}
                {isEmergency
                  ? <span className="text-danger-600" aria-hidden="true">*</span>
                  : <span className="font-normal text-ink-3">(optional)</span>}
              </span>
              <input ref={fileInputRef} id="leave-doc" type="file" accept=".pdf,.jpg,.jpeg,.png,.doc,.docx" aria-required={isEmergency} onChange={handleFile} className="sr-only" />
              {file ? (
                <div className="flex items-center gap-2.5 rounded-control border border-line bg-subtle px-3 py-2">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-brand-50 text-brand-500" aria-hidden="true"><Paperclip size={14} /></span>
                  <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">{file.name}</span>
                  <span className="shrink-0 text-xs tabular-nums text-ink-3">{(file.size / 1024 / 1024).toFixed(2)} MB</span>
                  <IconButton icon={X} label="Remove file" size="sm" onClick={() => setFile(null)} />
                </div>
              ) : (
                <label htmlFor="leave-doc" className="flex min-h-[64px] cursor-pointer flex-col items-center justify-center gap-1 rounded-control border border-dashed border-line-strong bg-subtle px-4 py-4 text-center transition-colors duration-150 hover:border-brand-400 hover:bg-brand-50/50">
                  <span className="inline-flex items-center gap-2 text-[13px] font-medium text-brand-600"><Upload size={14} aria-hidden="true" /> Attach file</span>
                  <span className="text-xs text-ink-3">PDF, JPG, JPEG, PNG, DOC or DOCX, up to 5 MB.</span>
                </label>
              )}
              {file && <p className={FIELD.hint}>PDF, JPG, JPEG, PNG, DOC or DOCX, up to 5 MB.</p>}
              {fileError && <p className={FIELD.error}>{fileError}</p>}
              {!fileError && missingDoc && <p className={FIELD.error}>A supporting document is required for emergency leave.</p>}
            </div>
          </FormSection>

          {(blockHint || formError) && (
            <div className="mt-5 space-y-3">
              {blockHint && <Alert type="warning">{blockHint}</Alert>}
              {formError && <Alert type="error">{formError}</Alert>}
            </div>
          )}
        </CardBody>

        <CardFooter className="bg-subtle">
          <span className="text-[13px] text-ink-3">
            {days != null && days > 0 ? `${days} working day${days === 1 ? '' : 's'} requested` : 'Select dates to calculate days'}
          </span>
          <Button
            type="submit"
            disabled={!canSubmit}
            loading={submitting}
            icon={Send}
            size="lg"
            className="h-11 w-full sm:w-auto"
          >
            Submit leave request
          </Button>
        </CardFooter>
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">

        {/* Right column */}
        <div className="contents">

          {/* My applications */}
          <Card className="min-w-0 lg:col-span-8">
            <CardHeader
              icon={ListChecks}
              title="My applications"
              description={listTab === 'active' ? 'Awaiting a decision' : 'Approved, rejected and withdrawn'}
              actions={
                <div className="inline-flex items-center gap-0.5 rounded-control bg-muted p-0.5">
                  {[['active', 'Active', activeRequests.length, Clock], ['past', 'Past', pastRequests.length, ListChecks]].map(([key, label, count, tabIcon]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setListTab(key)}
                      aria-pressed={listTab === key}
                      className={cn(segBtn(listTab === key), 'h-10 px-3 text-xs sm:h-7 sm:px-2.5')}
                    >
                      {React.createElement(tabIcon, { size: 13, 'aria-hidden': true })} {label}
                      <span className={cn('rounded-full px-1.5 text-[11px] font-semibold tabular-nums', listTab === key ? 'bg-brand-50 text-brand-600' : 'bg-surface/70 text-ink-3')}>{count}</span>
                    </button>
                  ))}
                </div>
              }
            />

            {listError && <div className="px-5 pt-4 max-sm:px-4"><Alert type="error">{listError}</Alert></div>}

            {loading ? (
              <div className="space-y-3 p-5 max-sm:p-4">
                {[0, 1, 2].map(i => <Skeleton key={i} className="h-14 rounded-lg" />)}
              </div>
            ) : rows.length === 0 ? (
              listTab === 'active'
                ? <EmptyState icon={Calendar} title="No active leave requests" hint="Use the form to apply for leave." />
                : <EmptyState icon={ListChecks} title="No past leave requests" hint="Decided and withdrawn requests will appear here." />
            ) : (
              <ul className="divide-y divide-line">
                {rows.map(req => (
                  <li key={req.id} className="px-5 py-4 max-sm:px-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <TypePill type={req.leave_type} />
                          <span className="text-sm font-medium text-ink">
                            {formatISTDate(reqFrom(req))}<span className="font-normal text-ink-3"> to </span>{formatISTDate(reqTo(req))}
                          </span>
                          <span className="text-[13px] tabular-nums text-ink-3">· {req.leave_days ?? '-'} day{Number(req.leave_days) === 1 ? '' : 's'}</span>
                        </div>
                        <p className="mt-1.5 break-words text-sm text-ink-2">{req.reason}</p>
                        {req.hr_remark && (
                          <p className="mt-1 break-words text-[13px] text-ink-3">
                            <span className="font-semibold text-ink-2">{req.action_by || req.action_by_name ? `HR (${req.action_by_name || 'Management'})` : 'System'}:</span> <span className="italic">"{req.hr_remark}"</span>
                          </p>
                        )}
                        <p className="mt-1 text-xs text-ink-4">
                          {req.status === 'Pending' ? `Applied ${formatISTDateTime(req.created_at)}` : `Decided ${formatISTDateTime(req.cancelled_at || req.decision_at || req.updated_at)}`}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5 sm:flex-col sm:items-end">
                        <Pill tone={STATUS_TONE[req.status]}>{req.status}</Pill>
                        {req.pay_status && <Pill tone={PAY_TONE[req.pay_status]}>{req.pay_status}</Pill>}
                      </div>
                    </div>
                    <div className="mt-3">
                      <RowActions req={req} expanded={!!expanded[req.id]} onToggleHistory={() => toggleHistory(req.id)} onWithdraw={() => openWithdraw(req)} />
                    </div>
                    {expanded[req.id] && <div className="mt-3 rounded-lg border border-line bg-subtle p-4 max-sm:p-3"><HistoryPanel entry={historyMap[req.id]} /></div>}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {/* Allocation history */}
          <Card className="self-start lg:col-span-4">
            <button
              type="button"
              aria-expanded={allocOpen}
              onClick={() => setAllocOpen(o => !o)}
              className="flex w-full cursor-pointer items-start justify-between gap-3 rounded-card px-5 py-4 text-left max-sm:px-4 transition-colors duration-150 hover:bg-subtle/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
            >
              <span className="flex min-w-0 items-start gap-3">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-500" aria-hidden="true"><FileText size={16} /></span>
                <span className="min-w-0">
                  <span className="block font-display text-[15px] font-semibold leading-6 text-ink">Monthly allocation history</span>
                  <span className="mt-0.5 block text-[13px] leading-5 text-ink-3">{allocations.length} month{allocations.length === 1 ? '' : 's'} recorded</span>
                </span>
              </span>
              {allocOpen ? <ChevronUp size={16} className="mt-2 shrink-0 text-ink-3" aria-hidden="true" /> : <ChevronDown size={16} className="mt-2 shrink-0 text-ink-3" aria-hidden="true" />}
            </button>
            {allocOpen && (
              <div className="border-t border-line">
                {balanceLoading && !summary ? (
                  <div className="space-y-2 p-5">{[0, 1].map(i => <Skeleton key={i} className="h-8 rounded-lg" />)}</div>
                ) : allocations.length === 0 ? (
                  <EmptyState icon={CalendarPlus} title="No allocations yet" hint="Your monthly paid leave grants will appear here." />
                ) : (
                  <Table caption="Monthly allocation history">
                    <THead>
                      <tr>
                        <TH>Month</TH>
                        <TH numeric>Granted</TH>
                        <TH numeric>Carried in</TH>
                      </tr>
                    </THead>
                    <tbody>
                      {allocations.map((a, i) => (
                        <TR key={`${a.alloc_month}-${i}`}>
                          <TD className="font-medium text-ink">{formatMonth(a.alloc_month)}</TD>
                          <TD numeric className="text-ink">{a.days}</TD>
                          <TD numeric className="text-ink-3">{a.carried_in ?? 0}</TD>
                        </TR>
                      ))}
                    </tbody>
                  </Table>
                )}
              </div>
            )}
          </Card>
        </div>
      </div>

      {withdrawTarget && (
        <ConfirmWithdrawDialog
          request={withdrawTarget}
          busy={withdrawing}
          error={withdrawError}
          onCancel={closeWithdraw}
          onConfirm={confirmWithdraw}
        />
      )}
    </div>
    </>
  );
}
