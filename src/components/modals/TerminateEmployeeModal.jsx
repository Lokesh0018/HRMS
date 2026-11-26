import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, UserX, AlertTriangle, Loader2, LogOut, Lock, Archive, Check } from 'lucide-react';
import { api } from '../../api/client';
import { ProtectedAvatar } from '../../utils/fileClient';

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
      className="fixed inset-0 z-[9999] flex items-end justify-center bg-[#07152F]/60 backdrop-blur-[3px] sm:items-center sm:p-4"
      onMouseDown={(ev) => { if (ev.target === ev.currentTarget && !submitting) onClose(); }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="term-title"
        aria-describedby="term-desc"
        className="shm-menu flex max-h-[94vh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-[#E2E8F0] bg-white shadow-[0_24px_60px_-20px_rgba(7,21,47,0.55)] sm:rounded-2xl"
      >
        {/* Header */}
        <div className="relative border-b border-rose-100 bg-gradient-to-b from-rose-50/80 to-white px-5 pb-4 pt-5 sm:px-6">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close"
            className="absolute right-3 top-3 flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white hover:text-slate-700 disabled:opacity-50"
          >
            <X size={18} aria-hidden="true" />
          </button>
          <div className="flex items-start gap-3.5 pr-8">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-600 ring-4 ring-rose-50" aria-hidden="true">
              <UserX size={20} />
            </span>
            <div className="min-w-0">
              <h2 id="term-title" className="font-display text-lg font-bold leading-tight text-[#0B1B3A]">Terminate access</h2>
              <p id="term-desc" className="mt-1 text-[13px] leading-relaxed text-slate-600">
                This removes <strong className="font-semibold text-slate-800">{e.full_name}</strong> from the active roster.
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} noValidate className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 sm:px-6">
            {/* Who */}
            <div className="flex items-center gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-blue-50 text-sm font-semibold text-[#1A56B7] ring-1 ring-slate-200">
                <ProtectedAvatar src={e.avatar_url} alt={e.full_name} fallback={(e.full_name || 'E').charAt(0).toUpperCase()} className="h-full w-full rounded-full object-cover" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-semibold text-[#0F172A]">{e.full_name}</p>
                <p className="truncate text-xs text-slate-500">{[e.designation, e.role, e.employee_id].filter(Boolean).join(' · ')}</p>
              </div>
            </div>

            {/* What happens */}
            <ul className="space-y-2 text-[13px] text-slate-700" aria-label="What happens">
              <li className="flex items-start gap-2.5"><LogOut size={15} className="mt-0.5 shrink-0 text-rose-500" aria-hidden="true" /> Signed out of every active session right away</li>
              <li className="flex items-start gap-2.5"><Lock size={15} className="mt-0.5 shrink-0 text-rose-500" aria-hidden="true" /> Can no longer sign in to the portal</li>
              <li className="flex items-start gap-2.5"><Archive size={15} className="mt-0.5 shrink-0 text-slate-400" aria-hidden="true" /> Moved to <strong className="font-semibold">Past employees</strong> — records, payslips and documents are kept</li>
            </ul>

            {/* Reason */}
            <div>
              <div className="mb-1.5 flex items-baseline justify-between gap-2">
                <label htmlFor="term-reason" className="text-xs font-medium text-slate-700">
                  Reason for leaving <span className="text-rose-500" aria-hidden="true">*</span>
                </label>
                <span className={`text-[11px] tabular-nums ${showLenHint ? 'text-rose-600' : 'text-slate-400'}`} aria-live="polite">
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
                      className={`h-7 cursor-pointer rounded-full border px-2.5 text-[11.5px] font-medium transition-colors ${on ? 'border-rose-300 bg-rose-50 text-rose-700' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'}`}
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
                className={`w-full resize-none rounded-lg border bg-[#F8FAFC] px-3 py-2.5 text-[13px] leading-relaxed text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:bg-white focus:ring-2 ${showLenHint ? 'border-rose-300 focus:border-rose-400 focus:ring-rose-500/15' : 'border-slate-200 focus:border-[#246BDE] focus:ring-[#246BDE]/15'}`}
              />
              <p id="term-reason-hint" className="mt-1 text-[11px] text-slate-400">Saved on the employee’s record and shown in their details.</p>
            </div>

            {/* Acknowledge */}
            <label className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-[12.5px] leading-snug transition-colors ${ack ? 'border-rose-200 bg-rose-50/60 text-rose-900' : 'border-amber-200 bg-amber-50/70 text-amber-900'}`}>
              <span className="relative mt-px flex h-4 w-4 shrink-0 items-center justify-center">
                <input type="checkbox" checked={ack} onChange={(ev) => { setAck(ev.target.checked); setError(''); }} className="peer h-4 w-4 cursor-pointer appearance-none rounded border border-amber-400 bg-white checked:border-rose-600 checked:bg-rose-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-500" />
                <Check size={12} strokeWidth={3} className="pointer-events-none absolute hidden text-white peer-checked:block" aria-hidden="true" />
              </span>
              <span>
                <AlertTriangle size={13} className="-mt-0.5 mr-1 inline text-amber-600" aria-hidden="true" />
                I understand this can’t be undone here — the portal has no option to reactivate a terminated account.
              </span>
            </label>

            {error && (
              <div role="alert" className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
                <AlertTriangle size={15} className="mt-px shrink-0 text-rose-600" aria-hidden="true" /><span>{error}</span>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="flex flex-col-reverse gap-2 border-t border-slate-100 bg-[#F8FAFC] px-5 py-3.5 sm:flex-row sm:justify-end sm:px-6">
            <button type="button" onClick={onClose} disabled={submitting} className="h-10 cursor-pointer rounded-lg border border-slate-200 bg-white px-4 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50">
              Keep employee
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              aria-busy={submitting}
              className="inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg bg-rose-600 px-5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-rose-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-600 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {submitting ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <UserX size={15} aria-hidden="true" />}
              {submitting ? 'Terminating…' : 'Terminate access'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
