import React, { useState, useEffect, useRef, useMemo, memo } from 'react';
import { Outlet, NavLink, useNavigate, useLocation } from 'react-router-dom';
import {
  DollarSign, Users, LogOut, Briefcase,
  LayoutDashboard, ChevronRight, X,
  CheckSquare, Clock, Trophy, MapPin, ShieldAlert, Award, Send,
  Inbox, Sparkles, FolderPlus,
  Settings as SettingsIcon, Calendar,
  CalendarClock
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useRealtimeEvent } from '../context/WebSocketContext';
import LockoutModal from '../components/modals/LockoutModal';
import FaceEnrollmentModal from '../components/modals/FaceEnrollmentModal';
import { ProtectedAvatar } from '../utils/fileClient';
import { DesktopHeader, MobileHeader } from './HeaderBar';
import { TodayHolidayBanner } from '../components/common/HolidayBanner';
import { BirthdayBanner } from '../components/common/BirthdayBanner';
import PushNotifications from '../components/notifications/PushNotifications';
import { rememberReturnPath } from '../utils/push';
import './layout.css';

// Memoized nav item (keeps DOM stable so the sidebar scroll position is preserved)
const NavItem = memo(({
  to,
  aliases = [],
  icon,
  label,
  end = true,
  currentPath,
  onItemClick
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
    >
      <Icon size={19} className="shm-nav-icon" aria-hidden="true" />
      <span className="shm-fade-label truncate">{label}</span>
      <span className="shm-nav-tip" role="tooltip">{label}</span>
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

export default function Layout() {
  const { user, logout, loading, refreshUser } = useAuth();
  const { themeConfig } = useTheme();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [showFaceEnrollModal, setShowFaceEnrollModal] = useState(false);

  // Persistent Desktop Sidebar Collapse State
  const [isCollapsed, setIsCollapsed] = useState(() => {
    try {
      return localStorage.getItem('shm_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });

  const setSidebarCollapsed = (next) => {
    setIsCollapsed(next);
    try {
      localStorage.setItem('shm_sidebar_collapsed', String(next));
    } catch { /* storage unavailable */ }
  };

  const navigate = useNavigate();
  const location = useLocation();
  const mainContentRef = useRef(null);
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
    if (p === '/' || p === '/profile') return 'My Profile';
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

  const handleNavItemClick = () => {
    setIsMobileMenuOpen(false);
  };

  if (loading) {
    return (
      <div
        role="status"
        aria-label="Loading SHM HRMS"
        className="relative flex h-screen w-full items-center justify-center overflow-hidden"
        style={{ background: 'radial-gradient(130% 130% at 50% 30%,#13284d 0%,#0B1B3A 45%,#060f20 100%)' }}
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
    <div className="shm-shell flex h-screen flex-col overflow-hidden font-sans text-slate-900 md:flex-row dashboard-vibrant-canvas">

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
          className="shm-backdrop-fade fixed inset-0 z-40 bg-[#050E22]/60 backdrop-blur-[2px] md:hidden"
          onClick={() => setIsMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* ================= SIDEBAR ================= */}
      <aside
        aria-label="Primary navigation"
        className={`shm-side fixed inset-y-0 left-0 z-50 flex flex-col shadow-2xl select-none md:relative md:translate-x-0 md:shadow-none ${
          isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
        } ${isCollapsed ? 'is-collapsed' : ''}`}
      >
        {/* Brand */}
        <div className="shm-side-brand relative flex h-[72px] shrink-0 items-center justify-between gap-2 border-b border-white/[0.07]">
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
            <span className="shm-brand-logo inline-flex h-10 w-10 shrink-0 rounded-full bg-white">
              <img src="/logo.webp" alt="SHM HRMS logo" className="h-full w-full rounded-full object-contain" />
            </span>
            <span className="shm-fade-label min-w-0 leading-tight">
              <span className="block truncate text-[14.5px] font-semibold tracking-tight text-white">SHM Technologies</span>
              <span className="block truncate text-[11px] font-medium text-[#8FA5CA]">{role} workspace</span>
            </span>
          </button>
          {/* Phones: close the drawer */}
          <button
            type="button"
            className="shm-icon-btn shm-close-mobile h-9 w-9 shrink-0 text-[#8FA5CA] hover:bg-white/10 hover:text-white cursor-pointer"
            onClick={() => setIsMobileMenuOpen(false)}
            aria-label="Close navigation menu"
          >
            <X size={18} />
          </button>
          {/* Desktop: collapse the sidebar (hidden once collapsed; the logo expands it again) */}
          <button
            type="button"
            className="shm-icon-btn shm-side-collapse h-8 w-8 shrink-0 text-[#8FA5CA] hover:bg-white/10 hover:text-white cursor-pointer"
            onClick={() => setSidebarCollapsed(true)}
            aria-label="Collapse sidebar"
            aria-expanded={true}
            title="Collapse sidebar"
          >
            <X size={16} />
          </button>
        </div>

        {/* Navigation */}
        <nav ref={sidebarNavRef} className="shm-side-scroll flex-1 space-y-0.5 overflow-y-auto overflow-x-hidden px-3 py-3">
          <SectionLabel>Workspace</SectionLabel>

          {isAdmin && nav({ to: '/admin/overview', aliases: ['/admin/dashboard', '/overview'], icon: LayoutDashboard, label: 'Overview' })}
          {(isStaff || isIntern || isAccountant || isHR) && nav({ to: '/attendance', icon: Clock, label: 'Attendance' })}
          {(isStaff || isIntern || isAccountant) && nav({ to: '/tasks', aliases: ['/my-tasks'], icon: CheckSquare, label: 'My Tasks' })}
          {(isStaff || isIntern || isAccountant || isHR) && nav({ to: '/pay', aliases: ['/my-earnings', '/payslips'], icon: DollarSign, label: 'Earnings & Payslips' })}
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
              {nav({ to: '/admin/requests', icon: Inbox, label: 'Requests' })}
              {nav({ to: '/admin/leaves', icon: Calendar, label: 'Leaves' })}
              {nav({ to: '/admin/tasks', icon: CheckSquare, label: 'Task Manager' })}
              {nav({ to: '/admin/rewards', aliases: ['/admin/performance'], icon: Award, label: 'Performance Points' })}
              {nav({ to: '/admin/payroll', icon: DollarSign, label: 'Payroll' })}
              {nav({ to: '/admin/careers', aliases: ['/admin/job-postings', '/admin/job-applications'], icon: Briefcase, label: 'Careers' })}
              {nav({ to: '/admin/geo', aliases: ['/admin/geofence'], icon: MapPin, label: 'Geofence' })}
              {nav({ to: '/admin/security', aliases: ['/admin/security-alerts'], icon: ShieldAlert, label: 'Security' })}
              {isAdmin && nav({ to: '/admin/telegram', icon: Send, label: 'Telegram & Codes' })}
            </>
          )}

          <SectionLabel>Account</SectionLabel>
          {nav({ to: '/settings', icon: SettingsIcon, label: 'Settings' })}
        </nav>

        {/* User */}
        <div className="shrink-0 border-t border-white/[0.07] p-3">
          <div className={`shm-user-card flex items-center gap-3 rounded-2xl p-2 ${isCollapsed ? 'md:flex-col md:gap-2' : ''}`}>
            <button type="button" onClick={goProfile} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left cursor-pointer" title="View my profile">
              <span className="ml-0.5 shrink-0">{avatar('h-9 w-9')}</span>
              <span className="shm-fade-label min-w-0 leading-tight">
                <span className="block truncate text-[13px] font-semibold text-white">{user.full_name}</span>
                <span className="block truncate text-[11px] text-[#8FA5CA]">{user.employee_id || user.role}</span>
              </span>
            </button>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); logout(); }}
              aria-label="Sign out"
              title="Sign out"
              className="shm-icon-btn h-9 w-9 shrink-0 text-[#8FA5CA] hover:bg-rose-500/15 hover:text-rose-200 cursor-pointer"
            >
              <LogOut size={17} />
            </button>
          </div>
        </div>
      </aside>

      {/* ================= MAIN ================= */}
      <div className="relative z-10 flex h-full flex-1 flex-col overflow-hidden">

        {/* Desktop top bar (z-30 keeps the profile menu above page content) */}
        <div className="relative z-30 mx-auto hidden w-full max-w-[1500px] shrink-0 px-4 pt-4 md:block sm:px-6 lg:px-8">
          <DesktopHeader
            user={user}
            title={currentTitle}
            pathname={location.pathname}
            renderAvatar={avatar}
            onLogout={logout}
          />
        </div>

        {/* Scrollable content — re-keyed per route so each page fades in */}
        <main ref={mainContentRef} className="relative h-full flex-1 overflow-y-auto">
          <div key={location.pathname} className="shm-page-enter mx-auto w-full max-w-[1500px] space-y-6 p-4 sm:p-6 lg:p-8">
            <BirthdayBanner />
            {!isAdmin && <TodayHolidayBanner />}
            <Outlet context={{ profile: user }} />
          </div>
        </main>
      </div>
    </div>
  );
}
