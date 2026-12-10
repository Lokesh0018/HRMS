import React, { createElement, useState, useEffect, useMemo, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Upload, Plus, Trash2, AlertTriangle, Mail, Copy, Check,
  FileText, Users, Clock, CheckCircle2, Search, UserPlus, X, Eye, EyeOff, KeyRound,
  ShieldCheck, ArrowRight, Paperclip, RefreshCw, RotateCcw
} from 'lucide-react';
import { api } from '../../api/client';
import { ProtectedAvatar } from '../../utils/fileClient';
import { useAuth } from '../../context/AuthContext';
import {
  PageHeader, Card, CardHeader, CardFooter, Button, IconButton, Badge, EmptyState, Skeleton, SkeletonRows, Callout, Toolbar, FIELD, cn,
  StatCard, Meter, StickyActions, notify
} from '../../components/ui';

/* ------------------------------------------------------------------ */
/* Upload rules (mirror server: services/fileSecurityService.js ALLOWED_SPECS — onboarding allows pdf/doc/docx/jpg/png) */
/* ------------------------------------------------------------------ */

const MAX_BYTES = 10 * 1024 * 1024;       // PDF / Word
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;  // JPG / PNG
const MAX_FILES = 20;
const IMAGE_EXT = ['.png', '.jpg', '.jpeg'];
const ALLOWED_EXT = ['.pdf', '.doc', '.docx', ...IMAGE_EXT];
const ACCEPT = ALLOWED_EXT.join(',');

const DEFAULT_SLOTS = [
  { id: 1, name: 'Signed Offer Letter', optional: false },
  { id: 2, name: 'Aadhaar Card / Driving License', optional: false },
  { id: 3, name: 'PAN Card', optional: false },
  { id: 4, name: '10th Certificate', optional: false },
  { id: 5, name: 'Bank Passbook', optional: false },
  { id: 6, name: 'Inter / Diploma', optional: true },
  { id: 7, name: 'Provisional Certificate', optional: true },
  { id: 8, name: 'Original Degree', optional: true }
].map((s) => ({ ...s, file: null, error: '' }));

const fmtSize = (b) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const extOf = (name = '') => (name.toLowerCase().match(/\.[^.]+$/)?.[0] || '');
const isPending = (e) => e.status === 'Pending' || e.status === 'Registered';

// Role -> Badge tone (SHM brand family; navy for HR)
const ROLE_TONE = { Staff: 'brand', Intern: 'info', Accountant: 'neutral', HR: 'navy' };

function Avatar({ emp, size = 'h-9 w-9' }) {
  return (
    <span className={cn(size, 'flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-50 text-xs font-semibold text-brand-600 ring-1 ring-inset ring-brand-100')}>
      <ProtectedAvatar src={emp.avatar_url} alt={emp.full_name} fallback={(emp.full_name || 'E').charAt(0).toUpperCase()} className="h-full w-full rounded-full object-cover" />
    </span>
  );
}

