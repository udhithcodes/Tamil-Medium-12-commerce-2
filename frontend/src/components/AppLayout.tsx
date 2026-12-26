import React, { useEffect, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  BookOpen,
  ClipboardCheck,
  FileText,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
  FileSearch,
  Database,
  User,
  Wifi,
  WifiOff,
  X,
  GraduationCap,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

export const AppLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [desktopOpen, setDesktopOpen] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('commerce_sidebar_open');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [online, setOnline] = useState(navigator.onLine);

  const toggleDesktopSidebar = () => {
    setDesktopOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('commerce_sidebar_open', String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  const navItems = [
    { to: '/dashboard', label: 'Dashboard', sub: 'Overview & Stats', icon: LayoutDashboard },
    { to: '/chapters', label: 'Chapters', sub: 'All 28 Chapters', icon: BookOpen },
    { to: '/questions', label: 'Questions', sub: '2M, 3M & 5M Only', icon: FileText },
    { to: '/learning/setup', label: 'Learning Exam', sub: '5-Question Retry Mode', icon: GraduationCap },
    { to: '/exam/setup', label: 'Real Exam', sub: 'Timed Simulation', icon: ClipboardCheck },
    { to: '/history', label: 'Exam History', sub: 'Past Attempts', icon: History },
    { to: '/profile', label: 'Student Profile', sub: 'Account Details', icon: User },
  ];

  const adminItems =
    user?.role === 'admin'
      ? [
        { to: '/admin', label: 'Admin Dashboard', sub: 'Platform Overview', icon: ShieldCheck },
        { to: '/admin/extraction', label: 'PDF Verification', sub: 'Extraction Review', icon: FileSearch },
        { to: '/admin/questions', label: 'Question Bank', sub: 'Manage Questions', icon: Database },
      ]
      : [];

  const handleSignOut = async () => {
    await signOut();
    navigate('/login');
  };

  const renderLinks = (items: typeof navItems) =>
    items.map(({ to, label, sub, icon: Icon }) => (
      <NavLink
        key={to}
        to={to}
        end={to === '/admin'}
        onClick={() => setMobileOpen(false)}
        className={({ isActive }) =>
          `flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm transition-all duration-150 ${isActive
            ? 'bg-sand-selected border border-champagne/60 text-espresso font-semibold shadow-sm'
            : 'text-espresso-secondary hover:bg-sand-hover hover:text-espresso border border-transparent'
          }`
        }
      >
        <Icon className="w-4 h-4 shrink-0 text-espresso" />
        <div className="min-w-0 leading-tight">
          <div className="truncate">{label}</div>
          <div className="text-[11px] text-taupe font-normal truncate">{sub}</div>
        </div>
      </NavLink>
    ));

  return (
    <div className="min-h-screen flex bg-[#F0EADA] text-[#302424] overflow-x-clip">
      {/* Mobile overlay */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-[#302424]/45 backdrop-blur-[1px] lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Soft Ivory Sidebar (#FFFAF5) with Champagne Beige active state & Espresso Brown text */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-[264px] bg-ivory text-espresso border-r border-sand-border shadow-editorial flex flex-col transition-transform duration-200 ${mobileOpen ? 'translate-x-0' : '-translate-x-full'
          } ${desktopOpen ? 'lg:translate-x-0' : 'lg:-translate-x-full'}`}
      >
        <div className="flex items-center justify-between px-4 py-4 bg-cream border-b border-sand-border">
          <Link to="/dashboard" className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-espresso p-1.5 flex items-center justify-center shadow-sm shrink-0">
              <img
                src="/magizh-logo.png"
                alt="Magizh Technologies logo"
                className="w-full h-full object-contain"
              />
            </div>
            <div className="leading-tight min-w-0">
              <div className="font-display font-bold text-sm text-espresso truncate">
                Magizh Technologies
              </div>
              <div className="text-[11px] font-medium text-espresso-secondary truncate mt-0.5">
                TN Class 12 Commerce • 2026–2027
              </div>
            </div>
          </Link>
          <button
            type="button"
            className="lg:hidden p-1.5 rounded-lg text-espresso-secondary hover:text-espresso hover:bg-sand-hover shrink-0"
            onClick={() => setMobileOpen(false)}
            aria-label="Close sidebar"
            title="Close sidebar"
          >
            <X className="w-5 h-5" />
          </button>
          <button
            type="button"
            className="hidden lg:inline-flex p-1.5 rounded-lg text-espresso-secondary hover:text-espresso hover:bg-sand-hover shrink-0 transition-colors"
            onClick={toggleDesktopSidebar}
            aria-label="Close sidebar"
            title="Close sidebar"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1.5">
          {renderLinks(navItems)}

          {adminItems.length > 0 && (
            <div className="pt-4 mt-4 border-t border-sand-border space-y-1.5">
              <div className="px-3 text-[11px] uppercase tracking-wider text-taupe font-semibold">
                Administration
              </div>
              {renderLinks(adminItems)}
            </div>
          )}
        </nav>

        <div className="p-4 border-t border-sand-border bg-cream">
          <div className="flex items-center gap-3 mb-3">
            {user?.avatar_url ? (
              <img
                src={user.avatar_url}
                alt={user.full_name}
                className="w-9 h-9 rounded-full object-cover border border-sand-border"
              />
            ) : (
              <div className="w-9 h-9 rounded-full bg-sand-selected border border-champagne text-espresso flex items-center justify-center text-sm font-bold">
                {(user?.full_name || 'S')[0].toUpperCase()}
              </div>
            )}
            <div className="min-w-0 leading-tight">
              <div className="text-sm font-semibold text-espresso truncate">{user?.full_name}</div>
              <div className="text-[11px] text-espresso-secondary truncate">{user?.email}</div>
            </div>
          </div>
          <button
            onClick={handleSignOut}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-ivory border border-sand-border hover:bg-sand-hover text-espresso text-xs font-semibold transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div
        className={`flex-1 flex flex-col min-w-0 w-full transition-[padding] duration-200 ${desktopOpen ? 'lg:pl-[264px]' : 'lg:pl-0'
          }`}
      >
        <header className="sticky top-0 z-20 bg-ivory/95 backdrop-blur-sm border-b border-sand-border px-3 sm:px-6 h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <button
              type="button"
              className="lg:hidden p-2 -ml-1 rounded-lg text-espresso hover:bg-sand-hover shrink-0"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <button
              type="button"
              className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1.5 -ml-1 rounded-lg text-espresso bg-cream hover:bg-sand-hover border border-sand-border text-xs font-semibold shrink-0 transition-colors"
              onClick={toggleDesktopSidebar}
              aria-label={desktopOpen ? 'Close sidebar' : 'Open sidebar'}
              title={desktopOpen ? 'Close sidebar' : 'Open sidebar'}
            >
              {desktopOpen ? (
                <PanelLeftClose className="w-4 h-4 text-espresso" />
              ) : (
                <PanelLeftOpen className="w-4 h-4 text-espresso" />
              )}
              <span>{desktopOpen ? 'Close Menu' : 'Open Menu'}</span>
            </button>
            <span className="font-display text-xs sm:text-sm font-semibold text-espresso truncate min-w-0">
              <span className="sm:hidden">Class 12 Commerce (TM 2026–27)</span>
              <span className="hidden sm:inline">
                Tamil Nadu Class 12 Commerce – Tamil Medium (2026–2027)
              </span>
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded-full text-[11px] sm:text-xs font-medium whitespace-nowrap ${online ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'
                }`}
            >
              {online ? <Wifi className="w-3.5 h-3.5 shrink-0" /> : <WifiOff className="w-3.5 h-3.5 shrink-0" />}
              {online ? 'Online' : 'Offline'}
            </span>
          </div>
        </header>

        <main className="flex-1 p-3.5 sm:p-6 lg:p-8 pb-20 sm:pb-8 max-w-7xl w-full mx-auto min-w-0">
          {children}
        </main>
      </div>
    </div>
  );
};
