import React, { createElement, useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Link, Navigate } from 'react-router-dom';
import {
  Users, Clock, CheckCircle2, UserX, CalendarOff, Hourglass, ClipboardCheck, Wallet,
  UserPlus, CalendarCheck, Inbox, RefreshCw, ArrowRight, TrendingUp, AlertTriangle,
  ShieldAlert, ShieldCheck, MapPin, Cake, PartyPopper, Activity, Radar, CalendarClock,
  Sun, Sunrise, Sunset, Moon, CalendarDays, Clock3, ArrowUpRight, ChevronRight
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useRealtimeEvent, useWebSocket } from '../../context/WebSocketContext';
import { ProtectedAvatar } from '../../utils/fileClient';
import './adminCharts.css';

/* ------------------------------------------------------------------ */
/* Palette — navy shell + brand blue, status colours always labelled   */
/* ------------------------------------------------------------------ */

const C = {
  navyDark: '#07152F',
  navy: '#0B1B3A',
  blue: '#246BDE',
  blueHover: '#1A56B7',
  sky: '#9CC0F5',
  grid: '#EEF2F7'
};

const TONES = {
  blue: { chip: 'bg-blue-50 text-[#246BDE] border-blue-100', pill: 'bg-blue-50 text-[#1A56B7]' },
  emerald: { chip: 'bg-emerald-50 text-emerald-600 border-emerald-100', pill: 'bg-emerald-50 text-emerald-700' },
  rose: { chip: 'bg-rose-50 text-rose-600 border-rose-100', pill: 'bg-rose-50 text-rose-700' },
  amber: { chip: 'bg-amber-50 text-amber-600 border-amber-100', pill: 'bg-amber-50 text-amber-700' },
  indigo: { chip: 'bg-indigo-50 text-indigo-600 border-indigo-100', pill: 'bg-indigo-50 text-indigo-700' },
  sky: { chip: 'bg-sky-50 text-sky-600 border-sky-100', pill: 'bg-sky-50 text-sky-700' },
  teal: { chip: 'bg-teal-50 text-teal-600 border-teal-100', pill: 'bg-teal-50 text-teal-700' },
  slate: { chip: 'bg-slate-50 text-slate-500 border-slate-200', pill: 'bg-slate-100 text-slate-600' }
};

const ROLE_COLORS = { Staff: '#246BDE', Intern: '#6BA3F0', HR: '#4F46E5', Accountant: '#94A3B8' };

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
/* Building blocks                                                     */
/* ------------------------------------------------------------------ */

function Panel({ children, className = '' }) {
  return (
    <section className={`flex flex-col rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6 ${className}`}>
      {children}
    </section>
  );
}

