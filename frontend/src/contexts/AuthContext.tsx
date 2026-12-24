import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { isSupabaseConfigured, supabase } from '../services/supabase';
import {
  apiRequest,
  DEV_AUTH_ENABLED,
  getStoredDevUser,
  setCachedAccessToken,
  setStoredDevUser,
  type DevAuthUser,
} from '../services/api';
import type { UserProfile } from '../types';

const PROFILE_CACHE_KEY = 'commerce_cached_profile_v1';

interface CachedProfileEntry {
  cacheKey: string;
  profile: UserProfile;
}

function readCachedProfile(cacheKey: string): UserProfile | null {
  try {
    const raw = sessionStorage.getItem(PROFILE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedProfileEntry;
    return parsed.cacheKey === cacheKey ? parsed.profile : null;
  } catch {
    return null;
  }
}

function writeCachedProfile(cacheKey: string, profile: UserProfile) {
  try {
    sessionStorage.setItem(PROFILE_CACHE_KEY, JSON.stringify({ cacheKey, profile }));
  } catch {
    // ignore storage quota errors
  }
}

function clearCachedProfile() {
  try {
    sessionStorage.removeItem(PROFILE_CACHE_KEY);
  } catch {
    // ignore
  }
}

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
  const inFlightProfileRef = useRef<Promise<void> | null>(null);
  const lastSyncedTokenRef = useRef<string | null>(null);

  const loadProfile = useCallback(async (cacheKey?: string) => {
    if (inFlightProfileRef.current) {
      return inFlightProfileRef.current;
    }
    const requestPromise = (async () => {
      try {
        const profile = await apiRequest<UserProfile>('/api/profile');
        setUser(profile);
        setError(null);
        writeCachedProfile(cacheKey || profile.id, profile);
      } catch {
        clearCachedProfile();
        setUser(null);
      } finally {
        inFlightProfileRef.current = null;
      }
    })();
    inFlightProfileRef.current = requestPromise;
    return requestPromise;
  }, []);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;

    async function init() {
      if (supabase) {
        const { data } = await supabase.auth.getSession();
        if (!active) return;

        const session = data.session;
        setCachedAccessToken(session?.access_token ?? null);

        if (session) {
          const cached = readCachedProfile(session.user.id);
          if (cached) {
            setUser(cached);
            setLoading(false);
          }
          lastSyncedTokenRef.current = session.access_token;
          await loadProfile(session.user.id);
        } else if (DEV_AUTH_ENABLED && getStoredDevUser()) {
          await loadProfile();
        }

        if (active) setLoading(false);

        const { data: listener } = supabase.auth.onAuthStateChange(async (event, nextSession) => {
          if (!active) return;
          setCachedAccessToken(nextSession?.access_token ?? null);

          if (nextSession) {
            if (
              event === 'INITIAL_SESSION' ||
              nextSession.access_token === lastSyncedTokenRef.current
            ) {
              return;
            }
            lastSyncedTokenRef.current = nextSession.access_token;
            await loadProfile(nextSession.user.id);
          } else {
            lastSyncedTokenRef.current = null;
            clearCachedProfile();
            if (!getStoredDevUser()) {
              setUser(null);
            }
          }
        });
        unsubscribe = () => listener.subscription.unsubscribe();
        return;
      }

      if (DEV_AUTH_ENABLED && getStoredDevUser()) {
        await loadProfile();
      }
      if (active) setLoading(false);
    }

    init();
    return () => {
      active = false;
      unsubscribe?.();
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
    setCachedAccessToken(null);
    lastSyncedTokenRef.current = null;
    clearCachedProfile();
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
        refreshProfile: () => loadProfile(),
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
