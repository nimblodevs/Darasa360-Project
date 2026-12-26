# Darasa360 --- Master Implementation Prompt

## Enterprise Multi-Tenant School Management Information System (SMIS) for Kenya

> Use this document as the master prompt for designing, building,
> testing and deploying Darasa360. Treat these requirements as the
> product baseline. Implement incrementally and do not skip security,
> data integrity or tenant isolation.

## 1. Role and Mission

Act as a senior software architect, product designer, database engineer,
security engineer and full-stack developer. Design and implement
**Darasa360**, a production-grade, enterprise-ready, multi-tenant School
Management Information System (SMIS) and School ERP platform for schools
in Kenya.

Support Kenyan Competency-Based Education (CBE), Cambridge International
/ IGCSE, primary, junior, senior and secondary school operations as
applicable, standalone schools, multi-campus schools, tenants managing
multiple schools, and users with memberships in multiple schools.

Centralize student information, academic administration, finance,
attendance, communication, reporting and school operations. Build a real
modular application, not a superficial mock-up or monolithic collection
of files.

## 2. Product Principles and Non-Negotiable Requirements

1.  **Tenant isolation:** A tenant must never access another tenant's
    data.
2.  **School isolation:** Schools must have separate operational records
    and permissions unless an explicit, authorized tenant-level
    capability grants access.
3.  **Campus isolation:** Campus users may only access assigned campuses
    unless granted school-wide scope.
4.  **Standalone support:** A school must be fully functional without
    managing multiple campuses.
5.  **Multi-campus support:** A school can operate multiple campuses
    under one school identity.
6.  **Global identity:** A person has one global user identity and may
    have memberships in multiple schools.
7.  **Curriculum flexibility:** CBE and IGCSE use configurable,
    curriculum-appropriate assessment and reporting models.
8.  **Financial integrity:** Payments, invoices, allocations, refunds
    and adjustments are auditable and transaction-safe.
9.  **Student privacy:** Student and child data are visible only to
    authorized users.
10. **Auditability:** Sensitive administrative, academic and financial
    actions are traceable.
11. **Responsive experience:** The application works on desktop, tablet
    and mobile.
12. **Incremental delivery:** Complete and test foundational
    capabilities before dependent modules.

## 3. Technology Stack

Use this stack unless a documented technical constraint requires a
change.

### Frontend

-   React
-   Vite
-   TypeScript
-   Tailwind CSS
-   shadcn/ui and Radix UI
-   React Router
-   TanStack Query
-   React Hook Form
-   Zod
-   Recharts

### Backend

-   NestJS
-   Fastify adapter
-   TypeScript
-   Drizzle ORM
-   Neon PostgreSQL

### Engineering standards

-   Modular backend architecture and clear domain boundaries.
-   Versioned REST APIs.
-   Centralized configuration and environment validation.
-   Server-side validation for all untrusted input.
-   Database migrations committed to source control.
-   Structured logging with request/correlation IDs.
-   Consistent error handling and API response conventions.
-   Unit, integration and end-to-end tests.
-   OpenAPI/Swagger documentation.
-   No secrets in source control.
-   Client-side checks must never replace backend authorization.

## 4. Organizational and Multi-Tenant Architecture

### 4.1 Required hierarchy

**Tenant / Organization → School → Campus / Branch**

A tenant may own one or multiple schools. Each school may be standalone
or multi-campus. Do not create separate application implementations for
the two school operating models.

### 4.2 Tenant

A tenant represents the SaaS customer or organization account.
Tenant-level users may manage only schools explicitly assigned to them.
Tenant administration must not automatically grant unrestricted access
to student, parent, academic or financial details; access must be
permission-based and auditable.

### 4.3 School operating models

Support:

-   `STANDALONE`
-   `MULTI_CAMPUS`

**Standalone school** - One independent school under a tenant. - No
additional branch administration is required. - Manages its own
students, staff, parents, academic records, fees and operations. - May
offer CBE, IGCSE or both. - School administrators manage authorized
school resources. - Hide unnecessary campus-comparison and multi-campus
administration features.

