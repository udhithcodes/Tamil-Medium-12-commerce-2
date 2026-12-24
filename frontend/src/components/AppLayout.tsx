import React, { useEffect, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  BookOpen,
  ClipboardCheck,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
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
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);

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
        onClick={() => setSidebarOpen(false)}
        className={({ isActive }) =>
          `flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm transition-colors ${
            isActive
              ? 'bg-white text-navy-900 font-semibold shadow-sm'
              : 'text-navy-100 hover:bg-navy-700/70 hover:text-white'
          }`
        }
      >
        <Icon className="w-4 h-4 shrink-0" />
        <div className="min-w-0 leading-tight">
          <div className="truncate">{label}</div>
          <div className="text-[11px] opacity-70 truncate">{sub}</div>
        </div>
      </NavLink>
    ));

  return (
    <div className="min-h-screen flex bg-[#f3f5f9] overflow-x-clip">
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar (Fixed full viewport height so main content scrolls independently) */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-[264px] bg-navy-900 text-white flex flex-col transition-transform duration-200 lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between px-5 py-5 border-b border-navy-800">
          <Link to="/dashboard" className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center font-bold text-sm">
              12
            </div>
            <div className="leading-tight">
              <div className="font-bold text-sm">Commerce Portal</div>
              <div className="text-[11px] text-navy-200">TN Class 12 TM 2026–2027</div>
            </div>
          </Link>
          <button
            className="lg:hidden p-1.5 rounded-lg hover:bg-navy-800"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1.5">
          {renderLinks(navItems)}

          {adminItems.length > 0 && (
            <div className="pt-4 mt-4 border-t border-navy-800 space-y-1.5">
              <div className="px-3 text-[11px] uppercase tracking-wider text-navy-300 font-semibold">
                Administration
              </div>
              {renderLinks(adminItems)}
            </div>
          )}
        </nav>

        <div className="p-4 border-t border-navy-800">
          <div className="flex items-center gap-3 mb-3">
            {user?.avatar_url ? (
              <img
                src={user.avatar_url}
                alt={user.full_name}
                className="w-9 h-9 rounded-full object-cover border border-white/20"
              />
            ) : (
              <div className="w-9 h-9 rounded-full bg-navy-700 flex items-center justify-center text-sm font-semibold">
                {(user?.full_name || 'S')[0].toUpperCase()}
              </div>
            )}
            <div className="min-w-0 leading-tight">
              <div className="text-sm font-medium truncate">{user?.full_name}</div>
              <div className="text-[11px] text-navy-300 truncate">{user?.email}</div>
            </div>
          </div>
          <button
            onClick={handleSignOut}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-navy-800 hover:bg-red-600/90 text-xs font-medium transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 w-full lg:pl-[264px]">
        <header className="sticky top-0 z-20 bg-white border-b border-slate-200 px-3 sm:px-6 h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <button
              className="lg:hidden p-2 -ml-1 rounded-lg text-slate-700 hover:bg-slate-100 shrink-0"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-xs sm:text-sm font-semibold text-navy-900 truncate min-w-0">
              <span className="sm:hidden">Class 12 Commerce (TM 2026–27)</span>
              <span className="hidden sm:inline">
                Tamil Nadu Class 12 Commerce – Tamil Medium (2026–2027)
              </span>
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded-full text-[11px] sm:text-xs font-medium whitespace-nowrap ${
                online ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'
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
