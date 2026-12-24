import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { isSupabaseConfigured, supabase } from '../services/supabase';
import {
  apiRequest,
  DEV_AUTH_ENABLED,
  getStoredDevUser,
  setStoredDevUser,
  type DevAuthUser,
} from '../services/api';
import type { UserProfile } from '../types';

interface AuthContextValue {
  user: UserProfile | null;
  loading: boolean;
  error: string | null;
  signInWithGoogle: () => Promise<void>;
  signInDev: (devUser: DevAuthUser) => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadProfile = useCallback(async () => {
    try {
      const profile = await apiRequest<UserProfile>('/api/profile');
      setUser(profile);
      setError(null);
    } catch {
      setUser(null);
    }
  }, []);

  useEffect(() => {
    let active = true;

    async function init() {
      if (supabase) {
        const { data } = await supabase.auth.getSession();
        if (data.session) {
          await loadProfile();
        } else if (DEV_AUTH_ENABLED && getStoredDevUser()) {
          await loadProfile();
        }
        const { data: listener } = supabase.auth.onAuthStateChange(async (_event, session) => {
          if (!active) return;
          if (session) {
            await loadProfile();
          } else if (!getStoredDevUser()) {
            setUser(null);
          }
        });
        if (active) setLoading(false);
        return () => listener.subscription.unsubscribe();
      }

      if (DEV_AUTH_ENABLED && getStoredDevUser()) {
        await loadProfile();
      }
      if (active) setLoading(false);
    }

    init();
    return () => {
      active = false;
    };
  }, [loadProfile]);

  const signInWithGoogle = useCallback(async () => {
    setError(null);
    if (!isSupabaseConfigured || !supabase) {
      setError(
        'Supabase is not configured yet. Please add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to frontend/.env.'
      );
      return;
    }
    const { error: oauthError } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/dashboard`,
      },
    });
    if (oauthError) {
      setError(oauthError.message);
    }
  }, []);

  const signInDev = useCallback(
    async (devUser: DevAuthUser) => {
      if (!DEV_AUTH_ENABLED) return;
      setStoredDevUser(devUser);
      setLoading(true);
      await loadProfile();
      setLoading(false);
    },
    [loadProfile]
  );

  const signOut = useCallback(async () => {
    if (supabase) {
      await supabase.auth.signOut();
    }
    setStoredDevUser(null);
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        error,
        signInWithGoogle,
        signInDev,
        signOut,
        refreshProfile: loadProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