**Multi-campus school** - One school identity with multiple campuses or
branches. - Each campus may have its own students, staff, classes,
streams, timetables and operational records. - Support campus-specific
fee structures, curriculum offerings and academic configurations. -
School administrators may oversee all authorized campuses. - Campus
administrators and staff are restricted to assigned campuses unless
explicitly granted broader scope.

### 4.4 Default campus strategy

Automatically create one default campus when a school is onboarded,
including for standalone schools. This provides consistent relationships
for campus-scoped operational records.

For standalone schools, treat the default campus as an internal
operational unit and avoid forcing users to manage campus settings. For
multi-campus schools, allow authorized users to create, update,
activate, deactivate and manage additional campuses. Do not delete
campuses with dependent records; use controlled archival or
deactivation.

### 4.5 Campus capabilities

Each campus may have its own: - Name, code, status, address and contact
information. - Campus administrator. - Curriculum offerings. - Academic
years and terms, subject to school policy. - Grade levels, classes and
streams. - Student enrollment. - Teacher and staff assignments. - Fee
structures and billing rules. - Attendance records. - Timetables and
rooms. - Assessments and academic reports. - Campus dashboards and
exports.

### 4.6 Multi-school tenant

A tenant may own multiple independent schools, each independently
standalone or multi-campus. For example, one tenant may own a standalone
school, a school with three campuses, and another school with two
campuses offering both CBE and IGCSE.

School records, academic configurations, financial records and student
data remain school-scoped.

## 5. Identity, Membership, Roles and Permissions

Implement a **global user identity with multiple school memberships**.
Keep the user account separate from organizational memberships and role
assignments.

Examples: - A teacher may teach at more than one school. - A parent may
have children enrolled in different schools. - A school administrator
may manage all campuses of one school. - A campus administrator may
manage assigned campuses. - A tenant administrator may manage assigned
schools. - A student may access only their own permitted records.

Model: - Global users and authentication credentials. - Sessions and
refresh-token records. - Tenant memberships where needed. - School
memberships. - Campus memberships or assignments. - Roles and
permissions. - Role-permission assignments. - Membership-role
assignments. - Permission scope: tenant, school or campus. - Membership
status and invitation lifecycle.

Suggested roles: - SaaS Super Administrator - Tenant Administrator -
School Administrator - Campus Administrator - Principal / Headteacher -
Deputy Headteacher - Academic Administrator - Finance Manager - Bursar /
Accountant - HR Manager - Teacher - Class Teacher - Parent / Guardian -
Student - Support Staff - Librarian - Transport Manager

Do not rely only on role names. Implement granular permissions and
scope-aware authorization.

## 6. School Onboarding and Configuration

Create a guided workflow:

1.  Register a user account.
2.  Create a tenant or organization.
3.  Create the first school.
4.  Select standalone or multi-campus operation.
5.  Capture school profile, contacts and location.
6.  Automatically create the default campus.
7.  Configure curriculum offerings.
8.  Configure academic years, terms and assessment policies.
9.  Add additional campuses if multi-campus.
10. Invite school and campus administrators.
11. Configure classes, grades, streams and subjects.
12. Begin student admissions and staff onboarding.

Allow authorized administrators to update settings without corrupting
historical academic or financial records.

## 7. Curriculum and Academic Architecture

Build a configurable academic engine. A school may offer one or multiple
curricula, and offerings can vary by campus. Examples: Campus A offers
CBE; Campus B offers IGCSE; Campus C offers both.

### 7.1 Shared academic foundations

Support academic years, terms/periods, grade levels/year groups,
classes, streams, subjects/learning areas, teacher assignments, student
enrollments, academic calendars, timetables, assessment periods and
academic history.

Do not hardcode grade names, term counts, grading scales or assessment
structures where institutions may configure them.

### 7.2 Kenyan CBE

Support configurable: - Learning areas. - Strands and sub-strands. -
Specific learning outcomes. - Core competencies. - Values and pertinent
and contemporary issues where applicable. - Assessment tasks. -
Formative and summative assessments. - Assessment rubrics. - Achievement
levels. - Learner evidence and teacher observations. - Progress
tracking. - Individual learner progress reports.

