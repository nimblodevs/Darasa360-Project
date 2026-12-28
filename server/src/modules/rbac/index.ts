export {
  RbacService,
  LOCKED_ORGANIZATION_ADMIN_PERMISSIONS,
  LOCKED_PLATFORM_ADMIN_PERMISSIONS,
} from './rbac.service.ts';
export { SYSTEM_PERMISSIONS, SYSTEM_ROLES } from './rbac.types.ts';
export type { PermissionRecord, RoleRecord, RoleWithPermissions } from './rbac.types.ts';

export const RBAC_CONTRACT = Symbol('RBAC_CONTRACT');
