import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Briefcase, MapPin, Clock, Search, Upload, FileText, Image as ImageIcon,
  CheckCircle2, AlertCircle, X, UserPlus, Users, Building2,
  CalendarDays, Eye, Award, Hourglass, Star, Send, ListChecks,
} from 'lucide-react';
import { api } from '../../api/client';
import {
  PageHeader, Card, CardHeader, StatCard, Button, IconButton, Badge, EmptyState, Callout,
  Skeleton, Table, THead, TH, TR, TD, Meter, FIELD, notify, cn,
} from '../../components/ui';

const RELATIONSHIPS = ['Friend', 'Former colleague', 'Family', 'Classmate', 'Professional network', 'Other'];
const JOB_TYPES = ['Full-Time', 'Part-Time', 'Contract', 'Internship'];
const STANDARD_FIELD_IDS = new Set(['full_name', 'email', 'phone', 'resume', 'photo']);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESUME_MAX = 10 * 1024 * 1024;
const PHOTO_MAX = 5 * 1024 * 1024;
const NOTE_MIN = 20;
const NOTE_MAX = 1000;

const INPUT = FIELD.input;
const TEXTAREA = cn(FIELD.textarea, 'min-h-0 resize-none');
const LABEL = FIELD.label;

const STATUS_META = {
  New: { label: 'Under review', tone: 'brand' },
  Shortlisted: { label: 'Shortlisted', tone: 'warning' },
  Hired: { label: 'Hired', tone: 'success' },
  Rejected: { label: 'Not selected', tone: 'danger' },
};

const EMPTY_FORM = {
  candidateName: '', email: '', phone: '', experienceYears: '', currentCompany: '',
  portfolioUrl: '', coverNote: '', relationship: '', referralNote: '', customResponses: {},
};

function formatDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function toList(text) {
  if (!text) return [];
  if (Array.isArray(text)) return text.map(String).filter(Boolean);
  return String(text)
    .split(/\r?\n|•|;(?=\s)/)
    .map((l) => l.replace(/^\s*(?:[-*•·]|\d+[.)])\s*/, '').trim())
    .filter(Boolean);
}

