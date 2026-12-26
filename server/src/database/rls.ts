export interface RlsContext {
  tenantId: string | null;
  schoolId?: string | null;
  campusId?: string | null;
  userId: string;
}

/**
 * Formats PostgreSQL session-level RLS settings (`app.current_tenant_id`,
 * `app.current_user_id`) for scoped database transactions.
 */
export function buildRlsSessionParams(ctx: RlsContext): Record<string, string> {
  return {
    'app.current_tenant_id': ctx.tenantId ?? '',
    'app.current_user_id': ctx.userId,
    ...(ctx.schoolId ? { 'app.current_school_id': ctx.schoolId } : {}),
    ...(ctx.campusId ? { 'app.current_campus_id': ctx.campusId } : {}),
  };
}
