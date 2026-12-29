# Student Lifecycle, Placement & Enrollment Implementation Guide

This document defines the domain model, database schema (PostgreSQL + Drizzle ORM), state transition matrices, and service-layer implementation for managing **Students**, **Placements**, and **Enrollments** in a multi-tenant School Management Information System (`school_id` isolated).

---

## 1. Domain Architecture & Separation of Concerns

To prevent historical grade corruption, billing conflicts, and manual end-of-term status flips, the student lifecycle is divided into three decoupled layers:

| Layer | Core Question | Scope | Key Entities |
| :--- | :--- | :--- | :--- |
| **1. Add Student (Identity)** | *Who is this person?* | School-wide lifetime | `students`, `guardians`, `student_guardians` |
| **2. Placement (Structure)** | *Where do they fit?* | Academic year / cohort / pathway | `placements` (grade, stream, house, track) |
| **3. Enrollment (Participation)** | *What are they actively taking & paying for?* | Term / semester / subject | `term_enrollments`, `course_enrollments` |

### Lifecycle Flow
1. **Add Student** creates the master profile (`status = 'pending'` or `'active'`) and links guardians.
2. **Placement** assigns the student to a grade/form, stream, or curriculum pathway (`status = 'provisional'` -> `'assigned'`).
3. **Enrollment** activates the student for a specific academic term and courses (`status = 'pending_fees'` -> `'enrolled'`), triggering fee generation, attendance rosters, and exam eligibility.

---

## 2. Database Schema (PostgreSQL & Drizzle ORM)

All tables enforce multi-tenant isolation via `school_id` and maintain immutable audit trails via `status_audit_logs`.

```typescript
import {
  pgTable,
  pgEnum,
  uuid,
  varchar,
  timestamp,
  text,
  jsonb,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";

// ==========================================
// 1. ENUMS
// ==========================================

export const studentStatusEnum = pgEnum("student_status", [
  "pending",
  "active",
  "suspended",
  "withdrawn",
  "transferred",
  "graduated",
]);

export const placementStatusEnum = pgEnum("placement_status", [
  "provisional",
  "assigned",
  "reassigned",
  "cancelled",
  "completed",
]);

export const termEnrollmentStatusEnum = pgEnum("term_enrollment_status", [
  "pending_fees",
  "enrolled",
  "deferred",
  "dropped",
  "completed",
]);

export const courseEnrollmentStatusEnum = pgEnum("course_enrollment_status", [
  "enrolled",
  "dropped",
  "completed",
  "failed",
]);

// ==========================================
// 2. TABLES
// ==========================================

export const students = pgTable(
  "students",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    schoolId: uuid("school_id").notNull(),
    userId: uuid("user_id"), // Optional link to auth user account
    admissionNumber: varchar("admission_number", { length: 50 }).notNull(),
    firstName: varchar("first_name", { length: 100 }).notNull(),
    lastName: varchar("last_name", { length: 100 }).notNull(),
    status: studentStatusEnum("status").default("pending").notNull(),
    admittedAt: timestamp("admitted_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("students_school_adm_idx").on(table.schoolId, table.admissionNumber),
    index("students_school_status_idx").on(table.schoolId, table.status),
  ]
);

export const placements = pgTable(
  "placements",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    schoolId: uuid("school_id").notNull(),
    studentId: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "restrict" }),
    academicYearId: uuid("academic_year_id").notNull(),
    gradeLevelId: uuid("grade_level_id").notNull(),
    streamId: uuid("stream_id"),
    pathwayId: uuid("pathway_id"), // Optional: CBC / Senior Secondary specialization
    status: placementStatusEnum("status").default("provisional").notNull(),
    effectiveFrom: timestamp("effective_from").defaultNow().notNull(),
    endedAt: timestamp("ended_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("placements_student_year_idx").on(table.schoolId, table.studentId, table.academicYearId),
  ]
);

export const termEnrollments = pgTable(
  "term_enrollments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    schoolId: uuid("school_id").notNull(),
    studentId: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "restrict" }),
    placementId: uuid("placement_id")
      .notNull()
      .references(() => placements.id, { onDelete: "restrict" }),
    termId: uuid("term_id").notNull(),
    status: termEnrollmentStatusEnum("status").default("pending_fees").notNull(),
    enrolledAt: timestamp("enrolled_at"),
    droppedAt: timestamp("dropped_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("term_enrollments_student_term_idx").on(
      table.schoolId,
      table.studentId,
      table.termId
    ),
    index("term_enrollments_term_status_idx").on(table.schoolId, table.termId, table.status),
  ]
);

export const courseEnrollments = pgTable(
  "course_enrollments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    schoolId: uuid("school_id").notNull(),
    termEnrollmentId: uuid("term_enrollment_id")
      .notNull()
      .references(() => termEnrollments.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "restrict" }),
    subjectId: uuid("subject_id").notNull(),
    status: courseEnrollmentStatusEnum("status").default("enrolled").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("course_enrollments_term_subject_idx").on(
      table.schoolId,
      table.termEnrollmentId,
      table.subjectId
    ),
  ]
);

export const statusAuditLogs = pgTable(
  "status_audit_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    schoolId: uuid("school_id").notNull(),
    entityType: varchar("entity_type", { length: 50 }).notNull(), // 'student' | 'placement' | 'term_enrollment' | 'course_enrollment'
    entityId: uuid("entity_id").notNull(),
    fromStatus: varchar("from_status", { length: 50 }),
    toStatus: varchar("to_status", { length: 50 }).notNull(),
    reason: text("reason"),
    metadata: jsonb("metadata"),
    changedBy: uuid("changed_by").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("status_audit_entity_idx").on(table.schoolId, table.entityType, table.entityId),
  ]
);
```

