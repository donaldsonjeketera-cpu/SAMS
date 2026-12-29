import 'dotenv/config';
import http from 'http';
import express, { type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import { db } from './src/db/index.ts';
import {
  attendanceLogs,
  auditLogs,
  categoryTypes,
  correctionRequests,
  departments,
  holidays,
  idCardTemplates,
  notifications,
  organizations,
  people,
  scanEvents,
  users,
  workSchedules,
} from './src/db/schema.ts';
import {
  ensureDefaultCategoryTypes,
  ensureStarterOrganization,
  exportBackupData,
  formatDateYmd,
  generateOpaqueQrToken,
  generatePersonCode,
  getDashboardSummary,
  getFilteredAttendance,
  processScan,
  runEndOfDayCloseout,
  writeAuditLog,
} from './src/db/service.ts';
import { requireAuth, requireRoles, type AuthRequest, type UserRole } from './src/middleware/auth.ts';
import {
  ALL_USER_ROLES,
  canAssignRole,
  canModifyUser,
  isTeacherOrSupervisorRole,
} from './src/lib/rbac.ts';
import { createRateLimiter, securityHeadersMiddleware } from './src/lib/security.ts';
import enterpriseRouter from './src/routes/enterprise.ts';
import smartRouter from './src/routes/smart.ts';
import multiTenantRouter from './src/routes/multiTenant.ts';
import socialRouter from './src/routes/social.ts';
import { attachRealtimeWebSocket } from './src/lib/realtime.ts';

const ORG_ADMIN_ROLES: UserRole[] = [
  'super_admin',
  'org_owner',
  'school_owner',
  'business_owner',
  'admin',
  'school_admin',
];
const ORG_MANAGER_ROLES: UserRole[] = [...ORG_ADMIN_ROLES, 'hr_management'];
const ORG_STAFF_ROLES: UserRole[] = [
  ...ORG_MANAGER_ROLES,
  'teacher_supervisor',
  'teacher',
  'work_supervisor',
];

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(securityHeadersMiddleware);
app.use('/api', createRateLimiter({ name: 'api-general', windowMs: 60 * 1000, max: 300 }));
app.use(express.json({ limit: '5mb' }));
app.use(enterpriseRouter);
app.use(smartRouter);
app.use(multiTenantRouter);
app.use(socialRouter);

function resolveOrgId(req: AuthRequest): number {
  const qOrg = Number.parseInt(String(req.query.orgId ?? req.body?.organizationId ?? ''), 10);
  if (req.appUser?.role === 'super_admin' && Number.isFinite(qOrg) && qOrg > 0) {
    return qOrg;
  }
  return req.appUser?.organizationId ?? 1;
}

function handleError(res: Response, err: unknown, fallback = 'Request failed') {
  console.error(fallback, err);
  if (err instanceof z.ZodError) {
    res.status(400).json({ error: err.issues[0]?.message ?? 'Invalid input data.' });
    return;
  }
  const message = err instanceof Error ? err.message : fallback;
  res.status(500).json({ error: message });
}

// Public health check
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});

// Authenticated session profile & organizations
app.get('/api/me', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureStarterOrganization(req.appUser!.id);
    const orgs =
      req.appUser!.role === 'super_admin' || req.appUser!.role === 'platform_security_admin'
        ? await db.select().from(organizations).orderBy(asc(organizations.id))
        : req.appUser!.organizationId
          ? await db.select().from(organizations).where(eq(organizations.id, req.appUser!.organizationId))
          : [];

    const activeOrgId = resolveOrgId(req);
    const activeOrg = orgs.find((o) => o.id === activeOrgId) ?? orgs[0] ?? null;

    const { mfaSecretEncrypted: _s, mfaRecoveryHashes: _r, ...safeUser } = req.appUser!;
    res.json({
      user: {
        ...safeUser,
        lastLoginAt: req.appUser!.lastLoginAt?.toISOString() ?? null,
        createdAt: req.appUser!.createdAt.toISOString(),
      },
      organizations: orgs.map((o) => ({ ...o, createdAt: o.createdAt.toISOString() })),
      activeOrganization: activeOrg ? { ...activeOrg, createdAt: activeOrg.createdAt.toISOString() } : null,
    });
  } catch (err) {
    handleError(res, err, 'Failed to load profile');
  }
});

// Organizations CRUD
const orgCreateSchema = z.object({
  name: z.string().min(2).max(120),
  type: z.enum(['school', 'college', 'business', 'organization']),
  code: z.string().min(2).max(8),
  tagline: z.string().max(120).optional().nullable(),
  primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  address: z.string().max(240).optional().nullable(),
  phone: z.string().max(40).optional().nullable(),
  email: z.string().email().optional().or(z.literal('')).nullable(),
});

app.get('/api/organizations', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const rows =
      req.appUser!.role === 'super_admin'
        ? await db.select().from(organizations).orderBy(asc(organizations.id))
        : req.appUser!.organizationId
          ? await db.select().from(organizations).where(eq(organizations.id, req.appUser!.organizationId))
          : [];
    res.json({ organizations: rows });
  } catch (err) {
    handleError(res, err, 'Failed to list organizations');
  }
});

app.post(
  '/api/organizations',
  requireAuth,
  requireRoles(['super_admin']),
  async (req: AuthRequest, res: Response) => {
    try {
      const data = orgCreateSchema.parse(req.body);
      const [created] = await db
        .insert(organizations)
        .values({
          name: data.name,
          type: data.type,
          code: data.code.toUpperCase(),
          tagline: data.tagline ?? 'Scan. Record. Monitor. Manage.',
          primaryColor: data.primaryColor ?? '#0F2942',
          address: data.address ?? null,
          phone: data.phone ?? null,
          email: data.email || null,
        })
        .returning();

      await db.insert(workSchedules).values({
        organizationId: created.id,
        name: data.type === 'school' || data.type === 'college' ? 'Standard School Day' : 'Standard Work Shift',
        startTime: '08:00',
        endTime: '17:00',
        graceMinutes: 15,
        earlyDepartureMinutes: 15,
        duplicateCooldownMinutes: 5,
        workDays: '[1,2,3,4,5]',
        isDefault: true,
      });

      await writeAuditLog({
        organizationId: created.id,
        actorUserId: req.appUser!.id,
        actorEmail: req.appUser!.email,
        action: 'ORGANIZATION_CREATED',
        entityType: 'organization',
        entityId: created.id,
        details: `Created organization ${created.name} (${created.code})`,
      });

      res.status(201).json({ organization: created });
    } catch (err) {
      handleError(res, err, 'Failed to create organization');
    }
  },
);

const orgPatchSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  tagline: z.string().max(120).optional().nullable(),
  logoUrl: z.string().max(1000000).optional().nullable(),
  primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  address: z.string().max(240).optional().nullable(),
  phone: z.string().max(40).optional().nullable(),
  email: z.string().email().optional().or(z.literal('')).nullable(),
  website: z.string().max(160).optional().nullable(),
  missionStatement: z.string().max(280).optional().nullable(),
  coreValues: z.string().max(160).optional().nullable(),
  authorizedSignatureUrl: z.string().max(600000).optional().nullable(),
  idCardTemplate: z
    .enum(['split-wave', 'centered-crest', 'minimal-wave', 'classic-navy', 'modern-clean', 'vertical-badge'])
    .optional(),
  notifyArrival: z.boolean().optional(),
  notifyDeparture: z.boolean().optional(),
  notifyLate: z.boolean().optional(),
  notifyAbsence: z.boolean().optional(),
  notifyMissingCheckout: z.boolean().optional(),
  sessionTimeoutMinutes: z.number().int().min(5).max(480).optional(),
  campusLat: z.string().max(32).optional().nullable(),
  campusLng: z.string().max(32).optional().nullable(),
  geofenceEnabled: z.boolean().optional(),
  geofenceRadiusMeters: z.number().int().min(25).max(50000).optional(),
  campusPlaceLabel: z.string().max(240).optional().nullable(),
});

