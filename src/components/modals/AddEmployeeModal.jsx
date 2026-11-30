import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { UserPlus, AlertTriangle, Loader2, X, AtSign, IndianRupee, BadgeCheck } from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import {
  validatePhone,
  validateDesignation,
  validateFullName,
  validateDOB,
  sanitizePhone,
  sanitizeFullName,
  sanitizeDesignation
} from '../../utils/validation';
import { COUNTRY_CODES } from '../../utils/countryCodes';

const INITIAL_FORM = {
  fullName: '',
  username: '',
  email: '',
  countryCode: '+91',
  phone: '',
  role: 'Staff',
  designation: '',
  workMode: 'Onsite',
  dob: '',
  joiningDate: '',
  employeeId: '',
  basicPay: 40000,
  hra: 16000,
  pf: 3200,
  otherAllowances: 8000
};

// Base look only (no width/padding) so per-field width & padding never fight each other
const fieldBase = 'h-10 rounded-lg border border-slate-200 bg-[#F8FAFC] text-[13px] text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15';
const input = `${fieldBase} w-full px-3`;
const label = 'mb-1.5 block text-xs font-medium text-slate-700';

function Field({ id, text, required, hint, children }) {
  return (
    <div>
      <label htmlFor={id} className={label}>
        {text}{required && <span className="text-rose-500" aria-hidden="true"> *</span>}
      </label>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-slate-400">{hint}</span>}
    </div>
  );
}

/**
 * Register a new employee / intern. New records start as "Pending" until onboarded.
 * Props: open, onClose(), onCreated(message)
 */
