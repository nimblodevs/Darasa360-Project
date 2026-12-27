import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { AuthorizedContext, RequestAuthContext, SafeUser } from '../../../shared/types.ts';
import {
  apiFetch,
  clearAuthTokens,
  setActiveContextHeader,
  setActiveRoleHeader,
  setAuthTokens,
  setOnSessionExpired,
} from './api.ts';

export interface PendingVerification {
  email: string;
  previewToken?: string;
  emailDeliveryConfigured: boolean;
  expiresAt?: number;
}

export interface PendingTwoFactor {
  challengeToken: string;
  email: string;
  expiresAt: number;
}

export type LoginOutcome =
  | { status: 'two_factor_required'; email: string }
  | { status: 'authenticated'; hasOrganization: boolean; isPlatformAdmin: boolean };

interface AuthContextValue {
  user: SafeUser | null;
  activeContext: AuthorizedContext | null;
  activeRoleKey: string | null;
  setActiveRoleKey: (roleKey: string | null) => void;
  switchRole: (roleKey: string, ctx?: AuthorizedContext | null) => Promise<void>;
  serverContext: RequestAuthContext | null;
  contexts: AuthorizedContext[];
  contextsLoaded: boolean;
  loading: boolean;
  theme: 'light' | 'dark';
  pendingVerification: PendingVerification | null;
  pendingTwoFactor: PendingTwoFactor | null;
  lastConfirmedEmail: string | null;
  setPendingVerificationEmail: (email: string) => void;
  clearPendingVerification: () => void;
  clearPendingTwoFactor: () => void;
  clearLastConfirmedEmail: () => void;
  toggleTheme: () => void;
  login: (email: string, password: string, twoFactorCode?: string) => Promise<LoginOutcome>;
  verifyTwoFactorLogin: (code: string) => Promise<{ hasOrganization: boolean; isPlatformAdmin: boolean }>;
  register: (input: {
    email: string;
    password: string;
    fullName: string;
    organizationName?: string;
    organizationSchoolStructure?: 'SINGLE' | 'MULTIPLE';
  }) => Promise<PendingVerification>;
  verifyEmail: (email: string, token: string) => Promise<{ verified: true; email: string }>;
  resendVerification: (
    email: string
  ) => Promise<{ sent: true; emailDeliveryConfigured: boolean; expiresInMinutes?: number }>;
  logout: () => Promise<void>;
  refreshContexts: (preferredKey?: string) => Promise<AuthorizedContext[]>;
  switchContext: (ctx: AuthorizedContext) => Promise<void>;
  updateUserLocal: (user: SafeUser) => void;
  hasPermission: (permission: string) => boolean;
}

