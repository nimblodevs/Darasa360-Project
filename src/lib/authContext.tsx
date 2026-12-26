import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { AuthorizedContext, RequestAuthContext, SafeUser } from '../../shared/types.ts';
import {
  apiFetch,
  clearAuthTokens,
  setActiveContextHeader,
  setAuthTokens,
  setOnSessionExpired,
} from './api.ts';

interface AuthContextValue {
  user: SafeUser | null;
  activeContext: AuthorizedContext | null;
  serverContext: RequestAuthContext | null;
  contexts: AuthorizedContext[];
  loading: boolean;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  login: (email: string, password: string, twoFactorCode?: string) => Promise<void>;
  register: (input: {
    email: string;
    password: string;
    fullName: string;
    organizationName?: string;
    organizationSchoolStructure?: 'SINGLE' | 'MULTIPLE';
  }) => Promise<void>;
  logout: () => Promise<void>;
  refreshContexts: (preferredKey?: string) => Promise<AuthorizedContext[]>;
  switchContext: (ctx: AuthorizedContext) => Promise<void>;
  updateUserLocal: (user: SafeUser) => void;
  hasPermission: (permission: string) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SafeUser | null>(null);
  const [contexts, setContexts] = useState<AuthorizedContext[]>([]);
  const [activeContext, setActiveContext] = useState<AuthorizedContext | null>(null);
  const [serverContext, setServerContext] = useState<RequestAuthContext | null>(null);
  const [loading, setLoading] = useState<boolean>(false);

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = window.localStorage.getItem('darasa360-theme');
      if (saved === 'dark' || saved === 'light') return saved;
    } catch {
      // ignore storage access issues
    }
    return 'light';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem('darasa360-theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const resetSession = useCallback(() => {
    clearAuthTokens();
    setUser(null);
    setContexts([]);
    setActiveContext(null);
    setServerContext(null);
  }, []);

  useEffect(() => {
    setOnSessionExpired(resetSession);
    return () => setOnSessionExpired(null);
  }, [resetSession]);

  const applyContext = useCallback((ctx: AuthorizedContext | null) => {
    setActiveContext(ctx);
    setActiveContextHeader(
      ctx?.tenantId ?? null,
      ctx?.schoolId ?? null,
      ctx?.campusId ?? null
    );
  }, []);

  const refreshContexts = useCallback(
    async (preferredKey?: string): Promise<AuthorizedContext[]> => {
      const data = await apiFetch<{ contexts: AuthorizedContext[] }>('/me/contexts');
      setContexts(data.contexts);
      const chosen =
        (preferredKey ? data.contexts.find((c) => c.key === preferredKey) : null) ??
        (activeContext ? data.contexts.find((c) => c.key === activeContext.key) : null) ??
        data.contexts[0] ??
        null;
      applyContext(chosen);

      const me = await apiFetch<{ user: SafeUser; activeContext: RequestAuthContext }>('/users/me');
      setUser(me.user);
      setServerContext(me.activeContext);
      return data.contexts;
    },
    [activeContext, applyContext]
  );

  const login = useCallback(
    async (email: string, password: string, twoFactorCode?: string) => {
      setLoading(true);
      try {
        const res = await apiFetch<{
          accessToken: string;
          refreshToken: string;
          user: SafeUser;
        }>('/auth/login', {
          method: 'POST',
          skipAuth: true,
          body: JSON.stringify({
            email,
            password,
            ...(twoFactorCode ? { twoFactorCode } : {}),
          }),
        });
        setAuthTokens(res.accessToken, res.refreshToken);
        setUser(res.user);
        const ctxRes = await apiFetch<{ contexts: AuthorizedContext[] }>('/me/contexts');
        setContexts(ctxRes.contexts);
        const first = ctxRes.contexts[0] ?? null;
        applyContext(first);
        const me = await apiFetch<{ user: SafeUser; activeContext: RequestAuthContext }>('/users/me');
        setUser(me.user);
        setServerContext(me.activeContext);
      } finally {
        setLoading(false);
      }
    },
    [applyContext]
  );

  const register = useCallback(
    async (input: {
      email: string;
      password: string;
      fullName: string;
      organizationName?: string;
      organizationSchoolStructure?: 'SINGLE' | 'MULTIPLE';
    }) => {
      setLoading(true);
      try {
        const res = await apiFetch<{
          accessToken: string;
          refreshToken: string;
          user: SafeUser;
        }>('/auth/register', {
          method: 'POST',
          skipAuth: true,
          body: JSON.stringify(input),
        });
        setAuthTokens(res.accessToken, res.refreshToken);
        setUser(res.user);
        const ctxRes = await apiFetch<{ contexts: AuthorizedContext[] }>('/me/contexts');
        setContexts(ctxRes.contexts);
        const first = ctxRes.contexts[0] ?? null;
        applyContext(first);
        const me = await apiFetch<{ user: SafeUser; activeContext: RequestAuthContext }>('/users/me');
        setUser(me.user);
        setServerContext(me.activeContext);
      } finally {
        setLoading(false);
      }
    },
    [applyContext]
  );

  const logout = useCallback(async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {
      // Clear local session regardless of network outcome
    } finally {
      resetSession();
    }
  }, [resetSession]);

  const switchContext = useCallback(
    async (ctx: AuthorizedContext) => {
      const res = await apiFetch<{ activeContext: RequestAuthContext }>('/me/contexts/switch', {
        method: 'POST',
        body: JSON.stringify({
          tenantId: ctx.tenantId,
          schoolId: ctx.schoolId,
          campusId: ctx.campusId,
        }),
      });
      applyContext(ctx);
      setServerContext(res.activeContext);
    },
    [applyContext]
  );

  const updateUserLocal = useCallback((updated: SafeUser) => {
    setUser(updated);
  }, []);

  const hasPermission = useCallback(
    (permission: string) => {
      const perms = serverContext?.permissions ?? activeContext?.permissions ?? [];
      return perms.includes(permission);
    },
    [activeContext, serverContext]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      activeContext,
      serverContext,
      contexts,
      loading,
      theme,
      toggleTheme,
      login,
      register,
      logout,
      refreshContexts,
      switchContext,
      updateUserLocal,
      hasPermission,
    }),
    [
      user,
      activeContext,
      serverContext,
      contexts,
      loading,
      theme,
      toggleTheme,
      login,
      register,
      logout,
      refreshContexts,
      switchContext,
      updateUserLocal,
      hasPermission,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
