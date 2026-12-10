import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Briefcase, MapPin, Plus, Trash2, X, Edit2, Clock,
  Globe, AlertCircle, Loader2, Save, Users, FileText, ExternalLink, Sliders,
  CheckCircle2, Image as ImageIcon, Eye, Search, ArrowUp, ArrowDown,
  UserCheck, Layers, Info, ArrowLeft, ListChecks
} from 'lucide-react';
import { api } from '../../api/client';
import { ProtectedImage, viewProtectedFile } from '../../utils/fileClient';
import {
  PageHeader, Card, CardHeader, CardBody, CardFooter, StatCard, Button, IconButton, Badge,
  EmptyState, SkeletonRows, Callout, DescriptionList, SectionLabel, Toolbar, Field,
  Table, THead, TH, TR, TD, FIELD, buttonClass, cn,
  RowActions, FormSection, Meter, TickMeter, CHART, notify
} from '../../components/ui';

/* ------------------------------------------------------------------ */
/* Presentation helpers                                                */
/* ------------------------------------------------------------------ */

const TEXTAREA = cn(FIELD.textarea, 'resize-y');
const SELECT = FIELD.select;
const INPUT = FIELD.input;

// Candidate-supplied links: only http(s), never javascript:/data:/etc.
const safeHttpUrl = (raw) => {
  try {
    const s = String(raw || '').trim();
    if (!s) return null;
    // "linkedin.com/in/x" (no scheme) → https://linkedin.com/in/x
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s.replace(/^\/+/, '')}`);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
};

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
const REQ = <span className="ml-0.5 text-danger-600" aria-hidden="true">*</span>;

const JOB_STATUS_TONE = {
  Active: 'success',
  Draft: 'warning'
};
const JOB_STATUS_DEFAULT = 'neutral';

// Keys must stay in sync with the stage list: any other status counts as "waiting for review".
const APP_STATUS_TONE = {
  Shortlisted: 'brand',
  'Interview Scheduled': 'info',
  Offered: 'success',
  Rejected: 'danger'
};
const APP_STATUS_DEFAULT = 'warning';

const APP_ACTIONS = [
  { status: 'Shortlisted', label: 'Shortlist', icon: UserCheck },
  { status: 'Interview Scheduled', label: 'Interview', icon: Clock },
  { status: 'Offered', label: 'Offer', icon: CheckCircle2 },
  { status: 'Rejected', label: 'Reject', icon: X, danger: true }
];

const TOGGLE_TONE = {
  success: 'border-success-200 bg-success-50 text-success-700 hover:bg-success-200/40',
  warning: 'border-warning-200 bg-warning-50 text-warning-700 hover:bg-warning-200/40',
  neutral: 'border-line bg-subtle text-ink-2 hover:bg-muted'
};
const TOGGLE_DOT = { success: 'bg-success-600', warning: 'bg-warning-600', neutral: 'bg-ink-4' };

const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500';
// Custom dialogs: bottom sheet on phones, centred card from sm up
const SHEET_OVERLAY = 'fixed inset-0 z-[9999] flex items-end justify-center bg-brand-950/50 sm:items-center sm:p-4';
const SHEET_PANEL = 'shm-sheet glass-strong flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[24px] sm:max-h-[90vh] sm:rounded-card';
// The job dialog is too narrow for FormSection's side title column — stack title above fields
const SHEET_SECTION = 'lg:grid-cols-1! lg:gap-4!';

/** Clickable status badge that toggles a job between Active and Closed. */
function JobStatusToggle({ job, onToggle }) {
  const tone = JOB_STATUS_TONE[job.status] || JOB_STATUS_DEFAULT;
  return (
    <button
      type="button"
      onClick={onToggle}
      title="Click to toggle status"
      aria-label={`Status ${job.status}. Click to toggle.`}
      className={cn('inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium transition-colors max-sm:min-h-8 max-sm:px-2.5', TOGGLE_TONE[tone], FOCUS)}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', TOGGLE_DOT[tone])} aria-hidden="true" />
      {job.status}
    </button>
  );
}

function Kbd({ children }) {
  return <kbd className="rounded-[4px] border border-line bg-subtle px-1 font-mono text-[11px] text-ink-2">{children}</kbd>;
}

export default function AdminCareers() {
  
  // Views: 'postings' (Job Openings) | 'applications' (Candidate Applications) | 'form-config' (Per-Job Form Builder)
  const [activeView, setActiveView] = useState('postings');
  
  const [jobs, setJobs] = useState([]);
  const [, setNestedApplications] = useState([]);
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
  const [, setEditingFieldIdx] = useState(null);

  // New Field Creator State
  const [newField, setNewField] = useState({
    label: '',
    type: 'text',
    required: false,
    options: '',
    allowedFormats: 'pdf, doc, docx',
    maxSizeMB: 10
  });

  // Candidate Applications Filters & State
  useState(null);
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
        notify.success('Job opening updated', jobFormData.title);
      } else {
        await api.post('/careers', jobFormData);
        showMsg('success', 'New job opening created successfully!');
        notify.success('Job opening created', jobFormData.title);
      }
      resetJobForm();
      fetchJobs();
      fetchApplications();
    } catch (err) {
      showMsg('error', err.message || 'Failed to save job posting');
      notify.error('Couldn’t save job opening', err.message);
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
      notify.error('Couldn’t update job status', err.message);
    }
  };

  const handleDeleteJob = async (id, title) => {
    if (!window.confirm(`Are you sure you want to delete the job opening "${title}"? All associated applications will also be removed.`)) return;
    try {
      await api.delete(`/careers/${id}`);
      showMsg('success', 'Job opening deleted successfully.');
      notify.success('Job opening deleted', title);
      fetchJobs();
      fetchApplications();
    } catch (err) {
      showMsg('error', err.message || 'Failed to delete job');
      notify.error('Couldn’t delete job opening', err.message);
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
        { id: 'resume', label: 'Resume / CV', type: 'file', allowedFormats: ['pdf', 'doc', 'docx'], maxSizeMB: 10, required: true },
        { id: 'photo', label: 'Candidate Photo', type: 'image', allowedFormats: ['jpg', 'jpeg', 'png'], maxSizeMB: 5, required: false }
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
      maxSizeMB: 10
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
        : (newField.type === 'image' ? ['jpg', 'jpeg', 'png'] : ['pdf', 'doc', 'docx']);
      fieldObj.maxSizeMB = Math.min(10, parseInt(newField.maxSizeMB) || 10); // server upload limit is 10MB
    }

    setConfiguredFields([...configuredFields, fieldObj]);
    setNewField({
      label: '',
      type: 'text',
      required: false,
      options: '',
      allowedFormats: 'pdf, doc, docx',
      maxSizeMB: 10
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
      notify.success('Application form saved', selectedJobForConfig.title);
      setActiveView('postings');
      fetchJobs();
    } catch (err) {
      showMsg('error', err.message || 'Failed to save form configuration');
      notify.error('Couldn’t save application form', err.message);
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
      notify.error('Couldn’t update candidate', err.message);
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

  const tabBar = (
    <div className="flex max-w-full flex-wrap gap-0.5 rounded-control bg-muted p-0.5 sm:self-start" role="tablist" aria-label="Careers views">
      {tabs.map((t) => {
        const on = activeView === t.key;
        const TabIcon = t.icon;
        return (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => setActiveView(t.key)}
            className={cn(
              'inline-flex h-11 min-w-0 cursor-pointer items-center gap-2 rounded-[6px] px-3 text-[13px] font-medium transition-colors duration-150 sm:h-8',
              'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500',
              on ? 'bg-surface text-ink shadow-card' : 'text-ink-3 hover:text-ink'
            )}
          >
            <TabIcon size={14} aria-hidden="true" className="shrink-0" />
            <span className="max-w-[220px] truncate">{t.label}</span>
            {typeof t.count === 'number' && (
              <span className={cn('rounded-full px-1.5 text-[11px] font-semibold tabular-nums', on ? 'bg-brand-50 text-brand-600' : 'bg-surface/70 text-ink-3')}>{t.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );

  const messageTone = message.type === 'error' ? 'danger' : message.type === 'info' ? 'info' : 'success';
  const messageIcon = message.type === 'error' ? AlertCircle : message.type === 'info' ? Info : CheckCircle2;

  return (
    <div className="flex flex-col gap-6">

      <PageHeader
        eyebrow="Recruitment"
        title="Careers"
        description="Create job openings, set up the application form for each job, and review candidates."
        actions={(
          <Button icon={Plus} onClick={handleOpenCreateJob} className="w-full sm:w-auto">
            Create job opening
          </Button>
        )}
        tabs={tabBar}
      />

      {/* ================= Summary ================= */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Recruitment summary">
        <StatCard label="Job openings" value={jobs.length} icon={Briefcase} tone="brand" hint={`${activeJobs} active · ${draftJobs} draft · ${jobs.length - activeJobs - draftJobs} closed`} loading={loading}
          chart={jobs.length > 0 ? (
            <TickMeter ticks={28} height={22} total={jobs.length} unit="openings" restLabel="Closed"
              segments={[{ label: 'Active', value: activeJobs, color: CHART.blue }, { label: 'Draft', value: draftJobs, color: CHART.cyan }]}
              label={`${activeJobs} active, ${draftJobs} draft of ${jobs.length} job openings`} />
          ) : null} />
        <StatCard label="Applications" value={allApplications.length} icon={Users} tone="navy" hint={`${newApps} waiting for review`} loading={loading}
          chart={allApplications.length > 0 ? (
            <TickMeter ticks={28} height={22} total={allApplications.length} unit="candidates" restLabel="Rejected"
              segments={[
                { label: 'Waiting for review', value: newApps, color: CHART.light },
                { label: 'Shortlisted', value: shortlistedApps, color: CHART.cyan },
                { label: 'Interview', value: interviewApps, color: CHART.blue },
                { label: 'Offered', value: offeredApps, color: CHART.charcoal }
              ]}
              label={`Applications by stage: ${newApps} waiting, ${shortlistedApps} shortlisted, ${interviewApps} interview, ${offeredApps} offered`} />
          ) : null} />
        <StatCard label="Shortlisted" value={shortlistedApps} icon={UserCheck} tone="brand" hint={`${interviewApps} interview scheduled`} loading={loading}
          chart={allApplications.length > 0 ? <Meter value={shortlistedApps} max={allApplications.length} tone="brand" label="Shortlisted share of applications" /> : null} />
        <StatCard label="Offered" value={offeredApps} icon={CheckCircle2} tone="success" hint="Candidates with an offer" loading={loading}
          chart={allApplications.length > 0 ? <Meter value={offeredApps} max={allApplications.length} tone="success" label="Offered share of applications" /> : null} />
      </section>

      {message.text && (
        <Callout tone={messageTone} icon={messageIcon}>{message.text}</Callout>
      )}

      {/* ================= 1. Job openings ================= */}
      {activeView === 'postings' && (
        <Card>
          <CardHeader
            icon={Briefcase}
            title="Job openings"
            description="Click a status to toggle it between Active and Closed."
            badge={!loading ? <Badge tone="neutral" size="xs">{jobs.length}</Badge> : null}
          />
          {loading ? (
            <div className="p-5"><SkeletonRows rows={3} /></div>
          ) : jobs.length === 0 ? (
            <EmptyState
              icon={Briefcase}
              title="No job openings yet"
              description="Create a job opening to start receiving applications."
              action={<Button icon={Plus} onClick={handleOpenCreateJob}>Create job opening</Button>}
            />
          ) : (
            <>
              {/* Desktop table */}
              <div className="hidden lg:block">
                <Table scroll caption="Job openings">
                  <THead>
                    <tr>
                      <TH>Role</TH>
                      <TH>Location</TH>
                      <TH>Experience</TH>
                      <TH numeric>Applicants</TH>
                      <TH>Status</TH>
                      <TH className="text-right"><span className="sr-only">Actions</span></TH>
                    </tr>
                  </THead>
                  <tbody>
                    {jobs.map((job) => (
                      <TR key={job.id}>
                        <TD className="max-w-[420px]">
                          <div className="flex flex-wrap items-center gap-2">
                            <h2 className="break-words font-medium text-ink">{job.title}</h2>
                            <Badge tone="neutral" size="xs">{job.department}</Badge>
                          </div>
                          <p className="mt-0.5 truncate text-xs text-ink-3" title={job.description}>{job.description}</p>
                        </TD>
                        <TD>
                          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                            <MapPin size={13} className="shrink-0 text-ink-4" aria-hidden="true" />
                            {job.location} <span className="text-ink-3">({job.work_mode || 'Hybrid'})</span>
                          </span>
                        </TD>
                        <TD className="whitespace-nowrap">{job.experience}</TD>
                        <TD numeric>
                          <span className="font-medium text-ink">{job.applicants_count || 0}</span>
                          <span className="sr-only"> {job.applicants_count === 1 ? 'Applicant' : 'Applicants'}</span>
                        </TD>
                        <TD><JobStatusToggle job={job} onToggle={() => handleToggleJobStatus(job)} /></TD>
                        <TD className="text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              variant="secondary"
                              size="sm"
                              icon={Sliders}
                              onClick={() => handleOpenFormBuilder(job)}
                              title="Configure Application Form for this Job"
                            >
                              Form
                            </Button>
                            <RowActions>
                              <IconButton icon={Edit2} label={`Edit ${job.title}`} size="sm" onClick={() => handleOpenEditJob(job)} title="Edit Job" />
                              <IconButton icon={Trash2} label={`Delete ${job.title}`} size="sm" onClick={() => handleDeleteJob(job.id, job.title)} title="Delete Job" className="hover:bg-danger-50 hover:text-danger-700" />
                            </RowActions>
                          </div>
                        </TD>
                      </TR>
                    ))}
                  </tbody>
                </Table>
              </div>

              {/* Mobile / tablet rows */}
              <ul className="divide-y divide-line lg:hidden">
                {jobs.map((job) => (
                  <li key={job.id} className="space-y-3 px-5 py-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h2 className="break-words text-sm font-semibold text-ink">{job.title}</h2>
                        <div className="mt-1"><Badge tone="neutral" size="xs">{job.department}</Badge></div>
                      </div>
                      <JobStatusToggle job={job} onToggle={() => handleToggleJobStatus(job)} />
                    </div>
                    <p className="line-clamp-2 text-[13px] leading-5 text-ink-3">{job.description}</p>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-ink-2">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <MapPin size={13} className="shrink-0 text-ink-4" aria-hidden="true" />
                        <span className="truncate">{job.location} ({job.work_mode || 'Hybrid'})</span>
                      </span>
                      <span className="flex items-center gap-1.5">
                        <Clock size={13} className="text-ink-4" aria-hidden="true" />{job.experience}
                      </span>
                      <span className="flex items-center gap-1.5">
                        <Users size={13} className="text-ink-4" aria-hidden="true" />
                        <span className="tabular-nums">{job.applicants_count || 0}</span> {job.applicants_count === 1 ? 'Applicant' : 'Applicants'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 max-sm:[&>*]:h-11 max-sm:[&>*:not(:first-child)]:w-11">
                      <Button
                        variant="secondary"
                        size="sm"
                        icon={Sliders}
                        onClick={() => handleOpenFormBuilder(job)}
                        title="Configure Application Form for this Job"
                      >
                        Form
                      </Button>
                      <IconButton icon={Edit2} label={`Edit ${job.title}`} size="sm" variant="secondary" onClick={() => handleOpenEditJob(job)} title="Edit Job" />
                      <IconButton icon={Trash2} label={`Delete ${job.title}`} size="sm" variant="secondary" onClick={() => handleDeleteJob(job.id, job.title)} title="Delete Job" className="hover:border-danger-200 hover:bg-danger-50 hover:text-danger-700" />
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      )}

      {/* ================= 2. Application form builder ================= */}
      {activeView === 'form-config' && selectedJobForConfig && (
        <Card>
          <CardHeader
            icon={Sliders}
            title="Application form"
            badge={<span className="rounded-[4px] border border-line bg-subtle px-1.5 py-px font-mono text-[11px] text-ink-3">Job ID #{selectedJobForConfig.id}</span>}
            description={(
              <>For <span className="font-medium text-ink">{selectedJobForConfig.title}</span> ({selectedJobForConfig.department}). Each job keeps its own form.</>
            )}
            actions={(
              <>
                <Button variant="secondary" icon={ArrowLeft} onClick={() => setActiveView('postings')}>
                  Back to jobs
                </Button>
                <Button onClick={handleSaveFormConfig} disabled={actionLoading} icon={actionLoading ? Loader2 : Save} className={actionLoading ? '[&>svg]:animate-spin' : ''}>
                  Save form
                </Button>
              </>
            )}
          />

          <CardBody className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
            {/* Configured fields */}
            <div className="min-w-0">
              <SectionLabel
                className="mb-3"
                action={<span className="text-xs text-ink-3">Use the arrows to reorder.</span>}
              >
                <span className="inline-flex items-center gap-2"><ListChecks size={14} className="text-brand-500" aria-hidden="true" /> Fields ({configuredFields.length})</span>
              </SectionLabel>

              {configuredFields.length === 0 ? (
                <div className="rounded-lg border border-dashed border-line-strong bg-subtle">
                  <EmptyState icon={Layers} title="No fields yet" description="Add fields using the panel on the right." compact />
                </div>
              ) : (
                <ol className="divide-y divide-line overflow-hidden rounded-lg border border-line">
                  {configuredFields.map((field, idx) => (
                    <li key={field.id || idx} className="flex flex-col gap-3 bg-surface px-4 py-3 transition-colors hover:bg-subtle/70 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex min-w-0 items-start gap-3">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-muted font-mono text-[11px] font-semibold text-ink-2">{idx + 1}</span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-medium text-ink">{field.label}</span>
                            <span className="rounded-[4px] border border-line bg-subtle px-1.5 py-px font-mono text-[11px] text-ink-3">{field.type}</span>
                          </div>
                          {field.options && (
                            <span className="mt-0.5 block text-xs text-ink-3">
                              Options: {Array.isArray(field.options) ? field.options.join(', ') : field.options}
                            </span>
                          )}
                          {field.allowedFormats && (
                            <span className="mt-0.5 block text-xs text-ink-3">
                              Formats: {Array.isArray(field.allowedFormats) ? field.allowedFormats.join(', ') : field.allowedFormats} (Max {field.maxSizeMB || 10}MB)
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1 self-end sm:self-center">
                        <button
                          type="button"
                          onClick={() => handleToggleFieldRequired(idx)}
                          title="Click to toggle Required/Optional"
                          aria-pressed={Boolean(field.required)}
                          className={cn(
                            'mr-1 inline-flex h-7 max-sm:h-9 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors',
                            FOCUS,
                            field.required ? 'border-brand-100 bg-brand-50 text-brand-600 hover:bg-brand-100' : 'border-line bg-subtle text-ink-3 hover:bg-muted'
                          )}
                        >
                          <span className={cn('h-1.5 w-1.5 rounded-full', field.required ? 'bg-brand-500' : 'bg-ink-4')} aria-hidden="true" />
                          {field.required ? 'Required' : 'Optional'}
                        </button>
                        <IconButton icon={ArrowUp} label={`Move ${field.label} up`} size="sm" onClick={() => handleMoveField(idx, -1)} disabled={idx === 0} title="Move Up" />
                        <IconButton icon={ArrowDown} label={`Move ${field.label} down`} size="sm" onClick={() => handleMoveField(idx, 1)} disabled={idx === configuredFields.length - 1} title="Move Down" />
                        <IconButton icon={Trash2} label={`Remove ${field.label}`} size="sm" onClick={() => handleRemoveField(idx)} title="Remove Field" className="hover:bg-danger-50 hover:text-danger-700" />
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>

            {/* Add field */}
            <div className="h-fit rounded-lg border border-line bg-subtle p-4">
              <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-ink"><Plus size={15} className="text-brand-500" aria-hidden="true" /> Add a field</h3>
              <p className="mt-0.5 text-xs text-ink-3">Questions, choices or file uploads for this job only.</p>

              <div className="mt-4 space-y-4">
                <Field label="Field label" required htmlFor="nf-label">
                  <input id="nf-label" type="text" value={newField.label} onChange={(e) => setNewField({ ...newField, label: e.target.value })} placeholder="e.g. Years of React Experience" className={INPUT} />
                </Field>
                <Field label="Input type" required htmlFor="nf-type">
                  <select id="nf-type" value={newField.type} onChange={(e) => setNewField({ ...newField, type: e.target.value })} className={SELECT}>
                    {FIELD_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </Field>

                {['select', 'radio', 'checkbox'].includes(newField.type) && (
                  <Field label="Options (comma-separated)" htmlFor="nf-options">
                    <input id="nf-options" type="text" value={newField.options} onChange={(e) => setNewField({ ...newField, options: e.target.value })} placeholder="e.g. Immediate, 15 Days, 30 Days, 60+ Days" className={INPUT} />
                  </Field>
                )}

                {['file', 'image', 'document'].includes(newField.type) && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Field label="Allowed formats" htmlFor="nf-formats">
                      <input id="nf-formats" type="text" value={newField.allowedFormats} onChange={(e) => setNewField({ ...newField, allowedFormats: e.target.value })} placeholder="e.g. pdf, doc, docx" className={cn(INPUT, 'font-mono')} />
                    </Field>
                    <Field label="Max size (MB)" htmlFor="nf-size">
                      <input id="nf-size" type="number" value={newField.maxSizeMB} onChange={(e) => setNewField({ ...newField, maxSizeMB: e.target.value })} className={cn(INPUT, 'tabular-nums')} />
                    </Field>
                  </div>
                )}

                <label htmlFor="nf-required" className="flex cursor-pointer items-center gap-2 text-[13px] font-medium text-ink-2">
                  <input id="nf-required" type="checkbox" checked={newField.required} onChange={(e) => setNewField({ ...newField, required: e.target.checked })} className="h-4 w-4 cursor-pointer rounded border-line-strong accent-brand-500" />
                  Required
                </label>

                <Button variant="secondary" icon={Plus} onClick={handleAddFieldToSchema} className="w-full">
                  Add field
                </Button>
              </div>
            </div>
          </CardBody>

          <CardFooter className="flex-col-reverse items-stretch bg-subtle sm:flex-row sm:items-center sm:justify-end">
            <Button variant="secondary" onClick={() => setActiveView('postings')}>Cancel</Button>
            <Button onClick={handleSaveFormConfig} disabled={actionLoading} icon={actionLoading ? Loader2 : Save} className={cn('min-w-0', actionLoading && '[&>svg]:animate-spin')}>
              <span className="min-w-0 truncate">Save form for "{selectedJobForConfig.title}"</span>
            </Button>
          </CardFooter>
        </Card>
      )}

      {/* ================= 3. Applications ================= */}
      {activeView === 'applications' && (
        <Card>
          <CardHeader
            icon={Users}
            title="Applications"
            description={`Showing ${filteredApplications.length} of ${allApplications.length}`}
          />
          <Toolbar className="flex-col items-stretch sm:flex-row sm:items-center sm:justify-between">
            <label className="relative block w-full sm:max-w-sm">
              <span className="sr-only">Search applications</span>
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-4" aria-hidden="true" />
              <input type="search" value={appSearch} onChange={(e) => setAppSearch(e.target.value)} placeholder="Search candidate, email or job…" className={cn(INPUT, 'pl-9 max-sm:h-11')} />
            </label>
            <div className="grid grid-cols-2 gap-2 sm:flex">
              <label className="block">
                <span className="sr-only">Filter by job</span>
                <select value={selectedJobFilter} onChange={(e) => setSelectedJobFilter(e.target.value)} className={cn(SELECT, 'max-sm:h-11 sm:w-52')}>
                  <option value="all">All job openings</option>
                  {jobs.map((j) => (
                    <option key={j.id} value={j.id}>{j.title}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="sr-only">Filter by stage</span>
                <select value={selectedStatusFilter} onChange={(e) => setSelectedStatusFilter(e.target.value)} className={cn(SELECT, 'max-sm:h-11 sm:w-48')}>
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
          </Toolbar>

          {filteredApplications.length === 0 ? (
            <EmptyState icon={Users} title="No applications" description="When candidates apply for open roles, their applications and documents appear here." />
          ) : (
            <ul className="divide-y divide-line">
              {filteredApplications.map((app) => {
                let customObj = {};
                try {
                  customObj = typeof app.custom_responses === 'string' ? JSON.parse(app.custom_responses) : (app.custom_responses || {});
                } catch {
                  customObj = {};
                }

                return (
                  <li key={app.id}>
                    <article>
                      {/* Candidate header */}
                      <div className="flex flex-col gap-4 px-5 pb-3 pt-4 lg:flex-row lg:items-start lg:justify-between">
                        <div className="flex min-w-0 items-start gap-3">
                          {app.photo_url ? (
                            <button
                              type="button"
                              onClick={() => setPreviewPhotoUrl(app.photo_url)}
                              aria-label={`Preview photo of ${app.candidate_name}`}
                              className={cn('group relative h-11 w-11 shrink-0 cursor-pointer overflow-hidden rounded-full ring-1 ring-line', FOCUS)}
                            >
                              <ProtectedImage src={app.photo_url} alt={app.candidate_name} className="h-full w-full object-cover" />
                              <span className="absolute inset-0 flex items-center justify-center bg-brand-950/45 text-white opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true">
                                <Eye size={15} />
                              </span>
                            </button>
                          ) : (
                            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-600 ring-1 ring-inset ring-brand-100" title="No Photo">
                              {app.candidate_name?.charAt(0) || 'U'}
                              <span className="sr-only">No photo</span>
                            </span>
                          )}

                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="max-w-full truncate font-display text-[15px] font-semibold text-ink">{app.candidate_name}</h3>
                              <Badge tone={APP_STATUS_TONE[app.status] || APP_STATUS_DEFAULT} dot>{app.status}</Badge>
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] text-ink-3">
                              <span className="break-words font-medium text-ink-2">{app.job_title}</span>
                              <span aria-hidden="true">·</span>
                              <span className="break-all">{app.email}</span>
                              {app.phone && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="tabular-nums">{app.phone}</span>
                                </>
                              )}
                            </div>
                            {app.referred_by_name && (
                              <Badge tone="brand" className="mt-2 max-w-full">
                                <span className="truncate">
                                  Referred by {app.referred_by_name}{app.referred_by_employee_id ? ` (${app.referred_by_employee_id})` : ''}{app.referral_relationship ? ` · ${app.referral_relationship}` : ''}
                                </span>
                              </Badge>
                            )}
                          </div>
                        </div>

                        {/* Documents */}
                        <div className="flex flex-wrap items-center gap-2">
                          {app.resume_url ? (
                            <Button
                              variant="secondary"
                              size="sm"
                              icon={FileText}
                              iconRight={ExternalLink}
                              onClick={() => viewProtectedFile(app.resume_url, `${app.candidate_name}_Resume`)}
                            >
                              View resume
                            </Button>
                          ) : (
                            <span className="inline-flex h-8 items-center gap-1.5 rounded-control border border-dashed border-line-strong px-3 text-[13px] text-ink-3">
                              <FileText size={14} aria-hidden="true" /> No resume uploaded
                            </span>
                          )}

                          {app.photo_url ? (
                            <Button variant="secondary" size="sm" icon={ImageIcon} onClick={() => setPreviewPhotoUrl(app.photo_url)}>
                              View photo
                            </Button>
                          ) : (
                            <span className="inline-flex h-8 items-center gap-1.5 rounded-control border border-dashed border-line-strong px-3 text-[13px] text-ink-3">
                              <ImageIcon size={14} aria-hidden="true" /> No photo uploaded
                            </span>
                          )}

                          {safeHttpUrl(app.portfolio_url) && (
                            <a
                              href={safeHttpUrl(app.portfolio_url)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={buttonClass({ variant: 'secondary', size: 'sm' })}
                            >
                              <Globe size={14} aria-hidden="true" /> Portfolio <ExternalLink size={12} aria-hidden="true" />
                            </a>
                          )}
                        </div>
                      </div>

                      <div className="space-y-3 px-5 pb-4 lg:pl-[76px]">
                        <DescriptionList
                          columns={3}
                          className="rounded-lg border border-line bg-subtle px-4 py-3"
                          items={[
                            { label: 'Total experience', value: app.experience_years || 'Not specified' },
                            { label: 'Current company', value: app.current_company || 'Not specified' },
                            { label: 'Applied on', value: <span className="tabular-nums">{`${new Date(app.created_at).toLocaleDateString()} at ${new Date(app.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}</span> }
                          ]}
                        />

                        {Object.keys(customObj).length > 0 && (
                          <div className="rounded-lg border border-line px-4 py-3">
                            <SectionLabel>Form responses</SectionLabel>
                            <dl className="mt-2.5 grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
                              {Object.entries(customObj).map(([k, v]) => (
                                <div key={k} className="min-w-0">
                                  <dt className="text-xs font-medium capitalize text-ink-3">{k.replace(/_/g, ' ')}</dt>
                                  <dd className="mt-0.5 break-words text-[13px] font-medium text-ink">{String(v)}</dd>
                                </div>
                              ))}
                            </dl>
                          </div>
                        )}

                        {app.cover_note && (
                          <blockquote className="rounded-r-lg border-l-2 border-brand-500 bg-subtle px-4 py-2.5 text-[13px] italic leading-6 text-ink-2">
                            "{app.cover_note}"
                          </blockquote>
                        )}

                        {app.referral_note && (
                          <div className="rounded-lg border border-line bg-subtle px-4 py-3">
                            <SectionLabel>Referral note</SectionLabel>
                            <p className="mt-1.5 whitespace-pre-line text-[13px] leading-6 text-ink-2">{app.referral_note}</p>
                          </div>
                        )}
                      </div>

                      {/* Actions */}
                      <div className="flex flex-col gap-3 border-t border-line bg-subtle px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                        <span className="break-all font-mono text-xs text-ink-3">
                          Application ID: #{app.id} · Job ID: #{app.job_id}
                        </span>
                        <div className="grid grid-cols-2 gap-1.5 sm:flex" role="group" aria-label={`Move ${app.candidate_name} to stage`}>
                          {APP_ACTIONS.map((a) => {
                            const current = app.status === a.status;
                            return (
                              <Button
                                key={a.status}
                                size="sm"
                                icon={a.icon}
                                variant={a.danger ? 'danger-soft' : current ? 'primary' : 'secondary'}
                                onClick={() => handleUpdateApplicantStatus(app.id, a.status)}
                                aria-pressed={current}
                                className={cn('max-sm:h-11', a.danger && current && 'ring-2 ring-danger-200')}
                              >
                                {a.label}
                              </Button>
                            );
                          })}
                        </div>
                      </div>
                    </article>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      )}

      {/* ================= Create / edit job ================= */}
      {showJobModal && createPortal(
        <div className={SHEET_OVERLAY} onMouseDown={(e) => { if (e.target === e.currentTarget && !actionLoading) resetJobForm(); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="job-modal-title" className={cn(SHEET_PANEL, 'sm:max-w-3xl')}>
            <span className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-line-strong sm:hidden" aria-hidden="true" />
            <div className="flex shrink-0 items-start justify-between gap-4 border-b border-line px-5 py-4">
              <div className="flex min-w-0 items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-500" aria-hidden="true">
                  {editingJobId ? <Edit2 size={18} /> : <Briefcase size={18} />}
                </span>
                <div className="min-w-0">
                  <h2 id="job-modal-title" className="truncate font-display text-base font-semibold leading-6 text-ink">{editingJobId ? 'Edit job opening' : 'Create job opening'}</h2>
                  <p className="truncate text-[13px] leading-5 text-ink-3">Details candidates see on the careers page.</p>
                </div>
              </div>
              <IconButton icon={X} label="Close" size="sm" onClick={resetJobForm} disabled={actionLoading} />
            </div>

            <form onSubmit={handleSaveJob} className="flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5">
                {/* Role */}
                <FormSection title="Role" description="Title, team and where the work happens." icon={Briefcase} columns={1} className={SHEET_SECTION}>
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                    <Field label="Job title" required htmlFor="job-title" className="md:col-span-2">
                      <input id="job-title" type="text" required autoFocus value={jobFormData.title} onChange={(e) => setJobFormData({ ...jobFormData, title: e.target.value })} placeholder="e.g. Senior Full Stack Developer" className={INPUT} />
                    </Field>
                    <Field label="Department" htmlFor="job-dept">
                      <select id="job-dept" value={jobFormData.department} onChange={(e) => setJobFormData({ ...jobFormData, department: e.target.value })} className={SELECT}>
                        <option value="Engineering">Engineering</option>
                        <option value="AI Research">AI Research</option>
                        <option value="Product & Design">Product & Design</option>
                        <option value="Human Resources">Human Resources</option>
                        <option value="Sales & Marketing">Sales & Marketing</option>
                        <option value="Finance & Legal">Finance & Legal</option>
                      </select>
                    </Field>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <Field label="Location" htmlFor="job-location">
                      <input id="job-location" type="text" value={jobFormData.location} onChange={(e) => setJobFormData({ ...jobFormData, location: e.target.value })} placeholder="Bangalore, India" className={INPUT} />
                    </Field>
                    <Field label="Work mode" htmlFor="job-mode">
                      <select id="job-mode" value={jobFormData.workMode} onChange={(e) => setJobFormData({ ...jobFormData, workMode: e.target.value })} className={SELECT}>
                        <option value="Hybrid">Hybrid</option>
                        <option value="Onsite">Onsite</option>
                        <option value="Remote">Remote</option>
                      </select>
                    </Field>
                    <Field label="Employment type" htmlFor="job-type">
                      <select id="job-type" value={jobFormData.type} onChange={(e) => setJobFormData({ ...jobFormData, type: e.target.value })} className={SELECT}>
                        <option value="Full-Time">Full-Time</option>
                        <option value="Part-Time">Part-Time</option>
                        <option value="Contract">Contract</option>
                        <option value="Internship">Internship</option>
                      </select>
                    </Field>
                  </div>
                </FormSection>

                {/* Requirements and status */}
                <FormSection title="Requirements and publishing" description="Experience, pay range and whether candidates can see it yet." icon={Sliders} columns={1} className={SHEET_SECTION}>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <Field label="Experience" htmlFor="job-exp">
                      <select id="job-exp" value={jobFormData.experience || 'Fresher'} onChange={(e) => setJobFormData({ ...jobFormData, experience: e.target.value })} className={SELECT}>
                        {EXPERIENCE_OPTIONS.map((opt) => <option key={opt} value={opt}>{opt === 'Fresher' ? 'Fresher' : opt.replace(' Years', ' years')}</option>)}
                        {jobFormData.experience && !EXPERIENCE_OPTIONS.includes(jobFormData.experience) && (
                          <option value={jobFormData.experience}>{jobFormData.experience} (current)</option>
                        )}
                      </select>
                    </Field>
                    <Field label="Salary / CTC range" htmlFor="job-salary">
                      <input id="job-salary" type="text" value={jobFormData.salaryRange} onChange={(e) => setJobFormData({ ...jobFormData, salaryRange: e.target.value })} placeholder="e.g. 18 - 25 LPA" className={INPUT} />
                    </Field>
                    <Field label="Status" htmlFor="job-status">
                      <select id="job-status" value={jobFormData.status} onChange={(e) => setJobFormData({ ...jobFormData, status: e.target.value })} className={SELECT}>
                        <option value="Active">Active (Published)</option>
                        <option value="Draft">Draft</option>
                        <option value="Closed">Closed</option>
                      </select>
                    </Field>
                  </div>
                </FormSection>

                {/* Description */}
                <FormSection title="Description" description="What candidates read on the careers page." icon={FileText} columns={1} className={SHEET_SECTION}>
                  <div>
                    <div className="flex items-baseline justify-between gap-3">
                      <label htmlFor="job-desc" className={FIELD.label}>Job description {REQ}</label>
                      <span className="text-xs tabular-nums text-ink-3">{jobFormData.description.length}/10000</span>
                    </div>
                    <textarea id="job-desc" rows={3} required maxLength={10000} value={jobFormData.description} onChange={(e) => setJobFormData({ ...jobFormData, description: e.target.value })} placeholder="Overview of the position, mission, and scope..." className={TEXTAREA} />
                  </div>

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <Field label="Key responsibilities" htmlFor="job-resp">
                      <BulletTextarea id="job-resp" rows={4} maxLength={10000} describedBy="job-bullets-hint" value={jobFormData.responsibilities} onChange={(val) => setJobFormData((d) => ({ ...d, responsibilities: val }))} placeholder="• Build and ship product features" className={TEXTAREA} />
                    </Field>
                    <Field label="Required skills" htmlFor="job-skills">
                      <BulletTextarea id="job-skills" rows={4} maxLength={10000} describedBy="job-bullets-hint" value={jobFormData.skillsRequired} onChange={(val) => setJobFormData((d) => ({ ...d, skillsRequired: val }))} placeholder="• React, TypeScript, Node.js" className={TEXTAREA} />
                    </Field>
                    <p id="job-bullets-hint" className="-mt-2 text-xs leading-5 text-ink-3 md:col-span-2">
                      Press <Kbd>Enter</Kbd> for a new point · Enter on an empty point ends the list · <Kbd>Shift</Kbd>+<Kbd>Enter</Kbd> for a line break
                    </p>
                  </div>

                  <Field label="Eligibility and qualifications" htmlFor="job-elig">
                    <textarea id="job-elig" rows={2} value={jobFormData.eligibility} onChange={(e) => setJobFormData({ ...jobFormData, eligibility: e.target.value })} placeholder="• Bachelor's or Master's degree in Computer Science or equivalent..." className={TEXTAREA} />
                  </Field>
                </FormSection>
              </div>

              <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-line bg-subtle px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end [&>*]:max-sm:h-11">
                <Button variant="secondary" onClick={resetJobForm} disabled={actionLoading}>Cancel</Button>
                <Button type="submit" disabled={actionLoading} icon={actionLoading ? Loader2 : Save} className={actionLoading ? '[&>svg]:animate-spin' : ''}>
                  {editingJobId ? 'Update job opening' : 'Publish job opening'}
                </Button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* ================= Photo preview ================= */}
      {previewPhotoUrl && createPortal(
        <div className={SHEET_OVERLAY} onClick={() => setPreviewPhotoUrl(null)}>
          <div role="dialog" aria-modal="true" aria-labelledby="photo-preview-title" className={cn(SHEET_PANEL, 'sm:max-w-md')} onClick={(e) => e.stopPropagation()}>
            <span className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-line-strong sm:hidden" aria-hidden="true" />
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-5 py-4">
              <h2 id="photo-preview-title" className="flex items-center gap-2 font-display text-base font-semibold text-ink">
                <ImageIcon size={16} className="text-brand-500" aria-hidden="true" /> Candidate photo
              </h2>
              <IconButton icon={X} label="Close" size="sm" onClick={() => setPreviewPhotoUrl(null)} />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto bg-subtle p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-center">
              <ProtectedImage
                src={previewPhotoUrl}
                alt="Candidate"
                className="mx-auto max-h-96 rounded-lg border border-line object-contain"
                fallback={<span className="font-mono text-xs text-ink-3">No Image</span>}
              />
            </div>
          </div>
        </div>,
        document.body
      )}

    </div>
  );
}
