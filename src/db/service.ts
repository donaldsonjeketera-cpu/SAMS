import crypto from 'crypto';
import { and, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { db } from './index.ts';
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
} from './schema.ts';
import { evaluateGeofence, formatDistanceLabel } from '../lib/geo.ts';

export type AppUser = typeof users.$inferSelect;

export const INITIAL_SUPER_ADMIN_EMAIL = 'donaldsonjeketera@gmail.com';

export function generateOpaqueQrToken(): string {
  return `SAMS-T-${crypto.randomBytes(12).toString('hex').toUpperCase()}`;
}

export function generatePersonCode(
  orgCode: string,
  personType: 'student' | 'employee',
  seq: number,
): string {
  const year = new Date().getFullYear();
  const prefix = personType === 'student' ? 'STU' : 'EMP';
  const padded = String(seq).padStart(4, '0');
  return `${orgCode.toUpperCase()}-${prefix}-${year}-${padded}`;
}

export function formatDateYmd(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseTimeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map((n) => Number.parseInt(n, 10));
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 8 * 60;
  return h * 60 + m;
}

export async function writeAuditLog(params: {
  organizationId: number | null;
  actorUserId: number | null;
  actorEmail: string | null;
  action: string;
  entityType: string;
  entityId?: string | number | null;
  details?: string | null;
}) {
  try {
    await db.insert(auditLogs).values({
      organizationId: params.organizationId,
      actorUserId: params.actorUserId,
      actorEmail: params.actorEmail,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId != null ? String(params.entityId) : null,
      details: params.details ?? null,
    });
  } catch (error) {
    console.error('Audit log insert failed:', error);
  }
}

export async function ensureDefaultCategoryTypes(organizationId: number) {
  const existing = await db
    .select()
    .from(categoryTypes)
    .where(eq(categoryTypes.organizationId, organizationId));
  if (existing.length > 0) return existing;

  const inserted = await db
    .insert(categoryTypes)
    .values([
      {
        organizationId,
        slug: 'department',
        label: 'Department',
        pluralLabel: 'Departments',
        color: '#356DF3',
        isSystem: true,
      },
      {
        organizationId,
        slug: 'class',
        label: 'Class / Grade',
        pluralLabel: 'Classes & Grades',
        color: '#16A36A',
        isSystem: true,
      },
      {
        organizationId,
        slug: 'group',
        label: 'Group / Club',
        pluralLabel: 'Groups & Clubs',
        color: '#F5A623',
        isSystem: true,
      },
    ])
    .onConflictDoNothing()
    .returning();

  if (inserted.length > 0) return inserted;
  return db.select().from(categoryTypes).where(eq(categoryTypes.organizationId, organizationId));
}

