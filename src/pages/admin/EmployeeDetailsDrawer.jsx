import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import {
  X, Mail, Briefcase, Building2, Home, Globe, Cake, Award, Cpu,
  Paperclip, FileText, Edit2, KeyRound, UserX, Copy, Check, ArrowRight,
  IndianRupee, ShieldAlert, Clock, AtSign, Hash, Landmark, MapPin, Eye, EyeOff, ScanFace
} from 'lucide-react';
import { ProtectedAvatar } from '../../utils/fileClient';
import { parsePhoneWithCountry, formatPhoneWithCountry } from '../../utils/countryCodes';

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const toDate = (v) => {
  if (!v) return null;
  const s = String(v);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const d = m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
};
const fmtDate = (v, withTime = false) => {
  const d = toDate(v);
  if (!d) return null;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', ...(withTime ? { hour: 'numeric', minute: '2-digit' } : {}) });
};
const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;

// "2 yrs 3 mos" from a start date to today
function tenure(from) {
  const d = toDate(from);
  if (!d) return null;
  const now = new Date();
  let months = (now.getFullYear() - d.getFullYear()) * 12 + (now.getMonth() - d.getMonth());
  if (now.getDate() < d.getDate()) months -= 1;
  if (months < 0) return 'Starts soon';
  if (months === 0) return 'Less than a month';
  const y = Math.floor(months / 12);
  const mo = months % 12;
  return [y ? `${y} yr${y > 1 ? 's' : ''}` : '', mo ? `${mo} mo${mo > 1 ? 's' : ''}` : ''].filter(Boolean).join(' ');
}
function age(dob) {
  const d = toDate(dob);
  if (!d) return null;
  const now = new Date();
  let a = now.getFullYear() - d.getFullYear();
  if (now.getMonth() < d.getMonth() || (now.getMonth() === d.getMonth() && now.getDate() < d.getDate())) a -= 1;
  return a;
}

const STATUS = {
  Terminated: 'border-rose-200 bg-rose-50 text-rose-700',
  Locked: 'border-amber-200 bg-amber-50 text-amber-800',
  Pending: 'border-amber-200 bg-amber-50 text-amber-800',
  Active: 'border-emerald-200 bg-emerald-50 text-emerald-700'
};
const DOT = { Terminated: 'bg-rose-500', Locked: 'bg-amber-500', Pending: 'bg-amber-400', Active: 'bg-emerald-500' };
const statusOf = (e) => (e.status === 'Terminated' ? 'Terminated' : e.status === 'Locked' ? 'Locked' : (e.status === 'Pending' || e.status === 'Registered') ? 'Pending' : 'Active');

/* ------------------------------------------------------------------ */
/* Building blocks                                                     */
/* ------------------------------------------------------------------ */

function Section({ title, icon, children, action }) {
  return (
    <section className="rounded-xl border border-[#E2E8F0] bg-white">
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
        <h3 className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          {React.createElement(icon, { size: 13, className: 'text-[#246BDE]', 'aria-hidden': true })}
          {title}
        </h3>
        {action}
      </div>
      <dl className="divide-y divide-slate-100">{children}</dl>
    </section>
  );
}

function Row({ label, children, mono = false }) {
  return (
    <div className="grid grid-cols-[120px_1fr] items-start gap-3 px-4 py-2.5 text-[13px] sm:grid-cols-[140px_1fr]">
      <dt className="text-slate-500">{label}</dt>
      <dd className={`min-w-0 break-words text-[#0F172A] ${mono ? 'font-mono text-[12px]' : ''}`}>
        {children ?? <span className="text-slate-400">—</span>}
      </dd>
    </div>
  );
}

// Bank account: masked by default, revealed on demand
function BankAccount({ value }) {
  const [shown, setShown] = useState(false);
  const v = String(value || '');
  if (!v) return null;
  const masked = v.length > 4 ? `${'•'.repeat(Math.min(8, v.length - 4))} ${v.slice(-4)}` : v;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span className="font-mono text-[12px] tabular-nums tracking-wide">{shown ? v : masked}</span>
      <button
        type="button"
        onClick={() => setShown((x) => !x)}
        aria-pressed={shown}
        aria-label={shown ? 'Hide account number' : 'Show account number'}
        className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md px-1.5 text-[11px] font-semibold text-[#1A56B7] transition-colors hover:bg-blue-50"
      >
        {shown ? <EyeOff size={12} aria-hidden="true" /> : <Eye size={12} aria-hidden="true" />}
        {shown ? 'Hide' : 'Show'}
      </button>
      {shown && <CopyButton value={v} label="account number" />}
    </span>
  );
}

