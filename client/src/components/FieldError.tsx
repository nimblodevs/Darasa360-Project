import React from 'react';
import { AlertCircle } from 'lucide-react';

interface FieldErrorProps {
  id?: string;
  message?: string | null;
  className?: string;
}

export function FieldError({ id, message, className = '' }: FieldErrorProps) {
  if (!message) return null;
  return (
    <p
      id={id}
      role="alert"
      className={`mt-1 text-[11px] font-medium text-red-600 dark:text-red-400 flex items-start gap-1 leading-snug ${className}`}
    >
      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-[1px]" aria-hidden="true" />
      <span>{message}</span>
    </p>
  );
}
