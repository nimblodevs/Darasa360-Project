import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Building2,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  GitBranch,
  ImagePlus,
  KeyRound,
  Landmark,
  Laptop,
  Loader2,
  Mail,
  MailCheck,
  Monitor,
  QrCode,
  ShieldCheck,
  ShieldOff,
  Smartphone,
  Trash2,
  UserCheck,
} from 'lucide-react';
import type {
  AuthorizedContext,
  SafeUser,
  TwoFactorMethod,
  UserSessionInfo,
} from '@shared/types.ts';
import { AppShell } from '../components/AppShell.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { DataTable } from '../components/DataTable.tsx';
import { FormFieldLabel } from '../components/FormFieldLabel.tsx';
import { FieldError } from '../components/FieldError.tsx';
import { InfoCardStrip } from '../components/InfoCard.tsx';
import { PageHeader, PAGE_HEADER_SECONDARY_BTN } from '../components/PageHeader.tsx';
import { readAndNormalizeLogo } from '../components/LogoUploadAvatar.tsx';
import { SignatureStudio } from '../components/SignatureStudio.tsx';
import { useToast } from '../components/ToastProvider.tsx';
import { UserAvatar } from '../components/UserAvatar.tsx';
import { VerifiedBadgeIcon } from '../components/VerifiedBadgeIcon.tsx';
import { apiFetch, downloadBlob } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import {
  clearFieldError,
  extractApiFieldErrors,
  fieldClass,
  inferFieldError,
  type FieldErrors,
} from '../lib/formErrors.ts';

type ProfileTab = 'profile' | 'security' | 'signature' | 'sessions';
type SessionFilter = 'ALL' | 'ACTIVE' | 'REVOKED';

const NAIROBI_TZ = 'Africa/Nairobi';

const eatDateTimeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: NAIROBI_TZ,
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const eatShortDateFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: NAIROBI_TZ,
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

const eatMonthYearFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: NAIROBI_TZ,
  month: 'short',
  year: 'numeric',
});

function formatEatTimestamp(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${eatDateTimeFormatter.format(d).replace(',', '')} EAT`;
}

function formatShortDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return eatShortDateFormatter.format(d);
}

function formatMonthYear(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return eatMonthYearFormatter.format(d);
}

function formatRelativeTime(iso?: string | null): string {
  if (!iso) return '';
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return '';
  const diffSec = Math.round((Date.now() - time) / 1000);
  if (diffSec < 60) return diffSec <= 5 ? 'Just now' : `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return formatShortDate(iso);
}

function parseUserAgent(ua: string | null): {
  label: string;
  device: 'mobile' | 'desktop';
} {
  if (!ua) return { label: 'Unknown device', device: 'desktop' };
  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';
  else if (/curl/i.test(ua)) browser = 'cURL';
  else if (/node|undici/i.test(ua)) browser = 'API client';

  let os = '';
  let device: 'mobile' | 'desktop' = 'desktop';
  if (/iPhone|iPad|iOS/i.test(ua)) {
    os = /iPad/i.test(ua) ? 'iPad' : 'iPhone';
    device = 'mobile';
  } else if (/Android/i.test(ua)) {
    os = 'Android';
    device = 'mobile';
  } else if (/Windows/i.test(ua)) {
    os = 'Windows';
  } else if (/Mac OS X|Macintosh/i.test(ua)) {
    os = 'macOS';
  } else if (/Linux/i.test(ua)) {
    os = 'Linux';
  }

  return { label: os ? `${browser} · ${os}` : browser, device };
}

function humanizeRoleKey(roleKey?: string | null): string {
  if (!roleKey) return 'Member';
  if (roleKey === 'platform_admin') return 'Platform Administrator';
  if (roleKey === 'organization_admin') return 'Organization Administrator';
  if (roleKey === 'school_admin') return 'School Administrator';
  if (roleKey === 'campus_admin') return 'Campus Administrator';
  return roleKey
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(' ');
}

function humanizeStatus(status?: string | null): string {
  if (!status) return 'Active';
  return status.charAt(0).toUpperCase() + status.slice(1).toLowerCase();
}

function scopeLabel(scope: AuthorizedContext['scope']): string {
  if (scope === 'ORGANIZATION') return 'Organization';
  if (scope === 'SCHOOL') return 'School';
  return 'Branch';
}

function CopyInlineButton({
  value,
  ariaLabel,
  onCopied,
}: {
  value: string;
  ariaLabel: string;
  onCopied?: () => void;
}) {
  const [copied, setCopied] = useState(false);

  const handleClick = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      onCopied?.();
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard unavailable in restricted iframe
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleClick()}
      aria-label={copied ? 'Copied' : ariaLabel}
      title={copied ? 'Copied' : ariaLabel}
      className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22]"
    >
      {copied ? (
        <>
          <Check className="w-3.5 h-3.5 text-[#1B6E1B] dark:text-[#4ade80]" aria-hidden="true" />
          <span>Copied</span>
        </>
      ) : (
        <>
          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Copy</span>
        </>
      )}
    </button>
  );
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

type RevokeConfirmState =
  | { kind: 'single'; session: UserSessionInfo }
  | { kind: 'all-others'; count: number }
  | null;

function readInitialTabFromUrl(): ProfileTab {
  try {
    const t = new URLSearchParams(window.location.search).get('tab');
    if (t === 'security' || t === 'signature' || t === 'sessions') return t;
    return 'profile';
  } catch {
    return 'profile';
  }
}

