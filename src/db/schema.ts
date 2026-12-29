import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const organizations = pgTable('organizations', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  type: text('type').notNull().default('school'), // 'school' | 'college' | 'business' | 'organization'
  code: text('code').notNull().unique(),
  tagline: text('tagline').default('Excellence Through Presence'),
  logoUrl: text('logo_url'),
  primaryColor: text('primary_color').notNull().default('#0F2942'),
  timezone: text('timezone').notNull().default('UTC'),
  address: text('address'),
  phone: text('phone'),
  email: text('email'),
  website: text('website'),
  missionStatement: text('mission_statement').default(
    'Delivering excellence through integrity, accountability, and presence.',
  ),
  coreValues: text('core_values').default('Trust · Integrity · Care · Excellence'),
  authorizedSignatureUrl: text('authorized_signature_url'),
  idCardTemplate: text('id_card_template').notNull().default('split-wave'), // 'split-wave' | 'centered-crest' | 'minimal-wave'
  notifyArrival: boolean('notify_arrival').notNull().default(true),
  notifyDeparture: boolean('notify_departure').notNull().default(true),
  notifyLate: boolean('notify_late').notNull().default(true),
  notifyAbsence: boolean('notify_absence').notNull().default(true),
  notifyMissingCheckout: boolean('notify_missing_checkout').notNull().default(true),
  sessionTimeoutMinutes: integer('session_timeout_minutes').notNull().default(60),
  status: text('status').notNull().default('active'), // 'active' | 'pending' | 'suspended'
  planTier: text('plan_tier').notNull().default('starter'), // 'starter' | 'growth' | 'enterprise'
  maxSeats: integer('max_seats').notNull().default(500),
  registrationNumber: text('registration_number'),
  industry: text('industry'),
  academicYear: text('academic_year'),
  openingTime: text('opening_time').notNull().default('08:00'),
  closingTime: text('closing_time').notNull().default('16:00'),
  ownerName: text('owner_name'),
  ownerEmail: text('owner_email'),
  ownerPhone: text('owner_phone'),
  expectedStudents: integer('expected_students'),
  expectedStaff: integer('expected_staff'),
  campusLat: text('campus_lat'),
  campusLng: text('campus_lng'),
  geofenceEnabled: boolean('geofence_enabled').notNull().default(false),
  geofenceRadiusMeters: integer('geofence_radius_meters').notNull().default(250),
  campusPlaceLabel: text('campus_place_label'),
  isFreeSchool: boolean('is_free_school').notNull().default(false),
  principalName: text('principal_name'),
  schoolSubtype: text('school_subtype'), // 'primary' | 'secondary' | 'combined' | 'college' | 'university'
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  index('idx_organizations_type_status').on(table.type, table.status),
]);

export const categoryTypes = pgTable(
  'category_types',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    slug: text('slug').notNull(), // e.g. 'department' | 'class' | 'group' | custom slug
    label: text('label').notNull(),
    pluralLabel: text('plural_label').notNull(),
    color: text('color').notNull().default('#356DF3'),
    isSystem: boolean('is_system').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('idx_category_types_org_slug').on(table.organizationId, table.slug),
    index('idx_category_types_org').on(table.organizationId),
  ],
);

