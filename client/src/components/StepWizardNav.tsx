import React from 'react';
import { ArrowLeft, ArrowRight, Check } from 'lucide-react';

export interface WizardStepItem {
  id: number;
  label: string;
  description?: string;
  optional?: boolean;
  complete?: boolean;
}

interface StepWizardNavProps {
  ariaLabel: string;
  steps: WizardStepItem[];
  currentStep: number;
  maxReachedStep: number;
  disabled?: boolean;
  onSelectStep: (stepId: number) => void;
}

export function StepWizardNav({
  ariaLabel,
  steps,
  currentStep,
  maxReachedStep,
  disabled = false,
  onSelectStep,
}: StepWizardNavProps) {
  const total = steps.length;
  const currentIndex = Math.max(
    0,
    steps.findIndex((s) => s.id === currentStep)
  );
  const progressPercent = total > 1 ? Math.round(((currentIndex + 1) / total) * 100) : 100;

  return (
    <div className="space-y-2">
      <nav
        aria-label={ariaLabel}
        className="flex items-center gap-6 border-b border-slate-200 dark:border-slate-800 text-xs overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {steps.map((item, idx) => {
          const isCurrent = item.id === currentStep;
          const isCompleted = Boolean(item.complete) && !isCurrent && item.id < currentStep;
          const isDone = Boolean(item.complete) && !isCurrent;
          const isReachable = !disabled && (item.id <= maxReachedStep || item.id <= currentStep + 1);

          return (
            <button
              key={item.id}
              type="button"
              aria-current={isCurrent ? 'step' : undefined}
              disabled={disabled}
              onClick={() => onSelectStep(item.id)}
              className={`relative flex items-center gap-2 pb-3 pt-1 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22] disabled:opacity-60 after:absolute after:bottom-0 after:inset-x-0 after:h-[2px] after:transition-colors ${
                isCurrent
                  ? 'after:bg-[#228B22] text-slate-900 dark:text-slate-100 font-semibold'
                  : isCompleted || isReachable
                    ? 'after:bg-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    : 'after:bg-transparent text-slate-400 dark:text-slate-600'
              }`}
            >
              <span
                className={`w-5 h-5 rounded-full inline-flex items-center justify-center font-mono text-[11px] tabular-nums transition-colors ${
                  isDone && item.id < currentStep
                    ? 'bg-[#228B22] text-white'
                    : isCurrent
                      ? 'bg-[#228B22]/15 text-[#1B6E1B] dark:text-[#4ade80] font-semibold'
                      : isDone
                        ? 'bg-[#228B22]/15 text-[#1B6E1B] dark:text-[#4ade80]'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                }`}
              >
                {isDone && item.id < currentStep ? (
                  <Check className="w-3 h-3 stroke-[2.5]" />
                ) : (
                  idx + 1
                )}
              </span>
              <span>{item.label}</span>
              {item.optional && (
                <span className="text-[11px] font-normal text-slate-400 dark:text-slate-500">
                  Optional
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="flex items-center justify-between gap-4 text-[11px] text-slate-500 dark:text-slate-400">
        <span className="tabular-nums">
          Step {currentIndex + 1} of {total}
          <span aria-hidden="true" className="mx-1.5 text-slate-300 dark:text-slate-700">
            ·
          </span>
          <span className="text-slate-700 dark:text-slate-300 font-medium">
            {steps[currentIndex]?.label}
          </span>
        </span>
        <div
          className="hidden sm:block w-36 h-1 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"
          aria-hidden="true"
        >
          <div
            className="h-full bg-[#228B22] rounded-full transition-transform duration-200 origin-left"
            style={{ transform: `scaleX(${progressPercent / 100})` }}
          />
        </div>
      </div>
    </div>
  );
}

interface StepWizardFooterProps {
  currentStep: number;
  totalSteps: number;
  isFirstStep: boolean;
  isLastStep: boolean;
  nextLabel?: string;
  submitLabel: string;
  submittingLabel: string;
  submitting?: boolean;
  submitDisabled?: boolean;
  onBack: () => void;
  onNext: () => void;
  onCancel: () => void;
  helperText?: string;
}

export function StepWizardFooter({
  currentStep,
  totalSteps,
  isFirstStep,
  isLastStep,
  nextLabel,
  submitLabel,
  submittingLabel,
  submitting = false,
  submitDisabled = false,
  onBack,
  onNext,
  onCancel,
  helperText,
}: StepWizardFooterProps) {
  return (
    <div className="px-6 py-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2">
        {isFirstStep ? (
          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            className="h-10 px-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-55 transition-colors whitespace-nowrap shrink-0"
          >
            Cancel
          </button>
        ) : (
          <button
            type="button"
            onClick={onBack}
            disabled={submitting}
            className="h-10 px-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-55 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back</span>
          </button>
        )}
        {helperText && (
          <span className="hidden md:inline text-[11px] text-slate-500 dark:text-slate-400 pl-2">
            {helperText}
          </span>
        )}
      </div>

      <div className="flex items-center gap-3">
        <span className="text-[11px] text-slate-400 dark:text-slate-500 font-mono tabular-nums hidden sm:inline">
          {currentStep} / {totalSteps}
        </span>
        {isLastStep ? (
          <button
            type="submit"
            disabled={submitting || submitDisabled}
            className="h-10 px-5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold disabled:opacity-55 disabled:cursor-not-allowed transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <span>{submitting ? submittingLabel : submitLabel}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onNext}
            disabled={submitting}
            className="h-10 px-5 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold disabled:opacity-55 disabled:cursor-not-allowed transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <span>{nextLabel ?? 'Continue'}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}
