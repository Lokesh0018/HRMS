import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import AddEmployeeModal from '../../components/modals/AddEmployeeModal';
import EmployeeDetailsDrawer from './EmployeeDetailsDrawer';
import EditEmployeeModal from '../../components/modals/EditEmployeeModal';
import TerminateEmployeeModal from '../../components/modals/TerminateEmployeeModal';
import {
  Users, Search, Filter, ShieldCheck,
  FileText, KeyRound, AlertTriangle, X,
  CheckCircle, Loader2, Edit2, UserX, Copy, Check,
  ExternalLink, Cpu, Globe, Mail, Eye, Paperclip, Calendar, Clock,
  CheckCircle2, Sparkles, UserCheck, ShieldAlert, UserPlus, Building2, Home, ArrowRight, ChevronLeft, ChevronRight, Trash2
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import {
  ProtectedAvatar,
  viewProtectedFile,
  downloadProtectedFile
} from '../../utils/fileClient';
import './employeeDirectory.css';

/* ------------------------------------------------------------------ */
/* Directory UI helpers (shared with the dashboard visual language)    */
/* ------------------------------------------------------------------ */

const ROLE_FILTERS = [
  { value: '', label: 'All roles' },
  { value: 'Staff', label: 'Staff' },
  { value: 'Intern', label: 'Interns' },
  { value: 'Accountant', label: 'Accountants' },
  { value: 'HR', label: 'HR' }
];

const ROLE_TONE = {
  Staff: 'bg-blue-50 text-[#1A56B7] border-blue-100',
  Intern: 'bg-sky-50 text-sky-700 border-sky-100',
  HR: 'bg-indigo-50 text-indigo-700 border-indigo-100',
  Accountant: 'bg-teal-50 text-teal-700 border-teal-100'
};

const STATUS_STYLE = {
  Terminated: { cls: 'border-rose-200 bg-rose-50 text-rose-700', dot: 'bg-rose-500' },
  Pending: { cls: 'border-amber-200 bg-amber-50 text-amber-800', dot: 'bg-amber-400' },
  Locked: { cls: 'border-amber-200 bg-amber-50 text-amber-800', dot: 'bg-amber-500' },
  Active: { cls: 'border-emerald-200 bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' }
};

const DIR_PAGE_SIZE = 25;
const isPendingEmp = (emp) => emp.status === 'Pending' || emp.status === 'Registered';

function StatusPill({ emp }) {
  const key = emp.status === 'Terminated' ? 'Terminated' : emp.status === 'Locked' ? 'Locked' : isPendingEmp(emp) ? 'Pending' : 'Active';
  const s = STATUS_STYLE[key];
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${s.cls}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} aria-hidden="true" />
      {key}
    </span>
  );
}

function RoleChip({ role }) {
  return (
    <span className={`inline-flex rounded-md border px-1.5 py-0.5 text-[10.5px] font-semibold ${ROLE_TONE[role] || 'border-slate-200 bg-slate-50 text-slate-600'}`}>
      {role}
    </span>
  );
}

function WorkMode({ mode }) {
  const m = mode || 'Onsite';
  const icon = m === 'Work From Home' ? Home : m === 'Hybrid' ? Globe : Building2;
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 text-xs text-slate-600">
      {React.createElement(icon, { size: 13, className: 'shrink-0 text-slate-400', 'aria-hidden': true })}
      <span className="truncate">{m}</span>
    </span>
  );
}

function DirAvatar({ emp, size = 'h-9 w-9' }) {
  return (
    <span className={`${size} flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-blue-50 text-xs font-semibold text-[#1A56B7] ring-1 ring-slate-200`}>
      <ProtectedAvatar src={emp.avatar_url} alt={emp.full_name} fallback={(emp.full_name || 'E').charAt(0).toUpperCase()} className="h-full w-full rounded-full object-cover" />
    </span>
  );
}