---

## 3. State Transition Rules & Side Effects

### 3.1 Master Student (`students.status`)

| From | Allowed Next | Access, Roster & Billing Side Effects |
| :--- | :--- | :--- |
| `pending` | `active`, `withdrawn` | `-> active`: Sets `admittedAt`, activates student/parent portal login, unlocks placement & enrollment. |
| `active` | `suspended`, `withdrawn`, `transferred`, `graduated` | `-> suspended`: Revokes portal login & blocks attendance marking.<br>`-> withdrawn` / `transferred`: Cascades `dropped` to active `term_enrollments`, halts future fee generation, locks historical records as read-only.<br>`-> graduated`: Switches portal access to read-only alumni mode. |
| `suspended` | `active`, `withdrawn`, `transferred` | `-> active`: Restores portal login and active roster visibility. |
| `withdrawn` / `transferred` | `active` *(Re-admission)* | Logs re-admission event; requires creating a new `placement` and `term_enrollment`. |
| `graduated` | *(Terminal)* | No further operational transitions permitted. |

### 3.2 Placement (`placements.status`)

* **Rule:** A student may only have **one** active (`assigned`) placement per `academic_year_id`.
* **`provisional` -> `assigned`**: Confirms class/stream/pathway assignment and unlocks `term_enrollments` creation.
* **`provisional` -> `cancelled`**: Cancels pre-term tentative placement.
* **`assigned` -> `reassigned`**: Used for mid-year stream or pathway transfers. Closes the current record (`endedAt = now()`) and inserts a new `placements` row with `status = 'assigned'`.
* **`assigned` -> `completed`**: Executed during end-of-year promotion rollover.

### 3.3 Term Enrollment (`term_enrollments.status`)

| From | Allowed Next | Billing, Attendance & Exam Impact |
| :--- | :--- | :--- |
| `pending_fees` | `enrolled`, `deferred`, `dropped` | **Billing:** Entering `pending_fees` triggers term fee invoice generation.<br>**Access:** Visible on fee statements; optionally restricted from exam cards until fee threshold is met. |
| `enrolled` | `deferred`, `dropped`, `completed` | **Roster:** Includes student in daily attendance sheets, class timetables, and exam mark entry.<br>**Billing:** Ensures term invoice exists (generates immediately if skipped). |
| `deferred` | `enrolled`, `dropped` | **Billing:** Freezes additional term charges and queues fee carry-forward rules.<br>**Roster:** Removes student from active attendance and exams. |
| `dropped` | *(Terminal)* | Sets `droppedAt`, removes from attendance/exams, triggers credit-note/refund evaluation per school policy. |
| `completed` | *(Terminal)* | Locks term assessment scores and enables promotion evaluation. |

