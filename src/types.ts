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

export type PersonType = 'student' | 'employee';
export type PersonStatus = 'active' | 'inactive' | 'archived';
export type AttendanceStatus =
  | 'present'
  | 'late'
  | 'early_departure'
  | 'absent'
  | 'incomplete'
  | 'on_leave';

export interface Organization {
  id: number;
  name: string;
  type: string;
  code: string;
  tagline: string | null;
  logoUrl: string | null;
  primaryColor: string;
  timezone: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  missionStatement: string | null;
  coreValues: string | null;
  authorizedSignatureUrl: string | null;
  idCardTemplate: string;
  notifyArrival: boolean;
  notifyDeparture: boolean;
  notifyLate: boolean;
  notifyAbsence: boolean;
  notifyMissingCheckout: boolean;
  sessionTimeoutMinutes: number;
  status?: 'active' | 'pending' | 'suspended' | string;
  planTier?: 'starter' | 'growth' | 'enterprise' | string;
  maxSeats?: number;
  registrationNumber?: string | null;
  industry?: string | null;
  academicYear?: string | null;
  openingTime?: string;
  closingTime?: string;
  ownerName?: string | null;
  ownerEmail?: string | null;
  ownerPhone?: string | null;
  expectedStudents?: number | null;
  expectedStaff?: number | null;
  campusLat?: string | null;
  campusLng?: string | null;
  geofenceEnabled?: boolean;
  geofenceRadiusMeters?: number;
  campusPlaceLabel?: string | null;
  isFreeSchool?: boolean;
  principalName?: string | null;
  schoolSubtype?: string | null;
  createdAt: string;
}

export interface CategoryType {
  id: number;
  organizationId: number;
  slug: string;
  label: string;
  pluralLabel: string;
  color: string;
  isSystem: boolean;
  entryCount?: number;
  createdAt: string;
}

export interface Department {
  id: number;
  organizationId: number;
  name: string;
  kind: string;
  code: string;
  leadName: string | null;
  description: string | null;
  color: string;
  memberCount?: number;
  createdAt: string;
}

export type BlueprintTemplate = 'split-wave' | 'centered-crest' | 'minimal-wave';

