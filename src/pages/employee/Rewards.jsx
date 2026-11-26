import React, { useState, useEffect, useMemo } from 'react';
import { 
  Award, Trophy, Star, TrendingUp, ShieldCheck, 
  BarChart3, Medal, Users, Sparkles, AlertCircle, CheckCircle, 
  Loader2, Calendar, Info, CheckSquare, Zap, Clock, ChevronRight
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';

export default function Rewards() {
  const { user } = useAuth();
  const { themeConfig } = useTheme();
  const [summary, setSummary] = useState({ points: 0, rewards: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Timeframe Graph Toggle: 'weekly' vs 'monthly'
  const [graphTimeframe, setGraphTimeframe] = useState('weekly');

  const isIntern = user?.role === 'Intern';

  useEffect(() => {
    fetchData();
  }, []);

  // Real-Time WebSocket Listeners for Instant Performance Points Sync
  useRealtimeEvent('rewards:updated', (data) => {
    if (!data?.userId || data.userId === user?.id) {
      fetchData();
    }
  });

  useRealtimeEvent('leaderboard:updated', () => {
    fetchData();
  });

  const fetchData = async () => {
    setLoading(true);
    setError('');
    try {
      const summaryData = await api.get('/rewards/summary');
      setSummary({
        points: Number(summaryData.points) || 0,
        rewards: Array.isArray(summaryData.rewards) ? summaryData.rewards : []
      });
    } catch (err) {
      console.error('Error fetching rewards:', err);
      setError(err.message || 'Failed to load performance telemetry. Please check connection.');
    } finally {
      setLoading(false);
    }
  };

  // Point Classification
  const pointsBreakdown = useMemo(() => {
    const rewards = summary.rewards || [];
    let taskPoints = 0;
    let manualPoints = 0;

    rewards.forEach(r => {
      const pts = Number(r.points) || 0;
      if (r.reason?.includes('[Task:') || r.badge_name?.toLowerCase().includes('task') || r.badge_name?.toLowerCase().includes('deliverable')) {
        taskPoints += pts;
      } else {
        manualPoints += pts;
      }
    });

    return {
      total: summary.points || 0,
      taskPoints,
      manualPoints,
      recordsCount: rewards.length
    };
  }, [summary]);

  // Realtime Weekly Trend Data
  const weeklyData = useMemo(() => {
    const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const now = new Date();
    const dayOfWeek = (now.getDay() + 6) % 7; // 0 = Mon, 6 = Sun
    const startOfWeek = new Date(now);
    startOfWeek.setDate(now.getDate() - dayOfWeek);
    startOfWeek.setHours(0, 0, 0, 0);

    const counts = [0, 0, 0, 0, 0, 0, 0];

    (summary.rewards || []).forEach(r => {
      const rDate = new Date(r.created_at);
      if (rDate >= startOfWeek) {
        const diffDays = Math.floor((rDate - startOfWeek) / (1000 * 60 * 60 * 24));
        if (diffDays >= 0 && diffDays < 7) {
          counts[diffDays] += Number(r.points) || 0;
        }
      }
    });

    return days.map((label, idx) => ({
      label,
      pts: counts[idx]
    }));
  }, [summary.rewards]);

  // Realtime Monthly Trend Data
  const monthlyData = useMemo(() => {
    const weeks = ['Week 1', 'Week 2', 'Week 3', 'Week 4'];
    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();

    const counts = [0, 0, 0, 0];

    (summary.rewards || []).forEach(r => {
      const rDate = new Date(r.created_at);
      if (rDate.getMonth() === currentMonth && rDate.getFullYear() === currentYear) {
        const dayOfMonth = rDate.getDate();
        const weekIndex = Math.min(3, Math.floor((dayOfMonth - 1) / 7));
        counts[weekIndex] += Number(r.points) || 0;
      }
    });

    return weeks.map((label, idx) => ({
      label,
      pts: counts[idx]
    }));
  }, [summary.rewards]);

  const activeGraphData = graphTimeframe === 'weekly' ? weeklyData : monthlyData;
  const maxPts = Math.max(...activeGraphData.map(d => d.pts), 30);

  return (
    <div className="space-y-8 animate-in fade-in duration-500 max-w-6xl mx-auto pb-12">
      
      {/* Header */}
      <div className="vibrant-glass-card p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-80 h-80 bg-gradient-to-bl from-purple-400/15 via-fuchsia-500/10 to-transparent rounded-full blur-3xl pointer-events-none"></div>

        <div className="relative z-10">
          <div className="flex items-center gap-2 mb-1.5">
            <div className="p-2 rounded-2xl shadow-xs" style={{ backgroundColor: themeConfig.light, color: themeConfig.primary }}>
              <Trophy size={20} />
            </div>
            <span className="text-xs font-black uppercase tracking-widest" style={{ color: themeConfig.primary }}>
              {isIntern ? "Intern Performance & Progression" : "Merit & Recognition"}
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-950 tracking-tight">
            {isIntern ? "Intern Evaluation Points" : "Performance Points & Recognition"}
          </h1>
          <p className="text-slate-500 text-xs sm:text-sm mt-1 font-medium">
            {isIntern 
              ? "Track your skill milestones, task evaluations, and mentor scores recorded directly into your permanent profile." 
              : "Accumulate merit points from completed deliverables, verified attendance, and administrative evaluations."}
          </p>
        </div>

        <div className="flex items-center gap-3 relative z-10">
          <div className="px-4 py-2.5 bg-white/90 rounded-2xl border border-purple-200 text-center shadow-xs">
            <span className="text-[10px] font-black text-purple-600 uppercase tracking-wider block">Official Standing</span>
            <span className="text-lg font-black text-slate-950 font-mono">{summary.points} Points</span>
          </div>
        </div>
      </div>

      {/* Error Banner */}
      {error && (
        <div className="p-4 rounded-3xl bg-red-50 text-red-700 border border-red-200 text-xs sm:text-sm font-bold flex items-center justify-between shadow-sm animate-in fade-in">
          <div className="flex items-center gap-2.5">
            <AlertCircle size={18} className="shrink-0 text-red-600" />
            <span>{error}</span>
          </div>
          <button 
            type="button" 
            onClick={fetchData}
            className="px-3 py-1 bg-red-100 hover:bg-red-200 text-red-900 rounded-xl text-xs font-black cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Intern Policy Banner */}
      {isIntern && (
        <div className="p-4 rounded-3xl bg-sky-50/80 border border-sky-200/90 flex items-center gap-3 text-xs text-sky-950 font-semibold shadow-xs">
          <Info size={18} className="shrink-0 text-sky-600" />
          <span>
            <strong>Evaluation System Policy:</strong> Every intern receives up to <strong>30 points/week (120 points/month)</strong> purely for skill evaluation, mentor assessment, and performance grading.
          </span>
        </div>
      )}

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        
        <div className="vibrant-glass-card p-5 relative overflow-hidden metric-pod-glow">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Total Accumulated</span>
            <div className="p-1.5 rounded-xl" style={{ backgroundColor: themeConfig.light, color: themeConfig.primary }}>
              <Award size={16} />
            </div>
          </div>
          <p className="text-2xl font-black text-slate-950 mt-2 font-mono">
            {pointsBreakdown.total} <span className="text-xs font-bold font-sans text-slate-400">Pts</span>
          </p>
          <span className="text-[10px] font-bold text-emerald-600 mt-1 block">
            ● Active Record
          </span>
        </div>

        <div className="vibrant-glass-card p-5 relative overflow-hidden metric-pod-glow">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Task Deliverables</span>
            <div className="p-1.5 rounded-xl bg-sky-50 text-sky-600">
              <CheckSquare size={16} />
            </div>
          </div>
          <p className="text-2xl font-black text-slate-950 mt-2 font-mono">
            {pointsBreakdown.taskPoints} <span className="text-xs font-bold font-sans text-slate-400">Pts</span>
          </p>
          <span className="text-[10px] font-bold text-sky-600 mt-1 block">
            From verified tasks
          </span>
        </div>

        <div className="vibrant-glass-card p-5 relative overflow-hidden metric-pod-glow">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Manual Commendations</span>
            <div className="p-1.5 rounded-xl bg-purple-50 text-purple-600">
              <Star size={16} />
            </div>
          </div>
          <p className="text-2xl font-black text-slate-950 mt-2 font-mono">
            {pointsBreakdown.manualPoints} <span className="text-xs font-bold font-sans text-slate-400">Pts</span>
          </p>
          <span className="text-[10px] font-bold text-purple-600 mt-1 block">
            Leadership recognition
          </span>
        </div>

        <div className="vibrant-glass-card p-5 relative overflow-hidden metric-pod-glow">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Monthly Ceiling</span>
            <div className="p-1.5 rounded-xl bg-amber-50 text-amber-600">
              <Calendar size={16} />
            </div>
          </div>
          <p className="text-2xl font-black text-slate-950 mt-2 font-mono">
            120 <span className="text-xs font-bold font-sans text-slate-400">Max / Mo</span>
          </p>
          <span className="text-[10px] font-bold text-amber-600 mt-1 block">
            30 Pts / Week limit
          </span>
        </div>

      </div>

      {/* PERFORMANCE VELOCITY GRAPH */}
      <div className="vibrant-glass-card p-6 sm:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl" style={{ backgroundColor: themeConfig.light, color: themeConfig.primary }}>
              <TrendingUp size={18} />
            </div>
            <div>
              <h2 className="text-base font-black text-slate-950">Performance Velocity Flow Chart</h2>
              <span className="text-xs text-slate-400 font-medium">Accumulation over active sprints (Real Database Telemetry)</span>
            </div>
          </div>

          <div className="flex bg-white/90 p-1 rounded-2xl border border-slate-200 shadow-2xs">
            <button
              type="button"
              onClick={() => setGraphTimeframe('weekly')}
              className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                graphTimeframe === 'weekly' ? 'bg-slate-950 text-cyan-300 shadow-xs' : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              Weekly Sprint
            </button>
            <button
              type="button"
              onClick={() => setGraphTimeframe('monthly')}
              className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                graphTimeframe === 'monthly' ? 'bg-slate-950 text-cyan-300 shadow-xs' : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              Monthly Cycle
            </button>
          </div>
        </div>

        {/* Animated Bar Curve */}
        {loading ? (
          <div className="py-16 text-center text-slate-400 font-bold">
            <Loader2 size={24} className="animate-spin mx-auto mb-2 text-cyan-600" />
            <span>Loading performance telemetry...</span>
          </div>
        ) : (
          <div className="h-48 flex items-end justify-between gap-3 pt-6 px-2">
            {activeGraphData.map((d, i) => {
              const hPct = Math.max(12, Math.round((d.pts / maxPts) * 100));
              return (
                <div key={i} className="flex-1 flex flex-col items-center gap-2 h-full justify-end group">
                  <span className="text-[10px] font-mono font-bold text-slate-400 group-hover:text-slate-900 transition-colors">
                    {d.pts} pts
                  </span>
                  <div className="w-full max-w-[48px] bg-slate-100 rounded-2xl overflow-hidden p-1 flex items-end h-full">
                    <div 
                      className="w-full rounded-xl transition-all duration-700 shadow-sm group-hover:brightness-110"
                      style={{
                        height: `${hPct}%`,
                        background: themeConfig.gradient
                      }}
                    ></div>
                  </div>
                  <span className="text-xs font-bold text-slate-600">{d.label}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* DETAILED MERIT & EVALUATION LOG */}
      <div className="vibrant-glass-card p-6 sm:p-8 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Star size={18} style={{ color: themeConfig.primary }} />
            <h2 className="text-base font-black text-slate-950">Performance & Evaluation Log</h2>
          </div>
          <span className="text-xs font-mono font-bold text-slate-400">{summary.rewards?.length || 0} Entries</span>
        </div>

        {loading ? (
          <div className="py-16 text-center text-slate-400 font-bold">
            <Loader2 size={24} className="animate-spin mx-auto mb-2 text-cyan-600" />
            <span>Loading evaluation records...</span>
          </div>
        ) : summary.rewards?.length === 0 ? (
          <div className="py-16 text-center text-slate-400 space-y-2">
            <Trophy size={36} className="mx-auto text-slate-300" />
            <p className="font-bold text-sm text-slate-600">No performance points recorded yet.</p>
            <p className="text-xs text-slate-400 max-w-sm mx-auto">
              Points awarded for completed tasks, deliverable quality, and leadership commendations will appear here.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {summary.rewards.map((r) => (
              <div 
                key={r.id}
                className="p-4 rounded-2xl bg-white/80 border border-slate-200/80 hover:bg-white hover:shadow-xs transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-purple-100 text-purple-900 border border-purple-200">
                      {r.badge_name || 'Performance Assessment'}
                    </span>
                    <span className="text-xs font-bold text-slate-800">{r.reason}</span>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] text-slate-400 font-medium">
                    <span>Awarded by: <strong className="text-slate-600">{r.awarded_by_name || 'HR / Admin'}</strong></span>
                    <span>•</span>
                    <span>{new Date(r.created_at).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <span className="text-base font-black font-mono text-emerald-600 block">+{r.points} Pts</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

    </div>
  );
}
