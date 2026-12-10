// SHM HRMS design system — data display, forms and overlays.
import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { X, ArrowUpRight } from 'lucide-react';
import { Skeleton, IconButton } from './primitives';
import { cn, CARD, TABLE, FIELD } from './tokens';

/* ------------------------------------------------------------------ */
/* Stat card (KPI)                                                     */
/* ------------------------------------------------------------------ */
// Subtle icon containers (flat light tints)
const STAT_ICON_TONES = {
  brand: 'bg-brand-50 text-brand-500',
  cyan: 'bg-cyan-50 text-cyan-600',
  navy: 'bg-brand-900 text-white',
  success: 'bg-success-50 text-success-700',
  warning: 'bg-warning-50 text-warning-700',
  danger: 'bg-danger-50 text-danger-700',
  neutral: 'bg-muted text-ink-3',
};
// Small accent dot for featured metrics
const STAT_ACCENT = {
  brand: 'bg-brand-500', cyan: 'bg-cyan-500', navy: 'bg-brand-900', success: 'bg-success-600',
  warning: 'bg-warning-600', danger: 'bg-danger-600', neutral: 'bg-ink-4',
};

/**
 * KPI tile: label, big value, optional icon, delta/hint line and footer.
 * `to` makes the whole card a link. `loading` / `error` render placeholders.
 */
export function StatCard({ label, value, icon, tone = 'brand', hint, delta, footer, to, state, loading = false, error = false, featured = false, chart, className, children }) {
  const Icon = icon;
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <p className="flex items-center gap-2 text-sm leading-5 text-ink-3">
          {featured && <span className={cn('h-1.5 w-1.5 rounded-full', STAT_ACCENT[tone] || STAT_ACCENT.brand)} aria-hidden="true" />}
          {label}
        </p>
        {Icon && (
          <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', STAT_ICON_TONES[tone] || STAT_ICON_TONES.brand)} aria-hidden="true">
            <Icon size={17} />
          </span>
        )}
      </div>
      <div className="mt-2">
        {loading ? (
          <Skeleton className="h-8 w-20" />
        ) : error ? (
          <p className="text-sm font-medium text-ink-3">Unavailable</p>
        ) : (
          <p className={cn('font-serif font-normal leading-none text-ink tabular-nums', featured ? 'text-[32px]' : 'text-[28px]')}>{value}</p>
        )}
      </div>
      {(delta || hint) && !loading && !error && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px] text-ink-3">
          {delta}
          {hint && <span className="min-w-0 truncate">{hint}</span>}
        </div>
      )}
      {chart && !loading && !error && <div className="mt-4">{chart}</div>}
      {children}
      {footer && <div className="mt-4 border-t border-line pt-3 text-[13px] text-ink-3">{footer}</div>}
    </>
  );
  const cls = cn(
    CARD,
    'group relative flex min-w-0 flex-col overflow-hidden p-4 sm:p-5',
    className
  );
  if (to) {
    return (
      <Link
        to={to}
        state={state}
        className={cn(cls, 'transition-[box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:shadow-raised motion-reduce:hover:translate-y-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500')}
      >
        {body}
        <ArrowUpRight size={14} className="absolute bottom-4 right-4 text-ink-4 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" />
      </Link>
    );
  }
  return <div className={cls}>{body}</div>;
}

/* ------------------------------------------------------------------ */
/* Tables                                                              */
/* ------------------------------------------------------------------ */

/** Thin wrappers so tables look identical everywhere. */
export function Table({ className, children, caption, scroll = false }) {
  return (
    <div className={cn(TABLE.wrap, scroll && TABLE.scroll)}>
      <table className={cn(TABLE.table, className)}>
        {caption && <caption className="sr-only">{caption}</caption>}
        {children}
      </table>
    </div>
  );
}
export const THead = ({ children }) => <thead className={TABLE.thead}>{children}</thead>;
export const TH = ({ className, numeric, children, ...rest }) => <th scope="col" className={cn(TABLE.th, numeric && 'text-right', className)} {...rest}>{children}</th>;
export const TR = ({ className, children, ...rest }) => <tr className={cn(TABLE.tr, className)} {...rest}>{children}</tr>;
export const TD = ({ className, numeric, children, ...rest }) => <td className={cn(TABLE.td, numeric && TABLE.num, className)} {...rest}>{children}</td>;
/** Row actions: revealed on row hover / focus on desktop, always visible on touch. */
export const RowActions = ({ className, persistent = false, children }) => <div className={cn(TABLE.actions, persistent && 'shm-row-actions-on', className)}>{children}</div>;

/* ------------------------------------------------------------------ */
/* Forms                                                               */
/* ------------------------------------------------------------------ */


/**
 * Labelled form field. Children receive id/aria wiring through `render`,
 * or pass a plain control and an explicit `htmlFor`.
 */
export function Field({ label, hint, error, required, htmlFor, className, children }) {
  return (
    <div className={cn('min-w-0', className)}>
      {label && (
        <label htmlFor={htmlFor} className={FIELD.label}>
          {label}{required && <span className="ml-0.5 text-danger-600" aria-hidden="true">*</span>}
        </label>
      )}
      {children}
      {error ? <p className={FIELD.error} role="alert">{error}</p> : hint ? <p className={FIELD.hint}>{hint}</p> : null}
    </div>
  );
}

export function Input({ className, ...rest }) { return <input className={cn(FIELD.input, className)} {...rest} />; }
export function Select({ className, children, ...rest }) { return <select className={cn(FIELD.select, className)} {...rest}>{children}</select>; }
export function Textarea({ className, ...rest }) { return <textarea className={cn(FIELD.textarea, className)} {...rest} />; }