export async function ensureStarterOrganization(ownerUserId?: number) {
  const existing = await db.select().from(organizations).limit(1);
  if (existing.length > 0) {
    return existing[0];
  }

  // Create default starter school/organization with rich sample records so every screen is immediately usable
  const [school] = await db
    .insert(organizations)
    .values({
      name: 'Greenfield Academy & Tech College',
      type: 'school',
      code: 'GFA',
      tagline: 'Excellence Through Presence',
      primaryColor: '#0F2942',
      timezone: 'UTC',
      address: '140 Oakwood Boulevard, Cambridge',
      phone: '+44 20 7946 0192',
      email: 'admin@greenfield.edu',
      website: 'www.greenfield.edu',
      missionStatement: 'To empower every learner and educator with integrity, curiosity, and excellence.',
      coreValues: 'Integrity · Curiosity · Care · Excellence',
      idCardTemplate: 'split-wave',
      notifyArrival: true,
      notifyDeparture: true,
      notifyLate: true,
      notifyAbsence: true,
      notifyMissingCheckout: true,
      sessionTimeoutMinutes: 60,
      status: 'active',
      planTier: 'free_school',
      maxSeats: 1000000,
      isFreeSchool: true,
      principalName: 'Dr. Grace Moyo',
      schoolSubtype: 'combined',
    })
    .returning();

  // Also create a second sample organization (corporate) to demonstrate multi-tenant support
  await db
    .insert(organizations)
    .values({
      name: 'Meridian Logistics Group',
      type: 'business',
      code: 'MLG',
      tagline: 'Operations & Workforce Attendance',
      primaryColor: '#101828',
      timezone: 'UTC',
      address: '88 Harbour Exchange, London',
      phone: '+44 20 7946 0821',
      email: 'hr@meridianlogistics.co',
      website: 'www.meridianlogistics.co',
      missionStatement: 'Delivering safe, reliable logistics through precision, teamwork, and trust.',
      coreValues: 'Safety · Precision · Teamwork · Trust',
      idCardTemplate: 'centered-crest',
      notifyArrival: false,
      notifyDeparture: false,
      notifyLate: true,
      notifyAbsence: true,
      notifyMissingCheckout: true,
      sessionTimeoutMinutes: 45,
    })
    .onConflictDoNothing();

  await ensureDefaultCategoryTypes(school.id);

  const deptRows = await db
    .insert(departments)
    .values([
      { organizationId: school.id, name: 'Grade 12 — Sciences', kind: 'class', code: 'G12S', leadName: 'Dr. David Miller', color: '#16A36A' },
      { organizationId: school.id, name: 'Grade 11 — Humanities', kind: 'class', code: 'G11H', leadName: 'Claire Bennett', color: '#16A36A' },
      { organizationId: school.id, name: 'Computer Science Dept', kind: 'department', code: 'CSD', leadName: 'Priya Nair', color: '#356DF3' },
      { organizationId: school.id, name: 'Administration & HR', kind: 'department', code: 'ADM', leadName: 'Priya Nair', color: '#356DF3' },
      { organizationId: school.id, name: 'Campus Operations', kind: 'department', code: 'OPS', leadName: 'Samuel Okafor', color: '#356DF3' },
      { organizationId: school.id, name: 'Robotics & STEM Club', kind: 'group', code: 'STEM', leadName: 'Sofia Rossi', color: '#F5A623' },
    ])
    .returning();

  await db.insert(idCardTemplates).values([
    {
      organizationId: school.id,
      name: `${school.code} Royal Student`,
      baseBlueprint: 'split-wave',
      primaryColor: '#0B3B8C',
      secondaryColor: '#2563EB',
      accentTextColor: '#7DD3FC',
      cardBgColor: '#FFFFFF',
      showQr: true,
      showBarcode: true,
      showValues: true,
      includeBacks: true,
      targetAudience: 'student',
      isDefault: true,
    },
    {
      organizationId: school.id,
      name: `${school.code} Faculty Crest`,
      baseBlueprint: 'centered-crest',
      primaryColor: '#0F2942',
      secondaryColor: '#22C7E8',
      accentTextColor: '#7DD3FC',
      cardBgColor: '#FFFFFF',
      showQr: true,
      showBarcode: true,
      showValues: true,
      includeBacks: true,
      targetAudience: 'employee',
      isDefault: false,
    },
  ]);

  const [schoolSchedule, staffSchedule] = await db
    .insert(workSchedules)
    .values([
      {
        organizationId: school.id,
        name: 'Standard School Day',
        startTime: '08:00',
        endTime: '15:30',
        graceMinutes: 15,
        earlyDepartureMinutes: 15,
        duplicateCooldownMinutes: 5,
        workDays: '[1,2,3,4,5]',
        isDefault: true,
      },
      {
        organizationId: school.id,
        name: 'Faculty & Staff Shift',
        startTime: '07:45',
        endTime: '17:00',
        graceMinutes: 10,
        earlyDepartureMinutes: 20,
        duplicateCooldownMinutes: 5,
        workDays: '[1,2,3,4,5]',
        isDefault: false,
      },
    ])
    .returning();

  const today = new Date();
  const todayStr = formatDateYmd(today);
  const year = today.getUTCFullYear();

  await db
    .insert(holidays)
    .values([
      { organizationId: school.id, name: "New Year's Day", date: `${year}-01-01` },
      { organizationId: school.id, name: 'Spring Break', date: `${year}-04-06` },
      { organizationId: school.id, name: 'Founders Day', date: `${year}-09-18` },
    ])
    .onConflictDoNothing();

  const samplePeople = await db
    .insert(people)
    .values([
      {
        organizationId: school.id,
        personType: 'student',
        personCode: `GFA-STU-${year}-0001`,
        qrToken: generateOpaqueQrToken(),
        fullName: 'Amara Osei',
        photoUrl: '/src/assets/images/avatar_student_1_1798534189627.jpg',
        gender: 'Female',
        dateOfBirth: '2008-05-14',
        departmentId: deptRows[0].id,
        scheduleId: schoolSchedule.id,
        classOrGrade: 'Grade 12A',
        guardianName: 'Kwame Osei',
        guardianPhone: '+44 7700 900112',
        guardianEmail: 'k.osei@example.com',
        emergencyContact: '+44 7700 900113',
        enrolledDate: `${year}-01-10`,
        status: 'active',
      },
      {
        organizationId: school.id,
        personType: 'student',
        personCode: `GFA-STU-${year}-0002`,
        qrToken: generateOpaqueQrToken(),
        fullName: 'Kenji Takahashi',
        photoUrl: '/src/assets/images/avatar_student_2_1798534189763.jpg',
        gender: 'Male',
        dateOfBirth: '2009-02-22',
        departmentId: deptRows[0].id,
        scheduleId: schoolSchedule.id,
        classOrGrade: 'Grade 12A',
        guardianName: 'Yuki Takahashi',
        guardianPhone: '+44 7700 900204',
        guardianEmail: 'y.takahashi@example.com',
        emergencyContact: '+44 7700 900205',
        enrolledDate: `${year}-01-10`,
        status: 'active',
      },
      {
        organizationId: school.id,
        personType: 'student',
        personCode: `GFA-STU-${year}-0003`,
        qrToken: generateOpaqueQrToken(),
        fullName: 'Maya Patel',
        gender: 'Female',
        dateOfBirth: '2009-09-03',
        departmentId: deptRows[1].id,
        scheduleId: schoolSchedule.id,
        classOrGrade: 'Grade 11B',
        guardianName: 'Raj Patel',
        guardianPhone: '+44 7700 900311',
        guardianEmail: 'r.patel@example.com',
        emergencyContact: '+44 7700 900312',
        enrolledDate: `${year}-01-12`,
        status: 'active',
      },
      {
        organizationId: school.id,
        personType: 'student',
        personCode: `GFA-STU-${year}-0004`,
        qrToken: generateOpaqueQrToken(),
        fullName: 'Liam Gallagher-Shaw',
        gender: 'Male',
        dateOfBirth: '2008-11-28',
        departmentId: deptRows[1].id,
        scheduleId: schoolSchedule.id,
        classOrGrade: 'Grade 11B',
        guardianName: 'Hannah Shaw',
        guardianPhone: '+44 7700 900419',
        guardianEmail: 'h.shaw@example.com',
        emergencyContact: '+44 7700 900420',
        enrolledDate: `${year}-01-14`,
        status: 'active',
      },
      {
        organizationId: school.id,
        personType: 'student',
        personCode: `GFA-STU-${year}-0005`,
        qrToken: generateOpaqueQrToken(),
        fullName: 'Zara Mensah',
        gender: 'Female',
        dateOfBirth: '2008-07-17',
        departmentId: deptRows[2].id,
        scheduleId: schoolSchedule.id,
        classOrGrade: 'Year 1 CS',
        guardianName: 'Abena Mensah',
        guardianPhone: '+44 7700 900511',
        guardianEmail: 'a.mensah@example.com',
        emergencyContact: '+44 7700 900512',
        enrolledDate: `${year}-01-15`,
        status: 'active',
      },
      {
        organizationId: school.id,
        personType: 'student',
        personCode: `GFA-STU-${year}-0006`,
        qrToken: generateOpaqueQrToken(),
        fullName: 'Ethan Brooks',
        gender: 'Male',
        dateOfBirth: '2009-04-08',
        departmentId: deptRows[0].id,
        scheduleId: schoolSchedule.id,
        classOrGrade: 'Grade 12A',
        guardianName: 'Claire Brooks',
        guardianPhone: '+44 7700 900608',
        guardianEmail: 'c.brooks@example.com',
        emergencyContact: '+44 7700 900609',
        enrolledDate: `${year}-01-18`,
        status: 'active',
      },
      {
        organizationId: school.id,
        personType: 'employee',
        personCode: `GFA-EMP-${year}-0001`,
        qrToken: generateOpaqueQrToken(),
        fullName: 'Priya Nair',
        photoUrl: '/src/assets/images/avatar_employee_1_1798534190686.jpg',
        gender: 'Female',
        departmentId: deptRows[3].id,
        scheduleId: staffSchedule.id,
        jobTitle: 'Director of Administration',
        supervisorName: 'Board of Governors',
        phone: '+44 7700 800101',
        email: 'p.nair@greenfield.edu',
        enrolledDate: `${year - 2}-09-01`,
        status: 'active',
      },
      {
        organizationId: school.id,
        personType: 'employee',
        personCode: `GFA-EMP-${year}-0002`,
        qrToken: generateOpaqueQrToken(),
        fullName: 'David Miller',
        photoUrl: '/src/assets/images/avatar_employee_2_1798534190503.jpg',
        gender: 'Male',
        departmentId: deptRows[0].id,
        scheduleId: staffSchedule.id,
        jobTitle: 'Senior Science Teacher',
        supervisorName: 'Priya Nair',
        phone: '+44 7700 800102',
        email: 'd.miller@greenfield.edu',
        enrolledDate: `${year - 1}-09-01`,
        status: 'active',
      },
      {
        organizationId: school.id,
        personType: 'employee',
        personCode: `GFA-EMP-${year}-0003`,
        qrToken: generateOpaqueQrToken(),
        fullName: 'Samuel Okafor',
        gender: 'Male',
        departmentId: deptRows[4].id,
        scheduleId: staffSchedule.id,
        jobTitle: 'Facilities Manager',
        supervisorName: 'Priya Nair',
        phone: '+44 7700 800103',
        email: 's.okafor@greenfield.edu',
        enrolledDate: `${year - 3}-03-15`,
        status: 'active',
      },
      {
        organizationId: school.id,
        personType: 'employee',
        personCode: `GFA-EMP-${year}-0004`,
        qrToken: generateOpaqueQrToken(),
        fullName: 'Sofia Rossi',
        gender: 'Female',
        departmentId: deptRows[2].id,
        scheduleId: staffSchedule.id,
        jobTitle: 'Computer Science Lecturer',
        supervisorName: 'Priya Nair',
        phone: '+44 7700 800104',
        email: 's.rossi@greenfield.edu',
        enrolledDate: `${year - 1}-01-12`,
        status: 'active',
      },
    ])
    .returning();

  // Seed 14 days of realistic attendance history ending today
  const attValues: Array<typeof attendanceLogs.$inferInsert> = [];
  for (let dayOffset = 13; dayOffset >= 0; dayOffset--) {
    const d = new Date(today);
    d.setUTCDate(d.getUTCDate() - dayOffset);
    const dow = d.getUTCDay();
    if (dayOffset > 0 && (dow === 0 || dow === 6)) continue; // skip historical weekends
    const dateStr = formatDateYmd(d);

    samplePeople.forEach((p, idx) => {
      // Deterministic realistic pattern
      const mod = (dayOffset * 7 + idx * 3) % 13;
      if (dayOffset === 0) {
        // Leave 2 people unscanned today so users can test live scanning immediately!
        if (idx === 4 || idx === 5) return;
        if (idx === 9) {
          // On approved leave today
          attValues.push({
            organizationId: school.id,
            personId: p.id,
            date: dateStr,
            status: 'on_leave',
            source: 'leave',
            notes: 'Approved conference leave',
          });
          return;
        }
        const isLate = idx === 2 || idx === 8;
        const inTime = new Date(d);
        inTime.setUTCHours(isLate ? 8 : 7, isLate ? 26 + idx : 48 + idx, 0, 0);
        const clockedOut = idx === 1;
        const outTime = clockedOut ? new Date(d) : null;
        if (outTime) outTime.setUTCHours(15, 38, 0, 0);
        attValues.push({
          organizationId: school.id,
          personId: p.id,
          date: dateStr,
          clockInAt: inTime,
          clockOutAt: outTime,
          status: isLate ? 'late' : 'present',
          lateMinutes: isLate ? 18 + idx : 0,
          workMinutes: outTime ? Math.round((outTime.getTime() - inTime.getTime()) / 60000) : 0,
          source: 'qr_scan',
          recordedByUserId: ownerUserId ?? null,
        });
      } else {
        if (mod === 0) {
          attValues.push({
            organizationId: school.id,
            personId: p.id,
            date: dateStr,
            status: 'absent',
            source: 'manual',
          });
          return;
        }
        const isLate = mod === 3 || mod === 11;
        const inTime = new Date(d);
        inTime.setUTCHours(isLate ? 8 : 7, isLate ? 22 + (idx % 12) : 45 + (idx % 14), 0, 0);
        const isIncomplete = mod === 9;
        const outTime = isIncomplete ? null : new Date(d);
        if (outTime) outTime.setUTCHours(15 + (p.personType === 'employee' ? 1 : 0), 30 + (idx % 20), 0, 0);
        attValues.push({
          organizationId: school.id,
          personId: p.id,
          date: dateStr,
          clockInAt: inTime,
          clockOutAt: outTime,
          status: isIncomplete ? 'incomplete' : isLate ? 'late' : 'present',
          lateMinutes: isLate ? 14 + (idx % 15) : 0,
          workMinutes: outTime ? Math.round((outTime.getTime() - inTime.getTime()) / 60000) : 0,
          source: 'qr_scan',
        });
      }
    });
  }

  if (attValues.length > 0) {
    await db.insert(attendanceLogs).values(attValues).onConflictDoNothing();
  }

  // Seed recent scan events for today
  const scanSeed = samplePeople.slice(0, 4).map((p, idx) => {
    const t = new Date(today);
    t.setUTCHours(7, 48 + idx * 4, 15, 0);
    return {
      organizationId: school.id,
      personId: p.id,
      tokenScanned: p.qrToken,
      action: 'clock_in',
      resultStatus: idx === 2 ? 'warning' : 'success',
      message: idx === 2 ? 'Clocked in late (+20 min)' : 'Clocked in on time',
      serverRecordedAt: t,
      scannedByUserId: ownerUserId ?? null,
    };
  });
  await db.insert(scanEvents).values(scanSeed);

  // Seed pending correction / leave requests
  await db.insert(correctionRequests).values([
    {
      organizationId: school.id,
      personId: samplePeople[2].id,
      requestType: 'correction',
      targetDate: todayStr,
      requestedClockIn: '08:02',
      reason: 'School bus delayed due to roadworks on Oakwood Blvd',
      status: 'pending',
      requestedByUserId: ownerUserId ?? null,
    },
    {
      organizationId: school.id,
      personId: samplePeople[7].id,
      requestType: 'leave',
      targetDate: formatDateYmd(new Date(today.getTime() + 86400000 * 2)),
      endDate: formatDateYmd(new Date(today.getTime() + 86400000 * 3)),
      leaveCategory: 'annual',
      reason: 'Academic STEM symposium representation',
      status: 'pending',
      requestedByUserId: ownerUserId ?? null,
    },
  ]);

  // Seed notifications
  await db.insert(notifications).values([
    {
      organizationId: school.id,
      personId: samplePeople[0].id,
      category: 'arrival',
      recipientLabel: 'Kwame Osei (Guardian)',
      title: 'Student Arrived On Time',
      message: 'Amara Osei checked in at Greenfield Academy.',
      isRead: false,
    },
    {
      organizationId: school.id,
      personId: samplePeople[2].id,
      category: 'late',
      recipientLabel: 'Raj Patel (Guardian)',
      title: 'Late Arrival Recorded',
      message: 'Maya Patel clocked in after the 08:15 grace period.',
      isRead: false,
    },
    {
      organizationId: school.id,
      personId: samplePeople[8].id,
      category: 'late',
      recipientLabel: 'Priya Nair (Manager)',
      title: 'Staff Late Arrival',
      message: 'Samuel Okafor arrived late for the Faculty & Staff shift.',
      isRead: false,
    },
  ]);

  await writeAuditLog({
    organizationId: school.id,
    actorUserId: ownerUserId ?? null,
    actorEmail: 'system',
    action: 'WORKSPACE_INITIALIZED',
    entityType: 'organization',
    entityId: school.id,
    details: 'Initial Greenfield Academy & Tech College workspace provisioned',
  });

  return school;
}

