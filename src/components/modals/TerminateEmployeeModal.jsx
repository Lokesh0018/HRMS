import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, UserX, AlertTriangle, LogOut, Lock, Archive, Check } from 'lucide-react';
import { api } from '../../api/client';
import { ProtectedAvatar } from '../../utils/fileClient';
import { Button, IconButton, SectionLabel, FIELD, cn } from '../ui';

const MIN = 5;   // server requires >= 5 characters
const MAX = 500;
const PRESETS = ['Resignation', 'End of internship', 'Contract ended', 'Performance', 'Misconduct', 'Mutual separation'];

/**
 * Confirm-and-reason dialog for POST /employees/terminate/:id.
 * Mount only while open. Props: employee, onClose(), onTerminated(message)
 */
export default function TerminateEmployeeModal({ employee: e, onClose, onTerminated }) {
  const [reason, setReason] = useState('');
  const [ack, setAck] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [touched, setTouched] = useState(false);
  const textRef = useRef(null);

  const trimmed = reason.trim();
  const tooShort = trimmed.length < MIN;
  const canSubmit = !tooShort && ack && !submitting;

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const t = setTimeout(() => textRef.current?.focus(), 40);
    return () => { clearTimeout(t); document.body.style.overflow = prev; };
  }, []);

  useEffect(() => {
    const onKey = (ev) => { if (ev.key === 'Escape' && !submitting) { ev.stopPropagation(); onClose(); } };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [submitting, onClose]);

  const applyPreset = (p) => {
    setError('');
    setReason((r) => {
      const t = r.trim();
      if (!t || PRESETS.includes(t)) return p;          // replace a bare preset
      return t.startsWith(p) ? r : `${p} — ${t}`;      // prefix the admin's own note
    });
    textRef.current?.focus();
  };

  const handleSubmit = async (ev) => {
    ev.preventDefault();
    setTouched(true);
    if (tooShort) { setError(`Please give a reason of at least ${MIN} characters.`); return; }
    if (!ack) { setError('Please confirm you understand this can’t be undone here.'); return; }
    setSubmitting(true);
    setError('');
    try {
      const res = await api.post(`/employees/terminate/${e.id}`, { reason: trimmed });
      onTerminated?.(res?.message || `${e.full_name}’s access has been terminated.`);
      onClose();
    } catch (err) {
      setError(err.data?.error || err.message || 'Failed to terminate employee.');
    } finally {
      setSubmitting(false);
    }
  };

  const showLenHint = touched && tooShort;

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-end justify-center bg-brand-950/50 sm:items-center sm:p-4"
      onMouseDown={(ev) => { if (ev.target === ev.currentTarget && !submitting) onClose(); }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="term-title"
        aria-describedby="term-desc"
        className="shm-menu flex max-h-[94vh] w-full max-w-lg flex-col overflow-hidden rounded-t-card border border-line bg-surface shadow-pop sm:rounded-card"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-danger-50 text-danger-600" aria-hidden="true">
              <UserX size={18} />
            </span>
            <div className="min-w-0">
              <h2 id="term-title" className="font-display text-base font-semibold leading-6 text-ink">Terminate access</h2>
              <p id="term-desc" className="mt-0.5 text-[13px] leading-5 text-ink-3">
                This removes <strong className="font-semibold text-ink-2">{e.full_name}</strong> from the active roster.
              </p>
            </div>
          </div>
          <IconButton icon={X} label="Close" size="sm" onClick={onClose} disabled={submitting} />
        </div>

        <form onSubmit={handleSubmit} noValidate className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
            {/* Who */}
            <div className="flex items-center gap-3 rounded-lg border border-line bg-subtle p-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-50 text-sm font-semibold text-brand-600 ring-1 ring-inset ring-brand-100">
                <ProtectedAvatar src={e.avatar_url} alt={e.full_name} fallback={(e.full_name || 'E').charAt(0).toUpperCase()} className="h-full w-full rounded-full object-cover" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-ink">{e.full_name}</p>
                <p className="truncate text-xs text-ink-3">{[e.designation, e.role, e.employee_id].filter(Boolean).join(' · ')}</p>
              </div>
            </div>

            {/* What happens */}
            <div>
              <SectionLabel className="mb-2">What happens</SectionLabel>
              <ul className="space-y-2 text-[13px] leading-5 text-ink-2" aria-label="What happens">
                <li className="flex items-start gap-2.5"><LogOut size={15} className="mt-0.5 shrink-0 text-danger-600" aria-hidden="true" /> Signed out of every active session right away</li>
                <li className="flex items-start gap-2.5"><Lock size={15} className="mt-0.5 shrink-0 text-danger-600" aria-hidden="true" /> Can no longer sign in to the portal</li>
                <li className="flex items-start gap-2.5"><Archive size={15} className="mt-0.5 shrink-0 text-ink-3" aria-hidden="true" /> Moved to <strong className="font-semibold text-ink">Past employees</strong> — records, payslips and documents are kept</li>
              </ul>
            </div>

            {/* Reason */}
            <div>
              <div className="mb-1.5 flex items-baseline justify-between gap-2">
                <label htmlFor="term-reason" className="text-[13px] font-medium text-ink-2">
                  Reason for leaving <span className="text-danger-600" aria-hidden="true">*</span>
                </label>
                <span className={cn('text-xs tabular-nums', showLenHint ? 'text-danger-700' : 'text-ink-3')} aria-live="polite">
                  {trimmed.length < MIN ? `${MIN - trimmed.length} more character${MIN - trimmed.length === 1 ? '' : 's'} needed` : `${reason.length}/${MAX}`}
                </span>
              </div>
              <div className="mb-2 flex flex-wrap gap-1.5" role="group" aria-label="Common reasons">
                {PRESETS.map((p) => {
                  const on = trimmed === p || trimmed.startsWith(`${p} —`);
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => applyPreset(p)}
                      aria-pressed={on}
                      className={cn(
                        'h-7 cursor-pointer rounded-full border px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500',
                        on ? 'border-danger-200 bg-danger-50 text-danger-700' : 'border-line bg-surface text-ink-2 hover:bg-subtle hover:text-ink'
                      )}
                    >
                      {p}
                    </button>
                  );
                })}
              </div>
              <textarea
                id="term-reason"
                ref={textRef}
                rows={3}
                maxLength={MAX}
                value={reason}
                onChange={(ev) => { setReason(ev.target.value); setError(''); }}
                onBlur={() => setTouched(true)}
                aria-invalid={showLenHint}
                aria-describedby="term-reason-hint"
                placeholder="Add details, e.g. last working day, notice period served, handover status…"
                className={cn(FIELD.textarea, 'resize-none')}
              />
              <p id="term-reason-hint" className={FIELD.hint}>Saved on the employee’s record and shown in their details.</p>
            </div>

            {/* Acknowledge */}
            <label className={cn('flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-[13px] leading-5 transition-colors', ack ? 'border-danger-200 bg-danger-50 text-danger-700' : 'border-warning-200 bg-warning-50 text-warning-700')}>
              <span className="relative mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center">
                <input type="checkbox" checked={ack} onChange={(ev) => { setAck(ev.target.checked); setError(''); }} className="peer h-4 w-4 cursor-pointer appearance-none rounded border border-line-strong bg-surface checked:border-danger-600 checked:bg-danger-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500" />
                <Check size={12} strokeWidth={3} className="pointer-events-none absolute hidden text-white peer-checked:block" aria-hidden="true" />
              </span>
              <span>
                <AlertTriangle size={13} className="-mt-0.5 mr-1 inline" aria-hidden="true" />
                I understand this can’t be undone here — the portal has no option to reactivate a terminated account.
              </span>
            </label>

            {error && (
              <div role="alert" className="flex items-start gap-2 rounded-lg border border-danger-200 bg-danger-50 px-3.5 py-2.5 text-[13px] font-medium text-danger-700">
                <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" /><span>{error}</span>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="flex flex-col-reverse gap-2 border-t border-line bg-subtle px-5 py-3 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={onClose} disabled={submitting}>
              Keep employee
            </Button>
            <Button
              type="submit"
              variant="danger"
              disabled={!canSubmit}
              aria-busy={submitting}
              loading={submitting}
              icon={UserX}
            >
              {submitting ? 'Terminating…' : 'Terminate access'}
            </Button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
