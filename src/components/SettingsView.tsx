import { useEffect, useState, type FormEvent } from 'react';
import { Trash2, Download, Bell, GraduationCap, UserPlus, Copy, Check, Ban } from 'lucide-react';
import type {
  AppUser,
  AuditLogItem,
  CategoryType,
  Department,
  Holiday,
  NotificationItem,
  Organization,
  OrganizationInvitation,
  Person,
  UserRole,
  WorkSchedule,
} from '../types.ts';
import { ROLE_LABELS } from '../types.ts';
import { authFetch } from '../lib/firebase.ts';
import {
  BUSINESS_INVITE_ROLES,
  canAssignRole,
  isManagerRole,
  isOrgAdminRole,
  isSchoolOrgType,
  SCHOOL_INVITE_ROLES,
} from '../lib/rbac.ts';
import { formatTimeShort, triggerDownload } from '../lib/exportUtils.ts';
import { Avatar } from './Avatar.tsx';
import { ConfirmDialog, type ToastTone } from './Toast.tsx';
import { CategoriesManager } from './CategoriesManager.tsx';
import { CampusMapPicker, type CampusGeofenceValue } from './CampusMapPicker.tsx';

export type SettingsTab = 'organization' | 'departments' | 'schedules' | 'notifications' | 'users' | 'audit';

interface SettingsViewProps {
  organization: Organization;
  organizations: Organization[];
  categoryTypes: CategoryType[];
  departments: Department[];
  schedules: WorkSchedule[];
  holidays: Holiday[];
  notifications: NotificationItem[];
  people?: Person[];
  currentUser: AppUser;
  activeTab?: SettingsTab;
  onTabChange?: (tab: SettingsTab) => void;
  onRefresh: () => void;
  onSelectOrg: (orgId: number) => void;
  onToast?: (title: string, message?: string, tone?: ToastTone) => void;
}

const TAB_TITLES: Record<SettingsTab, { title: string; subtitle: string }> = {
  organization: {
    title: 'Settings',
    subtitle: 'Organization branding, logos, session controls, and multi-site management',
  },
  departments: {
    title: 'Categories, Departments & Groups',
    subtitle: 'Add, modify, or remove departments, classes, groups, and custom category types',
  },
  schedules: {
    title: 'Work Schedules',
    subtitle: 'Configure shift hours, late grace periods, duplicate cooldowns, and public holidays',
  },
  notifications: {
    title: 'Notifications',
    subtitle: 'Manage arrival, late, absence, and missing clock-out alert preferences',
  },
  users: {
    title: 'User Management',
    subtitle: 'Assign role-based permissions and class or department access scopes',
  },
  audit: {
    title: 'Audit & Backup',
    subtitle: 'Review system activity logs and export full organization backup snapshots',
  },
};

