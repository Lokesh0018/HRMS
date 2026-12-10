import React, { useState, useEffect, useMemo } from 'react';
import {
  CheckSquare, Plus, MessageSquare, Clock, Loader2, Save, Calendar, FileText,
  Send, Paperclip, CheckCircle2, AlertTriangle, Pencil, Download, Eye, ListTodo,
  Inbox, ClipboardCheck
} from 'lucide-react';
import { api } from '../../api/client';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import {
  PageHeader, Card, CardHeader, StatCard, Button, Badge, Callout, EmptyState, Skeleton,
  Table, THead, TH, TR, TD, Field, FIELD, cn,
  CardBody, FormSection, Meter, TickMeter, CHART, notify
} from '../../components/ui';

/* ------------------------------------------------------------------ */
/* Presentation helpers                                                */
/* ------------------------------------------------------------------ */

// Compact select / date control used in card-header filters and the inline status select
const SMALL_FIELD = cn(FIELD.select, 'h-8 w-auto text-[13px] max-sm:h-11');

// Keys mirror the original status switch; unknown statuses fall back to "Assigned"
const STATUS_STYLE = {
  Approved: { label: 'Approved', tone: 'success' },
  Completed: { label: 'Approved', tone: 'success' },
  'Under Review': { label: 'Under Review', tone: 'brand' },
  'In Progress': { label: 'In Progress', tone: 'info' },
  Pending: { label: 'Pending', tone: 'warning' },
  Rejected: { label: 'Rejected', tone: 'danger' },
  Assigned: { label: 'Assigned', tone: 'neutral' }
};

function StatusPill({ status }) {
  const s = STATUS_STYLE[status] || STATUS_STYLE.Assigned;
  return <Badge tone={s.tone} dot>{s.label}</Badge>;
}

const PRIORITY_TONE = {
  Urgent: 'danger',
  High: 'danger',
  Medium: 'warning',
  Low: 'neutral'
};

