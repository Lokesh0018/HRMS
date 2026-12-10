// SHM HRMS design system — class-string tokens and helpers (shared by the ui components and pages).

export const cn = (...parts) => parts.flat().filter(Boolean).join(' ');

export const BTN_BASE =
  'inline-flex shrink-0 cursor-pointer select-none items-center justify-center gap-2 whitespace-nowrap rounded-control font-medium ' +
  'transition-[background-color,border-color,color,box-shadow,transform] duration-150 ' +
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 ' +
  'disabled:pointer-events-none disabled:opacity-55';

export const BUTTON_VARIANTS = {
  primary: 'bg-[linear-gradient(135deg,#0B2C5E_0%,#0C62B4_100%)] text-white shadow-[0_6px_16px_-8px_rgba(7,31,68,0.7)] hover:bg-[linear-gradient(135deg,#0B2C5E_0%,#0F77D2_100%)] active:translate-y-px',
  navy: 'bg-brand-900 text-white hover:bg-brand-800 active:translate-y-px',
  secondary: 'border border-line bg-surface text-ink-2 shadow-[0_1px_2px_rgba(7,31,68,0.04)] hover:border-line-strong hover:text-ink',
  ghost: 'text-ink-2 hover:bg-muted hover:text-ink',
  danger: 'bg-danger-600 text-white hover:bg-danger-700',
  'danger-soft': 'border border-danger-200 bg-danger-50 text-danger-700 hover:bg-danger-200/40',
  success: 'bg-success-600 text-white hover:bg-success-700',
  link: 'h-auto px-0 text-brand-500 hover:text-brand-600 hover:underline underline-offset-4',
};

export const BUTTON_SIZES = {
  xs: 'h-7 px-2.5 text-xs max-sm:h-8',
  sm: 'h-8 px-3 text-[13px] max-sm:h-9',
  md: 'h-9 px-3.5 text-sm max-sm:h-10',
  lg: 'h-10 px-4 text-sm max-sm:h-11',
  // Touch-first sizes for primary mobile actions (e.g. punch in/out). Comfortable 48–56px
  // targets on phones, stepping down to a desktop-friendly height from `sm` up.
  touch: 'h-12 px-4 text-[15px] sm:h-11 sm:text-sm',
  xl: 'h-14 px-5 text-base sm:h-12 sm:text-[15px]',
};

/** Class string for a button look — for <Link>, <a> or third-party elements. */
export const buttonClass = ({ variant = 'primary', size = 'md', className } = {}) =>
  cn(BTN_BASE, BUTTON_VARIANTS[variant], variant === 'link' ? '' : BUTTON_SIZES[size], className);

// White card surface (see `glass` utility in src/index.css: hairline border + soft shadow)
export const CARD = 'glass rounded-card';

export const BADGE_TONES = {
  neutral: 'border-line bg-subtle text-ink-2',
  brand: 'border-brand-100 bg-brand-50 text-brand-600',
  navy: 'border-brand-900 bg-brand-900 text-white',
  success: 'border-success-200 bg-success-50 text-success-700',
  warning: 'border-warning-200 bg-warning-50 text-warning-700',
  danger: 'border-danger-200 bg-danger-50 text-danger-700',
  info: 'border-info-200 bg-info-50 text-info-700',
};

export const DOT_TONES = {
  neutral: 'bg-ink-4', brand: 'bg-brand-500', navy: 'bg-white', success: 'bg-success-600',
  warning: 'bg-warning-600', danger: 'bg-danger-600', info: 'bg-info-600',
};

export const TABLE = {
  wrap: 'w-full overflow-x-auto',
  // Long lists: scroll inside the card so the header stays pinned
  scroll: 'max-h-[min(68vh,720px)] overflow-auto overscroll-contain',
  table: 'w-full min-w-full border-separate border-spacing-0 text-left text-sm',
  thead: 'bg-subtle',
  // Sticky header (works whenever the table's wrapper scrolls vertically)
  th: 'sticky top-0 z-[1] whitespace-nowrap border-b border-line bg-subtle px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-[0.04em] text-ink-3 first:pl-5 last:pr-5',
  // `group` lets row actions appear on hover / keyboard focus
  tr: 'group transition-colors duration-100 hover:bg-brand-50/60',
  td: 'border-b border-line px-4 py-3 align-middle text-sm text-ink-2 first:pl-5 last:pr-5',
  num: 'text-right tabular-nums',
  // Row action cluster: always visible on touch / small screens, revealed on hover or focus on desktop
  actions: 'shm-row-actions flex items-center justify-end gap-1',
};

export const CONTROL =
  'w-full rounded-control border border-line-strong bg-surface text-sm text-ink shadow-card outline-none ' +
  'transition-[border-color,box-shadow] duration-150 placeholder:text-ink-4 ' +
  'hover:border-ink-4 focus:border-brand-400 focus:ring-4 focus:ring-brand-500/12 ' +
  'disabled:cursor-not-allowed disabled:bg-subtle disabled:text-ink-3 aria-[invalid=true]:border-danger-600 aria-[invalid=true]:focus:ring-danger-600/12';

export const FIELD = {
  input: cn(CONTROL, 'h-9 px-3 max-sm:h-11'),
  select: cn(CONTROL, 'h-9 cursor-pointer px-3 pr-8 max-sm:h-11'),
  textarea: cn(CONTROL, 'min-h-[88px] px-3 py-2 leading-6'),
  label: 'mb-1.5 block text-[13px] font-medium text-ink-2 max-sm:text-sm',
  hint: 'mt-1.5 text-xs leading-5 text-ink-3',
  error: 'mt-1.5 text-xs font-medium leading-5 text-danger-700',
};

// Chart colours (mirror the @theme tokens)
export const CHART = {
  blue: '#0C62B4',
  bright: '#0F77D2',
  cyan: '#4F9BE6',
  light: '#9CC3EC',
  pale: '#D6E7F8',
  charcoal: '#071F44',
  grey: '#E3E8EE',
  ink3: '#6B7480',
};
