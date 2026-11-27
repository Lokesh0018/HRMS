import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Briefcase, MapPin, Plus, Trash2, X, Edit2, Clock,
  Globe, AlertCircle, Loader2, Save, Users, FileText, ExternalLink, Sliders,
  CheckCircle2, Image as ImageIcon, Eye, Search, ArrowUp, ArrowDown,
  UserCheck, Layers, Info, ArrowLeft, ListChecks
} from 'lucide-react';
import { api } from '../../api/client';
import { ProtectedImage, viewProtectedFile, downloadProtectedFile } from '../../utils/fileClient';

/* ------------------------------------------------------------------ */
/* Presentation helpers                                                */
/* ------------------------------------------------------------------ */

const CARD = 'rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';
const INPUT_BASE = 'w-full rounded-lg border border-slate-200 bg-[#F8FAFC] text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15';
const FIELD = `${INPUT_BASE} h-10 px-3 text-[13px]`;
const SELECT = `${INPUT_BASE} h-10 cursor-pointer px-3 text-[13px]`;
const TEXTAREA = `${INPUT_BASE} resize-y px-3 py-2.5 text-[13px] leading-relaxed`;
const SEARCH = `${INPUT_BASE} h-9 pl-8 pr-3 text-xs`;
const LABEL = 'mb-1.5 block text-xs font-medium text-slate-700';

/* ------------------------------------------------------------------ */
/* Job form: experience options + bullet-list textarea                 */
/* ------------------------------------------------------------------ */

const EXPERIENCE_OPTIONS = ['Fresher', '0-1 Years', '1-2 Years', '2-3 Years', '3-4 Years', '4+ Years'];
const BULLET = '• ';

// Every non-empty line becomes "• text"; blank lines and empty bullets are dropped.
const toBulletList = (text) => String(text || '')
  .split(/\r?\n/)
  .map((line) => line.replace(/^\s*(?:[•\-*·]\s*)?/, '').trimEnd())
  .filter(Boolean)
  .map((line) => BULLET + line)
  .join('\n');

const lineBounds = (value, caret) => {
  const start = value.lastIndexOf('\n', caret - 1) + 1;
  const endIdx = value.indexOf('\n', caret);
  const end = endIdx === -1 ? value.length : endIdx;
  return { start, end, line: value.slice(start, end) };
};
const isEmptyBullet = (line) => /^\s*•?\s*$/.test(line);

/**
 * Textarea that keeps content as a bullet list:
 * - focusing an empty box starts it with "• "
 * - Enter adds a new "• " line; Enter on an empty bullet removes it (ends the list)
 * - Backspace on an empty bullet removes the whole line
 * - multi-line paste becomes bullets; blur tidies empty bullets
 * - Shift+Enter inserts a plain line break
 */
function BulletTextarea({ id, value, onChange, placeholder, maxLength, rows = 4, className, describedBy }) {
  const ref = useRef(null);
  const v = value || '';

  const commit = (next, caret) => {
    if (maxLength && next.length > maxLength) return;
    onChange(next);
    requestAnimationFrame(() => {
      const el = ref.current;
      if (el && document.activeElement === el) el.setSelectionRange(caret, caret);
    });
  };

  const handleFocus = () => {
    if (!v) { commit(BULLET, BULLET.length); return; }
    // Older plain-text values: convert once to bullets
    if (!v.trimStart().startsWith('•')) {
      const next = toBulletList(v);
      commit(next, next.length);
    }
  };

  const handleBlur = () => {
    const cleaned = toBulletList(v);
    if (cleaned !== v) onChange(cleaned);
  };

  const handleKeyDown = (e) => {
    if (e.nativeEvent.isComposing) return;
    const el = e.currentTarget;
    const s = el.selectionStart;
    const t = el.selectionEnd;
    const { start, end, line } = lineBounds(v, s);

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (s === t && isEmptyBullet(line)) {
        // Empty bullet + Enter -> remove that line and stop the list
        const before = start === 0 ? '' : v.slice(0, start - 1);
        const after = start === 0 ? v.slice(end).replace(/^\n/, '') : v.slice(end);
        commit(before + after, before.length);
        return;
      }
      const insert = `\n${BULLET}`;
      commit(v.slice(0, s) + insert + v.slice(t), s + insert.length);
      return;
    }

    if (e.key === 'Backspace' && s === t && isEmptyBullet(line) && s === end && start > 0) {
      // Backspace on an empty bullet line -> drop the line, caret to end of previous line
      e.preventDefault();
      commit(v.slice(0, start - 1) + v.slice(end), start - 1);
    }
  };

  const handlePaste = (e) => {
    const text = e.clipboardData.getData('text');
    if (!text.includes('\n')) return;
    e.preventDefault();
    const el = e.currentTarget;
    const s = el.selectionStart;
    const t = el.selectionEnd;
    const bullets = toBulletList(text);
    const { start, end, line } = lineBounds(v, s);
    if (s === t && isEmptyBullet(line)) {
      // Replace the empty bullet line with the pasted bullets
      const next = v.slice(0, start) + bullets + v.slice(end);
      commit(next, start + bullets.length);
      return;
    }
    const insert = (s === start ? '' : '\n') + bullets;
    commit(v.slice(0, s) + insert + v.slice(t), s + insert.length);
  };

  return (
    <textarea
      id={id}
      ref={ref}
      rows={rows}
      maxLength={maxLength}
      value={v}
      placeholder={placeholder}
      aria-describedby={describedBy}
      onFocus={handleFocus}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
      onPaste={handlePaste}
      onChange={(e) => {
        let next = e.target.value;
        // First character typed into an empty box gets a bullet
        if (!v && next && !next.startsWith('•')) next = BULLET + next;
        onChange(next);
      }}
      className={className}
    />
  );
}
const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#246BDE]';
const PRIMARY_BTN = `inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#246BDE] px-4 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#1A56B7] disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS}`;
const GHOST_BTN = `inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 ${FOCUS}`;
const ICON_BTN = `flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-50 hover:text-[#0F172A] disabled:cursor-not-allowed disabled:opacity-30 ${FOCUS}`;
const REQ = <span className="text-rose-500" aria-hidden="true">*</span>;

