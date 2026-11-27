import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Loader2, AlertTriangle, History, AlertCircle } from 'lucide-react';
import { api } from '../../../api/client';
import { useEscape, fmtDateTime } from './format';

export const CARD = 'rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';
export const FIELD = 'h-10 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 text-[13px] text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15 disabled:cursor-not-allowed disabled:opacity-60';
const BTN = 'inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg px-4 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#246BDE] disabled:cursor-not-allowed disabled:opacity-60';
export const PRIMARY_BTN = `${BTN} bg-[#246BDE] text-white shadow-sm hover:bg-[#1A56B7]`;
export const SUCCESS_BTN = `${BTN} bg-emerald-600 text-white shadow-sm hover:bg-emerald-700`;
export const DANGER_BTN = `${BTN} bg-rose-600 text-white shadow-sm hover:bg-rose-700`;
export const SOFT_DANGER_BTN = `${BTN} border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100`;
export const GHOST_BTN = `${BTN} border border-slate-200 bg-white font-medium text-slate-700 hover:bg-slate-50`;
export const ICON_BTN = 'flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-[#0F172A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#246BDE] disabled:cursor-not-allowed disabled:opacity-40';
export const OVERLAY = 'fixed inset-0 z-[9999] flex items-end justify-center bg-[#07152F]/60 backdrop-blur-[3px] sm:items-center sm:p-4';
export const PANEL = 'shm-menu flex max-h-[94vh] w-full flex-col overflow-hidden rounded-t-2xl border border-[#E2E8F0] bg-white shadow-[0_24px_60px_-20px_rgba(7,21,47,0.55)] sm:rounded-2xl';
const MODAL_HEAD_BG = { background: 'linear-gradient(110deg, #07152F 0%, #0B1B3A 60%, #102A5A 100%)' };


const STATUS_TONES = {
  Draft: 'border-slate-200 bg-slate-50 text-slate-600',
  Generated: 'border-blue-200 bg-blue-50 text-blue-700',
  'Under Review': 'border-amber-200 bg-amber-50 text-amber-700',
  Approved: 'border-indigo-200 bg-indigo-50 text-indigo-700',
  Finalized: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  Paid: 'border-emerald-300 bg-emerald-100 text-emerald-800',
  Preview: 'border-purple-200 bg-purple-50 text-purple-700'
};
const DOT_TONES = {
  Draft: 'bg-slate-400', Generated: 'bg-blue-500', 'Under Review': 'bg-amber-500', Approved: 'bg-indigo-500',
  Finalized: 'bg-emerald-500', Paid: 'bg-emerald-600', Preview: 'bg-purple-500'
};

export function StatusPill({ status }) {
  const s = status || 'Draft';
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${STATUS_TONES[s] || STATUS_TONES.Draft}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${DOT_TONES[s] || 'bg-slate-400'}`} aria-hidden="true" />{s}
    </span>
  );
}

export function Chip({ tone = 'slate', children, title }) {
  const tones = {
    slate: 'border-slate-200 bg-slate-50 text-slate-600',
    amber: 'border-amber-200 bg-amber-50 text-amber-700',
    rose: 'border-rose-200 bg-rose-50 text-rose-700',
    purple: 'border-purple-200 bg-purple-50 text-purple-700'
  };
  return <span title={title} className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${tones[tone]}`}>{children}</span>;
}

