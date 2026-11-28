import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Briefcase, MapPin, Clock, Search, Upload, FileText, Image as ImageIcon,
  CheckCircle2, AlertCircle, Loader2, X, UserPlus, Users, Building2,
  CalendarDays, Eye, Award, Hourglass, Star, Send, ListChecks,
} from 'lucide-react';
import { api } from '../../api/client';

const RELATIONSHIPS = ['Friend', 'Former colleague', 'Family', 'Classmate', 'Professional network', 'Other'];
const JOB_TYPES = ['Full-Time', 'Part-Time', 'Contract', 'Internship'];
const STANDARD_FIELD_IDS = new Set(['full_name', 'email', 'phone', 'resume', 'photo']);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESUME_MAX = 10 * 1024 * 1024;
const PHOTO_MAX = 5 * 1024 * 1024;
const NOTE_MIN = 20;
const NOTE_MAX = 1000;

const INPUT = 'h-10 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 text-[13px] text-slate-900 outline-none placeholder:text-slate-400 focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15';
const TEXTAREA = 'w-full resize-none rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-[13px] leading-relaxed text-slate-900 outline-none placeholder:text-slate-400 focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15';
const LABEL = 'mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500';
const BTN_PRIMARY = 'inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#246BDE] px-4 text-xs font-semibold text-white hover:bg-[#1A56B7] focus-visible:outline-2 focus-visible:outline-[#246BDE] disabled:cursor-not-allowed disabled:opacity-60';
const BTN_GHOST = 'inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-[#246BDE] disabled:cursor-not-allowed disabled:opacity-60';
const CARD = 'rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';

