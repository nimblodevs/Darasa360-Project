import crypto from 'node:crypto';
import { generateUuid } from '../../core/crypto.ts';
import { ApiError } from '../../core/errors.ts';
import { ALLOWED_ATTACHMENT_MIME_TYPES } from './assignments.validation.ts';
import type { AttachmentContext, AttachmentMimeType } from './assignments.types.ts';

export const PRESIGN_TTL_SECONDS = 300;
const ALLOWED_MIME_SET = new Set<string>(ALLOWED_ATTACHMENT_MIME_TYPES);

// Read signing secret from env with ephemeral CSPRNG fallback (never hardcoded).
const EPHEMERAL_SIGNING_SECRET = crypto.randomBytes(32).toString('hex');

function getSigningSecret(): string {
  const envSecret = process.env.ASSIGNMENTS_STORAGE_SIGNING_SECRET?.trim();
  return envSecret && envSecret.length >= 16 ? envSecret : EPHEMERAL_SIGNING_SECRET;
}

function getStorageBaseUrl(): string {
  const configured = (
    process.env.ASSIGNMENTS_STORAGE_BASE_URL ||
    process.env.R2_PUBLIC_ENDPOINT ||
    process.env.S3_ENDPOINT ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');
  if (configured) return configured;
  return 'https://storage.darasa360.local';
}

export function sanitizeFileName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? 'attachment';
  const cleaned = base
    .replace(/\.\.+/g, '.')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 120);
  return cleaned || 'attachment';
}

export function assertValidAttachmentMetadata(input: {
  mimeType: string;
  sizeBytes: number;
  maxUploadSizeMb: number;
}): void {
  if (!ALLOWED_MIME_SET.has(input.mimeType)) {
    throw new ApiError(
      400,
      'INVALID_MIME_TYPE',
      `File type "${input.mimeType}" is not allowed. Accepted types: JPEG, PNG, WebP, PDF, DOCX.`
    );
  }
  const maxBytes = input.maxUploadSizeMb * 1024 * 1024;
  if (!Number.isFinite(input.sizeBytes) || input.sizeBytes <= 0 || input.sizeBytes > maxBytes) {
    throw new ApiError(
      400,
      'FILE_TOO_LARGE',
      `File size exceeds the school limit of ${input.maxUploadSizeMb} MB.`
    );
  }
}

export function buildStoragePrefix(
  schoolId: string,
  context: AttachmentContext,
  ownerId: string
): string {
  const bucketFolder = context === 'assignment' ? 'assignments' : 'submissions';
  return `schools/${schoolId}/${bucketFolder}/${ownerId}/`;
}

export function buildStorageFileKey(input: {
  schoolId: string;
  context: AttachmentContext;
  ownerId: string;
  fileName: string;
}): { fileKey: string; sanitizedFileName: string } {
  const sanitizedFileName = sanitizeFileName(input.fileName);
  const prefix = buildStoragePrefix(input.schoolId, input.context, input.ownerId);
  const fileKey = `${prefix}${generateUuid()}-${sanitizedFileName}`;
  return { fileKey, sanitizedFileName };
}

export function assertKeyMatchesPrefix(fileKey: string, expectedPrefix: string): void {
  if (
    typeof fileKey !== 'string' ||
    !fileKey.startsWith(expectedPrefix) ||
    fileKey.includes('..') ||
    fileKey.includes('\\')
  ) {
    throw new ApiError(
      400,
      'INVALID_FILE_KEY',
      'Attachment fileKey does not match the authorized school/resource upload prefix.'
    );
  }
}

function signObjectUrl(input: {
  method: 'PUT' | 'GET';
  fileKey: string;
  expiresAtUnix: number;
  contentType?: string;
}): string {
  const payload = [input.method, input.fileKey, String(input.expiresAtUnix), input.contentType ?? ''].join('\n');
  const signature = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payload)
    .digest('hex');
  const baseUrl = getStorageBaseUrl();
  const encodedKey = input.fileKey.split('/').map(encodeURIComponent).join('/');
  const params = new URLSearchParams({
    expires: String(input.expiresAtUnix),
    method: input.method,
    signature,
  });
  if (input.contentType) {
    params.set('contentType', input.contentType);
  }
  return `${baseUrl}/${encodedKey}?${params.toString()}`;
}

export function createPresignedUploadUrl(input: {
  schoolId: string;
  context: AttachmentContext;
  ownerId: string;
  fileName: string;
  mimeType: AttachmentMimeType;
  sizeBytes: number;
  maxUploadSizeMb: number;
}): { uploadUrl: string; fileKey: string; sanitizedFileName: string; expiresIn: number } {
  assertValidAttachmentMetadata({
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes,
    maxUploadSizeMb: input.maxUploadSizeMb,
  });
  const { fileKey, sanitizedFileName } = buildStorageFileKey({
    schoolId: input.schoolId,
    context: input.context,
    ownerId: input.ownerId,
    fileName: input.fileName,
  });
  const expiresAtUnix = Math.floor(Date.now() / 1000) + PRESIGN_TTL_SECONDS;
  const uploadUrl = signObjectUrl({
    method: 'PUT',
    fileKey,
    expiresAtUnix,
    contentType: input.mimeType,
  });
  return { uploadUrl, fileKey, sanitizedFileName, expiresIn: PRESIGN_TTL_SECONDS };
}

export function createPresignedDownloadUrl(input: {
  fileKey: string;
  mimeType: AttachmentMimeType;
}): { downloadUrl: string; expiresIn: number } {
  const expiresAtUnix = Math.floor(Date.now() / 1000) + PRESIGN_TTL_SECONDS;
  const downloadUrl = signObjectUrl({
    method: 'GET',
    fileKey: input.fileKey,
    expiresAtUnix,
    contentType: input.mimeType,
  });
  return { downloadUrl, expiresIn: PRESIGN_TTL_SECONDS };
}
