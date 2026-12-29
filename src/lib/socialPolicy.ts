export interface DmPolicyInput {
  senderRole: string;
  senderIsMinor: boolean;
  recipientRole: string;
  recipientIsMinor: boolean;
  sameOrganization: boolean;
  isBlocked: boolean;
  recipientAllowsDm: boolean;
  orgAllowsStudentDm: boolean;
  orgAllowsAdultToStudentDm: boolean;
  orgInterOrgEnabled: boolean;
}

export interface DmPolicyDecision {
  allowed: boolean;
  reason?: string;
}

export function isStudentRole(role: string | null | undefined): boolean {
  return role === 'student';
}

export function isAdultStaffRole(role: string | null | undefined): boolean {
  return (
    role === 'super_admin' ||
    role === 'platform_security_admin' ||
    role === 'org_owner' ||
    role === 'school_owner' ||
    role === 'business_owner' ||
    role === 'admin' ||
    role === 'school_admin' ||
    role === 'hr_management' ||
    role === 'teacher_supervisor' ||
    role === 'teacher' ||
    role === 'work_supervisor' ||
    role === 'receptionist' ||
    role === 'attendance_officer'
  );
}

/**
 * Enforces organisation isolation, blocking, and age-appropriate safeguarding
 * rules for one-to-one private messaging.
 */
export function evaluateDirectMessagePolicy(input: DmPolicyInput): DmPolicyDecision {
  if (!input.sameOrganization && !input.orgInterOrgEnabled) {
    return {
      allowed: false,
      reason: 'Private messaging is restricted to members of your organisation.',
    };
  }
  if (input.isBlocked) {
    return {
      allowed: false,
      reason: 'You cannot message this user because messaging is blocked.',
    };
  }
  if (!input.recipientAllowsDm) {
    return {
      allowed: false,
      reason: 'This user has turned off direct messages.',
    };
  }

  const senderIsStudentOrMinor = input.senderIsMinor || isStudentRole(input.senderRole);
  const recipientIsStudentOrMinor = input.recipientIsMinor || isStudentRole(input.recipientRole);

  // Strict minor safeguarding: prevent unauthorised adult-to-student private DMs
  if (
    (isAdultStaffRole(input.senderRole) && recipientIsStudentOrMinor) ||
    (senderIsStudentOrMinor && isAdultStaffRole(input.recipientRole))
  ) {
    if (!input.orgAllowsAdultToStudentDm) {
      return {
        allowed: false,
        reason:
          'Private adult-to-student direct messages are disabled by school safeguarding policy. Please use a monitored class or group channel.',
      };
    }
  }

  // Student-to-student direct messaging obeys org safeguarding policy
  if (senderIsStudentOrMinor && recipientIsStudentOrMinor && !input.orgAllowsStudentDm) {
    return {
      allowed: false,
      reason:
        'Student-to-student direct messaging is currently disabled by your school administrator. Please use your approved class or club groups.',
    };
  }

  return { allowed: true };
}

const SAFE_ATTACHMENT_PREFIXES = [
  'data:image/png;base64,',
  'data:image/jpeg;base64,',
  'data:image/jpg;base64,',
  'data:image/webp;base64,',
  'data:image/gif;base64,',
  'data:application/pdf;base64,',
  'data:text/plain;base64,',
  'data:audio/webm',
  'data:audio/mpeg',
  'data:audio/mp4',
  'data:audio/ogg',
  'data:audio/wav',
];

export function isSafeMediaOrAttachmentUrl(url: string | null | undefined): boolean {
  if (!url) return true;
  const trimmed = url.trim();
  if (/^https:\/\//i.test(trimmed) || /^http:\/\//i.test(trimmed)) return true;
  return SAFE_ATTACHMENT_PREFIXES.some((prefix) => trimmed.toLowerCase().startsWith(prefix));
}

export function sanitizeExternalUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return null;
}

export function parsePollOptions(pollOptionsJson: string | null | undefined): string[] {
  if (!pollOptionsJson) return [];
  try {
    const parsed = JSON.parse(pollOptionsJson);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => (typeof item === 'string' ? item.trim() : ''))
      .filter(Boolean)
      .slice(0, 6);
  } catch {
    return [];
  }
}

export function isModeratorRole(role: string | null | undefined): boolean {
  return (
    role === 'super_admin' ||
    role === 'platform_security_admin' ||
    role === 'org_owner' ||
    role === 'school_owner' ||
    role === 'business_owner' ||
    role === 'admin' ||
    role === 'school_admin' ||
    role === 'hr_management' ||
    role === 'teacher_supervisor' ||
    role === 'teacher' ||
    role === 'work_supervisor'
  );
}

export function canAccessModerationSettings(role: string | null | undefined): boolean {
  return (
    role === 'super_admin' ||
    role === 'platform_security_admin' ||
    role === 'org_owner' ||
    role === 'school_owner' ||
    role === 'business_owner' ||
    role === 'admin' ||
    role === 'school_admin' ||
    role === 'hr_management'
  );
}