export function UserProfilePage() {
  const {
    user,
    activeContext,
    activeRoleKey,
    contexts,
    switchContext,
    updateUserLocal,
    hasPermission,
  } = useAuth();
  const { notify } = useToast();

  const canManageOwnSignature = Boolean(
    activeContext?.schoolId &&
      (user?.isPlatformAdmin ||
        hasPermission('signature.self.manage') ||
        hasPermission('signature.manage') ||
        [
          'platform_admin',
          'organization_admin',
          'school_admin',
          'campus_admin',
          'academic_head',
          'bursar',
          'teacher',
          'admissions_officer',
          'hr_officer',
          'nurse',
        ].includes((activeRoleKey ?? '').toLowerCase()))
  );

  const [activeTab, setActiveTab] = useState<ProfileTab>(readInitialTabFromUrl);
  const effectiveTab: ProfileTab =
    activeTab === 'signature' && !canManageOwnSignature ? 'profile' : activeTab;

  const handleTabChange = (nextTab: ProfileTab) => {
    setActiveTab(nextTab);
    const nextUrl = nextTab === 'profile' ? '/app/profile' : `/app/profile?tab=${nextTab}`;
    window.history.replaceState(null, '', nextUrl);
  };

  // Profile state
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [switchingKey, setSwitchingKey] = useState<string | null>(null);

  // Password change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [pwBusy, setPwBusy] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwFieldErrors, setPwFieldErrors] = useState<FieldErrors>({});
  const [profileFieldError, setProfileFieldError] = useState<string | null>(null);
  const [twoFaFieldErrors, setTwoFaFieldErrors] = useState<FieldErrors>({});

  // 2FA state
  const [selectedMethod, setSelectedMethod] = useState<TwoFactorMethod | null>(null);
  const [enrollData, setEnrollData] = useState<EnrollResponse | null>(null);
  const [emailOtpState, setEmailOtpState] = useState<EmailOtpEnrollResponse | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  const [verifyCode, setVerifyCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [disablePassword, setDisablePassword] = useState('');
  const [showDisablePw, setShowDisablePw] = useState(false);
  const [twoFactorBusy, setTwoFactorBusy] = useState(false);

  // Sessions state
  const [sessions, setSessions] = useState<UserSessionInfo[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [refreshingSessions, setRefreshingSessions] = useState(false);
  const [sessionFilter, setSessionFilter] = useState<SessionFilter>('ALL');
  const [revokeConfirm, setRevokeConfirm] = useState<RevokeConfirmState>(null);
  const [revoking, setRevoking] = useState(false);

  const loadSessions = useCallback(
    async (mode: 'initial' | 'refresh' = 'refresh') => {
      if (mode === 'initial') setLoadingSessions(true);
      else setRefreshingSessions(true);
      try {
        const data = await apiFetch<{ sessions: UserSessionInfo[] }>('/users/me/sessions');
        setSessions(data.sessions);
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Unable to load sessions.');
      } finally {
        setLoadingSessions(false);
        setRefreshingSessions(false);
      }
    },
    [notify]
  );

  useEffect(() => {
    setFullName(user?.fullName ?? '');
  }, [user?.fullName]);

  useEffect(() => {
    void loadSessions('initial');
  }, [loadSessions]);

  const activeSessions = useMemo(() => sessions.filter((s) => !s.revokedAt), [sessions]);
  const otherActiveSessions = useMemo(
    () => activeSessions.filter((s) => !s.isCurrent),
    [activeSessions]
  );
  const filteredSessions = useMemo(() => {
    if (sessionFilter === 'ACTIVE') return sessions.filter((s) => !s.revokedAt);
    if (sessionFilter === 'REVOKED') return sessions.filter((s) => Boolean(s.revokedAt));
    return sessions;
  }, [sessions, sessionFilter]);

  const profileDirty =
    fullName.trim() !== (user?.fullName ?? '').trim() && fullName.trim().length >= 2;

  const passwordRules = useMemo(
    () => [
      { id: 'len', label: '10+ characters', met: newPassword.length >= 10 },
      { id: 'upper', label: 'Uppercase letter', met: /[A-Z]/.test(newPassword) },
      { id: 'lower', label: 'Lowercase letter', met: /[a-z]/.test(newPassword) },
      { id: 'num', label: 'Number', met: /[0-9]/.test(newPassword) },
    ],
    [newPassword]
  );
  const allPwRulesMet = passwordRules.every((r) => r.met);
  const pwMatches = newPassword.length > 0 && newPassword === confirmPassword;
  const pwDiffers = currentPassword.length === 0 || newPassword !== currentPassword;

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (fullName.trim().length < 2) {
      setProfileFieldError('Full name must be at least 2 characters.');
      return;
    }
    setProfileFieldError(null);
    setSaving(true);
    try {
      const res = await apiFetch<{ user: SafeUser }>('/users/me', {
        method: 'PATCH',
        body: JSON.stringify({ fullName: fullName.trim() }),
      });
      updateUserLocal(res.user);
      notify('success', 'Profile updated.');
    } catch (err) {
      setProfileFieldError(err instanceof Error ? err.message : 'Unable to update profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleAvatarUpload = async (file: File | undefined) => {
    if (!file) return;
    setAvatarError(null);
    setAvatarBusy(true);
    try {
      const normalized = await readAndNormalizeLogo(file, {
        maxDimension: 256,
        maxRawLength: 240_000,
        label: 'Profile picture',
      });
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
      const msg = err instanceof Error ? err.message : 'Unable to upload profile picture.';
      setAvatarError(msg);
      notify('error', msg);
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
      notify('success', 'Profile picture removed. Showing your initials instead.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to remove profile picture.';
      setAvatarError(msg);
      notify('error', msg);
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleSwitchContext = async (ctx: AuthorizedContext) => {
    setSwitchingKey(ctx.key);
    try {
      await switchContext(ctx);
      notify('success', `Switched to ${ctx.schoolName ?? ctx.organizationName}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to switch workspace.');
    } finally {
      setSwitchingKey(null);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError(null);

    const nextErrors: FieldErrors = {};
    if (!currentPassword) {
      nextErrors.currentPassword = 'Enter your current password.';
    }
    if (!allPwRulesMet) {
      nextErrors.newPassword = 'Your new password must meet all requirements below.';
    } else if (!pwDiffers) {
      nextErrors.newPassword = 'Choose a password different from your current password.';
    }
    if (!confirmPassword) {
      nextErrors.confirmPassword = 'Confirm your new password.';
    } else if (!pwMatches) {
      nextErrors.confirmPassword = 'New password and confirmation do not match.';
    }
    if (Object.keys(nextErrors).length > 0) {
      setPwFieldErrors(nextErrors);
      return;
    }
    setPwFieldErrors({});

    setPwBusy(true);
    try {
      const res = await apiFetch<{ user?: SafeUser }>('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      if (res.user) updateUserLocal(res.user);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      notify('success', 'Password updated successfully.');
    } catch (err) {
      const apiFields = extractApiFieldErrors(err);
      if (Object.keys(apiFields).length > 0) {
        setPwFieldErrors(apiFields);
        return;
      }
      const msg = err instanceof Error ? err.message : 'Unable to update password.';
      const inferred = inferFieldError(msg, [
        { test: /current|old|incorrect|wrong/i, field: 'currentPassword' },
        { test: /confirm|match/i, field: 'confirmPassword' },
        { test: /new password|different|character|weak/i, field: 'newPassword' },
      ]);
      if (Object.keys(inferred).length > 0) {
        setPwFieldErrors(inferred);
      } else {
        setPwError(msg);
      }
    } finally {
      setPwBusy(false);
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
      color: { dark: '#0f172a', light: '#ffffff' },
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
    if (verifyCode.trim().length !== 6) {
      setTwoFaFieldErrors({ verifyCode: 'Enter the full 6-digit verification code.' });
      return;
    }
    setTwoFaFieldErrors({});
    setTwoFactorBusy(true);
    try {
      const res = await apiFetch<{ user: SafeUser; recoveryCodes: string[] }>('/auth/2fa/verify', {
        method: 'POST',
        body: JSON.stringify({ code: verifyCode.trim(), method: selectedMethod }),
      });
      updateUserLocal(res.user);
      setRecoveryCodes(res.recoveryCodes);
      handleResetTwoFactorSetup();
      notify('success', 'Two-factor authentication enabled.');
    } catch (err) {
      setTwoFaFieldErrors({
        verifyCode: err instanceof Error ? err.message : 'Invalid verification code.',
      });
    } finally {
      setTwoFactorBusy(false);
    }
  };

  const handleDisable2FA = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!disablePassword) {
      setTwoFaFieldErrors({ disablePassword: 'Enter your current password to disable 2FA.' });
      return;
    }
    setTwoFaFieldErrors({});
    setTwoFactorBusy(true);
    try {
      const res = await apiFetch<{ user: SafeUser }>('/auth/2fa/disable', {
        method: 'POST',
        body: JSON.stringify({ password: disablePassword }),
      });
      updateUserLocal(res.user);
      setDisablePassword('');
      setRecoveryCodes(null);
      notify('success', 'Two-factor authentication disabled.');
    } catch (err) {
      setTwoFaFieldErrors({
        disablePassword: err instanceof Error ? err.message : 'Unable to disable 2FA.',
      });
    } finally {
      setTwoFactorBusy(false);
    }
  };

  const handleDownloadRecoveryCodes = () => {
    if (!recoveryCodes) return;
    const lines = [
      'Darasa360° Two-Factor Recovery Codes',
      `Account: ${user?.email ?? ''}`,
      `Generated: ${formatEatTimestamp(new Date().toISOString())}`,
      '',
      'Each code works once if you lose access to your 2FA method:',
      ...recoveryCodes.map((c) => `  ${c}`),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    downloadBlob(blob, 'darasa360-recovery-codes.txt');
  };

  const handleConfirmRevoke = async () => {
    if (!revokeConfirm) return;
    setRevoking(true);
    try {
      if (revokeConfirm.kind === 'single') {
        await apiFetch(`/users/me/sessions/${revokeConfirm.session.id}/revoke`, {
          method: 'POST',
        });
        notify('success', 'Session revoked.');
      } else {
        const targets = otherActiveSessions;
        await Promise.all(
          targets.map((s) =>
            apiFetch(`/users/me/sessions/${s.id}/revoke`, { method: 'POST' })
          )
        );
        notify(
          'success',
          `Revoked ${targets.length} other active session${targets.length === 1 ? '' : 's'}.`
        );
      }
      setRevokeConfirm(null);
      await loadSessions('refresh');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to revoke session.');
    } finally {
      setRevoking(false);
    }
  };

  const activeRoleLabel = humanizeRoleKey(
    activeRoleKey ?? activeContext?.roleKeys?.[0] ?? (user?.isPlatformAdmin ? 'platform_admin' : null)
  );
  const workspaceScopeLabel = activeContext
    ? [activeContext.organizationName, activeContext.schoolName, activeContext.campusName]
        .filter(Boolean)
        .join(' / ')
    : user?.isPlatformAdmin
      ? 'Platform administration'
      : 'Global account';

  const accountStatusTone =
    user?.status === 'ACTIVE'
      ? 'positive'
      : user?.status === 'SUSPENDED'
        ? 'warning'
        : 'default';

  return (
    <AppShell title="User Profile">
      <div className="space-y-6">
        {/* Shared hidden avatar file input */}
        <input
          ref={avatarInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="sr-only"
          onChange={(e) => {
            void handleAvatarUpload(e.target.files?.[0]);
          }}
        />

        <PageHeader
          media={
            <UserAvatar
              avatarUrl={user?.avatarUrl}
              fullName={fullName || user?.fullName}
              email={user?.email}
              sizeClass="w-14 h-14 sm:w-16 sm:h-16 ring-2 ring-white/25"
              textClass="text-lg font-semibold"
              roundedClass="rounded-full"
            />
          }
          title={user?.fullName || 'Your profile'}
          titleSuffix={
            user?.emailVerified ? (
              <VerifiedBadgeIcon
                label="Email verified"
                verifiedAt={user.emailVerifiedAt}
                className="w-4 h-4 text-emerald-200 shrink-0"
              />
            ) : undefined
          }
          meta={[user?.email, activeRoleLabel, workspaceScopeLabel]}
          actions={
            <button
              type="button"
              disabled={avatarBusy}
              onClick={() => avatarInputRef.current?.click()}
              className={PAGE_HEADER_SECONDARY_BTN}
            >
              {avatarBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{user?.avatarUrl ? 'Change photo' : 'Upload photo'}</span>
            </button>
          }
          footer={
            <InfoCardStrip
              embedded
              items={[
                {
                  label: 'Account status',
                  value: humanizeStatus(user?.status),
                  valueVariant: 'text',
                  tone: accountStatusTone,
                  icon: UserCheck,
                  hint: user?.createdAt ? `Since ${formatMonthYear(user.createdAt)}` : undefined,
                },
                {
                  label: 'Email verification',
                  value: user?.emailVerified ? 'Verified' : 'Pending',
                  valueVariant: 'text',
                  tone: user?.emailVerified ? 'positive' : 'warning',
                  icon: MailCheck,
                  hint: user?.emailVerifiedAt
                    ? `Verified ${formatShortDate(user.emailVerifiedAt)}`
                    : 'Confirm your email address',
                },
                {
                  label: 'Two-factor auth',
                  value: user?.twoFactorEnabled ? 'Enabled' : 'Off',
                  valueVariant: 'text',
                  tone: user?.twoFactorEnabled ? 'positive' : 'default',
                  icon: user?.twoFactorEnabled ? ShieldCheck : ShieldOff,
                  hint: user?.twoFactorEnabled
                    ? user.twoFactorMethod === 'EMAIL_OTP'
                      ? 'Email OTP active'
                      : 'Authenticator active'
                    : 'Open Security to enable',
                  active: activeTab === 'security',
                  onClick: () => handleTabChange('security'),
                },
                {
                  label: 'Active sessions',
                  value: loadingSessions ? '—' : activeSessions.length,
                  icon: Laptop,
                  hint:
                    otherActiveSessions.length > 0
                      ? `${otherActiveSessions.length} other device${otherActiveSessions.length === 1 ? '' : 's'}`
                      : 'Only this device',
                  active: activeTab === 'sessions',
                  onClick: () => handleTabChange('sessions'),
                },
              ]}
            />
          }
        />

        {/* Segmented Section Tabs */}
        <div
          role="tablist"
          aria-label="User profile sections"
          className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/90"
        >
          {(
            [
              { id: 'profile', label: 'Profile' },
              { id: 'security', label: 'Security' },
              ...(canManageOwnSignature ? [{ id: 'signature' as const, label: 'Signature' }] : []),
              {
                id: 'sessions',
                label: loadingSessions ? 'Sessions' : `Sessions (${activeSessions.length})`,
              },
            ] as const
          ).map((tab) => {
            const active = effectiveTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleTabChange(tab.id)}
                className={`px-4 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22] ${
                  active
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Tab: Digital Signature */}
        {effectiveTab === 'signature' && canManageOwnSignature && <SignatureStudio />}

        {/* Tab 1: Profile */}
        {activeTab === 'profile' && (
          <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 divide-y divide-slate-200/80 dark:divide-slate-800">
            {/* Personal Identity */}
            <section className="p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10">
              <div className="lg:col-span-4 space-y-1.5">
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Personal identity
                </h3>
                <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed max-w-sm">
                  Your name and photo apply across every organization, school, and branch linked to your account.
                </p>
              </div>

              <div className="lg:col-span-8 space-y-6">
                <div className="flex flex-wrap items-center gap-4 pb-6 border-b border-slate-100 dark:border-slate-800">
                  <UserAvatar
                    avatarUrl={user?.avatarUrl}
                    fullName={fullName || user?.fullName}
                    email={user?.email}
                    sizeClass="w-16 h-16"
                    textClass="text-lg"
                    roundedClass="rounded-full"
                  />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={avatarBusy}
                        onClick={() => avatarInputRef.current?.click()}
                        className="h-9 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                      >
                        {avatarBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span>{user?.avatarUrl ? 'Change photo' : 'Upload photo'}</span>
                      </button>
                      {user?.avatarUrl && (
                        <button
                          type="button"
                          disabled={avatarBusy}
                          onClick={() => void handleAvatarRemove()}
                          className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 inline-flex items-center gap-1.5 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-red-500"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      PNG, JPG, or WebP up to 2 MB. Leave empty to display your initials.
                    </p>
                    {avatarError && (
                      <p className="text-xs text-red-600 dark:text-red-400">{avatarError}</p>
                    )}
                  </div>
                </div>

                <form onSubmit={handleSaveProfile} noValidate className="space-y-4 max-w-xl">
                  <div>
                    <FormFieldLabel htmlFor="profile-name" label="Full name" required />
                    <input
                      id="profile-name"
                      type="text"
                      required
                      aria-required="true"
                      aria-invalid={profileFieldError ? true : undefined}
                      minLength={2}
                      maxLength={120}
                      value={fullName}
                      onChange={(e) => {
                        setFullName(e.target.value);
                        if (profileFieldError) setProfileFieldError(null);
                      }}
                      className={fieldClass(
                        'w-full h-10 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22] transition-colors',
                        profileFieldError
                      )}
                    />
                    <FieldError message={profileFieldError} />
                  </div>
                  <div className="flex items-center gap-3 pt-1">
                    <button
                      type="submit"
                      disabled={saving}
                      className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22]"
                    >
                      {saving ? 'Saving…' : 'Save changes'}
                    </button>
                    {profileDirty && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => setFullName(user?.fullName ?? '')}
                        className="h-9 px-3 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </form>
              </div>
            </section>

            {/* Account Identifiers & Metadata */}
            <section className="p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10">
              <div className="lg:col-span-4 space-y-1.5">
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Account identifiers
                </h3>
                <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed max-w-sm">
                  Reference details used for sign-in, permissions, and audit history.
                </p>
              </div>

              <dl className="lg:col-span-8 divide-y divide-slate-100 dark:divide-slate-800 max-w-2xl">
                <div className="py-3.5 first:pt-0 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Email address
                    </dt>
                    <dd className="mt-1 flex items-center gap-2 text-sm text-slate-900 dark:text-slate-100 min-w-0">
                      <span className="truncate">{user?.email ?? '—'}</span>
                      {user?.emailVerified && (
                        <VerifiedBadgeIcon
                          label="Verified email address"
                          verifiedAt={user.emailVerifiedAt}
                          className="w-4 h-4 shrink-0"
                        />
                      )}
                    </dd>
                  </div>
                  {user?.email && (
                    <CopyInlineButton
                      value={user.email}
                      ariaLabel="Copy email address"
                    />
                  )}
                </div>

                <div className="py-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Account ID
                    </dt>
                    <dd className="mt-1 font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums break-all">
                      {user?.id ?? '—'}
                    </dd>
                  </div>
                  {user?.id && (
                    <CopyInlineButton value={user.id} ariaLabel="Copy account ID" />
                  )}
                </div>

                <div className="py-3.5 grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Active role
                    </dt>
                    <dd className="mt-1 text-sm text-slate-900 dark:text-slate-100">
                      {activeRoleLabel}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Workspace scope
                    </dt>
                    <dd className="mt-1 text-sm text-slate-900 dark:text-slate-100 truncate">
                      {workspaceScopeLabel}
                    </dd>
                  </div>
                </div>

                <div className="py-3.5 last:pb-0 grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Created
                    </dt>
                    <dd className="mt-1 font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums">
                      {formatEatTimestamp(user?.createdAt)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Last updated
                    </dt>
                    <dd className="mt-1 font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums">
                      {formatEatTimestamp(user?.updatedAt)}
                    </dd>
                  </div>
                </div>
              </dl>
            </section>

            {/* Workspace Access & Roles */}
            <section className="p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10">
              <div className="lg:col-span-4 space-y-1.5">
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Workspace access &amp; roles
                </h3>
                <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed max-w-sm">
                  Organizations, schools, and branches currently authorized for your account. Switch directly to change your working context.
                </p>
              </div>

              <div className="lg:col-span-8 max-w-2xl">
                {contexts.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 px-5 py-6 text-sm text-slate-500 dark:text-slate-400">
                    {user?.isPlatformAdmin
                      ? 'Your account operates with platform-wide administrative scope across all organizations and schools.'
                      : 'No organization or school workspace has been assigned to your account yet.'}
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200/80 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                    {contexts.map((ctx) => {
                      const isCurrent = activeContext?.key === ctx.key;
                      const primaryTitle =
                        ctx.scope === 'ORGANIZATION'
                          ? ctx.organizationName
                          : ctx.schoolName ?? ctx.organizationName;
                      const ScopeIcon =
                        ctx.scope === 'ORGANIZATION'
                          ? Landmark
                          : ctx.scope === 'SCHOOL'
                            ? Building2
                            : GitBranch;
                      const metaParts = [
                        scopeLabel(ctx.scope),
                        ctx.scope !== 'ORGANIZATION' ? ctx.organizationName : null,
                        ctx.scope === 'CAMPUS' && ctx.campusName ? ctx.campusName : null,
                      ].filter(Boolean);
                      const roleText = ctx.roleKeys.map(humanizeRoleKey).join(' · ') || 'Member';

                      return (
                        <div
                          key={ctx.key}
                          className={`px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 ${
                            isCurrent
                              ? 'bg-emerald-50/40 dark:bg-emerald-950/20'
                              : 'bg-white dark:bg-slate-900'
                          }`}
                        >
                          <div className="flex items-start gap-3 min-w-0">
                            <span className="mt-0.5 inline-flex items-center justify-center w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                              <ScopeIcon className="w-4 h-4" aria-hidden="true" />
                            </span>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 min-w-0">
                                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                  {primaryTitle}
                                </p>
                                {isCurrent && (
                                  <span className="text-[11px] font-semibold text-[#1B6E1B] dark:text-[#4ade80] whitespace-nowrap">
                                    Active
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                {metaParts.join(' · ')}
                              </p>
                              <p className="text-xs text-slate-700 dark:text-slate-300 mt-1">
                                {roleText}
                              </p>
                            </div>
                          </div>

                          {!isCurrent && (
                            <button
                              type="button"
                              disabled={switchingKey === ctx.key}
                              onClick={() => void handleSwitchContext(ctx)}
                              className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
                            >
                              {switchingKey === ctx.key && (
                                <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                              )}
                              <span>Switch</span>
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
          </div>
        )}

        {/* Tab 2: Security */}
        {activeTab === 'security' && (
          <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 divide-y divide-slate-200/80 dark:divide-slate-800">
            {/* Password Management */}
            <section className="p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10">
              <div className="lg:col-span-4 space-y-1.5">
                <div className="flex items-center gap-2 text-slate-900 dark:text-slate-100">
                  <KeyRound className="w-4 h-4 text-[#1B6E1B] dark:text-[#4ade80]" aria-hidden="true" />
                  <h3 className="font-display text-base font-semibold">Password</h3>
                </div>
                <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed max-w-sm">
                  Use a strong, unique password with at least 10 characters combining uppercase, lowercase, and numbers.
                </p>
              </div>

              <form onSubmit={handleChangePassword} noValidate className="lg:col-span-8 space-y-4 max-w-xl">
                {pwError && (
                  <p role="alert" className="px-3.5 py-2.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/70 text-xs text-red-700 dark:text-red-300">
                    {pwError}
                  </p>
                )}

                <div>
                  <FormFieldLabel htmlFor="acct-pw-current" label="Current password" required />
                  <div className="relative">
                    <input
                      id="acct-pw-current"
                      type={showCurrentPw ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                      aria-required="true"
                      aria-invalid={pwFieldErrors.currentPassword ? true : undefined}
                      value={currentPassword}
                      onChange={(e) => {
                        setCurrentPassword(e.target.value);
                        setPwFieldErrors((prev) => clearFieldError(prev, 'currentPassword'));
                        setPwError(null);
                      }}
                      placeholder="Enter current password"
                      className={fieldClass(
                        'w-full h-10 pl-3.5 pr-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]',
                        pwFieldErrors.currentPassword
                      )}
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentPw((v) => !v)}
                      aria-label={showCurrentPw ? 'Hide current password' : 'Show current password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      {showCurrentPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <FieldError message={pwFieldErrors.currentPassword} />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <FormFieldLabel htmlFor="acct-pw-new" label="New password" required />
                    <div className="relative">
                      <input
                        id="acct-pw-new"
                        type={showNewPw ? 'text' : 'password'}
                        autoComplete="new-password"
                        required
                        aria-required="true"
                        aria-invalid={pwFieldErrors.newPassword || (!pwDiffers && newPassword.length > 0) ? true : undefined}
                        value={newPassword}
                        onChange={(e) => {
                          setNewPassword(e.target.value);
                          setPwFieldErrors((prev) => clearFieldError(prev, 'newPassword'));
                          setPwError(null);
                        }}
                        placeholder="Create new password"
                        className={fieldClass(
                          'w-full h-10 pl-3.5 pr-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]',
                          pwFieldErrors.newPassword || (!pwDiffers && newPassword.length > 0 ? 'x' : undefined)
                        )}
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPw((v) => !v)}
                        aria-label={showNewPw ? 'Hide new password' : 'Show new password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                      >
                        {showNewPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    <FieldError
                      message={
                        pwFieldErrors.newPassword ??
                        (!pwDiffers && newPassword.length > 0
                          ? 'New password must be different from your current password.'
                          : null)
                      }
                    />
                  </div>

                  <div>
                    <FormFieldLabel htmlFor="acct-pw-confirm" label="Confirm new password" required />
                    <div className="relative">
                      <input
                        id="acct-pw-confirm"
                        type={showConfirmPw ? 'text' : 'password'}
                        autoComplete="new-password"
                        required
                        aria-required="true"
                        aria-invalid={pwFieldErrors.confirmPassword || (confirmPassword.length > 0 && !pwMatches) ? true : undefined}
                        value={confirmPassword}
                        onChange={(e) => {
                          setConfirmPassword(e.target.value);
                          setPwFieldErrors((prev) => clearFieldError(prev, 'confirmPassword'));
                          setPwError(null);
                        }}
                        placeholder="Re-enter new password"
                        className={fieldClass(
                          'w-full h-10 pl-3.5 pr-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]',
                          pwFieldErrors.confirmPassword || (confirmPassword.length > 0 && !pwMatches ? 'x' : undefined)
                        )}
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPw((v) => !v)}
                        aria-label={showConfirmPw ? 'Hide confirmed password' : 'Show confirmed password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                      >
                        {showConfirmPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    <FieldError
                      message={
                        pwFieldErrors.confirmPassword ??
                        (confirmPassword.length > 0 && !pwMatches
                          ? 'New password and confirmation do not match.'
                          : null)
                      }
                    />
                  </div>
                </div>

                {/* Live requirement checklist */}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-0.5">
                  {passwordRules.map((rule) => (
                    <span
                      key={rule.id}
                      className={`inline-flex items-center gap-1.5 text-xs transition-colors ${
                        rule.met
                          ? 'text-[#1B6E1B] dark:text-[#4ade80] font-medium'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      <Check
                        className={`w-3.5 h-3.5 shrink-0 ${rule.met ? 'opacity-100' : 'opacity-30'}`}
                        aria-hidden="true"
                      />
                      <span>{rule.label}</span>
                    </span>
                  ))}
                </div>

                <div className="pt-1">
                  <button
                    type="submit"
                    disabled={pwBusy}
                    className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22]"
                  >
                    {pwBusy ? 'Updating password…' : 'Update password'}
                  </button>
                </div>
              </form>
            </section>

            {/* Two-Factor Authentication */}
            <section className="p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10">
              <div className="lg:col-span-4 space-y-1.5">
                <div className="flex items-center gap-2 text-slate-900 dark:text-slate-100">
                  <ShieldCheck className="w-4 h-4 text-[#1B6E1B] dark:text-[#4ade80]" aria-hidden="true" />
                  <h3 className="font-display text-base font-semibold">
                    Two-factor authentication
                  </h3>
                </div>
                <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed max-w-sm">
                  Add a second verification step at sign-in using an authenticator app or a 6-digit email code.
                </p>
                <p
                  className={`pt-1 text-xs font-semibold inline-flex items-center gap-1.5 ${
                    user?.twoFactorEnabled
                      ? 'text-[#1B6E1B] dark:text-[#4ade80]'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <span>
                    {user?.twoFactorEnabled
                      ? user.twoFactorMethod === 'EMAIL_OTP'
                        ? 'Status: Enabled · Email OTP'
                        : 'Status: Enabled · Authenticator app'
                      : 'Status: Not enabled'}
                  </span>
                </p>
              </div>

              <div className="lg:col-span-8 space-y-5 max-w-2xl">
                {!user?.twoFactorEnabled && !selectedMethod && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <button
                      type="button"
                      disabled={twoFactorBusy}
                      onClick={handleStartTotp2FA}
                      className="p-5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-[#228B22] dark:hover:border-[#4ade80] hover:bg-slate-50/70 dark:hover:bg-slate-800/40 text-left transition-colors disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                    >
                      <div className="w-9 h-9 rounded-lg bg-[#228B22]/10 text-[#1B6E1B] dark:text-[#4ade80] flex items-center justify-center">
                        <QrCode className="w-4 h-4" aria-hidden="true" />
                      </div>
                      <p className="mt-3.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Authenticator app
                      </p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        Scan a QR code with Google Authenticator, Authy, 1Password, or Microsoft Authenticator.
                      </p>
                    </button>

                    <button
                      type="button"
                      disabled={twoFactorBusy}
                      onClick={() => void handleSendEmailOtp2FA(false)}
                      className="p-5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-[#228B22] dark:hover:border-[#4ade80] hover:bg-slate-50/70 dark:hover:bg-slate-800/40 text-left transition-colors disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-[#228B22]"
                    >
                      <div className="w-9 h-9 rounded-lg bg-[#228B22]/10 text-[#1B6E1B] dark:text-[#4ade80] flex items-center justify-center">
                        <Mail className="w-4 h-4" aria-hidden="true" />
                      </div>
                      <p className="mt-3.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Email verification code
                      </p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed break-all">
                        Receive a 6-digit code at {user?.email ?? 'your registered email'}.
                      </p>
                    </button>
                  </div>
                )}

                {selectedMethod === 'TOTP' && enrollData && (
                  <div className="space-y-5">
                    <div>
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                        1. Scan this QR code with your authenticator app
                      </p>
                      <div className="mt-4 flex flex-col sm:flex-row items-center sm:items-start gap-5">
                        <div className="w-[172px] h-[172px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white p-2 flex items-center justify-center shrink-0">
                          {qrDataUrl ? (
                            <img
                              src={qrDataUrl}
                              alt={`QR code for setting up two-factor authentication for ${user?.email ?? 'your account'}`}
                              className="w-full h-full object-contain"
                            />
                          ) : qrError ? (
                            <p className="text-[11px] text-center text-red-600 px-2">{qrError}</p>
                          ) : (
                            <Loader2 className="w-6 h-6 animate-spin text-slate-400" aria-hidden="true" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1 space-y-2.5 text-center sm:text-left">
                          <div>
                            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {enrollData.issuer}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                              {user?.email}
                            </p>
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                            Generated locally in your browser — your secret key is never sent to any third-party service.
                          </p>
                          <button
                            type="button"
                            disabled={twoFactorBusy}
                            onClick={() => void handleSendEmailOtp2FA(false)}
                            className="text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline whitespace-nowrap"
                          >
                            Use email OTP instead
                          </button>
                        </div>
                      </div>
                    </div>

                    <form onSubmit={handleVerify2FA} noValidate className="space-y-3 max-w-sm">
                      <div>
                        <FormFieldLabel
                          htmlFor="twofa-verify-code"
                          label="2. Enter the 6-digit code from your app"
                          required
                        />
                        <input
                          id="twofa-verify-code"
                          type="text"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          required
                          aria-required="true"
                          aria-invalid={twoFaFieldErrors.verifyCode ? true : undefined}
                          maxLength={6}
                          value={verifyCode}
                          onChange={(e) => {
                            setVerifyCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                            setTwoFaFieldErrors((prev) => clearFieldError(prev, 'verifyCode'));
                          }}
                          placeholder="123456"
                          className={fieldClass(
                            'w-full h-10 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono tabular-nums tracking-widest focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]',
                            twoFaFieldErrors.verifyCode
                          )}
                        />
                        <FieldError message={twoFaFieldErrors.verifyCode} />
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="submit"
                          disabled={twoFactorBusy || verifyCode.length !== 6}
                          className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-50 whitespace-nowrap shrink-0"
                        >
                          {twoFactorBusy ? 'Verifying…' : 'Verify and enable'}
                        </button>
                        <button
                          type="button"
                          onClick={handleResetTwoFactorSetup}
                          className="h-9 px-3 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap shrink-0"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  </div>
                )}

                {selectedMethod === 'EMAIL_OTP' && emailOtpState && (
                  <div className="space-y-5">
                    <div className="space-y-2">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                        1. Check your registered email
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        We sent a 6-digit verification code to{' '}
                        <span className="font-medium text-slate-900 dark:text-slate-100">
                          {emailOtpState.email}
                        </span>
                        . It expires in {emailOtpState.expiresInMinutes} minutes.
                      </p>
                      {emailOtpState.previewOtp && (
                        <p className="px-3.5 py-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200">
                          Email delivery is not configured in this preview. Use code{' '}
                          <span className="font-mono font-semibold tracking-widest">
                            {emailOtpState.previewOtp}
                          </span>
                          .
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-4 pt-1">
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

                    <form onSubmit={handleVerify2FA} noValidate className="space-y-3 max-w-sm">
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
                          aria-invalid={twoFaFieldErrors.verifyCode ? true : undefined}
                          maxLength={6}
                          value={verifyCode}
                          onChange={(e) => {
                            setVerifyCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                            setTwoFaFieldErrors((prev) => clearFieldError(prev, 'verifyCode'));
                          }}
                          placeholder="123456"
                          className={fieldClass(
                            'w-full h-10 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono tabular-nums tracking-widest focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]',
                            twoFaFieldErrors.verifyCode
                          )}
                        />
                        <FieldError message={twoFaFieldErrors.verifyCode} />
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="submit"
                          disabled={twoFactorBusy || verifyCode.length !== 6}
                          className="h-9 px-4 text-xs font-semibold rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white disabled:opacity-50 whitespace-nowrap shrink-0"
                        >
                          {twoFactorBusy ? 'Verifying…' : 'Verify and enable'}
                        </button>
                        <button
                          type="button"
                          onClick={handleResetTwoFactorSetup}
                          className="h-9 px-3 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap shrink-0"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  </div>
                )}

                {recoveryCodes && (
                  <div className="space-y-3 pt-4 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          Save your one-time recovery codes
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          Store these safely now — each code works once and they will not be shown again.
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <CopyInlineButton
                          value={recoveryCodes.join('\n')}
                          ariaLabel="Copy all recovery codes"
                          onCopied={() => notify('success', 'Recovery codes copied.')}
                        />
                        <button
                          type="button"
                          onClick={handleDownloadRecoveryCodes}
                          className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300 transition-colors whitespace-nowrap shrink-0"
                        >
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Download</span>
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-xs text-slate-800 dark:text-slate-200 tabular-nums">
                      {recoveryCodes.map((code) => (
                        <span key={code}>{code}</span>
                      ))}
                    </div>
                  </div>
                )}

                {user?.twoFactorEnabled && (
                  <form onSubmit={handleDisable2FA} noValidate className="space-y-3 max-w-md">
                    <FormFieldLabel
                      htmlFor="twofa-disable-pwd"
                      label="Confirm your current password to turn off 2FA"
                      required
                    />
                    <div className="flex flex-col sm:flex-row gap-2.5">
                      <div className="relative flex-1">
                        <input
                          id="twofa-disable-pwd"
                          type={showDisablePw ? 'text' : 'password'}
                          required
                          aria-required="true"
                          aria-invalid={twoFaFieldErrors.disablePassword ? true : undefined}
                          value={disablePassword}
                          onChange={(e) => {
                            setDisablePassword(e.target.value);
                            setTwoFaFieldErrors((prev) => clearFieldError(prev, 'disablePassword'));
                          }}
                          placeholder="Current password"
                          className={fieldClass(
                            'w-full h-10 pl-3.5 pr-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-[#228B22]/35 focus:border-[#228B22]',
                            twoFaFieldErrors.disablePassword
                          )}
                        />
                        <button
                          type="button"
                          onClick={() => setShowDisablePw((v) => !v)}
                          aria-label={showDisablePw ? 'Hide password' : 'Show password'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                        >
                          {showDisablePw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                      <button
                        type="submit"
                        disabled={twoFactorBusy}
                        className="h-10 px-4 rounded-lg border border-red-300 dark:border-red-800 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 text-xs font-semibold whitespace-nowrap shrink-0 disabled:opacity-50 transition-colors"
                      >
                        Disable 2FA
                      </button>
                    </div>
                    <FieldError message={twoFaFieldErrors.disablePassword} />
                  </form>
                )}
              </div>
            </section>
          </div>
        )}

        {/* Tab 3: Sessions */}
        {activeTab === 'sessions' && (
          <DataTable
            title="Signed-in devices"
            description="Review every browser or device that has signed in to your account and revoke unfamiliar sessions."
            countLabel="sessions"
            totalUnfilteredCount={sessions.length}
            loading={loadingSessions}
            refreshing={refreshingSessions}
            refreshingLabel="Refreshing sessions…"
            onRefresh={() => loadSessions('refresh')}
            rows={filteredSessions}
            rowKey={(s) => s.id}
            defaultSortKey="created"
            defaultSortDirection="desc"
            emptyTitle={
              sessionFilter === 'ALL'
                ? 'No sessions found'
                : `No ${sessionFilter.toLowerCase()} sessions`
            }
            emptyDescription={
              sessionFilter === 'ALL'
                ? 'Active sign-ins across your browsers and devices will appear here.'
                : 'Switch the filter above to inspect other session states.'
            }
            toolbar={
              <div
                role="tablist"
                aria-label="Filter sessions by state"
                className="inline-flex items-center gap-0.5 p-1 rounded-lg bg-slate-100 dark:bg-slate-800"
              >
                {(
                  [
                    { value: 'ALL' as SessionFilter, label: 'All' },
                    { value: 'ACTIVE' as SessionFilter, label: 'Active' },
                    { value: 'REVOKED' as SessionFilter, label: 'Revoked' },
                  ] as const
                ).map((opt) => {
                  const active = sessionFilter === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setSessionFilter(opt.value)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            }
            actions={
              otherActiveSessions.length > 0 ? (
                <button
                  type="button"
                  onClick={() =>
                    setRevokeConfirm({ kind: 'all-others', count: otherActiveSessions.length })
                  }
                  className="h-9 px-3.5 rounded-lg border border-red-200 dark:border-red-900/70 bg-white dark:bg-slate-900 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors whitespace-nowrap shrink-0"
                >
                  Revoke other sessions ({otherActiveSessions.length})
                </button>
              ) : undefined
            }
            columns={[
              {
                key: 'device',
                header: 'Device & Browser',
                render: (s) => {
                  const parsed = parseUserAgent(s.userAgent);
                  const DeviceIcon = parsed.device === 'mobile' ? Smartphone : Monitor;
                  return (
                    <div
                      className="flex items-center gap-2.5 min-w-[180px]"
                      title={s.userAgent ?? undefined}
                    >
                      <DeviceIcon
                        className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0"
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate leading-tight">
                          {parsed.label}
                          {s.isCurrent && (
                            <span className="ml-1.5 font-normal text-[#1B6E1B] dark:text-[#4ade80]">
                              · This device
                            </span>
                          )}
                        </p>
                        <p className="font-mono text-[11px] text-slate-400 dark:text-slate-500 tabular-nums leading-tight mt-0.5">
                          {s.ip ?? 'Internal'}
                        </p>
                      </div>
                    </div>
                  );
                },
              },
              {
                key: 'created',
                header: 'Signed in',
                sortable: true,
                sortValue: (s) => new Date(s.createdAt).getTime(),
                render: (s) => (
                  <div className="whitespace-nowrap">
                    <p className="font-mono text-xs text-slate-800 dark:text-slate-200 tabular-nums leading-tight">
                      {formatEatTimestamp(s.createdAt)}
                    </p>
                    <p className="text-[11px] text-slate-400 dark:text-slate-500 leading-tight mt-0.5">
                      {formatRelativeTime(s.createdAt)}
                    </p>
                  </div>
                ),
              },
              {
                key: 'expires',
                header: 'Expires / Revoked',
                render: (s) => (
                  <span className="font-mono text-xs text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">
                    {s.revokedAt ? `Revoked ${formatShortDate(s.revokedAt)}` : formatShortDate(s.expiresAt)}
                  </span>
                ),
              },
              {
                key: 'status',
                header: 'State',
                render: (s) =>
                  s.revokedAt ? (
                    <span className="text-xs text-slate-400 dark:text-slate-500 whitespace-nowrap">
                      Revoked
                    </span>
                  ) : s.isCurrent ? (
                    <span className="text-xs font-semibold text-[#1B6E1B] dark:text-[#4ade80] whitespace-nowrap">
                      Current
                    </span>
                  ) : (
                    <span className="text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      Active
                    </span>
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
                      onClick={() => setRevokeConfirm({ kind: 'single', session: s })}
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
        )}
      </div>

      <ConfirmDialog
        open={Boolean(revokeConfirm)}
        title={
          revokeConfirm?.kind === 'all-others'
            ? 'Revoke all other sessions?'
            : 'Revoke this session?'
        }
        description={
          revokeConfirm?.kind === 'all-others'
            ? `This will immediately sign out ${revokeConfirm.count} other active device${revokeConfirm.count === 1 ? '' : 's'}. Your current browser session will stay active.`
            : revokeConfirm?.kind === 'single'
              ? `This will sign out ${parseUserAgent(revokeConfirm.session.userAgent).label} (${revokeConfirm.session.ip ?? 'Internal'}) immediately.`
              : ''
        }
        confirmLabel={
          revokeConfirm?.kind === 'all-others' ? 'Revoke all others' : 'Revoke session'
        }
        destructive
        busy={revoking}
        onConfirm={() => void handleConfirmRevoke()}
        onCancel={() => setRevokeConfirm(null)}
      />
    </AppShell>
  );
}
