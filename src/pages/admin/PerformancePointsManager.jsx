import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Award, Sparkles, TrendingUp, Users, AlertTriangle, Loader2, Star, Zap, Trophy,
  Search, CheckCircle2, CheckSquare, Calendar, Info, Crown, Target, Brain,
  Handshake, Lightbulb, UserCheck
} from 'lucide-react';
import { api } from '../../api/client';
import { useRealtimeEvent } from '../../context/WebSocketContext';

/* ------------------------------------------------------------------ */
/* Presentation helpers                                                */
/* ------------------------------------------------------------------ */

const FIELD =
  'h-10 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 text-[13px] text-slate-900 outline-none placeholder:text-slate-400 focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15';

const LABEL = 'mb-1.5 block text-xs font-semibold text-slate-700';

const BADGE_ICONS = {
  'Deliverable Quality & Bug-Free Execution': Star,
  'Sprint Velocity & On-Time Completion': Zap,
  'Problem Solving & Architecture': Brain,
  'Peer Review & Team Collaboration': Handshake,
  'Process Initiative & Innovation': Lightbulb,
  'Milestone Target Accomplishment': Trophy
};

const MEDAL = {
  1: 'bg-amber-400 text-[#3B2A00]',
  2: 'bg-slate-300 text-slate-800',
  3: 'bg-orange-300 text-orange-950'
};

const ROLE_TONE = {
  Intern: 'border-sky-100 bg-sky-50 text-sky-700',
  Staff: 'border-blue-100 bg-blue-50 text-[#1A56B7]'
};