// inlineAction: keep a compact action (e.g. a status badge) on the title row at every width
function PanelHeader({ icon, iconClass = 'text-[#246BDE]', title, subtitle, badge, action, inlineAction = false }) {
  return (
    <div className={`flex gap-3 border-b border-slate-100 pb-4 ${inlineAction ? 'flex-row items-center justify-between' : 'flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between'}`}>
      <div className={`flex min-w-0 items-center gap-2.5 ${inlineAction ? 'flex-1' : ''}`}>
        {icon && createElement(icon, { size: 18, className: `shrink-0 ${iconClass}`, 'aria-hidden': true })}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className={`font-display text-[16px] font-bold leading-snug text-[#0B1B3A] ${inlineAction ? 'truncate' : ''}`}>{title}</h2>
            {badge}
          </div>
          {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
        </div>
      </div>
      {inlineAction ? action && <div className="shrink-0">{action}</div> : action}
    </div>
  );
}

// Status pill with a leading dot; `pulse` animates it for live/attention states
const STATUS_DOT = { rose: 'bg-rose-500', emerald: 'bg-emerald-500', slate: 'bg-slate-400', amber: 'bg-amber-500' };
function StatusBadge({ tone = 'slate', pulse = false, children }) {
  const ring = { rose: 'border-rose-200', emerald: 'border-emerald-200', slate: 'border-slate-200', amber: 'border-amber-200' }[tone];
  return (
    <span className={`inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-[11.5px] font-semibold ${ring} ${TONES[tone].pill}`}>
      <span className="relative flex h-1.5 w-1.5" aria-hidden="true">
        {pulse && <span className={`shm-live-ping absolute inline-flex h-full w-full rounded-full opacity-70 ${STATUS_DOT[tone]}`} />}
        <span className={`relative inline-flex h-1.5 w-1.5 rounded-full ${STATUS_DOT[tone]}`} />
      </span>
      {children}
    </span>
  );
}

function Badge({ tone = 'slate', children, className = '' }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${TONES[tone].pill} ${className}`}>
      {children}
    </span>
  );
}

function FooterLink({ to, state, children }) {
  return (
    <Link
      to={to}
      state={state}
      className="group inline-flex shrink-0 items-center gap-1 rounded-md text-xs font-semibold text-[#246BDE] hover:text-[#1A56B7] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#246BDE]"
    >
      {children}
      <ArrowRight size={14} className="transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden="true" />
    </Link>
  );
}

function PanelFooter({ children }) {
  return (
    <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4 text-xs text-slate-500">
      {children}
    </div>
  );
}

function Segmented({ options, value, onChange, label, fluid = false }) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={`rounded-lg bg-slate-100 p-0.5 text-xs ${fluid ? 'grid w-full grid-cols-2 gap-0.5 min-[420px]:grid-cols-4 sm:inline-flex sm:w-auto sm:gap-0' : 'inline-flex'}`}
    >
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.value)}
            className={`inline-flex min-w-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-2.5 transition-colors focus-visible:outline-2 focus-visible:outline-[#246BDE] ${fluid ? 'h-9 px-2 sm:h-7 sm:px-2.5' : 'py-1'} ${active ? 'bg-white font-semibold text-[#246BDE] shadow-[0_1px_2px_rgba(15,23,42,0.08)]' : 'font-medium text-slate-600 hover:text-slate-900'}`}
          >
            <span className="truncate">{o.label}</span>
            {o.count !== undefined && (
              <span className={`min-w-[18px] shrink-0 rounded-full px-1.5 text-center text-[10px] font-bold leading-[18px] tabular-nums ${active ? 'bg-[#246BDE] text-white' : 'bg-white text-slate-500'}`}>
                {o.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

function WidgetError({ onRetry, label = 'this section' }) {
  return (
    <div role="alert" className="mt-4 flex items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
      <span className="flex items-center gap-2">
        <AlertTriangle size={15} className="shrink-0" aria-hidden="true" />
        Couldn’t load {label}.
      </span>
      <button type="button" onClick={onRetry} className="shrink-0 cursor-pointer rounded-md px-2 py-1 font-semibold text-rose-700 hover:bg-rose-100 focus-visible:outline-2 focus-visible:outline-rose-600">
        Retry
      </button>
    </div>
  );
}

function SkeletonRows({ rows = 4 }) {
  return (
    <div className="mt-4 space-y-3" aria-hidden="true">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3">
          <span className="h-8 w-8 animate-pulse rounded-full bg-slate-100" />
          <span className="h-3 flex-1 animate-pulse rounded bg-slate-100" />
          <span className="h-3 w-14 animate-pulse rounded bg-slate-100" />
        </div>
      ))}
    </div>
  );
}

function EmptyState({ icon, title, hint }) {
  return (
    <div className="mt-4 flex flex-1 flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 px-4 py-7 text-center">
      <span className="flex h-10 w-10 items-center justify-center rounded-full border border-blue-100 bg-blue-50 text-[#246BDE]">
        {createElement(icon, { size: 18, 'aria-hidden': true })}
      </span>
      <p className="mt-3 text-sm font-semibold text-[#0F172A]">{title}</p>
      {hint && <p className="mt-1 max-w-[280px] text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

function Avatar({ src, name, size = 'h-8 w-8' }) {
  return (
    <span className={`${size} flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-blue-50 text-[11px] font-semibold text-[#1A56B7] ring-1 ring-slate-200`}>
      <ProtectedAvatar src={src} alt={name} fallback={(name || '?').charAt(0).toUpperCase()} className="h-full w-full rounded-full object-cover" />
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* KPI card                                                            */
/* ------------------------------------------------------------------ */

function KpiCard({ to, icon, tone, label, value, pill, pillTone, pillIcon, note, footer, loading, error }) {
  return (
    <Link
      to={to}
      className="group flex flex-col justify-between rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-[box-shadow,border-color] duration-200 hover:border-[#BFD3F5] hover:shadow-[0_10px_24px_-14px_rgba(36,107,222,0.45)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#246BDE]"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</span>
          {loading ? (
            <span className="mt-1.5 block h-7 w-20 animate-pulse rounded-md bg-slate-100" />
          ) : error ? (
            <span className="mt-1.5 flex items-center gap-1.5 text-sm font-medium text-rose-700">
              <AlertTriangle size={15} aria-hidden="true" /> Unavailable
            </span>
          ) : (
            <p className="mt-1 text-2xl font-bold tracking-tight text-[#0F172A] tabular-nums">{value}</p>
          )}
        </div>
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${TONES[tone].chip}`}>
          {createElement(icon, { size: 19, 'aria-hidden': true })}
        </span>
      </div>
      <div className="mt-4 flex min-h-[22px] items-center gap-2 border-t border-slate-100 pt-3 text-[11px]">
        {loading || error ? (
          <span className="text-slate-400">{loading ? 'Loading…' : 'Try refreshing'}</span>
        ) : footer || (
          <>
            {pill !== undefined && (
              <span className={`inline-flex shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 font-semibold ${TONES[pillTone || tone].pill}`}>
                {pillIcon && createElement(pillIcon, { size: 12, 'aria-hidden': true })}
                {pill}
              </span>
            )}
            <span className="truncate text-slate-500">{note}</span>
          </>
        )}
      </div>
    </Link>
  );
}

/* ------------------------------------------------------------------ */
/* Charts                                                              */
/* ------------------------------------------------------------------ */

// Smooth path through points (Catmull-Rom -> cubic Bézier), clamped to the plot box
function smoothPath(pts, minY, maxY) {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M${pts[0][0]},${pts[0][1]}`;
  const clamp = (v) => Math.min(maxY, Math.max(minY, v));
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] || p2;
    const t = 0.18;
    const c1x = p1[0] + (p2[0] - p0[0]) * t;
    const c1y = clamp(p1[1] + (p2[1] - p0[1]) * t);
    const c2x = p2[0] - (p3[0] - p1[0]) * t;
    const c2y = clamp(p2[1] - (p3[1] - p1[1]) * t);
    d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return d;
}

// Area + line trend: one series over time, today emphasised, headcount reference
function AttendanceChart({ days, headcount }) {
  const [hover, setHover] = useState(null);
  // Measure the plot width so x-axis labels thin out to fit and never collide
  // (notably on narrow phone screens for the 2-week / 1-month ranges).
  const axisRef = useRef(null);
  const [axisW, setAxisW] = useState(0);
  useEffect(() => {
    const el = axisRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width;
      if (w) setAxisW(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const top = Math.max(1, headcount, ...days.map((d) => d.present));
  const step = Math.max(1, Math.ceil(top / 4 / (top > 40 ? 10 : 1)) * (top > 40 ? 10 : 1));
  const max = step * 4;
  const ticks = [4, 3, 2, 1, 0].map((i) => i * step);
  const dense = days.length > 14;

  // Plot box in viewBox units; x has inner padding so end points aren't clipped
  const W = 1000;
  const H = 240;
  const padX = 24;
  const n = days.length;
  const xAt = (i) => (n === 1 ? W / 2 : padX + (i * (W - padX * 2)) / (n - 1));
  const yAt = (v) => H - (v / max) * H;
  const pts = days.map((d, i) => [xAt(i), yAt(d.present)]);
  const line = smoothPath(pts, 0, H);
  const area = pts.length ? `${line} L${pts[pts.length - 1][0]},${H} L${pts[0][0]},${H} Z` : '';
  const pctX = (x) => `${(x / W) * 100}%`;
  const pctY = (y) => `${(y / H) * 100}%`;
  const todayIdx = days.findIndex((d) => d.isToday); // -1 on a Sunday
  const hc = headcount > 0 ? yAt(headcount) : null;
  const active = hover ?? null;
  const tip = active !== null ? days[active] : null;
  const prev = active !== null && active > 0 ? days[active - 1] : null;
  const delta = tip && prev ? tip.present - prev.present : null;

  return (
    <div className="mt-4">
      <div className="mb-3 flex flex-wrap items-center justify-end gap-x-5 gap-y-1 text-xs text-slate-600">
        <span className="flex items-center gap-1.5"><span className="h-[3px] w-4 rounded-full bg-[#246BDE]" aria-hidden="true" /> Present</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-[#246BDE] ring-2 ring-blue-100" aria-hidden="true" /> Today</span>
        <span className="flex items-center gap-1.5"><span className="h-0 w-4 border-t-2 border-dashed border-slate-300" aria-hidden="true" /> Headcount</span>
      </div>

      <div className="flex" aria-hidden="true">
        {/* Y axis */}
        <div className="flex h-56 w-9 flex-col justify-between pr-2 text-right text-[11px] tabular-nums text-slate-400">
          {ticks.map((t) => <span key={t} className="leading-none">{t}</span>)}
        </div>

        <div className="relative flex-1">
          <div className="relative h-56" onMouseLeave={() => setHover(null)}>
            {/* Grid */}
            {ticks.map((t, i) => (
              <span key={t} className="pointer-events-none absolute inset-x-0 border-t" style={{ top: `${(i / 4) * 100}%`, borderColor: i === 4 ? '#E2E8F0' : C.grid }} />
            ))}

            <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="shm-chart-reveal absolute inset-0 h-full w-full overflow-visible">
              <defs>
                <linearGradient id="shm-trend-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#246BDE" stopOpacity="0.32" />
                  <stop offset="60%" stopColor="#246BDE" stopOpacity="0.08" />
                  <stop offset="100%" stopColor="#246BDE" stopOpacity="0" />
                </linearGradient>
                <linearGradient id="shm-trend-stroke" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#7FB0F2" />
                  <stop offset="100%" stopColor="#1A56B7" />
                </linearGradient>
                <filter id="shm-trend-glow" x="-5%" y="-20%" width="110%" height="140%">
                  <feGaussianBlur stdDeviation="4" />
                </filter>
              </defs>

              {/* Headcount reference */}
              {hc !== null && (
                <line x1="0" x2={W} y1={hc} y2={hc} stroke="#CBD5E1" strokeWidth="1.5" strokeDasharray="6 6" vectorEffect="non-scaling-stroke" />
              )}

              {/* Crosshair */}
              {active !== null && (
                <line x1={pts[active][0]} x2={pts[active][0]} y1="0" y2={H} stroke="#246BDE" strokeOpacity="0.35" strokeWidth="1" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
              )}

              <path d={area} fill="url(#shm-trend-fill)" />
              {/* Soft glow under the line */}
              <path d={line} fill="none" stroke="#246BDE" strokeOpacity="0.35" strokeWidth="6" filter="url(#shm-trend-glow)" vectorEffect="non-scaling-stroke" />
              <path d={line} fill="none" stroke="url(#shm-trend-stroke)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            </svg>

            {/* Headcount label */}
            {hc !== null && (
              <span className="pointer-events-none absolute right-1 -translate-y-full rounded bg-white/90 px-1.5 pb-0.5 text-[10px] font-semibold text-slate-500" style={{ top: pctY(hc) }}>
                Headcount {headcount}
              </span>
            )}

            {/* Points (HTML so they stay round at any width) */}
            {pts.map(([x, y], i) => {
              const isToday = i === todayIdx;
              const isActive = active === i;
              if (!isToday && !isActive && dense) return null;
              return (
                <span
                  key={days[i].key}
                  className={`pointer-events-none absolute rounded-full ${isToday ? 'shm-chart-halo h-3.5 w-3.5 bg-[#246BDE] ring-[3px] ring-white shadow-[0_2px_8px_rgba(36,107,222,0.55)]' : isActive ? 'h-3 w-3 bg-white ring-[2.5px] ring-[#246BDE]' : 'shm-chart-fade h-2 w-2 bg-white ring-2 ring-[#7FB0F2]'}`}
                  style={{ left: pctX(x), top: pctY(y), transform: 'translate(-50%, -50%)' }}
                />
              );
            })}

            {/* Today value chip */}
            {todayIdx >= 0 && active === null && (
              <span
                className="shm-chart-fade pointer-events-none absolute whitespace-nowrap rounded-full bg-[#0B1B3A] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-white shadow-md"
                style={{ left: pctX(pts[todayIdx][0]), top: `calc(${pctY(pts[todayIdx][1])} - 22px)`, transform: 'translate(-50%, -50%)' }}
              >
                {days[todayIdx].present}
              </span>
            )}

            {/* Hit columns (wider than the marks) */}
            <div className="absolute inset-0 flex">
              {days.map((d, i) => (
                <span key={d.key} className="h-full flex-1 cursor-crosshair" onMouseEnter={() => setHover(i)} />
              ))}
            </div>

            {/* Tooltip */}
            {tip && (
              <div
                className="shm-chart-tip pointer-events-none absolute z-10 min-w-[150px] rounded-xl px-3 py-2.5 text-xs text-white"
                style={{
                  left: pctX(pts[active][0]),
                  top: `calc(${pctY(pts[active][1])} - 14px)`,
                  transform: `translate(${active > n * 0.75 ? '-100%' : active < n * 0.25 ? '0%' : '-50%'}, -100%)`
                }}
              >
                <p className="font-semibold text-white">{tip.label}</p>
                <p className="mt-1.5 flex items-baseline gap-1.5">
                  <span className="text-lg font-bold leading-none tabular-nums">{tip.present}</span>
                  <span className="text-[#9CC0F5]">present · {pct(tip.present, headcount)}%</span>
                </p>
                {delta !== null && (
                  <p className={`mt-1 text-[11px] font-medium ${delta > 0 ? 'text-emerald-300' : delta < 0 ? 'text-rose-300' : 'text-slate-300'}`}>
                    {delta > 0 ? '▲' : delta < 0 ? '▼' : '•'} {Math.abs(delta)} vs previous day
                  </p>
                )}
              </div>
            )}
          </div>

          {/* X axis: labels thinned to the measured width so they never collide */}
          <div ref={axisRef} className="relative mt-2 h-4 text-[10px] font-medium sm:text-[11px]">
            {(() => {
              // Short labels ("30") are ~22px; full labels ("Tue 1") ~46px.
              const useShort = n > 7;
              const perLabel = useShort ? 24 : 48;
              const fit = Math.max(3, Math.floor((axisW || 300) / perLabel));
              const stepN = Math.max(1, Math.ceil(n / fit));
              const guard = Math.max(1, Math.round(stepN * 0.7)); // keep regular labels clear of "Today"
              return days.map((d, i) => {
                const isToday = i === todayIdx;
                if (!isToday) {
                  if (i % stepN !== 0) return null;
                  if (todayIdx >= 0 && Math.abs(i - todayIdx) < guard) return null; // avoid overlap with Today
                }
                return (
                  <span
                    key={d.key}
                    className={`absolute -translate-x-1/2 whitespace-nowrap tabular-nums ${isToday ? 'font-bold text-[#246BDE]' : active === i ? 'text-[#0F172A]' : 'text-slate-500'}`}
                    style={{ left: pctX(xAt(i)) }}
                  >
                    {isToday ? `Today ${d.date}` : useShort ? d.date : `${d.short} ${d.date}`}
                  </span>
                );
              });
            })()}
          </div>
        </div>
      </div>

      <table className="sr-only">
        <caption>Employees present per working day</caption>
        <thead><tr><th scope="col">Day</th><th scope="col">Present</th><th scope="col">Share of employees</th></tr></thead>
        <tbody>
          {days.map((d) => <tr key={d.key}><th scope="row">{d.label}</th><td>{d.present}</td><td>{pct(d.present, headcount)}%</td></tr>)}
        </tbody>
      </table>
    </div>
  );
}

// Donut with rounded arcs, surface gaps and a draw-in
function Donut({ segments, total, size = 72, label }) {
  const r = 15;
  const circ = 2 * Math.PI * r;
  const gap = 1.4;
  const visible = segments.filter((s) => s.value > 0);
  let offset = 0;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox="0 0 36 36" className="-rotate-90" style={{ width: size, height: size }} aria-hidden="true">
        <circle cx="18" cy="18" r={r} fill="none" stroke="#EEF2F7" strokeWidth="4.5" />
        {total > 0 && visible.map((s) => {
          const len = (s.value / total) * circ;
          const dash = visible.length > 1 ? Math.max(0.01, len - gap) : len;
          const el = (
            <circle
              key={s.key}
              cx="18" cy="18" r={r} fill="none" stroke={s.color} strokeWidth="4.5"
              strokeLinecap={visible.length > 1 ? 'round' : 'butt'}
              strokeDasharray={`${dash} ${circ}`}
              strokeDashoffset={-(offset + (visible.length > 1 ? gap / 2 : 0))}
              className="shm-chart-arc"
            />
          );
          offset += len;
          return el;
        })}
      </svg>
      <span className="absolute inset-[9px] flex flex-col items-center justify-center rounded-full bg-white shadow-[inset_0_1px_3px_rgba(15,23,42,0.08)]">
        <span className="text-[15px] font-bold leading-none tabular-nums text-[#0F172A]">{label}</span>
        <span className="mt-0.5 text-[9px] font-semibold uppercase tracking-wider text-slate-400">total</span>
      </span>
    </div>
  );
}

// Segmented bar for one whole, glossy segments, hover focus, legend chips
function SplitBar({ segments, total }) {
  const [hover, setHover] = useState(null);
  const sum = Math.max(1, total);
  const visible = segments.filter((s) => s.value > 0);
  return (
    <div>
      <div
        className="relative flex h-5 w-full gap-[3px] rounded-full bg-slate-100 p-[3px] shadow-[inset_0_1px_2px_rgba(15,23,42,0.08)]"
        role="img"
        aria-label={segments.map((s) => `${s.label}: ${s.value}`).join(', ')}
      >
        {visible.map((s, i) => (
          <span
            key={s.key}
            className={`shm-chart-gloss shm-chart-grow relative h-full cursor-default transition-opacity duration-200 ${i === 0 ? 'rounded-l-full' : 'rounded-l-[3px]'} ${i === visible.length - 1 ? 'rounded-r-full' : 'rounded-r-[3px]'}`}
            style={{ width: `${(s.value / sum) * 100}%`, backgroundColor: s.color, opacity: hover === null || hover === s.key ? 1 : 0.35, animationDelay: `${200 + i * 90}ms` }}
            onMouseEnter={() => setHover(s.key)}
            onMouseLeave={() => setHover(null)}
          >
            {hover === s.key && (
              <span className="shm-chart-tip pointer-events-none absolute bottom-full left-1/2 z-10 mb-2.5 -translate-x-1/2 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs text-white">
                <span className="font-semibold">{s.label}</span> · {s.value} ({pct(s.value, sum)}%)
              </span>
            )}
          </span>
        ))}
      </div>
      <ul className="mt-4 grid grid-cols-2 gap-2">
        {segments.map((s) => (
          <li
            key={s.key}
            className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs transition-colors duration-200 ${hover === s.key ? 'border-blue-200 bg-blue-50/60' : 'border-slate-100 bg-slate-50/60'}`}
            onMouseEnter={() => s.value > 0 && setHover(s.key)}
            onMouseLeave={() => setHover(null)}
          >
            <span className="h-2.5 w-2.5 shrink-0 rounded-full ring-2 ring-white" style={{ background: s.color, boxShadow: `0 0 0 1px ${s.color}33` }} aria-hidden="true" />
            <span className="flex-1 truncate text-slate-600">{s.label}</span>
            <span className="font-bold tabular-nums text-[#0F172A]">{s.value}</span>
            <span className="w-8 text-right text-[11px] tabular-nums text-slate-400">{pct(s.value, sum)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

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

  const splitSegments = [
    { key: 'ontime', label: 'On time', value: onTimeCount, color: C.blue },
    { key: 'late', label: 'Late', value: lateCount, color: '#F59E0B' },
    { key: 'leave', label: 'On leave', value: onLeaveTodayCount, color: '#6366F1' },
    { key: 'none', label: 'Not checked in', value: notCheckedInCount, color: '#CBD5E1' }
  ];

  const ghostBtn = 'shm-hero-ghost inline-flex h-10 items-center gap-2 rounded-xl px-3.5 text-[13px] font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

  return (
    <div className="mx-auto flex w-full max-w-[1480px] flex-col gap-6 pb-8">

      {/* ================= Welcome banner ================= */}
      <section className="shm-hero relative overflow-hidden rounded-[22px] text-white" aria-labelledby="shm-hero-title">
        {/* Decorative layers */}
        <div className="pointer-events-none absolute inset-0" aria-hidden="true">
          <div className="shm-hero-mesh absolute inset-0" />
          <div className="shm-hero-grid absolute inset-0" />
          <div className="shm-hero-rings absolute -right-28 -top-44 h-[520px] w-[520px]" />
          <div className="shm-hero-sweep absolute inset-0" />
        </div>

        <div className="relative z-10 grid gap-6 p-6 sm:p-7 xl:grid-cols-[minmax(0,1fr)_auto] xl:items-center xl:gap-10">
          {/* Left: identity, greeting, meta, actions */}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="shm-hero-pill inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#BFD6F7]">
                <ShieldCheck size={13} className="text-[#7FB0F2]" aria-hidden="true" />
                Admin command center
              </span>
              <span className={`shm-hero-pill inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium ${isConnected ? 'text-emerald-200' : 'text-slate-300'}`}>
                <span className="relative flex h-2 w-2" aria-hidden="true">
                  {isConnected && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-70" />}
                  <span className={`relative inline-flex h-2 w-2 rounded-full ${isConnected ? 'bg-emerald-400' : 'bg-slate-400'}`} />
                </span>
                {isConnected ? 'Live updates on' : 'Live updates paused'}
              </span>
            </div>

            <div className="mt-4 flex items-start gap-3.5">
              <span className="shm-hero-daytime mt-1 hidden h-11 w-11 shrink-0 items-center justify-center rounded-2xl sm:flex" aria-hidden="true">
                {createElement(DaytimeIcon, { size: 22 })}
              </span>
              <div className="min-w-0">
                <h1 id="shm-hero-title" className="font-display text-[24px] font-extrabold leading-tight tracking-tight sm:text-[28px]">
                  <span className="font-semibold text-[#A9C7F2]">{greeting},</span>{' '}
                  <span className="shm-hero-name">{user.full_name || 'Admin'}</span>
                </h1>
                <p className="mt-1.5 text-sm text-[#B5C7E3]">Here’s what’s happening across SHM Technologies today.</p>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
              <span className="shm-hero-chip inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[#DCE7F8]">
                <CalendarDays size={14} className="text-[#7FB0F2]" aria-hidden="true" /> {todayLabel}
              </span>
              <span className="shm-hero-chip inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[#DCE7F8]" aria-live="polite">
                <Clock3 size={14} className="text-[#7FB0F2]" aria-hidden="true" /> Updated {timeAgo(lastUpdated, now)}
              </span>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              <Link to="/admin/employees" state={{ openAddEmployee: true }} className="group inline-flex h-10 items-center gap-2 rounded-xl bg-white px-4 text-[13px] font-semibold text-[#0B1B3A] shadow-[0_8px_20px_-10px_rgba(0,0,0,0.7)] transition-colors hover:bg-[#EAF2FD] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
                <UserPlus size={16} className="text-[#246BDE]" aria-hidden="true" /> Add employee
              </Link>
              <Link to="/admin/attendance" className={ghostBtn}>
                <CalendarCheck size={16} className="text-[#9CC0F5]" aria-hidden="true" /> Attendance log
              </Link>
              <Link to="/admin/requests" className={ghostBtn}>
                <Inbox size={16} className="text-amber-300" aria-hidden="true" /> Review requests
                {totalPendingApprovals > 0 && (
                  <span className="ml-0.5 rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold leading-none text-[#0B1B3A]">{totalPendingApprovals}</span>
                )}
              </Link>
              <button type="button" onClick={refresh} disabled={refreshing} aria-busy={refreshing} className={`${ghostBtn} cursor-pointer disabled:opacity-60`}>
                <RefreshCw size={15} className={`text-[#9CC0F5] ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
                {refreshing ? 'Refreshing…' : 'Refresh'}
              </button>
            </div>
          </div>

          {/* Right: today at a glance */}
          <div className="shm-hero-glass rounded-2xl p-4 sm:p-5 xl:w-[380px]">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#9CB4DA]">Today at a glance</p>
              <Link to="/admin/attendance" className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-[#9CC0F5] transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-white">
                View <ArrowRight size={12} aria-hidden="true" />
              </Link>
            </div>

            <div className="mt-3 flex items-center gap-4">
              <div className="relative h-[92px] w-[92px] shrink-0" role="img" aria-label={`${presentCount} of ${activeEmployeesCount} employees checked in, ${attendanceRate} percent`}>
                <svg viewBox="0 0 36 36" className="h-full w-full -rotate-90" aria-hidden="true">
                  <defs>
                    <linearGradient id="shm-hero-ring" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor="#B9D4FA" />
                      <stop offset="100%" stopColor="#246BDE" />
                    </linearGradient>
                  </defs>
                  <circle cx="18" cy="18" r="16" fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="2.6" />
                  <circle
                    cx="18" cy="18" r="16" fill="none" stroke="url(#shm-hero-ring)" strokeWidth="2.6" strokeLinecap="round"
                    strokeDasharray={`${(initialLoad ? 0 : attendanceRate) / 100 * 100.53} 100.53`}
                    className="shm-chart-arc shm-hero-ring-glow"
                  />
                </svg>
                <span className="absolute inset-0 flex flex-col items-center justify-center leading-none">
                  <span className="text-[20px] font-bold tabular-nums">{initialLoad ? '—' : `${attendanceRate}%`}</span>
                  <span className="mt-1 text-[10px] font-medium text-[#9CB4DA]">in</span>
                </span>
              </div>

              <div className="min-w-0 flex-1">
                <p className="text-[28px] font-bold leading-none tabular-nums">
                  {initialLoad ? '—' : presentCount}
                  <span className="text-base font-medium text-[#9CB4DA]"> / {activeEmployeesCount}</span>
                </p>
                <p className="mt-1 text-xs text-[#B5C7E3]">employees present</p>
                {/* Mini split: on time / late / leave / not in */}
                <div className="mt-2.5 flex h-1.5 w-full gap-[2px] overflow-hidden rounded-full bg-white/10" aria-hidden="true">
                  {!initialLoad && splitSegments.filter((seg) => seg.value > 0).map((seg) => (
                    <span key={seg.key} className="shm-chart-grow h-full" style={{ width: `${pct(seg.value, Math.max(1, activeEmployeesCount))}%`, background: seg.key === 'none' ? 'rgba(255,255,255,0.22)' : seg.color }} />
                  ))}
                </div>
                <p className="mt-1.5 flex flex-wrap gap-x-2.5 text-[11px] text-[#B5C7E3]">
                  <span><span className="font-semibold tabular-nums text-white">{onTimeCount}</span> on time</span>
                  <span><span className="font-semibold tabular-nums text-amber-200">{lateCount}</span> late</span>
                  {onLeaveTodayCount > 0 && <span><span className="font-semibold tabular-nums text-indigo-200">{onLeaveTodayCount}</span> leave</span>}
                </p>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2">
              <Link to="/admin/requests" className="shm-hero-stat group relative overflow-hidden rounded-xl py-2.5 pl-3.5 pr-3 focus-visible:outline-2 focus-visible:outline-white">
                <span className={`absolute inset-y-2 left-0 w-[3px] rounded-r-full ${totalPendingApprovals > 0 ? 'bg-amber-400' : 'bg-emerald-400'}`} aria-hidden="true" />
                <span className="flex items-center justify-between text-[11px] text-[#B5C7E3]">
                  <span className="flex items-center gap-1.5"><Hourglass size={13} className="text-amber-300" aria-hidden="true" /> Approvals</span>
                  <ArrowUpRight size={13} className="-translate-x-1 opacity-0 transition-[opacity,transform] duration-200 group-hover:translate-x-0 group-hover:opacity-100" aria-hidden="true" />
                </span>
                <span className="mt-1 flex items-baseline gap-1.5">
                  <span className="text-xl font-bold tabular-nums">{initialLoad ? '—' : totalPendingApprovals}</span>
                  <span className="truncate text-[11px] text-[#9CB4DA]">{totalPendingApprovals > 0 ? 'awaiting decision' : 'all clear'}</span>
                </span>
              </Link>
              <Link to="/admin/security" className="shm-hero-stat group relative overflow-hidden rounded-xl py-2.5 pl-3.5 pr-3 focus-visible:outline-2 focus-visible:outline-white">
                <span className={`absolute inset-y-2 left-0 w-[3px] rounded-r-full ${securitySummary.activeCount > 0 ? 'bg-rose-400' : 'bg-emerald-400'}`} aria-hidden="true" />
                <span className="flex items-center justify-between text-[11px] text-[#B5C7E3]">
                  <span className="flex items-center gap-1.5">
                    {createElement(securitySummary.activeCount > 0 ? ShieldAlert : ShieldCheck, { size: 13, className: securitySummary.activeCount > 0 ? 'text-rose-300' : 'text-emerald-300', 'aria-hidden': true })}
                    Open alerts
                  </span>
                  <ArrowUpRight size={13} className="-translate-x-1 opacity-0 transition-[opacity,transform] duration-200 group-hover:translate-x-0 group-hover:opacity-100" aria-hidden="true" />
                </span>
                <span className="mt-1 flex items-baseline gap-1.5">
                  <span className="text-xl font-bold tabular-nums">{initialLoad || errors.security ? '—' : securitySummary.activeCount}</span>
                  <span className="truncate text-[11px] text-[#9CB4DA]">{securitySummary.activeCount > 0 ? 'need attention' : 'all clear'}</span>
                </span>
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ================= 8 KPI cards ================= */}
      <section className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4" aria-label="Key figures">
        <KpiCard
          to="/admin/employees" icon={Users} tone="blue" label="Total workforce" value={totalEmployeesCount.toLocaleString('en-IN')}
          pill={joinedThisMonth > 0 ? `+${joinedThisMonth}` : `${activeEmployeesCount} active`}
          pillTone={joinedThisMonth > 0 ? 'emerald' : 'blue'} pillIcon={joinedThisMonth > 0 ? TrendingUp : undefined}
          note={joinedThisMonth > 0 ? `joined this month · ${activeEmployeesCount} active` : 'No new joiners this month'}
          loading={initialLoad} error={errors.employees}
        />
        <KpiCard
          to="/admin/attendance" icon={CheckCircle2} tone="emerald" label="Present today" value={presentCount}
          pill={`${attendanceRate}% checked in`} note={`${onTimeCount} on time · ${lateCount} late`}
          loading={initialLoad} error={errors.attendance}
        />
        <KpiCard
          to="/admin/attendance" icon={UserX} tone="rose" label="Not checked in" value={notCheckedInCount}
          pill={`${pct(notCheckedInCount, activeEmployeesCount)}% of active`} note="Excludes approved leave"
          loading={initialLoad} error={errors.attendance || errors.employees}
        />
        <KpiCard
          to="/admin/attendance" icon={Clock} tone="amber" label="Late arrivals" value={lateCount}
          pill={presentCount > 0 ? `${pct(lateCount, presentCount)}% of check-ins` : 'No check-ins yet'} note="Against each person’s shift"
          loading={initialLoad} error={errors.attendance}
        />
        <KpiCard
          to="/admin/requests?tab=leave" icon={CalendarOff} tone="indigo" label="On leave today" value={onLeaveTodayCount}
          pill={`${upcomingLeaveCount} upcoming`} note="Approved leave in the next 7 days"
          loading={initialLoad} error={errors.approvedLeaves}
        />
        <KpiCard
          to="/admin/requests" icon={Hourglass} tone="amber" label="Pending approvals" value={totalPendingApprovals}
          pill={totalPendingApprovals > 0 ? 'Action needed' : 'All clear'} pillTone={totalPendingApprovals > 0 ? 'rose' : 'emerald'}
          note={`${leaveRequests.length} leave · ${attendanceRequests.length} attendance · ${fieldVisitRequests.length} field`}
          loading={initialLoad} error={queueErrors}
        />
        <KpiCard
          to="/admin/tasks" icon={ClipboardCheck} tone="sky" label="Active tasks" value={taskStats.active}
          pill={`${taskStats.review} in review`} pillTone="blue" note={`${taskStats.done} completed overall`}
          loading={initialLoad} error={errors.tasks}
        />
        <KpiCard
          to="/admin/payroll" icon={Wallet} tone="teal" label="Monthly payroll" value={inr.format(monthlyGross)}
          pill={`${payrollSummary.processedCount}/${payrollSummary.totalEmployees} processed`} pillTone="emerald" note="Gross, active employees"
          loading={initialLoad} error={errors.employees}
        />
      </section>

      {/* ================= Attendance trend + workforce ================= */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <Panel className="lg:col-span-8">
          <PanelHeader
            title="Attendance & presence trends"
            subtitle="Employees checked in per working day"
            action={
              <Segmented
                label="Trend range"
                value={range}
                onChange={setRange}
                options={RANGES.map((r) => ({ value: r, label: RANGE_LABELS[r] }))}
              />
            }
          />
          {errors.trend ? (
            <WidgetError onRetry={refresh} label="the attendance trend" />
          ) : initialLoad ? (
            <div className="mt-4 h-64 animate-pulse rounded-lg bg-slate-50" aria-hidden="true" />
          ) : (
            <AttendanceChart days={trendDays} headcount={trendHeadcount} />
          )}
          <PanelFooter>
            {trendSummary && !errors.trend ? (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-600">
                <span>Average attendance: <strong className="font-semibold text-[#0F172A]">{trendSummary.avg}%</strong></span>
                <span className="text-slate-300" aria-hidden="true">•</span>
                <span>Highest: <strong className="font-semibold text-emerald-700">{trendSummary.best.short} {trendSummary.best.date} ({pct(trendSummary.best.present, trendHeadcount)}%)</strong></span>
                <span className="text-slate-300" aria-hidden="true">•</span>
                <span>Lowest: <strong className="font-medium text-slate-700">{trendSummary.worst.short} {trendSummary.worst.date} ({pct(trendSummary.worst.present, trendHeadcount)}%)</strong></span>
              </div>
            ) : <span />}
            <FooterLink to="/admin/attendance">Open attendance log</FooterLink>
          </PanelFooter>
        </Panel>

        <Panel className="lg:col-span-4">
          <PanelHeader
            title="Workforce by role"
            subtitle={`${roleTotal} employees across ${roleSegments.filter((s) => s.value > 0).length} roles`}
          />
          {errors.employees ? (
            <WidgetError onRetry={refresh} label="employees" />
          ) : initialLoad ? (
            <SkeletonRows rows={4} />
          ) : (
            <>
              <div className="my-4 flex items-center justify-between rounded-xl border border-slate-200/60 bg-slate-50 p-3">
                <div className="flex items-center gap-3">
                  <Donut segments={roleSegments} total={roleTotal} label={roleTotal} size={76} />
                  <div>
                    <p className="text-xs font-semibold leading-tight text-[#0F172A]">Headcount distribution</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">{pct(activeEmployeesCount, totalEmployeesCount)}% of workforce active</p>
                  </div>
                </div>
                <Badge tone="emerald" className="border border-emerald-100">{activeEmployeesCount} active</Badge>
              </div>
              <ul className="space-y-3">
                {roleSegments.map((s) => (
                  <li key={s.key}>
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="flex items-center gap-1.5 font-medium text-slate-800">
                        <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} aria-hidden="true" />
                        {s.label}
                      </span>
                      <span className="font-semibold tabular-nums text-[#0F172A]">
                        {s.value} <span className="text-[11px] font-normal text-slate-400">({pct(s.value, roleTotal)}%)</span>
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 shadow-[inset_0_1px_1px_rgba(15,23,42,0.06)]">
                      <div
                        className="shm-chart-grow h-full rounded-full"
                        style={{
                          width: `${pct(s.value, roleTotal)}%`,
                          background: `linear-gradient(90deg, ${s.color}99 0%, ${s.color} 100%)`,
                          boxShadow: `0 0 10px -1px ${s.color}88`
                        }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
          <div className="pt-5" />
          <PanelFooter>
            <span>Admins excluded</span>
            <FooterLink to="/admin/employees">Employee directory</FooterLink>
          </PanelFooter>
        </Panel>
      </section>

      {/* ================= Live check-in stream ================= */}
      <section className="rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="relative flex h-2.5 w-2.5" aria-hidden="true">
              {isConnected && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />}
              <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${isConnected ? 'bg-emerald-500' : 'bg-slate-400'}`} />
            </span>
            <h2 className="font-display text-[15px] font-bold leading-snug text-[#0B1B3A]">Live check-in stream</h2>
            <span className="hidden text-xs text-slate-500 sm:inline">
              (Synced {timeAgo(lastUpdated, now)} • {presentCount} checked in today)
            </span>
          </div>
          <FooterLink to="/admin/attendance">View all activity</FooterLink>
        </div>
        {errors.attendance ? (
          <WidgetError onRetry={refresh} label="check-ins" />
        ) : initialLoad ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5" aria-hidden="true">
            {Array.from({ length: 5 }).map((_, i) => <span key={i} className="h-[54px] animate-pulse rounded-lg bg-slate-50" />)}
          </div>
        ) : recentCheckIns.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-200 px-4 py-5 text-center text-xs text-slate-500">
            No check-ins yet today. They appear here the moment employees punch in.
          </p>
        ) : (
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
            {recentCheckIns.map((p) => {
              const late = p.isLate || p.is_late || p.status === 'Late';
              const emp = empById.get(p.user_id);
              const dist = p.distance_from_office;
              const where = dist !== null && dist !== undefined && dist !== '' ? `${Math.round(Number(dist))} m from office` : (p.designation || p.role);
              return (
                <li key={p.photo_id || `${p.user_id}-${p.punch_in_time}`} className="flex items-center justify-between gap-2.5 rounded-lg border border-slate-200/80 bg-slate-50 p-2.5 transition-colors hover:bg-slate-100/70">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Avatar src={emp?.avatar_url} name={p.full_name} />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold leading-tight text-[#0F172A]">{p.full_name || 'Employee'}</p>
                      <p className="mt-0.5 truncate text-[10px] leading-tight text-slate-500">{formatTime(p.punch_in_time)} • {where}</p>
                    </div>
                  </div>
                  <span className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${late ? 'border-amber-100 bg-amber-50 text-amber-700' : 'border-emerald-100 bg-emerald-50 text-emerald-700'}`}>
                    {late ? 'Late' : 'On time'}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* ================= Approvals + today / celebrations ================= */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <Panel className="lg:col-span-7">
          <PanelHeader
            title="Pending approval queue"
            badge={totalPendingApprovals > 0 && <Badge tone="rose">{totalPendingApprovals} waiting</Badge>}
            action={
              <Segmented
                fluid
                label="Filter requests"
                value={queueFilter}
                onChange={setQueueFilter}
                options={[
                  { value: 'all', label: 'All', count: totalPendingApprovals },
                  { value: 'leave', label: 'Leave', count: leaveRequests.length },
                  { value: 'attendance', label: 'Attendance', count: attendanceRequests.length },
                  { value: 'field', label: 'Field', count: fieldVisitRequests.length }
                ]}
              />
            }
          />
          {queueErrors && <WidgetError onRetry={refresh} label="some requests" />}
          {/* Fixed-height area with exactly 4 equal row slots (max 4 shown): never scrolls,
              and switching filters never resizes the panel or its neighbours */}
          <div className="mt-2 flex min-h-[220px] flex-col lg:h-[360px] lg:overflow-hidden">
          {initialLoad ? (
            <SkeletonRows rows={3} />
          ) : visibleQueue.length === 0 ? (
            <EmptyState icon={CheckCircle2} title={queueFilter === 'all' ? 'You’re all caught up' : 'Nothing waiting here'} hint={queueFilter === 'all' ? 'New leave, attendance and field-visit requests will queue here.' : 'No pending requests of this type. Switch filters to see others.'} />
          ) : (
            <ul key={queueFilter} className="shm-fade-swap divide-y divide-slate-100 lg:grid lg:h-full lg:grid-rows-4">
              {visibleQueue.map((q) => (
                <li key={q.id} className="min-h-0 lg:flex lg:items-center">
                  <Link
                    to={`/admin/requests?tab=${q.tab}`}
                    state={{ category: q.tab }}
                    aria-label={`Review ${q.type} request from ${q.name || 'employee'}`}
                    className="group flex w-full items-center gap-3 rounded-lg px-1.5 py-3 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#246BDE] sm:px-2"
                  >
                    <Avatar src={q.avatar} name={q.name} size="h-10 w-10 sm:h-9 sm:w-9" />
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="truncate text-[13px] font-semibold text-[#0F172A] sm:text-xs">{q.name || 'Employee'}</span>
                        {q.role && <span className="hidden shrink-0 rounded bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600 sm:inline">{q.role}</span>}
                        <span className="ml-auto shrink-0 text-[11px] text-slate-400 sm:hidden">{q.created ? timeAgo(new Date(q.created), now) : ''}</span>
                      </div>
                      <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                        <span className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${q.tone === 'blue' ? 'bg-blue-50 text-[#1A56B7]' : q.tone === 'amber' ? 'bg-amber-50 text-amber-800' : 'bg-indigo-50 text-indigo-700'}`}>
                          {q.type}
                        </span>
                        <span className="truncate text-xs text-slate-600">{q.detail}</span>
                      </div>
                      <p className="mt-1 line-clamp-1 text-[11px] text-slate-500">
                        <span className="hidden sm:inline">{q.created ? `Submitted ${timeAgo(new Date(q.created), now)}` : 'Submitted'}{q.reason ? ' • ' : ''}</span>
                        {q.reason}
                      </p>
                    </div>
                    {/* Phones: chevron affordance · larger screens: Review button look */}
                    <ChevronRight size={18} className="shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 sm:hidden" aria-hidden="true" />
                    <span aria-hidden="true" className="hidden shrink-0 rounded-lg bg-[#246BDE] px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition-colors group-hover:bg-[#1A56B7] sm:inline-block">
                      Review
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          </div>
          <div className="pt-3" />
          <PanelFooter>
            <span>
              {visibleQueue.length > 0
                ? `Showing ${visibleQueue.length} of ${queueFilter === 'all' ? totalPendingApprovals : queue.filter((q) => q.kind === queueFilter).length} · newest first`
                : 'Nothing waiting for a decision'}
            </span>
            <FooterLink to="/admin/requests">View all requests</FooterLink>
          </PanelFooter>
        </Panel>

        <div className="flex flex-col gap-5 lg:col-span-5">
          <section className="flex-1 rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Activity size={18} className="text-[#246BDE]" aria-hidden="true" />
                <h2 className="font-display text-[15px] font-bold leading-snug text-[#0B1B3A]">Today’s attendance split</h2>
              </div>
              <span className="text-[11px] font-medium text-slate-400">{activeEmployeesCount} active</span>
            </div>
            {errors.attendance ? (
              <WidgetError onRetry={refresh} label="today’s attendance" />
            ) : initialLoad ? (
              <SkeletonRows rows={2} />
            ) : (
              <SplitBar segments={splitSegments} total={activeEmployeesCount} />
            )}
          </section>

          <section className="flex-1 rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Cake size={18} className="text-amber-500" aria-hidden="true" />
                <h2 className="font-display text-[15px] font-bold leading-snug text-[#0B1B3A]">Birthdays & work anniversaries</h2>
              </div>
              <span className="text-[11px] font-medium text-slate-500">Next 7 days</span>
            </div>
            {initialLoad ? (
              <SkeletonRows rows={3} />
            ) : celebrations.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-500">No birthdays or anniversaries this week.</p>
            ) : (
              <ul className="space-y-1.5">
                {celebrations.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-2 rounded-lg p-1.5 transition-colors hover:bg-slate-50">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Avatar src={c.avatar} name={c.name} />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold leading-tight text-[#0F172A]">{c.name}</p>
                        <p className={`mt-0.5 truncate text-[10px] font-medium ${c.kind === 'birthday' ? 'text-amber-600' : 'text-[#246BDE]'}`}>
                          {c.label} • {c.inDays === 0 ? 'Today' : c.inDays === 1 ? `Tomorrow, ${shortDate(c.date)}` : shortDate(c.date)}
                        </p>
                      </div>
                    </div>
                    <span className={`inline-flex shrink-0 items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold ${c.kind === 'birthday' ? 'bg-amber-50 text-amber-700' : 'bg-blue-50 text-[#1A56B7]'}`}>
                      {c.kind === 'birthday' ? <Cake size={12} aria-hidden="true" /> : <PartyPopper size={12} aria-hidden="true" />}
                      {c.inDays === 0 ? 'Today' : `in ${c.inDays}d`}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </section>

      {/* ================= Security + geofence ================= */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <Panel className="lg:col-span-7">
          <PanelHeader
            icon={openAlerts.length > 0 ? ShieldAlert : ShieldCheck}
            iconClass={openAlerts.length > 0 ? 'text-rose-600' : 'text-emerald-600'}
            title="Security & compliance watch"
            inlineAction
            action={
              errors.security ? null : securitySummary.activeCount > 0
                ? <StatusBadge tone="rose" pulse>{securitySummary.activeCount}<span className="hidden min-[400px]:inline">&nbsp;open</span>&nbsp;alert{securitySummary.activeCount === 1 ? '' : 's'}</StatusBadge>
                : <StatusBadge tone="emerald">All clear</StatusBadge>
            }
          />
          {errors.security ? (
            <WidgetError onRetry={refresh} label="security alerts" />
          ) : initialLoad ? (
            <SkeletonRows rows={3} />
          ) : openAlerts.length === 0 ? (
            <EmptyState icon={ShieldCheck} title="No open alerts" hint="Device, face and location mismatches will show up here." />
          ) : (
            <ul className="mt-4 space-y-3">
              {openAlerts.slice(0, 3).map((a, i) => {
                const warn = i > 0 && !/face|device|ip|spoof/i.test(String(a.event_type));
                return (
                  <li key={a.id} className={`flex items-start gap-3 rounded-lg border p-3.5 ${warn ? 'border-amber-200 bg-amber-50/70' : 'border-rose-200 bg-rose-50/60'}`}>
                    <AlertTriangle size={20} className={`mt-0.5 shrink-0 ${warn ? 'text-amber-600' : 'text-rose-600'}`} aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-xs font-bold text-[#0F172A]">{humanize(a.event_type || 'Security event')}</p>
                        {a.created_at && <span className={`shrink-0 font-mono text-[10px] ${warn ? 'text-amber-700' : 'text-rose-700'}`}>{timeAgo(new Date(a.created_at), now)}</span>}
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600">
                        {a.full_name || a.user_name || 'Unknown user'}{a.employee_id ? ` (${a.employee_id})` : ''}
                        {a.description || a.details || a.message ? ` — ${a.description || a.details || a.message}` : ''}
                      </p>
                      <Link to="/admin/security" className={`mt-2.5 inline-flex rounded px-2.5 py-1 text-xs font-semibold text-white shadow-sm transition-colors ${warn ? 'bg-amber-600 hover:bg-amber-700' : 'bg-rose-600 hover:bg-rose-700'}`}>
                        Investigate
                      </Link>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="pt-4" />
          <PanelFooter>
            <span>{errors.security ? 'Status unavailable' : `${securitySummary.totalCount} alerts on record`}</span>
            <FooterLink to="/admin/security">Open security console</FooterLink>
          </PanelFooter>
        </Panel>

        <Panel className="lg:col-span-5">
          <PanelHeader
            icon={Radar}
            title="Geofence & shifts"
            inlineAction
            action={
              geo ? (
                <StatusBadge tone={Number(geo.is_active) ? 'emerald' : 'slate'} pulse={Boolean(Number(geo.is_active))}>
                  {Number(geo.is_active) ? 'Fence active' : 'Fence off'}
                </StatusBadge>
              ) : null
            }
          />
          {errors.geo && errors.shifts ? (
            <WidgetError onRetry={refresh} label="geofence and shifts" />
          ) : initialLoad ? (
            <SkeletonRows rows={3} />
          ) : (
            <div className="mt-4 space-y-3">
              <div className="flex items-center justify-between rounded-lg border border-slate-200/70 bg-slate-50 p-3 text-xs">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <MapPin size={14} className="shrink-0 text-[#246BDE]" aria-hidden="true" />
                    <span className="truncate font-bold text-[#0F172A]">{geo?.name || 'Office geofence'}</span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {errors.geo ? 'Configuration unavailable' : `Radius ${fence.radius || '—'} m${geo?.latitude ? ` • ${Number(geo.latitude).toFixed(4)}, ${Number(geo.longitude).toFixed(4)}` : ''}`}
                  </p>
                </div>
                <div className="text-right">
                  <span className="block font-bold tabular-nums text-[#0F172A]">{fence.inside}</span>
                  <span className="block text-[11px] font-medium text-emerald-600">Inside fence</span>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-slate-200/70 bg-slate-50 p-3 text-xs">
                <div>
                  <div className="flex items-center gap-2">
                    <span className={`h-2 w-2 rounded-full ${fence.outside > 0 ? 'bg-amber-500' : 'bg-emerald-500'}`} aria-hidden="true" />
                    <span className="font-bold text-[#0F172A]">Outside the perimeter</span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-500">Today’s check-ins beyond the radius{fence.unknown > 0 ? ` • ${fence.unknown} without location` : ''}</p>
                </div>
                <div className="text-right">
                  <span className="block font-bold tabular-nums text-[#0F172A]">{fence.outside}</span>
                  <span className={`block text-[11px] font-medium ${fence.outside > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>{fence.outside > 0 ? 'Review' : 'Healthy'}</span>
                </div>
              </div>

              <Link to="/admin/shifts" className="flex items-center justify-between rounded-lg border border-slate-200/70 bg-slate-50 p-3 text-xs transition-colors hover:border-[#BFD3F5] hover:bg-blue-50/40">
                <div>
                  <div className="flex items-center gap-2">
                    <CalendarClock size={14} className="text-[#246BDE]" aria-hidden="true" />
                    <span className="font-bold text-[#0F172A]">Active shifts</span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-500">{errors.shifts ? 'Unavailable' : `${shifts.length} shift${shifts.length === 1 ? '' : 's'} configured`}</p>
                </div>
                <span className="font-bold tabular-nums text-[#0F172A]">{errors.shifts ? '—' : activeShiftsCount}</span>
              </Link>
            </div>
          )}
          <div className="pt-4" />
          <PanelFooter>
            <span>
              Perimeter compliance: <strong className="text-slate-800">{fence.inside + fence.outside > 0 ? `${pct(fence.inside, fence.inside + fence.outside)}%` : '—'}</strong>
            </span>
            <FooterLink to="/admin/geo">Geofence settings</FooterLink>
          </PanelFooter>
        </Panel>
      </section>
    </div>
  );
}
