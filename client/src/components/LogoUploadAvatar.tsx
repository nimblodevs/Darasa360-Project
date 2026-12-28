import React, { useEffect, useRef, useState } from 'react';
import { Camera, Loader2, X } from 'lucide-react';
import {
  DEFAULT_MAX_DOCUMENT_BYTES,
  validateAndReadDocumentFile,
} from './DocumentUploader.tsx';

const ALLOWED_LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
const MAX_LOGO_FILE_BYTES = DEFAULT_MAX_DOCUMENT_BYTES;
const MAX_LOGO_DIMENSION = 384;
const MAX_LOGO_RAW_LENGTH = 280_000;

export interface NormalizeImageOptions {
  maxDimension?: number;
  maxRawLength?: number;
  label?: string;
}

export function getEntityInitials(name: string, fallbackCode?: string, defaultText = 'EN'): string {
  const parts = name
    .trim()
    .split(/[\s&.,/()-]+/)
    .filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  if (parts.length === 1 && parts[0].length >= 2) return parts[0].slice(0, 2).toUpperCase();
  const cleanCode = (fallbackCode ?? '').trim();
  if (cleanCode) return cleanCode.slice(0, 2).toUpperCase();
  return defaultText;
}

export async function readAndNormalizeLogo(
  file: File,
  options: NormalizeImageOptions = {}
): Promise<string> {
  const maxDimension = options.maxDimension ?? MAX_LOGO_DIMENSION;
  const maxRawLength = options.maxRawLength ?? MAX_LOGO_RAW_LENGTH;
  const label = options.label ?? 'Logo';

  let uploaded: Awaited<ReturnType<typeof validateAndReadDocumentFile>>;
  try {
    uploaded = await validateAndReadDocumentFile(file, {
      allowedMimeTypes: ALLOWED_LOGO_TYPES,
      maxSizeBytes: MAX_LOGO_FILE_BYTES,
    });
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Unable to read image file.';
    if (rawMsg.startsWith('File must be')) {
      throw new Error(`${label} file must be 2 MB or smaller.`);
    }
    if (rawMsg.startsWith('Only ')) {
      throw new Error('Upload a PNG, JPG, or WebP image file.');
    }
    throw new Error(rawMsg);
  }

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onerror = () => reject(new Error('The selected file is not a valid image.'));
    img.onload = () => {
      const largest = Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height);
      if (largest <= maxDimension && uploaded.dataUrl.length <= maxRawLength) {
        resolve(uploaded.dataUrl);
        return;
      }
      const scale = Math.min(1, maxDimension / Math.max(1, largest));
      const targetW = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
      const targetH = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(uploaded.dataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, targetW, targetH);
      const outputType = uploaded.mimeType === 'image/jpeg' ? 'image/jpeg' : 'image/png';
      const optimized =
        outputType === 'image/jpeg'
          ? canvas.toDataURL('image/jpeg', 0.88)
          : canvas.toDataURL('image/png');
      resolve(optimized);
    };
    img.src = uploaded.dataUrl;
  });
}

interface LogoUploadAvatarProps {
  logoUrl: string | null | undefined;
  name: string;
  code?: string;
  defaultInitials?: string;
  label?: string;
  optional?: boolean;
  helperText?: string;
  disabled?: boolean;
  sizeClass?: string;
  textClass?: string;
  onChange: (nextLogoUrl: string | null) => void;
}

