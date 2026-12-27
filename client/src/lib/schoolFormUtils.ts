import type { SchoolDocumentType } from '../../../shared/types.ts';

export interface DraftSchoolDocument {
  type: SchoolDocumentType;
  name: string;
  mimeType: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
  sizeBytes: number;
  dataUrl: string;
}

export interface SchoolDocSlotConfig {
  type: SchoolDocumentType;
  label: string;
  description: string;
  required: boolean;
}

export const SCHOOL_DOCUMENT_SLOTS: SchoolDocSlotConfig[] = [
  {
    type: 'REGISTRATION_CERTIFICATE',
    label: 'Certificate of Registration (MoE)',
    description: 'Official Ministry of Education school registration or provisional certificate.',
    required: true,
  },
  {
    type: 'TAX_COMPLIANCE',
    label: 'KRA PIN / Tax Compliance Certificate',
    description: 'Current KRA PIN certificate or valid tax compliance certificate for the school.',
    required: true,
  },
  {
    type: 'BUSINESS_REGISTRATION',
    label: 'Business / Entity registration',
    description: 'Certificate of Incorporation, Business Name registration, or entity registration certificate.',
    required: true,
  },
  {
    type: 'ID_COPY',
    label: 'ID copy',
    description: 'Clear copy of the school director, proprietor, or authorized representative national ID or passport.',
    required: true,
  },
  {
    type: 'SAFETY_CERTIFICATE',
    label: 'Public Health & Safety Certificate',
    description: 'Inspection clearance from Public Health or fire safety authority.',
    required: false,
  },
  {
    type: 'OWNERSHIP_PROOF',
    label: 'Title Deed / Lease Agreement',
    description: 'Proof of land or premises ownership or a valid tenancy lease.',
    required: false,
  },
  {
    type: 'OTHER',
    label: 'Other supporting document',
    description: 'Any additional official letter (e.g. KNEC centre letter or sponsor approval).',
    required: false,
  },
];

export const REQUIRED_SCHOOL_DOC_TYPES: SchoolDocumentType[] = SCHOOL_DOCUMENT_SLOTS.filter(
  (s) => s.required
).map((s) => s.type);

export const ALLOWED_DOC_TYPES: Array<DraftSchoolDocument['mimeType']> = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
];

export const MAX_DOC_FILE_BYTES = 2 * 1024 * 1024;

export const CODE_REGEX = /^[A-Za-z0-9_-]+$/;
export const REG_CODE_REGEX = /^[A-Za-z0-9/_-]+$/;
export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizePhoneForComparison(raw: string): string {
  const trimmed = raw.trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length === 10 && (digits.startsWith('07') || digits.startsWith('01'))) {
    return `+254${digits.slice(1)}`;
  }
  if (digits.length === 9 && (digits.startsWith('7') || digits.startsWith('1'))) {
    return `+254${digits}`;
  }
  if (digits.length === 12 && digits.startsWith('254')) {
    return `+${digits}`;
  }
  return hasPlus ? `+${digits}` : digits;
}

export function isValidPhoneNumber(raw: string): boolean {
  const trimmed = raw.trim();
  return trimmed.length >= 7 && trimmed.length <= 40 && trimmed.replace(/\D/g, '').length >= 7;
}

export function suggestSchoolCode(name: string): string {
  const words = name
    .replace(/[^A-Za-z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return '';
  if (words.length === 1) return `${words[0].slice(0, 4).toUpperCase()}-01`;
  const initials = words
    .slice(0, 4)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
  return `${initials}-01`;
}

export function suggestCampusCode(name: string): string {
  const words = name
    .replace(/[^A-Za-z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return '';
  if (words.length === 1) return words[0].slice(0, 4).toUpperCase();
  return words
    .slice(0, 3)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function readSchoolDocumentFile(
  file: File,
  type: SchoolDocumentType
): Promise<DraftSchoolDocument> {
  return new Promise((resolve, reject) => {
    const mime = file.type as DraftSchoolDocument['mimeType'];
    if (!ALLOWED_DOC_TYPES.includes(mime)) {
      reject(new Error('Upload a PDF, PNG, JPG, or WebP document.'));
      return;
    }
    if (file.size === 0) {
      reject(new Error('The selected file is empty.'));
      return;
    }
    if (file.size > MAX_DOC_FILE_BYTES) {
      reject(new Error('Document must be 2 MB or smaller.'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Unable to read the selected file.'));
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl || !dataUrl.startsWith('data:')) {
        reject(new Error('Unable to read the selected file.'));
        return;
      }
      resolve({
        type,
        name: file.name.trim().slice(0, 160) || type.toLowerCase(),
        mimeType: mime,
        sizeBytes: file.size,
        dataUrl,
      });
    };
    reader.readAsDataURL(file);
  });
}
