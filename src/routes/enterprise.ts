import { Router, type Response } from 'express';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import QRCode from 'qrcode';
import { db } from '../db/index.ts';
import {
  approvalRequests,
  attendanceLogs,
  correctionRequests,
  departments,
  idCardTemplates,
  notifications,
  organizations,
  otpChallenges,
  people,
  platformSettings,
  securityEvents,
  users,
  userSessions,
  workSchedules,
} from '../db/schema.ts';
import {
  ensureDefaultCategoryTypes,
  exportBackupData,
  formatDateYmd,
  writeAuditLog,
} from '../db/service.ts';
import {
  requireAuth,
  requireMinRole,
  requireRoles,
  type AuthRequest,
} from '../middleware/auth.ts';
import {
  canModifyUser,
  isOrgAdminRole,
  isPlatformSecurityRole,
  isTeacherOrSupervisorRole,
  PROTECTED_ACTIONS,
  ROLE_DISPLAY_NAMES,
  type ProtectedActionKey,
  type UserRole,
} from '../lib/rbac.ts';
import {
  createRateLimiter,
  decryptSecret,
  deliverExternalOtp,
  encryptSecret,
  generateNumericOtp,
  generateRecoveryCodes,
  generateTotpSecret,
  generateTotpUri,
  getOtpProviderStatus,
  hashWithScrypt,
  verifyScryptHash,
  verifyTotpCode,
} from '../lib/security.ts';

const router = Router();

const otpRateLimiter = createRateLimiter({
  name: 'otp-actions',
  windowMs: 10 * 60 * 1000,
  max: 10,
});

function handleErr(res: Response, err: unknown, fallback = 'Request failed') {
  console.error(fallback, err);
  if (err instanceof z.ZodError) {
    res.status(400).json({ error: err.issues[0]?.message ?? 'Invalid input data.' });
    return;
  }
  const msg = err instanceof Error ? err.message : fallback;
  res.status(500).json({ error: msg });
}

function resolveScopedOrgId(req: AuthRequest): number {
  const qOrg = Number.parseInt(String(req.query.orgId ?? req.body?.organizationId ?? ''), 10);
  if (req.appUser?.role === 'super_admin' && Number.isFinite(qOrg) && qOrg > 0) {
    return qOrg;
  }
  return req.appUser?.organizationId ?? 1;
}

function maskPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\s+/g, '');
  if (digits.length <= 4) return '****';
  return `${digits.slice(0, 3)}••••${digits.slice(-2)}`;
}

async function getOrCreatePlatformSettings() {
  const rows = await db.select().from(platformSettings).limit(1);
  if (rows.length > 0) return rows[0];
  const [created] = await db
    .insert(platformSettings)
    .values({
      platformName: 'SAMS – Smart Attendance Management System',
      platformTagline: 'SECURE ACCESS. SMART ATTENDANCE. COMPLETE CONTROL.',
      maintenanceMode: false,
      enforceMfaForSuperAdmin: true,
      enforceMfaForAdmins: true,
      otpRequiredForSensitiveActions: true,
      maxFailedLogins: 5,
      lockoutMinutes: 15,
    })
    .returning();
  return created;
}

interface RecoveryHashEntry {
  hash: string;
  salt: string;
  used: boolean;
}

function parseRecoveryHashes(raw: string | null | undefined): RecoveryHashEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function logSecurityEvent(params: {
  organizationId: number | null;
  userId: number | null;
  eventType: string;
  severity: 'info' | 'warning' | 'high' | 'critical';
  ipAddress?: string | null;
  deviceInfo?: string | null;
  message: string;
  metadata?: Record<string, unknown>;
}) {
  try {
    await db.insert(securityEvents).values({
      organizationId: params.organizationId,
      userId: params.userId,
      eventType: params.eventType,
      severity: params.severity,
      ipAddress: params.ipAddress ?? null,
      deviceInfo: params.deviceInfo ?? null,
      message: params.message,
      metadata: params.metadata ? JSON.stringify(params.metadata) : null,
    });
  } catch (err) {
    console.error('Failed to persist security event:', err);
  }
}

// =====================================================================
// 1. SUPER ADMIN – PLATFORM CONTROL
// =====================================================================

router.get(
  '/api/platform/overview',
  requireAuth,
  requireRoles(['super_admin']),
  async (_req: AuthRequest, res: Response) => {
    try {
      const settings = await getOrCreatePlatformSettings();
      const orgRows = await db.select({ status: organizations.status }).from(organizations);
      const userRows = await db.select({ mfaEnabled: users.mfaEnabled }).from(users);
      const [peopleCount] = await db.select({ count: sql<number>`count(*)::int` }).from(people);
      const [attCount] = await db.select({ count: sql<number>`count(*)::int` }).from(attendanceLogs);
      const [alertCount] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(securityEvents)
        .where(inArray(securityEvents.severity, ['high', 'critical']));
      const [approvalCount] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(approvalRequests)
        .where(inArray(approvalRequests.status, ['pending', 'partially_approved']));
      const [sessionCount] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(userSessions)
        .where(eq(userSessions.isRevoked, false));

      res.json({
        totalOrganizations: orgRows.length,
        activeOrganizations: orgRows.filter((o) => o.status === 'active').length,
        pendingOrganizations: orgRows.filter((o) => o.status === 'pending').length,
        suspendedOrganizations: orgRows.filter((o) => o.status === 'suspended').length,
        totalUsers: userRows.length,
        mfaEnabledUsers: userRows.filter((u) => u.mfaEnabled).length,
        totalPeople: peopleCount?.count ?? 0,
        totalAttendanceLogs: attCount?.count ?? 0,
        openSecurityAlerts: alertCount?.count ?? 0,
        pendingApprovals: approvalCount?.count ?? 0,
        activeSessions: sessionCount?.count ?? 0,
        settings: { ...settings, updatedAt: settings.updatedAt.toISOString() },
        providers: getOtpProviderStatus(),
      });
    } catch (err) {
      handleErr(res, err, 'Failed to load platform overview');
    }
  },
);

router.get(
  '/api/platform/organizations',
  requireAuth,
  requireRoles(['super_admin']),
  async (_req: AuthRequest, res: Response) => {
    try {
      const todayStr = formatDateYmd(new Date());
      const orgs = await db.select().from(organizations).orderBy(desc(organizations.createdAt));

      const pplCounts = await db
        .select({ orgId: people.organizationId, count: sql<number>`count(*)::int` })
        .from(people)
        .groupBy(people.organizationId);
      const usrCounts = await db
        .select({ orgId: users.organizationId, count: sql<number>`count(*)::int` })
        .from(users)
        .groupBy(users.organizationId);
      const scanCounts = await db
        .select({ orgId: attendanceLogs.organizationId, count: sql<number>`count(*)::int` })
        .from(attendanceLogs)
        .where(eq(attendanceLogs.date, todayStr))
        .groupBy(attendanceLogs.organizationId);

      const pplMap = new Map(pplCounts.map((r) => [r.orgId, r.count]));
      const usrMap = new Map(usrCounts.filter((r) => r.orgId != null).map((r) => [r.orgId!, r.count]));
      const scanMap = new Map(scanCounts.map((r) => [r.orgId, r.count]));

      res.json({
        organizations: orgs.map((o) => ({
          ...o,
          createdAt: o.createdAt.toISOString(),
          peopleCount: pplMap.get(o.id) ?? 0,
          userCount: usrMap.get(o.id) ?? 0,
          todayScans: scanMap.get(o.id) ?? 0,
        })),
      });
    } catch (err) {
      handleErr(res, err, 'Failed to load platform organizations');
    }
  },
);

