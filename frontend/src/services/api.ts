import { supabase } from './supabase';

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') || '';
export const DEV_AUTH_ENABLED = import.meta.env.VITE_ALLOW_DEV_AUTH === 'true';

const DEV_USER_STORAGE_KEY = 'commerce_dev_auth_user';
let cachedAccessToken: string | null = null;

export function setCachedAccessToken(token: string | null) {
  cachedAccessToken = token;
}

export interface DevAuthUser {
  id: string;
  email: string;
  name: string;
  role: 'student' | 'admin';
}

export function getStoredDevUser(): DevAuthUser | null {
  if (!DEV_AUTH_ENABLED) return null;
  try {
    const raw = localStorage.getItem(DEV_USER_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as DevAuthUser) : null;
  } catch {
    return null;
  }
}

export function setStoredDevUser(user: DevAuthUser | null) {
  if (!DEV_AUTH_ENABLED) return;
  if (user) {
    localStorage.setItem(DEV_USER_STORAGE_KEY, JSON.stringify(user));
  } else {
    localStorage.removeItem(DEV_USER_STORAGE_KEY);
  }
}

async function getAuthHeaders(forceRefreshToken = false): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (supabase) {
    let token = forceRefreshToken ? null : cachedAccessToken;
    if (!token) {
      const { data } = await supabase.auth.getSession();
      token = data.session?.access_token ?? null;
      cachedAccessToken = token;
    }
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
      return headers;
    }
  }

  const devUser = getStoredDevUser();
  if (DEV_AUTH_ENABLED && devUser) {
    headers['X-Dev-User-Id'] = devUser.id;
    headers['X-Dev-User-Email'] = devUser.email;
    headers['X-Dev-User-Name'] = devUser.name;
    headers['X-Dev-User-Role'] = devUser.role;
  }

  return headers;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const performFetch = async (forceRefreshToken: boolean) => {
    const headers = await getAuthHeaders(forceRefreshToken);
    return fetch(`${API_BASE}${path}`, {
      ...options,
      headers: {
        ...headers,
        ...(options.headers || {}),
      },
    });
  };

  let res = await performFetch(false);
  if (res.status === 401 && supabase && cachedAccessToken) {
    cachedAccessToken = null;
    res = await performFetch(true);
  }

  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      detail = data.detail || data.message || detail;
    } catch {
      // ignore json parse error
    }
    throw new ApiError(detail, res.status);
  }

  return (await res.json()) as T;
}