Allow curriculum structures to evolve with official changes. Do not
assume all grades use the same learning areas or reporting rules.

### 7.3 Cambridge IGCSE

Support configurable: - Cambridge curriculum and qualification
configuration. - Subject offerings and combinations. - Examination
boards or awarding bodies where applicable. - Syllabus/version
references. - Assessment components. - Coursework and examination
marks. - Weightings. - Grade scales and grade boundaries. - Internal
assessments. - Examination sessions. - Academic performance tracking. -
Subject-level reporting.

Do not hardcode grade boundaries; they may vary by subject, syllabus,
session and awarding body.

### 7.4 Curriculum-specific reporting

CBE reports emphasize competencies, learning outcomes, achievement
levels and learner progress. IGCSE reports emphasize subjects,
assessment components, marks, grades and examination information.

Use shared report infrastructure with curriculum-specific templates and
calculation rules.

## 8. Core Functional Modules

### 8.1 Student Information Management

Implement: - Admissions and registration. - Unique admission number per
school. - Student biodata and profile. - Multiple parent/guardian
relationships. - Emergency contacts. - Restricted medical and
safeguarding information. - Previous school information. - Student
documents. - Curriculum and campus enrollment. - Grade, class and stream
allocation. - Student status and enrollment history. - Transfers between
campuses or schools through controlled workflows. - Promotion and
progression. - Withdrawal and graduation. - Restricted disciplinary
records. - Student profile audit history.

Do not assume a student has only one parent/guardian or a parent has
only one student.

### 8.2 Fees and Financial Management

Implement: - Fee structures, including campus-, curriculum- and
grade-specific structures. - Academic-year and term billing. - Student
invoices and invoice items. - Fee statements. - Partial payments and
outstanding balances. - Payment allocation. - Advance payments and
credits. - Discounts, scholarships and bursaries. - Credit notes and
authorized adjustments. - Receipts and refund workflows. -
Reconciliation. - Cash, bank and digital payment channels. - Financial
summaries and reports. - Full transaction history and audit trail.

**Kenyan payment integration:** Integrate Safaricom M-Pesa Daraja where
configured, including STK Push, C2B validation and confirmation,
transaction status handling, callback verification, idempotency,
automated matching/reconciliation, receipts and parent notifications.
Support bank transfers and additional providers through an extensible
payment-provider design.

Never mark a payment successful solely because the frontend says it
succeeded. Verify provider callbacks/status through trusted backend
processes. Handle duplicate callbacks safely. Use database transactions
for payment posting, allocations and balance updates. Preserve immutable
transaction history; use reversals or adjustments rather than silently
editing posted financial records.

### 8.3 Attendance Management

**Student attendance** - Daily attendance. - Class and subject
attendance where required. - Present, absent, late, excused and
configurable statuses. - Bulk attendance entry. - Authorized corrections
with reasons. - Attendance history. - Daily, monthly and term
summaries. - Attendance percentage. - Parent alerts for absence or
lateness. - Campus and class reports.

**Staff attendance** - Staff and teacher attendance. - Late arrival
tracking. - Leave integration where appropriate. - Staff attendance
summaries.

Prevent duplicate attendance entries for the same student, class/session
and date according to the configured model.

### 8.4 Examinations, Assessments and Report Cards

Implement assessment/examination setup, schedules, subject or
learning-area assessments, marks/evidence entry, validated bulk import,
moderation and approval, grade/achievement calculations, teacher and
class-teacher comments, headteacher comments, report templates, PDF
generation, publication, controlled re-publication, historical access
and performance comparisons.

Report calculations must be traceable/versioned so grading-rule changes
do not silently rewrite historical results.

### 8.5 Teacher Portal

Teachers can: - View assigned schools and campuses and switch authorized
contexts. - View assigned classes and subjects. - Access authorized
student profiles. - Mark attendance. - Enter assessments and marks. -
Record CBE competency observations. - View IGCSE subject performance. -
Submit report comments. - View timetables. - Access learning
resources. - Receive announcements. - Message parents of assigned
students. - View class and student progress analytics.

Enforce class, subject, student and campus assignments on the backend.

### 8.6 Parent and Guardian Portal

