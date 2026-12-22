import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Navigate } from 'react-router-dom';
import {
  ChevronLeft, ChevronRight, CalendarCheck2, CalendarX2, AlarmClock, Timer, Flag,
  LogIn, LogOut, Flame, Target, TrendingUp, Sunrise, CalendarDays
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useRealtimeEvent } from '../../context/WebSocketContext';
import { getIndianTodayStr, formatISTTime12h } from '../../utils/timezone';
import {
  PageHeader, Card, CardHeader, CardBody, StatCard, Badge, Button, IconButton, EmptyState, ErrorState,
  Skeleton, Meter, RingPanel, ColumnChart, LineArea, CountUp, CHART, cn
} from '../../components/ui';

/* ------------------------------------------------------------------ */
/* Colours (mirror the status tokens in src/index.css)                 */
/* ------------------------------------------------------------------ */
const STATUS_HEX = {
  onTime: CHART.blue,
  late: '#B38700',   // warning-600
  absent: '#D92D20', // danger-600
  leave: CHART.light,
  off: CHART.grey
};

/* ------------------------------------------------------------------ */
/* Helpers                                                              */
/* ------------------------------------------------------------------ */
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const addMonths = (ym, delta) => {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
const monthLabel = (ym, style = 'long') => {
  const [y, m] = String(ym || '').split('-').map(Number);
  if (!y || !m) return '';
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', style === 'short' ? { month: 'short' } : { month: 'long', year: 'numeric' });
};
const dateLabel = (dateStr, opts = { weekday: 'long', day: 'numeric', month: 'long' }) => {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', opts);
};

const fmtHours = (h) => {
  const mins = Math.round((Number(h) || 0) * 60);
  return `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}m`;
};
const fmtHoursShort = (h) => {
  const v = Number(h) || 0;
  return v >= 100 ? Math.round(v).toLocaleString('en-IN') : (Math.round(v * 10) / 10).toString();
};

// Minutes since midnight in IST for an ISO timestamp
const IST_HM = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false });
function istMinutes(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const [h, m] = IST_HM.format(d).split(':').map(Number);
  return (h % 24) * 60 + m;
}
const fmtClock = (mins) => {
  if (mins === null || mins === undefined || Number.isNaN(mins)) return '—';
  const m = Math.round(mins) % 1440;
  const h24 = Math.floor(m / 60);
  const h12 = h24 % 12 || 12;
  return `${h12}:${String(m % 60).padStart(2, '0')} ${h24 < 12 ? 'AM' : 'PM'}`;
};
const avg = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
const pct = (n, d) => (d > 0 ? Math.round((n / d) * 100) : 0);

/** One calendar day → visual state used by the grid, the chart and the detail card. */
function dayState(day) {
  if (!day) return { key: 'none', label: '', tone: 'neutral' };
  const code = day.leave_code || day.leave?.code || null;
  if (day.isPresent) {
    if (day.isOutOfTime) return { key: 'late', label: 'Out of time', short: 'Late', tone: 'warning' };
    if (day.isLate) return { key: 'late', label: 'Late', short: 'Late', tone: 'warning' };
    return { key: 'present', label: 'On time', short: 'In', tone: 'success' };
  }
  if (day.holiday) return { key: 'holiday', label: day.holiday.name || 'Holiday', short: 'Hol', tone: 'brand' };
  if (day.status === 'Leave') {
    return { key: 'leave', label: code === 'PEL' ? 'Emergency leave' : code === 'UL' ? 'Unpaid leave' : 'Paid leave', short: code || 'Leave', tone: 'brand', code };
  }
  if (day.isAbsent) return { key: 'absent', label: code === 'UL' ? 'Unpaid leave' : 'Absent', short: code === 'UL' ? 'UL' : 'Abs', tone: 'danger', code: code === 'UL' ? 'UL' : null };
  if (day.isWeekend) return { key: 'weekend', label: 'Weekly off', short: 'Off', tone: 'neutral' };
  if (day.status === 'Upcoming') return { key: 'upcoming', label: 'Upcoming', tone: 'neutral' };
  if (day.status === 'Unenrolled') return { key: 'unenrolled', label: 'Before joining', short: '—', tone: 'neutral' };
  return { key: 'none', label: '', tone: 'neutral' };
}

const CELL_TONE = {
  present: 'border-success-200 bg-success-50 text-success-700 hover:border-success-600',
  late: 'border-warning-200 bg-warning-50 text-warning-700 hover:border-warning-600',
  absent: 'border-danger-200 bg-danger-50 text-danger-700 hover:border-danger-600',
  leave: 'border-brand-200 bg-brand-100 text-brand-800 hover:border-brand-400',
  holiday: 'border-brand-100 bg-brand-50 text-brand-700 hover:border-brand-300',
  weekend: 'border-line bg-subtle text-ink-4 hover:bg-muted',
  upcoming: 'border-dashed border-line bg-surface text-ink-4 hover:border-line-strong',
  unenrolled: 'border-line bg-subtle text-ink-4 hover:bg-muted',
  none: 'border-line bg-surface text-ink-2 hover:border-line-strong hover:bg-subtle'
};
const CELL_BAR = { present: 'bg-success-600', late: 'bg-warning-600' };
const CELL_DOT = { present: 'bg-success-600', late: 'bg-warning-600', absent: 'bg-danger-600', leave: 'bg-brand-400' };

