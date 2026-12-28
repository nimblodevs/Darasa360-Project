import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type {
  AuthorizedContext,
  RequestAuthContext,
  SafeUser,
  SettingsExportFormat,
  TwoFactorMethod,
} from '@shared/types.ts';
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
  method: TwoFactorMethod;
  expiresAt: number;
  emailDeliveryConfigured?: boolean;
  previewOtp?: string;
}

export type LoginOutcome =
  | { status: 'two_factor_required'; email: string }
  | {
      status: 'authenticated';
      hasOrganization: boolean;
      isPlatformAdmin: boolean;
      mustChangePassword: boolean;
    };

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
  defaultExportFormat: SettingsExportFormat;
  setDefaultExportFormat: (format: SettingsExportFormat) => void;
  pendingVerification: PendingVerification | null;
  pendingTwoFactor: PendingTwoFactor | null;
  lastConfirmedEmail: string | null;
  setPendingVerificationEmail: (email: string) => void;
  clearPendingVerification: () => void;
  clearPendingTwoFactor: () => void;
  clearLastConfirmedEmail: () => void;
  toggleTheme: () => void;
  login: (email: string, password: string, twoFactorCode?: string) => Promise<LoginOutcome>;
  verifyTwoFactorLogin: (
    code: string
  ) => Promise<{
    hasOrganization: boolean;
    isPlatformAdmin: boolean;
    mustChangePassword: boolean;
  }>;
  changePassword: (
    currentPassword: string,
    newPassword: string
  ) => Promise<{ hasOrganization: boolean; isPlatformAdmin: boolean }>;
  resendTwoFactorLoginOtp: () => Promise<{
    emailDeliveryConfigured: boolean;
    expiresInMinutes: number;
    previewOtp?: string;
  }>;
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
  switchContext: (ctx: AuthorizedContext | null) => Promise<void>;
  updateUserLocal: (user: SafeUser) => void;
  hasPermission: (permission: string) => boolean;
}

