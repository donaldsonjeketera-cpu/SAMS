export type UserRole =
  | 'super_admin'
  | 'platform_security_admin'
  | 'org_owner'
  | 'school_owner'
  | 'business_owner'
  | 'admin'
  | 'school_admin'
  | 'hr_management'
  | 'teacher_supervisor'
  | 'teacher'
  | 'work_supervisor'
  | 'receptionist'
  | 'attendance_officer'
  | 'student'
  | 'employee'
  | 'member';

export const ALL_USER_ROLES: UserRole[] = [
  'super_admin',
  'platform_security_admin',
  'org_owner',
  'school_owner',
  'business_owner',
  'admin',
  'school_admin',
  'hr_management',
  'teacher_supervisor',
  'teacher',
  'work_supervisor',
  'receptionist',
  'attendance_officer',
  'student',
  'employee',
  'member',
];

export const ROLE_LEVEL: Record<UserRole, number> = {
  super_admin: 80, // Platform Owner
  platform_security_admin: 70, // Platform Security Admin
  org_owner: 60, // Legacy Organisation Owner
  school_owner: 60, // School Owner / Principal
  business_owner: 60, // Business Owner
  admin: 50, // Legacy School / HR Admin
  school_admin: 50, // School Admin
  hr_management: 40, // HR Manager / Principal Manager
  teacher_supervisor: 30, // Legacy Teacher / Supervisor
  teacher: 30, // Teacher
  work_supervisor: 30, // Work Supervisor
  receptionist: 20, // Legacy Attendance Officer
  attendance_officer: 20, // Attendance Officer
  student: 10, // Student (self-service)
  employee: 10, // Employee (self-service)
  member: 10, // Legacy Member (self-service)
};

export const ROLE_DISPLAY_NAMES: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  platform_security_admin: 'Platform Security Admin',
  org_owner: 'Organisation Owner',
  school_owner: 'School Owner / Principal',
  business_owner: 'Business Owner',
  admin: 'Administrator',
  school_admin: 'School Admin',
  hr_management: 'HR Manager',
  teacher_supervisor: 'Teacher / Supervisor',
  teacher: 'Teacher',
  work_supervisor: 'Work Supervisor',
  receptionist: 'Attendance Officer',
  attendance_officer: 'Attendance Officer',
  student: 'Student',
  employee: 'Employee',
  member: 'Student / Employee',
};

export const SCHOOL_INVITE_ROLES: UserRole[] = [
  'school_owner',
  'school_admin',
  'teacher',
  'attendance_officer',
  'student',
];

export const BUSINESS_INVITE_ROLES: UserRole[] = [
  'business_owner',
  'admin',
  'hr_management',
  'work_supervisor',
  'attendance_officer',
  'employee',
];

export function isSchoolOrgType(type: string | null | undefined): boolean {
  return type === 'school' || type === 'college' || type === 'university';
}

export function isSuperAdminRole(role: string | null | undefined): boolean {
  return role === 'super_admin';
}

export function isPlatformSecurityRole(role: string | null | undefined): boolean {
  return role === 'super_admin' || role === 'platform_security_admin';
}

export function isOrgAdminRole(role: string | null | undefined): boolean {
  return (
    role === 'super_admin' ||
    role === 'org_owner' ||
    role === 'school_owner' ||
    role === 'business_owner' ||
    role === 'admin' ||
    role === 'school_admin'
  );
}

export function isManagerRole(role: string | null | undefined): boolean {
  return isOrgAdminRole(role) || role === 'hr_management';
}

export function isTeacherOrSupervisorRole(role: string | null | undefined): boolean {
  return role === 'teacher_supervisor' || role === 'teacher' || role === 'work_supervisor';
}

export function isAttendanceOfficerRole(role: string | null | undefined): boolean {
  return role === 'receptionist' || role === 'attendance_officer';
}

export function isSelfServiceRole(role: string | null | undefined): boolean {
  return role === 'student' || role === 'employee' || role === 'member';
}

export function hasMinRole(role: string | null | undefined, minRole: UserRole): boolean {
  if (!role) return false;
  const level = ROLE_LEVEL[role as UserRole] ?? 0;
  return level >= ROLE_LEVEL[minRole];
}

export function canAssignRole(actorRole: UserRole, targetRole: UserRole): boolean {
  if (actorRole === 'super_admin') return true;
  if (targetRole === 'super_admin' || targetRole === 'platform_security_admin') return false;
  // Owners can assign co-owners within their own organisation
  if (
    (actorRole === 'school_owner' && targetRole === 'school_owner') ||
    (actorRole === 'business_owner' && targetRole === 'business_owner') ||
    (actorRole === 'org_owner' &&
      (targetRole === 'org_owner' || targetRole === 'school_owner' || targetRole === 'business_owner'))
  ) {
    return true;
  }
  return ROLE_LEVEL[actorRole] > ROLE_LEVEL[targetRole];
}

export function canModifyUser(
  actorRole: UserRole,
  actorOrgId: number | null,
  targetRole: UserRole,
  targetOrgId: number | null,
): boolean {
  if (actorRole === 'super_admin') return true;
  // No lower-level role may ever modify or remove a Super Admin
  if (targetRole === 'super_admin') return false;
  // Platform Security Admin may suspend/unlock lower accounts but not Super Admins
  if (actorRole === 'platform_security_admin') {
    return ROLE_LEVEL[actorRole] > ROLE_LEVEL[targetRole];
  }
  // Tenant isolation
  if (!actorOrgId || actorOrgId !== targetOrgId) return false;
  return ROLE_LEVEL[actorRole] >= ROLE_LEVEL.admin && ROLE_LEVEL[actorRole] > ROLE_LEVEL[targetRole];
}

export function isOrgScopedToUser(
  userRole: UserRole,
  userOrgId: number | null,
  requestedOrgId: number,
): boolean {
  if (userRole === 'super_admin') return true;
  return userOrgId != null && userOrgId === requestedOrgId;
}

export const PROTECTED_ACTIONS = {
  create_super_admin: { label: 'Create Super Admin', risk: 'critical' as const, dualApproval: true },
  change_admin_permissions: { label: 'Change Administrator Permissions', risk: 'high' as const, dualApproval: false },
  delete_organization: { label: 'Delete Organisation', risk: 'critical' as const, dualApproval: true },
  export_sensitive_db: { label: 'Export Encrypted Database Backup', risk: 'high' as const, dualApproval: false },
  change_security_config: { label: 'Change Security Configuration', risk: 'high' as const, dualApproval: false },
  change_admin_phone: { label: 'Change Verified Admin Phone', risk: 'high' as const, dualApproval: false },
  reset_credentials: { label: 'Reset Critical Credentials', risk: 'high' as const, dualApproval: false },
  disable_mfa: { label: 'Disable MFA', risk: 'critical' as const, dualApproval: true },
  restore_backup: { label: 'Restore Database Backup', risk: 'critical' as const, dualApproval: true },
  transfer_ownership: { label: 'Transfer Organisation Ownership', risk: 'critical' as const, dualApproval: true },
};

export type ProtectedActionKey = keyof typeof PROTECTED_ACTIONS;
