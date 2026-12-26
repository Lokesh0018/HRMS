import React, { createElement, useState, useEffect, useLayoutEffect, useMemo, useCallback, useRef } from 'react';
import {
  Trophy, Medal, Crown, Users, ShieldCheck, Award, Target,
  CheckCircle2, RefreshCw, BarChart3, AlertTriangle, ArrowUp
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import { ProtectedAvatar } from '../../utils/fileClient';
import {
  PageHeader, Card, CardHeader, CardFooter, StatCard, Button, Badge, Callout, EmptyState, Meter, Skeleton, cn
} from '../../components/ui';

/* ------------------------------------------------------------------ */
/* Tiers — labelled ranks, emphasised with weight and navy, not colour  */
/* ------------------------------------------------------------------ */

const TIERS = {
  1: { label: 'Champion', icon: Crown, chip: 'bg-brand-900 text-white' },
  2: { label: 'Runner-up', icon: Medal, chip: 'bg-brand-100 text-brand-700' },
  3: { label: 'Third place', icon: Medal, chip: 'bg-brand-50 text-brand-600 ring-1 ring-inset ring-brand-100' }
};

const SCOPES = {
  staff: { label: 'Staff', endpoint: '/rewards/leaderboard/staff', roles: ['staff'] },
  intern: { label: 'Interns', endpoint: '/rewards/leaderboard/intern', roles: ['intern'] },
  global: { label: 'Everyone', endpoint: '/rewards/leaderboard/global', roles: ['staff', 'intern'] }
};

const fmt = (n) => Number(n || 0).toLocaleString('en-IN');

/* ------------------------------------------------------------------ */
/* Building blocks                                                     */
/* ------------------------------------------------------------------ */

function Avatar({ src, name, size = 'h-9 w-9', ring = '' }) {
  return (
    <span className={`${size} ${ring} flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-50 text-xs font-semibold text-brand-600 ring-1 ring-inset ring-brand-100`}>
      <ProtectedAvatar src={src} alt={name} fallback={(name || '?').charAt(0).toUpperCase()} className="h-full w-full rounded-full object-cover" />
    </span>
  );
}

function YouBadge() {
  return <Badge tone="brand" size="xs">You</Badge>;
}

function RankChip({ rank, className, chip }) {
  const tier = TIERS[rank];
  // `chip` replaces the tier colours (cn() only joins classes, it does not resolve Tailwind conflicts)
  return (
    <span
      className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-semibold tabular-nums', chip || (tier ? tier.chip : 'bg-muted text-ink-3'), className)}
      aria-label={`Rank ${rank}`}
    >
      {rank}
    </span>
  );
}

function PodiumCard({ member, rank, leaderPoints, runnerUpPoints, totalPoints, isYou }) {
  const t = TIERS[rank];
  const first = rank === 1;
  const share = totalPoints > 0 ? Math.round((member.reward_points / totalPoints) * 100) : 0;
  const diff = first ? member.reward_points - (runnerUpPoints ?? member.reward_points) : leaderPoints - member.reward_points;

  return (
    <article
      aria-label={`Rank ${rank}: ${member.full_name}, ${fmt(member.reward_points)} points`}
      className={cn(
        'relative flex h-full flex-col overflow-hidden rounded-card p-5 max-sm:p-4',
        first
          ? 'bg-brand-900 text-white shadow-raised'
          : 'glass'
      )}
    >
      {first && (
        // Logo-style swoosh, decorative only
        <svg viewBox="0 0 200 120" className="pointer-events-none absolute -right-6 -top-4 h-32 w-56 text-cyan-500 opacity-30" aria-hidden="true">
          <path d="M10 100 C60 30 130 10 195 24" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" />
        </svg>
      )}
      <div className="relative flex items-center justify-between gap-2">
        <span className={cn('inline-flex items-center gap-1.5 text-[13px] font-medium', first ? 'text-white/75' : 'text-ink-3')}>
          <RankChip rank={rank} className="h-6 w-6 rounded-md" chip={first ? 'bg-white text-brand-900 font-bold shadow-[0_1px_3px_rgba(0,0,0,0.25)]' : undefined} />
          {createElement(t.icon, { size: 13, 'aria-hidden': true, className: first ? 'text-brand-300' : 'text-ink-4' })}
          {t.label}
        </span>
        {isYou && <YouBadge />}
      </div>

      <div className="relative mt-5 flex min-w-0 items-center gap-3">
        <Avatar src={member.avatar_url} name={member.full_name} size={first ? 'h-12 w-12' : 'h-11 w-11'} ring={first ? 'ring-2 ring-white/30' : ''} />
        <div className="min-w-0">
          <h3 className={cn('truncate text-[15px] font-medium leading-6', first ? 'text-white' : 'text-ink')}>{member.full_name}</h3>
          <p className={cn('truncate text-[13px]', first ? 'text-white/60' : 'text-ink-4')}>{member.designation || member.role}</p>
        </div>
      </div>

      <p className="relative mb-5 mt-5 flex items-baseline gap-1.5 font-serif font-normal leading-none tabular-nums">
        <span className={first ? 'text-[40px] text-white' : 'text-[32px] text-ink'}>{fmt(member.reward_points)}</span>
        <span className={cn('font-sans text-[13px]', first ? 'text-white/60' : 'text-ink-4')}>pts</span>
      </p>

      <dl className={cn('relative mt-auto grid grid-cols-3 gap-2 border-t pt-4 text-left', first ? 'border-white/15' : 'border-line')}>
        <div>
          <dt className={cn('text-xs', first ? 'text-white/60' : 'text-ink-4')}>Tasks</dt>
          <dd className={cn('mt-0.5 font-serif text-lg tabular-nums', first ? 'text-white' : 'text-ink')}>{fmt(member.completed_tasks)}</dd>
        </div>
        <div>
          <dt className={cn('text-xs', first ? 'text-white/60' : 'text-ink-4')}>Share</dt>
          <dd className={cn('mt-0.5 font-serif text-lg tabular-nums', first ? 'text-white' : 'text-ink')}>{share}%</dd>
        </div>
        <div>
          <dt className={cn('text-xs', first ? 'text-white/60' : 'text-ink-4')}>{first ? 'Lead' : 'Behind'}</dt>
          <dd className={cn('mt-0.5 font-serif text-lg tabular-nums', first ? 'text-brand-300' : diff > 0 ? 'text-danger-700' : 'text-ink-2')}>
            {first ? `+${fmt(diff)}` : diff > 0 ? `−${fmt(diff)}` : 'Tied'}
          </dd>
        </div>
      </dl>
    </article>
  );
}

// Scope tabs with a pill that slides to the active option
function ScopeTabs({ options, value, onChange }) {
  const wrapRef = useRef(null);
  const btnRefs = useRef({});
  const [pill, setPill] = useState(null);

  useLayoutEffect(() => {
    const measure = () => {
      const el = btnRefs.current[value];
      if (el) setPill({ left: el.offsetLeft, width: el.offsetWidth });
    };
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (ro && wrapRef.current) ro.observe(wrapRef.current);
    return () => ro?.disconnect();
  }, [value, options.length]);

  const onKeyDown = (e) => {
    const i = options.indexOf(value);
    let next = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = options[(i + 1) % options.length];
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = options[(i - 1 + options.length) % options.length];
    if (next) {
      e.preventDefault();
      onChange(next);
      btnRefs.current[next]?.focus();
    }
  };

  return (
    <div ref={wrapRef} role="radiogroup" aria-label="Leaderboard scope" onKeyDown={onKeyDown} className="relative inline-flex max-w-full items-center rounded-control bg-muted/80 p-0.5 text-[13px]">
      {pill && (
        <span
          aria-hidden="true"
          className="shm-seg-pill pointer-events-none absolute bottom-0.5 top-0.5 rounded-[6px] bg-surface shadow-card"
          style={{ transform: `translateX(${pill.left}px)`, width: pill.width, left: 0 }}
        />
      )}
      {options.map((s) => {
        const active = value === s;
        return (
          <button
            key={s}
            ref={(el) => { btnRefs.current[s] = el; }}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(s)}
            className={`relative z-10 h-10 cursor-pointer sm:h-8 rounded-[6px] px-3 font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500 ${active ? 'text-ink' : 'text-ink-3 hover:text-ink'} ${!pill && active ? 'bg-surface shadow-card' : ''}`}
          >
            {SCOPES[s].label}
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function Leaderboard() {
  const { user } = useAuth();
  const isIntern = user?.role === 'Intern';
  const isAdminOrHr = user?.role === 'Admin' || user?.role === 'HR';

  const [scope, setScope] = useState(isIntern ? 'intern' : 'staff');
  const [rankings, setRankings] = useState([]);
  const [loading, setLoading] = useState(true);       // first load only (skeletons)
  const [switching, setSwitching] = useState(false);   // scope change: keep old data, dim it
  const [refreshing, setRefreshing] = useState(false); // manual / realtime refresh
  const [shownScope, setShownScope] = useState(scope); // scope of the data on screen (drives the fade-in)
  const [error, setError] = useState(null);
  const hasLoaded = useRef(false);
  const requestId = useRef(0);

  // mode: 'initial' | 'switch' | 'silent'
  const fetchLeaderboard = useCallback(async (mode = 'silent') => {
    const id = ++requestId.current;
    if (mode === 'initial') setLoading(true);
    else if (mode === 'switch') setSwitching(true);
    else setRefreshing(true);
    try {
      const cfg = SCOPES[scope];
      const data = await api.get(cfg.endpoint);
      const list = (data.leaderboard || [])
        .map((m) => ({
          ...m,
          reward_points: Number(m.reward_points) || 0,
          completed_tasks: Number(m.completed_tasks) || 0,
          attendance_count: Number(m.attendance_count) || 0
        }))
        .filter((m) => cfg.roles.includes(String(m.role || '').trim().toLowerCase()))
        // Points, then completed tasks, then name
        .sort((a, b) => (b.reward_points - a.reward_points) || (b.completed_tasks - a.completed_tasks) || String(a.full_name || '').localeCompare(String(b.full_name || '')));
      if (id !== requestId.current) return; // a newer request superseded this one
      setRankings(list);
      setShownScope(scope);
      setError(null);
      hasLoaded.current = true;
    } catch (err) {
      if (id !== requestId.current) return;
      console.error('Error fetching leaderboard:', err);
      setError(err.message || 'error');
      if (mode === 'initial') setRankings([]);
    } finally {
      if (id === requestId.current) {
        setLoading(false);
        setSwitching(false);
        setRefreshing(false);
      }
    }
  }, [scope]);

  useEffect(() => { fetchLeaderboard(hasLoaded.current ? 'switch' : 'initial'); }, [fetchLeaderboard]);

  // Real-time sync
  const silentRefresh = useCallback(() => fetchLeaderboard('silent'), [fetchLeaderboard]);
  const busy = switching || refreshing;
  useRealtimeEvent('leaderboard:updated', silentRefresh);
  useRealtimeEvent('rewards:updated', silentRefresh);

  /* ---------------- Derived ---------------- */
  const stats = useMemo(() => {
    const n = rankings.length;
    const total = rankings.reduce((a, m) => a + m.reward_points, 0);
    const tasks = rankings.reduce((a, m) => a + m.completed_tasks, 0);
    const myIdx = rankings.findIndex((m) => m.id === user?.id);
    const me = myIdx >= 0 ? rankings[myIdx] : null;
    const ahead = myIdx > 0 ? rankings[myIdx - 1] : null;
    return {
      n,
      totalPoints: total,
      top: rankings[0]?.reward_points || 0,
      avg: n ? Math.round(total / n) : 0,
      tasks,
      myRank: myIdx >= 0 ? myIdx + 1 : null,
      me,
      gapToNext: me && ahead ? ahead.reward_points - me.reward_points : null
    };
  }, [rankings, user?.id]);

  const maxPoints = Math.max(1, stats.top);
  const podium = rankings.length >= 3 ? rankings.slice(0, 3) : [];
  const scopeOptions = isIntern ? [] : (isAdminOrHr ? ['staff', 'intern', 'global'] : ['staff', 'intern']);
  const cohortLabel = shownScope === 'intern' ? 'interns' : shownScope === 'global' ? 'staff & interns' : 'staff members';

  return (
    <div className="flex flex-col gap-6">

      {/* ================= Header ================= */}
      <PageHeader
        eyebrow={isIntern ? 'Intern standings' : isAdminOrHr ? 'Merit tracking' : 'Team standings'}
        title="Performance Leaderboard"
        description={isAdminOrHr
          ? 'Read-only view of staff and intern merit points. Admins and HR award points but are not ranked.'
          : 'Ranked live by merit points, then by completed tasks.'}
        meta={<Badge tone="success" dot pulse>Live</Badge>}
        actions={(
          <>
            {scopeOptions.length > 0 && (
              <ScopeTabs options={scopeOptions} value={scope} onChange={setScope} />
            )}
            <Button
              variant="secondary"
              icon={RefreshCw}
              onClick={silentRefresh}
              disabled={busy || loading}
              aria-busy={refreshing}
              className={cn('h-11 sm:h-9', refreshing && '[&>svg]:animate-spin')}
            >
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </Button>
          </>
        )}
      />

      <span className="sr-only" aria-live="polite">{switching ? `Loading ${SCOPES[scope].label} rankings…` : ''}</span>
      <div
        aria-busy={switching}
        className={`flex flex-col gap-6 transition-opacity duration-200 ease-out ${switching ? 'pointer-events-none opacity-55' : 'opacity-100'}`}
      >
      <div key={shownScope} className="shm-swap-in flex flex-col gap-6">
      {/* ================= Stat cards ================= */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Leaderboard summary">
        <StatCard icon={Users} tone="brand" label="Participants" value={fmt(stats.n)} hint={`Ranked ${cohortLabel}`} loading={loading} />
        <StatCard
          icon={Crown} tone="navy" label="Top score" value={`${fmt(stats.top)} pts`}
          hint={rankings[0] ? `Held by ${rankings[0].full_name}` : 'No points awarded yet'}
          loading={loading}
          chart={stats.totalPoints > 0 ? <Meter tone="navy" value={stats.top} max={stats.totalPoints} label="Leader's share of all points" /> : null}
        />
        {isAdminOrHr || !stats.me ? (
          <StatCard icon={BarChart3} tone="neutral" label="Average points" value={`${fmt(stats.avg)} pts`} hint="Per ranked member" loading={loading} />
        ) : (
          <StatCard
            icon={Target} tone="neutral" label="Your rank"
            value={`#${stats.myRank} of ${stats.n}`}
            hint={stats.myRank === 1 ? 'You’re leading, keep it up' : `${fmt(stats.gapToNext)} pts to reach #${stats.myRank - 1}`}
            loading={loading}
            chart={<Meter value={stats.me.reward_points} max={maxPoints} label="Your points relative to the leader" />}
          />
        )}
        <StatCard icon={CheckCircle2} tone="success" label="Tasks completed" value={fmt(stats.tasks)} hint="Across everyone on this board" loading={loading} />
      </section>

      {error && (
        <Callout
          tone="danger"
          icon={AlertTriangle}
          action={<Button variant="link" size="sm" className="text-danger-700 hover:text-danger-700" onClick={() => fetchLeaderboard(hasLoaded.current ? 'switch' : 'initial')}>Retry</Button>}
        >
          Couldn’t load the leaderboard.
        </Callout>
      )}

      {/* ================= Top three ================= */}
      {!loading && podium.length === 3 && (
        <section aria-labelledby="podium-title" className="flex flex-col gap-3">
          <div className="flex items-end justify-between gap-3">
            <div className="min-w-0">
              <h2 id="podium-title" className="text-base font-medium tracking-[-0.01em] text-ink">Top performers</h2>
              <p className="mt-0.5 text-[13px] text-ink-4">Share = % of all points on this board</p>
            </div>
            <Trophy size={18} className="shrink-0 text-brand-500" aria-hidden="true" />
          </div>
          {/* Visual order 2 · 1 · 3 on wider screens; 1 · 2 · 3 when stacked */}
          <div className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-3">
            {[1, 0, 2].map((i) => {
              const m = podium[i];
              const rank = i + 1;
              return (
                <div key={m.id} className={`${rank === 1 ? 'order-1 sm:order-2' : rank === 2 ? 'order-2 sm:order-1' : 'order-3'}`}>
                  <PodiumCard
                    member={m}
                    rank={rank}
                    leaderPoints={podium[0].reward_points}
                    runnerUpPoints={podium[1].reward_points}
                    totalPoints={stats.totalPoints}
                    isYou={m.id === user?.id}
                  />
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* ================= Full rankings ================= */}
      <Card className="relative overflow-hidden">
        <div className={`pointer-events-none absolute inset-x-0 top-0 h-0.5 overflow-hidden transition-opacity duration-200 ${busy ? 'opacity-100' : 'opacity-0'}`} aria-hidden="true">
          <span className="shm-progress block h-full w-1/3 rounded-full bg-brand-500" />
        </div>
        <CardHeader
          icon={Award}
          title={podium.length === 3 ? 'Rest of the board' : 'Full rankings'}
          description={podium.length === 3 ? 'From #4 down. Bars show points relative to the leader' : 'Bars show points relative to the leader'}
          actions={!loading && rankings.length > 0 ? <span className="text-[13px] tabular-nums text-ink-4">{fmt(stats.n)} ranked</span> : null}
        />

        {isAdminOrHr && (
          <div className="border-b border-line px-5 py-3 max-sm:px-4">
            <Callout tone="info" icon={ShieldCheck}>
              View only: admins and HR award merit points but don’t earn leaderboard points themselves.
            </Callout>
          </div>
        )}

        {loading ? (
          <div className="divide-y divide-line" aria-hidden="true">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3 px-5 py-3 max-sm:px-4">
                <Skeleton className="h-7 w-7 rounded-lg" />
                <Skeleton className="h-9 w-9 rounded-full" />
                <Skeleton className="h-3 flex-1" />
                <Skeleton className="h-3 w-14" />
              </div>
            ))}
          </div>
        ) : rankings.length === 0 ? (
          <EmptyState
            icon={Trophy}
            title="No rankings yet"
            description={`Points appear here as soon as merit awards are given to ${cohortLabel}.`}
          />
        ) : podium.length === 3 && rankings.length === 3 ? (
          <p className="px-5 py-6 text-center text-[13px] text-ink-3 max-sm:px-4">Everyone on this board is on the podium above.</p>
        ) : (
          <ol className="divide-y divide-line" start={podium.length === 3 ? 4 : 1}>
            {rankings.map((m, idx) => {
              const rank = idx + 1;
              if (podium.length === 3 && rank <= 3) return null;
              const share = Math.round((m.reward_points / maxPoints) * 100);
              const isYou = m.id === user?.id;
              return (
                <li
                  key={m.id}
                  aria-current={isYou ? 'true' : undefined}
                  className={cn(
                    'flex items-center gap-3 px-5 py-3 transition-colors duration-100 max-sm:px-4 sm:gap-4',
                    isYou ? 'bg-brand-50/60 shadow-[inset_3px_0_0_var(--color-brand-500)]' : 'hover:bg-brand-50/40'
                  )}
                >
                  <RankChip rank={rank} />
                  <Avatar src={m.avatar_url} name={m.full_name} />
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className={cn('truncate text-sm text-ink', rank <= 3 ? 'font-semibold' : 'font-medium')}>{m.full_name}</span>
                      {isYou && <YouBadge />}
                    </div>
                    <p className="mt-0.5 truncate text-[13px] text-ink-4">
                      {m.designation || m.role} · {fmt(m.completed_tasks)} task{m.completed_tasks === 1 ? '' : 's'} completed
                    </p>
                    <div className="mt-1.5 flex items-center gap-2 md:hidden">
                      <Meter
                        value={Math.max(m.reward_points > 0 ? 2 : 0, share)}
                        tone={rank === 1 ? 'navy' : 'brand'}
                        label={`${share}% of the leader's points`}
                      />
                      <span className="w-9 shrink-0 text-right text-xs tabular-nums text-ink-3">{share}%</span>
                    </div>
                  </div>
                  <div className="hidden w-40 shrink-0 items-center gap-2.5 md:flex lg:w-56">
                    <Meter
                      value={Math.max(m.reward_points > 0 ? 2 : 0, share)}
                      tone={rank === 1 ? 'navy' : 'brand'}
                      label={`${share}% of the leader's points`}
                    />
                    <span className="w-9 shrink-0 text-right text-xs tabular-nums text-ink-3">{share}%</span>
                  </div>
                  <span className="w-20 shrink-0 text-right font-serif max-sm:whitespace-nowrap text-base tabular-nums text-ink max-sm:w-auto">
                    {fmt(m.reward_points)} <span className="font-sans text-xs text-ink-4">pts</span>
                  </span>
                </li>
              );
            })}
          </ol>
        )}

        {!loading && stats.me && stats.myRank > 1 && (
          <CardFooter className="justify-start text-ink-2">
            <span className="inline-flex items-center gap-2">
              <ArrowUp size={14} className="shrink-0 text-success-700" aria-hidden="true" />
              <span>
                You’re <strong className="font-semibold text-ink">#{stats.myRank}</strong>. Earn <strong className="font-semibold text-ink tabular-nums">{fmt(stats.gapToNext + 1)} pts</strong> to move up a place.
              </span>
            </span>
          </CardFooter>
        )}
      </Card>
      </div>
      </div>
    </div>
  );
}