export const departments = pgTable(
  'departments',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    kind: text('kind').notNull().default('department'), // references category_types.slug ('department' | 'class' | 'group' | custom)
    code: text('code').notNull(),
    leadName: text('lead_name'),
    description: text('description'),
    color: text('color').notNull().default('#356DF3'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_departments_org').on(table.organizationId)],
);

export const idCardTemplates = pgTable(
  'id_card_templates',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    baseBlueprint: text('base_blueprint').notNull().default('split-wave'), // 'split-wave' | 'centered-crest' | 'minimal-wave'
    primaryColor: text('primary_color').notNull().default('#0B3B8C'),
    secondaryColor: text('secondary_color').notNull().default('#2563EB'),
    accentTextColor: text('accent_text_color').notNull().default('#7DD3FC'),
    cardBgColor: text('card_bg_color').notNull().default('#FFFFFF'),
    showQr: boolean('show_qr').notNull().default(true),
    showBarcode: boolean('show_barcode').notNull().default(true),
    showValues: boolean('show_values').notNull().default(true),
    includeBacks: boolean('include_backs').notNull().default(true),
    targetAudience: text('target_audience').notNull().default('all'), // 'all' | 'student' | 'employee'
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_id_templates_org').on(table.organizationId)],
);

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(), // Firebase Auth UID
  email: text('email').notNull(),
  fullName: text('full_name').notNull().default(''),
  avatarUrl: text('avatar_url'),
  role: text('role').notNull().default('receptionist'), // 'super_admin' | 'admin' | 'hr_management' | 'teacher_supervisor' | 'receptionist'
  organizationId: integer('organization_id').references(() => organizations.id, {
    onDelete: 'set null',
  }),
  assignedDepartmentId: integer('assigned_department_id').references(() => departments.id, {
    onDelete: 'set null',
  }),
  linkedPersonId: integer('linked_person_id'),
  status: text('status').notNull().default('active'), // 'active' | 'inactive' | 'suspended'
  phone: text('phone'),
  phoneVerified: boolean('phone_verified').notNull().default(false),
  mfaEnabled: boolean('mfa_enabled').notNull().default(false),
  mfaSecretEncrypted: text('mfa_secret_encrypted'),
  mfaRecoveryHashes: text('mfa_recovery_hashes'), // JSON array of { hash, salt, used }
  failedLoginAttempts: integer('failed_login_attempts').notNull().default(0),
  lockedUntil: timestamp('locked_until'),
  lastIp: text('last_ip'),
  lastDevice: text('last_device'),
  lastLoginAt: timestamp('last_login_at').defaultNow(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  index('idx_users_org').on(table.organizationId),
  index('idx_users_email').on(table.email),
]);

export const workSchedules = pgTable(
  'work_schedules',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    startTime: text('start_time').notNull().default('08:00'), // HH:MM
    endTime: text('end_time').notNull().default('16:00'), // HH:MM
    graceMinutes: integer('grace_minutes').notNull().default(15),
    earlyDepartureMinutes: integer('early_departure_minutes').notNull().default(15),
    duplicateCooldownMinutes: integer('duplicate_cooldown_minutes').notNull().default(5),
    workDays: text('work_days').notNull().default('[1,2,3,4,5]'), // JSON array of 0=Sun..6=Sat
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_schedules_org').on(table.organizationId)],
);

export const holidays = pgTable(
  'holidays',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    date: text('date').notNull(), // YYYY-MM-DD
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('idx_holidays_org_date').on(table.organizationId, table.date)],
);

export const people = pgTable(
  'people',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    personType: text('person_type').notNull(), // 'student' | 'employee'
    personCode: text('person_code').notNull().unique(), // e.g. STU-2026-0001
    qrToken: text('qr_token').notNull().unique(), // opaque token, zero PII
    tokenVersion: integer('token_version').notNull().default(1),
    fullName: text('full_name').notNull(),
    photoUrl: text('photo_url'),
    gender: text('gender'),
    dateOfBirth: text('date_of_birth'),
    departmentId: integer('department_id').references(() => departments.id, {
      onDelete: 'set null',
    }),
    scheduleId: integer('schedule_id').references(() => workSchedules.id, {
      onDelete: 'set null',
    }),
    classOrGrade: text('class_or_grade'),
    jobTitle: text('job_title'),
    supervisorName: text('supervisor_name'),
    guardianName: text('guardian_name'),
    guardianPhone: text('guardian_phone'),
    guardianEmail: text('guardian_email'),
    emergencyContact: text('emergency_contact'),
    phone: text('phone'),
    email: text('email'),
    enrolledDate: text('enrolled_date').notNull(), // YYYY-MM-DD
    status: text('status').notNull().default('active'), // 'active' | 'inactive' | 'archived'
    notes: text('notes'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_people_org').on(table.organizationId),
    index('idx_people_org_status').on(table.organizationId, table.status),
    index('idx_people_type').on(table.personType),
    index('idx_people_dept').on(table.departmentId),
  ],
);