export default function EmployeeDirectory() {
  useAuth();

  const [employees, setEmployees] = useState([]);
  const [activeCount, setActiveCount] = useState(0);
  const [pastCount, setPastCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('active'); // 'active' | 'past'
  const location = useLocation();
  const navigate = useNavigate();
  // Opened directly when arriving with { openAddEmployee: true } (dashboard button, old /admin/add-employee links)
  const [isAddOpen, setIsAddOpen] = useState(() => Boolean(location.state?.openAddEmployee));
  // Details drawer: keep the id and read the live record, so edits/refreshes show instantly
  const [detailsId, setDetailsId] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  // Server-side search + pagination (the directory used to download everyone and filter in the browser)
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageInfo, setPageInfo] = useState(null); // { total, page, pageSize, boundCount, wfhCount, pendingCount }
  const [roleFilter, setRoleFilter] = useState('');

  // Modals
  const [isTerminateModalOpen, setIsTerminateModalOpen] = useState(false);
  const [isOverrideModalOpen, setIsOverrideModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [viewDocsData, setViewDocsData] = useState({ isOpen: false, employee: null, type: 'hr' }); // type: 'hr' | 'employee'

  const [selectedEmp, setSelectedEmp] = useState(null);
  const [, setActionLoading] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [generatedOverrideCode, setGeneratedOverrideCode] = useState('');
  const [copied, setCopied] = useState(false);

  // Real-time synchronization
  useRealtimeEvent('employee:updated', () => fetchEmployees());
  useRealtimeEvent('employee:created', () => fetchEmployees());
  useRealtimeEvent('employee:onboarded', () => fetchEmployees());
  useRealtimeEvent('employee:terminated', () => fetchEmployees());
  useRealtimeEvent('employee:deleted', () => fetchEmployees());
  useRealtimeEvent('employee:document_updated', () => fetchEmployees());
  useRealtimeEvent('document:updated', () => fetchEmployees());
  useRealtimeEvent('security:lockout_updated', () => fetchEmployees());
  useRealtimeEvent('security:lockout_resolved', () => fetchEmployees());

  // Edit Form State
  // Edit modal target (read live from the list so it always edits the latest record)
  const [editEmpId, setEditEmpId] = useState(null);

  useEffect(() => {
    const t = setTimeout(() => { setDebouncedSearch(searchTerm.trim()); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [searchTerm]);

  useEffect(() => {
    fetchEmployees();
  }, [activeTab, roleFilter, page, debouncedSearch]);

  // Clear the one-shot navigation flag so a refresh/back doesn't reopen the modal
  useEffect(() => {
    if (location.state?.openAddEmployee) navigate(location.pathname + location.search, { replace: true, state: {} });
  }, [location, navigate]);

  const fetchEmployees = async () => {
    setLoading(true);
    try {
      let endpoint = `/employees?tab=${activeTab}&page=${page}&pageSize=${DIR_PAGE_SIZE}`;
      if (roleFilter) endpoint += `&role=${encodeURIComponent(roleFilter)}`;
      if (debouncedSearch) endpoint += `&search=${encodeURIComponent(debouncedSearch)}`;
      const data = await api.get(endpoint);
      const list = data.employees || [];
      setEmployees(list);
      setPageInfo(data.pagination || null);

      const aCount = data.activeCount ?? data.active_count;
      const pCount = data.pastCount ?? data.past_count;

      if (aCount !== undefined && aCount !== null) {
        setActiveCount(Number(aCount));
      } else if (activeTab === 'active' && !roleFilter) {
        setActiveCount(list.length);
      }

      if (pCount !== undefined && pCount !== null) {
        setPastCount(Number(pCount));
      } else if (activeTab === 'past' && !roleFilter) {
        setPastCount(list.length);
      }
    } catch (err) {
      console.error('Error fetching employee directory:', err);
    } finally {
      setLoading(false);
    }
  };

  const showFeedback = (type, text) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback({ type: '', text: '' }), 6000);
  };

  // --- TERMINATE ACTION ---
  const openTerminateModal = (emp) => {
    setSelectedEmp(emp);
    setIsTerminateModalOpen(true);
  };

  // --- HARD DELETE (permanent, removes all of the employee's data) ---
  const [deleteModal, setDeleteModal] = useState({ open: false, emp: null, loading: false, confirmText: '' });
  const openDeleteModal = (emp) => setDeleteModal({ open: true, emp, loading: false, confirmText: '' });
  const closeDeleteModal = () => setDeleteModal({ open: false, emp: null, loading: false, confirmText: '' });
  const confirmDelete = async () => {
    const emp = deleteModal.emp;
    if (!emp) return;
    setDeleteModal((m) => ({ ...m, loading: true }));
    try {
      await api.delete(`/employees/${emp.id}`);
      showFeedback('success', `${emp.full_name}'s record and all associated data were permanently deleted.`);
      closeDeleteModal();
      fetchEmployees();
    } catch (err) {
      showFeedback('error', err.message || 'Failed to delete employee.');
      setDeleteModal((m) => ({ ...m, loading: false }));
    }
  };

  // --- OVERRIDE UNLOCK CODE ---
  const handleGenerateOverride = async (emp) => {
    setSelectedEmp(emp);
    setActionLoading(true);
    try {
      const res = await api.post(`/employees/generate-override/${emp.id}`, {});
      setGeneratedOverrideCode(res.overrideCode);
      setCopied(false);
      setIsOverrideModalOpen(true);
      fetchEmployees();
    } catch (err) {
      showFeedback('error', err.message || 'Failed to generate override code');
    } finally {
      setActionLoading(false);
    }
  };

  // --- EDIT DETAILS ---
  const openEditModal = (emp) => {
    setEditEmpId(emp.id);
    setIsEditModalOpen(true);
  };

  // Merge the server's fresh record into the list so the row + details drawer update instantly
  const handleEmployeeSaved = ({ message, employee }) => {
    showFeedback('success', message);
    if (employee?.id) setEmployees((list) => list.map((x) => (x.id === employee.id ? { ...x, ...employee } : x)));
  };

  const copyOverrideCode = () => {
    if (!generatedOverrideCode) return;
    navigator.clipboard.writeText(generatedOverrideCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  // Filtered Roster
  const filteredEmployees = employees; // already searched/filtered/paged by the server

  // HR-held documents (JSON list + legacy single-file columns), de-duplicated
  const hrDocsFor = (emp) => {
    let docs = [];
    if (emp.documents) {
      try {
        docs = typeof emp.documents === 'string' ? JSON.parse(emp.documents) : emp.documents;
      } catch {
        docs = [];
      }
    }
    if (!Array.isArray(docs)) docs = [];
    const has = (url) => docs.some((d) => (d.url || d) === url);
    if (emp.offer_letter_url && !has(emp.offer_letter_url)) docs.push({ name: 'Signed Offer Letter', url: emp.offer_letter_url });
    if (emp.pan_doc_url && !has(emp.pan_doc_url)) docs.push({ name: 'PAN Card', url: emp.pan_doc_url });
    if (emp.id_proof_url && !has(emp.id_proof_url)) docs.push({ name: 'Government ID / Aadhaar Card', url: emp.id_proof_url });
    return docs;
  };

  const fmtDate = (v) => {
    if (!v) return '—';
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  };
  // Joined → joining date (falls back to record creation); Past → termination date
  const dateFor = (emp) => (activeTab === 'past' ? (emp.terminated_at || emp.updated_at) : (emp.joining_date || emp.created_at));

  const totalForTab = activeTab === 'active' ? activeCount : pastCount;
  const matchTotal = pageInfo?.total ?? employees.length;
  const boundCount = pageInfo?.boundCount ?? employees.filter((e) => e.bound_device_fingerprint).length;
  const pendingCount = activeTab === 'active' ? (pageInfo?.pendingCount ?? employees.filter(isPendingEmp).length) : 0;
  const wfhCount = pageInfo?.wfhCount ?? employees.filter((e) => e.work_mode === 'Work From Home').length;
  const pageCount = Math.max(1, Math.ceil(matchTotal / DIR_PAGE_SIZE));
  const firstShown = matchTotal ? (page - 1) * DIR_PAGE_SIZE + 1 : 0;
  const lastShown = Math.min(page * DIR_PAGE_SIZE, matchTotal);
  const initialLoad = loading && employees.length === 0;

  // Shared CSS grid for the desktop table header + rows
  // 6 columns that fit beside the sidebar at xl; Device joins at 2xl
  const gridColumnsClass = 'grid grid-cols-[minmax(210px,2.2fr)_minmax(150px,1.3fr)_minmax(108px,0.8fr)_minmax(120px,1fr)_216px] 2xl:grid-cols-[minmax(230px,2.2fr)_minmax(160px,1.3fr)_minmax(112px,0.8fr)_minmax(128px,1fr)_minmax(140px,1fr)_216px] items-center gap-4';
  const iconBtn = 'flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#246BDE]';

  return (
    <div className="mx-auto flex w-full max-w-[1480px] flex-col gap-6 pb-8">

      {/* ================= Banner ================= */}
      <section className="relative overflow-hidden rounded-2xl border border-[#1E3A6E] p-6 text-white shadow-sm" style={{ background: 'linear-gradient(90deg, #07152F 0%, #0B1B3A 50%, #102A5A 100%)' }}>
        <div className="pointer-events-none absolute -right-16 -top-24 h-96 w-96 rounded-full bg-[#246BDE]/20 blur-3xl" aria-hidden="true" />
        <div className="pointer-events-none absolute -bottom-20 right-1/3 h-64 w-64 rounded-full bg-indigo-500/10 blur-2xl" aria-hidden="true" />

        <div className="relative z-10 flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
          <div className="max-w-2xl space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-blue-200">
              <Users size={12} className="text-blue-300" aria-hidden="true" />
              Organization roster
            </div>
            <h1 className="font-display text-[26px] font-extrabold leading-tight sm:text-[30px]">Employee Directory</h1>
            <p className="text-xs text-slate-300 lg:text-sm">Manage profiles, documents, device bindings and security unlock codes.</p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2.5">
            <div role="tablist" aria-label="Directory view" className="inline-flex rounded-lg border border-white/15 bg-white/10 p-0.5 text-xs">
              {[
                { value: 'active', label: 'Active', count: activeCount },
                { value: 'past', label: 'Past', count: pastCount }
              ].map((t) => {
                const on = activeTab === t.value;
                return (
                  <button
                    key={t.value}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    onClick={() => { setActiveTab(t.value); setDetailsId(null); setPage(1); }}
                    className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md px-3.5 transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${on ? 'bg-white font-semibold text-[#0B1B3A] shadow-sm' : 'font-medium text-slate-200 hover:bg-white/10 hover:text-white'}`}
                  >
                    {t.label}
                    <span className={`min-w-[20px] rounded-full px-1.5 text-center text-[10px] font-bold leading-[18px] tabular-nums ${on ? 'bg-[#246BDE] text-white' : 'bg-white/15 text-slate-100'}`}>{t.count}</span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => setIsAddOpen(true)}
              aria-haspopup="dialog"
              className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-[#246BDE] px-4 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#1A56B7] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              <UserPlus size={16} aria-hidden="true" /> Add employee
            </button>
          </div>
        </div>
      </section>

      {/* ================= Summary cards ================= */}
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4 lg:gap-5" aria-label="Directory summary">
        {[
          { label: 'Active employees', value: activeCount, note: pendingCount > 0 ? `${pendingCount} pending onboarding` : 'Currently on the roster', icon: UserCheck, tone: 'bg-emerald-50 text-emerald-600 border-emerald-100' },
          { label: 'Past / terminated', value: pastCount, note: 'Access revoked', icon: UserX, tone: 'bg-rose-50 text-rose-600 border-rose-100' },
          { label: 'Device bound', value: boundCount, note: `of ${matchTotal} in this view`, icon: Cpu, tone: 'bg-blue-50 text-[#246BDE] border-blue-100' },
          { label: 'Work from home', value: wfhCount, note: `of ${matchTotal} in this view`, icon: Home, tone: 'bg-amber-50 text-amber-600 border-amber-100' }
        ].map((c) => (
          <div key={c.label} className="flex flex-col justify-between rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{c.label}</span>
                {initialLoad
                  ? <span className="mt-1.5 block h-7 w-12 animate-pulse rounded-md bg-slate-100" />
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

      {/* ================= Feedback ================= */}
      {feedback.text && (
        <div role="status" className={`flex items-center gap-2.5 rounded-lg border px-4 py-3 text-xs font-medium ${feedback.type === 'error' ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
          {feedback.type === 'error'
            ? <AlertTriangle size={16} className="shrink-0 text-rose-600" aria-hidden="true" />
            : <CheckCircle2 size={16} className="shrink-0 text-emerald-600" aria-hidden="true" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* ================= Directory card ================= */}
      <section className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">

        {/* Toolbar */}
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:p-5 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex min-w-0 items-center gap-2.5">
            <Users size={18} className="shrink-0 text-[#246BDE]" aria-hidden="true" />
            <div className="min-w-0">
              <h2 className="font-display text-[16px] font-bold leading-snug text-[#0B1B3A]">{activeTab === 'active' ? 'Active employees' : 'Past employees'}</h2>
              <p className="mt-0.5 text-xs text-slate-500">{initialLoad ? 'Loading…' : `Showing ${firstShown}–${lastShown} of ${matchTotal}${matchTotal !== totalForTab ? ` (filtered from ${totalForTab})` : ''}`}</p>
            </div>
          </div>

          <div className="flex min-w-0 flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="shm-no-scrollbar flex overflow-x-auto rounded-lg bg-slate-100 p-0.5 text-xs" role="radiogroup" aria-label="Filter by role">
              {ROLE_FILTERS.map((r) => {
                const on = roleFilter === r.value;
                return (
                  <button
                    key={r.value || 'all'}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => { setRoleFilter(r.value); setPage(1); }}
                    className={`h-8 shrink-0 cursor-pointer whitespace-nowrap rounded-md px-3 transition-colors focus-visible:outline-2 focus-visible:outline-[#246BDE] ${on ? 'bg-white font-semibold text-[#246BDE] shadow-[0_1px_2px_rgba(15,23,42,0.08)]' : 'font-medium text-slate-600 hover:text-slate-900'}`}
                  >
                    {r.label}
                  </button>
                );
              })}
            </div>

            <label className="relative block w-full sm:w-64">
              <span className="sr-only">Search employees</span>
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search name, ID, email, title…"
                className="h-9 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] pl-9 pr-8 text-xs text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15"
              />
              {searchTerm && (
                <button type="button" onClick={() => setSearchTerm('')} aria-label="Clear search" className="absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-slate-400 hover:bg-slate-200/70 hover:text-slate-700">
                  <X size={13} aria-hidden="true" />
                </button>
              )}
            </label>
          </div>
        </div>

        <div className={`transition-opacity duration-200 ${loading && !initialLoad ? 'opacity-60' : 'opacity-100'}`} aria-busy={loading}>
          {initialLoad ? (
            <div className="space-y-3 p-5" aria-hidden="true">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="flex items-center gap-3">
                  <span className="h-9 w-9 animate-pulse rounded-full bg-slate-100" />
                  <span className="h-3 flex-1 animate-pulse rounded bg-slate-100" />
                  <span className="hidden h-3 w-24 animate-pulse rounded bg-slate-100 sm:block" />
                  <span className="h-3 w-16 animate-pulse rounded bg-slate-100" />
                </div>
              ))}
            </div>
          ) : filteredEmployees.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-4 py-14 text-center">
              <span className="flex h-11 w-11 items-center justify-center rounded-full border border-blue-100 bg-blue-50 text-[#246BDE]"><Search size={18} aria-hidden="true" /></span>
              <p className="mt-3 text-sm font-semibold text-[#0F172A]">{searchTerm ? 'No matches' : 'No employees here yet'}</p>
              <p className="mt-1 max-w-[300px] text-xs text-slate-500">
                {searchTerm ? `Nothing matches “${searchTerm}”. Try a different name, ID or email.` : activeTab === 'past' ? 'Terminated employees will appear here.' : 'Add or onboard employees to see them here.'}
              </p>
            </div>
          ) : (
            <>
              {/* ---------- Mobile / tablet / small-laptop cards (< xl) ---------- */}
              <ul className="divide-y divide-slate-100 xl:hidden">
                {filteredEmployees.map((emp) => {
                  const hrDocs = hrDocsFor(emp);
                  const selfDocs = emp.employee_uploaded_docs || [];
                  return (
                    <li key={emp.id} className="p-4 sm:p-5">
                      <button
                        type="button"
                        onClick={() => setDetailsId(emp.id)}
                        aria-haspopup="dialog"
                        aria-label={`View details for ${emp.full_name}`}
                        className="-m-1.5 flex w-[calc(100%+12px)] cursor-pointer items-start gap-3 rounded-lg p-1.5 text-left transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-[#246BDE]"
                      >
                        <DirAvatar emp={emp} size="h-11 w-11" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <h3 className="truncate text-sm font-semibold text-[#0F172A]">{emp.full_name}</h3>
                              <p className="truncate text-xs text-slate-500">{emp.designation || 'Specialist'}</p>
                            </div>
                            <StatusPill emp={emp} />
                          </div>
                          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                            <RoleChip role={emp.role} />
                            <span className="font-mono text-[11px] text-slate-500">{emp.employee_id}</span>
                            <WorkMode mode={emp.work_mode} />
                          </div>
                        </div>
                      </button>

                      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg bg-slate-50/80 px-3 py-2.5 text-xs">
                        <div className="min-w-0">
                          <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Email</dt>
                          <dd className="truncate text-slate-700">{emp.email}</dd>
                        </div>
                        <div>
                          <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{activeTab === 'past' ? 'Exited' : 'Joined'}</dt>
                          <dd className="tabular-nums text-slate-700">{fmtDate(dateFor(emp))}</dd>
                        </div>
                        <div className="col-span-2 min-w-0">
                          <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Device</dt>
                          <dd className="flex min-w-0 items-center gap-1.5 text-slate-700">
                            {emp.bound_device_fingerprint
                              ? <><Cpu size={12} className="shrink-0 text-[#246BDE]" aria-hidden="true" /> Bound{emp.bound_ip ? <span className="truncate font-mono text-[11px] text-slate-500">· {emp.bound_ip}</span> : null}</>
                              : <span className="text-slate-400">Not bound</span>}
                          </dd>
                        </div>
                      </dl>

                      {isPendingEmp(emp) && (
                        <Link to={`/admin/onboard-employee?empId=${emp.id}`} className="mt-3 flex h-10 items-center justify-between rounded-lg border border-amber-200 bg-amber-50 px-3 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100">
                          <span>Pending onboarding — add documents</span>
                          <span className="inline-flex items-center gap-1 text-[#1A56B7]">Onboard <ArrowRight size={13} aria-hidden="true" /></span>
                        </Link>
                      )}
                      <div className="mt-3 flex items-center gap-2">
                        <button type="button" onClick={() => setViewDocsData({ isOpen: true, employee: emp, type: 'hr' })} className="inline-flex h-10 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50">
                          <Paperclip size={14} className="text-[#246BDE]" aria-hidden="true" /> HR docs <span className="tabular-nums text-slate-400">{hrDocs.length}</span>
                        </button>
                        <button type="button" onClick={() => setViewDocsData({ isOpen: true, employee: emp, type: 'employee' })} className="inline-flex h-10 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50">
                          <FileText size={14} className="text-emerald-600" aria-hidden="true" /> Uploads <span className="tabular-nums text-slate-400">{selfDocs.length}</span>
                        </button>
                      </div>
                      <div className="mt-2 flex items-center gap-2">
                        <button type="button" onClick={() => openEditModal(emp)} className="inline-flex h-10 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#246BDE] text-xs font-semibold text-white transition-colors hover:bg-[#1A56B7]">
                          <Edit2 size={14} aria-hidden="true" /> Edit
                        </button>
                        <button type="button" onClick={() => handleGenerateOverride(emp)} className="inline-flex h-10 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 text-xs font-semibold text-amber-800 transition-colors hover:bg-amber-100">
                          <KeyRound size={14} aria-hidden="true" /> Unlock code
                        </button>
                        {activeTab === 'active' && (
                          <button type="button" onClick={() => openTerminateModal(emp)} aria-label={`Terminate ${emp.full_name}`} title="Terminate access" className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-700 transition-colors hover:bg-rose-100">
                            <UserX size={15} aria-hidden="true" />
                          </button>
                        )}
                        <button type="button" onClick={() => openDeleteModal(emp)} aria-label={`Delete ${emp.full_name}`} title="Delete permanently" className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-rose-300 bg-white text-rose-700 transition-colors hover:bg-rose-50">
                          <Trash2 size={15} aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>

              {/* ---------- Desktop table (>= xl): 6 columns that fit beside the sidebar;
                   Actions is pinned right so it can never scroll out of reach ---------- */}
              <div className="shm-dir-table hidden overflow-x-auto xl:block" onScroll={(e) => e.currentTarget.classList.toggle('is-scrolled', e.currentTarget.scrollLeft + e.currentTarget.clientWidth < e.currentTarget.scrollWidth - 1)}>
              <div className="min-w-[860px]" role="table" aria-label="Employees">
                <div role="row" className={`${gridColumnsClass} sticky top-0 z-10 border-b border-slate-200/80 bg-[#F8FAFC]/95 px-5 py-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500 backdrop-blur`}>
                  <div role="columnheader">Employee</div>
                  <div role="columnheader">Role &amp; work mode</div>
                  <div role="columnheader">Documents</div>
                  <div role="columnheader">Status</div>
                  <div role="columnheader" className="hidden 2xl:block">Device</div>
                  <div role="columnheader" className="shm-dir-sticky text-right">Actions</div>
                </div>

                <div className="divide-y divide-slate-100">
                  {filteredEmployees.map((emp) => {
                    const hrDocs = hrDocsFor(emp);
                    const selfDocs = emp.employee_uploaded_docs || [];
                    return (
                      <div role="row" key={emp.id} onClick={() => setDetailsId(emp.id)} className={`${gridColumnsClass} shm-dir-row group relative cursor-pointer px-5 py-3.5 text-xs`}>
                        <div role="cell" className="min-w-0">
                          <button
                            type="button"
                            onClick={(ev) => { ev.stopPropagation(); setDetailsId(emp.id); }}
                            aria-haspopup="dialog"
                            aria-label={`View details for ${emp.full_name}`}
                            className="-m-1 flex w-[calc(100%+8px)] min-w-0 cursor-pointer items-center gap-3 rounded-lg p-1 text-left focus-visible:outline-2 focus-visible:outline-[#246BDE]"
                          >
                          <DirAvatar emp={emp} />
                          <div className="min-w-0">
                            <p className="truncate text-[13px] font-semibold text-[#0F172A] group-hover:text-[#1A56B7]" title={emp.full_name}>{emp.full_name}</p>
                            <p className="truncate text-[11.5px] text-slate-500" title={emp.email}>{emp.email}</p>
                            <p className="mt-0.5 inline-block rounded bg-slate-100 px-1.5 font-mono text-[10.5px] text-slate-500">{emp.employee_id}</p>
                          </div>
                          </button>
                        </div>

                        <div role="cell" className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <RoleChip role={emp.role} />
                            <WorkMode mode={emp.work_mode} />
                          </div>
                          <p className="mt-1 truncate text-xs text-slate-600" title={emp.designation || 'Specialist'}>{emp.designation || 'Specialist'}</p>
                        </div>

                        <div role="cell" className="flex items-center gap-1.5" onClick={(ev) => ev.stopPropagation()}>
                          <button type="button" onClick={() => setViewDocsData({ isOpen: true, employee: emp, type: 'hr' })} title="HR documents" aria-label={`HR documents for ${emp.full_name}: ${hrDocs.length}`} className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-700 transition-colors hover:border-[#BFD3F5] hover:bg-blue-50/60">
                            <Paperclip size={12} className="text-[#246BDE]" aria-hidden="true" /> <span className="tabular-nums">{hrDocs.length}</span>
                          </button>
                          <button type="button" onClick={() => setViewDocsData({ isOpen: true, employee: emp, type: 'employee' })} title="Employee uploads" aria-label={`Uploads by ${emp.full_name}: ${selfDocs.length}`} className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-700 transition-colors hover:border-emerald-200 hover:bg-emerald-50/60">
                            <FileText size={12} className="text-emerald-600" aria-hidden="true" /> <span className="tabular-nums">{selfDocs.length}</span>
                          </button>
                        </div>

                        <div role="cell" className="min-w-0">
                          <StatusPill emp={emp} />
                          <p className="mt-1 whitespace-nowrap text-[11px] tabular-nums text-slate-500">
                            {activeTab === 'past' ? 'Exited' : 'Joined'} {fmtDate(dateFor(emp))}
                          </p>
                        </div>

                        <div role="cell" className="hidden min-w-0 2xl:block">
                          {emp.bound_device_fingerprint ? (
                            <div className="min-w-0">
                              <p className="flex items-center gap-1.5 font-mono text-[11px] text-slate-800" title={emp.bound_device_fingerprint}>
                                <Cpu size={12} className="shrink-0 text-[#246BDE]" aria-hidden="true" />
                                <span className="truncate">{emp.bound_device_fingerprint.slice(0, 12)}…</span>
                              </p>
                              <p className="mt-0.5 truncate font-mono text-[10.5px] text-slate-400" title={emp.bound_ip || ''}>{emp.bound_ip || 'IP bound'}</p>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">Not bound</span>
                          )}
                        </div>

                        <div role="cell" className="shm-dir-sticky flex items-center justify-end gap-2" onClick={(ev) => ev.stopPropagation()}>
                          {isPendingEmp(emp) && (
                            <Link to={`/admin/onboard-employee?empId=${emp.id}`} title="Onboard with documents" aria-label={`Onboard ${emp.full_name}`} className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[#246BDE] px-2.5 text-[11px] font-semibold text-white shadow-sm transition-colors hover:bg-[#1A56B7] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#246BDE]">
                              Onboard <ArrowRight size={12} aria-hidden="true" />
                            </Link>
                          )}
                          <div className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white p-0.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                            <button type="button" onClick={() => openEditModal(emp)} title="Edit profile & pay" aria-label={`Edit ${emp.full_name}`} className={`${iconBtn} text-slate-600 hover:bg-blue-50 hover:text-[#1A56B7]`}>
                              <Edit2 size={14} aria-hidden="true" />
                            </button>
                            <button type="button" onClick={() => handleGenerateOverride(emp)} title="Generate unlock code" aria-label={`Generate unlock code for ${emp.full_name}`} className={`${iconBtn} text-amber-600 hover:bg-amber-50 hover:text-amber-700`}>
                              <KeyRound size={14} aria-hidden="true" />
                            </button>
                            <span className="mx-0.5 h-5 w-px bg-slate-200" aria-hidden="true" />
                            {activeTab === 'active' ? (
                              <button type="button" onClick={() => openTerminateModal(emp)} title="Terminate access" aria-label={`Terminate ${emp.full_name}`} className={`${iconBtn} text-slate-400 hover:bg-rose-50 hover:text-rose-600`}>
                                <UserX size={14} aria-hidden="true" />
                              </button>
                            ) : (
                              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-200" title="Already terminated" aria-hidden="true">
                                <UserX size={14} />
                              </span>
                            )}
                            <button type="button" onClick={() => openDeleteModal(emp)} title="Delete permanently" aria-label={`Delete ${emp.full_name}`} className={`${iconBtn} text-rose-500 hover:bg-rose-50 hover:text-rose-700`}>
                              <Trash2 size={14} aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        {!initialLoad && filteredEmployees.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-[#F8FAFC] px-5 py-3 text-xs text-slate-500">
            <span>
              Showing <strong className="font-semibold text-slate-800">{firstShown}–{lastShown}</strong> of{' '}
              <strong className="font-semibold text-slate-800">{matchTotal}</strong> {activeTab === 'active' ? 'active' : 'past'} employees
            </span>
            {pageCount > 1 && (
              <div className="flex items-center gap-2">
                <button type="button" aria-label="Previous page" disabled={page <= 1 || loading} onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40">
                  <ChevronLeft size={15} aria-hidden="true" />
                </button>
                <span className="tabular-nums">Page {page} of {pageCount}</span>
                <button type="button" aria-label="Next page" disabled={page >= pageCount || loading} onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
                  className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40">
                  <ChevronRight size={15} aria-hidden="true" />
                </button>
              </div>
            )}
            <Link to="/admin/onboard-employee" className="font-semibold text-[#246BDE] hover:text-[#1A56B7] hover:underline">Onboard employees</Link>
          </div>
        )}
      </section>

      {/* EMPLOYEE DETAILS DRAWER (closes itself if the record leaves the list) */}
      {(() => {
        const detailsEmp = detailsId ? employees.find((x) => x.id === detailsId) : null;
        if (!detailsEmp) return null;
        return (
          <EmployeeDetailsDrawer
            employee={detailsEmp}
            hrDocsCount={hrDocsFor(detailsEmp).length}
            isPastTab={activeTab === 'past'}
            suspendKeys={isEditModalOpen || isTerminateModalOpen || isOverrideModalOpen || viewDocsData.isOpen}
            onClose={() => setDetailsId(null)}
            onEdit={() => openEditModal(detailsEmp)}
            onUnlock={() => handleGenerateOverride(detailsEmp)}
            onTerminate={() => openTerminateModal(detailsEmp)}
            onViewDocs={(type) => setViewDocsData({ isOpen: true, employee: detailsEmp, type })}
          />
        );
      })()}

      {/* ADD EMPLOYEE MODAL (mounted only while open so each open starts clean) */}
      {isAddOpen && (
        <AddEmployeeModal
          open
          onClose={() => setIsAddOpen(false)}
          onCreated={(msg) => {
            showFeedback('success', msg);
            if (activeTab !== 'active') { setActiveTab('active'); setPage(1); }
            else fetchEmployees();
          }}
        />
      )}

      {/* OVERRIDE MODAL */}
      {isOverrideModalOpen && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md overflow-y-auto animate-in fade-in">
          <div className="w-full max-w-md bg-white rounded-3xl p-6 sm:p-8 shadow-2xl border border-slate-100 space-y-5 text-center my-auto">
            <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
              <KeyRound size={24} />
            </div>
            <div>
              <h3 className="font-display text-lg font-bold text-[#0B1B3A]">Security Bypass Override Code</h3>
              <p className="text-xs text-slate-500 mt-1 font-medium">
                Valid for unlocking {selectedEmp?.full_name} and resetting device bindings.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-slate-950 text-cyan-300 font-mono text-2xl font-black tracking-widest flex items-center justify-between border border-slate-800">
              <span>{generatedOverrideCode}</span>
              <button
                type="button"
                onClick={copyOverrideCode}
                className="p-2 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs font-sans font-bold flex items-center gap-1 cursor-pointer transition-colors"
              >
                {copied ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setIsOverrideModalOpen(false)}
              className="w-full py-3 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs cursor-pointer transition-colors"
            >
              Close
            </button>
          </div>
        </div>,
        document.body
      )}

      {/* EDIT MODAL — sends only changed fields to PUT /employees/:id */}
      {isEditModalOpen && (() => {
        const editEmp = employees.find((x) => x.id === editEmpId);
        if (!editEmp) return null;
        return (
          <EditEmployeeModal
            employee={editEmp}
            onClose={() => { setIsEditModalOpen(false); setEditEmpId(null); }}
            onSaved={handleEmployeeSaved}
          />
        );
      })()}

      {/* TERMINATE MODAL — reason + confirmation; posts to /employees/terminate/:id */}
      {isTerminateModalOpen && selectedEmp && (
        <TerminateEmployeeModal
          employee={selectedEmp}
          onClose={() => setIsTerminateModalOpen(false)}
          onTerminated={(msg) => { showFeedback('success', msg); fetchEmployees(); }}
        />
      )}

      {/* DELETE MODAL — permanent removal of the employee and all their data */}
      {deleteModal.open && deleteModal.emp && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md overflow-y-auto animate-in fade-in">
          <div className="w-full max-w-md bg-white rounded-3xl p-6 sm:p-7 shadow-2xl border border-slate-100 space-y-5 my-auto">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-rose-100 text-rose-600">
                <Trash2 size={20} />
              </span>
              <div className="min-w-0">
                <h3 className="font-display text-lg font-bold text-[#0B1B3A]">Delete employee permanently?</h3>
                <p className="mt-1 text-sm text-slate-600">
                  This permanently removes <strong className="text-slate-800">{deleteModal.emp.full_name}</strong> and <strong>all their data</strong> — attendance, leave, payroll, tasks, documents, face enrollment and login. <strong className="text-rose-600">This cannot be undone.</strong>
                </p>
                <p className="mt-2 text-xs text-slate-500">To terminate access while keeping records, use <strong>Terminate</strong> instead.</p>
              </div>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-600">Type <span className="font-bold text-rose-600">DELETE</span> to confirm</label>
              <input
                type="text"
                autoFocus
                value={deleteModal.confirmText}
                onChange={(e) => setDeleteModal((m) => ({ ...m, confirmText: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-rose-400 focus:outline-none focus:ring-2 focus:ring-rose-100"
                placeholder="DELETE"
              />
            </div>
            <div className="flex gap-3">
              <button type="button" onClick={closeDeleteModal} disabled={deleteModal.loading} className="flex-1 rounded-lg border border-slate-200 bg-white py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60">
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDelete}
                disabled={deleteModal.loading || deleteModal.confirmText.trim().toUpperCase() !== 'DELETE'}
                className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-rose-600 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {deleteModal.loading ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />}
                Delete permanently
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* VIEW DOCS MODAL */}
      {viewDocsData.isOpen && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md overflow-y-auto animate-in fade-in">
          <div className="w-full max-w-lg bg-white rounded-3xl p-6 sm:p-8 shadow-2xl border border-slate-100 space-y-5 my-auto max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="font-display text-lg font-bold text-[#0B1B3A]">
                  {viewDocsData.type === 'hr' ? 'HR Submitted Documentation' : 'Employee Self-Uploaded Documents'}
                </h3>
                <span className="text-xs text-slate-400 font-medium">{viewDocsData.employee?.full_name}</span>
              </div>
              <button onClick={() => setViewDocsData({ isOpen: false, employee: null, type: 'hr' })} className="p-2 text-slate-400 hover:text-slate-700 cursor-pointer">
                <X size={18} />
              </button>
            </div>

            <div className="space-y-2 max-h-72 overflow-y-auto">
              {viewDocsData.type === 'hr' ? (
                (() => {
                  let docs = [];
                  try {
                    docs = typeof viewDocsData.employee?.documents === 'string' ? JSON.parse(viewDocsData.employee?.documents) : (viewDocsData.employee?.documents || []);
                  } catch {
                    docs = [];
                  }
                  if (!Array.isArray(docs)) docs = [];

                  // Include direct documents if present
                  if (viewDocsData.employee?.offer_letter_url && !docs.some(d => (d.url || d) === viewDocsData.employee.offer_letter_url)) {
                    docs.push({ name: 'Signed Offer Letter', url: viewDocsData.employee.offer_letter_url });
                  }
                  if (viewDocsData.employee?.pan_doc_url && !docs.some(d => (d.url || d) === viewDocsData.employee.pan_doc_url)) {
                    docs.push({ name: 'PAN Card', url: viewDocsData.employee.pan_doc_url });
                  }
                  if (viewDocsData.employee?.id_proof_url && !docs.some(d => (d.url || d) === viewDocsData.employee.id_proof_url)) {
                    docs.push({ name: 'Government ID / Aadhaar Card', url: viewDocsData.employee.id_proof_url });
                  }

                  if (docs.length === 0) return <p className="text-xs text-slate-400 text-center py-6">No HR documents filed.</p>;
                  return docs.map((d, i) => {
                    const docUrl = d.url || (typeof d === 'string' ? d : '');
                    const docName = d.name || d.filename || (typeof d === 'string' ? d.split('/').pop() : `Document #${i + 1}`);
                    return (
                      <div
                        key={i}
                        className="p-3 bg-slate-50 hover:bg-slate-100 rounded-2xl flex items-center justify-between text-xs font-bold text-slate-800 transition-colors border border-slate-200"
                      >
                        <span className="truncate pr-2">{docName}</span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => viewProtectedFile(docUrl, docName)}
                            className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
                            title="View / Preview Document"
                          >
                            <Eye size={15} />
                          </button>
                          <button
                            type="button"
                            onClick={() => downloadProtectedFile(docUrl, docName)}
                            className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 transition-colors cursor-pointer"
                            title="Download Document"
                          >
                            <ExternalLink size={15} />
                          </button>
                        </div>
                      </div>
                    );
                  });
                })()
              ) : (
                (() => {
                  const docs = viewDocsData.employee?.employee_uploaded_docs || [];
                  if (docs.length === 0) return <p className="text-xs text-slate-400 text-center py-6">No employee documents uploaded.</p>;
                  return docs.map((d, i) => {
                    const docName = d.file_name || d.doc_name || d.name || (d.file_url ? d.file_url.split('/').pop() : `Document #${i + 1}`);
                    const docUrl = d.file_url || '';
                    return (
                      <div
                        key={d.id || i}
                        className="p-3 bg-slate-50 hover:bg-slate-100 rounded-2xl flex items-center justify-between text-xs font-bold text-slate-800 transition-colors border border-slate-200"
                      >
                        <div className="flex items-center gap-2 truncate pr-2">
                          <span className="truncate">{docName}</span>
                          {d.uploaded_at && (
                            <span className="text-[10px] text-slate-400 font-mono font-normal shrink-0">
                              • {new Date(d.uploaded_at).toLocaleDateString()}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => viewProtectedFile(docUrl, docName)}
                            className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
                            title="View / Preview Document"
                          >
                            <Eye size={15} />
                          </button>
                          <button
                            type="button"
                            onClick={() => downloadProtectedFile(docUrl, docName)}
                            className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 transition-colors cursor-pointer"
                            title="Download Document"
                          >
                            <ExternalLink size={15} />
                          </button>
                        </div>
                      </div>
                    );
                  });
                })()
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

    </div>
  );
}
