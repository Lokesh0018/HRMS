import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  X, Edit2, AlertTriangle, Loader2, User, Phone, MapPin, Landmark, IndianRupee, RotateCcw, Check, Mail, BadgeCheck
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import {
  validatePhone, validateDesignation, validateFullName, validateDOB,
  sanitizePhone, sanitizeFullName, sanitizeDesignation
} from '../../utils/validation';
import { parsePhoneWithCountry, COUNTRY_CODES } from '../../utils/countryCodes';
import { ProtectedAvatar } from '../../utils/fileClient';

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

const fieldBase = 'h-10 w-full rounded-lg border bg-[#F8FAFC] text-[13px] text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15';
// Same look without w-full, for inputs sized inside a flex row (Tailwind v4: w-full would win)
const fieldInline = fieldBase.replace('w-full ', '');
const ring = (dirty) => (dirty ? 'border-[#246BDE]/60 bg-blue-50/40' : 'border-slate-200');

function Field({ id, label, dirty, required, hint, children }) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-700">
        {label}{required && <span className="text-rose-500" aria-hidden="true">*</span>}
        {dirty && <span className="ml-auto inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#246BDE]"><span className="h-1.5 w-1.5 rounded-full bg-[#246BDE]" aria-hidden="true" />Changed</span>}
      </label>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-slate-400">{hint}</span>}
    </div>
  );
}

