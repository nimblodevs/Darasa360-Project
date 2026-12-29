import { z } from 'zod';

export const SIGNATURE_THRESHOLD_MIN = 150;
export const SIGNATURE_THRESHOLD_MAX = 230;
export const SIGNATURE_THRESHOLD_DEFAULT = 195;
export const SIGNATURE_MAX_BYTES = 2 * 1024 * 1024; // 2 MB

export const uuidParamSchema = z.string().uuid('Valid UUID identifier required.');

export const signatureThresholdSchema = z
  .number()
  .finite()
  .min(SIGNATURE_THRESHOLD_MIN, `Threshold must be between ${SIGNATURE_THRESHOLD_MIN} and ${SIGNATURE_THRESHOLD_MAX}.`)
  .max(SIGNATURE_THRESHOLD_MAX, `Threshold must be between ${SIGNATURE_THRESHOLD_MIN} and ${SIGNATURE_THRESHOLD_MAX}.`)
  .default(SIGNATURE_THRESHOLD_DEFAULT)
  .transform((v) => Math.round(v));

const pngBase64Schema = z
  .string()
  .trim()
  .min(32, 'Signature PNG payload is required.')
  .max(Math.ceil(SIGNATURE_MAX_BYTES * 1.4), 'Signature image exceeds the 2 MB limit.');

export const previewSignatureSchema = z.object({
  imageBase64: pngBase64Schema,
  threshold: signatureThresholdSchema,
});

export const uploadSignatureSchema = z.object({
  imageBase64: pngBase64Schema,
  threshold: signatureThresholdSchema,
  source: z.enum(['upload', 'draw']).default('upload'),
  targetUserId: z.string().uuid('Valid targetUserId UUID required.').optional(),
});

export const revokeSignatureSchema = z.object({
  reason: z.string().trim().max(300, 'Reason must be 300 characters or fewer.').optional(),
});

export type PreviewSignatureInput = z.infer<typeof previewSignatureSchema>;
export type UploadSignatureInput = z.infer<typeof uploadSignatureSchema>;
export type RevokeSignatureInput = z.infer<typeof revokeSignatureSchema>;