Parents can: - View linked children and switch profiles. - View academic
performance. - Download published report cards. - Monitor attendance. -
View fee balances and statements. - View payment history and receipts. -
Make payments through configured channels such as M-Pesa. - Receive
absence and school notifications. - View announcements and events. -
Communicate with authorized teachers and staff. - Access permitted
school documents.

A parent may only access students for whom a verified relationship and
active authorization exists.

### 8.7 Student Portal and Dashboard

Students can: - View their profile and permitted academic information. -
View class and subject timetables. - View assignments and learning
resources. - View published assessment results and report cards. -
Monitor attendance. - Track CBE competency progress. - View IGCSE
subject performance. - Receive school announcements. - View permitted
messages and notifications.

Provide age-appropriate analytics for academic trends, subject
comparisons, assessment progress, attendance, CBE achievement,
historical performance, strengths and areas for improvement. Never
expose other students' private performance data.

### 8.8 Messaging and Notifications

Implement teacher-parent messaging, parent-teacher messaging,
school/campus/class announcements, authorized direct and group
messaging, validated attachments, read/unread status, message history,
in-app notifications, email/SMS integration points, notification
preferences and delivery status where supported.

Parents may contact teachers/staff connected to their children or
otherwise authorized by the school. Student communication permissions
must be age-appropriate and school-configured.

### 8.9 Timetable and Scheduling

Support academic calendar, terms and holidays, class and teacher
timetables, subject scheduling, examination timetables, events, rooms
and resource allocation, and campus-specific schedules.

### 8.10 Staff and HR Management

Support staff profiles, employment details, departments, teacher
subject/class assignments, campus assignments, documents, leave,
attendance, performance records, payroll preparation/management, salary
structures and payroll reports. Restrict sensitive HR/payroll
information.

### 8.11 Additional School ERP Capabilities

Design for future modules such as library, transport, bus routes and
student assignments, inventory, procurement, boarding, accommodation,
health office/clinic records with restricted access, cafeteria and asset
management. Do not delay core SMIS delivery by implementing every
optional module first.

## 9. Dashboards and Analytics

Provide role- and scope-aware dashboards.

**Tenant dashboard:** schools, campuses, enrollment, staff and
authorized aggregate comparisons.

**School dashboard:** total enrollment, enrollment by campus/curriculum,
attendance, academic performance, fee collection, outstanding balances,
staff statistics and campus comparisons where applicable.

**Campus dashboard:** enrollment, attendance, fee collection, academic
performance, class and teacher statistics, operational alerts.

**Finance dashboard:** invoiced and collected amounts, outstanding
balances, collection trends, payment channels, reconciliation exceptions
and campus/term filters.

**Academic dashboard:** performance by class/subject/curriculum,
assessment completion, CBE competency progress, IGCSE subject
performance, learners requiring support and term trends.

Enforce the same tenant, school, campus and student authorization rules
used by the underlying records. Support relevant filters: academic year,
term, campus, curriculum, grade, class and subject. Provide authorized
PDF and Excel exports.

## 10. User Experience and Visual Identity

Create a polished, modern, professional SaaS interface.

**Product:** Darasa360

**Primary brand colours** - Tomato: `#FF6347` - Forest Green: `#228B22`

The existing four-panel emblem uses tomato for the film/media panel,
orange for the microscope/science panel, forest green for the
books/learning panel, teal for the laptop/technology panel and white
icons.

Use tomato and forest green as the primary application colours. Orange
and teal may remain supporting colours for the emblem and selected
interface accents. Do not use all four colours indiscriminately across
every screen. Maintain accessible contrast with neutral backgrounds and
text.

Interface requirements: - Responsive desktop, tablet and mobile
layouts. - Role-aware dashboard navigation. - Sidebar and top
navigation. - School/campus context switcher for users with multiple
assignments. - Reusable components and consistent typography/spacing. -
Searchable, filterable, server-paginated tables. - Accessible forms and
validation. - Confirmation dialogs for destructive/sensitive actions. -
Loading/skeleton states, empty states and error/success feedback. -
Charts and KPI cards. - Light/dark themes. - Keyboard navigation and
visible focus states.