const orgStatusPatchSchema = z.object({
  status: z.enum(['active', 'pending', 'suspended']).optional(),
  planTier: z.enum(['free_school', 'business_standard', 'starter', 'growth', 'enterprise']).optional(),
  maxSeats: z.number().int().min(10).max(2000000).optional(),
});

router.patch(
  '/api/platform/organizations/:id/status',
  requireAuth,
  requireRoles(['super_admin']),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number.parseInt(req.params.id, 10);
      if (!Number.isFinite(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid organisation ID.' });
        return;
      }
      const data = orgStatusPatchSchema.parse(req.body);
      const [updated] = await db
        .update(organizations)
        .set({
          ...(data.status ? { status: data.status } : {}),
          ...(data.planTier ? { planTier: data.planTier } : {}),
          ...(data.maxSeats ? { maxSeats: data.maxSeats } : {}),
        })
        .where(eq(organizations.id, id))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Organisation not found.' });
        return;
      }

      await writeAuditLog({
        organizationId: updated.id,
        actorUserId: req.appUser!.id,
        actorEmail: req.appUser!.email,
        action: 'ORG_PLATFORM_UPDATED',
        entityType: 'organization',
        entityId: updated.id,
        details: `Set ${updated.name}: status=${updated.status}, plan=${updated.planTier}, maxSeats=${updated.maxSeats}`,
      });

      await logSecurityEvent({
        organizationId: updated.id,
        userId: req.appUser!.id,
        eventType: data.status === 'suspended' ? 'ORG_SUSPENDED' : 'ORG_STATUS_CHANGED',
        severity: data.status === 'suspended' ? 'warning' : 'info',
        ipAddress: req.clientIp,
        deviceInfo: req.deviceLabel,
        message: `${req.appUser!.email} changed organisation "${updated.name}" status to ${updated.status}`,
      });

      res.json({ organization: { ...updated, createdAt: updated.createdAt.toISOString() } });
    } catch (err) {
      handleErr(res, err, 'Failed to update organisation status');
    }
  },
);

// Guided School & Business Registration Wizard (accessible by authenticated org_owner / admin / super_admin)
const onboardSchema = z.object({
  type: z.enum(['school', 'college', 'business', 'organization']),
  name: z.string().min(2).max(120),
  code: z.string().min(2).max(10).regex(/^[A-Za-z0-9_-]+$/),
  registrationNumber: z.string().max(60).optional().nullable(),
  industry: z.string().max(80).optional().nullable(),
  academicYear: z.string().max(40).optional().nullable(),
  tagline: z.string().max(120).optional().nullable(),
  primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#356DF3'),
  timezone: z.string().max(60).default('UTC'),
  address: z.string().max(240).optional().nullable(),
  phone: z.string().max(40).optional().nullable(),
  email: z.string().email().optional().or(z.literal('')).nullable(),
  website: z.string().max(160).optional().nullable(),
  openingTime: z.string().regex(/^\d{2}:\d{2}$/).default('08:00'),
  closingTime: z.string().regex(/^\d{2}:\d{2}$/).default('16:00'),
  ownerName: z.string().min(2).max(100),
  ownerEmail: z.string().email(),
  ownerPhone: z.string().max(40).optional().nullable(),
  expectedStudents: z.number().int().min(0).max(50000).optional().nullable(),
  expectedStaff: z.number().int().min(0).max(50000).optional().nullable(),
  missionStatement: z.string().max(280).optional().nullable(),
  coreValues: z.string().max(160).optional().nullable(),
  planTier: z.enum(['starter', 'growth', 'enterprise']).default('starter'),
  starterCategories: z.array(z.string().min(2).max(60)).max(8).optional(),
});

router.post(
  '/api/platform/organizations/onboard',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const data = onboardSchema.parse(req.body);
      const upperCode = data.code.trim().toUpperCase();
      const [exists] = await db
        .select({ id: organizations.id })
        .from(organizations)
        .where(eq(organizations.code, upperCode))
        .limit(1);

      if (exists) {
        res.status(409).json({ error: `Organisation code "${upperCode}" is already taken. Choose another short code.` });
        return;
      }

      const isSuperAdmin = req.appUser!.role === 'super_admin';
      const initialStatus = isSuperAdmin ? 'active' : 'pending';
      const maxSeats = data.planTier === 'enterprise' ? 10000 : data.planTier === 'growth' ? 2000 : 500;
      const isSchool = data.type === 'school' || data.type === 'college';

      const [created] = await db
        .insert(organizations)
        .values({
          name: data.name.trim(),
          type: data.type,
          code: upperCode,
          tagline: data.tagline?.trim() || (isSchool ? 'Inspiring Attendance & Excellence' : 'Smart Workforce Presence'),
          primaryColor: data.primaryColor,
          timezone: data.timezone || 'UTC',
          address: data.address?.trim() || null,
          phone: data.phone?.trim() || null,
          email: data.email || null,
          website: data.website?.trim() || null,
          missionStatement:
            data.missionStatement?.trim() ||
            (isSchool
              ? 'To cultivate punctual, engaged learners through transparent presence and care.'
              : 'Building a reliable, accountable workplace through smart attendance.'),
          coreValues: data.coreValues?.trim() || 'Trust · Integrity · Care · Excellence',
          idCardTemplate: isSchool ? 'split-wave' : 'centered-crest',
          status: initialStatus,
          planTier: data.planTier,
          maxSeats,
          registrationNumber: data.registrationNumber?.trim() || null,
          industry: data.industry?.trim() || null,
          academicYear: data.academicYear?.trim() || null,
          openingTime: data.openingTime,
          closingTime: data.closingTime,
          ownerName: data.ownerName.trim(),
          ownerEmail: data.ownerEmail.trim(),
          ownerPhone: data.ownerPhone?.trim() || null,
          expectedStudents: data.expectedStudents ?? (isSchool ? 100 : 0),
          expectedStaff: data.expectedStaff ?? 20,
        })
        .returning();

      // Provision isolated tenant defaults
      await ensureDefaultCategoryTypes(created.id);

      await db.insert(workSchedules).values({
        organizationId: created.id,
        name: isSchool ? 'Standard School Day' : 'Standard Work Shift',
        startTime: data.openingTime,
        endTime: data.closingTime,
        graceMinutes: 15,
        earlyDepartureMinutes: 15,
        duplicateCooldownMinutes: 5,
        workDays: '[1,2,3,4,5]',
        isDefault: true,
      });

      const defaultGroups =
        data.starterCategories && data.starterCategories.length > 0
          ? data.starterCategories
          : isSchool
            ? ['Grade 10', 'Grade 11', 'Grade 12', 'Teaching Faculty', 'Administration']
            : ['Operations', 'Engineering', 'Human Resources', 'Finance', 'Executive'];

      for (const name of defaultGroups) {
        const shortCode = name
          .replace(/[^A-Za-z0-9]/g, '')
          .toUpperCase()
          .slice(0, 6) || 'GRP';
        await db.insert(departments).values({
          organizationId: created.id,
          name: name.trim(),
          kind: isSchool && /grade|class|year/i.test(name) ? 'class' : 'department',
          code: shortCode,
          color: data.primaryColor,
        });
      }

      await db.insert(idCardTemplates).values({
        organizationId: created.id,
        name: `${upperCode} Signature`,
        baseBlueprint: isSchool ? 'split-wave' : 'centered-crest',
        primaryColor: data.primaryColor,
        secondaryColor: '#22C7E8',
        accentTextColor: '#7DD3FC',
        cardBgColor: '#FFFFFF',
        showQr: true,
        showBarcode: true,
        showValues: true,
        includeBacks: true,
        targetAudience: 'all',
        isDefault: true,
      });

      await writeAuditLog({
        organizationId: created.id,
        actorUserId: req.appUser!.id,
        actorEmail: req.appUser!.email,
        action: 'ORG_ONBOARDED',
        entityType: 'organization',
        entityId: created.id,
        details: `Guided onboarding created ${data.type} "${created.name}" (${upperCode}, status=${initialStatus})`,
      });

      await logSecurityEvent({
        organizationId: created.id,
        userId: req.appUser!.id,
        eventType: 'ORG_REGISTERED',
        severity: 'info',
        ipAddress: req.clientIp,
        deviceInfo: req.deviceLabel,
        message: `New ${data.type} workspace registered: ${created.name} (${initialStatus})`,
      });

      res.status(201).json({
        organization: { ...created, createdAt: created.createdAt.toISOString() },
        statusNote:
          initialStatus === 'pending'
            ? 'Organisation submitted and awaiting Super Admin activation.'
            : 'Organisation workspace provisioned and immediately active.',
      });
    } catch (err) {
      handleErr(res, err, 'Failed to onboard organisation');
    }
  },
);

