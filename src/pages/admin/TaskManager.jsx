import React, { useState, useEffect, useMemo } from 'react';
import {
  CheckSquare, Plus, MessageSquare, Clock, Loader2, Save, Calendar, FileText,
  Send, Paperclip, CheckCircle2, AlertTriangle, Pencil, Download, Eye, ListTodo,
  Inbox, ClipboardCheck
} from 'lucide-react';
import { api } from '../../api/client';
import { useRealtimeEvent } from '../../context/WebSocketContext';

/* ------------------------------------------------------------------ */
/* Presentation helpers                                                */
/* ------------------------------------------------------------------ */

const FIELD =
  'h-10 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 text-[13px] text-slate-900 outline-none placeholder:text-slate-400 focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15';

const LABEL = 'mb-1.5 block text-xs font-semibold text-slate-700';

const SMALL_FIELD =
  'h-9 cursor-pointer rounded-lg border border-slate-200 bg-[#F8FAFC] text-xs font-medium text-slate-900 outline-none focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15';

// Keys mirror the original status switch; unknown statuses fall back to "Assigned"
const STATUS_STYLE = {
  Approved: { label: 'Approved', cls: 'border-emerald-200 bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' },
  Completed: { label: 'Approved', cls: 'border-emerald-200 bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' },
  'Under Review': { label: 'Under Review', cls: 'border-amber-200 bg-amber-50 text-amber-800', dot: 'bg-amber-500' },
  'In Progress': { label: 'In Progress', cls: 'border-blue-200 bg-blue-50 text-[#1A56B7]', dot: 'bg-[#246BDE]' },
  Pending: { label: 'Pending', cls: 'border-slate-200 bg-slate-50 text-slate-700', dot: 'bg-slate-400' },
  Rejected: { label: 'Rejected', cls: 'border-rose-200 bg-rose-50 text-rose-700', dot: 'bg-rose-500' },
  Assigned: { label: 'Assigned', cls: 'border-blue-200 bg-blue-50 text-[#1A56B7]', dot: 'bg-blue-400' }
};

function StatusPill({ status }) {
  const s = STATUS_STYLE[status] || STATUS_STYLE.Assigned;
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${s.cls}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} aria-hidden="true" />
      {s.label}
    </span>
  );
}

const PRIORITY_STYLE = {
  Urgent: 'border-rose-300 bg-rose-100 text-rose-800',
  High: 'border-rose-200 bg-rose-50 text-rose-700',
  Medium: 'border-amber-200 bg-amber-50 text-amber-800',
  Low: 'border-slate-200 bg-slate-50 text-slate-600'
};

function PriorityPill({ priority }) {
  return (
    <span className={`inline-flex whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[10.5px] font-semibold ${PRIORITY_STYLE[priority] || 'border-blue-200 bg-blue-50 text-[#1A56B7]'}`}>
      {priority}
    </span>
  );
}

const DATE_FILTER_OPTIONS = [
  { value: 'all', label: 'All time' },
  { value: 'today', label: 'Today' },
  { value: '7days', label: 'Last 7 days' },
  { value: '1month', label: 'Last 1 month' },
  { value: 'specific', label: 'Specific date' }
];

function DateFilter({ idPrefix, value, onChange, specificDate, onSpecificChange }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label htmlFor={`${idPrefix}-range`} className="sr-only">Date range</label>
      <div className="relative">
        <Calendar size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
        <select
          id={`${idPrefix}-range`}
          value={value}
          onChange={onChange}
          className={`${SMALL_FIELD} pl-8 pr-3`}
        >
          {DATE_FILTER_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>
      {value === 'specific' && (
        <>
          <label htmlFor={`${idPrefix}-date`} className="sr-only">Date</label>
          <input
            id={`${idPrefix}-date`}
            type="date"
            value={specificDate}
            onChange={onSpecificChange}
            className={`${SMALL_FIELD} px-3`}
          />
        </>
      )}
    </div>
  );
}