app.patch(
  '/api/organizations/:id',
  requireAuth,
  requireRoles(ORG_ADMIN_ROLES),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number.parseInt(req.params.id, 10);
      if (req.appUser!.role !== 'super_admin' && req.appUser!.organizationId !== id) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const data = orgPatchSchema.parse(req.body);
      const [updated] = await db
        .update(organizations)
        .set({
          ...data,
          email: data.email === '' ? null : data.email,
        })
        .where(eq(organizations.id, id))
        .returning();
      if (!updated) {
        res.status(404).json({ error: 'Organization not found.' });
        return;
      }
      await writeAuditLog({
        organizationId: updated.id,
        actorUserId: req.appUser!.id,
        actorEmail: req.appUser!.email,
        action: 'ORGANIZATION_UPDATED',
        entityType: 'organization',
        entityId: updated.id,
        details: `Updated settings for ${updated.name}`,
      });
      res.json({ organization: updated });
    } catch (err) {
      handleError(res, err, 'Failed to update organization');
    }
  },
);

// Dashboard analytics
app.get('/api/dashboard', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const orgId = resolveOrgId(req);
    const date = typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
      ? req.query.date
      : undefined;
    const deptScope =
      isTeacherOrSupervisorRole(req.appUser!.role) ? req.appUser!.assignedDepartmentId : null;
    const summary = await getDashboardSummary(orgId, date, deptScope);
    res.json(summary);
  } catch (err) {
    handleError(res, err, 'Failed to fetch dashboard');
  }
});

// Category Types (Departments, Classes, Groups, + Custom)
const hexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Enter a valid hex color (e.g. #356DF3)');
const slugSchema = z
  .string()
  .min(2)
  .max(32)
  .regex(/^[a-z0-9_-]+$/, 'Category slug must use lowercase letters, numbers, underscores, or hyphens.');

app.get('/api/category-types', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const orgId = resolveOrgId(req);
    const types = await ensureDefaultCategoryTypes(orgId);
    const deptCounts = await db
      .select({
        kind: departments.kind,
        count: sql<number>`count(*)::int`,
      })
      .from(departments)
      .where(eq(departments.organizationId, orgId))
      .groupBy(departments.kind);

    const countMap = new Map(deptCounts.map((r) => [r.kind, r.count]));
    res.json({
      categoryTypes: types
        .sort((a, b) => Number(b.isSystem) - Number(a.isSystem) || a.label.localeCompare(b.label))
        .map((t) => ({
          ...t,
          entryCount: countMap.get(t.slug) ?? 0,
          createdAt: t.createdAt.toISOString(),
        })),
    });
  } catch (err) {
    handleError(res, err, 'Failed to fetch category types');
  }
});

const categoryTypeCreateSchema = z.object({
  organizationId: z.number().int().positive().optional(),
  label: z.string().min(2).max(40),
  pluralLabel: z.string().min(2).max(50).optional(),
  color: hexColorSchema.optional(),
});

app.post(
  '/api/category-types',
  requireAuth,
  requireRoles(ORG_MANAGER_ROLES),
  async (req: AuthRequest, res: Response) => {
    try {
      const data = categoryTypeCreateSchema.parse(req.body);
      const orgId = resolveOrgId(req);
      const slug = data.label
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 32);

      if (slug.length < 2) {
        res.status(400).json({ error: 'Category name must contain at least 2 letters or numbers.' });
        return;
      }

      const [existing] = await db
        .select({ id: categoryTypes.id })
        .from(categoryTypes)
        .where(and(eq(categoryTypes.organizationId, orgId), eq(categoryTypes.slug, slug)))
        .limit(1);

      if (existing) {
        res.status(409).json({ error: 'A category type with that name already exists.' });
        return;
      }

      const plural = data.pluralLabel?.trim() || (data.label.trim().endsWith('s') ? data.label.trim() : `${data.label.trim()}s`);
      const [created] = await db
        .insert(categoryTypes)
        .values({
          organizationId: orgId,
          slug,
          label: data.label.trim(),
          pluralLabel: plural,
          color: data.color ?? '#0EA5E9',
          isSystem: false,
        })
        .returning();

      await writeAuditLog({
        organizationId: orgId,
        actorUserId: req.appUser!.id,
        actorEmail: req.appUser!.email,
        action: 'CATEGORY_TYPE_CREATED',
        entityType: 'category_type',
        entityId: created.id,
        details: `Created category type ${created.label} (${created.slug})`,
      });

      res.status(201).json({ categoryType: { ...created, entryCount: 0, createdAt: created.createdAt.toISOString() } });
    } catch (err) {
      handleError(res, err, 'Failed to create category type');
    }
  },
);

const categoryTypePatchSchema = z.object({
  organizationId: z.number().int().positive().optional(),
  label: z.string().min(2).max(40).optional(),
  pluralLabel: z.string().min(2).max(50).optional(),
  color: hexColorSchema.optional(),
});

app.patch(
  '/api/category-types/:id',
  requireAuth,
  requireRoles(ORG_MANAGER_ROLES),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number.parseInt(req.params.id, 10);
      if (!Number.isFinite(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid category type ID.' });
        return;
      }
      const orgId = resolveOrgId(req);
      const data = categoryTypePatchSchema.parse(req.body);
      const [updated] = await db
        .update(categoryTypes)
        .set({
          ...(data.label ? { label: data.label.trim() } : {}),
          ...(data.pluralLabel ? { pluralLabel: data.pluralLabel.trim() } : {}),
          ...(data.color ? { color: data.color } : {}),
        })
        .where(and(eq(categoryTypes.id, id), eq(categoryTypes.organizationId, orgId)))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Category type not found.' });
        return;
      }

      res.json({ categoryType: { ...updated, createdAt: updated.createdAt.toISOString() } });
    } catch (err) {
      handleError(res, err, 'Failed to update category type');
    }
  },
);

app.delete(
  '/api/category-types/:id',
  requireAuth,
  requireRoles(ORG_ADMIN_ROLES),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number.parseInt(req.params.id, 10);
      if (!Number.isFinite(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid category type ID.' });
        return;
      }
      const orgId = resolveOrgId(req);
      const [existing] = await db
        .select()
        .from(categoryTypes)
        .where(and(eq(categoryTypes.id, id), eq(categoryTypes.organizationId, orgId)))
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: 'Category type not found.' });
        return;
      }
      if (existing.isSystem) {
        res.status(400).json({ error: 'Core category types (Department, Class, Group) can be renamed or recolored, but not removed.' });
        return;
      }

      const usedRows = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(departments)
        .where(and(eq(departments.organizationId, orgId), eq(departments.kind, existing.slug)));
      const usedCount = usedRows[0]?.count ?? 0;
      if (usedCount > 0) {
        res.status(409).json({
          error: `Move or remove the ${usedCount} entry(ies) under "${existing.label}" before deleting this category type.`,
        });
        return;
      }

      await db.delete(categoryTypes).where(and(eq(categoryTypes.id, id), eq(categoryTypes.organizationId, orgId)));
      await writeAuditLog({
        organizationId: orgId,
        actorUserId: req.appUser!.id,
        actorEmail: req.appUser!.email,
        action: 'CATEGORY_TYPE_DELETED',
        entityType: 'category_type',
        entityId: id,
        details: `Deleted custom category type ${existing.label}`,
      });
      res.json({ deleted: true });
    } catch (err) {
      handleError(res, err, 'Failed to delete category type');
    }
  },
);

