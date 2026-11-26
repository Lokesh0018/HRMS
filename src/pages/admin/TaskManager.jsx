import React, { useState, useEffect, useMemo } from 'react';
import {
  CheckSquare, Plus, Search, Filter, MessageSquare,
  Clock, CheckCircle, AlertCircle, Loader2, User, Save, X,
  Calendar, FileText, Send, Paperclip, ChevronRight, Award, ExternalLink,
  CheckCircle2, Sparkles, AlertTriangle, ThumbsUp, RefreshCw, Pencil, Download
} from 'lucide-react';
import { api } from '../../api/client';
import { useTheme } from '../../context/ThemeContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import { downloadProtectedFile, viewProtectedFile } from '../../utils/fileClient';

export default function TaskManager() {
  const { themeConfig } = useTheme();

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

  // Helper to extract attachments safely
  const getAttachments = (rep) => {
    if (!rep || !rep.attachment_urls) return [];
    if (Array.isArray(rep.attachment_urls)) return rep.attachment_urls;
    if (typeof rep.attachment_urls === 'string') {
      try {
        const parsed = JSON.parse(rep.attachment_urls);
        return Array.isArray(parsed) ? parsed : [parsed];
      } catch {
        return [rep.attachment_urls];
      }
    }
    return [];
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

  const renderStatusBadge = (status) => {
    switch (status) {
      case 'Approved':
      case 'Completed':
        return (
          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-300 inline-flex items-center gap-1 shadow-2xs">
            <CheckCircle2 size={11} className="text-emerald-600" />
            <span>Approved</span>
          </span>
        );
      case 'Under Review':
        return (
          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-purple-100 text-purple-800 border border-purple-300 inline-flex items-center gap-1 shadow-2xs">
            <Clock size={11} className="text-purple-600 animate-pulse" />
            <span>Under Review</span>
          </span>
        );
      case 'In Progress':
        return (
          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-cyan-100 text-cyan-800 border border-cyan-300 inline-flex items-center gap-1 shadow-2xs">
            <span className="w-1.5 h-1.5 rounded-full bg-cyan-500 animate-ping"></span>
            <span>In Progress</span>
          </span>
        );
      case 'Pending':
        return (
          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-300 inline-flex items-center gap-1 shadow-2xs">
            <AlertTriangle size={11} className="text-amber-600" />
            <span>Pending</span>
          </span>
        );
      case 'Assigned':
      default:
        return (
          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-blue-100 text-blue-800 border border-blue-300 inline-flex items-center gap-1 shadow-2xs">
            <Sparkles size={11} className="text-blue-600" />
            <span>Assigned</span>
          </span>
        );
    }
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-500 max-w-7xl mx-auto pb-12">

      {/* Header */}
      <div className="vibrant-glass-card p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-80 h-80 bg-gradient-to-bl from-cyan-400/15 via-blue-500/10 to-transparent rounded-full blur-3xl pointer-events-none"></div>

        <div className="relative z-10">
          <div className="flex items-center gap-2 mb-1.5">
            <div className="p-2 rounded-2xl shadow-xs" style={{ backgroundColor: themeConfig.light, color: themeConfig.primary }}>
              <CheckSquare size={20} />
            </div>
            <span className="text-xs font-black uppercase tracking-widest" style={{ color: themeConfig.primary }}>
              Deliverables & Milestones Management
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-950 tracking-tight">
            Task Orchestration & Review
          </h1>
          <p className="text-slate-500 text-xs sm:text-sm mt-1 font-medium">
            Assign company goals, monitor execution across Employees & Interns, and verify submitted completion reports.
          </p>
        </div>

        {/* 2 Tabs Navigator in Header */}
        <div className="flex bg-white/90 p-1.5 rounded-2xl border border-slate-200 shadow-xs relative z-10">
          <button
            type="button"
            onClick={() => setActiveTab('assign')}
            className={`px-5 py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-2 ${activeTab === 'assign'
              ? 'bg-slate-950 text-cyan-300 shadow-sm'
              : 'text-slate-600 hover:text-slate-950'
              }`}
          >
            <Plus size={14} />
            <span>Assign Task & Queue</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('reports')}
            className={`px-5 py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-2 ${activeTab === 'reports'
              ? 'bg-slate-950 text-cyan-300 shadow-sm'
              : 'text-slate-600 hover:text-slate-950'
              }`}
          >
            <FileText size={14} />
            <span>Submitted Reports ({reports.length})</span>
          </button>
        </div>
      </div>

      {/* Notifications */}
      {feedback.text && (
        <div className={`p-4 rounded-3xl text-xs sm:text-sm font-bold flex items-center gap-2.5 shadow-sm animate-in fade-in ${feedback.type === 'error' ? 'bg-red-50 text-red-700 border border-red-200' : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
          }`}>
          {feedback.type === 'error' ? <AlertTriangle size={18} className="shrink-0 text-red-600" /> : <CheckCircle2 size={18} className="shrink-0 text-emerald-600" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 1: ASSIGN TASK & ACTIVE QUEUE */}
      {/* ========================================================================= */}
      {activeTab === 'assign' && (
        <div className="space-y-8">

          {/* Card 1: Assign Task Form */}
          <div className="vibrant-glass-card p-6 sm:p-8 space-y-6">
            <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
              <div className="p-2 rounded-xl" style={{ backgroundColor: themeConfig.light, color: themeConfig.primary }}>
                <Plus size={16} />
              </div>
              <h2 className="text-base font-black text-slate-950">Create & Assign New Deliverable</h2>
            </div>

            <form onSubmit={handleAssignTask} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Assign to Employee / Intern *</label>
                  <select
                    required
                    value={newTaskForm.userId}
                    onChange={(e) => setNewTaskForm({ ...newTaskForm, userId: e.target.value })}
                    className="w-full p-3 bg-white border border-slate-200 focus:border-blue-600 rounded-2xl outline-none font-bold text-slate-900 shadow-2xs cursor-pointer"
                  >
                    {employees.map(emp => (
                      <option key={emp.id} value={emp.id}>
                        {emp.full_name} ({emp.role} • {emp.designation || 'Staff'})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Task Deliverable Title *</label>
                  <input
                    type="text"
                    required
                    maxLength={150}
                    value={newTaskForm.title}
                    onChange={(e) => setNewTaskForm({ ...newTaskForm, title: e.target.value })}
                    placeholder="e.g. Implement OAuth2 Refresh Token Rotation"
                    className="w-full p-3 bg-white border border-slate-200 focus:border-blue-600 rounded-2xl outline-none font-semibold text-slate-900 shadow-2xs"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Priority</label>
                    <select
                      value={newTaskForm.priority}
                      onChange={(e) => setNewTaskForm({ ...newTaskForm, priority: e.target.value })}
                      className="w-full p-3 bg-white border border-slate-200 rounded-2xl outline-none font-bold cursor-pointer text-slate-900 shadow-2xs"
                    >
                      <option value="Low">Low</option>
                      <option value="Medium">Medium</option>
                      <option value="High">High</option>
                      <option value="Urgent">Urgent</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Due Date</label>
                    <input
                      type="date"
                      value={newTaskForm.dueDate}
                      onChange={(e) => setNewTaskForm({ ...newTaskForm, dueDate: e.target.value })}
                      className="w-full p-3 bg-white border border-slate-200 rounded-2xl outline-none font-semibold text-slate-900 cursor-pointer shadow-2xs"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Task Specification & Guidelines</label>
                <textarea
                  rows={2}
                  maxLength={2000}
                  value={newTaskForm.description}
                  onChange={(e) => setNewTaskForm({ ...newTaskForm, description: e.target.value })}
                  placeholder="Outline key acceptance criteria, branch names, and expected deliverable output..."
                  className="w-full p-3 bg-white border border-slate-200 focus:border-blue-600 rounded-2xl outline-none resize-none font-medium text-slate-900 shadow-2xs"
                />
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  disabled={assigning}
                  className="px-6 py-3 rounded-2xl text-white font-black shadow-md flex items-center gap-2 cursor-pointer disabled:opacity-50 transition-all text-xs hover:scale-102 active:scale-98"
                  style={{ background: themeConfig.gradient }}
                >
                  {assigning ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
                  <span>Dispatch Task & Trigger Email</span>
                </button>
              </div>
            </form>
          </div>

          {/* Card 2: Assigned Tasks List with Date Filter */}
          <div className="vibrant-glass-card p-6 sm:p-8 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
              <div>
                <h3 className="text-base font-black text-slate-950">Assigned Tasks Queue</h3>
                <p className="text-xs text-slate-500 font-medium">Manage and review live statuses for all Employee and Intern tasks.</p>
              </div>

              {/* Date Filter Dropdown */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-2xl px-3.5 py-1.5 shadow-2xs">
                  <Calendar size={14} style={{ color: themeConfig.primary }} />
                  <span className="text-[11px] font-bold text-slate-500">Filter Date:</span>
                  <select
                    value={taskDateFilter}
                    onChange={(e) => setTaskDateFilter(e.target.value)}
                    className="bg-transparent text-xs font-bold text-slate-900 outline-none cursor-pointer"
                  >
                    <option value="all">All Time (Default)</option>
                    <option value="today">Today</option>
                    <option value="7days">Last 7 Days</option>
                    <option value="1month">Last 1 Month</option>
                    <option value="specific">Specific Date</option>
                  </select>
                </div>

                {taskDateFilter === 'specific' && (
                  <input
                    type="date"
                    value={taskSpecificDate}
                    onChange={(e) => setTaskSpecificDate(e.target.value)}
                    className="bg-white border border-slate-200 rounded-2xl px-3.5 py-1.5 text-xs font-bold text-slate-900 outline-none cursor-pointer shadow-2xs"
                  />
                )}
              </div>
            </div>

            {/* Tasks Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100/60 border-b border-slate-200 text-[11px] font-black text-slate-500 uppercase tracking-wider">
                    <th className="py-3.5 px-4 rounded-l-xl">Task Details</th>
                    <th className="py-3.5 px-4">Assigned Member</th>
                    <th className="py-3.5 px-4">Priority</th>
                    <th className="py-3.5 px-4">Due Date</th>
                    <th className="py-3.5 px-4">Status & Quick Action</th>
                    <th className="py-3.5 px-4 rounded-r-xl">Assigned On</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium">
                  {loading ? (
                    <tr>
                      <td colSpan={6} className="py-16 text-center text-slate-400 font-bold">
                        <Loader2 size={24} className="animate-spin mx-auto mb-2 text-cyan-600" />
                        <span>Loading tasks queue...</span>
                      </td>
                    </tr>
                  ) : filteredTasks.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-16 text-center text-slate-400 font-bold">
                        No tasks match the selected date range ({taskDateFilter === 'today' ? 'Today' : taskDateFilter}).
                      </td>
                    </tr>
                  ) : (
                    filteredTasks.map(task => (
                      <tr key={task.id} className="hover:bg-white/60 transition-colors">
                        <td className="py-3.5 px-4">
                          <strong className="text-slate-950 block font-black">{task.title}</strong>
                          {task.description && (
                            <p className="text-[11px] text-slate-500 truncate max-w-sm mt-0.5">{task.description}</p>
                          )}
                        </td>

                        <td className="py-3.5 px-4">
                          <strong className="text-slate-900 block font-bold">{task.employee_name || 'Staff Member'}</strong>
                          <span className="text-[10px] font-bold text-slate-400">
                            {task.employee_role || 'Staff'} {task.emp_code ? `• ${task.emp_code}` : ''}
                          </span>
                        </td>

                        <td className="py-3.5 px-4">
                          <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${task.priority === 'Urgent' ? 'bg-rose-100 text-rose-800 border border-rose-200' :
                            task.priority === 'High' ? 'bg-amber-100 text-amber-800 border border-amber-200' :
                              task.priority === 'Low' ? 'bg-slate-100 text-slate-700 border border-slate-200' :
                                'bg-blue-100 text-blue-800 border border-blue-200'
                            }`}>
                            {task.priority}
                          </span>
                        </td>

                        <td className="py-3.5 px-4 font-mono text-[11px] text-slate-700 font-semibold">
                          {task.due_date ? new Date(task.due_date).toLocaleDateString() : '--'}
                        </td>

                        {/* Interactive Status Selector for Admin / HR */}
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-2">
                            <select
                              value={task.status}
                              disabled={actionLoadingId === `task-${task.id}`}
                              onChange={(e) => handleUpdateTaskStatus(task.id, e.target.value)}
                              className="p-1.5 bg-white border border-slate-200 rounded-xl text-[11px] font-bold text-slate-800 shadow-2xs outline-none cursor-pointer focus:border-blue-500"
                            >
                              <option value="Assigned">Assigned</option>
                              <option value="In Progress">In Progress</option>
                              <option value="Under Review">Under Review</option>
                              <option value="Approved">Approved</option>
                              <option value="Pending">Pending</option>
                            </select>

                            {actionLoadingId === `task-${task.id}` && (
                              <Loader2 size={14} className="animate-spin text-cyan-600 shrink-0" />
                            )}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 font-mono text-[11px] text-slate-400">
                          {new Date(task.created_at).toLocaleDateString()}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: SUBMITTED REPORTS & REVIEW */}
      {/* ========================================================================= */}
      {activeTab === 'reports' && (
        <div className="vibrant-glass-card p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-base font-black text-slate-950">Submitted Deliverables & Employee Reports</h2>
              <p className="text-xs text-slate-500 font-medium">Review deliverables, inspect uploaded proof documents, and provide formal supervisory feedback.</p>
            </div>

            {/* Date Filter Dropdown */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-2xl px-3.5 py-1.5 shadow-2xs">
                <Calendar size={14} style={{ color: themeConfig.primary }} />
                <span className="text-[11px] font-bold text-slate-500">Filter Date:</span>
                <select
                  value={reportDateFilter}
                  onChange={(e) => setReportDateFilter(e.target.value)}
                  className="bg-transparent text-xs font-bold text-slate-900 outline-none cursor-pointer"
                >
                  <option value="all">All Time (Default)</option>
                  <option value="today">Today</option>
                  <option value="7days">Last 7 Days</option>
                  <option value="1month">Last 1 Month</option>
                  <option value="specific">Specific Date</option>
                </select>
              </div>

              {reportDateFilter === 'specific' && (
                <input
                  type="date"
                  value={reportSpecificDate}
                  onChange={(e) => setReportSpecificDate(e.target.value)}
                  className="bg-white border border-slate-200 rounded-2xl px-3.5 py-1.5 text-xs font-bold text-slate-900 outline-none cursor-pointer shadow-2xs"
                />
              )}
            </div>
          </div>

          <div className="space-y-4">
            {filteredReports.length === 0 ? (
              <div className="py-16 text-center text-slate-400 font-bold">
                No submitted reports found for the selected timeframe.
              </div>
            ) : (
              filteredReports.map((rep) => {
                const hasExistingRemark = Boolean(rep.admin_remarks && rep.admin_remarks.trim().length > 0);
                const isEditingThisRemark = editingRemarkId === rep.id;
                const isApproved = rep.status === 'Approved' || rep.task_status === 'Approved' || rep.task_status === 'Completed';
                const attachments = getAttachments(rep);

                return (
                  <div key={rep.id} className="p-6 rounded-3xl bg-white border border-slate-200/80 shadow-xs space-y-4 hover:border-slate-300 transition-all">

                    {/* Header */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100 text-xs">
                      <div>
                        <div className="flex items-center gap-2">
                          <strong className="text-slate-950 font-black text-sm">{rep.task_title || 'General Task Report'}</strong>
                          {renderStatusBadge(rep.status || rep.task_status || 'Under Review')}
                        </div>
                        <span className="text-[11px] font-bold text-slate-500 mt-0.5 block">
                          Submitted by: <strong className="text-slate-800">{rep.employee_name || rep.user_full_name || 'Member'}</strong> ({rep.employee_role || 'Staff'})
                        </span>
                      </div>
                      <span className="font-mono text-slate-400 text-[11px] font-semibold">
                        {new Date(rep.created_at).toLocaleString()}
                      </span>
                    </div>

                    {/* Report Text Description */}
                    <p className="text-xs text-slate-800 leading-relaxed whitespace-pre-wrap font-medium">{rep.report_text}</p>

                    {/* ========================================================= */}
                    {/* ATTACHED DOCUMENTS DISPLAY (View / Download) */}
                    {/* ========================================================= */}
                    <div className="pt-2">
                      {attachments.length > 0 ? (
                        <div className="space-y-1.5">
                          <span className="text-[11px] font-black text-slate-600 flex items-center gap-1.5">
                            <Paperclip size={13} className="text-blue-600" />
                            <span>Uploaded Deliverable Documents ({attachments.length}):</span>
                          </span>
                          <div className="flex flex-wrap gap-2 w-full">
                            {attachments.map((fileUrl, idx) => {
                              const rawName = fileUrl.split('/').pop() || `Document_${idx + 1}`;
                              const cleanDisplayName = rawName.replace(/^task-\d+-/, '');
                              return (
                                <div
                                  key={idx}
                                  className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-800 text-xs font-bold transition-all shadow-2xs w-full max-w-full sm:w-auto sm:inline-flex"
                                >
                                  <div className="flex items-center gap-2 min-w-0 flex-1">
                                    <FileText size={14} className="text-blue-600 shrink-0" />
                                    <span className="truncate text-xs font-bold text-slate-800" title={cleanDisplayName}>
                                      {cleanDisplayName}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0 border-l border-slate-200 pl-2">
                                    <button
                                      type="button"
                                      onClick={() => viewProtectedFile(fileUrl, cleanDisplayName)}
                                      className="px-1.5 py-0.5 text-[10px] sm:text-[11px] text-blue-600 hover:text-blue-800 hover:bg-blue-50/80 rounded font-bold cursor-pointer transition-colors"
                                      title="View Deliverable"
                                    >
                                      View
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => downloadProtectedFile(fileUrl, cleanDisplayName)}
                                      className="px-1.5 py-0.5 text-[10px] sm:text-[11px] text-emerald-600 hover:text-emerald-800 hover:bg-emerald-50/80 rounded font-bold cursor-pointer flex items-center gap-0.5 transition-colors"
                                      title="Download Deliverable"
                                    >
                                      <Download size={10} className="shrink-0" />
                                      <span>Download</span>
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ) : (
                        <div className="text-[11px] text-slate-400 font-medium italic flex items-center gap-1.5">
                          <FileText size={12} className="text-slate-300" />
                          <span>No document uploaded</span>
                        </div>
                      )}
                    </div>

                    {/* ========================================================= */}
                    {/* REMARK SECTION: Display Mode vs Edit / Create Mode */}
                    {/* ========================================================= */}
                    {hasExistingRemark && !isEditingThisRemark ? (
                      /* Display Mode with Edit Button */
                      <div className="p-4 rounded-2xl bg-sky-50/80 border border-sky-200 text-xs text-sky-950 flex flex-col sm:flex-row sm:items-start justify-between gap-3 shadow-2xs">
                        <div className="space-y-1">
                          <div className="flex items-center gap-1.5 font-black text-sky-800 text-[11px]">
                            <MessageSquare size={14} />
                            <span>Saved Supervisory Remark (by {rep.remarked_by_name || 'HR/Admin'}):</span>
                          </div>
                          <p className="italic font-medium leading-relaxed text-slate-800">{rep.admin_remarks}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingRemarkId(rep.id);
                            setRemarkDrafts(prev => ({ ...prev, [rep.id]: rep.admin_remarks }));
                          }}
                          className="px-3 py-1.5 rounded-xl bg-white hover:bg-sky-100 border border-sky-300 text-sky-900 font-bold text-xs flex items-center gap-1.5 transition-all shadow-2xs cursor-pointer self-start shrink-0 hover:scale-102"
                          title="Edit this remark"
                        >
                          <Pencil size={12} />
                          <span>Edit</span>
                        </button>
                      </div>
                    ) : (
                      /* Create or Edit Mode Input */
                      <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                        <input
                          type="text"
                          maxLength={1000}
                          placeholder={hasExistingRemark ? "Update supervisory feedback or appraisal remark..." : "Add formal supervisory feedback or appraisal remarks..."}
                          value={remarkDrafts[rep.id] !== undefined ? remarkDrafts[rep.id] : (rep.admin_remarks || '')}
                          onChange={(e) => setRemarkDrafts(prev => ({ ...prev, [rep.id]: e.target.value }))}
                          className="flex-1 p-3 bg-slate-50 border border-slate-200 focus:border-blue-600 focus:bg-white rounded-2xl outline-none text-xs font-semibold text-slate-900 shadow-2xs transition-all"
                        />
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={actionLoadingId === `remark-${rep.id}` || !(remarkDrafts[rep.id] !== undefined ? remarkDrafts[rep.id].trim() : rep.admin_remarks?.trim())}
                            onClick={() => handleSaveRemark(rep.id)}
                            className="px-4 py-2.5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-black text-xs flex items-center justify-center gap-1.5 shadow-md cursor-pointer disabled:opacity-50 transition-all hover:scale-102 active:scale-98"
                          >
                            {actionLoadingId === `remark-${rep.id}` ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                            <span>{hasExistingRemark ? 'Save Update' : 'Save Remark'}</span>
                          </button>
                          {hasExistingRemark && isEditingThisRemark && (
                            <button
                              type="button"
                              onClick={() => setEditingRemarkId(null)}
                              className="px-3.5 py-2.5 rounded-2xl border border-slate-200 text-slate-600 hover:bg-slate-50 font-bold text-xs cursor-pointer"
                            >
                              Cancel
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {/* ========================================================= */}
                    {/* TASK & REPORT STATUS ACTION CONTROLS (Approve Only) */}
                    {/* ========================================================= */}
                    <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3 flex-wrap">
                      <div className="text-[11px] font-bold text-slate-500 flex items-center gap-1.5">
                        <span>Submission Status:</span>
                        {renderStatusBadge(rep.status || rep.task_status || 'Under Review')}
                      </div>

                      <div className="flex items-center gap-2">
                        {/* Approve Deliverable Action Button (Hidden if already Approved) */}
                        {!isApproved ? (
                          <button
                            type="button"
                            disabled={actionLoadingId === `approve-${rep.id}`}
                            onClick={() => handleApproveTask(rep)}
                            className="px-4 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs flex items-center justify-center gap-1.5 shadow-md cursor-pointer disabled:opacity-50 transition-all hover:scale-102 active:scale-98"
                            title="Approve deliverable and change status to Approved"
                          >
                            {actionLoadingId === `approve-${rep.id}` ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                            <span>Approve Deliverable</span>
                          </button>
                        ) : (
                          <span className="px-3.5 py-1.5 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-black flex items-center gap-1">
                            <CheckCircle2 size={13} className="text-emerald-600" />
                            <span>Approved & Verified</span>
                          </span>
                        )}
                      </div>
                    </div>

                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

    </div>
  );
}