import React, { useId, useRef, useState } from 'react';
import { Check, Eye, FileText, Loader2, Trash2, Upload } from 'lucide-react';
import {
  DOCUMENT_FORMAT_LABELS,
  formatDocumentSize,
  safeDocumentDataUrl,
  type DocumentPreviewItem,
} from './DocumentPreviewModal.tsx';

export type SupportedDocumentMimeType =
  | 'application/pdf'
  | 'image/png'
  | 'image/jpeg'
  | 'image/webp';

export interface UploadedDocumentFile {
  name: string;
  mimeType: SupportedDocumentMimeType;
  sizeBytes: number;
  dataUrl: string;
}

export interface DocumentTypeOption {
  value: string;
  label: string;
  description?: string;
}

export const DEFAULT_ALLOWED_DOCUMENT_MIME_TYPES: readonly SupportedDocumentMimeType[] = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
];

export const DEFAULT_DOCUMENT_ACCEPT =
  '.pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp';

export const DEFAULT_MAX_DOCUMENT_BYTES = 2 * 1024 * 1024;

const EXTENSION_MIME_MAP: Record<string, SupportedDocumentMimeType> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};

export function normalizeDocumentMimeType(
  file: Pick<File, 'type' | 'name'>
): SupportedDocumentMimeType | null {
  const raw = (file.type || '').trim().toLowerCase();
  if (raw === 'image/jpg') return 'image/jpeg';
  if (
    raw === 'application/pdf' ||
    raw === 'image/png' ||
    raw === 'image/jpeg' ||
    raw === 'image/webp'
  ) {
    return raw;
  }
  const ext = file.name.split('.').pop()?.trim().toLowerCase();
  if (ext && ext in EXTENSION_MIME_MAP) {
    return EXTENSION_MIME_MAP[ext];
  }
  return null;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result.startsWith('data:')) {
        resolve(reader.result);
      } else {
        reject(new Error('Unable to read the selected file.'));
      }
    };
    reader.onerror = () => reject(new Error('Unable to read the selected file.'));
    reader.readAsDataURL(file);
  });
}

function formatAllowedTypesSummary(allowedMimeTypes: readonly string[]): string {
  const labels = Array.from(
    new Set(allowedMimeTypes.map((mime) => DOCUMENT_FORMAT_LABELS[mime] ?? mime.toUpperCase()))
  );
  if (labels.length === 0) return 'supported files';
  if (labels.length === 1) return labels[0];
  if (labels.length === 2) return `${labels[0]} or ${labels[1]}`;
  return `${labels.slice(0, -1).join(', ')}, or ${labels[labels.length - 1]}`;
}