// Departments / Classes / Groups / Custom Categories
app.get('/api/departments', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const orgId = resolveOrgId(req);
    const rows = await db
      .select()
      .from(departments)
      .where(eq(departments.organizationId, orgId))
      .orderBy(asc(departments.kind), asc(departments.name));

    const memberCounts = await db
      .select({
        departmentId: people.departmentId,
        count: sql<number>`count(*)::int`,
      })
      .from(people)
      .where(and(eq(people.organizationId, orgId), eq(people.status, 'active')))
      .groupBy(people.departmentId);

    const countMap = new Map(
      memberCounts.filter((m) => m.departmentId != null).map((m) => [m.departmentId!, m.count]),
    );

    res.json({
      departments: rows.map((r) => ({
        ...r,
        memberCount: countMap.get(r.id) ?? 0,
        createdAt: r.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    handleError(res, err, 'Failed to fetch departments');
  }
});

const deptSchema = z.object({
  organizationId: z.number().int().positive().optional(),
  name: z.string().min(2).max(100),
  kind: slugSchema.default('department'),
  code: z.string().min(1).max(16),
  leadName: z.string().max(100).optional().nullable(),
  description: z.string().max(240).optional().nullable(),
  color: hexColorSchema.optional(),
});

app.post(
  '/api/departments',
  requireAuth,
  requireRoles(ORG_MANAGER_ROLES),
  async (req: AuthRequest, res: Response) => {
    try {
      const data = deptSchema.parse(req.body);
      const orgId = resolveOrgId(req);
      const [created] = await db
        .insert(departments)
        .values({
          organizationId: orgId,
          name: data.name.trim(),
          kind: data.kind,
          code: data.code.trim().toUpperCase(),
          leadName: data.leadName?.trim() || null,
          description: data.description?.trim() || null,
          color: data.color ?? '#356DF3',
        })
        .returning();

      await writeAuditLog({
        organizationId: orgId,
        actorUserId: req.appUser!.id,
        actorEmail: req.appUser!.email,
        action: 'CATEGORY_CREATED',
        entityType: 'department',
        entityId: created.id,
        details: `Created ${created.kind} "${created.name}" (${created.code})`,
      });

      res.status(201).json({ department: { ...created, memberCount: 0, createdAt: created.createdAt.toISOString() } });
    } catch (err) {
      handleError(res, err, 'Failed to create category entry');
    }
  },
);

const deptPatchSchema = deptSchema.partial();

app.patch(
  '/api/departments/:id',
  requireAuth,
  requireRoles(ORG_MANAGER_ROLES),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number.parseInt(req.params.id, 10);
      if (!Number.isFinite(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid category ID.' });
        return;
      }
      const orgId = resolveOrgId(req);
      const data = deptPatchSchema.parse(req.body);
      const [updated] = await db
        .update(departments)
        .set({
          ...(data.name !== undefined ? { name: data.name.trim() } : {}),
          ...(data.kind !== undefined ? { kind: data.kind } : {}),
          ...(data.code !== undefined ? { code: data.code.trim().toUpperCase() } : {}),
          ...(data.leadName !== undefined ? { leadName: data.leadName?.trim() || null } : {}),
          ...(data.description !== undefined ? { description: data.description?.trim() || null } : {}),
          ...(data.color !== undefined ? { color: data.color } : {}),
        })
        .where(and(eq(departments.id, id), eq(departments.organizationId, orgId)))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Category entry not found.' });
        return;
      }

      await writeAuditLog({
        organizationId: orgId,
        actorUserId: req.appUser!.id,
        actorEmail: req.appUser!.email,
        action: 'CATEGORY_UPDATED',
        entityType: 'department',
        entityId: updated.id,
        details: `Updated ${updated.kind} "${updated.name}" (${updated.code})`,
      });

      res.json({ department: { ...updated, createdAt: updated.createdAt.toISOString() } });
    } catch (err) {
      handleError(res, err, 'Failed to update category entry');
    }
  },
);

app.delete(
  '/api/departments/:id',
  requireAuth,
  requireRoles(ORG_MANAGER_ROLES),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number.parseInt(req.params.id, 10);
      if (!Number.isFinite(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid category ID.' });
        return;
      }
      const orgId = resolveOrgId(req);
      await db.delete(departments).where(and(eq(departments.id, id), eq(departments.organizationId, orgId)));
      res.json({ deleted: true });
    } catch (err) {
      handleError(res, err, 'Failed to delete department');
    }
  },
);

// Reusable Custom ID Card Templates
const idTemplateSchema = z.object({
  organizationId: z.number().int().positive().optional(),
  name: z.string().min(2).max(60),
  baseBlueprint: z.enum(['split-wave', 'centered-crest', 'minimal-wave']).default('split-wave'),
  primaryColor: hexColorSchema.default('#0B3B8C'),
  secondaryColor: hexColorSchema.default('#2563EB'),
  accentTextColor: hexColorSchema.default('#7DD3FC'),
  cardBgColor: hexColorSchema.default('#FFFFFF'),
  showQr: z.boolean().default(true),
  showBarcode: z.boolean().default(true),
  showValues: z.boolean().default(true),
  includeBacks: z.boolean().default(true),
  targetAudience: z.enum(['all', 'student', 'employee']).default('all'),
  isDefault: z.boolean().default(false),
});

app.get('/api/id-templates', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const orgId = resolveOrgId(req);
    let rows = await db
      .select()
      .from(idCardTemplates)
      .where(eq(idCardTemplates.organizationId, orgId))
      .orderBy(desc(idCardTemplates.isDefault), asc(idCardTemplates.name));

    if (rows.length === 0) {
      const [org] = await db.select().from(organizations).where(eq(organizations.id, orgId)).limit(1);
      if (org) {
        const bp =
          org.idCardTemplate === 'centered-crest' || org.idCardTemplate === 'vertical-badge'
            ? 'centered-crest'
            : org.idCardTemplate === 'minimal-wave' || org.idCardTemplate === 'modern-clean'
              ? 'minimal-wave'
              : 'split-wave';
        const [seeded] = await db
          .insert(idCardTemplates)
          .values({
            organizationId: orgId,
            name: `${org.code} Default`,
            baseBlueprint: bp,
            primaryColor: org.primaryColor || '#0B3B8C',
            secondaryColor: '#2563EB',
            accentTextColor: '#7DD3FC',
            cardBgColor: '#FFFFFF',
            showQr: true,
            showBarcode: true,
            showValues: true,
            includeBacks: true,
            targetAudience: 'all',
            isDefault: true,
          })
          .returning();
        rows = [seeded];
      }
    }

    res.json({
      templates: rows.map((t) => ({
        ...t,
        createdAt: t.createdAt.toISOString(),
        updatedAt: t.updatedAt.toISOString(),
      })),
    });
  } catch (err) {
    handleError(res, err, 'Failed to fetch ID card templates');
  }
});

