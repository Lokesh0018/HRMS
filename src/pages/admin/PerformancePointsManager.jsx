import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Award, Sparkles, TrendingUp, Users, AlertTriangle, Loader2, Star, Zap, Trophy,
  Search, CheckCircle2, CheckSquare, Calendar, Info, Crown, Target, Brain,
  Handshake, Lightbulb, UserCheck
} from 'lucide-react';
import { api } from '../../api/client';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import {
  PageHeader, Card, CardHeader, StatCard, Button, Badge, Callout, EmptyState, Skeleton,
  Table, THead, TH, TR, TD, Field, FIELD, Toolbar, SectionLabel, cn,
  Meter, TickMeter, CHART, notify
} from '../../components/ui';

/* ------------------------------------------------------------------ */
/* Presentation helpers                                                */
/* ------------------------------------------------------------------ */

// Chart palette = the shared CHART tokens (navy / royal / sky / light) + bright #0F77D2 (brand-400). No other hues.
const BRIGHT = '#0F77D2';
const C = {
  navy: CHART.charcoal,
  royal: CHART.blue,
  sky: CHART.cyan,
  light: CHART.light,
  bright: BRIGHT,
  grid: CHART.grey,
  axis: CHART.grey,
  label: CHART.ink3
};
const SERIES_PALETTE = [C.royal, C.navy, C.sky, C.bright, C.light];

const BADGE_ICONS = {
  'Deliverable Quality & Bug-Free Execution': Star,
  'Sprint Velocity & On-Time Completion': Zap,
  'Problem Solving & Architecture': Brain,
  'Peer Review & Team Collaboration': Handshake,
  'Process Initiative & Innovation': Lightbulb,
  'Milestone Target Accomplishment': Trophy
};

const MEDAL = {
  1: 'bg-brand-900 text-white',
  2: 'bg-brand-500 text-white',
  3: 'bg-brand-100 text-brand-700'
};

const ROLE_TONE = {
  Intern: 'neutral',
  Staff: 'brand'
};

