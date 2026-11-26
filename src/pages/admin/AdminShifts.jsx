import React, { useState, useEffect } from 'react';
import {
  Clock, Plus, Users, Edit3, Trash2, CheckCircle2,
  AlertCircle, Moon, Sun, Search, X, Loader2, Sparkles,
  Calendar, ShieldCheck, UserCheck, ArrowRight, RefreshCw, Check
} from 'lucide-react';
import { api } from '../../api/client';
import { useTheme } from '../../context/ThemeContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import { ProtectedAvatar } from '../../utils/fileClient';

export default function AdminShifts() {
  const { themeConfig } = useTheme();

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
    if (!window.confirm(`Are you sure you want to delete shift "${shift.name}"? All active assignments will be released.`)) return;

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
    // Pre-select currently assigned users
    const currentAssigned = (shift.assigned_employees || []).map(e => e.user_id);
    setSelectedUserIds(currentAssigned);
    setAssignSearch('');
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

  return (
    <div className="space-y-6 animate-in fade-in duration-300 max-w-7xl mx-auto pb-12">
      
      {/* Header Card */}
      <div className="vibrant-glass-card p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-80 h-80 bg-gradient-to-bl from-sky-400/15 via-blue-500/10 to-transparent rounded-full blur-3xl pointer-events-none"></div>

        <div className="relative z-10">
          <div className="flex items-center gap-2 mb-1.5">
            <div className="p-2 rounded-2xl shadow-xs" style={{ backgroundColor: themeConfig.light, color: themeConfig.primary }}>
              <Clock size={20} />
            </div>
            <span className="text-xs font-black uppercase tracking-widest" style={{ color: themeConfig.primary }}>
              Operational Workforce Schedules
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-950 tracking-tight">
            Shift Management
          </h1>
          <p className="text-slate-500 text-xs sm:text-sm mt-1 font-medium">
            Configure working hours, timing policies (On-Time, Late, Out-of-Time), overnight rosters, and assign personnel.
          </p>
        </div>

        <div className="relative z-10 flex items-center gap-3">
          <button
            type="button"
            onClick={openCreateModal}
            className="px-4 py-2.5 rounded-2xl text-white font-black text-xs shadow-md transition-all cursor-pointer flex items-center gap-2 hover:scale-102"
            style={{ background: themeConfig.gradient }}
          >
            <Plus size={16} />
            <span>Create Shift</span>
          </button>
        </div>
      </div>

      {/* Global Feedback Banner */}
      {feedback.text && (
        <div className={`p-4 rounded-2xl text-xs font-bold flex items-center gap-2 animate-in fade-in duration-200 ${
          feedback.type === 'error'
            ? 'bg-rose-50 text-rose-800 border border-rose-200'
            : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
        }`}>
          {feedback.type === 'error' ? <AlertCircle size={16} /> : <CheckCircle2 size={16} />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Shifts Grid */}
      {loading ? (
        <div className="py-20 text-center text-slate-400 font-bold">
          <Loader2 size={28} className="animate-spin mx-auto mb-3 text-cyan-600" />
          <span>Loading workforce shifts...</span>
        </div>
      ) : shifts.length === 0 ? (
        <div className="vibrant-glass-card p-12 text-center space-y-3">
          <div className="w-14 h-14 rounded-3xl bg-slate-100 flex items-center justify-center mx-auto text-slate-400">
            <Clock size={28} />
          </div>
          <h3 className="text-base font-black text-slate-900">No Custom Shifts Configured</h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            All employees are currently operating under standard default office hours (09:00 AM – 06:00 PM). Click "Create Shift" to define specific timings.
          </p>
          <button
            onClick={openCreateModal}
            className="px-4 py-2 rounded-xl text-white font-bold text-xs shadow-xs cursor-pointer inline-flex items-center gap-2 mt-2"
            style={{ background: themeConfig.gradient }}
          >
            <Plus size={14} />
            <span>Add First Shift</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {shifts.map((shift) => {
            const isOvernight = shift.is_overnight;
            const assigned = shift.assigned_employees || [];

            return (
              <div
                key={shift.id}
                className="vibrant-glass-card p-5 sm:p-6 flex flex-col justify-between border border-slate-200/80 hover:shadow-lg transition-all relative overflow-hidden group"
              >
                {/* Status & Icon Pill */}
                <div className="flex items-start justify-between gap-3 mb-4">
                  <div className="flex items-center gap-2.5">
                    <div className={`p-2.5 rounded-2xl ${
                      isOvernight ? 'bg-indigo-50 text-indigo-700' : 'bg-amber-50 text-amber-700'
                    }`}>
                      {isOvernight ? <Moon size={20} /> : <Sun size={20} />}
                    </div>
                    <div>
                      <h3 className="text-base font-black text-slate-900 group-hover:text-blue-600 transition-colors">
                        {shift.name}
                      </h3>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
                          shift.status === 'Active'
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : 'bg-slate-100 text-slate-500 border border-slate-200'
                        }`}>
                          {shift.status}
                        </span>
                        {isOvernight && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                            Overnight
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Actions dropdown/buttons */}
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditModal(shift)}
                      title="Edit Shift Timings & Policy"
                      className="p-1.5 rounded-xl hover:bg-slate-100 text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
                    >
                      <Edit3 size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteShift(shift)}
                      title="Delete Shift"
                      className="p-1.5 rounded-xl hover:bg-rose-50 text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>

                {/* Timing & Configurable Policy Breakdowns */}
                <div className="p-3.5 bg-slate-50/80 rounded-2xl border border-slate-100 mb-4 space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500 font-bold flex items-center gap-1.5">
                      <Clock size={13} className="text-slate-400" />
                      Shift Hours
                    </span>
                    <span className="font-black text-slate-900 font-mono">
                      {shift.start_time?.slice(0, 5)} – {shift.end_time?.slice(0, 5)}
                    </span>
                  </div>

                  {/* Configurable Policy Badges */}
                  <div className="pt-2 border-t border-slate-200/50 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-extrabold text-emerald-800 flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                        ON TIME
                      </span>
                      <span className="font-mono font-bold text-slate-700">
                        {shift.policy?.on_time_window || `${shift.start_time?.slice(0, 5)} – ${shift.on_time_cutoff?.slice(0, 5)}`}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-extrabold text-amber-800 flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                        LATE
                      </span>
                      <span className="font-mono font-bold text-slate-700">
                        {shift.policy?.late_window || `After On-Time – ${shift.late_cutoff?.slice(0, 5)}`}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-extrabold text-rose-800 flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
                        OUT OF TIME
                      </span>
                      <span className="font-mono font-bold text-rose-700">
                        {shift.policy?.out_of_time_threshold || `After ${shift.late_cutoff?.slice(0, 5)}`}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[11px] pt-1.5 border-t border-slate-200/50 text-slate-500">
                    <span className="font-medium">Daily Required Hours</span>
                    <span className="font-bold text-slate-800">
                      {shift.duration_hours} Hours
                    </span>
                  </div>
                </div>

                {/* Assigned Employees Roster */}
                <div className="space-y-2 mb-5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-700 flex items-center gap-1.5">
                      <Users size={13} style={{ color: themeConfig.primary }} />
                      Assigned Personnel
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-slate-100 text-slate-700">
                      {assigned.length} Active
                    </span>
                  </div>

                  {assigned.length === 0 ? (
                    <p className="text-[11px] text-slate-400 font-medium italic">
                      No employees assigned to this shift yet.
                    </p>
                  ) : (
                    <div className="flex items-center gap-1.5 overflow-hidden">
                      <div className="flex -space-x-2 overflow-hidden py-1">
                        {assigned.slice(0, 6).map((emp) => (
                          <div
                            key={emp.assignment_id || emp.user_id}
                            title={`${emp.full_name} (${emp.role})`}
                            className="w-7 h-7 rounded-full ring-2 ring-white overflow-hidden bg-slate-900 text-cyan-300 font-bold text-[10px] flex items-center justify-center shrink-0"
                          >
                            <ProtectedAvatar
                              src={emp.avatar_url}
                              alt={emp.full_name}
                              fallback={emp.full_name?.charAt(0) || 'E'}
                              className="w-full h-full object-cover"
                            />
                          </div>
                        ))}
                      </div>
                      {assigned.length > 6 && (
                        <span className="text-[10px] font-bold text-slate-500 font-mono">
                          +{assigned.length - 6} more
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Assign Button */}
                <button
                  type="button"
                  onClick={() => openAssignModal(shift)}
                  className="w-full py-2.5 px-4 rounded-xl border border-slate-200 hover:border-blue-400 bg-white hover:bg-slate-50 text-slate-800 font-bold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer shadow-2xs group-hover:shadow-xs"
                >
                  <UserCheck size={14} style={{ color: themeConfig.primary }} />
                  <span>Assign / Manage Personnel</span>
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* CREATE / EDIT SHIFT MODAL */}
      {isShiftModalOpen && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md overflow-y-auto animate-in fade-in">
          <div className="bg-white rounded-3xl p-6 sm:p-8 max-w-lg w-full shadow-2xl space-y-5 border border-slate-100">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl" style={{ backgroundColor: themeConfig.light, color: themeConfig.primary }}>
                  <Clock size={18} />
                </div>
                <h3 className="text-lg font-black text-slate-900">
                  {selectedShift ? 'Edit Shift Configuration' : 'Create New Shift'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsShiftModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
              >
                <X size={20} />
              </button>
            </div>

            {modalError && (
              <div className="p-3 bg-rose-50 text-rose-800 border border-rose-200 rounded-xl text-xs font-bold">
                {modalError}
              </div>
            )}

            <form onSubmit={handleShiftSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Shift Name *</label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={shiftForm.name}
                  onChange={(e) => setShiftForm({ ...shiftForm, name: e.target.value })}
                  placeholder="e.g. Morning Shift, Extended Morning Shift, Night Shift"
                  className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-bold text-slate-900 focus:border-blue-600 focus:bg-white transition-colors text-sm"
                />
              </div>

              {/* Working Hours */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Start Time (24h) *</label>
                  <input
                    type="time"
                    required
                    value={shiftForm.startTime}
                    onChange={(e) => handleStartTimeChange(e.target.value)}
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-bold text-slate-900 focus:border-blue-600 focus:bg-white cursor-pointer font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">End Time (24h) *</label>
                  <input
                    type="time"
                    required
                    value={shiftForm.endTime}
                    onChange={(e) => setShiftForm({ ...shiftForm, endTime: e.target.value })}
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-bold text-slate-900 focus:border-blue-600 focus:bg-white cursor-pointer font-mono text-sm"
                  />
                </div>
              </div>

              {/* Configurable Attendance Timing Policy */}
              <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200/80 space-y-3">
                <span className="text-xs font-extrabold uppercase tracking-wider text-slate-700 block">
                  Attendance Timing Policy
                </span>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-emerald-800 mb-1">
                      On-Time Cutoff *
                    </label>
                    <input
                      type="time"
                      required
                      value={shiftForm.onTimeCutoff}
                      onChange={(e) => setShiftForm({ ...shiftForm, onTimeCutoff: e.target.value })}
                      className="w-full p-2.5 bg-white border border-emerald-300 rounded-xl outline-none font-bold text-slate-900 focus:border-emerald-500 font-mono text-xs"
                    />
                    <span className="text-[10px] text-slate-400 block mt-1">
                      Up to this time is marked On Time
                    </span>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-amber-800 mb-1">
                      Late Cutoff *
                    </label>
                    <input
                      type="time"
                      required
                      value={shiftForm.lateCutoff}
                      onChange={(e) => setShiftForm({ ...shiftForm, lateCutoff: e.target.value, outOfTimeCutoff: e.target.value })}
                      className="w-full p-2.5 bg-white border border-amber-300 rounded-xl outline-none font-bold text-slate-900 focus:border-amber-500 font-mono text-xs"
                    />
                    <span className="text-[10px] text-slate-400 block mt-1">
                      After On-Time up to this is Late
                    </span>
                  </div>
                </div>

                <div className="p-2.5 bg-rose-50 border border-rose-200/60 rounded-xl text-[11px] font-bold text-rose-800 flex items-center justify-between">
                  <span>Out-of-Time Threshold:</span>
                  <span className="font-mono">After {shiftForm.lateCutoff || '09:15'} (Requires Late Request)</span>
                </div>
              </div>

              {shiftForm.endTime < shiftForm.startTime && (
                <div className="p-2.5 bg-indigo-50 border border-indigo-100 rounded-xl text-[11px] font-bold text-indigo-800 flex items-center gap-1.5">
                  <Moon size={14} className="shrink-0 text-indigo-600" />
                  <span>Overnight shift detected (ends the following day).</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Status</label>
                <select
                  value={shiftForm.status}
                  onChange={(e) => setShiftForm({ ...shiftForm, status: e.target.value })}
                  className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl outline-none font-bold text-slate-900 cursor-pointer text-sm"
                >
                  <option value="Active">Active (Enforced on Attendance)</option>
                  <option value="Inactive">Inactive (Disabled)</option>
                </select>
              </div>

              <div className="flex justify-end gap-3 pt-3">
                <button
                  type="button"
                  onClick={() => setIsShiftModalOpen(false)}
                  disabled={actionLoading}
                  className="px-5 py-2.5 rounded-2xl border border-slate-200 font-bold text-slate-600 hover:bg-slate-50 cursor-pointer text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={actionLoading}
                  className="px-6 py-2.5 rounded-2xl text-white font-black text-xs shadow-md cursor-pointer disabled:opacity-50 transition-all hover:scale-102 flex items-center justify-center gap-2"
                  style={{ background: themeConfig.gradient }}
                >
                  {actionLoading ? (
                    <>
                      <Loader2 size={14} className="animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <span>{selectedShift ? 'Update Shift' : 'Create Shift'}</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ASSIGN EMPLOYEES MODAL */}
      {isAssignModalOpen && selectedShift && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md overflow-y-auto animate-in fade-in">
          <div className="bg-white rounded-3xl p-6 sm:p-8 max-w-xl w-full shadow-2xl space-y-5 border border-slate-100 flex flex-col max-h-[90vh]">
            
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-3 shrink-0">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-[10px] font-black uppercase tracking-widest text-blue-600">
                    Shift Assignment
                  </span>
                  <span className="font-mono text-[10px] font-bold text-slate-400">
                    ({selectedShift.start_time?.slice(0, 5)} – {selectedShift.end_time?.slice(0, 5)})
                  </span>
                </div>
                <h3 className="text-xl font-black text-slate-900">
                  Assign Personnel to {selectedShift.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsAssignModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
              >
                <X size={20} />
              </button>
            </div>

            {modalError && (
              <div className="p-3 bg-rose-50 text-rose-800 border border-rose-200 rounded-xl text-xs font-bold shrink-0">
                {modalError}
              </div>
            )}

            {/* Search Input */}
            <div className="relative shrink-0">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={15} />
              <input
                type="text"
                value={assignSearch}
                onChange={(e) => setAssignSearch(e.target.value)}
                placeholder="Search by name, email, employee ID, or role..."
                className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl outline-none text-xs font-semibold text-slate-900 focus:border-blue-600 focus:bg-white"
              />
            </div>

            {/* Personnel Roster Multi-Select */}
            <div className="flex-1 overflow-y-auto space-y-1.5 pr-1 divide-y divide-slate-100 min-h-[220px]">
              {filteredEmployeesForAssign.length === 0 ? (
                <div className="py-10 text-center text-slate-400 font-bold text-xs">
                  No matching active personnel found.
                </div>
              ) : (
                filteredEmployeesForAssign.map((emp) => {
                  const isSelected = selectedUserIds.includes(emp.id);

                  return (
                    <div
                      key={emp.id}
                      onClick={() => toggleUserSelection(emp.id)}
                      className={`flex items-center justify-between p-3 rounded-2xl cursor-pointer transition-all ${
                        isSelected
                          ? 'bg-blue-50/70 border border-blue-200 shadow-2xs'
                          : 'hover:bg-slate-50 border border-transparent'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-8 h-8 rounded-full overflow-hidden bg-slate-900 text-cyan-300 font-bold text-xs flex items-center justify-center shrink-0">
                          <ProtectedAvatar
                            src={emp.avatar_url}
                            alt={emp.full_name}
                            fallback={emp.full_name?.charAt(0) || 'E'}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="font-bold text-slate-900 text-xs truncate">
                            {emp.full_name}
                          </p>
                          <p className="text-[10px] text-slate-400 font-mono truncate">
                            {emp.employee_id} • {emp.role} ({emp.designation || 'Specialist'})
                          </p>
                        </div>
                      </div>

                      <div className={`w-5 h-5 rounded-lg flex items-center justify-center transition-all ${
                        isSelected ? 'bg-blue-600 text-white' : 'border border-slate-300'
                      }`}>
                        {isSelected && <Check size={12} strokeWidth={3} />}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Modal Actions */}
            <div className="flex items-center justify-between pt-3 border-t border-slate-100 shrink-0">
              <span className="text-xs font-bold text-slate-500">
                {selectedUserIds.length} employee(s) selected
              </span>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setIsAssignModalOpen(false)}
                  disabled={actionLoading}
                  className="px-5 py-2.5 rounded-2xl border border-slate-200 font-bold text-slate-600 hover:bg-slate-50 cursor-pointer text-xs"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleAssignSubmit}
                  disabled={actionLoading}
                  className="px-6 py-2.5 rounded-2xl text-white font-black text-xs shadow-md cursor-pointer disabled:opacity-50 transition-all hover:scale-102 flex items-center justify-center gap-2"
                  style={{ background: themeConfig.gradient }}
                >
                  {actionLoading ? (
                    <>
                      <Loader2 size={14} className="animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <span>Save Assignments</span>
                  )}
                </button>
              </div>
            </div>

          </div>
        </div>
      )}

    </div>
  );
}
