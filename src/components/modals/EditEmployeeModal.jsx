import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  X, Edit2, AlertTriangle, User, Phone, MapPin, Landmark, IndianRupee, RotateCcw, Check, Mail, BadgeCheck
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import {
  validatePhone, validateDesignation, validateFullName, validateDOB,
  sanitizePhone, sanitizeFullName, sanitizeDesignation
} from '../../utils/validation';
import { parsePhoneWithCountry, COUNTRY_CODES } from '../../utils/countryCodes';
import { ProtectedAvatar } from '../../utils/fileClient';
import { Button, IconButton, Badge, FIELD, cn } from '../ui';

/* ------------------------------------------------------------------ */
/* Field config                                                        */
/* ------------------------------------------------------------------ */

const day = (v) => (v ? String(v).slice(0, 10) : '');
const num = (v) => (v === null || v === undefined || v === '' ? '' : String(Math.round(Number(v) || 0)));

// Record -> form values (strings), used for both the initial form and the diff baseline
function toForm(e) {
  return {
    fullName: e.full_name || '',
    employeeId: e.employee_id || '',
    designation: e.designation || '',
    role: e.role || 'Staff',
    workMode: e.work_mode || 'Onsite',
    email: e.email || '',
    countryCode: parsePhoneWithCountry(e.phone || '').countryCode || '+91',
    phone: parsePhoneWithCountry(e.phone || '').phone || String(e.phone || '').replace(/\D/g, '').slice(-10),
    dob: day(e.dob),
    joiningDate: day(e.joining_date),
    currentAddress: e.current_address || '',
    permanentAddress: e.permanent_address || '',
    bankAccountNo: e.bank_account_no || '',
    ifscCode: e.ifsc_code || '',
    bankBranch: e.bank_branch || '',
    basicPay: num(e.basic_pay),
    hra: num(e.hra),
    pf: num(e.pf),
    otherAllowances: num(e.other_allowances)
  };
}

const LABELS = {
  fullName: 'Full name', employeeId: 'Employee ID', designation: 'Designation', role: 'Role', workMode: 'Work mode', email: 'Email', countryCode: 'Country code', phone: 'Phone',
  dob: 'Date of birth', joiningDate: 'Joining date', currentAddress: 'Current address', permanentAddress: 'Permanent address',
  bankAccountNo: 'Account number', ifscCode: 'IFSC', bankBranch: 'Branch',
  basicPay: 'Basic pay', hra: 'HRA', pf: 'PF', otherAllowances: 'Other allowances'
};
const SALARY = ['basicPay', 'hra', 'pf', 'otherAllowances'];

// Shared control look (design-system CONTROL minus the border colour, which `ring()` supplies)
const fieldBase = 'h-9 max-sm:h-11 w-full rounded-control border text-sm text-ink shadow-card outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-ink-4 hover:border-ink-4 focus:border-brand-400 focus:ring-4 focus:ring-brand-500/12';
// Same look without w-full, for inputs sized inside a flex row (Tailwind v4: w-full would win)
const fieldInline = fieldBase.replace('w-full ', '');
const ring = (dirty) => (dirty ? 'border-brand-400 bg-brand-50/40' : 'border-line-strong');

function Field({ id, label, dirty, required, hint, children }) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1.5 flex items-center gap-1.5 text-[13px] font-medium text-ink-2">
        {label}{required && <span className="text-danger-600" aria-hidden="true">*</span>}
        {dirty && <Badge tone="brand" size="xs" dot className="ml-auto">Changed</Badge>}
      </label>
      {children}
      {hint && <span className={cn(FIELD.hint, 'block')}>{hint}</span>}
    </div>
  );
}

// Titled form section (same layout as the design-system FormSection: title column left on wide screens,
// fields on the right) with an optional `aside` slot under the title for per-section controls/totals.
function Group({ icon, title, description, children, aside }) {
  return (
    <fieldset className="grid min-w-0 gap-4 py-6 first:pt-0 last:pb-0 lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-8">
      <legend className="sr-only">{title}</legend>
      <div className="min-w-0">
        <h3 className="flex items-center gap-2 text-[15px] font-semibold text-ink">
          {React.createElement(icon, { size: 16, className: 'text-brand-500', 'aria-hidden': true })}
          {title}
        </h3>
        {description && <p className="mt-1 text-[13px] leading-5 text-ink-3">{description}</p>}
        {aside && <div className="mt-3">{aside}</div>}
      </div>
      <div className="min-w-0">{children}</div>
    </fieldset>
  );
}

