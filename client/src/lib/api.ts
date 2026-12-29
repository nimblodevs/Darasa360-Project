import type { ErrorEnvelope } from '@shared/types.ts';

const API_URL = import.meta.env.DEV ? '' : (import.meta.env.API_URL ?? '').replace(/\/+$/, '');
const API_BASE = `${API_URL}/api`;

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly requestId: string;
  public readonly details?: unknown;

  constructor(status: number, code: string, message: string, requestId = '', details?: unknown) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.details = details;
  }
}

// Security safeguard: auth tokens live strictly in JS memory (never localStorage/sessionStorage).
let accessTokenMemory: string | null = null;
let refreshTokenMemory: string | null = null;
let activeContextHeaderMemory: string | null = null;
let activeRoleHeaderMemory: string | null = null;
let refreshInFlight: Promise<boolean> | null = null;
let onSessionExpiredCallback: (() => void) | null = null;

export function setAuthTokens(accessToken: string | null, refreshToken: string | null) {
  accessTokenMemory = accessToken;
  refreshTokenMemory = refreshToken;
}

export function clearAuthTokens() {
  accessTokenMemory = null;
  refreshTokenMemory = null;
  activeContextHeaderMemory = null;
  activeRoleHeaderMemory = null;
}

export function hasAccessToken(): boolean {
  return Boolean(accessTokenMemory);
}

export function getRefreshTokenInMemory(): string | null {
  return refreshTokenMemory;
}

export function setActiveContextHeader(
  organizationId: string | null,
  schoolId: string | null,
  campusId: string | null
) {
  if (!organizationId) {
    activeContextHeaderMemory = null;
    return;
  }
  activeContextHeaderMemory = `${organizationId}|${schoolId ?? ''}|${campusId ?? ''}`;
}

export function setActiveRoleHeader(roleKey: string | null) {
  activeRoleHeaderMemory = roleKey ? roleKey.trim().toLowerCase() : null;
}

export function setOnSessionExpired(cb: (() => void) | null) {
  onSessionExpiredCallback = cb;
}

async function tryRefreshTokens(): Promise<boolean> {
  if (!refreshTokenMemory) return false;
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: refreshTokenMemory }),
      });
      if (!res.ok) {
        clearAuthTokens();
        onSessionExpiredCallback?.();
        return false;
      }
      const data = (await res.json()) as { accessToken: string; refreshToken: string };
      setAuthTokens(data.accessToken, data.refreshToken);
      return true;
    } catch {
      clearAuthTokens();
      onSessionExpiredCallback?.();
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { skipAuth?: boolean; retryOn401?: boolean } = {}
): Promise<T> {
  const { skipAuth = false, retryOn401 = true, ...fetchInit } = options;
  const headers = new Headers(fetchInit.headers);

  if (typeof fetchInit.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (!skipAuth && accessTokenMemory) {
    headers.set('Authorization', `Bearer ${accessTokenMemory}`);
  }
  if (!skipAuth && activeContextHeaderMemory) {
    headers.set('x-darasa-context', activeContextHeaderMemory);
  }
  if (!skipAuth && activeRoleHeaderMemory) {
    headers.set('x-darasa-active-role', activeRoleHeaderMemory);
  }

  const res = await fetch(`${API_BASE}${path}`, { ...fetchInit, headers });

  if (res.status === 401 && !skipAuth && retryOn401 && refreshTokenMemory) {
    const refreshed = await tryRefreshTokens();
    if (refreshed) {
      return apiFetch<T>(path, { ...options, retryOn401: false });
    }
  }

  if (!res.ok) {
    let payload: ErrorEnvelope | null = null;
    try {
      payload = (await res.json()) as ErrorEnvelope;
    } catch {
      // ignore non-JSON error
    }
    throw new ApiClientError(
      res.status,
      payload?.error?.code ?? `HTTP_${res.status}`,
      payload?.error?.message ?? 'Request failed. Please try again.',
      payload?.error?.requestId ?? '',
      payload?.error?.details
    );
  }

  if (res.headers.get('content-type')?.includes('text/plain')) {
    return (await res.text()) as unknown as T;
  }

  return (await res.json()) as T;
}

export async function apiFetchBlob(
  path: string,
  options: RequestInit & { retryOn401?: boolean } = {}
): Promise<{ blob: Blob; filename: string | null }> {
  const { retryOn401 = true, ...fetchInit } = options;
  const headers = new Headers(fetchInit.headers);

  if (accessTokenMemory) {
    headers.set('Authorization', `Bearer ${accessTokenMemory}`);
  }
  if (activeContextHeaderMemory) {
    headers.set('x-darasa-context', activeContextHeaderMemory);
  }
  if (activeRoleHeaderMemory) {
    headers.set('x-darasa-active-role', activeRoleHeaderMemory);
  }

  const res = await fetch(`${API_BASE}${path}`, { ...fetchInit, headers });

  if (res.status === 401 && retryOn401 && refreshTokenMemory) {
    const refreshed = await tryRefreshTokens();
    if (refreshed) {
      return apiFetchBlob(path, { ...options, retryOn401: false });
    }
  }

  if (!res.ok) {
    let payload: ErrorEnvelope | null = null;
    try {
      payload = (await res.json()) as ErrorEnvelope;
    } catch {
      // ignore non-JSON error
    }
    throw new ApiClientError(
      res.status,
      payload?.error?.code ?? `HTTP_${res.status}`,
      payload?.error?.message ?? 'Export failed. Please try again.',
      payload?.error?.requestId ?? '',
      payload?.error?.details
    );
  }

  const disposition = res.headers.get('content-disposition') ?? '';
  const match = disposition.match(/filename="([^"]+)"/i);
  const filename = match ? match[1] : null;
  const blob = await res.blob();
  return { blob, filename };
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

