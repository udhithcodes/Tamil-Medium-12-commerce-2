import React from 'react';
import { Mail, Shield, User as UserIcon } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { formatDateTime } from '../utils/format';

export const ProfilePage: React.FC = () => {
  const { user, signOut } = useAuth();
  if (!user) return null;

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <h1 className="font-display text-2xl font-bold text-espresso">Student Profile</h1>

      <div className="bg-cream rounded-3xl border border-sand-border p-5 sm:p-8 shadow-editorial space-y-6">
        <div className="flex items-center gap-4 sm:gap-5 min-w-0">
          {user.avatar_url ? (
            <img
              src={user.avatar_url}
              alt={user.full_name}
              className="w-20 h-20 rounded-2xl object-cover border-2 border-champagne"
            />
          ) : (
            <div className="w-20 h-20 rounded-2xl bg-espresso text-ivory flex items-center justify-center text-3xl font-bold">
              {(user.full_name || 'S')[0].toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <h2 className="font-display text-lg sm:text-xl font-bold text-espresso break-words">{user.full_name}</h2>
            <p className="text-sm text-espresso-secondary break-all">{user.email}</p>
            <span className="inline-flex items-center gap-1 mt-2 px-3 py-0.5 rounded-full bg-sand-selected border border-champagne/60 text-espresso text-xs font-semibold">
              <Shield className="w-3 h-3" /> {user.role === 'admin' ? 'Administrator' : 'Student'}
            </span>
          </div>
        </div>

        <div className="grid sm:grid-cols-2 gap-4 pt-4 border-t border-sand-border text-sm">
          <div className="p-4 rounded-xl bg-ivory border border-sand-border flex items-center gap-3">
            <UserIcon className="w-5 h-5 text-espresso" />
            <div>
              <div className="text-[11px] text-taupe">User ID (Supabase)</div>
              <div className="font-mono text-xs text-espresso break-all">{user.id}</div>
            </div>
          </div>
          <div className="p-4 rounded-xl bg-ivory border border-sand-border flex items-center gap-3">
            <Mail className="w-5 h-5 text-espresso" />
            <div>
              <div className="text-[11px] text-slate-500">Joined</div>
              <div className="text-xs font-medium text-slate-800">{formatDateTime(user.created_at)}</div>
            </div>
          </div>
        </div>

        <button
          onClick={signOut}
          className="px-5 py-2.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-sm font-semibold"
        >
          Sign Out
        </button>
      </div>
    </div>
  );
};
