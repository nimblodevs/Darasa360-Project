import { BadgeCheck, Loader2 } from 'lucide-react';
import { FormFieldLabel } from './FormFieldLabel.tsx';

export interface VerifiedContactFieldProps {
  id: string;
  label: string;
  type: 'email' | 'tel';
  value: string;
  placeholder: string;
  maxLength: number;
  required?: boolean;
  showVerify?: boolean;
  canVerify: boolean;
  verified: boolean;
  otpSent: boolean;
  otp: string;
  otpSending: boolean;
  otpVerifying: boolean;
  otpError: string | null;
  otpPreview: string | null;
  previewHint: string;
  cooldownRemaining: number;
  checking?: boolean;
  availabilityError?: string | null;
  fieldError?: string;
  disabled?: boolean;
  inputDisabled?: boolean;
  inputClassName?: string;
  otpPanelClassName?: string;
  otpAriaLabel: string;
  verifiedLabel: string;
  onChange: (value: string) => void;
  onSendOtp: () => void;
  onOtpChange: (value: string) => void;
  onConfirmOtp: () => void;
}

const BASE_INPUT =
  'w-full h-10 px-3 rounded-lg border bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 transition-colors disabled:bg-slate-50 dark:disabled:bg-slate-900/70 disabled:text-slate-600 dark:disabled:text-slate-300 disabled:border-slate-200 dark:disabled:border-slate-800 disabled:cursor-not-allowed';
const NORMAL_INPUT =
  'border-slate-300 dark:border-slate-700 focus:border-[#228B22] focus:ring-[#228B22]/25';
const ERROR_INPUT =
  'border-red-400 dark:border-red-600 focus:border-red-500 focus:ring-red-500/20';

export function VerifiedContactField({
  id,
  label,
  type,
  value,
  placeholder,
  maxLength,
  required = true,
  showVerify = true,
  canVerify,
  verified,
  otpSent,
  otp,
  otpSending,
  otpVerifying,
  otpError,
  otpPreview,
  previewHint,
  cooldownRemaining,
  checking = false,
  availabilityError = null,
  fieldError,
  disabled = false,
  inputDisabled = false,
  inputClassName = '',
  otpPanelClassName = '',
  otpAriaLabel,
  verifiedLabel,
  onChange,
  onSendOtp,
  onOtpChange,
  onConfirmOtp,
}: VerifiedContactFieldProps) {
  const effectiveError = availabilityError || fieldError;
  const showVerifiedIcon = verified && !availabilityError;

  return (
    <div>
      <FormFieldLabel htmlFor={id} label={label} required={required} />
      <div className="flex items-stretch gap-2">
        <input
          id={id}
          type={type}
          required={required}
          aria-required={required}
          disabled={inputDisabled}
          maxLength={maxLength}
          aria-invalid={Boolean(effectiveError)}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className={`flex-1 min-w-0 ${BASE_INPUT} ${inputClassName} ${
            showVerifiedIcon
              ? 'border-[#228B22]/60 focus:border-[#228B22] focus:ring-[#228B22]/25'
              : effectiveError
                ? ERROR_INPUT
                : NORMAL_INPUT
          }`}
        />
        {showVerifiedIcon ? (
          <span
            role="img"
            aria-label={verifiedLabel}
            title={verifiedLabel}
            className="w-10 h-10 inline-flex items-center justify-center text-[#228B22] dark:text-[#4ade80] shrink-0"
          >
            <BadgeCheck className="w-5 h-5" aria-hidden="true" />
          </span>
        ) : showVerify ? (
          <button
            type="button"
            disabled={!canVerify || otpSending || checking || Boolean(availabilityError) || disabled}
            onClick={onSendOtp}
            className="h-10 px-3.5 rounded-lg border border-[#228B22]/45 text-xs font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:bg-[#228B22]/[0.06] disabled:opacity-50 disabled:cursor-not-allowed transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#228B22]"
          >
            {otpSending || checking ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>{checking ? 'Checking…' : 'Sending…'}</span>
              </>
            ) : (
              <span>{otpSent ? 'Resend' : 'Verify'}</span>
            )}
          </button>
        ) : null}
      </div>

      {showVerify && otpSent && !showVerifiedIcon && !availabilityError && (
        <div
          className={`mt-2 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-2.5 ${otpPanelClassName}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-slate-600 dark:text-slate-400">
              Enter the 6-digit OTP sent to{' '}
              <span className="font-medium text-slate-900 dark:text-slate-100">
                {value.trim()}
              </span>
            </p>
            <button
              type="button"
              disabled={cooldownRemaining > 0 || otpSending || disabled}
              onClick={onSendOtp}
              className="text-[11px] font-medium text-[#1B6E1B] dark:text-[#4ade80] hover:underline disabled:text-slate-400 disabled:no-underline disabled:cursor-not-allowed whitespace-nowrap"
            >
              {cooldownRemaining > 0 ? `Resend in ${cooldownRemaining}s` : 'Resend code'}
            </button>
          </div>
          {otpPreview && (
            <p className="text-[11px] text-slate-600 dark:text-slate-300">
              {previewHint}{' '}
              <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {otpPreview}
              </span>
            </p>
          )}
          <div className="flex items-stretch gap-2">
            <input
              id={`${id}-otp`}
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={otp}
              onChange={(e) => onOtpChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  onConfirmOtp();
                }
              }}
              placeholder="000000"
              aria-label={otpAriaLabel}
              className="flex-1 min-w-0 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-sm tabular-nums tracking-[0.25em] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 placeholder:tracking-normal focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 focus:border-[#228B22]"
            />
            <button
              type="button"
              disabled={otp.length !== 6 || otpVerifying || disabled}
              onClick={onConfirmOtp}
              className="h-9 px-3.5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              {otpVerifying && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{otpVerifying ? 'Checking…' : 'Confirm'}</span>
            </button>
          </div>
          {otpError && (
            <p className="text-xs text-red-600 dark:text-red-400">{otpError}</p>
          )}
        </div>
      )}

      {effectiveError ? (
        <p className="mt-1 text-xs text-red-600 dark:text-red-400">{effectiveError}</p>
      ) : !otpSent && otpError ? (
        <p className="mt-1 text-xs text-red-600 dark:text-red-400">{otpError}</p>
      ) : null}
    </div>
  );
}