router.get(
  '/api/platform/settings',
  requireAuth,
  async (_req: AuthRequest, res: Response) => {
    try {
      const settings = await getOrCreatePlatformSettings();
      res.json({
        settings: {
          platformName: settings.platformName,
          platformTagline: settings.platformTagline,
          maintenanceMode: settings.maintenanceMode,
          maintenanceMessage: settings.maintenanceMessage,
          enforceMfaForSuperAdmin: settings.enforceMfaForSuperAdmin,
          enforceMfaForAdmins: settings.enforceMfaForAdmins,
          otpRequiredForSensitiveActions: settings.otpRequiredForSensitiveActions,
          maxFailedLogins: settings.maxFailedLogins,
          lockoutMinutes: settings.lockoutMinutes,
          updatedAt: settings.updatedAt.toISOString(),
        },
        providers: getOtpProviderStatus(),
      });
    } catch (err) {
      handleErr(res, err, 'Failed to load platform settings');
    }
  },
);

const platformSettingsPatchSchema = z.object({
  platformName: z.string().min(2).max(120).optional(),
  platformTagline: z.string().min(2).max(160).optional(),
  maintenanceMode: z.boolean().optional(),
  maintenanceMessage: z.string().max(300).optional().nullable(),
  enforceMfaForSuperAdmin: z.boolean().optional(),
  enforceMfaForAdmins: z.boolean().optional(),
  otpRequiredForSensitiveActions: z.boolean().optional(),
  maxFailedLogins: z.number().int().min(3).max(20).optional(),
  lockoutMinutes: z.number().int().min(5).max(1440).optional(),
});

router.patch(
  '/api/platform/settings',
  requireAuth,
  requireRoles(['super_admin']),
  async (req: AuthRequest, res: Response) => {
    try {
      const data = platformSettingsPatchSchema.parse(req.body);
      const current = await getOrCreatePlatformSettings();
      const [updated] = await db
        .update(platformSettings)
        .set({ ...data, updatedAt: new Date() })
        .where(eq(platformSettings.id, current.id))
        .returning();

      await logSecurityEvent({
        organizationId: null,
        userId: req.appUser!.id,
        eventType: 'PLATFORM_SETTINGS_UPDATED',
        severity: data.maintenanceMode !== undefined ? 'warning' : 'high',
        ipAddress: req.clientIp,
        deviceInfo: req.deviceLabel,
        message: `${req.appUser!.email} updated global platform configuration`,
        metadata: data,
      });

      res.json({ settings: { ...updated, updatedAt: updated.updatedAt.toISOString() } });
    } catch (err) {
      handleErr(res, err, 'Failed to update platform settings');
    }
  },
);

// AES-256-GCM Encrypted Platform / Org Backup Export
router.get(
  '/api/platform/backup-encrypted',
  requireAuth,
  requireRoles(['super_admin', 'org_owner']),
  async (req: AuthRequest, res: Response) => {
    try {
      const orgId = resolveScopedOrgId(req);
      const payload = await exportBackupData(orgId);
      const encryptedEnvelope = encryptSecret(JSON.stringify(payload));
      await logSecurityEvent({
        organizationId: orgId,
        userId: req.appUser!.id,
        eventType: 'ENCRYPTED_BACKUP_EXPORTED',
        severity: 'high',
        ipAddress: req.clientIp,
        deviceInfo: req.deviceLabel,
        message: `${req.appUser!.email} exported an AES-256-GCM encrypted backup snapshot`,
      });
      res.json({
        format: 'SAMS-ENC-V1',
        algorithm: 'AES-256-GCM',
        organizationId: orgId,
        exportedAt: new Date().toISOString(),
        keyConfigured: getOtpProviderStatus().encryptionKeyConfigured,
        ciphertext: encryptedEnvelope,
      });
    } catch (err) {
      handleErr(res, err, 'Failed to export encrypted backup');
    }
  },
);

// =====================================================================
// 2. SECURITY CENTRE – EVENTS, SESSIONS, SUSPENSION
// =====================================================================

router.get(
  '/api/security/overview',
  requireAuth,
  requireMinRole('admin'),
  async (req: AuthRequest, res: Response) => {
    try {
      const isSuperAdmin = isPlatformSecurityRole(req.appUser!.role);
      const orgId = resolveScopedOrgId(req);

      const userRows = isSuperAdmin
        ? await db.select().from(users)
        : await db.select().from(users).where(eq(users.organizationId, orgId));
      const eventRows = isSuperAdmin
        ? await db.select({ severity: securityEvents.severity }).from(securityEvents)
        : await db
            .select({ severity: securityEvents.severity })
            .from(securityEvents)
            .where(eq(securityEvents.organizationId, orgId));
      const sessionRows = isSuperAdmin
        ? await db.select({ isRevoked: userSessions.isRevoked }).from(userSessions)
        : await db
            .select({ isRevoked: userSessions.isRevoked })
            .from(userSessions)
            .where(eq(userSessions.organizationId, orgId));

      res.json({
        totalUsers: userRows.length,
        mfaEnabledUsers: userRows.filter((u) => u.mfaEnabled).length,
        suspendedUsers: userRows.filter((u) => u.status === 'suspended').length,
        lockedUsers: userRows.filter((u) => u.lockedUntil && new Date(u.lockedUntil).getTime() > Date.now()).length,
        activeSessions: sessionRows.filter((s) => !s.isRevoked).length,
        highAlerts: eventRows.filter((e) => e.severity === 'high' || e.severity === 'critical').length,
        providers: getOtpProviderStatus(),
      });
    } catch (err) {
      handleErr(res, err, 'Failed to load security overview');
    }
  },
);