---

## 4. Service-Layer State Machine Implementation (TypeScript)

Route all status mutations through explicit transition guards inside a database transaction (`db.transaction`) and dispatch side effects asynchronously via background workers (`pg-boss` / BullMQ) after commit.

```typescript
import { and, eq, inArray } from "drizzle-orm";

// ==========================================
// 1. TRANSITION MATRICES
// ==========================================

export const STUDENT_TRANSITIONS: Record<string, readonly string[]> = {
  pending: ["active", "withdrawn"],
  active: ["suspended", "withdrawn", "transferred", "graduated"],
  suspended: ["active", "withdrawn", "transferred"],
  withdrawn: ["active"], // Re-admission
  transferred: ["active"], // Re-admission
  graduated: [], // Terminal
} as const;

export const PLACEMENT_TRANSITIONS: Record<string, readonly string[]> = {
  provisional: ["assigned", "cancelled"],
  assigned: ["reassigned", "completed"],
  reassigned: [], // Terminal (new placement record created)
  cancelled: [], // Terminal
  completed: [], // Terminal
} as const;

export const TERM_ENROLLMENT_TRANSITIONS: Record<string, readonly string[]> = {
  pending_fees: ["enrolled", "deferred", "dropped"],
  enrolled: ["deferred", "dropped", "completed"],
  deferred: ["enrolled", "dropped"],
  dropped: [], // Terminal
  completed: [], // Terminal
} as const;

export class InvalidStateTransitionError extends Error {
  constructor(entity: string, from: string, to: string) {
    super(`Invalid ${entity} status transition from '${from}' to '${to}'`);
    this.name = "InvalidStateTransitionError";
  }
}

export function assertValidTransition(
  matrix: Record<string, readonly string[]>,
  entity: string,
  fromStatus: string,
  toStatus: string
): void {
  const allowed = matrix[fromStatus] ?? [];
  if (!allowed.includes(toStatus)) {
    throw new InvalidStateTransitionError(entity, fromStatus, toStatus);
  }
}

// ==========================================
// 2. TRANSACTIONAL TRANSITION HELPERS
// ==========================================

interface TransitionContext {
  schoolId: string;
  actorId: string;
  reason?: string;
}

export async function transitionStudentStatus(
  db: any,
  jobQueue: any,
  studentId: string,
  nextStatus: string,
  ctx: TransitionContext
) {
  return await db.transaction(async (tx: any) => {
    const [student] = await tx
      .select()
      .from(students)
      .where(and(eq(students.id, studentId), eq(students.schoolId, ctx.schoolId)))
      .for("update");

    if (!student) throw new Error("Student not found");

    assertValidTransition(STUDENT_TRANSITIONS, "student", student.status, nextStatus);

    const now = new Date();
    const updatePayload: Record<string, unknown> = {
      status: nextStatus,
      updatedAt: now,
    };

    if (nextStatus === "active" && !student.admittedAt) {
      updatePayload.admittedAt = now;
    }

    await tx
      .update(students)
      .set(updatePayload)
      .where(and(eq(students.id, studentId), eq(students.schoolId, ctx.schoolId)));

    await tx.insert(statusAuditLogs).values({
      schoolId: ctx.schoolId,
      entityType: "student",
      entityId: studentId,
      fromStatus: student.status,
      toStatus: nextStatus,
      reason: ctx.reason,
      changedBy: ctx.actorId,
    });

    // Cascade downward when student leaves the school
    if (nextStatus === "withdrawn" || nextStatus === "transferred") {
      const activeEnrollments = await tx
        .select()
        .from(termEnrollments)
        .where(
          and(
            eq(termEnrollments.schoolId, ctx.schoolId),
            eq(termEnrollments.studentId, studentId),
            inArray(termEnrollments.status, ["pending_fees", "enrolled", "deferred"])
          )
        );

      for (const enrollment of activeEnrollments) {
        await tx
          .update(termEnrollments)
          .set({ status: "dropped", droppedAt: now, updatedAt: now })
          .where(eq(termEnrollments.id, enrollment.id));

        await tx.insert(statusAuditLogs).values({
          schoolId: ctx.schoolId,
          entityType: "term_enrollment",
          entityId: enrollment.id,
          fromStatus: enrollment.status,
          toStatus: "dropped",
          reason: `Cascaded from student status change to ${nextStatus}`,
          changedBy: ctx.actorId,
        });
      }
    }

    // Queue asynchronous side effects (portal access sync, notifications, billing)
    await jobQueue.send("student.status.changed", {
      schoolId: ctx.schoolId,
      studentId,
      fromStatus: student.status,
      toStatus: nextStatus,
    });

    return { studentId, fromStatus: student.status, toStatus: nextStatus };
  });
}

export async function transitionTermEnrollmentStatus(
  db: any,
  jobQueue: any,
  enrollmentId: string,
  nextStatus: string,
  ctx: TransitionContext
) {
  return await db.transaction(async (tx: any) => {
    const [enrollment] = await tx
      .select()
      .from(termEnrollments)
      .where(
        and(
          eq(termEnrollments.id, enrollmentId),
          eq(termEnrollments.schoolId, ctx.schoolId)
        )
      )
      .for("update");

    if (!enrollment) throw new Error("Term enrollment not found");

    // Guard: Master student must be active to enroll
    if (nextStatus === "enrolled" || nextStatus === "pending_fees") {
      const [student] = await tx
        .select({ status: students.status })
        .from(students)
        .where(eq(students.id, enrollment.studentId));

      if (student?.status !== "active") {
        throw new Error(`Cannot enroll student with master status '${student?.status}'`);
      }
    }

    assertValidTransition(
      TERM_ENROLLMENT_TRANSITIONS,
      "term_enrollment",
      enrollment.status,
      nextStatus
    );

    const now = new Date();
    const updatePayload: Record<string, unknown> = {
      status: nextStatus,
      updatedAt: now,
    };

    if (nextStatus === "enrolled" && !enrollment.enrolledAt) {
      updatePayload.enrolledAt = now;
    }
    if (nextStatus === "dropped") {
      updatePayload.droppedAt = now;
    }

    await tx
      .update(termEnrollments)
      .set(updatePayload)
      .where(eq(termEnrollments.id, enrollmentId));

    await tx.insert(statusAuditLogs).values({
      schoolId: ctx.schoolId,
      entityType: "term_enrollment",
      entityId: enrollmentId,
      fromStatus: enrollment.status,
      toStatus: nextStatus,
      reason: ctx.reason,
      changedBy: ctx.actorId,
    });

    // Trigger billing or roster side effects via background worker
    await jobQueue.send("term_enrollment.status.changed", {
      schoolId: ctx.schoolId,
      enrollmentId,
      studentId: enrollment.studentId,
      termId: enrollment.termId,
      fromStatus: enrollment.status,
      toStatus: nextStatus,
    });

    return { enrollmentId, fromStatus: enrollment.status, toStatus: nextStatus };
  });
}
```

---

## 5. End-to-End Operational Workflows

1. **New Student Admission**
   * `POST /students` -> Creates `students` row (`pending`).
   * `POST /placements` -> Creates `placements` row (`provisional` or `assigned`).
   * `PATCH /students/:id/status` -> Transitions student `pending` -> `active`.
   * `POST /term-enrollments` -> Creates `term_enrollments` row (`pending_fees`), emitting billing event to generate the term invoice.
   * Fee payment / bursary clearance -> Transitions `term_enrollments` from `pending_fees` -> `enrolled`.
2. **Mid-Term Stream / Pathway Transfer**
   * Transitions existing `placements` row `assigned` -> `reassigned` (`endedAt = now()`).
   * Inserts new `placements` row (`assigned`) for the new stream/pathway.
   * Updates `term_enrollments.placementId` to point to the new placement without resetting fee invoices already paid for the term.
3. **End-of-Year Promotion Rollover (Batch Job)**
   * Transitions current `term_enrollments` (`enrolled` -> `completed`).
   * Transitions current `placements` (`assigned` -> `completed`).
   * Bulk-inserts next academic year `placements` (`provisional` or `assigned`) for promoted students; retains final-year students and transitions their master status `active` -> `graduated`.