function CopyButton({ value, label }) {
  const [done, setDone] = useState(false);
  if (!value) return null;
  return (
    <button
      type="button"
      onClick={() => { navigator.clipboard?.writeText(String(value)); setDone(true); setTimeout(() => setDone(false), 1800); }}
      aria-label={done ? `${label} copied` : `Copy ${label}`}
      title={done ? 'Copied' : `Copy ${label}`}
      className="ml-1.5 inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md align-middle text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
    >
      {done ? <Check size={12} className="text-emerald-600" aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Drawer                                                              */
/* ------------------------------------------------------------------ */

/**
 * Slide-over with an employee's full record.
 * Props: employee, hrDocsCount, isPastTab, suspendKeys (another modal is open above),
 *        onClose, onEdit, onUnlock, onTerminate, onViewDocs(type)
 */
export default function EmployeeDetailsDrawer({
  employee: e, hrDocsCount = 0, isPastTab = false, suspendKeys = false,
  onClose, onEdit, onUnlock, onTerminate, onViewDocs
}) {
  const closeRef = useRef(null);
  const returnFocusRef = useRef(null);

  // Focus management + Esc + scroll lock
  useEffect(() => {
    returnFocusRef.current = document.activeElement;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const t = setTimeout(() => closeRef.current?.focus(), 30);
    return () => {
      clearTimeout(t);
      document.body.style.overflow = prev;
      returnFocusRef.current?.focus?.();
    };
  }, []);
  useEffect(() => {
    if (suspendKeys) return undefined;
    const onKey = (ev) => { if (ev.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [suspendKeys, onClose]);

  if (!e) return null;

  const status = statusOf(e);
  const pending = status === 'Pending';
  const { countryCode, phone } = parsePhoneWithCountry(e.phone || '');
  const phoneText = phone ? formatPhoneWithCountry(countryCode, phone) : (e.phone || null);
  const telHref = phoneText ? `tel:${phoneText.replace(/\s+/g, '')}` : null;
  const modeIcon = e.work_mode === 'Work From Home' ? Home : e.work_mode === 'Hybrid' ? Globe : Building2;
  const isIntern = e.role === 'Intern';
  const gross = Number(e.gross_salary) || (Number(e.basic_pay) || 0) + (Number(e.hra) || 0) + (Number(e.other_allowances) || 0);
  const hasPay = !isIntern && [e.basic_pay, e.hra, e.pf, e.other_allowances, e.gross_salary].some((v) => Number(v) > 0);
  const selfDocs = e.employee_uploaded_docs || [];
  const joined = e.joining_date || e.created_at;
  const years = age(e.dob);

  return createPortal(
    <div className="fixed inset-0 z-[9000]" role="presentation">
      {/* Backdrop */}
      <div className="shm-backdrop-fade absolute inset-0 bg-[#07152F]/45 backdrop-blur-[2px]" onClick={onClose} aria-hidden="true" />

      {/* Panel */}
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="emp-drawer-title"
        className="shm-drawer-in absolute inset-y-0 right-0 flex w-full max-w-[520px] flex-col bg-[#F3F6FC] shadow-[-24px_0_60px_-24px_rgba(7,21,47,0.45)]"
      >
        {/* Header — navy identity card */}
        <div className="relative shrink-0 overflow-hidden px-5 pb-5 pt-4 text-white sm:px-6" style={{ background: 'linear-gradient(120deg, #07152F 0%, #0B1B3A 55%, #102A5A 100%)' }}>
          <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-[#246BDE]/25 blur-3xl" aria-hidden="true" />
          <div className="relative flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-blue-200">Employee details</span>
            <button
              ref={closeRef}
              type="button"
              onClick={onClose}
              aria-label="Close details"
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-slate-300 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-white"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>

          <div className="relative mt-3 flex items-center gap-4">
            <span className="rounded-full bg-white/15 p-[3px]">
              <span className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-full bg-blue-50 text-lg font-semibold text-[#1A56B7]">
                <ProtectedAvatar src={e.avatar_url} alt={e.full_name} fallback={(e.full_name || 'E').charAt(0).toUpperCase()} className="h-full w-full rounded-full object-cover" />
              </span>
            </span>
            <div className="min-w-0">
              <h2 id="emp-drawer-title" className="truncate font-display text-xl font-bold leading-tight">{e.full_name}</h2>
              <p className="truncate text-[13px] text-slate-300">{e.designation || 'Specialist'}</p>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${STATUS[status]}`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${DOT[status]}`} aria-hidden="true" /> {pending ? 'Pending onboarding' : status}
                </span>
                <span className="rounded-full border border-white/15 bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-blue-100">{e.role}</span>
                {e.employee_id && <span className="rounded-full border border-white/15 bg-white/10 px-2 py-0.5 font-mono text-[11px] text-slate-200">{e.employee_id}</span>}
              </div>
            </div>
          </div>

          {/* Quick facts */}
          <div className="relative mt-4 grid grid-cols-3 divide-x divide-white/10 rounded-xl border border-white/10 bg-white/[0.06] py-2.5 text-center">
            <div className="px-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Tenure</p>
              <p className="mt-0.5 truncate text-[13px] font-semibold">{isPastTab ? '—' : (tenure(joined) || '—')}</p>
            </div>
            <div className="px-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Points</p>
              <p className="mt-0.5 text-[13px] font-semibold tabular-nums">{Number(e.reward_points || 0).toLocaleString('en-IN')}</p>
            </div>
            <div className="px-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Documents</p>
              <p className="mt-0.5 text-[13px] font-semibold tabular-nums">{hrDocsCount + selfDocs.length}</p>
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
          {pending && (
            <Link to={`/admin/onboard-employee?empId=${e.id}`} className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-900 transition-colors hover:bg-amber-100">
              <span><strong className="font-semibold">Pending onboarding.</strong> Add documents to activate this account.</span>
              <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-[#1A56B7]">Onboard <ArrowRight size={14} aria-hidden="true" /></span>
            </Link>
          )}

          {status === 'Terminated' && (
            <section className="rounded-xl border border-rose-200 bg-rose-50/70 px-4 py-3 text-[13px] text-rose-900">
              <p className="flex items-center gap-2 font-semibold"><ShieldAlert size={15} aria-hidden="true" /> Access terminated{fmtDate(e.terminated_at) ? ` on ${fmtDate(e.terminated_at)}` : ''}</p>
              {e.termination_reason && <p className="mt-1 text-rose-800">{e.termination_reason}</p>}
            </section>
          )}

          <Section title="Contact" icon={Mail}>
            <Row label="Email">
              {e.email ? <><a href={`mailto:${e.email}`} className="text-[#1A56B7] hover:underline">{e.email}</a><CopyButton value={e.email} label="email" /></> : null}
            </Row>
            <Row label="Phone">
              {phoneText ? <><a href={telHref} className="tabular-nums text-[#1A56B7] hover:underline">{phoneText}</a><CopyButton value={phoneText} label="phone number" /></> : null}
            </Row>
            <Row label="Username">{e.username ? <span className="inline-flex items-center gap-1"><AtSign size={12} className="text-slate-400" aria-hidden="true" />{e.username}</span> : null}</Row>
          </Section>

          <Section title="Employment" icon={Briefcase}>
            <Row label="Employee ID" mono>{e.employee_id ? <>{e.employee_id}<CopyButton value={e.employee_id} label="employee ID" /></> : null}</Row>
            <Row label="Role">{e.role}</Row>
            <Row label="Designation">{e.designation || null}</Row>
            <Row label="Work mode">
              <span className="inline-flex items-center gap-1.5">{React.createElement(modeIcon, { size: 13, className: 'text-slate-400', 'aria-hidden': true })}{e.work_mode || 'Onsite'}</span>
            </Row>
            <Row label="Joining date">{fmtDate(e.joining_date) || null}</Row>
            <Row label="Added to system">{fmtDate(e.created_at)}</Row>
            <Row label="Reward points"><span className="inline-flex items-center gap-1.5 tabular-nums"><Award size={13} className="text-amber-500" aria-hidden="true" />{Number(e.reward_points || 0).toLocaleString('en-IN')}</span></Row>
          </Section>

          <Section title="Personal" icon={Cake}>
            <Row label="Date of birth">{fmtDate(e.dob) ? <>{fmtDate(e.dob)}{years !== null && <span className="text-slate-500"> · {years} yrs</span>}</> : null}</Row>
            <Row label="Current address">
              {e.current_address ? <span className="inline-flex items-start gap-1.5"><MapPin size={13} className="mt-0.5 shrink-0 text-slate-400" aria-hidden="true" /><span className="whitespace-pre-line">{e.current_address}</span></span> : null}
            </Row>
            <Row label="Permanent address">
              {e.permanent_address
                ? (e.permanent_address === e.current_address
                  ? <span className="text-slate-500">Same as current address</span>
                  : <span className="inline-flex items-start gap-1.5"><MapPin size={13} className="mt-0.5 shrink-0 text-slate-400" aria-hidden="true" /><span className="whitespace-pre-line">{e.permanent_address}</span></span>)
                : null}
            </Row>
          </Section>

          <Section title="Bank details" icon={Landmark}>
            {e.bank_account_no || e.ifsc_code || e.bank_branch ? (
              <>
                <Row label="Account number"><BankAccount value={e.bank_account_no} /></Row>
                <Row label="IFSC" mono>{e.ifsc_code ? <>{e.ifsc_code}<CopyButton value={e.ifsc_code} label="IFSC code" /></> : null}</Row>
                <Row label="Branch">{e.bank_branch || null}</Row>
              </>
            ) : (
              <Row label="Bank">Not added yet</Row>
            )}
          </Section>

          {!isIntern && (
            <Section title="Monthly compensation" icon={IndianRupee}>
              {hasPay ? (
                <>
                  <Row label="Basic pay"><span className="tabular-nums">{inr(e.basic_pay)}</span></Row>
                  <Row label="HRA"><span className="tabular-nums">{inr(e.hra)}</span></Row>
                  <Row label="Other allowances"><span className="tabular-nums">{inr(e.other_allowances)}</span></Row>
                  <Row label="PF deduction"><span className="tabular-nums text-rose-700">− {inr(e.pf)}</span></Row>
                  <div className="grid grid-cols-[120px_1fr] gap-3 bg-[#F8FAFC] px-4 py-3 text-[13px] sm:grid-cols-[140px_1fr]">
                    <dt className="font-semibold text-slate-700">Gross salary</dt>
                    <dd className="font-display text-[15px] font-bold tabular-nums text-[#0B1B3A]">{inr(gross)}</dd>
                  </div>
                </>
              ) : (
                <Row label="Salary">Not set yet</Row>
              )}
            </Section>
          )}

          <Section title="Device & security" icon={Cpu}>
            <Row label="Face ID">
              {Number(e.is_face_enrolled) === 1
                ? <span className="inline-flex items-center gap-1.5 text-emerald-700"><ScanFace size={13} aria-hidden="true" /> Enrolled{fmtDate(e.face_enrolled_at) ? <span className="text-slate-500"> · {fmtDate(e.face_enrolled_at)}</span> : null}</span>
                : <span className="inline-flex items-center gap-1.5 text-amber-700"><ScanFace size={13} aria-hidden="true" /> Not enrolled</span>}
            </Row>
            {e.bound_device_fingerprint ? (
              <>
                <Row label="Device ID" mono><span className="break-all">{e.bound_device_fingerprint}</span><CopyButton value={e.bound_device_fingerprint} label="device ID" /></Row>
                <Row label="Bound IP" mono>{e.bound_ip || null}</Row>
                <Row label="Bound on">{fmtDate(e.bound_at, true)}</Row>
              </>
            ) : (
              <Row label="Device">Not bound yet — binds on first sign-in</Row>
            )}
          </Section>

          <Section title="Documents" icon={Paperclip}>
            <div className="grid grid-cols-2 gap-2 p-3">
              <button type="button" onClick={() => onViewDocs('hr')} className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-left text-[13px] transition-colors hover:border-[#BFD3F5] hover:bg-blue-50/40">
                <span className="flex items-center gap-2 text-slate-700"><Paperclip size={14} className="text-[#246BDE]" aria-hidden="true" /> HR documents</span>
                <span className="font-semibold tabular-nums text-[#0F172A]">{hrDocsCount}</span>
              </button>
              <button type="button" onClick={() => onViewDocs('employee')} className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-left text-[13px] transition-colors hover:border-emerald-200 hover:bg-emerald-50/40">
                <span className="flex items-center gap-2 text-slate-700"><FileText size={14} className="text-emerald-600" aria-hidden="true" /> Uploads</span>
                <span className="font-semibold tabular-nums text-[#0F172A]">{selfDocs.length}</span>
              </button>
            </div>
          </Section>

          {e.onboarding_reminder_sent_at && (
            <p className="flex items-center gap-1.5 px-1 text-[11px] text-slate-500">
              <Clock size={12} aria-hidden="true" /> Onboarding reminder sent {fmtDate(e.onboarding_reminder_sent_at, true)}
            </p>
          )}
          <p className="flex items-center gap-1.5 px-1 pb-1 text-[11px] text-slate-400">
            <Hash size={11} aria-hidden="true" /> Record {String(e.id).slice(0, 8)}
          </p>
        </div>

        {/* Footer actions */}
        <div className="shrink-0 border-t border-[#E2E8F0] bg-white px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2">
            <button type="button" onClick={onEdit} className="inline-flex h-10 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#246BDE] text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#1A56B7]">
              <Edit2 size={14} aria-hidden="true" /> Edit profile
            </button>
            <button type="button" onClick={onUnlock} className="inline-flex h-10 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 text-xs font-semibold text-amber-800 transition-colors hover:bg-amber-100">
              <KeyRound size={14} aria-hidden="true" /> Unlock code
            </button>
            {!isPastTab && (
              <button type="button" onClick={onTerminate} title="Terminate access" aria-label={`Terminate ${e.full_name}`} className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-700 transition-colors hover:bg-rose-100">
                <UserX size={15} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </aside>
    </div>,
    document.body
  );
}