router.get(
  '/api/security/events',
  requireAuth,
  requireMinRole('admin'),
  async (req: AuthRequest, res: Response) => {
    try {
      const isSuperAdmin = isPlatformSecurityRole(req.appUser!.role);
      const orgId = resolveScopedOrgId(req);
      const rows = await db
        .select({
          ev: securityEvents,
          userEmail: users.email,
        })
        .from(securityEvents)
        .leftJoin(users, eq(securityEvents.userId, users.id))
        .where(isSuperAdmin ? undefined : eq(securityEvents.organizationId, orgId))
        .orderBy(desc(securityEvents.createdAt))
        .limit(80);

      res.json({
        events: rows.map(({ ev, userEmail }) => ({
          ...ev,
          userEmail,
          createdAt: ev.createdAt.toISOString(),
        })),
      });
    } catch (err) {
      handleErr(res, err, 'Failed to load security events');
    }
  },
);

router.get(
  '/api/security/sessions',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const isSuperAdmin = isPlatformSecurityRole(req.appUser!.role);
      const isAdmin = isOrgAdminRole(req.appUser!.role);
      const orgId = resolveScopedOrgId(req);

      const whereClause = isSuperAdmin
        ? undefined
        : isAdmin
          ? eq(userSessions.organizationId, orgId)
          : eq(userSessions.userId, req.appUser!.id);

      const rows = await db
        .select({
          s: userSessions,
          userEmail: users.email,
          userFullName: users.fullName,
          userRole: users.role,
        })
        .from(userSessions)
        .innerJoin(users, eq(userSessions.userId, users.id))
        .where(whereClause)
        .orderBy(desc(userSessions.lastSeenAt))
        .limit(60);

      res.json({
        currentSessionId: req.sessionId ?? null,
        sessions: rows.map(({ s, userEmail, userFullName, userRole }) => ({
          id: s.id,
          userId: s.userId,
          organizationId: s.organizationId,
          deviceLabel: s.deviceLabel,
          ipAddress: s.ipAddress,
          mfaVerified: s.mfaVerified,
          isRevoked: s.isRevoked,
          lastSeenAt: s.lastSeenAt.toISOString(),
          createdAt: s.createdAt.toISOString(),
          userEmail,
          userFullName,
          userRole,
        })),
      });
    } catch (err) {
      handleErr(res, err, 'Failed to load active sessions');
    }
  },
);

router.post(
  '/api/security/sessions/:id/revoke',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number.parseInt(req.params.id, 10);
      if (!Number.isFinite(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid session ID.' });
        return;
      }

      const [target] = await db
        .select({
          session: userSessions,
          ownerRole: users.role,
          ownerOrgId: users.organizationId,
          ownerEmail: users.email,
        })
        .from(userSessions)
        .innerJoin(users, eq(userSessions.userId, users.id))
        .where(eq(userSessions.id, id))
        .limit(1);

      if (!target) {
        res.status(404).json({ error: 'Session not found.' });
        return;
      }

      const isSelf = target.session.userId === req.appUser!.id;
      const canManage =
        isSelf ||
        canModifyUser(
          req.appUser!.role as UserRole,
          req.appUser!.organizationId,
          target.ownerRole as UserRole,
          target.ownerOrgId,
        );

      if (!canManage) {
        res.status(403).json({ error: 'Forbidden: You cannot revoke this session.' });
        return;
      }

      await db.update(userSessions).set({ isRevoked: true }).where(eq(userSessions.id, id));
      await logSecurityEvent({
        organizationId: target.ownerOrgId,
        userId: req.appUser!.id,
        eventType: 'SESSION_REVOKED',
        severity: 'warning',
        ipAddress: req.clientIp,
        deviceInfo: req.deviceLabel,
        message: `${req.appUser!.email} terminated session #${id} (${target.session.deviceLabel}) for ${target.ownerEmail}`,
      });

      res.json({ revoked: true, sessionId: id });
    } catch (err) {
      handleErr(res, err, 'Failed to revoke session');
    }
  },
);

router.post(
  '/api/security/users/:id/suspend',
  requireAuth,
  requireMinRole('admin'),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number.parseInt(req.params.id, 10);
      const [target] = await db.select().from(users).where(eq(users.id, id)).limit(1);
      if (!target) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }
      if (target.id === req.appUser!.id) {
        res.status(400).json({ error: 'You cannot suspend your own account.' });
        return;
      }
      if (
        !canModifyUser(
          req.appUser!.role as UserRole,
          req.appUser!.organizationId,
          target.role as UserRole,
          target.organizationId,
        )
      ) {
        res.status(403).json({ error: 'Forbidden: You cannot suspend this user account.' });
        return;
      }

      await db.update(users).set({ status: 'suspended' }).where(eq(users.id, id));
      await db.update(userSessions).set({ isRevoked: true }).where(eq(userSessions.userId, id));

      await logSecurityEvent({
        organizationId: target.organizationId,
        userId: req.appUser!.id,
        eventType: 'USER_SUSPENDED',
        severity: 'high',
        ipAddress: req.clientIp,
        deviceInfo: req.deviceLabel,
        message: `${req.appUser!.email} suspended user ${target.email} and revoked all active sessions`,
      });

      res.json({ suspended: true });
    } catch (err) {
      handleErr(res, err, 'Failed to suspend user');
    }
  },
);

router.post(
  '/api/security/users/:id/unlock',
  requireAuth,
  requireMinRole('admin'),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number.parseInt(req.params.id, 10);
      const [target] = await db.select().from(users).where(eq(users.id, id)).limit(1);
      if (!target) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }
      if (
        !canModifyUser(
          req.appUser!.role as UserRole,
          req.appUser!.organizationId,
          target.role as UserRole,
          target.organizationId,
        )
      ) {
        res.status(403).json({ error: 'Forbidden: You cannot modify this user account.' });
        return;
      }

      await db
        .update(users)
        .set({ status: 'active', failedLoginAttempts: 0, lockedUntil: null })
        .where(eq(users.id, id));

      await logSecurityEvent({
        organizationId: target.organizationId,
        userId: req.appUser!.id,
        eventType: 'USER_UNLOCKED',
        severity: 'info',
        ipAddress: req.clientIp,
        deviceInfo: req.deviceLabel,
        message: `${req.appUser!.email} restored access for ${target.email}`,
      });

      res.json({ unlocked: true });
    } catch (err) {
      handleErr(res, err, 'Failed to unlock user');
    }
  },
);

// =====================================================================
// 3. MFA (REAL RFC 6238 TOTP) & STEP-UP OTP VERIFICATION
// =====================================================================

