import React, { createElement, useState, useEffect, useMemo, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  FolderPlus, Upload, Plus, Trash2, AlertTriangle, Loader2, Mail, Copy, Check,
  FileText, Users, Clock, CheckCircle2, Search, UserPlus, X, Eye, EyeOff, KeyRound,
  ShieldCheck, ArrowRight, Paperclip, RefreshCw, RotateCcw
} from 'lucide-react';
import { api } from '../../api/client';
import { ProtectedAvatar } from '../../utils/fileClient';
import { useAuth } from '../../context/AuthContext';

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

const ROLE_TONE = {
  Staff: 'bg-blue-50 text-[#1A56B7] border-blue-100',
  Intern: 'bg-sky-50 text-sky-700 border-sky-100',
  Accountant: 'bg-teal-50 text-teal-700 border-teal-100',
  HR: 'bg-violet-50 text-violet-700 border-violet-100'
};

function Avatar({ emp, size = 'h-9 w-9' }) {
  return (
    <span className={`${size} flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-blue-50 text-xs font-semibold text-[#1A56B7] ring-1 ring-slate-200`}>
      <ProtectedAvatar src={emp.avatar_url} alt={emp.full_name} fallback={(emp.full_name || 'E').charAt(0).toUpperCase()} className="h-full w-full rounded-full object-cover" />
    </span>
  );
}