const JOB_STATUS_TONE = {
  Active: { cls: 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100', dot: 'bg-emerald-500' },
  Draft: { cls: 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100', dot: 'bg-amber-500' }
};
const JOB_STATUS_DEFAULT = { cls: 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100', dot: 'bg-slate-400' };

const APP_STATUS_TONE = {
  Shortlisted: { cls: 'border-emerald-200 bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' },
  'Interview Scheduled': { cls: 'border-blue-200 bg-blue-50 text-[#1A56B7]', dot: 'bg-[#246BDE]' },
  Offered: { cls: 'border-violet-200 bg-violet-50 text-violet-700', dot: 'bg-violet-500' },
  Rejected: { cls: 'border-rose-200 bg-rose-50 text-rose-700', dot: 'bg-rose-500' }
};
const APP_STATUS_DEFAULT = { cls: 'border-amber-200 bg-amber-50 text-amber-800', dot: 'bg-amber-500' };

const APP_ACTIONS = [
  { status: 'Shortlisted', label: 'Shortlist', cls: 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100' },
  { status: 'Interview Scheduled', label: 'Interview', cls: 'border-blue-200 bg-blue-50 text-[#1A56B7] hover:bg-blue-100' },
  { status: 'Offered', label: 'Offer', cls: 'border-violet-200 bg-violet-50 text-violet-700 hover:bg-violet-100' },
  { status: 'Rejected', label: 'Reject', cls: 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100' }
];

function Pill({ tone, children }) {
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${tone.cls}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} aria-hidden="true" />
      {children}
    </span>
  );
}

function EmptyState({ icon, title, hint, children }) {
  return (
    <section className={`${CARD} flex flex-col items-center justify-center px-4 py-16 text-center`}>
      <span className="flex h-11 w-11 items-center justify-center rounded-full border border-blue-100 bg-blue-50 text-[#246BDE]">
        {React.createElement(icon, { size: 20, 'aria-hidden': true })}
      </span>
      <p className="mt-3 text-sm font-semibold text-[#0F172A]">{title}</p>
      <p className="mt-1 max-w-md text-xs text-slate-500">{hint}</p>
      {children}
    </section>
  );
}

function MetaTile({ label, value, mono }) {
  return (
    <div className="min-w-0 rounded-lg border border-slate-100 bg-[#F8FAFC] px-3 py-2.5">
      <span className="block text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">{label}</span>
      <span className={`mt-0.5 block truncate text-[13px] font-medium text-[#0F172A] ${mono ? 'font-mono text-xs' : ''}`}>{value}</span>
    </div>
  );
}

export default function AdminCareers() {
  
  // Views: 'postings' (Job Openings) | 'applications' (Candidate Applications) | 'form-config' (Per-Job Form Builder)
  const [activeView, setActiveView] = useState('postings');
  
  const [jobs, setJobs] = useState([]);
  const [nestedApplications, setNestedApplications] = useState([]);
  const [allApplications, setAllApplications] = useState([]);
  const [loading, setLoading] = useState(true);
  
  // Job Form Modal / Panel State
  const [showJobModal, setShowJobModal] = useState(false);
  const [editingJobId, setEditingJobId] = useState(null);
  
  const initialJobForm = {
    title: '',
    department: 'Engineering',
    location: 'Bangalore, India',
    workMode: 'Hybrid',
    experience: 'Fresher',
    salaryRange: '',
    type: 'Full-Time',
    openingsCount: 1,
    applicationDeadline: '',
    status: 'Active',
    description: '',
    responsibilities: '',
    skillsRequired: '',
    eligibility: ''
  };
  const [jobFormData, setJobFormData] = useState(initialJobForm);

  // Per-Job Form Builder State
  const [selectedJobForConfig, setSelectedJobForConfig] = useState(null);
  const [configuredFields, setConfiguredFields] = useState([]);
  const [editingFieldIdx, setEditingFieldIdx] = useState(null);

  // New Field Creator State
  const [newField, setNewField] = useState({
    label: '',
    type: 'text',
    required: false,
    options: '',
    allowedFormats: 'pdf, doc, docx',
    maxSizeMB: 15
  });

  // Candidate Applications Filters & State
  const [expandedJobId, setExpandedJobId] = useState(null);
  const [appSearch, setAppSearch] = useState('');
  const [selectedJobFilter, setSelectedJobFilter] = useState('all');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState('all');
  const [previewPhotoUrl, setPreviewPhotoUrl] = useState(null);

  const [actionLoading, setActionLoading] = useState(false);
  const [message, setMessage] = useState({ type: '', text: '' });

  const FIELD_TYPE_OPTIONS = [
    { value: 'text', label: 'Short Text', group: 'Text Inputs' },
    { value: 'textarea', label: 'Long Text / Textarea', group: 'Text Inputs' },
    { value: 'email', label: 'Email Address', group: 'Text Inputs' },
    { value: 'phone', label: 'Phone Number', group: 'Text Inputs' },
    { value: 'number', label: 'Number / Numeric', group: 'Text Inputs' },
    { value: 'url', label: 'Web URL / Link', group: 'Text Inputs' },
    { value: 'select', label: 'Dropdown / Select', group: 'Selection' },
    { value: 'radio', label: 'Radio Buttons', group: 'Selection' },
    { value: 'checkbox', label: 'Checkbox', group: 'Selection' },
    { value: 'date', label: 'Date Picker', group: 'Date' },
    { value: 'file', label: 'Resume / CV Document Upload', group: 'File Uploads' },
    { value: 'image', label: 'Candidate Photo / Image Upload', group: 'File Uploads' },
    { value: 'document', label: 'General Document / File Upload', group: 'File Uploads' }
  ];

  useEffect(() => {
    fetchJobs();
    fetchApplications();
  }, []);

  const fetchJobs = async () => {
    setLoading(true);
    try {
      const data = await api.get('/careers');
      setJobs(data.jobs || []);
    } catch (err) {
      console.error('Error fetching jobs:', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchApplications = async () => {
    try {
      const data = await api.get('/careers/applications');
      setNestedApplications(data.jobs || []);
      setAllApplications(data.allApplications || []);
    } catch (err) {
      console.error('Error fetching applications:', err);
    }
  };

  const showMsg = (type, text) => {
    setMessage({ type, text });
    setTimeout(() => setMessage({ type: '', text: '' }), 5000);
  };

  // -------------------------------------------------------------
  // Job Postings CRUD
  // -------------------------------------------------------------
  const resetJobForm = () => {
    setJobFormData(initialJobForm);
    setEditingJobId(null);
    setShowJobModal(false);
  };

  const handleOpenCreateJob = () => {
    setJobFormData(initialJobForm);
    setEditingJobId(null);
    setShowJobModal(true);
  };

  const handleOpenEditJob = (job) => {
    setJobFormData({
      title: job.title || '',
      department: job.department || 'Engineering',
      location: job.location || 'Bangalore, India',
      workMode: job.work_mode || 'Hybrid',
      experience: job.experience || '',
      salaryRange: job.salary_range || '',
      type: job.type || 'Full-Time',
      openingsCount: job.openings_count || 1,
      applicationDeadline: job.application_deadline ? new Date(job.application_deadline).toISOString().slice(0, 10) : '',
      status: job.status || 'Active',
      description: job.description || '',
      responsibilities: job.responsibilities || '',
      skillsRequired: job.skills_required || '',
      eligibility: job.eligibility || ''
    });
    setEditingJobId(job.id);
    setShowJobModal(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSaveJob = async (e) => {
    e.preventDefault();
    if (!jobFormData.title.trim() || !jobFormData.description.trim()) {
      showMsg('error', 'Job Title and Job Description are required.');
      return;
    }

    setActionLoading(true);
    try {
      if (editingJobId) {
        await api.put(`/careers/${editingJobId}`, jobFormData);
        showMsg('success', 'Job posting updated successfully!');
      } else {
        await api.post('/careers', jobFormData);
        showMsg('success', 'New job opening created successfully!');
      }
      resetJobForm();
      fetchJobs();
      fetchApplications();
    } catch (err) {
      showMsg('error', err.message || 'Failed to save job posting');
    } finally {
      setActionLoading(false);
    }
  };

  const handleToggleJobStatus = async (job) => {
    const nextStatus = job.status === 'Active' ? 'Closed' : 'Active';
    try {
      await api.put(`/careers/${job.id}/status`, { status: nextStatus });
      showMsg('success', `Job status updated to ${nextStatus}!`);
      fetchJobs();
    } catch (err) {
      showMsg('error', err.message || 'Failed to update job status');
    }
  };

  const handleDeleteJob = async (id, title) => {
    if (!window.confirm(`Are you sure you want to delete the job opening "${title}"? All associated applications will also be removed.`)) return;
    try {
      await api.delete(`/careers/${id}`);
      showMsg('success', 'Job opening deleted successfully.');
      fetchJobs();
      fetchApplications();
    } catch (err) {
      showMsg('error', err.message || 'Failed to delete job');
    }
  };

  // -------------------------------------------------------------
  // Per-Job Application Form Builder Logic
  // -------------------------------------------------------------
  const handleOpenFormBuilder = (job) => {
    setSelectedJobForConfig(job);
    let schema = [];
    try {
      schema = typeof job.application_form_schema === 'string'
        ? JSON.parse(job.application_form_schema)
        : (job.application_form_schema || []);
    } catch {
      schema = [];
    }

    if (!Array.isArray(schema) || schema.length === 0) {
      // Default standard starting fields if none configured yet
      schema = [
        { id: 'full_name', label: 'Full Name', type: 'text', required: true },
        { id: 'email', label: 'Email Address', type: 'email', required: true },
        { id: 'phone', label: 'Phone Number', type: 'phone', required: true },
        { id: 'resume', label: 'Resume / CV', type: 'file', allowedFormats: ['pdf', 'doc', 'docx'], maxSizeMB: 15, required: true },
        { id: 'photo', label: 'Candidate Photo', type: 'image', allowedFormats: ['jpg', 'jpeg', 'png', 'webp'], maxSizeMB: 5, required: false }
      ];
    }

    setConfiguredFields(schema);
    setEditingFieldIdx(null);
    setNewField({
      label: '',
      type: 'text',
      required: false,
      options: '',
      allowedFormats: 'pdf, doc, docx',
      maxSizeMB: 15
    });
    setActiveView('form-config');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleAddFieldToSchema = () => {
    if (!newField.label.trim()) {
      showMsg('error', 'Please enter a Field Label.');
      return;
    }

    const fieldId = newField.label.toLowerCase().replace(/[^a-z0-9]+/g, '_') + '_' + Date.now().toString().slice(-4);
    const fieldObj = {
      id: fieldId,
      label: newField.label.trim(),
      type: newField.type,
      required: newField.required
    };

    if (['select', 'radio', 'checkbox'].includes(newField.type)) {
      fieldObj.options = newField.options
        ? newField.options.split(',').map(o => o.trim()).filter(Boolean)
        : ['Option 1', 'Option 2'];
    }

    if (['file', 'image', 'document'].includes(newField.type)) {
      fieldObj.allowedFormats = newField.allowedFormats
        ? newField.allowedFormats.split(',').map(f => f.trim().toLowerCase().replace(/^\./, '')).filter(Boolean)
        : (newField.type === 'image' ? ['jpg', 'jpeg', 'png', 'webp'] : ['pdf', 'doc', 'docx']);
      fieldObj.maxSizeMB = parseInt(newField.maxSizeMB) || 15;
    }

    setConfiguredFields([...configuredFields, fieldObj]);
    setNewField({
      label: '',
      type: 'text',
      required: false,
      options: '',
      allowedFormats: 'pdf, doc, docx',
      maxSizeMB: 15
    });
    showMsg('success', `Field "${fieldObj.label}" added.`);
  };

  const handleRemoveField = (index) => {
    const field = configuredFields[index];
    setConfiguredFields(configuredFields.filter((_, i) => i !== index));
    showMsg('info', `Removed field "${field.label}".`);
  };

  const handleMoveField = (index, direction) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= configuredFields.length) return;
    const reordered = [...configuredFields];
    const temp = reordered[index];
    reordered[index] = reordered[targetIdx];
    reordered[targetIdx] = temp;
    setConfiguredFields(reordered);
  };

  const handleToggleFieldRequired = (index) => {
    const updated = [...configuredFields];
    updated[index].required = !updated[index].required;
    setConfiguredFields(updated);
  };

  const handleSaveFormConfig = async () => {
    if (!selectedJobForConfig) return;
    setActionLoading(true);
    try {
      await api.put(`/careers/${selectedJobForConfig.id}/form-config`, {
        formSchema: configuredFields
      });
      showMsg('success', `Application form configuration saved for ${selectedJobForConfig.title}!`);
      setActiveView('postings');
      fetchJobs();
    } catch (err) {
      showMsg('error', err.message || 'Failed to save form configuration');
    } finally {
      setActionLoading(false);
    }
  };

  // -------------------------------------------------------------
  // Candidate Application Status Management
  // -------------------------------------------------------------
  const handleUpdateApplicantStatus = async (appId, newStatus, feedback = '') => {
    try {
      await api.put(`/careers/applications/${appId}/status`, { status: newStatus, hrFeedback: feedback });
      showMsg('success', `Candidate status updated to ${newStatus}!`);
      fetchApplications();
    } catch (err) {
      showMsg('error', err.message || 'Failed to update applicant status');
    }
  };

  const filteredApplications = useMemo(() => {
    return allApplications.filter((app) => {
      const matchSearch = 
        app.candidate_name?.toLowerCase().includes(appSearch.toLowerCase()) ||
        app.email?.toLowerCase().includes(appSearch.toLowerCase()) ||
        app.job_title?.toLowerCase().includes(appSearch.toLowerCase());
      const matchJob = selectedJobFilter === 'all' || String(app.job_id) === String(selectedJobFilter);
      const matchStatus = selectedStatusFilter === 'all' || app.status === selectedStatusFilter;
      return matchSearch && matchJob && matchStatus;
    });
  }, [allApplications, appSearch, selectedJobFilter, selectedStatusFilter]);

  // Esc closes the open dialog (job form is kept open while saving)
  useEffect(() => {
    if (!showJobModal && !previewPhotoUrl) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      if (previewPhotoUrl) setPreviewPhotoUrl(null);
      else if (!actionLoading) resetJobForm();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  /* ---------------- View-only derived values ---------------- */
  const activeJobs = jobs.filter((j) => j.status === 'Active').length;
  const draftJobs = jobs.filter((j) => j.status === 'Draft').length;
  const newApps = allApplications.filter((a) => !APP_STATUS_TONE[a.status]).length;
  const shortlistedApps = allApplications.filter((a) => a.status === 'Shortlisted').length;
  const interviewApps = allApplications.filter((a) => a.status === 'Interview Scheduled').length;
  const offeredApps = allApplications.filter((a) => a.status === 'Offered').length;

  const tabs = [
    { key: 'postings', label: 'Job openings', count: jobs.length, icon: Briefcase },
    { key: 'applications', label: 'Applications', count: allApplications.length, icon: Users }
  ];
  if (selectedJobForConfig) {
    tabs.push({ key: 'form-config', label: `Form: ${selectedJobForConfig.title}`, icon: Sliders });
  }

  return (
    <div className="mx-auto flex w-full max-w-[1480px] flex-col gap-6 pb-8">

      {/* ================= Banner ================= */}
      <section className="relative overflow-hidden rounded-2xl border border-[#1E3A6E] p-6 text-white shadow-sm" style={{ background: 'linear-gradient(90deg, #07152F 0%, #0B1B3A 50%, #102A5A 100%)' }}>
        <div className="pointer-events-none absolute -right-16 -top-24 h-96 w-96 rounded-full bg-[#246BDE]/20 blur-3xl" aria-hidden="true" />
        <div className="pointer-events-none absolute -bottom-20 right-1/3 h-64 w-64 rounded-full bg-indigo-500/10 blur-2xl" aria-hidden="true" />
        <div className="relative z-10 flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
          <div className="max-w-2xl space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-blue-200">
              <Briefcase size={12} className="text-blue-300" aria-hidden="true" /> Recruitment
            </div>
            <h1 className="font-display text-[26px] font-extrabold leading-tight sm:text-[30px]">Careers</h1>
            <p className="text-xs text-slate-300 lg:text-sm">Create job openings, set up the application form for each job, and review candidates.</p>
          </div>
          <button type="button" onClick={handleOpenCreateJob} className={`${PRIMARY_BTN} w-full sm:w-auto focus-visible:outline-white`}>
            <Plus size={16} aria-hidden="true" /> Create job opening
          </button>
        </div>

        <div className="relative z-10 mt-5 flex flex-wrap rounded-lg border border-white/15 bg-white/10 p-0.5 sm:inline-flex" role="tablist" aria-label="Careers views">
          {tabs.map((t) => {
            const on = activeView === t.key;
            return (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setActiveView(t.key)}
                className={`inline-flex h-9 min-w-0 cursor-pointer items-center gap-2 rounded-md px-3 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-white ${on ? 'bg-white font-semibold text-[#0B1B3A] shadow-sm' : 'font-medium text-slate-200 hover:bg-white/10'}`}
              >
                {React.createElement(t.icon, { size: 14, 'aria-hidden': true, className: 'shrink-0' })}
                <span className="max-w-[220px] truncate">{t.label}</span>
                {typeof t.count === 'number' && (
                  <span className={`rounded-full px-1.5 py-px text-[10.5px] font-semibold tabular-nums ${on ? 'bg-blue-50 text-[#1A56B7]' : 'bg-white/15 text-white'}`}>{t.count}</span>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* ================= Summary ================= */}
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4 lg:gap-5" aria-label="Recruitment summary">
        {[
          { label: 'Job openings', value: jobs.length, note: `${activeJobs} active · ${draftJobs} draft · ${jobs.length - activeJobs - draftJobs} closed`, icon: Briefcase, tone: 'bg-blue-50 text-[#246BDE] border-blue-100' },
          { label: 'Applications', value: allApplications.length, note: `${newApps} waiting for review`, icon: Users, tone: 'bg-indigo-50 text-indigo-600 border-indigo-100' },
          { label: 'Shortlisted', value: shortlistedApps, note: `${interviewApps} interview scheduled`, icon: UserCheck, tone: 'bg-emerald-50 text-emerald-600 border-emerald-100' },
          { label: 'Offered', value: offeredApps, note: 'Candidates with an offer', icon: CheckCircle2, tone: 'bg-amber-50 text-amber-600 border-amber-100' }
        ].map((c) => (
          <div key={c.label} className={`${CARD} flex flex-col justify-between p-4 sm:p-5`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{c.label}</span>
                {loading
                  ? <span className="mt-1.5 block h-7 w-10 animate-pulse rounded-md bg-slate-100" />
                  : <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#0F172A]">{c.value}</p>}
              </div>
              <span className={`hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg border sm:flex ${c.tone}`}>
                {React.createElement(c.icon, { size: 19, 'aria-hidden': true })}
              </span>
            </div>
            <p className="mt-3 truncate border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">{c.note}</p>
          </div>
        ))}
      </section>

      {message.text && (
        <div
          role={message.type === 'error' ? 'alert' : 'status'}
          className={`flex items-center gap-2.5 rounded-lg border px-4 py-3 text-xs font-medium ${
            message.type === 'error' ? 'border-rose-200 bg-rose-50 text-rose-800'
              : message.type === 'info' ? 'border-blue-200 bg-blue-50 text-[#1A56B7]'
                : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {message.type === 'error'
            ? <AlertCircle size={16} className="shrink-0 text-rose-600" aria-hidden="true" />
            : message.type === 'info'
              ? <Info size={16} className="shrink-0 text-[#246BDE]" aria-hidden="true" />
              : <CheckCircle2 size={16} className="shrink-0 text-emerald-600" aria-hidden="true" />}
          <span>{message.text}</span>
        </div>
      )}

      {/* ================= 1. Job openings ================= */}
      {activeView === 'postings' && (
        loading ? (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3" aria-hidden="true">
            {Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-64 animate-pulse rounded-xl bg-slate-100" />)}
          </div>
        ) : jobs.length === 0 ? (
          <EmptyState icon={Briefcase} title="No job openings yet" hint="Create a job opening to start receiving applications.">
            <button type="button" onClick={handleOpenCreateJob} className={`${PRIMARY_BTN} mt-4`}><Plus size={15} aria-hidden="true" /> Create job opening</button>
          </EmptyState>
        ) : (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
            {jobs.map((job) => {
              const tone = JOB_STATUS_TONE[job.status] || JOB_STATUS_DEFAULT;
              return (
                <article key={job.id} className={`${CARD} flex flex-col p-5 transition-[border-color,box-shadow] hover:border-[#BFD3F5] hover:shadow-[0_10px_24px_-16px_rgba(36,107,222,0.45)]`}>
                  <div className="flex items-start justify-between gap-2">
                    <span className="inline-flex max-w-[60%] truncate rounded-md border border-blue-100 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-[#1A56B7]">
                      {job.department}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleToggleJobStatus(job)}
                      title="Click to toggle status"
                      aria-label={`Status ${job.status}. Click to toggle.`}
                      className={`inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold transition-colors ${tone.cls} ${FOCUS}`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} aria-hidden="true" />
                      {job.status}
                    </button>
                  </div>

                  <h2 className="mt-3 break-words font-display text-[16px] font-bold leading-snug text-[#0B1B3A]">{job.title}</h2>
                  <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-slate-500">{job.description}</p>

                  <div className="mt-auto pt-4">
                    <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs text-slate-600">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <MapPin size={13} className="shrink-0 text-slate-400" aria-hidden="true" />
                        <span className="truncate">{job.location} ({job.work_mode || 'Hybrid'})</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1.5 font-medium">
                        <Clock size={13} className="text-slate-400" aria-hidden="true" />{job.experience}
                      </span>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
                        <Users size={14} className="text-[#246BDE]" aria-hidden="true" />
                        <span className="tabular-nums">{job.applicants_count || 0}</span> {job.applicants_count === 1 ? 'Applicant' : 'Applicants'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenFormBuilder(job)}
                          title="Configure Application Form for this Job"
                          className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition-colors hover:border-[#BFD3F5] hover:bg-blue-50/50 hover:text-[#1A56B7] ${FOCUS}`}
                        >
                          <Sliders size={13} aria-hidden="true" /> Form
                        </button>
                        <button type="button" onClick={() => handleOpenEditJob(job)} title="Edit Job" aria-label={`Edit ${job.title}`} className={ICON_BTN}>
                          <Edit2 size={14} aria-hidden="true" />
                        </button>
                        <button type="button" onClick={() => handleDeleteJob(job.id, job.title)} title="Delete Job" aria-label={`Delete ${job.title}`} className={`${ICON_BTN} hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600`}>
                          <Trash2 size={14} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )
      )}

      {/* ================= 2. Application form builder ================= */}
      {activeView === 'form-config' && selectedJobForConfig && (
        <section className={CARD}>
          <div className="flex flex-col gap-4 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <div className="flex min-w-0 items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-blue-100 bg-blue-50 text-[#246BDE]" aria-hidden="true"><Sliders size={18} /></span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-[16px] font-bold text-[#0B1B3A]">Application form</h2>
                  <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-500">Job ID #{selectedJobForConfig.id}</span>
                </div>
                <p className="mt-0.5 truncate text-xs text-slate-500">
                  For <span className="font-semibold text-[#1A56B7]">{selectedJobForConfig.title}</span> ({selectedJobForConfig.department}). Each job keeps its own form.
                </p>
              </div>
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <button type="button" onClick={() => setActiveView('postings')} className={GHOST_BTN}>
                <ArrowLeft size={15} aria-hidden="true" /> Back to jobs
              </button>
              <button type="button" onClick={handleSaveFormConfig} disabled={actionLoading} className={PRIMARY_BTN}>
                {actionLoading ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Save size={15} aria-hidden="true" />}
                Save form
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 px-5 py-5 sm:px-6 lg:grid-cols-[minmax(0,1fr)_380px]">
            {/* Configured fields */}
            <div className="min-w-0">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <ListChecks size={14} className="text-[#246BDE]" aria-hidden="true" /> Fields ({configuredFields.length})
                </h3>
                <span className="text-[11px] text-slate-500">Use the arrows to reorder.</span>
              </div>

              {configuredFields.length === 0 ? (
                <div className="flex flex-col items-center rounded-lg border border-dashed border-slate-200 bg-[#F8FAFC] px-4 py-10 text-center">
                  <span className="flex h-11 w-11 items-center justify-center rounded-full border border-blue-100 bg-blue-50 text-[#246BDE]"><Layers size={20} aria-hidden="true" /></span>
                  <p className="mt-3 text-sm font-semibold text-[#0F172A]">No fields yet</p>
                  <p className="mt-1 text-xs text-slate-500">Add fields using the panel on the right.</p>
                </div>
              ) : (
                <ol className="space-y-2">
                  {configuredFields.map((field, idx) => (
                    <li key={field.id || idx} className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white px-3.5 py-3 transition-colors hover:border-slate-300 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex min-w-0 items-start gap-3">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-slate-100 font-mono text-[11px] font-semibold text-slate-600">{idx + 1}</span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[13px] font-semibold text-[#0F172A]">{field.label}</span>
                            <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10.5px] text-slate-600">{field.type}</span>
                          </div>
                          {field.options && (
                            <span className="mt-0.5 block text-[11px] text-slate-500">
                              Options: {Array.isArray(field.options) ? field.options.join(', ') : field.options}
                            </span>
                          )}
                          {field.allowedFormats && (
                            <span className="mt-0.5 block text-[11px] text-slate-500">
                              Formats: {Array.isArray(field.allowedFormats) ? field.allowedFormats.join(', ') : field.allowedFormats} (Max {field.maxSizeMB || 15}MB)
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5 self-end sm:self-center">
                        <button
                          type="button"
                          onClick={() => handleToggleFieldRequired(idx)}
                          title="Click to toggle Required/Optional"
                          aria-pressed={Boolean(field.required)}
                          className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-semibold transition-colors ${FOCUS} ${field.required ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${field.required ? 'bg-rose-500' : 'bg-slate-400'}`} aria-hidden="true" />
                          {field.required ? 'Required' : 'Optional'}
                        </button>
                        <button type="button" onClick={() => handleMoveField(idx, -1)} disabled={idx === 0} title="Move Up" aria-label={`Move ${field.label} up`} className={ICON_BTN}>
                          <ArrowUp size={14} aria-hidden="true" />
                        </button>
                        <button type="button" onClick={() => handleMoveField(idx, 1)} disabled={idx === configuredFields.length - 1} title="Move Down" aria-label={`Move ${field.label} down`} className={ICON_BTN}>
                          <ArrowDown size={14} aria-hidden="true" />
                        </button>
                        <button type="button" onClick={() => handleRemoveField(idx)} title="Remove Field" aria-label={`Remove ${field.label}`} className={`${ICON_BTN} hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600`}>
                          <Trash2 size={14} aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>

            {/* Add field */}
            <div className="h-fit rounded-xl border border-slate-200 bg-[#F8FAFC] p-4">
              <h3 className="flex items-center gap-2 text-[13px] font-semibold text-[#0F172A]"><Plus size={15} className="text-[#246BDE]" aria-hidden="true" /> Add a field</h3>
              <p className="mt-0.5 text-[11.5px] text-slate-500">Questions, choices or file uploads for this job only.</p>

              <div className="mt-4 space-y-3.5">
                <div>
                  <label htmlFor="nf-label" className={LABEL}>Field label {REQ}</label>
                  <input id="nf-label" type="text" value={newField.label} onChange={(e) => setNewField({ ...newField, label: e.target.value })} placeholder="e.g. Years of React Experience" className={`${FIELD} bg-white`} />
                </div>
                <div>
                  <label htmlFor="nf-type" className={LABEL}>Input type {REQ}</label>
                  <select id="nf-type" value={newField.type} onChange={(e) => setNewField({ ...newField, type: e.target.value })} className={`${SELECT} bg-white`}>
                    {FIELD_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </div>

                {['select', 'radio', 'checkbox'].includes(newField.type) && (
                  <div>
                    <label htmlFor="nf-options" className={LABEL}>Options (comma-separated)</label>
                    <input id="nf-options" type="text" value={newField.options} onChange={(e) => setNewField({ ...newField, options: e.target.value })} placeholder="e.g. Immediate, 15 Days, 30 Days, 60+ Days" className={`${FIELD} bg-white`} />
                  </div>
                )}

                {['file', 'image', 'document'].includes(newField.type) && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="nf-formats" className={LABEL}>Allowed formats</label>
                      <input id="nf-formats" type="text" value={newField.allowedFormats} onChange={(e) => setNewField({ ...newField, allowedFormats: e.target.value })} placeholder="e.g. pdf, doc, docx" className={`${FIELD} bg-white font-mono`} />
                    </div>
                    <div>
                      <label htmlFor="nf-size" className={LABEL}>Max size (MB)</label>
                      <input id="nf-size" type="number" value={newField.maxSizeMB} onChange={(e) => setNewField({ ...newField, maxSizeMB: e.target.value })} className={`${FIELD} bg-white tabular-nums`} />
                    </div>
                  </div>
                )}

                <label htmlFor="nf-required" className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                  <input id="nf-required" type="checkbox" checked={newField.required} onChange={(e) => setNewField({ ...newField, required: e.target.checked })} className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-[#246BDE]" />
                  Required
                </label>

                <button type="button" onClick={handleAddFieldToSchema} className={`${PRIMARY_BTN} w-full`}>
                  <Plus size={15} aria-hidden="true" /> Add field
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-col-reverse gap-2 border-t border-slate-100 bg-[#F8FAFC] px-5 py-3.5 sm:flex-row sm:justify-end sm:px-6">
            <button type="button" onClick={() => setActiveView('postings')} className={GHOST_BTN}>Cancel</button>
            <button type="button" onClick={handleSaveFormConfig} disabled={actionLoading} className={`${PRIMARY_BTN} min-w-0`}>
              {actionLoading ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Save size={15} aria-hidden="true" />}
              <span className="min-w-0 truncate">Save form for "{selectedJobForConfig.title}"</span>
            </button>
          </div>
        </section>
      )}

      {/* ================= 3. Applications ================= */}
      {activeView === 'applications' && (
        <div className="flex flex-col gap-4">
          <div className={`${CARD} flex flex-col gap-2.5 p-3 sm:flex-row sm:items-center sm:justify-between`}>
            <label className="relative block w-full sm:max-w-sm">
              <span className="sr-only">Search applications</span>
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input type="search" value={appSearch} onChange={(e) => setAppSearch(e.target.value)} placeholder="Search candidate, email or job…" className={SEARCH} />
            </label>
            <div className="grid grid-cols-2 gap-2 sm:flex">
              <label className="block">
                <span className="sr-only">Filter by job</span>
                <select value={selectedJobFilter} onChange={(e) => setSelectedJobFilter(e.target.value)} className={`${INPUT_BASE} h-9 cursor-pointer px-2.5 text-xs sm:w-52`}>
                  <option value="all">All job openings</option>
                  {jobs.map((j) => (
                    <option key={j.id} value={j.id}>{j.title}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="sr-only">Filter by stage</span>
                <select value={selectedStatusFilter} onChange={(e) => setSelectedStatusFilter(e.target.value)} className={`${INPUT_BASE} h-9 cursor-pointer px-2.5 text-xs sm:w-48`}>
                  <option value="all">All stages</option>
                  <option value="New">New</option>
                  <option value="Under Review">Under Review</option>
                  <option value="Shortlisted">Shortlisted</option>
                  <option value="Interview Scheduled">Interview Scheduled</option>
                  <option value="Offered">Offered</option>
                  <option value="Rejected">Rejected</option>
                </select>
              </label>
            </div>
          </div>

          {filteredApplications.length === 0 ? (
            <EmptyState icon={Users} title="No applications" hint="When candidates apply for open roles, their applications and documents appear here." />
          ) : (
            <div className="space-y-4">
              {filteredApplications.map((app) => {
                let customObj = {};
                try {
                  customObj = typeof app.custom_responses === 'string' ? JSON.parse(app.custom_responses) : (app.custom_responses || {});
                } catch {
                  customObj = {};
                }

                return (
                  <article key={app.id} className={CARD}>
                    {/* Candidate header */}
                    <div className="flex flex-col gap-4 border-b border-slate-100 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
                      <div className="flex min-w-0 items-center gap-3.5">
                        {app.photo_url ? (
                          <button
                            type="button"
                            onClick={() => setPreviewPhotoUrl(app.photo_url)}
                            aria-label={`Preview photo of ${app.candidate_name}`}
                            className={`group relative h-12 w-12 shrink-0 cursor-pointer overflow-hidden rounded-full ring-1 ring-slate-200 ${FOCUS}`}
                          >
                            <ProtectedImage src={app.photo_url} alt={app.candidate_name} className="h-full w-full object-cover" />
                            <span className="absolute inset-0 flex items-center justify-center bg-[#07152F]/45 text-white opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true">
                              <Eye size={15} />
                            </span>
                          </button>
                        ) : (
                          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-blue-50 text-sm font-semibold text-[#1A56B7] ring-1 ring-slate-200" title="No Photo">
                            {app.candidate_name?.charAt(0) || 'U'}
                            <span className="sr-only">No photo</span>
                          </span>
                        )}

                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="max-w-full truncate font-display text-[15px] font-bold text-[#0B1B3A]">{app.candidate_name}</h3>
                            <Pill tone={APP_STATUS_TONE[app.status] || APP_STATUS_DEFAULT}>{app.status}</Pill>
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                            <span className="break-words font-semibold text-[#0F172A]">{app.job_title}</span>
                            <span aria-hidden="true">·</span>
                            <span className="break-all">{app.email}</span>
                            {app.phone && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono">{app.phone}</span>
                              </>
                            )}
                          </div>
                          {app.referred_by_name && (
                            <span className="mt-1.5 inline-flex max-w-full items-center gap-1.5 rounded-full border border-indigo-100 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-500" aria-hidden="true" />
                              <span className="truncate">
                                Referred by {app.referred_by_name}{app.referred_by_employee_id ? ` (${app.referred_by_employee_id})` : ''}{app.referral_relationship ? ` · ${app.referral_relationship}` : ''}
                              </span>
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Documents */}
                      <div className="flex flex-wrap items-center gap-2">
                        {app.resume_url ? (
                          <button
                            type="button"
                            onClick={() => viewProtectedFile(app.resume_url, `${app.candidate_name}_Resume`)}
                            className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 text-xs font-semibold text-[#1A56B7] transition-colors hover:bg-blue-100 ${FOCUS}`}
                          >
                            <FileText size={14} aria-hidden="true" /> View resume <ExternalLink size={11} aria-hidden="true" />
                          </button>
                        ) : (
                          <span className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-dashed border-slate-200 px-3 text-xs text-slate-400">
                            <FileText size={14} aria-hidden="true" /> No resume uploaded
                          </span>
                        )}

                        {app.photo_url ? (
                          <button
                            type="button"
                            onClick={() => setPreviewPhotoUrl(app.photo_url)}
                            className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 ${FOCUS}`}
                          >
                            <ImageIcon size={14} aria-hidden="true" /> View photo
                          </button>
                        ) : (
                          <span className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-dashed border-slate-200 px-3 text-xs text-slate-400">
                            <ImageIcon size={14} aria-hidden="true" /> No photo uploaded
                          </span>
                        )}

                        {app.portfolio_url && (
                          <a
                            href={app.portfolio_url}
                            target="_blank"
                            rel="noreferrer"
                            className={`inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 ${FOCUS}`}
                          >
                            <Globe size={13} aria-hidden="true" /> Portfolio <ExternalLink size={10} aria-hidden="true" />
                          </a>
                        )}
                      </div>
                    </div>

                    <div className="space-y-3 px-5 py-4">
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                        <MetaTile label="Total experience" value={app.experience_years || 'Not specified'} />
                        <MetaTile label="Current company" value={app.current_company || 'Not specified'} />
                        <MetaTile
                          label="Applied on"
                          mono
                          value={`${new Date(app.created_at).toLocaleDateString()} at ${new Date(app.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
                        />
                      </div>

                      {Object.keys(customObj).length > 0 && (
                        <div className="rounded-lg border border-slate-100 bg-[#F8FAFC] px-3.5 py-3">
                          <span className="block text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">Form responses</span>
                          <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
                            {Object.entries(customObj).map(([k, v]) => (
                              <div key={k} className="min-w-0">
                                <dt className="text-[11px] capitalize text-slate-500">{k.replace(/_/g, ' ')}</dt>
                                <dd className="break-words font-mono text-xs font-medium text-[#0F172A]">{String(v)}</dd>
                              </div>
                            ))}
                          </dl>
                        </div>
                      )}

                      {app.cover_note && (
                        <blockquote className="rounded-lg border-l-2 border-[#246BDE] bg-blue-50/40 px-3.5 py-2.5 text-xs italic leading-relaxed text-slate-700">
                          "{app.cover_note}"
                        </blockquote>
                      )}

                      {app.referral_note && (
                        <div className="rounded-lg border border-indigo-100 bg-indigo-50/40 px-3.5 py-2.5">
                          <h4 className="text-[11px] font-semibold uppercase tracking-wider text-indigo-700">Referral note</h4>
                          <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-slate-700">{app.referral_note}</p>
                        </div>
                      )}
                    </div>

                    {/* Actions */}
                    <div className="flex flex-col gap-3 border-t border-slate-100 bg-[#F8FAFC] px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                      <span className="break-all font-mono text-[11px] text-slate-500">
                        Application ID: #{app.id} · Job ID: #{app.job_id}
                      </span>
                      <div className="grid grid-cols-2 gap-1.5 sm:flex">
                        {APP_ACTIONS.map((a) => (
                          <button
                            key={a.status}
                            type="button"
                            onClick={() => handleUpdateApplicantStatus(app.id, a.status)}
                            aria-pressed={app.status === a.status}
                            className={`inline-flex h-9 cursor-pointer items-center justify-center rounded-lg border px-3 text-xs font-semibold transition-colors ${FOCUS} ${a.cls}`}
                          >
                            {a.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ================= Create / edit job ================= */}
      {showJobModal && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-end justify-center bg-[#07152F]/60 backdrop-blur-[3px] sm:items-center sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget && !actionLoading) resetJobForm(); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="job-modal-title" className="shm-menu flex max-h-[94vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl border border-[#E2E8F0] bg-white shadow-[0_24px_60px_-20px_rgba(7,21,47,0.55)] sm:rounded-2xl">
            <div className="relative shrink-0 overflow-hidden px-5 py-4 text-white sm:px-6" style={{ background: 'linear-gradient(110deg, #07152F 0%, #0B1B3A 60%, #102A5A 100%)' }}>
              <div className="pointer-events-none absolute -right-12 -top-16 h-40 w-40 rounded-full bg-[#246BDE]/25 blur-2xl" aria-hidden="true" />
              <div className="relative flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-blue-200 ring-1 ring-white/15" aria-hidden="true">
                    {editingJobId ? <Edit2 size={18} /> : <Briefcase size={18} />}
                  </span>
                  <div className="min-w-0">
                    <h2 id="job-modal-title" className="truncate font-display text-lg font-bold">{editingJobId ? 'Edit job opening' : 'Create job opening'}</h2>
                    <p className="truncate text-xs text-slate-300">Details candidates see on the careers page.</p>
                  </div>
                </div>
                <button type="button" onClick={resetJobForm} disabled={actionLoading} aria-label="Close" className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white disabled:opacity-50">
                  <X size={18} aria-hidden="true" />
                </button>
              </div>
            </div>

            <form onSubmit={handleSaveJob} className="flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <div className="md:col-span-2">
                    <label htmlFor="job-title" className={LABEL}>Job title {REQ}</label>
                    <input id="job-title" type="text" required autoFocus value={jobFormData.title} onChange={(e) => setJobFormData({ ...jobFormData, title: e.target.value })} placeholder="e.g. Senior Full Stack Developer" className={FIELD} />
                  </div>
                  <div>
                    <label htmlFor="job-dept" className={LABEL}>Department</label>
                    <select id="job-dept" value={jobFormData.department} onChange={(e) => setJobFormData({ ...jobFormData, department: e.target.value })} className={SELECT}>
                      <option value="Engineering">Engineering</option>
                      <option value="AI Research">AI Research</option>
                      <option value="Product & Design">Product & Design</option>
                      <option value="Human Resources">Human Resources</option>
                      <option value="Sales & Marketing">Sales & Marketing</option>
                      <option value="Finance & Legal">Finance & Legal</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <label htmlFor="job-location" className={LABEL}>Location</label>
                    <input id="job-location" type="text" value={jobFormData.location} onChange={(e) => setJobFormData({ ...jobFormData, location: e.target.value })} placeholder="Bangalore, India" className={FIELD} />
                  </div>
                  <div>
                    <label htmlFor="job-mode" className={LABEL}>Work mode</label>
                    <select id="job-mode" value={jobFormData.workMode} onChange={(e) => setJobFormData({ ...jobFormData, workMode: e.target.value })} className={SELECT}>
                      <option value="Hybrid">Hybrid</option>
                      <option value="Onsite">Onsite</option>
                      <option value="Remote">Remote</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="job-type" className={LABEL}>Employment type</label>
                    <select id="job-type" value={jobFormData.type} onChange={(e) => setJobFormData({ ...jobFormData, type: e.target.value })} className={SELECT}>
                      <option value="Full-Time">Full-Time</option>
                      <option value="Part-Time">Part-Time</option>
                      <option value="Contract">Contract</option>
                      <option value="Internship">Internship</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <label htmlFor="job-exp" className={LABEL}>Experience</label>
                    <select id="job-exp" value={jobFormData.experience || 'Fresher'} onChange={(e) => setJobFormData({ ...jobFormData, experience: e.target.value })} className={SELECT}>
                      {EXPERIENCE_OPTIONS.map((opt) => <option key={opt} value={opt}>{opt === 'Fresher' ? 'Fresher' : opt.replace(' Years', ' years')}</option>)}
                      {jobFormData.experience && !EXPERIENCE_OPTIONS.includes(jobFormData.experience) && (
                        <option value={jobFormData.experience}>{jobFormData.experience} (current)</option>
                      )}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="job-salary" className={LABEL}>Salary / CTC range</label>
                    <input id="job-salary" type="text" value={jobFormData.salaryRange} onChange={(e) => setJobFormData({ ...jobFormData, salaryRange: e.target.value })} placeholder="e.g. 18 - 25 LPA" className={FIELD} />
                  </div>
                  <div>
                    <label htmlFor="job-status" className={LABEL}>Status</label>
                    <select id="job-status" value={jobFormData.status} onChange={(e) => setJobFormData({ ...jobFormData, status: e.target.value })} className={SELECT}>
                      <option value="Active">Active (Published)</option>
                      <option value="Draft">Draft</option>
                      <option value="Closed">Closed</option>
                    </select>
                  </div>
                </div>

                <div>
                  <div className="flex items-baseline justify-between">
                    <label htmlFor="job-desc" className={LABEL}>Job description {REQ}</label>
                    <span className="text-[11px] tabular-nums text-slate-400">{jobFormData.description.length}/10000</span>
                  </div>
                  <textarea id="job-desc" rows={3} required maxLength={10000} value={jobFormData.description} onChange={(e) => setJobFormData({ ...jobFormData, description: e.target.value })} placeholder="Overview of the position, mission, and scope..." className={TEXTAREA} />
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <label htmlFor="job-resp" className={LABEL}>Key responsibilities</label>
                    <BulletTextarea id="job-resp" rows={4} maxLength={10000} describedBy="job-bullets-hint" value={jobFormData.responsibilities} onChange={(val) => setJobFormData((d) => ({ ...d, responsibilities: val }))} placeholder="• Build and ship product features" className={TEXTAREA} />
                  </div>
                  <div>
                    <label htmlFor="job-skills" className={LABEL}>Required skills</label>
                    <BulletTextarea id="job-skills" rows={4} maxLength={10000} describedBy="job-bullets-hint" value={jobFormData.skillsRequired} onChange={(val) => setJobFormData((d) => ({ ...d, skillsRequired: val }))} placeholder="• React, TypeScript, Node.js" className={TEXTAREA} />
                  </div>
                  <p id="job-bullets-hint" className="-mt-2 text-[11px] text-slate-500 md:col-span-2">
                    Press <kbd className="rounded border border-slate-200 bg-slate-50 px-1 font-mono text-[10px]">Enter</kbd> for a new point · Enter on an empty point ends the list · <kbd className="rounded border border-slate-200 bg-slate-50 px-1 font-mono text-[10px]">Shift</kbd>+<kbd className="rounded border border-slate-200 bg-slate-50 px-1 font-mono text-[10px]">Enter</kbd> for a line break
                  </p>
                </div>

                <div>
                  <label htmlFor="job-elig" className={LABEL}>Eligibility and qualifications</label>
                  <textarea id="job-elig" rows={2} value={jobFormData.eligibility} onChange={(e) => setJobFormData({ ...jobFormData, eligibility: e.target.value })} placeholder="• Bachelor's or Master's degree in Computer Science or equivalent..." className={TEXTAREA} />
                </div>
              </div>

              <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-slate-100 bg-[#F8FAFC] px-5 py-3.5 sm:flex-row sm:justify-end sm:px-6">
                <button type="button" onClick={resetJobForm} disabled={actionLoading} className={GHOST_BTN}>Cancel</button>
                <button type="submit" disabled={actionLoading} className={PRIMARY_BTN}>
                  {actionLoading ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Save size={15} aria-hidden="true" />}
                  {editingJobId ? 'Update job opening' : 'Publish job opening'}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* ================= Photo preview ================= */}
      {previewPhotoUrl && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-end justify-center bg-[#07152F]/60 backdrop-blur-[3px] sm:items-center sm:p-4" onClick={() => setPreviewPhotoUrl(null)}>
          <div role="dialog" aria-modal="true" aria-labelledby="photo-preview-title" className="shm-menu w-full max-w-md overflow-hidden rounded-t-2xl border border-[#E2E8F0] bg-white shadow-[0_24px_60px_-20px_rgba(7,21,47,0.55)] sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
              <h2 id="photo-preview-title" className="flex items-center gap-2 font-display text-[15px] font-bold text-[#0B1B3A]">
                <ImageIcon size={16} className="text-[#246BDE]" aria-hidden="true" /> Candidate photo
              </h2>
              <button type="button" onClick={() => setPreviewPhotoUrl(null)} aria-label="Close" className={`flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#0F172A] ${FOCUS}`}>
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <div className="bg-[#F8FAFC] p-5 text-center">
              <ProtectedImage
                src={previewPhotoUrl}
                alt="Candidate"
                className="mx-auto max-h-96 rounded-lg object-contain shadow-sm"
                fallback={<span className="font-mono text-xs text-slate-400">No Image</span>}
              />
            </div>
          </div>
        </div>,
        document.body
      )}

    </div>
  );
}
