// SHM HRMS design system — chart components (SVG/CSS, no chart library).
// Colours mirror the tokens in src/index.css. Every chart also renders an sr-only table.
import React, { useEffect, useId, useRef, useState } from 'react';
import { cn, CHART } from './tokens';



/* ------------------------------------------------------------------ */
/* CountUp — eases a number from its previous value to the new one      */
/* ------------------------------------------------------------------ */
const defaultFormat = (n) => Math.round(n).toLocaleString('en-IN');
export function CountUp({ value, format = defaultFormat, duration = 900 }) {
  const target = Number(value) || 0;
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const start = from.current;
    const t0 = performance.now();
    let raf;
    const step = (t) => {
      const p = reduce ? 1 : Math.min(1, (t - t0) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setShown(start + (target - start) * eased);
      if (p < 1) raf = requestAnimationFrame(step);
      else from.current = target;
    };
    raf = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(raf); from.current = target; };
  }, [target, duration]);
  return (
    <>
      <span aria-hidden="true">{format(shown)}</span>
      <span className="sr-only">{format(target)}</span>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Hover tooltip shared by every chart (only rendered while hovering)   */
/* ------------------------------------------------------------------ */
// Phones: tooltips on the first / last column hug that edge instead of centring, so they
// aren't clipped by the card or pushed past the screen edge (desktop keeps the centred tip).
const edgeTip = (i, n) => (n < 2 ? '' : i === 0 ? 'max-sm:left-0! max-sm:translate-x-0' : i === n - 1 ? 'max-sm:left-auto! max-sm:right-0 max-sm:translate-x-0' : '');

function ChartTip({ title, rows = [], light = false, style, className }) {
  return (
    <span
      className={cn(
        'shm-tip pointer-events-none absolute z-20 -translate-x-1/2 whitespace-nowrap rounded-xl px-3 py-2 text-left text-xs shadow-pop',
        light ? 'bg-surface text-ink ring-1 ring-line' : 'bg-brand-900 text-white',
        className
      )}
      style={style}
      role="presentation"
    >
      {title && <span className="block font-semibold">{title}</span>}
      {rows.map((r) => (
        <span key={r.label} className={cn('mt-1 flex items-center gap-1.5 text-[11px]', light ? 'text-ink-3' : 'text-white/80')}>
          {r.color && <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: r.color, boxShadow: r.color === 'transparent' ? 'inset 0 0 0 1px currentColor' : undefined }} aria-hidden="true" />}
          <span className={cn('font-semibold tabular-nums', light ? 'text-ink' : 'text-white')}>{r.value}</span> {r.label}
        </span>
      ))}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Tick meter — thin rounded ticks; hover a run to see its value        */
/* segments: [{ label, value, color }]                                 */
/* ------------------------------------------------------------------ */
export function TickMeter({ segments, total, ticks = 46, height = 34, label, className, restLabel = null, unit = '' }) {
  const [hover, setHover] = useState(null); // segment index, or 'rest'
  const sum = Math.max(1, total);
  const ranges = segments.reduce((list, s, i) => {
    const start = list.length ? list[list.length - 1].end : 0;
    return [...list, { ...s, i, end: start + s.value, from: start / sum, to: (start + s.value) / sum }];
  }, []);
  const used = Math.min(sum, ranges.length ? ranges[ranges.length - 1].end : 0);
  const segAt = (pos) => ranges.find((r) => r.value > 0 && pos >= r.from && pos < r.to);
  const hovered = hover === null ? null : hover === 'rest' ? { label: restLabel, value: Math.max(0, sum - used), color: CHART.grey } : ranges[hover];
  const hoverX = (() => {
    if (hover === null) return 0;
    if (hover === 'rest') return ((used / sum) + 1) / 2;
    const r = ranges[hover]; return (r.from + r.to) / 2;
  })();
  const onMove = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    const pos = Math.min(0.999, Math.max(0, (e.clientX - box.left) / box.width));
    const seg = segAt(pos);
    setHover(seg ? seg.i : (restLabel && sum - used > 0 ? 'rest' : null));
  };
  return (
    <div className={cn('relative', className)}>
      <div className="flex w-full cursor-default items-end justify-between gap-[3px]" style={{ height }} role="img" aria-label={label}
        onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        {Array.from({ length: ticks }).map((_, i) => {
          const pos = (i + 0.5) / ticks;
          const seg = segAt(pos);
          const mine = seg ? seg.i : 'rest';
          const dim = hover !== null && hover !== mine;
          const rest = !seg;
          return (
            <span key={i} className="shm-tick-in h-full flex-1 rounded-full transition-opacity duration-200"
              style={{ background: seg?.color || CHART.grey, opacity: dim ? (rest ? 0.6 : 0.35) : 1, animationDelay: `${120 + i * 14}ms`, maxWidth: 7 }} />
          );
        })}
      </div>
      {hovered && (
        <ChartTip title={hovered.label} rows={[{ label: `${unit}${total > 0 ? ` · ${Math.round((hovered.value / Math.max(1, total)) * 100)}%` : ''}`, value: hovered.value, color: hovered.color }]}
          style={{ left: `${Math.min(88, Math.max(12, hoverX * 100))}%`, bottom: `calc(100% + 8px)` }} />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Column chart — value bar + hatched cap; tooltip on hover/focus only  */
/* data: [{ key, label, value, cap, tip:{title, lines:[{label,value,color}]} }]  */
/* ------------------------------------------------------------------ */
export function ColumnChart({ data, max, highlightKey, height = 220, caption, valueLabel = 'Value', capLabel = 'Cap' }) {
  const [hover, setHover] = useState(null);
  const top = Math.max(1, max ?? Math.max(...data.map((d) => d.value + (d.cap || 0))));
  const marked = data.findIndex((d) => d.key === highlightKey);
  return (
    <div>
      <div className="relative flex items-end gap-2 sm:gap-3" style={{ height }} onMouseLeave={() => setHover(null)}>
        {data.map((d, i) => {
          const isHover = hover === i;
          const strong = hover === null ? i === marked : isHover;
          const dim = hover !== null && !isHover;
          const vh = (d.value / top) * 100;
          const ch = ((d.cap || 0) / top) * 100;
          return (
            <button
              key={d.key}
              type="button"
              onMouseEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              aria-label={`${d.tip?.title || d.label}: ${valueLabel} ${d.value}${d.cap !== undefined ? `, ${capLabel} ${d.cap}` : ''}`}
              className="relative flex h-full min-w-0 flex-1 cursor-pointer flex-col items-stretch justify-end gap-[3px] rounded-[10px] outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
            >
              {ch > 0 && <span className="shm-hatch w-full rounded-[10px] transition-opacity duration-200" style={{ height: `${ch}%`, opacity: dim ? 0.45 : 1 }} />}
              <span
                className="shm-grow-y w-full rounded-[10px] transition-[background-color,opacity] duration-200"
                style={{ height: `${Math.max(vh, d.value > 0 ? 3 : 0)}%`, background: strong ? CHART.blue : CHART.light, opacity: dim ? 0.5 : 1, animationDelay: `${i * 35}ms` }}
              />
              {isHover && d.tip && (
                <ChartTip title={d.tip.title} rows={d.tip.lines} className={edgeTip(i, data.length)}
                  style={{ left: '50%', bottom: `calc(${Math.min(70, vh)}% + 10px)` }} />
              )}
            </button>
          );
        })}
      </div>
      <div className="mt-3 flex gap-2 sm:gap-3" aria-hidden="true">
        {data.map((d, i) => (
          <span key={d.key} className={cn('min-w-0 flex-1 truncate text-center text-xs transition-colors',
            (hover === null ? i === marked : hover === i) ? 'font-semibold text-brand-500' : 'text-ink-4')}>{d.label}</span>
        ))}
      </div>
      <table className="sr-only">
        {caption && <caption>{caption}</caption>}
        <thead><tr><th scope="col">Item</th><th scope="col">{valueLabel}</th><th scope="col">{capLabel}</th></tr></thead>
        <tbody>{data.map((d) => <tr key={d.key}><th scope="row">{d.tip?.title || d.label}</th><td>{d.value}</td><td>{d.cap ?? '—'}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Ring chart — thick rounded arcs; hover an arc (or legend row via     */
/* activeKey/onActiveChange) to show its value in the centre            */
/* ------------------------------------------------------------------ */
export function RingChart({ segments, size = 150, thickness = 16, center, label, activeKey, onActiveChange }) {
  const [own, setOwn] = useState(null);
  const active = activeKey !== undefined ? activeKey : own;
  const setActive = (k) => { setOwn(k); onActiveChange?.(k); };
  const total = segments.reduce((a, s) => a + s.value, 0);
  const r = (size - thickness) / 2 - 3;
  const c = size / 2;
  const circ = 2 * Math.PI * r;
  const gap = segments.filter((s) => s.value > 0).length > 1 ? 10 : 0;
  const arcs = segments.filter((s) => s.value > 0).reduce((list, s) => {
    const len = (s.value / Math.max(1, total)) * circ;
    const offset = list.length ? list[list.length - 1].offset + list[list.length - 1].len : 0;
    return [...list, { ...s, len, offset }];
  }, []);
  const hovered = arcs.find((a) => a.key === active);
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={label} onMouseLeave={() => setActive(null)}>
      <svg width={size} height={size} className="-rotate-90 overflow-visible" aria-hidden="true">
        <circle cx={c} cy={c} r={r} fill="none" stroke={CHART.grey} strokeWidth={thickness} opacity={total ? 0 : 1} />
        {arcs.map((s) => {
          const on = s.key === active;
          return (
            <circle key={s.key} cx={c} cy={c} r={r} fill="none" stroke={s.color} strokeLinecap="round"
              strokeWidth={on ? thickness + 5 : thickness}
              strokeDasharray={`${Math.max(0.01, s.len - gap)} ${circ}`} strokeDashoffset={-(s.offset + gap / 2)}
              className="shm-ring-arc cursor-pointer transition-[stroke-width,opacity] duration-200"
              style={{ opacity: active && !on ? 0.3 : 1, pointerEvents: 'stroke' }}
              onMouseEnter={() => setActive(s.key)} />
          );
        })}
      </svg>
      <span className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
        {hovered ? (
          <span key={hovered.key} className="shm-fade-swap flex flex-col items-center">
            <span className="font-serif text-[26px] leading-none text-ink tabular-nums">{hovered.value}</span>
            <span className="mt-1 max-w-[90px] truncate text-[11px] text-ink-3">{hovered.label}</span>
            <span className="text-[11px] font-medium tabular-nums" style={{ color: hovered.color === CHART.light ? CHART.blue : hovered.color }}>{Math.round((hovered.value / Math.max(1, total)) * 100)}%</span>
          </span>
        ) : center}
      </span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Ring + legend with shared hover (legend row <-> arc)                */
/* rows: segments plus optional extra summary rows {key,label,value}    */
/* ------------------------------------------------------------------ */
export function RingPanel({ segments, center, label, size = 140, thickness = 15, extraRows = [], showShare = false, className }) {
  const [active, setActive] = useState(null);
  const total = segments.reduce((a, s) => a + s.value, 0);
  return (
    <div className={cn('flex flex-col items-center gap-6', className)}>
      <RingChart segments={segments} size={size} thickness={thickness} center={center} label={label} activeKey={active} onActiveChange={setActive} />
      <ul className="w-full min-w-0 flex-1 space-y-1 text-sm" onMouseLeave={() => setActive(null)}>
        {segments.map((s) => {
          const on = active === s.key;
          const dim = active !== null && !on;
          return (
            <li key={s.key}
              className={cn('flex cursor-default items-center justify-between gap-3 rounded-lg px-2 py-1.5 transition-[background-color,opacity] duration-200', on && 'bg-subtle', dim && 'opacity-50')}
              onMouseEnter={() => setActive(s.value > 0 ? s.key : null)}>
              <span className="flex min-w-0 items-center gap-2.5 text-ink-2">
                <span className="h-2.5 w-2.5 shrink-0 rounded-[4px]" style={{ background: s.color }} aria-hidden="true" />
                <span className="truncate">{s.label}</span>
              </span>
              <span className="flex items-baseline gap-2 tabular-nums">
                {showShare && <span className="text-xs text-ink-4">{Math.round((s.value / Math.max(1, total)) * 100)}%</span>}
                <span className="min-w-[1.5rem] text-right font-medium text-ink">{s.value}</span>
              </span>
            </li>
          );
        })}
        {extraRows.map((r) => (
          <li key={r.key} className="flex items-center justify-between gap-3 border-t border-line px-2 pt-2.5 text-ink-3">
            <span className="truncate">{r.label}</span>
            <span className="min-w-[1.5rem] text-right font-medium tabular-nums text-ink">{r.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Stack column — stacked vertical pills (+ optional hatched remainder) */
/* ------------------------------------------------------------------ */
export function StackColumn({ segments, total, height = 150, width = 38, label }) {
  const sum = Math.max(1, total);
  return (
    <div className="flex shrink-0 flex-col gap-[5px]" style={{ height, width }} role="img" aria-label={label}>
      {segments.filter((s) => s.value > 0).map((s) => (
        <span key={s.key} className={cn('w-full rounded-[9px]', s.hatch && 'shm-hatch-grey')} style={{ flexGrow: s.value / sum, minHeight: 10, background: s.hatch ? undefined : s.color }} />
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Line area — smooth line, gradient fill, end-point dot                */
/* ------------------------------------------------------------------ */
function smooth(pts) {
  if (pts.length < 2) return pts.length ? `M${pts[0][0]},${pts[0][1]}` : '';
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i]; const p1 = pts[i]; const p2 = pts[i + 1]; const p3 = pts[i + 2] || p2;
    const t = 0.16;
    // clamp control points between the two endpoints' y so the curve never overshoots
    const lo = Math.min(p1[1], p2[1]); const hi = Math.max(p1[1], p2[1]);
    const cy = (v) => Math.min(hi, Math.max(lo, v)).toFixed(1);
    d += ` C${(p1[0] + (p2[0] - p0[0]) * t).toFixed(1)},${cy(p1[1] + (p2[1] - p0[1]) * t)} ${(p2[0] - (p3[0] - p1[0]) * t).toFixed(1)},${cy(p2[1] - (p3[1] - p1[1]) * t)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return d;
}

export function LineArea({ values, labels = [], pointLabels = [], format = (v) => v, dark = false, height = 110, max, label, caption }) {
  const id = useId().replace(/:/g, '');
  const [hover, setHover] = useState(null);
  const W = 300; const H = 100; const pad = 4;
  const top = Math.max(1, max ?? Math.max(...values, 1));
  const n = values.length;
  const pts = values.map((v, i) => [pad + (n === 1 ? (W - pad * 2) / 2 : (i * (W - pad * 2)) / (n - 1)), H - 6 - (v / top) * (H - 16)]);
  const line = smooth(pts);
  const area = pts.length ? `${line} L${pts[pts.length - 1][0]},${H} L${pts[0][0]},${H} Z` : '';
  const stroke = dark ? '#FFFFFF' : CHART.blue;
  const last = pts[pts.length - 1];
  const hp = hover !== null ? pts[hover] : null;
  const onMove = (e) => {
    if (!n) return;
    const box = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * W;
    let best = 0;
    pts.forEach((p, i) => { if (Math.abs(p[0] - x) < Math.abs(pts[best][0] - x)) best = i; });
    setHover(best);
  };
  return (
    <div role="img" aria-label={label}>
      <div className="relative cursor-crosshair" style={{ height }} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-full w-full overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={`la-${id}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={stroke} stopOpacity={dark ? 0.28 : 0.2} />
              <stop offset="100%" stopColor={stroke} stopOpacity="0" />
            </linearGradient>
          </defs>
          {[0.25, 0.5, 0.75].map((g) => (
            <line key={g} x1="0" x2={W} y1={H * g} y2={H * g} stroke={dark ? 'rgba(255,255,255,0.07)' : '#EEF2F6'} strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
          ))}
          <path d={area} fill={`url(#la-${id})`} className="shm-fade-late" />
          <path d={line} pathLength="1" fill="none" stroke={stroke} strokeWidth="2" strokeLinecap="round" vectorEffect="non-scaling-stroke" className="shm-draw" />
          {hp && <line x1={hp[0]} x2={hp[0]} y1="0" y2={H} stroke={dark ? 'rgba(255,255,255,0.35)' : 'rgba(12,98,180,0.35)'} strokeDasharray="2 3" vectorEffect="non-scaling-stroke" />}
        </svg>
        {last && hover === null && (
          <span className="shm-pop absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2" style={{ left: `${(last[0] / W) * 100}%`, top: `${(last[1] / H) * 100}%`, '--d': '1400ms' }} aria-hidden="true">
            <span className={cn('shm-ping absolute inset-0 rounded-full', dark ? 'bg-white/60' : 'bg-brand-400/60')} />
            <span className={cn('absolute inset-0 rounded-full ring-[3px]', dark ? 'bg-white ring-white/25' : 'bg-brand-500 ring-brand-100')} />
          </span>
        )}
        {hp && (
          <>
            <span className={cn('pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full ring-[3px]', dark ? 'bg-white ring-white/25' : 'bg-brand-500 ring-brand-100')}
              style={{ left: `${(hp[0] / W) * 100}%`, top: `${(hp[1] / H) * 100}%` }} aria-hidden="true" />
            <ChartTip light={dark} title={pointLabels[hover] ?? labels[hover] ?? `#${hover + 1}`} rows={[{ label: '', value: format(values[hover]) }]}
              style={{ left: `${Math.min(82, Math.max(18, (hp[0] / W) * 100))}%`, bottom: `calc(${100 - (hp[1] / H) * 100}% + 12px)` }} />
          </>
        )}
      </div>
      {labels.length > 0 && (
        <div className={cn('mt-2 flex justify-between text-[11px] tabular-nums max-sm:gap-1', dark ? 'text-white/60' : 'text-ink-4')} aria-hidden="true">
          {labels.map((l, i) => <span key={`${l}-${i}`} className="max-sm:min-w-0 max-sm:truncate">{l}</span>)}
        </div>
      )}
      {caption && (
        <table className="sr-only">
          <caption>{caption}</caption>
          <tbody>{values.map((v, i) => <tr key={i}><th scope="row">{pointLabels[i] ?? labels[i] ?? i + 1}</th><td>{format(v)}</td></tr>)}</tbody>
        </table>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Mini bars — white rounded bars for the blue feature card             */
/* ------------------------------------------------------------------ */
export function MiniBars({ data, height = 140, label, highlightLast = true, valueLabel = '' }) {
  const [hover, setHover] = useState(null);
  const top = Math.max(1, ...data.map((d) => d.value));
  return (
    <div role="img" aria-label={label}>
      <div className="relative flex items-end justify-between gap-2" style={{ height }} onMouseLeave={() => setHover(null)}>
        {data.map((d, i) => {
          const last = highlightLast && i === data.length - 1;
          const h = Math.max(8, (d.value / top) * 100);
          const dim = hover !== null && hover !== i;
          return (
            <span key={d.key} className="relative flex h-full min-w-0 flex-1 cursor-pointer flex-col items-center justify-end" onMouseEnter={() => setHover(i)}>
              <span className={cn('shm-grow-y w-full max-w-[26px] rounded-full transition-opacity duration-200', last ? 'shm-hatch-white' : 'bg-white')}
                style={{ height: `${h}%`, opacity: dim ? 0.45 : 1, animationDelay: `${i * 40}ms` }} />
              {hover === i && (
                <ChartTip light title={d.label} rows={[{ label: valueLabel, value: d.value }, ...(d.extra ? [{ label: d.extra.label, value: d.extra.value }] : [])]} className={edgeTip(i, data.length)}
                  style={{ left: '50%', bottom: `calc(${h}% + 10px)` }} />
              )}
            </span>
          );
        })}
      </div>
      <div className="mt-2 flex justify-between gap-2" aria-hidden="true">
        {data.map((d, i) => <span key={d.key} className={cn('min-w-0 flex-1 text-center text-[11px] font-medium transition-colors', hover === i ? 'text-white' : 'text-white/70')}>{d.short}</span>)}
      </div>
      <table className="sr-only">
        <tbody>{data.map((d) => <tr key={d.key}><th scope="row">{d.label}</th><td>{d.value}</td></tr>)}</tbody>
      </table>
    </div>
  );
}
