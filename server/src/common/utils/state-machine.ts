import { ApiError } from '../../core/errors.ts';

export type StudentLifecycleState =
  | 'PENDING'
  | 'ACTIVE'
  | 'SUSPENDED'
  | 'INACTIVE'
  | 'GRADUATED'
  | 'TRANSFERRED'
  | 'WITHDRAWN';

export type PlacementLifecycleState =
  | 'PROVISIONAL'
  | 'ASSIGNED'
  | 'REASSIGNED'
  | 'COMPLETED'
  | 'CANCELLED';

export type TermEnrollmentLifecycleState =
  | 'PENDING_FEES'
  | 'ENROLLED'
  | 'DEFERRED'
  | 'COMPLETED'
  | 'DROPPED';

export type CourseEnrollmentLifecycleState =
  | 'ENROLLED'
  | 'DROPPED'
  | 'COMPLETED'
  | 'FAILED';

export const STUDENT_TRANSITIONS: Record<StudentLifecycleState, readonly StudentLifecycleState[]> = {
  PENDING: ['ACTIVE', 'WITHDRAWN'],
  ACTIVE: ['SUSPENDED', 'INACTIVE', 'GRADUATED', 'TRANSFERRED', 'WITHDRAWN'],
  SUSPENDED: ['ACTIVE', 'INACTIVE', 'WITHDRAWN', 'TRANSFERRED'],
  INACTIVE: ['ACTIVE', 'WITHDRAWN', 'TRANSFERRED'],
  GRADUATED: [],
  TRANSFERRED: [],
  WITHDRAWN: [],
};

export const PLACEMENT_TRANSITIONS: Record<PlacementLifecycleState, readonly PlacementLifecycleState[]> = {
  PROVISIONAL: ['ASSIGNED', 'CANCELLED'],
  ASSIGNED: ['REASSIGNED', 'COMPLETED', 'CANCELLED'],
  REASSIGNED: [],
  COMPLETED: [],
  CANCELLED: [],
};

export const TERM_ENROLLMENT_TRANSITIONS: Record<
  TermEnrollmentLifecycleState,
  readonly TermEnrollmentLifecycleState[]
> = {
  PENDING_FEES: ['ENROLLED', 'DEFERRED', 'DROPPED'],
  ENROLLED: ['COMPLETED', 'DROPPED'],
  DEFERRED: ['ENROLLED', 'DROPPED'],
  COMPLETED: [],
  DROPPED: [],
};

export const COURSE_ENROLLMENT_TRANSITIONS: Record<
  CourseEnrollmentLifecycleState,
  readonly CourseEnrollmentLifecycleState[]
> = {
  ENROLLED: ['COMPLETED', 'DROPPED', 'FAILED'],
  DROPPED: ['ENROLLED'],
  COMPLETED: [],
  FAILED: [],
};

export function getAllowedTransitions<T extends string>(
  matrix: Record<T, readonly T[]>,
  from: T
): readonly T[] {
  return matrix[from] ?? [];
}

export function assertValidTransition<T extends string>(
  entityLabel: string,
  matrix: Record<T, readonly T[]>,
  from: T,
  to: T
): void {
  const allowed = matrix[from] ?? [];
  if (!allowed.includes(to)) {
    throw new ApiError(
      409,
      'INVALID_STATE_TRANSITION',
      `Cannot transition ${entityLabel} from ${from} to ${to}. Allowed transitions: ${
        allowed.length > 0 ? allowed.join(', ') : 'none (terminal state)'
      }.`
    );
  }
}