export async function getOrCreateAppUser(params: {
  uid: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
}): Promise<AppUser> {
  try {
    const existing = await db.select().from(users).where(eq(users.uid, params.uid)).limit(1);
    if (existing.length > 0) {
      const [updated] = await db
        .update(users)
        .set({
          email: params.email || existing[0].email,
          fullName: params.fullName || existing[0].fullName,
          avatarUrl: params.avatarUrl ?? existing[0].avatarUrl,
          lastLoginAt: new Date(),
        })
        .where(eq(users.id, existing[0].id))
        .returning();
      return updated;
    }

    const bootstrapEmail = (process.env.SUPER_ADMIN_EMAIL || INITIAL_SUPER_ADMIN_EMAIL).trim().toLowerCase();
    const superAdminRows = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(users)
      .where(eq(users.role, 'super_admin'));
    const hasSuperAdmin = (superAdminRows[0]?.count ?? 0) > 0;
    const isBootstrapMatch = params.email.toLowerCase() === bootstrapEmail;
    const totalUsers = await db.select({ count: sql<number>`count(*)::int` }).from(users);
    const isFirstUser = (totalUsers[0]?.count ?? 0) === 0;
    const role = isBootstrapMatch || (!hasSuperAdmin && isFirstUser) ? 'super_admin' : 'member';

    let targetOrgId: number | null = null;
    if (role === 'super_admin') {
      const starterOrg = await ensureStarterOrganization();
      targetOrgId = starterOrg.id;
    }

    const [created] = await db
      .insert(users)
      .values({
        uid: params.uid,
        email: params.email,
        fullName: params.fullName || params.email,
        avatarUrl: params.avatarUrl,
        role,
        organizationId: targetOrgId,
        status: 'active',
        lastLoginAt: new Date(),
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: { lastLoginAt: new Date(), email: params.email },
      })
      .returning();

    await writeAuditLog({
      organizationId: targetOrgId,
      actorUserId: created.id,
      actorEmail: created.email,
      action: 'USER_REGISTERED',
      entityType: 'user',
      entityId: created.id,
      details: `First sign-in assigned role ${created.role}`,
    });

    return created;
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Failed to load user account. Please try again.', { cause: error });
  }
}