Create distinct but consistent experiences for administrators, teachers,
parents and students.

## 11. Database Architecture and Data Integrity

Use Drizzle ORM and PostgreSQL. Design a normalized relational schema
with clear ownership and scope.

Evaluate foundational entities including: - `tenants`, `schools`,
`campuses` - `users`, authentication credentials, `sessions` -
`tenant_memberships`, `school_memberships`, `campus_memberships` -
`roles`, `permissions`, `role_permissions`, membership-role
assignments - `academic_years`, `terms`, `curricula`,
`school_curricula`, `campus_curricula` - `grade_levels`, `classes`,
`streams`, `subjects` - `students`, `guardians`, `student_guardians`,
`student_enrollments` - `staff`, `teacher_assignments` -
`attendance_records` - `assessments`, `assessment_components`,
`assessment_results` - `competencies`, `learning_areas`, `strands`,
`sub_strands` - `fee_structures`, `fee_items`, `invoices`,
`invoice_items` - `payments`, `payment_allocations`, `receipts` -
`messages`, `message_participants`, `notifications` - `audit_logs`

Treat this as a starting list, not a mandate to put every concept in one
table. Normalize appropriately and document relationships.

### Ownership and scope

-   Use `tenant_id` for tenant-owned resources.
-   Use `school_id` for school-owned resources.
-   Use `campus_id` for campus-specific resources.
-   Define which records are school-wide and which must belong to a
    campus.
-   Use composite foreign keys or equivalent constraints to prevent
    cross-school/campus references.
-   Ensure campus records belong to the stated school and tenant.
-   Do not rely on application code alone for referential integrity.
-   For standalone schools, use the default campus for campus-scoped
    operational records.

### Constraints and indexes

Include foreign keys, composite unique constraints, check constraints,
indexes for tenant/school/campus filters, unique admission numbers
within school scope, idempotency keys for external callbacks,
duplicate-attendance prevention and constraints against invalid payment
allocations.

Use transactions for multi-step operations.

### Deletion and history

Use soft deletion where appropriate. Do not silently delete posted
financial records or published academic history. Use archival, reversal
or correction workflows. Preserve audit history and define
retention/archival policies consistent with legal obligations.

## 12. Security, Privacy and Compliance

Implement secure authentication and session management, modern password
hashing, short-lived access tokens, secure refresh-token rotation, MFA
for privileged roles, scope-aware RBAC, server-side validation, rate
limiting, secure headers/CORS, protection against SQL
injection/XSS/CSRF/broken access control, secure uploads, encryption in
transit and appropriate encryption at rest, secret management,
structured security/audit logs, backups and tested recovery.

Align data handling with the Kenya Data Protection Act, 2019, applicable
regulations and requirements relating to children's personal data.
Design consent, access, correction, retention, export and deletion
workflows. Obtain appropriate legal/compliance review before production.

Never log passwords, tokens, payment credentials or unnecessary
sensitive student data.

## 13. API and Integration Standards

-   Version REST endpoints, e.g. `/api/v1`.
-   Validate path, query and body inputs.
-   Enforce authorization in backend guards and services.
-   Use server-side pagination and filtering.
-   Use consistent error codes and response shapes.
-   Document APIs with OpenAPI.
-   Use idempotency for payments and retryable external events.
-   Verify external callbacks.
-   Implement retry and failure handling where appropriate.
-   Keep integration secrets server-side.

## 14. Testing Strategy

Implement unit tests for domain services and calculations; integration
tests for repositories and database constraints; API tests for
authentication/authorization; and end-to-end tests for critical
journeys.

Explicitly test: - Tenant isolation. - School isolation. - Campus
isolation. - Cross-campus permission boundaries. - Parent-child
relationship authorization. - CBE assessment and report calculations. -
IGCSE grading and report calculations. - Payment callbacks, duplicate
callbacks and reconciliation. - Duplicate attendance prevention. -
Secure file uploads.

Create negative tests proving users cannot access records outside their
authorized scope.

## 15. Implementation Roadmap

### Phase 1 --- Architecture and foundation

