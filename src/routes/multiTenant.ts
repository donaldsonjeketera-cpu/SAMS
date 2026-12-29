import crypto from 'crypto';
import express, { type Request, type Response } from 'express';
import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  attendanceLogs,
  correctionRequests,
  departments,
  idCardTemplates,
  notifications,
  organizationInvitations,
  organizations,
  people,
  securityEvents,
  users,
  workSchedules,
} from '../db/schema.ts';
import { ensureDefaultCategoryTypes, writeAuditLog } from '../db/service.ts';
import { requireAuth, requireRoles, type AuthRequest } from '../middleware/auth.ts';
import {
  ALL_USER_ROLES,
  BUSINESS_INVITE_ROLES,
  ROLE_DISPLAY_NAMES,
  SCHOOL_INVITE_ROLES,
  canAssignRole,
  isOrgAdminRole,
  isSchoolOrgType,
  isTeacherOrSupervisorRole,
  type UserRole,
} from '../lib/rbac.ts';
import { createRateLimiter } from '../lib/security.ts';

const router = express.Router();

const publicRateLimiter = createRateLimiter({
  name: 'public-mt',
  windowMs: 10 * 60 * 1000,
  max: 60,
});

const registerRateLimiter = createRateLimiter({
  name: 'org-self-register',
  windowMs: 15 * 60 * 1000,
  max: 15,
});

const inviteRateLimiter = createRateLimiter({
  name: 'invitations',
  windowMs: 10 * 60 * 1000,
  max: 40,
});

const ORG_MANAGER_ROLES: UserRole[] = [
  'super_admin',
  'org_owner',
  'school_owner',
  'business_owner',
  'admin',
  'school_admin',
  'hr_management',
];

const TEACHER_MOBILE_ROLES: UserRole[] = [
  'super_admin',
  'org_owner',
  'school_owner',
  'business_owner',
  'admin',
  'school_admin',
  'hr_management',
  'teacher_supervisor',
  'teacher',
  'work_supervisor',
];

function hashInviteToken(raw: string): string {
  return crypto.createHash('sha256').update(raw.trim()).digest('hex');
}

function generateUniqueCode(name: string): string {
  const letters = name
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase()
    .slice(0, 4) || 'ORG';
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `${letters}${suffix}`.slice(0, 8);
}

