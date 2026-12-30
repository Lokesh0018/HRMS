import React, { useState, useEffect, useRef, useMemo, memo } from 'react';
import { Outlet, NavLink, useNavigate, useLocation } from 'react-router-dom';
import {
  IndianRupee, Users, LogOut, Briefcase,
  LayoutDashboard, ChevronRight, X,
  CheckSquare, Clock, Trophy, MapPin, ShieldAlert, Award, Send,
  Inbox, Sparkles, FolderPlus,
  Settings as SettingsIcon, Calendar,
  CalendarClock, Home as HomeIcon, RefreshCw
} from 'lucide-react';
import BottomTabs from './BottomTabs';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useRealtimeEvent } from '../context/WebSocketContext';
import LockoutModal from '../components/modals/LockoutModal';
import FaceEnrollmentModal from '../components/modals/FaceEnrollmentModal';
import { ProtectedAvatar } from '../utils/fileClient';
import { DesktopHeader, MobileHeader, HeaderTools } from './HeaderBar';
import { useAttentionCounts } from '../hooks/useAttentionCounts';
import { TodayHolidayBanner } from '../components/common/HolidayBanner';
import { BirthdayBanner } from '../components/common/BirthdayBanner';
import PushNotifications from '../components/notifications/PushNotifications';
import { rememberReturnPath } from '../utils/push';
import { usePullToRefresh } from '../hooks/usePullToRefresh';
import './layout.css';

// Memoized nav item (keeps DOM stable so the sidebar scroll position is preserved)
const NavItem = memo(({
  to,
  aliases = [],
  icon,
  label,
  end = true,
  currentPath,
  onItemClick,
  badge = 0
}) => {
  const isCurrentActive = useMemo(() => {
    if (currentPath === to) return true;
    if (aliases.includes(currentPath)) return true;
    if (!end && to !== '/' && (currentPath.startsWith(to + '/') || currentPath === to)) return true;
    return false;
  }, [currentPath, to, aliases, end]);

  const Icon = icon;
  return (
    <NavLink
      to={to}
      end={end}
      onClick={onItemClick}
      aria-current={isCurrentActive ? 'page' : undefined}
      className={`shm-nav-item cursor-pointer select-none ${isCurrentActive ? 'is-active' : ''}`}
      data-tip={`${label}${badge > 0 ? ` · ${badge}` : ''}`}
    >
      <span className="relative flex shrink-0">
        <Icon size={19} className="shm-nav-icon" aria-hidden="true" />
        {badge > 0 && <span className="shm-nav-badge" aria-hidden="true">{badge > 99 ? '99+' : badge}</span>}
      </span>
      <span className="shm-fade-label min-w-0 flex-1 truncate">{label}</span>
      {badge > 0 && <span className="shm-nav-count" aria-hidden="true">{badge > 99 ? '99+' : badge}</span>}
      {badge > 0 && <span className="sr-only">, {badge} pending</span>}
    </NavLink>
  );
});

NavItem.displayName = 'NavItem';

function SectionLabel({ children }) {
  return (
    <div className="shm-section" aria-hidden={false}>
      <span className="shm-section-label shm-fade-label">{children}</span>
      <span className="shm-section-rule" aria-hidden="true" />
    </div>
  );
}

/** Pull-to-refresh indicator (phones/touch only): follows the finger, spins while refreshing. */
function PullIndicator({ pull, dragging, refreshing, threshold }) {
  const offset = refreshing ? threshold * 0.85 : pull;
  const progress = Math.min(1, pull / threshold);
  const ready = refreshing || pull >= threshold;
  return (
    <>
      <div
        className="pointer-events-none absolute inset-x-0 top-0 z-30 flex justify-center"
        style={{
          transform: `translateY(${offset - 48}px)`,
          opacity: offset > 4 ? 1 : 0,
          transition: dragging ? 'none' : 'transform 220ms cubic-bezier(0.22, 0.8, 0.24, 1), opacity 180ms ease'
        }}
        aria-hidden="true"
      >
        <span className={`flex h-10 w-10 items-center justify-center rounded-full bg-surface shadow-pop ring-1 transition-colors duration-150 ${ready ? 'ring-brand-200' : 'ring-line'}`}>
          <RefreshCw
            size={18}
            strokeWidth={2.2}
            className={`${refreshing ? 'animate-spin motion-reduce:animate-none' : ''} ${ready ? 'text-brand-500' : 'text-ink-3'}`}
            style={refreshing ? undefined : { transform: `rotate(${progress * 300}deg)`, opacity: 0.35 + 0.65 * progress }}
          />
        </span>
      </div>
      <span className="sr-only" role="status" aria-live="polite">{refreshing ? 'Refreshing' : ''}</span>
    </>
  );
}

