import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Calendar, Clock, FileText, Send, AlertCircle, CheckCircle2, Loader2,
  RefreshCw, Info, Wallet, CalendarPlus, History, ListChecks, Siren,
  CircleSlash, Paperclip, X, Eye, Undo2, ChevronDown, ChevronUp, Upload, AlertTriangle
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import { viewProtectedFile } from '../../utils/fileClient';
import { formatISTDate, formatISTDateTime } from '../../utils/timezone';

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

const INPUT_CLS = 'h-10 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 text-[13px] text-slate-900 outline-none placeholder:text-slate-400 focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15';
const CARD_CLS = 'rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';
const FOCUS_CLS = 'cursor-pointer focus-visible:outline-2 focus-visible:outline-[#246BDE]';

const TONES = {
  emerald: { pill: 'border-emerald-200 bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' },
  amber: { pill: 'border-amber-200 bg-amber-50 text-amber-700', dot: 'bg-amber-500' },
  rose: { pill: 'border-rose-200 bg-rose-50 text-rose-700', dot: 'bg-rose-500' },
  slate: { pill: 'border-slate-200 bg-slate-50 text-slate-600', dot: 'bg-slate-400' },
  blue: { pill: 'border-blue-200 bg-blue-50 text-[#1A56B7]', dot: 'bg-[#246BDE]' },
  indigo: { pill: 'border-indigo-200 bg-indigo-50 text-indigo-700', dot: 'bg-indigo-500' }
};

const STATUS_TONE = { Pending: 'amber', Approved: 'emerald', Rejected: 'rose', Cancelled: 'slate' };
const PAY_TONE = { Paid: 'emerald', Unpaid: 'rose', Pending: 'amber' };

