import React, { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { ImagePlus, Loader2, Mail, QrCode, ShieldCheck, Trash2 } from 'lucide-react';
import type { SafeUser, TwoFactorMethod, UserSessionInfo } from '../../../shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { DataTable } from '../components/DataTable.tsx';
import { FormFieldLabel } from '../components/FormFieldLabel.tsx';
import { UserAvatar } from '../components/UserAvatar.tsx';
import { VerifiedBadgeIcon } from '../components/VerifiedBadgeIcon.tsx';
import { useAuth } from '../lib/authContext.tsx';
import { apiFetch } from '../lib/api.ts';
import { useToast } from '../components/ToastProvider.tsx';

const ALLOWED_AVATAR_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_AVATAR_FILE_BYTES = 2 * 1024 * 1024;
const MAX_AVATAR_DIMENSION = 256;

function readAndNormalizeAvatar(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!ALLOWED_AVATAR_TYPES.includes(file.type)) {
      reject(new Error('Upload a PNG, JPG, or WebP image file.'));
      return;
    }
    if (file.size > MAX_AVATAR_FILE_BYTES) {
      reject(new Error('Profile picture must be 2 MB or smaller.'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Unable to read image file.'));
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) {
        reject(new Error('Unable to read image file.'));
        return;
      }
      const img = new Image();
      img.onerror = () => reject(new Error('The selected file is not a valid image.'));
      img.onload = () => {
        const largest = Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height);
        if (largest <= MAX_AVATAR_DIMENSION && dataUrl.length <= 240_000) {
          resolve(dataUrl);
          return;
        }
        const scale = Math.min(1, MAX_AVATAR_DIMENSION / Math.max(1, largest));
        const targetW = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
        const targetH = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);
        const outputType = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
        const optimized =
          outputType === 'image/jpeg'
            ? canvas.toDataURL('image/jpeg', 0.88)
            : canvas.toDataURL('image/png');
        resolve(optimized);
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

interface EnrollResponse {
  otpauthUri: string;
  issuer: string;
}

interface EmailOtpEnrollResponse {
  sent: true;
  email: string;
  expiresInMinutes: number;
  emailDeliveryConfigured: boolean;
  previewOtp?: string;
}

export function AccountPage() {
  const { user, updateUserLocal } = useAuth();
  const { notify } = useToast();

  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [sessions, setSessions] = useState<UserSessionInfo[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);

  // 2FA state
  const [selectedMethod, setSelectedMethod] = useState<TwoFactorMethod | null>(null);
  const [enrollData, setEnrollData] = useState<EnrollResponse | null>(null);
  const [emailOtpState, setEmailOtpState] = useState<EmailOtpEnrollResponse | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  const [verifyCode, setVerifyCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [disablePassword, setDisablePassword] = useState('');
  const [twoFactorBusy, setTwoFactorBusy] = useState(false);

  const loadSessions = useCallback(async () => {
    setLoadingSessions(true);
    try {
      const data = await apiFetch<{ sessions: UserSessionInfo[] }>('/users/me/sessions');
      setSessions(data.sessions);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load sessions.');
    } finally {
      setLoadingSessions(false);
    }
  }, [notify]);

  useEffect(() => {
    setFullName(user?.fullName ?? '');
  }, [user?.fullName]);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  const handleCopy = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify('success', `${label} copied.`);
    } catch {
      notify('error', 'Unable to copy to clipboard.');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch<{ user: SafeUser }>('/users/me', {
        method: 'PATCH',
        body: JSON.stringify({ fullName: fullName.trim() }),
      });
      updateUserLocal(res.user);
      notify('success', 'Profile updated.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleAvatarUpload = async (file: File | undefined) => {
    if (!file) return;
    setAvatarError(null);
    setAvatarBusy(true);
    try {
      const normalized = await readAndNormalizeAvatar(file);
      if (normalized.length > 1_500_000) {
        throw new Error('Processed image is still too large. Please choose a smaller photo.');
      }
      const res = await apiFetch<{ user: SafeUser }>('/users/me', {
        method: 'PATCH',
        body: JSON.stringify({ avatarUrl: normalized }),
      });
      updateUserLocal(res.user);
      notify('success', 'Profile picture updated.');
    } catch (err) {
      setAvatarError(err instanceof Error ? err.message : 'Unable to upload profile picture.');
    } finally {
      setAvatarBusy(false);
      if (avatarInputRef.current) avatarInputRef.current.value = '';
    }
  };

  const handleAvatarRemove = async () => {
    setAvatarError(null);
    setAvatarBusy(true);
    try {
      const res = await apiFetch<{ user: SafeUser }>('/users/me', {
        method: 'PATCH',
        body: JSON.stringify({ avatarUrl: null }),
      });
      updateUserLocal(res.user);
      notify('success', 'Profile picture removed. Using your initials instead.');
    } catch (err) {
      setAvatarError(err instanceof Error ? err.message : 'Unable to remove profile picture.');
    } finally {
      setAvatarBusy(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    if (!enrollData?.otpauthUri) {
      setQrDataUrl(null);
      setQrError(null);
      return;
    }
    setQrError(null);
    QRCode.toDataURL(enrollData.otpauthUri, {
      width: 200,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) {
          setQrDataUrl(null);
          setQrError('Unable to generate QR code. You can use Email OTP instead.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [enrollData?.otpauthUri]);

  const handleResetTwoFactorSetup = () => {
    setSelectedMethod(null);
    setEnrollData(null);
    setEmailOtpState(null);
    setQrDataUrl(null);
    setQrError(null);
    setVerifyCode('');
  };

  const handleStartTotp2FA = async () => {
    setTwoFactorBusy(true);
    setRecoveryCodes(null);
    setEmailOtpState(null);
    setQrDataUrl(null);
    setQrError(null);
    try {
      const res = await apiFetch<EnrollResponse>('/auth/2fa/enroll', { method: 'POST' });
      setSelectedMethod('TOTP');
      setEnrollData(res);
      setVerifyCode('');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to start 2FA setup.');
    } finally {
      setTwoFactorBusy(false);
    }
  };

  const handleSendEmailOtp2FA = async (isResend = false) => {
    setTwoFactorBusy(true);
    setRecoveryCodes(null);
    setEnrollData(null);
    setQrDataUrl(null);
    setQrError(null);
    try {
      const res = await apiFetch<EmailOtpEnrollResponse>('/auth/2fa/enroll/email-otp', {
        method: 'POST',
      });
      setSelectedMethod('EMAIL_OTP');
      setEmailOtpState(res);
      setVerifyCode('');
      notify(
        'success',
        isResend
          ? `A new 6-digit code was sent to ${res.email}.`
          : `6-digit verification code sent to ${res.email}.`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to send verification code.');
    } finally {
      setTwoFactorBusy(false);
    }
  };

  const handleVerify2FA = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMethod) return;
    setTwoFactorBusy(true);
    try {
      const res = await apiFetch<{ user: SafeUser; recoveryCodes: string[] }>('/auth/2fa/verify', {
        method: 'POST',
        body: JSON.stringify({ code: verifyCode.trim(), method: selectedMethod }),
      });
      updateUserLocal(res.user);
      setRecoveryCodes(res.recoveryCodes);
      handleResetTwoFactorSetup();
      notify('success', 'Two-factor authentication (2FA) enabled.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Invalid verification code.');
    } finally {
      setTwoFactorBusy(false);
    }
  };

  const handleDisable2FA = async (e: React.FormEvent) => {
    e.preventDefault();
    setTwoFactorBusy(true);
    try {
      const res = await apiFetch<{ user: SafeUser }>('/auth/2fa/disable', {
        method: 'POST',
        body: JSON.stringify({ password: disablePassword }),
      });
      updateUserLocal(res.user);
      setDisablePassword('');
      setRecoveryCodes(null);
      notify('success', 'Two-factor authentication (2FA) disabled.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to disable 2FA.');
    } finally {
      setTwoFactorBusy(false);
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    try {
      await apiFetch(`/users/me/sessions/${sessionId}/revoke`, { method: 'POST' });
      await loadSessions();
      notify('success', 'Session revoked.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to revoke session.');
    }
  };

  return (
    <AppShell title="Account">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Global Profile */}
        <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-6">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Global Identity Profile
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            This profile applies across every school and campus linked to your email address.
          </p>

          <div className="mt-5 pb-5 border-b border-slate-100 dark:border-slate-800 flex items-center gap-4">
            <UserAvatar
              avatarUrl={user?.avatarUrl}
              fullName={fullName || user?.fullName}
              email={user?.email}
              sizeClass="w-16 h-16"
              textClass="text-lg"
              roundedClass="rounded-full"
            />
            <div className="min-w-0 flex-1 space-y-2">
              <div>
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Profile picture
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Upload a PNG, JPG, or WebP photo (max 2 MB), or leave empty to show your initials.
                </p>
              </div>
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                onChange={(e) => {
                  void handleAvatarUpload(e.target.files?.[0]);
                }}
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={avatarBusy}
                  onClick={() => avatarInputRef.current?.click()}
                  className="h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 disabled:opacity-60 transition-colors"
                >
                  {avatarBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ImagePlus className="w-3.5 h-3.5" />
                  )}
                  <span>{user?.avatarUrl ? 'Change photo' : 'Upload photo'}</span>
                </button>
                {user?.avatarUrl && (
                  <button
                    type="button"
                    disabled={avatarBusy}
                    onClick={() => void handleAvatarRemove()}
                    className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 inline-flex items-center gap-1.5 disabled:opacity-60 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Remove</span>
                  </button>
                )}
              </div>
              {avatarError && (
                <p className="text-xs text-red-600 dark:text-red-400">{avatarError}</p>
              )}
            </div>
          </div>

          <form onSubmit={handleSaveProfile} className="mt-5 space-y-4">
            <div>
              <FormFieldLabel htmlFor="acct-email" label="Email" tone="muted" />
              <div className="relative">
                <input
                  id="acct-email"
                  type="email"
                  disabled
                  value={user?.email ?? ''}
                  className={`w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-sm text-slate-500 dark:text-slate-400 ${
                    user?.emailVerified ? 'pr-9' : ''
                  }`}
                />
                {user?.emailVerified && (
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 inline-flex items-center">
                    <VerifiedBadgeIcon
                      label="Verified email address"
                      verifiedAt={user.emailVerifiedAt}
                    />
                  </span>
                )}
              </div>
            </div>
            <div>
              <FormFieldLabel htmlFor="acct-name" label="Full name" required />
              <input
                id="acct-name"
                type="text"
                required
                aria-required="true"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-[#228B22]/40 focus:border-[#228B22]"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-60"
              >
                {saving ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </form>
        </section>

        {/* Optional Two-Factor Authentication (2FA) */}
        <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Two-Factor Authentication (2FA)
              </h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                Optional extra sign-in protection using an authenticator QR code or an email OTP sent to your registered email.
              </p>
            </div>
            <span
              className={`text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1 ${
                user?.twoFactorEnabled
                  ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {user?.twoFactorEnabled && <ShieldCheck className="w-3.5 h-3.5" />}
              {user?.twoFactorEnabled
                ? user.twoFactorMethod === 'EMAIL_OTP'
                  ? 'Enabled · Email OTP'
                  : 'Enabled · Authenticator'
                : 'Off'}
            </span>
          </div>

          {!user?.twoFactorEnabled && !selectedMethod && (
            <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                disabled={twoFactorBusy}
                onClick={handleStartTotp2FA}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-[#228B22] dark:hover:border-[#4ade80] hover:bg-slate-50/70 dark:hover:bg-slate-800/40 text-left transition-colors disabled:opacity-60"
              >
                <div className="w-9 h-9 rounded-lg bg-[#228B22]/10 text-[#228B22] dark:text-[#4ade80] flex items-center justify-center">
                  <QrCode className="w-4 h-4" />
                </div>
                <p className="mt-3 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Use QR code
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  Scan with Google Authenticator, Authy, 1Password, or Microsoft Authenticator.
                </p>
              </button>

              <button
                type="button"
                disabled={twoFactorBusy}
                onClick={() => void handleSendEmailOtp2FA(false)}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-[#228B22] dark:hover:border-[#4ade80] hover:bg-slate-50/70 dark:hover:bg-slate-800/40 text-left transition-colors disabled:opacity-60"
              >
                <div className="w-9 h-9 rounded-lg bg-[#228B22]/10 text-[#228B22] dark:text-[#4ade80] flex items-center justify-center">
                  <Mail className="w-4 h-4" />
                </div>
                <p className="mt-3 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Send OTP to email
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed break-all">
                  Send a 6-digit code to {user?.email ?? 'your registered email'}.
                </p>
              </button>
            </div>
          )}

          {selectedMethod === 'TOTP' && enrollData && (
            <div className="mt-5 pt-5 border-t border-slate-200 dark:border-slate-800 space-y-5">
              <div>
                <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                  1. Scan this QR code with your authenticator app
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Works with Google Authenticator, Authy, 1Password, Microsoft Authenticator, and similar apps.
                </p>

                <div className="mt-4 flex flex-col sm:flex-row items-center sm:items-start gap-4">
                  <div className="w-[180px] h-[180px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white p-2 flex items-center justify-center shrink-0">
                    {qrDataUrl ? (
                      <img
                        src={qrDataUrl}
                        alt={`QR code for setting up two-factor authentication for ${user?.email ?? 'your account'}`}
                        className="w-full h-full object-contain"
                      />
                    ) : qrError ? (
                      <p className="text-[11px] text-center text-red-600 px-2">{qrError}</p>
                    ) : (
                      <Loader2 className="w-6 h-6 animate-spin text-slate-400" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-2.5 text-center sm:text-left">
                    <div className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      <p className="font-medium text-slate-800 dark:text-slate-200">
                        {enrollData.issuer}
                      </p>
                      <p className="truncate">{user?.email}</p>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                      Generated locally in your browser — your secret key is never sent to any third-party service.
                    </p>
                    <button
                      type="button"
                      disabled={twoFactorBusy}
                      onClick={() => void handleSendEmailOtp2FA(false)}
                      className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline whitespace-nowrap"
                    >
                      Prefer email OTP instead?
                    </button>
                  </div>
                </div>
              </div>

              <form onSubmit={handleVerify2FA} className="space-y-3">
                <div>
                  <FormFieldLabel
                    htmlFor="twofa-verify-code"
                    label="2. Enter the 6-digit code shown in your app"
                    required
                  />
                  <input
                    id="twofa-verify-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    aria-required="true"
                    maxLength={6}
                    value={verifyCode}
                    onChange={(e) => setVerifyCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="123456"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-mono tabular-nums tracking-widest focus:outline-none focus:ring-2 focus:ring-[#228B22]/40 focus:border-[#228B22]"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={twoFactorBusy || verifyCode.length !== 6}
                    className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-60 whitespace-nowrap"
                  >
                    {twoFactorBusy ? 'Verifying…' : 'Verify and enable 2FA'}
                  </button>
                  <button
                    type="button"
                    onClick={handleResetTwoFactorSetup}
                    className="px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            </div>
          )}

          {selectedMethod === 'EMAIL_OTP' && emailOtpState && (
            <div className="mt-5 pt-5 border-t border-slate-200 dark:border-slate-800 space-y-5">
              <div>
                <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                  1. Check your registered email
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  We sent a 6-digit verification code to{' '}
                  <span className="font-medium text-slate-900 dark:text-slate-100">
                    {emailOtpState.email}
                  </span>
                  . It expires in {emailOtpState.expiresInMinutes} minutes.
                </p>
                {emailOtpState.previewOtp && (
                  <p className="mt-3 px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200">
                    Email delivery is not configured in this preview. Use code{' '}
                    <span className="font-mono font-semibold tracking-widest">
                      {emailOtpState.previewOtp}
                    </span>
                    .
                  </p>
                )}
                <div className="mt-3 flex flex-wrap items-center gap-4">
                  <button
                    type="button"
                    disabled={twoFactorBusy}
                    onClick={() => void handleSendEmailOtp2FA(true)}
                    className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline whitespace-nowrap"
                  >
                    Resend code
                  </button>
                  <button
                    type="button"
                    disabled={twoFactorBusy}
                    onClick={handleStartTotp2FA}
                    className="text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:underline whitespace-nowrap"
                  >
                    Use QR code instead
                  </button>
                </div>
              </div>

              <form onSubmit={handleVerify2FA} className="space-y-3">
                <div>
                  <FormFieldLabel
                    htmlFor="twofa-email-verify-code"
                    label="2. Enter the 6-digit code sent to your email"
                    required
                  />
                  <input
                    id="twofa-email-verify-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    aria-required="true"
                    maxLength={6}
                    value={verifyCode}
                    onChange={(e) => setVerifyCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="123456"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-mono tabular-nums tracking-widest focus:outline-none focus:ring-2 focus:ring-[#228B22]/40 focus:border-[#228B22]"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={twoFactorBusy || verifyCode.length !== 6}
                    className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-60 whitespace-nowrap"
                  >
                    {twoFactorBusy ? 'Verifying…' : 'Verify and enable 2FA'}
                  </button>
                  <button
                    type="button"
                    onClick={handleResetTwoFactorSetup}
                    className="px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            </div>
          )}

          {recoveryCodes && (
            <div className="mt-5 pt-5 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Save your one-time recovery codes
                </p>
                <button
                  type="button"
                  onClick={() => void handleCopy('Recovery codes', recoveryCodes.join('\n'))}
                  className="text-xs font-medium text-[#228B22] dark:text-[#4ade80] hover:underline"
                >
                  Copy all
                </button>
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Each code works once if you lose access to your 2FA method. Store them safely now — they will not be shown again.
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2 p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-xs text-slate-800 dark:text-slate-200">
                {recoveryCodes.map((code) => (
                  <span key={code}>{code}</span>
                ))}
              </div>
            </div>
          )}

          {user?.twoFactorEnabled && (
            <form
              onSubmit={handleDisable2FA}
              className="mt-5 pt-5 border-t border-slate-200 dark:border-slate-800 space-y-3"
            >
              <FormFieldLabel
                htmlFor="twofa-disable-pwd"
                label="Confirm your current password to turn off 2FA"
                required
              />
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="twofa-disable-pwd"
                  type="password"
                  required
                  aria-required="true"
                  value={disablePassword}
                  onChange={(e) => setDisablePassword(e.target.value)}
                  placeholder="Current password"
                  className="flex-1 h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-[#228B22]/40 focus:border-[#228B22]"
                />
                <button
                  type="submit"
                  disabled={twoFactorBusy}
                  className="h-10 px-4 rounded-lg border border-red-300 dark:border-red-800 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 text-xs font-semibold whitespace-nowrap disabled:opacity-60"
                >
                  Disable 2FA
                </button>
              </div>
            </form>
          )}
        </section>
      </div>

      <section className="mt-8">
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 mb-3">
          Active & Recent Sessions
        </h2>
        <DataTable
          loading={loadingSessions}
          rows={sessions}
          rowKey={(s) => s.id}
          emptyTitle="No sessions found"
          columns={[
            {
              key: 'created',
              header: 'Signed In',
              render: (s) => (
                <span className="font-mono text-xs text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">
                  {new Date(s.createdAt).toLocaleString()}
                </span>
              ),
            },
            {
              key: 'ip',
              header: 'IP',
              render: (s) => <span className="font-mono text-xs">{s.ip ?? '—'}</span>,
            },
            {
              key: 'status',
              header: 'State',
              render: (s) =>
                s.revokedAt ? (
                  <span className="text-xs text-slate-500">Revoked</span>
                ) : s.isCurrent ? (
                  <span className="text-xs font-semibold text-[#1B6E1B] dark:text-[#4ade80]">
                    Current session
                  </span>
                ) : (
                  <span className="text-xs text-slate-700 dark:text-slate-300">Active</span>
                ),
            },
            {
              key: 'action',
              header: 'Actions',
              align: 'right',
              render: (s) =>
                !s.revokedAt && !s.isCurrent ? (
                  <button
                    type="button"
                    onClick={() => handleRevokeSession(s.id)}
                    className="text-xs font-medium text-red-600 dark:text-red-400 hover:underline whitespace-nowrap"
                  >
                    Revoke
                  </button>
                ) : (
                  <span className="text-xs text-slate-400">—</span>
                ),
            },
          ]}
        />
      </section>
    </AppShell>
  );
}