/* ------------------------------------------------------------------ */
/* Month calendar                                                       */
/* ------------------------------------------------------------------ */
function MonthCalendar({ month, days, today, targetHours, selected, onSelect, loading }) {
  const [y, m] = month.split('-').map(Number);
  const first = new Date(y, m - 1, 1).getDay();
  const count = new Date(y, m, 0).getDate();
  const cells = [
    ...Array.from({ length: first }, () => null),
    ...Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)
  ];

  return (
    <div>
      <div className="grid grid-cols-7 gap-1.5 pb-2 text-center text-[11px] font-semibold uppercase tracking-[0.04em] text-ink-3 sm:gap-2" aria-hidden="true">
        {WEEKDAYS.map((d) => <span key={d}>{d}</span>)}
      </div>
      {loading ? (
        <div className="grid grid-cols-7 gap-1.5 sm:gap-2" aria-hidden="true">
          {Array.from({ length: 35 }).map((_, i) => <Skeleton key={i} className="h-16 rounded-lg sm:h-[84px]" />)}
        </div>
      ) : (
        <div className="grid grid-cols-7 gap-1.5 sm:gap-2" role="group" aria-label={`${monthLabel(month)} attendance calendar`}>
          {cells.map((dateStr, i) => {
            if (!dateStr) return <div key={`blank-${i}`} className="h-16 sm:h-[84px]" aria-hidden="true" />;
            const day = days?.[dateStr];
            const st = dayState(day);
            const isToday = dateStr === today;
            const isSel = dateStr === selected;
            const worked = (st.key === 'present' || st.key === 'late') && day;
            const fill = worked ? Math.min(100, (day.hours / Math.max(1, targetHours)) * 100) : 0;
            const codeBadge = st.code === 'PEL' || st.code === 'PL' || st.code === 'UL' ? st.code : null;
            return (
              <button
                key={dateStr}
                type="button"
                onClick={() => onSelect(dateStr)}
                aria-pressed={isSel}
                aria-label={`${dateLabel(dateStr)}: ${st.label || 'No record'}${worked && day.check_in_time ? `, in at ${formatISTTime12h(day.check_in_time)}, ${fmtHours(day.hours)} worked` : ''}`}
                className={cn(
                  'relative flex h-16 min-w-0 cursor-pointer flex-col justify-between overflow-hidden rounded-lg border p-1 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 sm:h-[84px] sm:p-2',
                  CELL_TONE[st.key],
                  isSel ? 'ring-2 ring-brand-900 ring-offset-1' : isToday ? 'ring-2 ring-brand-500/70' : ''
                )}
              >
                <span className="flex min-w-0 items-center justify-between gap-0.5">
                  <span className={cn('text-xs font-semibold tabular-nums', isToday && 'text-brand-600')}>{Number(dateStr.slice(8))}</span>
                  {codeBadge ? (
                    <span className={cn('rounded border px-1 text-[10px] font-bold leading-[14px] max-sm:hidden',
                      codeBadge === 'PEL' ? 'border-brand-900 bg-brand-900 text-white' : codeBadge === 'UL' ? 'border-danger-200 bg-surface text-danger-700' : 'border-brand-200 bg-surface text-brand-700')} aria-hidden="true">{codeBadge}</span>
                  ) : st.key === 'holiday' ? <Flag size={11} className="text-brand-500" aria-hidden="true" />
                    : CELL_DOT[st.key] ? <span className={cn('h-1.5 w-1.5 rounded-full', CELL_DOT[st.key], day?.inProgress && 'animate-pulse motion-reduce:animate-none')} aria-hidden="true" /> : null}
                </span>
                {st.label && st.key !== 'upcoming' && (
                  <span className="truncate text-[10px] font-semibold leading-tight sm:text-[11px]">
                    <span className="max-sm:hidden">{st.label}</span><span className="sm:hidden">{st.short || st.label}</span>
                  </span>
                )}
                {worked && (
                  <span className="hidden min-w-0 sm:block">
                    <span className="flex items-baseline justify-between gap-1 font-mono text-[10px] opacity-80">
                      <span className="truncate">{day.check_in_time ? formatISTTime12h(day.check_in_time) : ''}</span>
                      <span className="shrink-0 tabular-nums">{fmtHoursShort(day.hours)}h</span>
                    </span>
                    <span className="mt-1 block h-1 w-full overflow-hidden rounded-full bg-white/70" aria-hidden="true">
                      <span className={cn('block h-full rounded-full', CELL_BAR[st.key])} style={{ width: `${fill}%` }} />
                    </span>
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function CalendarLegend() {
  const items = [
    { label: 'On time', cls: 'bg-success-600' },
    { label: 'Late', cls: 'bg-warning-600' },
    { label: 'Absent', cls: 'bg-danger-600' },
    { label: 'Leave', cls: 'bg-brand-300' }
  ];
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-ink-3">
      {items.map((it) => (
        <li key={it.label} className="flex items-center gap-1.5"><span className={cn('h-2.5 w-2.5 rounded-[3px]', it.cls)} aria-hidden="true" />{it.label}</li>
      ))}
      <li className="flex items-center gap-1.5"><Flag size={11} className="text-brand-500" aria-hidden="true" />Holiday</li>
      <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px] ring-2 ring-brand-500" aria-hidden="true" />Today</li>
    </ul>
  );
}

/* ------------------------------------------------------------------ */
/* Daily hours chart — gradient columns on soft tracks, y-axis, shift   */
/* target line, summary chips. Hover = tooltip, click = select the day. */
/* ------------------------------------------------------------------ */
const BAR_FILL = {
  present: 'linear-gradient(180deg, #3A8FE3 0%, #0F77D2 45%, #0C62B4 100%)',
  late: 'linear-gradient(180deg, #E8C25A 0%, #C99A12 50%, #B38700 100%)'
};
const niceStep = (top) => (top <= 6 ? 1 : top <= 12 ? 2 : top <= 24 ? 4 : 6);

function HoursSummary({ list, targetHours }) {
  const finished = list.filter((d) => d.isPresent && !d.inProgress && d.hours > 0);
  const total = list.reduce((a, d) => a + (d.isPresent ? d.hours || 0 : 0), 0);
  const avgH = finished.length ? finished.reduce((a, d) => a + d.hours, 0) / finished.length : 0;
  const met = finished.filter((d) => d.hours >= targetHours).length;
  const extra = finished.reduce((a, d) => a + Math.max(0, d.hours - targetHours), 0);
  const short = finished.reduce((a, d) => a + Math.max(0, targetHours - d.hours), 0);
  const chips = [
    { k: 'Total', v: fmtHours(total), tone: 'text-ink' },
    { k: 'Avg / day', v: fmtHours(avgH), tone: avgH >= targetHours ? 'text-success-700' : 'text-ink' },
    { k: 'Target met', v: `${met}/${finished.length}`, tone: 'text-ink' },
    { k: extra >= short ? 'Extra time' : 'Short by', v: fmtHours(extra >= short ? extra : short), tone: extra >= short ? 'text-success-700' : 'text-warning-700' }
  ];
  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {chips.map((c) => (
        <div key={c.k} className="rounded-xl border border-line bg-subtle/70 px-3 py-2.5">
          <dt className="text-[11px] font-medium uppercase tracking-[0.06em] text-ink-4">{c.k}</dt>
          <dd className={cn('mt-1 font-serif text-[19px] leading-none tabular-nums', c.tone)}>{c.v}</dd>
        </div>
      ))}
    </dl>
  );
}

function DailyHoursChart({ month, days, targetHours, selected, onSelect, today, height = 210 }) {
  const [hover, setHover] = useState(null);
  const list = useMemo(() => Object.values(days || {}).sort((a, b) => a.dayNumber - b.dayNumber), [days]);
  const peak = Math.max(targetHours * 1.2, ...list.map((d) => d.hours || 0), 1);
  const step = niceStep(peak);
  const top = Math.ceil(peak / step) * step;
  const ticks = Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step);
  const targetPct = (targetHours / top) * 100;
  const hovered = hover !== null ? list[hover] : null;
  const n = list.length;

  return (
    <div className="flex flex-col gap-5">
      <HoursSummary list={list} targetHours={targetHours} />

      <div role="img" aria-label={`Hours worked each day in ${monthLabel(month)}, shift target ${fmtHours(targetHours)}`}>
        <div className="flex gap-2">
          {/* y-axis */}
          <div className="relative w-8 shrink-0 text-right text-[10px] tabular-nums text-ink-4" style={{ height }} aria-hidden="true">
            {ticks.filter((t) => Math.abs(t - targetHours) > step * 0.6).map((t) => (
              <span key={t} className="absolute right-0 translate-y-1/2" style={{ bottom: `${(t / top) * 100}%` }}>{t}h</span>
            ))}
            <span className="absolute -right-1 translate-y-1/2 rounded-md bg-brand-900 px-1 py-px font-semibold text-white" style={{ bottom: `${targetPct}%` }}>
              {fmtHoursShort(targetHours)}h
            </span>
          </div>

          <div className="relative min-w-0 flex-1" style={{ height }} onMouseLeave={() => setHover(null)}>
            {/* grid */}
            <div className="pointer-events-none absolute inset-0" aria-hidden="true">
              {ticks.map((t) => (
                <span key={t} className={cn('absolute inset-x-0 border-t', t === 0 ? 'border-line-strong' : 'border-dashed border-line')} style={{ bottom: `${(t / top) * 100}%` }} />
              ))}
            </div>

            {/* columns */}
            <div className="relative flex h-full items-end gap-[2px] sm:gap-[5px]">
              {list.map((d, i) => {
                const st = dayState(d);
                const worked = st.key === 'present' || st.key === 'late';
                const offDay = st.key === 'weekend' || st.key === 'holiday' || st.key === 'unenrolled';
                const isSel = d.dateStr === selected;
                const isHover = hover === i;
                const dim = hover !== null && !isHover;
                const h = worked ? Math.max(4, Math.min(100, (d.hours / top) * 100)) : 0;
                return (
                  <span
                    key={d.dateStr}
                    className="group relative flex h-full min-w-0 flex-1 cursor-pointer items-end justify-center"
                    onMouseEnter={() => setHover(i)}
                    onClick={() => onSelect(d.dateStr)}
                  >
                    {/* track */}
                    <span
                      className={cn(
                        'absolute inset-x-0 bottom-0 top-0 rounded-[7px] transition-colors duration-200',
                        offDay ? 'bg-transparent'
                          : st.key === 'upcoming' ? 'border border-dashed border-line'
                            : st.key === 'absent' ? 'bg-danger-50'
                              : st.key === 'leave' ? 'shm-hatch opacity-60'
                                : 'bg-[#EEF4FB]',
                        (isSel || isHover) && !offDay && 'ring-1 ring-brand-300',
                        isSel && 'bg-brand-50'
                      )}
                      aria-hidden="true"
                    />
                    {worked && (
                      <span
                        className={cn('shm-grow-y relative w-full rounded-[7px] transition-opacity duration-200', d.inProgress && 'shm-hatch')}
                        style={{
                          height: `${h}%`,
                          background: d.inProgress ? undefined : BAR_FILL[st.key],
                          boxShadow: d.inProgress ? undefined : 'inset 0 1px 0 rgba(255,255,255,0.35)',
                          opacity: dim ? 0.45 : 1,
                          animationDelay: `${i * 16}ms`
                        }}
                      >
                        {d.hours >= targetHours && !d.inProgress && (
                          <span className="absolute inset-x-0 top-[3px] mx-auto hidden h-1 w-1 rounded-full bg-white/90 sm:block" aria-hidden="true" />
                        )}
                      </span>
                    )}
                    {st.key === 'absent' && <span className="relative mb-1 h-1.5 w-1.5 rounded-full bg-danger-600" style={{ opacity: dim ? 0.45 : 1 }} aria-hidden="true" />}
                    {st.key === 'holiday' && <Flag size={9} className="relative mb-1 text-brand-400" aria-hidden="true" />}
                    {d.dateStr === today && <span className="absolute -top-1.5 left-1/2 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-brand-500 ring-2 ring-surface" aria-hidden="true" />}
                  </span>
                );
              })}
            </div>

            {/* shift target line */}
            <div className="pointer-events-none absolute inset-x-0" style={{ bottom: `${targetPct}%` }} aria-hidden="true">
              <span className="block border-t-[1.5px] border-dashed border-brand-900/50" />
            </div>

            {/* tooltip */}
            {hovered && (() => {
              const st = dayState(hovered);
              const worked = st.key === 'present' || st.key === 'late';
              const left = ((hover + 0.5) / n) * 100;
              const diff = worked && !hovered.inProgress ? hovered.hours - targetHours : null;
              return (
                <span
                  className="shm-tip pointer-events-none absolute z-20 -translate-x-1/2 whitespace-nowrap rounded-xl bg-brand-900 px-3 py-2 text-left text-xs text-white shadow-pop"
                  style={{ left: `${Math.min(84, Math.max(16, left))}%`, top: 8 }}
                  role="presentation"
                >
                  <span className="flex items-center gap-1.5 font-semibold">
                    {worked && <span className="h-2 w-2 rounded-full" style={{ background: st.key === 'late' ? STATUS_HEX.late : CHART.bright }} />}
                    {dateLabel(hovered.dateStr, { weekday: 'short', day: 'numeric', month: 'short' })}
                  </span>
                  <span className="mt-1 block text-[11px] text-white/75">{st.label || 'No record'}{hovered.inProgress ? ' · in progress' : ''}</span>
                  {worked && (
                    <>
                      <span className="mt-1.5 block text-[13px] font-semibold tabular-nums">{fmtHours(hovered.hours)}</span>
                      <span className="block text-[11px] tabular-nums text-white/70">
                        {formatISTTime12h(hovered.check_in_time)} – {hovered.check_out_time ? formatISTTime12h(hovered.check_out_time) : '…'}
                      </span>
                      {diff !== null && (
                        <span className={cn('mt-1 block text-[11px] font-medium tabular-nums', diff >= 0 ? 'text-success-200' : 'text-warning-200')}>
                          {diff >= 0 ? '+' : '−'}{fmtHours(Math.abs(diff))} vs target
                        </span>
                      )}
                    </>
                  )}
                </span>
              );
            })()}
          </div>
        </div>

        {/* x-axis */}
        <div className="mt-2 flex gap-2" aria-hidden="true">
          <span className="w-8 shrink-0" />
          <div className="flex min-w-0 flex-1 gap-[2px] text-center text-[10px] tabular-nums sm:gap-[5px]">
            {list.map((d, i) => (
              <span key={d.dateStr}
                className={cn('min-w-0 flex-1',
                  hover === i || d.dateStr === selected ? 'font-semibold text-brand-600' : d.isWeekend ? 'text-ink-4/60' : 'text-ink-4',
                  (d.dayNumber % 5 !== 1 && d.dayNumber !== n && hover !== i) && 'max-md:invisible')}>
                {d.dayNumber}
              </span>
            ))}
          </div>
        </div>

        <table className="sr-only">
          <caption>Hours worked per day, {monthLabel(month)}</caption>
          <thead><tr><th scope="col">Date</th><th scope="col">Status</th><th scope="col">Hours</th></tr></thead>
          <tbody>
            {list.map((d) => <tr key={d.dateStr}><th scope="row">{dateLabel(d.dateStr)}</th><td>{dayState(d).label || 'No record'}</td><td>{fmtHours(d.hours)}</td></tr>)}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Small presentational pieces                                          */
/* ------------------------------------------------------------------ */
function InsightRow({ icon, label, value, sub }) {
  const Icon = icon;
  return (
    <li className="flex items-center gap-3 py-3">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-500" aria-hidden="true"><Icon size={17} /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] text-ink-3">{label}</span>
        {sub && <span className="block truncate text-xs text-ink-4">{sub}</span>}
      </span>
      <span className="shrink-0 text-right font-serif text-[20px] leading-none text-ink tabular-nums">{value}</span>
    </li>
  );
}

function DayDetail({ day, targetHours }) {
  if (!day) return <p className="text-sm text-ink-3">Pick a day on the calendar to see its details.</p>;
  const st = dayState(day);
  const worked = st.key === 'present' || st.key === 'late';
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium text-ink">{dateLabel(day.dateStr, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
        <Badge tone={st.tone} dot pulse={!!day.inProgress}>{st.label || 'No record'}</Badge>
      </div>
      {worked ? (
        <>
          <dl className="grid grid-cols-3 gap-2">
            {[
              { k: 'In', v: day.check_in_time ? formatISTTime12h(day.check_in_time) : '—' },
              { k: 'Out', v: day.check_out_time ? formatISTTime12h(day.check_out_time) : day.inProgress ? 'Working' : '—' },
              { k: 'Hours', v: fmtHours(day.hours) }
            ].map((it) => (
              <div key={it.k} className="rounded-lg border border-line bg-subtle px-3 py-2.5">
                <dt className="text-xs font-medium text-ink-3">{it.k}</dt>
                <dd className="mt-1 text-sm font-semibold tabular-nums text-ink">{it.v}</dd>
              </div>
            ))}
          </dl>
          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs text-ink-3">
              <span>Shift target</span>
              <span className="tabular-nums">{pct(day.hours, targetHours)}% of {fmtHoursShort(targetHours)}h</span>
            </div>
            <Meter value={Math.min(day.hours, targetHours)} max={targetHours} tone={day.hours >= targetHours ? 'success' : 'brand'} label={`${fmtHours(day.hours)} of ${fmtHours(targetHours)} shift target`} />
          </div>
        </>
      ) : (
        <p className="text-sm text-ink-3">
          {st.key === 'holiday' ? 'Company holiday — no punch-in needed.'
            : st.key === 'weekend' ? 'Weekly off.'
              : st.key === 'leave' ? 'You were on approved leave.'
                : st.key === 'absent' ? 'No punch-in was recorded for this working day.'
                  : st.key === 'upcoming' ? 'This day hasn’t happened yet.'
                    : st.key === 'unenrolled' ? 'Before your joining date.'
                      : 'No attendance recorded.'}
        </p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                 */
/* ------------------------------------------------------------------ */
export default function MyDashboard() {
  const { user } = useAuth();
  const today = getIndianTodayStr();
  const currentMonth = today.slice(0, 7);

  const [month, setMonth] = useState(currentMonth);
  const [cal, setCal] = useState(null);
  const [calLoading, setCalLoading] = useState(true);
  const [calError, setCalError] = useState(null);
  const [trend, setTrend] = useState([]);
  const [trendLoading, setTrendLoading] = useState(true);
  const [trendError, setTrendError] = useState(null);
  const [selected, setSelected] = useState(today);

  const fetchCalendar = useCallback(async (m, { quiet = false } = {}) => {
    if (!quiet) setCalLoading(true);
    try {
      const data = await api.get(`/attendance/my-calendar?month=${m}`);
      setCal(data);
      setCalError(null);
    } catch (err) {
      setCalError(err.message || 'error');
    } finally {
      setCalLoading(false);
    }
  }, []);

  const fetchTrend = useCallback(async () => {
    try {
      const data = await api.get('/attendance/my-trend?months=6');
      setTrend(data?.months || []);
      setTrendError(null);
    } catch (err) {
      setTrendError(err.message || 'error');
    } finally {
      setTrendLoading(false);
    }
  }, []);

  const blocked = !user || user.role === 'Admin';

  useEffect(() => { if (!blocked) fetchCalendar(month); }, [fetchCalendar, month, blocked]);
  useEffect(() => { if (!blocked) fetchTrend(); }, [fetchTrend, blocked]);

  // Keep the selected day inside the month being shown
  useEffect(() => {
    setSelected((s) => (s && s.startsWith(month) ? s : month === currentMonth ? today : `${month}-01`));
  }, [month, currentMonth, today]);

  const refreshLive = useCallback(() => {
    if (month === currentMonth) fetchCalendar(month, { quiet: true });
    fetchTrend();
  }, [fetchCalendar, fetchTrend, month, currentMonth]);
  useRealtimeEvent('attendance:punch-in', refreshLive);
  useRealtimeEvent('attendance:punch-out', refreshLive);
  useRealtimeEvent('leave-request:approved', refreshLive);
  useRealtimeEvent('leave-request:updated', refreshLive);
  useRealtimeEvent('holidays:updated', refreshLive);

  /* ---------- Derived metrics ---------- */
  const days = cal && cal.month === month ? cal.days : null;
  const t = cal && cal.month === month ? cal.totals : null;
  const targetHours = Number(cal?.targetHours) || 8;

  const stats = useMemo(() => {
    if (!days) return null;
    const list = Object.values(days).sort((a, b) => a.dayNumber - b.dayNumber);
    const worked = list.filter((d) => d.isPresent);
    const finished = worked.filter((d) => !d.inProgress && d.hours > 0);
    const ins = worked.map((d) => istMinutes(d.check_in_time)).filter((v) => v !== null);
    const outs = worked.filter((d) => d.check_out_time).map((d) => istMinutes(d.check_out_time)).filter((v) => v !== null);
    const longest = finished.reduce((best, d) => (!best || d.hours > best.hours ? d : best), null);
    let streak = 0; let best = 0;
    list.forEach((d) => {
      if (d.isWeekend || d.holiday || d.status === 'Upcoming' || d.status === 'Unenrolled') return;
      if (d.isPresent) { streak++; best = Math.max(best, streak); } else streak = 0;
    });
    return {
      avgIn: avg(ins),
      avgOut: avg(outs),
      earliestIn: ins.length ? Math.min(...ins) : null,
      avgHours: avg(finished.map((d) => d.hours)) || 0,
      longest,
      bestStreak: best,
      metTarget: finished.filter((d) => d.hours >= targetHours).length,
      finishedCount: finished.length
    };
  }, [days, targetHours]);

  if (user?.role === 'Admin') return <Navigate to="/admin/overview" replace />;

  const countable = t ? Math.max(0, t.elapsedWorkingDays - t.leaves) : 0;
  const rate = t ? pct(t.present, countable) : 0;
  const onTimeRate = t ? pct(t.onTime, t.present) : 0;

  const ringSegments = t ? [
    { key: 'ontime', label: 'On time', value: t.onTime, color: STATUS_HEX.onTime },
    { key: 'late', label: 'Late', value: t.late, color: STATUS_HEX.late },
    { key: 'leave', label: 'On leave', value: t.leaves, color: STATUS_HEX.leave },
    { key: 'absent', label: 'Absent', value: t.absent, color: STATUS_HEX.absent }
  ] : [];
  const ringExtra = t ? [
    { key: 'wd', label: 'Working days this month', value: t.workingDays },
    ...(t.holidays ? [{ key: 'hol', label: 'Company holidays', value: t.holidays }] : [])
  ] : [];

  const trendData = trend.map((r) => ({
    key: r.month,
    label: monthLabel(r.month, 'short'),
    value: r.onTime,
    cap: r.late,
    tip: {
      title: monthLabel(r.month),
      lines: [
        { label: 'present', value: r.present, color: CHART.blue },
        { label: 'late', value: r.late, color: STATUS_HEX.late },
        { label: 'absent', value: r.absent, color: STATUS_HEX.absent },
        { label: 'worked', value: fmtHours(r.hours) }
      ]
    }
  }));

  const isCurrent = month === currentMonth;
  const selectedDay = days?.[selected] || null;
  const loadingStats = calLoading && !t;

  const monthNav = (
    <div className="flex items-center gap-1.5">
      <IconButton icon={ChevronLeft} label="Previous month" variant="secondary" size="sm" onClick={() => setMonth((m) => addMonths(m, -1))} />
      <span className="min-w-[9.5rem] text-center text-sm font-medium text-ink tabular-nums" aria-live="polite">{monthLabel(month)}</span>
      <IconButton icon={ChevronRight} label="Next month" variant="secondary" size="sm" disabled={isCurrent} onClick={() => setMonth((m) => addMonths(m, 1))} />
      {!isCurrent && <Button variant="ghost" size="sm" onClick={() => setMonth(currentMonth)}>This month</Button>}
    </div>
  );

  return (
    <div className="flex flex-col gap-6 pb-4">
      <PageHeader
        className="shm-rise"
        eyebrow="Workspace"
        title="My dashboard"
        description="Your attendance, punctuality and working hours — day by day and month by month."
        actions={monthNav}
      />

      {calError && !t ? (
        <Card><ErrorState title="Couldn’t load your attendance" onRetry={() => fetchCalendar(month)} className="py-10" /></Card>
      ) : (
        <>
          {/* ================= KPI row ================= */}
          <section className="shm-stagger grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 xl:grid-cols-4" aria-label="Month summary">
            <StatCard
              featured
              label="Days present"
              icon={CalendarCheck2}
              tone="success"
              loading={loadingStats}
              value={t ? <><CountUp value={t.present} /><span className="ml-1 text-base text-ink-4">/ {countable}</span></> : '—'}
              hint={t ? `${rate}% attendance${t.leaves ? ' · leave excluded' : ''}` : null}
              chart={t ? <Meter value={t.present} max={Math.max(1, countable)} tone="success" label={`${t.present} of ${countable} working days present`} /> : null}
            />
            <StatCard
              featured
              label="Absent days"
              icon={CalendarX2}
              tone="danger"
              loading={loadingStats}
              value={t ? <CountUp value={t.absent} /> : '—'}
              hint={t ? (t.leaves ? `${t.leaves} day${t.leaves === 1 ? '' : 's'} on approved leave` : 'No leave taken') : null}
              chart={t ? <Meter value={t.absent} max={Math.max(1, t.elapsedWorkingDays)} tone="danger" label={`${t.absent} absent of ${t.elapsedWorkingDays} working days so far`} /> : null}
            />
            <StatCard
              featured
              label="Late arrivals"
              icon={AlarmClock}
              tone="warning"
              loading={loadingStats}
              value={t ? <CountUp value={t.late} /> : '—'}
              hint={t ? (t.present ? `${onTimeRate}% on time${t.outOfTime ? ` · ${t.outOfTime} out of time` : ''}` : 'No punch-ins yet') : null}
              chart={t ? <Meter value={t.onTime} max={Math.max(1, t.present)} tone="warning" label={`${onTimeRate}% of punch-ins on time`} /> : null}
            />
            <StatCard
              featured
              label="Hours worked"
              icon={Timer}
              tone="brand"
              loading={loadingStats}
              value={t ? <CountUp value={t.hours} format={(v) => `${fmtHoursShort(v)}h`} /> : '—'}
              hint={stats ? `avg ${fmtHours(stats.avgHours)} / day` : null}
              chart={t ? <Meter value={stats?.avgHours || 0} max={targetHours} tone="brand" label={`Average ${fmtHours(stats?.avgHours || 0)} against a ${fmtHours(targetHours)} shift`} /> : null}
            />
          </section>

          {/* ================= Calendar + breakdown ================= */}
          <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <Card className="shm-rise lg:col-span-8" style={{ '--d': '120ms' }} aria-labelledby="dash-cal">
              <CardHeader
                id="dash-cal"
                icon={CalendarDays}
                title="Attendance calendar"
                description={cal?.shift ? `${cal.shift.name} · ${fmtHours(targetHours)} shift` : `Standard ${fmtHours(targetHours)} shift`}
              />
              <CardBody className="flex flex-col gap-4">
                <CalendarLegend />
                <MonthCalendar month={month} days={days} today={today} targetHours={targetHours} selected={selected} onSelect={setSelected} loading={calLoading && !days} />
              </CardBody>
            </Card>

            <div className="flex flex-col gap-6 lg:col-span-4">
              <Card className="shm-rise" style={{ '--d': '180ms' }} aria-labelledby="dash-day">
                <CardHeader id="dash-day" title="Day details" description={selected ? dateLabel(selected, { day: 'numeric', month: 'short', year: 'numeric' }) : 'Pick a day'} />
                <CardBody>{calLoading && !days ? <Skeleton className="h-28 w-full" /> : <DayDetail day={selectedDay} targetHours={targetHours} />}</CardBody>
              </Card>

              <Card className="shm-rise" style={{ '--d': '240ms' }} aria-labelledby="dash-mix">
                <CardHeader id="dash-mix" title="Month breakdown" description="How your working days were spent" />
                <CardBody>
                  {!t ? <Skeleton className="h-48 w-full" />
                    : ringSegments.every((s) => s.value === 0) ? (
                      <EmptyState compact icon={CalendarDays} title="Nothing recorded yet" description="Your days will show here once the month gets going." />
                    ) : (
                      <RingPanel className="sm:flex-row lg:flex-col" segments={ringSegments} extraRows={ringExtra} showShare
                        label={`${t.onTime} on time, ${t.late} late, ${t.leaves} on leave, ${t.absent} absent`}
                        center={<><span className="font-serif text-[28px] leading-none text-ink">{rate}%</span><span className="mt-1 text-[11px] text-ink-3">attendance</span></>} />
                    )}
                </CardBody>
              </Card>
            </div>
          </section>

          {/* ================= Hours + punctuality ================= */}
          <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-8" aria-labelledby="dash-hours">
              <CardHeader
                id="dash-hours"
                icon={Timer}
                title="Daily working hours"
                description={stats ? `${stats.metTarget} of ${stats.finishedCount} completed day${stats.finishedCount === 1 ? '' : 's'} met the shift target` : 'Hours per day against your shift'}
                actions={
                  <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-3" aria-hidden="true">
                    <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: BAR_FILL.present }} />On time</li>
                    <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: BAR_FILL.late }} />Late</li>
                    <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px] bg-danger-50 ring-1 ring-inset ring-danger-200" />Absent</li>
                    <li className="flex items-center gap-1.5"><span className="shm-hatch h-2.5 w-2.5 rounded-[3px]" />Leave</li>
                    <li className="flex items-center gap-1.5"><span className="w-4 border-t-[1.5px] border-dashed border-brand-900/60" />Shift target</li>
                  </ul>
                }
              />
              <CardBody>
                {!days ? <Skeleton className="h-[300px] w-full" /> : <DailyHoursChart month={month} days={days} targetHours={targetHours} selected={selected} onSelect={setSelected} today={today} />}
              </CardBody>
            </Card>

            <Card className="lg:col-span-4" aria-labelledby="dash-punct">
              <CardHeader id="dash-punct" icon={Target} title="Punctuality & habits" description={monthLabel(month)} />
              {!stats ? <CardBody><Skeleton className="h-56 w-full" /></CardBody> : (
                <ul className="divide-y divide-line px-5">
                  <InsightRow icon={LogIn} label="Average check-in" value={fmtClock(stats.avgIn)} sub={stats.earliestIn !== null ? `Earliest ${fmtClock(stats.earliestIn)}` : null} />
                  <InsightRow icon={LogOut} label="Average check-out" value={fmtClock(stats.avgOut)} />
                  <InsightRow icon={Sunrise} label="On-time rate" value={t?.present ? `${onTimeRate}%` : '—'} sub={t ? `${t.onTime} of ${t.present} punch-ins` : null} />
                  <InsightRow icon={Timer} label="Longest day" value={stats.longest ? fmtHours(stats.longest.hours) : '—'} sub={stats.longest ? dateLabel(stats.longest.dateStr, { weekday: 'short', day: 'numeric', month: 'short' }) : null} />
                  <InsightRow icon={Flame} label="Best present streak" value={`${stats.bestStreak}d`} sub="Working days in a row" />
                </ul>
              )}
            </Card>
          </section>

          {/* ================= Trend ================= */}
          <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-7" aria-labelledby="dash-trend">
              <CardHeader id="dash-trend" icon={TrendingUp} title="Attendance trend" description="Days present per month — hatched part was late"
                actions={
                  <ul className="flex flex-wrap items-center gap-x-3 text-xs text-ink-3" aria-hidden="true">
                    <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: CHART.blue }} />On time</li>
                    <li className="flex items-center gap-1.5"><span className="shm-hatch h-2.5 w-2.5 rounded-[3px]" />Late</li>
                  </ul>
                } />
              <CardBody className="pt-10">
                {trendLoading ? <Skeleton className="h-[220px] w-full" />
                  : trendError ? <ErrorState title="Couldn’t load your trend" onRetry={fetchTrend} className="py-6" />
                    : trendData.length === 0 ? <EmptyState compact icon={TrendingUp} title="No history yet" />
                      : <ColumnChart data={trendData} highlightKey={month} height={200} valueLabel="On time" capLabel="Late" caption="Days present per month" />}
              </CardBody>
            </Card>

            <Card className="lg:col-span-5" aria-labelledby="dash-htrend">
              <CardHeader id="dash-htrend" icon={Timer} title="Hours per month" description={trend.length ? `${fmtHours(trend.reduce((a, r) => a + (r.hours || 0), 0))} over ${trend.length} month${trend.length === 1 ? '' : 's'}` : 'Total hours worked'} />
              <CardBody className="pt-10">
                {trendLoading ? <Skeleton className="h-[160px] w-full" />
                  : trendError ? <ErrorState title="Couldn’t load your trend" onRetry={fetchTrend} className="py-6" />
                    : trend.length === 0 ? <EmptyState compact icon={Timer} title="No history yet" />
                      : (
                        <LineArea
                          values={trend.map((r) => r.hours || 0)}
                          labels={trend.map((r) => monthLabel(r.month, 'short'))}
                          pointLabels={trend.map((r) => monthLabel(r.month))}
                          format={fmtHours}
                          height={160}
                          label="Total hours worked per month"
                          caption="Total hours worked per month"
                        />
                      )}
              </CardBody>
            </Card>
          </section>
        </>
      )}
    </div>
  );
}