export function SettingsView({
  organization,
  organizations,
  categoryTypes,
  departments,
  schedules,
  holidays,
  notifications,
  people = [],
  currentUser,
  activeTab,
  onTabChange,
  onRefresh,
  onSelectOrg,
  onToast,
}: SettingsViewProps) {
  const [internalTab, setInternalTab] = useState<SettingsTab>(activeTab ?? 'organization');
  const tab = activeTab ?? internalTab;
  const setTab = (next: SettingsTab) => {
    setInternalTab(next);
    onTabChange?.(next);
  };

  // Organization form
  const [orgName, setOrgName] = useState(organization.name);
  const [orgTagline, setOrgTagline] = useState(organization.tagline ?? '');
  const [orgLogoUrl, setOrgLogoUrl] = useState(organization.logoUrl ?? '');
  const [orgSignatureUrl, setOrgSignatureUrl] = useState(organization.authorizedSignatureUrl ?? '');
  const [orgPhone, setOrgPhone] = useState(organization.phone ?? '');
  const [orgEmail, setOrgEmail] = useState(organization.email ?? '');
  const [orgWebsite, setOrgWebsite] = useState(organization.website ?? '');
  const [orgAddress, setOrgAddress] = useState(organization.address ?? '');
  const [orgMission, setOrgMission] = useState(organization.missionStatement ?? '');
  const [orgCoreValues, setOrgCoreValues] = useState(
    organization.coreValues ?? 'Trust · Integrity · Care · Excellence',
  );
  const [orgColor, setOrgColor] = useState(organization.primaryColor);
  const [orgTemplate, setOrgTemplate] = useState(organization.idCardTemplate);
  const [timeoutMin, setTimeoutMin] = useState(organization.sessionTimeoutMinutes);
  const [notifyArrival, setNotifyArrival] = useState(organization.notifyArrival);
  const [notifyDeparture, setNotifyDeparture] = useState(organization.notifyDeparture);
  const [notifyLate, setNotifyLate] = useState(organization.notifyLate);
  const [notifyAbsence, setNotifyAbsence] = useState(organization.notifyAbsence);
  const [notifyMissing, setNotifyMissing] = useState(organization.notifyMissingCheckout);
  const [geofence, setGeofence] = useState<CampusGeofenceValue>({
    campusLat: organization.campusLat ?? '',
    campusLng: organization.campusLng ?? '',
    campusPlaceLabel: organization.campusPlaceLabel ?? '',
    geofenceEnabled: Boolean(organization.geofenceEnabled),
    geofenceRadiusMeters: organization.geofenceRadiusMeters ?? 250,
  });

  // Create new organization (Super Admin)
  const [newOrgName, setNewOrgName] = useState('');
  const [newOrgCode, setNewOrgCode] = useState('');
  const [newOrgType, setNewOrgType] = useState<'school' | 'college' | 'business' | 'organization'>('business');

  // Schedule form
  const [schedName, setSchedName] = useState('');
  const [schedStart, setSchedStart] = useState('08:00');
  const [schedEnd, setSchedEnd] = useState('16:30');
  const [schedGrace, setSchedGrace] = useState(15);
  const [schedEarly, setSchedEarly] = useState(15);
  const [schedCooldown, setSchedCooldown] = useState(5);

  // Holiday form
  const [holName, setHolName] = useState('');
  const [holDate, setHolDate] = useState('');

  // Users, invitations & audit logs
  const [usersList, setUsersList] = useState<AppUser[]>([]);
  const [invitations, setInvitations] = useState<OrganizationInvitation[]>([]);
  const [auditList, setAuditList] = useState<AuditLogItem[]>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<UserRole>(
    isSchoolOrgType(organization.type) ? 'teacher' : 'employee',
  );
  const [inviteDeptId, setInviteDeptId] = useState('');
  const [invitePersonId, setInvitePersonId] = useState('');
  const [lastInviteUrl, setLastInviteUrl] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [sendingInvite, setSendingInvite] = useState(false);

  // Delete confirm dialog state
  const [confirmDelete, setConfirmDelete] = useState<{
    kind: 'department' | 'schedule' | 'holiday';
    id: number;
    name: string;
  } | null>(null);

  useEffect(() => {
    setOrgName(organization.name);
    setOrgTagline(organization.tagline ?? '');
    setOrgLogoUrl(organization.logoUrl ?? '');
    setOrgSignatureUrl(organization.authorizedSignatureUrl ?? '');
    setOrgPhone(organization.phone ?? '');
    setOrgEmail(organization.email ?? '');
    setOrgWebsite(organization.website ?? '');
    setOrgAddress(organization.address ?? '');
    setOrgMission(organization.missionStatement ?? '');
    setOrgCoreValues(organization.coreValues ?? 'Trust · Integrity · Care · Excellence');
    setOrgColor(organization.primaryColor);
    setOrgTemplate(organization.idCardTemplate);
    setTimeoutMin(organization.sessionTimeoutMinutes);
    setNotifyArrival(organization.notifyArrival);
    setNotifyDeparture(organization.notifyDeparture);
    setNotifyLate(organization.notifyLate);
    setNotifyAbsence(organization.notifyAbsence);
    setNotifyMissing(organization.notifyMissingCheckout);
    setGeofence({
      campusLat: organization.campusLat ?? '',
      campusLng: organization.campusLng ?? '',
      campusPlaceLabel: organization.campusPlaceLabel ?? '',
      geofenceEnabled: Boolean(organization.geofenceEnabled),
      geofenceRadiusMeters: organization.geofenceRadiusMeters ?? 250,
    });
  }, [organization]);

  const canAdmin = isOrgAdminRole(currentUser.role);
  const canManageCategories = isManagerRole(currentUser.role);
  const isSchool = isSchoolOrgType(organization.type);
  const assignableRoles = (isSchool ? SCHOOL_INVITE_ROLES : BUSINESS_INVITE_ROLES).filter((r) =>
    canAssignRole(currentUser.role, r),
  );
  const allAssignableRoles = (Object.keys(ROLE_LABELS) as UserRole[]).filter((r) =>
    canAssignRole(currentUser.role, r),
  );

  const loadInvitations = () => {
    authFetch(`/api/invitations?orgId=${organization.id}`)
      .then((r) => (r.ok ? r.json() : { invitations: [] }))
      .then((d) => setInvitations(d.invitations ?? []))
      .catch(() => {});
  };

  useEffect(() => {
    if (tab === 'users' && canManageCategories) {
      authFetch(`/api/users?orgId=${organization.id}`)
        .then((r) => (r.ok ? r.json() : { users: [] }))
        .then((d) => setUsersList(d.users ?? []));
      loadInvitations();
    }
    if (tab === 'audit' && canManageCategories) {
      authFetch(`/api/audit-logs?orgId=${organization.id}`)
        .then((r) => (r.ok ? r.json() : { logs: [] }))
        .then((d) => setAuditList(d.logs ?? []));
    }
  }, [tab, organization.id, canManageCategories]);

  const handleLogoUpload = (file: File) => {
    if (file.size > 500000) {
      onToast?.('File too large', 'Logo image must be under 500 KB.', 'warning');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setOrgLogoUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSignatureUpload = (file: File) => {
    if (file.size > 300000) {
      onToast?.('File too large', 'Authorized signature image must be under 300 KB.', 'warning');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setOrgSignatureUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const saveOrgSettings = async () => {
    const res = await authFetch(`/api/organizations/${organization.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        name: orgName,
        tagline: orgTagline,
        logoUrl: orgLogoUrl || null,
        authorizedSignatureUrl: orgSignatureUrl || null,
        phone: orgPhone || null,
        email: orgEmail || null,
        website: orgWebsite || null,
        address: orgAddress || null,
        missionStatement: orgMission || null,
        coreValues: orgCoreValues || null,
        primaryColor: orgColor,
        idCardTemplate: orgTemplate,
        sessionTimeoutMinutes: Number(timeoutMin),
        notifyArrival,
        notifyDeparture,
        notifyLate,
        notifyAbsence,
        notifyMissingCheckout: notifyMissing,
        campusLat: geofence.campusLat.trim() || null,
        campusLng: geofence.campusLng.trim() || null,
        campusPlaceLabel: geofence.campusPlaceLabel.trim() || null,
        geofenceEnabled: geofence.geofenceEnabled,
        geofenceRadiusMeters: geofence.geofenceRadiusMeters,
      }),
    });
    if (res.ok) {
      onToast?.('Settings saved', 'Organization branding, card, and campus geofence settings updated.', 'success');
      onRefresh();
    } else {
      const errData = await res.json().catch(() => ({}));
      onToast?.('Save failed', errData.error || 'Could not update organization settings.', 'error');
    }
  };

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/organizations', {
      method: 'POST',
      body: JSON.stringify({ name: newOrgName, code: newOrgCode, type: newOrgType }),
    });
    if (res.ok) {
      const data = await res.json();
      setNewOrgName('');
      setNewOrgCode('');
      onToast?.('Organization created', `${data.organization.name} is now active.`, 'success');
      onRefresh();
      onSelectOrg(data.organization.id);
    }
  };

  const handleAddSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/schedules', {
      method: 'POST',
      body: JSON.stringify({
        organizationId: organization.id,
        name: schedName,
        startTime: schedStart,
        endTime: schedEnd,
        graceMinutes: Number(schedGrace),
        earlyDepartureMinutes: Number(schedEarly),
        duplicateCooldownMinutes: Number(schedCooldown),
        isDefault: false,
      }),
    });
    if (res.ok) {
      setSchedName('');
      onToast?.('Schedule created', 'New shift rule added.', 'success');
      onRefresh();
    }
  };

  const handleAddHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/holidays', {
      method: 'POST',
      body: JSON.stringify({ organizationId: organization.id, name: holName, date: holDate }),
    });
    if (res.ok) {
      setHolName('');
      setHolDate('');
      onToast?.('Holiday added', 'Closeout will skip this date automatically.', 'success');
      onRefresh();
    }
  };

  const executeConfirmedDelete = async () => {
    if (!confirmDelete) return;
    const { kind, id, name } = confirmDelete;
    setConfirmDelete(null);
    const endpoint =
      kind === 'department'
        ? `/api/departments/${id}?orgId=${organization.id}`
        : kind === 'schedule'
          ? `/api/schedules/${id}?orgId=${organization.id}`
          : `/api/holidays/${id}?orgId=${organization.id}`;
    const res = await authFetch(endpoint, { method: 'DELETE' });
    if (res.ok) {
      onToast?.('Removed', `${name} has been deleted.`, 'info');
      onRefresh();
    }
  };

  const handleBackup = async () => {
    const res = await authFetch(`/api/backup?orgId=${organization.id}`);
    if (res.ok) {
      const json = await res.json();
      triggerDownload(
        new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' }),
        `sams-backup-${organization.code}-${new Date().toISOString().slice(0, 10)}.json`,
      );
      onToast?.('Backup exported', 'Snapshot saved as JSON.', 'success');
    }
  };

  const handleMarkNotificationsRead = async () => {
    await authFetch('/api/notifications/mark-read', {
      method: 'POST',
      body: JSON.stringify({ organizationId: organization.id }),
    });
    onToast?.('All caught up', 'Notifications marked as read.', 'info');
    onRefresh();
  };

  const updateUserRole = async (id: number, role: UserRole) => {
    const res = await authFetch(`/api/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
    if (res.ok) {
      setUsersList((prev) => prev.map((u) => (u.id === id ? { ...u, role } : u)));
      onToast?.('Role updated', ROLE_LABELS[role], 'success');
    }
  };

  const updateUserDepartment = async (id: number, assignedDepartmentId: number | null) => {
    const res = await authFetch(`/api/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ assignedDepartmentId }),
    });
    if (res.ok) {
      setUsersList((prev) => prev.map((u) => (u.id === id ? { ...u, assignedDepartmentId } : u)));
      onToast?.('Scope updated', 'Assigned class/department saved.', 'success');
    }
  };

  const updateUserLinkedPerson = async (id: number, linkedPersonId: number | null) => {
    const res = await authFetch(`/api/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ linkedPersonId }),
    });
    if (res.ok) {
      setUsersList((prev) => prev.map((u) => (u.id === id ? { ...u, linkedPersonId } : u)));
      onToast?.('Profile linked', 'Self-service QR badge & history connected.', 'success');
    }
  };

  const handleCreateInvitation = async (e: FormEvent) => {
    e.preventDefault();
    setSendingInvite(true);
    setLastInviteUrl(null);
    try {
      const res = await authFetch('/api/invitations', {
        method: 'POST',
        body: JSON.stringify({
          organizationId: organization.id,
          email: inviteEmail.trim(),
          fullName: inviteName.trim() || null,
          role: inviteRole,
          assignedDepartmentId: inviteDeptId ? Number(inviteDeptId) : null,
          linkedPersonId: invitePersonId ? Number(invitePersonId) : null,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        onToast?.('Invitation failed', d.error, 'error');
        return;
      }
      setLastInviteUrl(d.inviteUrl ?? null);
      setInviteEmail('');
      setInviteName('');
      setInviteDeptId('');
      setInvitePersonId('');
      loadInvitations();
      onToast?.('Invitation created', 'Copy and share the one-time invite link securely.', 'success');
    } finally {
      setSendingInvite(false);
    }
  };

  const handleRevokeInvitation = async (id: number) => {
    const res = await authFetch(`/api/invitations/${id}/revoke?orgId=${organization.id}`, {
      method: 'POST',
    });
    if (res.ok) {
      setInvitations((prev) => prev.map((i) => (i.id === id ? { ...i, status: 'revoked' } : i)));
      onToast?.('Invitation revoked', 'The link can no longer be accepted.', 'info');
    }
  };

  const meta = TAB_TITLES[tab];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#101828] dark:text-white">
          {meta.title}
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">{meta.subtitle}</p>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap gap-1 p-1 rounded-xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] w-fit">
        {([
          ['organization', 'Organization'],
          ['departments', 'Categories & Groups'],
          ['schedules', 'Schedules & Holidays'],
          ['notifications', 'Notifications'],
          ['users', 'Users & Roles'],
          ['audit', 'Audit & Backup'],
        ] as Array<[SettingsTab, string]>).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              tab === id
                ? 'bg-[#356DF3] text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-[#101828] dark:hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Organization Tab */}
      {tab === 'organization' && (
        <div className="grid lg:grid-cols-12 gap-6">
          {(organization.isFreeSchool || isSchool) && (
            <div className="lg:col-span-12 rounded-2xl border border-[#16A36A]/30 bg-[#16A36A]/10 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <GraduationCap className="h-5 w-5 text-[#16A36A] shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-bold text-[#101828] dark:text-white">
                    Free School · Unlimited Students & Teachers
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                    No monthly fees, no per-student charges, no ads — unlimited attendance tracking, ID cards, QR codes, reports, and school social communities.
                  </p>
                </div>
              </div>
              <span className="px-3 py-1 rounded-full bg-[#16A36A] text-white text-[11px] font-bold shrink-0 w-fit">
                $0 Forever
              </span>
            </div>
          )}
          <div className="lg:col-span-7 rounded-2xl border border-slate-200/90 dark:border-[#223047] bg-white dark:bg-[#101828] p-6 space-y-5">
            <h2 className="font-display text-base font-bold text-[#101828] dark:text-white">Organization Branding</h2>
            <div className="flex items-center gap-4">
              {orgLogoUrl ? (
                <img
                  src={orgLogoUrl}
                  alt={orgName}
                  className="h-16 w-16 rounded-2xl border border-slate-200 dark:border-[#223047] bg-white object-contain p-1.5 shrink-0"
                />
              ) : (
                <div className="h-16 w-16 rounded-2xl border border-dashed border-slate-300 dark:border-[#223047] flex items-center justify-center text-xs font-mono text-slate-400 shrink-0">
                  LOGO
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2.5">
                {canAdmin && (
                  <>
                    <label className="px-3.5 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-[#223047] hover:bg-slate-50 dark:hover:bg-[#172133] cursor-pointer transition-colors">
                      Upload Logo
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleLogoUpload(f);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    {orgLogoUrl && (
                      <button type="button" onClick={() => setOrgLogoUrl('')} className="text-xs font-medium text-[#E5484D] hover:underline">
                        Remove
                      </button>
                    )}
                  </>
                )}
                <p className="w-full text-xs text-slate-500">Shown in sidebar navigation, printable ID cards, and PDF exports (max 500 KB).</p>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-500 mb-1">Organization Name</label>
                <input value={orgName} onChange={(e) => setOrgName(e.target.value)} disabled={!canAdmin} className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]" />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-500 mb-1">Tagline</label>
                <input value={orgTagline} onChange={(e) => setOrgTagline(e.target.value)} disabled={!canAdmin} className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">Brand Accent Color</label>
                <input type="color" value={orgColor} onChange={(e) => setOrgColor(e.target.value)} disabled={!canAdmin} className="w-full h-11 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] px-1 cursor-pointer" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">Default ID Card Blueprint</label>
                <select value={orgTemplate} onChange={(e) => setOrgTemplate(e.target.value)} disabled={!canAdmin} className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]">
                  <option value="split-wave">Split Wave (Vertical)</option>
                  <option value="centered-crest">Centered Crest (Vertical)</option>
                  <option value="minimal-wave">Minimal Wave (Vertical)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">Phone Number (ID Card Back)</label>
                <input value={orgPhone} onChange={(e) => setOrgPhone(e.target.value)} disabled={!canAdmin} placeholder="+1 555 123 4567" className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">Email Address (ID Card Back)</label>
                <input type="email" value={orgEmail} onChange={(e) => setOrgEmail(e.target.value)} disabled={!canAdmin} placeholder="info@organization.org" className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">Website URL (ID Card Back)</label>
                <input value={orgWebsite} onChange={(e) => setOrgWebsite(e.target.value)} disabled={!canAdmin} placeholder="www.organization.org" className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">Session Timeout (minutes)</label>
                <input type="number" min={5} max={480} value={timeoutMin} onChange={(e) => setTimeoutMin(Number(e.target.value))} disabled={!canAdmin} className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] tabular-nums" />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-500 mb-1">Physical Address (ID Card Back)</label>
                <input value={orgAddress} onChange={(e) => setOrgAddress(e.target.value)} disabled={!canAdmin} placeholder="Street, City, Country" className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]" />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-500 mb-1">Mission Statement (ID Card Back)</label>
                <textarea rows={2} value={orgMission} onChange={(e) => setOrgMission(e.target.value)} disabled={!canAdmin} placeholder="Short mission statement displayed on card backs" className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] resize-none" />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-500 mb-1">Core Values Strip (3–4 items separated by ·)</label>
                <input value={orgCoreValues} onChange={(e) => setOrgCoreValues(e.target.value)} disabled={!canAdmin} placeholder="Trust · Integrity · Care · Excellence" className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]" />
              </div>

              <div className="sm:col-span-2 pt-2 border-t border-slate-100 dark:border-[#1f2c42]">
                <label className="block text-xs font-semibold text-slate-500 mb-2">Authorized Signature (ID Card Front)</label>
                <div className="flex flex-wrap items-center gap-4">
                  {orgSignatureUrl ? (
                    <div className="h-14 w-40 rounded-xl border border-slate-200 dark:border-[#223047] bg-white px-2 flex items-center justify-center">
                      <img src={orgSignatureUrl} alt="Authorized signature" className="max-h-11 max-w-full object-contain" />
                    </div>
                  ) : (
                    <div className="h-14 w-40 rounded-xl border border-dashed border-slate-300 dark:border-[#223047] flex items-center justify-center text-[11px] font-mono text-slate-400">
                      NO SIGNATURE
                    </div>
                  )}
                  {canAdmin && (
                    <div className="flex flex-wrap items-center gap-2.5">
                      <label className="px-3.5 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-[#223047] hover:bg-slate-50 dark:hover:bg-[#172133] cursor-pointer transition-colors">
                        Upload Signature
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleSignatureUpload(f);
                            e.target.value = '';
                          }}
                        />
                      </label>
                      {orgSignatureUrl && (
                        <button type="button" onClick={() => setOrgSignatureUrl('')} className="text-xs font-medium text-[#E5484D] hover:underline">
                          Remove
                        </button>
                      )}
                      <p className="w-full text-[11px] text-slate-500">Transparent PNG recommended (max 300 KB).</p>
                    </div>
                  )}
                </div>
              </div>
            </div>
            {canAdmin && (
              <button onClick={() => void saveOrgSettings()} className="px-5 py-2.5 rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white text-sm font-semibold shadow-sm shadow-[#356DF3]/25 transition-colors">
                Save Organization Settings
              </button>
            )}
          </div>

          <div className="lg:col-span-5 space-y-4">
            <div className="rounded-2xl border border-slate-200/90 dark:border-[#223047] bg-white dark:bg-[#101828] p-5 space-y-3">
              <h2 className="font-display text-base font-bold text-[#101828] dark:text-white">Schools & Workplaces</h2>
              {organizations.map((o) => (
                <button
                  key={o.id}
                  onClick={() => onSelectOrg(o.id)}
                  className={`w-full text-left px-4 py-3 rounded-xl border transition-all flex items-center justify-between ${
                    o.id === organization.id
                      ? 'border-[#356DF3] bg-[#356DF3]/[0.06] dark:bg-[#356DF3]/15'
                      : 'border-slate-200 dark:border-[#223047] hover:bg-[#F5F7FB] dark:hover:bg-[#172133]'
                  }`}
                >
                  <div>
                    <p className="text-sm font-semibold text-[#101828] dark:text-white">{o.name}</p>
                    <p className="text-xs text-slate-500 capitalize">
                      {o.type} · {o.code}
                    </p>
                  </div>
                  {o.id === organization.id && <span className="text-xs font-semibold text-[#356DF3]">Active</span>}
                </button>
              ))}
            </div>

            {currentUser.role === 'super_admin' && (
              <form onSubmit={handleCreateOrg} className="rounded-2xl border border-slate-200/90 dark:border-[#223047] bg-white dark:bg-[#101828] p-5 space-y-3">
                <h2 className="font-display text-sm font-bold text-[#101828] dark:text-white">Add New Organization</h2>
                <input required placeholder="School or company name" value={newOrgName} onChange={(e) => setNewOrgName(e.target.value)} className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]" />
                <div className="grid grid-cols-2 gap-2">
                  <input required maxLength={8} placeholder="Code (e.g. BHS)" value={newOrgCode} onChange={(e) => setNewOrgCode(e.target.value)} className="px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] uppercase" />
                  <select value={newOrgType} onChange={(e) => setNewOrgType(e.target.value as typeof newOrgType)} className="px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]">
                    <option value="school">School</option>
                    <option value="college">College</option>
                    <option value="business">Business</option>
                    <option value="organization">Organization</option>
                  </select>
                </div>
                <button type="submit" className="w-full py-2.5 rounded-xl bg-[#101828] dark:bg-[#356DF3] text-white text-sm font-semibold">
                  Create Organization
                </button>
              </form>
            )}
          </div>

          <div className="lg:col-span-12 space-y-4">
            <CampusMapPicker
              value={geofence}
              onChange={setGeofence}
              disabled={!canAdmin}
              onLocateError={(msg) => onToast?.('Location unavailable', msg, 'warning')}
            />
            {canAdmin && (
              <div className="flex justify-end">
                <button
                  onClick={() => void saveOrgSettings()}
                  className="px-5 py-2.5 rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white text-sm font-semibold shadow-sm shadow-[#356DF3]/25 transition-colors"
                >
                  Save Campus Location & Settings
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Flexible Categories, Departments, Classes & Groups */}
      {tab === 'departments' && (
        <CategoriesManager
          orgId={organization.id}
          categoryTypes={categoryTypes}
          departments={departments}
          canManage={canManageCategories}
          onRefresh={onRefresh}
          onToast={onToast}
        />
      )}

      {/* Schedules & Holidays */}
      {tab === 'schedules' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 rounded-2xl border border-slate-200/90 dark:border-[#223047] bg-white dark:bg-[#101828] p-5 sm:p-6 space-y-4">
            <h2 className="font-display text-base font-bold text-[#101828] dark:text-white">Shifts & Attendance Rules</h2>
            <div className="divide-y divide-slate-100 dark:divide-[#1f2c42]">
              {schedules.map((s) => (
                <div key={s.id} className="py-3.5 flex items-center justify-between gap-4">
                  <div>
                    <p className="font-semibold text-sm text-[#101828] dark:text-slate-100">
                      {s.name} {s.isDefault && <span className="text-xs font-medium text-[#356DF3]">· Default</span>}
                    </p>
                    <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                      {s.startTime}–{s.endTime} · Grace {s.graceMinutes}m · Early {s.earlyDepartureMinutes}m · Cooldown {s.duplicateCooldownMinutes}m
                    </p>
                  </div>
                  {canAdmin && !s.isDefault && (
                    <button onClick={() => setConfirmDelete({ kind: 'schedule', id: s.id, name: s.name })} className="text-slate-400 hover:text-[#E5484D]">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
            {canAdmin && (
              <form onSubmit={handleAddSchedule} className="pt-4 border-t border-slate-100 dark:border-[#1f2c42] grid sm:grid-cols-3 gap-3">
                <input required placeholder="Shift name" value={schedName} onChange={(e) => setSchedName(e.target.value)} className="sm:col-span-3 px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]" />
                <div>
                  <label className="text-xs text-slate-500">Start</label>
                  <input type="time" value={schedStart} onChange={(e) => setSchedStart(e.target.value)} className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]" />
                </div>
                <div>
                  <label className="text-xs text-slate-500">End</label>
                  <input type="time" value={schedEnd} onChange={(e) => setSchedEnd(e.target.value)} className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]" />
                </div>
                <div>
                  <label className="text-xs text-slate-500">Grace (min)</label>
                  <input type="number" value={schedGrace} onChange={(e) => setSchedGrace(Number(e.target.value))} className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]" />
                </div>
                <div>
                  <label className="text-xs text-slate-500">Early Exit (min)</label>
                  <input type="number" value={schedEarly} onChange={(e) => setSchedEarly(Number(e.target.value))} className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]" />
                </div>
                <div>
                  <label className="text-xs text-slate-500">Dup Cooldown (min)</label>
                  <input type="number" value={schedCooldown} onChange={(e) => setSchedCooldown(Number(e.target.value))} className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]" />
                </div>
                <div className="flex items-end">
                  <button type="submit" className="w-full py-2.5 rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white text-sm font-semibold">
                    Add Shift
                  </button>
                </div>
              </form>
            )}
          </div>

          <div className="lg:col-span-5 rounded-2xl border border-slate-200/90 dark:border-[#223047] bg-white dark:bg-[#101828] p-5 space-y-4 h-fit">
            <h2 className="font-display text-base font-bold text-[#101828] dark:text-white">Public Holidays</h2>
            <div className="divide-y divide-slate-100 dark:divide-[#1f2c42]">
              {holidays.map((h) => (
                <div key={h.id} className="py-2.5 flex items-center justify-between text-sm">
                  <div>
                    <p className="font-semibold text-[#101828] dark:text-slate-100">{h.name}</p>
                    <p className="font-mono text-xs text-slate-500">{h.date}</p>
                  </div>
                  {canAdmin && (
                    <button onClick={() => setConfirmDelete({ kind: 'holiday', id: h.id, name: h.name })} className="text-slate-400 hover:text-[#E5484D]">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
            {canAdmin && (
              <form onSubmit={handleAddHoliday} className="pt-3 border-t border-slate-100 dark:border-[#1f2c42] space-y-2.5">
                <input required placeholder="Holiday name" value={holName} onChange={(e) => setHolName(e.target.value)} className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]" />
                <input required type="date" value={holDate} onChange={(e) => setHolDate(e.target.value)} className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]" />
                <button type="submit" className="w-full py-2.5 rounded-xl bg-[#101828] dark:bg-[#356DF3] text-white text-sm font-semibold">
                  Add Holiday
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Notifications Tab */}
      {tab === 'notifications' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 rounded-2xl border border-slate-200/90 dark:border-[#223047] bg-white dark:bg-[#101828] p-5 sm:p-6 space-y-4 h-fit">
            <h2 className="font-display text-base font-bold text-[#101828] dark:text-white">Alert Rules</h2>
            {[
              ['Notify on arrival / clock-in', notifyArrival, setNotifyArrival],
              ['Notify on departure / clock-out', notifyDeparture, setNotifyDeparture],
              ['Alert on late arrivals', notifyLate, setNotifyLate],
              ['Flag unexplained absences', notifyAbsence, setNotifyAbsence],
              ['Flag missing clock-out records', notifyMissing, setNotifyMissing],
            ].map(([label, val, setter]) => (
              <label key={label as string} className="flex items-center justify-between gap-3 text-sm cursor-pointer">
                <span className="text-slate-700 dark:text-slate-300">{label as string}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={val as boolean}
                  disabled={!canAdmin}
                  onClick={() => (setter as (v: boolean) => void)(!(val as boolean))}
                  className={`relative h-6 w-11 rounded-full transition-colors shrink-0 disabled:opacity-50 ${
                    val ? 'bg-[#356DF3]' : 'bg-slate-200 dark:bg-[#223047]'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                      val ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </label>
            ))}
            {canAdmin && (
              <button onClick={() => void saveOrgSettings()} className="w-full py-2.5 rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white text-sm font-semibold">
                Save Alert Preferences
              </button>
            )}
          </div>

          <div className="lg:col-span-7 rounded-2xl border border-slate-200/90 dark:border-[#223047] bg-white dark:bg-[#101828] p-5 sm:p-6 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[#101828] dark:text-white">Dispatched Alerts</h2>
              <button onClick={() => void handleMarkNotificationsRead()} className="text-xs font-semibold text-[#356DF3] hover:underline">
                Mark all read
              </button>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-[#1f2c42]">
              {notifications.length === 0 ? (
                <div className="py-10 text-center text-slate-500">
                  <Bell className="h-6 w-6 mx-auto mb-2 opacity-40" />
                  <p className="text-sm">No notifications triggered yet.</p>
                </div>
              ) : (
                notifications.map((n) => (
                  <div key={n.id} className={`py-3.5 ${n.isRead ? 'opacity-65' : ''}`}>
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="text-sm font-semibold text-[#101828] dark:text-slate-100">{n.title}</p>
                      <span className="font-mono text-xs text-slate-500 tabular-nums">{formatTimeShort(n.createdAt)}</span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{n.message}</p>
                    {n.recipientLabel && <p className="text-[11px] text-slate-500 mt-1">Recipient: {n.recipientLabel}</p>}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Users & Roles + Team Invitations */}
      {tab === 'users' && (
        <div className="space-y-6">
          {!canManageCategories ? (
            <div className="rounded-2xl border border-slate-200/90 dark:border-[#223047] bg-white dark:bg-[#101828] p-10 text-sm text-slate-500 text-center">
              Only Administrators, Owners, HR Managers, and Super Admins can manage user permissions and invitations.
            </div>
          ) : (
            <>
              {/* Invite Team Members */}
              <form
                onSubmit={handleCreateInvitation}
                className="rounded-2xl border border-slate-200/90 dark:border-[#223047] bg-white dark:bg-[#101828] p-5 sm:p-6 space-y-4"
              >
                <div className="flex items-center gap-2">
                  <UserPlus className="h-4.5 w-4.5 text-[#356DF3]" />
                  <div>
                    <h2 className="font-display text-base font-bold text-[#101828] dark:text-white">
                      Invite Team Members
                    </h2>
                    <p className="text-xs text-slate-500">
                      Generate a secure, email-bound one-time invitation link for {organization.name}.
                    </p>
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <input
                    required
                    type="email"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="Email address"
                    className="px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
                  />
                  <input
                    value={inviteName}
                    onChange={(e) => setInviteName(e.target.value)}
                    placeholder="Full name (optional)"
                    className="px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
                  />
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value as UserRole)}
                    className="px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
                  >
                    {(assignableRoles.length > 0 ? assignableRoles : allAssignableRoles).map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABELS[r]}
                      </option>
                    ))}
                  </select>
                  <select
                    value={inviteDeptId}
                    onChange={(e) => setInviteDeptId(e.target.value)}
                    className="px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
                  >
                    <option value="">All Classes / Departments</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={invitePersonId}
                    onChange={(e) => setInvitePersonId(e.target.value)}
                    className="px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
                  >
                    <option value="">Link to directory profile (optional)</option>
                    {people.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.fullName} ({p.personCode})
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    disabled={sendingInvite}
                    className="px-4 py-2.5 rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white text-sm font-semibold disabled:opacity-60"
                  >
                    {sendingInvite ? 'Creating...' : 'Create Invite Link'}
                  </button>
                </div>

                {lastInviteUrl && (
                  <div className="rounded-xl border border-[#16A36A]/30 bg-[#16A36A]/10 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="min-w-0">
                      <p className="text-[11px] font-bold text-[#16A36A]">
                        One-time invitation link (shown once)
                      </p>
                      <p className="text-xs font-mono text-[#101828] dark:text-white truncate">
                        {lastInviteUrl}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(lastInviteUrl);
                        setCopiedInvite(true);
                        setTimeout(() => setCopiedInvite(false), 2000);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#16A36A] text-white text-xs font-semibold shrink-0"
                    >
                      {copiedInvite ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      {copiedInvite ? 'Copied' : 'Copy Link'}
                    </button>
                  </div>
                )}

                {invitations.length > 0 && (
                  <div className="pt-3 border-t border-slate-100 dark:border-[#1f2c42] space-y-2">
                    <p className="text-xs font-semibold text-slate-500">Sent Invitations</p>
                    <div className="divide-y divide-slate-100 dark:divide-[#1f2c42] max-h-56 overflow-y-auto">
                      {invitations.map((inv) => (
                        <div key={inv.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                          <div className="min-w-0">
                            <p className="font-semibold text-[#101828] dark:text-white truncate">
                              {inv.email}{' '}
                              <span className="font-normal text-slate-500">· {ROLE_LABELS[inv.role]}</span>
                            </p>
                            <p className="text-[11px] text-slate-400">
                              Expires {new Date(inv.expiresAt).toLocaleDateString()}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                inv.status === 'accepted'
                                  ? 'bg-[#16A36A]/15 text-[#16A36A]'
                                  : inv.status === 'pending'
                                    ? 'bg-[#356DF3]/10 text-[#356DF3] dark:text-[#22C7E8]'
                                    : 'bg-slate-200 dark:bg-[#172133] text-slate-500'
                              }`}
                            >
                              {inv.status}
                            </span>
                            {inv.status === 'pending' && (
                              <button
                                type="button"
                                onClick={() => void handleRevokeInvitation(inv.id)}
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#E5484D] hover:underline"
                              >
                                <Ban className="h-3 w-3" />
                                Revoke
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </form>

              {/* Active Users Table */}
              <div className="rounded-2xl border border-slate-200/90 dark:border-[#223047] bg-white dark:bg-[#101828] overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-slate-100 dark:border-[#1f2c42] text-left text-xs font-semibold text-slate-500">
                        <th className="py-3.5 px-5">User</th>
                        <th className="py-3.5 px-4">Email</th>
                        <th className="py-3.5 px-4">Assigned Role</th>
                        <th className="py-3.5 px-4">Assigned Class / Dept</th>
                        <th className="py-3.5 px-4">Linked Profile</th>
                        <th className="py-3.5 px-5">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-[#1f2c42]">
                      {usersList.map((u) => {
                        const canEditRole =
                          canAdmin &&
                          u.id !== currentUser.id &&
                          (currentUser.role === 'super_admin' || canAssignRole(currentUser.role, u.role));
                        return (
                          <tr key={u.id} className="hover:bg-[#F5F7FB] dark:hover:bg-[#172133]/65">
                            <td className="py-3 px-5">
                              <div className="flex items-center gap-3">
                                <Avatar src={u.avatarUrl} name={u.fullName || u.email} size="sm" />
                                <span className="font-semibold text-[#101828] dark:text-slate-100">
                                  {u.fullName || u.email}
                                </span>
                              </div>
                            </td>
                            <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400">{u.email}</td>
                            <td className="py-3 px-4">
                              {canEditRole ? (
                                <select
                                  value={u.role}
                                  onChange={(e) => void updateUserRole(u.id, e.target.value as UserRole)}
                                  className="px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
                                >
                                  {Array.from(new Set([u.role, ...allAssignableRoles])).map((role) => (
                                    <option key={role} value={role}>
                                      {ROLE_LABELS[role]}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                                  {ROLE_LABELS[u.role]}
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-4">
                              <select
                                value={u.assignedDepartmentId ?? ''}
                                disabled={!canAdmin}
                                onChange={(e) =>
                                  void updateUserDepartment(u.id, e.target.value ? Number(e.target.value) : null)
                                }
                                className="px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] disabled:opacity-60"
                              >
                                <option value="">All Classes / Depts</option>
                                {departments.map((d) => (
                                  <option key={d.id} value={d.id}>
                                    {d.name}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="py-3 px-4">
                              <select
                                value={u.linkedPersonId ?? ''}
                                disabled={!canAdmin}
                                onChange={(e) =>
                                  void updateUserLinkedPerson(u.id, e.target.value ? Number(e.target.value) : null)
                                }
                                className="px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] max-w-[180px] disabled:opacity-60"
                              >
                                <option value="">Unlinked</option>
                                {people.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.fullName} ({p.personCode})
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="py-3 px-5 text-xs font-semibold capitalize text-[#16A36A]">
                              {u.status}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* Audit Logs & Backup */}
      {tab === 'audit' && (
        <div className="space-y-4">
          {canAdmin && (
            <div className="rounded-2xl border border-slate-200/90 dark:border-[#223047] bg-white dark:bg-[#101828] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-base font-bold text-[#101828] dark:text-white">Database Backup Snapshot</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Export all students, employees, schedules, holidays, attendance logs, and leave records as JSON
                </p>
              </div>
              <button onClick={() => void handleBackup()} className="px-4 py-2.5 rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0">
                <Download className="h-4 w-4" />
                Download Backup
              </button>
            </div>
          )}

          <div className="rounded-2xl border border-slate-200/90 dark:border-[#223047] bg-white dark:bg-[#101828] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-[#1f2c42] text-left text-xs font-semibold text-slate-500">
                    <th className="py-3.5 px-5">Time</th>
                    <th className="py-3.5 px-4">Actor</th>
                    <th className="py-3.5 px-4">Action</th>
                    <th className="py-3.5 px-5">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1f2c42]">
                  {auditList.map((l) => (
                    <tr key={l.id} className="hover:bg-[#F5F7FB] dark:hover:bg-[#172133]/65">
                      <td className="py-2.5 px-5 font-mono text-xs text-slate-500 whitespace-nowrap">
                        {l.createdAt.slice(0, 16).replace('T', ' ')}
                      </td>
                      <td className="py-2.5 px-4 text-xs">{l.actorEmail ?? 'system'}</td>
                      <td className="py-2.5 px-4 font-mono text-xs text-[#101828] dark:text-slate-200">{l.action}</td>
                      <td className="py-2.5 px-5 text-xs text-slate-600 dark:text-slate-400">{l.details ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        title={`Delete ${confirmDelete?.name ?? 'item'}?`}
        message={`This action removes the ${confirmDelete?.kind ?? 'record'} from your active workspace configuration.`}
        confirmLabel="Delete"
        destructive
        onCancel={() => setConfirmDelete(null)}
        onConfirm={() => void executeConfirmedDelete()}
      />
    </div>
  );
}
