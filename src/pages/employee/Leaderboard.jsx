import React, { createElement, useState, useEffect, useLayoutEffect, useMemo, useCallback, useRef } from 'react';
import {
  Trophy, Medal, Crown, Users, ShieldCheck, TrendingUp, Award, Target,
  CheckCircle2, RefreshCw, BarChart3, AlertTriangle, ArrowUp
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import { ProtectedAvatar } from '../../utils/fileClient';

/* ------------------------------------------------------------------ */
/* Palette — shared with the admin dashboard                           */
/* ------------------------------------------------------------------ */

const C = { navyDark: '#07152F', navy: '#0B1B3A', blue: '#246BDE', blueHover: '#1A56B7' };

// Podium tiers: tinted surfaces + a solid accent, always paired with a label
const TIERS = {
  1: { label: 'Champion', icon: Crown, accent: '#D99A06', chip: 'bg-amber-50 text-amber-800 border-amber-200', bar: 'linear-gradient(90deg,#F2B705 0%,#D99A06 100%)', ring: 'ring-amber-300', medal: 'bg-amber-400 text-[#3B2A00]' },
  2: { label: 'Runner-up', icon: Medal, accent: '#64748B', chip: 'bg-slate-100 text-slate-700 border-slate-200', bar: 'linear-gradient(90deg,#94A3B8 0%,#64748B 100%)', ring: 'ring-slate-300', medal: 'bg-slate-300 text-slate-800' },
  3: { label: 'Third place', icon: Medal, accent: '#B4642A', chip: 'bg-orange-50 text-orange-800 border-orange-200', bar: 'linear-gradient(90deg,#E39A5C 0%,#B4642A 100%)', ring: 'ring-orange-300', medal: 'bg-orange-300 text-orange-950' }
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
    <span className={`${size} ${ring} flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-blue-50 text-xs font-semibold text-[#1A56B7] ring-1 ring-slate-200`}>
      <ProtectedAvatar src={src} alt={name} fallback={(name || '?').charAt(0).toUpperCase()} className="h-full w-full rounded-full object-cover" />
    </span>
  );
}