app.post(
  '/api/id-templates',
  requireAuth,
  requireRoles(ORG_MANAGER_ROLES),
  async (req: AuthRequest, res: Response) => {
    try {
      const data = idTemplateSchema.parse(req.body);
      const orgId = resolveOrgId(req);

      if (data.isDefault) {
        await db
          .update(idCardTemplates)
          .set({ isDefault: false, updatedAt: new Date() })
          .where(eq(idCardTemplates.organizationId, orgId));
      }

      const [created] = await db
        .insert(idCardTemplates)
        .values({
          organizationId: orgId,
          name: data.name.trim(),
          baseBlueprint: data.baseBlueprint,
          primaryColor: data.primaryColor,
          secondaryColor: data.secondaryColor,
          accentTextColor: data.accentTextColor,
          cardBgColor: data.cardBgColor,
          showQr: data.showQr,
          showBarcode: data.showBarcode,
          showValues: data.showValues,
          includeBacks: data.includeBacks,
          targetAudience: data.targetAudience,
          isDefault: data.isDefault,
        })
        .returning();

      if (data.isDefault) {
        await db
          .update(organizations)
          .set({ primaryColor: data.primaryColor, idCardTemplate: data.baseBlueprint })
          .where(eq(organizations.id, orgId));
      }

      await writeAuditLog({
        organizationId: orgId,
        actorUserId: req.appUser!.id,
        actorEmail: req.appUser!.email,
        action: 'ID_TEMPLATE_CREATED',
        entityType: 'id_card_template',
        entityId: created.id,
        details: `Saved reusable ID card template "${created.name}" (${created.baseBlueprint})`,
      });

      res.status(201).json({
        template: {
          ...created,
          createdAt: created.createdAt.toISOString(),
          updatedAt: created.updatedAt.toISOString(),
        },
      });
    } catch (err) {
      handleError(res, err, 'Failed to save ID card template');
    }
  },
);

const idTemplatePatchSchema = idTemplateSchema.partial();

app.patch(
  '/api/id-templates/:id',
  requireAuth,
  requireRoles(ORG_MANAGER_ROLES),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number.parseInt(req.params.id, 10);
      if (!Number.isFinite(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid template ID.' });
        return;
      }
      const orgId = resolveOrgId(req);
      const data = idTemplatePatchSchema.parse(req.body);

      if (data.isDefault) {
        await db
          .update(idCardTemplates)
          .set({ isDefault: false, updatedAt: new Date() })
          .where(eq(idCardTemplates.organizationId, orgId));
      }

      const [updated] = await db
        .update(idCardTemplates)
        .set({
          ...(data.name !== undefined ? { name: data.name.trim() } : {}),
          ...(data.baseBlueprint !== undefined ? { baseBlueprint: data.baseBlueprint } : {}),
          ...(data.primaryColor !== undefined ? { primaryColor: data.primaryColor } : {}),
          ...(data.secondaryColor !== undefined ? { secondaryColor: data.secondaryColor } : {}),
          ...(data.accentTextColor !== undefined ? { accentTextColor: data.accentTextColor } : {}),
          ...(data.cardBgColor !== undefined ? { cardBgColor: data.cardBgColor } : {}),
          ...(data.showQr !== undefined ? { showQr: data.showQr } : {}),
          ...(data.showBarcode !== undefined ? { showBarcode: data.showBarcode } : {}),
          ...(data.showValues !== undefined ? { showValues: data.showValues } : {}),
          ...(data.includeBacks !== undefined ? { includeBacks: data.includeBacks } : {}),
          ...(data.targetAudience !== undefined ? { targetAudience: data.targetAudience } : {}),
          ...(data.isDefault !== undefined ? { isDefault: data.isDefault } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(idCardTemplates.id, id), eq(idCardTemplates.organizationId, orgId)))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Template not found.' });
        return;
      }

      if (updated.isDefault) {
        await db
          .update(organizations)
          .set({ primaryColor: updated.primaryColor, idCardTemplate: updated.baseBlueprint })
          .where(eq(organizations.id, orgId));
      }

      res.json({
        template: {
          ...updated,
          createdAt: updated.createdAt.toISOString(),
          updatedAt: updated.updatedAt.toISOString(),
        },
      });
    } catch (err) {
      handleError(res, err, 'Failed to update ID card template');
    }
  },
);

app.delete(
  '/api/id-templates/:id',
  requireAuth,
  requireRoles(ORG_MANAGER_ROLES),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number.parseInt(req.params.id, 10);
      if (!Number.isFinite(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid template ID.' });
        return;
      }
      const orgId = resolveOrgId(req);
      await db
        .delete(idCardTemplates)
        .where(and(eq(idCardTemplates.id, id), eq(idCardTemplates.organizationId, orgId)));
      res.json({ deleted: true });
    } catch (err) {
      handleError(res, err, 'Failed to delete ID card template');
    }
  },
);

// Schedules & Rules
app.get('/api/schedules', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const orgId = resolveOrgId(req);
    const rows = await db
      .select()
      .from(workSchedules)
      .where(eq(workSchedules.organizationId, orgId))
      .orderBy(desc(workSchedules.isDefault), asc(workSchedules.name));
    res.json({ schedules: rows });
  } catch (err) {
    handleError(res, err, 'Failed to load schedules');
  }
});

const scheduleSchema = z.object({
  organizationId: z.number().int().positive().optional(),
  name: z.string().min(2).max(100),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  graceMinutes: z.number().int().min(0).max(120),
  earlyDepartureMinutes: z.number().int().min(0).max(120),
  duplicateCooldownMinutes: z.number().int().min(0).max(120),
  workDays: z.string().default('[1,2,3,4,5]'),
  isDefault: z.boolean().default(false),
});

app.post(
  '/api/schedules',
  requireAuth,
  requireRoles(ORG_ADMIN_ROLES),
  async (req: AuthRequest, res: Response) => {
    try {
      const data = scheduleSchema.parse(req.body);
      const orgId = resolveOrgId(req);
      if (data.isDefault) {
        await db.update(workSchedules).set({ isDefault: false }).where(eq(workSchedules.organizationId, orgId));
      }
      const [created] = await db
        .insert(workSchedules)
        .values({ ...data, organizationId: orgId })
        .returning();
      res.status(201).json({ schedule: created });
    } catch (err) {
      handleError(res, err, 'Failed to create schedule');
    }
  },
);

app.delete(
  '/api/schedules/:id',
  requireAuth,
  requireRoles(ORG_ADMIN_ROLES),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number.parseInt(req.params.id, 10);
      const orgId = resolveOrgId(req);
      await db.delete(workSchedules).where(and(eq(workSchedules.id, id), eq(workSchedules.organizationId, orgId)));
      res.json({ deleted: true });
    } catch (err) {
      handleError(res, err, 'Failed to delete schedule');
    }
  },
);

// Holidays
app.get('/api/holidays', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const orgId = resolveOrgId(req);
    const rows = await db
      .select()
      .from(holidays)
      .where(eq(holidays.organizationId, orgId))
      .orderBy(asc(holidays.date));
    res.json({ holidays: rows });
  } catch (err) {
    handleError(res, err, 'Failed to fetch holidays');
  }
});