function parseSchema(raw) {
  if (!raw) return [];
  try {
    const arr = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function customFieldsOf(schema) {
  return schema.filter((f) => f && f.id && !STANDARD_FIELD_IDS.has(f.id) && f.type !== 'file' && f.type !== 'image');
}

function fileExt(name) {
  return String(name || '').split('.').pop().toLowerCase();
}

function StatusPill({ status }) {
  const m = STATUS_META[status] || { label: status || 'Unknown', tone: 'neutral' };
  return <Badge tone={m.tone} dot>{m.label}</Badge>;
}

function BulletSection({ title, text }) {
  const items = toList(text);
  if (items.length === 0) return null;
  return (
    <section>
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.08em] text-ink-3">{title}</h3>
      <ul className="space-y-1.5">
        {items.map((item, i) => (
          <li key={i} className="flex gap-2.5 text-sm leading-6 text-ink-2">
            <span className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-brand-500" aria-hidden="true" />
            <span className="min-w-0 break-words">{item}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function JobMeta({ job }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-ink-4">
      {job.location && <span className="inline-flex items-center gap-1.5"><MapPin size={14} className="text-ink-4" aria-hidden="true" />{job.location}</span>}
      {job.experience && <span className="inline-flex items-center gap-1.5"><Clock size={14} className="text-ink-4" aria-hidden="true" />{job.experience}</span>}
      <span className="inline-flex items-center gap-1.5"><CalendarDays size={14} className="text-ink-4" aria-hidden="true" />Posted {formatDate(job.created_at)}</span>
    </div>
  );
}

function JobBadges({ job }) {
  if (!job.department && !job.work_mode && !job.type) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {job.type && <Badge tone="brand" size="xs" icon={Briefcase}>{job.type}</Badge>}
      {job.department && <Badge tone="neutral" size="xs" icon={Building2}>{job.department}</Badge>}
      {job.work_mode && <Badge tone="neutral" size="xs">{job.work_mode}</Badge>}
    </div>
  );
}

function ModalShell({ titleId, icon, title, subtitle, onClose, closeDisabled, maxW = 'max-w-3xl', children, footer }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !closeDisabled) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, closeDisabled]);

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-end justify-center bg-brand-950/50 sm:items-center sm:p-4"
      onMouseDown={(e) => { if (e.target === e.currentTarget && !closeDisabled) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`shm-sheet glass-strong flex max-h-[92dvh] w-full ${maxW} flex-col overflow-hidden rounded-t-[24px] sm:max-h-[90vh] sm:rounded-card`}
      >
        <span className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-line-strong sm:hidden" aria-hidden="true" />
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-line px-5 py-4 max-sm:px-4">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-500" aria-hidden="true">{icon}</span>
            <div className="min-w-0">
              <h2 id={titleId} className="break-words font-display text-base font-semibold leading-6 text-ink">{title}</h2>
              {subtitle && <p className="mt-0.5 text-[13px] leading-5 text-ink-3">{subtitle}</p>}
            </div>
          </div>
          <IconButton icon={X} label="Close" size="sm" onClick={onClose} disabled={closeDisabled} />
        </div>
        {children}
        {footer && <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-line bg-subtle px-5 py-3 max-sm:px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end [&>*]:w-full max-sm:[&>*]:h-11 sm:[&>*]:w-auto">{footer}</div>}
      </div>
    </div>,
    document.body
  );
}

function JobDetailsModal({ job, onClose, onRefer }) {
  return (
    <ModalShell
      titleId="job-details-title"
      icon={<Briefcase size={18} />}
      title={job.title}
      subtitle={[job.department, job.location, job.type].filter(Boolean).join(' · ')}
      onClose={onClose}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose}>Close</Button>
          <Button icon={UserPlus} onClick={() => onRefer(job)}>Refer a candidate</Button>
        </>
      )}
    >
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-5 py-5 max-sm:px-4 max-sm:py-4">
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-control border border-line bg-line sm:grid-cols-3">
          {[
            ['Experience', job.experience],
            ['Work mode', job.work_mode],
            ['Openings', job.openings_count],
            ['Salary', job.salary_range],
            ['Apply by', job.application_deadline ? formatDate(job.application_deadline) : null],
            ['Posted', formatDate(job.created_at)],
          ].filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => (
            <div key={k} className="min-w-0 bg-subtle px-3.5 py-2.5 max-sm:px-3">
              <dt className="text-xs text-ink-4">{k}</dt>
              <dd className="mt-0.5 break-words text-sm font-medium text-ink">{v}</dd>
            </div>
          ))}
        </dl>
        {job.description && (
          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.08em] text-ink-3">About the role</h3>
            <p className="whitespace-pre-line break-words text-sm leading-6 text-ink-2">{job.description}</p>
          </section>
        )}
        <BulletSection title="Responsibilities" text={job.responsibilities} />
        <BulletSection title="Skills" text={job.skills_required || job.skills} />
        <BulletSection title="Eligibility" text={job.eligibility} />
      </div>
    </ModalShell>
  );
}

function FileDrop({ id, label, hint, accept, file, onFile, onRemove, icon, preview, required }) {
  const [over, setOver] = useState(false);
  const inputRef = useRef(null);
  return (
    <div>
      <span className={LABEL}>{label}{required && <span className="ml-0.5 text-danger-600" aria-hidden="true">*</span>}</span>
      {file ? (
        <div className="flex items-center justify-between gap-3 rounded-control border border-line-strong bg-surface px-3 py-2.5 shadow-card">
          <div className="flex min-w-0 items-center gap-2.5">
            {preview
              ? <img src={preview} alt="" className="h-9 w-9 shrink-0 rounded-lg object-cover ring-1 ring-line" />
              : <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-500" aria-hidden="true">{icon}</span>}
            <div className="min-w-0">
              <p className="truncate text-[13px] font-medium text-ink">{file.name}</p>
              <p className="text-xs tabular-nums text-ink-3">{(file.size / 1024).toFixed(1)} KB</p>
            </div>
          </div>
          <IconButton icon={X} label={`Remove ${label.toLowerCase()}`} size="sm" variant="danger-soft" onClick={onRemove} />
        </div>
      ) : (
        <label
          htmlFor={id}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files?.[0]; if (f) onFile(f); }}
          className={cn(
            'flex cursor-pointer flex-col items-center justify-center gap-1 rounded-control border border-dashed px-3 py-4 text-center transition-colors duration-150 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand-500',
            over ? 'border-brand-400 bg-brand-50' : 'border-line-strong bg-subtle hover:border-brand-400'
          )}
        >
          <Upload size={18} className="text-ink-4" aria-hidden="true" />
          <span className="text-[13px] font-medium text-brand-500">Drop a file or click to browse</span>
          <span className="text-xs text-ink-3">{hint}</span>
          <input
            ref={inputRef}
            id={id}
            type="file"
            accept={accept}
            className="sr-only"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); if (inputRef.current) inputRef.current.value = ''; }}
          />
        </label>
      )}
    </div>
  );
}