export async function validateAndReadDocumentFile(
  file: File,
  options: {
    allowedMimeTypes?: readonly string[];
    maxSizeBytes?: number;
    fallbackName?: string;
  } = {}
): Promise<UploadedDocumentFile> {
  const allowed = options.allowedMimeTypes ?? DEFAULT_ALLOWED_DOCUMENT_MIME_TYPES;
  const maxBytes = options.maxSizeBytes ?? DEFAULT_MAX_DOCUMENT_BYTES;
  const mime = normalizeDocumentMimeType(file);

  if (!mime || !allowed.includes(mime)) {
    throw new Error(`Only ${formatAllowedTypesSummary(allowed)} files are allowed.`);
  }
  if (file.size <= 0) {
    throw new Error('The selected file is empty.');
  }
  if (file.size > maxBytes) {
    throw new Error(`File must be ${formatDocumentSize(maxBytes)} or smaller.`);
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const safeDataUrl = safeDocumentDataUrl(rawDataUrl);
  if (!safeDataUrl) {
    throw new Error('Unable to verify the selected file format.');
  }

  return {
    name: file.name.trim().slice(0, 160) || options.fallbackName || 'document',
    mimeType: mime,
    sizeBytes: file.size,
    dataUrl: safeDataUrl,
  };
}

export interface DocumentUploaderProps {
  id?: string;
  variant?: 'compact' | 'dropzone' | 'inline';
  typeOptions?: DocumentTypeOption[];
  typeLabel?: string;
  selectedType?: string;
  onTypeChange?: (value: string) => void;
  multiple?: boolean;
  maxFiles?: number;
  currentCount?: number;
  maxSizeBytes?: number;
  allowedMimeTypes?: readonly string[];
  accept?: string;
  disabled?: boolean;
  busy?: boolean;
  error?: string | null;
  showError?: boolean;
  placeholder?: string;
  dropText?: string;
  buttonLabel?: string;
  busyLabel?: string;
  helperText?: string;
  formatBadge?: string;
  onFilesSelected: (
    files: UploadedDocumentFile[],
    meta: { type: string }
  ) => Promise<void> | void;
  onError?: (message: string, file?: File) => void;
  className?: string;
}

export function DocumentUploader({
  id,
  variant = 'compact',
  typeOptions,
  typeLabel = 'Document type',
  selectedType,
  onTypeChange,
  multiple = false,
  maxFiles,
  currentCount = 0,
  maxSizeBytes = DEFAULT_MAX_DOCUMENT_BYTES,
  allowedMimeTypes = DEFAULT_ALLOWED_DOCUMENT_MIME_TYPES,
  accept = DEFAULT_DOCUMENT_ACCEPT,
  disabled = false,
  busy = false,
  error = null,
  showError = true,
  placeholder,
  dropText = 'Drop file here to upload',
  buttonLabel = 'Choose file & upload',
  busyLabel = 'Uploading…',
  helperText,
  formatBadge,
  onFilesSelected,
  onError,
  className = '',
}: DocumentUploaderProps) {
  const autoId = useId();
  const baseId = id ?? `doc-uploader-${autoId}`;
  const selectId = `${baseId}-type`;
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);

  const [internalType, setInternalType] = useState(typeOptions?.[0]?.value ?? 'OTHER');
  const [dragActive, setDragActive] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [internalError, setInternalError] = useState<string | null>(null);

  const activeType = selectedType ?? internalType;
  const remainingSlots =
    typeof maxFiles === 'number' ? Math.max(0, maxFiles - currentCount) : Number.POSITIVE_INFINITY;
  const atLimit = remainingSlots <= 0;
  const isBusy = busy || processing;
  const isDisabled = disabled || isBusy || atLimit;
  const displayedError = error ?? internalError;

  const allowedSummary = formatAllowedTypesSummary(allowedMimeTypes);
  const maxSizeLabel = formatDocumentSize(maxSizeBytes);
  const resolvedBadge = formatBadge ?? `PDF / IMG · ${maxSizeLabel}`;
  const resolvedPlaceholder =
    placeholder ??
    (atLimit
      ? 'Maximum number of documents reached'
      : multiple
        ? 'Drop files here or click to browse'
        : 'Drop file here or click to browse');
  const resolvedHelper =
    helperText ?? `Accepted formats: ${allowedSummary} (max ${maxSizeLabel} per file).`;

  const reportError = (message: string, file?: File) => {
    setInternalError(message);
    onError?.(message, file);
  };

  const handleTypeChange = (value: string) => {
    setInternalError(null);
    if (selectedType === undefined) {
      setInternalType(value);
    }
    onTypeChange?.(value);
  };

  const processFiles = async (fileList: FileList | File[] | null) => {
    if (!fileList || fileList.length === 0 || disabled || isBusy) return;
    setInternalError(null);

    if (atLimit) {
      reportError(`Maximum of ${maxFiles} document${maxFiles === 1 ? '' : 's'} allowed.`);
      return;
    }

    const incoming = Array.from(fileList);
    const limit = multiple ? remainingSlots : 1;
    const selected = incoming.slice(0, limit);

    if (multiple && incoming.length > limit && typeof maxFiles === 'number') {
      reportError(
        `Only ${limit} more document${limit === 1 ? '' : 's'} can be added (limit ${maxFiles}).`
      );
    }

    setProcessing(true);
    try {
      const validFiles: UploadedDocumentFile[] = [];
      for (const file of selected) {
        try {
          const parsed = await validateAndReadDocumentFile(file, {
            allowedMimeTypes,
            maxSizeBytes,
          });
          validFiles.push(parsed);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Unable to read the selected file.';
          reportError(multiple ? `${file.name}: ${msg}` : msg, file);
        }
      }

      if (validFiles.length > 0) {
        await onFilesSelected(validFiles, { type: activeType });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to upload document.';
      reportError(msg);
    } finally {
      setProcessing(false);
    }
  };

  const openFilePicker = () => {
    if (!isDisabled) {
      inputRef.current?.click();
    }
  };

  const handleDragEnter = (e: React.DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (isDisabled) return;
    dragDepthRef.current += 1;
    setDragActive(true);
  };

  const handleDragOver = (e: React.DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDisabled && !dragActive) {
      setDragActive(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setDragActive(false);
    if (isDisabled) return;
    void processFiles(e.dataTransfer.files);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    void processFiles(files);
    e.target.value = '';
  };

  const hasTypeSelect = Boolean(typeOptions && typeOptions.length > 0);

  const fileInput = (
    <input
      ref={inputRef}
      id={baseId}
      type="file"
      multiple={multiple}
      accept={accept}
      disabled={isDisabled}
      className="sr-only"
      onChange={handleInputChange}
    />
  );

  if (variant === 'inline') {
    return (
      <div
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`rounded-xl border border-dashed p-4 transition-colors ${
          dragActive
            ? 'border-[#228B22] bg-[#228B22]/[0.08]'
            : 'border-[#228B22]/40 bg-[#228B22]/[0.03] dark:bg-[#228B22]/[0.08]'
        } ${className}`}
      >
        <div className="flex flex-wrap items-end gap-3">
          {hasTypeSelect && (
            <div className="flex-1 min-w-[200px]">
              <label
                htmlFor={selectId}
                className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1"
              >
                {typeLabel}
              </label>
              <select
                id={selectId}
                value={activeType}
                disabled={isDisabled}
                onChange={(e) => handleTypeChange(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/30 disabled:opacity-60"
              >
                {typeOptions!.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {fileInput}

          <button
            type="button"
            disabled={isDisabled}
            onClick={openFilePicker}
            className="h-9 px-4 rounded-lg bg-[#228B22] hover:bg-[#1B6E1B] text-white text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-[#228B22]"
          >
            {isBusy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Upload className="w-3.5 h-3.5" />
            )}
            <span>{isBusy ? busyLabel : dragActive ? dropText : buttonLabel}</span>
          </button>
        </div>

        <p className="mt-2.5 text-[11px] text-slate-500 dark:text-slate-400">
          {resolvedHelper}
          {!dragActive && ' You can also drag and drop a file here.'}
        </p>

        {showError && displayedError && (
          <p role="alert" className="mt-1.5 text-xs font-medium text-red-600 dark:text-red-400">
            {displayedError}
          </p>
        )}
      </div>
    );
  }

  if (variant === 'dropzone') {
    return (
      <div className={`space-y-3 ${className}`}>
        {hasTypeSelect && (
          <div className="max-w-sm">
            <label
              htmlFor={selectId}
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              {typeLabel}
            </label>
            <select
              id={selectId}
              value={activeType}
              disabled={isDisabled}
              onChange={(e) => handleTypeChange(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/25 focus:border-[#228B22] disabled:opacity-60"
            >
              {typeOptions!.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        )}

        <div
          role="button"
          tabIndex={isDisabled ? -1 : 0}
          aria-disabled={isDisabled}
          aria-label={resolvedPlaceholder}
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          onClick={openFilePicker}
          onKeyDown={(e) => {
            if (!isDisabled && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault();
              openFilePicker();
            }
          }}
          className={`rounded-xl border border-dashed px-5 py-7 text-center transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22] ${
            dragActive
              ? 'border-[#228B22] bg-[#228B22]/[0.07]'
              : 'border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-950/40 hover:border-[#228B22]/60'
          } ${isDisabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
        >
          <span className="mx-auto w-10 h-10 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center text-[#1B6E1B] dark:text-[#4ade80]">
            {isBusy ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <Upload className="w-5 h-5" />
            )}
          </span>
          <p className="mt-3 text-xs font-medium text-slate-900 dark:text-slate-100">
            {isBusy ? busyLabel : dragActive ? dropText : resolvedPlaceholder}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{resolvedHelper}</p>
          {fileInput}
        </div>

        {showError && displayedError && (
          <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
            {displayedError}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className={`space-y-2 ${className}`}>
      <div
        className={
          hasTypeSelect ? 'grid grid-cols-1 sm:grid-cols-12 gap-3 items-end' : 'w-full'
        }
      >
        {hasTypeSelect && (
          <div className="sm:col-span-5">
            <label
              htmlFor={selectId}
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              {typeLabel}
            </label>
            <select
              id={selectId}
              value={activeType}
              disabled={isDisabled}
              onChange={(e) => handleTypeChange(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#228B22]/25 focus:border-[#228B22] disabled:opacity-60"
            >
              {typeOptions!.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className={hasTypeSelect ? 'sm:col-span-7' : 'w-full'}>
          <div
            role="button"
            tabIndex={isDisabled ? -1 : 0}
            aria-disabled={isDisabled}
            aria-label={resolvedPlaceholder}
            onDragEnter={handleDragEnter}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={openFilePicker}
            onKeyDown={(e) => {
              if (!isDisabled && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                openFilePicker();
              }
            }}
            className={`h-10 px-3.5 rounded-lg border border-dashed flex items-center justify-between gap-3 transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22] ${
              dragActive
                ? 'border-[#228B22] bg-[#228B22]/[0.07]'
                : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-[#228B22]/60'
            } ${
              isBusy
                ? 'opacity-65 cursor-wait'
                : isDisabled
                  ? 'opacity-60 cursor-not-allowed'
                  : 'cursor-pointer'
            }`}
          >
            <span className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 min-w-0 truncate">
              {isBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#228B22] shrink-0" />
              ) : (
                <Upload className="w-3.5 h-3.5 text-[#1B6E1B] dark:text-[#4ade80] shrink-0" />
              )}
              <span className="truncate">
                {isBusy ? busyLabel : dragActive ? dropText : resolvedPlaceholder}
              </span>
            </span>
            <span className="text-[11px] font-mono text-slate-400 dark:text-slate-500 whitespace-nowrap shrink-0">
              {resolvedBadge}
            </span>
          </div>
          {fileInput}
        </div>
      </div>

      {showError && displayedError && (
        <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
          {displayedError}
        </p>
      )}
    </div>
  );
}

export interface DocumentSlotUploaderProps {
  id?: string;
  label: string;
  description: string;
  required?: boolean;
  missing?: boolean;
  missingMessage?: string;
  value?: UploadedDocumentFile | null;
  error?: string | null;
  busy?: boolean;
  disabled?: boolean;
  maxSizeBytes?: number;
  allowedMimeTypes?: readonly string[];
  accept?: string;
  appearance?: 'card' | 'row';
  onFileSelected: (file: UploadedDocumentFile) => Promise<void> | void;
  onError?: (message: string) => void;
  onPreview?: (doc: DocumentPreviewItem) => void;
  onRemove?: () => void;
  className?: string;
}

export function DocumentSlotUploader({
  id,
  label,
  description,
  required = false,
  missing = false,
  missingMessage = 'This document is required.',
  value = null,
  error = null,
  busy = false,
  disabled = false,
  maxSizeBytes = DEFAULT_MAX_DOCUMENT_BYTES,
  allowedMimeTypes = DEFAULT_ALLOWED_DOCUMENT_MIME_TYPES,
  accept = DEFAULT_DOCUMENT_ACCEPT,
  appearance = 'card',
  onFileSelected,
  onError,
  onPreview,
  onRemove,
  className = '',
}: DocumentSlotUploaderProps) {
  const autoId = useId();
  const inputId = id ?? `doc-slot-${autoId}`;
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);

  const [dragActive, setDragActive] = useState(false);
  const [processing, setProcessing] = useState(false);

  const isBusy = busy || processing;
  const isDisabled = disabled || isBusy;
  const hasError = Boolean(error || missing);
  const safeHref = value ? safeDocumentDataUrl(value.dataUrl) : null;
  const formatLabel = value
    ? DOCUMENT_FORMAT_LABELS[value.mimeType] ?? value.mimeType.replace('image/', '').toUpperCase()
    : null;

  const processFile = async (file: File | undefined) => {
    if (!file || isDisabled) return;
    setProcessing(true);
    try {
      const parsed = await validateAndReadDocumentFile(file, {
        allowedMimeTypes,
        maxSizeBytes,
        fallbackName: label.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      });
      await onFileSelected(parsed);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Unable to upload document.');
    } finally {
      setProcessing(false);
    }
  };

  const containerClasses =
    appearance === 'row'
      ? `p-4 transition-colors ${
          dragActive
            ? 'bg-[#228B22]/[0.05]'
            : hasError
              ? 'bg-red-50/40 dark:bg-red-950/15'
              : 'bg-white dark:bg-slate-900'
        }`
      : `rounded-xl border p-4 transition-colors ${
          dragActive
            ? 'border-[#228B22] bg-[#228B22]/[0.05]'
            : hasError
              ? 'border-red-300 dark:border-red-800/80 bg-red-50/40 dark:bg-red-950/15'
              : value
                ? 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900'
                : 'border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-950/40'
        }`;

  return (
    <div
      onDragEnter={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (isDisabled) return;
        dragDepthRef.current += 1;
        setDragActive(true);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!isDisabled && !dragActive) setDragActive(true);
      }}
      onDragLeave={(e) => {
        e.preventDefault();
        e.stopPropagation();
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setDragActive(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        dragDepthRef.current = 0;
        setDragActive(false);
        if (isDisabled) return;
        void processFile(e.dataTransfer.files?.[0]);
      }}
      className={`${containerClasses} ${className}`}
    >
      <input
        id={inputId}
        ref={inputRef}
        type="file"
        accept={accept}
        disabled={isDisabled}
        className="sr-only"
        onChange={(e) => {
          void processFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <span
            aria-hidden="true"
            className={`w-9 h-9 rounded-lg inline-flex items-center justify-center shrink-0 mt-0.5 ${
              value
                ? 'bg-[#228B22]/12 text-[#1B6E1B] dark:text-[#4ade80]'
                : hasError
                  ? 'bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-400'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500'
            }`}
          >
            {value ? <Check className="w-4 h-4 stroke-[2.5]" /> : <FileText className="w-4 h-4" />}
          </span>

          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5 flex-wrap">
              <span>{label}</span>
              {required ? (
                <span className="text-red-600 dark:text-red-400" aria-hidden="true">
                  *
                </span>
              ) : (
                <span className="text-[11px] font-normal text-slate-400 dark:text-slate-500">
                  Optional
                </span>
              )}
            </p>

            {value ? (
              <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400 flex items-center gap-1.5 min-w-0 flex-wrap">
                <span className="font-medium text-slate-800 dark:text-slate-200 truncate max-w-[260px]">
                  {value.name}
                </span>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                  ·
                </span>
                <span className="font-mono uppercase text-[10px]">{formatLabel}</span>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                  ·
                </span>
                <span className="font-mono tabular-nums">{formatDocumentSize(value.sizeBytes)}</span>
              </p>
            ) : (
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                {dragActive ? 'Drop file to attach' : description}
              </p>
            )}

            {hasError && (
              <p role="alert" className="mt-1.5 text-xs text-red-600 dark:text-red-400">
                {error || missingMessage}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 sm:self-center">
          {value ? (
            <>
              {onPreview && safeHref && (
                <button
                  type="button"
                  onClick={() =>
                    onPreview({
                      title: label,
                      name: value.name,
                      mimeType: value.mimeType,
                      sizeBytes: value.sizeBytes,
                      dataUrl: safeHref,
                    })
                  }
                  aria-label={`Preview ${value.name}`}
                  className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Preview</span>
                </button>
              )}
              <button
                type="button"
                disabled={isDisabled}
                onClick={() => inputRef.current?.click()}
                className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 disabled:opacity-60 transition-colors whitespace-nowrap"
              >
                {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Replace'}
              </button>
              {onRemove && (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={onRemove}
                  aria-label={`Remove ${label}`}
                  className="h-8 w-8 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 inline-flex items-center justify-center transition-colors shrink-0 disabled:opacity-60"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              disabled={isDisabled}
              onClick={() => inputRef.current?.click()}
              className="h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-[#228B22] hover:text-[#1B6E1B] dark:hover:text-[#4ade80] text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              {isBusy ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Reading…</span>
                </>
              ) : (
                <>
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload file</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