function StatCard({ icon, tone, label, value, note, loading }) {
  return (
    <div className="flex flex-col justify-between rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</span>
          {loading
            ? <span className="mt-1.5 block h-7 w-16 animate-pulse rounded-md bg-slate-100" />
            : <p className="mt-1 truncate font-display text-2xl font-bold tabular-nums text-[#0F172A]">{value}</p>}
        </div>
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${tone}`}>
          {createElement(icon, { size: 19, 'aria-hidden': true })}
        </span>
      </div>
      <p className="mt-4 truncate border-t border-slate-100 pt-3 text-[11px] text-slate-500">{loading ? 'Loading…' : note}</p>
    </div>
  );
}

// Pedestal heights per rank (wider screens); stacked phones use one compact height
const STEP_H = { 1: 'sm:h-24', 2: 'sm:h-16', 3: 'sm:h-12' };

function PodiumCard({ member, rank, leaderPoints, runnerUpPoints, totalPoints, isYou }) {
  const t = TIERS[rank];
  const first = rank === 1;
  const share = totalPoints > 0 ? Math.round((member.reward_points / totalPoints) * 100) : 0;
  const diff = first ? member.reward_points - (runnerUpPoints ?? member.reward_points) : leaderPoints - member.reward_points;

  return (
    <article
      aria-label={`Rank ${rank}: ${member.full_name}, ${fmt(member.reward_points)} points`}
      className="group flex flex-col"
    >
      {/* Card */}
      <div
        className={`relative flex flex-col items-center rounded-t-2xl border border-b-0 bg-white px-5 pb-5 text-center transition-shadow duration-200 ${
          first
            ? 'border-amber-200/90 pt-9 shadow-[0_18px_40px_-22px_rgba(217,154,6,0.65)]'
            : 'border-[#E2E8F0] pt-7 shadow-[0_10px_28px_-22px_rgba(11,27,58,0.35)]'
        }`}
        style={{ backgroundImage: first
          ? 'radial-gradient(120% 70% at 50% 0%, rgba(255,236,179,0.75) 0%, rgba(255,255,255,0) 70%)'
          : 'radial-gradient(120% 60% at 50% 0%, rgba(241,245,249,0.9) 0%, rgba(255,255,255,0) 70%)' }}
      >
        {first && (
          <Crown size={26} strokeWidth={2.2} className="absolute left-1/2 top-2 -translate-x-1/2 text-amber-500 drop-shadow-[0_2px_4px_rgba(217,154,6,0.35)]" aria-hidden="true" />
        )}

        {/* Avatar with tier ring */}
        <span className="rounded-full p-[3px]" style={{ background: t.bar }}>
          <span className="block rounded-full bg-white p-[2px]">
            <Avatar src={member.avatar_url} name={member.full_name} size={first ? 'h-[72px] w-[72px]' : 'h-16 w-16'} />
          </span>
        </span>

        {/* Name + role */}
        <h3 className="mt-3 flex max-w-full items-center justify-center gap-1.5 font-display text-[15px] font-bold leading-tight text-[#0B1B3A]">
          <span className="truncate">{member.full_name}</span>
          {isYou && <span className="shrink-0 rounded-full bg-[#246BDE] px-1.5 py-px text-[9.5px] font-bold uppercase tracking-wide text-white">You</span>}
        </h3>
        <p className="mt-0.5 max-w-full truncate text-xs text-slate-500">{member.designation || member.role}</p>

        {/* Points */}
        <p className="mt-4 flex items-baseline justify-center gap-1 font-display font-extrabold leading-none tabular-nums" style={{ color: first ? '#B97F00' : C.navy }}>
          <span className={first ? 'text-[34px]' : 'text-[28px]'}>{fmt(member.reward_points)}</span>
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">pts</span>
        </p>

        {/* Stats row */}
        <dl className="mt-4 grid w-full grid-cols-3 divide-x divide-slate-100 rounded-xl border border-slate-100 bg-slate-50/70 py-2.5">
          <div className="px-1">
            <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Tasks</dt>
            <dd className="mt-0.5 text-[13px] font-bold tabular-nums text-[#0F172A]">{fmt(member.completed_tasks)}</dd>
          </div>
          <div className="px-1">
            <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Share</dt>
            <dd className="mt-0.5 text-[13px] font-bold tabular-nums text-[#0F172A]">{share}%</dd>
          </div>
          <div className="px-1">
            <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{first ? 'Lead' : 'Behind'}</dt>
            <dd className={`mt-0.5 text-[13px] font-bold tabular-nums ${first ? 'text-emerald-600' : diff > 0 ? 'text-rose-600' : 'text-slate-600'}`}>
              {first ? `+${fmt(diff)}` : diff > 0 ? `−${fmt(diff)}` : 'Tied'}
            </dd>
          </div>
        </dl>
      </div>

      {/* Pedestal step */}
      <div
        className={`relative flex h-11 items-center justify-center gap-2 overflow-hidden rounded-b-2xl ${STEP_H[rank]}`}
        style={{ background: t.bar }}
      >
        <span className="pointer-events-none absolute inset-x-0 top-0 h-px bg-white/50" aria-hidden="true" />
        <span className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(255,255,255,0.18)_0%,rgba(255,255,255,0)_60%)]" aria-hidden="true" />
        <span className="relative font-display text-2xl font-extrabold leading-none text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.25)] sm:text-3xl">{rank}</span>
        <span className="relative inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-white/95">
          {createElement(t.icon, { size: 12, 'aria-hidden': true })} {t.label}
        </span>
      </div>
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
    <div ref={wrapRef} role="radiogroup" aria-label="Leaderboard scope" onKeyDown={onKeyDown} className="relative inline-flex rounded-lg border border-white/15 bg-white/10 p-0.5 text-xs">
      {pill && (
        <span
          aria-hidden="true"
          className="shm-seg-pill pointer-events-none absolute bottom-0.5 top-0.5 rounded-md bg-white shadow-[0_2px_8px_-2px_rgba(0,0,0,0.35)]"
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
            className={`relative z-10 h-9 cursor-pointer rounded-md px-3.5 transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${active ? 'font-semibold text-[#0B1B3A]' : `font-medium text-slate-200 hover:text-white ${pill ? '' : 'hover:bg-white/10'}`} ${!pill && active ? 'bg-white' : ''}`}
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
    <div className="mx-auto flex w-full max-w-[1480px] flex-col gap-6 pb-8">

      {/* ================= Banner ================= */}
      <section className="relative overflow-hidden rounded-2xl border border-[#1E3A6E] p-6 text-white shadow-sm" style={{ background: `linear-gradient(90deg, ${C.navyDark} 0%, ${C.navy} 50%, #102A5A 100%)` }}>
        <div className="pointer-events-none absolute -right-16 -top-24 h-96 w-96 rounded-full bg-amber-400/15 blur-3xl" aria-hidden="true" />
        <div className={`pointer-events-none absolute inset-x-0 bottom-0 h-[3px] overflow-hidden transition-opacity duration-200 ${busy ? 'opacity-100' : 'opacity-0'}`} aria-hidden="true">
          <span className="shm-progress block h-full w-1/3 rounded-full bg-gradient-to-r from-transparent via-[#6BA3F0] to-transparent" />
        </div>
        <div className="pointer-events-none absolute -bottom-20 right-1/3 h-64 w-64 rounded-full bg-[#246BDE]/20 blur-2xl" aria-hidden="true" />

        <div className="relative z-10 flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
          <div className="max-w-2xl space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-blue-200">
              <Trophy size={12} className="text-amber-300" aria-hidden="true" />
              {isIntern ? 'Intern standings' : isAdminOrHr ? 'Merit tracking' : 'Team standings'}
              <span className="text-white/30" aria-hidden="true">•</span>
              <span className="font-normal normal-case tracking-normal text-slate-300">Live</span>
            </div>
            <h1 className="font-display text-[26px] font-extrabold leading-tight sm:text-[30px]">Performance Leaderboard</h1>
            <p className="text-xs text-slate-300 lg:text-sm">
              {isAdminOrHr
                ? 'Read-only view of staff and intern merit points. Admins and HR award points but are not ranked.'
                : 'Ranked live by merit points, then by completed tasks.'}
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2.5">
            {scopeOptions.length > 0 && (
              <ScopeTabs options={scopeOptions} value={scope} onChange={setScope} />
            )}
            <button
              type="button"
              onClick={silentRefresh}
              disabled={busy || loading}
              aria-busy={refreshing}
              className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-white/20 bg-white/10 px-4 text-xs font-medium text-white transition-colors hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-60"
            >
              <RefreshCw size={16} className={`text-slate-300 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>
        </div>
      </section>

      <span className="sr-only" aria-live="polite">{switching ? `Loading ${SCOPES[scope].label} rankings…` : ''}</span>
      <div
        aria-busy={switching}
        className={`flex flex-col gap-6 transition-[opacity,filter] duration-200 ease-out ${switching ? 'pointer-events-none opacity-55 saturate-[.6]' : 'opacity-100'}`}
      >
      <div key={shownScope} className="shm-swap-in flex flex-col gap-6">
      {/* ================= Stat cards ================= */}
      <section className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4" aria-label="Leaderboard summary">
        <StatCard icon={Users} tone="bg-blue-50 text-[#246BDE] border-blue-100" label="Participants" value={fmt(stats.n)} note={`Ranked ${cohortLabel}`} loading={loading} />
        <StatCard icon={Crown} tone="bg-amber-50 text-amber-600 border-amber-100" label="Top score" value={`${fmt(stats.top)} pts`} note={rankings[0] ? `Held by ${rankings[0].full_name}` : 'No points awarded yet'} loading={loading} />
        {isAdminOrHr || !stats.me ? (
          <StatCard icon={BarChart3} tone="bg-indigo-50 text-indigo-600 border-indigo-100" label="Average points" value={`${fmt(stats.avg)} pts`} note="Per ranked member" loading={loading} />
        ) : (
          <StatCard
            icon={Target} tone="bg-indigo-50 text-indigo-600 border-indigo-100" label="Your rank"
            value={`#${stats.myRank} of ${stats.n}`}
            note={stats.myRank === 1 ? 'You’re leading — keep it up' : `${fmt(stats.gapToNext)} pts to reach #${stats.myRank - 1}`}
            loading={loading}
          />
        )}
        <StatCard icon={CheckCircle2} tone="bg-emerald-50 text-emerald-600 border-emerald-100" label="Tasks completed" value={fmt(stats.tasks)} note="Across everyone on this board" loading={loading} />
      </section>

      {error && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
          <span className="flex items-center gap-2"><AlertTriangle size={15} aria-hidden="true" /> Couldn’t load the leaderboard.</span>
          <button type="button" onClick={() => fetchLeaderboard(hasLoaded.current ? 'switch' : 'initial')} className="cursor-pointer rounded-md px-2 py-1 font-semibold text-rose-700 hover:bg-rose-100">Retry</button>
        </div>
      )}

      {/* ================= Podium ================= */}
      {!loading && podium.length === 3 && (
        <section aria-label="Top three" className="rounded-2xl border border-[#E2E8F0] bg-gradient-to-b from-white to-[#F3F6FC] px-4 pb-0 pt-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:px-6 sm:pt-6">
          <div className="mb-5 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Trophy size={18} className="text-amber-500" aria-hidden="true" />
              <h2 className="font-display text-[16px] font-bold leading-snug text-[#0B1B3A]">Top performers</h2>
            </div>
            <span className="text-[11px] font-medium text-slate-500">Share = % of all points on this board</span>
          </div>
          {/* Visual order 2 · 1 · 3 on wider screens; 1 · 2 · 3 when stacked */}
          <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-3 sm:gap-3 lg:gap-5">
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
      <section className="flex flex-col rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <Award size={18} className="shrink-0 text-[#246BDE]" aria-hidden="true" />
            <div className="min-w-0">
              <h2 className="font-display text-[16px] font-bold leading-snug text-[#0B1B3A]">Full rankings</h2>
              <p className="mt-0.5 text-xs text-slate-500">Bars show points relative to the leader</p>
            </div>
          </div>
          {!loading && rankings.length > 0 && (
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold tabular-nums text-slate-600">{fmt(stats.n)} ranked</span>
          )}
        </div>

        {isAdminOrHr && (
          <p className="mt-4 flex items-start gap-2 rounded-lg border border-blue-100 bg-blue-50/60 px-3.5 py-2.5 text-xs text-slate-700">
            <ShieldCheck size={15} className="mt-px shrink-0 text-[#246BDE]" aria-hidden="true" />
            View only: admins and HR award merit points but don’t earn leaderboard points themselves.
          </p>
        )}

        {loading ? (
          <div className="mt-4 space-y-3" aria-hidden="true">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3 py-1.5">
                <span className="h-7 w-7 animate-pulse rounded-lg bg-slate-100" />
                <span className="h-9 w-9 animate-pulse rounded-full bg-slate-100" />
                <span className="h-3 flex-1 animate-pulse rounded bg-slate-100" />
                <span className="h-3 w-14 animate-pulse rounded bg-slate-100" />
              </div>
            ))}
          </div>
        ) : rankings.length === 0 ? (
          <div className="mt-4 flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 px-4 py-10 text-center">
            <span className="flex h-10 w-10 items-center justify-center rounded-full border border-blue-100 bg-blue-50 text-[#246BDE]"><Trophy size={18} aria-hidden="true" /></span>
            <p className="mt-3 text-sm font-semibold text-[#0F172A]">No rankings yet</p>
            <p className="mt-1 max-w-[280px] text-xs text-slate-500">Points appear here as soon as merit awards are given to {cohortLabel}.</p>
          </div>
        ) : (
          <ol className="mt-2 divide-y divide-slate-100">
            {rankings.map((m, idx) => {
              const rank = idx + 1;
              const tier = TIERS[rank];
              const share = Math.round((m.reward_points / maxPoints) * 100);
              const isYou = m.id === user?.id;
              return (
                <li
                  key={m.id}
                  aria-current={isYou ? 'true' : undefined}
                  className={`-mx-2 flex items-center gap-3 rounded-lg px-2 py-3 transition-colors sm:gap-4 ${isYou ? 'bg-blue-50/70 ring-1 ring-inset ring-blue-200' : 'hover:bg-slate-50'}`}
                >
                  <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold tabular-nums ${tier ? tier.medal : 'bg-slate-100 text-slate-600'}`} aria-label={`Rank ${rank}`}>
                    {rank}
                  </span>
                  <Avatar src={m.avatar_url} name={m.full_name} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate text-[13px] font-semibold text-[#0F172A]">{m.full_name}</span>
                        {isYou && <span className="shrink-0 rounded-full bg-[#246BDE] px-1.5 py-px text-[9.5px] font-bold uppercase text-white">You</span>}
                      </div>
                      <span className="shrink-0 font-display text-sm font-bold tabular-nums" style={{ color: rank === 1 ? TIERS[1].accent : C.navy }}>
                        {fmt(m.reward_points)} <span className="text-[11px] font-semibold text-slate-400">pts</span>
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center gap-3">
                      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
                        <span
                          className="block h-full rounded-full transition-[width] duration-700"
                          style={{ width: `${Math.max(m.reward_points > 0 ? 2 : 0, share)}%`, background: tier ? tier.bar : `linear-gradient(90deg, #6BA3F0 0%, ${C.blue} 100%)` }}
                        />
                      </span>
                      <span className="w-10 shrink-0 text-right text-[11px] tabular-nums text-slate-400">{share}%</span>
                    </div>
                    <p className="mt-1 truncate text-[11px] text-slate-500">
                      {m.designation || m.role} · {fmt(m.completed_tasks)} task{m.completed_tasks === 1 ? '' : 's'} completed
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        )}

        {!loading && stats.me && stats.myRank > 1 && (
          <div className="mt-4 flex items-center gap-2 border-t border-slate-100 pt-4 text-xs text-slate-600">
            <ArrowUp size={14} className="text-emerald-600" aria-hidden="true" />
            <span>
              You’re <strong className="text-[#0F172A]">#{stats.myRank}</strong> — earn <strong className="text-[#0F172A]">{fmt(stats.gapToNext + 1)} pts</strong> to move up a place.
            </span>
            <TrendingUp size={14} className="ml-auto text-slate-300" aria-hidden="true" />
          </div>
        )}
      </section>
      </div>
      </div>
    </div>
  );
}
