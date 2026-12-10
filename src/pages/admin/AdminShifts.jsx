import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Clock, Plus, Users, Edit3, Trash2, CheckCircle2,
  AlertCircle, Moon, Sun, Search, X,
  Calendar, ShieldCheck, UserCheck, Check
} from 'lucide-react';
import { api } from '../../api/client';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import { ProtectedAvatar } from '../../utils/fileClient';
import {
  PageHeader, Card, StatCard, Button, IconButton, Badge, Callout, EmptyState, Skeleton,
  Field, Input, Meter, cn, notify
} from '../../components/ui';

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
        notify.success('Shift updated', shiftForm.name);
      } else {
        await api.post('/shifts', shiftForm);
        showFeedback('success', `Shift "${shiftForm.name}" created successfully!`);
        notify.success('Shift created', shiftForm.name);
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
      notify.success('Shift deleted', shift.name);
      fetchShifts();
    } catch (err) {
      showFeedback('error', err.message || 'Failed to delete shift.');
      notify.error('Couldn’t delete the shift', err.message);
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
      notify.success('Assignments saved', selectedShift.name);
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

  const prevAssigned = (selectedShift?.assigned_employees || []).map((e) => e.user_id);
  const addedCount = selectedUserIds.filter((id) => !prevAssigned.includes(id)).length;
  const removedCount = prevAssigned.filter((id) => !selectedUserIds.includes(id)).length;

  return (
    <div className="flex flex-col gap-6">

      {/* ================= Page header ================= */}
      <PageHeader
        eyebrow="Work schedules"
        title="Shifts"
        description="Set working hours and the On time / Late windows, then assign people to each shift."
        actions={<Button icon={Plus} onClick={openCreateModal} className="max-sm:h-11 max-sm:w-full">Create shift</Button>}
      />

      {/* ================= Summary ================= */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Shift summary">
        <StatCard label="Shifts" value={shifts.length} icon={Calendar} tone="brand" hint={`${activeShifts} active · ${shifts.length - activeShifts} inactive`} loading={loading} />
        <StatCard label="Active shifts" value={activeShifts} icon={ShieldCheck} tone="success" hint="Used for on-time / late checks" loading={loading}
          chart={shifts.length > 0 ? <Meter value={activeShifts} max={shifts.length} tone="success" label="Active share of shifts" /> : null} />
        <StatCard label="People on a shift" value={totalAssigned} icon={UserCheck} tone="navy" hint={`of ${rosterEmployees.length} active employees`} loading={loading}
          chart={rosterEmployees.length > 0 ? <Meter value={totalAssigned} max={rosterEmployees.length} tone="navy" label="Employees on a shift" /> : null} />
        <StatCard label="Not assigned" value={unassignedCount} icon={Users} tone={unassignedCount > 0 ? 'warning' : 'neutral'} hint="Use the default 09:00 – 18:00" loading={loading}
          chart={rosterEmployees.length > 0 ? <Meter value={unassignedCount} max={rosterEmployees.length} tone={unassignedCount > 0 ? 'warning' : 'neutral'} label="Employees without a shift" /> : null} />
      </section>

      {feedback.text && (
        <Callout tone={feedback.type === 'error' ? 'danger' : 'success'} icon={feedback.type === 'error' ? AlertCircle : CheckCircle2}>
          {feedback.text}
        </Callout>
      )}

      {/* ================= Shifts ================= */}
      {loading ? (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3" aria-hidden="true">
          {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-80 rounded-card" />)}
        </div>
      ) : shifts.length === 0 ? (
        <Card>
          <EmptyState
            icon={Clock}
            title="No shifts yet"
            description="Everyone currently follows the default 09:00 AM – 06:00 PM hours. Create a shift to set different timings for a group."
            action={<Button icon={Plus} onClick={openCreateModal}>Create first shift</Button>}
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
          {shifts.map((shift) => {
            const isOvernight = shift.is_overnight;
            const assigned = shift.assigned_employees || [];
            const active = shift.status === 'Active';
            return (
              <Card as="article" key={shift.id} className="transition-[border-color,box-shadow] duration-150 hover:border-brand-200 hover:shadow-raised">
                {/* Header */}
                <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className={cn('mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', isOvernight ? 'bg-brand-900 text-white' : 'bg-brand-50 text-brand-500')} aria-hidden="true">
                      {isOvernight ? <Moon size={16} /> : <Sun size={16} />}
                    </span>
                    <div className="min-w-0">
                      <h2 className="truncate text-base font-medium leading-6 tracking-[-0.01em] text-ink">{shift.name}</h2>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <Badge tone={active ? 'success' : 'neutral'} dot size="xs">{active ? 'Active' : 'Inactive'}</Badge>
                        {isOvernight && <Badge tone="navy" size="xs">Overnight</Badge>}
                      </div>
                    </div>
                  </div>
                  <div className="-mr-1.5 flex shrink-0 items-center gap-0.5">
                    <IconButton icon={Edit3} label={`Edit ${shift.name}`} size="sm" onClick={() => openEditModal(shift)} className="max-sm:h-11 max-sm:w-11" />
                    <IconButton icon={Trash2} label={`Delete ${shift.name}`} size="sm" onClick={() => setDeleteTarget(shift)} className="hover:bg-danger-50 hover:text-danger-700 max-sm:h-11 max-sm:w-11" />
                  </div>
                </div>

                <div className={cn('flex flex-1 flex-col p-5', !active && 'opacity-80')}>
                  {/* Hours */}
                  <div className="flex items-end justify-between gap-3">
                    <div>
                      <p className="text-xs font-medium text-ink-3">Working hours</p>
                      <p className="mt-1 font-serif text-xl font-normal tabular-nums text-ink">{to12(shift.start_time)} <span className="text-ink-4">–</span> {to12(shift.end_time)}</p>
                    </div>
                    <span className="text-[13px] tabular-nums text-ink-3">{shift.duration_hours} h</span>
                  </div>

                  {/* Punch-in windows */}
                  <dl className="mt-4 divide-y divide-line rounded-lg border border-line bg-subtle text-[13px]">
                    {[
                      { k: 'On time', tone: 'success', v: shift.policy?.on_time_window || `${hm(shift.start_time)} – ${hm(shift.on_time_cutoff)}` },
                      { k: 'Late', tone: 'warning', v: shift.policy?.late_window || `Until ${hm(shift.late_cutoff)}` },
                      { k: 'Out of time', tone: 'danger', v: shift.policy?.out_of_time_threshold || `After ${hm(shift.late_cutoff)} · needs a request` }
                    ].map((r) => (
                      <div key={r.k} className="flex items-center justify-between gap-3 px-3 py-2">
                        <dt><Badge tone={r.tone} dot size="xs">{r.k}</Badge></dt>
                        <dd className="min-w-0 truncate text-right font-mono text-xs tabular-nums text-ink-2" title={r.v}>{r.v}</dd>
                      </div>
                    ))}
                  </dl>

                  {/* People */}
                  <div className="mt-4">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-[13px] font-medium text-ink-2"><Users size={14} className="text-ink-3" aria-hidden="true" />Assigned</span>
                      <span className="text-[13px] font-semibold tabular-nums text-ink">{assigned.length}</span>
                    </div>
                    {assigned.length === 0 ? (
                      <p className="mt-2 text-xs text-ink-3">No one on this shift yet.</p>
                    ) : (
                      <div className="mt-2 flex items-center gap-2">
                        <div className="flex -space-x-2">
                          {assigned.slice(0, 7).map((emp) => (
                            <span key={emp.assignment_id || emp.user_id} title={`${emp.full_name} (${emp.role})`} className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full bg-brand-50 text-[11px] font-semibold text-brand-600 ring-2 ring-surface">
                              <ProtectedAvatar src={emp.avatar_url} alt={emp.full_name} fallback={emp.full_name?.charAt(0) || 'E'} className="h-full w-full object-cover" />
                            </span>
                          ))}
                        </div>
                        {assigned.length > 7 && <span className="text-xs font-medium text-ink-3">+{assigned.length - 7} more</span>}
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-auto border-t border-line px-5 py-3">
                  <Button variant="secondary" icon={UserCheck} onClick={() => openAssignModal(shift)} className="w-full max-sm:h-11">
                    Manage people
                  </Button>
                </div>
              </Card>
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
          <div className="fixed inset-0 z-[9999] flex items-end justify-center bg-brand-950/50 sm:items-center sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget && !actionLoading) setIsShiftModalOpen(false); }}>
            <div role="dialog" aria-modal="true" aria-labelledby="shift-modal-title" className="shm-sheet glass-strong flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[24px] sm:max-h-[90vh] sm:rounded-card sm:max-w-3xl">
              <span className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-line-strong sm:hidden" aria-hidden="true" />

              {/* Header */}
              <div className="flex shrink-0 items-start justify-between gap-4 border-b border-line px-5 py-4">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-500" aria-hidden="true">
                    {durMin !== null && sMin !== null && sMin + durMin > 1440 ? <Moon size={18} /> : <Sun size={18} />}
                  </span>
                  <div className="min-w-0">
                    <h2 id="shift-modal-title" className="truncate text-base font-medium leading-6 tracking-[-0.01em] text-ink">{selectedShift ? `Edit ${selectedShift.name}` : 'Create a shift'}</h2>
                    <p className="mt-0.5 text-[13px] leading-5 text-ink-3">Working hours and when check-ins count as on time or late.</p>
                  </div>
                </div>
                <IconButton icon={X} label="Close" size="sm" onClick={() => setIsShiftModalOpen(false)} disabled={actionLoading} />
              </div>

              <form onSubmit={(e) => { if (orderError) { e.preventDefault(); return; } handleShiftSubmit(e); }} className="flex min-h-0 flex-1 flex-col">
                {/* Two columns on md+ fit without scrolling; scroll is only a fallback for small/short screens */}
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
                  {modalError && (
                    <Callout tone="danger" icon={AlertCircle} className="mb-4">{modalError}</Callout>
                  )}

                  <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                    {/* ---------- Left: name, hours, status ---------- */}
                    <div className="space-y-5">
                      <Field label="Shift name" required htmlFor="shift-name">
                        <Input id="shift-name" autoFocus type="text" maxLength={100} value={shiftForm.name} onChange={(e) => setShiftForm({ ...shiftForm, name: e.target.value })} placeholder="e.g. Morning shift" />
                        {!selectedShift && (
                          <div className="mt-2 flex flex-wrap items-center gap-1.5" role="group" aria-label="Quick start presets">
                            <span className="mr-0.5 text-xs text-ink-3">Presets:</span>
                            {presets.map((p) => {
                              const on = shiftForm.startTime === p.start && shiftForm.endTime === p.end;
                              return (
                                <button key={p.name} type="button" onClick={() => applyPreset(p)} aria-pressed={on} title={`${p.start} – ${p.end}`} className={cn('h-9 cursor-pointer rounded-full border px-3 text-xs sm:h-7 sm:px-2.5 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500', on ? 'border-brand-200 bg-brand-50 text-brand-600' : 'border-line bg-surface text-ink-2 hover:bg-subtle hover:text-ink')}>
                                  {p.name}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </Field>

                      <div>
                        <div className="grid grid-cols-2 gap-3">
                          <Field label="Starts at" required htmlFor="shift-start">
                            <Input id="shift-start" type="time" value={shiftForm.startTime} onChange={(e) => handleStartTimeChange(e.target.value)} className="cursor-pointer font-mono tabular-nums" />
                          </Field>
                          <Field label="Ends at" required htmlFor="shift-end">
                            <Input id="shift-end" type="time" value={shiftForm.endTime} onChange={(e) => setShiftForm({ ...shiftForm, endTime: e.target.value })} className="cursor-pointer font-mono tabular-nums" />
                          </Field>
                        </div>
                        <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-ink-3">
                          <Clock size={12} aria-hidden="true" /> {fmtDur(durMin)} shift
                          {shiftForm.endTime && shiftForm.startTime && shiftForm.endTime < shiftForm.startTime && (
                            <Badge tone="navy" size="xs" icon={Moon}>Ends next day</Badge>
                          )}
                        </p>
                      </div>

                      {/* Status: whole card toggles */}
                      <button
                        type="button"
                        role="switch"
                        aria-checked={active}
                        onClick={() => setShiftForm({ ...shiftForm, status: active ? 'Inactive' : 'Active' })}
                        className={cn('group flex w-full cursor-pointer items-center gap-3 rounded-lg border px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500', active ? 'border-success-200 bg-success-50 hover:bg-success-50/70' : 'border-line bg-subtle hover:bg-muted')}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-2">
                            <span className="text-[13px] font-medium text-ink">Shift status</span>
                            <Badge tone={active ? 'success' : 'neutral'} size="xs">{active ? 'Active' : 'Inactive'}</Badge>
                          </span>
                          <span className="mt-0.5 block text-xs leading-5 text-ink-3">
                            {active ? 'Check-ins of assigned people follow this shift.' : 'Assigned people use the default 09:00 – 18:00.'}
                          </span>
                        </span>
                        {/* Switch */}
                        <span className={cn('relative inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors duration-200', active ? 'bg-success-600' : 'bg-line-strong')} aria-hidden="true">
                          <span className={cn('flex h-5 w-5 items-center justify-center rounded-full bg-surface shadow-card transition-transform duration-200 ease-out motion-reduce:transition-none', active ? 'translate-x-5' : 'translate-x-0')}>
                            {active ? <Check size={12} strokeWidth={3} className="text-success-700" /> : <X size={11} strokeWidth={3} className="text-ink-4" />}
                          </span>
                        </span>
                      </button>
                    </div>

                    {/* ---------- Right: punch-in windows + timeline ---------- */}
                    <fieldset className="rounded-lg border border-line bg-subtle p-4">
                      <legend className="px-1 text-[15px] font-semibold text-ink">Punch-in windows</legend>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label htmlFor="shift-ontime" className="mb-1.5 flex items-center gap-1.5 text-[13px] font-medium text-ink-2"><span className="h-2 w-2 rounded-full bg-success-600" aria-hidden="true" />On time until</label>
                          <Input id="shift-ontime" type="time" value={shiftForm.onTimeCutoff} onChange={(e) => setShiftForm({ ...shiftForm, onTimeCutoff: e.target.value })} aria-invalid={Boolean(orderError)} className="cursor-pointer font-mono tabular-nums" />
                        </div>
                        <div>
                          <label htmlFor="shift-late" className="mb-1.5 flex items-center gap-1.5 text-[13px] font-medium text-ink-2"><span className="h-2 w-2 rounded-full bg-warning-600" aria-hidden="true" />Late until</label>
                          <Input id="shift-late" type="time" value={shiftForm.lateCutoff} onChange={(e) => setShiftForm({ ...shiftForm, lateCutoff: e.target.value, outOfTimeCutoff: e.target.value })} aria-invalid={Boolean(orderError)} className="cursor-pointer font-mono tabular-nums" />
                        </div>
                      </div>

                      {dOn !== null && dLate !== null && !orderError && (
                        <div className="mt-4" aria-hidden="true">
                          <div className="flex h-2.5 w-full gap-[2px] overflow-hidden rounded-full bg-muted">
                            <span className="h-full rounded-l-full bg-success-600" style={{ width: pct(dOn) }} />
                            <span className="h-full bg-warning-600" style={{ width: `calc(${pct(dLate)} - ${pct(dOn)})` }} />
                            <span className="h-full flex-1 rounded-r-full bg-danger-200" />
                          </div>
                          <div className="relative mt-1.5 h-4 font-mono text-[11px] text-ink-3">
                            <span className="absolute left-0">{shiftForm.startTime}</span>
                            <span className="absolute -translate-x-1/2 text-success-700" style={{ left: pct(dOn) }}>{shiftForm.onTimeCutoff}</span>
                            <span className="absolute -translate-x-1/2 text-warning-700" style={{ left: pct(dLate) }}>{shiftForm.lateCutoff}</span>
                          </div>
                        </div>
                      )}

                      {orderError ? (
                        <p role="alert" className="mt-3 flex items-center gap-1.5 text-xs font-medium text-danger-700"><AlertCircle size={13} aria-hidden="true" /> {orderError}</p>
                      ) : (
                        <ul className="mt-3 space-y-1.5 text-xs leading-5 text-ink-2">
                          <li className="flex items-start gap-2"><span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-success-600" aria-hidden="true" /><span>Up to <strong className="font-mono font-semibold text-ink">{shiftForm.onTimeCutoff || '--:--'}</strong> — on time ({dOn ?? 0} min grace)</span></li>
                          <li className="flex items-start gap-2"><span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-warning-600" aria-hidden="true" /><span>Until <strong className="font-mono font-semibold text-ink">{shiftForm.lateCutoff || '--:--'}</strong> — marked late</span></li>
                          <li className="flex items-start gap-2"><span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-danger-600" aria-hidden="true" /><span>After that — out of time, needs a late punch-in request</span></li>
                        </ul>
                      )}
                    </fieldset>
                  </div>
                </div>

                <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-line bg-subtle px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex-row sm:items-center sm:justify-between">
                  <p className="hidden text-[13px] text-ink-3 sm:block">{selectedShift ? `${(selectedShift.assigned_employees || []).length} people on this shift` : 'You can assign people after creating it.'}</p>
                  <div className="flex flex-col-reverse gap-2 sm:flex-row [&>*]:max-sm:h-11 [&>*]:max-sm:w-full">
                    <Button variant="secondary" onClick={() => setIsShiftModalOpen(false)} disabled={actionLoading}>Cancel</Button>
                    <Button type="submit" icon={Check} disabled={actionLoading || Boolean(orderError)} loading={actionLoading}>
                      {actionLoading ? 'Saving…' : selectedShift ? 'Save changes' : 'Create shift'}
                    </Button>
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
          <div className="fixed inset-0 z-[9999] flex items-end justify-center bg-brand-950/50 sm:items-center sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget && !actionLoading) setIsAssignModalOpen(false); }}>
            <div role="dialog" aria-modal="true" aria-labelledby="assign-title" className="shm-sheet glass-strong flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[24px] sm:max-h-[90vh] sm:rounded-card sm:max-w-xl">
              <span className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-line-strong sm:hidden" aria-hidden="true" />

              {/* Header */}
              <div className="shrink-0 border-b border-line px-5 py-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-500" aria-hidden="true"><UserCheck size={18} /></span>
                    <div className="min-w-0">
                      <h2 id="assign-title" className="truncate text-base font-medium leading-6 tracking-[-0.01em] text-ink">People on {selectedShift.name}</h2>
                      <p className="mt-0.5 font-mono text-xs text-ink-3">{to12(selectedShift.start_time)} – {to12(selectedShift.end_time)}</p>
                    </div>
                  </div>
                  <IconButton icon={X} label="Close" size="sm" onClick={() => setIsAssignModalOpen(false)} disabled={actionLoading} />
                </div>
                {/* Selected strip */}
                <div className="mt-3 flex items-center gap-2.5">
                  {selectedPeople.length === 0 ? (
                    <span className="text-xs text-ink-3">No one selected yet.</span>
                  ) : (
                    <>
                      <div className="flex -space-x-2">
                        {selectedPeople.slice(0, 8).map((p) => (
                          <span key={p.id} title={p.full_name} className="flex h-7 w-7 items-center justify-center overflow-hidden rounded-full bg-brand-50 text-[10px] font-semibold text-brand-600 ring-2 ring-surface">
                            <ProtectedAvatar src={p.avatar_url} alt={p.full_name} fallback={p.full_name?.charAt(0) || 'E'} className="h-full w-full object-cover" />
                          </span>
                        ))}
                      </div>
                      <span className="text-xs text-ink-3"><strong className="font-semibold text-ink">{selectedPeople.length}</strong> selected{selectedPeople.length > 8 ? ` (+${selectedPeople.length - 8})` : ''}</span>
                    </>
                  )}
                </div>
              </div>

              {/* Toolbar */}
              <div className="shrink-0 space-y-2.5 border-b border-line bg-subtle px-5 py-3">
                {modalError && (
                  <Callout tone="danger" icon={AlertCircle}>{modalError}</Callout>
                )}
                <label className="relative block">
                  <span className="sr-only">Search employees</span>
                  <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-4" aria-hidden="true" />
                  <Input type="search" autoFocus value={assignSearch} onChange={(e) => setAssignSearch(e.target.value)} placeholder="Search name, ID, email or role…" className="pl-8 max-sm:h-11" />
                </label>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div role="radiogroup" aria-label="Show" className="shm-no-scrollbar inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-control bg-muted p-0.5">
                    {[
                      { v: 'all', label: 'All' },
                      { v: 'selected', label: 'Selected' },
                      { v: 'unassigned', label: 'Not on a shift' }
                    ].map((o) => {
                      const on = assignFilter === o.v;
                      return (
                        <button key={o.v} type="button" role="radio" aria-checked={on} onClick={() => setAssignFilter(o.v)} className={cn('inline-flex h-10 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[6px] px-2.5 text-xs sm:h-7 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500', on ? 'bg-surface text-ink shadow-card' : 'text-ink-3 hover:text-ink')}>
                          {o.label}<span className={cn('rounded-full px-1.5 text-[11px] font-semibold tabular-nums', on ? 'bg-brand-50 text-brand-600' : 'text-ink-3')}>{counts[o.v]}</span>
                        </button>
                      );
                    })}
                  </div>
                  <Button variant="ghost" size="xs" onClick={toggleAll} disabled={baseIds.length === 0} className="text-brand-600 max-sm:h-10">
                    {allOn ? 'Clear these' : 'Select these'}
                  </Button>
                </div>
              </div>

              {/* List */}
              <ul className="min-h-[200px] flex-1 divide-y divide-line overflow-y-auto overscroll-contain">
                {base.length === 0 ? (
                  <li>
                    <EmptyState
                      compact
                      icon={Users}
                      title={assignSearch ? `No one matches “${assignSearch}”.` : assignFilter === 'selected' ? 'No one selected yet.' : assignFilter === 'unassigned' ? 'Everyone is already on a shift.' : 'No active employees.'}
                    />
                  </li>
                ) : base.map((emp) => {
                  const on = selectedUserIds.includes(emp.id);
                  const current = shiftOfUser[emp.id];
                  const other = current && current.id !== selectedShift.id ? current : null;
                  const wasHere = prevAssigned.includes(emp.id);
                  return (
                    <li key={emp.id}>
                      <button type="button" role="checkbox" aria-checked={on} onClick={() => toggleUserSelection(emp.id)} className={cn('flex w-full cursor-pointer items-center gap-3 px-5 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-500', on ? 'bg-brand-50/60 hover:bg-brand-50' : 'hover:bg-subtle')}>
                        <span className={cn('flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors', on ? 'border-brand-500 bg-brand-500 text-white' : 'border-line-strong bg-surface')} aria-hidden="true">
                          {on && <Check size={11} strokeWidth={3} />}
                        </span>
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-50 text-xs font-semibold text-brand-600 ring-1 ring-inset ring-brand-100">
                          <ProtectedAvatar src={emp.avatar_url} alt={emp.full_name} fallback={emp.full_name?.charAt(0) || 'E'} className="h-full w-full object-cover" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-ink">{emp.full_name}</span>
                          <span className="block truncate text-xs text-ink-3">{[emp.employee_id, emp.role, emp.designation].filter(Boolean).join(' · ')}</span>
                        </span>
                        {on && !wasHere && other ? (
                          <Badge tone="warning" size="xs" dot className="max-sm:max-w-[45%]"><span className="truncate">Moves from {other.name}</span></Badge>
                        ) : !on && wasHere ? (
                          <Badge tone="danger" size="xs" dot>Will be removed</Badge>
                        ) : on && !wasHere ? (
                          <Badge tone="success" size="xs" dot>New</Badge>
                        ) : other ? (
                          <Badge tone="neutral" size="xs" className="hidden sm:inline-flex">On {other.name}</Badge>
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>

              {/* Footer */}
              <div className="flex shrink-0 flex-col gap-2 border-t border-line bg-subtle px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex-row sm:items-center sm:justify-between">
                <p className="text-[13px] text-ink-3" aria-live="polite">
                  {addedCount === 0 && removedCount === 0
                    ? 'No changes yet'
                    : [addedCount > 0 && `+${addedCount} added`, removedCount > 0 && `${removedCount} removed`, movingCount > 0 && `${movingCount} moving from another shift`].filter(Boolean).join(' · ')}
                </p>
                <div className="flex gap-2 [&>*]:max-sm:h-11">
                  <Button variant="secondary" onClick={() => setIsAssignModalOpen(false)} disabled={actionLoading} className="flex-1 sm:flex-none">Cancel</Button>
                  <Button icon={Check} onClick={handleAssignSubmit} disabled={actionLoading || (addedCount === 0 && removedCount === 0)} loading={actionLoading} className="flex-1 sm:flex-none">
                    {actionLoading ? 'Saving…' : 'Save changes'}
                  </Button>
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
          <div className="fixed inset-0 z-[9999] flex items-end justify-center bg-brand-950/50 sm:items-center sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget && !actionLoading) setDeleteTarget(null); }}>
            <div role="alertdialog" aria-modal="true" aria-labelledby="del-shift-title" aria-describedby="del-shift-desc" className="shm-sheet glass-strong flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[24px] sm:max-h-[90vh] sm:rounded-card sm:max-w-md">
              <span className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-line-strong sm:hidden" aria-hidden="true" />
              <div className="flex shrink-0 items-start gap-3 border-b border-line px-5 py-4">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-danger-50 text-danger-600" aria-hidden="true"><Trash2 size={18} /></span>
                <div className="min-w-0">
                  <h2 id="del-shift-title" className="text-base font-medium leading-6 tracking-[-0.01em] text-ink">Delete “{deleteTarget.name}”?</h2>
                  <p className="mt-0.5 font-mono text-xs text-ink-3">{to12(deleteTarget.start_time)} – {to12(deleteTarget.end_time)}</p>
                </div>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
                <p id="del-shift-desc" className="text-sm leading-6 text-ink-2">
                  {people.length > 0
                    ? <><strong className="font-semibold text-ink">{people.length} {people.length === 1 ? 'person' : 'people'}</strong> will go back to the default 09:00 – 18:00 hours. Past attendance isn’t changed.</>
                    : 'No one is assigned to this shift.'}
                </p>
                {people.length > 0 && (
                  <ul className="mt-3 max-h-40 divide-y divide-line overflow-y-auto rounded-lg border border-line bg-subtle">
                    {people.map((p) => (
                      <li key={p.assignment_id || p.user_id} className="flex items-center gap-2.5 px-3 py-2">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-50 text-[10px] font-semibold text-brand-600 ring-1 ring-inset ring-brand-100">
                          <ProtectedAvatar src={p.avatar_url} alt={p.full_name} fallback={p.full_name?.charAt(0) || 'E'} className="h-full w-full object-cover" />
                        </span>
                        <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">{p.full_name}</span>
                        <span className="shrink-0 text-xs text-ink-3">{p.role}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-3 flex items-center gap-1.5 text-xs font-medium text-danger-700"><AlertCircle size={13} aria-hidden="true" /> This can’t be undone.</p>
              </div>
              <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-line bg-subtle px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end [&>*]:max-sm:h-11 [&>*]:max-sm:w-full">
                <Button variant="secondary" autoFocus onClick={() => setDeleteTarget(null)} disabled={actionLoading}>Keep shift</Button>
                <Button variant="danger" icon={Trash2} onClick={async () => { await handleDeleteShift(deleteTarget); setDeleteTarget(null); }} disabled={actionLoading} loading={actionLoading}>
                  Delete shift
                </Button>
              </div>
            </div>
          </div>
        );
      })(), document.body)}
    </div>
  );
}