export const attendanceLogs = pgTable(
  'attendance_logs',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    personId: integer('person_id')
      .references(() => people.id, { onDelete: 'cascade' })
      .notNull(),
    date: text('date').notNull(), // YYYY-MM-DD
    clockInAt: timestamp('clock_in_at'),
    clockOutAt: timestamp('clock_out_at'),
    status: text('status').notNull().default('present'), // 'present' | 'late' | 'early_departure' | 'absent' | 'incomplete' | 'on_leave'
    lateMinutes: integer('late_minutes').notNull().default(0),
    earlyMinutes: integer('early_minutes').notNull().default(0),
    workMinutes: integer('work_minutes').notNull().default(0),
    source: text('source').notNull().default('qr_scan'), // 'qr_scan' | 'barcode_scan' | 'manual' | 'offline_sync' | 'leave'
    recordedByUserId: integer('recorded_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    deviceNote: text('device_note'),
    notes: text('notes'),
    scanLat: text('scan_lat'),
    scanLng: text('scan_lng'),
    distanceFromCampusMeters: integer('distance_from_campus_meters'),
    isOutOfZone: boolean('is_out_of_zone').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('idx_attendance_person_date').on(table.personId, table.date),
    index('idx_attendance_org_date').on(table.organizationId, table.date),
    index('idx_attendance_org_status_date').on(table.organizationId, table.status, table.date),
  ],
);

export const scanEvents = pgTable(
  'scan_events',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    personId: integer('person_id').references(() => people.id, { onDelete: 'set null' }),
    tokenScanned: text('token_scanned').notNull(),
    action: text('action').notNull(), // 'clock_in' | 'clock_out' | 'duplicate_blocked' | 'invalid_token' | 'inactive_person'
    resultStatus: text('result_status').notNull(), // 'success' | 'warning' | 'error'
    message: text('message').notNull(),
    clientCapturedAt: timestamp('client_captured_at'),
    serverRecordedAt: timestamp('server_recorded_at').defaultNow().notNull(),
    scannedByUserId: integer('scanned_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    scanLat: text('scan_lat'),
    scanLng: text('scan_lng'),
    distanceFromCampusMeters: integer('distance_from_campus_meters'),
    isOutOfZone: boolean('is_out_of_zone').notNull().default(false),
  },
  (table) => [index('idx_scan_events_org_time').on(table.organizationId, table.serverRecordedAt)],
);

export const correctionRequests = pgTable(
  'correction_requests',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    personId: integer('person_id')
      .references(() => people.id, { onDelete: 'cascade' })
      .notNull(),
    requestType: text('request_type').notNull().default('correction'), // 'correction' | 'leave'
    targetDate: text('target_date').notNull(), // YYYY-MM-DD
    endDate: text('end_date'), // YYYY-MM-DD for leave
    leaveCategory: text('leave_category'), // 'sick' | 'annual' | 'emergency' | 'excused' | 'other'
    requestedClockIn: text('requested_clock_in'), // HH:MM
    requestedClockOut: text('requested_clock_out'), // HH:MM
    reason: text('reason').notNull(),
    status: text('status').notNull().default('pending'), // 'pending' | 'approved' | 'rejected'
    requestedByUserId: integer('requested_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    reviewedByUserId: integer('reviewed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    reviewNote: text('review_note'),
    reviewedAt: timestamp('reviewed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_corrections_org').on(table.organizationId)],
);

export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    personId: integer('person_id').references(() => people.id, { onDelete: 'set null' }),
    targetUserId: integer('target_user_id').references(() => users.id, { onDelete: 'cascade' }),
    category: text('category').notNull(), // 'arrival' | 'departure' | 'late' | 'absence' | 'missing_checkout' | 'system' | 'message' | 'social' | 'announcement' | 'event' | 'safeguarding'
    linkView: text('link_view'),
    linkId: text('link_id'),
    recipientLabel: text('recipient_label'),
    title: text('title').notNull(),
    message: text('message').notNull(),
    isRead: boolean('is_read').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_notifications_org').on(table.organizationId),
    index('idx_notifications_target_user').on(table.targetUserId),
  ],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id').references(() => organizations.id, {
      onDelete: 'cascade',
    }),
    actorUserId: integer('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    actorEmail: text('actor_email'),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    details: text('details'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_audit_logs_org').on(table.organizationId)],
);

export const securityEvents = pgTable(
  'security_events',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id').references(() => organizations.id, {
      onDelete: 'cascade',
    }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    eventType: text('event_type').notNull(),
    severity: text('severity').notNull().default('info'), // 'info' | 'warning' | 'high' | 'critical'
    ipAddress: text('ip_address'),
    deviceInfo: text('device_info'),
    message: text('message').notNull(),
    metadata: text('metadata'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_security_events_org').on(table.organizationId),
    index('idx_security_events_severity').on(table.severity),
  ],
);

