import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import AddEmployeeModal from '../../components/modals/AddEmployeeModal';
import EmployeeDetailsDrawer from './EmployeeDetailsDrawer';
import EditEmployeeModal from '../../components/modals/EditEmployeeModal';
import TerminateEmployeeModal from '../../components/modals/TerminateEmployeeModal';
import {
  Users, Search, FileText, KeyRound, AlertTriangle, X, Edit2, UserX, Copy, Check,
  ExternalLink, Cpu, Globe, Eye, Paperclip, CheckCircle2, UserCheck, UserPlus,
  Building2, Home, ArrowRight, ChevronLeft, ChevronRight, Trash2, CalendarX2
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import {
  ProtectedAvatar,
  viewProtectedFile,
  downloadProtectedFile
} from '../../utils/fileClient';
import {
  PageHeader, Card, CardHeader, CardFooter, StatCard, Button, IconButton, Badge,
  EmptyState, SkeletonRows, Toolbar, THead, TH, TR, TD, RowActions, Meter, TABLE, FIELD, cn, notify
} from '../../components/ui';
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

// Role -> Badge tone (SHM brand family; navy for HR)
const ROLE_TONE = { Staff: 'brand', Intern: 'info', HR: 'navy', Accountant: 'neutral' };

// Status -> Badge tone (always labelled)
const STATUS_TONE = { Terminated: 'danger', Pending: 'warning', Locked: 'warning', Active: 'success' };

const DIR_PAGE_SIZE = 25;
const isPendingEmp = (emp) => emp.status === 'Pending' || emp.status === 'Registered';

function StatusPill({ emp }) {
  const key = emp.status === 'Terminated' ? 'Terminated' : emp.status === 'Locked' ? 'Locked' : isPendingEmp(emp) ? 'Pending' : 'Active';
  return <Badge tone={STATUS_TONE[key]} dot>{key}</Badge>;
}

function RoleChip({ role }) {
  return <Badge tone={ROLE_TONE[role] || 'neutral'} size="xs">{role}</Badge>;
}

function WorkMode({ mode }) {
  const m = mode || 'Onsite';
  const icon = m === 'Work From Home' ? Home : m === 'Hybrid' ? Globe : Building2;
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 text-xs text-ink-2">
      {React.createElement(icon, { size: 13, className: 'shrink-0 text-ink-4', 'aria-hidden': true })}
      <span className="truncate">{m}</span>
    </span>
  );
}

function DirAvatar({ emp, size = 'h-9 w-9' }) {
  return (
    <span className={cn(size, 'flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-50 text-xs font-semibold text-brand-600 ring-1 ring-inset ring-brand-100')}>
      <ProtectedAvatar src={emp.avatar_url} alt={emp.full_name} fallback={(emp.full_name || 'E').charAt(0).toUpperCase()} className="h-full w-full rounded-full object-cover" />
    </span>
  );
}

// Compact icon-only action (row actions, document rows). Built locally because the shared
// IconButton's variant colours can't be re-toned per action without class conflicts.
const ROW_ICON_TONES = {
  neutral: 'text-ink-3 hover:bg-muted hover:text-ink',
  brand: 'text-ink-3 hover:bg-brand-50 hover:text-brand-600',
  view: 'text-brand-500 hover:bg-brand-50 hover:text-brand-600',
  danger: 'text-ink-3 hover:bg-danger-50 hover:text-danger-600',
  'danger-strong': 'text-danger-600 hover:bg-danger-50 hover:text-danger-700',
  'danger-outline': 'border border-danger-200 bg-surface text-danger-600 shadow-card hover:bg-danger-50 hover:text-danger-700'
};