export function getSchoolsBranchAccess(
  activeContext: AuthorizedContext | null,
  activeRoleKey: string | null,
  isPlatformAdmin: boolean
): { canViewSchools: boolean; canViewBranches: boolean } {
  if (!activeContext) {
    return { canViewSchools: true, canViewBranches: true };
  }
  const effectiveRole = activeRoleKey ?? activeContext.roleKeys[0] ?? null;

  if (effectiveRole === 'platform_admin' || effectiveRole === 'tenant_admin') {
    return { canViewSchools: true, canViewBranches: true };
  }
  if (effectiveRole === 'school_admin') {
    return { canViewSchools: false, canViewBranches: true };
  }
  if (
    effectiveRole === 'campus_admin' ||
    effectiveRole === 'teacher' ||
    effectiveRole === 'bursar' ||
    activeContext.scope === 'CAMPUS'
  ) {
    return { canViewSchools: false, canViewBranches: false };
  }
  if (effectiveRole === 'auditor' || activeContext.scope === 'SCHOOL') {
    return { canViewSchools: false, canViewBranches: true };
  }
  if (activeContext.scope === 'TENANT' || isPlatformAdmin) {
    return { canViewSchools: true, canViewBranches: true };
  }
  return { canViewSchools: false, canViewBranches: false };
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SafeUser | null>(null);
  const [contexts, setContexts] = useState<AuthorizedContext[]>([]);
  const [contextsLoaded, setContextsLoaded] = useState<boolean>(false);
  const [activeContext, setActiveContext] = useState<AuthorizedContext | null>(null);
  const [activeRoleKey, setActiveRoleKey] = useState<string | null>(null);
  const [serverContext, setServerContext] = useState<RequestAuthContext | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [pendingVerification, setPendingVerification] = useState<PendingVerification | null>(null);
  const [pendingTwoFactor, setPendingTwoFactor] = useState<PendingTwoFactor | null>(null);
  const [lastConfirmedEmail, setLastConfirmedEmail] = useState<string | null>(null);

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
    setContextsLoaded(false);
    setActiveContext(null);
    setActiveRoleKey(null);
    setServerContext(null);
    setPendingTwoFactor(null);
  }, []);

  useEffect(() => {
    setOnSessionExpired(resetSession);
    return () => setOnSessionExpired(null);
  }, [resetSession]);

  const applyContext = useCallback((ctx: AuthorizedContext | null, preserveRole = false) => {
    setActiveContext(ctx);
    if (!preserveRole) {
      setActiveRoleKey((prev) => {
        const next =
          !ctx || ctx.roleKeys.length === 0
            ? null
            : prev && ctx.roleKeys.includes(prev)
              ? prev
              : ctx.roleKeys[0];
        setActiveRoleHeader(next);
        return next;
      });
    }
    setActiveContextHeader(
      ctx?.tenantId ?? null,
      ctx?.schoolId ?? null,
      ctx?.campusId ?? null
    );
  }, []);

  const hydrateAuthenticatedSession = useCallback(
    async (tokens: { accessToken: string; refreshToken: string; user: SafeUser }) => {
      setAuthTokens(tokens.accessToken, tokens.refreshToken);
      const ctxRes = await apiFetch<{ contexts: AuthorizedContext[] }>('/me/contexts');
      const first = ctxRes.contexts[0] ?? null;
      applyContext(first);
      const me = await apiFetch<{ user: SafeUser; activeContext: RequestAuthContext }>('/users/me');
      setContexts(ctxRes.contexts);
      setContextsLoaded(true);
      setServerContext(me.activeContext);
      setUser(me.user);
      setPendingTwoFactor(null);
      setLastConfirmedEmail(null);
      return {
        hasOrganization: ctxRes.contexts.length > 0,
        isPlatformAdmin: Boolean(me.user.isPlatformAdmin),
      };
    },
    [applyContext]
  );

  const refreshContexts = useCallback(
    async (preferredKey?: string): Promise<AuthorizedContext[]> => {
      const data = await apiFetch<{ contexts: AuthorizedContext[] }>('/me/contexts');
      setContexts(data.contexts);
      setContextsLoaded(true);
      const chosen =
        (preferredKey ? data.contexts.find((c) => c.key === preferredKey) : null) ??
        (activeContext ? data.contexts.find((c) => c.key === activeContext.key) : null) ??
        data.contexts[0] ??
        null;
      applyContext(chosen, Boolean(activeRoleKey));

      const me = await apiFetch<{ user: SafeUser; activeContext: RequestAuthContext }>('/users/me');
      setUser(me.user);
      setServerContext(me.activeContext);
      return data.contexts;
    },
    [activeContext, activeRoleKey, applyContext]
  );

  const login = useCallback(
    async (email: string, password: string, twoFactorCode?: string): Promise<LoginOutcome> => {
      setLoading(true);
      try {
        const res = await apiFetch<
          | {
              twoFactorRequired: true;
              challengeToken: string;
              expiresInSeconds: number;
              email: string;
            }
          | {
              accessToken: string;
              refreshToken: string;
              user: SafeUser;
            }
        >('/auth/login', {
          method: 'POST',
          skipAuth: true,
          body: JSON.stringify({
            email,
            password,
            ...(twoFactorCode ? { twoFactorCode } : {}),
          }),
        });

        if ('twoFactorRequired' in res) {
          setPendingTwoFactor({
            challengeToken: res.challengeToken,
            email: res.email,
            expiresAt: Date.now() + res.expiresInSeconds * 1000,
          });
          return { status: 'two_factor_required', email: res.email };
        }

        const { hasOrganization, isPlatformAdmin } = await hydrateAuthenticatedSession(res);
        return { status: 'authenticated', hasOrganization, isPlatformAdmin };
      } finally {
        setLoading(false);
      }
    },
    [hydrateAuthenticatedSession]
  );

  const verifyTwoFactorLogin = useCallback(
    async (code: string): Promise<{ hasOrganization: boolean; isPlatformAdmin: boolean }> => {
      if (!pendingTwoFactor) {
        throw new Error('Your verification session expired. Please sign in again.');
      }
      setLoading(true);
      try {
        const res = await apiFetch<{
          accessToken: string;
          refreshToken: string;
          user: SafeUser;
        }>('/auth/login/2fa', {
          method: 'POST',
          skipAuth: true,
          body: JSON.stringify({
            challengeToken: pendingTwoFactor.challengeToken,
            code: code.trim(),
          }),
        });
        return await hydrateAuthenticatedSession(res);
      } finally {
        setLoading(false);
      }
    },
    [hydrateAuthenticatedSession, pendingTwoFactor]
  );

  const setPendingVerificationEmail = useCallback((email: string) => {
    const normalized = email.trim().toLowerCase();
    setPendingVerification((prev) => ({
      email: normalized,
      previewToken: prev?.email === normalized ? prev.previewToken : undefined,
      emailDeliveryConfigured: prev?.emailDeliveryConfigured ?? false,
      expiresAt: prev?.email === normalized ? prev.expiresAt : undefined,
    }));
  }, []);

  const clearPendingVerification = useCallback(() => {
    setPendingVerification(null);
  }, []);

  const clearPendingTwoFactor = useCallback(() => {
    setPendingTwoFactor(null);
  }, []);

  const clearLastConfirmedEmail = useCallback(() => {
    setLastConfirmedEmail(null);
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
          expiresInMinutes?: number;
          emailDeliveryConfigured: boolean;
          previewVerificationToken?: string;
        }>('/auth/register', {
          method: 'POST',
          skipAuth: true,
          body: JSON.stringify(input),
        });
        const ttlMinutes = res.expiresInMinutes ?? 10;
        const pending: PendingVerification = {
          email: res.user.email,
          emailDeliveryConfigured: res.emailDeliveryConfigured,
          previewToken: res.previewVerificationToken,
          expiresAt: Date.now() + ttlMinutes * 60 * 1000,
        };
        setPendingVerification(pending);
        setLastConfirmedEmail(null);
        return pending;
      } finally {
        setLoading(false);
      }
    },
    []
  );

  const verifyEmail = useCallback(async (email: string, token: string) => {
    setLoading(true);
    try {
      const res = await apiFetch<{ verified: true; email: string }>('/auth/verify-email', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({ email: email.trim().toLowerCase(), token: token.trim() }),
      });
      setPendingVerification(null);
      setLastConfirmedEmail(res.email);
      return res;
    } finally {
      setLoading(false);
    }
  }, []);

  const resendVerification = useCallback(async (email: string) => {
    const res = await apiFetch<{
      sent: true;
      emailDeliveryConfigured: boolean;
      expiresInMinutes?: number;
    }>('/auth/resend-verification', {
      method: 'POST',
      skipAuth: true,
      body: JSON.stringify({ email }),
    });
    const ttlMinutes = res.expiresInMinutes ?? 10;
    setPendingVerification((prev) => ({
      email: email.trim().toLowerCase(),
      previewToken: prev?.previewToken,
      emailDeliveryConfigured: res.emailDeliveryConfigured,
      expiresAt: Date.now() + ttlMinutes * 60 * 1000,
    }));
    return res;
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
      setActiveRoleHeader(null);
      const res = await apiFetch<{ activeContext: RequestAuthContext }>('/me/contexts/switch', {
        method: 'POST',
        body: JSON.stringify({
          tenantId: ctx.tenantId,
          schoolId: ctx.schoolId,
          campusId: ctx.campusId,
        }),
      });
      applyContext(ctx, false);
      setServerContext(res.activeContext);
    },
    [applyContext]
  );

  const switchRole = useCallback(
    async (roleKey: string, ctx?: AuthorizedContext | null) => {
      const normalized = roleKey.trim().toLowerCase();
      setActiveRoleHeader(normalized);
      setActiveRoleKey(normalized);

      if (ctx && ctx.key !== activeContext?.key) {
        const res = await apiFetch<{ activeContext: RequestAuthContext }>('/me/contexts/switch', {
          method: 'POST',
          body: JSON.stringify({
            tenantId: ctx.tenantId,
            schoolId: ctx.schoolId,
            campusId: ctx.campusId,
          }),
        });
        applyContext(ctx, true);
        setServerContext(res.activeContext);
      }

      const me = await apiFetch<{ user: SafeUser; activeContext: RequestAuthContext }>('/users/me');
      setUser(me.user);
      setServerContext(me.activeContext);
    },
    [activeContext?.key, applyContext]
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
      activeRoleKey,
      setActiveRoleKey,
      switchRole,
      serverContext,
      contexts,
      contextsLoaded,
      loading,
      theme,
      pendingVerification,
      pendingTwoFactor,
      lastConfirmedEmail,
      setPendingVerificationEmail,
      clearPendingVerification,
      clearPendingTwoFactor,
      clearLastConfirmedEmail,
      toggleTheme,
      login,
      verifyTwoFactorLogin,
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
      activeRoleKey,
      switchRole,
      serverContext,
      contexts,
      contextsLoaded,
      loading,
      theme,
      pendingVerification,
      pendingTwoFactor,
      lastConfirmedEmail,
      setPendingVerificationEmail,
      clearPendingVerification,
      clearPendingTwoFactor,
      clearLastConfirmedEmail,
      toggleTheme,
      login,
      verifyTwoFactorLogin,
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