app.post(
  '/api/holidays',
  requireAuth,
  requireRoles(ORG_ADMIN_ROLES),
  async (req: AuthRequest, res: Response) => {
    try {
      const orgId = resolveOrgId(req);
      const data = z.object({ name: z.string().min(2).max(100), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse(req.body);
      const [created] = await db
        .insert(holidays)
        .values({ organizationId: orgId, name: data.name, date: data.date })
        .returning();
      res.status(201).json({ holiday: created });
    } catch (err) {
      handleError(res, err, 'Failed to add holiday');
    }
  },
);

app.delete(
  '/api/holidays/:id',
  requireAuth,
  requireRoles(ORG_ADMIN_ROLES),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number.parseInt(req.params.id, 10);
      const orgId = resolveOrgId(req);
      await db.delete(holidays).where(and(eq(holidays.id, id), eq(holidays.organizationId, orgId)));
      res.json({ deleted: true });
    } catch (err) {
      handleError(res, err, 'Failed to delete holiday');
    }
  },
);

// People (Students & Employees)
app.get('/api/people', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const orgId = resolveOrgId(req);
    const typeFilter = typeof req.query.type === 'string' ? req.query.type : 'all';
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';
    const deptFilter = Number.parseInt(String(req.query.departmentId ?? ''), 10);
    const search = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

    const rows = await db
      .select({
        person: people,
        departmentName: departments.name,
        scheduleName: workSchedules.name,
      })
      .from(people)
      .leftJoin(departments, eq(people.departmentId, departments.id))
      .leftJoin(workSchedules, eq(people.scheduleId, workSchedules.id))
      .where(eq(people.organizationId, orgId))
      .orderBy(desc(people.createdAt));

    const scopedDeptId =
      isTeacherOrSupervisorRole(req.appUser!.role) && req.appUser!.assignedDepartmentId
        ? req.appUser!.assignedDepartmentId
        : Number.isFinite(deptFilter) && deptFilter > 0
          ? deptFilter
          : null;

    const filtered = rows
      .filter(({ person }) => {
        if (typeFilter !== 'all' && person.personType !== typeFilter) return false;
        if (statusFilter !== 'all' && person.status !== statusFilter) return false;
        if (scopedDeptId && person.departmentId !== scopedDeptId) return false;
        if (search) {
          const hay = `${person.fullName} ${person.personCode} ${person.email ?? ''} ${person.classOrGrade ?? ''} ${person.jobTitle ?? ''}`.toLowerCase();
          if (!hay.includes(search)) return false;
        }
        return true;
      })
      .map(({ person, departmentName, scheduleName }) => ({
        ...person,
        departmentName,
        scheduleName,
        createdAt: person.createdAt.toISOString(),
        updatedAt: person.updatedAt.toISOString(),
      }));

    res.json({ people: filtered });
  } catch (err) {
    handleError(res, err, 'Failed to fetch directory');
  }
});

const personCreateSchema = z.object({
  organizationId: z.number().int().positive().optional(),
  personType: z.enum(['student', 'employee']),
  fullName: z.string().min(2).max(120),
  photoUrl: z.string().max(1500000).optional().nullable(),
  gender: z.string().max(30).optional().nullable(),
  dateOfBirth: z.string().max(20).optional().nullable(),
  departmentId: z.number().int().positive().optional().nullable(),
  scheduleId: z.number().int().positive().optional().nullable(),
  classOrGrade: z.string().max(80).optional().nullable(),
  jobTitle: z.string().max(100).optional().nullable(),
  supervisorName: z.string().max(100).optional().nullable(),
  guardianName: z.string().max(100).optional().nullable(),
  guardianPhone: z.string().max(40).optional().nullable(),
  guardianEmail: z.string().max(120).optional().nullable(),
  emergencyContact: z.string().max(60).optional().nullable(),
  phone: z.string().max(40).optional().nullable(),
  email: z.string().max(120).optional().nullable(),
  enrolledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  notes: z.string().max(500).optional().nullable(),
});

app.post(
  '/api/people',
  requireAuth,
  requireRoles(ORG_MANAGER_ROLES),
  async (req: AuthRequest, res: Response) => {
    try {
      const data = personCreateSchema.parse(req.body);
      const orgId = resolveOrgId(req);
      const [org] = await db.select().from(organizations).where(eq(organizations.id, orgId)).limit(1);
      if (!org) {
        res.status(404).json({ error: 'Organization not found.' });
        return;
      }

      const countRows = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(people)
        .where(and(eq(people.organizationId, orgId), eq(people.personType, data.personType)));
      let seq = (countRows[0]?.count ?? 0) + 1;
      let personCode = generatePersonCode(org.code, data.personType, seq);
      // Ensure uniqueness even after deletions
      while (
        (await db.select({ id: people.id }).from(people).where(eq(people.personCode, personCode)).limit(1)).length > 0
      ) {
        seq++;
        personCode = generatePersonCode(org.code, data.personType, seq);
      }

      const [created] = await db
        .insert(people)
        .values({
          organizationId: orgId,
          personType: data.personType,
          personCode,
          qrToken: generateOpaqueQrToken(),
          tokenVersion: 1,
          fullName: data.fullName,
          photoUrl: data.photoUrl || null,
          gender: data.gender || null,
          dateOfBirth: data.dateOfBirth || null,
          departmentId: data.departmentId || null,
          scheduleId: data.scheduleId || null,
          classOrGrade: data.classOrGrade || null,
          jobTitle: data.jobTitle || null,
          supervisorName: data.supervisorName || null,
          guardianName: data.guardianName || null,
          guardianPhone: data.guardianPhone || null,
          guardianEmail: data.guardianEmail || null,
          emergencyContact: data.emergencyContact || null,
          phone: data.phone || null,
          email: data.email || null,
          enrolledDate: data.enrolledDate || formatDateYmd(new Date()),
          status: 'active',
          notes: data.notes || null,
        })
        .returning();

      await writeAuditLog({
        organizationId: orgId,
        actorUserId: req.appUser!.id,
        actorEmail: req.appUser!.email,
        action: 'PERSON_REGISTERED',
        entityType: data.personType,
        entityId: created.id,
        details: `Registered ${created.fullName} (${created.personCode})`,
      });

      res.status(201).json({ person: created });
    } catch (err) {
      handleError(res, err, 'Failed to register person');
    }
  },
);

const personPatchSchema = personCreateSchema.partial().extend({
  status: z.enum(['active', 'inactive', 'archived']).optional(),
});

app.patch(
  '/api/people/:id',
  requireAuth,
  requireRoles(ORG_MANAGER_ROLES),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number.parseInt(req.params.id, 10);
      const orgId = resolveOrgId(req);
      const data = personPatchSchema.parse(req.body);
      const [updated] = await db
        .update(people)
        .set({
          ...data,
          updatedAt: new Date(),
        })
        .where(and(eq(people.id, id), eq(people.organizationId, orgId)))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Record not found.' });
        return;
      }

      await writeAuditLog({
        organizationId: orgId,
        actorUserId: req.appUser!.id,
        actorEmail: req.appUser!.email,
        action: 'PERSON_UPDATED',
        entityType: updated.personType,
        entityId: updated.id,
        details: `Updated ${updated.fullName} (status: ${updated.status})`,
      });

      res.json({ person: updated });
    } catch (err) {
      handleError(res, err, 'Failed to update record');
    }
  },
);

