import React, { useState, useEffect, useRef, useCallback, useId } from 'react';
import { useNavigate } from 'react-router-dom';

import {
  LayoutDashboard, User, Users, FolderPlus, Clock, CalendarClock, Inbox,
  CheckSquare, Award, DollarSign, Briefcase, MapPin, ShieldAlert, Trophy, Calendar,
  Settings as SettingsIcon, KeyRound, LogOut, ChevronDown, ChevronRight, Search, Bell, ShieldAlert as AlertIcon, CornerDownLeft
} from 'lucide-react';

/* ------------------------------------------------------------------ */
/* Page icon — mirrors the sidebar icon for the current route          */
/* ------------------------------------------------------------------ */

const PAGE_ICONS = [
  [/^\/(admin\/(overview|dashboard)|overview)$/, LayoutDashboard],
  [/^\/(profile)?$/, User],
  [/^\/admin\/employees/, Users],
  [/^\/admin\/onboard-employee/, FolderPlus],
  [/^\/admin\/(attendance|calendar)/, Clock],
  [/^\/admin\/shifts/, CalendarClock],
  [/^\/admin\/(requests|leave-requests|attendance-requests|field-requests)/, Inbox],
  [/^\/admin\/tasks/, CheckSquare],
  [/^\/admin\/(rewards|performance)/, Award],
  [/^\/(admin\/)?payroll/, DollarSign],
  [/^\/admin\/(careers|job-)/, Briefcase],
  [/^\/admin\/geo/, MapPin],
  [/^\/admin\/security/, ShieldAlert],
  [/^\/attendance/, Clock],
  [/^\/(tasks|my-tasks)/, CheckSquare],
  [/^\/(pay|my-earnings|payslips)/, DollarSign],
  [/^\/(rewards|performance-points)/, Award],
  [/^\/(requests|leave-requests)/, Calendar],
  [/^\/leaderboard/, Trophy],
  [/^\/settings/, SettingsIcon]
];

const iconFor = (path) => (PAGE_ICONS.find(([re]) => re.test(path)) || [null, LayoutDashboard])[1];

/* ------------------------------------------------------------------ */
/* Live date / time capsule (owns its own 1s timer)                    */
/* ------------------------------------------------------------------ */