function RankChip({ rank }) {
  return (
    <span
      className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold tabular-nums ${MEDAL[rank] || 'bg-slate-100 text-slate-600'}`}
      aria-label={`Rank ${rank}`}
    >
      {rank <= 3 ? <span>{rank}</span> : <span>#{rank}</span>}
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

function StatCard({ icon, tone, label, value, note, loading }) {
  return (
    <div className="flex flex-col justify-between rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</span>
          {loading
            ? <span className="mt-1.5 block h-7 w-16 animate-pulse rounded-md bg-slate-100" />
            : <p className="mt-1 truncate font-display text-2xl font-bold tabular-nums text-[#0F172A]">{value}</p>}
        </div>
        <span className={`hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg border sm:flex ${tone}`}>
          {React.createElement(icon, { size: 19, 'aria-hidden': true })}
        </span>
      </div>
      <p className="mt-3 truncate border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">{note}</p>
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

export default function PerformancePointsManager() {

  const [employees, setEmployees] = useState([]);
  const [, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [searchTerm, setSearchTerm] = useState('');

  // Period Filter: 'today' (Default) | 'specific' | 'last_week' | 'last_month'
  const [selectedPeriod, setSelectedPeriod] = useState('today');
  const [specificDate, setSpecificDate] = useState(() => {
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    } catch {
      return new Date().toISOString().split('T')[0];
    }
  });

  // Line Graph State
  const [graphData, setGraphData] = useState({
    timeLabels: [],
    employeeSeries: [],
    ranking: [],
    totalPeriodPointsAwarded: 0,
    periodConfig: {}
  });

  // Highlighted Employee on Line Graph & Intelligent Boundary-Aware Tooltip State
  const [hoveredEmployeeId, setHoveredEmployeeId] = useState(null);
  const [hoveredPoint, setHoveredPoint] = useState(null); // { employee, timeLabel, points, pointX, pointY, circleRadius }
  const [tooltipPos, setTooltipPos] = useState({ x: 0, y: 0, visible: false, placement: 'above' });
  const plotContainerRef = useRef(null);
  const tooltipRef = useRef(null);

  // Intelligent Boundary-Aware Tooltip Positioning Effect
  useEffect(() => {
    if (!hoveredPoint || !plotContainerRef.current) {
      setTooltipPos(prev => ({ ...prev, visible: false }));
      return;
    }

    const updatePosition = () => {
      if (!plotContainerRef.current || !hoveredPoint) return;
      const containerRect = plotContainerRef.current.getBoundingClientRect();
      const tooltipEl = tooltipRef.current;

      const tooltipWidth = tooltipEl ? tooltipEl.offsetWidth : 210;
      const tooltipHeight = tooltipEl ? tooltipEl.offsetHeight : 110;

      const SAFE_PAD = 14;
      const GAP_Y = 12;

      const { pointX, pointY, circleRadius } = hoveredPoint;
      const containerWidth = containerRect.width;
      const containerHeight = containerRect.height;

      // 1. Vertical Positioning (Try above, flip below if insufficient space)
      let y;
      let placement = 'above';
      const spaceAbove = pointY - SAFE_PAD;

      if (spaceAbove >= tooltipHeight + GAP_Y) {
        y = pointY - GAP_Y - tooltipHeight;
        placement = 'above';
      } else {
        y = pointY + (circleRadius || 6) + GAP_Y;
        placement = 'below';
        if (y + tooltipHeight > containerHeight - SAFE_PAD) {
          y = Math.max(SAFE_PAD, containerHeight - SAFE_PAD - tooltipHeight);
        }
      }

      // 2. Horizontal Positioning (Center on point, clamp inside container bounds)
      let x = pointX - tooltipWidth / 2;

      // Clamp left
      if (x < SAFE_PAD) {
        x = SAFE_PAD;
      }
      // Clamp right
      if (x + tooltipWidth > containerWidth - SAFE_PAD) {
        x = Math.max(SAFE_PAD, containerWidth - SAFE_PAD - tooltipWidth);
      }

      setTooltipPos({ x, y, visible: true, placement });
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    return () => window.removeEventListener('resize', updatePosition);
  }, [hoveredPoint]);

  // Award Method Toggle: 'task' (Option A) | 'manual' (Option B)
  const [awardMethod, setAwardMethod] = useState('task');

  // Selected Employee Tasks for Option A
  const [employeeTasks, setEmployeeTasks] = useState([]);
  const [loadingTasks, setLoadingTasks] = useState(false);

  // Form State
  const [form, setForm] = useState({
    userId: '',
    taskId: '',
    points: 15,
    badgeName: 'Sprint Quality & Execution',
    reason: ''
  });

  const EVALUATION_BADGES = [
    { name: 'Deliverable Quality & Bug-Free Execution', icon: '🌟' },
    { name: 'Sprint Velocity & On-Time Completion', icon: '⚡' },
    { name: 'Problem Solving & Architecture', icon: '🧠' },
    { name: 'Peer Review & Team Collaboration', icon: '🤝' },
    { name: 'Process Initiative & Innovation', icon: '💡' },
    { name: 'Milestone Target Accomplishment', icon: '🏆' }
  ];

  const POINT_PRESETS = [5, 10, 15, 20, 25, 30, 50];
  const MAX_POINTS_PER_AWARD = 1000; // mirrors server/routes/rewards.js

  useEffect(() => {
    fetchPerformanceData();
  }, [selectedPeriod, specificDate]);

  // Real-Time WebSocket Listener for Instant Performance Points Updates
  useRealtimeEvent('rewards:updated', () => {
    fetchPerformanceData();
  });

  // Fetch tasks when selected user changes
  useEffect(() => {
    if (form.userId) {
      fetchUserTasks(form.userId);
    }
  }, [form.userId]);

  const fetchPerformanceData = async () => {
    setLoading(true);
    try {
      let endpoint = `/rewards/admin/all?period=${selectedPeriod}`;
      if (selectedPeriod === 'specific' && specificDate) {
        endpoint += `&date=${specificDate}`;
      }

      const res = await api.get(endpoint);
      const empList = res.employees || [];
      setEmployees(empList);
      setHistory(res.history || []);

      setGraphData({
        timeLabels: res.timeLabels || [],
        employeeSeries: res.employeeSeries || [],
        ranking: res.ranking || [],
        totalPeriodPointsAwarded: res.totalPeriodPointsAwarded || 0,
        periodConfig: res.periodConfig || {}
      });

      if (empList.length > 0 && !form.userId) {
        setForm(prev => ({ ...prev, userId: empList[0].id }));
      }
    } catch (err) {
      console.error('Error fetching performance data:', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchUserTasks = async (userId) => {
    setLoadingTasks(true);
    try {
      // Only approved tasks that haven't been awarded yet; the admin picks one explicitly
      const res = await api.get(`/rewards/awardable-tasks?userId=${encodeURIComponent(userId)}`);
      const list = res.tasks || [];
      setEmployeeTasks(list);
      setForm(prev => ({ ...prev, taskId: '' }));
    } catch (err) {
      console.error('Error fetching employee tasks:', err);
      setEmployeeTasks([]);
    } finally {
      setLoadingTasks(false);
    }
  };

  const showFeedback = (type, text) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback({ type: '', text: '' }), 5000);
  };

  const handleEvaluationSubmit = async (e) => {
    e.preventDefault();
    if (!form.userId) {
      showFeedback('error', 'Please select an employee.');
      return;
    }

    if (awardMethod === 'task' && !form.taskId) {
      showFeedback('error', 'Please select a task for this employee, or switch to Manual Performance Entry.');
      return;
    }

    const pts = Number(form.points);
    if (!Number.isInteger(pts) || pts <= 0) {
      showFeedback('error', 'Please enter a valid positive point score.');
      return;
    }
    if (pts > MAX_POINTS_PER_AWARD) {
      showFeedback('error', `A single award cannot exceed ${MAX_POINTS_PER_AWARD} points.`);
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        userId: form.userId,
        points: pts,
        badgeName: form.badgeName,
        reason: form.reason.trim(),
        taskId: awardMethod === 'task' && form.taskId ? form.taskId : null
      };

      const res = await api.post('/rewards/award', payload);
      showFeedback('success', res.message || 'Performance points awarded successfully!');

      setForm(prev => ({
        ...prev,
        reason: '',
        points: 15,
        taskId: ''
      }));
      // The awarded task is no longer awardable
      if (payload.taskId) {
        setEmployeeTasks(prev => prev.filter(t => String(t.id) !== String(payload.taskId)));
      }

      // Refresh data to update real-time graph and ranking
      fetchPerformanceData();
    } catch (err) {
      showFeedback('error', err.message || 'Failed to record performance points');
    } finally {
      setSubmitting(false);
    }
  };

  const filteredEmployees = useMemo(() => {
    return employees.filter(e => {
      const term = searchTerm.toLowerCase();
      return (
        e.full_name?.toLowerCase().includes(term) ||
        e.role?.toLowerCase().includes(term) ||
        e.employee_id?.toLowerCase().includes(term)
      );
    });
  }, [employees, searchTerm]);

  // Graph Dimensions & Layout
  const SVG_WIDTH = 800;
  const SVG_HEIGHT = 280;
  const PAD_LEFT = 55;
  const PAD_RIGHT = 30;
  const PAD_TOP = 25;
  const PAD_BOTTOM = 40;

  const plotWidth = SVG_WIDTH - PAD_LEFT - PAD_RIGHT;
  const plotHeight = SVG_HEIGHT - PAD_TOP - PAD_BOTTOM;

  // Max Y value calculation
  const maxYValue = useMemo(() => {
    let max = 0;
    (graphData.employeeSeries || []).forEach(emp => {
      (emp.data || []).forEach(val => {
        if (val > max) max = val;
      });
      if (emp.period_points > max) max = emp.period_points;
    });
    if (max === 0) return 30;
    // Round up to nice number
    const step = max > 100 ? 50 : max > 40 ? 20 : 10;
    return Math.ceil(max / step) * step;
  }, [graphData.employeeSeries]);

  // Generate SVG Path for an Employee's Series
  const getEmployeePath = (data) => {
    if (!data || data.length === 0) return '';
    const pointsCount = data.length;

    const coords = data.map((val, idx) => {
      const x = PAD_LEFT + (idx / Math.max(1, pointsCount - 1)) * plotWidth;
      const y = PAD_TOP + plotHeight - (val / maxYValue) * plotHeight;
      return { x, y };
    });

    if (coords.length === 1) {
      return `M ${coords[0].x} ${coords[0].y} L ${coords[0].x + plotWidth} ${coords[0].y}`;
    }

    // Generate smooth line path
    let path = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
    for (let i = 0; i < coords.length - 1; i++) {
      const p0 = coords[i];
      const p1 = coords[i + 1];
      const cpX = (p0.x + p1.x) / 2;
      path += ` C ${cpX.toFixed(1)} ${p0.y.toFixed(1)}, ${cpX.toFixed(1)} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
    }
    return path;
  };

  const hasAnyPointsInPeriod = graphData.totalPeriodPointsAwarded > 0;


  const topRanked = graphData.ranking[0];
  const earnersCount = graphData.ranking.filter((e) => e.period_points > 0).length;
  const periodTitle = graphData.periodConfig?.title || 'the selected period';

  return (
    <div className="mx-auto flex w-full max-w-[1480px] flex-col gap-6 pb-8">

      {/* ================= Banner ================= */}
      <section className="relative overflow-hidden rounded-2xl border border-[#1E3A6E] p-6 text-white shadow-sm" style={{ background: 'linear-gradient(90deg, #07152F 0%, #0B1B3A 50%, #102A5A 100%)' }}>
        <div className="pointer-events-none absolute -right-16 -top-24 h-96 w-96 rounded-full bg-[#246BDE]/20 blur-3xl" aria-hidden="true" />
        <div className="pointer-events-none absolute -bottom-20 right-1/3 h-64 w-64 rounded-full bg-indigo-500/10 blur-2xl" aria-hidden="true" />

        <div className="relative z-10 flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
          <div className="max-w-2xl space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-blue-200">
              <TrendingUp size={12} className="text-blue-300" aria-hidden="true" />
              Merit and evaluation
            </div>
            <h1 className="font-display text-[26px] font-extrabold leading-tight sm:text-[30px]">Performance points</h1>
            <p className="text-xs text-slate-300 lg:text-sm">
              Track points over time, award points for tasks or achievements, and see how staff and interns rank for any period.
            </p>
          </div>

          <div className="flex shrink-0 flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/10 px-3.5 py-2 text-xs">
              <Users size={15} className="text-blue-200" aria-hidden="true" />
              <span className="text-slate-300">Roster size</span>
              <span className="font-display text-sm font-bold tabular-nums text-white">{employees.length} members</span>
            </div>
          </div>
        </div>
      </section>

      {/* ================= Summary cards ================= */}
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4 lg:gap-5" aria-label="Points summary">
        <StatCard icon={Users} tone="bg-blue-50 text-[#246BDE] border-blue-100" label="Roster" value={employees.length} note="Staff and interns eligible for points" loading={loading} />
        <StatCard icon={Sparkles} tone="bg-emerald-50 text-emerald-600 border-emerald-100" label="Points awarded" value={`${graphData.totalPeriodPointsAwarded} pts`} note={`During ${periodTitle}`} loading={loading} />
        <StatCard icon={UserCheck} tone="bg-indigo-50 text-indigo-600 border-indigo-100" label="Members earning" value={earnersCount} note={`of ${graphData.ranking.length} ranked this period`} loading={loading} />
        <StatCard
          icon={Crown}
          tone="bg-amber-50 text-amber-600 border-amber-100"
          label="Top performer"
          value={topRanked && topRanked.period_points > 0 ? `${topRanked.period_points} pts` : '0 pts'}
          note={topRanked && topRanked.period_points > 0 ? topRanked.full_name : 'No points awarded yet'}
          loading={loading}
        />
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

      {/* ================= Trend chart + period rankings ================= */}
      <section className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <CardHeader
          icon={TrendingUp}
          title="Points trend"
          subtitle="One colour-coded line per employee across the selected period."
        >
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="ppm-period" className="sr-only">Period</label>
            <select
              id="ppm-period"
              value={selectedPeriod}
              onChange={(e) => setSelectedPeriod(e.target.value)}
              className="h-9 cursor-pointer rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 text-xs font-medium text-slate-900 outline-none focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15"
            >
              <option value="today">Today</option>
              <option value="specific">Specific date</option>
              <option value="last_week">Last week (Mon - Sun)</option>
              <option value="last_month">Last month</option>
            </select>

            {selectedPeriod === 'specific' && (
              <div className="relative">
                <label htmlFor="ppm-specific-date" className="sr-only">Date</label>
                <Calendar size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                <input
                  id="ppm-specific-date"
                  type="date"
                  value={specificDate}
                  onChange={(e) => setSpecificDate(e.target.value)}
                  className="h-9 cursor-pointer rounded-lg border border-slate-200 bg-[#F8FAFC] pl-8 pr-3 text-xs font-medium text-slate-900 outline-none focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15"
                />
              </div>
            )}

            <span className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-blue-100 bg-blue-50 px-3 text-xs font-semibold tabular-nums text-[#1A56B7]">
              <Sparkles size={13} aria-hidden="true" />
              {graphData.totalPeriodPointsAwarded} pts awarded
            </span>
          </div>
        </CardHeader>

        {loading ? (
          <div className="space-y-4 p-5 sm:p-6" aria-busy="true">
            <span className="sr-only">Loading performance data…</span>
            <div className="h-[260px] animate-pulse rounded-lg bg-slate-100" />
            <div className="flex flex-wrap gap-2">
              {[0, 1, 2, 3, 4].map((i) => <div key={i} className="h-8 w-32 animate-pulse rounded-lg bg-slate-100" />)}
            </div>
            <div className="h-40 animate-pulse rounded-lg bg-slate-100" />
          </div>
        ) : employees.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-full border border-blue-100 bg-blue-50 text-[#246BDE]">
              <Users size={20} aria-hidden="true" />
            </span>
            <p className="mt-3 text-sm font-semibold text-[#0F172A]">No active personnel found</p>
            <p className="mt-1 text-xs text-slate-500">Staff and interns will appear here once they are on the roster.</p>
          </div>
        ) : (
          <div className="space-y-5 p-5 sm:p-6">

            {/* Plot area */}
            <div ref={plotContainerRef} className="relative w-full overflow-hidden rounded-lg border border-slate-100 bg-[#F8FAFC] p-3 sm:p-5">

              {/* Tooltip (boundary-aware, clamped) */}
              {hoveredPoint && (
                <div
                  ref={tooltipRef}
                  className={`pointer-events-none absolute z-30 max-w-[240px] space-y-1 rounded-lg border border-[#1E3A6E] bg-[#0B1B3A] p-3 text-xs text-white shadow-[0_12px_32px_-12px_rgba(7,21,47,0.6)] transition-opacity duration-100 ease-out ${tooltipPos.visible ? 'opacity-100' : 'opacity-0'}`}
                  style={{
                    left: `${tooltipPos.x}px`,
                    top: `${tooltipPos.y}px`,
                    transform: 'none'
                  }}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: hoveredPoint.employee.color }}></span>
                    <strong className="truncate text-xs font-semibold">{hoveredPoint.employee.full_name}</strong>
                  </div>
                  <div className="truncate text-[10.5px] text-slate-300">
                    ID: {hoveredPoint.employee.employee_id || 'Staff'} · {hoveredPoint.employee.role}
                  </div>
                  <div className="flex items-center justify-between gap-4 border-t border-white/10 pt-1 text-[11px]">
                    <span className="text-slate-300">{hoveredPoint.timeLabel}:</span>
                    <strong className="font-semibold tabular-nums text-emerald-300">+{hoveredPoint.points} pts</strong>
                  </div>
                  <div className="text-[10.5px] text-slate-300">
                    Lifetime: <strong className="font-semibold tabular-nums text-white">{hoveredPoint.employee.overall_points} pts</strong>
                  </div>
                </div>
              )}

              <div className="w-full overflow-x-auto">
                <svg
                  viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
                  className="h-auto w-full min-w-[550px] select-none overflow-visible"
                  role="img"
                  aria-label={`Points trend for ${graphData.employeeSeries.length} employees`}
                  onMouseLeave={() => {
                    setHoveredPoint(null);
                    setHoveredEmployeeId(null);
                    setTooltipPos(prev => ({ ...prev, visible: false }));
                  }}
                >
                  {/* Horizontal grid lines */}
                  {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                    const y = PAD_TOP + plotHeight - ratio * plotHeight;
                    const val = Math.round(ratio * maxYValue);
                    return (
                      <g key={ratio}>
                        <line
                          x1={PAD_LEFT}
                          y1={y}
                          x2={PAD_LEFT + plotWidth}
                          y2={y}
                          stroke="#CBD5E1"
                          strokeDasharray="4 4"
                          strokeWidth="1"
                          opacity="0.8"
                        />
                        <text
                          x={PAD_LEFT - 8}
                          y={y + 4}
                          textAnchor="end"
                          className="fill-slate-500 text-[10px] font-medium tabular-nums"
                        >
                          {val}p
                        </text>
                      </g>
                    );
                  })}

                  {/* Vertical time ticks */}
                  {graphData.timeLabels.map((label, idx) => {
                    const pointsCount = graphData.timeLabels.length;
                    const x = PAD_LEFT + (idx / Math.max(1, pointsCount - 1)) * plotWidth;
                    return (
                      <g key={label + idx}>
                        <line
                          x1={x}
                          y1={PAD_TOP}
                          x2={x}
                          y2={PAD_TOP + plotHeight}
                          stroke="#E2E8F0"
                          strokeWidth="1"
                          opacity="0.9"
                        />
                        <text
                          x={x}
                          y={PAD_TOP + plotHeight + 20}
                          textAnchor="middle"
                          className="fill-slate-500 text-[10px] font-medium"
                        >
                          {label}
                        </text>
                      </g>
                    );
                  })}

                  {/* Employee lines */}
                  {graphData.employeeSeries.map((emp) => {
                    const pathStr = getEmployeePath(emp.data);
                    const isHovered = hoveredEmployeeId === emp.id;
                    const isDimmed = hoveredEmployeeId !== null && hoveredEmployeeId !== emp.id;
                    const pointsCount = (emp.data || []).length;

                    return (
                      <g key={emp.id} className="transition-opacity duration-200">
                        {isHovered && (
                          <path
                            d={pathStr}
                            fill="none"
                            stroke={emp.color}
                            strokeWidth="8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            opacity="0.2"
                          />
                        )}

                        <path
                          d={pathStr}
                          fill="none"
                          stroke={emp.color}
                          strokeWidth={isHovered ? 4 : 2.5}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          opacity={isDimmed ? 0.2 : 0.95}
                          className="transition-all duration-200"
                        />

                        {(emp.data || []).map((pts, ptIdx) => {
                          const x = PAD_LEFT + (ptIdx / Math.max(1, pointsCount - 1)) * plotWidth;
                          const y = PAD_TOP + plotHeight - (pts / maxYValue) * plotHeight;
                          const isDotActive = isHovered && hoveredPoint?.timeLabel === graphData.timeLabels[ptIdx];

                          return (
                            <circle
                              key={ptIdx}
                              cx={x}
                              cy={y}
                              r={isDotActive ? 7 : isHovered ? 5 : 3.5}
                              fill={emp.color}
                              stroke="#FFFFFF"
                              strokeWidth={isDotActive ? 2.5 : 1.5}
                              opacity={isDimmed ? 0.25 : 1}
                              className="cursor-pointer transition-all duration-150"
                              onMouseEnter={(e) => {
                                const circleRect = e.currentTarget.getBoundingClientRect();
                                const containerRect = plotContainerRef.current?.getBoundingClientRect();
                                if (containerRect) {
                                  const pointX = circleRect.left + circleRect.width / 2 - containerRect.left;
                                  const pointY = circleRect.top + circleRect.height / 2 - containerRect.top;
                                  setHoveredEmployeeId(emp.id);
                                  setHoveredPoint({
                                    employee: emp,
                                    timeLabel: graphData.timeLabels[ptIdx],
                                    points: pts,
                                    pointX,
                                    pointY,
                                    circleRadius: circleRect.width / 2
                                  });
                                }
                              }}
                            />
                          );
                        })}
                      </g>
                    );
                  })}
                </svg>
              </div>

              {!hasAnyPointsInPeriod && (
                <div role="status" className="mt-3 flex items-center justify-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-center text-xs font-medium text-amber-800">
                  <Info size={14} className="shrink-0 text-amber-600" aria-hidden="true" />
                  <span>No performance points recorded for this period. Baseline 0 pt lines are shown above.</span>
                </div>
              )}
            </div>

            {/* Legend */}
            <div className="space-y-2">
              <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Legend ({graphData.employeeSeries.length} lines)
                </span>
                <span className="text-[11px] text-slate-400">
                  Hover a name to isolate its line; click to select for awarding
                </span>
              </div>

              <div className="flex max-h-36 flex-wrap gap-2 overflow-y-auto p-0.5">
                {graphData.employeeSeries.map((emp) => {
                  const isHovered = hoveredEmployeeId === emp.id;
                  const isDimmed = hoveredEmployeeId !== null && hoveredEmployeeId !== emp.id;

                  return (
                    <button
                      type="button"
                      key={emp.id}
                      onMouseEnter={() => setHoveredEmployeeId(emp.id)}
                      onMouseLeave={() => setHoveredEmployeeId(null)}
                      onClick={() => setForm(prev => ({ ...prev, userId: emp.id }))}
                      className={`inline-flex h-8 cursor-pointer select-none items-center gap-2 rounded-lg border px-2.5 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-[#246BDE] ${isHovered
                        ? 'border-[#246BDE] bg-blue-50 text-[#0B1B3A]'
                        : isDimmed
                          ? 'border-slate-200 bg-white text-slate-600 opacity-40'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                    >
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: emp.color }} aria-hidden="true"></span>
                      <span className="max-w-[130px] truncate font-medium">{emp.full_name}</span>
                      <span className={`rounded-md px-1.5 text-[10.5px] font-semibold tabular-nums ${emp.period_points > 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                        {emp.period_points > 0 ? `+${emp.period_points}p` : '0p'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Period rankings */}
            <div className="space-y-3 border-t border-slate-100 pt-5">
              <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                <div className="flex items-start gap-2.5">
                  <Trophy size={18} className="mt-0.5 shrink-0 text-amber-500" aria-hidden="true" />
                  <div>
                    <h3 className="font-display text-[15px] font-bold text-[#0B1B3A]">Period standings</h3>
                    <p className="text-xs text-slate-500">
                      Ranked by points earned during {periodTitle} (highest to lowest).
                    </p>
                  </div>
                </div>
                <span className="self-start rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold tabular-nums text-slate-600 sm:self-auto">
                  {graphData.ranking.length} ranked
                </span>
              </div>

              {/* Desktop table */}
              <div className="hidden overflow-hidden rounded-lg border border-slate-200 md:block">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      <th scope="col" className="w-16 px-4 py-3 text-center">Rank</th>
                      <th scope="col" className="px-4 py-3">Employee</th>
                      <th scope="col" className="px-4 py-3">Employee ID</th>
                      <th scope="col" className="px-4 py-3">Role</th>
                      <th scope="col" className="px-4 py-3 text-right">Period points</th>
                      <th scope="col" className="px-4 py-3 text-right">Lifetime points</th>
                      <th scope="col" className="px-4 py-3 text-center">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {graphData.ranking.map((emp) => {
                      const isSelected = form.userId === emp.id;
                      const isTop3 = emp.rank <= 3;

                      return (
                        <tr
                          key={emp.id}
                          aria-selected={isSelected}
                          className={`transition-colors ${isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50/70'}`}
                        >
                          <td className="px-4 py-3 text-center">
                            <RankChip rank={emp.rank} />
                          </td>

                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2.5">
                              <span
                                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white ring-1 ring-slate-200"
                                style={{ backgroundColor: emp.color }}
                                aria-hidden="true"
                              >
                                {emp.full_name?.charAt(0)}
                              </span>
                              <div className="min-w-0">
                                <span className={`block max-w-[180px] truncate text-[13px] text-[#0F172A] ${isTop3 ? 'font-semibold' : 'font-medium'}`}>{emp.full_name}</span>
                                <span className="block text-[11px] text-slate-500">{emp.designation || 'Staff'}</span>
                              </div>
                            </div>
                          </td>

                          <td className="px-4 py-3 font-mono text-[11.5px] text-slate-600">
                            {emp.employee_id || 'SHM-STA'}
                          </td>

                          <td className="px-4 py-3">
                            <RoleChip role={emp.role} />
                          </td>

                          <td className="px-4 py-3 text-right">
                            <span className={`font-display text-sm font-bold tabular-nums ${emp.period_points > 0 ? 'text-emerald-700' : 'text-slate-400'}`}>
                              {emp.period_points > 0 ? `+${emp.period_points} pts` : '0 pts'}
                            </span>
                          </td>

                          <td className="px-4 py-3 text-right font-semibold tabular-nums text-[#0F172A]">
                            {emp.overall_points} pts
                          </td>

                          <td className="px-4 py-3 text-center">
                            <button
                              type="button"
                              onClick={() => {
                                setForm(prev => ({ ...prev, userId: emp.id }));
                                document.getElementById('award-points-console')?.scrollIntoView({ behavior: 'smooth' });
                              }}
                              aria-label={`Select ${emp.full_name} for awarding`}
                              className={`inline-flex h-8 cursor-pointer items-center rounded-lg border px-3 text-[11.5px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-[#246BDE] ${isSelected ? 'border-[#246BDE] bg-[#246BDE] text-white hover:bg-[#1A56B7]' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}
                            >
                              {isSelected ? 'Selected' : 'Select'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile list */}
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 md:hidden">
                {graphData.ranking.map((emp) => {
                  const isSelected = form.userId === emp.id;
                  return (
                    <li key={emp.id} className={`flex items-center gap-3 px-3 py-3 ${isSelected ? 'bg-blue-50/70' : ''}`}>
                      <RankChip rank={emp.rank} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: emp.color }} aria-hidden="true" />
                          <span className="truncate text-[13px] font-semibold text-[#0F172A]">{emp.full_name}</span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                          <RoleChip role={emp.role} />
                          <span className="font-mono">{emp.employee_id || 'SHM-STA'}</span>
                          <span>· {emp.designation || 'Staff'}</span>
                        </div>
                        <div className="mt-1 text-[11px] text-slate-500">
                          <span className={`font-semibold tabular-nums ${emp.period_points > 0 ? 'text-emerald-700' : 'text-slate-400'}`}>
                            {emp.period_points > 0 ? `+${emp.period_points} pts` : '0 pts'}
                          </span>
                          {' '}this period · <span className="font-semibold tabular-nums text-[#0F172A]">{emp.overall_points} pts</span> lifetime
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setForm(prev => ({ ...prev, userId: emp.id }));
                          document.getElementById('award-points-console')?.scrollIntoView({ behavior: 'smooth' });
                        }}
                        aria-label={`Select ${emp.full_name} for awarding`}
                        className={`inline-flex h-9 shrink-0 cursor-pointer items-center rounded-lg border px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-[#246BDE] ${isSelected ? 'border-[#246BDE] bg-[#246BDE] text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}
                      >
                        {isSelected ? 'Selected' : 'Select'}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>

          </div>
        )}
      </section>

      {/* ================= Award console + lifetime standings ================= */}
      <div id="award-points-console" className="grid scroll-mt-6 grid-cols-1 gap-6 lg:grid-cols-12">

        {/* Award form */}
        <section className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-7">
          <CardHeader icon={Award} title="Award points" subtitle="Link points to a task, or record a manual achievement.">
            <div role="radiogroup" aria-label="Award method" className="inline-flex w-full rounded-lg bg-slate-100 p-0.5 text-xs sm:w-auto">
              <button
                type="button"
                role="radio"
                aria-checked={awardMethod === 'task'}
                onClick={() => setAwardMethod('task')}
                className={`inline-flex h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md px-3 transition-colors focus-visible:outline-2 focus-visible:outline-[#246BDE] sm:flex-none ${awardMethod === 'task' ? 'bg-white font-semibold text-[#246BDE] shadow-[0_1px_2px_rgba(15,23,42,0.08)]' : 'font-medium text-slate-600 hover:text-slate-900'}`}
              >
                <CheckSquare size={13} aria-hidden="true" />
                Link to task
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={awardMethod === 'manual'}
                onClick={() => setAwardMethod('manual')}
                className={`inline-flex h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md px-3 transition-colors focus-visible:outline-2 focus-visible:outline-[#246BDE] sm:flex-none ${awardMethod === 'manual' ? 'bg-white font-semibold text-[#246BDE] shadow-[0_1px_2px_rgba(15,23,42,0.08)]' : 'font-medium text-slate-600 hover:text-slate-900'}`}
              >
                <Sparkles size={13} aria-hidden="true" />
                Manual entry
              </button>
            </div>
          </CardHeader>

          <form onSubmit={handleEvaluationSubmit} className="space-y-5 px-5 py-5 sm:px-6">

            {/* Employee */}
            <div>
              <label htmlFor="ppm-user" className={LABEL}>Employee or intern <span className="text-rose-600">*</span></label>
              <select
                id="ppm-user"
                required
                value={form.userId}
                onChange={(e) => setForm({ ...form, userId: e.target.value })}
                className={`${FIELD} cursor-pointer`}
              >
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.full_name} ({emp.role} • {emp.designation || 'Staff'}) — Total: {emp.reward_points || 0} pts
                  </option>
                ))}
              </select>
            </div>

            {/* Task (link-to-task mode) */}
            {awardMethod === 'task' && (
              <div className="rounded-lg border border-blue-100 bg-blue-50/60 p-4">
                <label htmlFor="ppm-task" className={LABEL}>Task to appraise <span className="text-rose-600">*</span></label>
                {loadingTasks ? (
                  <div className="flex items-center gap-2" aria-busy="true">
                    <Loader2 size={14} className="animate-spin text-[#246BDE]" aria-hidden="true" />
                    <div className="h-10 flex-1 animate-pulse rounded-lg bg-white/80" />
                    <span className="sr-only">Loading assigned tasks…</span>
                  </div>
                ) : employeeTasks.length === 0 ? (
                  <div className="flex items-start gap-2 rounded-lg border border-blue-100 bg-white px-3 py-2.5 text-xs text-slate-600">
                    <Info size={14} className="mt-0.5 shrink-0 text-[#246BDE]" aria-hidden="true" />
                    <span>No approved tasks are waiting for points for this employee. Switch to <strong className="font-semibold text-[#0F172A]">Manual entry</strong> to award points directly.</span>
                  </div>
                ) : (
                  <select
                    id="ppm-task"
                    value={form.taskId}
                    onChange={(e) => setForm({ ...form, taskId: e.target.value })}
                    className="h-10 w-full cursor-pointer rounded-lg border border-blue-200 bg-white px-3 text-[13px] text-slate-900 outline-none focus:border-[#246BDE] focus:ring-2 focus:ring-[#246BDE]/15"
                  >
                    <option value="" disabled>Select an approved task…</option>
                    {employeeTasks.map(t => (
                      <option key={t.id} value={t.id}>
                        {t.title} (Status: {t.status} • Priority: {t.priority})
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}

            {/* Points */}
            <div>
              <label htmlFor="ppm-points" className={LABEL}>Points to award <span className="text-rose-600">*</span></label>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <input
                  id="ppm-points"
                  type="number"
                  min={1}
                  max={MAX_POINTS_PER_AWARD}
                  required
                  value={form.points}
                  onChange={(e) => setForm({ ...form, points: e.target.value })}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 text-center font-display text-sm font-bold tabular-nums text-slate-900 outline-none focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15 sm:w-28"
                />
                <div className="flex flex-1 flex-wrap gap-1.5" role="group" aria-label="Point presets">
                  {POINT_PRESETS.map((p) => {
                    const on = parseInt(form.points) === p;
                    return (
                      <button
                        key={p}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setForm({ ...form, points: p })}
                        className={`inline-flex h-9 min-w-[44px] cursor-pointer items-center justify-center rounded-lg border px-2.5 text-xs font-semibold tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-[#246BDE] ${on
                          ? 'border-[#246BDE] bg-[#246BDE] text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                      >
                        +{p}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Category / badge */}
            <fieldset>
              <legend className={LABEL}>Category <span className="text-rose-600">*</span></legend>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {EVALUATION_BADGES.map((b) => {
                  const on = form.badgeName === b.name;
                  const Icon = BADGE_ICONS[b.name] || Award;
                  return (
                    <button
                      key={b.name}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setForm({ ...form, badgeName: b.name })}
                      className={`flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-[#246BDE] ${on
                        ? 'border-[#246BDE] bg-blue-50 text-[#0B1B3A] ring-1 ring-[#246BDE]'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                    >
                      <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${on ? 'bg-[#246BDE] text-white' : 'bg-slate-100 text-slate-500'}`}>
                        <Icon size={14} aria-hidden="true" />
                      </span>
                      <span className="truncate text-xs font-medium">{b.name}</span>
                    </button>
                  );
                })}
              </div>
            </fieldset>

            {/* Reason */}
            <div>
              <label htmlFor="ppm-reason" className={LABEL}>
                {awardMethod === 'task' ? 'Appraisal note (optional)' : <>Achievement description <span className="text-rose-600">*</span></>}
              </label>
              <textarea
                id="ppm-reason"
                rows={3}
                required={awardMethod === 'manual'}
                value={form.reason}
                onChange={(e) => setForm({ ...form, reason: e.target.value })}
                placeholder={awardMethod === 'task' ? "Add review note or deliverable feedback..." : "Describe the achievement, milestone impact, or initiative..."}
                className="w-full resize-none rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2.5 text-[13px] text-slate-900 outline-none placeholder:text-slate-400 focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#246BDE] px-4 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#1A56B7] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#246BDE] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Sparkles size={16} aria-hidden="true" />}
              <span>Award +{form.points} points</span>
            </button>
          </form>
        </section>

        {/* Lifetime standings */}
        <section className="flex flex-col overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-5">
          <CardHeader icon={Target} title="Lifetime standings" subtitle="Total points per member. Click to select.">
            <span className="self-start rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold tabular-nums text-slate-600 sm:self-auto">{employees.length} total</span>
          </CardHeader>

          <div className="px-5 pt-4 sm:px-6">
            <label htmlFor="ppm-search" className="sr-only">Search members</label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={14} aria-hidden="true" />
              <input
                id="ppm-search"
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search by name, role or ID..."
                className="h-9 w-full rounded-lg border border-slate-200 bg-[#F8FAFC] pl-8 pr-3 text-xs text-slate-900 outline-none placeholder:text-slate-400 focus:border-[#246BDE] focus:bg-white focus:ring-2 focus:ring-[#246BDE]/15"
              />
            </div>
          </div>

          <div className="max-h-[520px] flex-1 space-y-1.5 overflow-y-auto px-5 py-4 sm:px-6">
            {filteredEmployees.map((emp) => {
              const pts = emp.reward_points || 0;
              const isSelected = form.userId === emp.id;

              return (
                <button
                  type="button"
                  key={emp.id}
                  aria-pressed={isSelected}
                  onClick={() => setForm({ ...form, userId: emp.id })}
                  className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-[#246BDE] ${isSelected
                    ? 'border-[#246BDE] bg-blue-50/70 ring-1 ring-[#246BDE]'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-50 text-xs font-semibold text-[#1A56B7] ring-1 ring-slate-200" aria-hidden="true">
                      {emp.full_name?.charAt(0)}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-semibold text-[#0F172A]">{emp.full_name}</span>
                      <span className="block truncate text-[11px] text-slate-500">{emp.role} · {emp.designation || 'Staff'}</span>
                    </span>
                  </span>

                  <span className="shrink-0 font-display text-sm font-bold tabular-nums text-[#0B1B3A]">
                    {pts} <span className="text-[11px] font-semibold text-slate-400">pts</span>
                  </span>
                </button>
              );
            })}
            {filteredEmployees.length === 0 && (
              <div className="flex flex-col items-center justify-center py-10 text-center">
                <span className="flex h-11 w-11 items-center justify-center rounded-full border border-blue-100 bg-blue-50 text-[#246BDE]">
                  <Search size={18} aria-hidden="true" />
                </span>
                <p className="mt-3 text-sm font-semibold text-[#0F172A]">No matching members</p>
                <p className="mt-1 text-xs text-slate-500">Try a different name, role or ID.</p>
              </div>
            )}
          </div>
        </section>

      </div>

    </div>
  );
}
