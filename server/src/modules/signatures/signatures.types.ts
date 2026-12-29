export type SignatureSource = 'upload' | 'draw';
export type SignatureStatus = 'active' | 'rotated' | 'revoked';

export interface StaffSignatureRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  campusId: string | null;
  userId: string;
  storageKey: string; // Private object key ONLY — never exposed as a public URL
  sha256Hex: string;
  mimeType: 'image/png';
  width: number;
  height: number;
  sizeBytes: number;
  threshold: number;
  source: SignatureSource;
  status: SignatureStatus;
  createdByUserId: string;
  createdAt: string;
  supersededAt: string | null;
  supersededBySignatureId: string | null;
  revokedAt: string | null;
  revokedByUserId: string | null;
  revokeReason: string | null;
}

/**
 * Safe API projection for clients:
 * - Never includes a public URL or raw bucket/filesystem key.
 * - Points clients exclusively to the authenticated streaming endpoint.
 */
export interface SignatureSummaryView {
  id: string;
  schoolId: string;
  campusId: string | null;
  userId: string;
  sha256Hex: string;
  width: number;
  height: number;
  sizeBytes: number;
  threshold: number;
  source: SignatureSource;
  status: SignatureStatus;
  previewEndpoint: string;
  createdAt: string;
  supersededAt: string | null;
  revokedAt: string | null;
  revokeReason: string | null;
}

export interface SignaturesStoreState {
  records: StaffSignatureRecord[];
}

export function createEmptySignaturesState(): SignaturesStoreState {
  return {
    records: [],
  };
}