router.get('/api/mfa/status', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const recoveryEntries = parseRecoveryHashes(req.appUser!.mfaRecoveryHashes);
    const remaining = recoveryEntries.filter((e) => !e.used).length;
    const isAdminOrSuper = isOrgAdminRole(req.appUser!.role) || isPlatformSecurityRole(req.appUser!.role);

    const challenges = await db
      .select({
        c: otpChallenges,
        userEmail: users.email,
      })
      .from(otpChallenges)
      .innerJoin(users, eq(otpChallenges.userId, users.id))
      .where(
        req.appUser!.role === 'super_admin'
          ? undefined
          : isAdminOrSuper && req.appUser!.organizationId
            ? eq(otpChallenges.organizationId, req.appUser!.organizationId)
            : eq(otpChallenges.userId, req.appUser!.id),
      )
      .orderBy(desc(otpChallenges.createdAt))
      .limit(20);

    res.json({
      mfaEnabled: req.appUser!.mfaEnabled,
      phone: req.appUser!.phone,
      phoneVerified: req.appUser!.phoneVerified,
      recoveryCodesRemaining: remaining,
      providers: getOtpProviderStatus(),
      recentChallenges: challenges.map(({ c, userEmail }) => ({
        id: c.id,
        actionKey: c.actionKey,
        channel: c.channel,
        targetMasked: c.targetMasked,
        deliveryStatus: c.deliveryStatus,
        attempts: c.attempts,
        maxAttempts: c.maxAttempts,
        expiresAt: c.expiresAt.toISOString(),
        consumedAt: c.consumedAt?.toISOString() ?? null,
        createdAt: c.createdAt.toISOString(),
        userEmail,
      })),
    });
  } catch (err) {
    handleErr(res, err, 'Failed to load MFA status');
  }
});

router.post('/api/mfa/totp/setup', requireAuth, otpRateLimiter, async (req: AuthRequest, res: Response) => {
  try {
    const secret = generateTotpSecret();
    const otpauthUri = generateTotpUri(secret, req.appUser!.email, 'SAMS');
    const qrDataUrl = await QRCode.toDataURL(otpauthUri, { margin: 2, width: 220 });
    const recoveryCodes = generateRecoveryCodes(8);
    const recoveryHashes: RecoveryHashEntry[] = recoveryCodes.map((code) => {
      const { hash, salt } = hashWithScrypt(code);
      return { hash, salt, used: false };
    });

    await db
      .update(users)
      .set({
        mfaSecretEncrypted: encryptSecret(secret),
        mfaRecoveryHashes: JSON.stringify(recoveryHashes),
      })
      .where(eq(users.id, req.appUser!.id));

    await logSecurityEvent({
      organizationId: req.appUser!.organizationId,
      userId: req.appUser!.id,
      eventType: 'MFA_SETUP_INITIATED',
      severity: 'info',
      ipAddress: req.clientIp,
      deviceInfo: req.deviceLabel,
      message: `${req.appUser!.email} initiated authenticator app MFA setup`,
    });

    res.json({
      qrDataUrl,
      manualKey: secret,
      recoveryCodes, // Shown once only for user to store safely
    });
  } catch (err) {
    handleErr(res, err, 'Failed to generate MFA setup');
  }
});

