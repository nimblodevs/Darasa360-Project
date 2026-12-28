export { OrganizationsService } from './organizations.service.ts';
export type {
  CampusRecord,
  OrganizationDocumentRecord,
  OrganizationDocumentType,
  OrganizationRecord,
  OrganizationSchoolStructure,
  SchoolDocumentRecord,
  SchoolDocumentType,
  SchoolRecord,
  SchoolType,
} from './organizations.types.ts';

export const ORGANIZATIONS_CONTRACT = Symbol('ORGANIZATIONS_CONTRACT');