function CopyField({ label, value, mono = true, secret = false }) {
  const [copied, setCopied] = useState(false);
  const [shown, setShown] = useState(!secret);
  return (
    <div className="min-w-0 rounded-lg border border-line bg-subtle px-3 py-2.5">
      <p className="text-xs font-medium text-ink-3">{label}</p>
      <div className="mt-1 flex items-center gap-1.5">
        <span className={cn('min-w-0 flex-1 truncate text-sm font-semibold text-ink', mono && 'font-mono tracking-wide')}>
          {shown ? value : '•'.repeat(Math.min(12, String(value || '').length || 8))}
        </span>
        {secret && (
          <button type="button" onClick={() => setShown((s) => !s)} aria-label={shown ? `Hide ${label}` : `Show ${label}`} className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-ink-3 max-sm:h-9 max-sm:w-9 transition-colors hover:bg-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-brand-500">
            {shown ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
          </button>
        )}
        <button
          type="button"
          onClick={() => { navigator.clipboard?.writeText(String(value)); setCopied(true); setTimeout(() => setCopied(false), 2000); }}
          aria-label={copied ? `${label} copied` : `Copy ${label}`}
          className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-ink-3 max-sm:h-9 max-sm:w-9 transition-colors hover:bg-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-brand-500"
        >
          {copied ? <Check size={14} className="text-success-600" aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
        </button>
      </div>
    </div>
  );
}

/* One document slot: editable title + click/drag-and-drop file area */
function DocSlot({ slot, onRename, onFile, onRemove, removable }) {
  const inputRef = useRef(null);
  const [drag, setDrag] = useState(false);
  const has = Boolean(slot.file);
  const missing = !slot.optional && !has;

  const pick = (file) => { if (file) onFile(slot.id, file); };

  return (
    <div className={cn('group flex flex-col rounded-lg border bg-surface p-3 transition-colors', slot.error ? 'border-danger-200' : has ? 'border-success-200' : 'border-line hover:border-line-strong')}>
      <div className="flex items-center gap-2">
        <label htmlFor={`slot-name-${slot.id}`} className="sr-only">Document title</label>
        <input
          id={`slot-name-${slot.id}`}
          type="text"
          value={slot.name}
          onChange={(e) => onRename(slot.id, e.target.value)}
          placeholder="Document title"
          className="h-8 min-w-0 flex-1 rounded-md border border-transparent max-sm:h-10 bg-transparent px-1.5 text-sm font-semibold text-ink outline-none transition-colors placeholder:font-normal placeholder:text-ink-4 hover:border-line focus:border-brand-400 focus:bg-surface focus:ring-4 focus:ring-brand-500/12"
        />
        <Badge tone={slot.optional ? 'neutral' : 'danger'} size="xs">
          {slot.optional ? 'Optional' : 'Required'}
        </Badge>
        {removable && (
          <button type="button" onClick={() => onRemove(slot.id)} aria-label={`Remove ${slot.name || 'document'} slot`} title="Remove slot" className="flex h-8 w-8 shrink-0 max-sm:h-10 max-sm:w-10 cursor-pointer items-center justify-center rounded-md text-ink-4 transition-colors hover:bg-danger-50 hover:text-danger-600 focus-visible:outline-2 focus-visible:outline-brand-500">
            <Trash2 size={14} aria-hidden="true" />
          </button>
        )}
      </div>

      <input ref={inputRef} type="file" accept={ACCEPT} className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />

      {has ? (
        <div className="mt-2 flex items-center gap-2.5 rounded-lg border border-success-200 bg-success-50 px-2.5 py-2">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-surface text-success-700 ring-1 ring-inset ring-success-200"><FileText size={15} aria-hidden="true" /></span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-medium text-ink" title={slot.file.name}>{slot.file.name}</p>
            <p className="text-xs text-ink-3">{fmtSize(slot.file.size)} · {extOf(slot.file.name).slice(1).toUpperCase()}</p>
          </div>
          <button type="button" onClick={() => inputRef.current?.click()} className="h-8 shrink-0 cursor-pointer rounded-md px-2 text-xs font-semibold text-brand-600 max-sm:h-9 max-sm:px-2.5 transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-brand-500">Replace</button>
          <button type="button" onClick={() => onFile(slot.id, null)} aria-label="Remove file" className="flex h-8 w-8 shrink-0 max-sm:h-9 max-sm:w-9 cursor-pointer items-center justify-center rounded-md text-ink-3 transition-colors hover:bg-surface hover:text-danger-600 focus-visible:outline-2 focus-visible:outline-brand-500"><X size={14} aria-hidden="true" /></button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files?.[0]); }}
          aria-label={`Upload ${slot.name || 'document'}`}
          className={cn(
            'mt-2 flex h-[52px] cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-brand-500',
            drag ? 'border-brand-500 bg-brand-50 text-brand-600' : missing ? 'border-line-strong bg-subtle text-ink-3 hover:border-brand-300 hover:bg-brand-50/50' : 'border-line bg-subtle text-ink-3 hover:border-line-strong'
          )}
        >
          <Upload size={15} aria-hidden="true" />
          <span><strong className="font-semibold text-brand-600">Choose file</strong> or drag it here</span>
        </button>
      )}
      {slot.error && <p role="alert" className={FIELD.error}>{slot.error}</p>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function OnboardEmployee() {
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  // HR hires can be onboarded by Admin only (server enforces the same role rules)
  const onboardableRoles = user?.role === 'Admin' ? ['Staff', 'Intern', 'Accountant', 'HR'] : ['Staff', 'Intern', 'Accountant'];
  const [activeTab, setActiveTab] = useState('pending'); // 'pending' | 'onboarded'

  const [allEmployees, setAllEmployees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [onboardResult, setOnboardResult] = useState(null);
  const [query, setQuery] = useState('');
  const [docSlots, setDocSlots] = useState(DEFAULT_SLOTS);

  useEffect(() => {
    fetchEmployees();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fetchEmployees = async () => {
    setLoading(true);
    try {
      const data = await api.get('/employees?tab=active');
      const list = (data.employees || []).filter((e) => onboardableRoles.includes(e.role));
      setAllEmployees(list);

      const pendingList = list.filter(isPending);
      const targetEmpId = searchParams.get('empId');
      if (targetEmpId && pendingList.some((e) => e.id === targetEmpId)) {
        setSelectedUserId(targetEmpId);
        setActiveTab('pending');
      } else {
        setSelectedUserId((cur) => (pendingList.some((e) => e.id === cur) ? cur : pendingList[0]?.id || ''));
      }
    } catch (err) {
      console.error('Error fetching employees:', err);
      setFeedback({ type: 'error', text: 'Couldn’t load candidates. Please refresh.' });
    } finally {
      setLoading(false);
    }
  };

  const pendingEmployees = useMemo(() => allEmployees.filter(isPending), [allEmployees]);
  const onboardedEmployees = useMemo(() => allEmployees.filter((e) => e.status === 'Active' || e.status === 'Onboarded'), [allEmployees]);
  const selected = pendingEmployees.find((e) => e.id === selectedUserId);

  const q = query.trim().toLowerCase();
  const matches = (e) => !q || [e.full_name, e.email, e.designation, e.employee_id].some((v) => v?.toLowerCase().includes(q));
  const visiblePending = pendingEmployees.filter(matches);
  const visibleOnboarded = onboardedEmployees.filter(matches);

  // ---------- Document slots ----------
  const required = docSlots.filter((s) => !s.optional);
  const requiredDone = required.filter((s) => s.file).length;
  const attached = docSlots.filter((s) => s.file).length;
  const progress = required.length ? Math.round((requiredDone / required.length) * 100) : 100;
  const ready = Boolean(selected) && requiredDone === required.length && !docSlots.some((s) => s.error);

  const patchSlot = (id, patch) => setDocSlots((list) => list.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  const handleRename = (id, name) => patchSlot(id, { name });
  const handleRemoveSlot = (id) => setDocSlots((list) => list.filter((s) => s.id !== id));
  // Standard slots that were deleted can be put back (keeps their Required/Optional flag)
  const removedDefaults = DEFAULT_SLOTS.filter((d) => !docSlots.some((s) => s.id === d.id));
  const removedRequired = removedDefaults.filter((d) => !d.optional);
  const handleRestoreSlots = () => setDocSlots((list) => {
    const current = new Map(list.map((s) => [s.id, s]));
    const restored = DEFAULT_SLOTS.map((d) => current.get(d.id) || { ...d, file: null, error: '' });
    return [...restored, ...list.filter((s) => !DEFAULT_SLOTS.some((d) => d.id === s.id))];
  });
  const handleAddSlot = () => setDocSlots((list) => [...list, { id: Date.now(), name: '', file: null, optional: true, custom: true, error: '' }]);
  const handleFile = (id, file) => {
    setFeedback({ type: '', text: '' });
    if (!file) { patchSlot(id, { file: null, error: '' }); return; }
    const ext = extOf(file.name);
    if (!ALLOWED_EXT.includes(ext)) { patchSlot(id, { file: null, error: `${ext || 'This file type'} isn’t allowed. Use PDF, Word (DOC/DOCX), JPG or PNG.` }); return; }
    const isImage = IMAGE_EXT.includes(ext);
    const limit = isImage ? MAX_IMAGE_BYTES : MAX_BYTES;
    if (file.size > limit) { patchSlot(id, { file: null, error: `File is ${fmtSize(file.size)} — the limit is ${isImage ? '5 MB for images' : '10 MB'}.` }); return; }
    patchSlot(id, { file, error: '' });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!selected) { setFeedback({ type: 'error', text: 'Pick a pending candidate to onboard.' }); return; }
    const missing = required.filter((s) => !s.file);
    if (missing.length) { setFeedback({ type: 'error', text: `Still needed: ${missing.map((s) => s.name || 'Untitled document').join(', ')}.` }); return; }
    const files = docSlots.filter((s) => s.file);
    if (files.length > MAX_FILES) { setFeedback({ type: 'error', text: `You can attach up to ${MAX_FILES} documents at once.` }); return; }

    setSubmitting(true);
    setFeedback({ type: '', text: '' });
    setOnboardResult(null);
    try {
      const formData = new FormData();
      const docNames = [];
      files.forEach((s) => {
        formData.append('documents', s.file);
        docNames.push(s.name.trim() || s.file.name);
      });
      formData.append('docNames', JSON.stringify(docNames));

      const res = await api.upload(`/employees/onboard/${selected.id}`, formData);
      setOnboardResult({ ...res, fullName: selected.full_name, email: selected.email });
      notify.success(`${selected.full_name} is onboarded`, res?.message || 'Login details were emailed.');
      setFeedback({ type: '', text: '' });
      setDocSlots(DEFAULT_SLOTS);
      fetchEmployees();
      window.scrollTo?.({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setFeedback({ type: 'error', text: err.data?.error || err.message || 'Failed to complete onboarding.' });
      notify.error('Onboarding failed', err.data?.error || err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const tabs = [
    { value: 'pending', label: 'Pending', count: pendingEmployees.length, icon: Clock },
    { value: 'onboarded', label: 'Onboarded', count: onboardedEmployees.length, icon: CheckCircle2 }
  ];

  const searchInput = 'h-9 max-sm:h-11 w-full rounded-control border border-line-strong bg-surface pl-8 pr-3 text-sm text-ink shadow-card outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-ink-4 hover:border-ink-4 focus:border-brand-400 focus:ring-4 focus:ring-brand-500/12';

  return (
    <div className="flex flex-col gap-6">

      {/* ================= Page header ================= */}
      <PageHeader
        eyebrow="Onboarding"
        title="Onboard employees"
        description="Verify documents for new hires and send their portal login in one step."
        actions={
          <Button icon={UserPlus} to="/admin/employees" state={{ openAddEmployee: true }}>Add employee</Button>
        }
        tabs={
          <div role="tablist" aria-label="Onboarding view" className="inline-flex w-fit items-center gap-0.5 rounded-control bg-muted p-0.5">
            {tabs.map((t) => {
              const on = activeTab === t.value;
              return (
                <button
                  key={t.value}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => setActiveTab(t.value)}
                  className={cn(
                    'inline-flex h-10 cursor-pointer items-center gap-1.5 sm:h-8 whitespace-nowrap rounded-[6px] px-3 text-[13px] font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500',
                    on ? 'bg-surface text-ink shadow-card' : 'text-ink-3 hover:text-ink'
                  )}
                >
                  {createElement(t.icon, { size: 14, 'aria-hidden': true, className: on ? (t.value === 'pending' ? 'text-warning-600' : 'text-success-600') : '' })}
                  {t.label}
                  <span className={cn('rounded-full px-1.5 text-[11px] font-semibold tabular-nums', on ? 'bg-brand-50 text-brand-600' : 'bg-surface/70 text-ink-3')}>{t.count}</span>
                </button>
              );
            })}
          </div>
        }
      />

      {/* ================= Summary ================= */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3" aria-label="Onboarding summary">
        <StatCard
          label="Pending onboarding"
          value={pendingEmployees.length}
          icon={Clock}
          tone="warning"
          hint="Waiting for document verification"
          loading={loading && allEmployees.length === 0}
          chart={allEmployees.length > 0 ? <Meter value={pendingEmployees.length} max={allEmployees.length} tone="warning" label="Pending share of active employees" /> : null}
        />
        <StatCard
          label="Onboarded"
          value={onboardedEmployees.length}
          icon={CheckCircle2}
          tone="success"
          hint="Documents verified, login sent"
          loading={loading && allEmployees.length === 0}
          chart={allEmployees.length > 0 ? <Meter value={onboardedEmployees.length} max={allEmployees.length} tone="success" label="Onboarded share of active employees" /> : null}
        />
        <StatCard
          label="Required documents"
          value={`${requiredDone} / ${required.length}`}
          icon={Paperclip}
          tone="brand"
          hint={selected ? `For ${selected.full_name}` : 'Pick a candidate to start'}
          loading={loading && allEmployees.length === 0}
          chart={<Meter value={requiredDone} max={required.length || 1} tone={progress === 100 ? 'success' : 'brand'} label="Required documents attached" />}
        />
      </section>

      {/* ================= Success: credentials ================= */}
      {onboardResult && (
        <Card as="section" aria-live="polite">
          <div className="flex items-start justify-between gap-3 px-5 pt-4 max-sm:px-4">
            <div className="flex min-w-0 items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-success-50 text-success-700" aria-hidden="true"><ShieldCheck size={18} /></span>
              <div className="min-w-0">
                <h2 className="font-display text-[15px] font-semibold leading-6 text-ink">{onboardResult.fullName || 'Employee'} is onboarded</h2>
                <p className="mt-0.5 flex items-center gap-1.5 break-words text-[13px] leading-5 text-ink-3 max-sm:items-start">
                  <Mail size={13} className="shrink-0 text-success-600" aria-hidden="true" />
                  {onboardResult.message || 'Login details were emailed'}{onboardResult.email ? ` to ${onboardResult.email}` : ''}.
                </p>
              </div>
            </div>
            <IconButton icon={X} label="Dismiss" size="sm" onClick={() => setOnboardResult(null)} />
          </div>
          <div className="grid grid-cols-1 gap-3 px-5 pt-4 max-sm:px-4 sm:grid-cols-3">
            {onboardResult.employeeId && <CopyField label="Employee ID" value={onboardResult.employeeId} />}
            {onboardResult.username && <CopyField label="Username" value={onboardResult.username} />}
            {onboardResult.tempPassword && <CopyField label="Temporary password" value={onboardResult.tempPassword} secret />}
          </div>
          <p className="flex items-start gap-1.5 px-5 pb-4 pt-3 text-xs leading-5 text-ink-3 max-sm:px-4">
            <KeyRound size={12} className="mt-1 shrink-0" aria-hidden="true" /> They’ll be asked to set a new password on first sign-in. This password isn’t shown again after you leave the page.
          </p>
        </Card>
      )}

      {feedback.text && (
        <div role="alert" className={cn('flex items-start gap-2.5 rounded-card border px-4 py-3 text-[13px] font-medium leading-5', feedback.type === 'error' ? 'border-danger-200 bg-danger-50 text-danger-700' : 'border-success-200 bg-success-50 text-success-700')}>
          {feedback.type === 'error' ? <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" /> : <CheckCircle2 size={16} className="mt-0.5 shrink-0" aria-hidden="true" />}
          <span className="min-w-0 break-words">{feedback.text}</span>
        </div>
      )}

      {/* ================= PENDING ================= */}
      {activeTab === 'pending' && (
        loading && allEmployees.length === 0 ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12" aria-hidden="true">
            <Skeleton className="h-80 lg:col-span-4" />
            <Skeleton className="h-80 lg:col-span-8" />
          </div>
        ) : pendingEmployees.length === 0 ? (
          <Card>
            <EmptyState
              icon={CheckCircle2}
              title="Everyone is onboarded"
              description="New hires you add show up here as Pending until their documents are verified."
              action={<Button icon={UserPlus} to="/admin/employees" state={{ openAddEmployee: true }}>Add employee</Button>}
            />
          </Card>
        ) : (
          <form onSubmit={handleSubmit} className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">

            {/* ---- Candidate list ---- */}
            <Card className="lg:sticky lg:top-6 lg:col-span-4 lg:max-h-[calc(100dvh-8rem)] lg:overflow-hidden">
              <CardHeader
                icon={Users}
                title="Pending candidates"
                description={`${pendingEmployees.length} waiting for documents`}
                actions={
                  <button type="button" onClick={fetchEmployees} aria-label="Refresh list" title="Refresh" className="flex h-10 w-10 cursor-pointer sm:h-8 sm:w-8 items-center justify-center rounded-control text-ink-3 transition-colors hover:bg-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-brand-500">
                    <RefreshCw size={14} className={loading ? 'animate-spin motion-reduce:animate-none' : ''} aria-hidden="true" />
                  </button>
                }
              />
              <Toolbar className="shrink-0">
                <label className="relative block w-full">
                  <span className="sr-only">Search candidates</span>
                  <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-4" aria-hidden="true" />
                  <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name or email…" className={searchInput} />
                </label>
              </Toolbar>
              <div role="radiogroup" aria-label="Choose a candidate" className="max-h-[440px] space-y-1 overflow-y-auto overscroll-contain p-2 lg:max-h-none lg:min-h-0 lg:flex-1">
                {visiblePending.length === 0 ? (
                  <p className="px-3 py-6 text-center text-[13px] text-ink-3">No candidates match “{query}”.</p>
                ) : visiblePending.map((emp) => {
                  const on = emp.id === selectedUserId;
                  return (
                    <button
                      key={emp.id}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => setSelectedUserId(emp.id)}
                      className={cn(
                        'flex w-full cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-brand-500',
                        on ? 'border-brand-200 bg-brand-50' : 'border-transparent hover:bg-subtle'
                      )}
                    >
                      <Avatar emp={emp} />
                      <div className="min-w-0 flex-1">
                        <p className={cn('truncate text-sm font-semibold', on ? 'text-brand-600' : 'text-ink')}>{emp.full_name}</p>
                        <p className="truncate text-xs text-ink-3">{emp.designation || emp.role} · {emp.email}</p>
                      </div>
                      <span className={cn('flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2', on ? 'border-brand-500 bg-brand-500' : 'border-line-strong')} aria-hidden="true">
                        {on && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </Card>

            {/* ---- Document package ---- */}
            <Card className="lg:col-span-8">
              {/* Selected candidate header */}
              <div className="border-b border-line px-5 py-4 max-sm:px-4">
                {selected ? (
                  <div className="flex flex-wrap items-center gap-3">
                    <Avatar emp={selected} size="h-11 w-11" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-display text-base font-semibold text-ink">{selected.full_name}</p>
                      <p className="truncate text-[13px] text-ink-3">{selected.email}</p>
                    </div>
                    <Badge tone={ROLE_TONE[selected.role] || 'neutral'}>{selected.role}</Badge>
                    <Badge tone="warning" dot>Pending</Badge>
                  </div>
                ) : (
                  <p className="text-sm text-ink-3">Choose a candidate on the left to start.</p>
                )}

                {/* Progress */}
                <div className="mt-4">
                  <div className="mb-1.5 flex items-center justify-between text-[13px]">
                    <span className="font-medium text-ink-2">Required documents</span>
                    <span className={cn('font-semibold tabular-nums', requiredDone === required.length ? 'text-success-700' : 'text-ink-2')}>{requiredDone} of {required.length}</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={required.length} aria-valuenow={requiredDone} aria-label="Required documents attached">
                    <div className={cn('h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none', progress === 100 ? 'bg-success-600' : 'bg-brand-500')} style={{ width: `${progress}%` }} />
                  </div>
                </div>
              </div>

              {/* Slots */}
              <div className="p-5 max-sm:p-4">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 font-display text-[15px] font-semibold text-ink">
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-brand-500" aria-hidden="true"><Paperclip size={16} /></span>
                    Document package
                  </h2>
                  <p className="text-xs text-ink-3">PDF or Word · max 10 MB · JPG/PNG · max 5 MB</p>
                </div>
                {removedDefaults.length > 0 && (
                  <Callout
                    tone="warning"
                    icon={AlertTriangle}
                    className="mb-4"
                    action={
                      <button type="button" onClick={handleRestoreSlots} className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[13px] font-semibold text-warning-700 max-sm:min-h-9 transition-colors hover:bg-warning-200/50 focus-visible:outline-2 focus-visible:outline-brand-500">
                        <RotateCcw size={12} aria-hidden="true" /> Restore
                      </button>
                    }
                  >
                    {removedRequired.length > 0
                      ? <>Skipping {removedRequired.length} required document{removedRequired.length === 1 ? '' : 's'}: {removedRequired.map((d) => d.name).join(', ')}.</>
                      : <>{removedDefaults.length} optional document{removedDefaults.length === 1 ? '' : 's'} removed.</>}
                  </Callout>
                )}
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {docSlots.map((slot) => (
                    <DocSlot key={slot.id} slot={slot} onRename={handleRename} onFile={handleFile} onRemove={handleRemoveSlot} removable />
                  ))}
                  <button
                    type="button"
                    onClick={handleAddSlot}
                    className="flex min-h-[104px] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-line-strong text-[13px] font-medium text-ink-3 transition-colors hover:border-brand-300 hover:bg-brand-50/50 hover:text-brand-600 focus-visible:outline-2 focus-visible:outline-brand-500"
                  >
                    <Plus size={18} aria-hidden="true" /> Add another document
                  </button>
                </div>
              </div>

            </Card>

            {/* ---- Actions (pinned to the bottom while the package scrolls) ---- */}
            <StickyActions
              className="lg:col-span-12"
              hint={
                ready
                  ? attached === 0
                    ? <><strong className="font-semibold text-success-700">Ready.</strong> Onboarding directly without documents — login details will be emailed to {selected?.email}.</>
                    : <><strong className="font-semibold text-success-700">Ready.</strong> {attached} document{attached === 1 ? '' : 's'} will be saved and login details emailed to {selected?.email}.</>
                  : selected
                    ? <>{required.length - requiredDone} required document{required.length - requiredDone === 1 ? '' : 's'} still needed.</>
                    : 'Pick a candidate first.'
              }
            >
              <Button variant="secondary" to="/admin/employees" className="max-sm:h-11">Cancel</Button>
              <Button
                type="submit"
                disabled={!ready || submitting}
                aria-busy={submitting}
                loading={submitting}
                icon={ShieldCheck}
                iconRight={ArrowRight}
                className="max-sm:h-11"
              >
                {submitting ? 'Onboarding…' : 'Complete onboarding'}
              </Button>
            </StickyActions>
          </form>
        )
      )}

      {/* ================= ONBOARDED ================= */}
      {activeTab === 'onboarded' && (
        <Card className="overflow-hidden">
          <CardHeader
            icon={CheckCircle2}
            title="Onboarded employees"
            description="Documents verified and login details sent."
          />
          <Toolbar>
            <label className="relative block w-full sm:w-72">
              <span className="sr-only">Search onboarded employees</span>
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-4" aria-hidden="true" />
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, ID or email…" className={searchInput} />
            </label>
          </Toolbar>

          {loading && allEmployees.length === 0 ? (
            <SkeletonRows rows={5} className="p-5" />
          ) : visibleOnboarded.length === 0 ? (
            <EmptyState icon={Search} title={q ? 'No matches' : 'No onboarded employees yet'} description={q ? `No one matches “${query}”.` : 'Employees appear here once their documents are verified.'} />
          ) : (
            <ul className="divide-y divide-line">
              {visibleOnboarded.map((emp) => (
                <li key={emp.id} className="flex flex-wrap items-center gap-3 px-5 py-3 max-sm:px-4 transition-colors hover:bg-subtle/70 sm:flex-nowrap">
                  <Avatar emp={emp} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-ink">{emp.full_name}</p>
                    <p className="truncate text-xs text-ink-3">{emp.designation || emp.role} · {emp.email}</p>
                  </div>
                  <span className="hidden sm:inline-flex"><Badge tone={ROLE_TONE[emp.role] || 'neutral'} size="xs">{emp.role}</Badge></span>
                  <span className="hidden w-28 shrink-0 font-mono text-xs text-ink-3 md:block">{emp.employee_id || '—'}</span>
                  <Badge tone="success" dot>Onboarded</Badge>
                </li>
              ))}
            </ul>
          )}
          {!loading && visibleOnboarded.length > 0 && (
            <CardFooter>
              <span>Showing <strong className="font-semibold text-ink">{visibleOnboarded.length}</strong> of <strong className="font-semibold text-ink">{onboardedEmployees.length}</strong></span>
              <Link to="/admin/employees" className="rounded-md text-[13px] font-medium text-brand-500 hover:text-brand-600 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500">Open directory</Link>
            </CardFooter>
          )}
        </Card>
      )}
    </div>
  );
}