function RankChip({ rank }) {
  return (
    <span
      className={cn('inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-semibold tabular-nums', MEDAL[rank] || 'bg-muted text-ink-3')}
      aria-label={`Rank ${rank}`}
    >
      {rank <= 3 ? <span>{rank}</span> : <span>#{rank}</span>}
    </span>
  );
}

function RoleChip({ role }) {
  return <Badge tone={ROLE_TONE[role] || 'neutral'} size="xs">{role}</Badge>;
}

const FILTER_CONTROL = 'h-8 w-auto text-[13px] max-sm:h-11';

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
      notify.success('Points awarded', `+${pts} points`);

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
      notify.error('Couldn’t award points', err.message);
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

  // Presentation only: map each series to a token-palette colour (stable by series order).
  const seriesColor = {};
  (graphData.employeeSeries || []).forEach((emp, idx) => {
    seriesColor[emp.id] = SERIES_PALETTE[idx % SERIES_PALETTE.length];
  });
  const colorFor = (id) => seriesColor[id] || C.light;

  return (
    <div className="flex flex-col gap-6">

      {/* ================= Page header ================= */}
      <PageHeader
        eyebrow="Merit and evaluation"
        title="Performance points"
        description="Track points over time, award points for tasks or achievements, and see how staff and interns rank for any period."
        actions={
          <Badge tone="neutral" icon={Users}>
            Roster size <span className="font-semibold tabular-nums text-ink">{employees.length} members</span>
          </Badge>
        }
      />

      {/* ================= Summary cards ================= */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Points summary">
        <StatCard icon={Users} tone="navy" label="Roster" value={employees.length} hint="Staff and interns eligible for points" loading={loading} />
        <StatCard icon={Sparkles} tone="brand" label="Points awarded" value={`${graphData.totalPeriodPointsAwarded} pts`} hint={`During ${periodTitle}`} loading={loading}
          chart={hasAnyPointsInPeriod ? (
            <TickMeter ticks={28} height={22} total={graphData.totalPeriodPointsAwarded} unit="pts" restLabel="Everyone else"
              segments={graphData.ranking.filter((e) => e.period_points > 0).slice(0, 3).map((e, i) => ({ label: e.full_name, value: e.period_points, color: [C.navy, C.royal, C.sky][i] }))}
              label={`Share of ${graphData.totalPeriodPointsAwarded} points earned by the top members`} />
          ) : null} />
        <StatCard icon={UserCheck} tone="success" label="Members earning" value={earnersCount} hint={`of ${graphData.ranking.length} ranked this period`} loading={loading}
          chart={graphData.ranking.length > 0 ? <Meter value={earnersCount} max={graphData.ranking.length} tone="success" label="Members earning points this period" /> : null} />
        <StatCard
          icon={Crown}
          tone="warning"
          label="Top performer"
          value={topRanked && topRanked.period_points > 0 ? `${topRanked.period_points} pts` : '0 pts'}
          hint={topRanked && topRanked.period_points > 0 ? topRanked.full_name : 'No points awarded yet'}
          chart={topRanked && topRanked.period_points > 0 && hasAnyPointsInPeriod ? <Meter value={topRanked.period_points} max={graphData.totalPeriodPointsAwarded} tone="navy" label="Top performer’s share of points this period" /> : null}
          loading={loading}
        />
      </section>

      {/* ================= Feedback ================= */}
      {feedback.text && (
        <Callout tone={feedback.type === 'error' ? 'danger' : 'success'} icon={feedback.type === 'error' ? AlertTriangle : CheckCircle2}>
          {feedback.text}
        </Callout>
      )}

      {/* ================= Trend chart + period rankings ================= */}
      <Card>
        <CardHeader
          icon={TrendingUp}
          title="Points trend"
          description="One line per employee across the selected period."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="ppm-period" className="sr-only">Period</label>
              <select
                id="ppm-period"
                value={selectedPeriod}
                onChange={(e) => setSelectedPeriod(e.target.value)}
                className={cn(FIELD.select, FILTER_CONTROL)}
              >
                <option value="today">Today</option>
                <option value="specific">Specific date</option>
                <option value="last_week">Last week (Mon - Sun)</option>
                <option value="last_month">Last month</option>
              </select>

              {selectedPeriod === 'specific' && (
                <div className="relative">
                  <label htmlFor="ppm-specific-date" className="sr-only">Date</label>
                  <Calendar size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3" aria-hidden="true" />
                  <input
                    id="ppm-specific-date"
                    type="date"
                    value={specificDate}
                    onChange={(e) => setSpecificDate(e.target.value)}
                    className={cn(FIELD.input, FILTER_CONTROL, 'cursor-pointer pl-8')}
                  />
                </div>
              )}

              <Badge tone="brand" icon={Sparkles} className="tabular-nums">
                {graphData.totalPeriodPointsAwarded} pts awarded
              </Badge>
            </div>
          }
        />

        {loading ? (
          <div className="space-y-4 p-4 sm:p-5" aria-busy="true">
            <span className="sr-only">Loading performance data…</span>
            <Skeleton className="h-[260px] rounded-lg" />
            <div className="flex flex-wrap gap-2">
              {[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-8 w-32 rounded-lg" />)}
            </div>
            <Skeleton className="h-40 rounded-lg" />
          </div>
        ) : employees.length === 0 ? (
          <EmptyState
            icon={Users}
            title="No active personnel found"
            description="Staff and interns will appear here once they are on the roster."
          />
        ) : (
          <div className="space-y-6 p-4 sm:p-5">

            {/* Plot area */}
            <div ref={plotContainerRef} className="relative w-full overflow-hidden">

              {/* Tooltip (boundary-aware, clamped) */}
              {hoveredPoint && (
                <div
                  ref={tooltipRef}
                  className={`pointer-events-none absolute z-30 max-w-[240px] space-y-1 rounded-lg bg-brand-900 px-3 py-2.5 text-xs text-white shadow-pop transition-opacity duration-100 ease-out ${tooltipPos.visible ? 'opacity-100' : 'opacity-0'}`}
                  style={{
                    left: `${tooltipPos.x}px`,
                    top: `${tooltipPos.y}px`,
                    transform: 'none'
                  }}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-white/40" style={{ backgroundColor: colorFor(hoveredPoint.employee.id) }}></span>
                    <strong className="truncate text-xs font-semibold">{hoveredPoint.employee.full_name}</strong>
                  </div>
                  <div className="truncate text-[11px] text-white/70">
                    ID: {hoveredPoint.employee.employee_id || 'Staff'} · {hoveredPoint.employee.role}
                  </div>
                  <div className="flex items-center justify-between gap-4 border-t border-white/15 pt-1 text-[11px]">
                    <span className="text-white/70">{hoveredPoint.timeLabel}:</span>
                    <strong className="font-semibold tabular-nums text-white">+{hoveredPoint.points} pts</strong>
                  </div>
                  <div className="text-[11px] text-white/70">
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
                          stroke={ratio === 0 ? C.axis : C.grid}
                          strokeWidth="1"
                          strokeDasharray={ratio === 0 ? undefined : '3 4'}
                        />
                        <text
                          x={PAD_LEFT - 8}
                          y={y + 4}
                          textAnchor="end"
                          fill={C.label}
                          className="text-[11px] tabular-nums"
                        >
                          {val}p
                        </text>
                      </g>
                    );
                  })}

                  {/* Time labels */}
                  {graphData.timeLabels.map((label, idx) => {
                    const pointsCount = graphData.timeLabels.length;
                    const x = PAD_LEFT + (idx / Math.max(1, pointsCount - 1)) * plotWidth;
                    return (
                      <g key={label + idx}>
                        <text
                          x={x}
                          y={PAD_TOP + plotHeight + 20}
                          textAnchor="middle"
                          fill={C.label}
                          className="text-[11px]"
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
                    const stroke = colorFor(emp.id);

                    return (
                      <g key={emp.id} className="transition-opacity duration-200">
                        <path
                          d={pathStr}
                          fill="none"
                          stroke={stroke}
                          strokeWidth={isHovered ? 3 : 2}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          opacity={isDimmed ? 0.15 : 1}
                          className="transition-opacity duration-200"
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
                              r={isDotActive ? 6 : isHovered ? 4.5 : 3.5}
                              fill={stroke}
                              stroke="#FFFFFF"
                              strokeWidth={isDotActive ? 2 : 1.5}
                              opacity={isDimmed ? 0.2 : 1}
                              className="cursor-pointer"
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
                <Callout tone="neutral" icon={Info} className="mt-3">
                  No performance points recorded for this period. Baseline 0 pt lines are shown above.
                </Callout>
              )}
            </div>

            {/* Legend */}
            <div className="space-y-2.5">
              <SectionLabel
                action={<span className="hidden text-xs text-ink-3 sm:inline">Hover a name to isolate its line; click to select for awarding</span>}
              >
                Legend ({graphData.employeeSeries.length} lines)
              </SectionLabel>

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
                      className={cn(
                        'inline-flex h-8 cursor-pointer select-none items-center gap-2 rounded-control border px-2.5 text-xs max-sm:h-10 transition-[background-color,border-color,opacity] duration-150',
                        'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500',
                        isHovered
                          ? 'border-brand-200 bg-brand-50 text-ink'
                          : isDimmed
                            ? 'border-line bg-surface text-ink-3 opacity-40'
                            : 'border-line bg-surface text-ink-2 hover:bg-subtle'
                      )}
                    >
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: colorFor(emp.id) }} aria-hidden="true"></span>
                      <span className="max-w-[130px] truncate font-medium">{emp.full_name}</span>
                      <span className={cn('rounded-full px-1.5 text-[11px] font-semibold tabular-nums', emp.period_points > 0 ? 'bg-success-50 text-success-700' : 'bg-muted text-ink-3')}>
                        {emp.period_points > 0 ? `+${emp.period_points}p` : '0p'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Period rankings */}
        {!loading && employees.length > 0 && (
          <div className="border-t border-line">
            <CardHeader
              icon={Trophy}
              titleAs="h3"
              title="Period standings"
              description={`Ranked by points earned during ${periodTitle} (highest to lowest).`}
              badge={<Badge tone="neutral" size="xs" className="tabular-nums">{graphData.ranking.length} ranked</Badge>}
            />

            {/* Desktop table */}
            <div className="hidden md:block">
              <Table scroll caption="Period standings">
                <THead>
                  <tr>
                    <TH className="w-16 text-center">Rank</TH>
                    <TH>Employee</TH>
                    <TH>Employee ID</TH>
                    <TH>Role</TH>
                    <TH numeric>Period points</TH>
                    <TH numeric>Lifetime points</TH>
                    <TH className="text-right">Action</TH>
                  </tr>
                </THead>
                <tbody>
                  {graphData.ranking.map((emp) => {
                    const isSelected = form.userId === emp.id;
                    const isTop3 = emp.rank <= 3;

                    return (
                      <TR
                        key={emp.id}
                        aria-selected={isSelected}
                        className={isSelected ? 'bg-brand-50/60 hover:bg-brand-50/60' : undefined}
                      >
                        <TD className="text-center">
                          <RankChip rank={emp.rank} />
                        </TD>

                        <TD>
                          <div className="flex items-center gap-2.5">
                            <span
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-50 text-xs font-semibold text-brand-600 ring-1 ring-inset ring-brand-100"
                              aria-hidden="true"
                            >
                              {emp.full_name?.charAt(0)}
                            </span>
                            <div className="min-w-0">
                              <span className={cn('flex max-w-[200px] items-center gap-1.5 truncate text-ink', isTop3 ? 'font-semibold' : 'font-medium')}>
                                <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: colorFor(emp.id) }} aria-hidden="true" />
                                <span className="truncate">{emp.full_name}</span>
                              </span>
                              <span className="block text-xs text-ink-3">{emp.designation || 'Staff'}</span>
                            </div>
                          </div>
                        </TD>

                        <TD className="font-mono text-xs text-ink-3">
                          {emp.employee_id || 'SHM-STA'}
                        </TD>

                        <TD>
                          <RoleChip role={emp.role} />
                        </TD>

                        <TD numeric>
                          <span className={cn('font-display text-sm font-semibold tabular-nums', emp.period_points > 0 ? 'text-success-700' : 'text-ink-3')}>
                            {emp.period_points > 0 ? `+${emp.period_points} pts` : '0 pts'}
                          </span>
                        </TD>

                        <TD numeric className="font-medium text-ink">
                          {emp.overall_points} pts
                        </TD>

                        <TD className="text-right">
                          <Button
                            variant={isSelected ? 'primary' : 'secondary'}
                            size="xs"
                            onClick={() => {
                              setForm(prev => ({ ...prev, userId: emp.id }));
                              document.getElementById('award-points-console')?.scrollIntoView({ behavior: 'smooth' });
                            }}
                            aria-label={`Select ${emp.full_name} for awarding`}
                          >
                            {isSelected ? 'Selected' : 'Select'}
                          </Button>
                        </TD>
                      </TR>
                    );
                  })}
                </tbody>
              </Table>
            </div>

            {/* Mobile list */}
            <ul className="divide-y divide-line md:hidden">
              {graphData.ranking.map((emp) => {
                const isSelected = form.userId === emp.id;
                return (
                  <li key={emp.id} className={cn('flex items-center gap-3 px-5 py-3', isSelected && 'bg-brand-50/60')}>
                    <RankChip rank={emp.rank} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: colorFor(emp.id) }} aria-hidden="true" />
                        <span className="truncate text-sm font-medium text-ink">{emp.full_name}</span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-ink-3">
                        <RoleChip role={emp.role} />
                        <span className="font-mono">{emp.employee_id || 'SHM-STA'}</span>
                        <span>· {emp.designation || 'Staff'}</span>
                      </div>
                      <div className="mt-1 text-xs text-ink-3">
                        <span className={cn('font-semibold tabular-nums', emp.period_points > 0 ? 'text-success-700' : 'text-ink-3')}>
                          {emp.period_points > 0 ? `+${emp.period_points} pts` : '0 pts'}
                        </span>
                        {' '}this period · <span className="font-semibold tabular-nums text-ink">{emp.overall_points} pts</span> lifetime
                      </div>
                    </div>
                    <Button
                      variant={isSelected ? 'primary' : 'secondary'}
                      size="sm"
                      className="max-sm:h-11"
                      onClick={() => {
                        setForm(prev => ({ ...prev, userId: emp.id }));
                        document.getElementById('award-points-console')?.scrollIntoView({ behavior: 'smooth' });
                      }}
                      aria-label={`Select ${emp.full_name} for awarding`}
                    >
                      {isSelected ? 'Selected' : 'Select'}
                    </Button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </Card>

      {/* ================= Award console + lifetime standings ================= */}
      <div id="award-points-console" className="grid scroll-mt-6 grid-cols-1 gap-6 lg:grid-cols-12">

        {/* Award form */}
        <Card className="lg:col-span-7">
          <CardHeader
            icon={Award}
            title="Award points"
            description="Link points to a task, or record a manual achievement."
            actions={
              <div role="radiogroup" aria-label="Award method" className="flex w-full items-center gap-0.5 rounded-control bg-muted p-0.5 sm:inline-flex sm:w-auto">
                <button
                  type="button"
                  role="radio"
                  aria-checked={awardMethod === 'task'}
                  onClick={() => setAwardMethod('task')}
                  className={cn(
                    'inline-flex h-11 flex-1 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-[6px] px-3 text-[13px] font-medium transition-colors duration-150 sm:h-8 sm:flex-none',
                    'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500',
                    awardMethod === 'task' ? 'bg-surface text-ink shadow-card' : 'text-ink-3 hover:text-ink'
                  )}
                >
                  <CheckSquare size={14} aria-hidden="true" />
                  Link to task
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={awardMethod === 'manual'}
                  onClick={() => setAwardMethod('manual')}
                  className={cn(
                    'inline-flex h-11 flex-1 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-[6px] px-3 text-[13px] font-medium transition-colors duration-150 sm:h-8 sm:flex-none',
                    'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500',
                    awardMethod === 'manual' ? 'bg-surface text-ink shadow-card' : 'text-ink-3 hover:text-ink'
                  )}
                >
                  <Sparkles size={14} aria-hidden="true" />
                  Manual entry
                </button>
              </div>
            }
          />

          <form onSubmit={handleEvaluationSubmit} className="flex flex-1 flex-col">
            <div className="flex-1 space-y-5 p-4 sm:p-5">

              {/* Employee */}
              <Field label="Employee or intern" required htmlFor="ppm-user">
                <select
                  id="ppm-user"
                  required
                  value={form.userId}
                  onChange={(e) => setForm({ ...form, userId: e.target.value })}
                  className={FIELD.select}
                >
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.full_name} ({emp.role} • {emp.designation || 'Staff'}) — Total: {emp.reward_points || 0} pts
                    </option>
                  ))}
                </select>
              </Field>

              {/* Task (link-to-task mode) */}
              {awardMethod === 'task' && (
                <div className="rounded-lg border border-line bg-subtle p-4">
                  <label htmlFor="ppm-task" className={FIELD.label}>Task to appraise <span className="ml-0.5 text-danger-600" aria-hidden="true">*</span></label>
                  {loadingTasks ? (
                    <div className="flex items-center gap-2" aria-busy="true">
                      <Loader2 size={14} className="animate-spin text-brand-500" aria-hidden="true" />
                      <Skeleton className="h-9 flex-1 rounded-control" />
                      <span className="sr-only">Loading assigned tasks…</span>
                    </div>
                  ) : employeeTasks.length === 0 ? (
                    <div className="flex items-start gap-2 rounded-control border border-line bg-surface px-3 py-2.5 text-[13px] leading-5 text-ink-3">
                      <Info size={14} className="mt-0.5 shrink-0 text-brand-500" aria-hidden="true" />
                      <span>No approved tasks are waiting for points for this employee. Switch to <strong className="font-semibold text-ink">Manual entry</strong> to award points directly.</span>
                    </div>
                  ) : (
                    <select
                      id="ppm-task"
                      value={form.taskId}
                      onChange={(e) => setForm({ ...form, taskId: e.target.value })}
                      className={FIELD.select}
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
              <Field label="Points to award" required htmlFor="ppm-points" hint={`Between 1 and ${MAX_POINTS_PER_AWARD} points per award.`}>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <input
                    id="ppm-points"
                    type="number"
                    min={1}
                    max={MAX_POINTS_PER_AWARD}
                    required
                    value={form.points}
                    onChange={(e) => setForm({ ...form, points: e.target.value })}
                    className={cn(FIELD.input, 'text-center font-display font-semibold tabular-nums sm:w-28')}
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
                          className={cn(
                            'inline-flex h-9 min-w-[44px] cursor-pointer items-center justify-center rounded-control border px-2.5 text-[13px] font-medium tabular-nums transition-colors duration-150',
                            'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500',
                            on
                              ? 'border-brand-500 bg-brand-500 text-white'
                              : 'border-line-strong bg-surface text-ink-2 hover:bg-subtle'
                          )}
                        >
                          +{p}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </Field>

              {/* Category / badge */}
              <fieldset>
                <legend className={FIELD.label}>Category <span className="ml-0.5 text-danger-600" aria-hidden="true">*</span></legend>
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
                        className={cn(
                          'flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-control border px-3 py-2 text-left transition-colors duration-150',
                          'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500',
                          on
                            ? 'border-brand-500 bg-brand-50 text-ink ring-1 ring-brand-500'
                            : 'border-line bg-surface text-ink-2 hover:bg-subtle'
                        )}
                      >
                        <span className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-md', on ? 'bg-brand-500 text-white' : 'bg-muted text-ink-3')}>
                          <Icon size={14} aria-hidden="true" />
                        </span>
                        <span className="truncate text-[13px] font-medium max-sm:whitespace-normal">{b.name}</span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              {/* Reason */}
              <div>
                <label htmlFor="ppm-reason" className={FIELD.label}>
                  {awardMethod === 'task' ? 'Appraisal note (optional)' : <>Achievement description <span className="ml-0.5 text-danger-600" aria-hidden="true">*</span></>}
                </label>
                <textarea
                  id="ppm-reason"
                  rows={3}
                  required={awardMethod === 'manual'}
                  value={form.reason}
                  onChange={(e) => setForm({ ...form, reason: e.target.value })}
                  placeholder={awardMethod === 'task' ? "Add review note or deliverable feedback..." : "Describe the achievement, milestone impact, or initiative..."}
                  className={cn(FIELD.textarea, 'resize-none')}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-subtle px-4 py-3 sm:px-5">
              <p className="text-[13px] text-ink-3">Points are added to the member's lifetime total.</p>
              <Button
                type="submit"
                icon={Sparkles}
                loading={submitting}
                disabled={submitting}
                className="w-full max-sm:h-11 sm:w-auto"
              >
                Award +{form.points} points
              </Button>
            </div>
          </form>
        </Card>

        {/* Lifetime standings */}
        <Card className="lg:col-span-5">
          <CardHeader
            icon={Target}
            title="Lifetime standings"
            description="Total points per member. Click to select."
            badge={<Badge tone="neutral" size="xs" className="tabular-nums">{employees.length} total</Badge>}
          />

          <Toolbar>
            <label htmlFor="ppm-search" className="sr-only">Search members</label>
            <div className="relative w-full">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3" size={14} aria-hidden="true" />
              <input
                id="ppm-search"
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search by name, role or ID..."
                className={cn(FIELD.input, 'pl-8')}
              />
            </div>
          </Toolbar>

          <div className="max-h-[560px] flex-1 divide-y divide-line overflow-y-auto">
            {filteredEmployees.map((emp) => {
              const pts = emp.reward_points || 0;
              const isSelected = form.userId === emp.id;

              return (
                <button
                  type="button"
                  key={emp.id}
                  aria-pressed={isSelected}
                  onClick={() => setForm({ ...form, userId: emp.id })}
                  className={cn(
                    'relative flex w-full cursor-pointer items-center justify-between gap-3 px-5 py-3 text-left transition-colors duration-100',
                    'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-500',
                    isSelected ? 'bg-brand-50/70' : 'hover:bg-subtle'
                  )}
                >
                  {isSelected && <span className="absolute inset-y-0 left-0 w-0.5 bg-brand-500" aria-hidden="true" />}
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-50 text-xs font-semibold text-brand-600 ring-1 ring-inset ring-brand-100" aria-hidden="true">
                      {emp.full_name?.charAt(0)}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-ink">{emp.full_name}</span>
                      <span className="block truncate text-xs text-ink-3">{emp.role} · {emp.designation || 'Staff'}</span>
                    </span>
                  </span>

                  <span className="shrink-0 font-display text-sm font-semibold tabular-nums text-ink">
                    {pts} <span className="text-xs font-medium text-ink-3">pts</span>
                  </span>
                </button>
              );
            })}
            {filteredEmployees.length === 0 && (
              <EmptyState
                compact
                icon={Search}
                title="No matching members"
                description="Try a different name, role or ID."
              />
            )}
          </div>
        </Card>

      </div>

    </div>
  );
}