function Group({ icon, title, children, aside }) {
  return (
    <fieldset className="rounded-xl border border-[#E2E8F0] bg-white p-4">
      <legend className="sr-only">{title}</legend>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          {React.createElement(icon, { size: 13, className: 'text-[#246BDE]', 'aria-hidden': true })}{title}
        </h3>
        {aside}
      </div>
      {children}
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
    <button type="button" onClick={() => reset(k)} className="mt-1 inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-[#1A56B7]">
      <RotateCcw size={11} aria-hidden="true" /> Undo
    </button>
  ) : null);

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-end justify-center bg-[#07152F]/60 backdrop-blur-[3px] sm:items-center sm:p-4"
      onMouseDown={(e) => { if (e.target === e.currentTarget) requestClose(); }}
    >
      <div role="dialog" aria-modal="true" aria-labelledby="edit-emp-title" className="shm-menu flex max-h-[94vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl border border-[#E2E8F0] bg-[#F3F6FC] shadow-[0_24px_60px_-20px_rgba(7,21,47,0.55)] sm:rounded-2xl">

        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-[#E2E8F0] bg-white px-5 py-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-blue-50 text-sm font-semibold text-[#1A56B7] ring-1 ring-slate-200">
              <ProtectedAvatar src={employee.avatar_url} alt={employee.full_name} fallback={(employee.full_name || 'E').charAt(0).toUpperCase()} className="h-full w-full rounded-full object-cover" />
            </span>
            <div className="min-w-0">
              <h2 id="edit-emp-title" className="flex items-center gap-2 font-display text-lg font-bold leading-tight text-[#0B1B3A]">
                <Edit2 size={15} className="text-[#246BDE]" aria-hidden="true" /> Edit employee
              </h2>
              <p className="truncate text-xs text-slate-500">{employee.full_name}{employee.employee_id ? ` · ${employee.employee_id}` : ''}</p>
            </div>
          </div>
          <button type="button" onClick={requestClose} disabled={saving} aria-label="Close" className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50">
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
            {error && (
              <div role="alert" className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
                <AlertTriangle size={15} className="mt-px shrink-0 text-rose-600" aria-hidden="true" /><span>{error}</span>
              </div>
            )}

            <Group icon={User} title="Profile & role">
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
                    <BadgeCheck size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                    <input
                      id="ee-empid"
                      type="text"
                      maxLength={32}
                      autoComplete="off"
                      readOnly={!isAdmin}
                      value={form.employeeId}
                      onChange={(e) => set({ employeeId: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '') })}
                      placeholder="SHM_001"
                      className={`${fieldBase} ${ring(d('employeeId'))} pl-9 pr-3 font-mono tracking-wide ${isAdmin ? '' : 'cursor-not-allowed text-slate-500'}`}
                    />
                  </div>
                  {isAdmin && renderUndo('employeeId')}
                </Field>
              </div>
            </Group>

            <Group icon={Phone} title="Contact & dates">
              <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field id="ee-email" label="Email" dirty={d('email')} hint="Used for sign-in and notifications">
                  <div className="relative">
                    <Mail size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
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
              aside={(
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-slate-600">
                  <input type="checkbox" className="h-3.5 w-3.5 cursor-pointer accent-[#246BDE]" checked={!!form.currentAddress && form.permanentAddress === form.currentAddress} onChange={(e) => set({ permanentAddress: e.target.checked ? form.currentAddress : baseline.permanentAddress === form.currentAddress ? '' : baseline.permanentAddress })} />
                  Permanent same as current
                </label>
              )}
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field id="ee-cur" label="Current address" dirty={d('currentAddress')}>
                  <textarea id="ee-cur" rows={3} maxLength={500} value={form.currentAddress} onChange={(e) => set({ currentAddress: e.target.value })} className={`${fieldBase.replace('h-10 ', '')} ${ring(d('currentAddress'))} resize-none px-3 py-2 leading-relaxed`} />
                </Field>
                <Field id="ee-perm" label="Permanent address" dirty={d('permanentAddress')}>
                  <textarea id="ee-perm" rows={3} maxLength={500} value={form.permanentAddress} onChange={(e) => set({ permanentAddress: e.target.value })} className={`${fieldBase.replace('h-10 ', '')} ${ring(d('permanentAddress'))} resize-none px-3 py-2 leading-relaxed`} />
                </Field>
              </div>
            </Group>

            <Group icon={Landmark} title="Bank details">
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
                title="Monthly salary"
                aside={<span className="text-[11px] text-slate-500">Gross <strong className="font-display text-[13px] font-bold tabular-nums text-[#0B1B3A]">₹{gross.toLocaleString('en-IN')}</strong> · Net <span className="tabular-nums">₹{net.toLocaleString('en-IN')}</span></span>}
              >
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {SALARY.map((k) => (
                    <Field key={k} id={`ee-${k}`} label={LABELS[k]} dirty={d(k)}>
                      <div className="relative">
                        <IndianRupee size={12} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                        <input id={`ee-${k}`} type="number" min="0" inputMode="numeric" value={form[k]} onChange={(e) => set({ [k]: e.target.value })} className={`${fieldBase} ${ring(d(k))} pl-7 pr-2 font-mono tabular-nums`} />
                      </div>
                    </Field>
                  ))}
                </div>
              </Group>
            )}
          </div>

          {/* Footer */}
          <div className="border-t border-[#E2E8F0] bg-white px-4 py-3 sm:px-6">
            {confirmDiscard ? (
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between" role="alertdialog" aria-label="Discard changes?">
                <p className="text-xs font-medium text-amber-800">Discard {changed.length} unsaved change{changed.length === 1 ? '' : 's'}?</p>
                <div className="flex gap-2">
                  <button type="button" autoFocus onClick={() => setConfirmDiscard(false)} className="h-10 flex-1 cursor-pointer rounded-lg border border-slate-200 bg-white px-4 text-xs font-medium text-slate-700 hover:bg-slate-50 sm:flex-none">Keep editing</button>
                  <button type="button" onClick={onClose} className="h-10 flex-1 cursor-pointer rounded-lg bg-rose-600 px-4 text-xs font-semibold text-white hover:bg-rose-700 sm:flex-none">Discard</button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs text-slate-500" aria-live="polite">
                  {isDirty
                    ? <><strong className="font-semibold text-[#1A56B7]">{changed.length} change{changed.length === 1 ? '' : 's'}</strong>: {changed.map((k) => LABELS[k]).join(', ')}</>
                    : 'No changes yet'}
                </p>
                <div className="flex gap-2">
                  <button type="button" onClick={requestClose} disabled={saving} className="h-10 flex-1 cursor-pointer rounded-lg border border-slate-200 bg-white px-4 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 sm:flex-none">Cancel</button>
                  <button type="submit" disabled={!isDirty || saving} aria-busy={saving} className="inline-flex h-10 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#246BDE] px-5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#1A56B7] disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none">
                    {saving ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Check size={15} aria-hidden="true" />}
                    {saving ? 'Saving…' : isDirty ? `Save ${changed.length} change${changed.length === 1 ? '' : 's'}` : 'Save changes'}
                  </button>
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