router.post('/api/mfa/totp/confirm', requireAuth, otpRateLimiter, async (req: AuthRequest, res: Response) => {
  try {
    const { code } = z.object({ code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code from your authenticator app.') }).parse(req.body);
    const encrypted = req.appUser!.mfaSecretEncrypted;
    if (!encrypted) {
      res.status(400).json({ error: 'Start MFA setup first to generate your secret key.' });
      return;
    }
    const secret = decryptSecret(encrypted);
    if (!secret) {
      res.status(400).json({ error: 'Stored MFA secret could not be decrypted. Please restart MFA setup.' });
      return;
    }

    if (!verifyTotpCode(secret, code)) {
      res.status(400).json({ error: 'Invalid verification code. Check your authenticator app clock and try again.' });
      return;
    }

    await db.update(users).set({ mfaEnabled: true }).where(eq(users.id, req.appUser!.id));
    if (req.sessionId) {
      await db.update(userSessions).set({ mfaVerified: true }).where(eq(userSessions.id, req.sessionId));
    }

    await logSecurityEvent({
      organizationId: req.appUser!.organizationId,
      userId: req.appUser!.id,
      eventType: 'MFA_ENABLED',
      severity: 'info',
      ipAddress: req.clientIp,
      deviceInfo: req.deviceLabel,
      message: `${req.appUser!.email} enabled TOTP multi-factor authentication`,
    });

    res.json({ mfaEnabled: true });
  } catch (err) {
    handleErr(res, err, 'Failed to confirm MFA');
  }
});

router.post('/api/mfa/totp/verify', requireAuth, otpRateLimiter, async (req: AuthRequest, res: Response) => {
  try {
    const { code } = z.object({ code: z.string().min(6).max(16) }).parse(req.body);
    const clean = code.trim().toUpperCase();

    if (!req.appUser!.mfaEnabled || !req.appUser!.mfaSecretEncrypted) {
      res.status(400).json({ error: 'MFA is not enabled on this account.' });
      return;
    }

    const secret = decryptSecret(req.appUser!.mfaSecretEncrypted);
    let verified = false;
    let usedRecovery = false;

    if (secret && /^\d{6}$/.test(clean)) {
      verified = verifyTotpCode(secret, clean);
    }

    if (!verified) {
      const recoveryEntries = parseRecoveryHashes(req.appUser!.mfaRecoveryHashes);
      const matchIdx = recoveryEntries.findIndex(
        (entry) => !entry.used && verifyScryptHash(clean, entry.hash, entry.salt),
      );
      if (matchIdx >= 0) {
        recoveryEntries[matchIdx].used = true;
        await db
          .update(users)
          .set({ mfaRecoveryHashes: JSON.stringify(recoveryEntries) })
          .where(eq(users.id, req.appUser!.id));
        verified = true;
        usedRecovery = true;
      }
    }

    if (!verified) {
      await logSecurityEvent({
        organizationId: req.appUser!.organizationId,
        userId: req.appUser!.id,
        eventType: 'MFA_VERIFY_FAILED',
        severity: 'warning',
        ipAddress: req.clientIp,
        deviceInfo: req.deviceLabel,
        message: `Failed MFA verification attempt for ${req.appUser!.email}`,
      });
      res.status(401).json({ error: 'Invalid authenticator or recovery code.' });
      return;
    }

    if (req.sessionId) {
      await db.update(userSessions).set({ mfaVerified: true }).where(eq(userSessions.id, req.sessionId));
    }

    await db.insert(otpChallenges).values({
      organizationId: req.appUser!.organizationId,
      userId: req.appUser!.id,
      actionKey: usedRecovery ? 'mfa_recovery_verify' : 'mfa_totp_verify',
      channel: 'totp',
      targetMasked: 'Authenticator App',
      deliveryStatus: 'verified',
      attempts: 1,
      expiresAt: new Date(),
      consumedAt: new Date(),
    });

    res.json({ verified: true, usedRecovery });
  } catch (err) {
    handleErr(res, err, 'MFA verification failed');
  }
});

router.post('/api/mfa/phone', requireAuth, otpRateLimiter, async (req: AuthRequest, res: Response) => {
  try {
    const body = z
      .object({
        phone: z.string().min(7).max(24).regex(/^[+\d\s\-()]+$/, 'Enter a valid international phone number.'),
        totpCode: z.string().optional(),
      })
      .parse(req.body);

    // If user already has MFA enabled, require live TOTP code to change their phone number
    if (req.appUser!.mfaEnabled && req.appUser!.mfaSecretEncrypted) {
      const secret = decryptSecret(req.appUser!.mfaSecretEncrypted);
      if (!secret || !body.totpCode || !verifyTotpCode(secret, body.totpCode)) {
        res.status(403).json({
          error: 'Enter your current 6-digit authenticator code to update your security phone number.',
        });
        return;
      }
    }

    const cleanPhone = body.phone.trim();
    await db
      .update(users)
      .set({ phone: cleanPhone, phoneVerified: false })
      .where(eq(users.id, req.appUser!.id));

    await logSecurityEvent({
      organizationId: req.appUser!.organizationId,
      userId: req.appUser!.id,
      eventType: 'PHONE_UPDATED',
      severity: 'info',
      ipAddress: req.clientIp,
      deviceInfo: req.deviceLabel,
      message: `${req.appUser!.email} registered security phone ${maskPhone(cleanPhone)}`,
    });

    res.json({ phone: cleanPhone, phoneVerified: false });
  } catch (err) {
    handleErr(res, err, 'Failed to update phone number');
  }
});

router.post('/api/otp/request', requireAuth, otpRateLimiter, async (req: AuthRequest, res: Response) => {
  try {
    const body = z
      .object({
        actionKey: z.string().min(2).max(60),
        channel: z.enum(['whatsapp', 'sms', 'totp']),
      })
      .parse(req.body);

    const actionMeta = PROTECTED_ACTIONS[body.actionKey as ProtectedActionKey];
    const actionLabel = actionMeta?.label ?? body.actionKey;
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

    if (body.channel === 'totp') {
      if (!req.appUser!.mfaEnabled) {
        res.status(400).json({ error: 'Enable Authenticator App MFA first before requesting TOTP verification.' });
        return;
      }
      const [challenge] = await db
        .insert(otpChallenges)
        .values({
          organizationId: req.appUser!.organizationId,
          userId: req.appUser!.id,
          actionKey: body.actionKey,
          channel: 'totp',
          targetMasked: 'Authenticator App',
          deliveryStatus: 'sent',
          expiresAt,
        })
        .returning();
      res.json({
        challengeId: challenge.id,
        channel: 'totp',
        deliveryStatus: 'sent',
        detail: 'Enter the live 6-digit code shown in your authenticator app.',
        expiresAt: expiresAt.toISOString(),
      });
      return;
    }

    // External WhatsApp / SMS OTP
    const phone = req.appUser!.phone;
    if (!phone) {
      res.status(400).json({ error: 'Register a phone number under MFA & OTP Setup before requesting WhatsApp or SMS OTP.' });
      return;
    }

    const code = generateNumericOtp(6);
    const { hash, salt } = hashWithScrypt(code);
    const delivery = await deliverExternalOtp({
      channel: body.channel,
      phoneNumber: phone,
      code,
      actionLabel,
    });

    const [challenge] = await db
      .insert(otpChallenges)
      .values({
        organizationId: req.appUser!.organizationId,
        userId: req.appUser!.id,
        actionKey: body.actionKey,
        channel: body.channel,
        targetMasked: maskPhone(phone),
        codeHash: hash,
        codeSalt: salt,
        deliveryStatus: delivery.status,
        expiresAt,
      })
      .returning();

    res.status(delivery.status === 'sent' ? 200 : 422).json({
      challengeId: challenge.id,
      channel: body.channel,
      targetMasked: maskPhone(phone),
      deliveryStatus: delivery.status,
      detail: delivery.detail,
      expiresAt: expiresAt.toISOString(),
    });
  } catch (err) {
    handleErr(res, err, 'Failed to request OTP');
  }
});

router.post('/api/otp/verify', requireAuth, otpRateLimiter, async (req: AuthRequest, res: Response) => {
  try {
    const body = z
      .object({
        challengeId: z.number().int().positive(),
        code: z.string().regex(/^\d{6}$/, 'Enter a valid 6-digit code.'),
      })
      .parse(req.body);

    const [challenge] = await db
      .select()
      .from(otpChallenges)
      .where(and(eq(otpChallenges.id, body.challengeId), eq(otpChallenges.userId, req.appUser!.id)))
      .limit(1);

    if (!challenge) {
      res.status(404).json({ error: 'OTP challenge not found.' });
      return;
    }
    if (challenge.consumedAt) {
      res.status(400).json({ error: 'This verification code has already been used.' });
      return;
    }
    if (new Date(challenge.expiresAt).getTime() < Date.now()) {
      await db.update(otpChallenges).set({ deliveryStatus: 'expired' }).where(eq(otpChallenges.id, challenge.id));
      res.status(400).json({ error: 'This verification code has expired. Request a new one.' });
      return;
    }
    if (challenge.attempts >= challenge.maxAttempts) {
      res.status(429).json({ error: 'Maximum verification attempts exceeded for this challenge.' });
      return;
    }

    let ok = false;
    if (challenge.channel === 'totp') {
      const secret = req.appUser!.mfaSecretEncrypted ? decryptSecret(req.appUser!.mfaSecretEncrypted) : null;
      ok = Boolean(secret && verifyTotpCode(secret, body.code));
    } else if (challenge.codeHash && challenge.codeSalt) {
      ok = verifyScryptHash(body.code, challenge.codeHash, challenge.codeSalt);
    }

    await db
      .update(otpChallenges)
      .set({
        attempts: challenge.attempts + 1,
        ...(ok ? { deliveryStatus: 'verified', consumedAt: new Date() } : {}),
      })
      .where(eq(otpChallenges.id, challenge.id));

    if (!ok) {
      await logSecurityEvent({
        organizationId: req.appUser!.organizationId,
        userId: req.appUser!.id,
        eventType: 'OTP_VERIFY_FAILED',
        severity: 'warning',
        ipAddress: req.clientIp,
        deviceInfo: req.deviceLabel,
        message: `Invalid OTP attempt for action "${challenge.actionKey}" (${challenge.attempts + 1}/${challenge.maxAttempts})`,
      });
      res.status(401).json({ error: 'Incorrect verification code.' });
      return;
    }

    res.json({ verified: true, actionKey: challenge.actionKey });
  } catch (err) {
    handleErr(res, err, 'OTP verification failed');
  }
});

// =====================================================================
// 4. ADMINISTRATOR APPROVAL & DUAL-APPROVAL WORKFLOW
// =====================================================================

router.get(
  '/api/approvals',
  requireAuth,
  requireMinRole('admin'),
  async (req: AuthRequest, res: Response) => {
    try {
      const isSuperAdmin = req.appUser!.role === 'super_admin';
      const orgId = resolveScopedOrgId(req);
      const rows = await db
        .select()
        .from(approvalRequests)
        .where(isSuperAdmin ? undefined : eq(approvalRequests.organizationId, orgId))
        .orderBy(desc(approvalRequests.createdAt))
        .limit(60);

      const userRows = await db.select({ id: users.id, email: users.email, fullName: users.fullName }).from(users);
      const uMap = new Map(userRows.map((u) => [u.id, u]));

      res.json({
        actionsRegistry: PROTECTED_ACTIONS,
        approvals: rows.map((r) => ({
          ...r,
          requesterEmail: uMap.get(r.requestedByUserId)?.email ?? null,
          requesterName: uMap.get(r.requestedByUserId)?.fullName ?? null,
          firstApproverEmail: r.firstApproverUserId ? uMap.get(r.firstApproverUserId)?.email ?? null : null,
          secondApproverEmail: r.secondApproverUserId ? uMap.get(r.secondApproverUserId)?.email ?? null : null,
          firstApprovedAt: r.firstApprovedAt?.toISOString() ?? null,
          secondApprovedAt: r.secondApprovedAt?.toISOString() ?? null,
          createdAt: r.createdAt.toISOString(),
          updatedAt: r.updatedAt.toISOString(),
        })),
      });
    } catch (err) {
      handleErr(res, err, 'Failed to load approval requests');
    }
  },
);

const createApprovalSchema = z.object({
  actionKey: z.string().refine((k) => k in PROTECTED_ACTIONS, 'Unknown protected action.'),
  targetEntityType: z.string().max(40).optional().nullable(),
  targetEntityId: z.string().max(60).optional().nullable(),
  payloadJson: z.string().max(2000).optional().nullable(),
  reason: z.string().min(5).max(400),
  organizationId: z.number().int().positive().optional(),
});

router.post(
  '/api/approvals',
  requireAuth,
  requireMinRole('admin'),
  async (req: AuthRequest, res: Response) => {
    try {
      const data = createApprovalSchema.parse(req.body);
      const meta = PROTECTED_ACTIONS[data.actionKey as ProtectedActionKey];
      const orgId = resolveScopedOrgId(req);

      const [created] = await db
        .insert(approvalRequests)
        .values({
          organizationId: orgId,
          actionKey: data.actionKey,
          riskLevel: meta.risk,
          requiresDualApproval: meta.dualApproval,
          requestedByUserId: req.appUser!.id,
          targetEntityType: data.targetEntityType ?? null,
          targetEntityId: data.targetEntityId ?? null,
          payloadJson: data.payloadJson ?? null,
          reason: data.reason.trim(),
          status: 'pending',
        })
        .returning();

      await logSecurityEvent({
        organizationId: orgId,
        userId: req.appUser!.id,
        eventType: 'APPROVAL_REQUESTED',
        severity: meta.risk === 'critical' ? 'high' : 'warning',
        ipAddress: req.clientIp,
        deviceInfo: req.deviceLabel,
        message: `${req.appUser!.email} requested approval for "${meta.label}" (${meta.dualApproval ? 'Dual Approval' : 'Single Approval'})`,
      });

      res.status(201).json({ approval: { ...created, createdAt: created.createdAt.toISOString(), updatedAt: created.updatedAt.toISOString() } });
    } catch (err) {
      handleErr(res, err, 'Failed to submit approval request');
    }
  },
);

router.post(
  '/api/approvals/:id/approve',
  requireAuth,
  requireMinRole('admin'),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number.parseInt(req.params.id, 10);
      const body = z.object({ note: z.string().max(300).optional(), totpCode: z.string().optional() }).parse(req.body ?? {});
      const [item] = await db.select().from(approvalRequests).where(eq(approvalRequests.id, id)).limit(1);

      if (!item) {
        res.status(404).json({ error: 'Approval request not found.' });
        return;
      }
      if (item.status === 'rejected' || item.status === 'executed' || item.status === 'approved') {
        res.status(400).json({ error: `Approval request is already ${item.status}.` });
        return;
      }

      // Enforce tenant isolation for non-Super-Admin
      if (req.appUser!.role !== 'super_admin' && req.appUser!.organizationId !== item.organizationId) {
        res.status(403).json({ error: 'Forbidden: Cross-organisation approval denied.' });
        return;
      }

      // Enforce TOTP step-up if approver has MFA enabled
      if (req.appUser!.mfaEnabled && req.appUser!.mfaSecretEncrypted) {
        const secret = decryptSecret(req.appUser!.mfaSecretEncrypted);
        if (!secret || !body.totpCode || !verifyTotpCode(secret, body.totpCode)) {
          res.status(403).json({ error: 'MFA verification code required to approve protected actions.' });
          return;
        }
      }

      // Critical dual-approval actions require two DISTINCT approvers
      if (item.requiresDualApproval) {
        if (!item.firstApproverUserId) {
          const [updated] = await db
            .update(approvalRequests)
            .set({
              firstApproverUserId: req.appUser!.id,
              firstApprovedAt: new Date(),
              status: 'partially_approved',
              decisionNote: body.note ?? item.decisionNote,
              updatedAt: new Date(),
            })
            .where(eq(approvalRequests.id, id))
            .returning();

          await logSecurityEvent({
            organizationId: item.organizationId,
            userId: req.appUser!.id,
            eventType: 'APPROVAL_STEP_1',
            severity: 'high',
            ipAddress: req.clientIp,
            deviceInfo: req.deviceLabel,
            message: `${req.appUser!.email} recorded 1st approval on #${id} (${item.actionKey}). Second approver required.`,
          });
          res.json({ approval: { ...updated, updatedAt: updated.updatedAt.toISOString() } });
          return;
        }

        if (item.firstApproverUserId === req.appUser!.id) {
          res.status(400).json({
            error: 'Dual approval requires a different second administrator to approve this critical action.',
          });
          return;
        }

        const [updated] = await db
          .update(approvalRequests)
          .set({
            secondApproverUserId: req.appUser!.id,
            secondApprovedAt: new Date(),
            status: 'approved',
            decisionNote: body.note ?? item.decisionNote,
            updatedAt: new Date(),
          })
          .where(eq(approvalRequests.id, id))
          .returning();

        // Automatically execute safe supported target action upon final dual approval
        if (item.actionKey === 'disable_mfa' && item.targetEntityId) {
          const targetUid = Number.parseInt(item.targetEntityId, 10);
          if (Number.isFinite(targetUid)) {
            await db.update(users).set({ mfaEnabled: false }).where(eq(users.id, targetUid));
          }
        } else if (item.actionKey === 'delete_organization' && item.targetEntityId) {
          const targetOrgId = Number.parseInt(item.targetEntityId, 10);
          if (Number.isFinite(targetOrgId)) {
            await db.update(organizations).set({ status: 'suspended' }).where(eq(organizations.id, targetOrgId));
          }
        }

        await logSecurityEvent({
          organizationId: item.organizationId,
          userId: req.appUser!.id,
          eventType: 'APPROVAL_DUAL_COMPLETE',
          severity: 'critical',
          ipAddress: req.clientIp,
          deviceInfo: req.deviceLabel,
          message: `Dual approval completed for #${id} (${item.actionKey}) by ${req.appUser!.email}`,
        });

        res.json({ approval: { ...updated, updatedAt: updated.updatedAt.toISOString() } });
        return;
      }

      // Single approval flow
      const [updated] = await db
        .update(approvalRequests)
        .set({
          firstApproverUserId: req.appUser!.id,
          firstApprovedAt: new Date(),
          status: 'approved',
          decisionNote: body.note ?? item.decisionNote,
          updatedAt: new Date(),
        })
        .where(eq(approvalRequests.id, id))
        .returning();

      await logSecurityEvent({
        organizationId: item.organizationId,
        userId: req.appUser!.id,
        eventType: 'APPROVAL_GRANTED',
        severity: 'high',
        ipAddress: req.clientIp,
        deviceInfo: req.deviceLabel,
        message: `${req.appUser!.email} approved protected action #${id} (${item.actionKey})`,
      });

      res.json({ approval: { ...updated, updatedAt: updated.updatedAt.toISOString() } });
    } catch (err) {
      handleErr(res, err, 'Failed to approve request');
    }
  },
);

