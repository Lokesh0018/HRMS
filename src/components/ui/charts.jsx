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
/* Tick meter — many thin rounded ticks; segments fill left to right    */
/* ------------------------------------------------------------------ */
export function TickMeter({ segments, total, ticks = 46, height = 34, label, className }) {
  const sum = Math.max(1, total);
  let acc = 0;
  const ranges = segments.map((s) => { const r = { from: acc / sum, to: (acc + s.value) / sum, color: s.color }; acc += s.value; return r; });
  const colorAt = (pos) => ranges.find((r) => pos >= r.from && pos < r.to)?.color || CHART.grey;
  return (
    <div className={cn('flex w-full items-end justify-between gap-[3px]', className)} style={{ height }} role="img" aria-label={label}>
      {Array.from({ length: ticks }).map((_, i) => (
        <span key={i} className="shm-tick-in h-full flex-1 rounded-full" style={{ background: colorAt((i + 0.5) / ticks), animationDelay: `${120 + i * 14}ms`, maxWidth: 7 }} />
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Column chart — value bar + hatched cap; one highlighted column       */
/* data: [{ key, label, value, cap, tip:{title, lines:[{label,value,color}]} }]  */
/* ------------------------------------------------------------------ */
export function ColumnChart({ data, max, highlightKey, height = 220, caption, valueLabel = 'Value', capLabel = 'Cap' }) {
  const [hover, setHover] = useState(null);
  const top = Math.max(1, max ?? Math.max(...data.map((d) => d.value + (d.cap || 0))));
  const active = hover ?? data.findIndex((d) => d.key === highlightKey);
  return (
    <div>
      <div className="relative flex items-end gap-2 sm:gap-3" style={{ height }} onMouseLeave={() => setHover(null)}>
        {data.map((d, i) => {
          const on = i === active;
          const dim = hover !== null && !on;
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
              {ch > 0 && <span className="shm-hatch w-full rounded-[10px] transition-opacity duration-200" style={{ height: `${ch}%`, opacity: dim ? 0.5 : 1 }} />}
              <span
                className="shm-grow-y w-full rounded-[10px] transition-[background-color,opacity] duration-200"
                style={{ height: `${Math.max(vh, d.value > 0 ? 3 : 0)}%`, background: on ? CHART.blue : CHART.light, opacity: dim ? 0.55 : 1, animationDelay: `${i * 35}ms` }}
              />
              {on && d.tip && (
                <span className="shm-fade-swap pointer-events-none absolute left-1/2 z-10 min-w-[132px] -translate-x-1/2 whitespace-nowrap rounded-xl bg-brand-900 px-3 py-2 text-left text-xs text-white shadow-pop"
                  style={{ bottom: `calc(${Math.min(62, vh)}% + 10px)` }}>
                  <span className="block font-semibold">{d.tip.title}</span>
                  {d.tip.lines?.map((l) => (
                    <span key={l.label} className="mt-1 flex items-center gap-1.5 text-[11px] text-white/80">
                      <span className="h-2 w-2 rounded-full border border-white/60" style={{ background: l.color }} aria-hidden="true" />
                      {l.value} {l.label}
                    </span>
                  ))}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="mt-2.5 flex gap-2 sm:gap-3" aria-hidden="true">
        {data.map((d, i) => (
          <span key={d.key} className={cn('min-w-0 flex-1 truncate text-center text-xs', i === active ? 'font-semibold text-brand-500' : 'text-ink-4')}>{d.label}</span>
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
/* Ring chart — thick arcs with rounded ends and % pills on each arc    */
/* ------------------------------------------------------------------ */
export function RingChart({ segments, size = 150, thickness = 16, center, label }) {
  const total = segments.reduce((a, s) => a + s.value, 0);
  const r = (size - thickness) / 2;
  const c = size / 2;
  const circ = 2 * Math.PI * r;
  const gap = segments.filter((s) => s.value > 0).length > 1 ? 10 : 0;
  const arcs = segments.filter((s) => s.value > 0).reduce((list, s) => {
    const len = (s.value / Math.max(1, total)) * circ;
    const offset = list.length ? list[list.length - 1].offset + list[list.length - 1].len : 0;
    return [...list, { ...s, len, offset, mid: (offset + len / 2) / circ }]; // mid: 0..1 around the circle
  }, []);
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle cx={c} cy={c} r={r} fill="none" stroke={CHART.grey} strokeWidth={thickness} opacity={total ? 0 : 1} />
        {arcs.map((s) => (
          <circle key={s.key} cx={c} cy={c} r={r} fill="none" stroke={s.color} strokeWidth={thickness} strokeLinecap="round"
            strokeDasharray={`${Math.max(0.01, s.len - gap)} ${circ}`} strokeDashoffset={-(s.offset + gap / 2)} className="shm-ring-arc" />
        ))}
      </svg>
      {arcs.map((s) => {
        const ang = s.mid * 2 * Math.PI - Math.PI / 2;
        const x = c + r * Math.cos(ang);
        const y = c + r * Math.sin(ang);
        return (
          <span key={s.key} className="shm-pop pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full border border-line bg-surface px-1.5 py-px text-[11px] font-medium tabular-nums text-ink shadow-[0_1px_3px_rgba(32,33,42,0.12)]" style={{ left: x, top: y }}>
            {Math.round((s.value / Math.max(1, total)) * 100)}%
          </span>
        );
      })}
      {center && <span className="absolute inset-0 flex flex-col items-center justify-center text-center">{center}</span>}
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

export function LineArea({ values, labels = [], dark = false, height = 110, max, label, caption }) {
  const id = useId().replace(/:/g, '');
  const W = 300; const H = 100; const pad = 4;
  const top = Math.max(1, max ?? Math.max(...values, 1));
  const n = values.length;
  const pts = values.map((v, i) => [pad + (n === 1 ? (W - pad * 2) / 2 : (i * (W - pad * 2)) / (n - 1)), H - 6 - (v / top) * (H - 16)]);
  const line = smooth(pts);
  const area = pts.length ? `${line} L${pts[pts.length - 1][0]},${H} L${pts[0][0]},${H} Z` : '';
  const stroke = dark ? '#FFFFFF' : CHART.blue;
  const last = pts[pts.length - 1];
  return (
    <div role="img" aria-label={label}>
      <div className="relative" style={{ height }}>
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
        </svg>
        {last && (
          <span className="shm-pop absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2" style={{ left: `${(last[0] / W) * 100}%`, top: `${(last[1] / H) * 100}%`, '--d': '1400ms' }} aria-hidden="true">
            <span className={cn('shm-ping absolute inset-0 rounded-full', dark ? 'bg-white/60' : 'bg-brand-400/60')} />
            <span className={cn('absolute inset-0 rounded-full ring-[3px]', dark ? 'bg-white ring-white/25' : 'bg-brand-500 ring-brand-100')} />
          </span>
        )}
      </div>
      {labels.length > 0 && (
        <div className={cn('mt-2 flex justify-between text-[11px] tabular-nums', dark ? 'text-white/60' : 'text-ink-4')} aria-hidden="true">
          {labels.map((l, i) => <span key={`${l}-${i}`}>{l}</span>)}
        </div>
      )}
      {caption && (
        <table className="sr-only">
          <caption>{caption}</caption>
          <tbody>{values.map((v, i) => <tr key={i}><th scope="row">{labels[i] ?? i + 1}</th><td>{v}</td></tr>)}</tbody>
        </table>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Mini bars — white rounded bars for the blue feature card             */
/* ------------------------------------------------------------------ */
export function MiniBars({ data, height = 140, label, highlightLast = true }) {
  const top = Math.max(1, ...data.map((d) => d.value));
  return (
    <div role="img" aria-label={label}>
      <div className="flex items-end justify-between gap-2" style={{ height }}>
        {data.map((d, i) => {
          const last = highlightLast && i === data.length - 1;
          const h = Math.max(8, (d.value / top) * 100);
          return (
            <span key={d.key} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end">
              {last && <span className="mb-1.5 h-1.5 w-1.5 rounded-full bg-cyan-500" aria-hidden="true" />}
              <span className={cn('shm-grow-y w-full max-w-[26px] rounded-full', last ? 'shm-hatch-white' : 'bg-white')} style={{ height: `${h}%`, animationDelay: `${i * 40}ms` }} title={`${d.label}: ${d.value}`} />
            </span>
          );
        })}
      </div>
      <div className="mt-2 flex justify-between gap-2" aria-hidden="true">
        {data.map((d) => <span key={d.key} className="min-w-0 flex-1 text-center text-[11px] font-medium text-white/80">{d.short}</span>)}
      </div>
      <table className="sr-only">
        <tbody>{data.map((d) => <tr key={d.key}><th scope="row">{d.label}</th><td>{d.value}</td></tr>)}</tbody>
      </table>
    </div>
  );
}