/* ------------------------------------------------------------------ */
/* Modal                                                               */
/* ------------------------------------------------------------------ */

/**
 * Edit an employee in one request: only changed fields are sent to PUT /employees/:id.
 * Mount it only while open (parent renders conditionally) so state starts fresh.
 * Props: employee, onClose(), onSaved({ message, employee })
 */
export default function EditEmployeeModal({ employee, onClose, onSaved }) {
  const { user } = useAuth();
  const isAdmin = user?.role === 'Admin';
  const baseline = useMemo(() => toForm(employee), [employee]);
  const [form, setForm] = useState(baseline);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const firstRef = useRef(null);

  const isIntern = form.role === 'Intern';
  const changed = useMemo(() => Object.keys(baseline).filter((k) => {
    if (isIntern && SALARY.includes(k)) return false; // salary hidden/irrelevant for interns
    if (k === 'employeeId' && !isAdmin) return false; // only Admins can change the ID
    return String(form[k] ?? '').trim() !== String(baseline[k] ?? '').trim();
  }), [form, baseline, isIntern, isAdmin]);
  const isDirty = changed.length > 0;
  const d = (k) => changed.includes(k);

  const requestClose = () => {
    if (saving) return;
    if (isDirty && !confirmDiscard) { setConfirmDiscard(true); return; }
    onClose();
  };

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const t = setTimeout(() => firstRef.current?.focus(), 40);
    return () => { clearTimeout(t); document.body.style.overflow = prev; };
  }, []);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); requestClose(); } };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const set = (patch) => { setError(''); setConfirmDiscard(false); setForm((f) => ({ ...f, ...patch })); };
  const reset = (k) => set({ [k]: baseline[k] });

  const gross = (Number(form.basicPay) || 0) + (Number(form.hra) || 0) + (Number(form.otherAllowances) || 0);
  const net = gross - (Number(form.pf) || 0);

  const validate = () => {
    if (d('fullName')) {
      if (!form.fullName.trim()) return 'Full name is required.';
      const c = validateFullName(form.fullName.trim()); if (!c.valid) return c.error;
    }
    if (d('employeeId')) {
      const v = form.employeeId.trim();
      if (!v) return 'Employee ID cannot be empty.';
      if (!/^[A-Za-z0-9_-]{2,32}$/.test(v)) return 'Employee ID may contain only letters, numbers, hyphen and underscore (2–32 characters).';
    }
    if (d('designation') && form.designation.trim()) {
      const c = validateDesignation(form.designation.trim(), 'Designation title'); if (!c.valid) return c.error;
    }
    if (d('email')) {
      const v = form.email.trim();
      if (!v) return 'Email is required.';
      if (v.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) return 'Please enter a valid email address.';
    }
    if ((d('phone') || d('countryCode')) && form.phone.trim()) {
      const c = validatePhone(form.phone.trim()); if (!c.valid) return c.error;
    }
    if ((d('dob') || d('role')) && form.dob) {
      const c = validateDOB(form.dob, form.role); if (!c.valid) return c.error;
    }
    // Same rules as the server validators (middleware/validation.js)
    if (d('bankAccountNo') && form.bankAccountNo.trim() && !/^\d{1,16}$/.test(form.bankAccountNo.trim())) return 'Account number must be digits only (max 16).';
    if (d('ifscCode') && form.ifscCode.trim() && !/^[A-Za-z0-9]{1,12}$/.test(form.ifscCode.trim())) return 'IFSC must be letters and numbers only (max 12).';
    if (d('bankBranch') && form.bankBranch.trim() && !/^[A-Za-z]+(?: [A-Za-z]+)*$/.test(form.bankBranch.trim())) return 'Branch name can contain letters and single spaces only.';
    for (const k of SALARY) if (d(k) && (form[k] === '' || Number(form[k]) < 0)) return `${LABELS[k]} must be 0 or more.`;
    return null;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!isDirty) return;
    const problem = validate();
    if (problem) { setError(problem); return; }

    // Only the changed fields go to the server
    const payload = {};
    for (const k of changed) {
      const v = form[k];
      payload[k] = SALARY.includes(k) ? Number(v) || 0 : (k === 'ifscCode' ? v.trim().toUpperCase() : (k === 'email' ? v.trim().toLowerCase() : String(v).trim()));
    }
    // Phone and its country code are saved together
    if ('phone' in payload || 'countryCode' in payload) {
      payload.phone = form.phone.trim();
      payload.countryCode = form.countryCode;
    }

    setSaving(true);
    try {
      const res = await api.put(`/employees/${employee.id}`, payload);
      onSaved?.({ message: res?.message || 'Employee updated.', employee: res?.employee });
      onClose();
    } catch (err) {
      setError(err.data?.error || err.message || 'Failed to update employee.');
    } finally {
      setSaving(false);
    }
  };

  const renderUndo = (k) => (d(k) ? (
    <button type="button" onClick={() => reset(k)} className="mt-1.5 inline-flex cursor-pointer items-center gap-1 rounded max-sm:-ml-1 max-sm:min-h-8 max-sm:px-1 text-xs font-medium text-ink-3 hover:text-brand-600 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500">
      <RotateCcw size={11} aria-hidden="true" /> Undo
    </button>
  ) : null);

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-end justify-center bg-brand-950/50 sm:items-center sm:p-4"
      onMouseDown={(e) => { if (e.target === e.currentTarget) requestClose(); }}
    >
      <div role="dialog" aria-modal="true" aria-labelledby="edit-emp-title" className="shm-sheet glass-strong flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[24px] sm:max-h-[90vh] sm:max-w-4xl sm:rounded-card">
        <span className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-line-strong sm:hidden" aria-hidden="true" />

        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-4 border-b border-line px-5 max-sm:px-4 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-50 text-sm font-semibold text-brand-600 ring-1 ring-inset ring-brand-100">
              <ProtectedAvatar src={employee.avatar_url} alt={employee.full_name} fallback={(employee.full_name || 'E').charAt(0).toUpperCase()} className="h-full w-full rounded-full object-cover" />
            </span>
            <div className="min-w-0">
              <h2 id="edit-emp-title" className="flex items-center gap-2 font-display text-base font-semibold leading-6 text-ink">
                <Edit2 size={15} className="text-brand-500" aria-hidden="true" /> Edit employee
              </h2>
              <p className="truncate text-[13px] text-ink-3">{employee.full_name}{employee.employee_id ? ` · ${employee.employee_id}` : ''}</p>
            </div>
          </div>
          <IconButton icon={X} label="Close" size="sm" onClick={requestClose} disabled={saving} />
        </div>

        <form onSubmit={handleSubmit} noValidate className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto px-5 max-sm:px-4 py-5">
            {error && (
              <div role="alert" className="mb-6 flex items-start gap-2 rounded-lg border border-danger-200 bg-danger-50 px-3.5 py-2.5 text-[13px] font-medium text-danger-700">
                <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" /><span>{error}</span>
              </div>
            )}
            <div className="divide-y divide-line">

            <Group icon={User} title="Role & work mode" description="Name, job title, access level and where they work.">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field id="ee-name" label="Full name" required dirty={d('fullName')}>
                  <input id="ee-name" ref={firstRef} type="text" maxLength={60} value={form.fullName} onChange={(e) => set({ fullName: sanitizeFullName(e.target.value) })} className={`${fieldBase} ${ring(d('fullName'))} px-3`} />
                  {renderUndo('fullName')}
                </Field>
                <Field id="ee-desig" label="Designation" dirty={d('designation')}>
                  <input id="ee-desig" type="text" maxLength={50} value={form.designation} onChange={(e) => set({ designation: sanitizeDesignation(e.target.value) })} placeholder="e.g. Frontend Developer" className={`${fieldBase} ${ring(d('designation'))} px-3`} />
                  {renderUndo('designation')}
                </Field>
                <Field id="ee-role" label="Role" dirty={d('role')}>
                  <select id="ee-role" value={form.role} onChange={(e) => set({ role: e.target.value })} className={`${fieldBase} ${ring(d('role'))} cursor-pointer px-3`}>
                    <option value="Staff">Staff</option>
                    <option value="Intern">Intern</option>
                    <option value="Accountant">Accountant</option>
                    <option value="HR">HR</option>
                  </select>
                </Field>
                <Field id="ee-mode" label="Work mode" dirty={d('workMode')}>
                  <select id="ee-mode" value={form.workMode} onChange={(e) => set({ workMode: e.target.value })} className={`${fieldBase} ${ring(d('workMode'))} cursor-pointer px-3`}>
                    <option value="Onsite">Onsite (office geofence)</option>
                    <option value="Work From Home">Work from home</option>
                  </select>
                </Field>
                <Field
                  id="ee-empid"
                  label="Employee ID"
                  dirty={d('employeeId')}
                  hint={isAdmin ? 'Must stay unique across all employees.' : 'Only an Admin can change this.'}
                >
                  <div className="relative">
                    <BadgeCheck size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-4" aria-hidden="true" />
                    <input
                      id="ee-empid"
                      type="text"
                      maxLength={32}
                      autoComplete="off"
                      readOnly={!isAdmin}
                      value={form.employeeId}
                      onChange={(e) => set({ employeeId: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '') })}
                      placeholder="SHM_001"
                      className={`${fieldBase} ${ring(d('employeeId'))} pl-9 pr-3 font-mono tracking-wide ${isAdmin ? '' : 'read-only:cursor-not-allowed read-only:bg-subtle read-only:text-ink-3'}`}
                    />
                  </div>
                  {isAdmin && renderUndo('employeeId')}
                </Field>
              </div>
            </Group>

            <Group icon={Phone} title="Contact & dates" description="Email is used for sign-in and notifications.">
              <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field id="ee-email" label="Email" dirty={d('email')} hint="Used for sign-in and notifications">
                  <div className="relative">
                    <Mail size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-4" aria-hidden="true" />
                    <input id="ee-email" type="email" autoComplete="off" maxLength={150} value={form.email} onChange={(e) => set({ email: e.target.value.replace(/\s/g, '') })} placeholder="name@company.com" className={`${fieldBase} ${ring(d('email'))} pl-9 pr-3`} />
                  </div>
                </Field>
                <Field id="ee-phone" label="Phone" dirty={d('phone') || d('countryCode')} hint="Country code + 10-digit mobile number">
                  <div className="flex gap-2">
                    <label htmlFor="ee-cc" className="sr-only">Country code</label>
                    <select id="ee-cc" value={form.countryCode} onChange={(e) => set({ countryCode: e.target.value })} className={`${fieldInline} ${ring(d('countryCode'))} w-[96px] shrink-0 cursor-pointer px-2 tabular-nums`}>
                      {COUNTRY_CODES.map((c) => <option key={`${c.code}-${c.name}`} value={c.code}>{c.code} {c.name}</option>)}
                    </select>
                    <input id="ee-phone" type="tel" inputMode="numeric" maxLength={10} value={form.phone} onChange={(e) => set({ phone: sanitizePhone(e.target.value) })} placeholder="9876543210" className={`${fieldInline} ${ring(d('phone'))} min-w-0 flex-1 px-3 font-mono tabular-nums`} />
                  </div>
                </Field>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field id="ee-dob" label="Date of birth" dirty={d('dob')}>
                  <input id="ee-dob" type="date" value={form.dob} onChange={(e) => set({ dob: e.target.value })} className={`${fieldBase} ${ring(d('dob'))} cursor-pointer px-2.5`} />
                </Field>
                <Field id="ee-join" label="Joining date" dirty={d('joiningDate')}>
                  <input id="ee-join" type="date" value={form.joiningDate} onChange={(e) => set({ joiningDate: e.target.value })} className={`${fieldBase} ${ring(d('joiningDate'))} cursor-pointer px-2.5`} />
                </Field>
              </div>
            </Group>

            <Group
              icon={MapPin}
              title="Address"
              description="Current and permanent residential address."
              aside={(
                <label className="inline-flex cursor-pointer items-center gap-2 text-[13px] font-medium text-ink-2">
                  <input type="checkbox" className="h-4 w-4 cursor-pointer rounded accent-brand-500" checked={!!form.currentAddress && form.permanentAddress === form.currentAddress} onChange={(e) => set({ permanentAddress: e.target.checked ? form.currentAddress : baseline.permanentAddress === form.currentAddress ? '' : baseline.permanentAddress })} />
                  Permanent same as current
                </label>
              )}
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field id="ee-cur" label="Current address" dirty={d('currentAddress')}>
                  <textarea id="ee-cur" rows={3} maxLength={500} value={form.currentAddress} onChange={(e) => set({ currentAddress: e.target.value })} className={`${fieldBase.replace('h-9 max-sm:h-11 ', '')} ${ring(d('currentAddress'))} resize-none px-3 py-2 leading-relaxed`} />
                </Field>
                <Field id="ee-perm" label="Permanent address" dirty={d('permanentAddress')}>
                  <textarea id="ee-perm" rows={3} maxLength={500} value={form.permanentAddress} onChange={(e) => set({ permanentAddress: e.target.value })} className={`${fieldBase.replace('h-9 max-sm:h-11 ', '')} ${ring(d('permanentAddress'))} resize-none px-3 py-2 leading-relaxed`} />
                </Field>
              </div>
            </Group>

            <Group icon={Landmark} title="Bank details" description="Where salary is paid.">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Field id="ee-acc" label="Account number" dirty={d('bankAccountNo')}>
                  <input id="ee-acc" type="text" inputMode="numeric" autoComplete="off" maxLength={16} value={form.bankAccountNo} onChange={(e) => set({ bankAccountNo: e.target.value.replace(/\D/g, '') })} className={`${fieldBase} ${ring(d('bankAccountNo'))} px-3 font-mono tabular-nums`} />
                </Field>
                <Field id="ee-ifsc" label="IFSC" dirty={d('ifscCode')}>
                  <input id="ee-ifsc" type="text" autoComplete="off" maxLength={12} value={form.ifscCode} onChange={(e) => set({ ifscCode: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} placeholder="ABCD0123456" className={`${fieldBase} ${ring(d('ifscCode'))} px-3 font-mono uppercase`} />
                </Field>
                <Field id="ee-branch" label="Branch" dirty={d('bankBranch')}>
                  <input id="ee-branch" type="text" maxLength={60} value={form.bankBranch} onChange={(e) => set({ bankBranch: e.target.value.replace(/[^A-Za-z ]/g, '').replace(/\s{2,}/g, ' ') })} className={`${fieldBase} ${ring(d('bankBranch'))} px-3`} />
                </Field>
              </div>
            </Group>

            {!isIntern && (
              <Group
                icon={IndianRupee}
                title="Salary structure"
                description="Monthly amounts in INR."
                aside={(
                  <dl className="grid grid-cols-2 gap-2 rounded-lg border border-line bg-subtle px-3 py-2 text-[13px] lg:grid-cols-1">
                    <div><dt className="text-xs text-ink-3">Gross</dt><dd className="font-serif text-base tabular-nums text-ink">₹{gross.toLocaleString('en-IN')}</dd></div>
                    <div><dt className="text-xs text-ink-3">Net</dt><dd className="tabular-nums text-ink-2">₹{net.toLocaleString('en-IN')}</dd></div>
                  </dl>
                )}
              >
                <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2">
                  {SALARY.map((k) => (
                    <Field key={k} id={`ee-${k}`} label={LABELS[k]} dirty={d(k)}>
                      <div className="relative">
                        <IndianRupee size={12} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-4" aria-hidden="true" />
                        <input id={`ee-${k}`} type="number" min="0" inputMode="numeric" value={form[k]} onChange={(e) => set({ [k]: e.target.value })} className={`${fieldBase} ${ring(d(k))} pl-7 pr-3 text-right font-mono tabular-nums`} />
                      </div>
                    </Field>
                  ))}
                </div>
              </Group>
            )}
            </div>
          </div>

          {/* Footer */}
          <div className="shrink-0 border-t border-line bg-subtle px-5 max-sm:px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {confirmDiscard ? (
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between" role="alertdialog" aria-label="Discard changes?">
                <p className="text-[13px] font-medium text-warning-700">Discard {changed.length} unsaved change{changed.length === 1 ? '' : 's'}?</p>
                <div className="flex flex-col-reverse gap-2 sm:flex-row">
                  <Button variant="secondary" autoFocus onClick={() => setConfirmDiscard(false)} className="flex-1 max-sm:h-11 sm:flex-none">Keep editing</Button>
                  <Button variant="danger" onClick={onClose} className="flex-1 max-sm:h-11 sm:flex-none">Discard</Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-[13px] text-ink-3" aria-live="polite">
                  {isDirty
                    ? <><strong className="font-semibold text-brand-600">{changed.length} change{changed.length === 1 ? '' : 's'}</strong>: {changed.map((k) => LABELS[k]).join(', ')}</>
                    : 'No changes yet'}
                </p>
                <div className="flex flex-col-reverse gap-2 sm:flex-row">
                  <Button variant="secondary" onClick={requestClose} disabled={saving} className="flex-1 max-sm:h-11 sm:flex-none">Cancel</Button>
                  <Button type="submit" disabled={!isDirty || saving} aria-busy={saving} loading={saving} icon={Check} className="flex-1 max-sm:h-11 sm:flex-none">
                    {saving ? 'Saving…' : isDirty ? `Save ${changed.length} change${changed.length === 1 ? '' : 's'}` : 'Save changes'}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