function DateTimeCapsule({ className = '' }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    // The capsule shows hours:minutes, so update once per minute, aligned to the minute boundary
    // (was every second: 60 renders/min for a value that changes once).
    let intervalId;
    const timeoutId = setTimeout(() => {
      setNow(new Date());
      intervalId = setInterval(() => setNow(new Date()), 60 * 1000);
    }, 60 * 1000 - (Date.now() % (60 * 1000)) + 50);
    return () => { clearTimeout(timeoutId); clearInterval(intervalId); };
  }, []);

  const date = now.toLocaleDateString('en-US', { timeZone: 'Asia/Kolkata', weekday: 'short', month: 'short', day: 'numeric' });
  const time = now.toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true });

  return (
    <div
      role="group"
      aria-label={`Current date and time: ${date}, ${time} IST`}
      className={`h-9 items-center gap-2.5 text-[13px] leading-none ${className}`}
    >
      <span className="hidden items-center gap-2 xl:flex">
        <Calendar size={15} className="shrink-0 text-ink-3" aria-hidden="true" />
        <span className="whitespace-nowrap font-medium text-ink-2">{date}</span>
        <span className="ml-0.5 h-4 w-px bg-line" aria-hidden="true" />
      </span>
      <span className="flex items-center gap-1.5 whitespace-nowrap tabular-nums">
        <time className="font-semibold text-ink">{time}</time>
        <span className="text-xs font-medium text-ink-3">IST</span>
      </span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Profile menu — keyboard accessible (arrows, Home/End, Esc, Tab)      */
/* ------------------------------------------------------------------ */

function ProfileMenu({ user, renderAvatar, onLogout, compact = false }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const buttonRef = useRef(null);
  const itemsRef = useRef([]);
  const menuId = useId();

  const roleLabel = user.role === 'Admin' ? 'Administrator' : user.role;

  const items = [
    { key: 'profile', label: 'My profile', icon: User, action: () => navigate('/profile') },
    { key: 'settings', label: 'Account settings', icon: SettingsIcon, action: () => navigate('/settings') },
    { key: 'password', label: 'Change password', icon: KeyRound, action: () => navigate('/settings#change-password') },
    { key: 'logout', label: 'Sign out', icon: LogOut, action: onLogout, danger: true, divider: true }
  ];

  const close = useCallback((returnFocus = true) => {
    setOpen(false);
    if (returnFocus) buttonRef.current?.focus();
  }, []);

  // Focus the first item when the menu opens
  useEffect(() => {
    if (open) itemsRef.current[0]?.focus();
  }, [open]);

  // Close on outside click
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (rootRef.current && !rootRef.current.contains(e.target)) close(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open, close]);

  const onButtonKeyDown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setOpen(true);
    }
  };

  const onMenuKeyDown = (e) => {
    const list = itemsRef.current.filter(Boolean);
    const i = list.indexOf(document.activeElement);
    const focusAt = (n) => list[(n + list.length) % list.length]?.focus();
    switch (e.key) {
      case 'ArrowDown': e.preventDefault(); focusAt(i + 1); break;
      case 'ArrowUp': e.preventDefault(); focusAt(i - 1); break;
      case 'Home': e.preventDefault(); focusAt(0); break;
      case 'End': e.preventDefault(); focusAt(list.length - 1); break;
      case 'Escape': e.preventDefault(); close(true); break;
      case 'Tab': close(false); break;
      default:
    }
  };

  const select = (item) => {
    close(false);
    item.action();
  };

  return (
    <div className="relative" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        onKeyDown={onButtonKeyDown}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`Account menu for ${user.full_name}`}
        className={`shm-hdr-focus flex cursor-pointer items-center rounded-full transition-colors duration-150 ${compact ? 'h-10 gap-1 p-0.5' : 'h-11 gap-2.5 py-0.5 pl-0.5 pr-3'} ${open ? 'bg-surface shadow-[0_1px_3px_rgba(7,31,68,0.08)]' : 'hover:bg-surface'}`}
      >
        <span className="shrink-0">{renderAvatar(compact ? 'h-9 w-9' : 'h-10 w-10', 'rounded-full')}</span>
        {!compact && (
          <span className="hidden min-w-0 text-left lg:block">
            <span className="block max-w-[160px] truncate text-[13px] font-semibold leading-[18px] text-ink">{user.full_name}</span>
            <span className="block truncate text-xs leading-4 text-ink-3">{roleLabel}</span>
          </span>
        )}
        <ChevronDown size={15} className={`shrink-0 text-ink-3 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>

      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label="Account"
          onKeyDown={onMenuKeyDown}
          className="shm-menu glass-strong absolute right-0 top-[calc(100%+8px)] z-50 w-64 max-sm:max-w-[calc(100vw-2rem)] overflow-hidden rounded-card p-1.5"
        >
          <div className="flex items-center gap-3 px-2.5 pb-3 pt-2">
            {renderAvatar('h-10 w-10', 'rounded-full')}
            <div className="min-w-0 leading-tight">
              <p className="truncate text-[13.5px] font-semibold text-ink">{user.full_name}</p>
              <p className="mt-0.5 truncate text-xs text-ink-3">{user.email || user.employee_id || roleLabel}</p>
            </div>
          </div>
          <div className="mb-1 border-t border-line" />
          {items.map((item, idx) => (
            <React.Fragment key={item.key}>
              {item.divider && <div className="my-1 border-t border-line" />}
              <button
                ref={(el) => { itemsRef.current[idx] = el; }}
                type="button"
                role="menuitem"
                tabIndex={-1}
                onClick={() => select(item)}
                className={`shm-menu-item ${item.danger ? 'is-danger' : ''}`}
              >
                {React.createElement(item.icon, { size: 16, 'aria-hidden': true })}
                {item.label}
              </button>
            </React.Fragment>
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Quick page search (Ctrl/⌘ K) — searches pages this role can open     */
/* ------------------------------------------------------------------ */

function HeaderSearch({ pages = [] }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const rootRef = useRef(null);
  const inputRef = useRef(null);
  const listId = useId();

  const results = (q.trim()
    ? pages.filter((p) => `${p.label} ${p.section} ${p.keywords}`.toLowerCase().includes(q.trim().toLowerCase()))
    : pages).slice(0, 8);

  const close = useCallback(() => { setOpen(false); setQ(''); setActive(0); }, []);

  // Ctrl/⌘ K opens the search from anywhere
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen(true); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => { if (open) inputRef.current?.focus(); }, [open]);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (rootRef.current && !rootRef.current.contains(e.target)) close(); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open, close]);

  const go = (p) => { close(); navigate(p.to); };
  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(results.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(0, i - 1)); }
    else if (e.key === 'Enter' && results[active]) { e.preventDefault(); go(results[active]); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
  };

  return (
    <div className="relative" ref={rootRef}>
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="shm-hdr-focus flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-line bg-surface text-ink shadow-[0_1px_2px_rgba(7,31,68,0.04)] transition-colors hover:border-line-strong"
          aria-label="Search pages (Ctrl K)"
          title="Search pages (Ctrl K)"
        >
          <Search size={18} aria-hidden="true" />
        </button>
      ) : (
        <div className="flex h-11 w-64 items-center gap-2 rounded-full border border-brand-300 bg-white px-4 shadow-[0_0_0_4px_rgba(12,98,180,0.12)]">
          <Search size={15} className="shrink-0 text-brand-500" aria-hidden="true" />
          <input
            ref={inputRef}
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={results[active] ? `${listId}-${active}` : undefined}
            aria-label="Search pages"
            value={q}
            onChange={(e) => { setQ(e.target.value); setActive(0); }}
            onKeyDown={onKeyDown}
            placeholder="Type a page name"
            className="h-full min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-4"
          />
        </div>
      )}
      {open && (
        <ul id={listId} role="listbox" aria-label="Pages" className="shm-menu glass-strong absolute right-0 top-[calc(100%+8px)] z-50 w-80 overflow-hidden rounded-card p-1.5">
          {results.length === 0 ? (
            <li className="px-3 py-6 text-center text-[13px] text-ink-3">No pages match “{q}”.</li>
          ) : results.map((p, i) => (
            <li key={p.to} id={`${listId}-${i}`} role="option" aria-selected={i === active}>
              <button
                type="button"
                tabIndex={-1}
                onMouseEnter={() => setActive(i)}
                onClick={() => go(p)}
                className={`flex w-full cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-left text-[13.5px] ${i === active ? 'bg-brand-50 text-ink' : 'text-ink-2'}`}
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-brand-50 text-brand-500" aria-hidden="true">
                  {React.createElement(iconFor(p.to), { size: 15 })}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{p.label}</span>
                  <span className="block truncate text-xs text-ink-3">{p.section}</span>
                </span>
                {i === active && <CornerDownLeft size={14} className="shrink-0 text-ink-4" aria-hidden="true" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Notifications (Admin / HR): pending approvals + open security alerts */
/* Uses the same existing endpoints as the dashboard; live via sockets. */
/* ------------------------------------------------------------------ */

function NotificationBell({ counts }) {
  const navigate = useNavigate();
  const isAdmin = counts?.isAdmin;
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  if (!counts?.enabled) return null;
  const total = counts.total;
  const items = [
    { key: 'leave', label: 'Leave requests', count: counts.leave, to: '/admin/requests?tab=leave', icon: Calendar },
    { key: 'attendance', label: 'Attendance corrections', count: counts.attendance, to: '/admin/requests?tab=attendance', icon: Clock },
    ...(isAdmin ? [{ key: 'field', label: 'Field visits', count: counts.field, to: '/admin/requests?tab=field', icon: MapPin }] : []),
    { key: 'alerts', label: 'Open security alerts', count: counts.alerts, to: '/admin/security', icon: AlertIcon, danger: true }
  ];

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={total > 0 ? `Notifications: ${total} need attention` : 'Notifications: nothing new'}
        className={`shm-hdr-focus relative flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-line bg-surface text-ink shadow-[0_1px_2px_rgba(7,31,68,0.04)] transition-colors ${open ? 'border-line-strong' : 'hover:border-line-strong'}`}
      >
        <Bell size={18} aria-hidden="true" />
        {total > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-brand-500 px-1 text-[10px] font-bold leading-none text-white ring-2 ring-white tabular-nums">
            {total > 99 ? '99+' : total}
          </span>
        )}
      </button>
      {open && (
        <div id={menuId} role="menu" aria-label="Notifications" className="shm-menu glass-strong absolute right-0 top-[calc(100%+8px)] z-50 w-80 overflow-hidden rounded-card">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <p className="font-display text-sm font-semibold text-ink">Needs your attention</p>
            <span className="text-xs text-ink-3">{total === 0 ? 'All clear' : `${total} item${total === 1 ? '' : 's'}`}</span>
          </div>
          <div className="p-1.5">
            {items.map((it) => (
              <button
                key={it.key}
                type="button"
                role="menuitem"
                onClick={() => { setOpen(false); navigate(it.to); }}
                className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2.5 text-left text-[13.5px] text-ink-2 transition-colors hover:bg-brand-50/70 hover:text-ink"
              >
                <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${it.danger && it.count > 0 ? 'bg-danger-50 text-danger-600' : 'bg-brand-50 text-brand-500'}`} aria-hidden="true">
                  {React.createElement(it.icon, { size: 15 })}
                </span>
                <span className="flex-1">{it.label}</span>
                <span className={`min-w-[24px] rounded-full px-2 py-0.5 text-center text-xs font-semibold tabular-nums ${it.count > 0 ? (it.danger ? 'bg-danger-50 text-danger-700' : 'bg-brand-50 text-brand-600') : 'bg-subtle text-ink-4'}`}>{it.count}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Desktop / tablet header                                             */