// Replace lost or damaged ID card (revokes old QR token!)
app.post(
  '/api/people/:id/replace-card',
  requireAuth,
  requireRoles(ORG_MANAGER_ROLES),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number.parseInt(req.params.id, 10);
      const orgId = resolveOrgId(req);
      const [existing] = await db
        .select()
        .from(people)
        .where(and(eq(people.id, id), eq(people.organizationId, orgId)))
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: 'Person not found.' });
        return;
      }

      const [updated] = await db
        .update(people)
        .set({
          qrToken: generateOpaqueQrToken(),
          tokenVersion: existing.tokenVersion + 1,
          updatedAt: new Date(),
        })
        .where(eq(people.id, id))
        .returning();

      await writeAuditLog({
        organizationId: orgId,
        actorUserId: req.appUser!.id,
        actorEmail: req.appUser!.email,
        action: 'ID_CARD_REPLACED',
        entityType: existing.personType,
        entityId: existing.id,
        details: `Issued card v${updated.tokenVersion} for ${existing.personCode}; prior QR token invalidated`,
      });

      res.json({ person: updated });
    } catch (err) {
      handleError(res, err, 'Failed to replace ID card');
    }
  },
);

// Bulk CSV / Excel upload
app.post(
  '/api/people/bulk',
  requireAuth,
  requireRoles(ORG_MANAGER_ROLES),
  async (req: AuthRequest, res: Response) => {
    try {
      const orgId = resolveOrgId(req);
      const [org] = await db.select().from(organizations).where(eq(organizations.id, orgId)).limit(1);
      if (!org) {
        res.status(404).json({ error: 'Organization not found.' });
        return;
      }

      const rowsSchema = z.object({
        rows: z.array(z.record(z.string(), z.string())).min(1).max(200),
      });
      const { rows } = rowsSchema.parse(req.body);
      const orgDepts = await db.select().from(departments).where(eq(departments.organizationId, orgId));
      const deptByName = new Map(orgDepts.map((d) => [d.name.toLowerCase(), d.id]));

      let stuSeq =
        ((await db
          .select({ count: sql<number>`count(*)::int` })
          .from(people)
          .where(and(eq(people.organizationId, orgId), eq(people.personType, 'student'))))[0]?.count ?? 0) + 1;
      let empSeq =
        ((await db
          .select({ count: sql<number>`count(*)::int` })
          .from(people)
          .where(and(eq(people.organizationId, orgId), eq(people.personType, 'employee'))))[0]?.count ?? 0) + 1;

      let imported = 0;
      const errors: string[] = [];

      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const fullName = r['full_name'] || r['name'] || '';
        if (!fullName || fullName.length < 2) {
          errors.push(`Row ${i + 1}: Missing full_name`);
          continue;
        }
        const rawType = (r['person_type'] || r['type'] || 'student').toLowerCase();
        const personType = rawType.startsWith('emp') ? 'employee' : 'student';
        const seq = personType === 'student' ? stuSeq++ : empSeq++;
        let code = generatePersonCode(org.code, personType, seq);
        while (
          (await db.select({ id: people.id }).from(people).where(eq(people.personCode, code)).limit(1)).length > 0
        ) {
          code = generatePersonCode(org.code, personType, personType === 'student' ? stuSeq++ : empSeq++);
        }

        const deptName = (r['department_name'] || r['department'] || '').toLowerCase();
        const departmentId = deptByName.get(deptName) ?? null;

        await db.insert(people).values({
          organizationId: orgId,
          personType,
          personCode: code,
          qrToken: generateOpaqueQrToken(),
          fullName,
          gender: r['gender'] || null,
          dateOfBirth: r['date_of_birth'] || null,
          departmentId,
          classOrGrade: r['class_or_grade'] || r['class'] || null,
          jobTitle: r['job_title'] || null,
          guardianName: r['guardian_name'] || null,
          guardianPhone: r['guardian_phone'] || null,
          emergencyContact: r['emergency_contact'] || null,
          phone: r['phone'] || null,
          email: r['email'] || null,
          enrolledDate: formatDateYmd(new Date()),
          status: 'active',
        });
        imported++;
      }

      await writeAuditLog({
        organizationId: orgId,
        actorUserId: req.appUser!.id,
        actorEmail: req.appUser!.email,
        action: 'BULK_IMPORT',
        entityType: 'people',
        details: `Imported ${imported} records (${errors.length} skipped)`,
      });

      res.json({ imported, skipped: errors.length, errors });
    } catch (err) {
      handleError(res, err, 'Bulk upload failed');
    }
  },
);

// Smart Scanner endpoints
const scanSchema = z.object({
  organizationId: z.number().int().positive().optional(),
  token: z.string().min(3).max(128),
  mode: z.enum(['auto', 'clock_in', 'clock_out']).optional(),
  source: z.enum(['qr_scan', 'barcode_scan', 'offline_sync']).optional(),
  clientCapturedAt: z.string().optional().nullable(),
  deviceNote: z.string().max(120).optional().nullable(),
  latitude: z.number().min(-90).max(90).optional().nullable(),
  longitude: z.number().min(-180).max(180).optional().nullable(),
});

app.post('/api/attendance/scan', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const data = scanSchema.parse(req.body);
    const orgId = resolveOrgId(req);
    const result = await processScan({
      organizationId: orgId,
      token: data.token,
      actorUser: req.appUser!,
      mode: data.mode,
      source: data.source,
      clientCapturedAt: data.clientCapturedAt,
      deviceNote: data.deviceNote,
      latitude: data.latitude ?? null,
      longitude: data.longitude ?? null,
    });
    res.json(result);
  } catch (err) {
    handleError(res, err, 'Scan failed');
  }
});

// Sync queued offline scans
app.post('/api/attendance/sync-offline', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const orgId = resolveOrgId(req);
    const body = z
      .object({
        scans: z.array(
          z.object({
            token: z.string().min(3).max(128),
            mode: z.enum(['auto', 'clock_in', 'clock_out']).optional(),
            capturedAt: z.string().optional(),
          }),
        ),
      })
      .parse(req.body);

    const results = [];
    for (const item of body.scans.slice(0, 100)) {
      const r = await processScan({
        organizationId: orgId,
        token: item.token,
        actorUser: req.appUser!,
        mode: item.mode ?? 'auto',
        source: 'offline_sync',
        clientCapturedAt: item.capturedAt ?? null,
      });
      results.push(r);
    }

    res.json({ synced: results.length, results });
  } catch (err) {
    handleError(res, err, 'Offline sync failed');
  }
});

