// SHM HRMS design system — core primitives.
// Every screen builds on these so spacing, type, borders and states stay consistent.
// Colours come from the tokens in src/index.css (@theme): brand-*, ink*, line*, canvas, subtle, muted,
// success-*, warning-*, danger-*, info-*.
import React, { forwardRef } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, AlertCircle, RotateCcw } from 'lucide-react';
import { cn, BTN_BASE, BUTTON_VARIANTS, buttonClass, CARD, BADGE_TONES, DOT_TONES } from './tokens';


/* ------------------------------------------------------------------ */
/* Buttons                                                             */
/* ------------------------------------------------------------------ */



export const Button = forwardRef(function Button(
  { variant = 'primary', size = 'md', icon, iconRight, loading = false, to, href, className, children, type, disabled, ...rest },
  ref
) {
  const Icon = icon;
  const IconRight = iconRight;
  const cls = buttonClass({ variant, size, className });
  const iconSize = size === 'xs' || size === 'sm' ? 14 : size === 'xl' ? 20 : size === 'touch' ? 18 : 16;
  const content = (
    <>
      {loading ? <Loader2 size={iconSize} className="animate-spin" aria-hidden="true" /> : Icon ? <Icon size={iconSize} aria-hidden="true" /> : null}
      {children}
      {IconRight && !loading ? <IconRight size={iconSize} aria-hidden="true" /> : null}
    </>
  );
  if (to) return <Link ref={ref} to={to} className={cls} {...rest}>{content}</Link>;
  if (href) return <a ref={ref} href={href} className={cls} {...rest}>{content}</a>;
  return (
    <button ref={ref} type={type || 'button'} className={cls} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {content}
    </button>
  );
});

export const IconButton = forwardRef(function IconButton(
  { icon, label, variant = 'ghost', size = 'md', className, ...rest },
  ref
) {
  const Icon = icon;
  const dims = { sm: 'h-8 w-8 max-sm:h-9 max-sm:w-9', md: 'h-9 w-9 max-sm:h-10 max-sm:w-10', lg: 'h-10 w-10 max-sm:h-11 max-sm:w-11' }[size];
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      title={label}
      className={cn(BTN_BASE, BUTTON_VARIANTS[variant], dims, 'px-0', className)}
      {...rest}
    >
      <Icon size={size === 'sm' ? 15 : 17} aria-hidden="true" />
    </button>
  );
});

/* ------------------------------------------------------------------ */
/* Card                                                                */
/* ------------------------------------------------------------------ */

export function Card({ as = 'section', className, children, ...rest }) {
  const Tag = as;
  return <Tag className={cn(CARD, 'flex min-w-0 flex-col', className)} {...rest}>{children}</Tag>;
}

/**
 * Card header: icon (optional) · title + description · right-side actions.
 * Pass `divider={false}` for a header that flows straight into the body.
 */
export function CardHeader({ icon, title, description, actions, badge, divider = true, className, titleAs = 'h2', id }) {
  const Icon = icon;
  const T = titleAs;
  return (
    <div className={cn('flex flex-wrap items-start justify-between gap-x-4 gap-y-3 px-4 pt-4 sm:px-5', divider ? 'border-b border-line pb-4' : 'pb-1', className)}>
      <div className="flex min-w-0 items-start gap-3">
        {Icon && (
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-500" aria-hidden="true">
            <Icon size={16} />
          </span>
        )}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <T id={id} className="font-sans text-base font-medium leading-6 tracking-[-0.01em] text-ink">{title}</T>
            {badge}
          </div>
          {description && <p className="mt-0.5 text-[13px] leading-5 text-ink-3">{description}</p>}
        </div>
      </div>
      {actions && <div className="flex min-w-0 max-w-full shrink-0 flex-wrap max-sm:shrink items-center gap-2">{actions}</div>}
    </div>
  );
}

export function CardBody({ className, children }) {
  return <div className={cn('min-w-0 flex-1 p-4 sm:p-5', className)}>{children}</div>;
}

export function CardFooter({ className, children }) {
  return <div className={cn('flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 text-[13px] sm:px-5 text-ink-3', className)}>{children}</div>;
}

/* ------------------------------------------------------------------ */
/* Page header                                                         */
/* ------------------------------------------------------------------ */
/**
 * Every page starts with this: title (the page's only <h1>), one-line description,
 * optional eyebrow/meta row and right-aligned primary actions. Below it, an optional
 * `tabs` slot (e.g. a <Segmented>) for page-level views.
 */