router.post(
  '/api/approvals/:id/reject',
  requireAuth,
  requireMinRole('admin'),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number.parseInt(req.params.id, 10);
      const body = z.object({ note: z.string().max(300).optional() }).parse(req.body ?? {});
      const [item] = await db.select().from(approvalRequests).where(eq(approvalRequests.id, id)).limit(1);
      if (!item) {
        res.status(404).json({ error: 'Approval request not found.' });
        return;
      }
      if (req.appUser!.role !== 'super_admin' && req.appUser!.organizationId !== item.organizationId) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }

      const [updated] = await db
        .update(approvalRequests)
        .set({
          status: 'rejected',
          decisionNote: body.note ?? 'Rejected by administrator',
          updatedAt: new Date(),
        })
        .where(eq(approvalRequests.id, id))
        .returning();

      await logSecurityEvent({
        organizationId: item.organizationId,
        userId: req.appUser!.id,
        eventType: 'APPROVAL_REJECTED',
        severity: 'info',
        ipAddress: req.clientIp,
        deviceInfo: req.deviceLabel,
        message: `${req.appUser!.email} rejected approval request #${id} (${item.actionKey})`,
      });

      res.json({ approval: { ...updated, updatedAt: updated.updatedAt.toISOString() } });
    } catch (err) {
      handleErr(res, err, 'Failed to reject request');
    }
  },
);

