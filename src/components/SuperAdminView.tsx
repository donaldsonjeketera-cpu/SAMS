import { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  ShieldAlert,
  Users,
  Database,
  Plus,
  Download,
  RefreshCw,
  CheckCircle2,
  Ban,
  Lock,
  Wrench,
  Activity,
  GraduationCap,
  MessageSquare,
  LockKeyhole,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { isSchoolOrgType } from '../lib/rbac.ts';
import type { Organization, PlatformOrgSummary, PlatformOverview } from '../types.ts';
import { OnboardingWizardModal } from './OnboardingWizardModal.tsx';
import { SamsLogo } from './SamsBrand.tsx';
import type { ToastTone } from './Toast.tsx';

interface SuperAdminViewProps {
  onSelectOrg: (orgId: number) => void;
  onRefreshWorkspace: () => void;
  onToast: (title: string, message?: string, tone?: ToastTone) => void;
}

interface PlatformSocialOverview {
  overview: {
    totalPosts: number;
    totalGroups: number;
    totalConversations: number;
    totalMessages: number;
    totalEvents: number;
    openReports: number;
    escalatedSafeguarding: number;
  };
  privacyPolicy: string;
}

export function SuperAdminView({ onSelectOrg, onRefreshWorkspace, onToast }: SuperAdminViewProps) {
  const [overview, setOverview] = useState<PlatformOverview | null>(null);
  const [socialOverview, setSocialOverview] = useState<PlatformSocialOverview | null>(null);
  const [orgs, setOrgs] = useState<PlatformOrgSummary[]>([]);
  const [orgFilter, setOrgFilter] = useState<'all' | 'schools' | 'businesses'>('all');
  const [loading, setLoading] = useState(true);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [downloadingBackup, setDownloadingBackup] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [ovRes, orgRes, socRes] = await Promise.all([
        authFetch('/api/platform/overview'),
        authFetch('/api/platform/organizations'),
        authFetch('/api/platform/social/overview'),
      ]);
      if (ovRes.ok) setOverview(await ovRes.json());
      if (orgRes.ok) {
        const d = await orgRes.json();
        setOrgs(d.organizations ?? []);
      }
      if (socRes.ok) {
        setSocialOverview(await socRes.json());
      }
    } catch {
      onToast('Could not load platform telemetry', undefined, 'error');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const updateOrgStatus = async (org: PlatformOrgSummary, patch: { status?: string; planTier?: string; maxSeats?: number }) => {
    try {
      const res = await authFetch(`/api/platform/organizations/${org.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok) {
        onToast('Update failed', data.error, 'error');
        return;
      }
      onToast('Organisation updated', `${org.name} saved`, 'success');
      await loadData();
      onRefreshWorkspace();
    } catch {
      onToast('Network error', undefined, 'error');
    }
  };

  const toggleSetting = async (patch: Record<string, unknown>) => {
    setSavingSettings(true);
    try {
      const res = await authFetch('/api/platform/settings', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok) {
        onToast('Settings update failed', data.error, 'error');
        return;
      }
      onToast('Platform policy updated', undefined, 'success');
      await loadData();
      onRefreshWorkspace();
    } finally {
      setSavingSettings(false);
    }
  };

  const downloadEncryptedBackup = async () => {
    setDownloadingBackup(true);
    try {
      const res = await authFetch('/api/platform/backup-encrypted');
      const data = await res.json();
      if (!res.ok) {
        onToast('Backup failed', data.error, 'error');
        return;
      }
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `sams-encrypted-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      onToast(
        'Encrypted backup exported',
        data.keyConfigured
          ? 'AES-256-GCM using SAMS_ENCRYPTION_KEY'
          : 'Encrypted with ephemeral session key — set SAMS_ENCRYPTION_KEY in production',
        'info',
      );
    } finally {
      setDownloadingBackup(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Branded Super Admin Command Hero */}
      <section className="rounded-3xl bg-[#101828] border border-[#223047] p-6 sm:p-7 text-white relative overflow-hidden">
        <div className="pointer-events-none absolute -top-24 -right-16 h-64 w-64 rounded-full bg-[#356DF3]/25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-10 h-56 w-56 rounded-full bg-[#22C7E8]/15 blur-3xl" />
        <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="flex items-start sm:items-center gap-4">
            <SamsLogo variant="full" size="sm" className="hidden sm:inline-flex shrink-0 shadow-md" />
            <div>
              <p className="text-[11px] font-bold tracking-[0.12em] text-[#22C7E8] uppercase">
                Platform Owner Command Console
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight mt-0.5">
                Super Admin Control Centre
              </h1>
              <p className="text-sm text-slate-300 mt-1 max-w-xl">
                Manage every school and business workspace, security policies, encrypted backups, and platform-wide availability.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              onClick={() => void loadData()}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-semibold text-white transition-colors"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              onClick={() => void downloadEncryptedBackup()}
              disabled={downloadingBackup}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-[#22C7E8]/40 bg-[#22C7E8]/10 hover:bg-[#22C7E8]/20 text-xs font-semibold text-[#22C7E8] transition-colors disabled:opacity-60"
            >
              <Download className="h-3.5 w-3.5" />
              {downloadingBackup ? 'Encrypting...' : 'Encrypted Backup'}
            </button>
            <button
              onClick={() => setWizardOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-xs font-semibold text-white shadow-lg shadow-[#356DF3]/30 transition-colors"
            >
              <Plus className="h-4 w-4" />
              Onboard Organisation
            </button>
          </div>
        </div>
      </section>

      {/* Global KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            label: 'Organisations',
            value: overview?.totalOrganizations ?? '—',
            sub: `${overview?.activeOrganizations ?? 0} active · ${overview?.pendingOrganizations ?? 0} pending`,
            icon: Building2,
            accent: 'text-[#356DF3] bg-[#356DF3]/10',
          },
          {
            label: 'Registered People',
            value: overview?.totalPeople ?? '—',
            sub: `${overview?.totalAttendanceLogs ?? 0} attendance records`,
            icon: Users,
            accent: 'text-[#16A36A] bg-[#16A36A]/10',
          },
          {
            label: 'MFA Adoption',
            value: overview ? `${overview.mfaEnabledUsers}/${overview.totalUsers}` : '—',
            sub: `${overview?.activeSessions ?? 0} active device sessions`,
            icon: Lock,
            accent: 'text-[#22C7E8] bg-[#22C7E8]/10',
          },
          {
            label: 'Security Queue',
            value: (overview?.openSecurityAlerts ?? 0) + (overview?.pendingApprovals ?? 0),
            sub: `${overview?.openSecurityAlerts ?? 0} high alerts · ${overview?.pendingApprovals ?? 0} approvals`,
            icon: ShieldAlert,
            accent: 'text-[#F5A623] bg-[#F5A623]/10',
          },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="rounded-2xl bg-white dark:bg-[#101828] border border-slate-200/90 dark:border-[#223047] p-5"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">{card.label}</p>
                <div className={`h-9 w-9 rounded-xl flex items-center justify-center ${card.accent}`}>
                  <Icon className="h-4.5 w-4.5" />
                </div>
              </div>
              <p className="font-display text-2xl font-bold tabular-nums text-[#101828] dark:text-white mt-3">
                {card.value}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">{card.sub}</p>
            </div>
          );
        })}
      </div>

      {/* Multi-tenant Organisations Table */}
      {(() => {
        const schoolOrgs = orgs.filter((o) => o.isFreeSchool || isSchoolOrgType(o.type));
        const businessOrgs = orgs.filter((o) => !(o.isFreeSchool || isSchoolOrgType(o.type)));
        const displayedOrgs =
          orgFilter === 'schools' ? schoolOrgs : orgFilter === 'businesses' ? businessOrgs : orgs;
        return (
      <section className="rounded-2xl bg-white dark:bg-[#101828] border border-slate-200/90 dark:border-[#223047] overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-[#223047] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-[#101828] dark:text-white">
              Registered Schools & Businesses
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Schools are permanently free with unlimited seats. Approve, adjust business tiers, suspend, or open any workspace.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F5F7FB] dark:bg-[#172133] w-fit">
            {[
              { id: 'all' as const, label: `All (${orgs.length})` },
              { id: 'schools' as const, label: `Free Schools (${schoolOrgs.length})` },
              { id: 'businesses' as const, label: `Businesses (${businessOrgs.length})` },
            ].map((pill) => (
              <button
                key={pill.id}
                onClick={() => setOrgFilter(pill.id)}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  orgFilter === pill.id
                    ? 'bg-[#356DF3] text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#101828] dark:hover:text-white'
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F5F7FB] dark:bg-[#172133] text-slate-500 dark:text-slate-400 uppercase tracking-wider text-[10px]">
              <tr>
                <th className="px-5 py-3 font-semibold">Organisation</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Plan</th>
                <th className="px-4 py-3 font-semibold text-right">People / Quota</th>
                <th className="px-4 py-3 font-semibold text-right">Today</th>
                <th className="px-5 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#223047]">
              {displayedOrgs.map((org) => {
                const isFree = Boolean(org.isFreeSchool || isSchoolOrgType(org.type));
                return (
                <tr key={org.id} className="hover:bg-slate-50/70 dark:hover:bg-[#172133]/60 transition-colors">
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-3">
                      <div
                        className="h-9 w-9 rounded-xl flex items-center justify-center text-white font-display text-xs font-bold shrink-0"
                        style={{ backgroundColor: org.primaryColor || '#356DF3' }}
                      >
                        {org.code.slice(0, 3)}
                      </div>
                      <div className="min-w-0">
                        <p className="font-semibold text-[#101828] dark:text-white truncate">{org.name}</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 capitalize">
                          {org.type} · {org.code}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3.5">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold capitalize ${
                        org.status === 'active'
                          ? 'bg-[#16A36A]/10 text-[#16A36A]'
                          : org.status === 'pending'
                            ? 'bg-[#F5A623]/15 text-[#b87609] dark:text-[#F5A623]'
                            : 'bg-[#E5484D]/10 text-[#E5484D]'
                      }`}
                    >
                      {org.status || 'active'}
                    </span>
                  </td>
                  <td className="px-4 py-3.5">
                    {isFree ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#16A36A]/15 text-[#16A36A] text-[11px] font-bold whitespace-nowrap">
                        <GraduationCap className="h-3 w-3" />
                        Free School · Unlimited
                      </span>
                    ) : (
                      <select
                        value={org.planTier || 'starter'}
                        onChange={(e) => {
                          const tier = e.target.value;
                          const maxSeats = tier === 'enterprise' ? 10000 : tier === 'growth' ? 2000 : 500;
                          void updateOrgStatus(org, { planTier: tier, maxSeats });
                        }}
                        className="rounded-lg border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#172133] px-2 py-1 text-[11px] font-medium capitalize"
                      >
                        <option value="starter">Starter</option>
                        <option value="growth">Growth</option>
                        <option value="enterprise">Enterprise</option>
                      </select>
                    )}
                  </td>
                  <td className="px-4 py-3.5 text-right tabular-nums font-mono">
                    {isFree ? `${org.peopleCount} / ∞` : `${org.peopleCount} / ${org.maxSeats ?? 500}`}
                  </td>
                  <td className="px-4 py-3.5 text-right tabular-nums font-mono text-[#356DF3] dark:text-[#22C7E8] font-semibold">
                    {org.todayScans}
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        onClick={() => onSelectOrg(org.id)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#223047] hover:bg-slate-100 dark:hover:bg-[#1e2b42] text-[11px] font-semibold"
                      >
                        Open
                      </button>
                      {org.status !== 'active' ? (
                        <button
                          onClick={() => void updateOrgStatus(org, { status: 'active' })}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#16A36A] hover:bg-[#128a58] text-white text-[11px] font-semibold"
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          Activate
                        </button>
                      ) : (
                        <button
                          onClick={() => void updateOrgStatus(org, { status: 'suspended' })}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E5484D]/30 text-[#E5484D] hover:bg-[#E5484D]/10 text-[11px] font-semibold"
                        >
                          <Ban className="h-3 w-3" />
                          Suspend
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
        );
      })()}

      {/* SAMS Social Platform Overview (Aggregate Metrics ONLY) */}
      <section className="rounded-2xl bg-white dark:bg-[#101828] border border-slate-200/90 dark:border-[#223047] p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <MessageSquare className="h-4.5 w-4.5 text-[#356DF3]" />
            <div>
              <h2 className="font-display text-base font-bold text-[#101828] dark:text-white">
                SAMS Social Platform Overview
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Aggregate platform activity across schools and workplaces.
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#16A36A]">
            <LockKeyhole className="h-3.5 w-3.5" />
            Private chats hidden by default
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
          {[
            { label: 'Posts', value: socialOverview?.overview.totalPosts ?? '—', tone: 'text-[#101828] dark:text-white' },
            { label: 'Groups', value: socialOverview?.overview.totalGroups ?? '—', tone: 'text-[#356DF3] dark:text-[#22C7E8]' },
            { label: 'Chats', value: socialOverview?.overview.totalConversations ?? '—', tone: 'text-[#101828] dark:text-white' },
            { label: 'Messages', value: socialOverview?.overview.totalMessages ?? '—', tone: 'text-[#356DF3] dark:text-[#22C7E8]' },
            { label: 'Events', value: socialOverview?.overview.totalEvents ?? '—', tone: 'text-[#16A36A]' },
            { label: 'Open Reports', value: socialOverview?.overview.openReports ?? '—', tone: 'text-[#F5A623]' },
            { label: 'Safeguarding', value: socialOverview?.overview.escalatedSafeguarding ?? '—', tone: 'text-[#E5484D]' },
          ].map((stat) => (
            <div
              key={stat.label}
              className="rounded-xl bg-[#F5F7FB] dark:bg-[#172133] border border-slate-100 dark:border-[#223047] p-3 text-center"
            >
              <p className={`font-display text-xl font-bold tabular-nums ${stat.tone}`}>{stat.value}</p>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-0.5">{stat.label}</p>
            </div>
          ))}
        </div>

        <p className="text-[11px] text-slate-500 dark:text-slate-400 rounded-xl bg-[#F5F7FB] dark:bg-[#172133] px-3.5 py-2.5">
          {socialOverview?.privacyPolicy ??
            'Private conversations are hidden from platform administrators by default. Access requires a documented safeguarding investigation with permanent audit logging.'}
        </p>
      </section>

      {/* Platform Policies + Honest Integration Status */}
      <div className="grid lg:grid-cols-2 gap-6">
        <section className="rounded-2xl bg-white dark:bg-[#101828] border border-slate-200/90 dark:border-[#223047] p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <Wrench className="h-4.5 w-4.5 text-[#356DF3]" />
            <h2 className="font-display text-base font-bold text-[#101828] dark:text-white">
              Global Security & Maintenance Controls
            </h2>
          </div>

          {overview?.settings && (
            <div className="divide-y divide-slate-100 dark:divide-[#223047]">
              {[
                {
                  key: 'maintenanceMode',
                  label: 'Platform Maintenance Mode',
                  desc: 'Temporarily pauses write actions for non-Super-Admin users.',
                  value: overview.settings.maintenanceMode,
                },
                {
                  key: 'enforceMfaForSuperAdmin',
                  label: 'Mandatory MFA for Super Admins',
                  desc: 'Require authenticator app verification policy for platform owners.',
                  value: overview.settings.enforceMfaForSuperAdmin,
                },
                {
                  key: 'enforceMfaForAdmins',
                  label: 'Mandatory MFA for Organisation Admins',
                  desc: 'Require enrolled TOTP MFA for school & business administrators.',
                  value: overview.settings.enforceMfaForAdmins,
                },
                {
                  key: 'otpRequiredForSensitiveActions',
                  label: 'Step-Up OTP for Protected Actions',
                  desc: 'Prompt verification codes before approving critical security operations.',
                  value: overview.settings.otpRequiredForSensitiveActions,
                },
              ].map((item) => (
                <div key={item.key} className="py-3.5 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-xs font-semibold text-[#101828] dark:text-white">{item.label}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{item.desc}</p>
                  </div>
                  <button
                    disabled={savingSettings}
                    onClick={() => void toggleSetting({ [item.key]: !item.value })}
                    className={`relative h-6 w-11 rounded-full transition-colors shrink-0 ${
                      item.value ? 'bg-[#356DF3]' : 'bg-slate-300 dark:bg-slate-600'
                    }`}
                    aria-label={item.label}
                  >
                    <span
                      className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-xs transition-transform ${
                        item.value ? 'translate-x-5.5' : 'translate-x-0.5'
                      }`}
                    />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-2xl bg-white dark:bg-[#101828] border border-slate-200/90 dark:border-[#223047] p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <Activity className="h-4.5 w-4.5 text-[#22C7E8]" />
            <h2 className="font-display text-base font-bold text-[#101828] dark:text-white">
              Security Providers & Database Status
            </h2>
          </div>

          <div className="space-y-3">
            {[
              {
                name: 'Cloud SQL PostgreSQL (europe-west2)',
                ok: true,
                detail: 'Multi-tenant relational storage online',
              },
              {
                name: 'Authenticator App MFA (RFC 6238 TOTP)',
                ok: Boolean(overview?.providers.totp),
                detail: 'Active — supports QR enrollment & hashed recovery codes',
              },
              {
                name: 'AES-256-GCM Encryption Key',
                ok: Boolean(overview?.providers.encryptionKeyConfigured),
                detail: overview?.providers.encryptionKeyConfigured
                  ? 'Loaded from SAMS_ENCRYPTION_KEY'
                  : 'Using ephemeral dev key — add SAMS_ENCRYPTION_KEY for persistent production encryption',
              },
              {
                name: 'WhatsApp Business Cloud API OTP',
                ok: Boolean(overview?.providers.whatsapp),
                detail: overview?.providers.whatsapp
                  ? 'Credentials configured'
                  : 'Not configured — add WHATSAPP_API_URL, token & phone ID in server env',
              },
              {
                name: 'Twilio SMS Gateway OTP',
                ok: Boolean(overview?.providers.sms),
                detail: overview?.providers.sms
                  ? 'Credentials configured'
                  : 'Not configured — add TWILIO_ACCOUNT_SID, token & sender in server env',
              },
            ].map((row) => (
              <div
                key={row.name}
                className="flex items-start justify-between gap-3 rounded-xl border border-slate-100 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] px-4 py-3"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <Database className="h-4 w-4 text-[#356DF3] shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#101828] dark:text-white">{row.name}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{row.detail}</p>
                  </div>
                </div>
                <span
                  className={`shrink-0 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                    row.ok ? 'bg-[#16A36A]/15 text-[#16A36A]' : 'bg-[#F5A623]/15 text-[#b87609] dark:text-[#F5A623]'
                  }`}
                >
                  {row.ok ? 'Ready' : 'Setup'}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      <OnboardingWizardModal
        open={wizardOpen}
        onClose={() => setWizardOpen(false)}
        onSuccess={(org: Organization, note: string) => {
          onToast('Workspace registered', `${org.name}: ${note}`, 'success');
          void loadData();
          onRefreshWorkspace();
        }}
      />
    </div>
  );
}