export async function processScan(params: {
  organizationId: number;
  token: string;
  actorUser: AppUser;
  mode?: 'auto' | 'clock_in' | 'clock_out';
  source?: 'qr_scan' | 'barcode_scan' | 'offline_sync';
  clientCapturedAt?: string | null;
  deviceNote?: string | null;
  latitude?: number | null;
  longitude?: number | null;
}) {
  try {
    const cleanToken = params.token.trim();
    const serverNow = new Date();
    const dateStr = formatDateYmd(serverNow);
    const mode = params.mode ?? 'auto';
    const source = params.source ?? 'qr_scan';

    // Support scanning either opaque qrToken OR exact personCode (for barcode scanners)
    const matched = await db
      .select({
        person: people,
        departmentName: departments.name,
        schedule: workSchedules,
      })
      .from(people)
      .leftJoin(departments, eq(people.departmentId, departments.id))
      .leftJoin(workSchedules, eq(people.scheduleId, workSchedules.id))
      .where(
        and(
          eq(people.organizationId, params.organizationId),
          sql`(${people.qrToken} = ${cleanToken} OR UPPER(${people.personCode}) = UPPER(${cleanToken}))`,
        ),
      )
      .limit(1);

    if (matched.length === 0) {
      await db.insert(scanEvents).values({
        organizationId: params.organizationId,
        tokenScanned: cleanToken.slice(0, 64),
        action: 'invalid_token',
        resultStatus: 'error',
        message: 'Invalid, unknown, or replaced ID card token.',
        clientCapturedAt: params.clientCapturedAt ? new Date(params.clientCapturedAt) : null,
        serverRecordedAt: serverNow,
        scannedByUserId: params.actorUser.id,
      });

      return {
        action: 'invalid_token' as const,
        resultStatus: 'error' as const,
        message: 'Invalid or replaced ID card. Access denied.',
        timestamp: serverNow.toISOString(),
      };
    }

    const { person, departmentName, schedule: personSchedule } = matched[0];

    if (person.status !== 'active') {
      await db.insert(scanEvents).values({
        organizationId: params.organizationId,
        personId: person.id,
        tokenScanned: cleanToken.slice(0, 64),
        action: 'inactive_person',
        resultStatus: 'error',
        message: `Account is ${person.status}. Contact administrator.`,
        clientCapturedAt: params.clientCapturedAt ? new Date(params.clientCapturedAt) : null,
        serverRecordedAt: serverNow,
        scannedByUserId: params.actorUser.id,
      });

      return {
        action: 'inactive_person' as const,
        resultStatus: 'error' as const,
        message: `${person.fullName} is marked ${person.status}. Scan rejected.`,
        timestamp: serverNow.toISOString(),
        person: {
          id: person.id,
          personCode: person.personCode,
          fullName: person.fullName,
          personType: person.personType,
          photoUrl: person.photoUrl,
          departmentName,
          classOrGrade: person.classOrGrade,
          jobTitle: person.jobTitle,
        },
      };
    }

    // Load default org schedule if person has none
    let rule = personSchedule;
    if (!rule) {
      const defRows = await db
        .select()
        .from(workSchedules)
        .where(eq(workSchedules.organizationId, params.organizationId))
        .orderBy(desc(workSchedules.isDefault))
        .limit(1);
      rule = defRows[0] ?? null;
    }

    const startMin = parseTimeToMinutes(rule?.startTime ?? '08:00');
    const endMin = parseTimeToMinutes(rule?.endTime ?? '16:00');
    const graceMin = rule?.graceMinutes ?? 15;
    const earlyMinThresh = rule?.earlyDepartureMinutes ?? 15;
    const cooldownMin = rule?.duplicateCooldownMinutes ?? 5;

    const currentMin = serverNow.getUTCHours() * 60 + serverNow.getUTCMinutes();

    // Check existing attendance record today
    const existingRows = await db
      .select()
      .from(attendanceLogs)
      .where(and(eq(attendanceLogs.personId, person.id), eq(attendanceLogs.date, dateStr)))
      .limit(1);

    const existing = existingRows[0] ?? null;

    // Duplicate prevention logic
    if (existing) {
      const lastStamp = existing.clockOutAt ?? existing.clockInAt ?? existing.updatedAt;
      const diffMinutes = (serverNow.getTime() - new Date(lastStamp).getTime()) / 60000;

      if (mode === 'clock_in' && existing.clockInAt) {
        const msg = `Duplicate clock-in prevented. ${person.fullName} already clocked in today.`;
        await db.insert(scanEvents).values({
          organizationId: params.organizationId,
          personId: person.id,
          tokenScanned: cleanToken.slice(0, 64),
          action: 'duplicate_blocked',
          resultStatus: 'warning',
          message: msg,
          serverRecordedAt: serverNow,
          scannedByUserId: params.actorUser.id,
        });
        return {
          action: 'duplicate_blocked' as const,
          resultStatus: 'warning' as const,
          message: msg,
          timestamp: serverNow.toISOString(),
          person: {
            id: person.id,
            personCode: person.personCode,
            fullName: person.fullName,
            personType: person.personType,
            photoUrl: person.photoUrl,
            departmentName,
            classOrGrade: person.classOrGrade,
            jobTitle: person.jobTitle,
          },
          attendance: {
            status: existing.status,
            clockInAt: existing.clockInAt?.toISOString() ?? null,
            clockOutAt: existing.clockOutAt?.toISOString() ?? null,
            lateMinutes: existing.lateMinutes,
            earlyMinutes: existing.earlyMinutes,
            workMinutes: existing.workMinutes,
          },
        };
      }

      if (existing.clockOutAt) {
        const msg = `Duplicate scan prevented. ${person.fullName} already clocked out today.`;
        await db.insert(scanEvents).values({
          organizationId: params.organizationId,
          personId: person.id,
          tokenScanned: cleanToken.slice(0, 64),
          action: 'duplicate_blocked',
          resultStatus: 'warning',
          message: msg,
          serverRecordedAt: serverNow,
          scannedByUserId: params.actorUser.id,
        });
        return {
          action: 'duplicate_blocked' as const,
          resultStatus: 'warning' as const,
          message: msg,
          timestamp: serverNow.toISOString(),
          person: {
            id: person.id,
            personCode: person.personCode,
            fullName: person.fullName,
            personType: person.personType,
            photoUrl: person.photoUrl,
            departmentName,
            classOrGrade: person.classOrGrade,
            jobTitle: person.jobTitle,
          },
          attendance: {
            status: existing.status,
            clockInAt: existing.clockInAt?.toISOString() ?? null,
            clockOutAt: existing.clockOutAt?.toISOString() ?? null,
            lateMinutes: existing.lateMinutes,
            earlyMinutes: existing.earlyMinutes,
            workMinutes: existing.workMinutes,
          },
        };
      }

      if (mode === 'auto' && existing.clockInAt && diffMinutes < cooldownMin) {
        const remaining = Math.max(1, Math.ceil(cooldownMin - diffMinutes));
        const msg = `Duplicate scan blocked. Wait ${remaining} min before clocking out.`;
        await db.insert(scanEvents).values({
          organizationId: params.organizationId,
          personId: person.id,
          tokenScanned: cleanToken.slice(0, 64),
          action: 'duplicate_blocked',
          resultStatus: 'warning',
          message: msg,
          serverRecordedAt: serverNow,
          scannedByUserId: params.actorUser.id,
        });
        return {
          action: 'duplicate_blocked' as const,
          resultStatus: 'warning' as const,
          message: msg,
          timestamp: serverNow.toISOString(),
          person: {
            id: person.id,
            personCode: person.personCode,
            fullName: person.fullName,
            personType: person.personType,
            photoUrl: person.photoUrl,
            departmentName,
            classOrGrade: person.classOrGrade,
            jobTitle: person.jobTitle,
          },
          attendance: {
            status: existing.status,
            clockInAt: existing.clockInAt?.toISOString() ?? null,
            clockOutAt: null,
            lateMinutes: existing.lateMinutes,
            earlyMinutes: 0,
            workMinutes: 0,
          },
        };
      }
    }

    const orgRows = await db
      .select()
      .from(organizations)
      .where(eq(organizations.id, params.organizationId))
      .limit(1);
    const org = orgRows[0];

    // Optional, non-blocking campus geofence check
    const geoCheck = evaluateGeofence({
      geofenceEnabled: Boolean(org?.geofenceEnabled),
      campusLat: org?.campusLat,
      campusLng: org?.campusLng,
      radiusMeters: org?.geofenceRadiusMeters,
      scanLat: params.latitude,
      scanLng: params.longitude,
    });
    const scanLatStr =
      typeof params.latitude === 'number' && Number.isFinite(params.latitude)
        ? params.latitude.toFixed(6)
        : null;
    const scanLngStr =
      typeof params.longitude === 'number' && Number.isFinite(params.longitude)
        ? params.longitude.toFixed(6)
        : null;
    const geofencePayload = {
      checked: geoCheck.checked,
      isOutOfZone: geoCheck.isOutOfZone,
      distanceMeters: geoCheck.distanceMeters,
      radiusMeters: org?.geofenceEnabled ? org.geofenceRadiusMeters ?? 250 : null,
    };

    // Perform CLOCK IN
    if (!existing || !existing.clockInAt || mode === 'clock_in') {
      const lateMinutes = currentMin > startMin + graceMin ? currentMin - startMin : 0;
      const status = lateMinutes > 0 ? 'late' : 'present';
      const geoNote = geoCheck.isOutOfZone
        ? `Out of campus zone (${formatDistanceLabel(geoCheck.distanceMeters)} away)`
        : null;

      const [saved] = await db
        .insert(attendanceLogs)
        .values({
          organizationId: params.organizationId,
          personId: person.id,
          date: dateStr,
          clockInAt: serverNow,
          status,
          lateMinutes,
          source,
          recordedByUserId: params.actorUser.id,
          deviceNote: params.deviceNote ?? null,
          notes: geoNote,
          scanLat: scanLatStr,
          scanLng: scanLngStr,
          distanceFromCampusMeters: geoCheck.distanceMeters,
          isOutOfZone: geoCheck.isOutOfZone,
        })
        .onConflictDoUpdate({
          target: [attendanceLogs.personId, attendanceLogs.date],
          set: {
            clockInAt: serverNow,
            status,
            lateMinutes,
            source,
            scanLat: scanLatStr,
            scanLng: scanLngStr,
            distanceFromCampusMeters: geoCheck.distanceMeters,
            isOutOfZone: geoCheck.isOutOfZone,
            ...(geoNote ? { notes: geoNote } : {}),
            updatedAt: serverNow,
          },
        })
        .returning();

      const baseMsg =
        lateMinutes > 0
          ? `Clocked in late (+${lateMinutes} min)`
          : `Clocked in on time`;
      const msg = geoCheck.isOutOfZone
        ? `${baseMsg} · Out of zone (${formatDistanceLabel(geoCheck.distanceMeters)})`
        : baseMsg;

      await db.insert(scanEvents).values({
        organizationId: params.organizationId,
        personId: person.id,
        tokenScanned: cleanToken.slice(0, 64),
        action: 'clock_in',
        resultStatus: geoCheck.isOutOfZone ? 'warning' : 'success',
        message: msg,
        clientCapturedAt: params.clientCapturedAt ? new Date(params.clientCapturedAt) : null,
        serverRecordedAt: serverNow,
        scannedByUserId: params.actorUser.id,
        scanLat: scanLatStr,
        scanLng: scanLngStr,
        distanceFromCampusMeters: geoCheck.distanceMeters,
        isOutOfZone: geoCheck.isOutOfZone,
      });

      if (org) {
        if (geoCheck.isOutOfZone) {
          await db.insert(notifications).values({
            organizationId: org.id,
            personId: person.id,
            category: 'system',
            recipientLabel: 'Campus Security & Admin',
            title: 'Out-of-Zone Check-In Flagged',
            message: `${person.fullName} (${person.personCode}) clocked in ${formatDistanceLabel(geoCheck.distanceMeters)} from campus (allowed radius: ${org.geofenceRadiusMeters ?? 250} m). Attendance was still recorded.`,
          });
        }
        if (lateMinutes > 0 && org.notifyLate) {
          await db.insert(notifications).values({
            organizationId: org.id,
            personId: person.id,
            category: 'late',
            recipientLabel:
              person.personType === 'student'
                ? `${person.guardianName || 'Guardian'} (${person.guardianPhone || 'Contact'})`
                : `${person.supervisorName || 'Supervisor'}`,
            title: 'Late Arrival Recorded',
            message: `${person.fullName} (${person.personCode}) arrived ${lateMinutes} min late.`,
          });
        } else if (org.notifyArrival) {
          await db.insert(notifications).values({
            organizationId: org.id,
            personId: person.id,
            category: 'arrival',
            recipientLabel:
              person.personType === 'student'
                ? `${person.guardianName || 'Guardian'}`
                : `${person.supervisorName || 'Supervisor'}`,
            title: 'Arrival Confirmed',
            message: `${person.fullName} (${person.personCode}) clocked in on time.`,
          });
        }
      }

      return {
        action: 'clock_in' as const,
        resultStatus: geoCheck.isOutOfZone ? ('warning' as const) : ('success' as const),
        message: msg,
        timestamp: serverNow.toISOString(),
        person: {
          id: person.id,
          personCode: person.personCode,
          fullName: person.fullName,
          personType: person.personType,
          photoUrl: person.photoUrl,
          departmentName,
          classOrGrade: person.classOrGrade,
          jobTitle: person.jobTitle,
        },
        attendance: {
          status: saved.status,
          clockInAt: saved.clockInAt?.toISOString() ?? null,
          clockOutAt: null,
          lateMinutes: saved.lateMinutes,
          earlyMinutes: 0,
          workMinutes: 0,
          distanceFromCampusMeters: saved.distanceFromCampusMeters,
          isOutOfZone: saved.isOutOfZone,
        },
        geofence: geofencePayload,
      };
    }

    // Perform CLOCK OUT
    const earlyMinutes = currentMin < endMin - earlyMinThresh ? endMin - currentMin : 0;
    const workMinutes = existing.clockInAt
      ? Math.max(0, Math.round((serverNow.getTime() - new Date(existing.clockInAt).getTime()) / 60000))
      : 0;
    const nextStatus = earlyMinutes > 0 && existing.status !== 'late' ? 'early_departure' : existing.status;
    const outGeoNote = geoCheck.isOutOfZone
      ? `Clock-out out of campus zone (${formatDistanceLabel(geoCheck.distanceMeters)} away)`
      : null;
    const mergedNotes = outGeoNote
      ? existing.notes
        ? `${existing.notes} · ${outGeoNote}`
        : outGeoNote
      : existing.notes;

    const [updated] = await db
      .update(attendanceLogs)
      .set({
        clockOutAt: serverNow,
        earlyMinutes,
        workMinutes,
        status: nextStatus,
        source,
        notes: mergedNotes,
        ...(geoCheck.isOutOfZone
          ? {
              scanLat: scanLatStr,
              scanLng: scanLngStr,
              distanceFromCampusMeters: geoCheck.distanceMeters,
              isOutOfZone: true,
            }
          : {}),
        updatedAt: serverNow,
      })
      .where(eq(attendanceLogs.id, existing.id))
      .returning();

    const baseOutMsg =
      earlyMinutes > 0
        ? `Clocked out early (-${earlyMinutes} min)`
        : `Clocked out successfully`;
    const msg = geoCheck.isOutOfZone
      ? `${baseOutMsg} · Out of zone (${formatDistanceLabel(geoCheck.distanceMeters)})`
      : baseOutMsg;

    await db.insert(scanEvents).values({
      organizationId: params.organizationId,
      personId: person.id,
      tokenScanned: cleanToken.slice(0, 64),
      action: 'clock_out',
      resultStatus: geoCheck.isOutOfZone ? 'warning' : 'success',
      message: msg,
      clientCapturedAt: params.clientCapturedAt ? new Date(params.clientCapturedAt) : null,
      serverRecordedAt: serverNow,
      scannedByUserId: params.actorUser.id,
      scanLat: scanLatStr,
      scanLng: scanLngStr,
      distanceFromCampusMeters: geoCheck.distanceMeters,
      isOutOfZone: geoCheck.isOutOfZone,
    });

    if (org && org.notifyDeparture) {
      await db.insert(notifications).values({
        organizationId: org.id,
        personId: person.id,
        category: 'departure',
        recipientLabel:
          person.personType === 'student'
            ? `${person.guardianName || 'Guardian'}`
            : `${person.supervisorName || 'Supervisor'}`,
        title: 'Clock-Out Confirmed',
        message: `${person.fullName} (${person.personCode}) clocked out (${Math.floor(workMinutes / 60)}h ${workMinutes % 60}m logged).`,
      });
    }

    return {
      action: 'clock_out' as const,
      resultStatus: geoCheck.isOutOfZone ? ('warning' as const) : ('success' as const),
      message: msg,
      timestamp: serverNow.toISOString(),
      person: {
        id: person.id,
        personCode: person.personCode,
        fullName: person.fullName,
        personType: person.personType,
        photoUrl: person.photoUrl,
        departmentName,
        classOrGrade: person.classOrGrade,
        jobTitle: person.jobTitle,
      },
      attendance: {
        status: updated.status,
        clockInAt: updated.clockInAt?.toISOString() ?? null,
        clockOutAt: updated.clockOutAt?.toISOString() ?? null,
        lateMinutes: updated.lateMinutes,
        earlyMinutes: updated.earlyMinutes,
        workMinutes: updated.workMinutes,
        distanceFromCampusMeters: updated.distanceFromCampusMeters,
        isOutOfZone: updated.isOutOfZone,
      },
      geofence: geofencePayload,
    };
  } catch (error) {
    console.error('Scan processing failed:', error);
    throw new Error('Could not process scan. Please try again.', { cause: error });
  }
}

