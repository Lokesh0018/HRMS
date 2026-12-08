import React, { createElement, useState, useEffect, useCallback, useMemo } from 'react';
import { Link, Navigate, useOutletContext } from 'react-router-dom';
import {
  Users, Clock, CheckCircle2, UserX, CalendarOff, Hourglass, ClipboardCheck, Wallet,
  UserPlus, CalendarCheck, Inbox, RefreshCw, ArrowRight, TrendingUp, AlertTriangle,
  ShieldAlert, ShieldCheck, MapPin, Cake, PartyPopper, Activity, Radar, CalendarClock,
  ChevronRight, BarChart3, PieChart, Sun, Sunrise, Sunset, Moon
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useRealtimeEvent, useWebSocket } from '../../context/WebSocketContext';
import { ProtectedAvatar } from '../../utils/fileClient';
import {
  PageHeader, Card, CardHeader, CardBody, CardFooter, StatCard, Button, Badge, Segmented,
  EmptyState, ErrorState, SkeletonRows, Skeleton, cn,
  TickMeter, ColumnChart, RingChart, LineArea, MiniBars, CountUp, CHART
} from '../../components/ui';
import './adminCharts.css';

/* ------------------------------------------------------------------ */
/* Chart palette — SHM navy / royal monochrome, gold for "late"        */
/* (hex values mirror the design tokens in src/index.css)              */
/* ------------------------------------------------------------------ */

const C = {
  navy: '#071A36',
  ocean: '#102E59',
  royal: '#2463A9',
  electric: '#438BFF',
  royal300: '#8DB8FF',
  frost: '#DCEBFA',
  gold: '#B38700',
  grid: '#E3ECF7',
  axis: '#D9E5F3',
  muted: '#C3D4E9'
};

const ROLE_COLORS = { Staff: C.royal, Intern: C.electric, HR: C.navy, Accountant: '#9DB4D3' };

const ACTIVE_TASK = ['Assigned', 'In Progress', 'Pending', 'Under Review', 'Active'];
const DONE_TASK = ['Completed', 'Approved'];


/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const DAY_MS = 86400000;

// DATE columns arrive either as 'YYYY-MM-DD' or as an ISO timestamp
function toLocalDate(v) {
  if (!v) return null;
  const s = String(v);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(s);
  return Number.isNaN(d.getTime()) ? null : startOfDay(d);
}

function formatTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value).slice(11, 16) || '—';
  return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
}

const shortDate = (d) => (d ? d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '—');

function timeAgo(date, now) {
  const s = Math.max(0, Math.round((now - date) / 1000));
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', notation: 'compact', maximumFractionDigits: 1 });

const ordinal = (n) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
};

const humanize = (s) => String(s || '').replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

// Last N working days (Mon–Sat; Sunday is the weekly off) ending today, oldest first
function lastWorkingDays(n, today = new Date()) {
  const out = [];
  const d = new Date(today);
  while (out.length < n) {
    const dow = d.getDay();
    if (dow !== 0) out.unshift(new Date(d));
    d.setDate(d.getDate() - 1);
  }
  return out;
}

// Every YYYY-MM between two dates, inclusive
function monthsBetween(from, to) {
  const out = [];
  const d = new Date(from.getFullYear(), from.getMonth(), 1);
  while (d <= to) {
    out.push(ymd(d).slice(0, 7));
    d.setMonth(d.getMonth() + 1);
  }
  return out;
}

// Working days per range on a 6-day week (Mon–Sat)
const RANGES = [6, 12, 26];
const RANGE_LABELS = { 6: '1 Week', 12: '2 Weeks', 26: '1 Month' };

/* ------------------------------------------------------------------ */
/* Small building blocks                                               */
/* ------------------------------------------------------------------ */

function FooterLink({ to, state, children }) {
  return (
    <Link
      to={to}
      state={state}
      className="group inline-flex shrink-0 items-center gap-1 rounded-md text-[13px] font-medium text-brand-500 hover:text-brand-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
    >
      {children}
      <ArrowRight size={14} className="transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden="true" />
    </Link>
  );
}

function PersonAvatar({ src, name, size = 'h-8 w-8' }) {
  return (
    <span className={cn(size, 'flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-50 text-xs font-semibold text-brand-600 ring-1 ring-inset ring-brand-100')}>
      <ProtectedAvatar src={src} alt={name} fallback={(name || '?').charAt(0).toUpperCase()} className="h-full w-full rounded-full object-cover" />
    </span>
  );
}


/* ------------------------------------------------------------------ */
/* Charts                                                              */
/* ------------------------------------------------------------------ */

// Smooth path through points (Catmull-Rom -> cubic Bézier), clamped to the plot box
/** Header tools (search, notifications, profile) supplied by the layout; shown in the greeting row on desktop. */
function DashboardTools({ extra }) {
  const ctx = useOutletContext() || {};
  if (!ctx.headerTools) return null;
  return <div className="hidden md:block">{ctx.headerTools(extra)}</div>;
}