function Pill({ tone = 'slate', children }) {
  const t = TONES[tone] || TONES.slate;
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${t.pill}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${t.dot}`} />
      {children}
    </span>
  );
}

function TypePill({ type }) {
  if (type === 'Emergency') return <Pill tone="indigo">Emergency</Pill>;
  if (type === 'Unpaid') return <Pill tone="slate">Unpaid</Pill>;
  return <Pill tone="blue">Regular</Pill>;
}

const ICON_TONE = {
  blue: 'bg-blue-50 text-[#246BDE] border-blue-100',
  emerald: 'bg-emerald-50 text-emerald-600 border-emerald-100',
  amber: 'bg-amber-50 text-amber-600 border-amber-100',
  rose: 'bg-rose-50 text-rose-600 border-rose-100',
  indigo: 'bg-indigo-50 text-indigo-600 border-indigo-100',
  slate: 'bg-slate-50 text-slate-600 border-slate-200'
};

function StatCard({ label, value, icon, tone = 'blue', footnote, highlight }) {
  return (
    <div className={`rounded-xl border p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5 ${highlight ? 'border-[#246BDE]/40 bg-blue-50/40 ring-1 ring-[#246BDE]/20' : 'border-[#E2E8F0] bg-white'}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</p>
          <p className={`mt-1 font-display text-2xl font-bold tabular-nums ${highlight ? 'text-[#1A56B7]' : 'text-[#0F172A]'}`}>{value}</p>
        </div>
        <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${ICON_TONE[tone]}`}>
          {React.createElement(icon, { size: 18 })}
        </div>
      </div>
      {footnote && <p className="mt-3 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">{footnote}</p>}
    </div>
  );
}

function StatSkeleton() {
  return (
    <div className={`${CARD_CLS} p-4 sm:p-5`}>
      <div className="h-3 w-24 animate-pulse rounded-lg bg-slate-100" />
      <div className="mt-3 h-7 w-14 animate-pulse rounded-lg bg-slate-100" />
      <div className="mt-4 h-3 w-full animate-pulse rounded-lg bg-slate-100" />
    </div>
  );
}

function CardHeader({ icon, title, subtitle, right }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
      <div className="flex min-w-0 items-start gap-2.5">
        {React.createElement(icon, { size: 18, className: 'mt-0.5 shrink-0 text-[#246BDE]' })}
        <div className="min-w-0">
          <h2 className="font-display text-[16px] font-bold text-[#0B1B3A]">{title}</h2>
          {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
        </div>
      </div>
      {right}
    </div>
  );
}

function EmptyState({ icon, title, hint }) {
  return (
    <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
      <div className="flex h-11 w-11 items-center justify-center rounded-full border border-blue-100 bg-blue-50 text-[#246BDE]">
        {React.createElement(icon, { size: 18 })}
      </div>
      <p className="mt-3 text-sm font-semibold text-[#0F172A]">{title}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

function Alert({ type, children }) {
  const map = {
    error: { cls: 'border-rose-200 bg-rose-50 text-rose-700', Icon: AlertCircle, role: 'alert' },
    warning: { cls: 'border-amber-200 bg-amber-50 text-amber-800', Icon: AlertTriangle, role: 'alert' },
    info: { cls: 'border-blue-200 bg-blue-50 text-[#1A56B7]', Icon: Info, role: 'status' },
    success: { cls: 'border-emerald-200 bg-emerald-50 text-emerald-700', Icon: CheckCircle2, role: 'status' }
  };
  const m = map[type] || map.info;
  return (
    <div role={m.role} className={`flex items-start gap-2 rounded-lg border px-4 py-3 text-xs font-medium ${m.cls}`}>
      <m.Icon size={16} className="mt-px shrink-0" />
      <span className="min-w-0 break-words">{children}</span>
    </div>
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
      className="fixed inset-0 z-[9999] flex items-end justify-center bg-[#07152F]/60 backdrop-blur-[3px] sm:items-center sm:p-4"
      onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onCancel(); }}
    >
      <div role="dialog" aria-modal="true" aria-labelledby="withdraw-title" className="shm-menu flex max-h-[94vh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl border border-[#E2E8F0] bg-white shadow-[0_24px_60px_-20px_rgba(7,21,47,0.55)] sm:rounded-2xl">
        <div className="flex items-center justify-between gap-3 px-5 py-4 text-white" style={{ background: 'linear-gradient(110deg, #07152F 0%, #0B1B3A 60%, #102A5A 100%)' }}>
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 ring-1 ring-white/15"><Undo2 size={16} /></div>
            <div>
              <h3 id="withdraw-title" className="font-display text-lg font-bold">Withdraw request?</h3>
              <p className="text-xs text-slate-300">This cannot be undone.</p>
            </div>
          </div>
          <button type="button" aria-label="Close" disabled={busy} onClick={onCancel} className={`rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white ${FOCUS_CLS}`}><X size={16} /></button>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-5 py-4 text-[13px] text-slate-700 sm:px-6">
          <p>
            Your pending {request.leave_type === 'Emergency' ? 'emergency' : request.leave_type === 'Unpaid' ? 'unpaid' : 'regular'} leave for{' '}
            <strong>{formatISTDate(request.final_from_date || request.requested_from_date)}</strong> to{' '}
            <strong>{formatISTDate(request.final_to_date || request.requested_to_date)}</strong> will be withdrawn and any reserved days released.
          </p>
          {error && <Alert type="error">{error}</Alert>}
        </div>
        <div className="flex flex-col-reverse gap-2 border-t border-slate-100 bg-[#F8FAFC] px-5 py-3.5 sm:flex-row sm:justify-end sm:px-6">
          <button type="button" disabled={busy} onClick={onCancel} className={`h-10 rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 ${FOCUS_CLS}`}>Keep request</button>
          <button type="button" disabled={busy} onClick={onConfirm} className={`inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-rose-600 px-4 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60 ${FOCUS_CLS}`}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Undo2 size={14} />}
            Withdraw
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

function HistoryPanel({ entry }) {
  if (!entry || entry.loading) {
    return <div className="space-y-2"><div className="h-4 w-2/3 animate-pulse rounded-lg bg-slate-100" /><div className="h-4 w-1/2 animate-pulse rounded-lg bg-slate-100" /></div>;
  }
  if (entry.error) return <Alert type="error">{entry.error}</Alert>;
  if (!entry.items.length) return <p className="text-xs text-slate-500">No history recorded.</p>;
  return (
    <ol className="space-y-2.5 border-l border-slate-200 pl-4">
      {entry.items.map((h, i) => (
        <li key={i} className="relative text-xs">
          <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#246BDE]" />
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-semibold text-[#0F172A]">{h.action}</span>
            {h.pay_status && <Pill tone={PAY_TONE[h.pay_status]}>{h.pay_status}</Pill>}
            <span className="text-slate-400">{formatISTDateTime(h.created_at)}</span>
          </div>
          <p className="mt-0.5 text-slate-500">
            {h.actor_name ? `${h.actor_name}${h.actor_role ? ` (${h.actor_role})` : ''}` : (h.actor_role || 'System')}
            {h.balance_before != null && h.balance_after != null && ` · Balance ${h.balance_before} → ${h.balance_after}`}
          </p>
          {h.remark && <p className="mt-0.5 break-words italic text-slate-600">"{h.remark}"</p>}
        </li>
      ))}
    </ol>
  );
}

function RowActions({ req, expanded, onToggleHistory, onWithdraw }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {req.document_url && (
        <button type="button" onClick={() => viewProtectedFile(req.document_url, 'leave-document')} className={`inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 ${FOCUS_CLS}`}>
          <Eye size={13} /> Document
        </button>
      )}
      <button type="button" aria-expanded={expanded} onClick={onToggleHistory} className={`inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 ${FOCUS_CLS}`}>
        <History size={13} /> History {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
      </button>
      {req.status === 'Pending' && (
        <button type="button" onClick={onWithdraw} className={`inline-flex h-9 items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100 ${FOCUS_CLS}`}>
          <Undo2 size={13} /> Withdraw
        </button>
      )}
    </div>
  );
}

const reqFrom = (r) => r.final_from_date || r.requested_from_date;
const reqTo = (r) => r.final_to_date || r.requested_to_date;

// ---------- page ----------

export default function LeaveRequests() {
  const { user } = useAuth();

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

  let blockHint = '';
  if (summary && form.leaveType === 'Regular' && days != null && days > available) {
    blockHint = available > 0
      ? `This request needs ${days} day${days === 1 ? '' : 's'} but you have only ${available} paid leave${available === 1 ? '' : 's'} available.`
      : 'You have no paid leaves available. Apply for emergency or unpaid leave instead.';
  } else if (summary && form.leaveType === 'Emergency' && available > 0) {
    blockHint = `Use your ${available} paid leave${available === 1 ? '' : 's'} first. Emergency leave is only available when your paid balance is 0.`;
  }
  const dateOrderError = form.fromDate && form.toDate && form.fromDate > form.toDate ? 'From date cannot be after To date.' : '';
  const canSubmit = !submitting && !blockHint && !dateOrderError && form.reason.trim() && days != null && days > 0;

  const handleFile = (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const ext = f.name.split('.').pop()?.toLowerCase();
    if (!ACCEPTED_EXT.includes(ext)) {
      setFileError('Unsupported file type. Use PDF, JPG, PNG, DOC or DOCX.');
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
  const today = localTodayStr();

  return (
    <div className="mx-auto flex w-full max-w-[1480px] flex-col gap-6 pb-8">

      {/* Banner */}
      <div className="relative overflow-hidden rounded-2xl border border-[#1E3A6E] p-6 text-white shadow-sm" style={{ background: 'linear-gradient(90deg, #07152F 0%, #0B1B3A 50%, #102A5A 100%)' }}>
        <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-[#246BDE]/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-1/3 h-56 w-56 rounded-full bg-[#246BDE]/20 blur-3xl" />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-blue-200">
              <Calendar size={12} /> Leave management
            </span>
            <h1 className="mt-2 font-display text-[26px] font-extrabold leading-tight sm:text-[30px]">Leave requests</h1>
            <p className="mt-1 text-xs text-slate-300 lg:text-sm">You earn 1 paid leave each month and unused days carry forward. Sundays and company holidays are not counted.</p>
          </div>
          <button type="button" onClick={refreshAll} className={`inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-white/20 bg-white/10 px-4 text-xs font-semibold text-white hover:bg-white/15 sm:w-auto ${FOCUS_CLS}`}>
            <RefreshCw size={14} className={loading || balanceLoading ? 'animate-spin' : ''} /> Refresh
          </button>
        </div>
      </div>

      {feedback.text && <Alert type={feedback.type === 'error' ? 'error' : feedback.type === 'success' ? 'success' : 'info'}>{feedback.text}</Alert>}

      {/* Balance cards */}
      {balanceError && !summary ? (
        <div className={`${CARD_CLS} flex flex-col items-center gap-3 px-4 py-8 text-center`}>
          <div className="flex h-11 w-11 items-center justify-center rounded-full border border-rose-100 bg-rose-50 text-rose-600"><AlertCircle size={18} /></div>
          <div>
            <p className="text-sm font-semibold text-[#0F172A]">Couldn't load your leave balance</p>
            <p className="mt-1 text-xs text-slate-500">{balanceError}</p>
          </div>
          <button type="button" onClick={() => { setBalanceLoading(true); setBalanceError(''); fetchBalance(); }} className={`inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 ${FOCUS_CLS}`}>
            <RefreshCw size={13} /> Retry
          </button>
        </div>
      ) : balanceLoading && !summary ? (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:gap-5 xl:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => <StatSkeleton key={i} />)}
        </div>
      ) : summary ? (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:gap-5 xl:grid-cols-6">
          <StatCard highlight label="Available paid leaves" value={summary.available ?? 0} icon={Wallet} tone="blue" footnote={`As of ${formatMonth(summary.month)}`} />
          <StatCard label="This month" value={summary.currentMonthAllocation ?? 0} icon={CalendarPlus} tone="emerald" footnote="Allocated this month" />
          <StatCard label="Carried forward" value={summary.carriedForward ?? 0} icon={History} tone="indigo" footnote="From earlier months" />
          <StatCard label="Paid leaves used" value={summary.paidUsed ?? 0} icon={CheckCircle2} tone="amber" footnote={`Of ${summary.totalAllocated ?? 0} allocated in total`} />
          <StatCard label="Emergency requests" value={emergency.total ?? 0} icon={Siren} tone="rose" footnote={`${emergency.pending ?? 0} pending · ${emergency.approved ?? 0} approved · ${emergency.rejected ?? 0} rejected`} />
          <StatCard label="Unpaid leaves" value={summary.unpaidDays ?? 0} icon={CircleSlash} tone="slate" footnote="Days marked unpaid" />
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">

        {/* Apply form */}
        <div className={`${CARD_CLS} lg:col-span-5 self-start`}>
          <CardHeader icon={Send} title="Apply for leave" subtitle="Requests are reviewed by HR." />
          <form onSubmit={handleSubmit} className="space-y-4 px-5 py-5" noValidate>

            <div>
              <span className="mb-1.5 block text-xs font-semibold text-slate-700">Leave type</span>
              <div role="radiogroup" aria-label="Leave type" className="grid grid-cols-3 rounded-lg bg-slate-100 p-0.5">
                {[['Regular', 'Paid leave'], ['Emergency', 'Emergency'], ['Unpaid', 'Unpaid leave']].map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    role="radio"
                    aria-checked={form.leaveType === val}
                    onClick={() => setForm(f => ({ ...f, leaveType: val }))}
                    className={`h-9 rounded-md px-2 text-xs ${FOCUS_CLS} ${form.leaveType === val ? 'bg-white font-semibold text-[#246BDE] shadow-[0_1px_2px_rgba(15,23,42,0.08)]' : 'text-slate-600 hover:text-slate-900'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500">
                {form.leaveType === 'Regular'
                  ? 'Uses your paid leave balance. Days are deducted only when approved.'
                  : form.leaveType === 'Emergency'
                  ? 'Only when your paid balance is 0. Approved is paid; rejected is recorded as unpaid.'
                  : 'Time off without pay. Needs approval and never uses your paid leave balance.'}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="leave-from" className="mb-1.5 block text-xs font-semibold text-slate-700">From date</label>
                <input
                  id="leave-from"
                  type="date"
                  required
                  min={today}
                  value={form.fromDate}
                  onChange={(e) => setForm(f => ({ ...f, fromDate: e.target.value, toDate: f.toDate && f.toDate < e.target.value ? e.target.value : f.toDate }))}
                  className={`${INPUT_CLS} cursor-pointer`}
                />
              </div>
              <div>
                <label htmlFor="leave-to" className="mb-1.5 block text-xs font-semibold text-slate-700">To date</label>
                <input
                  id="leave-to"
                  type="date"
                  required
                  min={form.fromDate || today}
                  value={form.toDate}
                  onChange={(e) => setForm(f => ({ ...f, toDate: e.target.value }))}
                  className={`${INPUT_CLS} cursor-pointer`}
                />
              </div>
            </div>

            <div>
              <label htmlFor="leave-days" className="mb-1.5 block text-xs font-semibold text-slate-700">Number of days</label>
              <div className="relative">
                <input
                  id="leave-days"
                  readOnly
                  tabIndex={-1}
                  value={!previewKey ? '-' : previewReady ? (preview.error ? '-' : String(days)) : 'Calculating...'}
                  className={`${INPUT_CLS} cursor-default font-semibold tabular-nums`}
                />
                {previewKey && !previewReady && <Loader2 size={14} className="absolute right-3 top-3 animate-spin text-slate-400" />}
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500">Sundays and company holidays are excluded.</p>
              {previewReady && preview.error && <p className="mt-1 text-[11px] text-rose-600">{preview.error}</p>}
              {previewReady && !preview.error && days === 0 && <p className="mt-1 text-[11px] text-amber-700">The selected range has no working days.</p>}
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label htmlFor="leave-reason" className="text-xs font-semibold text-slate-700">Reason <span className="text-rose-600">*</span></label>
                <span className="text-[11px] tabular-nums text-slate-400">{form.reason.length}/{REASON_MAX}</span>
              </div>
              <textarea
                id="leave-reason"
                required
                rows={4}
                maxLength={REASON_MAX}
                value={form.reason}
                onChange={(e) => setForm(f => ({ ...f, reason: e.target.value }))}
                placeholder="e.g. Medical appointment, family emergency, personal commitment..."
                className="w-full resize-none rounded-lg border border-slate-200 bg-[#F8FAFC] p-3 text-[13px] text-slate-900 outline-none placeholder:text-slate-400 focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15"
              />
            </div>

            <div>
              <span className="mb-1.5 block text-xs font-semibold text-slate-700">Supporting document <span className="font-normal text-slate-400">(optional)</span></span>
              <input ref={fileInputRef} id="leave-doc" type="file" accept=".pdf,.jpg,.jpeg,.png,.doc,.docx" onChange={handleFile} className="sr-only" />
              {file ? (
                <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2">
                  <Paperclip size={14} className="shrink-0 text-[#246BDE]" />
                  <span className="min-w-0 flex-1 truncate text-xs font-medium text-slate-800">{file.name}</span>
                  <span className="shrink-0 text-[11px] text-slate-400">{(file.size / 1024 / 1024).toFixed(2)} MB</span>
                  <button type="button" aria-label="Remove file" onClick={() => setFile(null)} className={`rounded-md p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-800 ${FOCUS_CLS}`}><X size={14} /></button>
                </div>
              ) : (
                <label htmlFor="leave-doc" className="flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 bg-white text-xs font-semibold text-slate-600 hover:border-[#246BDE] hover:text-[#246BDE]">
                  <Upload size={14} /> Attach file
                </label>
              )}
              <p className="mt-1.5 text-[11px] text-slate-500">PDF, JPG, PNG, DOC or DOCX, up to 5 MB.</p>
              {fileError && <p className="mt-1 text-[11px] text-rose-600">{fileError}</p>}
            </div>

            {blockHint && <Alert type="warning">{blockHint}</Alert>}
            {formError && <Alert type="error">{formError}</Alert>}

            <button
              type="submit"
              disabled={!canSubmit}
              className={`inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#246BDE] px-4 text-xs font-semibold text-white hover:bg-[#1A56B7] disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_CLS}`}
            >
              {submitting ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
              Submit leave request
            </button>
          </form>
        </div>

        {/* Right column */}
        <div className="flex min-w-0 flex-col gap-6 lg:col-span-7">

          {/* My applications */}
          <div className={CARD_CLS}>
            <CardHeader
              icon={ListChecks}
              title="My applications"
              subtitle={listTab === 'active' ? 'Awaiting a decision' : 'Approved, rejected and withdrawn'}
              right={
                <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
                  {[['active', 'Active', activeRequests.length, Clock], ['past', 'Past', pastRequests.length, ListChecks]].map(([key, label, count, tabIcon]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setListTab(key)}
                      className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs ${FOCUS_CLS} ${listTab === key ? 'bg-white font-semibold text-[#246BDE] shadow-[0_1px_2px_rgba(15,23,42,0.08)]' : 'text-slate-600 hover:text-slate-900'}`}
                    >
                      {React.createElement(tabIcon, { size: 13 })} {label}
                      <span className="rounded-full bg-slate-200/70 px-1.5 text-[10px] font-semibold tabular-nums text-slate-600">{count}</span>
                    </button>
                  ))}
                </div>
              }
            />

            {listError && <div className="px-5 pt-4"><Alert type="error">{listError}</Alert></div>}

            {loading ? (
              <div className="space-y-3 p-5">
                {[0, 1, 2].map(i => <div key={i} className="h-14 animate-pulse rounded-lg bg-slate-100" />)}
              </div>
            ) : rows.length === 0 ? (
              listTab === 'active'
                ? <EmptyState icon={Calendar} title="No active leave requests" hint="Use the form to apply for leave." />
                : <EmptyState icon={ListChecks} title="No past leave requests" hint="Decided and withdrawn requests will appear here." />
            ) : (
              <>
                {/* Table md+ */}
                <div className="hidden md:block">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="px-4 py-2.5">Type</th>
                        <th className="px-4 py-2.5">Dates</th>
                        <th className="px-4 py-2.5 text-right">Days</th>
                        <th className="px-4 py-2.5">Reason</th>
                        <th className="px-4 py-2.5">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {rows.map(req => (
                        <React.Fragment key={req.id}>
                          <tr className="align-top hover:bg-slate-50/70">
                            <td className="px-4 py-3"><TypePill type={req.leave_type} /></td>
                            <td className="whitespace-nowrap px-4 py-3 text-slate-800">
                              <div className="font-medium">{formatISTDate(reqFrom(req))}</div>
                              <div className="text-slate-500">to {formatISTDate(reqTo(req))}</div>
                            </td>
                            <td className="px-4 py-3 text-right font-semibold tabular-nums text-slate-800">{req.leave_days ?? '-'}</td>
                            <td className="max-w-[260px] px-4 py-3">
                              <p className="break-words text-slate-800">{req.reason}</p>
                              {req.hr_remark && (
                                <p className="mt-1 break-words text-[11px] text-slate-500">
                                  <span className="font-semibold text-slate-600">HR ({req.action_by_name || 'Management'}):</span> <span className="italic">"{req.hr_remark}"</span>
                                </p>
                              )}
                              <p className="mt-1 text-[11px] text-slate-400">
                                {req.status === 'Pending' ? `Applied ${formatISTDateTime(req.created_at)}` : `Decided ${formatISTDateTime(req.cancelled_at || req.decision_at || req.updated_at)}`}
                              </p>
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex flex-col items-start gap-1.5">
                                <Pill tone={STATUS_TONE[req.status]}>{req.status}</Pill>
                                {req.pay_status && <Pill tone={PAY_TONE[req.pay_status]}>{req.pay_status}</Pill>}
                              </div>
                            </td>
                          </tr>
                          <tr>
                            <td colSpan={5} className="px-4 pb-3 pt-0">
                              <RowActions req={req} expanded={!!expanded[req.id]} onToggleHistory={() => toggleHistory(req.id)} onWithdraw={() => openWithdraw(req)} />
                              {expanded[req.id] && <div className="mt-3 rounded-lg border border-slate-100 bg-[#F8FAFC] p-3"><HistoryPanel entry={historyMap[req.id]} /></div>}
                            </td>
                          </tr>
                        </React.Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Cards mobile */}
                <ul className="divide-y divide-slate-100 md:hidden">
                  {rows.map(req => (
                    <li key={req.id} className="space-y-3 px-4 py-4">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <TypePill type={req.leave_type} />
                        <Pill tone={STATUS_TONE[req.status]}>{req.status}</Pill>
                        {req.pay_status && <Pill tone={PAY_TONE[req.pay_status]}>{req.pay_status}</Pill>}
                      </div>
                      <div className="grid grid-cols-3 gap-2 rounded-lg border border-slate-100 bg-[#F8FAFC] p-3 text-[11px]">
                        <div><span className="block text-[10px] font-semibold uppercase text-slate-400">From</span><strong className="text-slate-800">{formatISTDate(reqFrom(req))}</strong></div>
                        <div><span className="block text-[10px] font-semibold uppercase text-slate-400">To</span><strong className="text-slate-800">{formatISTDate(reqTo(req))}</strong></div>
                        <div><span className="block text-[10px] font-semibold uppercase text-slate-400">Days</span><strong className="tabular-nums text-slate-800">{req.leave_days ?? '-'}</strong></div>
                      </div>
                      <p className="break-words text-[13px] text-slate-800">{req.reason}</p>
                      {req.hr_remark && (
                        <p className="break-words rounded-lg border border-blue-100 bg-blue-50/60 p-2.5 text-xs text-slate-700">
                          <span className="font-semibold">HR ({req.action_by_name || 'Management'}):</span> <span className="italic">"{req.hr_remark}"</span>
                        </p>
                      )}
                      <p className="text-[11px] text-slate-400">
                        {req.status === 'Pending' ? `Applied ${formatISTDateTime(req.created_at)}` : `Decided ${formatISTDateTime(req.cancelled_at || req.decision_at || req.updated_at)}`}
                      </p>
                      <RowActions req={req} expanded={!!expanded[req.id]} onToggleHistory={() => toggleHistory(req.id)} onWithdraw={() => openWithdraw(req)} />
                      {expanded[req.id] && <div className="rounded-lg border border-slate-100 bg-[#F8FAFC] p-3"><HistoryPanel entry={historyMap[req.id]} /></div>}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>

          {/* Allocation history */}
          <div className={CARD_CLS}>
            <button
              type="button"
              aria-expanded={allocOpen}
              onClick={() => setAllocOpen(o => !o)}
              className={`flex w-full items-center justify-between gap-3 px-5 py-4 text-left ${FOCUS_CLS}`}
            >
              <span className="flex items-start gap-2.5">
                <FileText size={18} className="mt-0.5 shrink-0 text-[#246BDE]" />
                <span>
                  <span className="block font-display text-[16px] font-bold text-[#0B1B3A]">Monthly allocation history</span>
                  <span className="block text-xs text-slate-500">{allocations.length} month{allocations.length === 1 ? '' : 's'} recorded</span>
                </span>
              </span>
              {allocOpen ? <ChevronUp size={16} className="text-slate-500" /> : <ChevronDown size={16} className="text-slate-500" />}
            </button>
            {allocOpen && (
              <div className="border-t border-slate-100">
                {balanceLoading && !summary ? (
                  <div className="space-y-2 p-5">{[0, 1].map(i => <div key={i} className="h-8 animate-pulse rounded-lg bg-slate-100" />)}</div>
                ) : allocations.length === 0 ? (
                  <EmptyState icon={CalendarPlus} title="No allocations yet" hint="Your monthly paid leave grants will appear here." />
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="px-4 py-2.5 sm:px-5">Month</th>
                        <th className="px-4 py-2.5 text-right sm:px-5">Granted</th>
                        <th className="px-4 py-2.5 text-right sm:px-5">Carried in</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {allocations.map((a, i) => (
                        <tr key={`${a.alloc_month}-${i}`} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2.5 font-medium text-slate-800 sm:px-5">{formatMonth(a.alloc_month)}</td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-slate-800 sm:px-5">{a.days}</td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-slate-500 sm:px-5">{a.carried_in ?? 0}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </div>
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
  );
}