export const userSessions = pgTable(
  'user_sessions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    organizationId: integer('organization_id').references(() => organizations.id, {
      onDelete: 'set null',
    }),
    sessionHash: text('session_hash').notNull(),
    deviceLabel: text('device_label').notNull(),
    ipAddress: text('ip_address'),
    mfaVerified: boolean('mfa_verified').notNull().default(false),
    isRevoked: boolean('is_revoked').notNull().default(false),
    lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('idx_user_sessions_user_hash').on(table.userId, table.sessionHash),
    index('idx_user_sessions_user').on(table.userId),
  ],
);

export const trustedDevices = pgTable(
  'trusted_devices',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    deviceHash: text('device_hash').notNull(),
    deviceLabel: text('device_label').notNull(),
    firstIp: text('first_ip'),
    lastIp: text('last_ip'),
    isTrusted: boolean('is_trusted').notNull().default(true),
    lastUsedAt: timestamp('last_used_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('idx_trusted_devices_user_hash').on(table.userId, table.deviceHash)],
);

export const otpChallenges = pgTable(
  'otp_challenges',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id').references(() => organizations.id, {
      onDelete: 'cascade',
    }),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    actionKey: text('action_key').notNull(),
    channel: text('channel').notNull().default('totp'), // 'totp' | 'whatsapp' | 'sms'
    targetMasked: text('target_masked'),
    codeHash: text('code_hash'),
    codeSalt: text('code_salt'),
    deliveryStatus: text('delivery_status').notNull().default('pending'), // 'sent' | 'verified' | 'expired' | 'failed' | 'unconfigured_provider'
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(5),
    expiresAt: timestamp('expires_at').notNull(),
    consumedAt: timestamp('consumed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_otp_challenges_user').on(table.userId)],
);