// Titled group of fields inside the referral sheet (fieldset keeps the group semantics)
function FormSection({ title, description, first = false, children }) {
  return (
    <fieldset className={first ? '' : 'border-t border-line pt-5'}>
      <legend className="sr-only">{title}</legend>
      <div className="mb-4" aria-hidden="true">
        <p className="text-[15px] font-semibold text-ink">{title}</p>
        {description && <p className="mt-1 text-[13px] leading-5 text-ink-3">{description}</p>}
      </div>
      {children}
    </fieldset>
  );
}

function ReferModal({ job, onClose, onSubmitted, onViewReferrals }) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [resumeFile, setResumeFile] = useState(null);
  const [photoFile, setPhotoFile] = useState(null);
  const [photoPreview, setPhotoPreview] = useState(null);
  const [customFields, setCustomFields] = useState(() => customFieldsOf(parseSchema(job.application_form_schema)));
  const [errors, setErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    let alive = true;
    api.get(`/careers/public/${job.id}/form-config`)
      .then((data) => { if (alive && Array.isArray(data?.formSchema)) setCustomFields(customFieldsOf(data.formSchema)); })
      .catch(() => {});
    return () => { alive = false; };
  }, [job.id]);

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));
  const setCustom = (key, value) => setForm((f) => ({ ...f, customResponses: { ...f.customResponses, [key]: value } }));

  const pickResume = (file) => {
    if (!['pdf', 'doc', 'docx'].includes(fileExt(file.name))) {
      setErrors((e) => ({ ...e, resume: 'Upload a PDF, DOC or DOCX file.' }));
      return;
    }
    if (file.size > RESUME_MAX) {
      setErrors((e) => ({ ...e, resume: 'Resume must be 10MB or smaller.' }));
      return;
    }
    setErrors((e) => ({ ...e, resume: undefined }));
    setResumeFile(file);
  };

  const pickPhoto = (file) => {
    if (!['jpg', 'jpeg', 'png'].includes(fileExt(file.name))) {
      setErrors((e) => ({ ...e, photo: 'Upload a JPG or PNG image.' }));
      return;
    }
    if (file.size > PHOTO_MAX) {
      setErrors((e) => ({ ...e, photo: 'Photo must be 5MB or smaller.' }));
      return;
    }
    setErrors((e) => ({ ...e, photo: undefined }));
    setPhotoFile(file);
    const reader = new FileReader();
    reader.onload = () => setPhotoPreview(reader.result);
    reader.readAsDataURL(file);
  };

  const validate = () => {
    const e = {};
    if (!form.candidateName.trim()) e.candidateName = 'Candidate name is required.';
    if (!form.email.trim()) e.email = 'Email is required.';
    else if (!EMAIL_RE.test(form.email.trim())) e.email = 'Enter a valid email address.';
    if (!form.relationship) e.relationship = 'Choose how you know them.';
    const note = form.referralNote.trim();
    if (note.length < NOTE_MIN) e.referralNote = `Write at least ${NOTE_MIN} characters.`;
    else if (note.length > NOTE_MAX) e.referralNote = `Keep it under ${NOTE_MAX} characters.`;
    if (!resumeFile) e.resume = 'Resume is required.';
    const exp = String(form.experienceYears || '').trim();
    if (exp && (!/^\d+(\.\d+)?$/.test(exp) || Number(exp) > 60)) e.experienceYears = 'Enter years of experience as a number between 0 and 60.';
    customFields.forEach((f) => {
      if (f.required && !String(form.customResponses[f.id] || '').trim()) e[`custom_${f.id}`] = 'This field is required.';
    });
    return e;
  };

  const handleSubmit = async (ev) => {
    ev.preventDefault();
    setSubmitError('');
    const e = validate();
    setErrors(e);
    if (Object.values(e).some(Boolean)) return;

    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('candidateName', form.candidateName.trim());
      fd.append('email', form.email.trim());
      fd.append('phone', form.phone.trim());
      fd.append('experienceYears', form.experienceYears.trim());
      fd.append('currentCompany', form.currentCompany.trim());
      fd.append('portfolioUrl', form.portfolioUrl.trim());
      fd.append('coverNote', form.coverNote.trim());
      fd.append('relationship', form.relationship);
      fd.append('referralNote', form.referralNote.trim());
      if (customFields.length > 0) fd.append('customResponses', JSON.stringify(form.customResponses || {}));
      fd.append('resume', resumeFile);
      if (photoFile) fd.append('photo', photoFile);

      const res = await api.post(`/careers/refer/${job.id}`, fd);
      setSuccessMsg(res?.message || 'Referral submitted. Thanks for recommending them.');
      notify.success('Referral submitted', form.candidateName.trim());
      onSubmitted();
    } catch (err) {
      setSubmitError(err?.message || 'Could not submit the referral. Please try again.');
      notify.error('Couldn’t submit referral', err?.message);
    } finally {
      setSubmitting(false);
    }
  };

  const noteLen = form.referralNote.trim().length;
  const err = (k) => errors[k] && <p className={FIELD.error}>{errors[k]}</p>;
  const req = <span className="ml-0.5 text-danger-600" aria-hidden="true">*</span>;

  if (successMsg) {
    return (
      <ModalShell titleId="refer-title" icon={<UserPlus size={18} />} title="Referral sent" subtitle={job.title} onClose={onClose} maxW="max-w-lg"
        footer={(
          <>
            <Button variant="secondary" onClick={onClose}>Close</Button>
            <Button icon={ListChecks} onClick={onViewReferrals}>View my referrals</Button>
          </>
        )}
      >
        <div className="flex flex-col items-center gap-2 px-6 py-10 text-center max-sm:px-4" role="status">
          <span className="flex h-11 w-11 items-center justify-center rounded-full border border-success-200 bg-success-50 text-success-700" aria-hidden="true"><CheckCircle2 size={22} /></span>
          <p className="mt-1 break-words font-serif text-xl text-ink">{form.candidateName.trim()} has been referred</p>
          <p className="max-w-sm text-[13px] leading-5 text-ink-3">{successMsg}</p>
        </div>
      </ModalShell>
    );
  }

  return (
    <ModalShell
      titleId="refer-title"
      icon={<UserPlus size={18} />}
      title="Refer a candidate"
      subtitle={[job.title, job.department].filter(Boolean).join(' · ')}
      onClose={onClose}
      closeDisabled={submitting}
      footer={(
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>Cancel</Button>
          <Button type="submit" form="refer-form" disabled={submitting} loading={submitting} icon={Send}>
            {submitting ? 'Submitting...' : 'Submit referral'}
          </Button>
        </>
      )}
    >
      <form id="refer-form" onSubmit={handleSubmit} noValidate className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 py-5 max-sm:px-4 max-sm:py-4">
        {submitError && (
          <Callout tone="danger" icon={AlertCircle}>{submitError}</Callout>
        )}

        <FormSection title="Candidate" description="Who you're recommending and how to reach them." first>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label htmlFor="ref-name" className={LABEL}>Full name{req}</label>
              <input id="ref-name" className={INPUT} value={form.candidateName} onChange={(e) => set('candidateName', e.target.value)} placeholder="Candidate's full name" />
              {err('candidateName')}
            </div>
            <div>
              <label htmlFor="ref-email" className={LABEL}>Email{req}</label>
              <input id="ref-email" type="email" className={INPUT} value={form.email} onChange={(e) => set('email', e.target.value)} placeholder="name@example.com" />
              {err('email')}
            </div>
            <div>
              <label htmlFor="ref-phone" className={LABEL}>Phone</label>
              <input id="ref-phone" type="tel" className={INPUT} value={form.phone} onChange={(e) => set('phone', e.target.value)} placeholder="+91 98765 43210" />
            </div>
            <div>
              <label htmlFor="ref-exp" className={LABEL}>Experience (years)</label>
              <input id="ref-exp" type="number" inputMode="decimal" min="0" max="60" step="any" className={INPUT} value={form.experienceYears} onChange={(e) => set('experienceYears', e.target.value)} placeholder="e.g. 3" />
              {err('experienceYears')}
            </div>
            <div>
              <label htmlFor="ref-company" className={LABEL}>Current company</label>
              <input id="ref-company" className={INPUT} value={form.currentCompany} onChange={(e) => set('currentCompany', e.target.value)} placeholder="Where they work now" />
            </div>
            <div>
              <label htmlFor="ref-url" className={LABEL}>Portfolio / LinkedIn URL</label>
              <input id="ref-url" type="url" className={INPUT} value={form.portfolioUrl} onChange={(e) => set('portfolioUrl', e.target.value)} placeholder="https://" />
            </div>
            <div className="md:col-span-2">
              <label htmlFor="ref-summary" className={LABEL}>Candidate summary</label>
              <textarea id="ref-summary" rows={2} className={TEXTAREA} value={form.coverNote} onChange={(e) => set('coverNote', e.target.value)} placeholder="A short summary of their background (optional)" />
            </div>
          </div>
        </FormSection>

        <FormSection title="Your recommendation" description="Tell the hiring team why they'd be a strong fit.">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label htmlFor="ref-rel" className={LABEL}>How do you know them?{req}</label>
              <select id="ref-rel" className={FIELD.select} value={form.relationship} onChange={(e) => set('relationship', e.target.value)}>
                <option value="">Select relationship</option>
                {RELATIONSHIPS.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
              {err('relationship')}
            </div>
            <div className="md:col-span-2">
              <label htmlFor="ref-note" className={LABEL}>Why do you recommend them?{req}</label>
              <textarea id="ref-note" rows={3} maxLength={NOTE_MAX} className={TEXTAREA} value={form.referralNote} onChange={(e) => set('referralNote', e.target.value)} placeholder="Their strengths, what you've seen them do, why they'd fit this role" />
              <div className="mt-1.5 flex items-center justify-between gap-2 text-xs">
                {errors.referralNote ? <span className="min-w-0 font-medium text-danger-700">{errors.referralNote}</span> : <span className="text-ink-3">Minimum {NOTE_MIN} characters.</span>}
                <span className={`tabular-nums ${noteLen < NOTE_MIN ? 'text-ink-3' : 'font-medium text-success-700'}`}>{noteLen}/{NOTE_MAX}</span>
              </div>
            </div>
          </div>
        </FormSection>

        <FormSection title="Documents" description="A resume is required; a photo is optional.">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <FileDrop id="ref-resume" label="Resume" required hint="PDF, DOC or DOCX · up to 10MB" accept=".pdf,.doc,.docx" file={resumeFile} onFile={pickResume} onRemove={() => setResumeFile(null)} icon={<FileText size={18} />} />
              {err('resume')}
            </div>
            <div>
              <FileDrop id="ref-photo" label="Photo" hint="JPG or PNG · optional" accept=".jpg,.jpeg,.png" file={photoFile} preview={photoPreview} onFile={pickPhoto} onRemove={() => { setPhotoFile(null); setPhotoPreview(null); }} icon={<ImageIcon size={18} />} />
              {err('photo')}
            </div>
          </div>
        </FormSection>

        {customFields.length > 0 && (
          <FormSection title="Role questions" description="Questions the hiring team added for this role.">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {customFields.map((f) => {
                const fid = `ref-custom-${f.id}`;
                const value = form.customResponses[f.id] || '';
                return (
                  <div key={f.id} className={f.type === 'textarea' ? 'md:col-span-2' : ''}>
                    <label htmlFor={fid} className={LABEL}>{f.label}{f.required && req}</label>
                    {f.type === 'select' ? (
                      <select id={fid} className={FIELD.select} value={value} onChange={(e) => setCustom(f.id, e.target.value)}>
                        <option value="">Select option</option>
                        {(f.options || []).map((o) => <option key={o} value={o}>{o}</option>)}
                      </select>
                    ) : f.type === 'textarea' ? (
                      <textarea id={fid} rows={2} className={TEXTAREA} value={value} onChange={(e) => setCustom(f.id, e.target.value)} />
                    ) : (
                      <input id={fid} type={f.type === 'phone' ? 'tel' : (f.type || 'text')} className={INPUT} value={value} onChange={(e) => setCustom(f.id, e.target.value)} />
                    )}
                    {err(`custom_${f.id}`)}
                  </div>
                );
              })}
            </div>
          </FormSection>
        )}
      </form>
    </ModalShell>
  );
}

