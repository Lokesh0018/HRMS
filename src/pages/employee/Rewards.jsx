import React, { useState, useEffect, useMemo } from 'react';
import {
  Award, Trophy, Star, TrendingUp, AlertCircle,
  Calendar, Info, CheckSquare, RefreshCw
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import {
  PageHeader, Card, CardHeader, StatCard, Button, Badge, Callout, EmptyState, Skeleton, cn
} from '../../components/ui';

const withUnit = (value, unit) => (
  <>
    {value} <span className="font-sans text-[13px] font-medium text-ink-3">{unit}</span>
  </>
);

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
    cn(
      'inline-flex h-7 cursor-pointer items-center justify-center rounded-[6px] px-2.5 text-xs font-medium transition-colors duration-150',
      'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500',
      active ? 'bg-surface text-ink shadow-card' : 'text-ink-3 hover:text-ink'
    );

  return (
    <div className="flex flex-col gap-6">

      <PageHeader
        eyebrow={isIntern ? "Intern performance & progression" : "Merit & recognition"}
        title={isIntern ? "Intern evaluation points" : "Performance points & recognition"}
        description={isIntern
          ? "Track your skill milestones, task evaluations, and mentor scores recorded directly into your permanent profile."
          : "Accumulate merit points from completed deliverables, verified attendance, and administrative evaluations."}
        actions={
          <div className="rounded-card border border-line bg-surface px-4 py-2.5 shadow-card sm:text-right">
            <p className="text-xs font-medium text-ink-3">Official standing</p>
            <p className="font-display text-xl font-bold tabular-nums text-ink">
              {summary.points} <span className="font-sans text-[13px] font-medium text-ink-3">points</span>
            </p>
          </div>
        }
      />

      {/* Error */}
      {error && (
        <Callout
          tone="danger"
          icon={AlertCircle}
          action={
            <Button variant="secondary" size="sm" icon={RefreshCw} onClick={fetchData}>
              Retry
            </Button>
          }
        >
          {error}
        </Callout>
      )}

      {/* Intern policy */}
      {isIntern && (
        <Callout tone="info" icon={Info}>
          <strong>Evaluation system policy:</strong> Every intern receives up to <strong>30 points/week (120 points/month)</strong> purely for skill evaluation, mentor assessment, and performance grading.
        </Callout>
      )}

      {/* Stats */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Points summary">
        <StatCard label="Total accumulated" value={withUnit(pointsBreakdown.total, 'pts')} icon={Award} tone="brand" hint="Active record" loading={loading} />
        <StatCard label="Task deliverables" value={withUnit(pointsBreakdown.taskPoints, 'pts')} icon={CheckSquare} tone="brand" hint="From verified tasks" loading={loading} />
        <StatCard label="Manual commendations" value={withUnit(pointsBreakdown.manualPoints, 'pts')} icon={Star} tone="navy" hint="Leadership recognition" loading={loading} />
        <StatCard label="Monthly ceiling" value={withUnit(120, 'max / mo')} icon={Calendar} tone="neutral" hint="30 pts / week limit" />
      </section>

      {/* Trend chart */}
      <Card>
        <CardHeader
          icon={TrendingUp}
          title="Points trend"
          description={`Points earned over the current ${graphTimeframe === 'weekly' ? 'week' : 'month'}`}
          actions={
            <div role="group" aria-label="Trend timeframe" className="inline-flex items-center gap-0.5 rounded-control bg-muted p-0.5">
              <button type="button" aria-pressed={graphTimeframe === 'weekly'} onClick={() => setGraphTimeframe('weekly')} className={segBtn(graphTimeframe === 'weekly')}>
                Weekly
              </button>
              <button type="button" aria-pressed={graphTimeframe === 'monthly'} onClick={() => setGraphTimeframe('monthly')} className={segBtn(graphTimeframe === 'monthly')}>
                Monthly
              </button>
            </div>
          }
        />

        <div className="p-5">
          {loading ? (
            <div className="flex h-48 items-end gap-3" aria-label="Loading points trend">
              {[40, 65, 30, 80, 55, 45, 70].map((h, i) => (
                <div key={i} className="flex-1 animate-pulse rounded-md bg-muted motion-reduce:animate-none" style={{ height: `${h}%` }} />
              ))}
            </div>
          ) : (
            <div className="flex h-48 items-end justify-between gap-2 sm:gap-3">
              {activeGraphData.map((d, i) => {
                const hPct = Math.max(12, Math.round((d.pts / maxPts) * 100));
                return (
                  <div key={i} className="group flex h-full flex-1 flex-col items-center justify-end gap-2">
                    <span className="text-[11px] font-semibold tabular-nums text-ink-3 transition-colors group-hover:text-ink">
                      {d.pts} pts
                    </span>
                    <div className="flex h-full w-full max-w-[48px] items-end overflow-hidden rounded-md bg-subtle ring-1 ring-inset ring-line">
                      <div
                        className={cn('w-full rounded-md transition-[height] duration-500 motion-reduce:transition-none', d.pts > 0 ? 'bg-brand-500' : 'bg-brand-200')}
                        style={{ height: `${hPct}%` }}
                      />
                    </div>
                    <span className="text-xs font-medium text-ink-2">{d.label}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Card>

      {/* Log */}
      <Card>
        <CardHeader
          icon={Star}
          title="Points history"
          description="Every award and evaluation on your record"
          actions={<Badge tone="neutral" className="tabular-nums">{summary.rewards?.length || 0} entries</Badge>}
        />

        {loading ? (
          <div className="space-y-3 p-5" aria-label="Loading points history">
            {[0, 1, 2].map(i => <Skeleton key={i} className="h-14 rounded-lg" />)}
          </div>
        ) : summary.rewards?.length === 0 ? (
          <EmptyState
            icon={Trophy}
            title="No performance points recorded yet"
            description="Points awarded for completed tasks, deliverable quality, and leadership commendations will appear here."
          />
        ) : (
          <ul className="divide-y divide-line">
            {summary.rewards.map((r) => (
              <li
                key={r.id}
                className="flex flex-col gap-2 px-5 py-3 transition-colors hover:bg-subtle/70 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="brand" dot>{r.badge_name || 'Performance Assessment'}</Badge>
                    <span className="text-sm font-medium text-ink">{r.reason}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-3">
                    <span>Awarded by <span className="font-medium text-ink-2">{r.awarded_by_name || 'HR / Admin'}</span></span>
                    <span aria-hidden="true">·</span>
                    <span>{new Date(r.created_at).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                  </div>
                </div>
                <span className="shrink-0 font-display text-base font-bold tabular-nums text-success-700 sm:text-right">+{r.points} pts</span>
              </li>
            ))}
          </ul>
        )}
      </Card>

    </div>
  );
}