export const approvalRequests = pgTable(
  'approval_requests',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id').references(() => organizations.id, {
      onDelete: 'cascade',
    }),
    actionKey: text('action_key').notNull(),
    riskLevel: text('risk_level').notNull().default('high'), // 'high' | 'critical'
    requiresDualApproval: boolean('requires_dual_approval').notNull().default(false),
    requestedByUserId: integer('requested_by_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    targetEntityType: text('target_entity_type'),
    targetEntityId: text('target_entity_id'),
    payloadJson: text('payload_json'),
    reason: text('reason').notNull(),
    status: text('status').notNull().default('pending'), // 'pending' | 'partially_approved' | 'approved' | 'rejected' | 'executed'
    firstApproverUserId: integer('first_approver_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    firstApprovedAt: timestamp('first_approved_at'),
    secondApproverUserId: integer('second_approver_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    secondApprovedAt: timestamp('second_approved_at'),
    decisionNote: text('decision_note'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_approval_requests_org').on(table.organizationId),
    index('idx_approval_requests_status').on(table.status),
  ],
);

export const platformSettings = pgTable('platform_settings', {
  id: serial('id').primaryKey(),
  platformName: text('platform_name').notNull().default('SAMS – Smart Attendance Management System'),
  platformTagline: text('platform_tagline')
    .notNull()
    .default('SECURE ACCESS. SMART ATTENDANCE. COMPLETE CONTROL.'),
  maintenanceMode: boolean('maintenance_mode').notNull().default(false),
  maintenanceMessage: text('maintenance_message'),
  enforceMfaForSuperAdmin: boolean('enforce_mfa_for_super_admin').notNull().default(true),
  enforceMfaForAdmins: boolean('enforce_mfa_for_admins').notNull().default(true),
  otpRequiredForSensitiveActions: boolean('otp_required_for_sensitive_actions').notNull().default(true),
  maxFailedLogins: integer('max_failed_logins').notNull().default(5),
  lockoutMinutes: integer('lockout_minutes').notNull().default(15),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const semanticEmbeddings = pgTable(
  'semantic_embeddings',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    entityType: text('entity_type').notNull(), // 'person' | 'attendance'
    entityId: integer('entity_id').notNull(),
    contentHash: text('content_hash').notNull(),
    embeddingJson: text('embedding_json').notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('idx_semantic_embeddings_unique').on(
      table.organizationId,
      table.entityType,
      table.entityId,
    ),
    index('idx_semantic_embeddings_org_type').on(table.organizationId, table.entityType),
  ],
);

export const organizationInvitations = pgTable(
  'organization_invitations',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    email: text('email').notNull(),
    fullName: text('full_name'),
    role: text('role').notNull(),
    assignedDepartmentId: integer('assigned_department_id').references(() => departments.id, {
      onDelete: 'set null',
    }),
    linkedPersonId: integer('linked_person_id').references(() => people.id, {
      onDelete: 'set null',
    }),
    tokenHash: text('token_hash').notNull().unique(),
    invitedByUserId: integer('invited_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    status: text('status').notNull().default('pending'), // 'pending' | 'accepted' | 'revoked' | 'expired'
    expiresAt: timestamp('expires_at').notNull(),
    acceptedAt: timestamp('accepted_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_invitations_org').on(table.organizationId),
    index('idx_invitations_email').on(table.email),
  ],
);

// ---------------------------------------------------------------------
// SAMS SOCIAL — PROFILES, COMMUNITIES, CHAT, FEED, EVENTS & MODERATION
// ---------------------------------------------------------------------

export const userProfiles = pgTable(
  'user_profiles',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    organizationId: integer('organization_id').references(() => organizations.id, {
      onDelete: 'set null',
    }),
    displayName: text('display_name').notNull().default(''),
    avatarUrl: text('avatar_url'),
    coverColor: text('cover_color').notNull().default('#356DF3'),
    bio: text('bio'),
    interests: text('interests'), // comma-separated approved interests
    isMinor: boolean('is_minor').notNull().default(false),
    allowDirectMessages: boolean('allow_direct_messages').notNull().default(true),
    showOnlineStatus: boolean('show_online_status').notNull().default(true),
    showReadReceipts: boolean('show_read_receipts').notNull().default(true),
    isPrivateProfile: boolean('is_private_profile').notNull().default(false),
    notifyMessages: boolean('notify_messages').notNull().default(true),
    notifySocial: boolean('notify_social').notNull().default(true),
    notifyAnnouncements: boolean('notify_announcements').notNull().default(true),
    notifyEvents: boolean('notify_events').notNull().default(true),
    lastActiveAt: timestamp('last_active_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_user_profiles_org').on(table.organizationId)],
);

export const communitySettings = pgTable('community_settings', {
  id: serial('id').primaryKey(),
  organizationId: integer('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  socialEnabled: boolean('social_enabled').notNull().default(true),
  allowStudentPosts: boolean('allow_student_posts').notNull().default(true),
  allowEmployeePosts: boolean('allow_employee_posts').notNull().default(true),
  allowStudentDirectMessages: boolean('allow_student_direct_messages').notNull().default(false), // minor safeguarding default
  allowAdultToStudentDm: boolean('allow_adult_to_student_dm').notNull().default(false), // strict safeguarding default
  allowVoiceNotes: boolean('allow_voice_notes').notNull().default(true),
  requirePostApproval: boolean('require_post_approval').notNull().default(false),
  maxAttachmentMb: integer('max_attachment_mb').notNull().default(5),
  interOrgEnabled: boolean('inter_org_enabled').notNull().default(false),
  guidelinesText: text('guidelines_text')
    .notNull()
    .default(
      'Treat every member with respect. No bullying, harassment, hate speech, impersonation, or sharing of private personal information such as phone numbers or home addresses.',
    ),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const socialGroups = pgTable(
  'social_groups',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    departmentId: integer('department_id').references(() => departments.id, {
      onDelete: 'set null',
    }),
    name: text('name').notNull(),
    groupType: text('group_type').notNull().default('team'), // 'class' | 'department' | 'teachers' | 'students' | 'sports' | 'club' | 'project' | 'school_management' | 'company_management' | 'team'
    description: text('description'),
    iconColor: text('icon_color').notNull().default('#356DF3'),
    avatarUrl: text('avatar_url'),
    createdByUserId: integer('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    isPrivate: boolean('is_private').notNull().default(false),
    requiresApproval: boolean('requires_approval').notNull().default(false),
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_social_groups_org').on(table.organizationId),
    index('idx_social_groups_type').on(table.organizationId, table.groupType),
  ],
);

export const groupMemberships = pgTable(
  'group_memberships',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    groupId: integer('group_id')
      .references(() => socialGroups.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').notNull().default('member'), // 'admin' | 'moderator' | 'member'
    status: text('status').notNull().default('active'), // 'active' | 'pending' | 'removed'
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('idx_group_memberships_unique').on(table.groupId, table.userId),
    index('idx_group_memberships_org').on(table.organizationId),
    index('idx_group_memberships_user').on(table.userId),
  ],
);

export const conversations = pgTable(
  'conversations',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    type: text('type').notNull().default('direct'), // 'direct' | 'group' | 'class' | 'department' | 'announcement'
    title: text('title'),
    groupId: integer('group_id').references(() => socialGroups.id, {
      onDelete: 'set null',
    }),
    createdByUserId: integer('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    isReadOnly: boolean('is_read_only').notNull().default(false),
    isMonitored: boolean('is_monitored').notNull().default(false),
    lastMessageAt: timestamp('last_message_at'),
    lastMessagePreview: text('last_message_preview'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_conversations_org').on(table.organizationId),
    index('idx_conversations_group').on(table.groupId),
  ],
);

export const conversationParticipants = pgTable(
  'conversation_participants',
  {
    id: serial('id').primaryKey(),
    conversationId: integer('conversation_id')
      .references(() => conversations.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').notNull().default('member'), // 'owner' | 'moderator' | 'member'
    isMuted: boolean('is_muted').notNull().default(false),
    lastReadMessageId: integer('last_read_message_id'),
    lastReadAt: timestamp('last_read_at'),
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('idx_conv_participants_unique').on(table.conversationId, table.userId),
    index('idx_conv_participants_user').on(table.userId),
    index('idx_conv_participants_org').on(table.organizationId),
  ],
);

export const messages = pgTable(
  'messages',
  {
    id: serial('id').primaryKey(),
    conversationId: integer('conversation_id')
      .references(() => conversations.id, { onDelete: 'cascade' })
      .notNull(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    senderUserId: integer('sender_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    body: text('body').notNull().default(''),
    messageType: text('message_type').notNull().default('text'), // 'text' | 'image' | 'document' | 'voice' | 'system'
    replyToMessageId: integer('reply_to_message_id'),
    isDeleted: boolean('is_deleted').notNull().default(false),
    editedAt: timestamp('edited_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_messages_conv_created').on(table.conversationId, table.createdAt),
    index('idx_messages_org').on(table.organizationId),
  ],
);

export const messageAttachments = pgTable(
  'message_attachments',
  {
    id: serial('id').primaryKey(),
    messageId: integer('message_id')
      .references(() => messages.id, { onDelete: 'cascade' })
      .notNull(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    dataUrl: text('data_url').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_msg_attachments_msg').on(table.messageId)],
);

export const messageReactions = pgTable(
  'message_reactions',
  {
    id: serial('id').primaryKey(),
    messageId: integer('message_id')
      .references(() => messages.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    emoji: text('emoji').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('idx_msg_reactions_unique').on(table.messageId, table.userId, table.emoji),
    index('idx_msg_reactions_msg').on(table.messageId),
  ],
);

export const socialPosts = pgTable(
  'social_posts',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    authorUserId: integer('author_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    groupId: integer('group_id').references(() => socialGroups.id, {
      onDelete: 'set null',
    }),
    postType: text('post_type').notNull().default('post'), // 'post' | 'announcement' | 'news' | 'event' | 'educational' | 'staff_notice' | 'activity' | 'poll'
    title: text('title'),
    content: text('content').notNull(),
    mediaUrl: text('media_url'),
    mediaType: text('media_type').notNull().default('none'), // 'none' | 'image' | 'video'
    pollOptionsJson: text('poll_options_json'), // JSON string array for polls
    isPinned: boolean('is_pinned').notNull().default(false),
    isApproved: boolean('is_approved').notNull().default(true),
    isRemoved: boolean('is_removed').notNull().default(false),
    eventDate: text('event_date'),
    eventLocation: text('event_location'),
    likesCount: integer('likes_count').notNull().default(0),
    commentsCount: integer('comments_count').notNull().default(0),
    sharesCount: integer('shares_count').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_social_posts_org_created').on(table.organizationId, table.createdAt),
    index('idx_social_posts_group').on(table.groupId),
  ],
);

export const postReactions = pgTable(
  'post_reactions',
  {
    id: serial('id').primaryKey(),
    postId: integer('post_id')
      .references(() => socialPosts.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    emoji: text('emoji').notNull().default('❤️'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('idx_post_reactions_unique').on(table.postId, table.userId),
    index('idx_post_reactions_post').on(table.postId),
  ],
);

export const postComments = pgTable(
  'post_comments',
  {
    id: serial('id').primaryKey(),
    postId: integer('post_id')
      .references(() => socialPosts.id, { onDelete: 'cascade' })
      .notNull(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    authorUserId: integer('author_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    content: text('content').notNull(),
    isRemoved: boolean('is_removed').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_post_comments_post').on(table.postId)],
);

export const savedPosts = pgTable(
  'saved_posts',
  {
    id: serial('id').primaryKey(),
    postId: integer('post_id')
      .references(() => socialPosts.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('idx_saved_posts_unique').on(table.postId, table.userId)],
);

export const pollVotes = pgTable(
  'poll_votes',
  {
    id: serial('id').primaryKey(),
    postId: integer('post_id')
      .references(() => socialPosts.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    optionIndex: integer('option_index').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('idx_poll_votes_unique').on(table.postId, table.userId)],
);

export const socialEvents = pgTable(
  'social_events',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    groupId: integer('group_id').references(() => socialGroups.id, {
      onDelete: 'set null',
    }),
    createdByUserId: integer('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    title: text('title').notNull(),
    description: text('description'),
    eventDate: text('event_date').notNull(), // YYYY-MM-DD
    eventTime: text('event_time'), // HH:MM
    location: text('location'),
    category: text('category').notNull().default('general'), // 'academic' | 'sports' | 'club' | 'company' | 'meeting' | 'holiday' | 'general'
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_social_events_org_date').on(table.organizationId, table.eventDate)],
);

export const userBlocks = pgTable(
  'user_blocks',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    blockerUserId: integer('blocker_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    blockedUserId: integer('blocked_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    reason: text('reason'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('idx_user_blocks_unique').on(table.blockerUserId, table.blockedUserId),
    index('idx_user_blocks_org').on(table.organizationId),
  ],
);

export const contentReports = pgTable(
  'content_reports',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    reporterUserId: integer('reporter_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    targetType: text('target_type').notNull(), // 'post' | 'comment' | 'message' | 'user' | 'group'
    targetId: integer('target_id').notNull(),
    reportedUserId: integer('reported_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    category: text('category').notNull().default('inappropriate'), // 'harassment' | 'bullying' | 'inappropriate' | 'spam' | 'impersonation' | 'safeguarding' | 'other'
    severity: text('severity').notNull().default('medium'), // 'low' | 'medium' | 'high' | 'critical'
    description: text('description').notNull(),
    status: text('status').notNull().default('open'), // 'open' | 'reviewing' | 'escalated' | 'resolved' | 'dismissed'
    assignedModeratorId: integer('assigned_moderator_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    resolutionNote: text('resolution_note'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    resolvedAt: timestamp('resolved_at'),
  },
  (table) => [
    index('idx_content_reports_org_status').on(table.organizationId, table.status),
    index('idx_content_reports_severity').on(table.severity),
  ],
);

export const moderationActions = pgTable(
  'moderation_actions',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id').references(() => organizations.id, {
      onDelete: 'cascade',
    }),
    moderatorUserId: integer('moderator_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    reportId: integer('report_id').references(() => contentReports.id, {
      onDelete: 'set null',
    }),
    actionType: text('action_type').notNull(), // 'remove_post' | 'remove_comment' | 'remove_message' | 'warn_user' | 'restrict_user' | 'suspend_user' | 'restore_content' | 'escalate_safeguarding' | 'access_private_chat' | 'update_policy'
    targetType: text('target_type').notNull(),
    targetId: text('target_id'),
    reason: text('reason').notNull(),
    justification: text('justification'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_mod_actions_org').on(table.organizationId)],
);

// Relations
export const organizationsRelations = relations(organizations, ({ many }) => ({
  departments: many(departments),
  users: many(users),
  people: many(people),
  schedules: many(workSchedules),
  holidays: many(holidays),
  attendanceLogs: many(attendanceLogs),
}));

export const peopleRelations = relations(people, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [people.organizationId],
    references: [organizations.id],
  }),
  department: one(departments, {
    fields: [people.departmentId],
    references: [departments.id],
  }),
  schedule: one(workSchedules, {
    fields: [people.scheduleId],
    references: [workSchedules.id],
  }),
  attendanceLogs: many(attendanceLogs),
}));
