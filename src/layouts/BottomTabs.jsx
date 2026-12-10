import React from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { Home, Clock, Calendar, DollarSign, Inbox, Users, LayoutDashboard, Menu } from 'lucide-react';

/**
 * Phone-only bottom tab bar (hidden from md up, where the sidebar takes over).
 * Shows the 4 most-used destinations for the role + "More", which opens the full drawer.
 * Every destination here also exists in the sidebar; nothing new is routed.
 */
function tabsFor(role, approvals) {
  if (role === 'Admin') {
    return [
      { to: '/admin/overview', match: ['/admin/overview', '/admin/dashboard', '/overview'], icon: LayoutDashboard, label: 'Overview' },
      { to: '/admin/requests', match: ['/admin/requests'], icon: Inbox, label: 'Requests', badge: approvals },
      { to: '/admin/attendance', match: ['/admin/attendance', '/admin/calendar', '/admin/attendance-log'], icon: Clock, label: 'Attendance' },
      { to: '/admin/employees', match: ['/admin/employees'], icon: Users, label: 'People' }
    ];
  }
  if (role === 'HR') {
    return [
      { to: '/', match: ['/'], icon: Home, label: 'Home' },
      { to: '/attendance', match: ['/attendance'], icon: Clock, label: 'Attendance' },
      { to: '/admin/requests', match: ['/admin/requests'], icon: Inbox, label: 'Requests', badge: approvals },
      { to: '/admin/employees', match: ['/admin/employees'], icon: Users, label: 'People' }
    ];
  }
  return [
    { to: '/', match: ['/'], icon: Home, label: 'Home' },
    { to: '/attendance', match: ['/attendance'], icon: Clock, label: 'Attendance' },
    { to: '/requests', match: ['/requests', '/leave-requests'], icon: Calendar, label: 'Leave' },
    { to: '/pay', match: ['/pay', '/my-earnings', '/payslips'], icon: DollarSign, label: 'Pay' }
  ];
}

export default function BottomTabs({ role, approvals = 0, onMore, moreOpen }) {
  const { pathname } = useLocation();
  const tabs = tabsFor(role, approvals);
  return (
    <nav aria-label="Quick navigation" className="shm-bottom-tabs relative z-30 shrink-0 md:hidden">
      <div className="mx-auto flex max-w-lg items-stretch justify-around px-2 max-[359px]:px-1 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        {tabs.map((t) => {
          const active = t.match.includes(pathname);
          const Icon = t.icon;
          return (
            <NavLink key={t.to} to={t.to} end aria-current={active ? 'page' : undefined}
              className={`relative flex min-h-[52px] min-w-[64px] max-sm:min-w-0 flex-1 cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl text-[11px] font-medium transition-colors ${active ? 'text-brand-500' : 'text-ink-3 hover:text-ink'}`}>
              <span className={`relative flex h-8 w-12 items-center justify-center rounded-full transition-colors ${active ? 'bg-brand-50' : ''}`}>
                <Icon size={20} strokeWidth={active ? 2.2 : 1.9} aria-hidden="true" />
                {t.badge > 0 && (
                  <span className="absolute -right-0.5 -top-1 min-w-[18px] rounded-full bg-brand-500 px-1 text-center text-[10px] font-bold leading-[18px] text-white ring-2 ring-white" aria-hidden="true">
                    {t.badge > 99 ? '99+' : t.badge}
                  </span>
                )}
              </span>
              <span className="max-w-full truncate px-0.5">{t.label}</span>
              {t.badge > 0 && <span className="sr-only">, {t.badge} pending</span>}
            </NavLink>
          );
        })}
        <button type="button" onClick={onMore} aria-expanded={moreOpen} aria-label="More pages"
          className={`flex min-h-[52px] min-w-[64px] max-sm:min-w-0 flex-1 cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl text-[11px] font-medium transition-colors ${moreOpen ? 'text-brand-500' : 'text-ink-3 hover:text-ink'}`}>
          <span className={`flex h-8 w-12 items-center justify-center rounded-full ${moreOpen ? 'bg-brand-50' : ''}`}><Menu size={20} aria-hidden="true" /></span>
          <span className="max-w-full truncate px-0.5">More</span>
        </button>
      </div>
    </nav>
  );
}