export function PageHeader({ title, description, eyebrow, meta, actions, tabs, className }) {
  return (
    <header className={cn('flex flex-col gap-4', className)}>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          {eyebrow && <p className="mb-1.5 text-xs font-medium uppercase tracking-[0.08em] text-ink-4">{eyebrow}</p>}
          <h1 className="font-serif text-[28px] font-normal leading-tight text-ink sm:text-[32px]">{title}</h1>
          {description && <p className="mt-1.5 max-w-3xl text-sm leading-6 text-ink-3">{description}</p>}
          {meta && <div className="mt-3 flex flex-wrap items-center gap-2">{meta}</div>}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {tabs}
    </header>
  );
}

/* ------------------------------------------------------------------ */
/* Badges                                                              */
/* ------------------------------------------------------------------ */

export function Badge({ tone = 'neutral', dot = false, pulse = false, size = 'sm', icon, className, children, title }) {
  const Icon = icon;
  return (
    <span
      title={title}
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border font-medium',
        size === 'xs' ? 'px-1.5 py-px text-[11px]' : 'px-2 py-0.5 text-xs',
        BADGE_TONES[tone] || BADGE_TONES.neutral,
        className
      )}
    >
      {dot && (
        <span className="relative flex h-1.5 w-1.5" aria-hidden="true">
          {pulse && <span className={cn('absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 motion-reduce:animate-none', DOT_TONES[tone])} />}
          <span className={cn('relative inline-flex h-1.5 w-1.5 rounded-full', DOT_TONES[tone])} />
        </span>
      )}
      {Icon && <Icon size={12} aria-hidden="true" />}
      {children}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Segmented control / tabs                                            */
/* ------------------------------------------------------------------ */
/**
 * options: [{ value, label, count? }]. Renders a radiogroup (keyboard: arrows move).
 */