export default function AdminOverview() {
  const { user } = useAuth();
  const { isConnected } = useWebSocket();
  // Field-visit queue endpoint is Admin-only on the server; never call it for other roles
  const isAdmin = user?.role === 'Admin';

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(new Date());
  const [now, setNow] = useState(() => new Date());
  const [range, setRange] = useState(12);
  const [queueFilter, setQueueFilter] = useState('all');

  const [employees, setEmployees] = useState([]);
  const [todayPunchIns, setTodayPunchIns] = useState([]);
  // Sunday / company holiday: today's check-ins are not counted
  const [todayHoliday, setTodayHoliday] = useState(null);
  const [leaveRequests, setLeaveRequests] = useState([]);
  const [attendanceRequests, setAttendanceRequests] = useState([]);
  const [fieldVisitRequests, setFieldVisitRequests] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [payrollSummary, setPayrollSummary] = useState({ totalEmployees: 0, processedCount: 0 });
  const [shifts, setShifts] = useState([]);
  const [securityAlerts, setSecurityAlerts] = useState([]);
  const [securitySummary, setSecuritySummary] = useState({ totalCount: 0, activeCount: 0 });
  const [presence, setPresence] = useState({ byDate: {}, headcount: 0 });
  const [approvedLeaves, setApprovedLeaves] = useState([]);
  const [geo, setGeo] = useState(null);

  const [errors, setErrors] = useState({});

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(id);
  }, []);

  const fetchDashboardData = useCallback(async (isSilent = false) => {
    if (!isSilent) setLoading(true);
    else setRefreshing(true);

    const newErrors = {};
    const run = (key, promise, onData) => promise
      .then(onData)
      .catch((err) => { console.error(`Overview: failed to load ${key}:`, err); newErrors[key] = err.message || 'error'; });

    const today = new Date();
    const windowStart = lastWorkingDays(Math.max(...RANGES), today)[0];

    await Promise.allSettled([
      run('employees', api.get('/employees'), (d) => setEmployees(d.employees || [])),
      run('attendance', api.get('/attendance/today-punch-ins'), (d) => { setTodayHoliday(d.holiday || null); setTodayPunchIns(d.isHoliday ? [] : (d.punchIns || [])); }),
      run('leaves', api.get('/requests/admin/active'), (d) => setLeaveRequests(d.activeRequests || [])),
      run('attendanceRequests', api.get('/requests/attendance/admin/active'), (d) => setAttendanceRequests(d.activeRequests || [])),
      isAdmin
        ? run('fieldVisits', api.get('/requests/field-visit/admin/active'), (d) => setFieldVisitRequests(d.activeRequests || []))
        : Promise.resolve(setFieldVisitRequests([])),
      run('tasks', api.get('/tasks/all'), (d) => setTasks(d.tasks || [])),
      run('payroll', api.get('/payroll/employees'), (d) => {
        const list = d.employees || [];
        setPayrollSummary({ totalEmployees: list.length, processedCount: list.filter((e) => e.net_salary !== undefined).length });
      }),
      run('shifts', api.get('/shifts'), (d) => setShifts(d.shifts || [])),
      run('security', api.get('/security/alerts'), (d) => {
        const alerts = d.alerts || [];
        setSecurityAlerts(alerts);
        setSecuritySummary({
          totalCount: typeof d.totalCount === 'number' ? d.totalCount : alerts.length,
          activeCount: typeof d.activeCount === 'number' ? d.activeCount : alerts.filter((a) => !a.is_resolved && !a.resolved).length
        });
      }),
      // Approved leave decided in the last 30 days (used for "on leave today" / upcoming)
      run('approvedLeaves', api.get('/requests/admin/past', { params: { dateFilter: 'month' } }),
        (d) => setApprovedLeaves((d.pastRequests || []).filter((r) => r.status === 'Approved'))),
      run('geo', api.get('/geo'), (d) => setGeo(d.geoConfig || null)),
      run('trend', Promise.all(monthsBetween(windowStart, today).map((m) => api.get('/attendance/calendar', { params: { month: m } }))), (results) => {
        const byDate = {};
        let headcount = 0;
        results.forEach((r) => {
          Object.assign(byDate, r.presenceByDate || {});
          headcount = Math.max(headcount, r.totalEmployees || 0);
        });
        setPresence({ byDate, headcount });
      })
    ]);

    setErrors(newErrors);
    setLastUpdated(new Date());
    setNow(new Date());
    setLoading(false);
    setRefreshing(false);
  }, [isAdmin]);

  useEffect(() => {
    fetchDashboardData();
  }, [fetchDashboardData]);

  const refresh = useCallback(() => fetchDashboardData(true), [fetchDashboardData]);

  // Realtime WebSocket synchronisation (no polling)
  useRealtimeEvent('attendance:punch-in', refresh);
  useRealtimeEvent('attendance:punch-out', refresh);
  useRealtimeEvent('employee:updated', refresh);
  useRealtimeEvent('employee:created', refresh);
  useRealtimeEvent('employee:onboarded', refresh);
  useRealtimeEvent('employee:terminated', refresh);
  useRealtimeEvent('employee:deleted', refresh);
  useRealtimeEvent('request:created', refresh);
  useRealtimeEvent('requests:updated', refresh);
  useRealtimeEvent('leave-request:created', refresh);
  useRealtimeEvent('leave-request:updated', refresh);
  useRealtimeEvent('task:created', refresh);
  useRealtimeEvent('task:status_updated', refresh);
  useRealtimeEvent('shift:created', refresh);
  useRealtimeEvent('shift:updated', refresh);
  useRealtimeEvent('security:alert_created', refresh);
  useRealtimeEvent('security:alerts_updated', refresh);

  /* ---------------- Derived metrics ---------------- */
  const todayStart = useMemo(() => startOfDay(now), [now]);
  const empById = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);

  const activeEmployees = useMemo(() => employees.filter((e) => e.status === 'Active'), [employees]);
  const activeEmployeesCount = activeEmployees.length;
  const totalEmployeesCount = employees.length;

  const joinedThisMonth = useMemo(() => employees.filter((e) => {
    const j = toLocalDate(e.joining_date);
    return j && j.getFullYear() === todayStart.getFullYear() && j.getMonth() === todayStart.getMonth();
  }).length, [employees, todayStart]);

  const presentCount = todayPunchIns.length;
  const lateCount = useMemo(() => todayPunchIns.filter((p) => p.isLate || p.is_late || p.status === 'Late').length, [todayPunchIns]);
  const onTimeCount = Math.max(0, presentCount - lateCount);

  const { onLeaveTodayCount, upcomingLeaveCount } = useMemo(() => {
    const today = new Set();
    const upcoming = new Set();
    const weekAhead = new Date(todayStart.getTime() + 7 * DAY_MS);
    approvedLeaves.forEach((r) => {
      const from = toLocalDate(r.final_from_date || r.requested_from_date);
      const to = toLocalDate(r.final_to_date || r.requested_to_date);
      if (!from || !to) return;
      if (from <= todayStart && to >= todayStart) today.add(r.user_id);
      else if (from > todayStart && from <= weekAhead) upcoming.add(r.user_id);
    });
    return { onLeaveTodayCount: today.size, upcomingLeaveCount: upcoming.size };
  }, [approvedLeaves, todayStart]);

  const notCheckedInCount = todayHoliday ? 0 : Math.max(0, activeEmployeesCount - presentCount - onLeaveTodayCount);
  const attendanceRate = pct(presentCount, activeEmployeesCount);

  const allTrendDays = useMemo(() => lastWorkingDays(Math.max(...RANGES), now).map((d) => {
    const key = ymd(d);
    const isToday = key === ymd(now);
    return {
      key,
      present: isToday ? Math.max(presence.byDate[key] || 0, presentCount) : (presence.byDate[key] || 0),
      short: d.toLocaleDateString('en-IN', { weekday: 'short' }),
      date: d.getDate(),
      label: d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' }),
      isToday
    };
  }), [presence, presentCount, now]);
  const trendDays = allTrendDays.slice(-range);
  const trendHeadcount = presence.headcount || activeEmployeesCount;

  const trendSummary = useMemo(() => {
    const past = trendDays.slice(0, -1).filter((d) => d.present > 0);
    const pool = past.length ? past : trendDays;
    if (!pool.length) return null;
    const avg = Math.round(pool.reduce((a, d) => a + pct(d.present, trendHeadcount), 0) / pool.length);
    const best = pool.reduce((a, d) => (d.present > a.present ? d : a), pool[0]);
    const worst = pool.reduce((a, d) => (d.present < a.present ? d : a), pool[0]);
    return { avg, best, worst };
  }, [trendDays, trendHeadcount]);

  const recentCheckIns = useMemo(
    () => [...todayPunchIns].sort((a, b) => new Date(b.punch_in_time) - new Date(a.punch_in_time)).slice(0, 5),
    [todayPunchIns]
  );

  const roleSegments = useMemo(() => {
    const counts = { Staff: 0, Intern: 0, HR: 0, Accountant: 0 };
    employees.forEach((e) => { if (e.role && counts[e.role] !== undefined) counts[e.role]++; });
    return Object.entries(counts)
      .map(([key, value]) => ({ key, label: key === 'HR' ? 'HR' : `${key}${value === 1 ? '' : 's'}`, value, color: ROLE_COLORS[key] }))
      .sort((a, b) => b.value - a.value);
  }, [employees]);
  const roleTotal = roleSegments.reduce((a, s) => a + s.value, 0);

  const taskStats = useMemo(() => ({
    active: tasks.filter((t) => ACTIVE_TASK.includes(t.status)).length,
    review: tasks.filter((t) => t.status === 'Under Review').length,
    done: tasks.filter((t) => DONE_TASK.includes(t.status)).length
  }), [tasks]);

  const monthlyGross = useMemo(
    () => activeEmployees.reduce((a, e) => a + (Number(e.gross_salary) || 0), 0),
    [activeEmployees]
  );

  const activeShiftsCount = useMemo(() => shifts.filter((s) => s.status === 'Active').length, [shifts]);
  const openAlerts = useMemo(() => securityAlerts.filter((a) => !a.is_resolved && !a.resolved), [securityAlerts]);

  const fence = useMemo(() => {
    const radius = Number(geo?.radius_meters) || 0;
    let inside = 0;
    let outside = 0;
    let unknown = 0;
    todayPunchIns.forEach((p) => {
      const d = p.distance_from_office;
      if (d === null || d === undefined || d === '' || !radius) unknown++;
      else if (Number(d) <= radius) inside++;
      else outside++;
    });
    return { radius, inside, outside, unknown };
  }, [geo, todayPunchIns]);

  // Unified approval queue, newest first
  const queue = useMemo(() => {
    const leave = leaveRequests.map((r) => {
      const from = toLocalDate(r.requested_from_date || r.final_from_date);
      const to = toLocalDate(r.requested_to_date || r.final_to_date);
      const days = from && to ? Math.round((to - from) / DAY_MS) + 1 : null;
      return {
        id: `leave-${r.id}`, kind: 'leave', tab: 'leave', tone: 'blue', type: `Leave${days ? ` · ${days} day${days === 1 ? '' : 's'}` : ''}`,
        name: r.employee_name, role: r.designation || r.employee_role, avatar: r.avatar_url,
        detail: `${shortDate(from)}${to && from && to.getTime() !== from.getTime() ? ` – ${shortDate(to)}` : ''}${r.reporting_time ? ` · Reporting ${r.reporting_time}` : ''}`,
        reason: r.reason, created: r.created_at
      };
    });
    const att = attendanceRequests.map((r) => ({
      id: `att-${r.id}`, kind: 'attendance', tab: 'attendance', tone: 'amber', type: r.type || 'Attendance correction',
      name: r.employee_name, role: r.designation || r.employee_role, avatar: r.avatar_url,
      detail: `${shortDate(toLocalDate(r.date))}${r.requested_time ? ` · Requested ${String(r.requested_time).slice(0, 5)}` : ''}`,
      reason: r.reason, created: r.created_at
    }));
    const field = fieldVisitRequests.map((r) => ({
      id: `field-${r.id}`, kind: 'field', tab: 'field', tone: 'indigo', type: 'Field visit',
      name: r.employee_name, role: r.designation || r.employee_role, avatar: r.avatar_url,
      detail: `${shortDate(toLocalDate(r.date_str || r.date))}${r.client_name ? ` · ${r.client_name}` : ''}`,
      reason: r.reason, created: r.created_at
    }));
    return [...leave, ...att, ...field].sort((a, b) => new Date(b.created || 0) - new Date(a.created || 0));
  }, [leaveRequests, attendanceRequests, fieldVisitRequests]);
  const totalPendingApprovals = queue.length;
  const visibleQueue = (queueFilter === 'all' ? queue : queue.filter((q) => q.kind === queueFilter)).slice(0, 4);
  const queueErrors = errors.leaves || errors.attendanceRequests || errors.fieldVisits;

  // Birthdays + work anniversaries in the next 7 days
  const celebrations = useMemo(() => {
    const out = [];
    const nextOccurrence = (d) => {
      let next = new Date(todayStart.getFullYear(), d.getMonth(), d.getDate());
      if (next < todayStart) next = new Date(todayStart.getFullYear() + 1, d.getMonth(), d.getDate());
      return next;
    };
    activeEmployees.forEach((e) => {
      const dob = toLocalDate(e.dob);
      if (dob) {
        const next = nextOccurrence(dob);
        const inDays = Math.round((next - todayStart) / DAY_MS);
        if (inDays <= 7) out.push({ id: `b-${e.id}`, kind: 'birthday', name: e.full_name, avatar: e.avatar_url, inDays, date: next, label: 'Birthday' });
      }
      const join = toLocalDate(e.joining_date);
      if (join) {
        const next = nextOccurrence(join);
        const years = next.getFullYear() - join.getFullYear();
        const inDays = Math.round((next - todayStart) / DAY_MS);
        if (years >= 1 && inDays <= 7) out.push({ id: `a-${e.id}`, kind: 'anniversary', name: e.full_name, avatar: e.avatar_url, inDays, date: next, label: `${ordinal(years)} work anniversary` });
      }
    });
    return out.sort((a, b) => a.inDays - b.inDays).slice(0, 4);
  }, [activeEmployees, todayStart]);

  const greeting = useMemo(() => {
    const hour = now.getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
  }, [now]);
  const hourNow = now.getHours();
  const DaytimeIcon = hourNow < 17 && hourNow >= 6 ? (hourNow < 12 ? Sunrise : Sun) : hourNow < 20 && hourNow >= 17 ? Sunset : Moon;
  const todayLabel = now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });
  const initialLoad = loading && employees.length === 0;

  // Role gate: Admin only (after hooks so hook order stays stable)
  if (!user || user.role !== 'Admin') {
    return <Navigate to="/" replace />;
  }


  /* ---------- Presentation-only derivations (plain values, no hooks) ---------- */
  const firstName = (user.full_name || 'Admin').split(' ')[0];
  const queueTone = { leave: 'brand', attendance: 'warning', field: 'navy' };

  // Employee performance: task completion per person (from tasks already loaded)
  const performers = (() => {
    const m = new Map();
    tasks.forEach((t) => {
      if (!t.user_id) return;
      const row = m.get(t.user_id) || { id: t.user_id, name: t.employee_name || empById.get(t.user_id)?.full_name || 'Employee', done: 0, total: 0 };
      row.total += 1;
      if (DONE_TASK.includes(t.status)) row.done += 1;
      m.set(t.user_id, row);
    });
    return [...m.values()].sort((a, b) => b.done - a.done || b.total - a.total).slice(0, 5);
  })();
  const maxDone = Math.max(1, ...performers.map((p) => p.done));

  // Recent activity: today's check-ins + newest requests + open alerts, newest first
  const activity = (() => {
    const out = [];
    recentCheckIns.forEach((p) => {
      const late = p.isLate || p.is_late || p.status === 'Late';
      out.push({ id: `in-${p.user_id}-${p.punch_in_time}`, at: p.punch_in_time, icon: late ? Clock : CheckCircle2, tone: late ? 'warning' : 'success', title: `${p.full_name || 'Employee'} checked in`, meta: `${formatTime(p.punch_in_time)} · ${late ? 'Late arrival' : 'On time'}`, to: '/admin/attendance' });
    });
    queue.forEach((q) => {
      out.push({ id: `rq-${q.id}`, at: q.created, icon: Inbox, tone: 'brand', title: `${q.name || 'Employee'} requested ${q.type.toLowerCase()}`, meta: q.detail, to: `/admin/requests?tab=${q.tab}` });
    });
    openAlerts.forEach((a) => {
      out.push({ id: `al-${a.id}`, at: a.created_at, icon: AlertTriangle, tone: 'danger', title: humanize(a.event_type || 'Security event'), meta: a.full_name || a.user_name || 'Unknown user', to: '/admin/security' });
    });
    return out.filter((x) => x.at).sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 6);
  })();
  const ACT_TONE = { success: 'bg-success-50 text-success-700', warning: 'bg-warning-50 text-warning-700', danger: 'bg-danger-50 text-danger-600', brand: 'bg-brand-50 text-brand-500' };

  // Headcount on the books at the end of each of the last 8 months (from joining dates)
  const growth = (() => {
    const out = [];
    for (let i = 7; i >= 0; i--) {
      const end = new Date(todayStart.getFullYear(), todayStart.getMonth() - i + 1, 0);
      const start = new Date(end.getFullYear(), end.getMonth(), 1);
      const value = activeEmployees.filter((e) => { const j = toLocalDate(e.joining_date); return !j || j <= end; }).length;
      const joined = activeEmployees.filter((e) => { const j = toLocalDate(e.joining_date); return j && j >= start && j <= end; }).length;
      out.push({ key: ymd(start), short: start.toLocaleDateString('en-IN', { month: 'short' }).slice(0, 1), label: start.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }), value, joined });
    }
    return out;
  })();
  const monthName = now.toLocaleDateString('en-IN', { month: 'long' });
  const pendingQueueTotal = leaveRequests.length + attendanceRequests.length + fieldVisitRequests.length;
  const notInPct = pct(notCheckedInCount, activeEmployeesCount);
  const lateShare = pct(lateCount, presentCount);
  const processedPct = pct(payrollSummary.processedCount, payrollSummary.totalEmployees);

  const columns = trendDays.map((d) => {
    const absent = Math.max(0, trendHeadcount - d.present);
    return {
      key: d.key,
      label: range > 12 ? String(d.date) : `${d.short} ${d.date}`,
      value: d.present,
      cap: absent,
      tip: { title: d.label, lines: [
        { label: 'Present', value: d.present, color: CHART.blue },
        { label: 'Absent', value: absent, color: 'transparent' }
      ] }
    };
  });
  const todayKey = trendDays.find((d) => d.isToday)?.key || trendDays[trendDays.length - 1]?.key;
  const rateLine = trendDays.map((d) => pct(d.present, trendHeadcount));
  const lineLabels = trendDays.length ? [0, Math.floor((trendDays.length - 1) / 3), Math.floor(((trendDays.length - 1) * 2) / 3), trendDays.length - 1]
    .map((i) => `${trendDays[i].date} ${trendDays[i].label.split(' ').pop()}`) : [];
  const ringSegments = [
    { key: 'ontime', label: 'On time', value: onTimeCount, color: CHART.cyan },
    { key: 'late', label: 'Late', value: lateCount, color: CHART.blue },
    { key: 'leave', label: 'On leave', value: onLeaveTodayCount, color: CHART.light },
    { key: 'out', label: 'Not checked in', value: notCheckedInCount, color: CHART.charcoal }
  ];
  const roleRing = roleSegments.map((s, i) => ({ ...s, label: s.key === 'Staff' ? 'Staff' : s.label, color: [CHART.charcoal, CHART.cyan, CHART.blue, CHART.light][i] }));
  const dash = (v) => (initialLoad ? '—' : v);
  const cardTitle = 'text-base font-medium tracking-[-0.01em] text-ink';
  const pill = 'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium tabular-nums';

  return (
    <div className="flex flex-col gap-5 pb-4">

      {/* ================= Greeting row (reference: serif greeting + tools) ================= */}
      <section className="shm-rise relative z-20 flex flex-col gap-4 md:flex-row md:items-start md:justify-between" aria-labelledby="ov-hero-title">
        <div className="min-w-0">
          <h1 id="ov-hero-title" className="font-serif text-[30px] font-medium leading-tight text-ink sm:text-[36px]">{greeting}, {firstName}</h1>
          <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-3">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-surface text-warning-600 shadow-[0_1px_2px_rgba(32,33,42,0.06)]" aria-hidden="true"><DaytimeIcon size={14} /></span>
            Your workforce at a glance · {todayLabel}
            {todayHoliday && <span className="ml-2 text-warning-700">· {todayHoliday.name || 'Holiday'}, check-ins not counted</span>}
          </p>
        </div>
        <DashboardTools
          extra={
            <button type="button" onClick={refresh} disabled={refreshing} aria-busy={refreshing}
              className="flex h-11 cursor-pointer items-center gap-2.5 rounded-full border border-line bg-surface pl-3 pr-4 text-left shadow-[0_1px_2px_rgba(32,33,42,0.04)] transition-colors hover:border-line-strong disabled:cursor-wait"
              aria-label={refreshing ? 'Syncing dashboard' : `Sync now. Last sync ${timeAgo(lastUpdated, now)}`}>
              <RefreshCw size={17} className={cn('text-ink-3', refreshing && 'animate-spin motion-reduce:animate-none')} aria-hidden="true" />
              <span className="leading-tight">
                <span className="block text-xs text-ink-2">Last sync</span>
                <span className="flex items-center gap-1 text-[11px] font-semibold text-brand-500" aria-live="polite">
                  {refreshing ? 'Syncing…' : timeAgo(lastUpdated, now)}
                  <span className="relative flex h-1.5 w-1.5" aria-hidden="true">
                    {isConnected && <span className="shm-ping absolute inset-0 rounded-full bg-cyan-500" />}
                    <span className={cn('relative h-1.5 w-1.5 rounded-full', isConnected ? 'bg-cyan-500' : 'bg-ink-4')} />
                  </span>
                </span>
              </span>
            </button>
          }
        />
      </section>

      {/* ================= Reference grid: 2 analytic columns + feature column ================= */}
      <section className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(280px,0.78fr)]">
        <div className="shm-stagger grid grid-cols-1 gap-5 md:grid-cols-2 xl:col-span-2">

          {/* Attendance rate — tick meter (Delivery Rate) */}
          <Card as="section" className="shm-hover p-5 sm:p-6" aria-labelledby="ov-rate">
            <div className="flex items-start justify-between gap-3">
              <h2 id="ov-rate" className={cardTitle}>Attendance rate</h2>
              <Link to="/admin/attendance" className="shm-arrow rounded-md p-1 text-ink-4 transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-brand-500" aria-label="Open attendance log"><ArrowRight size={16} /></Link>
            </div>
            {errors.attendance ? <ErrorState title="Couldn’t load attendance" onRetry={refresh} className="py-4" /> : (
              <>
                <div className="mt-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <p className="font-serif text-[34px] leading-none text-ink tabular-nums">{initialLoad ? '—' : <CountUp value={attendanceRate} format={(n) => `${Math.round(n)}%`} />}</p>
                  {!initialLoad && <span className={cn(pill, 'bg-brand-50 text-brand-500')}><TrendingUp size={12} aria-hidden="true" />{presentCount}/{activeEmployeesCount}</span>}
                  <span className="ml-auto text-sm text-ink-3">{dash(`${notInPct}% not in`)}</span>
                </div>
                <TickMeter className="mt-5" ticks={44} total={Math.max(1, activeEmployeesCount)}
                  segments={[{ value: onTimeCount, color: CHART.cyan }, { value: lateCount, color: CHART.blue }]}
                  label={`${onTimeCount} on time, ${lateCount} late, of ${activeEmployeesCount} active employees`} />
              </>
            )}
          </Card>

          {/* Pending approvals — tick meter by type (Campaigns) */}
          <Card as="section" className="shm-hover p-5 sm:p-6" aria-labelledby="ov-appr">
            <div className="flex items-start justify-between gap-3">
              <h2 id="ov-appr" className={cardTitle}>Pending approvals</h2>
              <Link to="/admin/requests" className="shm-arrow rounded-md p-1 text-ink-4 transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-brand-500" aria-label="Open requests"><ArrowRight size={16} /></Link>
            </div>
            {queueErrors && !initialLoad ? <ErrorState title="Some requests couldn’t be loaded" onRetry={refresh} className="py-4" /> : (
              <>
                <div className="mt-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <p className="font-serif text-[34px] leading-none text-ink tabular-nums">{initialLoad ? '—' : <CountUp value={totalPendingApprovals} />}</p>
                  {!initialLoad && <span className={cn(pill, 'bg-brand-50 text-brand-500')}>{leaveRequests.length} leave</span>}
                  <span className="ml-auto text-sm text-ink-3">{dash(`${attendanceRequests.length} attendance${isAdmin ? ` · ${fieldVisitRequests.length} field` : ''}`)}</span>
                </div>
                <TickMeter className="mt-5" ticks={44} total={Math.max(10, pendingQueueTotal * 2)}
                  segments={[{ value: leaveRequests.length, color: CHART.blue }, { value: attendanceRequests.length, color: CHART.cyan }, { value: fieldVisitRequests.length, color: CHART.charcoal }]}
                  label={`${leaveRequests.length} leave, ${attendanceRequests.length} attendance and ${fieldVisitRequests.length} field-visit requests pending`} />
              </>
            )}
          </Card>

          {/* Today's attendance — ring + breakdown (feature) */}
          <Card as="section" className="shm-hover p-5 sm:p-6" aria-labelledby="ov-today">
            <div className="flex items-start justify-between gap-3">
              <h2 id="ov-today" className={cardTitle}>Today’s attendance</h2>
              <Badge tone={isConnected ? 'success' : 'neutral'} dot pulse={isConnected} size="xs">{isConnected ? 'Live' : 'Paused'}</Badge>
            </div>
            {errors.attendance ? <ErrorState title="Couldn’t load attendance" onRetry={refresh} className="py-4" />
              : initialLoad ? <Skeleton className="mt-5 h-40 w-full" />
              : (
                <div className="mt-5 flex flex-col items-center gap-5 sm:flex-row md:flex-col xl:flex-row">
                  <RingChart size={140} thickness={15} segments={ringSegments} label={`${presentCount} of ${activeEmployeesCount} present`}
                    center={<><span className="font-serif text-[26px] leading-none text-ink"><CountUp value={attendanceRate} format={(n) => `${Math.round(n)}%`} /></span><span className="mt-1 text-[11px] text-ink-3">present</span></>} />
                  <dl className="w-full min-w-0 flex-1 space-y-2.5 text-sm">
                    {[
                      { k: 'Present', v: presentCount, c: null },
                      ...ringSegments.map((s) => ({ k: s.label, v: s.value, c: s.color })),
                      { k: 'Total active', v: activeEmployeesCount, c: null }
                    ].map((x) => (
                      <div key={x.k} className="flex items-center justify-between gap-3">
                        <dt className="flex min-w-0 items-center gap-2 text-ink-2">
                          <span className={cn('h-2 w-2 shrink-0 rounded-full', !x.c && 'border border-ink-4')} style={x.c ? { background: x.c } : undefined} aria-hidden="true" />
                          <span className="truncate">{x.k}</span>
                        </dt>
                        <dd className="font-medium tabular-nums text-ink">{x.v}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}
          </Card>

          {/* Workforce distribution — ring with % pills (Messages by Type) */}
          <Card as="section" className="shm-hover p-5 sm:p-6" aria-labelledby="ov-dist">
            <div className="flex items-start justify-between gap-3">
              <h2 id="ov-dist" className={cardTitle}>Workforce by role</h2>
              <span className="rounded-full border border-line px-2.5 py-0.5 text-xs text-ink-3">{totalEmployeesCount} people</span>
            </div>
            {errors.employees ? <ErrorState title="Couldn’t load employees" onRetry={refresh} className="py-4" />
              : initialLoad ? <Skeleton className="mt-5 h-40 w-full" />
              : roleTotal === 0 ? <EmptyState compact icon={PieChart} title="No employees yet" description="Role distribution appears once people are onboarded." />
              : (
                <div className="mt-5 flex flex-col items-center gap-5 sm:flex-row md:flex-col xl:flex-row">
                  <RingChart size={140} thickness={15} segments={roleRing} label={`Workforce by role, ${roleTotal} people`} />
                  <ul className="w-full min-w-0 flex-1 space-y-3 text-sm">
                    {roleRing.map((s) => (
                      <li key={s.key} className="flex items-center justify-between gap-3">
                        <span className="flex min-w-0 items-center gap-2 text-ink-2"><span className="h-2 w-2 shrink-0 rounded-full" style={{ background: s.color }} aria-hidden="true" /><span className="truncate">{s.label}</span></span>
                        <span className="flex items-center gap-2">
                          <span className={cn(pill, 'bg-subtle text-ink-3')}>{pct(s.value, roleTotal)}%</span>
                          <span className="w-6 text-right font-medium tabular-nums text-ink">{s.value}</span>
                        </span>
                      </li>
                    ))}
                    <li className="pt-1 text-right text-xs text-ink-4">{joinedThisMonth > 0 ? `+${joinedThisMonth} joined in ${monthName}` : `${activeEmployeesCount} active`}</li>
                  </ul>
                </div>
              )}
          </Card>

          {/* Attendance by day — columns with hatched absent caps (Messages by Month) */}
          <Card as="section" className="shm-hover p-5 sm:p-6 md:col-span-2" aria-labelledby="ov-trend">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 id="ov-trend" className={cardTitle}>Attendance by day</h2>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-2">
                  <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-brand-300" aria-hidden="true" />Present</span>
                  <span className="flex items-center gap-1.5"><span className="shm-hatch h-2 w-2 rounded-full" aria-hidden="true" />Absent</span>
                  {trendSummary && !errors.trend && <span className="text-ink-4">Avg {trendSummary.avg}% · best {trendSummary.best.short} {trendSummary.best.date}</span>}
                </div>
              </div>
              <Segmented size="sm" label="Trend range" value={range} onChange={setRange} options={RANGES.map((r) => ({ value: r, label: RANGE_LABELS[r] }))} />
            </div>
            <div className="mt-6">
              {errors.trend ? <ErrorState title="Couldn’t load the attendance trend" onRetry={refresh} />
                : initialLoad ? <Skeleton className="h-60 w-full" />
                : <ColumnChart data={columns} max={Math.max(1, trendHeadcount)} highlightKey={todayKey} height={230} valueLabel="Present" capLabel="Absent" caption="Present and absent employees per working day" />}
            </div>
          </Card>
        </div>

        {/* Feature column */}
        <div className="shm-stagger grid grid-cols-1 gap-5 md:grid-cols-2 xl:flex xl:flex-col">
          {/* Blue gradient feature card (Contacts) */}
          <section className="shm-sheen shm-hover relative flex min-h-[300px] flex-col overflow-hidden rounded-card bg-[linear-gradient(160deg,#4A9BE0_0%,#2585D6_45%,#1C6FB8_100%)] p-5 text-white shadow-[0_18px_36px_-18px_rgba(37,133,214,0.75)] sm:p-6 md:row-span-2 xl:flex-1" aria-labelledby="ov-head">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_60%_at_100%_0%,rgba(255,255,255,0.22),rgba(255,255,255,0)_60%)]" aria-hidden="true" />
            <div className="pointer-events-none absolute inset-x-0 top-[28%] h-40 overflow-hidden opacity-70" aria-hidden="true">
              <svg className="shm-waves h-full w-[200%]" viewBox="0 0 1200 160" preserveAspectRatio="none">
                {[0, 1, 2, 3].map((k) => (
                  <path key={k} d={`M0 ${50 + k * 24} C150 ${20 + k * 24} 450 ${80 + k * 24} 600 ${50 + k * 24} C750 ${20 + k * 24} 1050 ${80 + k * 24} 1200 ${50 + k * 24}`}
                    fill="none" stroke="rgba(255,255,255,0.10)" strokeWidth="1.2" />
                ))}
              </svg>
            </div>
            <div className="relative flex items-start justify-between gap-3">
              <h2 id="ov-head" className="text-base font-medium text-white/90">Workforce</h2>
              <Link to="/admin/employees" className="shm-arrow rounded-md p-1 text-white/70 transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-white" aria-label="Open employee directory"><ArrowRight size={16} /></Link>
            </div>
            <p className="relative mt-3 font-serif text-[34px] leading-none tabular-nums">{initialLoad ? '—' : <CountUp value={activeEmployeesCount} />}</p>
            <p className="relative mt-2 flex flex-wrap items-center gap-2 text-sm text-white/85">
              {joinedThisMonth} new in {monthName}
              <span className={cn(pill, 'bg-white/20 text-white')}><TrendingUp size={12} aria-hidden="true" />{totalEmployeesCount} total</span>
            </p>
            <div className="relative mt-auto pt-6">
              {errors.employees ? <p className="text-sm text-white/80">Headcount unavailable</p>
                : <MiniBars data={growth} height={150} label={`Active headcount at the end of each of the last 8 months, now ${activeEmployeesCount}`} />}
            </div>
          </section>

          {/* Payroll (Credits) */}
          <Card as="section" className="shm-hover p-5" aria-labelledby="ov-pay">
            <div className="flex items-start justify-between gap-3">
              <h2 id="ov-pay" className={cn(cardTitle, 'flex items-center gap-2')}><Wallet size={17} className="text-ink-3" aria-hidden="true" />Monthly payroll</h2>
              <span className="text-xs text-ink-4">{monthName}</span>
            </div>
            <div className="mt-3 flex items-center justify-between gap-3">
              <p className="flex min-w-0 items-baseline gap-2">
                <span className="font-serif text-[28px] leading-none tabular-nums text-ink">{errors.employees || initialLoad ? '—' : <CountUp value={monthlyGross} duration={1100} format={(n) => inr.format(n)} />}</span>
                <span className="truncate text-xs text-ink-4">gross</span>
              </p>
              <Link to="/admin/payroll" className="shm-arrow flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-900 text-white transition-colors hover:bg-brand-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500" aria-label="Open payroll"><ArrowRight size={16} aria-hidden="true" /></Link>
            </div>
            <div className="mt-4">
              <div className="flex h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${payrollSummary.processedCount} of ${payrollSummary.totalEmployees} payslips processed`}>
                <span className="rounded-full bg-cyan-500" style={{ width: `${processedPct}%` }} />
              </div>
              <div className="mt-2 flex justify-between text-xs text-ink-3">
                <span><strong className="font-semibold text-ink">{payrollSummary.processedCount}</strong> processed</span>
                <span><strong className="font-semibold text-ink">{Math.max(0, payrollSummary.totalEmployees - payrollSummary.processedCount)}</strong> pending</span>
              </div>
            </div>
          </Card>

          {/* Dark analytics card (Texts Sent) */}
          <section className="glass-dark shm-hover relative overflow-hidden rounded-card p-5 sm:p-6" aria-labelledby="ov-dark">
            <div className="pointer-events-none absolute -right-16 -top-20 h-48 w-48 rounded-full bg-[radial-gradient(closest-side,rgba(80,213,198,0.18),rgba(80,213,198,0))]" aria-hidden="true" />
            <div className="flex items-start justify-between gap-3">
              <h2 id="ov-dark" className="text-base font-medium text-white">Check-ins</h2>
              <span className="rounded-full border border-white/15 px-2.5 py-0.5 text-xs text-white/75">{RANGE_LABELS[range]}</span>
            </div>
            <p className="mt-3 font-serif text-[34px] leading-none tabular-nums text-white">{errors.attendance || initialLoad ? '—' : <CountUp value={presentCount} />}</p>
            <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-white/75">
              {lateCount} late today
              <span className={cn(pill, 'bg-white/10 text-white')}><TrendingUp size={12} aria-hidden="true" />{attendanceRate}%</span>
              {presentCount > 0 && <span className="text-xs text-white/50">{lateShare}% late</span>}
            </p>
            <div className="mt-4">
              {errors.trend ? <p className="text-sm text-white/70">Trend unavailable</p>
                : initialLoad ? <div className="h-[110px] animate-pulse rounded-xl bg-white/5" />
                : <LineArea dark values={rateLine} labels={lineLabels} max={100} height={110} label={`Attendance rate per working day over ${RANGE_LABELS[range]}`} caption="Attendance rate per working day (%)" />}
            </div>
          </section>
        </div>
      </section>

      {/* ================= KPI cards ================= */}
      <section aria-label="Key metrics" className="shm-stagger grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard featured to="/admin/employees" icon={Users} tone="brand" label="Total workforce" value={<CountUp value={totalEmployeesCount} />}
          delta={joinedThisMonth > 0 ? <Badge tone="info" icon={TrendingUp}>+{joinedThisMonth} this month</Badge> : <Badge tone="brand">{activeEmployeesCount} active</Badge>}
          hint={joinedThisMonth > 0 ? `${activeEmployeesCount} active` : 'No new joiners this month'}
          loading={initialLoad} error={errors.employees} />
        <StatCard featured to="/admin/attendance" icon={CheckCircle2} tone="cyan" label="Present today" value={<CountUp value={presentCount} />}
          delta={<Badge tone="info">{attendanceRate}%</Badge>} hint={`${onTimeCount} on time · ${lateCount} late`}
          loading={initialLoad} error={errors.attendance} />
        <StatCard featured to="/admin/requests" icon={Hourglass} tone={totalPendingApprovals > 0 ? 'warning' : 'cyan'} label="Pending approvals" value={<CountUp value={totalPendingApprovals} />}
          hint={totalPendingApprovals > 0 ? 'Awaiting your decision' : 'All caught up'}
          loading={initialLoad} error={queueErrors} />
        <StatCard featured to="/admin/payroll" icon={Wallet} tone="brand" label="Monthly payroll" value={<CountUp value={monthlyGross} duration={1100} format={(n) => inr.format(n)} />}
          delta={<Badge tone="neutral">{payrollSummary.processedCount}/{payrollSummary.totalEmployees} processed</Badge>} hint="Gross, active employees"
          loading={initialLoad} error={errors.employees} />
        <StatCard to="/admin/attendance" icon={UserX} tone={notCheckedInCount > 0 ? 'danger' : 'neutral'} label="Not checked in" value={<CountUp value={notCheckedInCount} />}
          hint={`${notInPct}% of active · excludes leave`} loading={initialLoad} error={errors.attendance || errors.employees} />
        <StatCard to="/admin/attendance" icon={Clock} tone={lateCount > 0 ? 'warning' : 'neutral'} label="Late arrivals" value={<CountUp value={lateCount} />}
          hint={presentCount > 0 ? `${lateShare}% of check-ins` : 'No check-ins yet'} loading={initialLoad} error={errors.attendance} />
        <StatCard to="/admin/requests?tab=leave" icon={CalendarOff} tone="cyan" label="On leave today" value={<CountUp value={onLeaveTodayCount} />}
          hint={`${upcomingLeaveCount} more in the next 7 days`} loading={initialLoad} error={errors.approvedLeaves} />
        <StatCard to="/admin/tasks" icon={ClipboardCheck} tone="brand" label="Active tasks" value={<CountUp value={taskStats.active} />}
          hint={`${taskStats.review} in review · ${taskStats.done} completed`} loading={initialLoad} error={errors.tasks} />
      </section>

      {/* ================= Approvals + recent activity ================= */}
      <section className="shm-stagger grid grid-cols-1 gap-5 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader
            icon={Inbox}
            title="Pending approvals"
            badge={totalPendingApprovals > 0 && <Badge tone="warning">{totalPendingApprovals} waiting</Badge>}
            actions={
              <Segmented size="sm" label="Filter requests" value={queueFilter} onChange={setQueueFilter}
                options={[
                  { value: 'all', label: 'All', count: totalPendingApprovals },
                  { value: 'leave', label: 'Leave', count: leaveRequests.length },
                  { value: 'attendance', label: 'Attendance', count: attendanceRequests.length },
                  ...(isAdmin ? [{ value: 'field', label: 'Field', count: fieldVisitRequests.length }] : [])
                ]} />
            }
          />
          {queueErrors && <ErrorState title="Some requests couldn’t be loaded" onRetry={refresh} className="py-4" />}
          <div className="min-h-[240px] flex-1">
            {initialLoad ? <SkeletonRows rows={4} className="p-5" />
              : visibleQueue.length === 0 ? (
                <EmptyState icon={CheckCircle2} title={queueFilter === 'all' ? 'You’re all caught up' : 'Nothing waiting here'}
                  description={queueFilter === 'all' ? 'New leave, attendance and field-visit requests will appear here.' : 'No pending requests of this type.'} />
              ) : (
                <ul key={queueFilter} className="shm-fade-swap divide-y divide-line">
                  {visibleQueue.map((q) => (
                    <li key={q.id}>
                      <Link to={`/admin/requests?tab=${q.tab}`} state={{ category: q.tab }} aria-label={`Review ${q.type} request from ${q.name || 'employee'}`}
                        className="group flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-subtle focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-500">
                        <PersonAvatar src={q.avatar} name={q.name} size="h-9 w-9" />
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="truncate text-sm font-semibold text-ink">{q.name || 'Employee'}</span>
                            {q.role && <span className="hidden truncate text-xs text-ink-3 sm:inline">· {q.role}</span>}
                          </div>
                          <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                            <Badge tone={queueTone[q.kind]} size="xs">{q.type}</Badge>
                            <span className="truncate text-[13px] text-ink-2">{q.detail}</span>
                          </div>
                          {q.reason && <p className="mt-1 line-clamp-1 text-xs text-ink-3">{q.reason}</p>}
                        </div>
                        <span className="hidden shrink-0 text-xs text-ink-3 sm:block">{q.created ? timeAgo(new Date(q.created), now) : ''}</span>
                        <span className="hidden shrink-0 sm:block"><span className="inline-flex h-8 items-center rounded-control bg-brand-500 px-3 text-xs font-semibold text-white" aria-hidden="true">Review</span></span>
                        <ChevronRight size={16} className="shrink-0 text-ink-4 sm:hidden" aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
          </div>
          <CardFooter>
            <span>{visibleQueue.length > 0 ? `Showing ${visibleQueue.length} of ${queueFilter === 'all' ? totalPendingApprovals : queue.filter((q) => q.kind === queueFilter).length} · newest first` : 'Nothing waiting for a decision'}</span>
            <FooterLink to="/admin/requests">All requests</FooterLink>
          </CardFooter>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader icon={Activity} title="Recent activity" description={`${presentCount} check-ins today · synced ${timeAgo(lastUpdated, now)}`}
            badge={<Badge tone={isConnected ? 'success' : 'neutral'} dot pulse={isConnected} size="xs">{isConnected ? 'Live' : 'Paused'}</Badge>} />
          <div className="flex-1">
            {initialLoad ? <SkeletonRows rows={5} className="p-5" />
              : activity.length === 0 ? <EmptyState icon={Activity} title="No activity yet today" description="Check-ins, requests and alerts appear here as they happen." />
              : (
                <ol className="relative px-5 py-4">
                  <span className="absolute bottom-6 left-[37px] top-6 w-px bg-line" aria-hidden="true" />
                  {activity.map((a) => (
                    <li key={a.id} className="relative">
                      <Link to={a.to} className="group flex items-start gap-3 rounded-lg py-2.5 pr-2 transition-colors hover:bg-subtle focus-visible:outline-2 focus-visible:outline-brand-500">
                        <span className={cn('relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ring-4 ring-white', ACT_TONE[a.tone])} aria-hidden="true">
                          {createElement(a.icon, { size: 15 })}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-ink">{a.title}</p>
                          <p className="truncate text-xs text-ink-3">{a.meta}</p>
                        </div>
                        <span className="shrink-0 pt-0.5 text-xs tabular-nums text-ink-3">{timeAgo(new Date(a.at), now)}</span>
                      </Link>
                    </li>
                  ))}
                </ol>
              )}
          </div>
          <CardFooter>
            <span>Latest 6</span>
            <FooterLink to="/admin/attendance">View attendance</FooterLink>
          </CardFooter>
        </Card>
      </section>

      {/* ================= Security · geofence & shifts · celebrations ================= */}
      <section className="shm-stagger grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="flex flex-col gap-5 lg:col-span-7">
        <Card>
          <CardHeader icon={BarChart3} title="Employee performance" description="Completed tasks per person" />
          {errors.tasks ? <ErrorState title="Couldn’t load tasks" onRetry={refresh} />
            : initialLoad ? <SkeletonRows rows={4} className="p-5" />
            : performers.length === 0 ? <EmptyState compact icon={ClipboardCheck} title="No tasks assigned yet" description="Completion per employee appears once tasks are assigned." />
            : (
              <ol className="space-y-3.5 px-5 py-4">
                {performers.map((p, i) => (
                  <li key={p.id} className="flex items-center gap-3">
                    <span className="w-4 shrink-0 text-xs font-medium tabular-nums text-ink-4">{i + 1}</span>
                    <PersonAvatar src={empById.get(p.id)?.avatar_url} name={p.name} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-3">
                        <span className="truncate text-sm font-medium text-ink">{p.name}</span>
                        <span className="shrink-0 text-xs tabular-nums text-ink-3"><strong className="font-semibold text-ink">{p.done}</strong> / {p.total} done</span>
                      </div>
                      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
                        <span className="block h-full rounded-full" style={{ width: `${Math.max(3, (p.done / maxDone) * 100)}%`, background: i === 0 ? CHART.blue : CHART.cyan }} />
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          <CardFooter>
            <span>{taskStats.done} completed · {taskStats.active} active</span>
            <FooterLink to="/admin/tasks">Task manager</FooterLink>
          </CardFooter>
        </Card>
        <Card>
          <CardHeader icon={openAlerts.length > 0 ? ShieldAlert : ShieldCheck} title="Security & compliance"
            badge={errors.security ? null : securitySummary.activeCount > 0 ? <Badge tone="danger" dot pulse>{securitySummary.activeCount} open</Badge> : <Badge tone="success" dot>All clear</Badge>} />
          <div className="flex-1">
            {errors.security ? <ErrorState title="Couldn’t load security alerts" onRetry={refresh} />
              : initialLoad ? <SkeletonRows rows={3} className="p-5" />
              : openAlerts.length === 0 ? <EmptyState icon={ShieldCheck} title="No open alerts" description="Device, face and location mismatches will show up here." />
              : (
                <ul className="divide-y divide-line">
                  {openAlerts.slice(0, 3).map((a) => (
                    <li key={a.id} className="flex items-start gap-3 px-5 py-4">
                      <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-danger-50 text-danger-600" aria-hidden="true"><AlertTriangle size={16} /></span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-3">
                          <p className="text-sm font-semibold text-ink">{humanize(a.event_type || 'Security event')}</p>
                          {a.created_at && <span className="shrink-0 text-xs text-ink-3">{timeAgo(new Date(a.created_at), now)}</span>}
                        </div>
                        <p className="mt-0.5 text-[13px] leading-5 text-ink-2">
                          {a.full_name || a.user_name || 'Unknown user'}{a.employee_id ? ` (${a.employee_id})` : ''}
                          {a.description || a.details || a.message ? ` — ${a.description || a.details || a.message}` : ''}
                        </p>
                        <Button variant="link" size="sm" to="/admin/security" className="mt-1.5 text-[13px]">Investigate</Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
          </div>
          <CardFooter>
            <span>{errors.security ? 'Status unavailable' : `${securitySummary.totalCount} alerts on record`}</span>
            <FooterLink to="/admin/security">Security console</FooterLink>
          </CardFooter>
        </Card>
        </div>

        <div className="flex flex-col gap-5 lg:col-span-5">
          <Card>
            <CardHeader icon={Radar} title="Geofence & shifts"
              badge={geo ? <Badge tone={Number(geo.is_active) ? 'success' : 'neutral'} dot>{Number(geo.is_active) ? 'Fence active' : 'Fence off'}</Badge> : null} />
            {errors.geo && errors.shifts ? <ErrorState title="Couldn’t load geofence and shifts" onRetry={refresh} />
              : initialLoad ? <SkeletonRows rows={3} className="p-5" />
              : (
                <dl className="divide-y divide-line">
                  <div className="flex items-center justify-between gap-4 px-5 py-3">
                    <dt className="min-w-0">
                      <span className="flex items-center gap-2 text-sm font-medium text-ink"><MapPin size={14} className="text-brand-500" aria-hidden="true" /> {geo?.name || 'Office geofence'}</span>
                      <span className="mt-0.5 block truncate text-xs text-ink-3">{errors.geo ? 'Configuration unavailable' : `Radius ${fence.radius || '—'} m`}</span>
                    </dt>
                    <dd className="text-right"><span className="block font-display text-base font-bold tabular-nums text-ink">{fence.inside}</span><span className="block text-xs text-ink-3">inside today</span></dd>
                  </div>
                  <div className="flex items-center justify-between gap-4 px-5 py-3">
                    <dt className="min-w-0">
                      <span className="block text-sm font-medium text-ink">Outside the perimeter</span>
                      <span className="mt-0.5 block truncate text-xs text-ink-3">Check-ins beyond the radius{fence.unknown > 0 ? ` · ${fence.unknown} without location` : ''}</span>
                    </dt>
                    <dd className="flex items-center gap-2"><span className="font-display text-base font-bold tabular-nums text-ink">{fence.outside}</span><Badge tone={fence.outside > 0 ? 'warning' : 'success'} size="xs">{fence.outside > 0 ? 'Review' : 'Healthy'}</Badge></dd>
                  </div>
                  <Link to="/admin/shifts" className="flex items-center justify-between gap-4 px-5 py-3 transition-colors hover:bg-subtle focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-500">
                    <dt className="min-w-0">
                      <span className="flex items-center gap-2 text-sm font-medium text-ink"><CalendarClock size={14} className="text-brand-500" aria-hidden="true" /> Active shifts</span>
                      <span className="mt-0.5 block text-xs text-ink-3">{errors.shifts ? 'Unavailable' : `${shifts.length} shift${shifts.length === 1 ? '' : 's'} configured`}</span>
                    </dt>
                    <dd className="flex items-center gap-1 font-display text-base font-bold tabular-nums text-ink">{errors.shifts ? '—' : activeShiftsCount}<ChevronRight size={15} className="text-ink-4" aria-hidden="true" /></dd>
                  </Link>
                </dl>
              )}
            <CardFooter>
              <span>Compliance <strong className="font-semibold text-ink">{fence.inside + fence.outside > 0 ? `${pct(fence.inside, fence.inside + fence.outside)}%` : '—'}</strong></span>
              <FooterLink to="/admin/geo">Geofence settings</FooterLink>
            </CardFooter>
          </Card>

          <Card>
            <CardHeader icon={Cake} title="Birthdays & anniversaries" description="Next 7 days" />
            {initialLoad ? <SkeletonRows rows={2} className="p-5" />
              : celebrations.length === 0 ? <EmptyState compact icon={PartyPopper} title="Nothing this week" description="Birthdays and work anniversaries show up here." />
              : (
                <ul className="divide-y divide-line">
                  {celebrations.map((c) => (
                    <li key={c.id} className="flex items-center gap-3 px-5 py-3">
                      <PersonAvatar src={c.avatar} name={c.name} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-ink">{c.name}</p>
                        <p className="truncate text-xs text-ink-3">{c.label} · {c.inDays === 0 ? 'Today' : c.inDays === 1 ? `Tomorrow, ${shortDate(c.date)}` : shortDate(c.date)}</p>
                      </div>
                      <Badge tone={c.inDays === 0 ? 'brand' : 'neutral'} size="xs" icon={c.kind === 'birthday' ? Cake : PartyPopper}>{c.inDays === 0 ? 'Today' : `in ${c.inDays}d`}</Badge>
                    </li>
                  ))}
                </ul>
              )}
          </Card>
        </div>
      </section>
    </div>
  );
}
