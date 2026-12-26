import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, UserX, AlertTriangle, LogOut, Lock, Archive, Check, CalendarX2 } from 'lucide-react';
import { api } from '../../api/client';
import { ProtectedAvatar } from '../../utils/fileClient';
import { Button, IconButton, SectionLabel, FIELD, cn } from '../ui';
import { getIndianTodayStr } from '../../utils/timezone';

// Dates arrive as 'YYYY-MM-DD' or as an ISO timestamp (UTC): read timestamps as the IST calendar day
const toYMD = (v) => {
  if (!v) return '';
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? '' : getIndianTodayStr(d);
};
const longDate = (ymd) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
};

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
  // Last working day: today by default; a past date is allowed (backdated exit), never a future one
  const today = getIndianTodayStr();
  const joined = /^\d{4}-\d{2}-\d{2}$/.test(toYMD(e.joining_date)) ? toYMD(e.joining_date) : '';
  const [endDate, setEndDate] = useState(today);
  const dateError = !endDate ? 'Pick the termination date.'
    : endDate > today ? 'The termination date can’t be in the future.'
    : joined && endDate < joined ? `The termination date can’t be before the joining date (${longDate(joined)}).` : '';
  const backdated = !dateError && endDate < today;
  const textRef = useRef(null);

  const trimmed = reason.trim();
  const tooShort = trimmed.length < MIN;
  const canSubmit = !tooShort && ack && !dateError && !submitting;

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
    if (dateError) { setError(dateError); return; }
    if (!ack) { setError('Please confirm you understand this can’t be undone here.'); return; }
    setSubmitting(true);
    setError('');
    try {
      const res = await api.post(`/employees/terminate/${e.id}`, { reason: trimmed, terminationDate: endDate });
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
        className="shm-sheet glass-strong flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[24px] sm:max-h-[90vh] sm:max-w-lg sm:rounded-card"
      >
        <span className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-line-strong sm:hidden" aria-hidden="true" />
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-danger-200 bg-danger-50/60 px-5 py-4">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-danger-600 text-white" aria-hidden="true">
              <UserX size={18} />
            </span>
            <div className="min-w-0">
              <h2 id="term-title" className="font-display text-base font-semibold leading-6 text-danger-700">Terminate access</h2>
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
                <li className="flex items-start gap-2.5"><Archive size={15} className="mt-0.5 shrink-0 text-ink-3" aria-hidden="true" /><span>Moved to <strong className="font-semibold text-ink">Past employees</strong> — records, payslips and documents are kept</span></li>
              </ul>
            </div>

            {/* Termination date */}
            <div>
              <label htmlFor="term-date" className="mb-1.5 block text-[13px] font-medium text-ink-2">
                Termination date (last working day) <span className="text-danger-600" aria-hidden="true">*</span>
              </label>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <input
                  id="term-date"
                  type="date"
                  value={endDate}
                  max={today}
                  min={joined || undefined}
                  onChange={(ev) => { setEndDate(ev.target.value); setError(''); }}
                  aria-invalid={Boolean(dateError)}
                  aria-describedby="term-date-hint"
                  className={cn(FIELD.input, 'cursor-pointer max-sm:h-11 sm:w-48')}
                />
                {endDate !== today && (
                  <button type="button" onClick={() => { setEndDate(today); setError(''); }} className="h-9 cursor-pointer self-start rounded-full border border-line bg-surface px-3 text-xs font-medium text-ink-2 hover:bg-subtle sm:h-7 sm:self-auto focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500">
                    Use today
                  </button>
                )}
              </div>
              <p id="term-date-hint" className={cn(FIELD.hint, dateError && 'text-danger-700')}>
                {dateError || (backdated
                  ? <><CalendarX2 size={12} className="-mt-0.5 mr-1 inline" aria-hidden="true" />Backdated to <strong className="font-semibold text-ink-2">{longDate(endDate)}</strong>. Payroll and attendance will count this as the last day of employment.</>
                  : 'Today by default. Pick an earlier date if they already left.')}
              </p>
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
                        'h-9 cursor-pointer rounded-full border px-3 sm:h-7 sm:px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500',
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
          <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-line bg-subtle px-5 py-3 pb-[max(0.75rem,var(--sab))] sm:flex-row sm:items-center sm:justify-end [&>*]:w-full sm:[&>*]:w-auto">
            <Button variant="secondary" onClick={onClose} disabled={submitting} className="max-sm:h-11">
              Keep employee
            </Button>
            <Button
              type="submit"
              variant="danger"
              disabled={!canSubmit}
              aria-busy={submitting}
              loading={submitting}
              icon={UserX}
              className="max-sm:h-11"
            >
              {submitting ? 'Terminating…' : `Terminate · ${endDate && !dateError ? (endDate === today ? 'today' : longDate(endDate)) : 'pick a date'}`}
            </Button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
