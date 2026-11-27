import React, { useState, useEffect, useMemo } from 'react';
import {
  Award, Trophy, Star, TrendingUp, AlertCircle,
  Calendar, Info, CheckSquare, RefreshCw
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';

const STAT_TONES = {
  blue: 'bg-blue-50 text-[#246BDE] border-blue-100',
  sky: 'bg-sky-50 text-sky-600 border-sky-100',
  indigo: 'bg-indigo-50 text-indigo-600 border-indigo-100',
  amber: 'bg-amber-50 text-amber-600 border-amber-100'
};

function StatCard({ label, value, unit, icon, tone, note }) {
  return (
    <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</p>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#0F172A]">
            {value} <span className="font-sans text-xs font-medium text-slate-400">{unit}</span>
          </p>
        </div>
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${STAT_TONES[tone]}`}>
          {icon}
        </span>
      </div>
      <p className="mt-3 border-t border-slate-100 pt-2.5 text-[11px] text-slate-500">{note}</p>
    </div>
  );
}

export default function Rewards() {
  const { user } = useAuth();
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

  const segBtn = (active) =>
    `h-8 cursor-pointer rounded-md px-3 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-[#246BDE] ${
      active ? 'bg-white font-semibold text-[#246BDE] shadow-[0_1px_2px_rgba(15,23,42,0.08)]' : 'font-medium text-slate-600 hover:text-[#0F172A]'
    }`;

  return (
    <div className="mx-auto flex w-full max-w-[1480px] flex-col gap-6 pb-8">

      {/* Banner */}
      <section
        className="relative overflow-hidden rounded-2xl border border-[#1E3A6E] p-6 text-white shadow-sm"
        style={{ background: 'linear-gradient(90deg, #07152F 0%, #0B1B3A 50%, #102A5A 100%)' }}
      >
        <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-[#246BDE]/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-1/3 h-56 w-56 rounded-full bg-[#246BDE]/20 blur-3xl" />
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-blue-200">
              <Trophy size={12} />
              {isIntern ? "Intern performance & progression" : "Merit & recognition"}
            </span>
            <h1 className="mt-3 font-display text-[26px] font-extrabold leading-tight sm:text-[30px]">
              {isIntern ? "Intern evaluation points" : "Performance points & recognition"}
            </h1>
            <p className="mt-1.5 max-w-2xl text-xs text-slate-300 lg:text-sm">
              {isIntern
                ? "Track your skill milestones, task evaluations, and mentor scores recorded directly into your permanent profile."
                : "Accumulate merit points from completed deliverables, verified attendance, and administrative evaluations."}
            </p>
          </div>
          <div className="shrink-0 rounded-xl border border-white/15 bg-white/10 px-5 py-3 text-left sm:text-right">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-blue-200">Official standing</p>
            <p className="font-display text-2xl font-bold tabular-nums">{summary.points} <span className="text-sm font-medium text-slate-300">points</span></p>
          </div>
        </div>
      </section>

      {/* Error */}
      {error && (
        <div role="alert" className="flex flex-col gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <AlertCircle size={16} className="shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={fetchData}
            className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100 focus-visible:outline-2 focus-visible:outline-[#246BDE]"
          >
            <RefreshCw size={13} /> Retry
          </button>
        </div>
      )}

      {/* Intern policy */}
      {isIntern && (
        <div role="status" className="flex items-start gap-3 rounded-lg border border-blue-100 bg-blue-50 px-4 py-3 text-xs font-medium text-[#0B1B3A]">
          <Info size={16} className="mt-0.5 shrink-0 text-[#246BDE]" />
          <span>
            <strong>Evaluation system policy:</strong> Every intern receives up to <strong>30 points/week (120 points/month)</strong> purely for skill evaluation, mentor assessment, and performance grading.
          </span>
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4 lg:gap-5">
        <StatCard label="Total accumulated" value={pointsBreakdown.total} unit="pts" icon={<Award size={18} />} tone="blue" note="Active record" />
        <StatCard label="Task deliverables" value={pointsBreakdown.taskPoints} unit="pts" icon={<CheckSquare size={18} />} tone="sky" note="From verified tasks" />
        <StatCard label="Manual commendations" value={pointsBreakdown.manualPoints} unit="pts" icon={<Star size={18} />} tone="indigo" note="Leadership recognition" />
        <StatCard label="Monthly ceiling" value={120} unit="max / mo" icon={<Calendar size={18} />} tone="amber" note="30 pts / week limit" />
      </div>

      {/* Trend chart */}
      <section className="rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <TrendingUp size={18} className="shrink-0 text-[#246BDE]" />
            <div>
              <h2 className="font-display text-[16px] font-bold text-[#0B1B3A]">Points trend</h2>
              <p className="text-xs text-slate-500">Points earned over the current {graphTimeframe === 'weekly' ? 'week' : 'month'}</p>
            </div>
          </div>
          <div className="inline-flex self-start rounded-lg bg-slate-100 p-0.5 sm:self-auto">
            <button type="button" onClick={() => setGraphTimeframe('weekly')} className={segBtn(graphTimeframe === 'weekly')}>
              Weekly
            </button>
            <button type="button" onClick={() => setGraphTimeframe('monthly')} className={segBtn(graphTimeframe === 'monthly')}>
              Monthly
            </button>
          </div>
        </div>

        <div className="px-5 py-5">
          {loading ? (
            <div className="flex h-48 items-end gap-3" aria-label="Loading points trend">
              {[40, 65, 30, 80, 55, 45, 70].map((h, i) => (
                <div key={i} className="flex-1 animate-pulse rounded-lg bg-slate-100" style={{ height: `${h}%` }} />
              ))}
            </div>
          ) : (
            <div className="flex h-48 items-end justify-between gap-2 sm:gap-3">
              {activeGraphData.map((d, i) => {
                const hPct = Math.max(12, Math.round((d.pts / maxPts) * 100));
                return (
                  <div key={i} className="group flex h-full flex-1 flex-col items-center justify-end gap-2">
                    <span className="text-[10px] font-semibold tabular-nums text-slate-400 transition-colors group-hover:text-[#0F172A]">
                      {d.pts} pts
                    </span>
                    <div className="flex h-full w-full max-w-[48px] items-end overflow-hidden rounded-lg bg-[#F8FAFC] ring-1 ring-slate-100">
                      <div
                        className="w-full rounded-lg transition-all duration-700"
                        style={{ height: `${hPct}%`, background: 'linear-gradient(180deg, #6BA3F0 0%, #246BDE 100%)' }}
                      />
                    </div>
                    <span className="text-[11px] font-medium text-slate-600">{d.label}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Log */}
      <section className="rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Star size={18} className="shrink-0 text-[#246BDE]" />
            <div>
              <h2 className="font-display text-[16px] font-bold text-[#0B1B3A]">Points history</h2>
              <p className="text-xs text-slate-500">Every award and evaluation on your record</p>
            </div>
          </div>
          <span className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-slate-600">
            {summary.rewards?.length || 0} entries
          </span>
        </div>

        {loading ? (
          <div className="space-y-3 p-5" aria-label="Loading points history">
            {[0, 1, 2].map(i => <div key={i} className="h-16 animate-pulse rounded-lg bg-slate-100" />)}
          </div>
        ) : summary.rewards?.length === 0 ? (
          <div className="flex flex-col items-center px-5 py-14 text-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-full border border-blue-100 bg-blue-50 text-[#246BDE]">
              <Trophy size={20} />
            </span>
            <p className="mt-3 text-sm font-semibold text-[#0F172A]">No performance points recorded yet</p>
            <p className="mt-1 max-w-sm text-xs text-slate-500">
              Points awarded for completed tasks, deliverable quality, and leadership commendations will appear here.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {summary.rewards.map((r) => (
              <li
                key={r.id}
                className="flex flex-col gap-2 px-5 py-3.5 hover:bg-slate-50/70 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-100 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-[#1A56B7]">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#246BDE]" />
                      {r.badge_name || 'Performance Assessment'}
                    </span>
                    <span className="text-[13px] font-medium text-[#0F172A]">{r.reason}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                    <span>Awarded by <span className="font-semibold text-slate-700">{r.awarded_by_name || 'HR / Admin'}</span></span>
                    <span aria-hidden="true">·</span>
                    <span>{new Date(r.created_at).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                  </div>
                </div>
                <span className="shrink-0 font-display text-base font-bold tabular-nums text-emerald-600 sm:text-right">+{r.points} pts</span>
              </li>
            ))}
          </ul>
        )}
      </section>

    </div>
  );
}