export interface IdCardTemplate {
  id: number;
  organizationId: number;
  name: string;
  baseBlueprint: BlueprintTemplate;
  primaryColor: string;
  secondaryColor: string;
  accentTextColor: string;
  cardBgColor: string;
  showQr: boolean;
  showBarcode: boolean;
  showValues: boolean;
  includeBacks: boolean;
  targetAudience: 'all' | 'student' | 'employee';
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WorkSchedule {
  id: number;
  organizationId: number;
  name: string;
  startTime: string;
  endTime: string;
  graceMinutes: number;
  earlyDepartureMinutes: number;
  duplicateCooldownMinutes: number;
  workDays: string;
  isDefault: boolean;
}

export interface Holiday {
  id: number;
  organizationId: number;
  name: string;
  date: string;
}

export interface AppUser {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  role: UserRole;
  organizationId: number | null;
  assignedDepartmentId: number | null;
  linkedPersonId?: number | null;
  status: string;
  phone?: string | null;
  phoneVerified?: boolean;
  mfaEnabled?: boolean;
  failedLoginAttempts?: number;
  lockedUntil?: string | null;
  lastIp?: string | null;
  lastDevice?: string | null;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface Person {
  id: number;
  organizationId: number;
  personType: PersonType;
  personCode: string;
  qrToken: string;
  tokenVersion: number;
  fullName: string;
  photoUrl: string | null;
  gender: string | null;
  dateOfBirth: string | null;
  departmentId: number | null;
  departmentName?: string | null;
  scheduleId: number | null;
  scheduleName?: string | null;
  classOrGrade: string | null;
  jobTitle: string | null;
  supervisorName: string | null;
  guardianName: string | null;
  guardianPhone: string | null;
  guardianEmail: string | null;
  emergencyContact: string | null;
  phone: string | null;
  email: string | null;
  enrolledDate: string;
  status: PersonStatus;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AttendanceRecord {
  id: number;
  organizationId: number;
  personId: number;
  personCode: string;
  fullName: string;
  personType: PersonType;
  photoUrl: string | null;
  departmentId: number | null;
  departmentName: string | null;
  classOrGrade: string | null;
  jobTitle: string | null;
  date: string;
  clockInAt: string | null;
  clockOutAt: string | null;
  status: AttendanceStatus;
  lateMinutes: number;
  earlyMinutes: number;
  workMinutes: number;
  source: string;
  notes: string | null;
  scanLat?: string | null;
  scanLng?: string | null;
  distanceFromCampusMeters?: number | null;
  isOutOfZone?: boolean;
}

export interface ScanResult {
  action: 'clock_in' | 'clock_out' | 'duplicate_blocked' | 'invalid_token' | 'inactive_person';
  resultStatus: 'success' | 'warning' | 'error';
  message: string;
  timestamp: string;
  person?: {
    id: number;
    personCode: string;
    fullName: string;
    personType: string;
    photoUrl: string | null;
    departmentName: string | null;
    classOrGrade: string | null;
    jobTitle: string | null;
  };
  attendance?: {
    status: string;
    clockInAt: string | null;
    clockOutAt: string | null;
    lateMinutes: number;
    earlyMinutes: number;
    workMinutes: number;
    distanceFromCampusMeters?: number | null;
    isOutOfZone?: boolean;
  };
  geofence?: {
    checked: boolean;
    isOutOfZone: boolean;
    distanceMeters: number | null;
    radiusMeters: number | null;
  };
}

export interface ScanEventItem {
  id: number;
  action: string;
  resultStatus: string;
  message: string;
  tokenScanned: string;
  serverRecordedAt: string;
  personCode: string | null;
  fullName: string | null;
  departmentName: string | null;
  distanceFromCampusMeters?: number | null;
  isOutOfZone?: boolean;
}

export interface CorrectionRequestItem {
  id: number;
  personId: number;
  personCode: string;
  fullName: string;
  personType: string;
  departmentName: string | null;
  requestType: 'correction' | 'leave';
  targetDate: string;
  endDate: string | null;
  leaveCategory: string | null;
  requestedClockIn: string | null;
  requestedClockOut: string | null;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewNote: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

export interface NotificationItem {
  id: number;
  category: string;
  recipientLabel: string | null;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export interface AuditLogItem {
  id: number;
  actorEmail: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  details: string | null;
  createdAt: string;
}

export interface DashboardSummary {
  date: string;
  totalStudents: number;
  totalEmployees: number;
  totalActive: number;
  currentlyPresent: number;
  absentCount: number;
  lateCount: number;
  clockedOutCount: number;
  incompleteCount: number;
  onLeaveCount: number;
  attendancePercentage: number;
  dailyTrend: Array<{
    date: string;
    label: string;
    present: number;
    late: number;
    absent: number;
    rate: number;
  }>;
  weeklyTrend: Array<{
    week: string;
    present: number;
    late: number;
    absent: number;
    rate: number;
  }>;
  monthlyTrend: Array<{
    month: string;
    present: number;
    late: number;
    absent: number;
    rate: number;
  }>;
  departmentBreakdown: Array<{
    id: number;
    name: string;
    kind: string;
    total: number;
    present: number;
    late: number;
    absent: number;
    rate: number;
  }>;
  recentScans: ScanEventItem[];
  unreadNotifications: number;
}

export const ROLE_LABELS: Record<UserRole, string> = {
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

export interface OrganizationInvitation {
  id: number;
  organizationId: number;
  email: string;
  fullName: string | null;
  role: UserRole;
  assignedDepartmentId: number | null;
  linkedPersonId: number | null;
  status: 'pending' | 'accepted' | 'revoked' | 'expired' | string;
  expiresAt: string;
  acceptedAt: string | null;
  createdAt: string;
}

export interface SelfPortalData {
  organization: Organization | null;
  person: Person | null;
  stats: {
    totalDays: number;
    presentDays: number;
    lateDays: number;
    absentDays: number;
    rate: number;
  };
  records: Array<{
    id: number;
    date: string;
    clockInAt: string | null;
    clockOutAt: string | null;
    status: string;
    lateMinutes: number;
    earlyMinutes: number;
    workMinutes: number;
    notes: string | null;
    isOutOfZone: boolean;
  }>;
  requests: Array<{
    id: number;
    requestType: string;
    targetDate: string;
    endDate: string | null;
    reason: string;
    status: string;
    reviewNote: string | null;
    createdAt: string;
  }>;
}

export interface MobileHistoryItem {
  id: number;
  personId: number;
  fullName: string;
  personCode: string;
  departmentName: string | null;
  date: string;
  clockInAt: string | null;
  clockOutAt: string | null;
  status: string;
  lateMinutes: number;
}

export interface SecurityEventItem {
  id: number;
  organizationId: number | null;
  userId: number | null;
  eventType: string;
  severity: 'info' | 'warning' | 'high' | 'critical' | string;
  ipAddress: string | null;
  deviceInfo: string | null;
  message: string;
  metadata: string | null;
  createdAt: string;
  userEmail?: string | null;
}

export interface UserSessionItem {
  id: number;
  userId: number;
  organizationId: number | null;
  deviceLabel: string;
  ipAddress: string | null;
  mfaVerified: boolean;
  isRevoked: boolean;
  lastSeenAt: string;
  createdAt: string;
  userEmail?: string | null;
  userFullName?: string | null;
  userRole?: string | null;
}

export interface OtpChallengeSummary {
  id: number;
  actionKey: string;
  channel: string;
  targetMasked: string | null;
  deliveryStatus: string;
  attempts: number;
  maxAttempts: number;
  expiresAt: string;
  consumedAt: string | null;
  createdAt: string;
  userEmail?: string | null;
}

export interface ApprovalRequestItem {
  id: number;
  organizationId: number | null;
  actionKey: string;
  riskLevel: 'high' | 'critical' | string;
  requiresDualApproval: boolean;
  requestedByUserId: number;
  requesterEmail?: string | null;
  requesterName?: string | null;
  targetEntityType: string | null;
  targetEntityId: string | null;
  payloadJson: string | null;
  reason: string;
  status: 'pending' | 'partially_approved' | 'approved' | 'rejected' | 'executed' | string;
  firstApproverUserId: number | null;
  firstApproverEmail?: string | null;
  firstApprovedAt: string | null;
  secondApproverUserId: number | null;
  secondApproverEmail?: string | null;
  secondApprovedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PlatformSettings {
  id: number;
  platformName: string;
  platformTagline: string;
  maintenanceMode: boolean;
  maintenanceMessage: string | null;
  enforceMfaForSuperAdmin: boolean;
  enforceMfaForAdmins: boolean;
  otpRequiredForSensitiveActions: boolean;
  maxFailedLogins: number;
  lockoutMinutes: number;
  updatedAt: string;
}

export interface ProviderStatus {
  totp: boolean;
  whatsapp: boolean;
  sms: boolean;
  encryptionKeyConfigured: boolean;
}

export interface PlatformOverview {
  totalOrganizations: number;
  activeOrganizations: number;
  pendingOrganizations: number;
  suspendedOrganizations: number;
  totalUsers: number;
  mfaEnabledUsers: number;
  totalPeople: number;
  totalAttendanceLogs: number;
  openSecurityAlerts: number;
  pendingApprovals: number;
  activeSessions: number;
  settings: PlatformSettings;
  providers: ProviderStatus;
}

export interface PlatformOrgSummary extends Organization {
  peopleCount: number;
  userCount: number;
  todayScans: number;
}

export interface MfaStatus {
  mfaEnabled: boolean;
  phone: string | null;
  phoneVerified: boolean;
  recoveryCodesRemaining: number;
  providers: ProviderStatus;
  recentChallenges: OtpChallengeSummary[];
}

export interface MobileHomeData {
  date: string;
  roleLabel: string;
  isSchool: boolean;
  assignedScopeName: string;
  stats: {
    total: number;
    present: number;
    late: number;
    absent: number;
    incomplete: number;
    onLeave: number;
    rate: number;
  };
  absentList: Array<{
    id: number;
    fullName: string;
    personCode: string;
    personType: string;
    departmentName: string | null;
    classOrGrade: string | null;
    jobTitle: string | null;
    guardianPhone: string | null;
    phone: string | null;
  }>;
  lateList: Array<{
    id: number;
    fullName: string;
    personCode: string;
    lateMinutes: number;
    clockInAt: string | null;
    departmentName: string | null;
  }>;
  roster: Array<{
    id: number;
    fullName: string;
    personCode: string;
    personType: string;
    photoUrl: string | null;
    departmentName: string | null;
    classOrGrade: string | null;
    jobTitle: string | null;
    todayStatus: string;
    clockInAt: string | null;
    clockOutAt: string | null;
    lateMinutes: number;
  }>;
  pendingRequests: CorrectionRequestItem[];
  notifications: NotificationItem[];
}

export interface SocialProfile {
  id: number;
  userId: number;
  organizationId: number | null;
  displayName: string;
  avatarUrl: string | null;
  coverColor: string;
  bio: string | null;
  interests: string | null;
  isMinor: boolean;
  allowDirectMessages: boolean;
  showOnlineStatus: boolean;
  showReadReceipts: boolean;
  isPrivateProfile: boolean;
  notifyMessages: boolean;
  notifySocial: boolean;
  notifyAnnouncements: boolean;
  notifyEvents: boolean;
  lastActiveAt: string | null;
  updatedAt: string;
}

export interface CommunitySettings {
  id: number;
  organizationId: number;
  socialEnabled: boolean;
  allowStudentPosts: boolean;
  allowEmployeePosts: boolean;
  allowStudentDirectMessages: boolean;
  allowAdultToStudentDm: boolean;
  allowVoiceNotes: boolean;
  requirePostApproval: boolean;
  maxAttachmentMb: number;
  interOrgEnabled: boolean;
  guidelinesText: string;
}

export interface SocialMember {
  id: number;
  displayName: string;
  avatarUrl: string | null;
  role: UserRole;
  departmentId: number | null;
  departmentName: string | null;
  bio: string | null;
  interests: string | null;
  isMinor: boolean;
  allowDirectMessages: boolean;
  isOnline: boolean;
  isSelf: boolean;
  memberSince: string;
  email?: string;
}

export interface SocialGroup {
  id: number;
  organizationId: number;
  departmentId: number | null;
  name: string;
  groupType: string;
  description: string | null;
  iconColor: string;
  avatarUrl: string | null;
  isPrivate: boolean;
  requiresApproval: boolean;
  isDefault: boolean;
  memberCount: number;
  myRole: string | null;
  myStatus: string | null;
  conversationId: number | null;
  createdAt: string;
}

export interface SocialPost {
  id: number;
  organizationId: number;
  authorUserId: number;
  authorName: string;
  authorAvatar: string | null;
  authorRole: UserRole;
  groupId: number | null;
  groupName: string | null;
  groupColor: string | null;
  postType: 'post' | 'announcement' | 'news' | 'event' | 'educational' | 'staff_notice' | 'activity' | 'poll';
  title: string | null;
  content: string;
  mediaUrl: string | null;
  mediaType: 'none' | 'image' | 'video';
  pollOptions: Array<{ label: string; votes: number }>;
  myVoteIndex: number | null;
  isPinned: boolean;
  isApproved: boolean;
  eventDate: string | null;
  eventLocation: string | null;
  likesCount: number;
  commentsCount: number;
  sharesCount: number;
  myReaction: string | null;
  reactionBreakdown: Record<string, number>;
  isSaved: boolean;
  canDelete: boolean;
  canPin: boolean;
  createdAt: string;
}

export interface SocialComment {
  id: number;
  postId: number;
  authorUserId: number;
  authorName: string;
  authorAvatar: string | null;
  authorRole: UserRole;
  content: string;
  canDelete: boolean;
  createdAt: string;
}

export interface ConversationSummary {
  id: number;
  type: 'direct' | 'group' | 'class' | 'department' | 'announcement';
  title: string;
  avatarUrl: string | null;
  otherUserId: number | null;
  otherUserRole: UserRole | null;
  isOnline: boolean;
  groupId: number | null;
  isReadOnly: boolean;
  isMonitored: boolean;
  isMuted: boolean;
  participantCount: number;
  unreadCount: number;
  lastMessagePreview: string | null;
  lastMessageAt: string;
}

export interface ChatMessage {
  id: number;
  conversationId: number;
  senderUserId: number;
  senderName: string;
  senderAvatar: string | null;
  senderRole: UserRole;
  isMine: boolean;
  body: string;
  messageType: 'text' | 'image' | 'document' | 'voice' | 'system';
  isDeleted: boolean;
  replyTo: { id: number; senderName: string; body: string } | null;
  attachments: Array<{
    id: number;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    dataUrl: string;
  }>;
  reactions: Array<{ emoji: string; count: number; mine: boolean }>;
  status: 'delivered' | 'read' | 'received';
  createdAt: string;
}

export interface SocialEventItem {
  id: number;
  organizationId: number;
  groupId: number | null;
  title: string;
  description: string | null;
  eventDate: string;
  eventTime: string | null;
  location: string | null;
  category: string;
  createdAt: string;
}

export interface ContentReportItem {
  id: number;
  organizationId: number;
  reporterUserId: number;
  reporterName: string;
  targetType: string;
  targetId: number;
  reportedUserId: number | null;
  category: string;
  severity: 'low' | 'medium' | 'high' | 'critical' | string;
  description: string;
  status: 'open' | 'reviewing' | 'escalated' | 'resolved' | 'dismissed' | string;
  resolutionNote: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface ModerationActionItem {
  id: number;
  organizationId: number | null;
  moderatorName: string;
  actionType: string;
  targetType: string;
  targetId: string | null;
  reason: string;
  justification: string | null;
  createdAt: string;
}

