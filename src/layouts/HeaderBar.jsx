import React, { useState, useEffect, useRef, useCallback, useId } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, User, Users, FolderPlus, Clock, CalendarClock, Inbox,
  CheckSquare, Award, DollarSign, Briefcase, MapPin, ShieldAlert, Trophy, Calendar,
  Settings as SettingsIcon, KeyRound, LogOut, ChevronDown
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
      className={`h-10 items-center gap-2.5 rounded-[10px] border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-[13px] leading-none ${className}`}
    >
      <span className="hidden items-center gap-2 xl:flex">
        <Calendar size={14} className="shrink-0 text-[#71809A]" aria-hidden="true" />
        <span className="whitespace-nowrap font-semibold text-[#0B1B3A]">{date}</span>
        <span className="ml-0.5 h-4 w-px bg-[#E2E8F0]" aria-hidden="true" />
      </span>
      <span className="flex items-center gap-1.5 whitespace-nowrap tabular-nums">
        <span className="relative flex h-1.5 w-1.5" aria-hidden="true">
          <span className="shm-live-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-70" />
          <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
        </span>
        <time className="font-medium text-[#334155]">{time}</time>
        <span className="text-[11px] font-semibold tracking-wide text-[#71809A]">IST</span>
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
        className={`shm-hdr-focus flex h-11 cursor-pointer items-center rounded-xl transition-colors duration-150 ${compact ? 'gap-1 p-1' : 'gap-2.5 py-1 pl-1 pr-2'} ${open ? 'bg-[#F3F6FC]' : 'hover:bg-[#F3F6FC]'}`}
      >
        <span className="relative shrink-0">
          {renderAvatar('h-9 w-9', 'rounded-full')}
          <span className="absolute -bottom-px -right-px h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-white" aria-hidden="true" />
        </span>
        {!compact && (
          <span className="hidden min-w-0 text-left lg:block">
            <span className="block max-w-[150px] truncate text-[13px] font-semibold leading-[18px] text-[#0B1B3A]">{user.full_name}</span>
            <span className="block truncate text-[12px] leading-4 text-[#71809A]">{roleLabel}</span>
          </span>
        )}
        <ChevronDown size={15} className={`shrink-0 text-[#71809A] transition-transform duration-200 ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>

      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label="Account"
          onKeyDown={onMenuKeyDown}
          className="shm-menu absolute right-0 top-[calc(100%+8px)] z-50 w-64 overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white p-1.5 shadow-[0_16px_40px_-12px_rgba(11,27,58,0.22)]"
        >
          <div className="flex items-center gap-3 px-2.5 pb-3 pt-2">
            {renderAvatar('h-10 w-10', 'rounded-full')}
            <div className="min-w-0 leading-tight">
              <p className="truncate text-[13.5px] font-semibold text-[#0B1B3A]">{user.full_name}</p>
              <p className="mt-0.5 truncate text-[12px] text-slate-500">{user.email || user.employee_id || roleLabel}</p>
            </div>
          </div>
          <div className="mb-1 border-t border-slate-100" />
          {items.map((item, idx) => (
            <React.Fragment key={item.key}>
              {item.divider && <div className="my-1 border-t border-slate-100" />}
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
/* Desktop / tablet header                                             */
/* ------------------------------------------------------------------ */

export function DesktopHeader({ user, title, pathname, renderAvatar, onLogout }) {
  const icon = iconFor(pathname);
  return (
    <header className="flex h-16 items-center justify-between gap-4 rounded-2xl border border-[#E2E8F0] bg-white pl-3 pr-2 shadow-[0_1px_2px_rgba(11,27,58,0.04)] lg:pl-4 xl:h-[68px]">
      {/* Left — page identity */}
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EEF4FD] text-[#246BDE] ring-1 ring-inset ring-[#DCE7FA]" aria-hidden="true">
          {React.createElement(icon, { size: 19, strokeWidth: 2 })}
        </span>
        <h1 className="shm-hdr-title truncate text-[19px] lg:text-[21px] xl:text-[23px]">
          {title}
        </h1>
      </div>

      {/* Right — system info + profile */}
      <div className="flex shrink-0 items-center gap-3 lg:gap-4">
        <DateTimeCapsule className="flex" />
        <span className="h-6 w-px bg-[#E2E8F0]" aria-hidden="true" />
        <ProfileMenu user={user} renderAvatar={renderAvatar} onLogout={onLogout} />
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
    <div className="shm-topbar sticky top-0 z-40 select-none md:hidden">
      <div className="flex h-16 items-center justify-between gap-3 px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenNav}
            aria-label="Open navigation menu"
            className="shm-hdr-focus flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[#E2E8F0] bg-white text-[#0B1B3A] transition-colors hover:bg-[#F3F6FC]"
          >
            <span className="sr-only">Menu</span>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10" /></svg>
          </button>
          <h1 className="flex min-w-0 items-center gap-2 text-[17px]">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EEF4FD] text-[#246BDE]" aria-hidden="true">
              {React.createElement(icon, { size: 16 })}
            </span>
            <span className="shm-hdr-title truncate">{title}</span>
          </h1>
        </div>
        <ProfileMenu user={user} renderAvatar={renderAvatar} onLogout={onLogout} compact />
      </div>
    </div>
  );
}
