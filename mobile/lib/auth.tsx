import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { api, setToken, getToken, ApiError } from './api';

export type User = {
  id: string;
  username?: string;
  email?: string;
  full_name?: string;
  fullName?: string;
  role: 'Admin' | 'HR' | 'Accountant' | 'Staff' | 'Intern' | string;
  designation?: string;
  status?: string;
  employee_id?: string;
  avatar_url?: string | null;
  reward_points?: number;
  is_face_enrolled?: boolean;
};

type LoginResult =
  | { ok: true; user: User }
  | { ok: false; status?: number; error: string; data?: any };

type AuthContextType = {
  user: User | null;
  loading: boolean;
  login: (identifier: string, password: string) => Promise<LoginResult>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
};

const AuthContext = createContext<AuthContextType>({} as AuthContextType);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const token = await getToken();
      if (!token) {
        setUser(null);
        return;
      }
      const data = await api<{ user: User }>('/api/auth/me');
      setUser(data.user || (data as any));
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
        await setToken(null);
        setUser(null);
      }
    }
  }, []);

  useEffect(() => {
    (async () => {
      await refresh();
      setLoading(false);
    })();
  }, [refresh]);

  const login = useCallback(async (identifier: string, password: string): Promise<LoginResult> => {
    try {
      const data = await api<{ token?: string; user: User }>('/api/auth/login', {
        method: 'POST',
        body: { identifier, password },
        noAuth: true,
      });
      if (data.token) await setToken(data.token);
      // Fallback: if the server didn't return a token, /me via cookie may still work.
      if (!data.token) await refresh();
      else setUser(data.user);
      return { ok: true, user: data.user };
    } catch (e) {
      if (e instanceof ApiError) return { ok: false, status: e.status, error: e.message, data: e.data };
      return { ok: false, error: 'Network error. Check your connection and try again.' };
    }
  }, [refresh]);

  const logout = useCallback(async () => {
    try {
      await api('/api/auth/logout', { method: 'POST', body: {} });
    } catch {
      /* ignore */
    }
    await setToken(null);
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, refresh }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