export function Alert({ type = 'error', children }) {
  const tones = {
    error: 'border-rose-200 bg-rose-50 text-rose-800',
    success: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    warning: 'border-amber-200 bg-amber-50 text-amber-800',
    info: 'border-blue-200 bg-blue-50 text-blue-800'
  };
  return (
    <div role={type === 'error' ? 'alert' : 'status'} className={`flex items-start gap-2.5 rounded-lg border px-4 py-3 text-xs font-medium ${tones[type]}`}>
      <AlertCircle size={16} className="mt-px shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

export function Modal({ id, icon, title, subtitle, onClose, busy, width = 'max-w-xl', children, footer, headerExtra }) {
  useEscape(true, () => { if (!busy) onClose(); });
  return createPortal(
    <div className={OVERLAY} onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby={id} className={`${PANEL} ${width}`}>
        <div className="relative shrink-0 overflow-hidden px-5 py-4 text-white sm:px-6" style={MODAL_HEAD_BG}>
          <div className="pointer-events-none absolute -right-12 -top-16 h-44 w-44 rounded-full bg-[#246BDE]/25 blur-2xl" aria-hidden="true" />
          <div className="relative flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-blue-200 ring-1 ring-white/15" aria-hidden="true">
                {React.createElement(icon, { size: 19 })}
              </span>
              <div className="min-w-0">
                <h2 id={id} className="truncate font-display text-lg font-bold">{title}</h2>
                {subtitle && <p className="truncate text-xs text-slate-300">{subtitle}</p>}
              </div>
            </div>
            <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white disabled:opacity-50">
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          {headerExtra}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6">{children}</div>
        {footer && (
          <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-slate-100 bg-[#F8FAFC] px-5 py-3.5 sm:flex-row sm:justify-end sm:px-6">{footer}</div>
        )}
      </div>
    </div>,
    document.body
  );
}

/**
 * In-page confirm dialog.
 * cfg: { title, body, needsReason, options: [{ value, label, tone }], onConfirm(value, reason) => Promise }
 */
export function ConfirmDialog({ cfg, onClose }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const options = cfg.options || [{ value: true, label: cfg.confirmLabel || 'Confirm', tone: cfg.tone || 'primary' }];
  const toneCls = { primary: PRIMARY_BTN, success: SUCCESS_BTN, danger: DANGER_BTN, softDanger: SOFT_DANGER_BTN, ghost: GHOST_BTN };

  const run = async (value) => {
    if (cfg.needsReason && !reason.trim()) { setError('A reason is required.'); return; }
    setBusy(true); setError('');
    try {
      await cfg.onConfirm(value, reason.trim());
      onClose();
    } catch (err) {
      setError(err.message || 'Action failed.');
      setBusy(false);
    }
  };

  return (
    <Modal
      id="payroll-confirm-title"
      icon={AlertTriangle}
      title={cfg.title}
      subtitle={cfg.subtitle}
      onClose={onClose}
      busy={busy}
      width="max-w-md"
      footer={(
        <>
          <button type="button" onClick={onClose} disabled={busy} className={GHOST_BTN}>Cancel</button>
          {options.map((o) => (
            <button key={String(o.value)} type="button" onClick={() => run(o.value)} disabled={busy} className={toneCls[o.tone] || PRIMARY_BTN}>
              {busy && <Loader2 size={15} className="animate-spin" aria-hidden="true" />}{o.label}
            </button>
          ))}
        </>
      )}
    >
      <div className="space-y-3 text-[13px] leading-relaxed text-slate-600">
        {cfg.body}
        {cfg.needsReason && (
          <div>
            <label htmlFor="confirm-reason" className="mb-1.5 block text-xs font-medium text-slate-700">Reason <span className="text-rose-500" aria-hidden="true">*</span></label>
            <textarea id="confirm-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} className={`${FIELD} h-auto py-2`} />
          </div>
        )}
        {error && <Alert>{error}</Alert>}
      </div>
    </Modal>
  );
}

/** Audit list. userId optional (month-level when omitted). */
export function AuditList({ month, userId }) {
  const [state, setState] = useState({ key: '', audit: [], error: '' });
  const key = `${month}|${userId || ''}`;

  useEffect(() => {
    let cancelled = false;
    const q = userId ? `?userId=${encodeURIComponent(userId)}` : '';
    api.get(`/payroll/runs/${month}/audit${q}`)
      .then((d) => { if (!cancelled) setState({ key, audit: d.audit || [], error: '' }); })
      .catch((err) => { if (!cancelled) setState({ key, audit: [], error: err.message || 'Failed to load audit log.' }); });
    return () => { cancelled = true; };
  }, [month, userId, key]);

  if (state.key !== key) {
    return <div className="space-y-2" aria-hidden="true">{[0, 1, 2].map((i) => <div key={i} className="h-14 animate-pulse rounded-lg bg-slate-100" />)}</div>;
  }
  if (state.error) return <Alert>{state.error}</Alert>;
  if (!state.audit.length) {
    return (
      <div className="flex flex-col items-center py-10 text-center">
        <span className="flex h-11 w-11 items-center justify-center rounded-full border border-blue-100 bg-blue-50 text-[#246BDE]"><History size={20} aria-hidden="true" /></span>
        <p className="mt-3 text-sm font-semibold text-[#0F172A]">No changes recorded yet</p>
        <p className="mt-1 text-xs text-slate-500">Edits and status changes will appear here.</p>
      </div>
    );
  }
  return (
    <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
      {state.audit.map((a, i) => (
        <li key={i} className="space-y-1 px-3.5 py-3 text-xs">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-mono font-semibold text-[#0B1B3A]">{a.field}</span>
            <span className="break-all font-mono text-slate-500">{String(a.old_value ?? '—')}</span>
            <span aria-hidden="true" className="text-slate-400">→</span>
            <span className="break-all font-mono font-semibold text-[#0F172A]">{String(a.new_value ?? '—')}</span>
            {!userId && a.employee_name && <Chip>{a.employee_name}{a.employee_id ? ` · ${a.employee_id}` : ''}</Chip>}
          </div>
          {a.reason && <p className="text-slate-600">Reason: {a.reason}</p>}
          <p className="text-[11px] text-slate-400">{a.actor_name || 'System'}{a.actor_role ? ` (${a.actor_role})` : ''} · {fmtDateTime(a.created_at)}</p>
        </li>
      ))}
    </ul>
  );
}
