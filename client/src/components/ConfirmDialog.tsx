import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { FormFieldLabel } from './FormFieldLabel.tsx';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  busy?: boolean;
  showReason?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  reasonRequired?: boolean;
  reasonMaxLength?: number;
  onConfirm: (reason?: string) => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  destructive = false,
  busy = false,
  showReason = false,
  reasonLabel = 'Reason',
  reasonPlaceholder = 'Provide a clear reason for this action…',
  reasonRequired = true,
  reasonMaxLength = 500,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!open) {
      setReason('');
      setReasonError(null);
      return;
    }
    setReason('');
    setReasonError(null);
    if (showReason) {
      const id = window.setTimeout(() => {
        textareaRef.current?.focus();
      }, 40);
      return () => window.clearTimeout(id);
    }
  }, [open, title, showReason]);

  if (!open) return null;

  const handleConfirmClick = () => {
    if (!showReason) {
      onConfirm();
      return;
    }
    const trimmed = reason.trim();
    if (reasonRequired && !trimmed) {
      setReasonError('Please enter a reason to continue.');
      textareaRef.current?.focus();
      return;
    }
    onConfirm(trimmed || undefined);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-lg overflow-hidden">
        <div
          className={`px-6 py-4 flex items-center justify-between gap-4 border-b ${
            destructive
              ? 'bg-red-700 dark:bg-red-900/95 border-red-800 dark:border-red-800/80'
              : 'bg-[#1B6E1B] dark:bg-[#143d1d] border-[#165916] dark:border-[#1e5229]'
          }`}
        >
          <h3
            id="confirm-dialog-title"
            className="font-display text-base font-semibold text-white"
          >
            {title}
          </h3>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close dialog"
            className="w-8 h-8 -mr-1 inline-flex items-center justify-center rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition-colors focus-visible:outline-2 focus-visible:outline-white shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-6">
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            {description}
          </p>

          {showReason && (
            <div className="mt-4">
              <div className="flex items-center justify-between gap-2">
                <FormFieldLabel
                  htmlFor="confirm-dialog-reason"
                  label={reasonLabel}
                  required={reasonRequired}
                  optional={!reasonRequired}
                />
                <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
                  {reason.length}/{reasonMaxLength}
                </span>
              </div>
              <textarea
                ref={textareaRef}
                id="confirm-dialog-reason"
                rows={3}
                maxLength={reasonMaxLength}
                required={reasonRequired}
                aria-required={reasonRequired}
                aria-invalid={Boolean(reasonError)}
                aria-describedby={reasonError ? 'confirm-dialog-reason-error' : undefined}
                value={reason}
                disabled={busy}
                onChange={(e) => {
                  setReason(e.target.value);
                  if (reasonError) setReasonError(null);
                }}
                placeholder={reasonPlaceholder}
                className={`w-full px-3 py-2 text-sm rounded-lg border bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 transition-colors focus:outline-none focus:ring-2 resize-none disabled:opacity-60 ${
                  reasonError
                    ? 'border-red-500 dark:border-red-500 focus:ring-red-500/25 focus:border-red-500'
                    : destructive
                      ? 'border-slate-200 dark:border-slate-700 focus:ring-red-500/25 focus:border-red-500'
                      : 'border-slate-200 dark:border-slate-700 focus:ring-[#228B22]/30 focus:border-[#228B22]'
                }`}
              />
              {reasonError && (
                <p
                  id="confirm-dialog-reason-error"
                  role="alert"
                  className="mt-1.5 text-xs font-medium text-red-600 dark:text-red-400"
                >
                  {reasonError}
                </p>
              )}
              <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                This reason will be recorded in the audit log.
              </p>
            </div>
          )}

          <div className="mt-6 flex items-center justify-end gap-2.5">
            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleConfirmClick}
              className={`px-4 py-2 text-sm font-medium text-white rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
                destructive
                  ? 'bg-red-600 hover:bg-red-700'
                  : 'bg-[#228B22] hover:bg-[#1B6E1B]'
              }`}
            >
              {busy ? 'Processing…' : confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