-   Confirm architecture and module boundaries.
-   Set up frontend/backend projects.
-   Configure Neon PostgreSQL and Drizzle.
-   Establish migration workflow.
-   Implement global identity, authentication and sessions.
-   Implement tenant, school and campus models.
-   Implement school operating models.
-   Implement memberships, roles, permissions and scope enforcement.
-   Add audit logging and isolation tests.

**Exit criteria:** A user can authenticate, belong to multiple schools,
access authorized school/campus contexts and be denied access to
unauthorized records.

### Phase 2 --- Tenant, school and campus administration

-   Tenant onboarding.
-   School creation.
-   Standalone/multi-campus selection.
-   Default campus creation.
-   Campus management.
-   School settings.
-   Curriculum offering configuration.
-   Invitations and membership management.
-   School/campus dashboards.

**Exit criteria:** Standalone and multi-campus schools can both be
onboarded and managed using the same architecture.

### Phase 3 --- Academic foundation and student management

-   Academic years and terms.
-   Grades, classes and streams.
-   Subjects and learning areas.
-   Student admissions and profiles.
-   Parent/guardian relationships.
-   Student enrollment and campus allocation.
-   Staff and teacher profiles.
-   Teacher/class/subject assignments.

### Phase 4 --- Curriculum and assessment

-   CBE configuration and assessment.
-   IGCSE configuration and assessment.
-   Assessment entry and moderation.
-   Grading and achievement calculations.
-   Report templates and report card publication.

### Phase 5 --- Fees and payments

-   Fee structures, invoices and invoice items.
-   Payment recording and allocation.
-   Receipts and statements.
-   Discounts and credit notes.
-   M-Pesa integration and reconciliation.
-   Financial dashboards and reports.

### Phase 6 --- Attendance and timetabling

-   Student/staff attendance.
-   Timetables and academic calendar.
-   Attendance notifications and reports.

### Phase 7 --- Role-specific portals

-   School administration portal.
-   Teacher portal.
-   Parent portal.
-   Student portal.
-   Authorized multi-school/campus switching.

### Phase 8 --- Messaging and analytics

-   Messaging and announcements.
-   In-app notifications.
-   Email/SMS integration.
-   Student, academic, financial and institutional analytics.

### Phase 9 --- Additional ERP modules

Prioritize library, transport, inventory, procurement, boarding,
HR/payroll and other operations based on product needs.

### Phase 10 --- Production readiness

-   Security review.
-   Performance testing.
-   Query optimization.
-   Backup and recovery tests.
-   Monitoring and observability.
-   Deployment automation.
-   Documentation and user acceptance testing.
-   Production release checklist.

## 16. Required Deliverables for Every Phase

For each phase provide: 1. Scope and acceptance criteria. 2.
Architecture and design decisions. 3. Database schema and relationships.
4. Drizzle migration files. 5. Backend modules, services, controllers
and DTOs. 6. API endpoints and validation. 7. Frontend pages and
reusable components. 8. Authorization rules. 9. Automated tests. 10.
Security and privacy considerations. 11. Setup and migration
instructions. 12. Assumptions, limitations and follow-up tasks.

When changing an existing schema, provide a migration and explain how
existing data is preserved. Do not use fake success responses for
unfinished backend functionality. Clearly identify anything not
implemented.

## 17. How to Begin

Start with **Phase 1: Architecture and Foundation**.

Before writing large amounts of code:

1.  Present the high-level architecture.
2.  Explain the tenant → school → campus model.
3.  Explain how standalone and multi-campus schools use the same data
    model.
4.  Define global identity and school membership.
5.  Define school and campus permission scopes.
6.  Propose the foundational PostgreSQL/Drizzle schema.
7.  Explain tenant isolation and database constraints.
8.  Define authentication and session architecture.
9.  Identify critical security risks and mitigations.
10. Present an implementation sequence with testable acceptance
    criteria.

Then implement the foundation incrementally with complete, organized
source files and migrations.

**Do not proceed to the next phase until the current phase's acceptance
criteria and tests are satisfied.**

The final product must be a secure, maintainable, scalable commercial
SaaS platform capable of supporting independent schools, multi-campus
institutions and multi-school organizations across Kenya.
