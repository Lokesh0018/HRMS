import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { UserPlus, AlertTriangle, X, AtSign, IndianRupee, BadgeCheck, User, Phone, Briefcase } from 'lucide-react';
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
import { Button, IconButton, FormSection, Field as UiField, cn } from '../ui';
import { CONTROL } from '../ui/tokens';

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

// Base look only (no padding) so per-field padding never fights the shared control style
const fieldBase = cn(CONTROL, 'h-9 max-sm:h-11');
const input = `${fieldBase} w-full px-3`;

// Label above the control (shared design-system Field), keeping this form's id/text/required/hint API
function Field({ id, text, required, hint, className, children }) {
  return (
    <UiField htmlFor={id} label={text} required={required} hint={hint} className={className}>
      {children}
    </UiField>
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
      className="fixed inset-0 z-[9999] flex items-end justify-center bg-brand-950/50 sm:items-center sm:p-4"
      onMouseDown={(e) => { if (e.target === e.currentTarget && !submitting) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-emp-title"
        className="shm-sheet glass-strong flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[24px] sm:max-h-[90vh] sm:max-w-4xl sm:rounded-card"
      >
        <span className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-line-strong sm:hidden" aria-hidden="true" />
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-line px-5 max-sm:px-4 py-4">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-500" aria-hidden="true">
              <UserPlus size={18} />
            </span>
            <div className="min-w-0">
              <h2 id="add-emp-title" className="font-display text-base font-semibold leading-6 text-ink">Add employee</h2>
              <p className="mt-0.5 text-[13px] leading-5 text-ink-3">New employees start as <strong className="font-semibold text-warning-700">Pending</strong> until they’re onboarded with documents.</p>
            </div>
          </div>
          <IconButton icon={X} label="Close" size="sm" onClick={onClose} disabled={submitting} />
        </div>

        <form onSubmit={handleSubmit} noValidate className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto px-5 max-sm:px-4 py-5">
            {error && (
              <div role="alert" className="mb-5 flex items-start gap-2 rounded-lg border border-danger-200 bg-danger-50 px-3.5 py-2.5 text-[13px] font-medium text-danger-700">
                <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            {/* Personal */}
            <FormSection title="Personal" description="Legal name and date of birth, as on their ID." icon={User}>
              <Field id="ae-name" text="Full legal name" required>
                <input id="ae-name" ref={firstFieldRef} type="text" maxLength={60} autoComplete="off" value={form.fullName} onChange={(e) => set({ fullName: sanitizeFullName(e.target.value) })} placeholder="e.g. Priya Sharma" className={input} />
              </Field>
              <Field id="ae-dob" text="Date of birth" required>
                <input id="ae-dob" type="date" value={form.dob} onChange={(e) => { const dob = e.target.value; set({ dob }); recheckDob(dob, form.role); }} className={`${fieldBase} w-full min-w-0 cursor-pointer px-2.5`} />
              </Field>
            </FormSection>

            {/* Contact */}
            <FormSection title="Contact" description="Used for sign-in and login details." icon={Phone}>
              <Field id="ae-email" text="Email" required>
                <input id="ae-email" type="email" autoComplete="off" value={form.email} onChange={(e) => handleEmailChange(e.target.value)} placeholder="e.g. priya@shmtech.com" className={input} />
              </Field>
              <Field id="ae-phone" text="Phone" required>
                <div className="flex h-9 max-sm:h-11 w-full min-w-0 items-stretch overflow-hidden rounded-control border border-line-strong bg-surface shadow-card transition-[border-color,box-shadow] duration-150 hover:border-ink-4 focus-within:border-brand-400 focus-within:ring-4 focus-within:ring-brand-500/12">
                  <select
                    aria-label="Country code"
                    value={form.countryCode}
                    onChange={(e) => set({ countryCode: e.target.value })}
                    className="w-[88px] shrink-0 cursor-pointer border-r border-line bg-subtle pl-2.5 pr-1 text-sm text-ink-2 outline-none"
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
                    className="w-0 min-w-0 flex-1 bg-transparent px-3 font-mono text-sm tabular-nums text-ink outline-none placeholder:text-ink-4"
                  />
                </div>
              </Field>
              <Field id="ae-username" text="Username" hint="Filled in from the email if left blank.">
                <div className="relative">
                  <AtSign size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-4" aria-hidden="true" />
                  <input id="ae-username" type="text" autoComplete="off" value={form.username} onChange={(e) => set({ username: e.target.value.toLowerCase().replace(/\s+/g, '_') })} placeholder="priya_sharma" className={`${fieldBase} w-full pl-8 pr-3`} />
                </div>
              </Field>
            </FormSection>

            {/* Role & work mode */}
            <FormSection title="Role & work mode" description="Access level, job title and where they work." icon={Briefcase}>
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
              <Field id="ae-join" text="Joining date" required>
                <input id="ae-join" type="date" value={form.joiningDate} onChange={(e) => set({ joiningDate: e.target.value })} className={`${fieldBase} w-full min-w-0 cursor-pointer px-2.5`} />
              </Field>
              <Field
                id="ae-empid"
                text="Employee ID"
                hint={isAdmin ? 'Auto-filled with the next ID — edit it to set a custom unique ID.' : 'Assigned automatically.'}
                className="sm:col-span-2"
              >
                <div className="relative sm:max-w-[calc(50%-0.5rem)]">
                  <BadgeCheck size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-4" aria-hidden="true" />
                  <input
                    id="ae-empid"
                    type="text"
                    maxLength={32}
                    autoComplete="off"
                    readOnly={!isAdmin}
                    value={isAdmin ? form.employeeId : (suggestedId || 'Auto-generated')}
                    onChange={(e) => set({ employeeId: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '') })}
                    placeholder={suggestedId || 'SHM_001'}
                    className={`${fieldBase} w-full pl-8 pr-3 font-mono tracking-wide ${isAdmin ? '' : 'read-only:cursor-not-allowed read-only:bg-subtle read-only:text-ink-3'}`}
                  />
                </div>
              </Field>
            </FormSection>

            {/* Salary structure (not for interns) */}
            {!isIntern && (
              <FormSection title="Salary structure" description="Monthly amounts in INR. Interns have no salary structure." icon={IndianRupee}>
                {[
                  ['basicPay', 'Basic pay'],
                  ['hra', 'HRA'],
                  ['pf', 'PF deduction'],
                  ['otherAllowances', 'Other allowances']
                ].map(([k, t]) => (
                  <Field key={k} id={`ae-${k}`} text={t} required>
                    <div className="relative">
                      <IndianRupee size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-4" aria-hidden="true" />
                      <input id={`ae-${k}`} type="number" min="0" inputMode="numeric" value={form[k]} onChange={(e) => set({ [k]: e.target.value })} className={`${fieldBase} w-full pl-7 pr-3 text-right font-mono tabular-nums`} />
                    </div>
                  </Field>
                ))}
              </FormSection>
            )}
          </div>

          {/* Footer (sticky: outside the scrolling body) */}
          <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-line bg-subtle px-5 max-sm:px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex-row sm:items-center sm:justify-end [&>*]:w-full sm:[&>*]:w-auto">
            <Button variant="secondary" onClick={onClose} disabled={submitting} className="max-sm:h-11">
              Cancel
            </Button>
            <Button type="submit" disabled={submitting} aria-busy={submitting} loading={submitting} icon={UserPlus} className="max-sm:h-11">
              {submitting ? 'Adding…' : 'Add employee'}
            </Button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
