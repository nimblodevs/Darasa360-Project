export function buildOpenApiSpec() {
  return {
    openapi: '3.0.3',
    info: {
      title: 'Darasa360° API',
      version: '1.0.0',
      description:
        'Modular monolith multi-organization school management API: global identity with email confirmation, rotating refresh tokens, optional 2FA, organization/school/campus hierarchy, scoped RBAC, transactional append-only audit logs, and isolation verification.',
    },
    servers: [{ url: '/api', description: 'API Base Path' }],
    tags: [
      { name: 'Health', description: 'Liveness and readiness checks' },
      { name: 'Auth', description: 'Registration, login, refresh-token rotation, logout' },
      { name: 'Users', description: 'Current user profile and active sessions' },
      { name: 'Organizations', description: 'Organizations, schools (STANDALONE / MULTI_CAMPUS), and campuses' },
      { name: 'Memberships & RBAC', description: 'Scoped memberships, roles, permissions, and context switching' },
      { name: 'Students', description: 'Student profiles, enrollment, and guardian links scoped by school and campus' },
      { name: 'Academics', description: 'Dual-curriculum (CBE & IGCSE) years, terms, grades, classes, subjects, and student placements' },
      { name: 'Staff', description: 'Campus-scoped staff directory and teacher class/subject assignments' },
      { name: 'Audit', description: 'Permission-gated append-only audit logs' },
      { name: 'Verification', description: 'Automated isolation and module boundary suite' },
    ],
    components: {
      securitySchemes: {
        BearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
      },
      parameters: {
        ActiveContextHeader: {
          name: 'x-darasa-context',
          in: 'header',
          required: false,
          description: 'Active context descriptor: organizationId|schoolId|campusId',
          schema: { type: 'string' },
        },
      },
    },
    paths: {
      '/health': {
        get: {
          tags: ['Health'],
          summary: 'Liveness check',
          responses: { '200': { description: 'Service healthy' } },
        },
      },
      '/auth/register': {
        post: {
          tags: ['Auth'],
          summary: 'Register global user and send email confirmation requirement',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['email', 'password', 'fullName'],
                  properties: {
                    fullName: { type: 'string', example: 'Amina Mohamed' },
                    email: { type: 'string', format: 'email', example: 'amina@school.ac.ke' },
                    password: { type: 'string', minLength: 10, example: 'StrongPass1' },
                  },
                },
              },
            },
          },
          responses: {
            '201': { description: 'User created; email confirmation required before sign-in' },
            '409': { description: 'Email exists' },
            '429': { description: 'Rate limited' },
          },
        },
      },
      '/auth/verify-email': {
        post: {
          tags: ['Auth'],
          summary: 'Confirm email address using single-use confirmation token',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['token'],
                  properties: {
                    token: { type: 'string' },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'Email verified' },
            '400': { description: 'Invalid or expired confirmation code' },
            '429': { description: 'Rate limited' },
          },
        },
      },
      '/auth/resend-verification': {
        post: {
          tags: ['Auth'],
          summary: 'Request a fresh email confirmation code (rate-limited, non-enumerating)',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['email'],
                  properties: {
                    email: { type: 'string', format: 'email', example: 'amina@school.ac.ke' },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'Accepted (identical response whether or not account exists)' },
            '429': { description: 'Rate limited' },
          },
        },
      },
      '/auth/login': {
        post: {
          tags: ['Auth'],
          summary: 'Authenticate verified credentials and issue access + rotating refresh tokens',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['email', 'password'],
                  properties: {
                    email: { type: 'string', format: 'email', example: 'amina@school.ac.ke' },
                    password: { type: 'string', example: 'StrongPass1' },
                    twoFactorCode: { type: 'string', example: '123456' },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'Authenticated' },
            '401': { description: 'Invalid credentials or 2FA required' },
            '403': { description: 'EMAIL_NOT_VERIFIED — confirm email before signing in' },
            '429': { description: 'Rate limited' },
          },
        },
      },
      '/auth/refresh': {
        post: {
          tags: ['Auth'],
          summary: 'Rotate opaque refresh token with reuse detection',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['refreshToken'],
                  properties: {
                    refreshToken: { type: 'string' },
                  },
                },
              },
            },
          },
          responses: { '200': { description: 'New token pair issued' }, '401': { description: 'Expired, revoked, or reused token' } },
        },
      },
      '/auth/logout': {
        post: {
          tags: ['Auth'],
          summary: 'Revoke active session',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Session revoked' } },
        },
      },
      '/auth/2fa/enroll': {
        post: {
          tags: ['Auth'],
          summary: 'Begin optional 2FA authenticator setup',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Base32 secret and otpauth URI generated' } },
        },
      },
      '/auth/2fa/verify': {
        post: {
          tags: ['Auth'],
          summary: 'Verify 6-digit authenticator code and enable 2FA with recovery codes',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: '2FA enabled and recovery codes issued' } },
        },
      },
      '/auth/2fa/disable': {
        post: {
          tags: ['Auth'],
          summary: 'Disable 2FA after confirming current password',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: '2FA disabled' } },
        },
      },
      '/users/me': {
        get: {
          tags: ['Users'],
          summary: 'Get current user profile and active context',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Current user profile' } },
        },
        patch: {
          tags: ['Users'],
          summary: 'Update current user full name',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Profile updated' } },
        },
      },
      '/users/me/sessions': {
        get: {
          tags: ['Users'],
          summary: 'List active and recent sessions for current user',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Sessions list' } },
        },
      },
      '/users/me/sessions/{sessionId}/revoke': {
        post: {
          tags: ['Users'],
          summary: 'Revoke a specific session belonging to current user',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Session revoked' } },
        },
      },
      '/me/contexts': {
        get: {
          tags: ['Memberships & RBAC'],
          summary: 'List authorized organization, school, and campus contexts for switcher',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Authorized contexts' } },
        },
      },
      '/me/contexts/switch': {
        post: {
          tags: ['Memberships & RBAC'],
          summary: 'Switch active context and audit ContextSwitched event',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Validated context returned' }, '403': { description: 'FORBIDDEN_SCOPE' } },
        },
      },
      '/organizations': {
        post: {
          tags: ['Organizations'],
          summary: 'Create organization (SINGLE or MULTIPLE schools) with optional initial schools in one transaction',
          security: [{ BearerAuth: [] }],
          responses: { '201': { description: 'Organization (and optional initial schools/campuses) created' } },
        },
      },
      '/organizations/{id}': {
        get: {
          tags: ['Organizations'],
          summary: 'Read organization and school count (scoped)',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Organization detail' }, '403': { description: 'Cross-organization denied' } },
        },
        patch: {
          tags: ['Organizations'],
          summary: 'Update organization name or switch between SINGLE and MULTIPLE schools structure',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Organization updated' }, '409': { description: 'TOO_MANY_SCHOOLS' } },
        },
      },
      '/organizations/{organizationId}/schools': {
        post: {
          tags: ['Organizations'],
          summary: 'Create school and auto-create exactly one default campus in same transaction',
          security: [{ BearerAuth: [] }],
          responses: { '201': { description: 'School + default campus created' } },
        },
        get: {
          tags: ['Organizations'],
          summary: 'List schools in organization (scoped)',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Scoped schools' } },
        },
      },
      '/schools/{schoolId}': {
        get: {
          tags: ['Organizations'],
          summary: 'Read school',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'School record' } },
        },
        patch: {
          tags: ['Organizations'],
          summary: 'Update school metadata or status',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'School updated' } },
        },
      },
      '/schools/{schoolId}/campuses': {
        post: {
          tags: ['Organizations'],
          summary: 'Create campus (MULTI_CAMPUS schools only)',
          security: [{ BearerAuth: [] }],
          responses: { '201': { description: 'Campus created' }, '400': { description: 'STANDALONE_SCHOOL' } },
        },
        get: {
          tags: ['Organizations'],
          summary: 'List campuses within active scope',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Scoped campuses' } },
        },
      },
      '/campuses/{campusId}': {
        patch: {
          tags: ['Organizations'],
          summary: 'Update campus',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Campus updated' } },
        },
      },
      '/campuses/{campusId}/deactivate': {
        post: {
          tags: ['Organizations'],
          summary: 'Deactivate campus (blocked if default or has active dependents)',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Campus deactivated' }, '409': { description: 'Default or dependent guard triggered' } },
        },
      },
      '/schools/{schoolId}/memberships': {
        post: {
          tags: ['Memberships & RBAC'],
          summary: 'Add user membership (school or campus scope) and initial role',
          security: [{ BearerAuth: [] }],
          responses: { '201': { description: 'Membership created' } },
        },
        get: {
          tags: ['Memberships & RBAC'],
          summary: 'List memberships for school',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Memberships list' } },
        },
      },
      '/memberships/{id}/roles': {
        post: {
          tags: ['Memberships & RBAC'],
          summary: 'Assign RBAC role to membership (audited)',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Role assigned' } },
        },
      },
      '/memberships/{id}/roles/{roleId}': {
        delete: {
          tags: ['Memberships & RBAC'],
          summary: 'Remove RBAC role from membership (audited)',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Role removed' } },
        },
      },
      '/rbac/roles': {
        get: {
          tags: ['Memberships & RBAC'],
          summary: 'List system and organization custom roles with effective permissions',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Roles and permissions matrix' } },
        },
        post: {
          tags: ['Memberships & RBAC'],
          summary: 'Create a custom role scoped to the active organization (requires membership.role.assign)',
          security: [{ BearerAuth: [] }],
          responses: { '201': { description: 'Custom role created' }, '409': { description: 'Role key exists' } },
        },
      },
      '/rbac/roles/{roleId}': {
        patch: {
          tags: ['Memberships & RBAC'],
          summary: 'Update custom role name, description, or default scope',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Role updated' }, '400': { description: 'System role locked' } },
        },
        delete: {
          tags: ['Memberships & RBAC'],
          summary: 'Delete a custom role and remove its assignments in the active organization',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Role deleted' }, '400': { description: 'System role locked' } },
        },
      },
      '/rbac/roles/{roleId}/permissions': {
        patch: {
          tags: ['Memberships & RBAC'],
          summary: 'Update effective permissions for a custom or system role within the active organization',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Role permissions updated' }, '400': { description: 'Locked permissions or invalid key' } },
        },
      },
      '/rbac/roles/{roleId}/permissions/reset': {
        post: {
          tags: ['Memberships & RBAC'],
          summary: 'Reset a system role back to default permissions for the active organization',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Role permissions reset' } },
        },
      },
      '/audit-logs': {
        get: {
          tags: ['Audit'],
          summary: 'Query append-only audit logs within authorized scope (requires audit.read)',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Audit logs page' }, '403': { description: 'Missing audit.read' } },
        },
      },
      '/verification/isolation-suite': {
        post: {
          tags: ['Verification'],
          summary: 'Run automated positive/negative isolation and boundary verification suite',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'IsolationSuiteReport' } },
        },
      },
      '/schools/{schoolId}/students': {
        get: {
          tags: ['Students'],
          summary: 'List students in school within active campus scope (requires student.read)',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Paged students and summary stats' }, '403': { description: 'Forbidden scope or permission' } },
        },
        post: {
          tags: ['Students'],
          summary: 'Enroll a new student (requires student.create)',
          security: [{ BearerAuth: [] }],
          responses: { '201': { description: 'Student enrolled' }, '409': { description: 'Duplicate admission number' } },
        },
      },
      '/schools/{schoolId}/students/seed-sample': {
        post: {
          tags: ['Students'],
          summary: 'Seed sample student records and guardians into active school',
          security: [{ BearerAuth: [] }],
          responses: { '201': { description: 'Sample students created' } },
        },
      },
      '/students/{studentId}': {
        get: {
          tags: ['Students'],
          summary: 'Read student profile and linked guardians',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Student record with guardians' }, '404': { description: 'Not found in scope' } },
        },
        patch: {
          tags: ['Students'],
          summary: 'Update student profile, campus assignment, or enrollment status',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Student updated' } },
        },
        delete: {
          tags: ['Students'],
          summary: 'Soft-delete (archive) a student record (requires student.delete)',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Student archived' } },
        },
      },
      '/students/{studentId}/guardians': {
        post: {
          tags: ['Students'],
          summary: 'Create and link a guardian to a student',
          security: [{ BearerAuth: [] }],
          responses: { '201': { description: 'Guardian linked' } },
        },
      },
      '/students/{studentId}/guardians/{guardianId}': {
        delete: {
          tags: ['Students'],
          summary: 'Unlink a guardian from a student (soft-delete)',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Guardian unlinked' } },
        },
      },
      '/schools/{schoolId}/academics': {
        get: {
          tags: ['Academics'],
          summary: 'Load academic overview (curricula, years, terms, grades, classes, subjects, enrollments)',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Scoped academics overview' } },
        },
      },
      '/schools/{schoolId}/academics/seed-sample': {
        post: {
          tags: ['Academics'],
          summary: 'Seed sample CBE & IGCSE academic foundation and auto-place matching students',
          security: [{ BearerAuth: [] }],
          responses: { '201': { description: 'Sample academics seeded' } },
        },
      },
      '/schools/{schoolId}/curricula': {
        post: {
          tags: ['Academics'],
          summary: 'Enable or disable CBE or IGCSE at school or campus level',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Curriculum updated' } },
        },
      },
      '/schools/{schoolId}/academic-years': {
        post: {
          tags: ['Academics'],
          summary: 'Create academic year (optionally set current)',
          security: [{ BearerAuth: [] }],
          responses: { '201': { description: 'Academic year created' } },
        },
      },
      '/academic-years/{yearId}/activate': {
        post: {
          tags: ['Academics'],
          summary: 'Activate academic year as current (single-current partial unique rule)',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Academic year activated' } },
        },
      },
      '/schools/{schoolId}/terms': {
        post: {
          tags: ['Academics'],
          summary: 'Create term inside an open academic year',
          security: [{ BearerAuth: [] }],
          responses: { '201': { description: 'Term created' } },
        },
      },
      '/terms/{termId}/status': {
        patch: {
          tags: ['Academics'],
          summary: 'Update term status or set active (rejects modifying CLOSED terms)',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Term updated' }, '409': { description: 'TERM_CLOSED' } },
        },
      },
      '/schools/{schoolId}/grades': {
        post: {
          tags: ['Academics'],
          summary: 'Create grade level for CBE, IGCSE, or shared track',
          security: [{ BearerAuth: [] }],
          responses: { '201': { description: 'Grade level created' } },
        },
      },
      '/schools/{schoolId}/classes': {
        post: {
          tags: ['Academics'],
          summary: 'Create class/stream scoped to campus and grade level',
          security: [{ BearerAuth: [] }],
          responses: { '201': { description: 'Class created' } },
        },
      },
      '/schools/{schoolId}/subjects': {
        post: {
          tags: ['Academics'],
          summary: 'Create subject with optional syllabus reference (CBE/IGCSE/SHARED)',
          security: [{ BearerAuth: [] }],
          responses: { '201': { description: 'Subject created' } },
        },
      },
      '/schools/{schoolId}/enrollments': {
        post: {
          tags: ['Academics'],
          summary: 'Place student into a class for an academic year',
          security: [{ BearerAuth: [] }],
          responses: { '201': { description: 'Student placed' } },
        },
      },
      '/enrollments/{enrollmentId}/transition': {
        post: {
          tags: ['Academics'],
          summary: 'Promote, transfer, withdraw, or graduate a student enrollment',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Enrollment transitioned' } },
        },
      },
      '/schools/{schoolId}/staff': {
        get: {
          tags: ['Staff'],
          summary: 'List staff directory and active teacher assignments in scope',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Staff list' } },
        },
        post: {
          tags: ['Staff'],
          summary: 'Create a staff profile',
          security: [{ BearerAuth: [] }],
          responses: { '201': { description: 'Staff profile created' } },
        },
      },
      '/schools/{schoolId}/staff/seed-sample': {
        post: {
          tags: ['Staff'],
          summary: 'Seed sample Kenyan staff and teachers',
          security: [{ BearerAuth: [] }],
          responses: { '201': { description: 'Sample staff created' } },
        },
      },
      '/staff/{staffId}': {
        patch: {
          tags: ['Staff'],
          summary: 'Update staff profile details or status',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Staff updated' } },
        },
        delete: {
          tags: ['Staff'],
          summary: 'Archive (soft-delete) staff profile and assignments',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Staff archived' } },
        },
      },
      '/staff/{staffId}/assignments': {
        post: {
          tags: ['Staff'],
          summary: 'Assign teacher as class or subject teacher',
          security: [{ BearerAuth: [] }],
          responses: { '201': { description: 'Teacher assigned' } },
        },
      },
      '/staff/{staffId}/assignments/{assignmentId}': {
        delete: {
          tags: ['Staff'],
          summary: 'Remove a teacher assignment (soft-delete)',
          security: [{ BearerAuth: [] }],
          responses: { '200': { description: 'Assignment removed' } },
        },
      },
    },
  };
}
