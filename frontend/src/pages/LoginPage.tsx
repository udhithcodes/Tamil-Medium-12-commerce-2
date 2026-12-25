import React from 'react';
import { Navigate } from 'react-router-dom';
import { CheckCircle2, Clock, ShieldCheck, AlertCircle } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { DEV_AUTH_ENABLED } from '../services/api';
import { isSupabaseConfigured } from '../services/supabase';

export const LoginPage: React.FC = () => {
  const { user, error, signInWithGoogle, signInDev } = useAuth();

  if (user) {
    return <Navigate to="/dashboard" replace />;
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 sm:p-8 bg-[#F0EADA]">
      <div className="max-w-4xl w-full grid md:grid-cols-2 bg-cream border border-sand-border rounded-3xl shadow-editorial-lg overflow-hidden">
        {/* Left Branding Panel */}
        <div className="bg-espresso text-ivory p-8 sm:p-10 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-3.5 mb-6">
              <div className="w-14 h-14 rounded-2xl bg-white/10 border border-champagne/40 p-2 flex items-center justify-center shrink-0">
                <img
                  src="/magizh-logo.png"
                  alt="Magizh Technologies logo"
                  className="w-full h-full object-contain"
                />
              </div>
              <div>
                <div className="font-display text-lg font-bold text-champagne tracking-tight">
                  Magizh Technologies
                </div>
                <div className="text-xs font-medium text-[#E3D8CA]">
                  Tamil Nadu State Board • 2026–2027
                </div>
              </div>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold leading-snug mb-3 text-ivory">
              Class 12 Commerce Exam & Learning Platform
            </h1>
            <p className="text-[#E3D8CA] text-sm mb-8">
              Tamil Medium Study Material Practice & Examination System — 28 Chapters, 403 Official Questions.
            </p>

            <div className="space-y-4 text-sm">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-champagne shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold text-ivory">5-Question Retry Learning Mode</div>
                  <div className="text-[#D2C6B8] text-xs">
                    Wrongly answered questions repeat in a retry queue until all 5 questions in the batch are mastered.
                  </div>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Clock className="w-5 h-5 text-champagne shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold text-ivory">Auto-Save & Seamless Resume</div>
                  <div className="text-[#D2C6B8] text-xs">
                    Progress persists across browser closures, refreshes, and temporary disconnections.
                  </div>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 text-champagne shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold text-ivory">Realistic Timed Examination</div>
                  <div className="text-[#D2C6B8] text-xs">
                    Server-synced countdown clock, balanced randomization across chapters, and detailed score breakdown.
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-10 pt-5 border-t border-white/15 text-[11px] text-[#C6B9AA]">
            Magizh Technologies • Source Study Material: 12th Commerce New Study Materials TM 2026–2027 (Mr. P. Vaheeswaran)
          </div>
        </div>

        {/* Right Sign-In Panel */}
        <div className="p-8 sm:p-10 flex flex-col justify-center">
          <div className="mb-8">
            <h2 className="font-display text-2xl font-bold text-espresso mb-2">Welcome</h2>
            <p className="text-sm text-slate-600">
              Sign in with your Google account to securely save your learning progress and examination history.
            </p>
          </div>

          {error && (
            <div className="mb-5 p-3.5 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2.5 text-sm text-red-700">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <button
            onClick={signInWithGoogle}
            className="w-full flex items-center justify-center gap-3 px-5 py-3.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold text-sm shadow-sm transition-all"
          >
            <svg className="w-5 h-5" viewBox="0 0 24 24">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
            </svg>
            Continue with Google
          </button>

          {!isSupabaseConfigured && (
            <div className="mt-5 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
              <strong>Setup Note:</strong> To enable live Google OAuth, add{' '}
              <code className="font-mono">VITE_SUPABASE_URL</code> and{' '}
              <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> to{' '}
              <code className="font-mono">frontend/.env</code>.
            </div>
          )}

          {DEV_AUTH_ENABLED && (
            <div className="mt-6 pt-5 border-t border-slate-200 space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Local Development Only
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() =>
                    signInDev({
                      id: '11111111-1111-1111-1111-111111111111',
                      email: 'student@local.test',
                      name: 'Karthik (Student)',
                      role: 'student',
                    })
                  }
                  className="px-3 py-2 rounded-lg bg-sand-selected hover:bg-champagne text-espresso text-xs font-semibold transition-colors"
                >
                  Dev Student
                </button>
                <button
                  onClick={() =>
                    signInDev({
                      id: '22222222-2222-2222-2222-222222222222',
                      email: 'admin@local.test',
                      name: 'Admin User',
                      role: 'admin',
                    })
                  }
                  className="px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium"
                >
                  Dev Admin
                </button>
              </div>
            </div>
          )}

          <p className="mt-8 text-xs text-slate-500 text-center">
            Your progress and examination records are securely isolated to your Supabase account.
          </p>
        </div>
      </div>
    </div>
  );
};
