import type { OperatingModel, RecordStatus } from '../../common/types/domain.ts';

export type SchoolType = 'PRIVATE' | 'PUBLIC';

export type OrganizationSchoolStructure = 'SINGLE' | 'MULTIPLE';

export type OrganizationDocumentType =
  | 'CERTIFICATE_OF_INCORPORATION'
  | 'TAX_COMPLIANCE'
  | 'DIRECTOR_ID_COPY'
  | 'CR12_OR_LIST'
  | 'OTHER';

export interface OrganizationDocumentRecord {
  id: string;
  type: OrganizationDocumentType;
  name: string;
  mimeType: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
  sizeBytes: number;
  dataUrl: string;
  uploadedAt: string;
}

export interface OrganizationRecord {
  id: string;
  name: string;
  code?: string | null;
  slug: string;
  schoolStructure?: OrganizationSchoolStructure;
  logoUrl?: string | null;
  motto?: string | null;
  vision?: string | null;
  mission?: string | null;
  county?: string | null;
  subCounty?: string | null;
  poAddress?: string | null;
  phoneNumber?: string | null;
  email?: string | null;
  emailVerifiedAt?: string | null;
  phoneVerifiedAt?: string | null;
  documents?: OrganizationDocumentRecord[];
  status: RecordStatus;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export type SchoolDocumentType =
  | 'REGISTRATION_CERTIFICATE'
  | 'TAX_COMPLIANCE'
  | 'BUSINESS_REGISTRATION'
  | 'ID_COPY'
  | 'SAFETY_CERTIFICATE'
  | 'OWNERSHIP_PROOF'
  | 'OTHER';

export interface SchoolDocumentRecord {
  id: string;
  type: SchoolDocumentType;
  name: string;
  mimeType: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
  sizeBytes: number;
  dataUrl: string;
  uploadedAt: string;
}

export type CampusDocumentType =
  | 'REGISTRATION_CERTIFICATE'
  | 'BUSINESS_PERMIT'
  | 'SAFETY_CERTIFICATE'
  | 'OWNERSHIP_OR_LEASE_PROOF'
  | 'HEALTH_INSPECTION'
  | 'OTHER';

export interface CampusDocumentRecord {
  id: string;
  type: CampusDocumentType;
  name: string;
  mimeType: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
  sizeBytes: number;
  dataUrl: string;
  uploadedAt: string;
}

export interface SchoolRecord {
  id: string;
  organizationId: string;
  name: string;
  code: string;
  operatingModel: OperatingModel;
  schoolType?: SchoolType;
  isInitial?: boolean;
  logoUrl?: string | null;
  motto?: string | null;
  vision?: string | null;
  mission?: string | null;
  email?: string | null;
  phoneNumber?: string | null;
  emailVerifiedAt?: string | null;
  phoneVerifiedAt?: string | null;
  poAddress?: string | null;
  website?: string | null;
  registrationNumber?: string | null;
  nemisNumber?: string | null;
  knecCentreNumber?: string | null;
  establishedYear?: number | null;
  county?: string | null;
  subCounty?: string | null;
  location?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  nearestLandmark?: string | null;
  documents?: SchoolDocumentRecord[];
  status: RecordStatus;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface CampusRecord {
  id: string;
  organizationId: string;
  schoolId: string;
  name: string;
  code: string;
  logoUrl?: string | null;
  motto?: string | null;
  vision?: string | null;
  mission?: string | null;
  county?: string | null;
  subCounty?: string | null;
  location?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  nearestLandmark?: string | null;
  email?: string | null;
  phoneNumber?: string | null;
  emailVerifiedAt?: string | null;
  phoneVerifiedAt?: string | null;
  poAddress?: string | null;
  documents?: CampusDocumentRecord[];
  isDefault: boolean;
  status: RecordStatus;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}