/* ------------------------------------------------------------------ */

/** Right-hand tools used by the top bar and by the dashboard greeting row. */
export function HeaderTools({ user, renderAvatar, onLogout, searchPages, counts, extra }) {
  return (
    <div className="flex shrink-0 items-center gap-2.5">
      <HeaderSearch pages={searchPages} />
      {extra}
      <NotificationBell counts={counts} />
      <ProfileMenu user={user} renderAvatar={renderAvatar} onLogout={onLogout} />
    </div>
  );
}

export function DesktopHeader({ user, title, section, pathname, renderAvatar, onLogout, searchPages, counts }) {
  const icon = iconFor(pathname);
  return (
    <header className="flex h-[72px] w-full items-center justify-between gap-4">
      {/* Left: breadcrumb (the page itself carries the <h1>) */}
      <nav aria-label="Breadcrumb" className="flex min-w-0 flex-1 items-center gap-2.5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface text-brand-500 shadow-[0_1px_2px_rgba(7,31,68,0.05)]" aria-hidden="true">
          {React.createElement(icon, { size: 17, strokeWidth: 2 })}
        </span>
        <ol className="flex min-w-0 items-center gap-1.5 text-sm">
          {section && (
            <li className="hidden shrink-0 items-center gap-1.5 text-ink-4 lg:flex">
              {section}
              <ChevronRight size={14} className="text-ink-4" aria-hidden="true" />
            </li>
          )}
          <li className="shm-hdr-title min-w-0 truncate text-[15px]" aria-current="page">{title}</li>
        </ol>
      </nav>
      <div className="flex shrink-0 items-center gap-3">
        <DateTimeCapsule className="hidden xl:flex" />
        <HeaderTools user={user} renderAvatar={renderAvatar} onLogout={onLogout} searchPages={searchPages} counts={counts} />
      </div>
    </header>
  );
}

/* ------------------------------------------------------------------ */
/* Mobile header                                                       */
/* ------------------------------------------------------------------ */

export function MobileHeader({ user, title, pathname, renderAvatar, onLogout, onOpenNav }) {
  const icon = iconFor(pathname);
  return (
    <div className="shm-topbar sticky top-0 z-40 select-none pt-[env(safe-area-inset-top)] md:hidden">
      <div className="flex h-16 items-center justify-between gap-3 px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenNav}
            aria-label="Open navigation menu"
            className="shm-hdr-focus flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-line bg-surface text-ink transition-colors hover:bg-muted"
          >
            <span className="sr-only">Menu</span>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10" /></svg>
          </button>
          <p className="flex min-w-0 items-center gap-2 text-base">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-500" aria-hidden="true">
              {React.createElement(icon, { size: 16 })}
            </span>
            <span className="shm-hdr-title truncate">{title}</span>
          </p>
        </div>
        <ProfileMenu user={user} renderAvatar={renderAvatar} onLogout={onLogout} compact />
      </div>
    </div>
  );
}
