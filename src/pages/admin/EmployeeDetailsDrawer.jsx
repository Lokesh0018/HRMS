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
import { Badge, Button, IconButton, DescriptionList, cn } from '../../components/ui';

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

// Status -> Badge tone (labelled, never colour alone)
const STATUS_TONE = { Terminated: 'danger', Locked: 'warning', Pending: 'warning', Active: 'success' };
const statusOf = (e) => (e.status === 'Terminated' ? 'Terminated' : e.status === 'Locked' ? 'Locked' : (e.status === 'Pending' || e.status === 'Registered') ? 'Pending' : 'Active');

/* ------------------------------------------------------------------ */
/* Building blocks                                                     */
/* ------------------------------------------------------------------ */

function Section({ title, icon, children, action, items, columns = 2 }) {
  return (
    <section className="rounded-card border border-line bg-surface shadow-card">
      <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-50 text-brand-500" aria-hidden="true">
            {React.createElement(icon, { size: 14 })}
          </span>
          {title}
        </h3>
        {action}
      </div>
      {items ? (
        <div className="px-4 py-4">
          <DescriptionList items={items} columns={columns} />
        </div>
      ) : (
        <dl className="divide-y divide-line">{children}</dl>
      )}
    </section>
  );
}

// Muted placeholder for empty values inside a DescriptionList
const none = <span className="font-normal text-ink-4">—</span>;

