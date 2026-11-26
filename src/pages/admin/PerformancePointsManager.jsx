import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Award, Sparkles, TrendingUp, Users, Plus, CheckCircle,
  AlertTriangle, Loader2, Star, Zap, Shield, Trophy,
  ArrowUpRight, Clock, Search, Target, ChevronRight, Activity,
  CheckCircle2, FileText, CheckSquare, Layers, Calendar,
  Filter, Eye, Info, RefreshCw, BarChart2
} from 'lucide-react';
import { api } from '../../api/client';
import { useTheme } from '../../context/ThemeContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';

export default function PerformancePointsManager() {
  const { themeConfig } = useTheme();

  const [employees, setEmployees] = useState([]);
  const [history, setHistory] = useState([]);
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
      const res = await api.get(`/tasks/all?employeeId=${userId}`);
      const list = res.tasks || [];
      setEmployeeTasks(list);
      if (list.length > 0) {
        setForm(prev => ({ ...prev, taskId: String(list[0].id) }));
      } else {
        setForm(prev => ({ ...prev, taskId: '' }));
      }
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

    if (awardMethod === 'task' && !form.taskId && employeeTasks.length > 0) {
      showFeedback('error', 'Please select a task for this employee, or switch to Manual Performance Entry.');
      return;
    }

    const pts = parseInt(form.points);
    if (!pts || pts <= 0) {
      showFeedback('error', 'Please enter a valid positive point score.');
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
        points: 15
      }));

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

  return (
    <div className="space-y-8 animate-in fade-in duration-500 max-w-7xl mx-auto pb-12">

      {/* Header */}
      <div className="vibrant-glass-card p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-80 h-80 bg-gradient-to-bl from-cyan-400/15 via-blue-500/10 to-transparent rounded-full blur-3xl pointer-events-none"></div>

        <div className="relative z-10">
          <div className="flex items-center gap-2 mb-1.5">
            <div className="p-2 rounded-2xl shadow-xs" style={{ backgroundColor: themeConfig.light, color: themeConfig.primary }}>
              <TrendingUp size={20} />
            </div>
            <span className="text-xs font-black uppercase tracking-widest" style={{ color: themeConfig.primary }}>
              Workforce Merit & Evaluation Analytics
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-950 tracking-tight">
            Performance Points Manager
          </h1>
          <p className="text-slate-500 text-xs sm:text-sm mt-1 font-medium">
            Monitor real-time performance line graphs, evaluate task achievements, and inspect employee merit rankings across customizable periods.
          </p>
        </div>

        <div className="flex items-center gap-3 relative z-10">
          <div className="px-4 py-2.5 bg-white/90 rounded-2xl border border-sky-200 text-center shadow-xs">
            <span className="text-[10px] font-black text-sky-600 uppercase tracking-wider block">Roster Size</span>
            <span className="text-lg font-black text-slate-950 font-mono">{employees.length} Members</span>
          </div>
        </div>
      </div>

      {feedback.text && (
        <div className={`p-4 rounded-3xl text-xs sm:text-sm font-bold flex items-center gap-2.5 shadow-sm animate-in fade-in ${feedback.type === 'error' ? 'bg-red-50 text-red-700 border border-red-200' : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
          }`}>
          {feedback.type === 'error' ? <AlertTriangle size={18} className="shrink-0 text-red-600" /> : <CheckCircle2 size={18} className="shrink-0 text-emerald-600" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 1. PROFESSIONAL MULTI-EMPLOYEE PERFORMANCE LINE GRAPH & FILTER DROPDOWN   */}
      {/* ========================================================================= */}
      <div className="vibrant-glass-card p-6 sm:p-8 space-y-6 relative overflow-hidden border border-slate-200/90 shadow-xl">

        {/* Graph Header: Title & Period Filter Dropdown */}
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 pb-4 border-b border-slate-100/90">
          <div>
            <div className="flex items-center gap-2">
              <TrendingUp size={20} style={{ color: themeConfig.primary }} />
              <h2 className="text-lg font-black text-slate-950 tracking-tight">
                Employee Performance Points Trajectory
              </h2>

            </div>
            <p className="text-xs text-slate-500 mt-1 font-medium">
              Individual color-coded performance progression lines for each employee across the selected timeframe.
            </p>
          </div>

          {/* Period Filter Dropdown & Specific Date Picker */}
          <div className="flex flex-wrap items-center gap-2.5 self-start md:self-auto">

            {/* Filter Dropdown */}
            <div className="flex items-center gap-2 bg-white px-3 py-2 rounded-2xl border border-slate-200 shadow-xs">
              <Filter size={14} className="text-slate-500" />
              <span className="text-xs font-bold text-slate-600">Period:</span>
              <select
                value={selectedPeriod}
                onChange={(e) => setSelectedPeriod(e.target.value)}
                className="bg-transparent border-0 font-black text-xs text-slate-900 focus:outline-none cursor-pointer pr-2"
              >
                <option value="today">1. Today</option>
                <option value="specific">2. Specific Date</option>
                <option value="last_week">3. Last Week (Mon - Sat)</option>
                <option value="last_month">4. Last One Month</option>
              </select>
            </div>

            {/* Specific Date Picker (Visible when 'specific' selected) */}
            {selectedPeriod === 'specific' && (
              <div className="flex items-center gap-2 bg-white px-3 py-2 rounded-2xl border border-sky-300 shadow-xs animate-in fade-in">
                <Calendar size={14} className="text-sky-600" />
                <input
                  type="date"
                  value={specificDate}
                  onChange={(e) => setSpecificDate(e.target.value)}
                  className="bg-transparent border-0 font-black text-xs text-slate-900 focus:outline-none cursor-pointer"
                />
              </div>
            )}

            {/* Total Period Points Summary Pill */}
            <div className="px-3.5 py-2 rounded-2xl bg-slate-950 text-white font-mono text-xs font-black shadow-xs flex items-center gap-1.5">
              <Sparkles size={13} className="text-cyan-400" />
              <span>{graphData.totalPeriodPointsAwarded} pts Awarded</span>
            </div>

          </div>
        </div>

        {/* Interactive Responsive SVG Line Graph Container */}
        {loading ? (
          <div className="py-24 text-center text-slate-400 font-bold">
            <Loader2 size={28} className="animate-spin mx-auto mb-3 text-sky-600" />
            <span>Generating real-time performance line trajectories...</span>
          </div>
        ) : employees.length === 0 ? (
          <div className="py-16 text-center text-slate-400 font-bold">
            No active personnel found.
          </div>
        ) : (
          <div className="space-y-4">

            {/* SVG Plot Arena */}
            <div ref={plotContainerRef} className="w-full bg-slate-950 rounded-3xl p-4 sm:p-6 shadow-2xl border border-slate-800 relative overflow-hidden">

              {/* Tooltip Floating Card (Intelligent Boundary-Aware & Clamped) */}
              {hoveredPoint && (
                <div
                  ref={tooltipRef}
                  className={`absolute z-30 pointer-events-none p-3 rounded-2xl bg-slate-900/95 text-white border border-slate-700 shadow-2xl backdrop-blur-md space-y-1 text-xs transition-all duration-100 ease-out max-w-[240px] ${
                    tooltipPos.visible ? 'opacity-100 scale-100' : 'opacity-0 scale-95'
                  }`}
                  style={{
                    left: `${tooltipPos.x}px`,
                    top: `${tooltipPos.y}px`,
                    transform: 'none'
                  }}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: hoveredPoint.employee.color }}></span>
                    <strong className="text-xs font-black truncate">{hoveredPoint.employee.full_name}</strong>
                  </div>
                  <div className="text-[10px] text-slate-400 font-mono truncate">
                    ID: {hoveredPoint.employee.employee_id || 'Staff'} • {hoveredPoint.employee.role}
                  </div>
                  <div className="pt-1 border-t border-slate-800 flex items-center justify-between gap-4 font-mono text-[11px]">
                    <span className="text-slate-400">{hoveredPoint.timeLabel}:</span>
                    <strong className="text-cyan-300 font-black">+{hoveredPoint.points} pts</strong>
                  </div>
                  <div className="text-[10px] font-mono text-slate-400">
                    Lifetime: <strong className="text-white">{hoveredPoint.employee.overall_points} pts</strong>
                  </div>
                </div>
              )}

              <div className="w-full overflow-x-auto">
                <svg
                  viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
                  className="w-full h-auto min-w-[550px] overflow-visible select-none"
                  onMouseLeave={() => {
                    setHoveredPoint(null);
                    setHoveredEmployeeId(null);
                    setTooltipPos(prev => ({ ...prev, visible: false }));
                  }}
                >
                  {/* Background Grid Lines (Horizontal) */}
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
                          stroke="#334155"
                          strokeDasharray="4 4"
                          strokeWidth="1"
                          opacity="0.4"
                        />
                        <text
                          x={PAD_LEFT - 8}
                          y={y + 4}
                          textAnchor="end"
                          className="font-mono text-[10px] fill-slate-500 font-bold"
                        >
                          {val}p
                        </text>
                      </g>
                    );
                  })}

                  {/* Vertical Time Label Tick Lines */}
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
                          stroke="#1e293b"
                          strokeWidth="1"
                          opacity="0.5"
                        />
                        <text
                          x={x}
                          y={PAD_TOP + plotHeight + 20}
                          textAnchor="middle"
                          className="font-mono text-[10px] fill-slate-400 font-bold"
                        >
                          {label}
                        </text>
                      </g>
                    );
                  })}

                  {/* Employee Line Graphs */}
                  {graphData.employeeSeries.map((emp) => {
                    const pathStr = getEmployeePath(emp.data);
                    const isHovered = hoveredEmployeeId === emp.id;
                    const isDimmed = hoveredEmployeeId !== null && hoveredEmployeeId !== emp.id;
                    const pointsCount = (emp.data || []).length;

                    return (
                      <g key={emp.id} className="transition-opacity duration-200">
                        {/* Glow outline behind highlighted path */}
                        {isHovered && (
                          <path
                            d={pathStr}
                            fill="none"
                            stroke={emp.color}
                            strokeWidth="8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            opacity="0.3"
                          />
                        )}

                        {/* Main Colored Path */}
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

                        {/* Interactive Circles on Path Checkpoints */}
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
                              stroke="#0f172a"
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

              {/* Zero-points overlay notification if empty */}
              {!hasAnyPointsInPeriod && (
                <div className="mt-2 py-3 px-4 rounded-2xl bg-slate-900/90 border border-slate-800 text-center text-xs text-slate-400 font-medium flex items-center justify-center gap-2">
                  <Info size={14} className="text-amber-400" />
                  <span>No performance points recorded for this period. Baseline 0pt trajectories displayed above.</span>
                </div>
              )}

            </div>

            {/* Interactive Graph Legend (Scrollable / Wrapping) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-slate-500 uppercase tracking-wider text-[10px]">
                  Employee Trajectory Legend ({graphData.employeeSeries.length} Lines)
                </span>
                <span className="text-[11px] text-slate-400 italic">
                  Hover over an employee name to isolate their line graph
                </span>
              </div>

              <div className="flex flex-wrap gap-2 max-h-36 overflow-y-auto p-1 pr-2">
                {graphData.employeeSeries.map((emp) => {
                  const isHovered = hoveredEmployeeId === emp.id;
                  const isDimmed = hoveredEmployeeId !== null && hoveredEmployeeId !== emp.id;

                  return (
                    <div
                      key={emp.id}
                      onMouseEnter={() => setHoveredEmployeeId(emp.id)}
                      onMouseLeave={() => setHoveredEmployeeId(null)}
                      onClick={() => setForm(prev => ({ ...prev, userId: emp.id }))}
                      className={`px-3 py-1.5 rounded-2xl border transition-all cursor-pointer flex items-center gap-2 text-xs select-none ${isHovered
                          ? 'bg-slate-950 text-white border-slate-800 shadow-md scale-102 ring-2'
                          : isDimmed
                            ? 'opacity-40 bg-white/60 border-slate-200 text-slate-600'
                            : 'bg-white border-slate-200 text-slate-800 hover:border-slate-300 shadow-2xs'
                        }`}
                      style={{ ringColor: isHovered ? emp.color : undefined }}
                    >
                      <span
                        className="w-3 h-3 rounded-full shrink-0 ring-2 ring-white/20 shadow-xs"
                        style={{ backgroundColor: emp.color }}
                      ></span>
                      <span className="font-bold truncate max-w-[130px]">{emp.full_name}</span>
                      <span className={`font-mono font-black text-[11px] px-1.5 py-0.2 rounded-md ${emp.period_points > 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-500'
                        }`}>
                        {emp.period_points > 0 ? `+${emp.period_points}p` : '0p'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* ========================================================================= */}
            {/* EMPLOYEE RANKINGS LIST UNDER THE GRAPH (SORTED BY PERIOD POINTS)          */}
            {/* ========================================================================= */}
            <div className="pt-4 border-t border-slate-100 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-black text-slate-950 flex items-center gap-2">
                    <Trophy size={18} className="text-amber-500" />
                    <span>Period Performance Standings & Rankings</span>
                  </h3>
                  <p className="text-xs text-slate-500 font-medium">
                    Ranked by total points accrued during {graphData.periodConfig?.title || 'the selected period'} (Highest to Lowest).
                  </p>
                </div>

                <span className="text-xs font-mono font-bold text-slate-500 self-start sm:self-auto">
                  {graphData.ranking.length} Ranked Personnel
                </span>
              </div>

              {/* Ranking Table / Cards */}
              <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-xs">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50/90 border-b border-slate-200 text-slate-500 font-black uppercase text-[10px] tracking-wider">
                      <th className="py-3 px-4 w-16 text-center">Rank</th>
                      <th className="py-3 px-4">Employee</th>
                      <th className="py-3 px-4">Employee ID</th>
                      <th className="py-3 px-4">Role</th>
                      <th className="py-3 px-4 text-right">Period Points</th>
                      <th className="py-3 px-4 text-right">Lifetime Points</th>
                      <th className="py-3 px-4 text-center">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {graphData.ranking.map((emp) => {
                      const isSelected = form.userId === emp.id;
                      const isTop3 = emp.rank <= 3;

                      return (
                        <tr
                          key={emp.id}
                          className={`hover:bg-sky-50/50 transition-colors ${isSelected ? 'bg-sky-50/80 font-bold' : ''
                            }`}
                        >
                          {/* Rank */}
                          <td className="py-3 px-4 text-center font-black">
                            {emp.rank === 1 ? (
                              <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-amber-400 text-amber-950 font-black shadow-xs">
                                🥇
                              </span>
                            ) : emp.rank === 2 ? (
                              <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-slate-300 text-slate-900 font-black shadow-xs">
                                🥈
                              </span>
                            ) : emp.rank === 3 ? (
                              <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-amber-700 text-white font-black shadow-xs">
                                🥉
                              </span>
                            ) : (
                              <span className="font-mono text-slate-500">#{emp.rank}</span>
                            )}
                          </td>

                          {/* Employee Name & Avatar */}
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2.5">
                              <div
                                className="w-8 h-8 rounded-xl flex items-center justify-center font-black text-xs text-white shrink-0 shadow-xs"
                                style={{ backgroundColor: emp.color }}
                              >
                                {emp.full_name?.charAt(0)}
                              </div>
                              <div>
                                <strong className="text-slate-900 block truncate max-w-[160px]">{emp.full_name}</strong>
                                <span className="text-[10px] text-slate-400 block">{emp.designation || 'Staff'}</span>
                              </div>
                            </div>
                          </td>

                          {/* Employee ID */}
                          <td className="py-3 px-4 font-mono font-bold text-slate-600">
                            {emp.employee_id || 'SHM-STA'}
                          </td>

                          {/* Role */}
                          <td className="py-3 px-4">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${emp.role === 'Intern' ? 'bg-purple-100 text-purple-800' : 'bg-blue-100 text-blue-800'
                              }`}>
                              {emp.role}
                            </span>
                          </td>

                          {/* Period Points */}
                          <td className="py-3 px-4 text-right">
                            <span className={`font-mono font-black text-sm ${emp.period_points > 0 ? 'text-emerald-700' : 'text-slate-400'
                              }`}>
                              {emp.period_points > 0 ? `+${emp.period_points} pts` : '0 pts'}
                            </span>
                          </td>

                          {/* Lifetime Overall Points */}
                          <td className="py-3 px-4 text-right font-mono font-bold text-slate-900">
                            {emp.overall_points} pts
                          </td>

                          {/* Award Points Action */}
                          <td className="py-3 px-4 text-center">
                            <button
                              type="button"
                              onClick={() => {
                                setForm(prev => ({ ...prev, userId: emp.id }));
                                document.getElementById('award-points-console')?.scrollIntoView({ behavior: 'smooth' });
                              }}
                              className="px-2.5 py-1 rounded-xl text-[11px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-800 transition-colors cursor-pointer"
                            >
                              Select
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

          </div>
        )}

      </div>

      {/* ========================================================================= */}
      {/* 2. AWARD PERFORMANCE POINTS CONSOLE (TASK VS MANUAL) */}
      {/* ========================================================================= */}
      <div id="award-points-console" className="grid grid-cols-1 lg:grid-cols-12 gap-8">

        {/* Award Entry Console (7 Cols) */}
        <div className="lg:col-span-7 vibrant-glass-card p-6 sm:p-8 space-y-6">

          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <Award size={18} style={{ color: themeConfig.primary }} />
              <h2 className="text-base font-bold text-slate-950">Award Performance Points</h2>
            </div>

            {/* Option A vs Option B Toggle */}
            <div className="flex bg-slate-100 p-1 rounded-2xl border border-slate-200">
              <button
                type="button"
                onClick={() => setAwardMethod('task')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${awardMethod === 'task' ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-500 hover:text-slate-900'
                  }`}
              >
                <CheckSquare size={13} />
                <span>Option A: Link Task</span>
              </button>

              <button
                type="button"
                onClick={() => setAwardMethod('manual')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${awardMethod === 'manual' ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-500 hover:text-slate-900'
                  }`}
              >
                <Sparkles size={13} />
                <span>Option B: Manual Entry</span>
              </button>
            </div>
          </div>

          <form onSubmit={handleEvaluationSubmit} className="space-y-4 text-xs">

            {/* Candidate Selector */}
            <div>
              <label className="block font-bold text-slate-700 mb-1">Select Employee / Intern *</label>
              <select
                required
                value={form.userId}
                onChange={(e) => setForm({ ...form, userId: e.target.value })}
                className="w-full p-3 bg-white border border-slate-200 focus:border-blue-600 rounded-2xl outline-none font-bold text-slate-900 shadow-2xs cursor-pointer"
              >
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.full_name} ({emp.role} • {emp.designation || 'Staff'}) — Total: {emp.reward_points || 0} pts
                  </option>
                ))}
              </select>
            </div>

            {/* OPTION A: Select Task */}
            {awardMethod === 'task' && (
              <div className="p-4 rounded-2xl bg-sky-50/70 border border-sky-200/80 space-y-2 animate-in fade-in">
                <label className="block font-bold text-sky-900">Select Employee's Task to Appraise *</label>
                {loadingTasks ? (
                  <div className="py-3 text-center text-slate-400 font-medium flex items-center justify-center gap-2">
                    <Loader2 size={14} className="animate-spin text-sky-600" />
                    <span>Loading employee assigned tasks...</span>
                  </div>
                ) : employeeTasks.length === 0 ? (
                  <div className="p-3 bg-white rounded-xl border border-sky-200 text-slate-500 text-[11px] font-medium">
                    No active tasks assigned to this employee. Switch to <strong>Option B: Manual Entry</strong> to award points directly.
                  </div>
                ) : (
                  <select
                    value={form.taskId}
                    onChange={(e) => setForm({ ...form, taskId: e.target.value })}
                    className="w-full p-2.5 bg-white border border-sky-300 rounded-xl outline-none font-bold text-slate-900 cursor-pointer shadow-2xs"
                  >
                    {employeeTasks.map(t => (
                      <option key={t.id} value={t.id}>
                        {t.title} (Status: {t.status} • Priority: {t.priority})
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}

            {/* Point Allocation */}
            <div>
              <label className="block font-bold text-slate-700 mb-1">Performance Points to Award *</label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  required
                  value={form.points}
                  onChange={(e) => setForm({ ...form, points: e.target.value })}
                  className="w-28 p-3 bg-white border border-slate-200 focus:border-blue-600 rounded-2xl outline-none font-black text-center text-sm font-mono text-slate-900 shadow-2xs"
                />
                <div className="flex flex-wrap gap-1 flex-1">
                  {POINT_PRESETS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setForm({ ...form, points: p })}
                      className={`px-2.5 py-1.5 rounded-xl font-mono text-[11px] font-bold transition-all cursor-pointer ${parseInt(form.points) === p
                          ? 'bg-slate-950 text-cyan-300 shadow-xs'
                          : 'bg-white border border-slate-200 hover:bg-slate-50 text-slate-700'
                        }`}
                    >
                      +{p}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Appraisal Category Badge */}
            <div>
              <label className="block font-bold text-slate-700 mb-1.5">Appraisal Category / Badge *</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {EVALUATION_BADGES.map((b) => (
                  <button
                    key={b.name}
                    type="button"
                    onClick={() => setForm({ ...form, badgeName: b.name })}
                    className={`p-2.5 rounded-2xl border text-left flex items-center gap-2.5 transition-all cursor-pointer ${form.badgeName === b.name
                        ? 'bg-sky-50 border-sky-400 text-sky-950 ring-2 ring-sky-300 shadow-xs'
                        : 'bg-white/80 border-slate-200 hover:bg-white text-slate-700'
                      }`}
                  >
                    <span className="text-base">{b.icon}</span>
                    <span className="truncate text-[11px] font-bold">{b.name}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Reason / Remarks */}
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                {awardMethod === 'task' ? 'Appraisal Note / Feedback (Optional)' : 'Achievement & Performance Description *'}
              </label>
              <textarea
                rows={2}
                required={awardMethod === 'manual'}
                value={form.reason}
                onChange={(e) => setForm({ ...form, reason: e.target.value })}
                placeholder={awardMethod === 'task' ? "Add review note or deliverable feedback..." : "Describe the achievement, milestone impact, or initiative..."}
                className="w-full p-3 bg-white border border-slate-200 focus:border-blue-600 rounded-2xl outline-none font-semibold text-slate-900 shadow-2xs resize-none"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3.5 text-white font-black rounded-2xl shadow-md flex items-center justify-center gap-2 cursor-pointer transition-all hover:scale-101 active:scale-99 disabled:opacity-50"
              style={{ background: themeConfig.gradient }}
            >
              {submitting ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
              <span>Award +{form.points} Points to Employee</span>
            </button>
          </form>
        </div>

        {/* Directory & Point Standings (5 Cols) */}
        <div className="lg:col-span-5 vibrant-glass-card p-6 sm:p-8 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <h2 className="text-base font-bold text-slate-950">Lifetime Merit Standings</h2>
            <span className="text-xs font-mono font-bold text-slate-500">{employees.length} Total</span>
          </div>

          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={15} />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search candidate..."
              className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-200 rounded-2xl text-xs font-semibold outline-none focus:border-blue-600 shadow-2xs"
            />
          </div>

          <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
            {filteredEmployees.map((emp) => {
              const pts = emp.reward_points || 0;
              const isSelected = form.userId === emp.id;

              return (
                <div
                  key={emp.id}
                  onClick={() => setForm({ ...form, userId: emp.id })}
                  className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex items-center justify-between ${isSelected
                      ? 'bg-sky-50 border-sky-400 shadow-md ring-2 ring-sky-300'
                      : 'bg-white/80 border-slate-200/80 hover:bg-white hover:shadow-xs'
                    }`}
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-xl bg-slate-950 text-cyan-300 flex items-center justify-center font-bold text-xs">
                      {emp.full_name?.charAt(0)}
                    </div>
                    <div>
                      <strong className="text-xs text-slate-900 block truncate max-w-[140px]">{emp.full_name}</strong>
                      <span className="text-[10px] text-slate-400 font-medium">{emp.role} • {emp.designation || 'Staff'}</span>
                    </div>
                  </div>

                  <div className="text-right">
                    <span className="font-mono font-black text-sm text-slate-950 block">{pts} pts</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

      </div>

    </div>
  );
}