function CopyField({ label, value, mono = true, secret = false }) {
  const [copied, setCopied] = useState(false);
  const [shown, setShown] = useState(!secret);
  return (
    <div className="min-w-0 rounded-lg border border-white/10 bg-white/[0.06] px-3 py-2.5">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{label}</p>
      <div className="mt-1 flex items-center gap-1.5">
        <span className={`min-w-0 flex-1 truncate text-[14px] font-semibold text-white ${mono ? 'font-mono tracking-wide' : ''}`}>
          {shown ? value : '•'.repeat(Math.min(12, String(value || '').length || 8))}
        </span>
        {secret && (
          <button type="button" onClick={() => setShown((s) => !s)} aria-label={shown ? `Hide ${label}` : `Show ${label}`} className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-slate-300 hover:bg-white/10 hover:text-white">
            {shown ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
          </button>
        )}
        <button
          type="button"
          onClick={() => { navigator.clipboard?.writeText(String(value)); setCopied(true); setTimeout(() => setCopied(false), 2000); }}
          aria-label={copied ? `${label} copied` : `Copy ${label}`}
          className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-slate-300 hover:bg-white/10 hover:text-white"
        >
          {copied ? <Check size={14} className="text-emerald-400" aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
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
    <div className={`group flex flex-col rounded-xl border bg-white p-3 transition-colors ${slot.error ? 'border-rose-300' : has ? 'border-emerald-200' : 'border-[#E2E8F0] hover:border-slate-300'}`}>
      <div className="flex items-center gap-2">
        <label htmlFor={`slot-name-${slot.id}`} className="sr-only">Document title</label>
        <input
          id={`slot-name-${slot.id}`}
          type="text"
          value={slot.name}
          onChange={(e) => onRename(slot.id, e.target.value)}
          placeholder="Document title"
          className="h-8 min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-1.5 text-[13px] font-semibold text-[#0F172A] outline-none transition-colors placeholder:font-normal placeholder:text-slate-400 hover:border-slate-200 focus:border-[#246BDE] focus:bg-white"
        />
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${slot.optional ? 'bg-slate-100 text-slate-500' : 'bg-rose-50 text-rose-600'}`}>
          {slot.optional ? 'Optional' : 'Required'}
        </span>
        {removable && (
          <button type="button" onClick={() => onRemove(slot.id)} aria-label={`Remove ${slot.name || 'document'} slot`} title="Remove slot" className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600">
            <Trash2 size={14} aria-hidden="true" />
          </button>
        )}
      </div>

      <input ref={inputRef} type="file" accept={ACCEPT} className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />

      {has ? (
        <div className="mt-2 flex items-center gap-2.5 rounded-lg border border-emerald-100 bg-emerald-50/60 px-2.5 py-2">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-white text-emerald-600 ring-1 ring-emerald-100"><FileText size={15} aria-hidden="true" /></span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium text-[#0F172A]" title={slot.file.name}>{slot.file.name}</p>
            <p className="text-[11px] text-slate-500">{fmtSize(slot.file.size)} · {extOf(slot.file.name).slice(1).toUpperCase()}</p>
          </div>
          <button type="button" onClick={() => inputRef.current?.click()} className="h-8 shrink-0 cursor-pointer rounded-md px-2 text-[11px] font-semibold text-[#1A56B7] hover:bg-white">Replace</button>
          <button type="button" onClick={() => onFile(slot.id, null)} aria-label="Remove file" className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-slate-400 hover:bg-white hover:text-rose-600"><X size={14} aria-hidden="true" /></button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files?.[0]); }}
          aria-label={`Upload ${slot.name || 'document'}`}
          className={`mt-2 flex h-[52px] cursor-pointer items-center justify-center gap-2 rounded-lg border-2 border-dashed text-xs transition-colors focus-visible:outline-2 focus-visible:outline-[#246BDE] ${drag ? 'border-[#246BDE] bg-blue-50 text-[#1A56B7]' : missing ? 'border-slate-200 bg-[#F8FAFC] text-slate-500 hover:border-[#9CC0F5] hover:bg-blue-50/40' : 'border-slate-200 bg-[#F8FAFC] text-slate-400 hover:border-slate-300'}`}
        >
          <Upload size={15} aria-hidden="true" />
          <span><strong className="font-semibold text-[#1A56B7]">Choose file</strong> or drag it here</span>
        </button>
      )}
      {slot.error && <p role="alert" className="mt-1.5 text-[11px] font-medium text-rose-600">{slot.error}</p>}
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
      setFeedback({ type: '', text: '' });
      setDocSlots(DEFAULT_SLOTS);
      fetchEmployees();
      window.scrollTo?.({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setFeedback({ type: 'error', text: err.data?.error || err.message || 'Failed to complete onboarding.' });
    } finally {
      setSubmitting(false);
    }
  };

  const tabs = [
    { value: 'pending', label: 'Pending', count: pendingEmployees.length, icon: Clock },
    { value: 'onboarded', label: 'Onboarded', count: onboardedEmployees.length, icon: CheckCircle2 }
  ];

  return (
    <div className="mx-auto flex w-full max-w-[1480px] flex-col gap-6 pb-8">

      {/* ================= Banner ================= */}
      <section className="relative overflow-hidden rounded-2xl border border-[#1E3A6E] p-6 text-white shadow-sm" style={{ background: 'linear-gradient(90deg, #07152F 0%, #0B1B3A 50%, #102A5A 100%)' }}>
        <div className="pointer-events-none absolute -right-16 -top-24 h-96 w-96 rounded-full bg-[#246BDE]/20 blur-3xl" aria-hidden="true" />
        <div className="pointer-events-none absolute -bottom-20 right-1/3 h-64 w-64 rounded-full bg-emerald-500/10 blur-2xl" aria-hidden="true" />
        <div className="relative z-10 flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
          <div className="max-w-2xl space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-blue-200">
              <FolderPlus size={12} className="text-blue-300" aria-hidden="true" /> Onboarding
            </div>
            <h1 className="font-display text-[26px] font-extrabold leading-tight sm:text-[30px]">Onboard Employees</h1>
            <p className="text-xs text-slate-300 lg:text-sm">Verify documents for new hires and send their portal login in one step.</p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2.5">
            <div role="tablist" aria-label="Onboarding view" className="inline-flex rounded-lg border border-white/15 bg-white/10 p-0.5 text-xs">
              {tabs.map((t) => {
                const on = activeTab === t.value;
                return (
                  <button
                    key={t.value}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    onClick={() => setActiveTab(t.value)}
                    className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md px-3.5 transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${on ? 'bg-white font-semibold text-[#0B1B3A] shadow-sm' : 'font-medium text-slate-200 hover:bg-white/10 hover:text-white'}`}
                  >
                    {createElement(t.icon, { size: 14, 'aria-hidden': true, className: on ? (t.value === 'pending' ? 'text-amber-500' : 'text-emerald-600') : '' })}
                    {t.label}
                    <span className={`min-w-[20px] rounded-full px-1.5 text-center text-[10px] font-bold leading-[18px] tabular-nums ${on ? 'bg-[#246BDE] text-white' : 'bg-white/15 text-slate-100'}`}>{t.count}</span>
                  </button>
                );
              })}
            </div>
            <Link
              to="/admin/employees"
              state={{ openAddEmployee: true }}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#246BDE] px-4 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#1A56B7] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              <UserPlus size={16} aria-hidden="true" /> Add employee
            </Link>
          </div>
        </div>
      </section>

      {/* ================= Success: credentials ================= */}
      {onboardResult && (
        <section aria-live="polite" className="relative overflow-hidden rounded-2xl border border-emerald-300/30 p-5 text-white shadow-sm sm:p-6" style={{ background: 'linear-gradient(120deg, #06281F 0%, #0B1B3A 60%, #102A5A 100%)' }}>
          <div className="pointer-events-none absolute -left-10 -top-16 h-56 w-56 rounded-full bg-emerald-400/20 blur-3xl" aria-hidden="true" />
          <div className="relative flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-400/15 text-emerald-300 ring-1 ring-emerald-300/30" aria-hidden="true"><ShieldCheck size={20} /></span>
              <div>
                <h2 className="font-display text-lg font-bold">{onboardResult.fullName || 'Employee'} is onboarded</h2>
                <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-300">
                  <Mail size={13} className="text-emerald-300" aria-hidden="true" />
                  {onboardResult.message || 'Login details were emailed'}{onboardResult.email ? ` to ${onboardResult.email}` : ''}.
                </p>
              </div>
            </div>
            <button type="button" onClick={() => setOnboardResult(null)} aria-label="Dismiss" className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white">
              <X size={16} aria-hidden="true" />
            </button>
          </div>
          <div className="relative mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {onboardResult.employeeId && <CopyField label="Employee ID" value={onboardResult.employeeId} />}
            {onboardResult.username && <CopyField label="Username" value={onboardResult.username} />}
            {onboardResult.tempPassword && <CopyField label="Temporary password" value={onboardResult.tempPassword} secret />}
          </div>
          <p className="relative mt-3 flex items-center gap-1.5 text-[11px] text-slate-400">
            <KeyRound size={12} aria-hidden="true" /> They’ll be asked to set a new password on first sign-in. This password isn’t shown again after you leave the page.
          </p>
        </section>
      )}

      {feedback.text && (
        <div role="alert" className={`flex items-start gap-2.5 rounded-lg border px-4 py-3 text-xs font-medium ${feedback.type === 'error' ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
          {feedback.type === 'error' ? <AlertTriangle size={16} className="mt-px shrink-0 text-rose-600" aria-hidden="true" /> : <CheckCircle2 size={16} className="mt-px shrink-0 text-emerald-600" aria-hidden="true" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* ================= PENDING ================= */}
      {activeTab === 'pending' && (
        loading && allEmployees.length === 0 ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12" aria-hidden="true">
            <div className="h-80 animate-pulse rounded-xl bg-white lg:col-span-4" />
            <div className="h-80 animate-pulse rounded-xl bg-white lg:col-span-8" />
          </div>
        ) : pendingEmployees.length === 0 ? (
          <section className="flex flex-col items-center justify-center rounded-xl border border-[#E2E8F0] bg-white px-4 py-16 text-center shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <span className="flex h-12 w-12 items-center justify-center rounded-full border border-emerald-100 bg-emerald-50 text-emerald-600"><CheckCircle2 size={22} aria-hidden="true" /></span>
            <p className="mt-3 font-display text-base font-bold text-[#0B1B3A]">Everyone is onboarded</p>
            <p className="mt-1 max-w-sm text-xs text-slate-500">New hires you add show up here as Pending until their documents are verified.</p>
            <Link to="/admin/employees" state={{ openAddEmployee: true }} className="mt-4 inline-flex h-10 items-center gap-2 rounded-lg bg-[#246BDE] px-4 text-xs font-semibold text-white hover:bg-[#1A56B7]">
              <UserPlus size={15} aria-hidden="true" /> Add employee
            </Link>
          </section>
        ) : (
          <form onSubmit={handleSubmit} className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">

            {/* ---- Candidate list ---- */}
            <section className="flex flex-col rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:sticky lg:top-6 lg:col-span-4 lg:max-h-[calc(100dvh-8rem)] lg:overflow-hidden">
              <div className="shrink-0 border-b border-slate-100 p-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 font-display text-[15px] font-bold text-[#0B1B3A]"><Users size={16} className="text-[#246BDE]" aria-hidden="true" /> Pending candidates</h2>
                  <button type="button" onClick={fetchEmployees} aria-label="Refresh list" title="Refresh" className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                    <RefreshCw size={14} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
                  </button>
                </div>
                <label className="relative mt-3 block">
                  <span className="sr-only">Search candidates</span>
                  <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                  <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name or email…" className="h-9 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] pl-8 pr-3 text-xs outline-none placeholder:text-slate-400 focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15" />
                </label>
              </div>
              <div role="radiogroup" aria-label="Choose a candidate" className="max-h-[440px] space-y-1 overflow-y-auto overscroll-contain p-2 lg:max-h-none lg:min-h-0 lg:flex-1">
                {visiblePending.length === 0 ? (
                  <p className="px-3 py-6 text-center text-xs text-slate-500">No candidates match “{query}”.</p>
                ) : visiblePending.map((emp) => {
                  const on = emp.id === selectedUserId;
                  return (
                    <button
                      key={emp.id}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => setSelectedUserId(emp.id)}
                      className={`flex w-full cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-[#246BDE] ${on ? 'border-[#9CC0F5] bg-blue-50/70' : 'border-transparent hover:bg-slate-50'}`}
                    >
                      <Avatar emp={emp} />
                      <div className="min-w-0 flex-1">
                        <p className={`truncate text-[13px] font-semibold ${on ? 'text-[#1A56B7]' : 'text-[#0F172A]'}`}>{emp.full_name}</p>
                        <p className="truncate text-[11px] text-slate-500">{emp.designation || emp.role} · {emp.email}</p>
                      </div>
                      <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 ${on ? 'border-[#246BDE] bg-[#246BDE]' : 'border-slate-300'}`} aria-hidden="true">
                        {on && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* ---- Document package ---- */}
            <section className="flex flex-col rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-8">
              {/* Selected candidate header */}
              <div className="border-b border-slate-100 p-4 sm:p-5">
                {selected ? (
                  <div className="flex flex-wrap items-center gap-3">
                    <Avatar emp={selected} size="h-11 w-11" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-display text-[16px] font-bold text-[#0B1B3A]">{selected.full_name}</p>
                      <p className="truncate text-xs text-slate-500">{selected.email}</p>
                    </div>
                    <span className={`rounded-md border px-1.5 py-0.5 text-[10.5px] font-semibold ${ROLE_TONE[selected.role] || 'border-slate-200 bg-slate-50 text-slate-600'}`}>{selected.role}</span>
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                      <span className="h-1.5 w-1.5 rounded-full bg-amber-400" aria-hidden="true" /> Pending
                    </span>
                  </div>
                ) : (
                  <p className="text-sm text-slate-500">Choose a candidate on the left to start.</p>
                )}

                {/* Progress */}
                <div className="mt-4">
                  <div className="mb-1.5 flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700">Required documents</span>
                    <span className={`tabular-nums font-semibold ${requiredDone === required.length ? 'text-emerald-600' : 'text-slate-600'}`}>{requiredDone} of {required.length}</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuemin={0} aria-valuemax={required.length} aria-valuenow={requiredDone} aria-label="Required documents attached">
                    <div className={`h-full rounded-full transition-[width] duration-500 ${progress === 100 ? 'bg-emerald-500' : 'bg-[#246BDE]'}`} style={{ width: `${progress}%` }} />
                  </div>
                </div>
              </div>

              {/* Slots */}
              <div className="p-4 sm:p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 font-display text-[15px] font-bold text-[#0B1B3A]"><Paperclip size={16} className="text-[#246BDE]" aria-hidden="true" /> Document package</h2>
                  <p className="text-[11px] text-slate-500">PDF or Word · max 10 MB · JPG/PNG · max 5 MB</p>
                </div>
                {removedDefaults.length > 0 && (
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
                    <span>
                      {removedRequired.length > 0
                        ? <>Skipping {removedRequired.length} required document{removedRequired.length === 1 ? '' : 's'}: {removedRequired.map((d) => d.name).join(', ')}.</>
                        : <>{removedDefaults.length} optional document{removedDefaults.length === 1 ? '' : 's'} removed.</>}
                    </span>
                    <button type="button" onClick={handleRestoreSlots} className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 font-semibold text-amber-900 hover:bg-amber-100">
                      <RotateCcw size={12} aria-hidden="true" /> Restore
                    </button>
                  </div>
                )}
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {docSlots.map((slot) => (
                    <DocSlot key={slot.id} slot={slot} onRename={handleRename} onFile={handleFile} onRemove={handleRemoveSlot} removable />
                  ))}
                  <button
                    type="button"
                    onClick={handleAddSlot}
                    className="flex min-h-[104px] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-slate-200 text-xs font-medium text-slate-500 transition-colors hover:border-[#9CC0F5] hover:bg-blue-50/40 hover:text-[#1A56B7] focus-visible:outline-2 focus-visible:outline-[#246BDE]"
                  >
                    <Plus size={18} aria-hidden="true" /> Add another document
                  </button>
                </div>
              </div>

              {/* Footer */}
              <div className="mt-auto flex flex-col gap-3 rounded-b-xl border-t border-slate-100 bg-[#F8FAFC] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                <p className="text-xs text-slate-500">
                  {ready
                    ? attached === 0
                      ? <><strong className="font-semibold text-emerald-700">Ready.</strong> Onboarding directly without documents — login details will be emailed to {selected?.email}.</>
                      : <><strong className="font-semibold text-emerald-700">Ready.</strong> {attached} document{attached === 1 ? '' : 's'} will be saved and login details emailed to {selected?.email}.</>
                    : selected
                      ? <>{required.length - requiredDone} required document{required.length - requiredDone === 1 ? '' : 's'} still needed.</>
                      : 'Pick a candidate first.'}
                </p>
                <button
                  type="submit"
                  disabled={!ready || submitting}
                  aria-busy={submitting}
                  className="inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#246BDE] px-5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#1A56B7] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {submitting ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <ShieldCheck size={15} aria-hidden="true" />}
                  {submitting ? 'Onboarding…' : 'Complete onboarding'}
                  {!submitting && <ArrowRight size={14} aria-hidden="true" />}
                </button>
              </div>
            </section>
          </form>
        )
      )}

      {/* ================= ONBOARDED ================= */}
      {activeTab === 'onboarded' && (
        <section className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div>
              <h2 className="font-display text-[16px] font-bold text-[#0B1B3A]">Onboarded employees</h2>
              <p className="mt-0.5 text-xs text-slate-500">Documents verified and login details sent.</p>
            </div>
            <label className="relative block w-full sm:w-64">
              <span className="sr-only">Search onboarded employees</span>
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, ID or email…" className="h-9 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] pl-8 pr-3 text-xs outline-none placeholder:text-slate-400 focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15" />
            </label>
          </div>

          {loading && allEmployees.length === 0 ? (
            <div className="space-y-3 p-5" aria-hidden="true">
              {Array.from({ length: 5 }).map((_, i) => <div key={i} className="h-10 animate-pulse rounded-lg bg-slate-50" />)}
            </div>
          ) : visibleOnboarded.length === 0 ? (
            <p className="px-4 py-12 text-center text-xs text-slate-500">{q ? `No one matches “${query}”.` : 'No onboarded employees yet.'}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {visibleOnboarded.map((emp) => (
                <li key={emp.id} className="flex flex-wrap items-center gap-3 px-4 py-3 transition-colors hover:bg-slate-50/70 sm:flex-nowrap sm:px-5">
                  <Avatar emp={emp} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold text-[#0F172A]">{emp.full_name}</p>
                    <p className="truncate text-[11px] text-slate-500">{emp.designation || emp.role} · {emp.email}</p>
                  </div>
                  <span className={`hidden rounded-md border px-1.5 py-0.5 text-[10.5px] font-semibold sm:inline-flex ${ROLE_TONE[emp.role] || 'border-slate-200 bg-slate-50 text-slate-600'}`}>{emp.role}</span>
                  <span className="hidden w-28 shrink-0 font-mono text-[11px] text-slate-500 md:block">{emp.employee_id || '—'}</span>
                  <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" /> Onboarded
                  </span>
                </li>
              ))}
            </ul>
          )}
          {!loading && visibleOnboarded.length > 0 && (
            <div className="flex items-center justify-between border-t border-slate-100 bg-[#F8FAFC] px-5 py-3 text-xs text-slate-500">
              <span>Showing <strong className="font-semibold text-slate-800">{visibleOnboarded.length}</strong> of <strong className="font-semibold text-slate-800">{onboardedEmployees.length}</strong></span>
              <Link to="/admin/employees" className="font-semibold text-[#246BDE] hover:text-[#1A56B7] hover:underline">Open directory</Link>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