export default function AddEmployeeModal({ open, onClose, onCreated }) {
  const { user } = useAuth();
  const isAdmin = user?.role === 'Admin';
  const [form, setForm] = useState(INITIAL_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [suggestedId, setSuggestedId] = useState('');
  const firstFieldRef = useRef(null);

  // Fetch the next auto-generated ID when the modal opens, so the field is prefilled.
  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    api.get('/employees/next-id')
      .then((res) => { if (alive && res?.employeeId) { setSuggestedId(res.employeeId); setForm((prev) => ({ ...prev, employeeId: prev.employeeId || res.employeeId })); } })
      .catch(() => {});
    return () => { alive = false; };
  }, [open]);

  // Mounted fresh per open (parent renders it conditionally), so state starts clean.
  // Lock page scroll, focus first field, Esc to close.
  useEffect(() => {
    if (!open) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const t = setTimeout(() => firstFieldRef.current?.focus(), 50);
    return () => {
      clearTimeout(t);
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape' && !submitting) onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, submitting, onClose]);

  if (!open) return null;

  const set = (patch) => setForm((prev) => ({ ...prev, ...patch }));

  // Suggest a username from the email until the admin edits it
  const handleEmailChange = (email) => {
    setForm((prev) => {
      const auto = !prev.username || prev.username === prev.email?.split('@')[0]?.toLowerCase().replace(/[^a-z0-9_]/g, '_');
      return { ...prev, email, username: auto ? (email.split('@')[0]?.toLowerCase().replace(/[^a-z0-9_]/g, '_') || '') : prev.username };
    });
  };

  // Re-check age rules when role or DOB changes
  const recheckDob = (dob, role) => {
    if (!dob) return;
    const check = validateDOB(dob, role);
    if (!check.valid) setError(check.error);
    else if (error && (error.includes('at least 18') || error.includes('Date of Birth'))) setError('');
  };

  const isIntern = form.role === 'Intern';

  const validate = () => {
    const required = [
      [form.fullName, 'Full legal name is required.'],
      [form.email, 'Email is required.'],
      [form.role, 'Role is required.'],
      [form.workMode, 'Work mode is required.'],
      [form.phone, 'Phone number is required.'],
      [form.designation, 'Designation is required.'],
      [form.dob, 'Date of birth is required.'],
      [form.joiningDate, 'Date of joining is required.']
    ];
    for (const [v, msg] of required) if (!v || !String(v).trim()) return msg;
    if (!isIntern) {
      for (const [k, name] of [['basicPay', 'Basic pay'], ['hra', 'HRA'], ['pf', 'PF deduction'], ['otherAllowances', 'Other allowances']]) {
        if (form[k] === '' || form[k] === null || form[k] === undefined) return `${name} is required.`;
      }
    }
    for (const check of [
      validateFullName(form.fullName),
      validatePhone(form.phone),
      validateDesignation(form.designation, 'Designation title'),
      validateDOB(form.dob, form.role)
    ]) if (!check.valid) return check.error;
    return null;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      const payload = {
        ...form,
        username: form.username?.trim() || form.email.split('@')[0]?.toLowerCase().replace(/[^a-z0-9_]/g, '_'),
        // Only Admins may set a custom ID; HR lets the server auto-generate it.
        employeeId: isAdmin ? (form.employeeId?.trim() || undefined) : undefined,
        basicPay: isIntern ? 0 : form.basicPay,
        hra: isIntern ? 0 : form.hra,
        pf: isIntern ? 0 : form.pf,
        otherAllowances: isIntern ? 0 : form.otherAllowances
      };
      const res = await api.post('/employees/register', payload);
      onCreated?.(res.message || `${form.fullName} was added with Pending onboarding status.`);
      onClose();
    } catch (err) {
      setError(err.data?.error || err.message || 'Failed to add employee.');
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-end justify-center bg-[#07152F]/60 backdrop-blur-[3px] sm:items-center sm:p-4"
      onMouseDown={(e) => { if (e.target === e.currentTarget && !submitting) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-emp-title"
        className="shm-menu flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl border border-[#E2E8F0] bg-white shadow-[0_24px_60px_-20px_rgba(7,21,47,0.55)] sm:rounded-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EEF4FD] text-[#246BDE] ring-1 ring-inset ring-[#DCE7FA]" aria-hidden="true">
              <UserPlus size={19} />
            </span>
            <div className="min-w-0">
              <h2 id="add-emp-title" className="font-display text-lg font-bold leading-tight text-[#0B1B3A]">Add employee</h2>
              <p className="mt-0.5 text-xs text-slate-500">New employees start as <strong className="font-semibold text-amber-700">Pending</strong> until they’re onboarded with documents.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close"
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-6">
            {error && (
              <div role="alert" className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
                <AlertTriangle size={15} className="mt-px shrink-0 text-rose-600" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            {/* Personal & role */}
            <fieldset className="space-y-4">
              <legend className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Personal &amp; role details</legend>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field id="ae-name" text="Full legal name" required>
                  <input id="ae-name" ref={firstFieldRef} type="text" maxLength={60} autoComplete="off" value={form.fullName} onChange={(e) => set({ fullName: sanitizeFullName(e.target.value) })} placeholder="e.g. Priya Sharma" className={input} />
                </Field>
                <Field id="ae-email" text="Email" required>
                  <input id="ae-email" type="email" autoComplete="off" value={form.email} onChange={(e) => handleEmailChange(e.target.value)} placeholder="e.g. priya@shmtech.com" className={input} />
                </Field>
                <Field id="ae-username" text="Username" hint="Filled in from the email if left blank.">
                  <div className="relative">
                    <AtSign size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                    <input id="ae-username" type="text" autoComplete="off" value={form.username} onChange={(e) => set({ username: e.target.value.toLowerCase().replace(/\s+/g, '_') })} placeholder="priya_sharma" className={`${fieldBase} w-full pl-8 pr-3`} />
                  </div>
                </Field>
                <Field id="ae-phone" text="Phone" required>
                  <div className="flex h-10 w-full min-w-0 items-stretch overflow-hidden rounded-lg border border-slate-200 bg-[#F8FAFC] transition-colors focus-within:border-[#246BDE] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#246BDE]/15">
                    <select
                      aria-label="Country code"
                      value={form.countryCode}
                      onChange={(e) => set({ countryCode: e.target.value })}
                      className="w-[88px] shrink-0 cursor-pointer border-r border-slate-200 bg-transparent pl-2.5 pr-1 text-[13px] text-slate-800 outline-none"
                    >
                      {COUNTRY_CODES.map((c) => <option key={c.code} value={c.code}>{c.flag} {c.code}</option>)}
                    </select>
                    <input
                      id="ae-phone"
                      type="tel"
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={10}
                      value={form.phone}
                      onChange={(e) => set({ phone: sanitizePhone(e.target.value) })}
                      placeholder="9876543210"
                      className="w-0 min-w-0 flex-1 bg-transparent px-3 font-mono text-[13px] tabular-nums text-slate-900 outline-none placeholder:text-slate-400"
                    />
                  </div>
                </Field>
                <Field id="ae-role" text="Role" required>
                  <select id="ae-role" value={form.role} onChange={(e) => { const role = e.target.value; set({ role }); recheckDob(form.dob, role); }} className={`${fieldBase} w-full cursor-pointer px-3`}>
                    <option value="Staff">Staff (full-time)</option>
                    <option value="Intern">Intern</option>
                    <option value="Accountant">Accountant</option>
                    <option value="HR">HR</option>
                  </select>
                </Field>
                <Field id="ae-designation" text="Designation" required>
                  <input id="ae-designation" type="text" maxLength={50} value={form.designation} onChange={(e) => set({ designation: sanitizeDesignation(e.target.value) })} placeholder="e.g. Frontend Developer" className={input} />
                </Field>
                <Field id="ae-mode" text="Work mode" required>
                  <select id="ae-mode" value={form.workMode} onChange={(e) => set({ workMode: e.target.value })} className={`${fieldBase} w-full cursor-pointer px-3`}>
                    <option value="Onsite">Onsite (office geofence)</option>
                    <option value="Work From Home">Work from home</option>
                  </select>
                </Field>
                <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
                  <Field id="ae-dob" text="Date of birth" required>
                    <input id="ae-dob" type="date" value={form.dob} onChange={(e) => { const dob = e.target.value; set({ dob }); recheckDob(dob, form.role); }} className={`${fieldBase} w-full min-w-0 cursor-pointer px-2.5`} />
                  </Field>
                  <Field id="ae-join" text="Joining date" required>
                    <input id="ae-join" type="date" value={form.joiningDate} onChange={(e) => set({ joiningDate: e.target.value })} className={`${fieldBase} w-full min-w-0 cursor-pointer px-2.5`} />
                  </Field>
                </div>
                <Field
                  id="ae-empid"
                  text="Employee ID"
                  hint={isAdmin ? 'Auto-filled with the next ID — edit it to set a custom unique ID.' : 'Assigned automatically.'}
                >
                  <div className="relative">
                    <BadgeCheck size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                    <input
                      id="ae-empid"
                      type="text"
                      maxLength={32}
                      autoComplete="off"
                      readOnly={!isAdmin}
                      value={isAdmin ? form.employeeId : (suggestedId || 'Auto-generated')}
                      onChange={(e) => set({ employeeId: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '') })}
                      placeholder={suggestedId || 'SHM_001'}
                      className={`${fieldBase} w-full pl-8 pr-3 font-mono tracking-wide ${isAdmin ? '' : 'cursor-not-allowed text-slate-500'}`}
                    />
                  </div>
                </Field>
              </div>
            </fieldset>

            {/* Salary (not for interns) */}
            {!isIntern && (
              <fieldset className="rounded-xl border border-slate-100 bg-slate-50/60 p-4">
                <legend className="px-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Monthly salary (INR)</legend>
                <div className="mt-1 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[
                    ['basicPay', 'Basic pay'],
                    ['hra', 'HRA'],
                    ['pf', 'PF deduction'],
                    ['otherAllowances', 'Other allowances']
                  ].map(([k, t]) => (
                    <Field key={k} id={`ae-${k}`} text={t} required>
                      <div className="relative">
                        <IndianRupee size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                        <input id={`ae-${k}`} type="number" min="0" inputMode="numeric" value={form[k]} onChange={(e) => set({ [k]: e.target.value })} className={`${fieldBase} w-full bg-white pl-7 pr-2 font-mono tabular-nums`} />
                      </div>
                    </Field>
                  ))}
                </div>
              </fieldset>
            )}
          </div>

          {/* Footer */}
          <div className="flex flex-col-reverse gap-2 border-t border-slate-100 bg-[#F8FAFC] px-5 py-3.5 sm:flex-row sm:justify-end sm:px-6">
            <button type="button" onClick={onClose} disabled={submitting} className="h-10 cursor-pointer rounded-lg border border-slate-200 bg-white px-4 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50">
              Cancel
            </button>
            <button type="submit" disabled={submitting} aria-busy={submitting} className="inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#246BDE] px-5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#1A56B7] disabled:opacity-60">
              {submitting ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <UserPlus size={15} aria-hidden="true" />}
              {submitting ? 'Adding…' : 'Add employee'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
