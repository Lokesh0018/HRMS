import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate, Link, Navigate } from 'react-router-dom';
import {
  Users, Clock, CheckSquare, FileText, ShieldAlert, DollarSign,
  Briefcase, Calendar, ArrowUpRight, Activity, Award,
  UserPlus, MapPin, AlertTriangle,
  CheckCircle2, XCircle, Loader2, RefreshCw, ChevronRight,
  ShieldCheck, Crown, Layers, ArrowRight, Shield, AlertCircle
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';

export default function AdminOverview() {
  const { user } = useAuth();
  const navigate = useNavigate();

  // Role Gate: Strictly Admin Only
  if (!user || user.role !== 'Admin') {
    return <Navigate to="/" replace />;
  }

  // State Management
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(new Date());

  // Data States
  const [employees, setEmployees] = useState([]);
  const [todayPunchIns, setTodayPunchIns] = useState([]);
  const [leaveRequests, setLeaveRequests] = useState([]);
  const [attendanceRequests, setAttendanceRequests] = useState([]);
  const [fieldVisitRequests, setFieldVisitRequests] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [payrollSummary, setPayrollSummary] = useState({ totalEmployees: 0, processedCount: 0 });
  const [shifts, setShifts] = useState([]);
  const [securityAlerts, setSecurityAlerts] = useState([]);
  const [securitySummary, setSecuritySummary] = useState({ totalCount: 0, activeCount: 0 });

  // Widget Error States (Error Isolation)
  const [errors, setErrors] = useState({});

  // Time-Aware Greeting
  const greeting = useMemo(() => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good Morning';
    if (hour < 17) return 'Good Afternoon';
    return 'Good Evening';
  }, []);

  // Fetch all dashboard metrics in parallel with per-widget error isolation
  const fetchDashboardData = useCallback(async (isSilent = false) => {
    if (!isSilent) setLoading(true);
    else setRefreshing(true);

    const newErrors = {};

    // 1. Employees
    const fetchEmps = api.get('/employees')
      .then((data) => setEmployees(data.employees || []))
      .catch((err) => {
        console.error('Failed to fetch employees for overview:', err);
        newErrors.employees = err.message;
      });

    // 2. Today's Punch Ins
    const fetchPunches = api.get('/attendance/today-punch-ins')
      .then((data) => setTodayPunchIns(data.punchIns || []))
      .catch((err) => {
        console.error('Failed to fetch today punch-ins:', err);
        newErrors.attendance = err.message;
      });

    // 3. Leave Requests
    const fetchLeaves = api.get('/requests/admin/active')
      .then((data) => setLeaveRequests(data.activeRequests || []))
      .catch((err) => {
        console.error('Failed to fetch leave requests:', err);
        newErrors.leaves = err.message;
      });

    // 4. Attendance Override Requests
    const fetchAttRequests = api.get('/requests/attendance/admin/active')
      .then((data) => setAttendanceRequests(data.activeRequests || []))
      .catch((err) => {
        console.error('Failed to fetch attendance requests:', err);
        newErrors.attendanceRequests = err.message;
      });

    // 5. Field Visit Requests
    const fetchFieldVisits = api.get('/requests/field-visit/admin/active')
      .then((data) => setFieldVisitRequests(data.activeRequests || []))
      .catch((err) => {
        console.error('Failed to fetch field visits:', err);
        newErrors.fieldVisits = err.message;
      });

    // 6. Tasks
    const fetchTasks = api.get('/tasks/all')
      .then((data) => setTasks(data.tasks || []))
      .catch((err) => {
        console.error('Failed to fetch tasks:', err);
        newErrors.tasks = err.message;
      });

    // 7. Payroll
    const fetchPayroll = api.get('/payroll/employees')
      .then((data) => {
        const empList = data.employees || [];
        setPayrollSummary({
          totalEmployees: empList.length,
          processedCount: empList.filter(e => e.net_salary !== undefined).length
        });
      })
      .catch((err) => {
        console.error('Failed to fetch payroll:', err);
        newErrors.payroll = err.message;
      });

    // 8. Shifts
    const fetchShifts = api.get('/shifts')
      .then((data) => setShifts(data.shifts || []))
      .catch((err) => {
        console.error('Failed to fetch shifts:', err);
        newErrors.shifts = err.message;
      });

    // 9. Security Alerts
    const fetchSecurity = api.get('/security/alerts')
      .then((data) => {
        setSecurityAlerts(data.alerts || []);
        setSecuritySummary({
          totalCount: typeof data.totalCount === 'number' ? data.totalCount : (data.alerts || []).length,
          activeCount: typeof data.activeCount === 'number' ? data.activeCount : (data.alerts || []).filter(a => !a.is_resolved && !a.resolved).length
        });
      })
      .catch((err) => {
        console.error('Failed to fetch security alerts:', err);
        newErrors.security = err.message;
      });

    await Promise.allSettled([
      fetchEmps, fetchPunches, fetchLeaves, fetchAttRequests,
      fetchFieldVisits, fetchTasks, fetchPayroll, fetchShifts, fetchSecurity
    ]);

    setErrors(newErrors);
    setLastUpdated(new Date());
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    fetchDashboardData();
  }, [fetchDashboardData]);

  // Realtime WebSocket Synchronization (No polling)
  useRealtimeEvent('attendance:punch-in', () => fetchDashboardData(true));
  useRealtimeEvent('attendance:punch-out', () => fetchDashboardData(true));
  useRealtimeEvent('employee:updated', () => fetchDashboardData(true));
  useRealtimeEvent('employee:created', () => fetchDashboardData(true));
  useRealtimeEvent('employee:onboarded', () => fetchDashboardData(true));
  useRealtimeEvent('employee:terminated', () => fetchDashboardData(true));
  useRealtimeEvent('request:created', () => fetchDashboardData(true));
  useRealtimeEvent('requests:updated', () => fetchDashboardData(true));
  useRealtimeEvent('leave-request:created', () => fetchDashboardData(true));
  useRealtimeEvent('leave-request:updated', () => fetchDashboardData(true));
  useRealtimeEvent('task:created', () => fetchDashboardData(true));
  useRealtimeEvent('task:status_updated', () => fetchDashboardData(true));
  useRealtimeEvent('shift:created', () => fetchDashboardData(true));
  useRealtimeEvent('shift:updated', () => fetchDashboardData(true));
  useRealtimeEvent('security:alert_created', () => fetchDashboardData(true));
  useRealtimeEvent('security:alerts_updated', () => fetchDashboardData(true));

  // Computed Key Metrics
  const activeEmployees = useMemo(() => employees.filter(e => e.status === 'Active'), [employees]);
  const totalEmployeesCount = employees.length;
  const activeEmployeesCount = activeEmployees.length;

  // Attendance Computations
  const presentCount = todayPunchIns.length;
  const lateCount = useMemo(() => {
    return todayPunchIns.filter(p => {
      if (p.is_late || p.status === 'Late') return true;
      if (p.punch_in_time) {
        const timeParts = p.punch_in_time.split(':');
        const hour = parseInt(timeParts[0], 10);
        const min = parseInt(timeParts[1], 10);
        if (hour > 9 || (hour === 9 && min > 30)) return true;
      }
      return false;
    }).length;
  }, [todayPunchIns]);

  const onLeaveTodayCount = useMemo(() => {
    const todayStr = new Date().toISOString().split('T')[0];
    return leaveRequests.filter(r => r.status === 'Approved' && r.start_date <= todayStr && r.end_date >= todayStr).length;
  }, [leaveRequests]);

  const fieldVisitTodayCount = useMemo(() => {
    return fieldVisitRequests.filter(f => f.status === 'Approved').length;
  }, [fieldVisitRequests]);

  const wfhTodayCount = useMemo(() => {
    return todayPunchIns.filter(p => p.work_mode === 'WFH').length;
  }, [todayPunchIns]);

  const onsiteTodayCount = Math.max(0, presentCount - wfhTodayCount);
  const absentCount = Math.max(0, activeEmployeesCount - presentCount - onLeaveTodayCount);

  const attendanceRate = activeEmployeesCount > 0
    ? Math.round((presentCount / activeEmployeesCount) * 100)
    : 0;

  // Workforce / Role Distribution (Excludes Admin strictly per requirement)
  const roleCounts = useMemo(() => {
    const counts = { Staff: 0, Intern: 0, HR: 0, Accountant: 0 };
    employees.forEach(e => {
      if (e.role && counts[e.role] !== undefined) {
        counts[e.role]++;
      }
    });
    return counts;
  }, [employees]);

  // Task Statistics
  const activeTasksCount = useMemo(() => {
    return tasks.filter(t => t.status === 'In Progress' || t.status === 'Active' || t.status === 'Pending').length;
  }, [tasks]);

  // Shifts Statistics
  const activeShiftsCount = useMemo(() => shifts.filter(s => s.status === 'Active').length, [shifts]);

  // Total Pending Actions
  const totalPendingApprovals = attendanceRequests.length + leaveRequests.length + fieldVisitRequests.length;

  if (loading && employees.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-24 space-y-3">
        <Loader2 size={32} className="animate-spin text-blue-600" />
        <span className="text-xs font-bold text-slate-500 font-mono tracking-wider">
          LOADING EXECUTIVE COMMAND CENTER...
        </span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3.5 w-full select-none max-w-[1680px] mx-auto animate-in fade-in duration-200">

      {/* =================================================================== */}
      {/* 1. COMPACT EXECUTIVE HEADER / HERO (~70-85px) */}
      {/* =================================================================== */}
      <div className="bg-white rounded-2xl border border-sky-100/90 shadow-2xs px-4 py-3 sm:px-5 sm:py-3.5 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 relative overflow-hidden">
        <div className="absolute top-0 right-0 bottom-0 w-1/3 bg-gradient-to-l from-sky-50/60 to-transparent pointer-events-none hidden md:block" />
        
        {/* Left: Greeting & Subtitle */}
        <div className="relative z-10">
          <div className="flex items-center gap-2 mb-0.5">
            <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-sky-100 text-sky-700 border border-sky-200/80 inline-flex items-center gap-1">
              <Crown size={11} className="text-sky-600" />
              <span>Executive Command Center</span>
            </span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200/80 inline-flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              <span>Live Synced</span>
            </span>
          </div>
          <h1 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight leading-tight">
            {greeting}, {user.full_name?.split(' ')[0] || 'Admin'}
          </h1>
          <p className="text-xs text-slate-500 font-medium">
            Here's what's happening across SHM Technologies today.
          </p>
        </div>

        {/* Right: Quick Action Controls */}
        <div className="relative z-10 flex items-center gap-2 self-end md:self-center">
          <button
            onClick={() => fetchDashboardData(true)}
            disabled={refreshing}
            className="px-2.5 py-1.5 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900 text-xs font-semibold flex items-center gap-1.5 transition-all shadow-2xs cursor-pointer disabled:opacity-50"
            title="Refresh Live Telemetry"
          >
            <RefreshCw size={13} className={refreshing ? 'animate-spin text-blue-600' : ''} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
          
          <Link
            to="/admin/add-employee"
            className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5 shadow-2xs transition-all hover:scale-[1.02] cursor-pointer"
          >
            <UserPlus size={13} className="text-sky-400" />
            <span>+ Add Employee</span>
          </Link>

          <Link
            to="/admin/attendance"
            className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-2xs transition-all hover:scale-[1.02] cursor-pointer"
          >
            <Calendar size={13} />
            <span>Attendance Log</span>
          </Link>
        </div>
      </div>

      {/* =================================================================== */}
      {/* 2. COMPACT KPI ROW (4 Cards in 1 Row) (~90-105px) */}
      {/* =================================================================== */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        
        {/* KPI 1: Total Employees */}
        <div className="bg-white rounded-2xl border border-slate-100 p-3.5 shadow-2xs hover:shadow-xs transition-all flex items-center justify-between">
          <div className="space-y-0.5">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
              Total Employees
            </span>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-black text-slate-900 tracking-tight">
                {totalEmployeesCount}
              </span>
              <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded-md border border-emerald-100">
                {activeEmployeesCount} Active
              </span>
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0 border border-blue-100/80">
            <Users size={18} />
          </div>
        </div>

        {/* KPI 2: Present Today */}
        <div className="bg-white rounded-2xl border border-slate-100 p-3.5 shadow-2xs hover:shadow-xs transition-all flex items-center justify-between">
          <div className="space-y-0.5">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
              Present Today
            </span>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-black text-slate-900 tracking-tight">
                {presentCount}
              </span>
              <span className="text-[11px] font-bold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded-md border border-blue-100">
                {attendanceRate}% Present
              </span>
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0 border border-emerald-100/80">
            <CheckCircle2 size={18} />
          </div>
        </div>

        {/* KPI 3: Absent / Unrecorded */}
        <div className="bg-white rounded-2xl border border-slate-100 p-3.5 shadow-2xs hover:shadow-xs transition-all flex items-center justify-between">
          <div className="space-y-0.5">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
              Absent / Unrecorded
            </span>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-black text-slate-900 tracking-tight">
                {absentCount}
              </span>
              <span className="text-[11px] font-medium text-slate-400">
                {onLeaveTodayCount > 0 ? `(${onLeaveTodayCount} on leave)` : 'Awaiting punch'}
              </span>
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0 border border-rose-100/80">
            <XCircle size={18} />
          </div>
        </div>

        {/* KPI 4: Late Arrivals */}
        <div className="bg-white rounded-2xl border border-slate-100 p-3.5 shadow-2xs hover:shadow-xs transition-all flex items-center justify-between">
          <div className="space-y-0.5">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
              Late Arrivals
            </span>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-black text-slate-900 tracking-tight">
                {lateCount}
              </span>
              <span className={`text-[11px] font-bold px-1.5 py-0.5 rounded-md border ${lateCount > 0 ? 'bg-amber-50 text-amber-700 border-amber-100' : 'bg-slate-50 text-slate-500 border-slate-100'}`}>
                {lateCount > 0 ? 'Action Needed' : 'On Schedule'}
              </span>
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0 border border-amber-100/80">
            <Clock size={18} />
          </div>
        </div>

      </div>

      {/* =================================================================== */}
      {/* 3. PRIMARY SUMMARY ROW (Today's Attendance + Pending Actions) (~200-220px) */}
      {/* =================================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
        
        {/* Left Column: Today's Attendance Overview (7 cols) */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-100 p-4 shadow-2xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-sky-50 text-sky-600 flex items-center justify-center border border-sky-100">
                  <Activity size={15} />
                </div>
                <div>
                  <h2 className="text-xs font-black text-slate-900 uppercase tracking-wider">
                    Today's Attendance Disposition
                  </h2>
                  <span className="text-[11px] text-slate-500 font-medium">Realtime breakdown across work channels</span>
                </div>
              </div>
              <Link
                to="/admin/attendance"
                className="text-xs font-bold text-blue-600 hover:text-blue-700 flex items-center gap-1 transition-colors group cursor-pointer"
              >
                <span>View Attendance</span>
                <ArrowRight size={13} className="transition-transform group-hover:translate-x-0.5" />
              </Link>
            </div>

            {/* Multi-Segment Horizontal Progress Bar */}
            <div className="w-full bg-slate-100 h-3 rounded-full overflow-hidden flex gap-0.5 p-0.5 mb-3">
              {presentCount > 0 ? (
                <>
                  <div
                    style={{ width: `${(onsiteTodayCount / (activeEmployeesCount || 1)) * 100}%` }}
                    className="bg-emerald-500 h-full rounded-full transition-all duration-500"
                    title={`Onsite: ${onsiteTodayCount}`}
                  />
                  <div
                    style={{ width: `${(wfhTodayCount / (activeEmployeesCount || 1)) * 100}%` }}
                    className="bg-blue-500 h-full rounded-full transition-all duration-500"
                    title={`WFH: ${wfhTodayCount}`}
                  />
                  <div
                    style={{ width: `${(fieldVisitTodayCount / (activeEmployeesCount || 1)) * 100}%` }}
                    className="bg-purple-500 h-full rounded-full transition-all duration-500"
                    title={`Field Visits: ${fieldVisitTodayCount}`}
                  />
                  <div
                    style={{ width: `${(onLeaveTodayCount / (activeEmployeesCount || 1)) * 100}%` }}
                    className="bg-amber-400 h-full rounded-full transition-all duration-500"
                    title={`On Leave: ${onLeaveTodayCount}`}
                  />
                </>
              ) : (
                <div className="w-full bg-slate-200 h-full rounded-full" />
              )}
            </div>
          </div>

          {/* Compact 4-Tile Channel Matrix */}
          <div className="grid grid-cols-4 gap-2 pt-1 border-t border-slate-100">
            <div className="bg-slate-50/80 rounded-xl p-2 text-center border border-slate-100">
              <span className="text-[10px] font-bold text-slate-500 block uppercase tracking-wider">Onsite</span>
              <span className="text-base font-black text-emerald-600">{onsiteTodayCount}</span>
            </div>
            <div className="bg-slate-50/80 rounded-xl p-2 text-center border border-slate-100">
              <span className="text-[10px] font-bold text-slate-500 block uppercase tracking-wider">Remote WFH</span>
              <span className="text-base font-black text-blue-600">{wfhTodayCount}</span>
            </div>
            <div className="bg-slate-50/80 rounded-xl p-2 text-center border border-slate-100">
              <span className="text-[10px] font-bold text-slate-500 block uppercase tracking-wider">Field Visit</span>
              <span className="text-base font-black text-purple-600">{fieldVisitTodayCount}</span>
            </div>
            <div className="bg-slate-50/80 rounded-xl p-2 text-center border border-slate-100">
              <span className="text-[10px] font-bold text-slate-500 block uppercase tracking-wider">On Leave</span>
              <span className="text-base font-black text-amber-600">{onLeaveTodayCount}</span>
            </div>
          </div>
        </div>

        {/* Right Column: Pending Actions (5 cols) */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-100 p-4 shadow-2xs flex flex-col justify-between">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center border border-amber-100">
                <AlertCircle size={15} />
              </div>
              <h2 className="text-xs font-black text-slate-900 uppercase tracking-wider">
                Pending Actions
              </h2>
            </div>
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${totalPendingApprovals > 0 ? 'bg-amber-100 text-amber-800' : 'bg-emerald-50 text-emerald-700'}`}>
              {totalPendingApprovals} Pending
            </span>
          </div>

          {/* 3 Contextual Action Rows (Navigates directly to specific active tab) */}
          <div className="space-y-1.5">
            
            {/* Attendance Requests -> Attendance Requests Tab */}
            <Link
              to="/admin/requests?tab=attendance"
              state={{ category: 'attendance' }}
              className="flex items-center justify-between p-2 rounded-xl bg-slate-50 hover:bg-sky-50/80 border border-slate-100 hover:border-sky-200 transition-all group cursor-pointer"
              title="Open Request Management → Attendance Requests"
            >
              <div className="flex items-center gap-2">
                <Clock size={14} className="text-sky-600" />
                <span className="text-xs font-bold text-slate-800">Attendance Requests</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className={`text-xs font-black px-2 py-0.5 rounded-md ${attendanceRequests.length > 0 ? 'bg-sky-600 text-white' : 'bg-slate-200 text-slate-600'}`}>
                  {attendanceRequests.length}
                </span>
                <ChevronRight size={13} className="text-slate-400 group-hover:text-sky-600 group-hover:translate-x-0.5 transition-all" />
              </div>
            </Link>

            {/* Leave Requests -> Leave Requests Tab */}
            <Link
              to="/admin/requests?tab=leave"
              state={{ category: 'leave' }}
              className="flex items-center justify-between p-2 rounded-xl bg-slate-50 hover:bg-emerald-50/80 border border-slate-100 hover:border-emerald-200 transition-all group cursor-pointer"
              title="Open Request Management → Leave Requests"
            >
              <div className="flex items-center gap-2">
                <FileText size={14} className="text-emerald-600" />
                <span className="text-xs font-bold text-slate-800">Leave Requests</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className={`text-xs font-black px-2 py-0.5 rounded-md ${leaveRequests.length > 0 ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-600'}`}>
                  {leaveRequests.length}
                </span>
                <ChevronRight size={13} className="text-slate-400 group-hover:text-emerald-600 group-hover:translate-x-0.5 transition-all" />
              </div>
            </Link>

            {/* Field Visit Requests -> Field Visit Requests Tab */}
            <Link
              to="/admin/requests?tab=field"
              state={{ category: 'field' }}
              className="flex items-center justify-between p-2 rounded-xl bg-slate-50 hover:bg-purple-50/80 border border-slate-100 hover:border-purple-200 transition-all group cursor-pointer"
              title="Open Request Management → Field Visit Requests"
            >
              <div className="flex items-center gap-2">
                <MapPin size={14} className="text-purple-600" />
                <span className="text-xs font-bold text-slate-800">Field Visit Requests</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className={`text-xs font-black px-2 py-0.5 rounded-md ${fieldVisitRequests.length > 0 ? 'bg-purple-600 text-white' : 'bg-slate-200 text-slate-600'}`}>
                  {fieldVisitRequests.length}
                </span>
                <ChevronRight size={13} className="text-slate-400 group-hover:text-purple-600 group-hover:translate-x-0.5 transition-all" />
              </div>
            </Link>

          </div>
        </div>

      </div>

      {/* =================================================================== */}
      {/* 4. SECONDARY ROW (Workforce Summary + System & Ops Status) (~120-135px) */}
      {/* =================================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
        
        {/* Left Column: Workforce Breakdown (Staff, Intern, HR, Accountant - Admin excluded) (6 cols) */}
        <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-100 p-3.5 shadow-2xs flex flex-col justify-between">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center border border-blue-100">
                <Users size={13} />
              </div>
              <h2 className="text-xs font-black text-slate-900 uppercase tracking-wider">
                Workforce Breakdown
              </h2>
            </div>
            <Link
              to="/admin/employees"
              className="text-xs font-bold text-blue-600 hover:text-blue-700 flex items-center gap-1 transition-colors group cursor-pointer"
            >
              <span>Directory</span>
              <ArrowRight size={12} className="transition-transform group-hover:translate-x-0.5" />
            </Link>
          </div>

          {/* Compact Role Chips (Staff, Intern, HR, Accountant) */}
          <div className="grid grid-cols-4 gap-1.5">
            <div className="bg-slate-50 rounded-xl p-1.5 text-center border border-slate-100">
              <span className="text-[9px] font-bold text-slate-500 uppercase block">Staff</span>
              <span className="text-sm font-black text-slate-800">{roleCounts.Staff || 0}</span>
            </div>
            <div className="bg-slate-50 rounded-xl p-1.5 text-center border border-slate-100">
              <span className="text-[9px] font-bold text-slate-500 uppercase block">Intern</span>
              <span className="text-sm font-black text-slate-800">{roleCounts.Intern || 0}</span>
            </div>
            <div className="bg-slate-50 rounded-xl p-1.5 text-center border border-slate-100">
              <span className="text-[9px] font-bold text-slate-500 uppercase block">HR</span>
              <span className="text-sm font-black text-slate-800">{roleCounts.HR || 0}</span>
            </div>
            <div className="bg-slate-50 rounded-xl p-1.5 text-center border border-slate-100">
              <span className="text-[9px] font-bold text-slate-500 uppercase block">Accountant</span>
              <span className="text-sm font-black text-slate-800">{roleCounts.Accountant || 0}</span>
            </div>
          </div>
        </div>

        {/* Right Column: System Status & Operations Health (6 cols) */}
        <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-100 p-3.5 shadow-2xs flex flex-col justify-between">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center border border-emerald-100">
                <ShieldCheck size={13} />
              </div>
              <h2 className="text-xs font-black text-slate-900 uppercase tracking-wider">
                System & Operations Status
              </h2>
            </div>
            <Link
              to="/admin/security"
              className="text-[10px] font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 px-2 py-0.5 rounded-full border border-rose-200 transition-colors flex items-center gap-1 cursor-pointer"
              title="View Security Alerts Management Console"
            >
              <ShieldAlert size={11} className="text-rose-600" />
              <span>Security Alerts: {securitySummary.activeCount} Active</span>
            </Link>
          </div>

          {/* 4 Compact Status Chips */}
          <div className="grid grid-cols-4 gap-1.5">
            <div className="bg-slate-50 rounded-xl p-1.5 text-center border border-slate-100">
              <span className="text-[9px] font-bold text-slate-500 uppercase block">WebSocket</span>
              <span className="text-[11px] font-black text-emerald-600 flex items-center justify-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                Live
              </span>
            </div>
            <div className="bg-slate-50 rounded-xl p-1.5 text-center border border-slate-100">
              <span className="text-[9px] font-bold text-slate-500 uppercase block">Biometrics</span>
              <span className="text-[11px] font-black text-blue-600">Protected</span>
            </div>
            <div className="bg-slate-50 rounded-xl p-1.5 text-center border border-slate-100">
              <span className="text-[9px] font-bold text-slate-500 uppercase block">Tasks Active</span>
              <span className="text-sm font-black text-slate-800">{activeTasksCount}</span>
            </div>
            <Link
              to="/admin/security"
              className="bg-slate-50 hover:bg-rose-50/60 rounded-xl p-1.5 text-center border border-slate-100 hover:border-rose-200 transition-colors group cursor-pointer block"
              title="View Security Alerts Console"
            >
              <span className="text-[9px] font-bold text-slate-500 group-hover:text-rose-600 uppercase block">Alerts Active</span>
              <span className={`text-sm font-black ${securitySummary.activeCount > 0 ? 'text-rose-600' : 'text-slate-800'}`}>
                {securitySummary.activeCount}
              </span>
            </Link>
          </div>
        </div>

      </div>

      {/* =================================================================== */}
      {/* 5. COMPACT QUICK ACCESS NAVIGATION (11 Relevant Admin Modules) (~85-95px) */}
      {/* =================================================================== */}
      <div className="bg-white rounded-2xl border border-slate-100 p-3.5 shadow-2xs">
        <div className="flex items-center justify-between mb-2">
          <span className="text-[11px] font-black text-slate-700 uppercase tracking-wider">
            Quick Access Modules
          </span>
          <span className="text-[10px] text-slate-400 font-medium">Click to navigate directly to management console</span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-11 gap-1.5">
          
          <Link
            to="/admin/employees"
            className="flex flex-col items-center justify-center p-2 rounded-xl bg-slate-50 hover:bg-sky-50 text-slate-700 hover:text-sky-700 border border-slate-100 hover:border-sky-200 transition-all text-center group cursor-pointer shadow-2xs"
          >
            <Users size={14} className="text-sky-600 mb-1 group-hover:scale-110 transition-transform" />
            <span className="text-[10.5px] font-bold leading-tight truncate w-full">Directory</span>
          </Link>

          <Link
            to="/admin/attendance"
            className="flex flex-col items-center justify-center p-2 rounded-xl bg-slate-50 hover:bg-blue-50 text-slate-700 hover:text-blue-700 border border-slate-100 hover:border-blue-200 transition-all text-center group cursor-pointer shadow-2xs"
          >
            <Calendar size={14} className="text-blue-600 mb-1 group-hover:scale-110 transition-transform" />
            <span className="text-[10.5px] font-bold leading-tight truncate w-full">Attendance</span>
          </Link>

          <Link
            to="/admin/requests?tab=attendance"
            state={{ category: 'attendance' }}
            className="flex flex-col items-center justify-center p-2 rounded-xl bg-slate-50 hover:bg-amber-50 text-slate-700 hover:text-amber-700 border border-slate-100 hover:border-amber-200 transition-all text-center group cursor-pointer shadow-2xs"
          >
            <Clock size={14} className="text-amber-600 mb-1 group-hover:scale-110 transition-transform" />
            <span className="text-[10.5px] font-bold leading-tight truncate w-full">Requests</span>
          </Link>

          <Link
            to="/admin/requests?tab=leave"
            state={{ category: 'leave' }}
            className="flex flex-col items-center justify-center p-2 rounded-xl bg-slate-50 hover:bg-emerald-50 text-slate-700 hover:text-emerald-700 border border-slate-100 hover:border-emerald-200 transition-all text-center group cursor-pointer shadow-2xs"
          >
            <FileText size={14} className="text-emerald-600 mb-1 group-hover:scale-110 transition-transform" />
            <span className="text-[10.5px] font-bold leading-tight truncate w-full">Leave</span>
          </Link>

          <Link
            to="/admin/requests?tab=field"
            state={{ category: 'field' }}
            className="flex flex-col items-center justify-center p-2 rounded-xl bg-slate-50 hover:bg-purple-50 text-slate-700 hover:text-purple-700 border border-slate-100 hover:border-purple-200 transition-all text-center group cursor-pointer shadow-2xs"
          >
            <MapPin size={14} className="text-purple-600 mb-1 group-hover:scale-110 transition-transform" />
            <span className="text-[10.5px] font-bold leading-tight truncate w-full">Field Visit</span>
          </Link>

          <Link
            to="/admin/tasks"
            className="flex flex-col items-center justify-center p-2 rounded-xl bg-slate-50 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 border border-slate-100 hover:border-indigo-200 transition-all text-center group cursor-pointer shadow-2xs"
          >
            <CheckSquare size={14} className="text-indigo-600 mb-1 group-hover:scale-110 transition-transform" />
            <span className="text-[10.5px] font-bold leading-tight truncate w-full">Tasks</span>
          </Link>

          <Link
            to="/admin/payroll"
            className="flex flex-col items-center justify-center p-2 rounded-xl bg-slate-50 hover:bg-emerald-50 text-slate-700 hover:text-emerald-700 border border-slate-100 hover:border-emerald-200 transition-all text-center group cursor-pointer shadow-2xs"
          >
            <DollarSign size={14} className="text-emerald-600 mb-1 group-hover:scale-110 transition-transform" />
            <span className="text-[10.5px] font-bold leading-tight truncate w-full">Payroll</span>
          </Link>

          <Link
            to="/admin/shifts"
            className="flex flex-col items-center justify-center p-2 rounded-xl bg-slate-50 hover:bg-sky-50 text-slate-700 hover:text-sky-700 border border-slate-100 hover:border-sky-200 transition-all text-center group cursor-pointer shadow-2xs"
          >
            <Briefcase size={14} className="text-sky-600 mb-1 group-hover:scale-110 transition-transform" />
            <span className="text-[10.5px] font-bold leading-tight truncate w-full">Shifts</span>
          </Link>

          <Link
            to="/admin/onboard-employee"
            className="flex flex-col items-center justify-center p-2 rounded-xl bg-slate-50 hover:bg-teal-50 text-slate-700 hover:text-teal-700 border border-slate-100 hover:border-teal-200 transition-all text-center group cursor-pointer shadow-2xs"
          >
            <Layers size={14} className="text-teal-600 mb-1 group-hover:scale-110 transition-transform" />
            <span className="text-[10.5px] font-bold leading-tight truncate w-full">Onboard</span>
          </Link>

          <Link
            to="/admin/rewards"
            className="flex flex-col items-center justify-center p-2 rounded-xl bg-slate-50 hover:bg-amber-50 text-slate-700 hover:text-amber-700 border border-slate-100 hover:border-amber-200 transition-all text-center group cursor-pointer shadow-2xs"
          >
            <Award size={14} className="text-amber-600 mb-1 group-hover:scale-110 transition-transform" />
            <span className="text-[10.5px] font-bold leading-tight truncate w-full">Performance</span>
          </Link>

          <Link
            to="/admin/security"
            className="flex flex-col items-center justify-center p-2 rounded-xl bg-slate-50 hover:bg-rose-50 text-slate-700 hover:text-rose-700 border border-slate-100 hover:border-rose-200 transition-all text-center group cursor-pointer shadow-2xs"
          >
            <ShieldAlert size={14} className="text-rose-600 mb-1 group-hover:scale-110 transition-transform" />
            <span className="text-[10.5px] font-bold leading-tight truncate w-full">Security</span>
          </Link>

        </div>
      </div>

    </div>
  );
}
