import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { AuthorizedContext, RequestAuthContext, SafeUser } from '../../../shared/types.ts';
import {
  apiFetch,
  clearAuthTokens,
  setActiveContextHeader,
  setAuthTokens,
  setOnSessionExpired,
} from './api.ts';

export interface PendingVerification {
  email: string;
  previewToken?: string;
  emailDeliveryConfigured: boolean;
}

interface AuthContextValue {
  user: SafeUser | null;
  activeContext: AuthorizedContext | null;
  serverContext: RequestAuthContext | null;
  contexts: AuthorizedContext[];
  loading: boolean;
  theme: 'light' | 'dark';
  pendingVerification: PendingVerification | null;
  setPendingVerificationEmail: (email: string) => void;
  clearPendingVerification: () => void;
  toggleTheme: () => void;
  login: (email: string, password: string, twoFactorCode?: string) => Promise<void>;
  register: (input: {
    email: string;
    password: string;
    fullName: string;
    organizationName?: string;
    organizationSchoolStructure?: 'SINGLE' | 'MULTIPLE';
  }) => Promise<PendingVerification>;
  verifyEmail: (token: string) => Promise<{ verified: true; email: string }>;
  resendVerification: (email: string) => Promise<{ sent: true; emailDeliveryConfigured: boolean }>;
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
  const [pendingVerification, setPendingVerification] = useState<PendingVerification | null>(null);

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

  const setPendingVerificationEmail = useCallback((email: string) => {
    setPendingVerification((prev) => ({
      email: email.trim().toLowerCase(),
      previewToken: prev?.email === email.trim().toLowerCase() ? prev.previewToken : undefined,
      emailDeliveryConfigured: false,
    }));
  }, []);

  const clearPendingVerification = useCallback(() => {
    setPendingVerification(null);
  }, []);

  const register = useCallback(
    async (input: {
      email: string;
      password: string;
      fullName: string;
      organizationName?: string;
      organizationSchoolStructure?: 'SINGLE' | 'MULTIPLE';
    }): Promise<PendingVerification> => {
      setLoading(true);
      try {
        const res = await apiFetch<{
          user: SafeUser;
          verificationRequired: true;
          expiresInHours: number;
          emailDeliveryConfigured: boolean;
          previewVerificationToken?: string;
        }>('/auth/register', {
          method: 'POST',
          skipAuth: true,
          body: JSON.stringify(input),
        });
        const pending: PendingVerification = {
          email: res.user.email,
          emailDeliveryConfigured: res.emailDeliveryConfigured,
          previewToken: res.previewVerificationToken,
        };
        setPendingVerification(pending);
        return pending;
      } finally {
        setLoading(false);
      }
    },
    []
  );

  const verifyEmail = useCallback(async (token: string) => {
    setLoading(true);
    try {
      const res = await apiFetch<{ verified: true; email: string }>('/auth/verify-email', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({ token }),
      });
      setPendingVerification(null);
      return res;
    } finally {
      setLoading(false);
    }
  }, []);

  const resendVerification = useCallback(async (email: string) => {
    return apiFetch<{ sent: true; emailDeliveryConfigured: boolean }>(
      '/auth/resend-verification',
      {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({ email }),
      }
    );
  }, []);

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
      pendingVerification,
      setPendingVerificationEmail,
      clearPendingVerification,
      toggleTheme,
      login,
      register,
      verifyEmail,
      resendVerification,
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
      pendingVerification,
      setPendingVerificationEmail,
      clearPendingVerification,
      toggleTheme,
      login,
      register,
      verifyEmail,
      resendVerification,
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