function InlineError({ message, onRetry }) {
  return (
    <Callout
      tone="danger"
      icon={AlertCircle}
      action={<Button variant="link" size="sm" className="text-danger-700 hover:text-danger-700" onClick={onRetry}>Retry</Button>}
    >
      {message}
    </Callout>
  );
}

export default function Careers() {
  const [tab, setTab] = useState('roles');
  const [jobs, setJobs] = useState([]);
  const [jobsLoading, setJobsLoading] = useState(true);
  const [jobsError, setJobsError] = useState('');
  const [referrals, setReferrals] = useState([]);
  const [refLoading, setRefLoading] = useState(true);
  const [refError, setRefError] = useState('');
  const [search, setSearch] = useState('');
  const [dept, setDept] = useState('all');
  const [type, setType] = useState('all');
  const [detailsJob, setDetailsJob] = useState(null);
  const [referJob, setReferJob] = useState(null);

  const loadJobs = useCallback(async () => {
    setJobsLoading(true);
    setJobsError('');
    try {
      const data = await api.get('/careers/public');
      setJobs(data?.jobs || []);
    } catch (err) {
      setJobsError(err?.message || 'Could not load open roles.');
    } finally {
      setJobsLoading(false);
    }
  }, []);

  const loadReferrals = useCallback(async () => {
    setRefLoading(true);
    setRefError('');
    try {
      const data = await api.get('/careers/my-referrals');
      setReferrals(data?.referrals || []);
    } catch (err) {
      setRefError(err?.message || 'Could not load your referrals.');
    } finally {
      setRefLoading(false);
    }
  }, []);

  useEffect(() => {
    loadJobs();
    loadReferrals();
  }, [loadJobs, loadReferrals]);

  const departments = useMemo(() => Array.from(new Set(jobs.map((j) => j.department).filter(Boolean))).sort(), [jobs]);
  const types = useMemo(() => Array.from(new Set([...JOB_TYPES, ...jobs.map((j) => j.type).filter(Boolean)])), [jobs]);

  const filteredJobs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return jobs.filter((j) => {
      const matchQ = !q || [j.title, j.description, j.location, j.department].some((v) => v?.toLowerCase().includes(q));
      return matchQ && (dept === 'all' || j.department === dept) && (type === 'all' || j.type === type);
    });
  }, [jobs, search, dept, type]);

  const stats = useMemo(() => ({
    total: referrals.length,
    review: referrals.filter((r) => r.status === 'New').length,
    shortlisted: referrals.filter((r) => r.status === 'Shortlisted').length,
    hired: referrals.filter((r) => r.status === 'Hired').length,
  }), [referrals]);

  const openRefer = (job) => { setDetailsJob(null); setReferJob(job); };
  const closeRefer = useCallback(() => setReferJob(null), []);
  const closeDetails = useCallback(() => setDetailsJob(null), []);

  const tabs = [
    { key: 'roles', label: 'Open roles', count: jobs.length },
    { key: 'referrals', label: 'My referrals', count: referrals.length },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Referrals"
        title="Careers & referrals"
        description="Know someone great? Refer them for an open role and track how their application progresses."
        tabs={(
          <div className="flex border-b border-line" role="tablist" aria-label="Careers sections">
            {tabs.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => setTab(t.key)}
                className={cn(
                  '-mb-px inline-flex h-11 cursor-pointer items-center sm:h-10 gap-2 border-b-2 px-3 text-sm transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-500',
                  tab === t.key ? 'border-brand-500 font-semibold text-ink' : 'border-transparent font-medium text-ink-3 hover:text-ink'
                )}
              >
                {t.label}
                <span className={cn('rounded-full px-1.5 text-[11px] font-semibold tabular-nums', tab === t.key ? 'bg-brand-50 text-brand-600' : 'bg-muted text-ink-3')}>{t.count}</span>
              </button>
            ))}
          </div>
        )}
      />

      {tab === 'roles' ? (
        <div className="flex flex-col gap-4">
        <Card>
          <CardHeader
            icon={Briefcase}
            title="Open roles"
            description={jobsLoading || jobsError ? 'Current openings across the company' : `${filteredJobs.length} open role${filteredJobs.length === 1 ? '' : 's'}${filteredJobs.length !== jobs.length ? ` of ${jobs.length}` : ''}`}
          />
          <div className="flex flex-col gap-2 px-5 py-3 max-sm:px-4 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <label htmlFor="job-search" className="sr-only">Search roles</label>
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-4" aria-hidden="true" />
              <input id="job-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search title, location or keyword" className={cn(FIELD.input, 'pl-9 max-sm:h-11')} />
            </div>
            <div className="grid grid-cols-2 gap-2 sm:flex">
              <label htmlFor="job-dept" className="sr-only">Department</label>
              <select id="job-dept" value={dept} onChange={(e) => setDept(e.target.value)} className={cn(FIELD.select, 'max-sm:h-11 sm:w-48')}>
                <option value="all">All departments</option>
                {departments.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
              <label htmlFor="job-type" className="sr-only">Job type</label>
              <select id="job-type" value={type} onChange={(e) => setType(e.target.value)} className={cn(FIELD.select, 'max-sm:h-11 sm:w-40')}>
                <option value="all">All types</option>
                {types.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
          </div>

        </Card>

          {jobsLoading ? (
            <ul className="grid grid-cols-1 gap-4 md:grid-cols-2" aria-hidden="true">
              {[0, 1, 2, 3].map((i) => (
                <li key={i}>
                  <Card className="gap-3 p-5 max-sm:p-4">
                    <Skeleton className="h-4 w-1/2" />
                    <div className="flex gap-1.5"><Skeleton className="h-5 w-20 rounded-full" /><Skeleton className="h-5 w-24 rounded-full" /></div>
                    <Skeleton className="h-3 w-2/3" />
                    <Skeleton className="h-3 w-full" />
                    <div className="mt-2 flex gap-2 border-t border-line pt-4"><Skeleton className="h-8 flex-1" /><Skeleton className="h-8 flex-1" /></div>
                  </Card>
                </li>
              ))}
            </ul>
          ) : jobsError ? (
            <InlineError message={jobsError} onRetry={loadJobs} />
          ) : filteredJobs.length === 0 ? (
            <Card>
              <EmptyState
                icon={Briefcase}
                title={jobs.length === 0 ? 'No open roles right now' : 'No roles match your filters'}
                description={jobs.length === 0 ? 'New openings will appear here as soon as they are posted.' : 'Try a different search, department or type.'}
                action={jobs.length > 0 && <Button variant="secondary" size="sm" onClick={() => { setSearch(''); setDept('all'); setType('all'); }}>Clear filters</Button>}
              />
            </Card>
          ) : (
            <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {filteredJobs.map((job) => (
                <li key={job.id} className="min-w-0">
                  <Card as="article" className="h-full transition-[box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:shadow-raised motion-reduce:hover:translate-y-0">
                    <div className="flex min-w-0 flex-1 flex-col p-5 max-sm:p-4">
                      <div className="flex items-start gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-500 ring-1 ring-inset ring-brand-100" aria-hidden="true">
                          <Briefcase size={18} />
                        </span>
                        <div className="min-w-0">
                          <h2 className="break-words text-base font-medium leading-6 tracking-[-0.01em] text-ink">{job.title}</h2>
                          <div className="mt-1.5"><JobBadges job={job} /></div>
                        </div>
                      </div>
                      <div className="mt-3"><JobMeta job={job} /></div>
                      {job.description && <p className="mt-2 line-clamp-2 text-[13px] leading-5 text-ink-3">{job.description}</p>}
                    </div>
                    <div className="flex gap-2 border-t border-line px-5 py-3 max-sm:px-4">
                      <Button variant="secondary" size="sm" icon={Eye} className="flex-1 max-sm:h-11" onClick={() => setDetailsJob(job)}>View details</Button>
                      <Button size="sm" icon={UserPlus} className="flex-1 max-sm:h-11" onClick={() => openRefer(job)}>Refer</Button>
                    </div>
                  </Card>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          <section className="grid grid-cols-2 gap-4 max-sm:gap-3 lg:grid-cols-4" aria-label="Referral summary">
            <StatCard label="Total referred" value={stats.total} icon={Users} tone="brand" loading={refLoading} hint="All time" />
            <StatCard label="In review" value={stats.review} icon={Hourglass} tone="neutral" loading={refLoading}
              chart={<Meter tone="navy" value={stats.review} max={stats.total} label="Referrals in review" />} />
            <StatCard label="Shortlisted" value={stats.shortlisted} icon={Star} tone="warning" loading={refLoading}
              chart={<Meter tone="warning" value={stats.shortlisted} max={stats.total} label="Referrals shortlisted" />} />
            <StatCard label="Hired" value={stats.hired} icon={Award} tone="success" loading={refLoading}
              chart={<Meter tone="success" value={stats.hired} max={stats.total} label="Referrals hired" />} />
          </section>

          <Card>
            <CardHeader icon={ListChecks} title="My referrals" description="Track the people you've recommended." />

            {refLoading ? (
              <div className="divide-y divide-line" aria-hidden="true">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="flex items-center justify-between gap-4 px-5 py-3.5 max-sm:px-4">
                    <div className="flex-1 space-y-2"><Skeleton className="h-3.5 w-1/3" /><Skeleton className="h-3 w-1/2" /></div>
                    <Skeleton className="h-5 w-20 rounded-full" />
                  </div>
                ))}
              </div>
            ) : refError ? (
              <div className="p-5 max-sm:p-4"><InlineError message={refError} onRetry={loadReferrals} /></div>
            ) : referrals.length === 0 ? (
              <EmptyState
                icon={UserPlus}
                title="You haven't referred anyone yet"
                description="Browse open roles and recommend someone you'd love to work with."
                action={<Button size="sm" icon={Briefcase} onClick={() => setTab('roles')}>See open roles</Button>}
              />
            ) : (
              <>
                <div className="hidden md:block">
                  <Table scroll caption="My referrals">
                    <THead>
                      <tr>
                        <TH>Candidate</TH>
                        <TH>Role</TH>
                        <TH>Relationship</TH>
                        <TH>Referred on</TH>
                        <TH>Status</TH>
                      </tr>
                    </THead>
                    <tbody>
                      {referrals.map((r) => (
                        <TR key={r.id}>
                          <TD>
                            <p className="font-medium text-ink">{r.candidate_name}</p>
                            <p className="text-[13px] text-ink-4">{r.email}</p>
                          </TD>
                          <TD>
                            <p className="text-ink">{r.job_title || '—'}</p>
                            <p className="text-[13px] text-ink-4">{[r.job_department, r.job_location].filter(Boolean).join(' · ')}</p>
                          </TD>
                          <TD className="text-[13px]">{r.referral_relationship || '—'}</TD>
                          <TD className="text-[13px] tabular-nums">{formatDate(r.created_at)}</TD>
                          <TD><StatusPill status={r.status} /></TD>
                        </TR>
                      ))}
                    </tbody>
                  </Table>
                </div>
                <ul className="divide-y divide-line md:hidden">
                  {referrals.map((r) => (
                    <li key={r.id} className="space-y-1.5 px-5 py-3 max-sm:px-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-ink">{r.candidate_name}</p>
                          <p className="truncate text-xs text-ink-3">{r.email}</p>
                        </div>
                        <StatusPill status={r.status} />
                      </div>
                      <p className="break-words text-[13px] text-ink-2"><span className="font-medium text-ink">{r.job_title || '—'}</span>{r.job_department ? ` · ${r.job_department}` : ''}</p>
                      <p className="text-xs text-ink-3">{r.referral_relationship || '—'} · Referred {formatDate(r.created_at)}</p>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Card>
        </div>
      )}

      {detailsJob && <JobDetailsModal job={detailsJob} onClose={closeDetails} onRefer={openRefer} />}
      {referJob && (
        <ReferModal
          key={referJob.id}
          job={referJob}
          onClose={closeRefer}
          onSubmitted={loadReferrals}
          onViewReferrals={() => { setReferJob(null); setTab('referrals'); }}
        />
      )}
    </div>
  );
}