export async function getDashboardSummary(
  organizationId: number,
  targetDate?: string,
  departmentIdScope?: number | null,
) {
  try {
    const dateStr = targetDate || formatDateYmd(new Date());
    const peopleWhere = departmentIdScope
      ? and(
          eq(people.organizationId, organizationId),
          eq(people.status, 'active'),
          eq(people.departmentId, departmentIdScope),
        )
      : and(eq(people.organizationId, organizationId), eq(people.status, 'active'));
    const allActivePeople = await db.select().from(people).where(peopleWhere);

    const deptWhere = departmentIdScope
      ? and(eq(departments.organizationId, organizationId), eq(departments.id, departmentIdScope))
      : eq(departments.organizationId, organizationId);
    const orgDepts = await db.select().from(departments).where(deptWhere);

    const logsToday = await db
      .select()
      .from(attendanceLogs)
      .where(and(eq(attendanceLogs.organizationId, organizationId), eq(attendanceLogs.date, dateStr)));

    const totalStudents = allActivePeople.filter((p) => p.personType === 'student').length;
    const totalEmployees = allActivePeople.filter((p) => p.personType === 'employee').length;
    const totalActive = allActivePeople.length;

    const logByPerson = new Map(logsToday.map((l) => [l.personId, l]));

    let currentlyPresent = 0;
    let lateCount = 0;
    let clockedOutCount = 0;
    let incompleteCount = 0;
    let onLeaveCount = 0;

    for (const p of allActivePeople) {
      const log = logByPerson.get(p.id);
      if (!log) continue;
      if (log.status === 'on_leave') {
        onLeaveCount++;
        continue;
      }
      if (log.status === 'late') lateCount++;
      if (log.status === 'incomplete') incompleteCount++;
      if (log.clockOutAt) {
        clockedOutCount++;
      } else if (log.clockInAt) {
        currentlyPresent++;
      }
    }

    const totalAttended = currentlyPresent + clockedOutCount;
    const absentCount = Math.max(0, totalActive - totalAttended - onLeaveCount);
    const denom = Math.max(1, totalActive - onLeaveCount);
    const attendancePercentage = totalActive > 0 ? Math.round((totalAttended / denom) * 100) : 0;

    // Last 14 days trend
    const endDate = new Date(`${dateStr}T00:00:00Z`);
    const startDate = new Date(endDate);
    startDate.setUTCDate(startDate.getUTCDate() - 13);
    const startStr = formatDateYmd(startDate);

    const recentLogs = await db
      .select()
      .from(attendanceLogs)
      .where(
        and(
          eq(attendanceLogs.organizationId, organizationId),
          gte(attendanceLogs.date, startStr),
          lte(attendanceLogs.date, dateStr),
        ),
      );

    const logsByDate = new Map<string, typeof recentLogs>();
    for (const l of recentLogs) {
      const arr = logsByDate.get(l.date) ?? [];
      arr.push(l);
      logsByDate.set(l.date, arr);
    }

    const dailyTrend: Array<{
      date: string;
      label: string;
      present: number;
      late: number;
      absent: number;
      rate: number;
    }> = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(endDate);
      d.setUTCDate(d.getUTCDate() - i);
      const dStr = formatDateYmd(d);
      const dayLogs = logsByDate.get(dStr) ?? [];
      const pCount = dayLogs.filter((l) => l.clockInAt && l.status !== 'late').length;
      const lCount = dayLogs.filter((l) => l.status === 'late').length;
      const aCount = dayLogs.filter((l) => l.status === 'absent').length;
      const rate = totalActive > 0 ? Math.round(((pCount + lCount) / totalActive) * 100) : 0;
      const label = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
      dailyTrend.push({ date: dStr, label, present: pCount, late: lCount, absent: aCount, rate });
    }

    // Aggregate weekly trend (last 4 weeks)
    const weeklyTrend = [0, 1, 2, 3].map((idx) => {
      const slice = dailyTrend.slice(Math.max(0, idx * 3 + 2), Math.min(dailyTrend.length, idx * 3 + 5));
      const p = slice.reduce((acc, s) => acc + s.present, 0);
      const l = slice.reduce((acc, s) => acc + s.late, 0);
      const a = slice.reduce((acc, s) => acc + s.absent, 0);
      const avgRate = slice.length ? Math.round(slice.reduce((acc, s) => acc + s.rate, 0) / slice.length) : 0;
      return { week: `Week ${idx + 1}`, present: p, late: l, absent: a, rate: avgRate };
    });

    // Aggregate monthly trend
    const allLogs = await db
      .select({
        date: attendanceLogs.date,
        status: attendanceLogs.status,
        clockInAt: attendanceLogs.clockInAt,
      })
      .from(attendanceLogs)
      .where(eq(attendanceLogs.organizationId, organizationId));

    const monthMap = new Map<string, { present: number; late: number; absent: number }>();
    for (const l of allLogs) {
      const key = l.date.slice(0, 7);
      const entry = monthMap.get(key) ?? { present: 0, late: 0, absent: 0 };
      if (l.status === 'absent') entry.absent++;
      else if (l.status === 'late') entry.late++;
      else if (l.clockInAt) entry.present++;
      monthMap.set(key, entry);
    }

    const monthlyTrend = Array.from(monthMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-6)
      .map(([month, v]) => {
        const sum = Math.max(1, v.present + v.late + v.absent);
        return {
          month,
          present: v.present,
          late: v.late,
          absent: v.absent,
          rate: Math.round(((v.present + v.late) / sum) * 100),
        };
      });

    // Department breakdown
    const departmentBreakdown = orgDepts.map((dept) => {
      const members = allActivePeople.filter((p) => p.departmentId === dept.id);
      let present = 0;
      let late = 0;
      for (const m of members) {
        const log = logByPerson.get(m.id);
        if (!log) continue;
        if (log.status === 'late') late++;
        else if (log.clockInAt) present++;
      }
      const absent = Math.max(0, members.length - present - late);
      const rate = members.length ? Math.round(((present + late) / members.length) * 100) : 0;
      return {
        id: dept.id,
        name: dept.name,
        kind: dept.kind,
        total: members.length,
        present,
        late,
        absent,
        rate,
      };
    });

    const recentScanRows = await db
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
      .where(eq(scanEvents.organizationId, organizationId))
      .orderBy(desc(scanEvents.serverRecordedAt))
      .limit(12);

    const unreadRows = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(notifications)
      .where(and(eq(notifications.organizationId, organizationId), eq(notifications.isRead, false)));

    return {
      date: dateStr,
      totalStudents,
      totalEmployees,
      totalActive,
      currentlyPresent,
      absentCount,
      lateCount,
      clockedOutCount,
      incompleteCount,
      onLeaveCount,
      attendancePercentage,
      dailyTrend,
      weeklyTrend,
      monthlyTrend,
      departmentBreakdown,
      recentScans: recentScanRows.map((r) => ({
        ...r,
        serverRecordedAt: r.serverRecordedAt.toISOString(),
      })),
      unreadNotifications: unreadRows[0]?.count ?? 0,
    };
  } catch (error) {
    console.error('Dashboard summary query failed:', error);
    throw new Error('Failed to load dashboard metrics.', { cause: error });
  }
}

