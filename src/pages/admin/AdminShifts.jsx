import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Clock, Plus, Users, Edit3, Trash2, CheckCircle2,
  AlertCircle, Moon, Sun, Search, X, Loader2, Sparkles,
  Calendar, ShieldCheck, UserCheck, ArrowRight, RefreshCw, Check
} from 'lucide-react';
import { api } from '../../api/client';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import { ProtectedAvatar } from '../../utils/fileClient';

export default function AdminShifts() {

  const [shifts, setShifts] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [modalError, setModalError] = useState('');

  // Modals state
  const [isShiftModalOpen, setIsShiftModalOpen] = useState(false);
  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);
  const [selectedShift, setSelectedShift] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null); // shift pending delete confirmation

  // Form state
  const [shiftForm, setShiftForm] = useState({
    name: '',
    startTime: '09:00',
    endTime: '18:00',
    onTimeCutoff: '09:05',
    lateCutoff: '09:15',
    outOfTimeCutoff: '09:15',
    status: 'Active'
  });

  // Assign form state
  const [selectedUserIds, setSelectedUserIds] = useState([]);
  const [assignSearch, setAssignSearch] = useState('');
  const [assignFilter, setAssignFilter] = useState('all'); // 'all' | 'selected' | 'unassigned'

  // Real-time synchronization
  useRealtimeEvent('shift:created', () => fetchShifts());
  useRealtimeEvent('shift:updated', () => fetchShifts());
  useRealtimeEvent('shift:deleted', () => fetchShifts());
  useRealtimeEvent('shift:assignment_updated', () => fetchShifts());
  useRealtimeEvent('employee:created', () => fetchEmployees());

  useEffect(() => {
    fetchShifts();
    fetchEmployees();
  }, []);

  // Esc closes the open dialog (not while saving)
  useEffect(() => {
    if (!isShiftModalOpen && !isAssignModalOpen && !deleteTarget) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Escape' || actionLoading) return;
      if (deleteTarget) setDeleteTarget(null);
      else if (isAssignModalOpen) setIsAssignModalOpen(false);
      else setIsShiftModalOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isShiftModalOpen, isAssignModalOpen, deleteTarget, actionLoading]);

  const showFeedback = (type, text) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback({ type: '', text: '' }), 5000);
  };

  const fetchShifts = async () => {
    try {
      const res = await api.get('/shifts');
      setShifts(res.shifts || []);
    } catch (err) {
      console.error('Error fetching shifts:', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchEmployees = async () => {
    try {
      const res = await api.get('/employees?tab=active');
      setEmployees(res.employees || []);
    } catch (err) {
      console.error('Error fetching employees:', err);
    }
  };

  // Helper to auto-calculate default cutoffs when start time changes
  const handleStartTimeChange = (newStartTime) => {
    if (/^\d{2}:\d{2}$/.test(newStartTime)) {
      const [h, m] = newStartTime.split(':').map(Number);
      const total = h * 60 + m;
      const onTimeTotal = (total + 5) % 1440;
      const lateTotal = (total + 15) % 1440;
      const onTimeStr = `${String(Math.floor(onTimeTotal / 60)).padStart(2, '0')}:${String(onTimeTotal % 60).padStart(2, '0')}`;
      const lateStr = `${String(Math.floor(lateTotal / 60)).padStart(2, '0')}:${String(lateTotal % 60).padStart(2, '0')}`;
      
      setShiftForm(prev => ({
        ...prev,
        startTime: newStartTime,
        onTimeCutoff: onTimeStr,
        lateCutoff: lateStr,
        outOfTimeCutoff: lateStr
      }));
    } else {
      setShiftForm(prev => ({ ...prev, startTime: newStartTime }));
    }
  };

  // Open Create Modal
  const openCreateModal = () => {
    setSelectedShift(null);
    setShiftForm({
      name: '',
      startTime: '09:00',
      endTime: '18:00',
      onTimeCutoff: '09:05',
      lateCutoff: '09:15',
      outOfTimeCutoff: '09:15',
      status: 'Active'
    });
    setModalError('');
    setIsShiftModalOpen(true);
  };

  // Open Edit Modal
  const openEditModal = (shift) => {
    setSelectedShift(shift);
    setShiftForm({
      name: shift.name,
      startTime: shift.start_time?.slice(0, 5) || '09:00',
      endTime: shift.end_time?.slice(0, 5) || '18:00',
      onTimeCutoff: shift.on_time_cutoff?.slice(0, 5) || '09:05',
      lateCutoff: shift.late_cutoff?.slice(0, 5) || '09:15',
      outOfTimeCutoff: shift.out_of_time_cutoff?.slice(0, 5) || shift.late_cutoff?.slice(0, 5) || '09:15',
      status: shift.status || 'Active'
    });
    setModalError('');
    setIsShiftModalOpen(true);
  };

  // Submit Create / Edit Shift
  const handleShiftSubmit = async (e) => {
    e.preventDefault();
    if (!shiftForm.name.trim()) {
      setModalError('Shift Name is required.');
      return;
    }
    if (!shiftForm.startTime || !shiftForm.endTime) {
      setModalError('Start Time and End Time are required.');
      return;
    }
    if (!shiftForm.onTimeCutoff || !shiftForm.lateCutoff) {
      setModalError('On-Time Cutoff and Late Cutoff are required.');
      return;
    }

    setActionLoading(true);
    setModalError('');

    try {
      if (selectedShift) {
        await api.put(`/shifts/${selectedShift.id}`, shiftForm);
        showFeedback('success', `Shift "${shiftForm.name}" updated successfully!`);
      } else {
        await api.post('/shifts', shiftForm);
        showFeedback('success', `Shift "${shiftForm.name}" created successfully!`);
      }
      setIsShiftModalOpen(false);
      fetchShifts();
    } catch (err) {
      setModalError(err.message || 'Failed to save shift.');
    } finally {
      setActionLoading(false);
    }
  };

  // Delete Shift
  const handleDeleteShift = async (shift) => {
    setActionLoading(true);
    try {
      await api.delete(`/shifts/${shift.id}`);
      showFeedback('success', `Shift "${shift.name}" deleted successfully.`);
      fetchShifts();
    } catch (err) {
      showFeedback('error', err.message || 'Failed to delete shift.');
    } finally {
      setActionLoading(false);
    }
  };

  // Open Assign Employees Modal
  const openAssignModal = (shift) => {
    setSelectedShift(shift);
    // Pre-select currently assigned users — skip terminated ones: they are hidden
    // from the roster, and sending them makes the assign API reject the whole save.
    const currentAssigned = (shift.assigned_employees || [])
      .filter(e => e.user_status !== 'Terminated')
      .map(e => e.user_id);
    setSelectedUserIds(currentAssigned);
    setAssignSearch('');
    setAssignFilter('all');
    setModalError('');
    setIsAssignModalOpen(true);
  };

  // Toggle user selection
  const toggleUserSelection = (userId) => {
    setSelectedUserIds(prev => 
      prev.includes(userId) ? prev.filter(id => id !== userId) : [...prev, userId]
    );
  };

  // Submit Employee Assignments
  const handleAssignSubmit = async (e) => {
    e.preventDefault();
    if (!selectedShift) return;

    setActionLoading(true);
    setModalError('');

    try {
      // 1. Assign selected users
      if (selectedUserIds.length > 0) {
        await api.post(`/shifts/${selectedShift.id}/assign`, { userIds: selectedUserIds });
      }

      // 2. Unassign users that were deselected
      const previouslyAssigned = (selectedShift.assigned_employees || []).map(e => e.user_id);
      const toUnassign = previouslyAssigned.filter(uid => !selectedUserIds.includes(uid));

      for (const uid of toUnassign) {
        await api.post(`/shifts/${selectedShift.id}/unassign`, { userId: uid });
      }

      showFeedback('success', `Shift assignments updated for "${selectedShift.name}".`);
      setIsAssignModalOpen(false);
      fetchShifts();
    } catch (err) {
      setModalError(err.message || 'Failed to update shift assignments.');
    } finally {
      setActionLoading(false);
    }
  };

  // Filtered roster for assignment modal
  const filteredEmployeesForAssign = employees.filter(emp => {
    const term = assignSearch.toLowerCase();
    return (
      emp.full_name?.toLowerCase().includes(term) ||
      emp.email?.toLowerCase().includes(term) ||
      emp.employee_id?.toLowerCase().includes(term) ||
      emp.role?.toLowerCase().includes(term)
    );
  });

  /* ---------------- View helpers (presentation only) ---------------- */
  const hm = (t) => (t ? String(t).slice(0, 5) : '--:--');
  const to12 = (t) => {
    if (!t) return '—';
    const [h, m] = String(t).slice(0, 5).split(':').map(Number);
    if (Number.isNaN(h)) return '—';
    return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
  };

  // userId -> shift name (for "currently on" hints in the assign dialog)
  const shiftOfUser = {};
  shifts.forEach((s) => (s.assigned_employees || []).forEach((e) => { shiftOfUser[e.user_id] = s; }));

  const totalAssigned = Object.keys(shiftOfUser).length;
  const activeShifts = shifts.filter((s) => s.status === 'Active').length;
  const rosterEmployees = employees.filter((e) => ['Staff', 'Intern', 'Accountant', 'HR'].includes(e.role));
  const unassignedCount = rosterEmployees.filter((e) => !shiftOfUser[e.id]).length;

  const card = 'rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';
  const field = 'h-10 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 text-[13px] text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15';
  const primaryBtn = 'inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#246BDE] px-4 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#1A56B7] disabled:opacity-60';
  const ghostBtn = 'inline-flex h-10 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white px-4 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50';

  const prevAssigned = (selectedShift?.assigned_employees || []).map((e) => e.user_id);
  const addedCount = selectedUserIds.filter((id) => !prevAssigned.includes(id)).length;
  const removedCount = prevAssigned.filter((id) => !selectedUserIds.includes(id)).length;

  return (
    <div className="mx-auto flex w-full max-w-[1480px] flex-col gap-6 pb-8">

      {/* ================= Banner ================= */}
      <section className="relative overflow-hidden rounded-2xl border border-[#1E3A6E] p-6 text-white shadow-sm" style={{ background: 'linear-gradient(90deg, #07152F 0%, #0B1B3A 50%, #102A5A 100%)' }}>
        <div className="pointer-events-none absolute -right-16 -top-24 h-96 w-96 rounded-full bg-[#246BDE]/20 blur-3xl" aria-hidden="true" />
        <div className="pointer-events-none absolute -bottom-20 right-1/3 h-64 w-64 rounded-full bg-indigo-500/10 blur-2xl" aria-hidden="true" />
        <div className="relative z-10 flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
          <div className="max-w-2xl space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-blue-200">
              <Clock size={12} className="text-blue-300" aria-hidden="true" /> Work schedules
            </div>
            <h1 className="font-display text-[26px] font-extrabold leading-tight sm:text-[30px]">Shifts</h1>
            <p className="text-xs text-slate-300 lg:text-sm">Set working hours and the On time / Late windows, then assign people to each shift.</p>
          </div>
          <button type="button" onClick={openCreateModal} className={`${primaryBtn} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white`}>
            <Plus size={16} aria-hidden="true" /> Create shift
          </button>
        </div>
      </section>

      {/* ================= Summary ================= */}
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4 lg:gap-5" aria-label="Shift summary">
        {[
          { label: 'Shifts', value: shifts.length, note: `${activeShifts} active · ${shifts.length - activeShifts} inactive`, icon: Calendar, tone: 'bg-blue-50 text-[#246BDE] border-blue-100' },
          { label: 'Active shifts', value: activeShifts, note: 'Used for on-time / late checks', icon: ShieldCheck, tone: 'bg-emerald-50 text-emerald-600 border-emerald-100' },
          { label: 'People on a shift', value: totalAssigned, note: `of ${rosterEmployees.length} active employees`, icon: UserCheck, tone: 'bg-indigo-50 text-indigo-600 border-indigo-100' },
          { label: 'Not assigned', value: unassignedCount, note: 'Use the default 09:00 – 18:00', icon: Users, tone: 'bg-amber-50 text-amber-600 border-amber-100' }
        ].map((c) => (
          <div key={c.label} className={`${card} flex flex-col justify-between p-4 sm:p-5`}>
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

      {feedback.text && (
        <div role="status" className={`flex items-center gap-2.5 rounded-lg border px-4 py-3 text-xs font-medium ${feedback.type === 'error' ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
          {feedback.type === 'error' ? <AlertCircle size={16} className="shrink-0 text-rose-600" aria-hidden="true" /> : <CheckCircle2 size={16} className="shrink-0 text-emerald-600" aria-hidden="true" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* ================= Shifts ================= */}
      {loading ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3" aria-hidden="true">
          {Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-80 animate-pulse rounded-xl bg-white" />)}
        </div>
      ) : shifts.length === 0 ? (
        <section className={`${card} flex flex-col items-center justify-center px-4 py-16 text-center`}>
          <span className="flex h-12 w-12 items-center justify-center rounded-full border border-blue-100 bg-blue-50 text-[#246BDE]"><Clock size={22} aria-hidden="true" /></span>
          <p className="mt-3 font-display text-base font-bold text-[#0B1B3A]">No shifts yet</p>
          <p className="mt-1 max-w-md text-xs text-slate-500">Everyone currently follows the default 09:00 AM – 06:00 PM hours. Create a shift to set different timings for a group.</p>
          <button type="button" onClick={openCreateModal} className={`${primaryBtn} mt-4`}><Plus size={15} aria-hidden="true" /> Create first shift</button>
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {shifts.map((shift) => {
            const isOvernight = shift.is_overnight;
            const assigned = shift.assigned_employees || [];
            const active = shift.status === 'Active';
            return (
              <article key={shift.id} className={`${card} group flex flex-col p-5 transition-[border-color,box-shadow] hover:border-[#BFD3F5] hover:shadow-[0_10px_24px_-16px_rgba(36,107,222,0.45)] ${active ? '' : 'opacity-80'}`}>
                {/* Header */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${isOvernight ? 'border-indigo-100 bg-indigo-50 text-indigo-600' : 'border-amber-100 bg-amber-50 text-amber-600'}`} aria-hidden="true">
                      {isOvernight ? <Moon size={18} /> : <Sun size={18} />}
                    </span>
                    <div className="min-w-0">
                      <h2 className="truncate font-display text-[16px] font-bold text-[#0B1B3A]">{shift.name}</h2>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${active ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-slate-200 bg-slate-50 text-slate-500'}`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${active ? 'bg-emerald-500' : 'bg-slate-400'}`} aria-hidden="true" />{active ? 'Active' : 'Inactive'}
                        </span>
                        {isOvernight && <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10.5px] font-semibold text-indigo-700">Overnight</span>}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button type="button" onClick={() => openEditModal(shift)} aria-label={`Edit ${shift.name}`} title="Edit shift" className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-[#0F172A]">
                      <Edit3 size={15} aria-hidden="true" />
                    </button>
                    <button type="button" onClick={() => setDeleteTarget(shift)} aria-label={`Delete ${shift.name}`} title="Delete shift" className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600">
                      <Trash2 size={15} aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {/* Hours */}
                <div className="mt-4 flex items-end justify-between rounded-lg border border-slate-100 bg-[#F8FAFC] px-3.5 py-3">
                  <div>
                    <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">Working hours</p>
                    <p className="mt-0.5 font-display text-[18px] font-bold tabular-nums text-[#0B1B3A]">{to12(shift.start_time)} <span className="text-slate-300">–</span> {to12(shift.end_time)}</p>
                  </div>
                  <span className="rounded-md bg-white px-2 py-1 text-[11px] font-semibold tabular-nums text-slate-600 ring-1 ring-slate-200">{shift.duration_hours} h</span>
                </div>

                {/* Punch-in windows */}
                <dl className="mt-3 space-y-2 text-xs">
                  {[
                    { k: 'On time', dot: 'bg-emerald-500', text: 'text-emerald-700', v: shift.policy?.on_time_window || `${hm(shift.start_time)} – ${hm(shift.on_time_cutoff)}` },
                    { k: 'Late', dot: 'bg-amber-500', text: 'text-amber-700', v: shift.policy?.late_window || `Until ${hm(shift.late_cutoff)}` },
                    { k: 'Out of time', dot: 'bg-rose-500', text: 'text-rose-700', v: shift.policy?.out_of_time_threshold || `After ${hm(shift.late_cutoff)} · needs a request` }
                  ].map((r) => (
                    <div key={r.k} className="flex items-center justify-between gap-3">
                      <dt className={`flex items-center gap-2 font-medium ${r.text}`}><span className={`h-2 w-2 rounded-full ${r.dot}`} aria-hidden="true" />{r.k}</dt>
                      <dd className="truncate text-right font-mono text-[11.5px] text-slate-600">{r.v}</dd>
                    </div>
                  ))}
                </dl>

                {/* People */}
                <div className="mt-4 border-t border-slate-100 pt-3.5">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-xs font-medium text-slate-700"><Users size={14} className="text-[#246BDE]" aria-hidden="true" />Assigned</span>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-slate-600">{assigned.length}</span>
                  </div>
                  {assigned.length === 0 ? (
                    <p className="mt-2 text-[11.5px] text-slate-400">No one on this shift yet.</p>
                  ) : (
                    <div className="mt-2 flex items-center gap-2">
                      <div className="flex -space-x-2">
                        {assigned.slice(0, 7).map((emp) => (
                          <span key={emp.assignment_id || emp.user_id} title={`${emp.full_name} (${emp.role})`} className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full bg-blue-50 text-[11px] font-semibold text-[#1A56B7] ring-2 ring-white">
                            <ProtectedAvatar src={emp.avatar_url} alt={emp.full_name} fallback={emp.full_name?.charAt(0) || 'E'} className="h-full w-full object-cover" />
                          </span>
                        ))}
                      </div>
                      {assigned.length > 7 && <span className="text-[11px] font-medium text-slate-500">+{assigned.length - 7} more</span>}
                    </div>
                  )}
                </div>

                <button type="button" onClick={() => openAssignModal(shift)} className="mt-4 inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 transition-colors hover:border-[#BFD3F5] hover:bg-blue-50/50 hover:text-[#1A56B7]">
                  <UserCheck size={15} aria-hidden="true" /> Manage people
                </button>
              </article>
            );
          })}
        </div>
      )}

      {/* ================= Create / edit shift ================= */}
      {isShiftModalOpen && createPortal((() => {
        // Live preview of the punch-in windows (minutes from start, wraps past midnight)
        const toMin = (t) => (/^\d{2}:\d{2}$/.test(t || '') ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) : null);
        const sMin = toMin(shiftForm.startTime);
        const eMin = toMin(shiftForm.endTime);
        const oMin = toMin(shiftForm.onTimeCutoff);
        const lMin = toMin(shiftForm.lateCutoff);
        const since = (m) => (sMin === null || m === null ? null : (m - sMin + 1440) % 1440);
        const durMin = sMin !== null && eMin !== null ? ((eMin - sMin + 1440) % 1440 || 1440) : null;
        const dOn = since(oMin);
        const dLate = since(lMin);
        const orderError = dOn !== null && dLate !== null && dOn > dLate
          ? '“On time until” must be before “Late until”.'
          : dLate !== null && durMin !== null && dLate >= durMin
            ? '“Late until” must be before the shift ends.'
            : '';
        const span = Math.max(60, (dLate ?? 15) + 45); // preview window: start → late cutoff + 45 min
        const pct = (m) => `${Math.min(100, Math.max(0, (m / span) * 100))}%`;
        const fmtDur = (m) => (m === null ? '—' : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} m` : ''}`);
        const presets = [
          { name: 'Morning', start: '09:00', end: '18:00' },
          { name: 'General', start: '10:00', end: '19:00' },
          { name: 'Evening', start: '14:00', end: '23:00' },
          { name: 'Night', start: '22:00', end: '07:00' }
        ];
        const applyPreset = (p) => {
          handleStartTimeChange(p.start);
          setShiftForm((f) => ({ ...f, endTime: p.end, name: f.name.trim() ? f.name : `${p.name} shift` }));
        };
        const active = shiftForm.status === 'Active';

        return (
          <div className="fixed inset-0 z-[9999] flex items-end justify-center bg-[#07152F]/60 backdrop-blur-[3px] sm:items-center sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget && !actionLoading) setIsShiftModalOpen(false); }}>
            <div role="dialog" aria-modal="true" aria-labelledby="shift-modal-title" className="shm-menu flex max-h-[94vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl border border-[#E2E8F0] bg-white shadow-[0_24px_60px_-20px_rgba(7,21,47,0.55)] sm:rounded-2xl">

              {/* Header (compact) */}
              <div className="relative shrink-0 overflow-hidden px-5 py-3.5 text-white sm:px-6" style={{ background: 'linear-gradient(110deg, #07152F 0%, #0B1B3A 60%, #102A5A 100%)' }}>
                <div className="pointer-events-none absolute -right-12 -top-16 h-40 w-40 rounded-full bg-[#246BDE]/25 blur-2xl" aria-hidden="true" />
                <div className="relative flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/10 text-blue-200 ring-1 ring-white/15" aria-hidden="true">
                      {durMin !== null && sMin !== null && sMin + durMin > 1440 ? <Moon size={18} /> : <Sun size={18} />}
                    </span>
                    <div className="min-w-0">
                      <h2 id="shift-modal-title" className="truncate font-display text-[17px] font-bold leading-tight">{selectedShift ? `Edit ${selectedShift.name}` : 'Create a shift'}</h2>
                      <p className="truncate text-[11.5px] text-slate-300">Working hours and when check-ins count as on time or late.</p>
                    </div>
                  </div>
                  <button type="button" onClick={() => setIsShiftModalOpen(false)} disabled={actionLoading} aria-label="Close" className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white"><X size={18} aria-hidden="true" /></button>
                </div>
              </div>

              <form onSubmit={(e) => { if (orderError) { e.preventDefault(); return; } handleShiftSubmit(e); }} className="flex min-h-0 flex-1 flex-col">
                {/* Two columns on md+ fit without scrolling; scroll is only a fallback for small/short screens */}
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6">
                  {modalError && (
                    <div role="alert" className="mb-3 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
                      <AlertCircle size={15} className="mt-px shrink-0 text-rose-600" aria-hidden="true" /><span>{modalError}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-5">
                    {/* ---------- Left: name, hours, status ---------- */}
                    <div className="space-y-4">
                      <div>
                        <label htmlFor="shift-name" className="mb-1.5 block text-xs font-medium text-slate-700">Shift name <span className="text-rose-500" aria-hidden="true">*</span></label>
                        <input id="shift-name" autoFocus type="text" maxLength={100} value={shiftForm.name} onChange={(e) => setShiftForm({ ...shiftForm, name: e.target.value })} placeholder="e.g. Morning shift" className={field} />
                        {!selectedShift && (
                          <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Quick start presets">
                            {presets.map((p) => {
                              const on = shiftForm.startTime === p.start && shiftForm.endTime === p.end;
                              return (
                                <button key={p.name} type="button" onClick={() => applyPreset(p)} aria-pressed={on} title={`${p.start} – ${p.end}`} className={`h-7 cursor-pointer rounded-full border px-2.5 text-[11.5px] font-medium transition-colors ${on ? 'border-[#9CC0F5] bg-blue-50 text-[#1A56B7]' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'}`}>
                                  {p.name}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      <div>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label htmlFor="shift-start" className="mb-1.5 block text-xs font-medium text-slate-700">Starts at <span className="text-rose-500" aria-hidden="true">*</span></label>
                            <input id="shift-start" type="time" value={shiftForm.startTime} onChange={(e) => handleStartTimeChange(e.target.value)} className={`${field} cursor-pointer font-mono tabular-nums`} />
                          </div>
                          <div>
                            <label htmlFor="shift-end" className="mb-1.5 block text-xs font-medium text-slate-700">Ends at <span className="text-rose-500" aria-hidden="true">*</span></label>
                            <input id="shift-end" type="time" value={shiftForm.endTime} onChange={(e) => setShiftForm({ ...shiftForm, endTime: e.target.value })} className={`${field} cursor-pointer font-mono tabular-nums`} />
                          </div>
                        </div>
                        <p className="mt-1.5 flex items-center gap-1.5 text-[11.5px] text-slate-500">
                          <Clock size={12} aria-hidden="true" /> {fmtDur(durMin)} shift
                          {shiftForm.endTime && shiftForm.startTime && shiftForm.endTime < shiftForm.startTime && (
                            <span className="inline-flex items-center gap-1 font-medium text-indigo-700"><Moon size={12} aria-hidden="true" /> · ends next day</span>
                          )}
                        </p>
                      </div>

                      {/* Status: whole card toggles */}
                      <button
                        type="button"
                        role="switch"
                        aria-checked={active}
                        onClick={() => setShiftForm({ ...shiftForm, status: active ? 'Inactive' : 'Active' })}
                        className={`group flex w-full cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#246BDE] ${active ? 'border-emerald-200 bg-emerald-50/60 hover:bg-emerald-50' : 'border-slate-200 bg-slate-50 hover:bg-slate-100/70'}`}
                      >
                        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${active ? 'bg-emerald-100 text-emerald-700' : 'bg-white text-slate-400 ring-1 ring-slate-200'}`} aria-hidden="true">
                          {active ? <ShieldCheck size={17} /> : <Clock size={17} />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-2">
                            <span className="text-[13px] font-semibold text-[#0F172A]">Shift status</span>
                            <span className={`rounded-full px-1.5 py-px text-[10.5px] font-bold uppercase tracking-wide ${active ? 'bg-emerald-600 text-white' : 'bg-slate-300 text-slate-700'}`}>{active ? 'Active' : 'Inactive'}</span>
                          </span>
                          <span className="mt-0.5 block text-[11.5px] leading-snug text-slate-500">
                            {active ? 'Check-ins of assigned people follow this shift.' : 'Assigned people use the default 09:00 – 18:00.'}
                          </span>
                        </span>
                        {/* Switch */}
                        <span className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 transition-colors duration-200 ${active ? 'bg-emerald-500 shadow-[inset_0_1px_2px_rgba(0,0,0,0.15)]' : 'bg-slate-300 shadow-[inset_0_1px_2px_rgba(0,0,0,0.12)]'}`} aria-hidden="true">
                          <span className={`flex h-6 w-6 items-center justify-center rounded-full bg-white shadow-[0_1px_3px_rgba(15,23,42,0.3)] transition-transform duration-200 ease-out ${active ? 'translate-x-5' : 'translate-x-0'}`}>
                            {active ? <Check size={13} strokeWidth={3} className="text-emerald-600" /> : <X size={12} strokeWidth={3} className="text-slate-400" />}
                          </span>
                        </span>
                      </button>
                    </div>

                    {/* ---------- Right: punch-in windows + timeline ---------- */}
                    <fieldset className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4">
                      <legend className="px-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Punch-in windows</legend>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label htmlFor="shift-ontime" className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-emerald-700"><span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />On time until</label>
                          <input id="shift-ontime" type="time" value={shiftForm.onTimeCutoff} onChange={(e) => setShiftForm({ ...shiftForm, onTimeCutoff: e.target.value })} aria-invalid={Boolean(orderError)} className={`${field} cursor-pointer bg-white font-mono tabular-nums`} />
                        </div>
                        <div>
                          <label htmlFor="shift-late" className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-amber-700"><span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />Late until</label>
                          <input id="shift-late" type="time" value={shiftForm.lateCutoff} onChange={(e) => setShiftForm({ ...shiftForm, lateCutoff: e.target.value, outOfTimeCutoff: e.target.value })} aria-invalid={Boolean(orderError)} className={`${field} cursor-pointer bg-white font-mono tabular-nums`} />
                        </div>
                      </div>

                      {dOn !== null && dLate !== null && !orderError && (
                        <div className="mt-4" aria-hidden="true">
                          <div className="flex h-3 w-full overflow-hidden rounded-full ring-1 ring-slate-200">
                            <span className="h-full bg-emerald-400" style={{ width: pct(dOn) }} />
                            <span className="h-full bg-amber-400" style={{ width: `calc(${pct(dLate)} - ${pct(dOn)})` }} />
                            <span className="h-full flex-1 bg-rose-300" />
                          </div>
                          <div className="relative mt-1.5 h-4 font-mono text-[10.5px] text-slate-500">
                            <span className="absolute left-0">{shiftForm.startTime}</span>
                            <span className="absolute -translate-x-1/2 text-emerald-700" style={{ left: pct(dOn) }}>{shiftForm.onTimeCutoff}</span>
                            <span className="absolute -translate-x-1/2 text-amber-700" style={{ left: pct(dLate) }}>{shiftForm.lateCutoff}</span>
                          </div>
                        </div>
                      )}

                      {orderError ? (
                        <p role="alert" className="mt-3 flex items-center gap-1.5 text-[11.5px] font-medium text-rose-700"><AlertCircle size={13} aria-hidden="true" /> {orderError}</p>
                      ) : (
                        <ul className="mt-3 space-y-1.5 text-[11.5px] leading-snug text-slate-600">
                          <li className="flex items-start gap-2"><span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-emerald-500" aria-hidden="true" /><span>Up to <strong className="font-mono font-semibold">{shiftForm.onTimeCutoff || '--:--'}</strong> — on time ({dOn ?? 0} min grace)</span></li>
                          <li className="flex items-start gap-2"><span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-amber-500" aria-hidden="true" /><span>Until <strong className="font-mono font-semibold">{shiftForm.lateCutoff || '--:--'}</strong> — marked late</span></li>
                          <li className="flex items-start gap-2"><span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-rose-400" aria-hidden="true" /><span>After that — out of time, needs a late punch-in request</span></li>
                        </ul>
                      )}
                    </fieldset>
                  </div>
                </div>

                <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-slate-100 bg-[#F8FAFC] px-5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                  <p className="hidden text-[11.5px] text-slate-500 sm:block">{selectedShift ? `${(selectedShift.assigned_employees || []).length} people on this shift` : 'You can assign people after creating it.'}</p>
                  <div className="flex flex-col-reverse gap-2 sm:flex-row">
                    <button type="button" onClick={() => setIsShiftModalOpen(false)} disabled={actionLoading} className={ghostBtn}>Cancel</button>
                    <button type="submit" disabled={actionLoading || Boolean(orderError)} className={primaryBtn}>
                      {actionLoading ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Check size={15} aria-hidden="true" />}
                      {actionLoading ? 'Saving…' : selectedShift ? 'Save changes' : 'Create shift'}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        );
      })(), document.body)}

      {/* ================= Assign people ================= */}
      {isAssignModalOpen && selectedShift && createPortal((() => {
        const base = filteredEmployeesForAssign.filter((emp) => (
          assignFilter === 'selected' ? selectedUserIds.includes(emp.id)
            : assignFilter === 'unassigned' ? !shiftOfUser[emp.id]
              : true
        ));
        const baseIds = base.map((e) => e.id);
        const allOn = baseIds.length > 0 && baseIds.every((id) => selectedUserIds.includes(id));
        const toggleAll = () => setSelectedUserIds((prev) => (allOn ? prev.filter((id) => !baseIds.includes(id)) : Array.from(new Set([...prev, ...baseIds]))));
        const selectedPeople = employees.filter((e) => selectedUserIds.includes(e.id));
        const movingCount = selectedUserIds.filter((id) => shiftOfUser[id] && shiftOfUser[id].id !== selectedShift.id).length;
        const counts = {
          all: filteredEmployeesForAssign.length,
          selected: filteredEmployeesForAssign.filter((e) => selectedUserIds.includes(e.id)).length,
          unassigned: filteredEmployeesForAssign.filter((e) => !shiftOfUser[e.id]).length
        };

        return (
          <div className="fixed inset-0 z-[9999] flex items-end justify-center bg-[#07152F]/60 backdrop-blur-[3px] sm:items-center sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget && !actionLoading) setIsAssignModalOpen(false); }}>
            <div role="dialog" aria-modal="true" aria-labelledby="assign-title" className="shm-menu flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl border border-[#E2E8F0] bg-white shadow-[0_24px_60px_-20px_rgba(7,21,47,0.55)] sm:rounded-2xl">

              {/* Header */}
              <div className="relative overflow-hidden px-5 py-4 text-white sm:px-6" style={{ background: 'linear-gradient(110deg, #07152F 0%, #0B1B3A 60%, #102A5A 100%)' }}>
                <div className="pointer-events-none absolute -right-12 -top-16 h-44 w-44 rounded-full bg-[#246BDE]/25 blur-2xl" aria-hidden="true" />
                <div className="relative flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-blue-200 ring-1 ring-white/15" aria-hidden="true"><UserCheck size={19} /></span>
                    <div className="min-w-0">
                      <h2 id="assign-title" className="truncate font-display text-lg font-bold">People on {selectedShift.name}</h2>
                      <p className="font-mono text-xs text-slate-300">{to12(selectedShift.start_time)} – {to12(selectedShift.end_time)}</p>
                    </div>
                  </div>
                  <button type="button" onClick={() => setIsAssignModalOpen(false)} disabled={actionLoading} aria-label="Close" className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white"><X size={18} aria-hidden="true" /></button>
                </div>
                {/* Selected strip */}
                <div className="relative mt-3 flex items-center gap-2.5">
                  {selectedPeople.length === 0 ? (
                    <span className="text-xs text-slate-300">No one selected yet.</span>
                  ) : (
                    <>
                      <div className="flex -space-x-2">
                        {selectedPeople.slice(0, 8).map((p) => (
                          <span key={p.id} title={p.full_name} className="flex h-7 w-7 items-center justify-center overflow-hidden rounded-full bg-blue-50 text-[10px] font-semibold text-[#1A56B7] ring-2 ring-[#0B1B3A]">
                            <ProtectedAvatar src={p.avatar_url} alt={p.full_name} fallback={p.full_name?.charAt(0) || 'E'} className="h-full w-full object-cover" />
                          </span>
                        ))}
                      </div>
                      <span className="text-xs text-slate-200"><strong className="font-semibold text-white">{selectedPeople.length}</strong> selected{selectedPeople.length > 8 ? ` (+${selectedPeople.length - 8})` : ''}</span>
                    </>
                  )}
                </div>
              </div>

              {/* Toolbar */}
              <div className="space-y-2.5 border-b border-slate-100 px-5 py-3 sm:px-6">
                {modalError && (
                  <div role="alert" className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
                    <AlertCircle size={15} className="mt-px shrink-0 text-rose-600" aria-hidden="true" /><span>{modalError}</span>
                  </div>
                )}
                <label className="relative block">
                  <span className="sr-only">Search employees</span>
                  <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                  <input type="search" autoFocus value={assignSearch} onChange={(e) => setAssignSearch(e.target.value)} placeholder="Search name, ID, email or role…" className={`${field} h-9 pl-8 text-xs`} />
                </label>
                <div className="flex items-center justify-between gap-2">
                  <div role="radiogroup" aria-label="Show" className="inline-flex rounded-lg bg-slate-100 p-0.5 text-xs">
                    {[
                      { v: 'all', label: 'All' },
                      { v: 'selected', label: 'Selected' },
                      { v: 'unassigned', label: 'Not on a shift' }
                    ].map((o) => {
                      const on = assignFilter === o.v;
                      return (
                        <button key={o.v} type="button" role="radio" aria-checked={on} onClick={() => setAssignFilter(o.v)} className={`inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 transition-colors ${on ? 'bg-white font-semibold text-[#246BDE] shadow-[0_1px_2px_rgba(15,23,42,0.08)]' : 'font-medium text-slate-600 hover:text-slate-900'}`}>
                          {o.label}<span className="tabular-nums text-[10.5px] opacity-70">{counts[o.v]}</span>
                        </button>
                      );
                    })}
                  </div>
                  <button type="button" onClick={toggleAll} disabled={baseIds.length === 0} className="h-7 shrink-0 cursor-pointer rounded-md px-2 text-xs font-semibold text-[#1A56B7] hover:bg-blue-50 disabled:opacity-40">
                    {allOn ? 'Clear these' : 'Select these'}
                  </button>
                </div>
              </div>

              {/* List */}
              <ul className="min-h-[240px] flex-1 space-y-1 overflow-y-auto overscroll-contain p-2 sm:px-4">
                {base.length === 0 ? (
                  <li className="flex flex-col items-center justify-center py-12 text-center">
                    <span className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-400"><Users size={18} aria-hidden="true" /></span>
                    <p className="mt-2 text-xs text-slate-500">{assignSearch ? `No one matches “${assignSearch}”.` : assignFilter === 'selected' ? 'No one selected yet.' : assignFilter === 'unassigned' ? 'Everyone is already on a shift.' : 'No active employees.'}</p>
                  </li>
                ) : base.map((emp) => {
                  const on = selectedUserIds.includes(emp.id);
                  const current = shiftOfUser[emp.id];
                  const other = current && current.id !== selectedShift.id ? current : null;
                  const wasHere = prevAssigned.includes(emp.id);
                  return (
                    <li key={emp.id}>
                      <button type="button" role="checkbox" aria-checked={on} onClick={() => toggleUserSelection(emp.id)} className={`flex w-full cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-[#246BDE] ${on ? 'border-[#9CC0F5] bg-blue-50/70' : 'border-transparent hover:bg-slate-50'}`}>
                        <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors ${on ? 'border-[#246BDE] bg-[#246BDE] text-white' : 'border-slate-300 bg-white'}`} aria-hidden="true">
                          {on && <Check size={12} strokeWidth={3} />}
                        </span>
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-blue-50 text-xs font-semibold text-[#1A56B7] ring-1 ring-slate-200">
                          <ProtectedAvatar src={emp.avatar_url} alt={emp.full_name} fallback={emp.full_name?.charAt(0) || 'E'} className="h-full w-full object-cover" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-semibold text-[#0F172A]">{emp.full_name}</span>
                          <span className="block truncate text-[11px] text-slate-500">{[emp.employee_id, emp.role, emp.designation].filter(Boolean).join(' · ')}</span>
                        </span>
                        {on && !wasHere && other ? (
                          <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-amber-800">Moves from {other.name}</span>
                        ) : !on && wasHere ? (
                          <span className="shrink-0 rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-semibold text-rose-700">Will be removed</span>
                        ) : on && !wasHere ? (
                          <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-700">New</span>
                        ) : other ? (
                          <span className="hidden shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-medium text-slate-500 sm:inline">On {other.name}</span>
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>

              {/* Footer */}
              <div className="flex flex-col gap-2 border-t border-slate-100 bg-[#F8FAFC] px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                <p className="text-xs text-slate-500" aria-live="polite">
                  {addedCount === 0 && removedCount === 0
                    ? 'No changes yet'
                    : [addedCount > 0 && `+${addedCount} added`, removedCount > 0 && `${removedCount} removed`, movingCount > 0 && `${movingCount} moving from another shift`].filter(Boolean).join(' · ')}
                </p>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setIsAssignModalOpen(false)} disabled={actionLoading} className={`${ghostBtn} flex-1 sm:flex-none`}>Cancel</button>
                  <button type="button" onClick={handleAssignSubmit} disabled={actionLoading || (addedCount === 0 && removedCount === 0)} className={`${primaryBtn} flex-1 sm:flex-none`}>
                    {actionLoading ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Check size={15} aria-hidden="true" />}
                    {actionLoading ? 'Saving…' : 'Save changes'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })(), document.body)}

      {/* ================= Delete confirmation ================= */}
      {deleteTarget && createPortal((() => {
        const people = deleteTarget.assigned_employees || [];
        return (
          <div className="fixed inset-0 z-[9999] flex items-end justify-center bg-[#07152F]/60 backdrop-blur-[3px] sm:items-center sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget && !actionLoading) setDeleteTarget(null); }}>
            <div role="alertdialog" aria-modal="true" aria-labelledby="del-shift-title" aria-describedby="del-shift-desc" className="shm-menu w-full max-w-md overflow-hidden rounded-t-2xl border border-[#E2E8F0] bg-white shadow-[0_24px_60px_-20px_rgba(7,21,47,0.55)] sm:rounded-2xl">
              <div className="border-b border-rose-100 bg-gradient-to-b from-rose-50/80 to-white px-5 pb-4 pt-5 sm:px-6">
                <div className="flex items-start gap-3.5">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-600 ring-4 ring-rose-50" aria-hidden="true"><Trash2 size={19} /></span>
                  <div className="min-w-0">
                    <h2 id="del-shift-title" className="font-display text-lg font-bold text-[#0B1B3A]">Delete “{deleteTarget.name}”?</h2>
                    <p className="mt-0.5 font-mono text-xs text-slate-500">{to12(deleteTarget.start_time)} – {to12(deleteTarget.end_time)}</p>
                  </div>
                </div>
              </div>
              <div className="px-5 py-4 sm:px-6">
                <p id="del-shift-desc" className="text-[13px] leading-relaxed text-slate-600">
                  {people.length > 0
                    ? <><strong className="font-semibold text-[#0F172A]">{people.length} {people.length === 1 ? 'person' : 'people'}</strong> will go back to the default 09:00 – 18:00 hours. Past attendance isn’t changed.</>
                    : 'No one is assigned to this shift.'}
                </p>
                {people.length > 0 && (
                  <ul className="mt-3 max-h-40 space-y-1 overflow-y-auto rounded-lg border border-slate-100 bg-[#F8FAFC] p-2">
                    {people.map((p) => (
                      <li key={p.assignment_id || p.user_id} className="flex items-center gap-2.5 rounded-md px-1.5 py-1">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full bg-blue-50 text-[10px] font-semibold text-[#1A56B7] ring-1 ring-slate-200">
                          <ProtectedAvatar src={p.avatar_url} alt={p.full_name} fallback={p.full_name?.charAt(0) || 'E'} className="h-full w-full object-cover" />
                        </span>
                        <span className="min-w-0 flex-1 truncate text-xs font-medium text-[#0F172A]">{p.full_name}</span>
                        <span className="shrink-0 text-[11px] text-slate-500">{p.role}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-3 flex items-center gap-1.5 text-[11.5px] font-medium text-rose-700"><AlertCircle size={13} aria-hidden="true" /> This can’t be undone.</p>
              </div>
              <div className="flex flex-col-reverse gap-2 border-t border-slate-100 bg-[#F8FAFC] px-5 py-3.5 sm:flex-row sm:justify-end sm:px-6">
                <button type="button" autoFocus onClick={() => setDeleteTarget(null)} disabled={actionLoading} className={ghostBtn}>Keep shift</button>
                <button type="button" onClick={async () => { await handleDeleteShift(deleteTarget); setDeleteTarget(null); }} disabled={actionLoading} className="inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg bg-rose-600 px-4 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60">
                  {actionLoading ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Trash2 size={15} aria-hidden="true" />} Delete shift
                </button>
              </div>
            </div>
          </div>
        );
      })(), document.body)}
    </div>
  );
}