// Manual attendance entry (admin / hr / teacher)
const manualSchema = z.object({
  organizationId: z.number().int().positive().optional(),
  personId: z.number().int().positive(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  clockInTime: z.string().regex(/^\d{2}:\d{2}$/).optional().or(z.literal('')).nullable(),
  clockOutTime: z.string().regex(/^\d{2}:\d{2}$/).optional().or(z.literal('')).nullable(),
  status: z.enum(['present', 'late', 'early_departure', 'absent', 'incomplete', 'on_leave']),
  notes: z.string().max(400).optional().nullable(),
});

app.post(
  '/api/attendance/manual',
  requireAuth,
  requireRoles(ORG_STAFF_ROLES),
  async (req: AuthRequest, res: Response) => {
    try {
      const data = manualSchema.parse(req.body);
      const orgId = resolveOrgId(req);

      const clockInAt = data.clockInTime ? new Date(`${data.date}T${data.clockInTime}:00Z`) : null;
      const clockOutAt = data.clockOutTime ? new Date(`${data.date}T${data.clockOutTime}:00Z`) : null;
      const workMinutes =
        clockInAt && clockOutAt ? Math.max(0, Math.round((clockOutAt.getTime() - clockInAt.getTime()) / 60000)) : 0;

      const [saved] = await db
        .insert(attendanceLogs)
        .values({
          organizationId: orgId,
          personId: data.personId,
          date: data.date,
          clockInAt,
          clockOutAt,
          status: data.status,
          workMinutes,
          source: 'manual',
          recordedByUserId: req.appUser!.id,
          notes: data.notes || null,
        })
        .onConflictDoUpdate({
          target: [attendanceLogs.personId, attendanceLogs.date],
          set: {
            clockInAt,
            clockOutAt,
            status: data.status,
            workMinutes,
            source: 'manual',
            recordedByUserId: req.appUser!.id,
            notes: data.notes || null,
            updatedAt: new Date(),
          },
        })
        .returning();

      await writeAuditLog({
        organizationId: orgId,
        actorUserId: req.appUser!.id,
        actorEmail: req.appUser!.email,
        action: 'MANUAL_ATTENDANCE_ENTRY',
        entityType: 'attendance',
        entityId: saved.id,
        details: `Manual ${data.status} entry for person #${data.personId} on ${data.date}`,
      });

      res.json({ record: saved });
    } catch (err) {
      handleError(res, err, 'Failed to save manual attendance entry');
    }
  },
);

// One-click end-of-day closeout (flags absentees & incomplete clock-outs)
app.post(
  '/api/attendance/closeout',
  requireAuth,
  requireRoles(ORG_STAFF_ROLES),
  async (req: AuthRequest, res: Response) => {
    try {
      const orgId = resolveOrgId(req);
      const body = z
        .object({
          date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        })
        .parse(req.body ?? {});
      const deptScope =
        isTeacherOrSupervisorRole(req.appUser!.role) ? req.appUser!.assignedDepartmentId : null;
      const result = await runEndOfDayCloseout({
        organizationId: orgId,
        date: body.date,
        actorUser: req.appUser!,
        departmentIdScope: deptScope,
      });
      res.json(result);
    } catch (err) {
      handleError(res, err, 'Failed to run end-of-day closeout');
    }
  },
);

// Attendance listing & reports
app.get('/api/attendance', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const orgId = resolveOrgId(req);
    const startDate = typeof req.query.startDate === 'string' ? req.query.startDate : undefined;
    const endDate = typeof req.query.endDate === 'string' ? req.query.endDate : undefined;
    const deptId = Number.parseInt(String(req.query.departmentId ?? ''), 10);
    const personId = Number.parseInt(String(req.query.personId ?? ''), 10);
    const personType = typeof req.query.personType === 'string' ? req.query.personType : undefined;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;

    const effectiveDeptId =
      isTeacherOrSupervisorRole(req.appUser!.role) && req.appUser!.assignedDepartmentId
        ? req.appUser!.assignedDepartmentId
        : Number.isFinite(deptId)
          ? deptId
          : undefined;

    const records = await getFilteredAttendance({
      organizationId: orgId,
      startDate,
      endDate,
      departmentId: effectiveDeptId,
      personId: Number.isFinite(personId) ? personId : undefined,
      personType,
      status,
    });

    res.json({ records });
  } catch (err) {
    handleError(res, err, 'Failed to load attendance history');
  }
});

app.get('/api/scan-events', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const orgId = resolveOrgId(req);
    const rows = await db
      .select({
        id: scanEvents.id,
        action: scanEvents.action,
        resultStatus: scanEvents.resultStatus,
        message: scanEvents.message,
        tokenScanned: scanEvents.tokenScanned,
        serverRecordedAt: scanEvents.serverRecordedAt,
        personCode: people.personCode,
        fullName: people.fullName,
        departmentName: departments.name,
        distanceFromCampusMeters: scanEvents.distanceFromCampusMeters,
        isOutOfZone: scanEvents.isOutOfZone,
      })
      .from(scanEvents)
      .leftJoin(people, eq(scanEvents.personId, people.id))
      .leftJoin(departments, eq(people.departmentId, departments.id))
      .where(eq(scanEvents.organizationId, orgId))
      .orderBy(desc(scanEvents.serverRecordedAt))
      .limit(40);
    res.json({
      events: rows.map((r) => ({ ...r, serverRecordedAt: r.serverRecordedAt.toISOString() })),
    });
  } catch (err) {
    handleError(res, err, 'Failed to load scan feed');
  }
});

// Correction & Leave requests
app.get('/api/corrections', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const orgId = resolveOrgId(req);
    const rows = await db
      .select({
        req: correctionRequests,
        personCode: people.personCode,
        fullName: people.fullName,
        personType: people.personType,
        departmentName: departments.name,
      })
      .from(correctionRequests)
      .innerJoin(people, eq(correctionRequests.personId, people.id))
      .leftJoin(departments, eq(people.departmentId, departments.id))
      .where(eq(correctionRequests.organizationId, orgId))
      .orderBy(desc(correctionRequests.createdAt));

    res.json({
      requests: rows.map(({ req: r, personCode, fullName, personType, departmentName }) => ({
        ...r,
        personCode,
        fullName,
        personType,
        departmentName,
        createdAt: r.createdAt.toISOString(),
        reviewedAt: r.reviewedAt?.toISOString() ?? null,
      })),
    });
  } catch (err) {
    handleError(res, err, 'Failed to fetch requests');
  }
});

const correctionCreateSchema = z.object({
  organizationId: z.number().int().positive().optional(),
  personId: z.number().int().positive(),
  requestType: z.enum(['correction', 'leave']),
  targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')).nullable(),
  leaveCategory: z.string().max(40).optional().nullable(),
  requestedClockIn: z.string().max(10).optional().nullable(),
  requestedClockOut: z.string().max(10).optional().nullable(),
  reason: z.string().min(3).max(400),
});

app.post('/api/corrections', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const data = correctionCreateSchema.parse(req.body);
    const orgId = resolveOrgId(req);
    const [created] = await db
      .insert(correctionRequests)
      .values({
        organizationId: orgId,
        personId: data.personId,
        requestType: data.requestType,
        targetDate: data.targetDate,
        endDate: data.endDate || null,
        leaveCategory: data.leaveCategory || null,
        requestedClockIn: data.requestedClockIn || null,
        requestedClockOut: data.requestedClockOut || null,
        reason: data.reason,
        status: 'pending',
        requestedByUserId: req.appUser!.id,
      })
      .returning();
    res.status(201).json({ request: created });
  } catch (err) {
    handleError(res, err, 'Failed to submit request');
  }
});