export async function getFilteredAttendance(params: {
  organizationId: number;
  startDate?: string;
  endDate?: string;
  departmentId?: number;
  personId?: number;
  personType?: string;
  status?: string;
}) {
  try {
    const conditions = [eq(attendanceLogs.organizationId, params.organizationId)];
    if (params.startDate) conditions.push(gte(attendanceLogs.date, params.startDate));
    if (params.endDate) conditions.push(lte(attendanceLogs.date, params.endDate));
    if (params.personId) conditions.push(eq(attendanceLogs.personId, params.personId));
    if (params.status && params.status !== 'all') conditions.push(eq(attendanceLogs.status, params.status));

    const rows = await db
      .select({
        id: attendanceLogs.id,
        organizationId: attendanceLogs.organizationId,
        personId: attendanceLogs.personId,
        personCode: people.personCode,
        fullName: people.fullName,
        personType: people.personType,
        photoUrl: people.photoUrl,
        departmentId: people.departmentId,
        departmentName: departments.name,
        classOrGrade: people.classOrGrade,
        jobTitle: people.jobTitle,
        date: attendanceLogs.date,
        clockInAt: attendanceLogs.clockInAt,
        clockOutAt: attendanceLogs.clockOutAt,
        status: attendanceLogs.status,
        lateMinutes: attendanceLogs.lateMinutes,
        earlyMinutes: attendanceLogs.earlyMinutes,
        workMinutes: attendanceLogs.workMinutes,
        source: attendanceLogs.source,
        notes: attendanceLogs.notes,
        scanLat: attendanceLogs.scanLat,
        scanLng: attendanceLogs.scanLng,
        distanceFromCampusMeters: attendanceLogs.distanceFromCampusMeters,
        isOutOfZone: attendanceLogs.isOutOfZone,
      })
      .from(attendanceLogs)
      .innerJoin(people, eq(attendanceLogs.personId, people.id))
      .leftJoin(departments, eq(people.departmentId, departments.id))
      .where(and(...conditions))
      .orderBy(desc(attendanceLogs.date), desc(attendanceLogs.clockInAt));

    return rows
      .filter((r) => {
        if (params.departmentId && r.departmentId !== params.departmentId) return false;
        if (params.personType && params.personType !== 'all' && r.personType !== params.personType) return false;
        return true;
      })
      .map((r) => ({
        ...r,
        clockInAt: r.clockInAt ? r.clockInAt.toISOString() : null,
        clockOutAt: r.clockOutAt ? r.clockOutAt.toISOString() : null,
      }));
  } catch (error) {
    console.error('Filtered attendance query failed:', error);
    throw new Error('Failed to load attendance records.', { cause: error });
  }
}