export default function Layout() {
  const { user, logout, loading, refreshUser } = useAuth();
  const { themeConfig } = useTheme();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [showFaceEnrollModal, setShowFaceEnrollModal] = useState(false);

  // Persistent Desktop Sidebar Collapse State
  const [isCollapsed, setIsCollapsed] = useState(() => {
    try {
      return localStorage.getItem('shm_sidebar_rail') !== 'false'; // compact icon rail by default
    } catch {
      return false;
    }
  });

  const setSidebarCollapsed = (next) => {
    setIsCollapsed(next);
    try {
      localStorage.setItem('shm_sidebar_rail', String(next));
    } catch { /* storage unavailable */ }
  };

  const navigate = useNavigate();
  const location = useLocation();
  const mainContentRef = useRef(null);
  // Pull down at the top of any page (touch devices) to reload that page's data
  const [refreshKey, setRefreshKey] = useState(0);
  const [isTouch] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches);
  const ptr = usePullToRefresh(mainContentRef, async () => {
    setRefreshKey((k) => k + 1); // remounts the page so it fetches fresh data
    await refreshUser?.();
  }, { enabled: isTouch && !!user });
  const sidebarNavRef = useRef(null);
  // Face ID Enrollment Prompt for Staff, Interns, Accountant & HR
  useEffect(() => {
    if (user && (user.role === 'Staff' || user.role === 'Intern' || user.role === 'Accountant' || user.role === 'HR') && !user.is_face_enrolled) {
      setShowFaceEnrollModal(true);
    }
  }, [user]);

  // Real-time synchronization for user profile and employee details
  useRealtimeEvent('profile:updated', (data) => {
    if (!data?.userId || data.userId === user?.id) {
      refreshUser();
    }
  });

  useRealtimeEvent('employee:updated', (data) => {
    if (!data?.userId || data.userId === user?.id) {
      refreshUser();
    }
  });

  // Smooth Scroll-to-Top on Main Content ONLY (Preserves Sidebar Navigation Scroll)
  useEffect(() => {
    setIsMobileMenuOpen(false);
    if (mainContentRef.current) {
      mainContentRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [location.pathname]);

  // Close on Escape Key
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setIsMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    if (!loading && !user) {
      rememberReturnPath(`${location.pathname}${location.search}`); // e.g. a notification link opened after the session expired
      navigate('/auth');
    }
  }, [user, loading, navigate, location.pathname, location.search]);

  // Breadcrumb Title Formatter
  const currentTitle = useMemo(() => {
    const p = location.pathname;
    if (p === '/admin/overview' || p === '/admin/dashboard' || p === '/overview') return 'Dashboard';
    if (p === '/') return 'Home';
    if (p === '/dashboard' || p === '/my-dashboard') return 'My Dashboard';
    if (p === '/profile') return 'My Profile';
    if (p === '/attendance') return 'Punch In / Attendance';
    if (p === '/tasks' || p === '/my-tasks') return 'My Tasks & Reports';
    if (p === '/pay' || p === '/my-earnings' || p === '/payslips') return 'Earnings & Payslips';
    if (p === '/careers') return 'Careers & Referrals';
    if (p === '/rewards' || p === '/performance-points') return 'Performance Points';
    if (p === '/requests' || p === '/leave-requests') return 'Leave Requests';
    if (p === '/leaderboard') return 'Leaderboard';
    if (p === '/settings') return 'Settings & Hardware';
    if (p === '/admin/employees') return 'Employee Directory';
    if (p === '/admin/onboard-employee') return 'Onboard Employees';
    if (p === '/admin/rewards' || p === '/admin/performance') return 'Performance Points Manager';
    if (p === '/admin/attendance' || p === '/admin/calendar') return 'Calendar Attendance Log';
    if (p === '/admin/tasks') return 'Task Management';
    if (p === '/admin/payroll' || p === '/payroll') return 'Payroll & Compensation';
    if (p.startsWith('/admin/careers')) return 'Careers & Job Applications';
    if (p === '/admin/requests') return 'Requests Management';
    if (p === '/admin/leaves') return 'Leaves';
    if (p.startsWith('/admin/geo')) return 'Geofence Configuration';
    if (p.startsWith('/admin/security')) return 'Security Incidents & Overrides';
    if (p === '/admin/telegram') return 'Telegram & Override Codes';
    return p.replace('/admin/', '').replace('/', '').replace(/-/g, ' ') || 'Workspace';
  }, [location.pathname]);

  // Breadcrumb section shown before the page title in the top bar
  const currentSection = useMemo(() => {
    const p = location.pathname;
    if (p === '/settings') return 'Account';
    if (p.startsWith('/admin/') && p !== '/admin/overview' && p !== '/admin/dashboard') {
      return user?.role === 'HR' ? 'HR operations' : 'Administration';
    }
    return 'Workspace';
  }, [location.pathname, user?.role]);

  // Pages this role can open (mirrors the sidebar rules) — used by the header's quick search
  const searchPages = useMemo(() => {
    const r = user?.role;
    if (!r) return [];
    const A = r === 'Admin', H = r === 'HR', S = r === 'Staff', I = r === 'Intern', Ac = r === 'Accountant';
    const out = [];
    const add = (cond, to, label, section = 'Workspace', keywords = '') => { if (cond) out.push({ to, label, section, keywords }); };
    add(A, '/admin/overview', 'Overview', 'Workspace', 'dashboard home');
    add(S || I || Ac || H, '/dashboard', 'My dashboard', 'Workspace', 'attendance calendar present absent late hours stats insights');
    add(S || I || Ac || H, '/attendance', 'Attendance', 'Workspace', 'punch in out check');
    add(S || I || Ac, '/tasks', 'My tasks', 'Workspace', 'reports');
    add(S || I || Ac || H, '/pay', 'Earnings & payslips', 'Workspace', 'salary pay');
    add(S || I || Ac || H, '/careers', 'Careers & referrals', 'Workspace', 'jobs refer');
    add(S || I || Ac, '/rewards', I ? 'Evaluation points' : 'Performance points', 'Workspace', 'rewards');
    add(S || I || Ac || H, '/requests', 'Leave requests', 'Workspace', 'leave apply');
    add(true, '/leaderboard', I ? 'Intern leaderboard' : 'Leaderboard', 'Workspace', 'ranking');
    add(Ac, '/payroll', 'Payroll', 'Workspace', 'salary');
    const adm = A ? 'Administration' : 'HR operations';
    add(A || H, '/admin/employees', 'Employee directory', adm, 'people staff');
    add(A || H, '/admin/onboard-employee', 'Onboard employees', adm, 'new hire');
    add(A || H, '/admin/attendance', 'Attendance log', adm, 'calendar check-ins');
    add(A || H, '/admin/shifts', 'Shifts', adm, 'schedule');
    add(A || H, '/admin/requests', 'Requests', adm, 'approvals');
    add(A || H, '/admin/leaves', 'Leaves', adm, 'balances');
    add(A || H, '/admin/tasks', 'Task manager', adm, 'assign');
    add(A || H, '/admin/rewards', 'Performance points', adm, 'rewards');
    add(A || H, '/admin/payroll', 'Payroll', adm, 'salary payslips');
    add(A || H, '/admin/careers', 'Careers', adm, 'jobs applications');
    add(A || H, '/admin/geo', 'Geofence', adm, 'location');
    add(A || H, '/admin/security', 'Security', adm, 'alerts');
    add(A, '/admin/telegram', 'Telegram & codes', adm, 'override bot');
    add(true, '/profile', 'My profile', 'Account');
    add(true, '/settings', 'Settings', 'Account', 'password');
    return out;
  }, [user?.role]);

  const attention = useAttentionCounts(user?.role);

  // Rail tooltip: rendered outside the scrolling nav (fixed) so it is never clipped
  const [railTip, setRailTip] = useState(null);
  const showRailTip = (e) => {
    const item = e.target.closest?.('.shm-nav-item');
    if (!item || !isCollapsed || !window.matchMedia('(min-width: 768px)').matches) return;
    const b = item.getBoundingClientRect();
    setRailTip({ label: item.dataset.tip, top: b.top + b.height / 2, left: b.right + 14 });
  };
  const hideRailTip = () => setRailTip(null);
  // Pages whose greeting row carries the header tools (no separate top bar)
  const isDashboard = ['/admin/overview', '/admin/dashboard', '/overview', '/'].includes(location.pathname);

  const handleNavItemClick = () => {
    setIsMobileMenuOpen(false);
  };

  if (loading) {
    return (
      <div
        role="status"
        aria-label="Loading SHM HRMS"
        className="relative flex h-screen w-full items-center justify-center overflow-hidden"
        style={{ background: 'radial-gradient(130% 130% at 50% 30%,#13284d 0%,#071F44 45%,#060f20 100%)' }}
      >
        <style>{`
          .shm-stage{position:relative;width:132px;height:132px;display:grid;place-items:center}
          .shm-ring{position:absolute;border-radius:50%;border:3px solid transparent}
          .shm-outer{inset:0;border-top-color:#2E7BF6;border-right-color:#2E7BF6;filter:drop-shadow(0 0 6px rgba(46,123,246,.45));animation:shm-spin 1.15s linear infinite}
          .shm-inner{inset:16px;border-bottom-color:#22d3ee;border-left-color:#22d3ee;filter:drop-shadow(0 0 5px rgba(34,211,238,.4));animation:shm-spinr 1.5s linear infinite}
          .shm-logo{width:84px;height:84px;border-radius:50%;object-fit:contain;background:#fff;box-shadow:0 10px 26px rgba(0,0,0,.4)}
          .shm-word{font-weight:700;font-size:12px;letter-spacing:.44em;text-transform:uppercase;padding-left:.44em;
            background:linear-gradient(100deg,#7f97bd 30%,#eaf3ff 50%,#7f97bd 70%);background-size:220% 100%;
            -webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;animation:shm-shine 2.6s linear infinite}
          @keyframes shm-spin{to{transform:rotate(360deg)}}
          @keyframes shm-spinr{to{transform:rotate(-360deg)}}
          @keyframes shm-shine{to{background-position:-220% 0}}
          @media (prefers-reduced-motion:reduce){.shm-outer{animation-duration:2.6s}.shm-inner{animation-duration:3s}.shm-word{animation:none;-webkit-text-fill-color:#AFC4E6}}
        `}</style>
        <div className="relative flex flex-col items-center" style={{ gap: 34 }}>
          <div className="shm-stage">
            <div className="shm-ring shm-outer" />
            <div className="shm-ring shm-inner" />
            <img src="/logo.webp?v=5" alt="" aria-hidden="true" className="shm-logo" />
          </div>
          <div className="shm-word">SHM&nbsp;HRMS</div>
        </div>
      </div>
    );
  }

  if (!user) return null;

  const role = user.role;
  const isIntern = role === 'Intern';
  const isAdmin = role === 'Admin';
  const isHR = role === 'HR';
  const isStaff = role === 'Staff';
  const isAccountant = role === 'Accountant';



  const nav = (props) => (
    <NavItem currentPath={location.pathname} onItemClick={handleNavItemClick} {...props} />
  );


  const avatar = (sizeClass, rounded = 'rounded-xl') => (
    <div
      className={`${sizeClass} ${rounded} flex shrink-0 items-center justify-center overflow-hidden text-sm font-bold`}
      style={{ backgroundColor: themeConfig.light, color: themeConfig.primary }}
    >
      <ProtectedAvatar
        src={user.avatar_url}
        alt={user.full_name}
        fallback={user.full_name?.charAt(0) || 'U'}
        className={`h-full w-full object-cover ${rounded}`}
      />
    </div>
  );

  const goProfile = () => {
    navigate('/profile');
    if (isMobileMenuOpen) setIsMobileMenuOpen(false);
  };

  return (
    <div className="shm-shell flex h-screen h-[100dvh] flex-col overflow-hidden font-sans text-ink md:flex-row md:gap-3 md:p-3">

      {/* Global Security Barrier Overlay */}
      <LockoutModal />

      {/* Live toasts, push permission prompt, notification-click routing (no stored notifications) */}
      {user && <PushNotifications />}

      {/* Mandatory Face ID Biometric Enrollment Modal (Staff, Intern, Accountant & HR) */}
      {(user?.role === 'Staff' || user?.role === 'Intern' || user?.role === 'Accountant' || user?.role === 'HR') && (
        <FaceEnrollmentModal
          isOpen={showFaceEnrollModal}
          onClose={() => setShowFaceEnrollModal(false)}
          onSuccess={() => {
            setShowFaceEnrollModal(false);
            refreshUser();
          }}
          user={user}
        />
      )}

      {/* ================= MOBILE TOP BAR ================= */}
      <MobileHeader
        user={user}
        title={currentTitle}
        pathname={location.pathname}
        renderAvatar={avatar}
        onLogout={logout}
        onOpenNav={() => setIsMobileMenuOpen(true)}
      />

      {/* Mobile drawer backdrop */}
      {isMobileMenuOpen && (
        <div
          className="shm-backdrop-fade fixed inset-0 z-40 bg-brand-950/50 md:hidden"
          onClick={() => setIsMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* ================= SIDEBAR ================= */}
      <aside
        aria-label="Primary navigation"
        className={`shm-side fixed inset-y-0 left-0 z-50 flex flex-col shadow-2xl select-none md:relative md:translate-x-0 md:rounded-[22px] md:shadow-[0_18px_40px_-18px_rgba(7,31,68,0.65)] ${
          isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
        } ${isCollapsed ? 'is-collapsed' : ''}`}
      >
        {/* Brand */}
        <div className="shm-side-brand relative flex h-16 shrink-0 items-center justify-between gap-2 border-b border-white/[0.18]">
          <button
            type="button"
            onClick={() => {
              // Collapsed (desktop): the logo expands the sidebar; otherwise it opens the profile
              if (isCollapsed && window.matchMedia('(min-width: 768px)').matches) setSidebarCollapsed(false);
              else goProfile();
            }}
            className="shm-focus-ring shm-brand-btn flex min-w-0 items-center gap-3 rounded-xl text-left cursor-pointer"
            title={isCollapsed ? 'Expand sidebar' : 'My profile'}
            aria-label={isCollapsed ? 'Expand sidebar' : undefined}
            aria-expanded={isCollapsed ? false : undefined}
          >
            <span className="shm-brand-logo inline-flex h-9 w-9 shrink-0 rounded-full bg-white">
              <img src="/logo.webp" alt="SHM HRMS logo" className="h-full w-full rounded-full object-contain" />
            </span>
            <span className="shm-fade-label min-w-0 leading-tight">
              <span className="block truncate font-display text-[14px] font-semibold tracking-tight text-white">SHM Technologies</span>
              <span className="block truncate text-xs text-white/75">{role === 'Admin' ? 'Administrator' : role} workspace</span>
            </span>
          </button>
          {/* Phones: close the drawer */}
          <button
            type="button"
            className="shm-icon-btn shm-close-mobile h-9 w-9 max-sm:h-10 max-sm:w-10 shrink-0 text-white/75 hover:bg-white/10 hover:text-white cursor-pointer"
            onClick={() => setIsMobileMenuOpen(false)}
            aria-label="Close navigation menu"
          >
            <X size={18} />
          </button>
          {/* Desktop: collapse the sidebar (hidden once collapsed; the logo expands it again) */}
          <button
            type="button"
            className="shm-icon-btn shm-side-collapse h-8 w-8 shrink-0 text-white/75 hover:bg-white/10 hover:text-white cursor-pointer"
            onClick={() => setSidebarCollapsed(true)}
            aria-label="Collapse sidebar"
            aria-expanded={true}
            title="Collapse sidebar"
          >
            <X size={16} />
          </button>
        </div>

        {/* Navigation */}
        <nav ref={sidebarNavRef} aria-label="Main" className="shm-side-scroll flex-1 space-y-0.5 overflow-y-auto overflow-x-hidden px-3 py-3"
          onMouseOver={showRailTip} onMouseLeave={hideRailTip} onFocus={showRailTip} onBlur={hideRailTip} onScroll={hideRailTip}>
          <SectionLabel>Workspace</SectionLabel>

          {isAdmin && nav({ to: '/admin/overview', aliases: ['/admin/dashboard', '/overview'], icon: LayoutDashboard, label: 'Overview' })}
          {!isAdmin && nav({ to: '/', icon: HomeIcon, label: 'Home' })}
          {(isStaff || isIntern || isAccountant || isHR) && nav({ to: '/dashboard', aliases: ['/my-dashboard'], icon: LayoutDashboard, label: 'My Dashboard' })}
          {(isStaff || isIntern || isAccountant || isHR) && nav({ to: '/attendance', icon: Clock, label: 'Attendance' })}
          {(isStaff || isIntern || isAccountant) && nav({ to: '/tasks', aliases: ['/my-tasks'], icon: CheckSquare, label: 'My Tasks' })}
          {(isStaff || isIntern || isAccountant || isHR) && nav({ to: '/pay', aliases: ['/my-earnings', '/payslips'], icon: IndianRupee, label: 'Earnings & Payslips' })}
          {(isStaff || isIntern || isAccountant || isHR) && nav({ to: '/careers', icon: Briefcase, label: 'Careers & Referrals' })}
          {(isStaff || isIntern || isAccountant) && nav({ to: '/rewards', aliases: ['/performance-points'], icon: Award, label: isIntern ? 'Evaluation Points' : 'Performance Points' })}
          {(isStaff || isIntern || isAccountant || isHR) && nav({ to: '/requests', aliases: ['/leave-requests'], icon: Calendar, label: 'Leave Requests' })}
          {nav({ to: '/leaderboard', icon: Trophy, label: isIntern ? 'Intern Leaderboard' : 'Leaderboard' })}
          {isAccountant && nav({ to: '/payroll', aliases: ['/admin/payroll'], icon: LayoutDashboard, label: 'Payroll' })}

          {(isAdmin || isHR) && (
            <>
              <SectionLabel>{isAdmin ? 'Administration' : 'HR operations'}</SectionLabel>
              {nav({ to: '/admin/employees', icon: Users, label: 'Employee Directory' })}
              {nav({ to: '/admin/onboard-employee', icon: FolderPlus, label: 'Onboard Employees' })}
              {nav({ to: '/admin/attendance', aliases: ['/admin/calendar'], icon: Clock, label: 'Attendance Log' })}
              {nav({ to: '/admin/shifts', icon: CalendarClock, label: 'Shifts' })}
              {nav({ to: '/admin/requests', icon: Inbox, label: 'Requests', badge: attention.approvals })}
              {nav({ to: '/admin/leaves', icon: Calendar, label: 'Leaves' })}
              {nav({ to: '/admin/tasks', icon: CheckSquare, label: 'Task Manager' })}
              {nav({ to: '/admin/rewards', aliases: ['/admin/performance'], icon: Award, label: 'Performance Points' })}
              {nav({ to: '/admin/payroll', icon: IndianRupee, label: 'Payroll' })}
              {nav({ to: '/admin/careers', aliases: ['/admin/job-postings', '/admin/job-applications'], icon: Briefcase, label: 'Careers' })}
              {nav({ to: '/admin/geo', aliases: ['/admin/geofence'], icon: MapPin, label: 'Geofence' })}
              {nav({ to: '/admin/security', aliases: ['/admin/security-alerts'], icon: ShieldAlert, label: 'Security', badge: attention.alerts })}
              {isAdmin && nav({ to: '/admin/telegram', icon: Send, label: 'Telegram & Codes' })}
            </>
          )}

          <SectionLabel>Account</SectionLabel>
          {nav({ to: '/settings', icon: SettingsIcon, label: 'Settings' })}
        </nav>

        {/* User */}
        <div className="shrink-0 border-t border-white/[0.18] p-3 max-md:pb-[max(0.75rem,var(--sab))]">
          <div className={`shm-user-card flex items-center gap-3 rounded-lg p-1.5 ${isCollapsed ? 'md:flex-col md:gap-2' : ''}`}>
            <button type="button" onClick={goProfile} className={`flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left cursor-pointer ${isCollapsed ? 'md:flex-none md:justify-center md:gap-0' : ''}`} title="View my profile">
              <span className="shrink-0">{avatar(isCollapsed ? 'h-10 w-10' : 'h-8 w-8', 'rounded-full ring-2 ring-white/10')}</span>
              <span className="shm-fade-label min-w-0 leading-tight">
                <span className="block truncate text-[13px] font-semibold text-white">{user.full_name}</span>
                <span className="block truncate text-xs text-white/75">{user.employee_id || user.role}</span>
              </span>
            </button>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); logout(); }}
              aria-label="Sign out"
              title="Sign out"
              className="shm-icon-btn h-8 w-8 max-sm:h-10 max-sm:w-10 shrink-0 text-white/75 hover:bg-white/10 hover:text-white cursor-pointer"
            >
              <LogOut size={17} />
            </button>
          </div>
        </div>
      </aside>

      {railTip && isCollapsed && (
        <div className="shm-rail-tip" style={{ top: railTip.top, left: railTip.left }} aria-hidden="true">{railTip.label}</div>
      )}

      {/* ================= MAIN ================= */}
      <div className="shm-workspace relative z-10 flex h-full min-w-0 flex-1 flex-col overflow-hidden md:rounded-[26px]">

        {/* Desktop top bar inside the workspace (hidden on the dashboard, whose greeting row carries the tools) */}
        {!isDashboard && (
          <div className="relative z-30 hidden shrink-0 px-6 md:block lg:px-8">
            <div className="mx-auto w-full max-w-[1440px]">
              <DesktopHeader
                user={user}
                title={currentTitle}
                section={currentSection}
                pathname={location.pathname}
                renderAvatar={avatar}
                onLogout={logout}
                searchPages={searchPages}
                counts={attention}
              />
            </div>
          </div>
        )}

        {/* Scrollable content — re-keyed per route so each page fades in */}
        <main ref={mainContentRef} className="relative min-h-0 flex-1 overflow-y-auto overscroll-y-contain">
          {isTouch && <PullIndicator {...ptr} />}
          <div key={`${location.pathname}:${refreshKey}`} className={`shm-page-enter mx-auto w-full max-w-[1440px] space-y-6 px-4 sm:px-6 lg:px-8 ${isDashboard ? 'pt-4 pb-8 sm:pt-7 md:pb-7' : 'pb-8 pt-4 md:pt-1'}`}>
            <BirthdayBanner />
            {!isAdmin && <TodayHolidayBanner />}
            <Outlet context={{
              profile: user,
              headerTools: (extra) => (
                <HeaderTools user={user} renderAvatar={avatar} onLogout={logout} searchPages={searchPages} counts={attention} extra={extra} />
              )
            }} />
          </div>
        </main>
        <BottomTabs role={user?.role} approvals={attention.approvals} moreOpen={isMobileMenuOpen} onMore={() => setIsMobileMenuOpen((v) => !v)} />
      </div>
    </div>
  );
}