function PriorityPill({ priority }) {
  return (
    <Badge tone={PRIORITY_TONE[priority] || 'brand'} dot size="xs" className={priority === 'Urgent' ? 'font-semibold' : undefined}>
      {priority}
    </Badge>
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
        <Calendar size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3" aria-hidden="true" />
        <select
          id={`${idPrefix}-range`}
          value={value}
          onChange={onChange}
          className={cn(SMALL_FIELD, 'pl-8')}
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
            className={cn(FIELD.input, 'h-8 w-auto text-[13px] max-sm:h-11')}
          />
        </>
      )}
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
      notify.success('Task assigned', 'The employee has been notified.');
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
      notify.error('Couldn’t assign task', err.message);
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
      notify.success('Task status updated', newStatus);
      // Refresh tasks & reports
      const taskRes = await api.get('/tasks/all');
      setTasks(taskRes.tasks || []);
      setReports(taskRes.reports || []);
    } catch (err) {
      showFeedback('error', err.message || 'Failed to update task status');
      notify.error('Couldn’t update task status', err.message);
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
      notify.success('Deliverable approved', rep.task_title);
      // Refresh state from backend
      const taskRes = await api.get('/tasks/all');
      setTasks(taskRes.tasks || []);
      setReports(taskRes.reports || []);
    } catch (err) {
      showFeedback('error', err.message || 'Failed to approve deliverable');
      notify.error('Couldn’t approve deliverable', err.message);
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
      notify.success('Remark saved');
      setEditingRemarkId(null);
      // Refresh reports
      const taskRes = await api.get('/tasks/all');
      setReports(taskRes.reports || []);
      setTasks(taskRes.tasks || []);
    } catch (err) {
      showFeedback('error', err.message || 'Failed to save remark');
      notify.error('Couldn’t save remark', err.message);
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
        className={cn(SMALL_FIELD, 'text-xs')}
      >
        <option value="Assigned">Assigned</option>
        <option value="In Progress">In Progress</option>
        <option value="Under Review">Under Review</option>
        <option value="Approved">Approved</option>
        <option value="Pending">Pending</option>
      </select>

      {actionLoadingId === `task-${task.id}` && (
        <Loader2 size={14} className="shrink-0 animate-spin text-brand-500" aria-label="Updating status" />
      )}
    </div>
  );

  const VIEW_TABS = [
    { value: 'assign', label: 'Assign and queue', short: 'Assign', icon: Plus },
    { value: 'reports', label: 'Submitted reports', short: 'Reports', icon: FileText, count: reports.length }
  ];

  return (
    <div className="flex flex-col gap-6">

      {/* ================= Page header ================= */}
      <PageHeader
        eyebrow="Deliverables and reviews"
        title="Task manager"
        description="Assign tasks to staff and interns, track their progress, and review submitted reports."
        tabs={
          <div role="tablist" aria-label="Task manager view" className="flex w-full items-center gap-0.5 rounded-control bg-muted p-0.5 sm:inline-flex sm:w-auto sm:self-start">
            {VIEW_TABS.map((t) => {
              const on = activeTab === t.value;
              const TabIcon = t.icon;
              return (
                <button
                  key={t.value}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => setActiveTab(t.value)}
                  className={cn(
                    'inline-flex h-11 flex-1 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-[6px] px-3 text-[13px] font-medium transition-colors duration-150 sm:h-8 sm:flex-none',
                    'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500',
                    on ? 'bg-surface text-ink shadow-card' : 'text-ink-3 hover:text-ink'
                  )}
                >
                  <TabIcon size={14} aria-hidden="true" />
                  {/* Full labels don't fit two-up on narrow phones */}
                  <span className="max-[479px]:hidden">{t.label}</span>
                  <span className="hidden max-[479px]:inline">{t.short}</span>
                  {t.count !== undefined && (
                    <span className={cn('rounded-full px-1.5 text-[11px] font-semibold tabular-nums', on ? 'bg-brand-50 text-brand-600' : 'bg-surface/70 text-ink-3')}>{t.count}</span>
                  )}
                </button>
              );
            })}
          </div>
        }
      />

      {/* ================= Summary cards ================= */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Task summary">
        <StatCard label="Total tasks" value={tasks.length} icon={ListTodo} tone="navy" hint={`${employees.length} assignable members`} loading={loading}
          chart={tasks.length > 0 ? (
            <TickMeter ticks={28} height={22} total={tasks.length} unit="tasks" restLabel="Other"
              segments={[
                { label: 'Active', value: activeCount, color: CHART.blue },
                { label: 'Under review', value: reviewCount, color: CHART.cyan },
                { label: 'Approved', value: approvedCount, color: CHART.charcoal }
              ]}
              label={`${activeCount} active, ${reviewCount} under review, ${approvedCount} approved of ${tasks.length} tasks`} />
          ) : null} />
        <StatCard label="Active" value={activeCount} icon={Clock} tone="brand" hint="Assigned or in progress" loading={loading}
          chart={tasks.length > 0 ? <Meter value={activeCount} max={tasks.length} tone="brand" label="Active share of all tasks" /> : null} />
        <StatCard label="Under review" value={reviewCount} icon={ClipboardCheck} tone="warning" hint={`${reports.length} reports submitted`} loading={loading}
          chart={tasks.length > 0 ? <Meter value={reviewCount} max={tasks.length} tone="warning" label="Under review share of all tasks" /> : null} />
        <StatCard label="Approved" value={approvedCount} icon={CheckCircle2} tone="success" hint="Approved or completed" loading={loading}
          chart={tasks.length > 0 ? <Meter value={approvedCount} max={tasks.length} tone="success" label="Approved share of all tasks" /> : null} />
      </section>

      {/* ================= Feedback ================= */}
      {feedback.text && (
        <Callout tone={feedback.type === 'error' ? 'danger' : 'success'} icon={feedback.type === 'error' ? AlertTriangle : CheckCircle2}>
          {feedback.text}
        </Callout>
      )}

      {/* ================= TAB 1: Assign task & queue ================= */}
      {activeTab === 'assign' && (
        <div className="flex flex-col gap-6">

          {/* Assign form */}
          <Card>
            <CardHeader icon={Plus} title="Assign a task" description="The employee is notified by email when the task is assigned." />

            <form onSubmit={handleAssignTask}>
              <CardBody className="p-5 sm:p-6">
                <FormSection title="Assignment" description="Who does the work, how urgent it is and when it’s due." columns={3}>
                  <Field label="Assign to" required htmlFor="tm-user">
                    <select
                      id="tm-user"
                      required
                      value={newTaskForm.userId}
                      onChange={(e) => setNewTaskForm({ ...newTaskForm, userId: e.target.value })}
                      className={FIELD.select}
                    >
                      {employees.map(emp => (
                        <option key={emp.id} value={emp.id}>
                          {emp.full_name} ({emp.role} • {emp.designation || 'Staff'})
                        </option>
                      ))}
                    </select>
                  </Field>

                  <Field label="Priority" htmlFor="tm-priority">
                    <select
                      id="tm-priority"
                      value={newTaskForm.priority}
                      onChange={(e) => setNewTaskForm({ ...newTaskForm, priority: e.target.value })}
                      className={FIELD.select}
                    >
                      <option value="Low">Low</option>
                      <option value="Medium">Medium</option>
                      <option value="High">High</option>
                      <option value="Urgent">Urgent</option>
                    </select>
                  </Field>

                  <Field label="Due date" htmlFor="tm-due">
                    <input
                      id="tm-due"
                      type="date"
                      value={newTaskForm.dueDate}
                      onChange={(e) => setNewTaskForm({ ...newTaskForm, dueDate: e.target.value })}
                      className={cn(FIELD.input, 'cursor-pointer')}
                    />
                  </Field>
                </FormSection>

                <FormSection title="Task details" description="A clear title and the acceptance criteria the employee will be reviewed against." columns={1}>
                  <Field label="Task title" required htmlFor="tm-title">
                    <input
                      id="tm-title"
                      type="text"
                      required
                      maxLength={150}
                      value={newTaskForm.title}
                      onChange={(e) => setNewTaskForm({ ...newTaskForm, title: e.target.value })}
                      placeholder="e.g. Implement OAuth2 Refresh Token Rotation"
                      className={FIELD.input}
                    />
                  </Field>

                <div>
                  <div className="flex items-baseline justify-between gap-3">
                    <label htmlFor="tm-desc" className={FIELD.label}>Description and guidelines</label>
                    <span className="mb-1.5 text-xs tabular-nums text-ink-3">{newTaskForm.description.length}/2000</span>
                  </div>
                  <textarea
                    id="tm-desc"
                    rows={3}
                    maxLength={2000}
                    value={newTaskForm.description}
                    onChange={(e) => setNewTaskForm({ ...newTaskForm, description: e.target.value })}
                    placeholder="Outline key acceptance criteria, branch names, and expected deliverable output..."
                    className={cn(FIELD.textarea, 'resize-none')}
                  />
                </div>
                </FormSection>
              </CardBody>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-subtle px-5 py-3">
                <p className="text-[13px] text-ink-3">Fields marked <span className="text-danger-600">*</span> are required.</p>
                <Button
                  type="submit"
                  icon={Send}
                  loading={assigning}
                  disabled={assigning}
                  className="w-full max-sm:h-11 sm:w-auto"
                >
                  Assign task and notify
                </Button>
              </div>
            </form>
          </Card>

          {/* Task queue */}
          <Card>
            <CardHeader
              icon={ListTodo}
              title="Assigned tasks"
              className="max-sm:[&>div:last-child]:w-full"
              description="Live status of every staff and intern task. Change a status inline."
              badge={!loading ? <Badge tone="neutral" size="xs">{filteredTasks.length}</Badge> : null}
              actions={
                <DateFilter
                  idPrefix="tm-task-filter"
                  value={taskDateFilter}
                  onChange={(e) => setTaskDateFilter(e.target.value)}
                  specificDate={taskSpecificDate}
                  onSpecificChange={(e) => setTaskSpecificDate(e.target.value)}
                />
              }
            />

            {loading ? (
              <div className="space-y-4 p-5" aria-busy="true">
                <span className="sr-only">Loading tasks queue…</span>
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="flex items-center gap-4" aria-hidden="true">
                    <div className="min-w-0 flex-1 space-y-1.5"><Skeleton className="h-3.5 w-48" /><Skeleton className="h-3 w-32" /></div>
                    <Skeleton className="hidden h-5 w-16 rounded-full sm:block" />
                    <Skeleton className="h-5 w-20 rounded-full" />
                  </div>
                ))}
              </div>
            ) : filteredTasks.length === 0 ? (
              <EmptyState
                icon={Inbox}
                title="No tasks in this range"
                description={`No tasks match the selected date range (${taskFilterLabel}).`}
              />
            ) : (
              <>
                {/* Desktop table */}
                <div className="hidden lg:block">
                  <Table scroll caption="Assigned tasks">
                    <THead>
                      <tr>
                        <TH>Task</TH>
                        <TH>Assigned to</TH>
                        <TH>Priority</TH>
                        <TH>Due date</TH>
                        <TH>Status</TH>
                        <TH>Assigned on</TH>
                      </tr>
                    </THead>
                    <tbody>
                      {filteredTasks.map(task => (
                        <TR key={task.id}>
                          <TD className="max-w-md">
                            <span className="block font-medium text-ink">{task.title}</span>
                            {task.description && (
                              <p className="mt-0.5 max-w-sm truncate text-xs text-ink-3">{task.description}</p>
                            )}
                          </TD>

                          <TD>
                            <span className="block font-medium text-ink">{task.employee_name || 'Staff Member'}</span>
                            <span className="text-xs text-ink-3">
                              {task.employee_role || 'Staff'} {task.emp_code ? `• ${task.emp_code}` : ''}
                            </span>
                          </TD>

                          <TD>
                            <PriorityPill priority={task.priority} />
                          </TD>

                          <TD className="whitespace-nowrap tabular-nums">
                            {task.due_date ? new Date(task.due_date).toLocaleDateString() : '--'}
                          </TD>

                          <TD>
                            <div className="flex items-center gap-2">
                              <StatusPill status={task.status} />
                              {renderStatusSelect(task)}
                            </div>
                          </TD>

                          <TD className="whitespace-nowrap tabular-nums text-ink-3">
                            {new Date(task.created_at).toLocaleDateString()}
                          </TD>
                        </TR>
                      ))}
                    </tbody>
                  </Table>
                </div>

                {/* Mobile / tablet rows */}
                <ul className="divide-y divide-line lg:hidden">
                  {filteredTasks.map(task => (
                    <li key={task.id} className="space-y-2.5 px-5 py-4 max-sm:px-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <span className="block break-words text-sm font-medium text-ink">{task.title}</span>
                          {task.description && (
                            <p className="mt-0.5 line-clamp-2 text-xs text-ink-3">{task.description}</p>
                          )}
                        </div>
                        <PriorityPill priority={task.priority} />
                      </div>
                      <div className="text-[13px] text-ink-3">
                        <span className="font-medium text-ink-2">{task.employee_name || 'Staff Member'}</span>
                        {' · '}{task.employee_role || 'Staff'} {task.emp_code ? `• ${task.emp_code}` : ''}
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums text-ink-3">
                        <span>Due: <span className="text-ink-2">{task.due_date ? new Date(task.due_date).toLocaleDateString() : '--'}</span></span>
                        <span>Assigned on: <span className="text-ink-2">{new Date(task.created_at).toLocaleDateString()}</span></span>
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
          </Card>

        </div>
      )}

      {/* ================= TAB 2: Submitted reports ================= */}
      {activeTab === 'reports' && (
        <Card>
          <CardHeader
            icon={FileText}
            title="Submitted reports"
            className="max-sm:[&>div:last-child]:w-full"
            description="Review deliverables, open uploaded documents, and leave a remark."
            badge={<Badge tone="neutral" size="xs">{filteredReports.length}</Badge>}
            actions={
              <DateFilter
                idPrefix="tm-report-filter"
                value={reportDateFilter}
                onChange={(e) => setReportDateFilter(e.target.value)}
                specificDate={reportSpecificDate}
                onSpecificChange={(e) => setReportSpecificDate(e.target.value)}
              />
            }
          />

          {filteredReports.length === 0 ? (
            <EmptyState
              icon={Inbox}
              title="No submitted reports"
              description="No submitted reports found for the selected timeframe."
            />
          ) : (
            <div className="divide-y divide-line">
              {filteredReports.map((rep) => {
                const hasExistingRemark = Boolean(rep.admin_remarks && rep.admin_remarks.trim().length > 0);
                const isEditingThisRemark = editingRemarkId === rep.id;
                const isApproved = rep.status === 'Approved' || rep.task_status === 'Approved' || rep.task_status === 'Completed';

                return (
                  <article key={rep.id} className="space-y-4 px-5 py-5 max-sm:px-4 max-sm:py-4">

                    {/* Header */}
                    <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="min-w-0 break-words font-display text-[15px] font-semibold text-ink">{rep.task_title || 'General Task Report'}</h3>
                          {renderStatusBadge(rep.status || rep.task_status || 'Under Review')}
                        </div>
                        <span className="mt-0.5 block text-[13px] text-ink-3">
                          Submitted by <span className="font-medium text-ink-2">{rep.employee_name || rep.user_full_name || 'Member'}</span> ({rep.employee_role || 'Staff'})
                        </span>
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-1.5 text-xs tabular-nums text-ink-3">
                        <Clock size={12} aria-hidden="true" />
                        {new Date(rep.created_at).toLocaleString()}
                      </span>
                    </div>

                    {/* Report text */}
                    <p className="whitespace-pre-wrap break-words rounded-lg border border-line bg-subtle px-4 py-3 text-sm leading-6 text-ink-2">{rep.report_text}</p>

                    {/* Remark: display vs edit */}
                    {hasExistingRemark && !isEditingThisRemark ? (
                      <div className="flex flex-col justify-between gap-3 rounded-lg border border-brand-100 bg-brand-50 px-4 py-3 sm:flex-row sm:items-start">
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-brand-600">
                            <MessageSquare size={13} aria-hidden="true" />
                            <span>Remark by {rep.remarked_by_name || 'HR/Admin'}</span>
                          </div>
                          <p className="break-words text-[13px] leading-5 text-ink-2">{rep.admin_remarks}</p>
                        </div>
                        <Button
                          variant="secondary"
                          size="sm"
                          icon={Pencil}
                          onClick={() => {
                            setEditingRemarkId(rep.id);
                            setRemarkDrafts(prev => ({ ...prev, [rep.id]: rep.admin_remarks }));
                          }}
                          className="self-start"
                          title="Edit this remark"
                        >
                          Edit
                        </Button>
                      </div>
                    ) : (
                      <div>
                        <label htmlFor={`remark-${rep.id}`} className={FIELD.label}>
                          Supervisory remark<span className="sr-only"> for {rep.task_title || 'report'}</span>
                        </label>
                        <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center">
                          <input
                            id={`remark-${rep.id}`}
                            type="text"
                            maxLength={1000}
                            placeholder={hasExistingRemark ? "Update supervisory feedback or appraisal remark..." : "Add formal supervisory feedback or appraisal remarks..."}
                            value={remarkDrafts[rep.id] !== undefined ? remarkDrafts[rep.id] : (rep.admin_remarks || '')}
                            onChange={(e) => setRemarkDrafts(prev => ({ ...prev, [rep.id]: e.target.value }))}
                            className={cn(FIELD.input, 'min-w-0 flex-1 max-sm:h-11')}
                          />
                          <div className="flex shrink-0 items-center gap-2">
                            <Button
                              variant="secondary"
                              icon={Save}
                              loading={actionLoadingId === `remark-${rep.id}`}
                              disabled={actionLoadingId === `remark-${rep.id}` || !(remarkDrafts[rep.id] !== undefined ? remarkDrafts[rep.id].trim() : rep.admin_remarks?.trim())}
                              onClick={() => handleSaveRemark(rep.id)}
                              className="flex-1 max-sm:h-11 sm:flex-none"
                            >
                              {hasExistingRemark ? 'Save update' : 'Save remark'}
                            </Button>
                            {hasExistingRemark && isEditingThisRemark && (
                              <Button
                                variant="ghost"
                                onClick={() => setEditingRemarkId(null)}
                                className="max-sm:h-11"
                              >
                                Cancel
                              </Button>
                            )}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Action bar: status + approve */}
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
                      <div className="flex items-center gap-2 text-[13px] text-ink-3">
                        <span>Submission status</span>
                        {renderStatusBadge(rep.status || rep.task_status || 'Under Review')}
                      </div>

                      <div className="flex w-full items-center gap-2 sm:w-auto">
                        {rep.status === 'Rejected' && !isApproved ? (
                          <Badge tone="neutral" className="max-sm:whitespace-normal">Closed — no longer pending review</Badge>
                        ) : !isApproved ? (
                          <Button
                            variant="success"
                            icon={CheckCircle2}
                            loading={actionLoadingId === `approve-${rep.id}`}
                            disabled={actionLoadingId === `approve-${rep.id}`}
                            onClick={() => handleApproveTask(rep)}
                            className="w-full max-sm:h-11 sm:w-auto"
                            title="Approve deliverable and change status to Approved"
                          >
                            Approve deliverable
                          </Button>
                        ) : (
                          <Badge tone="success" icon={CheckCircle2}>Approved and verified</Badge>
                        )}
                      </div>
                    </div>

                  </article>
                );
              })}
            </div>
          )}
        </Card>
      )}

    </div>
  );
}