export async function exportBackupData(organizationId: number) {
  try {
    const [org] = await db.select().from(organizations).where(eq(organizations.id, organizationId));
    const catTypes = await db.select().from(categoryTypes).where(eq(categoryTypes.organizationId, organizationId));
    const depts = await db.select().from(departments).where(eq(departments.organizationId, organizationId));
    const templates = await db.select().from(idCardTemplates).where(eq(idCardTemplates.organizationId, organizationId));
    const scheds = await db.select().from(workSchedules).where(eq(workSchedules.organizationId, organizationId));
    const hols = await db.select().from(holidays).where(eq(holidays.organizationId, organizationId));
    const ppl = await db.select().from(people).where(eq(people.organizationId, organizationId));
    const logs = await db.select().from(attendanceLogs).where(eq(attendanceLogs.organizationId, organizationId));
    const reqs = await db
      .select()
      .from(correctionRequests)
      .where(eq(correctionRequests.organizationId, organizationId));

    return {
      version: 2,
      exportedAt: new Date().toISOString(),
      organization: org,
      categoryTypes: catTypes,
      departments: depts,
      idCardTemplates: templates,
      workSchedules: scheds,
      holidays: hols,
      people: ppl,
      attendanceLogs: logs,
      correctionRequests: reqs,
    };
  } catch (error) {
    console.error('Backup export failed:', error);
    throw new Error('Failed to generate backup file.', { cause: error });
  }
}