function RowIconButton({ icon, label, title, tone = 'neutral', size = 'sm', className, ...rest }) {
  const Icon = icon;
  return (
    <button
      type="button"
      aria-label={label}
      title={title || label}
      className={cn(
        'flex shrink-0 cursor-pointer items-center justify-center rounded-control transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500',
        size === 'lg' ? 'h-10 w-10' : 'h-8 w-8 max-sm:h-10 max-sm:w-10',
        ROW_ICON_TONES[tone],
        className
      )}
      {...rest}
    >
      <Icon size={size === 'lg' ? 16 : 14} aria-hidden="true" />
    </button>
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
      notify.error('Couldn’t load the directory', err.message);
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
    return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
  };
  const isPast = activeTab === 'past';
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

  // Shared overlay + panel look for the directory's own dialogs
  const overlayCls = 'fixed inset-0 z-[9999] flex items-end justify-center bg-brand-950/50 sm:items-center sm:p-4';
  const panelCls = 'shm-sheet glass-strong flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[24px] sm:max-h-[90vh] sm:rounded-card';
  const sheetHandle = <span className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-line-strong sm:hidden" aria-hidden="true" />;
  const sheetFooterCls = 'flex shrink-0 flex-col-reverse gap-2 border-t border-line bg-subtle px-5 py-3 pb-[max(0.75rem,var(--sab))] sm:flex-row sm:items-center sm:justify-end [&>*]:w-full sm:[&>*]:w-auto';
  const segBtn = (on) => cn(
    'inline-flex h-10 shrink-0 sm:h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[6px] px-3 text-[13px] font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500',
    on ? 'bg-surface text-ink shadow-card' : 'text-ink-3 hover:text-ink'
  );

  return (
    <div className="flex flex-col gap-6">

      {/* ================= Page header ================= */}
      <PageHeader
        eyebrow="Organization roster"
        title="Employee directory"
        description="Manage profiles, documents, device bindings and security unlock codes."
        actions={
          <Button icon={UserPlus} onClick={() => setIsAddOpen(true)} aria-haspopup="dialog">
            Add employee
          </Button>
        }
        tabs={
          <div role="tablist" aria-label="Directory view" className="inline-flex w-fit items-center gap-0.5 rounded-control bg-muted p-0.5">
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
                  className={segBtn(on)}
                >
                  {t.label}
                  <span className={cn('rounded-full px-1.5 text-[11px] font-semibold tabular-nums', on ? 'bg-brand-50 text-brand-600' : 'bg-surface/70 text-ink-3')}>{t.count}</span>
                </button>
              );
            })}
          </div>
        }
      />

      {/* ================= Summary cards ================= */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Directory summary">
        <StatCard label="Active employees" value={activeCount} icon={UserCheck} tone="success" hint={pendingCount > 0 ? `${pendingCount} pending onboarding` : 'Currently on the roster'} loading={initialLoad} chart={activeCount > 0 && pendingCount > 0 ? <Meter value={activeCount - pendingCount} max={activeCount} tone="success" label="Fully onboarded share of active employees" /> : null} />
        <StatCard label="Past / terminated" value={pastCount} icon={UserX} tone="danger" hint="Access revoked" loading={initialLoad} />
        <StatCard label="Device bound" value={boundCount} icon={Cpu} tone="brand" hint={`of ${matchTotal} in this view`} loading={initialLoad} chart={matchTotal > 0 ? <Meter value={boundCount} max={matchTotal} label="Device-bound share of this view" /> : null} />
        <StatCard label="Work from home" value={wfhCount} icon={Home} tone="navy" hint={`of ${matchTotal} in this view`} loading={initialLoad} chart={matchTotal > 0 ? <Meter value={wfhCount} max={matchTotal} tone="navy" label="Work-from-home share of this view" /> : null} />
      </section>

      {/* ================= Feedback ================= */}
      {feedback.text && (
        <div role="status" className={cn('flex items-start gap-2.5 rounded-card border px-4 py-3 text-[13px] font-medium leading-5', feedback.type === 'error' ? 'border-danger-200 bg-danger-50 text-danger-700' : 'border-success-200 bg-success-50 text-success-700')}>
          {feedback.type === 'error'
            ? <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            : <CheckCircle2 size={16} className="mt-0.5 shrink-0" aria-hidden="true" />}
          <span className="min-w-0 break-words">{feedback.text}</span>
        </div>
      )}

      {/* ================= Directory card ================= */}
      <Card className="overflow-hidden">
        <CardHeader
          icon={Users}
          title={activeTab === 'active' ? 'Active employees' : 'Past employees'}
          description={initialLoad ? 'Loading…' : `Showing ${firstShown}–${lastShown} of ${matchTotal}${matchTotal !== totalForTab ? ` (filtered from ${totalForTab})` : ''}`}
        />

        {/* Toolbar */}
        <Toolbar className="justify-between gap-3">
          <div className="shm-no-scrollbar inline-flex min-w-0 max-w-full items-center gap-0.5 overflow-x-auto rounded-control bg-muted p-0.5" role="radiogroup" aria-label="Filter by role">
            {ROLE_FILTERS.map((r) => {
              const on = roleFilter === r.value;
              return (
                <button
                  key={r.value || 'all'}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => { setRoleFilter(r.value); setPage(1); }}
                  className={segBtn(on)}
                >
                  {r.label}
                </button>
              );
            })}
          </div>

          <label className="relative block w-full sm:w-72">
            <span className="sr-only">Search employees</span>
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-4" aria-hidden="true" />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search name, ID, email, title…"
              className={cn(FIELD.input, 'pl-9 pr-8 max-sm:pr-11')}
            />
            {searchTerm && (
              <button type="button" onClick={() => setSearchTerm('')} aria-label="Clear search" className="absolute right-1.5 top-1/2 flex h-6 w-6 max-sm:right-1 max-sm:h-9 max-sm:w-9 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-ink-4 transition-colors hover:bg-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-brand-500">
                <X size={13} aria-hidden="true" />
              </button>
            )}
          </label>
        </Toolbar>

        <div className={cn('transition-opacity duration-200', loading && !initialLoad ? 'opacity-60' : 'opacity-100')} aria-busy={loading}>
          {initialLoad ? (
            <SkeletonRows rows={6} className="p-5" />
          ) : filteredEmployees.length === 0 ? (
            <EmptyState
              icon={Search}
              title={searchTerm ? 'No matches' : 'No employees here yet'}
              description={searchTerm ? `Nothing matches “${searchTerm}”. Try a different name, ID or email.` : activeTab === 'past' ? 'Terminated employees will appear here.' : 'Add or onboard employees to see them here.'}
              action={!searchTerm && activeTab === 'active' ? <Button icon={UserPlus} onClick={() => setIsAddOpen(true)} aria-haspopup="dialog">Add employee</Button> : null}
            />
          ) : (
            <>
              {/* ---------- Mobile / tablet / small-laptop cards (< xl) ---------- */}
              <ul className="divide-y divide-line xl:hidden">
                {filteredEmployees.map((emp) => {
                  const hrDocs = hrDocsFor(emp);
                  const selfDocs = emp.employee_uploaded_docs || [];
                  return (
                    <li key={emp.id} className="px-4 py-4 sm:px-5">
                      <button
                        type="button"
                        onClick={() => setDetailsId(emp.id)}
                        aria-haspopup="dialog"
                        aria-label={`View details for ${emp.full_name}`}
                        className="-m-1.5 flex w-[calc(100%+12px)] cursor-pointer items-start gap-3 rounded-lg p-1.5 text-left transition-colors hover:bg-subtle focus-visible:outline-2 focus-visible:outline-brand-500"
                      >
                        <DirAvatar emp={emp} size="h-11 w-11" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <h3 className="truncate text-sm font-semibold text-ink">{emp.full_name}</h3>
                              <p className="truncate text-[13px] text-ink-3">{emp.designation || 'Specialist'}</p>
                            </div>
                            <StatusPill emp={emp} />
                          </div>
                          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                            <RoleChip role={emp.role} />
                            <span className="font-mono text-xs text-ink-3">{emp.employee_id}</span>
                            <WorkMode mode={emp.work_mode} />
                          </div>
                        </div>
                      </button>

                      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5 rounded-lg border border-line bg-subtle px-3 py-2.5 text-[13px]">
                        <div className="min-w-0">
                          <dt className="text-xs font-medium text-ink-3">Email</dt>
                          <dd className="truncate text-ink-2">{emp.email}</dd>
                        </div>
                        <div>
                          <dt className="text-xs font-medium text-ink-3">{isPast ? 'Terminated on' : 'Joined'}</dt>
                          <dd className={cn('tabular-nums', isPast ? 'font-semibold text-danger-700' : 'text-ink-2')}>{fmtDate(dateFor(emp))}</dd>
                        </div>
                        {isPast && (
                          <div className="col-span-2 min-w-0">
                            <dt className="text-xs font-medium text-ink-3">Reason</dt>
                            <dd className="line-clamp-2 break-words text-ink-2" title={emp.termination_reason || undefined}>{emp.termination_reason || '—'}</dd>
                          </div>
                        )}
                        <div className="col-span-2 min-w-0">
                          <dt className="text-xs font-medium text-ink-3">Device</dt>
                          <dd className="flex min-w-0 items-center gap-1.5 text-ink-2">
                            {emp.bound_device_fingerprint
                              ? <><Cpu size={12} className="shrink-0 text-brand-500" aria-hidden="true" /> Bound{emp.bound_ip ? <span className="truncate font-mono text-xs text-ink-3">· {emp.bound_ip}</span> : null}</>
                              : <span className="text-ink-3">Not bound</span>}
                          </dd>
                        </div>
                      </dl>

                      {isPendingEmp(emp) && (
                        <Link to={`/admin/onboard-employee?empId=${emp.id}`} className="mt-3 flex h-10 items-center justify-between rounded-lg border border-warning-200 bg-warning-50 px-3 text-[13px] font-medium text-warning-700 transition-colors hover:border-warning-600/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 max-sm:h-auto max-sm:min-h-11 max-sm:gap-2 max-sm:py-2">
                          <span className="min-w-0">Pending onboarding — add documents</span>
                          <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-brand-600">Onboard <ArrowRight size={13} aria-hidden="true" /></span>
                        </Link>
                      )}
                      <div className="mt-3 flex items-center gap-2">
                        <Button variant="secondary" size="lg" icon={Paperclip} onClick={() => setViewDocsData({ isOpen: true, employee: emp, type: 'hr' })} className="flex-1 max-sm:h-11">
                          HR docs <span className="tabular-nums text-ink-3">{hrDocs.length}</span>
                        </Button>
                        <Button variant="secondary" size="lg" icon={FileText} onClick={() => setViewDocsData({ isOpen: true, employee: emp, type: 'employee' })} className="flex-1 max-sm:h-11">
                          Uploads <span className="tabular-nums text-ink-3">{selfDocs.length}</span>
                        </Button>
                      </div>
                      {/* Below ~380px the four actions can't share one row: Edit + Unlock on top, danger actions below */}
                      <div className="mt-2 flex items-center gap-2 max-[379px]:grid max-[379px]:grid-cols-2">
                        <Button size="lg" icon={Edit2} onClick={() => openEditModal(emp)} className="flex-1 max-sm:h-11">
                          Edit
                        </Button>
                        <Button variant="secondary" size="lg" icon={KeyRound} onClick={() => handleGenerateOverride(emp)} className="flex-1 max-sm:h-11 max-[379px]:px-2.5">
                          Unlock code
                        </Button>
                        {activeTab === 'active' && (
                          <IconButton size="lg" variant="danger-soft" icon={UserX} onClick={() => openTerminateModal(emp)} label={`Terminate ${emp.full_name}`} title="Terminate access" className="max-sm:h-11 max-sm:w-11 max-[379px]:w-full" />
                        )}
                        <RowIconButton size="lg" tone="danger-outline" icon={Trash2} onClick={() => openDeleteModal(emp)} label={`Delete ${emp.full_name}`} title="Delete permanently" className="max-sm:h-11 max-sm:w-11 max-[379px]:w-full" />
                      </div>
                    </li>
                  );
                })}
              </ul>

              {/* ---------- Desktop table (>= xl): Device joins at 2xl;
                   Actions is pinned right so it can never scroll out of reach ---------- */}
              <div className={cn(TABLE.wrap, TABLE.scroll, 'shm-dir-table hidden xl:block')} onScroll={(e) => e.currentTarget.classList.toggle('is-scrolled', e.currentTarget.scrollLeft + e.currentTarget.clientWidth < e.currentTarget.scrollWidth - 1)}>
                <table className={cn(TABLE.table, 'min-w-[860px] [&>tbody>tr:last-child>td]:border-b-0')} aria-label="Employees">
                  <THead>
                    <tr>
                      <TH>Employee</TH>
                      <TH>Role &amp; work mode</TH>
                      <TH numeric>Documents</TH>
                      <TH>Status</TH>
                      {isPast && <TH>Terminated on</TH>}
                      <TH className="hidden 2xl:table-cell">Device</TH>
                      <TH className="shm-dir-sticky"><span className="block text-right">Actions</span></TH>
                    </tr>
                  </THead>

                  <tbody>
                    {filteredEmployees.map((emp) => {
                      const hrDocs = hrDocsFor(emp);
                      const selfDocs = emp.employee_uploaded_docs || [];
                      return (
                        <TR key={emp.id} onClick={() => setDetailsId(emp.id)} className="shm-dir-row group cursor-pointer">
                          <TD className="max-w-[280px]">
                            <button
                              type="button"
                              onClick={(ev) => { ev.stopPropagation(); setDetailsId(emp.id); }}
                              aria-haspopup="dialog"
                              aria-label={`View details for ${emp.full_name}`}
                              className="-m-1 flex w-[calc(100%+8px)] min-w-0 cursor-pointer items-center gap-3 rounded-lg p-1 text-left focus-visible:outline-2 focus-visible:outline-brand-500"
                            >
                              <DirAvatar emp={emp} />
                              <div className="min-w-0 leading-5">
                                <p className="truncate text-sm font-medium text-ink group-hover:text-brand-600" title={emp.full_name}>{emp.full_name}</p>
                                <p className="truncate text-xs text-ink-3" title={emp.email}>{emp.email}</p>
                                {emp.employee_id && <p className="font-mono text-[11px] leading-4 text-ink-4">{emp.employee_id}</p>}
                              </div>
                            </button>
                          </TD>

                          <TD className="max-w-[220px]">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <RoleChip role={emp.role} />
                              <WorkMode mode={emp.work_mode} />
                            </div>
                            <p className="mt-1 truncate text-[13px] text-ink-2" title={emp.designation || 'Specialist'}>{emp.designation || 'Specialist'}</p>
                          </TD>

                          <TD numeric onClick={(ev) => ev.stopPropagation()}>
                            <div className="flex items-center justify-end gap-1.5">
                              <button type="button" onClick={() => setViewDocsData({ isOpen: true, employee: emp, type: 'hr' })} title="HR documents" aria-label={`HR documents for ${emp.full_name}: ${hrDocs.length}`} className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-line bg-surface px-2 text-xs font-medium text-ink-2 transition-colors hover:border-brand-200 hover:bg-brand-50/60 hover:text-ink focus-visible:outline-2 focus-visible:outline-brand-500">
                                <Paperclip size={12} className="text-brand-500" aria-hidden="true" /> <span className="tabular-nums">{hrDocs.length}</span>
                              </button>
                              <button type="button" onClick={() => setViewDocsData({ isOpen: true, employee: emp, type: 'employee' })} title="Employee uploads" aria-label={`Uploads by ${emp.full_name}: ${selfDocs.length}`} className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-line bg-surface px-2 text-xs font-medium text-ink-2 transition-colors hover:border-brand-200 hover:bg-brand-50/60 hover:text-ink focus-visible:outline-2 focus-visible:outline-brand-500">
                                <FileText size={12} className="text-ink-3" aria-hidden="true" /> <span className="tabular-nums">{selfDocs.length}</span>
                              </button>
                            </div>
                          </TD>

                          <TD>
                            <StatusPill emp={emp} />
                            {!isPast && (
                              <p className="mt-1 whitespace-nowrap text-xs tabular-nums text-ink-3">Joined {fmtDate(dateFor(emp))}</p>
                            )}
                          </TD>

                          {isPast && (
                            <TD className="max-w-[220px]">
                              <p className="flex items-center gap-1.5 whitespace-nowrap text-sm font-semibold tabular-nums text-danger-700">
                                <CalendarX2 size={13} className="shrink-0" aria-hidden="true" />{fmtDate(dateFor(emp))}
                              </p>
                              <p className="mt-0.5 truncate text-xs text-ink-3" title={emp.termination_reason || undefined}>{emp.termination_reason || 'No reason recorded'}</p>
                            </TD>
                          )}

                          <TD className="hidden max-w-[180px] 2xl:table-cell">
                            {emp.bound_device_fingerprint ? (
                              <div className="min-w-0">
                                <p className="flex items-center gap-1.5 font-mono text-xs text-ink-2" title={emp.bound_device_fingerprint}>
                                  <Cpu size={12} className="shrink-0 text-brand-500" aria-hidden="true" />
                                  <span className="truncate">{emp.bound_device_fingerprint.slice(0, 12)}…</span>
                                </p>
                                <p className="mt-0.5 truncate font-mono text-[11px] text-ink-3" title={emp.bound_ip || ''}>{emp.bound_ip || 'IP bound'}</p>
                              </div>
                            ) : (
                              <span className="text-[13px] text-ink-3">Not bound</span>
                            )}
                          </TD>

                          <TD className="shm-dir-sticky" onClick={(ev) => ev.stopPropagation()}>
                            <div className="flex items-center justify-end gap-2">
                              {isPendingEmp(emp) && (
                                <Button size="xs" iconRight={ArrowRight} to={`/admin/onboard-employee?empId=${emp.id}`} title="Onboard with documents" aria-label={`Onboard ${emp.full_name}`}>
                                  Onboard
                                </Button>
                              )}
                              <RowActions className="gap-0.5">
                                <RowIconButton icon={Edit2} tone="brand" onClick={() => openEditModal(emp)} title="Edit profile & pay" label={`Edit ${emp.full_name}`} />
                                <RowIconButton icon={KeyRound} onClick={() => handleGenerateOverride(emp)} title="Generate unlock code" label={`Generate unlock code for ${emp.full_name}`} />
                                <span className="mx-0.5 h-5 w-px bg-line" aria-hidden="true" />
                                {activeTab === 'active' ? (
                                  <RowIconButton icon={UserX} tone="danger" onClick={() => openTerminateModal(emp)} title="Terminate access" label={`Terminate ${emp.full_name}`} />
                                ) : (
                                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-ink-4/50" title="Already terminated" aria-hidden="true">
                                    <UserX size={14} />
                                  </span>
                                )}
                                <RowIconButton icon={Trash2} tone="danger-strong" onClick={() => openDeleteModal(emp)} title="Delete permanently" label={`Delete ${emp.full_name}`} />
                              </RowActions>
                            </div>
                          </TD>
                        </TR>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        {!initialLoad && filteredEmployees.length > 0 && (
          <CardFooter className="bg-subtle">
            <span>
              Showing <strong className="font-semibold text-ink">{firstShown}–{lastShown}</strong> of{' '}
              <strong className="font-semibold text-ink">{matchTotal}</strong> {activeTab === 'active' ? 'active' : 'past'} employees
            </span>
            {pageCount > 1 && (
              <div className="flex items-center gap-2">
                <IconButton variant="secondary" size="sm" icon={ChevronLeft} label="Previous page" disabled={page <= 1 || loading} onClick={() => setPage((p) => Math.max(1, p - 1))} />
                <span className="tabular-nums text-ink-2">Page {page} of {pageCount}</span>
                <IconButton variant="secondary" size="sm" icon={ChevronRight} label="Next page" disabled={page >= pageCount || loading} onClick={() => setPage((p) => Math.min(pageCount, p + 1))} />
              </div>
            )}
            <Link to="/admin/onboard-employee" className="rounded-md text-[13px] font-medium text-brand-500 hover:text-brand-600 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500">Onboard employees</Link>
          </CardFooter>
        )}
      </Card>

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
        <div className={overlayCls}>
          <div role="dialog" aria-modal="true" aria-labelledby="override-title" className={cn(panelCls, 'sm:max-w-md')}>
            {sheetHandle}
            <div className="flex shrink-0 items-start gap-3 border-b border-line px-5 py-4">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-500" aria-hidden="true">
                <KeyRound size={18} />
              </span>
              <div className="min-w-0">
                <h3 id="override-title" className="font-display text-base font-semibold leading-6 text-ink">Security bypass override code</h3>
                <p className="mt-0.5 text-[13px] leading-5 text-ink-3">
                  Valid for unlocking {selectedEmp?.full_name} and resetting device bindings.
                </p>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
              <div className="flex items-center justify-between gap-3 rounded-lg border border-line bg-subtle px-4 py-3">
                <span className="min-w-0 break-all font-mono text-2xl font-bold tracking-[0.2em] text-ink tabular-nums max-sm:text-xl max-sm:tracking-[0.12em]">{generatedOverrideCode}</span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={copyOverrideCode}
                  icon={copied ? Check : Copy}
                >
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </Button>
              </div>
            </div>

            <div className={sheetFooterCls}>
              <Button
                variant="secondary"
                onClick={() => setIsOverrideModalOpen(false)}
                className="max-sm:h-11"
              >
                Close
              </Button>
            </div>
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
        <div className={overlayCls}>
          <div role="alertdialog" aria-modal="true" aria-labelledby="delete-emp-title" className={cn(panelCls, 'sm:max-w-md')}>
            {sheetHandle}
            <div className="flex shrink-0 items-start gap-3 border-b border-line px-5 py-4">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-danger-50 text-danger-600" aria-hidden="true">
                <Trash2 size={18} />
              </span>
              <div className="min-w-0">
                <h3 id="delete-emp-title" className="font-display text-base font-semibold leading-6 text-ink">Delete employee permanently?</h3>
                <p className="mt-0.5 text-[13px] leading-5 text-ink-3">This cannot be undone.</p>
              </div>
            </div>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
              <p className="text-sm leading-6 text-ink-2">
                This permanently removes <strong className="font-semibold text-ink">{deleteModal.emp.full_name}</strong> and <strong className="font-semibold text-ink">all their data</strong> — attendance, leave, payroll, tasks, documents, face enrollment and login. <strong className="font-semibold text-danger-700">This cannot be undone.</strong>
              </p>
              <p className="rounded-lg border border-line bg-subtle px-3 py-2 text-[13px] leading-5 text-ink-3">To terminate access while keeping records, use <strong className="font-semibold text-ink-2">Terminate</strong> instead.</p>
              <div>
                <label className={FIELD.label}>Type <span className="font-bold text-danger-700">DELETE</span> to confirm</label>
                <input
                  type="text"
                  autoFocus
                  value={deleteModal.confirmText}
                  onChange={(e) => setDeleteModal((m) => ({ ...m, confirmText: e.target.value }))}
                  className={cn(FIELD.input, 'font-mono tracking-wide')}
                  placeholder="DELETE"
                />
              </div>
            </div>
            <div className={sheetFooterCls}>
              <Button variant="secondary" onClick={closeDeleteModal} disabled={deleteModal.loading} className="max-sm:h-11">
                Cancel
              </Button>
              <Button
                variant="danger"
                onClick={confirmDelete}
                disabled={deleteModal.loading || deleteModal.confirmText.trim().toUpperCase() !== 'DELETE'}
                loading={deleteModal.loading}
                icon={Trash2}
                className="max-sm:h-11"
              >
                Delete permanently
              </Button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* VIEW DOCS MODAL */}
      {viewDocsData.isOpen && createPortal(
        <div className={overlayCls}>
          <div role="dialog" aria-modal="true" aria-labelledby="view-docs-title" className={cn(panelCls, 'sm:max-w-lg')}>
            {sheetHandle}
            <div className="flex shrink-0 items-start justify-between gap-4 border-b border-line px-5 py-4">
              <div className="flex min-w-0 items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-500" aria-hidden="true">
                  {viewDocsData.type === 'hr' ? <Paperclip size={18} /> : <FileText size={18} />}
                </span>
                <div className="min-w-0">
                  <h3 id="view-docs-title" className="font-display text-base font-semibold leading-6 text-ink">
                    {viewDocsData.type === 'hr' ? 'HR submitted documentation' : 'Employee self-uploaded documents'}
                  </h3>
                  <span className="mt-0.5 block truncate text-[13px] text-ink-3">{viewDocsData.employee?.full_name}</span>
                </div>
              </div>
              <IconButton icon={X} label="Close" size="sm" onClick={() => setViewDocsData({ isOpen: false, employee: null, type: 'hr' })} />
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 pb-[max(1rem,var(--sab))]">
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

                  if (docs.length === 0) return <EmptyState compact icon={Paperclip} title="No HR documents filed." />;
                  return (
                    <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line">
                      {docs.map((d, i) => {
                        const docUrl = d.url || (typeof d === 'string' ? d : '');
                        const docName = d.name || d.filename || (typeof d === 'string' ? d.split('/').pop() : `Document #${i + 1}`);
                        return (
                          <li
                            key={i}
                            className="flex items-center justify-between gap-3 px-3 py-2.5 text-[13px] transition-colors hover:bg-subtle"
                          >
                            <span className="flex min-w-0 items-center gap-2.5">
                              <FileText size={15} className="shrink-0 text-ink-4" aria-hidden="true" />
                              <span className="truncate font-medium text-ink">{docName}</span>
                            </span>
                            <div className="flex shrink-0 items-center gap-1">
                              <RowIconButton
                                icon={Eye}
                                tone="view"
                                onClick={() => viewProtectedFile(docUrl, docName)}
                                label="View / Preview Document"
                              />
                              <RowIconButton
                                icon={ExternalLink}
                                onClick={() => downloadProtectedFile(docUrl, docName)}
                                label="Download Document"
                              />
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  );
                })()
              ) : (
                (() => {
                  const docs = viewDocsData.employee?.employee_uploaded_docs || [];
                  if (docs.length === 0) return <EmptyState compact icon={FileText} title="No employee documents uploaded." />;
                  return (
                    <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line">
                      {docs.map((d, i) => {
                        const docName = d.file_name || d.doc_name || d.name || (d.file_url ? d.file_url.split('/').pop() : `Document #${i + 1}`);
                        const docUrl = d.file_url || '';
                        return (
                          <li
                            key={d.id || i}
                            className="flex items-center justify-between gap-3 px-3 py-2.5 text-[13px] transition-colors hover:bg-subtle"
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <FileText size={15} className="shrink-0 text-ink-4" aria-hidden="true" />
                              <div className="min-w-0">
                                <span className="block truncate font-medium text-ink">{docName}</span>
                                {d.uploaded_at && (
                                  <span className="block text-xs tabular-nums text-ink-3">
                                    Uploaded {new Date(d.uploaded_at).toLocaleDateString()}
                                  </span>
                                )}
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              <RowIconButton
                                icon={Eye}
                                tone="view"
                                onClick={() => viewProtectedFile(docUrl, docName)}
                                label="View / Preview Document"
                              />
                              <RowIconButton
                                icon={ExternalLink}
                                onClick={() => downloadProtectedFile(docUrl, docName)}
                                label="Download Document"
                              />
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  );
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