/* ------------------------------------------------------------------ */
/* Modal                                                               */
/* ------------------------------------------------------------------ */
/**
 * Accessible dialog rendered in a portal: Esc / backdrop closes (unless `dismissible` is false),
 * focus moves into the dialog and returns on close. Sizes: sm 420, md 560, lg 720, xl 920.
 */
export function Modal({ open, onClose, title, description, icon, size = 'md', footer, dismissible = true, children, className, bodyClassName }) {
  const Icon = icon;
  const titleId = useId();
  const panelRef = useRef(null);
  const prevFocus = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    prevFocus.current = document.activeElement;
    const t = setTimeout(() => {
      const el = panelRef.current?.querySelector('[autofocus], input, select, textarea, button:not([data-modal-close])');
      (el || panelRef.current)?.focus();
    }, 20);
    const onKey = (e) => { if (e.key === 'Escape' && dismissible) onClose?.(); };
    document.addEventListener('keydown', onKey);
    return () => { clearTimeout(t); document.removeEventListener('keydown', onKey); prevFocus.current?.focus?.(); };
  }, [open, dismissible, onClose]);

  if (!open) return null;
  const width = { sm: 'sm:max-w-[420px]', md: 'sm:max-w-[560px]', lg: 'sm:max-w-[720px]', xl: 'sm:max-w-[920px]' }[size];

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-end justify-center bg-brand-950/45 backdrop-blur-[3px] sm:items-center sm:p-4"
      onMouseDown={(e) => { if (dismissible && e.target === e.currentTarget) onClose?.(); }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        tabIndex={-1}
        className={cn('shm-sheet glass-strong flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[24px] outline-none sm:max-h-[90vh] sm:rounded-card', width, className)}
      >
        <span className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-line-strong sm:hidden" aria-hidden="true" />
        {(title || Icon) && (
          <div className="flex shrink-0 items-start justify-between gap-4 border-b border-line px-4 py-4 sm:px-5">
            <div className="flex min-w-0 items-start gap-3">
              {Icon && (
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-500" aria-hidden="true"><Icon size={18} /></span>
              )}
              <div className="min-w-0">
                <h2 id={titleId} className="font-display text-base font-semibold leading-6 text-ink">{title}</h2>
                {description && <p className="mt-0.5 text-[13px] leading-5 text-ink-3">{description}</p>}
              </div>
            </div>
            {dismissible && <IconButton icon={X} label="Close" size="sm" onClick={onClose} data-modal-close />}
          </div>
        )}
        <div className={cn('min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5', bodyClassName)}>{children}</div>
        {footer && <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-line bg-subtle px-4 py-3 sm:px-5 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:flex-row sm:flex-wrap sm:items-center sm:justify-end [&>*]:w-full sm:[&>*]:w-auto">{footer}</div>}
      </div>
    </div>,
    document.body
  );
}

/* ------------------------------------------------------------------ */
/* Toolbar (filters row above tables)                                  */
/* ------------------------------------------------------------------ */
export function Toolbar({ className, children }) {
  return <div className={cn('flex flex-wrap items-center gap-2 border-b border-line px-4 py-3 sm:px-5 [&>*]:max-sm:min-w-0', className)}>{children}</div>;
}

/* ------------------------------------------------------------------ */
/* Progress / meter                                                    */
/* ------------------------------------------------------------------ */
export function Meter({ value = 0, max = 100, tone = 'brand', label, className }) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  const bar = { brand: 'bg-brand-500', navy: 'bg-brand-900', success: 'bg-success-600', warning: 'bg-warning-600', danger: 'bg-danger-600', neutral: 'bg-ink-4' }[tone];
  return (
    <div className={cn('h-1.5 w-full overflow-hidden rounded-full bg-muted', className)} role="meter" aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} aria-label={label}>
      <div className={cn('h-full rounded-full transition-[width] duration-500', bar)} style={{ width: `${pct}%` }} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Form layout: titled sections + sticky action bar                    */
/* ------------------------------------------------------------------ */
/** A titled group of fields. Title/description on the left on wide screens, fields on the right. */
export function FormSection({ title, description, icon, aside, children, className, columns = 2, stacked = false }) {
  const Icon = icon;
  const cols = { 1: 'sm:grid-cols-1', 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-2 lg:grid-cols-3' }[columns] || 'sm:grid-cols-2';
  return (
    <section className={cn('grid gap-5 border-b border-line py-6 first:pt-0 last:border-b-0 last:pb-0', !stacked && 'lg:grid-cols-[260px_minmax(0,1fr)] lg:gap-10', stacked && 'gap-4', className)}>
      <div className="min-w-0">
        <h3 className="flex items-center gap-2 text-[15px] font-semibold text-ink">
          {Icon && <Icon size={16} className="text-brand-500" aria-hidden="true" />}{title}
        </h3>
        {description && <p className="mt-1 text-[13px] leading-5 text-ink-3">{description}</p>}
        {aside && <div className="mt-3">{aside}</div>}
      </div>
      <div className={cn('grid grid-cols-1 gap-4', cols)}>{children}</div>
    </section>
  );
}

/** Save / Cancel bar that stays pinned to the bottom of the viewport while a long form scrolls. */
export function StickyActions({ children, hint, className }) {
  return (
    <div className={cn('sticky bottom-0 z-20 -mx-4 mt-6 border-t border-line bg-surface/95 px-4 py-3 shadow-[0_-8px_24px_-16px_rgba(7,31,68,0.35)] backdrop-blur-sm sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8', 'pb-[max(0.75rem,env(safe-area-inset-bottom))]', className)}>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="hidden text-[13px] text-ink-3 sm:block">{hint}</p>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center [&>*]:w-full sm:[&>*]:w-auto">{children}</div>
      </div>
    </div>
  );
}