export async function runEndOfDayCloseout(params: {
  organizationId: number;
  date?: string;
  actorUser: AppUser;
  departmentIdScope?: number | null;
}) {
  try {
    const dateStr = params.date || formatDateYmd(new Date());

    // Skip public holidays automatically
    const holidayRows = await db
      .select()
      .from(holidays)
      .where(and(eq(holidays.organizationId, params.organizationId), eq(holidays.date, dateStr)))
      .limit(1);

    if (holidayRows.length > 0) {
      return {
        date: dateStr,
        markedAbsent: 0,
        markedIncomplete: 0,
        notificationsSent: 0,
        skippedHoliday: holidayRows[0].name,
      };
    }

    const [org] = await db
      .select()
      .from(organizations)
      .where(eq(organizations.id, params.organizationId))
      .limit(1);

    const peopleWhere = params.departmentIdScope
      ? and(
          eq(people.organizationId, params.organizationId),
          eq(people.status, 'active'),
          eq(people.departmentId, params.departmentIdScope),
        )
      : and(eq(people.organizationId, params.organizationId), eq(people.status, 'active'));

    const activePeople = await db.select().from(people).where(peopleWhere);

    const existingLogs = await db
      .select()
      .from(attendanceLogs)
      .where(and(eq(attendanceLogs.organizationId, params.organizationId), eq(attendanceLogs.date, dateStr)));

    const logByPerson = new Map(existingLogs.map((l) => [l.personId, l]));

    let markedAbsent = 0;
    let markedIncomplete = 0;
    let notificationsSent = 0;

    for (const person of activePeople) {
      const existing = logByPerson.get(person.id);

      if (!existing) {
        await db
          .insert(attendanceLogs)
          .values({
            organizationId: params.organizationId,
            personId: person.id,
            date: dateStr,
            status: 'absent',
            source: 'manual',
            recordedByUserId: params.actorUser.id,
            notes: 'End-of-day closeout: unexplained absence',
          })
          .onConflictDoNothing();
        markedAbsent++;

        if (org?.notifyAbsence) {
          await db.insert(notifications).values({
            organizationId: org.id,
            personId: person.id,
            category: 'absence',
            recipientLabel:
              person.personType === 'student'
                ? `${person.guardianName || 'Guardian'} (${person.guardianPhone || 'Contact'})`
                : `${person.supervisorName || 'Supervisor'}`,
            title: 'Unexplained Absence Flagged',
            message: `${person.fullName} (${person.personCode}) had no check-in recorded on ${dateStr}.`,
          });
          notificationsSent++;
        }
      } else if (
        existing.clockInAt &&
        !existing.clockOutAt &&
        existing.status !== 'on_leave' &&
        existing.status !== 'incomplete'
      ) {
        await db
          .update(attendanceLogs)
          .set({
            status: 'incomplete',
            notes: existing.notes
              ? `${existing.notes} · Missing clock-out flagged`
              : 'End-of-day closeout: missing clock-out',
            updatedAt: new Date(),
          })
          .where(eq(attendanceLogs.id, existing.id));
        markedIncomplete++;

        if (org?.notifyMissingCheckout) {
          await db.insert(notifications).values({
            organizationId: org.id,
            personId: person.id,
            category: 'missing_checkout',
            recipientLabel:
              person.personType === 'student'
                ? `${person.guardianName || 'Guardian'}`
                : `${person.supervisorName || 'Supervisor'}`,
            title: 'Missing Clock-Out Flagged',
            message: `${person.fullName} (${person.personCode}) checked in on ${dateStr} without clocking out.`,
          });
          notificationsSent++;
        }
      }
    }

    await writeAuditLog({
      organizationId: params.organizationId,
      actorUserId: params.actorUser.id,
      actorEmail: params.actorUser.email,
      action: 'END_OF_DAY_CLOSEOUT',
      entityType: 'attendance',
      entityId: dateStr,
      details: `Closeout for ${dateStr}: ${markedAbsent} absent, ${markedIncomplete} incomplete, ${notificationsSent} alerts dispatched`,
    });

    return {
      date: dateStr,
      markedAbsent,
      markedIncomplete,
      notificationsSent,
      skippedHoliday: null,
    };
  } catch (error) {
    console.error('End-of-day closeout failed:', error);
    throw new Error('Could not complete end-of-day closeout.', { cause: error });
  }
}

export async function deleteOrganizationCascadeCheck(orgId: number) {
  const remaining = await db.select({ id: organizations.id }).from(organizations);
  return remaining.length > 1 && remaining.some((o) => o.id === orgId);
}

export { inArray };