export function LogoUploadAvatar({
  logoUrl,
  name,
  code,
  defaultInitials = 'OR',
  label = 'Logo',
  optional = false,
  helperText = 'Click to upload · PNG, JPG, WebP',
  disabled = false,
  sizeClass = 'w-20 h-20',
  textClass = 'text-xl',
  onChange,
}: LogoUploadAvatarProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [processing, setProcessing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imgBroken, setImgBroken] = useState(false);

  useEffect(() => {
    setImgBroken(false);
  }, [logoUrl]);

  const initials = getEntityInitials(name, code, defaultInitials);
  const showImage = Boolean(logoUrl) && !imgBroken;

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setProcessing(true);
    try {
      const normalized = await readAndNormalizeLogo(file);
      if (normalized.length > 1_500_000) {
        throw new Error('Processed logo is too large. Choose a smaller image.');
      }
      onChange(normalized);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload logo.');
    } finally {
      setProcessing(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <div className="shrink-0">
      <span className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
        <span>{label}</span>
        {optional && (
          <span className="text-[11px] font-normal text-slate-400 dark:text-slate-500">
            Optional
          </span>
        )}
      </span>
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="sr-only"
        onChange={(e) => {
          void handleFile(e.target.files?.[0]);
        }}
      />
      <div className={`relative ${sizeClass}`}>
        <button
          type="button"
          disabled={disabled || processing}
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            if (!disabled) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (!disabled) void handleFile(e.dataTransfer.files?.[0]);
          }}
          aria-label={showImage ? `Change ${label.toLowerCase()}` : `Upload ${label.toLowerCase()}`}
          className={`group relative w-full h-full rounded-xl overflow-hidden flex items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#228B22] disabled:opacity-60 disabled:cursor-not-allowed ${
            showImage
              ? 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-1'
              : dragging
                ? 'border-2 border-dashed border-[#228B22] bg-[#228B22]/15 text-[#1B6E1B] dark:text-[#4ade80]'
                : 'border border-[#228B22]/30 dark:border-[#4ade80]/25 bg-[#228B22]/10 dark:bg-[#228B22]/20 hover:border-[#228B22] text-[#1B6E1B] dark:text-[#4ade80]'
          }`}
        >
          {processing ? (
            <Loader2 className="w-5 h-5 animate-spin text-[#228B22] dark:text-[#4ade80]" />
          ) : showImage ? (
            <>
              <img
                src={logoUrl!}
                alt={`${name || label} logo`}
                referrerPolicy="no-referrer"
                onError={() => setImgBroken(true)}
                className="w-full h-full object-contain rounded-lg"
              />
              <span className="absolute inset-0 bg-slate-950/60 text-white text-[11px] font-medium flex flex-col items-center justify-center gap-0.5 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity">
                <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Change</span>
              </span>
            </>
          ) : (
            <>
              <span className={`font-display font-bold tracking-tight select-none ${textClass}`}>
                {initials}
              </span>
              <span className="absolute inset-0 bg-slate-950/55 text-white text-[10px] font-medium flex flex-col items-center justify-center gap-0.5 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity">
                <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Upload</span>
              </span>
            </>
          )}
        </button>

        {showImage && !disabled && !processing && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onChange(null);
              setError(null);
              if (inputRef.current) inputRef.current.value = '';
            }}
            aria-label={`Remove ${label.toLowerCase()}`}
            className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-red-600 dark:hover:text-red-400 shadow-sm flex items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-[#228B22]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      {helperText && (
        <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400 leading-tight max-w-[9.5rem]">
          {helperText}
        </p>
      )}
      {error && (
        <p className="mt-1 text-[11px] text-red-600 dark:text-red-400 max-w-[9.5rem]">
          {error}
        </p>
      )}
    </div>
  );
}

interface EntityLogoHeaderBadgeProps {
  logoUrl: string | null | undefined;
  name: string;
  code?: string;
  defaultInitials?: string;
}

export function EntityLogoHeaderBadge({
  logoUrl,
  name,
  code,
  defaultInitials = 'EN',
}: EntityLogoHeaderBadgeProps) {
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    setBroken(false);
  }, [logoUrl]);

  const initials = getEntityInitials(name, code, defaultInitials);

  if (logoUrl && !broken) {
    return (
      <div className="w-11 h-11 rounded-xl bg-white border border-white/25 overflow-hidden flex items-center justify-center p-1 shrink-0">
        <img
          src={logoUrl}
          alt={`${name} logo`}
          referrerPolicy="no-referrer"
          onError={() => setBroken(true)}
          className="w-full h-full object-contain rounded-lg"
        />
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className="w-11 h-11 rounded-xl bg-white/15 border border-white/20 text-white font-display text-sm font-bold flex items-center justify-center shrink-0"
    >
      {initials}
    </div>
  );
}
