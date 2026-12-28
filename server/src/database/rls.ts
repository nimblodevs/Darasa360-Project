export interface RlsContext {
  organizationId: string | null;
  schoolId?: string | null;
  campusId?: string | null;
  userId: string;
}

/**
 * Formats PostgreSQL session-level RLS settings (`app.current_organization_id`,
 * `app.current_user_id`) for scoped database transactions.
 */
export function buildRlsSessionParams(ctx: RlsContext): Record<string, string> {
  return {
    'app.current_organization_id': ctx.organizationId ?? '',
    'app.current_user_id': ctx.userId,
    ...(ctx.schoolId ? { 'app.current_school_id': ctx.schoolId } : {}),
    ...(ctx.campusId ? { 'app.current_campus_id': ctx.campusId } : {}),
  };
}