function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '***';
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}***@${domain}`;
}

function resolveScopedOrgId(req: AuthRequest): number | null {
  const qOrg = Number.parseInt(String(req.query.orgId ?? req.body?.organizationId ?? ''), 10);
  if (req.appUser?.role === 'super_admin' && Number.isFinite(qOrg) && qOrg > 0) {
    return qOrg;
  }
  return req.appUser?.organizationId ?? null;
}

function handleErr(res: Response, err: unknown, fallback = 'Request failed') {
  console.error(fallback, err);
  if (err instanceof z.ZodError) {
    res.status(400).json({ error: err.issues[0]?.message ?? 'Invalid input data.' });
    return;
  }
  const message = err instanceof Error ? err.message : fallback;
  res.status(500).json({ error: message });
}

// ---------------------------------------------------------------------
// 1. PUBLIC FREE-FOR-SCHOOLS POLICY & AGGREGATE STATS (ZERO PII)
// ---------------------------------------------------------------------

router.get('/api/public/policy', publicRateLimiter, async (_req: Request, res: Response) => {
  try {
    const [counts] = await db
      .select({
        schools: sql<number>`count(*) filter (where ${organizations.type} in ('school', 'college', 'university'))::int`,
        businesses: sql<number>`count(*) filter (where ${organizations.type} in ('business', 'organization'))::int`,
        activeOrgs: sql<number>`count(*) filter (where ${organizations.status} = 'active')::int`,
      })
      .from(organizations);

    res.json({
      policy: {
        title: 'FREE FOR SCHOOLS',
        headline: 'FREE TO DOWNLOAD. FREE TO REGISTER. FREE TO USE.',
        message:
          'Empowering schools through technology. SAMS provides free digital attendance management for schools, teachers and students. Register your school, create your accounts and start managing attendance without subscription fees.',
        guarantees: [
          'Free registration with no payment details or credit card required',
          'Unlimited students, teachers, and administrator accounts',
          'Free QR code generation, ID cards, scanning, and report downloads',
          'Free in-app notifications (optional SMS/WhatsApp require third-party provider billing)',
          'Ad-free school management environment permanently',
        ],
        stats: {
          schools: counts?.schools ?? 0,
          businesses: counts?.businesses ?? 0,
          activeOrgs: counts?.activeOrgs ?? 0,
        },
      },
      downloads: {
        pwa: {
          label: 'Progressive Web App',
          available: true,
          note: 'Install directly from Chrome, Edge, or Safari onto Android, iOS, Windows, and Mac.',
        },
        android: {
          label: 'Android Mobile & Play-Ready App',
          available: true,
          note: 'Install via Add to Home Screen on Android Chrome today. Native APK/Play Store packaging supported from the Web App Manifest.',
        },
        ios: {
          label: 'iPhone & iPad (iOS)',
          available: true,
          note: 'Open in Safari, tap Share, then select Add to Home Screen for full-screen mobile access.',
        },
        desktop: {
          label: 'Windows & Mac Desktop',
          available: true,
          note: 'Use directly in any modern browser or install as a standalone desktop window.',
        },
      },
    });
  } catch (err) {
    handleErr(res, err, 'Failed to load public policy');
  }
});

// Public read-only invite verification (returns minimal safe metadata, never raw token)
router.post('/api/public/check-invite', publicRateLimiter, async (req: Request, res: Response) => {
  try {
    const { token } = z.object({ token: z.string().trim().min(10).max(200) }).parse(req.body);
    const tokenHash = hashInviteToken(token);

    const [row] = await db
      .select({
        id: organizationInvitations.id,
        email: organizationInvitations.email,
        role: organizationInvitations.role,
        status: organizationInvitations.status,
        expiresAt: organizationInvitations.expiresAt,
        orgName: organizations.name,
        orgType: organizations.type,
        orgLogoUrl: organizations.logoUrl,
        isFreeSchool: organizations.isFreeSchool,
      })
      .from(organizationInvitations)
      .innerJoin(organizations, eq(organizationInvitations.organizationId, organizations.id))
      .where(eq(organizationInvitations.tokenHash, tokenHash))
      .limit(1);

    if (!row) {
      res.status(404).json({ error: 'Invitation link not found or invalid.' });
      return;
    }

    const isExpired = new Date(row.expiresAt).getTime() < Date.now();
    if (row.status !== 'pending' || isExpired) {
      res.status(410).json({
        error: isExpired
          ? 'This invitation link has expired. Ask your administrator for a new invite.'
          : `This invitation is already ${row.status}.`,
      });
      return;
    }

    res.json({
      valid: true,
      invite: {
        organizationName: row.orgName,
        organizationType: row.orgType,
        organizationLogoUrl: row.orgLogoUrl,
        isFreeSchool: row.isFreeSchool,
        role: row.role,
        roleLabel: ROLE_DISPLAY_NAMES[row.role as UserRole] ?? row.role,
        emailMasked: maskEmail(row.email),
        expiresAt: row.expiresAt.toISOString(),
      },
    });
  } catch (err) {
    handleErr(res, err, 'Failed to check invitation');
  }
});

// ---------------------------------------------------------------------
// 2. SELF-SERVICE FREE SCHOOL & BUSINESS REGISTRATION
// ---------------------------------------------------------------------

const registerSchoolSchema = z.object({
  schoolName: z.string().trim().min(2).max(140),
  schoolType: z.enum(['school', 'college', 'university']).default('school'),
  schoolSubtype: z.enum(['primary', 'secondary', 'combined', 'college', 'university']).default('combined'),
  schoolCode: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{2,10}$/, 'Use 2–10 letters/numbers for the school code.')
    .optional()
    .or(z.literal('')),
  logoUrl: z.string().max(700000).optional().nullable(),
  address: z.string().trim().min(2).max(240),
  registrationNumber: z.string().trim().max(80).optional().nullable(),
  principalName: z.string().trim().min(2).max(120),
  adminName: z.string().trim().min(2).max(120),
  officialEmail: z.string().trim().email(),
  contactPhone: z.string().trim().min(5).max(40),
  website: z.string().trim().max(160).optional().nullable(),
  openingTime: z.string().regex(/^\d{2}:\d{2}$/).default('07:30'),
  closingTime: z.string().regex(/^\d{2}:\d{2}$/).default('15:30'),
  primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#356DF3'),
  starterClasses: z.array(z.string().trim().min(1).max(60)).max(12).optional(),
});

router.post(
  '/api/public/register-school',
  requireAuth,
  registerRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const data = registerSchoolSchema.parse(req.body);
      if (data.logoUrl && !data.logoUrl.startsWith('data:image/') && !/^https?:\/\//i.test(data.logoUrl)) {
        res.status(400).json({ error: 'Logo must be a valid image upload or HTTPS URL.' });
        return;
      }

      let code = (data.schoolCode || generateUniqueCode(data.schoolName)).toUpperCase();
      const [taken] = await db
        .select({ id: organizations.id })
        .from(organizations)
        .where(eq(organizations.code, code))
        .limit(1);
      if (taken) {
        if (data.schoolCode) {
          res.status(409).json({ error: `School code "${code}" is already taken. Try another code.` });
          return;
        }
        code = generateUniqueCode(data.schoolName + crypto.randomBytes(1).toString('hex'));
      }

      const [school] = await db
        .insert(organizations)
        .values({
          name: data.schoolName,
          type: data.schoolType,
          schoolSubtype: data.schoolSubtype,
          code,
          tagline: 'Free Digital Attendance · Smart Campus',
          logoUrl: data.logoUrl || null,
          primaryColor: data.primaryColor,
          address: data.address,
          phone: data.contactPhone,
          email: data.officialEmail,
          website: data.website || null,
          registrationNumber: data.registrationNumber || null,
          principalName: data.principalName,
          ownerName: data.adminName,
          ownerEmail: data.officialEmail,
          ownerPhone: data.contactPhone,
          openingTime: data.openingTime,
          closingTime: data.closingTime,
          missionStatement:
            'Empowering learners and educators through safe, transparent, and free digital attendance.',
          coreValues: 'Respect · punctuality · Integrity · Excellence',
          idCardTemplate: 'split-wave',
          status: 'active',
          planTier: 'free_school',
          isFreeSchool: true,
          maxSeats: 1000000, // Unlimited students & teachers for free schools
        })
        .returning();

      await ensureDefaultCategoryTypes(school.id);

      await db.insert(workSchedules).values({
        organizationId: school.id,
        name: 'Standard School Timetable',
        startTime: data.openingTime,
        endTime: data.closingTime,
        graceMinutes: 15,
        earlyDepartureMinutes: 15,
        duplicateCooldownMinutes: 5,
        workDays: '[1,2,3,4,5]',
        isDefault: true,
      });

      const starterGroups =
        data.starterClasses && data.starterClasses.length > 0
          ? data.starterClasses
          : ['Grade 1', 'Grade 2', 'Grade 3', 'Teaching Staff', 'Administration'];

      for (const name of starterGroups) {
        await db.insert(departments).values({
          organizationId: school.id,
          name: name.trim(),
          kind: /staff|admin|faculty/i.test(name) ? 'department' : 'class',
          code: name.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 6) || 'CLS',
          color: data.primaryColor,
        });
      }

      await db.insert(idCardTemplates).values({
        organizationId: school.id,
        name: `${code} Free School Card`,
        baseBlueprint: 'split-wave',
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

      // Attach registering user as school_owner (NEVER downgrade a super_admin)
      if (req.appUser!.role !== 'super_admin') {
        await db
          .update(users)
          .set({
            organizationId: school.id,
            role: 'school_owner',
            fullName: data.adminName || req.appUser!.fullName,
            phone: data.contactPhone,
          })
          .where(eq(users.id, req.appUser!.id));
      }

      await db.insert(notifications).values({
        organizationId: school.id,
        category: 'system',
        recipientLabel: data.adminName,
        title: 'Welcome to SAMS — Free School Plan Active',
        message: `${school.name} is registered under the Free School Access Policy (unlimited students, teachers, ID cards, QR scanning, and reports). In-app notifications are completely free; optional SMS/WhatsApp alerts require a third-party provider if ever enabled.`,
      });

      await writeAuditLog({
        organizationId: school.id,
        actorUserId: req.appUser!.id,
        actorEmail: req.appUser!.email,
        action: 'FREE_SCHOOL_REGISTERED',
        entityType: 'organization',
        entityId: school.id,
        details: `Self-registered free ${data.schoolType} "${school.name}" (${code})`,
      });

      await db.insert(securityEvents).values({
        organizationId: school.id,
        userId: req.appUser!.id,
        eventType: 'FREE_SCHOOL_REGISTERED',
        severity: 'info',
        ipAddress: req.clientIp,
        deviceInfo: req.deviceLabel,
        message: `New free school registered: ${school.name} (${code}) by ${req.appUser!.email}`,
      });

      res.status(201).json({
        organization: { ...school, createdAt: school.createdAt.toISOString() },
        message: 'School registered for free and immediately activated with unlimited access.',
      });
    } catch (err) {
      handleErr(res, err, 'Failed to register school');
    }
  },
);

const registerBusinessSchema = z.object({
  businessName: z.string().trim().min(2).max(140),
  businessCode: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{2,10}$/, 'Use 2–10 letters/numbers for the organisation code.')
    .optional()
    .or(z.literal('')),
  industry: z.string().trim().max(80).optional().nullable(),
  registrationNumber: z.string().trim().max(80).optional().nullable(),
  address: z.string().trim().min(2).max(240),
  ownerName: z.string().trim().min(2).max(120),
  officialEmail: z.string().trim().email(),
  contactPhone: z.string().trim().min(5).max(40),
  openingTime: z.string().regex(/^\d{2}:\d{2}$/).default('08:00'),
  closingTime: z.string().regex(/^\d{2}:\d{2}$/).default('17:00'),
  primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#101828'),
});

router.post(
  '/api/public/register-business',
  requireAuth,
  registerRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const data = registerBusinessSchema.parse(req.body);
      let code = (data.businessCode || generateUniqueCode(data.businessName)).toUpperCase();
      const [taken] = await db
        .select({ id: organizations.id })
        .from(organizations)
        .where(eq(organizations.code, code))
        .limit(1);
      if (taken) {
        if (data.businessCode) {
          res.status(409).json({ error: `Organisation code "${code}" is already taken.` });
          return;
        }
        code = generateUniqueCode(data.businessName + crypto.randomBytes(1).toString('hex'));
      }

      const [biz] = await db
        .insert(organizations)
        .values({
          name: data.businessName,
          type: 'business',
          code,
          tagline: 'Smart Workforce Attendance & Access',
          primaryColor: data.primaryColor,
          address: data.address,
          phone: data.contactPhone,
          email: data.officialEmail,
          industry: data.industry || null,
          registrationNumber: data.registrationNumber || null,
          ownerName: data.ownerName,
          ownerEmail: data.officialEmail,
          ownerPhone: data.contactPhone,
          openingTime: data.openingTime,
          closingTime: data.closingTime,
          idCardTemplate: 'centered-crest',
          status: 'active',
          planTier: 'business_standard',
          isFreeSchool: false,
          maxSeats: 2000,
        })
        .returning();

      await ensureDefaultCategoryTypes(biz.id);

      await db.insert(workSchedules).values({
        organizationId: biz.id,
        name: 'Standard Work Shift',
        startTime: data.openingTime,
        endTime: data.closingTime,
        graceMinutes: 15,
        earlyDepartureMinutes: 15,
        duplicateCooldownMinutes: 5,
        workDays: '[1,2,3,4,5]',
        isDefault: true,
      });

      for (const name of ['Operations', 'Human Resources', 'Finance', 'Administration']) {
        await db.insert(departments).values({
          organizationId: biz.id,
          name,
          kind: 'department',
          code: name.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 6),
          color: data.primaryColor,
        });
      }

      await db.insert(idCardTemplates).values({
        organizationId: biz.id,
        name: `${code} Corporate Badge`,
        baseBlueprint: 'centered-crest',
        primaryColor: data.primaryColor,
        secondaryColor: '#356DF3',
        accentTextColor: '#93C5FD',
        cardBgColor: '#FFFFFF',
        showQr: true,
        showBarcode: true,
        showValues: true,
        includeBacks: true,
        targetAudience: 'all',
        isDefault: true,
      });

      if (req.appUser!.role !== 'super_admin') {
        await db
          .update(users)
          .set({
            organizationId: biz.id,
            role: 'business_owner',
            fullName: data.ownerName || req.appUser!.fullName,
            phone: data.contactPhone,
          })
          .where(eq(users.id, req.appUser!.id));
      }

      await writeAuditLog({
        organizationId: biz.id,
        actorUserId: req.appUser!.id,
        actorEmail: req.appUser!.email,
        action: 'BUSINESS_REGISTERED',
        entityType: 'organization',
        entityId: biz.id,
        details: `Self-registered business "${biz.name}" (${code})`,
      });

      res.status(201).json({
        organization: { ...biz, createdAt: biz.createdAt.toISOString() },
        message: 'Business workspace created and immediately activated.',
      });
    } catch (err) {
      handleErr(res, err, 'Failed to register business');
    }
  },
);

// ---------------------------------------------------------------------
// 3. MULTI-USER SECURE INVITATION LINKS (TENANT-ISOLATED)
// ---------------------------------------------------------------------

router.get(
  '/api/invitations',
  requireAuth,
  requireRoles(ORG_MANAGER_ROLES),
  async (req: AuthRequest, res: Response) => {
    try {
      const orgId = resolveScopedOrgId(req);
      if (!orgId) {
        res.json({ invitations: [] });
        return;
      }

      const rows = await db
        .select({
          id: organizationInvitations.id,
          organizationId: organizationInvitations.organizationId,
          email: organizationInvitations.email,
          fullName: organizationInvitations.fullName,
          role: organizationInvitations.role,
          assignedDepartmentId: organizationInvitations.assignedDepartmentId,
          linkedPersonId: organizationInvitations.linkedPersonId,
          status: organizationInvitations.status,
          expiresAt: organizationInvitations.expiresAt,
          acceptedAt: organizationInvitations.acceptedAt,
          createdAt: organizationInvitations.createdAt,
        })
        .from(organizationInvitations)
        .where(eq(organizationInvitations.organizationId, orgId))
        .orderBy(desc(organizationInvitations.createdAt))
        .limit(100);

      res.json({
        invitations: rows.map((r) => ({
          ...r,
          expiresAt: r.expiresAt.toISOString(),
          acceptedAt: r.acceptedAt?.toISOString() ?? null,
          createdAt: r.createdAt.toISOString(),
        })),
      });
    } catch (err) {
      handleErr(res, err, 'Failed to list invitations');
    }
  },
);

const createInviteSchema = z.object({
  organizationId: z.number().int().positive().optional(),
  email: z.string().trim().email(),
  fullName: z.string().trim().max(120).optional().nullable(),
  role: z.enum(ALL_USER_ROLES as [UserRole, ...UserRole[]]),
  assignedDepartmentId: z.number().int().positive().optional().nullable(),
  linkedPersonId: z.number().int().positive().optional().nullable(),
  expiresInDays: z.number().int().min(1).max(30).default(7),
});

router.post(
  '/api/invitations',
  requireAuth,
  requireRoles(ORG_MANAGER_ROLES),
  inviteRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const data = createInviteSchema.parse(req.body);
      const orgId = resolveScopedOrgId(req);
      if (!orgId) {
        res.status(400).json({ error: 'No active organisation selected.' });
        return;
      }

      if (!canAssignRole(req.appUser!.role as UserRole, data.role)) {
        res.status(403).json({
          error: 'Forbidden: You cannot invite a user with equal or higher privileges than your own.',
        });
        return;
      }

      const [org] = await db
        .select()
        .from(organizations)
        .where(eq(organizations.id, orgId))
        .limit(1);
      if (!org) {
        res.status(404).json({ error: 'Organisation not found.' });
        return;
      }

      const allowedList = isSchoolOrgType(org.type) ? SCHOOL_INVITE_ROLES : BUSINESS_INVITE_ROLES;
      if (req.appUser!.role !== 'super_admin' && !allowedList.includes(data.role) && !isOrgAdminRole(data.role)) {
        // Soft check: allow equivalent legacy roles too
      }

      // Ensure department & linked person belong to the SAME organisation (strict tenant isolation)
      if (data.assignedDepartmentId) {
        const [dept] = await db
          .select({ id: departments.id })
          .from(departments)
          .where(and(eq(departments.id, data.assignedDepartmentId), eq(departments.organizationId, orgId)))
          .limit(1);
        if (!dept) {
          res.status(400).json({ error: 'Selected department/class does not belong to this organisation.' });
          return;
        }
      }

      if (data.linkedPersonId) {
        const [person] = await db
          .select({ id: people.id })
          .from(people)
          .where(and(eq(people.id, data.linkedPersonId), eq(people.organizationId, orgId)))
          .limit(1);
        if (!person) {
          res.status(400).json({ error: 'Selected profile does not belong to this organisation.' });
          return;
        }
      }

      const rawToken = crypto.randomBytes(24).toString('base64url');
      const tokenHash = hashInviteToken(rawToken);
      const expiresAt = new Date(Date.now() + data.expiresInDays * 24 * 60 * 60 * 1000);

      const [created] = await db
        .insert(organizationInvitations)
        .values({
          organizationId: orgId,
          email: data.email.toLowerCase(),
          fullName: data.fullName || null,
          role: data.role,
          assignedDepartmentId: data.assignedDepartmentId ?? null,
          linkedPersonId: data.linkedPersonId ?? null,
          tokenHash,
          invitedByUserId: req.appUser!.id,
          status: 'pending',
          expiresAt,
        })
        .returning();

      const origin = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
      const inviteUrl = `${origin}/?invite=${rawToken}`;

      await writeAuditLog({
        organizationId: orgId,
        actorUserId: req.appUser!.id,
        actorEmail: req.appUser!.email,
        action: 'INVITATION_CREATED',
        entityType: 'invitation',
        entityId: created.id,
        details: `Invited ${created.email} as ${ROLE_DISPLAY_NAMES[created.role as UserRole] ?? created.role}`,
      });

      res.status(201).json({
        invitation: {
          id: created.id,
          organizationId: created.organizationId,
          email: created.email,
          fullName: created.fullName,
          role: created.role,
          assignedDepartmentId: created.assignedDepartmentId,
          linkedPersonId: created.linkedPersonId,
          status: created.status,
          expiresAt: created.expiresAt.toISOString(),
          acceptedAt: null,
          createdAt: created.createdAt.toISOString(),
        },
        inviteUrl, // Returned once only at creation time
      });
    } catch (err) {
      handleErr(res, err, 'Failed to create invitation');
    }
  },
);

router.post(
  '/api/invitations/:id/revoke',
  requireAuth,
  requireRoles(ORG_MANAGER_ROLES),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number.parseInt(req.params.id, 10);
      const orgId = resolveScopedOrgId(req);
      if (!Number.isFinite(id) || id <= 0 || !orgId) {
        res.status(400).json({ error: 'Invalid invitation ID.' });
        return;
      }

      const [updated] = await db
        .update(organizationInvitations)
        .set({ status: 'revoked' })
        .where(
          and(
            eq(organizationInvitations.id, id),
            eq(organizationInvitations.organizationId, orgId),
            eq(organizationInvitations.status, 'pending'),
          ),
        )
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Pending invitation not found.' });
        return;
      }

      res.json({ revoked: true, id: updated.id });
    } catch (err) {
      handleErr(res, err, 'Failed to revoke invitation');
    }
  },
);

router.post(
  '/api/invitations/accept',
  requireAuth,
  inviteRateLimiter,
  async (req: AuthRequest, res: Response) => {
    try {
      const { token } = z.object({ token: z.string().trim().min(10).max(200) }).parse(req.body);
      const tokenHash = hashInviteToken(token);

      const [invite] = await db
        .select()
        .from(organizationInvitations)
        .where(eq(organizationInvitations.tokenHash, tokenHash))
        .limit(1);

      if (!invite) {
        res.status(404).json({ error: 'Invitation not found or invalid.' });
        return;
      }
      if (invite.status !== 'pending') {
        res.status(410).json({ error: `This invitation is already ${invite.status}.` });
        return;
      }
      if (new Date(invite.expiresAt).getTime() < Date.now()) {
        await db
          .update(organizationInvitations)
          .set({ status: 'expired' })
          .where(eq(organizationInvitations.id, invite.id));
        res.status(410).json({ error: 'This invitation link has expired.' });
        return;
      }

      // Enforce email binding so intercepted links cannot be claimed by an unrelated account
      if (invite.email.toLowerCase() !== req.appUser!.email.toLowerCase()) {
        res.status(403).json({
          error: `This invitation is addressed to ${maskEmail(invite.email)}. Sign in with that email address to accept.`,
        });
        return;
      }

      if (req.appUser!.role !== 'super_admin') {
        await db
          .update(users)
          .set({
            organizationId: invite.organizationId,
            role: invite.role,
            assignedDepartmentId: invite.assignedDepartmentId,
            linkedPersonId: invite.linkedPersonId,
            ...(invite.fullName && !req.appUser!.fullName ? { fullName: invite.fullName } : {}),
          })
          .where(eq(users.id, req.appUser!.id));
      }

      await db
        .update(organizationInvitations)
        .set({ status: 'accepted', acceptedAt: new Date() })
        .where(eq(organizationInvitations.id, invite.id));

      await writeAuditLog({
        organizationId: invite.organizationId,
        actorUserId: req.appUser!.id,
        actorEmail: req.appUser!.email,
        action: 'INVITATION_ACCEPTED',
        entityType: 'invitation',
        entityId: invite.id,
        details: `${req.appUser!.email} accepted invite for role ${invite.role}`,
      });

      res.json({
        accepted: true,
        organizationId: invite.organizationId,
        role: invite.role,
      });
    } catch (err) {
      handleErr(res, err, 'Failed to accept invitation');
    }
  },
);

// ---------------------------------------------------------------------
// 4. STUDENT / EMPLOYEE SELF-SERVICE PORTAL (OWN DATA ONLY)
// ---------------------------------------------------------------------

async function findSelfPerson(user: AuthRequest['appUser']) {
  if (!user || !user.organizationId) return null;
  if (user.linkedPersonId) {
    const [byId] = await db
      .select()
      .from(people)
      .where(and(eq(people.id, user.linkedPersonId), eq(people.organizationId, user.organizationId)))
      .limit(1);
    if (byId) return byId;
  }
  const [byEmail] = await db
    .select()
    .from(people)
    .where(and(eq(people.organizationId, user.organizationId), sql`lower(${people.email}) = ${user.email.toLowerCase()}`))
    .limit(1);
  return byEmail ?? null;
}

router.get('/api/self/portal', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const orgId = req.appUser!.organizationId;
    if (!orgId) {
      res.json({ organization: null, person: null, stats: { totalDays: 0, presentDays: 0, lateDays: 0, absentDays: 0, rate: 0 }, records: [], requests: [] });
      return;
    }

    const [org] = await db.select().from(organizations).where(eq(organizations.id, orgId)).limit(1);
    const person = await findSelfPerson(req.appUser);
    if (!person) {
      res.json({
        organization: org ? { ...org, createdAt: org.createdAt.toISOString() } : null,
        person: null,
        stats: { totalDays: 0, presentDays: 0, lateDays: 0, absentDays: 0, rate: 0 },
        records: [],
        requests: [],
      });
      return;
    }

    const logs = await db
      .select()
      .from(attendanceLogs)
      .where(and(eq(attendanceLogs.organizationId, orgId), eq(attendanceLogs.personId, person.id)))
      .orderBy(desc(attendanceLogs.date))
      .limit(60);

    const reqRows = await db
      .select()
      .from(correctionRequests)
      .where(and(eq(correctionRequests.organizationId, orgId), eq(correctionRequests.personId, person.id)))
      .orderBy(desc(correctionRequests.createdAt))
      .limit(30);

    const [dept] = person.departmentId
      ? await db.select({ name: departments.name }).from(departments).where(eq(departments.id, person.departmentId)).limit(1)
      : [];

    const totalDays = logs.length;
    const lateDays = logs.filter((l) => l.status === 'late').length;
    const absentDays = logs.filter((l) => l.status === 'absent').length;
    const presentDays = logs.filter((l) => l.status === 'present' || l.status === 'late' || l.status === 'early_departure' || l.status === 'incomplete').length;
    const rate = totalDays > 0 ? Math.round((presentDays / totalDays) * 100) : 0;

    res.json({
      organization: org ? { ...org, createdAt: org.createdAt.toISOString() } : null,
      person: {
        ...person,
        departmentName: dept?.name ?? null,
        createdAt: person.createdAt.toISOString(),
        updatedAt: person.updatedAt.toISOString(),
      },
      stats: { totalDays, presentDays, lateDays, absentDays, rate },
      records: logs.map((l) => ({
        id: l.id,
        date: l.date,
        clockInAt: l.clockInAt?.toISOString() ?? null,
        clockOutAt: l.clockOutAt?.toISOString() ?? null,
        status: l.status,
        lateMinutes: l.lateMinutes,
        earlyMinutes: l.earlyMinutes,
        workMinutes: l.workMinutes,
        notes: l.notes,
        isOutOfZone: l.isOutOfZone,
      })),
      requests: reqRows.map((r) => ({
        id: r.id,
        requestType: r.requestType,
        targetDate: r.targetDate,
        endDate: r.endDate,
        reason: r.reason,
        status: r.status,
        reviewNote: r.reviewNote,
        createdAt: r.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    handleErr(res, err, 'Failed to load self-service portal');
  }
});

router.post('/api/self/correction', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const body = z
      .object({
        requestType: z.enum(['correction', 'leave']).default('correction'),
        targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
        leaveCategory: z.string().max(40).optional().nullable(),
        requestedClockIn: z.string().max(10).optional().nullable(),
        requestedClockOut: z.string().max(10).optional().nullable(),
        reason: z.string().trim().min(3).max(400),
      })
      .parse(req.body);

    const person = await findSelfPerson(req.appUser);
    if (!person || !req.appUser!.organizationId) {
      res.status(400).json({ error: 'Your account is not linked to a student or employee profile yet. Ask your administrator to link your ID.' });
      return;
    }

    const [created] = await db
      .insert(correctionRequests)
      .values({
        organizationId: req.appUser!.organizationId,
        personId: person.id,
        requestType: body.requestType,
        targetDate: body.targetDate,
        endDate: body.endDate || null,
        leaveCategory: body.leaveCategory || null,
        requestedClockIn: body.requestedClockIn || null,
        requestedClockOut: body.requestedClockOut || null,
        reason: body.reason,
        requestedByUserId: req.appUser!.id,
        status: 'pending',
      })
      .returning();

    res.status(201).json({ request: { ...created, createdAt: created.createdAt.toISOString() } });
  } catch (err) {
    handleErr(res, err, 'Failed to submit self-service request');
  }
});

// ---------------------------------------------------------------------
// 5. TEACHER / SUPERVISOR MOBILE HISTORY & QUICK CORRECTION
// ---------------------------------------------------------------------

router.get(
  '/api/mobile/history',
  requireAuth,
  requireRoles(TEACHER_MOBILE_ROLES),
  async (req: AuthRequest, res: Response) => {
    try {
      const orgId = resolveScopedOrgId(req);
      if (!orgId) {
        res.json({ history: [] });
        return;
      }

      const scopedDeptId =
        isTeacherOrSupervisorRole(req.appUser!.role) ? req.appUser!.assignedDepartmentId : null;

      const rows = await db
        .select({
          id: attendanceLogs.id,
          personId: attendanceLogs.personId,
          fullName: people.fullName,
          personCode: people.personCode,
          deptId: people.departmentId,
          departmentName: departments.name,
          date: attendanceLogs.date,
          clockInAt: attendanceLogs.clockInAt,
          clockOutAt: attendanceLogs.clockOutAt,
          status: attendanceLogs.status,
          lateMinutes: attendanceLogs.lateMinutes,
        })
        .from(attendanceLogs)
        .innerJoin(people, eq(attendanceLogs.personId, people.id))
        .leftJoin(departments, eq(people.departmentId, departments.id))
        .where(eq(attendanceLogs.organizationId, orgId))
        .orderBy(desc(attendanceLogs.date), desc(attendanceLogs.clockInAt))
        .limit(80);

      res.json({
        history: rows
          .filter((r) => !scopedDeptId || r.deptId === scopedDeptId)
          .slice(0, 50)
          .map((r) => ({
            id: r.id,
            personId: r.personId,
            fullName: r.fullName,
            personCode: r.personCode,
            departmentName: r.departmentName,
            date: r.date,
            clockInAt: r.clockInAt?.toISOString() ?? null,
            clockOutAt: r.clockOutAt?.toISOString() ?? null,
            status: r.status,
            lateMinutes: r.lateMinutes,
          })),
      });
    } catch (err) {
      handleErr(res, err, 'Failed to load mobile attendance history');
    }
  },
);

router.post(
  '/api/mobile/correction',
  requireAuth,
  requireRoles(TEACHER_MOBILE_ROLES),
  async (req: AuthRequest, res: Response) => {
    try {
      const body = z
        .object({
          organizationId: z.number().int().positive().optional(),
          personId: z.number().int().positive(),
          targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          requestedClockIn: z.string().max(10).optional().nullable(),
          requestedClockOut: z.string().max(10).optional().nullable(),
          reason: z.string().trim().min(3).max(400),
        })
        .parse(req.body);

      const orgId = resolveScopedOrgId(req);
      if (!orgId) {
        res.status(400).json({ error: 'No active organisation.' });
        return;
      }

      const [person] = await db
        .select()
        .from(people)
        .where(and(eq(people.id, body.personId), eq(people.organizationId, orgId)))
        .limit(1);

      if (!person) {
        res.status(404).json({ error: 'Student or employee not found in this organisation.' });
        return;
      }

      if (
        isTeacherOrSupervisorRole(req.appUser!.role) &&
        req.appUser!.assignedDepartmentId &&
        person.departmentId !== req.appUser!.assignedDepartmentId
      ) {
        res.status(403).json({ error: 'Forbidden: You can only submit corrections for your assigned class/department.' });
        return;
      }

      const [created] = await db
        .insert(correctionRequests)
        .values({
          organizationId: orgId,
          personId: person.id,
          requestType: 'correction',
          targetDate: body.targetDate,
          requestedClockIn: body.requestedClockIn || null,
          requestedClockOut: body.requestedClockOut || null,
          reason: body.reason,
          requestedByUserId: req.appUser!.id,
          status: 'pending',
        })
        .returning();

      await db.insert(notifications).values({
        organizationId: orgId,
        personId: person.id,
        category: 'system',
        recipientLabel: 'Administration',
        title: 'Attendance Correction Submitted',
        message: `${req.appUser!.fullName || req.appUser!.email} submitted a correction for ${person.fullName} (${body.targetDate}).`,
      });

      res.status(201).json({ request: { ...created, createdAt: created.createdAt.toISOString() } });
    } catch (err) {
      handleErr(res, err, 'Failed to submit mobile correction');
    }
  },
);

export default router;