app.patch(
  '/api/corrections/:id',
  requireAuth,
  requireRoles(ORG_MANAGER_ROLES),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number.parseInt(req.params.id, 10);
      const orgId = resolveOrgId(req);
      const body = z
        .object({
          status: z.enum(['approved', 'rejected']),
          reviewNote: z.string().max(300).optional(),
        })
        .parse(req.body);

      const [updated] = await db
        .update(correctionRequests)
        .set({
          status: body.status,
          reviewNote: body.reviewNote ?? null,
          reviewedByUserId: req.appUser!.id,
          reviewedAt: new Date(),
        })
        .where(and(eq(correctionRequests.id, id), eq(correctionRequests.organizationId, orgId)))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Request not found.' });
        return;
      }

      // Automatically apply approved leave or attendance correction
      if (body.status === 'approved') {
        if (updated.requestType === 'leave') {
          await db
            .insert(attendanceLogs)
            .values({
              organizationId: orgId,
              personId: updated.personId,
              date: updated.targetDate,
              status: 'on_leave',
              source: 'leave',
              recordedByUserId: req.appUser!.id,
              notes: updated.reason,
            })
            .onConflictDoUpdate({
              target: [attendanceLogs.personId, attendanceLogs.date],
              set: { status: 'on_leave', source: 'leave', notes: updated.reason, updatedAt: new Date() },
            });
        } else if (updated.requestedClockIn || updated.requestedClockOut) {
          const clockInAt = updated.requestedClockIn
            ? new Date(`${updated.targetDate}T${updated.requestedClockIn}:00Z`)
            : null;
          const clockOutAt = updated.requestedClockOut
            ? new Date(`${updated.targetDate}T${updated.requestedClockOut}:00Z`)
            : null;
          await db
            .insert(attendanceLogs)
            .values({
              organizationId: orgId,
              personId: updated.personId,
              date: updated.targetDate,
              clockInAt,
              clockOutAt,
              status: 'present',
              source: 'manual',
              recordedByUserId: req.appUser!.id,
              notes: `Approved correction: ${updated.reason}`,
            })
            .onConflictDoUpdate({
              target: [attendanceLogs.personId, attendanceLogs.date],
              set: {
                ...(clockInAt ? { clockInAt } : {}),
                ...(clockOutAt ? { clockOutAt } : {}),
                status: 'present',
                lateMinutes: 0,
                source: 'manual',
                notes: `Approved correction: ${updated.reason}`,
                updatedAt: new Date(),
              },
            });
        }
      }

      await writeAuditLog({
        organizationId: orgId,
        actorUserId: req.appUser!.id,
        actorEmail: req.appUser!.email,
        action: `REQUEST_${body.status.toUpperCase()}`,
        entityType: updated.requestType,
        entityId: updated.id,
        details: body.reviewNote || updated.reason,
      });

      res.json({ request: updated });
    } catch (err) {
      handleError(res, err, 'Failed to review request');
    }
  },
);

// Notifications
app.get('/api/notifications', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const orgId = resolveOrgId(req);
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.organizationId, orgId))
      .orderBy(desc(notifications.createdAt))
      .limit(40);
    res.json({
      notifications: rows.map((n) => ({ ...n, createdAt: n.createdAt.toISOString() })),
    });
  } catch (err) {
    handleError(res, err, 'Failed to load notifications');
  }
});

app.post('/api/notifications/mark-read', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const orgId = resolveOrgId(req);
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(and(eq(notifications.organizationId, orgId), eq(notifications.isRead, false)));
    res.json({ ok: true });
  } catch (err) {
    handleError(res, err, 'Failed to mark notifications read');
  }
});

// User Accounts & RBAC management
app.get(
  '/api/users',
  requireAuth,
  requireRoles([...ORG_ADMIN_ROLES, 'platform_security_admin']),
  async (req: AuthRequest, res: Response) => {
    try {
      const orgId = resolveOrgId(req);
      const rows =
        req.appUser!.role === 'super_admin'
          ? await db.select().from(users).orderBy(asc(users.email))
          : await db.select().from(users).where(eq(users.organizationId, orgId)).orderBy(asc(users.email));
      res.json({
        users: rows.map(({ mfaSecretEncrypted: _s, mfaRecoveryHashes: _r, ...u }) => ({
          ...u,
          lockedUntil: u.lockedUntil?.toISOString() ?? null,
          lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
          createdAt: u.createdAt.toISOString(),
        })),
      });
    } catch (err) {
      handleError(res, err, 'Failed to load users');
    }
  },
);

app.patch(
  '/api/users/:id',
  requireAuth,
  requireRoles(ORG_ADMIN_ROLES),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number.parseInt(req.params.id, 10);
      const body = z
        .object({
          role: z.enum(ALL_USER_ROLES as [UserRole, ...UserRole[]]).optional(),
          status: z.enum(['active', 'inactive', 'suspended']).optional(),
          organizationId: z.number().int().positive().nullable().optional(),
          assignedDepartmentId: z.number().int().positive().nullable().optional(),
          linkedPersonId: z.number().int().positive().nullable().optional(),
        })
        .parse(req.body);

      const [existingTarget] = await db.select().from(users).where(eq(users.id, id)).limit(1);
      if (!existingTarget) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      if (
        !canModifyUser(
          req.appUser!.role as UserRole,
          req.appUser!.organizationId,
          existingTarget.role as UserRole,
          existingTarget.organizationId,
        )
      ) {
        res.status(403).json({
          error: 'Forbidden: Super Admin privileges are immutable and cross-organisation modifications are blocked.',
        });
        return;
      }

      if (body.role && !canAssignRole(req.appUser!.role as UserRole, body.role)) {
        res.status(403).json({
          error: 'Forbidden: You cannot assign a role equal to or higher than your own authority level.',
        });
        return;
      }

      const [updated] = await db
        .update(users)
        .set({
          ...(body.role ? { role: body.role as UserRole } : {}),
          ...(body.status ? { status: body.status } : {}),
          ...(body.organizationId !== undefined && req.appUser!.role === 'super_admin'
            ? { organizationId: body.organizationId }
            : {}),
          ...(body.assignedDepartmentId !== undefined ? { assignedDepartmentId: body.assignedDepartmentId } : {}),
          ...(body.linkedPersonId !== undefined ? { linkedPersonId: body.linkedPersonId } : {}),
        })
        .where(eq(users.id, id))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      await writeAuditLog({
        organizationId: updated.organizationId,
        actorUserId: req.appUser!.id,
        actorEmail: req.appUser!.email,
        action: 'USER_PERMISSIONS_UPDATED',
        entityType: 'user',
        entityId: updated.id,
        details: `Set ${updated.email} role=${updated.role} status=${updated.status}`,
      });

      const { mfaSecretEncrypted: _s, mfaRecoveryHashes: _r, ...safeUpdated } = updated;
      res.json({ user: safeUpdated });
    } catch (err) {
      handleError(res, err, 'Failed to update user');
    }
  },
);

// Audit logs
app.get(
  '/api/audit-logs',
  requireAuth,
  requireRoles(ORG_MANAGER_ROLES),
  async (req: AuthRequest, res: Response) => {
    try {
      const orgId = resolveOrgId(req);
      const rows = await db
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.organizationId, orgId))
        .orderBy(desc(auditLogs.createdAt))
        .limit(80);
      res.json({ logs: rows.map((l) => ({ ...l, createdAt: l.createdAt.toISOString() })) });
    } catch (err) {
      handleError(res, err, 'Failed to fetch audit logs');
    }
  },
);

// Backup JSON export
app.get(
  '/api/backup',
  requireAuth,
  requireRoles(ORG_ADMIN_ROLES),
  async (req: AuthRequest, res: Response) => {
    try {
      const orgId = resolveOrgId(req);
      const backup = await exportBackupData(orgId);
      await writeAuditLog({
        organizationId: orgId,
        actorUserId: req.appUser!.id,
        actorEmail: req.appUser!.email,
        action: 'BACKUP_EXPORTED',
        entityType: 'organization',
        entityId: orgId,
        details: `Exported backup snapshot (${backup.people.length} people, ${backup.attendanceLogs.length} logs)`,
      });
      res.json(backup);
    } catch (err) {
      handleError(res, err, 'Backup failed');
    }
  },
);

// Mount Vite in development, static dist in production
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  const server = http.createServer(app);
  attachRealtimeWebSocket(server);
  server.listen(port, '0.0.0.0', () => {
    console.log(`SAMS server (HTTP + WebSocket) running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SAMS server:', err);
  process.exit(1);
});