export function Segmented({ options, value, onChange, label, size = 'md', fluid = false, className }) {
  const onKey = (e, i) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const next = options[(i + (e.key === 'ArrowRight' ? 1 : -1) + options.length) % options.length];
    onChange(next.value);
    e.currentTarget.parentElement?.querySelectorAll('[role="radio"]')[options.indexOf(next)]?.focus();
  };
  return (
    <div role="radiogroup" aria-label={label} className={cn('shm-no-scrollbar inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-control bg-muted/80 p-0.5', fluid && 'flex w-full', className)}>
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => onKey(e, i)}
            className={cn(
              'inline-flex cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-[6px] font-medium transition-colors duration-150',
              'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-500',
              size === 'sm' ? 'h-7 px-2.5 text-xs max-sm:h-8' : 'h-8 px-3 text-[13px] max-sm:h-9',
              fluid && 'flex-1',
              on ? 'bg-surface text-ink shadow-[0_1px_3px_rgba(7,31,68,0.08)]' : 'text-ink-3 hover:text-ink'
            )}
          >
            {o.icon && React.createElement(o.icon, { size: 14, 'aria-hidden': true })}
            {o.label}
            {o.count !== undefined && o.count !== null && (
              <span className={cn('rounded-full px-1.5 text-[11px] font-semibold tabular-nums', on ? 'bg-brand-50 text-brand-600' : 'bg-surface/70 text-ink-3')}>{o.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* States                                                              */
/* ------------------------------------------------------------------ */
export function EmptyState({ icon, title, description, action, className, compact = false }) {
  const Icon = icon;
  return (
    <div className={cn('flex flex-col items-center justify-center text-center', compact ? 'px-4 py-8' : 'px-6 py-12', className)}>
      {Icon && (
        <span className={cn('relative flex items-center justify-center', compact ? 'h-14 w-14' : 'h-20 w-20')} aria-hidden="true">
          {/* Logo-style ring + swoosh arc */}
          <svg viewBox="0 0 80 80" className="absolute inset-0 h-full w-full">
            <circle cx="40" cy="40" r="36" fill="#F0F6FD" stroke="#C9DDF5" strokeWidth="1.5" />
            <path d="M14 52 C28 30 50 24 68 28" fill="none" stroke="#0C62B4" strokeOpacity="0.35" strokeWidth="2.5" strokeLinecap="round" />
          </svg>
          <span className={cn('relative flex items-center justify-center rounded-full bg-surface text-brand-500 shadow-[0_4px_12px_-4px_rgba(7,31,68,0.25)]', compact ? 'h-8 w-8' : 'h-10 w-10')}>
            <Icon size={compact ? 16 : 18} />
          </span>
        </span>
      )}
      <p className={cn('text-sm font-semibold text-ink', compact ? 'mt-3' : 'mt-4')}>{title}</p>
      {description && <p className="mt-1 max-w-sm text-[13px] leading-5 text-ink-3">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ title = 'Couldn’t load this section', onRetry, className }) {
  return (
    <div role="alert" className={cn('flex flex-col items-center justify-center px-6 py-10 text-center', className)}>
      <span className="flex h-10 w-10 items-center justify-center rounded-full border border-danger-200 bg-danger-50 text-danger-600" aria-hidden="true">
        <AlertCircle size={18} />
      </span>
      <p className="mt-3 text-sm font-semibold text-ink">{title}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" icon={RotateCcw} className="mt-3" onClick={onRetry}>Try again</Button>
      )}
    </div>
  );
}

export function Skeleton({ className }) {
  return <div className={cn('animate-pulse rounded-md bg-muted motion-reduce:animate-none', className)} aria-hidden="true" />;
}

export function SkeletonRows({ rows = 4, className }) {
  return (
    <div className={cn('space-y-3', className)} aria-hidden="true">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3">
          <Skeleton className="h-8 w-8 rounded-full" />
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-3 w-2/5" />
            <Skeleton className="h-2.5 w-3/5" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function Spinner({ size = 18, className, label = 'Loading' }) {
  return <Loader2 size={size} role="status" aria-label={label} className={cn('animate-spin text-brand-500', className)} />;
}

/* ------------------------------------------------------------------ */
/* Alerts / callouts                                                   */
/* ------------------------------------------------------------------ */
export function Callout({ tone = 'info', icon, title, children, action, className }) {
  const Icon = icon;
  const tones = {
    info: 'border-info-200 bg-info-50 text-info-700',
    success: 'border-success-200 bg-success-50 text-success-700',
    warning: 'border-warning-200 bg-warning-50 text-warning-700',
    danger: 'border-danger-200 bg-danger-50 text-danger-700',
    neutral: 'border-line bg-subtle text-ink-2',
  };
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'} className={cn('flex items-start gap-3 rounded-card border px-4 py-3 text-[13px] leading-5', tones[tone], className)}>
      {Icon && <Icon size={16} className="mt-0.5 shrink-0" aria-hidden="true" />}
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={title ? 'mt-0.5 opacity-90' : ''}>{children}</div>}
      </div>
      {action}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Avatar                                                              */
/* ------------------------------------------------------------------ */
export function Avatar({ src, name = '', size = 'md', className, children }) {
  const dims = { xs: 'h-6 w-6 text-[10px]', sm: 'h-8 w-8 text-xs', md: 'h-9 w-9 text-[13px]', lg: 'h-11 w-11 text-sm', xl: 'h-16 w-16 text-lg' }[size];
  const initials = name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
  return (
    <span className={cn('inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-50 font-semibold text-brand-600 ring-1 ring-inset ring-brand-100', dims, className)}>
      {children || (src ? <img src={src} alt="" className="h-full w-full object-cover" /> : initials)}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Key/value list                                                      */
/* ------------------------------------------------------------------ */
export function DescriptionList({ items, columns = 1, className }) {
  return (
    <dl className={cn('grid gap-x-6 gap-y-4', columns === 2 && 'sm:grid-cols-2', columns === 3 && 'sm:grid-cols-3', className)}>
      {items.filter(Boolean).map((it) => (
        <div key={it.label} className="min-w-0">
          <dt className="text-xs font-medium text-ink-3">{it.label}</dt>
          <dd className="mt-1 break-words text-sm font-medium text-ink">{it.value ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

/* ------------------------------------------------------------------ */
/* Section label (small caps divider inside cards / forms)             */
/* ------------------------------------------------------------------ */
export function SectionLabel({ children, className, action }) {
  return (
    <div className={cn('flex items-center justify-between gap-3', className)}>
      <p className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-3">{children}</p>
      {action}
    </div>
  );
}