const STATUS_META = {
  New: { label: 'Under review', cls: 'border-blue-200 bg-blue-50 text-blue-700', dot: 'bg-blue-500' },
  Shortlisted: { label: 'Shortlisted', cls: 'border-amber-200 bg-amber-50 text-amber-700', dot: 'bg-amber-500' },
  Hired: { label: 'Hired', cls: 'border-emerald-200 bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' },
  Rejected: { label: 'Not selected', cls: 'border-rose-200 bg-rose-50 text-rose-700', dot: 'bg-rose-500' },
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
  const m = STATUS_META[status] || { label: status || 'Unknown', cls: 'border-slate-200 bg-slate-50 text-slate-600', dot: 'bg-slate-400' };
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${m.cls}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${m.dot}`} aria-hidden="true" />
      {m.label}
    </span>
  );
}

function EmptyState({ icon, title, hint, action }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-14 text-center">
      <span className="flex h-11 w-11 items-center justify-center rounded-full border border-blue-100 bg-blue-50 text-[#246BDE]">
        {icon}
      </span>
      <p className="text-sm font-semibold text-[#0F172A]">{title}</p>
      {hint && <p className="max-w-sm text-xs text-slate-500">{hint}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

function BulletSection({ title, text }) {
  const items = toList(text);
  if (items.length === 0) return null;
  return (
    <section>
      <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">{title}</h3>
      <ul className="space-y-1.5">
        {items.map((item, i) => (
          <li key={i} className="flex gap-2 text-[13px] leading-relaxed text-slate-700">
            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#246BDE]" aria-hidden="true" />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function JobMeta({ job }) {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500">
      {job.department && <span className="inline-flex items-center gap-1"><Building2 size={13} />{job.department}</span>}
      {job.location && <span className="inline-flex items-center gap-1"><MapPin size={13} />{job.location}{job.work_mode ? ` · ${job.work_mode}` : ''}</span>}
      {job.type && <span className="inline-flex items-center gap-1"><Briefcase size={13} />{job.type}</span>}
      {job.experience && <span className="inline-flex items-center gap-1"><Clock size={13} />{job.experience}</span>}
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
      className="fixed inset-0 z-[9999] flex items-end justify-center bg-[#07152F]/60 backdrop-blur-[3px] sm:items-center sm:p-4"
      onMouseDown={(e) => { if (e.target === e.currentTarget && !closeDisabled) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`shm-menu flex max-h-[94vh] w-full ${maxW} flex-col overflow-hidden rounded-t-2xl border border-[#E2E8F0] bg-white shadow-[0_24px_60px_-20px_rgba(7,21,47,0.55)] sm:rounded-2xl`}
      >
        <div className="flex items-start justify-between gap-3 px-5 py-4 text-white sm:px-6" style={{ background: 'linear-gradient(110deg, #07152F 0%, #0B1B3A 60%, #102A5A 100%)' }}>
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/10 ring-1 ring-white/15">{icon}</span>
            <div className="min-w-0">
              <h2 id={titleId} className="font-display text-lg font-bold leading-tight">{title}</h2>
              {subtitle && <p className="mt-0.5 text-xs text-slate-300">{subtitle}</p>}
            </div>
          </div>
          <button type="button" onClick={onClose} disabled={closeDisabled} aria-label="Close" className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white disabled:opacity-50">
            <X size={18} />
          </button>
        </div>
        {children}
        {footer && <div className="flex flex-col-reverse gap-2 border-t border-slate-100 bg-[#F8FAFC] px-5 py-3.5 sm:flex-row sm:justify-end sm:px-6">{footer}</div>}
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
          <button type="button" onClick={onClose} className={BTN_GHOST}>Close</button>
          <button type="button" onClick={() => onRefer(job)} className={BTN_PRIMARY}><UserPlus size={15} />Refer a candidate</button>
        </>
      )}
    >
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6">
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ['Experience', job.experience],
            ['Work mode', job.work_mode],
            ['Openings', job.openings_count],
            ['Salary', job.salary_range],
            ['Apply by', job.application_deadline ? formatDate(job.application_deadline) : null],
            ['Posted', formatDate(job.created_at)],
          ].filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => (
            <div key={k} className="rounded-lg border border-slate-100 bg-[#F8FAFC] px-3 py-2">
              <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">{k}</dt>
              <dd className="mt-0.5 text-[13px] font-semibold text-[#0F172A]">{v}</dd>
            </div>
          ))}
        </dl>
        {job.description && (
          <section>
            <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">About the role</h3>
            <p className="whitespace-pre-line text-[13px] leading-relaxed text-slate-700">{job.description}</p>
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
      <span className={LABEL}>{label}{required && <span className="text-rose-600"> *</span>}</span>
      {file ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            {preview ? <img src={preview} alt="" className="h-9 w-9 shrink-0 rounded-lg object-cover ring-1 ring-slate-200" /> : icon}
            <div className="min-w-0">
              <p className="truncate text-[13px] font-semibold text-[#0F172A]">{file.name}</p>
              <p className="text-[11px] text-slate-500">{(file.size / 1024).toFixed(1)} KB</p>
            </div>
          </div>
          <button type="button" onClick={onRemove} aria-label={`Remove ${label.toLowerCase()}`} className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100">
            <X size={14} />
          </button>
        </div>
      ) : (
        <label
          htmlFor={id}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files?.[0]; if (f) onFile(f); }}
          className={`flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed px-3 py-4 text-center transition-colors ${over ? 'border-[#246BDE] bg-blue-50' : 'border-slate-300 bg-[#F8FAFC] hover:border-[#246BDE]'}`}
        >
          <Upload size={18} className="text-slate-400" />
          <span className="text-xs font-semibold text-[#246BDE]">Drop a file or click to browse</span>
          <span className="text-[11px] text-slate-500">{hint}</span>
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
      onSubmitted();
    } catch (err) {
      setSubmitError(err?.message || 'Could not submit the referral. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const noteLen = form.referralNote.trim().length;
  const err = (k) => errors[k] && <p className="mt-1 text-[11px] font-medium text-rose-600">{errors[k]}</p>;

  if (successMsg) {
    return (
      <ModalShell titleId="refer-title" icon={<UserPlus size={18} />} title="Referral sent" subtitle={job.title} onClose={onClose} maxW="max-w-lg"
        footer={(
          <>
            <button type="button" onClick={onClose} className={BTN_GHOST}>Close</button>
            <button type="button" onClick={onViewReferrals} className={BTN_PRIMARY}><ListChecks size={15} />View my referrals</button>
          </>
        )}
      >
        <div className="flex flex-col items-center gap-3 px-6 py-10 text-center" role="status">
          <span className="flex h-12 w-12 items-center justify-center rounded-full border border-emerald-100 bg-emerald-50 text-emerald-600"><CheckCircle2 size={24} /></span>
          <p className="font-display text-[16px] font-bold text-[#0B1B3A]">{form.candidateName.trim()} has been referred</p>
          <p className="max-w-sm text-xs text-slate-500">{successMsg}</p>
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
          <button type="button" onClick={onClose} disabled={submitting} className={BTN_GHOST}>Cancel</button>
          <button type="submit" form="refer-form" disabled={submitting} className={BTN_PRIMARY}>
            {submitting ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
            {submitting ? 'Submitting...' : 'Submit referral'}
          </button>
        </>
      )}
    >
      <form id="refer-form" onSubmit={handleSubmit} noValidate className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6">
        {submitError && (
          <div role="alert" className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
            <AlertCircle size={15} className="mt-px shrink-0" /><span>{submitError}</span>
          </div>
        )}

        <fieldset>
          <legend className="mb-3 font-display text-[14px] font-bold text-[#0B1B3A]">Candidate</legend>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div>
              <label htmlFor="ref-name" className={LABEL}>Full name <span className="text-rose-600">*</span></label>
              <input id="ref-name" className={INPUT} value={form.candidateName} onChange={(e) => set('candidateName', e.target.value)} placeholder="Candidate's full name" />
              {err('candidateName')}
            </div>
            <div>
              <label htmlFor="ref-email" className={LABEL}>Email <span className="text-rose-600">*</span></label>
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
        </fieldset>

        <fieldset className="border-t border-slate-100 pt-4">
          <legend className="mb-3 font-display text-[14px] font-bold text-[#0B1B3A]">Your recommendation</legend>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div>
              <label htmlFor="ref-rel" className={LABEL}>How do you know them? <span className="text-rose-600">*</span></label>
              <select id="ref-rel" className={`${INPUT} cursor-pointer`} value={form.relationship} onChange={(e) => set('relationship', e.target.value)}>
                <option value="">Select relationship</option>
                {RELATIONSHIPS.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
              {err('relationship')}
            </div>
            <div className="md:col-span-2">
              <label htmlFor="ref-note" className={LABEL}>Why do you recommend them? <span className="text-rose-600">*</span></label>
              <textarea id="ref-note" rows={3} maxLength={NOTE_MAX} className={TEXTAREA} value={form.referralNote} onChange={(e) => set('referralNote', e.target.value)} placeholder="Their strengths, what you've seen them do, why they'd fit this role" />
              <div className="mt-1 flex items-center justify-between gap-2 text-[11px]">
                {errors.referralNote ? <span className="font-medium text-rose-600">{errors.referralNote}</span> : <span className="text-slate-500">Minimum {NOTE_MIN} characters.</span>}
                <span className={`tabular-nums ${noteLen < NOTE_MIN ? 'text-slate-400' : 'text-emerald-600'}`}>{noteLen}/{NOTE_MAX}</span>
              </div>
            </div>
          </div>
        </fieldset>

        <fieldset className="border-t border-slate-100 pt-4">
          <legend className="mb-3 font-display text-[14px] font-bold text-[#0B1B3A]">Documents</legend>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div>
              <FileDrop id="ref-resume" label="Resume" required hint="PDF, DOC or DOCX · up to 10MB" accept=".pdf,.doc,.docx" file={resumeFile} onFile={pickResume} onRemove={() => setResumeFile(null)} icon={<FileText size={18} />} />
              {err('resume')}
            </div>
            <div>
              <FileDrop id="ref-photo" label="Photo" hint="JPG or PNG · optional" accept=".jpg,.jpeg,.png" file={photoFile} preview={photoPreview} onFile={pickPhoto} onRemove={() => { setPhotoFile(null); setPhotoPreview(null); }} icon={<ImageIcon size={18} />} />
              {err('photo')}
            </div>
          </div>
        </fieldset>

        {customFields.length > 0 && (
          <fieldset className="border-t border-slate-100 pt-4">
            <legend className="mb-3 font-display text-[14px] font-bold text-[#0B1B3A]">Role questions</legend>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {customFields.map((f) => {
                const fid = `ref-custom-${f.id}`;
                const value = form.customResponses[f.id] || '';
                return (
                  <div key={f.id} className={f.type === 'textarea' ? 'md:col-span-2' : ''}>
                    <label htmlFor={fid} className={LABEL}>{f.label}{f.required && <span className="text-rose-600"> *</span>}</label>
                    {f.type === 'select' ? (
                      <select id={fid} className={`${INPUT} cursor-pointer`} value={value} onChange={(e) => setCustom(f.id, e.target.value)}>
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
          </fieldset>
        )}
      </form>
    </ModalShell>
  );
}

function StatCard({ label, value, icon, tone }) {
  return (
    <div className={`${CARD} p-4 sm:p-5`}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</p>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#0F172A]">{value}</p>
        </div>
        <span className={`flex h-10 w-10 items-center justify-center rounded-lg border ${tone}`}>{icon}</span>
      </div>
    </div>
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
    <div className="mx-auto flex w-full max-w-[1480px] flex-col gap-6 pb-8">
      <div className="relative overflow-hidden rounded-2xl border border-[#1E3A6E] p-6 text-white shadow-sm" style={{ background: 'linear-gradient(90deg, #07152F 0%, #0B1B3A 50%, #102A5A 100%)' }}>
        <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-[#246BDE]/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-20 left-1/3 h-48 w-48 rounded-full bg-[#246BDE]/20 blur-3xl" />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-blue-200">
              <UserPlus size={12} />Referrals
            </span>
            <h1 className="mt-2 font-display text-[26px] font-extrabold leading-tight sm:text-[30px]">Careers &amp; referrals</h1>
            <p className="mt-1 text-xs text-slate-300 lg:text-sm">Know someone great? Refer them for an open role.</p>
          </div>
          <div className="inline-flex w-full rounded-lg border border-white/15 bg-white/10 p-0.5 sm:w-auto" role="tablist" aria-label="Careers sections">
            {tabs.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => setTab(t.key)}
                className={`inline-flex h-9 flex-1 cursor-pointer items-center justify-center gap-2 rounded-md px-4 text-xs sm:flex-none ${tab === t.key ? 'bg-white font-semibold text-[#0B1B3A] shadow-sm' : 'text-slate-200 hover:bg-white/10'}`}
              >
                {t.label}
                <span className={`rounded-full px-1.5 py-px text-[10px] font-semibold tabular-nums ${tab === t.key ? 'bg-blue-50 text-[#246BDE]' : 'bg-white/15 text-white'}`}>{t.count}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {tab === 'roles' ? (
        <div className="flex flex-col gap-4">
          <div className={`${CARD} flex flex-col gap-3 p-3 sm:flex-row sm:items-center`}>
            <div className="relative flex-1">
              <label htmlFor="job-search" className="sr-only">Search roles</label>
              <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input id="job-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search title, location or keyword" className="h-9 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] pl-8 pr-3 text-xs text-slate-900 outline-none placeholder:text-slate-400 focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15" />
            </div>
            <div className="grid grid-cols-2 gap-3 sm:flex">
              <label htmlFor="job-dept" className="sr-only">Department</label>
              <select id="job-dept" value={dept} onChange={(e) => setDept(e.target.value)} className="h-9 cursor-pointer rounded-lg border border-slate-200 bg-[#F8FAFC] px-2.5 text-xs text-slate-700 outline-none focus:border-[#246BDE] sm:w-44">
                <option value="all">All departments</option>
                {departments.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
              <label htmlFor="job-type" className="sr-only">Job type</label>
              <select id="job-type" value={type} onChange={(e) => setType(e.target.value)} className="h-9 cursor-pointer rounded-lg border border-slate-200 bg-[#F8FAFC] px-2.5 text-xs text-slate-700 outline-none focus:border-[#246BDE] sm:w-36">
                <option value="all">All types</option>
                {types.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
          </div>

          {jobsLoading ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <div key={i} className={`${CARD} space-y-3 p-5`}>
                  <div className="h-4 w-2/3 animate-pulse rounded-lg bg-slate-100" />
                  <div className="h-3 w-1/2 animate-pulse rounded-lg bg-slate-100" />
                  <div className="h-10 w-full animate-pulse rounded-lg bg-slate-100" />
                  <div className="h-9 w-full animate-pulse rounded-lg bg-slate-100" />
                </div>
              ))}
            </div>
          ) : jobsError ? (
            <div role="alert" className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
              <AlertCircle size={15} className="mt-px shrink-0" /><span>{jobsError}</span>
              <button type="button" onClick={loadJobs} className="ml-auto cursor-pointer font-semibold underline">Retry</button>
            </div>
          ) : filteredJobs.length === 0 ? (
            <div className={CARD}>
              <EmptyState
                icon={<Briefcase size={18} />}
                title={jobs.length === 0 ? 'No open roles right now' : 'No roles match your filters'}
                hint={jobs.length === 0 ? 'New openings will appear here as soon as they are posted.' : 'Try a different search, department or type.'}
                action={jobs.length > 0 && <button type="button" onClick={() => { setSearch(''); setDept('all'); setType('all'); }} className={BTN_GHOST}>Clear filters</button>}
              />
            </div>
          ) : (
            <>
              <p className="text-xs text-slate-500">{filteredJobs.length} open role{filteredJobs.length === 1 ? '' : 's'}</p>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {filteredJobs.map((job) => (
                  <article key={job.id} className={`${CARD} flex flex-col p-5`}>
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="font-display text-[16px] font-bold leading-snug text-[#0B1B3A]">{job.title}</h2>
                      {job.type && <span className="shrink-0 rounded-full border border-blue-100 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-[#1A56B7]">{job.type}</span>}
                    </div>
                    <div className="mt-2"><JobMeta job={job} /></div>
                    {job.description && <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-slate-600">{job.description}</p>}
                    <p className="mt-3 inline-flex items-center gap-1 text-[11px] text-slate-400"><CalendarDays size={12} />Posted {formatDate(job.created_at)}</p>
                    <div className="mt-4 grid grid-cols-2 gap-2 border-t border-slate-100 pt-4">
                      <button type="button" onClick={() => setDetailsJob(job)} className={BTN_GHOST}><Eye size={15} />View details</button>
                      <button type="button" onClick={() => openRefer(job)} className={BTN_PRIMARY}><UserPlus size={15} />Refer</button>
                    </div>
                  </article>
                ))}
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4 lg:gap-5">
            <StatCard label="Total referred" value={stats.total} icon={<Users size={18} />} tone="border-blue-100 bg-blue-50 text-[#246BDE]" />
            <StatCard label="In review" value={stats.review} icon={<Hourglass size={18} />} tone="border-indigo-100 bg-indigo-50 text-indigo-600" />
            <StatCard label="Shortlisted" value={stats.shortlisted} icon={<Star size={18} />} tone="border-amber-100 bg-amber-50 text-amber-600" />
            <StatCard label="Hired" value={stats.hired} icon={<Award size={18} />} tone="border-emerald-100 bg-emerald-50 text-emerald-600" />
          </div>

          <div className={CARD}>
            <div className="flex items-center gap-2 border-b border-slate-100 px-5 py-4">
              <ListChecks size={18} className="text-[#246BDE]" />
              <div>
                <h2 className="font-display text-[16px] font-bold text-[#0B1B3A]">My referrals</h2>
                <p className="text-xs text-slate-500">Track the people you've recommended.</p>
              </div>
            </div>

            {refLoading ? (
              <div className="space-y-3 p-5">
                {[0, 1, 2].map((i) => <div key={i} className="h-12 animate-pulse rounded-lg bg-slate-100" />)}
              </div>
            ) : refError ? (
              <div className="p-5">
                <div role="alert" className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
                  <AlertCircle size={15} className="mt-px shrink-0" /><span>{refError}</span>
                  <button type="button" onClick={loadReferrals} className="ml-auto cursor-pointer font-semibold underline">Retry</button>
                </div>
              </div>
            ) : referrals.length === 0 ? (
              <EmptyState
                icon={<UserPlus size={18} />}
                title="You haven't referred anyone yet"
                hint="Browse open roles and recommend someone you'd love to work with."
                action={<button type="button" onClick={() => setTab('roles')} className={BTN_PRIMARY}><Briefcase size={15} />See open roles</button>}
              />
            ) : (
              <>
                <div className="hidden md:block">
                  <table className="w-full text-left">
                    <thead className="bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="px-5 py-2.5">Candidate</th>
                        <th className="px-5 py-2.5">Role</th>
                        <th className="px-5 py-2.5">Relationship</th>
                        <th className="px-5 py-2.5">Referred on</th>
                        <th className="px-5 py-2.5">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {referrals.map((r) => (
                        <tr key={r.id} className="hover:bg-slate-50/70">
                          <td className="px-5 py-3">
                            <p className="text-[13px] font-semibold text-[#0F172A]">{r.candidate_name}</p>
                            <p className="text-xs text-slate-500">{r.email}</p>
                          </td>
                          <td className="px-5 py-3">
                            <p className="text-[13px] font-medium text-[#0F172A]">{r.job_title || '—'}</p>
                            <p className="text-xs text-slate-500">{[r.job_department, r.job_location].filter(Boolean).join(' · ')}</p>
                          </td>
                          <td className="px-5 py-3 text-xs text-slate-600">{r.referral_relationship || '—'}</td>
                          <td className="px-5 py-3 text-xs tabular-nums text-slate-600">{formatDate(r.created_at)}</td>
                          <td className="px-5 py-3"><StatusPill status={r.status} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <ul className="divide-y divide-slate-100 md:hidden">
                  {referrals.map((r) => (
                    <li key={r.id} className="space-y-2 px-4 py-3.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-semibold text-[#0F172A]">{r.candidate_name}</p>
                          <p className="truncate text-xs text-slate-500">{r.email}</p>
                        </div>
                        <StatusPill status={r.status} />
                      </div>
                      <p className="text-xs text-slate-600"><span className="font-medium text-[#0F172A]">{r.job_title || '—'}</span>{r.job_department ? ` · ${r.job_department}` : ''}</p>
                      <p className="text-[11px] text-slate-500">{r.referral_relationship || '—'} · Referred {formatDate(r.created_at)}</p>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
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