function CardHeader({ icon, title, subtitle, children }) {
  return (
    <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
      <div className="flex min-w-0 items-start gap-2.5">
        {React.createElement(icon, { size: 18, className: 'mt-0.5 shrink-0 text-[#246BDE]', 'aria-hidden': true })}
        <div className="min-w-0">
          <h2 className="font-display text-[16px] font-bold leading-snug text-[#0B1B3A]">{title}</h2>
          {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
        </div>
      </div>
      {children}
    </div>
  );
}

function EmptyState({ icon, title, hint }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <span className="flex h-11 w-11 items-center justify-center rounded-full border border-blue-100 bg-blue-50 text-[#246BDE]">
        {React.createElement(icon, { size: 20, 'aria-hidden': true })}
      </span>
      <p className="mt-3 text-sm font-semibold text-[#0F172A]">{title}</p>
      {hint && <p className="mt-1 max-w-sm text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

export default function TaskManager() {

  // Tabs: 'assign' (Assign Task & Active Queue) | 'reports' (Submitted Reports)
  const [activeTab, setActiveTab] = useState('assign');

  const [employees, setEmployees] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);

  // Date Filters: 'all' (Default), 'today', '7days', '1month', 'specific'
  const [taskDateFilter, setTaskDateFilter] = useState('today');
  const [taskSpecificDate, setTaskSpecificDate] = useState(new Date().toISOString().slice(0, 10));

  const [reportDateFilter, setReportDateFilter] = useState('today');
  const [reportSpecificDate, setReportSpecificDate] = useState(new Date().toISOString().slice(0, 10));

  // Inline Assign Task Form State
  const [newTaskForm, setNewTaskForm] = useState({
    userId: '',
    title: '',
    description: '',
    dueDate: '',
    priority: 'Medium'
  });
  const [assigning, setAssigning] = useState(false);

  // Remarks State
  const [editingRemarkId, setEditingRemarkId] = useState(null);
  const [remarkDrafts, setRemarkDrafts] = useState({});
  const [actionLoadingId, setActionLoadingId] = useState(null);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  useEffect(() => {
    fetchInitialData();
  }, []);

  // Real-Time WebSocket Listeners for Task Submissions & Updates
  useRealtimeEvent('task:created', () => fetchInitialData(true));
  useRealtimeEvent('task:status_updated', () => fetchInitialData(true));
  useRealtimeEvent('task:submission_created', (data) => {
    fetchInitialData(true);
    showFeedback('success', `🔔 New task deliverable submitted: ${data?.taskTitle || 'Deliverable'}`);
  });
  useRealtimeEvent('task:submission_updated', () => fetchInitialData(true));
  useRealtimeEvent('task:submitted', () => fetchInitialData(true));

  const fetchInitialData = async (isBackground = false) => {
    if (!isBackground) setLoading(true);
    try {
      const [empRes, taskRes] = await Promise.all([
        api.get('/employees?tab=active'),
        api.get('/tasks/all')
      ]);

      const assignableEmployees = (empRes.employees || []).filter(e => e.role === 'Staff' || e.role === 'Intern' || e.role === 'Accountant');
      setEmployees(assignableEmployees);
      if (assignableEmployees.length > 0) {
        setNewTaskForm(prev => ({ ...prev, userId: prev.userId || assignableEmployees[0].id }));
      }

      setTasks(taskRes.tasks || []);
      setReports(taskRes.reports || []);
    } catch (err) {
      console.error('Error loading task manager data:', err);
    } finally {
      if (!isBackground) setLoading(false);
    }
  };

  const showFeedback = (type, text) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback({ type: '', text: '' }), 6000);
  };



  // --- ASSIGN NEW TASK ---
  const handleAssignTask = async (e) => {
    e.preventDefault();
    if (!newTaskForm.userId || !newTaskForm.title.trim()) {
      showFeedback('error', 'Please choose an employee and provide a task title.');
      return;
    }

    setAssigning(true);
    try {
      await api.post('/tasks', newTaskForm);
      showFeedback('success', `Task assigned successfully! Notification dispatched to employee.`);
      setNewTaskForm({
        userId: employees[0]?.id || '',
        title: '',
        description: '',
        dueDate: '',
        priority: 'Medium'
      });
      // Refresh tasks
      const taskRes = await api.get('/tasks/all');
      setTasks(taskRes.tasks || []);
    } catch (err) {
      showFeedback('error', err.message || 'Failed to assign task');
    } finally {
      setAssigning(false);
    }
  };

  // --- UPDATE TASK STATUS DIRECTLY IN QUEUE (Admin / HR) ---
  const handleUpdateTaskStatus = async (taskId, newStatus) => {
    setActionLoadingId(`task-${taskId}`);
    try {
      await api.put(`/tasks/${taskId}/status`, { status: newStatus });
      showFeedback('success', `Task status updated to ${newStatus}`);
      // Refresh tasks & reports
      const taskRes = await api.get('/tasks/all');
      setTasks(taskRes.tasks || []);
      setReports(taskRes.reports || []);
    } catch (err) {
      showFeedback('error', err.message || 'Failed to update task status');
    } finally {
      setActionLoadingId(null);
    }
  };

  // --- APPROVE TASK (Under Review -> Approved) ---
  const handleApproveTask = async (rep) => {
    setActionLoadingId(`approve-${rep.id}`);
    try {
      const pendingRemark = (remarkDrafts[rep.id] || '').trim();
      // 1. Call dedicated report approval endpoint
      await api.put(`/tasks/reports/${rep.id}/approve`, { remark: pendingRemark || undefined });
      if (pendingRemark) {
        setEditingRemarkId(null);
      }

      showFeedback('success', 'Deliverable approved! Status updated to Approved.');
      // Refresh state from backend
      const taskRes = await api.get('/tasks/all');
      setTasks(taskRes.tasks || []);
      setReports(taskRes.reports || []);
    } catch (err) {
      showFeedback('error', err.message || 'Failed to approve deliverable');
    } finally {
      setActionLoadingId(null);
    }
  };

  // --- SAVE OR UPDATE REMARK ---
  const handleSaveRemark = async (reportId) => {
    const text = (remarkDrafts[reportId] || '').trim();
    if (!text) {
      showFeedback('error', 'Please enter a remark before saving.');
      return;
    }

    setActionLoadingId(`remark-${reportId}`);
    try {
      await api.post(`/tasks/reports/${reportId}/remark`, { remark: text });
      showFeedback('success', 'Supervisory remark saved successfully!');
      setEditingRemarkId(null);
      // Refresh reports
      const taskRes = await api.get('/tasks/all');
      setReports(taskRes.reports || []);
      setTasks(taskRes.tasks || []);
    } catch (err) {
      showFeedback('error', err.message || 'Failed to save remark');
    } finally {
      setActionLoadingId(null);
    }
  };

  // --- DATE FILTER LOGIC ---
  const filterByDate = (items, filterType, specificDate, dateKey = 'created_at') => {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    return items.filter(item => {
      if (!item[dateKey]) return true;
      const itemDate = new Date(item[dateKey]);
      if (isNaN(itemDate.getTime())) return true;

      const itemDayStart = new Date(itemDate.getFullYear(), itemDate.getMonth(), itemDate.getDate());

      if (filterType === 'today') {
        return itemDayStart.getTime() === todayStart.getTime();
      } else if (filterType === '7days') {
        const sevenDaysAgo = new Date(todayStart);
        sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
        return itemDate >= sevenDaysAgo;
      } else if (filterType === '1month') {
        const oneMonthAgo = new Date(todayStart);
        oneMonthAgo.setMonth(oneMonthAgo.getMonth() - 1);
        return itemDate >= oneMonthAgo;
      } else if (filterType === 'specific') {
        if (!specificDate) return true;
        const target = new Date(specificDate);
        const targetStart = new Date(target.getFullYear(), target.getMonth(), target.getDate());
        return itemDayStart.getTime() === targetStart.getTime();
      }
      return true; // 'all'
    });
  };

  const filteredTasks = useMemo(() => {
    return filterByDate(tasks, taskDateFilter, taskSpecificDate, 'created_at');
  }, [tasks, taskDateFilter, taskSpecificDate]);

  const filteredReports = useMemo(() => {
    return filterByDate(reports, reportDateFilter, reportSpecificDate, 'created_at');
  }, [reports, reportDateFilter, reportSpecificDate]);

  const renderStatusBadge = (status) => <StatusPill status={status} />;

  const activeCount = tasks.filter((t) => t.status === 'Assigned' || t.status === 'In Progress').length;
  const reviewCount = tasks.filter((t) => t.status === 'Under Review').length;
  const approvedCount = tasks.filter((t) => t.status === 'Approved' || t.status === 'Completed').length;
  const taskFilterLabel = taskDateFilter === 'today' ? 'Today' : taskDateFilter;

  const renderStatusSelect = (task, extraClass = '') => (
    <div className={`flex items-center gap-2 ${extraClass}`}>
      <label htmlFor={`task-status-${task.id}`} className="sr-only">Status for {task.title}</label>
      <select
        id={`task-status-${task.id}`}
        value={task.status}
        disabled={actionLoadingId === `task-${task.id}`}
        onChange={(e) => handleUpdateTaskStatus(task.id, e.target.value)}
        className={`${SMALL_FIELD} px-2.5 disabled:cursor-not-allowed disabled:opacity-60`}
      >
        <option value="Assigned">Assigned</option>
        <option value="In Progress">In Progress</option>
        <option value="Under Review">Under Review</option>
        <option value="Approved">Approved</option>
        <option value="Pending">Pending</option>
      </select>

      {actionLoadingId === `task-${task.id}` && (
        <Loader2 size={14} className="shrink-0 animate-spin text-[#246BDE]" aria-label="Updating status" />
      )}
    </div>
  );

  return (
    <div className="mx-auto flex w-full max-w-[1480px] flex-col gap-6 pb-8">

      {/* ================= Banner ================= */}
      <section className="relative overflow-hidden rounded-2xl border border-[#1E3A6E] p-6 text-white shadow-sm" style={{ background: 'linear-gradient(90deg, #07152F 0%, #0B1B3A 50%, #102A5A 100%)' }}>
        <div className="pointer-events-none absolute -right-16 -top-24 h-96 w-96 rounded-full bg-[#246BDE]/20 blur-3xl" aria-hidden="true" />
        <div className="pointer-events-none absolute -bottom-20 right-1/3 h-64 w-64 rounded-full bg-indigo-500/10 blur-2xl" aria-hidden="true" />

        <div className="relative z-10 flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
          <div className="max-w-2xl space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-blue-200">
              <CheckSquare size={12} className="text-blue-300" aria-hidden="true" />
              Deliverables and reviews
            </div>
            <h1 className="font-display text-[26px] font-extrabold leading-tight sm:text-[30px]">Task manager</h1>
            <p className="text-xs text-slate-300 lg:text-sm">
              Assign tasks to staff and interns, track their progress, and review submitted reports.
            </p>
          </div>

          <div role="tablist" aria-label="Task manager view" className="inline-flex w-full shrink-0 rounded-lg border border-white/15 bg-white/10 p-0.5 text-xs sm:w-auto">
            {[
              { value: 'assign', label: 'Assign and queue', icon: Plus },
              { value: 'reports', label: 'Submitted reports', icon: FileText, count: reports.length }
            ].map((t) => {
              const on = activeTab === t.value;
              return (
                <button
                  key={t.value}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => setActiveTab(t.value)}
                  className={`inline-flex h-9 flex-1 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3.5 transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:flex-none ${on ? 'bg-white font-semibold text-[#0B1B3A] shadow-sm' : 'font-medium text-slate-200 hover:bg-white/10 hover:text-white'}`}
                >
                  {React.createElement(t.icon, { size: 14, 'aria-hidden': true })}
                  {t.label}
                  {t.count !== undefined && (
                    <span className={`min-w-[20px] rounded-full px-1.5 text-center text-[10px] font-bold leading-[18px] tabular-nums ${on ? 'bg-[#246BDE] text-white' : 'bg-white/15 text-slate-100'}`}>{t.count}</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* ================= Summary cards ================= */}
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4 lg:gap-5" aria-label="Task summary">
        {[
          { label: 'Total tasks', value: tasks.length, note: `${employees.length} assignable members`, icon: ListTodo, tone: 'bg-blue-50 text-[#246BDE] border-blue-100' },
          { label: 'Active', value: activeCount, note: 'Assigned or in progress', icon: Clock, tone: 'bg-indigo-50 text-indigo-600 border-indigo-100' },
          { label: 'Under review', value: reviewCount, note: `${reports.length} reports submitted`, icon: ClipboardCheck, tone: 'bg-amber-50 text-amber-600 border-amber-100' },
          { label: 'Approved', value: approvedCount, note: 'Approved or completed', icon: CheckCircle2, tone: 'bg-emerald-50 text-emerald-600 border-emerald-100' }
        ].map((c) => (
          <div key={c.label} className="flex flex-col justify-between rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{c.label}</span>
                {loading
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
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`flex items-center gap-2.5 rounded-lg border px-4 py-3 text-xs font-medium ${feedback.type === 'error' ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}
        >
          {feedback.type === 'error'
            ? <AlertTriangle size={16} className="shrink-0 text-rose-600" aria-hidden="true" />
            : <CheckCircle2 size={16} className="shrink-0 text-emerald-600" aria-hidden="true" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* ================= TAB 1: Assign task & queue ================= */}
      {activeTab === 'assign' && (
        <div className="flex flex-col gap-6">

          {/* Assign form */}
          <section className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <CardHeader icon={Plus} title="Assign a task" subtitle="The employee is notified by email when the task is assigned." />

            <form onSubmit={handleAssignTask} className="space-y-4 px-5 py-5 sm:px-6">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
                <div>
                  <label htmlFor="tm-user" className={LABEL}>Assign to <span className="text-rose-600">*</span></label>
                  <select
                    id="tm-user"
                    required
                    value={newTaskForm.userId}
                    onChange={(e) => setNewTaskForm({ ...newTaskForm, userId: e.target.value })}
                    className={`${FIELD} cursor-pointer`}
                  >
                    {employees.map(emp => (
                      <option key={emp.id} value={emp.id}>
                        {emp.full_name} ({emp.role} • {emp.designation || 'Staff'})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="tm-title" className={LABEL}>Task title <span className="text-rose-600">*</span></label>
                  <input
                    id="tm-title"
                    type="text"
                    required
                    maxLength={150}
                    value={newTaskForm.title}
                    onChange={(e) => setNewTaskForm({ ...newTaskForm, title: e.target.value })}
                    placeholder="e.g. Implement OAuth2 Refresh Token Rotation"
                    className={FIELD}
                  />
                </div>

                <div>
                  <label htmlFor="tm-priority" className={LABEL}>Priority</label>
                  <select
                    id="tm-priority"
                    value={newTaskForm.priority}
                    onChange={(e) => setNewTaskForm({ ...newTaskForm, priority: e.target.value })}
                    className={`${FIELD} cursor-pointer`}
                  >
                    <option value="Low">Low</option>
                    <option value="Medium">Medium</option>
                    <option value="High">High</option>
                    <option value="Urgent">Urgent</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="tm-due" className={LABEL}>Due date</label>
                  <input
                    id="tm-due"
                    type="date"
                    value={newTaskForm.dueDate}
                    onChange={(e) => setNewTaskForm({ ...newTaskForm, dueDate: e.target.value })}
                    className={`${FIELD} cursor-pointer`}
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label htmlFor="tm-desc" className={LABEL}>Description and guidelines</label>
                  <span className="mb-1.5 text-[11px] tabular-nums text-slate-400">{newTaskForm.description.length}/2000</span>
                </div>
                <textarea
                  id="tm-desc"
                  rows={3}
                  maxLength={2000}
                  value={newTaskForm.description}
                  onChange={(e) => setNewTaskForm({ ...newTaskForm, description: e.target.value })}
                  placeholder="Outline key acceptance criteria, branch names, and expected deliverable output..."
                  className="w-full resize-none rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2.5 text-[13px] text-slate-900 outline-none placeholder:text-slate-400 focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15"
                />
              </div>

              <div className="flex justify-end border-t border-slate-100 pt-4">
                <button
                  type="submit"
                  disabled={assigning}
                  className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#246BDE] px-4 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#1A56B7] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#246BDE] disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
                >
                  {assigning ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Send size={16} aria-hidden="true" />}
                  <span>Assign task and notify</span>
                </button>
              </div>
            </form>
          </section>

          {/* Task queue */}
          <section className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <CardHeader icon={ListTodo} title="Assigned tasks" subtitle="Live status of every staff and intern task. Change a status inline.">
              <DateFilter
                idPrefix="tm-task-filter"
                value={taskDateFilter}
                onChange={(e) => setTaskDateFilter(e.target.value)}
                specificDate={taskSpecificDate}
                onSpecificChange={(e) => setTaskSpecificDate(e.target.value)}
              />
            </CardHeader>

            {loading ? (
              <div className="space-y-2 p-5 sm:p-6" aria-busy="true">
                <span className="sr-only">Loading tasks queue…</span>
                {[0, 1, 2, 3].map((i) => <div key={i} className="h-14 animate-pulse rounded-lg bg-slate-100" />)}
              </div>
            ) : filteredTasks.length === 0 ? (
              <EmptyState
                icon={Inbox}
                title="No tasks in this range"
                hint={`No tasks match the selected date range (${taskFilterLabel}).`}
              />
            ) : (
              <>
                {/* Desktop table */}
                <div className="hidden lg:block">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        <th scope="col" className="px-5 py-3">Task</th>
                        <th scope="col" className="px-4 py-3">Assigned to</th>
                        <th scope="col" className="px-4 py-3">Priority</th>
                        <th scope="col" className="px-4 py-3">Due date</th>
                        <th scope="col" className="px-4 py-3">Status</th>
                        <th scope="col" className="px-5 py-3">Assigned on</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredTasks.map(task => (
                        <tr key={task.id} className="transition-colors hover:bg-slate-50/70">
                          <td className="max-w-md px-5 py-3">
                            <span className="block text-[13px] font-semibold text-[#0F172A]">{task.title}</span>
                            {task.description && (
                              <p className="mt-0.5 max-w-sm truncate text-[11px] text-slate-500">{task.description}</p>
                            )}
                          </td>

                          <td className="px-4 py-3">
                            <span className="block text-[13px] font-medium text-[#0F172A]">{task.employee_name || 'Staff Member'}</span>
                            <span className="text-[11px] text-slate-500">
                              {task.employee_role || 'Staff'} {task.emp_code ? `• ${task.emp_code}` : ''}
                            </span>
                          </td>

                          <td className="px-4 py-3">
                            <PriorityPill priority={task.priority} />
                          </td>

                          <td className="whitespace-nowrap px-4 py-3 tabular-nums text-slate-700">
                            {task.due_date ? new Date(task.due_date).toLocaleDateString() : '--'}
                          </td>

                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2">
                              <StatusPill status={task.status} />
                              {renderStatusSelect(task)}
                            </div>
                          </td>

                          <td className="whitespace-nowrap px-5 py-3 tabular-nums text-slate-500">
                            {new Date(task.created_at).toLocaleDateString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile / tablet cards */}
                <ul className="divide-y divide-slate-100 lg:hidden">
                  {filteredTasks.map(task => (
                    <li key={task.id} className="space-y-2.5 px-5 py-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <span className="block text-[13px] font-semibold text-[#0F172A]">{task.title}</span>
                          {task.description && (
                            <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-500">{task.description}</p>
                          )}
                        </div>
                        <PriorityPill priority={task.priority} />
                      </div>
                      <div className="text-[11px] text-slate-500">
                        <span className="font-medium text-[#0F172A]">{task.employee_name || 'Staff Member'}</span>
                        {' · '}{task.employee_role || 'Staff'} {task.emp_code ? `• ${task.emp_code}` : ''}
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] tabular-nums text-slate-500">
                        <span>Due: <span className="text-slate-700">{task.due_date ? new Date(task.due_date).toLocaleDateString() : '--'}</span></span>
                        <span>Assigned on: <span className="text-slate-700">{new Date(task.created_at).toLocaleDateString()}</span></span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusPill status={task.status} />
                        {renderStatusSelect(task)}
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

        </div>
      )}

      {/* ================= TAB 2: Submitted reports ================= */}
      {activeTab === 'reports' && (
        <section className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <CardHeader icon={FileText} title="Submitted reports" subtitle="Review deliverables, open uploaded documents, and leave a remark.">
            <DateFilter
              idPrefix="tm-report-filter"
              value={reportDateFilter}
              onChange={(e) => setReportDateFilter(e.target.value)}
              specificDate={reportSpecificDate}
              onSpecificChange={(e) => setReportSpecificDate(e.target.value)}
            />
          </CardHeader>

          <div className="space-y-4 p-5 sm:p-6">
            {filteredReports.length === 0 ? (
              <EmptyState
                icon={Inbox}
                title="No submitted reports"
                hint="No submitted reports found for the selected timeframe."
              />
            ) : (
              filteredReports.map((rep) => {
                const hasExistingRemark = Boolean(rep.admin_remarks && rep.admin_remarks.trim().length > 0);
                const isEditingThisRemark = editingRemarkId === rep.id;
                const isApproved = rep.status === 'Approved' || rep.task_status === 'Approved' || rep.task_status === 'Completed';

                return (
                  <article key={rep.id} className="overflow-hidden rounded-lg border border-slate-200 bg-white">

                    {/* Header */}
                    <div className="flex flex-col justify-between gap-2 border-b border-slate-100 bg-[#F8FAFC] px-4 py-3 sm:flex-row sm:items-start sm:px-5">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-display text-[14px] font-bold text-[#0B1B3A]">{rep.task_title || 'General Task Report'}</h3>
                          {renderStatusBadge(rep.status || rep.task_status || 'Under Review')}
                        </div>
                        <span className="mt-0.5 block text-[11px] text-slate-500">
                          Submitted by <span className="font-semibold text-slate-700">{rep.employee_name || rep.user_full_name || 'Member'}</span> ({rep.employee_role || 'Staff'})
                        </span>
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] tabular-nums text-slate-500">
                        <Clock size={12} aria-hidden="true" />
                        {new Date(rep.created_at).toLocaleString()}
                      </span>
                    </div>

                    <div className="space-y-4 px-4 py-4 sm:px-5">
                      {/* Report text */}
                      <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-slate-700">{rep.report_text}</p>

                      {/* Remark: display vs edit */}
                      {hasExistingRemark && !isEditingThisRemark ? (
                        <div className="flex flex-col justify-between gap-3 rounded-lg border border-blue-100 bg-blue-50/60 px-4 py-3 text-xs sm:flex-row sm:items-start">
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#1A56B7]">
                              <MessageSquare size={13} aria-hidden="true" />
                              <span>Remark by {rep.remarked_by_name || 'HR/Admin'}</span>
                            </div>
                            <p className="leading-relaxed text-slate-700">{rep.admin_remarks}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingRemarkId(rep.id);
                              setRemarkDrafts(prev => ({ ...prev, [rep.id]: rep.admin_remarks }));
                            }}
                            className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 self-start rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-[#246BDE]"
                            title="Edit this remark"
                          >
                            <Pencil size={12} aria-hidden="true" />
                            <span>Edit</span>
                          </button>
                        </div>
                      ) : (
                        <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center">
                          <label htmlFor={`remark-${rep.id}`} className="sr-only">Remark for {rep.task_title || 'report'}</label>
                          <input
                            id={`remark-${rep.id}`}
                            type="text"
                            maxLength={1000}
                            placeholder={hasExistingRemark ? "Update supervisory feedback or appraisal remark..." : "Add formal supervisory feedback or appraisal remarks..."}
                            value={remarkDrafts[rep.id] !== undefined ? remarkDrafts[rep.id] : (rep.admin_remarks || '')}
                            onChange={(e) => setRemarkDrafts(prev => ({ ...prev, [rep.id]: e.target.value }))}
                            className="h-10 min-w-0 flex-1 rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 text-[13px] text-slate-900 outline-none placeholder:text-slate-400 focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15"
                          />
                          <div className="flex shrink-0 items-center gap-2">
                            <button
                              type="button"
                              disabled={actionLoadingId === `remark-${rep.id}` || !(remarkDrafts[rep.id] !== undefined ? remarkDrafts[rep.id].trim() : rep.admin_remarks?.trim())}
                              onClick={() => handleSaveRemark(rep.id)}
                              className="inline-flex h-10 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#246BDE] px-4 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#1A56B7] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#246BDE] disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none"
                            >
                              {actionLoadingId === `remark-${rep.id}` ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Save size={14} aria-hidden="true" />}
                              <span>{hasExistingRemark ? 'Save update' : 'Save remark'}</span>
                            </button>
                            {hasExistingRemark && isEditingThisRemark && (
                              <button
                                type="button"
                                onClick={() => setEditingRemarkId(null)}
                                className="inline-flex h-10 cursor-pointer items-center rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-[#246BDE]"
                              >
                                Cancel
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Footer: status + approve */}
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-[#F8FAFC] px-4 py-3 sm:px-5">
                      <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                        <span>Submission status:</span>
                        {renderStatusBadge(rep.status || rep.task_status || 'Under Review')}
                      </div>

                      <div className="flex w-full items-center gap-2 sm:w-auto">
                        {rep.status === 'Rejected' && !isApproved ? (
                          <span className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600">
                            <span>Closed — no longer pending review</span>
                          </span>
                        ) : !isApproved ? (
                          <button
                            type="button"
                            disabled={actionLoadingId === `approve-${rep.id}`}
                            onClick={() => handleApproveTask(rep)}
                            className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
                            title="Approve deliverable and change status to Approved"
                          >
                            {actionLoadingId === `approve-${rep.id}` ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <CheckCircle2 size={14} aria-hidden="true" />}
                            <span>Approve deliverable</span>
                          </button>
                        ) : (
                          <span className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-700">
                            <CheckCircle2 size={14} className="text-emerald-600" aria-hidden="true" />
                            <span>Approved and verified</span>
                          </span>
                        )}
                      </div>
                    </div>

                  </article>
                );
              })
            )}
          </div>
        </section>
      )}

    </div>
  );
}