export function getSchoolsBranchAccess(
  activeContext: AuthorizedContext | null,
  activeRoleKey: string | null,
  isPlatformAdmin: boolean
): { canViewSchools: boolean; canViewBranches: boolean } {
  if (!activeContext) {
    return { canViewSchools: isPlatformAdmin, canViewBranches: isPlatformAdmin };
  }
  const effectiveRole = activeRoleKey ?? activeContext.roleKeys[0] ?? null;

  if (effectiveRole === 'platform_admin' || effectiveRole === 'organization_admin') {
    return { canViewSchools: true, canViewBranches: true };
  }
  if (effectiveRole === 'school_admin') {
    return { canViewSchools: false, canViewBranches: true };
  }
  if (
    effectiveRole === 'campus_admin' ||
    effectiveRole === 'teacher' ||
    effectiveRole === 'bursar' ||
    effectiveRole === 'user' ||
    effectiveRole === 'student' ||
    activeContext.scope === 'CAMPUS'
  ) {
    return { canViewSchools: false, canViewBranches: false };
  }
  if (effectiveRole === 'auditor' || activeContext.scope === 'SCHOOL') {
    return { canViewSchools: false, canViewBranches: true };
  }
  if (activeContext.scope === 'ORGANIZATION' || isPlatformAdmin) {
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
  const [defaultExportFormat, setDefaultExportFormat] = useState<SettingsExportFormat>('both');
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
    setDefaultExportFormat('both');
    setPendingTwoFactor(null);
  }, []);

  useEffect(() => {
    setOnSessionExpired(resetSession);
    return () => setOnSessionExpired(null);
  }, [resetSession]);

  useEffect(() => {
    if (!user || user.mustChangePassword) {
      setDefaultExportFormat('both');
      return;
    }
    let cancelled = false;
    apiFetch<{ defaultExportFormat: SettingsExportFormat }>('/settings/effective')
      .then((res) => {
        if (cancelled) return;
        const fmt = res?.defaultExportFormat;
        if (fmt === 'xlsx' || fmt === 'csv' || fmt === 'both') {
          setDefaultExportFormat(fmt);
        } else {
          setDefaultExportFormat('both');
        }
      })
      .catch(() => {
        if (!cancelled) setDefaultExportFormat('both');
      });
    return () => {
      cancelled = true;
    };
  }, [user, activeContext?.organizationId]);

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
      ctx?.organizationId ?? null,
      ctx?.schoolId ?? null,
      ctx?.campusId ?? null
    );
  }, []);

  const hydrateAuthenticatedSession = useCallback(
    async (tokens: { accessToken: string; refreshToken: string; user: SafeUser }) => {
      setAuthTokens(tokens.accessToken, tokens.refreshToken);
      const ctxRes = await apiFetch<{ contexts: AuthorizedContext[] }>('/me/contexts');
      const first = ctxRes.contexts[0] ?? null;
      if (tokens.user.isPlatformAdmin) {
        setActiveRoleHeader('platform_admin');
        setActiveRoleKey('platform_admin');
        applyContext(first, true);
      } else {
        applyContext(first);
      }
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
        mustChangePassword: Boolean(me.user.mustChangePassword),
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
        (!preferredKey && activeContext && (user?.isPlatformAdmin || serverContext?.isDevRoleOverride)
          ? activeContext
          : null) ??
        data.contexts[0] ??
        null;
      applyContext(chosen, Boolean(activeRoleKey));

      const me = await apiFetch<{ user: SafeUser; activeContext: RequestAuthContext }>('/users/me');
      setUser(me.user);
      setServerContext(me.activeContext);
      return data.contexts;
    },
    [activeContext, activeRoleKey, applyContext, serverContext?.isDevRoleOverride, user?.isPlatformAdmin]
  );

  const login = useCallback(
    async (email: string, password: string, twoFactorCode?: string): Promise<LoginOutcome> => {
      setLoading(true);
      try {
        const res = await apiFetch<
          | {
              twoFactorRequired: true;
              method?: TwoFactorMethod;
              challengeToken: string;
              expiresInSeconds: number;
              email: string;
              emailDeliveryConfigured?: boolean;
              previewOtp?: string;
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
            method: res.method ?? 'TOTP',
            expiresAt: Date.now() + res.expiresInSeconds * 1000,
            emailDeliveryConfigured: res.emailDeliveryConfigured,
            previewOtp: res.previewOtp,
          });
          return { status: 'two_factor_required', email: res.email };
        }

        const { hasOrganization, isPlatformAdmin, mustChangePassword } =
          await hydrateAuthenticatedSession(res);
        return {
          status: 'authenticated',
          hasOrganization,
          isPlatformAdmin,
          mustChangePassword,
        };
      } finally {
        setLoading(false);
      }
    },
    [hydrateAuthenticatedSession]
  );

  const verifyTwoFactorLogin = useCallback(
    async (
      code: string
    ): Promise<{
      hasOrganization: boolean;
      isPlatformAdmin: boolean;
      mustChangePassword: boolean;
    }> => {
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

  const changePassword = useCallback(
    async (
      currentPassword: string,
      newPassword: string
    ): Promise<{ hasOrganization: boolean; isPlatformAdmin: boolean }> => {
      setLoading(true);
      try {
        const res = await apiFetch<{ user: SafeUser }>('/auth/change-password', {
          method: 'POST',
          body: JSON.stringify({ currentPassword, newPassword }),
        });
        setUser(res.user);
        return {
          hasOrganization: contexts.length > 0,
          isPlatformAdmin: Boolean(res.user.isPlatformAdmin),
        };
      } finally {
        setLoading(false);
      }
    },
    [contexts.length]
  );

  const resendTwoFactorLoginOtp = useCallback(async () => {
    if (!pendingTwoFactor) {
      throw new Error('Your verification session expired. Please sign in again.');
    }
    const res = await apiFetch<{
      sent: true;
      email: string;
      expiresInMinutes: number;
      emailDeliveryConfigured: boolean;
      previewOtp?: string;
    }>('/auth/login/2fa/send-otp', {
      method: 'POST',
      skipAuth: true,
      body: JSON.stringify({ challengeToken: pendingTwoFactor.challengeToken }),
    });
    setPendingTwoFactor((prev) =>
      prev
        ? {
            ...prev,
            emailDeliveryConfigured: res.emailDeliveryConfigured,
            previewOtp: res.previewOtp,
          }
        : null
    );
    return {
      emailDeliveryConfigured: res.emailDeliveryConfigured,
      expiresInMinutes: res.expiresInMinutes,
      previewOtp: res.previewOtp,
    };
  }, [pendingTwoFactor]);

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

  const syncContextFromServer = useCallback(
    async (
      serverCtx: RequestAuthContext,
      preferredCtx?: AuthorizedContext | null
    ): Promise<AuthorizedContext | null> => {
      if (!serverCtx.organizationId) return null;

      if (
        preferredCtx &&
        preferredCtx.organizationId === serverCtx.organizationId &&
        preferredCtx.schoolId === serverCtx.schoolId &&
        preferredCtx.campusId === serverCtx.campusId
      ) {
        return {
          ...preferredCtx,
          scope: serverCtx.scope ?? preferredCtx.scope,
          roleKeys: serverCtx.roleKeys.length > 0 ? serverCtx.roleKeys : preferredCtx.roleKeys,
          permissions: serverCtx.permissions,
        };
      }

      const existing = contexts.find(
        (c) =>
          c.organizationId === serverCtx.organizationId &&
          c.schoolId === serverCtx.schoolId &&
          c.campusId === serverCtx.campusId &&
          (!serverCtx.scope || c.scope === serverCtx.scope)
      );
      if (existing) {
        return {
          ...existing,
          scope: serverCtx.scope ?? existing.scope,
          roleKeys: serverCtx.roleKeys.length > 0 ? serverCtx.roleKeys : existing.roleKeys,
          permissions: serverCtx.permissions,
        };
      }

      let organizationName =
        activeContext?.organizationId === serverCtx.organizationId ? activeContext.organizationName : 'Organization';
      let schoolName: string | null =
        activeContext?.schoolId === serverCtx.schoolId ? activeContext.schoolName : null;
      let schoolCode: string | null =
        activeContext?.schoolId === serverCtx.schoolId ? activeContext.schoolCode : null;
      let operatingModel: AuthorizedContext['operatingModel'] =
        activeContext?.schoolId === serverCtx.schoolId ? activeContext.operatingModel : null;
      let campusName: string | null =
        activeContext?.campusId === serverCtx.campusId ? activeContext.campusName : null;
      let campusCode: string | null =
        activeContext?.campusId === serverCtx.campusId ? activeContext.campusCode : null;
      let isDefaultCampus =
        activeContext?.campusId === serverCtx.campusId ? activeContext.isDefaultCampus : false;

      try {
        const organizationRes = await apiFetch<{ organization: { name: string } }>(
          `/organizations/${serverCtx.organizationId}`
        );
        organizationName = organizationRes.organization.name;
      } catch {
        // Keep fallback name
      }

      if (serverCtx.schoolId) {
        try {
          const schoolsRes = await apiFetch<{
            schools: Array<{
              id: string;
              name: string;
              code: string;
              operatingModel: AuthorizedContext['operatingModel'];
            }>;
          }>(`/organizations/${serverCtx.organizationId}/schools`);
          const found = schoolsRes.schools.find((s) => s.id === serverCtx.schoolId);
          if (found) {
            schoolName = found.name;
            schoolCode = found.code;
            operatingModel = found.operatingModel;
          }
        } catch {
          // Keep fallback values
        }
      }

      if (serverCtx.schoolId && serverCtx.campusId) {
        try {
          const campusesRes = await apiFetch<{
            campuses: Array<{
              id: string;
              name: string;
              code: string;
              isDefault: boolean;
            }>;
          }>(`/schools/${serverCtx.schoolId}/campuses`);
          const found = campusesRes.campuses.find((c) => c.id === serverCtx.campusId);
          if (found) {
            campusName = found.name;
            campusCode = found.code;
            isDefaultCampus = found.isDefault;
          }
        } catch {
          // Keep fallback values
        }
      }

      const scope = serverCtx.scope ?? 'ORGANIZATION';
      const key =
        scope === 'ORGANIZATION'
          ? `ORGANIZATION:${serverCtx.organizationId}`
          : scope === 'SCHOOL'
            ? `SCHOOL:${serverCtx.organizationId}:${serverCtx.schoolId ?? ''}`
            : `CAMPUS:${serverCtx.organizationId}:${serverCtx.schoolId ?? ''}:${serverCtx.campusId ?? ''}`;

      return {
        key,
        scope,
        organizationId: serverCtx.organizationId,
        organizationName,
        schoolId: serverCtx.schoolId,
        schoolName,
        schoolCode,
        operatingModel,
        campusId: serverCtx.campusId,
        campusName,
        campusCode,
        isDefaultCampus,
        roleKeys: serverCtx.roleKeys,
        permissions: serverCtx.permissions,
      };
    },
    [activeContext, contexts]
  );

  const switchContext = useCallback(
    async (ctx: AuthorizedContext | null) => {
      if (!ctx) {
        setActiveContextHeader(null, null, null);
        setActiveContext(null);
        const nextRole =
          user?.isPlatformAdmin || user?.isPlatformAdminAccount ? 'platform_admin' : null;
        setActiveRoleHeader(nextRole);
        setActiveRoleKey(nextRole);
        const me = await apiFetch<{ user: SafeUser; activeContext: RequestAuthContext }>('/users/me');
        setUser(me.user);
        setServerContext(me.activeContext);
        return;
      }
      const keepSwitchedRole =
        Boolean(user?.isPlatformAdminAccount) &&
        Boolean(activeRoleKey) &&
        activeRoleKey !== 'platform_admin';
      const preservePlatformAdmin = Boolean(user?.isPlatformAdmin) && !keepSwitchedRole;
      setActiveRoleHeader(
        keepSwitchedRole ? activeRoleKey : preservePlatformAdmin ? 'platform_admin' : null
      );
      const res = await apiFetch<{ activeContext: RequestAuthContext }>('/me/contexts/switch', {
        method: 'POST',
        body: JSON.stringify({
          organizationId: ctx.organizationId,
          schoolId: ctx.schoolId,
          campusId: ctx.campusId,
        }),
      });
      const resolvedCtx: AuthorizedContext = {
        ...ctx,
        scope: res.activeContext.scope ?? ctx.scope,
        roleKeys: res.activeContext.roleKeys.length > 0 ? res.activeContext.roleKeys : ctx.roleKeys,
        permissions: res.activeContext.permissions,
      };
      applyContext(resolvedCtx, keepSwitchedRole || preservePlatformAdmin);
      setServerContext(res.activeContext);
    },
    [activeRoleKey, applyContext, user?.isPlatformAdmin, user?.isPlatformAdminAccount]
  );

  const switchRole = useCallback(
    async (roleKey: string, ctx?: AuthorizedContext | null) => {
      if (!(user?.isPlatformAdminAccount ?? user?.isPlatformAdmin)) {
        throw new Error('Only a platform administrator can switch roles.');
      }
      const normalized = roleKey.trim().toLowerCase();
      const prevRole = activeRoleKey;
      setActiveRoleHeader(normalized);

      try {
        let me: { user: SafeUser; activeContext: RequestAuthContext };
        if (ctx && ctx.key !== activeContext?.key) {
          await apiFetch<{ activeContext: RequestAuthContext }>('/me/contexts/switch', {
            method: 'POST',
            body: JSON.stringify({
              organizationId: ctx.organizationId,
              schoolId: ctx.schoolId,
              campusId: ctx.campusId,
            }),
          });
          me = await apiFetch<{ user: SafeUser; activeContext: RequestAuthContext }>('/users/me');
        } else {
          me = await apiFetch<{ user: SafeUser; activeContext: RequestAuthContext }>('/users/me');
        }

        const resolvedCtx =
          normalized === 'platform_admin' && !ctx && !activeContext
            ? null
            : await syncContextFromServer(
                me.activeContext,
                ctx ?? (normalized === 'platform_admin' ? activeContext : null)
              );

        setActiveContextHeader(
          resolvedCtx?.organizationId ?? null,
          resolvedCtx?.schoolId ?? null,
          resolvedCtx?.campusId ?? null
        );
        setActiveContext(resolvedCtx);
        setActiveRoleKey(normalized);
        setUser(me.user);
        setServerContext(me.activeContext);
      } catch (err) {
        setActiveRoleHeader(prevRole);
        throw err;
      }
    },
    [activeContext, activeRoleKey, syncContextFromServer, user?.isPlatformAdmin, user?.isPlatformAdminAccount]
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
      defaultExportFormat,
      setDefaultExportFormat,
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
      changePassword,
      resendTwoFactorLoginOtp,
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
      defaultExportFormat,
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
      changePassword,
      resendTwoFactorLoginOtp,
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

export function useDefaultExportFormat(): SettingsExportFormat {
  const ctx = useContext(AuthContext);
  return ctx?.defaultExportFormat ?? 'both';
}