function Row({ label, children, mono = false }) {
  return (
    <div className="grid grid-cols-[120px_1fr] items-start gap-3 px-4 py-2.5 text-[13px] leading-5 sm:grid-cols-[140px_1fr]">
      <dt className="text-ink-3">{label}</dt>
      <dd className={cn('min-w-0 break-words font-medium text-ink', mono && 'font-mono text-xs')}>
        {children ?? <span className="font-normal text-ink-4">—</span>}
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
        className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md px-1.5 text-xs font-semibold text-brand-600 max-sm:h-9 max-sm:px-2.5 transition-colors hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-brand-500"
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
      className="ml-1.5 inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md align-middle max-sm:-my-1.5 max-sm:h-9 max-sm:w-9 text-ink-4 transition-colors hover:bg-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-brand-500"
    >
      {done ? <Check size={12} className="text-success-600" aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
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
      <div className="shm-backdrop-fade absolute inset-0 bg-brand-950/50" onClick={onClose} aria-hidden="true" />

      {/* Panel */}
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="emp-drawer-title"
        className="shm-drawer-in absolute inset-y-0 right-0 flex w-full max-w-[520px] flex-col border-l border-line bg-canvas shadow-pop"
      >
        {/* Header — light identity card */}
        <div className="sticky top-0 z-10 shrink-0 border-b border-line bg-surface px-5 pb-5 pt-4 max-sm:px-4 max-sm:pb-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-[0.08em] text-brand-500">Employee details</span>
            <IconButton ref={closeRef} icon={X} label="Close details" onClick={onClose} />
          </div>

          <div className="mt-2 flex items-center gap-4 max-sm:gap-3">
            <span className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-50 text-lg font-semibold text-brand-600 ring-1 ring-inset ring-brand-100">
              <ProtectedAvatar src={e.avatar_url} alt={e.full_name} fallback={(e.full_name || 'E').charAt(0).toUpperCase()} className="h-full w-full rounded-full object-cover" />
            </span>
            <div className="min-w-0">
              <h2 id="emp-drawer-title" className="truncate font-serif text-[22px] font-normal leading-tight text-ink">{e.full_name}</h2>
              <p className="mt-0.5 truncate text-[13px] text-ink-3">{e.designation || 'Specialist'}</p>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <Badge tone={STATUS_TONE[status]} dot>{pending ? 'Pending onboarding' : status}</Badge>
                <Badge tone="brand">{e.role}</Badge>
                {e.employee_id && <Badge tone="neutral" className="font-mono">{e.employee_id}</Badge>}
              </div>
            </div>
          </div>

          {/* Quick facts */}
          <dl className="mt-4 grid grid-cols-3 divide-x divide-line rounded-lg border border-line bg-subtle py-2.5 text-center">
            <div className="px-2">
              <dt className="text-xs font-medium text-ink-3">Tenure</dt>
              <dd className="mt-0.5 truncate text-sm font-semibold text-ink">{isPastTab ? '—' : (tenure(joined) || '—')}</dd>
            </div>
            <div className="px-2">
              <dt className="text-xs font-medium text-ink-3">Points</dt>
              <dd className="mt-0.5 text-sm font-semibold tabular-nums text-ink">{Number(e.reward_points || 0).toLocaleString('en-IN')}</dd>
            </div>
            <div className="px-2">
              <dt className="text-xs font-medium text-ink-3">Documents</dt>
              <dd className="mt-0.5 text-sm font-semibold tabular-nums text-ink">{hrDocsCount + selfDocs.length}</dd>
            </div>
          </dl>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
          {pending && (
            <Link to={`/admin/onboard-employee?empId=${e.id}`} className="flex items-center justify-between gap-3 rounded-card border border-warning-200 bg-warning-50 px-4 py-3 text-[13px] leading-5 text-warning-700 transition-colors hover:border-warning-600/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500">
              <span><strong className="font-semibold">Pending onboarding.</strong> Add documents to activate this account.</span>
              <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-brand-600">Onboard <ArrowRight size={14} aria-hidden="true" /></span>
            </Link>
          )}

          {status === 'Terminated' && (
            <section className="rounded-card border border-danger-200 bg-danger-50 px-4 py-3 text-[13px] leading-5 text-danger-700">
              <p className="flex items-center gap-2 font-semibold"><ShieldAlert size={15} aria-hidden="true" /> Access terminated{fmtDate(e.terminated_at) ? ` on ${fmtDate(e.terminated_at)}` : ''}</p>
              {e.termination_reason && <p className="mt-1 opacity-90">{e.termination_reason}</p>}
            </section>
          )}

          <Section
            title="Contact"
            icon={Mail}
            columns={1}
            items={[
              { label: 'Email', value: e.email ? <><a href={`mailto:${e.email}`} className="text-brand-600 hover:underline">{e.email}</a><CopyButton value={e.email} label="email" /></> : none },
              { label: 'Phone', value: phoneText ? <><a href={telHref} className="tabular-nums text-brand-600 hover:underline">{phoneText}</a><CopyButton value={phoneText} label="phone number" /></> : none },
              { label: 'Username', value: e.username ? <span className="inline-flex items-center gap-1"><AtSign size={12} className="text-ink-4" aria-hidden="true" />{e.username}</span> : none }
            ]}
          />

          <Section
            title="Employment"
            icon={Briefcase}
            items={[
              { label: 'Employee ID', value: e.employee_id ? <span className="font-mono text-xs">{e.employee_id}<CopyButton value={e.employee_id} label="employee ID" /></span> : none },
              { label: 'Role', value: e.role ?? none },
              { label: 'Designation', value: e.designation || none },
              { label: 'Work mode', value: <span className="inline-flex items-center gap-1.5">{React.createElement(modeIcon, { size: 13, className: 'text-ink-4', 'aria-hidden': true })}{e.work_mode || 'Onsite'}</span> },
              { label: 'Joining date', value: fmtDate(e.joining_date) || none },
              { label: 'Added to system', value: fmtDate(e.created_at) ?? none },
              { label: 'Reward points', value: <span className="inline-flex items-center gap-1.5 tabular-nums"><Award size={13} className="text-warning-600" aria-hidden="true" />{Number(e.reward_points || 0).toLocaleString('en-IN')}</span> }
            ]}
          />

          <Section
            title="Personal"
            icon={Cake}
            columns={1}
            items={[
              { label: 'Date of birth', value: fmtDate(e.dob) ? <>{fmtDate(e.dob)}{years !== null && <span className="font-normal text-ink-3"> · {years} yrs</span>}</> : none },
              { label: 'Current address', value: e.current_address ? <span className="inline-flex items-start gap-1.5"><MapPin size={13} className="mt-0.5 shrink-0 text-ink-4" aria-hidden="true" /><span className="whitespace-pre-line">{e.current_address}</span></span> : none },
              {
                label: 'Permanent address',
                value: e.permanent_address
                  ? (e.permanent_address === e.current_address
                    ? <span className="font-normal text-ink-3">Same as current address</span>
                    : <span className="inline-flex items-start gap-1.5"><MapPin size={13} className="mt-0.5 shrink-0 text-ink-4" aria-hidden="true" /><span className="whitespace-pre-line">{e.permanent_address}</span></span>)
                  : none
              }
            ]}
          />

          <Section
            title="Bank details"
            icon={Landmark}
            items={e.bank_account_no || e.ifsc_code || e.bank_branch ? [
              { label: 'Account number', value: e.bank_account_no ? <BankAccount value={e.bank_account_no} /> : none },
              { label: 'IFSC', value: e.ifsc_code ? <span className="font-mono text-xs">{e.ifsc_code}<CopyButton value={e.ifsc_code} label="IFSC code" /></span> : none },
              { label: 'Branch', value: e.bank_branch || none }
            ] : [
              { label: 'Bank', value: 'Not added yet' }
            ]}
          />

          {!isIntern && (
            <Section title="Monthly compensation" icon={IndianRupee}>
              {hasPay ? (
                <>
                  <Row label="Basic pay"><span className="block text-right tabular-nums">{inr(e.basic_pay)}</span></Row>
                  <Row label="HRA"><span className="block text-right tabular-nums">{inr(e.hra)}</span></Row>
                  <Row label="Other allowances"><span className="block text-right tabular-nums">{inr(e.other_allowances)}</span></Row>
                  <Row label="PF deduction"><span className="block text-right tabular-nums text-danger-700">− {inr(e.pf)}</span></Row>
                  <div className="grid grid-cols-[120px_1fr] gap-3 rounded-b-card bg-subtle px-4 py-3 text-[13px] sm:grid-cols-[140px_1fr]">
                    <dt className="font-semibold text-ink-2">Gross salary</dt>
                    <dd className="text-right font-serif text-[17px] font-normal tabular-nums text-ink">{inr(gross)}</dd>
                  </div>
                </>
              ) : (
                <Row label="Salary">Not set yet</Row>
              )}
            </Section>
          )}

          <Section
            title="Device & security"
            icon={Cpu}
            columns={1}
            items={[
              {
                label: 'Face ID',
                value: Number(e.is_face_enrolled) === 1
                  ? <span className="inline-flex flex-wrap items-center gap-1.5"><Badge tone="success" icon={ScanFace} size="xs">Enrolled</Badge>{fmtDate(e.face_enrolled_at) ? <span className="font-normal text-ink-3">{fmtDate(e.face_enrolled_at)}</span> : null}</span>
                  : <Badge tone="warning" icon={ScanFace} size="xs">Not enrolled</Badge>
              },
              ...(e.bound_device_fingerprint ? [
                { label: 'Device ID', value: <span className="font-mono text-xs"><span className="break-all">{e.bound_device_fingerprint}</span><CopyButton value={e.bound_device_fingerprint} label="device ID" /></span> },
                { label: 'Bound IP', value: e.bound_ip ? <span className="font-mono text-xs">{e.bound_ip}</span> : none },
                { label: 'Bound on', value: fmtDate(e.bound_at, true) ?? none }
              ] : [
                { label: 'Device', value: 'Not bound yet — binds on first sign-in' }
              ])
            ]}
          />

          <Section title="Documents" icon={Paperclip}>
            <div className="grid grid-cols-2 gap-2 p-3">
              <button type="button" onClick={() => onViewDocs('hr')} className="flex cursor-pointer items-center justify-between rounded-lg border border-line bg-surface px-3 py-2.5 text-left text-[13px] max-sm:min-h-11 max-sm:gap-2 transition-colors hover:border-brand-200 hover:bg-brand-50/50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500">
                <span className="flex items-center gap-2 text-ink-2"><Paperclip size={14} className="text-brand-500" aria-hidden="true" /> HR documents</span>
                <span className="font-semibold tabular-nums text-ink">{hrDocsCount}</span>
              </button>
              <button type="button" onClick={() => onViewDocs('employee')} className="flex cursor-pointer items-center justify-between rounded-lg border border-line bg-surface px-3 py-2.5 text-left text-[13px] max-sm:min-h-11 max-sm:gap-2 transition-colors hover:border-brand-200 hover:bg-brand-50/50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500">
                <span className="flex items-center gap-2 text-ink-2"><FileText size={14} className="text-brand-500" aria-hidden="true" /> Uploads</span>
                <span className="font-semibold tabular-nums text-ink">{selfDocs.length}</span>
              </button>
            </div>
          </Section>

          {e.onboarding_reminder_sent_at && (
            <p className="flex items-center gap-1.5 px-1 text-xs text-ink-3">
              <Clock size={12} aria-hidden="true" /> Onboarding reminder sent {fmtDate(e.onboarding_reminder_sent_at, true)}
            </p>
          )}
          <p className="flex items-center gap-1.5 px-1 pb-1 text-xs text-ink-3">
            <Hash size={11} aria-hidden="true" /> Record {String(e.id).slice(0, 8)}
          </p>
        </div>

        {/* Footer actions */}
        <div className="shrink-0 border-t border-line bg-surface px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
          <div className="flex items-center gap-2">
            <Button size="lg" icon={Edit2} onClick={onEdit} className="flex-1 max-sm:px-3">
              Edit<span className="max-[399px]:hidden"> profile</span>
            </Button>
            <Button size="lg" variant="secondary" icon={KeyRound} onClick={onUnlock} className="flex-1 max-sm:px-3">
              Unlock code
            </Button>
            {!isPastTab && (
              <IconButton size="lg" variant="danger-soft" icon={UserX} onClick={onTerminate} label={`Terminate ${e.full_name}`} title="Terminate access" />
            )}
          </div>
        </div>
      </aside>
    </div>,
    document.body
  );
}