// =====================================================================
// 5. TEACHER & WORK SUPERVISOR MOBILE WORKSPACE
// =====================================================================

router.get('/api/mobile/home', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const orgId = resolveScopedOrgId(req);
    const todayStr =
      typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
        ? req.query.date
        : formatDateYmd(new Date());

    const [org] = await db.select().from(organizations).where(eq(organizations.id, orgId)).limit(1);
    const isSchool = !org || org.type === 'school' || org.type === 'college';

    const scopedDeptId =
      isTeacherOrSupervisorRole(req.appUser!.role) ? req.appUser!.assignedDepartmentId : null;

    let assignedScopeName = isSchool ? 'All Classes & Faculty' : 'All Departments & Teams';
    if (scopedDeptId) {
      const [dept] = await db
        .select({ name: departments.name })
        .from(departments)
        .where(eq(departments.id, scopedDeptId))
        .limit(1);
      if (dept) assignedScopeName = dept.name;
    }

    const rosterRows = await db
      .select({
        person: people,
        departmentName: departments.name,
      })
      .from(people)
      .leftJoin(departments, eq(people.departmentId, departments.id))
      .where(
        scopedDeptId
          ? and(
              eq(people.organizationId, orgId),
              eq(people.status, 'active'),
              eq(people.departmentId, scopedDeptId),
            )
          : and(eq(people.organizationId, orgId), eq(people.status, 'active')),
      )
      .orderBy(asc(people.fullName));

    const logsToday = await db
      .select()
      .from(attendanceLogs)
      .where(and(eq(attendanceLogs.organizationId, orgId), eq(attendanceLogs.date, todayStr)));
    const logByPerson = new Map(logsToday.map((l) => [l.personId, l]));

    let present = 0;
    let late = 0;
    let incomplete = 0;
    let onLeave = 0;
    const absentList = [];
    const lateList = [];
    const roster = [];

    for (const { person, departmentName } of rosterRows) {
      const log = logByPerson.get(person.id);
      let todayStatus = 'absent';
      if (log) {
        if (log.status === 'on_leave') {
          onLeave++;
          todayStatus = 'on_leave';
        } else if (log.status === 'late') {
          late++;
          present++;
          todayStatus = 'late';
          lateList.push({
            id: person.id,
            fullName: person.fullName,
            personCode: person.personCode,
            lateMinutes: log.lateMinutes,
            clockInAt: log.clockInAt?.toISOString() ?? null,
            departmentName,
          });
        } else if (log.status === 'incomplete') {
          incomplete++;
          present++;
          todayStatus = 'incomplete';
        } else if (log.clockInAt) {
          present++;
          todayStatus = log.clockOutAt ? 'clocked_out' : 'present';
        }
      } else {
        absentList.push({
          id: person.id,
          fullName: person.fullName,
          personCode: person.personCode,
          personType: person.personType,
          departmentName,
          classOrGrade: person.classOrGrade,
          jobTitle: person.jobTitle,
          guardianPhone: person.guardianPhone,
          phone: person.phone,
        });
      }

      roster.push({
        id: person.id,
        fullName: person.fullName,
        personCode: person.personCode,
        personType: person.personType,
        photoUrl: person.photoUrl,
        departmentName,
        classOrGrade: person.classOrGrade,
        jobTitle: person.jobTitle,
        todayStatus,
        clockInAt: log?.clockInAt?.toISOString() ?? null,
        clockOutAt: log?.clockOutAt?.toISOString() ?? null,
        lateMinutes: log?.lateMinutes ?? 0,
      });
    }

    const total = rosterRows.length;
    const absent = absentList.length;
    const rate = total - onLeave > 0 ? Math.round((present / (total - onLeave)) * 100) : 0;

    const reqRows = await db
      .select({
        req: correctionRequests,
        personCode: people.personCode,
        fullName: people.fullName,
        personType: people.personType,
        departmentName: departments.name,
        deptId: people.departmentId,
      })
      .from(correctionRequests)
      .innerJoin(people, eq(correctionRequests.personId, people.id))
      .leftJoin(departments, eq(people.departmentId, departments.id))
      .where(and(eq(correctionRequests.organizationId, orgId), eq(correctionRequests.status, 'pending')))
      .orderBy(desc(correctionRequests.createdAt))
      .limit(20);

    const notifRows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.organizationId, orgId))
      .orderBy(desc(notifications.createdAt))
      .limit(15);

    res.json({
      date: todayStr,
      roleLabel: ROLE_DISPLAY_NAMES[req.appUser!.role as UserRole] ?? req.appUser!.role,
      isSchool,
      assignedScopeName,
      stats: { total, present, late, absent, incomplete, onLeave, rate },
      absentList,
      lateList,
      roster,
      pendingRequests: reqRows
        .filter((r) => !scopedDeptId || r.deptId === scopedDeptId)
        .map(({ req: r, personCode, fullName, personType, departmentName }) => ({
          ...r,
          personCode,
          fullName,
          personType,
          departmentName,
          createdAt: r.createdAt.toISOString(),
          reviewedAt: r.reviewedAt?.toISOString() ?? null,
        })),
      notifications: notifRows.map((n) => ({ ...n, createdAt: n.createdAt.toISOString() })),
    });
  } catch (err) {
    handleErr(res, err, 'Failed to load mobile workspace');
  }
});

export default router;
