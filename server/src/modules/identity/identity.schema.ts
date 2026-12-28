import { z } from 'zod';

const imageDataUrlSchema = z
  .string()
  .trim()
  .max(1_500_000, 'Image is too large (max ~1 MB)')
  .regex(
    /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/,
    'Image must be a PNG, JPG, or WebP file'
  )
  .nullable()
  .optional();

export const updateProfileSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(120).optional(),
    avatarUrl: imageDataUrlSchema,
  })
  .refine((val) => val.fullName !== undefined || val.avatarUrl !== undefined, {
    message: 'Provide at least one profile field to update',
  });

export const switchContextSchema = z.object({
  organizationId: z.string().uuid(),
  schoolId: z.string().uuid().nullable().optional(),
  campusId: z.string().uuid().nullable().optional(),
});
