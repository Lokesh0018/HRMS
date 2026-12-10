import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Loader2, AlertTriangle, History, AlertCircle } from 'lucide-react';
import { api } from '../../../api/client';
import { useEscape, fmtDateTime } from './format';
import {
  cn, buttonClass, CARD as UI_CARD, FIELD as UI_FIELD, Badge, Callout, IconButton, EmptyState, Skeleton
} from '../../../components/ui';

/* ---------------------------------------------------------------------------
 * Payroll mini UI kit — every name/signature is kept so all payroll screens
 * inherit the shared design-system look (tokens from src/components/ui).
 * ------------------------------------------------------------------------- */

export const CARD = UI_CARD;
export const FIELD = UI_FIELD.input;
export const PRIMARY_BTN = buttonClass({ variant: 'primary' });
export const SUCCESS_BTN = buttonClass({ variant: 'success' });
export const DANGER_BTN = buttonClass({ variant: 'danger' });
export const SOFT_DANGER_BTN = buttonClass({ variant: 'danger-soft' });
export const GHOST_BTN = buttonClass({ variant: 'secondary' });
export const ICON_BTN = cn(buttonClass({ variant: 'secondary' }), 'h-9 w-9 px-0 text-ink-3 hover:text-ink');
export const OVERLAY = 'fixed inset-0 z-[9999] flex items-end justify-center bg-brand-950/50 sm:items-center sm:p-4';
// Bottom sheet on phones (sticky header/footer, scrolling body), centred dialog from sm up
export const PANEL = 'shm-sheet glass-strong flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[24px] outline-none sm:max-h-[90vh] sm:rounded-card';

// Run status → Badge tone (Draft neutral, Generated brand, Under Review gold, Approved navy, Finalized/Paid success)
const STATUS_TONES = {
  Draft: 'neutral',
  Generated: 'brand',
  'Under Review': 'warning',
  Approved: 'navy',
  Finalized: 'success',
  Paid: 'success',
  Preview: 'info'
};

export function StatusPill({ status }) {
  const s = status || 'Draft';
  return <Badge tone={STATUS_TONES[s] || 'neutral'} dot>{s}</Badge>;
}

const CHIP_TONES = { slate: 'neutral', amber: 'warning', rose: 'danger', purple: 'brand' };

export function Chip({ tone = 'slate', children, title }) {
  return <Badge tone={CHIP_TONES[tone] || 'neutral'} size="xs" title={title}>{children}</Badge>;
}

const ALERT_TONES = { error: 'danger', success: 'success', warning: 'warning', info: 'info' };

export function Alert({ type = 'error', children }) {
  return (
    <Callout tone={ALERT_TONES[type] || 'danger'} icon={AlertCircle}>
      {children}
    </Callout>
  );
}

export function Modal({ id, icon, title, subtitle, onClose, busy, width = 'max-w-xl', children, footer, headerExtra }) {
  useEscape(true, () => { if (!busy) onClose(); });
  return createPortal(
    <div className={OVERLAY} onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby={id} className={`${PANEL} ${width}`}>
        <span className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-line-strong sm:hidden" aria-hidden="true" />
        <div className="shrink-0 border-b border-line px-5 py-4 max-sm:px-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-500" aria-hidden="true">
                {React.createElement(icon, { size: 18 })}
              </span>
              <div className="min-w-0">
                <h2 id={id} className="truncate font-display text-base font-semibold leading-6 text-ink">{title}</h2>
                {subtitle && <p className="mt-0.5 truncate text-[13px] leading-5 text-ink-3">{subtitle}</p>}
              </div>
            </div>
            <IconButton icon={X} label="Close" size="sm" onClick={onClose} disabled={busy} />
          </div>
          {headerExtra}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 max-sm:px-4">{children}</div>
        {footer && (
          <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-line bg-subtle px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] max-sm:px-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end [&>*]:w-full [&>*]:max-sm:h-11 sm:[&>*]:w-auto">{footer}</div>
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
      <div className="space-y-3 text-sm leading-6 text-ink-2">
        {cfg.body}
        {cfg.needsReason && (
          <div>
            <label htmlFor="confirm-reason" className={UI_FIELD.label}>Reason <span className="text-danger-600" aria-hidden="true">*</span></label>
            <textarea id="confirm-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} className={UI_FIELD.textarea} />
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
    return <div className="space-y-2" aria-hidden="true">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-14 rounded-lg" />)}</div>;
  }
  if (state.error) return <Alert>{state.error}</Alert>;
  if (!state.audit.length) {
    return <EmptyState icon={History} title="No changes recorded yet" description="Edits and status changes will appear here." />;
  }
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-card border border-line">
      {state.audit.map((a, i) => (
        <li key={i} className="space-y-1.5 px-4 py-3 text-[13px] max-sm:px-3">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-mono text-xs font-semibold text-ink">{a.field}</span>
            <span className="break-all font-mono text-xs text-ink-3">{String(a.old_value ?? '—')}</span>
            <span aria-hidden="true" className="text-ink-4">→</span>
            <span className="break-all font-mono text-xs font-semibold text-ink">{String(a.new_value ?? '—')}</span>
            {!userId && a.employee_name && <Chip>{a.employee_name}{a.employee_id ? ` · ${a.employee_id}` : ''}</Chip>}
          </div>
          {a.reason && <p className="break-words text-ink-2">Reason: {a.reason}</p>}
          <p className="text-xs text-ink-3">{a.actor_name || 'System'}{a.actor_role ? ` (${a.actor_role})` : ''} · {fmtDateTime(a.created_at)}</p>
        </li>
      ))}
    </ul>
  );
}
