import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import {
  LayoutDashboard,
  ScanLine,
  GraduationCap,
  Briefcase,
  IdCard,
  ClipboardList,
  Building2,
  Clock,
  CalendarOff,
  BarChart3,
  Bell,
  ShieldCheck,
  Settings,
  LogOut,
  Moon,
  Sun,
  Menu,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  Crown,
  LockKeyhole,
  Smartphone,
  Home,
  MessageSquare,
  Users,
  UserCircle2,
  QrCode,
  KeyRound,
} from 'lucide-react';
import { auth, authFetch, logOut } from './lib/firebase.ts';
import {
  isAttendanceOfficerRole,
  isPlatformSecurityRole,
  isSelfServiceRole,
  isSuperAdminRole,
  isTeacherOrSupervisorRole,
} from './lib/rbac.ts';
import { useRealtime, type RealtimeEvent } from './lib/useRealtime.ts';
import type {
  AppUser,
  CategoryType,
  CorrectionRequestItem,
  DashboardSummary,
  Department,
  Holiday,
  IdCardTemplate,
  NotificationItem,
  Organization,
  Person,
  WorkSchedule,
} from './types.ts';
import { ROLE_LABELS } from './types.ts';
import { SignInView, type PendingInviteInfo } from './components/SignInView.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { ScannerView } from './components/ScannerView.tsx';
import { DirectoryView } from './components/DirectoryView.tsx';
import { IdCardsView } from './components/IdCardsView.tsx';
import { ReportsView } from './components/ReportsView.tsx';
import { RequestsView } from './components/RequestsView.tsx';
import { SettingsView, type SettingsTab } from './components/SettingsView.tsx';
import { Avatar } from './components/Avatar.tsx';
import { ToastContainer, type ToastItem, type ToastTone } from './components/Toast.tsx';
import { SuperAdminView } from './components/SuperAdminView.tsx';
import { SecurityCentreView } from './components/SecurityCentreView.tsx';
import { MobileWorkspaceView } from './components/MobileWorkspaceView.tsx';
import { FreeSchoolRegisterModal } from './components/FreeSchoolRegisterModal.tsx';
import { SelfServiceView } from './components/SelfServiceView.tsx';
import { SocialFeedView } from './components/SocialFeedView.tsx';
import { ChatView } from './components/ChatView.tsx';
import { CommunitiesView } from './components/CommunitiesView.tsx';
import { ProfileView } from './components/ProfileView.tsx';
import { ModerationView } from './components/ModerationView.tsx';
import { SamsAppIcon, SamsFooter, SamsLogo, SamsSplashScreen } from './components/SamsBrand.tsx';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton.tsx';

type NavId =
  | 'social_feed'
  | 'chat'
  | 'communities'
  | 'profile'
  | 'self_portal'
  | 'dashboard'
  | 'scanner'
  | 'mobile'
  | 'students'
  | 'employees'
  | 'cards'
  | 'records'
  | 'departments'
  | 'schedules'
  | 'leave'
  | 'reports'
  | 'moderation'
  | 'notifications'
  | 'security'
  | 'super_admin'
  | 'users'
  | 'settings';

interface NavEntry {
  id: NavId;
  label: string;
  group: 'Social & Home' | 'Attendance' | 'Safety & System';
  icon: typeof LayoutDashboard;
  roles: AppUser['role'][];
}

const ALL_ROLES: AppUser['role'][] = [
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

const STAFF_ROLES: AppUser['role'][] = [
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

const SCANNER_ROLES: AppUser['role'][] = [
  ...STAFF_ROLES,
  'receptionist',
  'attendance_officer',
];

const MANAGER_ROLES: AppUser['role'][] = [
  'super_admin',
  'org_owner',
  'school_owner',
  'business_owner',
  'admin',
  'school_admin',
  'hr_management',
];

const ADMIN_ROLES: AppUser['role'][] = [
  'super_admin',
  'org_owner',
  'school_owner',
  'business_owner',
  'admin',
  'school_admin',
];

const MODERATOR_ROLES: AppUser['role'][] = [
  'super_admin',
  'platform_security_admin',
  ...STAFF_ROLES,
];

const SELF_ROLES: AppUser['role'][] = ['student', 'employee', 'member'];

const NAV_ITEMS: NavEntry[] = [
  // Social & Home
  { id: 'social_feed', label: 'Home Feed', group: 'Social & Home', icon: Home, roles: ALL_ROLES },
  { id: 'chat', label: 'Chat & Messages', group: 'Social & Home', icon: MessageSquare, roles: ALL_ROLES },
  { id: 'communities', label: 'Communities', group: 'Social & Home', icon: Users, roles: ALL_ROLES },
  { id: 'profile', label: 'My Profile', group: 'Social & Home', icon: UserCircle2, roles: ALL_ROLES },

  // Attendance
  { id: 'dashboard', label: 'Dashboard', group: 'Attendance', icon: LayoutDashboard, roles: STAFF_ROLES },
  { id: 'scanner', label: 'Scan Attendance', group: 'Attendance', icon: ScanLine, roles: SCANNER_ROLES },
  { id: 'mobile', label: 'Mobile App', group: 'Attendance', icon: Smartphone, roles: STAFF_ROLES },
  { id: 'self_portal', label: 'My Attendance', group: 'Attendance', icon: QrCode, roles: SELF_ROLES },
  { id: 'students', label: 'Students', group: 'Attendance', icon: GraduationCap, roles: SCANNER_ROLES },
  { id: 'employees', label: 'Employees', group: 'Attendance', icon: Briefcase, roles: SCANNER_ROLES },
  { id: 'cards', label: 'ID Card Generator', group: 'Attendance', icon: IdCard, roles: [...MANAGER_ROLES, 'receptionist', 'attendance_officer'] },
  { id: 'records', label: 'Attendance Records', group: 'Attendance', icon: ClipboardList, roles: STAFF_ROLES },
  { id: 'departments', label: 'Categories & Groups', group: 'Attendance', icon: Building2, roles: MANAGER_ROLES },
  { id: 'schedules', label: 'Work Schedules', group: 'Attendance', icon: Clock, roles: MANAGER_ROLES },
  { id: 'leave', label: 'Leave Management', group: 'Attendance', icon: CalendarOff, roles: STAFF_ROLES },
  { id: 'reports', label: 'Reports & Analytics', group: 'Attendance', icon: BarChart3, roles: STAFF_ROLES },

  // Safety & System
  { id: 'moderation', label: 'Moderation & Safety', group: 'Safety & System', icon: ShieldCheck, roles: MODERATOR_ROLES },
  { id: 'notifications', label: 'Notifications', group: 'Safety & System', icon: Bell, roles: MANAGER_ROLES },
  { id: 'security', label: 'Security Centre', group: 'Safety & System', icon: LockKeyhole, roles: ['super_admin', 'platform_security_admin', ...STAFF_ROLES] },
  { id: 'super_admin', label: 'Super Admin', group: 'Safety & System', icon: Crown, roles: ['super_admin'] },
  { id: 'users', label: 'User Management', group: 'Safety & System', icon: Users, roles: ADMIN_ROLES },
  { id: 'settings', label: 'Settings', group: 'Safety & System', icon: Settings, roles: MANAGER_ROLES },
];

const NAV_GROUPS: Array<NavEntry['group']> = ['Social & Home', 'Attendance', 'Safety & System'];
const INVITE_STORAGE_KEY = 'sams_pending_invite';

export default function App() {
  const [fbUser, setFbUser] = useState<FirebaseUser | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('sams_theme');
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
      return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
    } catch {
      return false;
    }
  });

  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('sams_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });

  const [activeNav, setActiveNav] = useState<NavId>('social_feed');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedCardId, setSelectedCardId] = useState<number | null>(null);
  const [selectedDate, setSelectedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [initialChatConvId, setInitialChatConvId] = useState<number | null>(null);

  const [appUser, setAppUser] = useState<AppUser | null>(null);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [activeOrgId, setActiveOrgId] = useState<number | null>(null);
  const [activeOrg, setActiveOrg] = useState<Organization | null>(null);
  const [initialNavSet, setInitialNavSet] = useState(false);

  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [categoryTypes, setCategoryTypes] = useState<CategoryType[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [idTemplates, setIdTemplates] = useState<IdCardTemplate[]>([]);
  const [schedules, setSchedules] = useState<WorkSchedule[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [requests, setRequests] = useState<CorrectionRequestItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [maintenanceBanner, setMaintenanceBanner] = useState<string | null>(null);
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  // Real-time social counters
  const [realtimeTick, setRealtimeTick] = useState(0);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [socialUnreadNotifications, setSocialUnreadNotifications] = useState(0);
  const [openReportsCount, setOpenReportsCount] = useState(0);

  // Invitation handling
  const [pendingInviteInfo, setPendingInviteInfo] = useState<PendingInviteInfo | null>(null);
  const [manualInviteCode, setManualInviteCode] = useState('');
  const [acceptingInvite, setAcceptingInvite] = useState(false);

  const pushToast = useCallback((title: string, message?: string, tone: ToastTone = 'success') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, title, message, tone }]);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    localStorage.setItem('sams_theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  useEffect(() => {
    try {
      localStorage.setItem('sams_sidebar_collapsed', String(sidebarCollapsed));
    } catch {
      // ignore storage errors
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    const onQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  // Capture ?invite=... token on mount
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const urlInvite = params.get('invite')?.trim();
    if (urlInvite) {
      try {
        sessionStorage.setItem(INVITE_STORAGE_KEY, urlInvite);
      } catch {
        // ignore storage errors
      }
      const cleanUrl = `${window.location.pathname}${window.location.hash}`;
      window.history.replaceState({}, '', cleanUrl);
    }
    let storedToken: string | null = null;
    try {
      storedToken = urlInvite || sessionStorage.getItem(INVITE_STORAGE_KEY);
    } catch {
      storedToken = urlInvite ?? null;
    }
    if (storedToken) {
      fetch('/api/public/check-invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: storedToken }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.valid && d?.invite) {
            setPendingInviteInfo(d.invite as PendingInviteInfo);
          }
        })
        .catch(() => {});
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFbUser(user);
      setAuthReady(true);
      if (!user) {
        setAppUser(null);
        setActiveOrg(null);
        setActiveOrgId(null);
        setSummary(null);
        setPeople([]);
        setInitialNavSet(false);
        setUnreadMessages(0);
        setSocialUnreadNotifications(0);
        setOpenReportsCount(0);
        setLoading(false);
      }
    });
    return () => unsub();
  }, []);

  const loadSocialBootstrap = useCallback(async (orgId: number) => {
    try {
      const res = await authFetch(`/api/social/bootstrap?orgId=${orgId}`);
      if (res.ok) {
        const d = await res.json();
        setUnreadMessages(d.unreadMessages ?? 0);
        setSocialUnreadNotifications(d.unreadNotifications ?? 0);
        setOpenReportsCount(d.openReportsCount ?? 0);
      }
    } catch {
      // non-blocking
    }
  }, []);

  const loadProfile = useCallback(async (preferredOrgId?: number) => {
    setLoading(true);
    setErrorBanner(null);
    try {
      const qs = preferredOrgId ? `?orgId=${preferredOrgId}` : '';
      const res = await authFetch(`/api/me${qs}`);
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setErrorBanner(d.error || 'Could not load your account workspace.');
        return;
      }
      const data = await res.json();
      const loadedUser = data.user as AppUser;
      setAppUser(loadedUser);
      setOrganizations(data.organizations ?? []);
      const org: Organization | null = data.activeOrganization ?? data.organizations?.[0] ?? null;
      setActiveOrg(org);
      setActiveOrgId(org?.id ?? null);

      setInitialNavSet((already) => {
        if (!already && loadedUser) {
          if (loadedUser.role === 'platform_security_admin') {
            setActiveNav('security');
          } else if (isAttendanceOfficerRole(loadedUser.role)) {
            setActiveNav('scanner');
          } else if (isSelfServiceRole(loadedUser.role)) {
            setActiveNav('social_feed');
          } else if (isSuperAdminRole(loadedUser.role)) {
            setActiveNav('dashboard');
          } else {
            setActiveNav('social_feed');
          }
        }
        return true;
      });
    } catch {
      setErrorBanner('Unable to reach the server. Please verify your connection.');
    } finally {
      setLoading(false);
    }
  }, []);

  // Auto-accept stored invitation immediately after sign-in
  useEffect(() => {
    if (!fbUser) return;
    let token: string | null = null;
    try {
      token = sessionStorage.getItem(INVITE_STORAGE_KEY);
    } catch {
      token = null;
    }
    if (!token) {
      void loadProfile();
      return;
    }

    (async () => {
      try {
        const res = await authFetch('/api/invitations/accept', {
          method: 'POST',
          body: JSON.stringify({ token }),
        });
        const d = await res.json().catch(() => ({}));
        if (res.ok) {
          pushToast('Invitation accepted', 'Welcome to your organisation workspace!', 'success');
          try {
            sessionStorage.removeItem(INVITE_STORAGE_KEY);
          } catch {
            // ignore
          }
          setPendingInviteInfo(null);
          await loadProfile(d.organizationId);
          return;
        }
        if (d?.error) {
          pushToast('Invitation not applied', d.error, 'warning');
        }
      } catch {
        // fallback to normal load
      }
      await loadProfile();
    })();
  }, [fbUser, loadProfile, pushToast]);

  const loadWorkspace = useCallback(async (silent = false) => {
    if (!fbUser || !activeOrgId || !appUser) return;
    if (!silent) setLoading(true);
    setErrorBanner(null);
    try {
      await loadSocialBootstrap(activeOrgId);

      // Self-service roles don't call admin-only dashboard/people endpoints
      if (isSelfServiceRole(appUser.role)) {
        setLoading(false);
        return;
      }

      const [dashRes, pplRes, catTypeRes, deptRes, tplRes, schedRes, holRes, reqRes, notifRes] = await Promise.all([
        authFetch(`/api/dashboard?orgId=${activeOrgId}&date=${selectedDate}`).catch(() => null),
        authFetch(`/api/people?orgId=${activeOrgId}&status=all`).catch(() => null),
        authFetch(`/api/category-types?orgId=${activeOrgId}`).catch(() => null),
        authFetch(`/api/departments?orgId=${activeOrgId}`).catch(() => null),
        authFetch(`/api/id-templates?orgId=${activeOrgId}`).catch(() => null),
        authFetch(`/api/schedules?orgId=${activeOrgId}`).catch(() => null),
        authFetch(`/api/holidays?orgId=${activeOrgId}`).catch(() => null),
        authFetch(`/api/corrections?orgId=${activeOrgId}`).catch(() => null),
        authFetch(`/api/notifications?orgId=${activeOrgId}`).catch(() => null),
      ]);

      if (dashRes?.ok) setSummary(await dashRes.json());
      const psRes = await authFetch('/api/platform/settings').catch(() => null);
      if (psRes && psRes.ok) {
        const ps = await psRes.json();
        setMaintenanceBanner(
          ps?.settings?.maintenanceMode
            ? ps.settings.maintenanceMessage || 'Platform is currently in maintenance mode. Write actions are temporarily paused.'
            : null,
        );
      }
      if (pplRes?.ok) setPeople((await pplRes.json()).people ?? []);
      if (catTypeRes?.ok) setCategoryTypes((await catTypeRes.json()).categoryTypes ?? []);
      if (deptRes?.ok) setDepartments((await deptRes.json()).departments ?? []);
      if (tplRes?.ok) setIdTemplates((await tplRes.json()).templates ?? []);
      if (schedRes?.ok) setSchedules((await schedRes.json()).schedules ?? []);
      if (holRes?.ok) setHolidays((await holRes.json()).holidays ?? []);
      if (reqRes?.ok) setRequests((await reqRes.json()).requests ?? []);
      if (notifRes?.ok) setNotifications((await notifRes.json()).notifications ?? []);
    } catch {
      setErrorBanner('Could not refresh workspace data.');
    } finally {
      setLoading(false);
    }
  }, [fbUser, activeOrgId, selectedDate, appUser, loadSocialBootstrap]);

  useEffect(() => {
    if (fbUser && activeOrgId && appUser) {
      void loadWorkspace();
    }
  }, [fbUser, activeOrgId, selectedDate, appUser?.id, loadWorkspace]);

  // Real-time WebSocket connection for instant chat, presence, feed updates, and alerts
  const handleRealtimeEvent = useCallback(
    (evt: RealtimeEvent) => {
      setRealtimeTick((t) => t + 1);
      if (evt.event === 'message:new') {
        if (activeNav !== 'chat') {
          setUnreadMessages((n) => n + 1);
          const sender = typeof evt.data?.senderName === 'string' ? evt.data.senderName : 'New message';
          const preview = typeof evt.data?.preview === 'string' ? evt.data.preview : 'Open Chat to reply.';
          pushToast(sender, preview, 'info');
        }
      } else if (evt.event === 'notification:new') {
        setSocialUnreadNotifications((n) => n + 1);
        const title = typeof evt.data?.title === 'string' ? evt.data.title : 'New notification';
        pushToast(title, undefined, 'info');
      } else if (evt.event === 'chat:read' && activeOrgId) {
        void loadSocialBootstrap(activeOrgId);
      }
    },
    [activeNav, activeOrgId, loadSocialBootstrap, pushToast],
  );

  const { connected: wsConnected, onlineUserIds } = useRealtime(
    Boolean(fbUser && activeOrgId),
    handleRealtimeEvent,
  );

  // Real-time background polling (every 30s) when auto-refresh is enabled
  useEffect(() => {
    if (!fbUser || !activeOrgId || !autoRefresh) return;
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadWorkspace(true);
      }
    }, 30000);
    return () => clearInterval(interval);
  }, [fbUser, activeOrgId, autoRefresh, loadWorkspace]);

  // Automatic session timeout based on organization preference
  useEffect(() => {
    if (!fbUser || !activeOrg?.sessionTimeoutMinutes) return;
    let timer: ReturnType<typeof setTimeout>;
    const ms = Math.max(5, activeOrg.sessionTimeoutMinutes) * 60 * 1000;
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        void logOut();
      }, ms);
    };
    reset();
    window.addEventListener('pointerdown', reset);
    window.addEventListener('keydown', reset);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointerdown', reset);
      window.removeEventListener('keydown', reset);
    };
  }, [fbUser, activeOrg?.sessionTimeoutMinutes]);

  const handleSelectOrg = (id: number) => {
    setActiveOrgId(id);
    const found = organizations.find((o) => o.id === id) ?? null;
    setActiveOrg(found);
    if (found) pushToast('Workspace switched', found.name, 'info');
  };

  const handleManualInviteAccept = async (e: FormEvent) => {
    e.preventDefault();
    const raw = manualInviteCode.trim();
    if (!raw) return;
    let token = raw;
    try {
      const parsed = new URL(raw);
      token = parsed.searchParams.get('invite') || raw;
    } catch {
      // plain token
    }
    setAcceptingInvite(true);
    try {
      const res = await authFetch('/api/invitations/accept', {
        method: 'POST',
        body: JSON.stringify({ token }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        pushToast('Invalid invitation', d.error || 'Could not accept invitation.', 'error');
        return;
      }
      setManualInviteCode('');
      pushToast('Joined organisation', 'Your workspace is ready.', 'success');
      await loadProfile(d.organizationId);
    } finally {
      setAcceptingInvite(false);
    }
  };

  if (!authReady) {
    return <SamsSplashScreen message="Initializing secure SAMS workspace..." />;
  }

  if (!fbUser) {
    return (
      <SignInView
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode((d) => !d)}
        pendingInviteInfo={pendingInviteInfo}
      />
    );
  }

  // Zero org #1 leakage: unlinked new users see self-service onboarding (Free School / Business / Invite)
  if (
    appUser &&
    !activeOrg &&
    !isSuperAdminRole(appUser.role) &&
    !isPlatformSecurityRole(appUser.role)
  ) {
    return (
      <div className="min-h-screen bg-[#F5F7FB] dark:bg-[#0B1120] text-[#101828] dark:text-slate-100 p-4 sm:p-8">
        <div className="max-w-4xl mx-auto space-y-6">
          <div className="flex items-center justify-between gap-4">
            <SamsLogo variant="full" size="sm" />
            <div className="flex items-center gap-2">
              <button
                onClick={() => setDarkMode((d) => !d)}
                aria-label="Toggle theme"
                className="h-10 w-10 rounded-xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#101828] flex items-center justify-center"
              >
                {darkMode ? <Sun className="h-4 w-4 text-[#F5A623]" /> : <Moon className="h-4 w-4" />}
              </button>
              <button
                onClick={() => void logOut()}
                className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#101828] text-xs font-semibold"
              >
                Sign Out
              </button>
            </div>
          </div>

          <section className="rounded-3xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] p-6 space-y-3">
            <div className="flex items-center gap-2 text-[#356DF3] dark:text-[#22C7E8]">
              <KeyRound className="h-5 w-5" />
              <h2 className="font-display text-base font-bold text-[#101828] dark:text-white">
                Have an Invitation Link or Code?
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              If your school or employer invited <span className="font-semibold text-[#101828] dark:text-white">{appUser.email}</span>, paste the link or code below to join immediately.
            </p>
            <form onSubmit={handleManualInviteAccept} className="flex flex-col sm:flex-row gap-2.5">
              <input
                value={manualInviteCode}
                onChange={(e) => setManualInviteCode(e.target.value)}
                placeholder="Paste invitation link or code..."
                className="flex-1 px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
              />
              <button
                type="submit"
                disabled={acceptingInvite}
                className="px-5 py-2.5 rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white text-sm font-semibold disabled:opacity-60"
              >
                {acceptingInvite ? 'Joining...' : 'Join Workspace'}
              </button>
            </form>
          </section>

          <FreeSchoolRegisterModal
            embedded
            defaultEmail={appUser.email}
            defaultName={appUser.fullName || ''}
            onSuccess={(org) => {
              pushToast('Workspace ready', `${org.name} created!`, 'success');
              void loadProfile(org.id);
            }}
            onToast={pushToast}
          />
          <SamsFooter compact />
        </div>
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </div>
    );
  }

  const unreadCount = Math.max(
    notifications.filter((n) => !n.isRead).length,
    socialUnreadNotifications,
  );
  const visibleNavItems = appUser ? NAV_ITEMS.filter((item) => item.roles.includes(appUser.role)) : NAV_ITEMS;
  const activeEntry = visibleNavItems.find((n) => n.id === activeNav) ?? visibleNavItems[0];
  const assignedDeptName =
    isTeacherOrSupervisorRole(appUser?.role) && appUser?.assignedDepartmentId
      ? departments.find((d) => d.id === appUser.assignedDepartmentId)?.name ?? null
      : null;

  const navigate = (tab: string) => {
    const aliasMap: Record<string, NavId> = {
      directory: 'students',
      requests: 'leave',
      cards: 'cards',
      reports: 'reports',
      scanner: 'scanner',
      settings: 'settings',
      dashboard: 'dashboard',
      home: 'social_feed',
    };
    const next = (NAV_ITEMS.some((i) => i.id === tab) ? tab : aliasMap[tab] ?? 'social_feed') as NavId;
    setActiveNav(next);
    if (next === 'chat') setUnreadMessages(0);
    setMobileMenuOpen(false);
  };

  const settingsTabForNav = (nav: NavId): SettingsTab => {
    if (nav === 'departments') return 'departments';
    if (nav === 'schedules') return 'schedules';
    if (nav === 'notifications') return 'notifications';
    if (nav === 'users') return 'users';
    return 'organization';
  };

  const isSettingsNav = ['departments', 'schedules', 'notifications', 'users', 'settings'].includes(activeNav);
  const pendingRequests = requests.filter((r) => r.status === 'pending').length;

  const renderSidebar = (isMobileDrawer = false) => {
    const collapsed = isMobileDrawer ? false : sidebarCollapsed;
    return (
      <div className="flex flex-col h-full bg-[#101828] text-slate-300 border-r border-[#1f2c42] select-none">
        <div
          className={`h-16 px-4 flex items-center border-b border-[#1f2c42] shrink-0 ${
            collapsed ? 'justify-center' : 'justify-between gap-2'
          }`}
        >
          <button
            onClick={() => navigate('social_feed')}
            className="flex items-center gap-2.5 min-w-0 text-left"
          >
            {collapsed ? (
              <SamsAppIcon size="sm" />
            ) : (
              <div className="min-w-0">
                <SamsLogo variant="light-bar" />
                {activeOrg?.name && (
                  <p className="text-[10px] text-slate-400 truncate mt-1 pl-0.5 max-w-[180px]">
                    {activeOrg.name}
                  </p>
                )}
              </div>
            )}
          </button>

          {isMobileDrawer && (
            <button
              onClick={() => setMobileMenuOpen(false)}
              className="h-9 w-9 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 flex items-center justify-center"
              aria-label="Close navigation"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        <nav className="flex-1 px-3 py-4 overflow-y-auto space-y-5">
          {NAV_GROUPS.map((group) => {
            const items = visibleNavItems.filter((i) => i.group === group);
            if (items.length === 0) return null;
            return (
              <div key={group}>
                {!collapsed && (
                  <p className="px-3 mb-2 text-[11px] font-semibold tracking-wider text-slate-500">
                    {group}
                  </p>
                )}
                <div className="space-y-0.5">
                  {items.map((item) => {
                    const Icon = item.icon;
                    const active = activeNav === item.id;
                    const countBadge =
                      item.id === 'chat' && unreadMessages > 0
                        ? unreadMessages
                        : item.id === 'moderation' && openReportsCount > 0
                          ? openReportsCount
                          : item.id === 'notifications' && unreadCount > 0
                            ? unreadCount
                            : item.id === 'leave' && pendingRequests > 0
                              ? pendingRequests
                              : 0;
                    return (
                      <button
                        key={item.id}
                        onClick={() => navigate(item.id)}
                        title={collapsed ? item.label : undefined}
                        className={`w-full flex items-center rounded-xl text-[13px] font-medium transition-all duration-150 whitespace-nowrap ${
                          collapsed ? 'justify-center p-2.5' : 'justify-between gap-2.5 px-3 py-2.5'
                        } ${
                          active
                            ? 'bg-[#356DF3] text-white shadow-sm shadow-[#356DF3]/35'
                            : 'text-slate-300/90 hover:bg-white/8 hover:text-white'
                        }`}
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <Icon className={`h-4.5 w-4.5 shrink-0 ${active ? 'text-white' : 'text-slate-400'}`} />
                          {!collapsed && <span className="truncate">{item.label}</span>}
                        </span>
                        {!collapsed && countBadge > 0 && (
                          <span
                            className={`text-[11px] font-mono font-semibold tabular-nums shrink-0 ${
                              active ? 'text-white/90' : item.id === 'moderation' ? 'text-[#E5484D]' : 'text-[#22C7E8]'
                            }`}
                          >
                            {countBadge}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[#1f2c42] space-y-2.5 shrink-0">
          {!isMobileDrawer && (
            <button
              onClick={() => setSidebarCollapsed((c) => !c)}
              className={`w-full flex items-center rounded-xl text-xs font-medium text-slate-400 hover:text-white hover:bg-white/8 transition-colors py-2 ${
                collapsed ? 'justify-center px-2' : 'gap-2.5 px-3'
              }`}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
              {!collapsed && <span>Collapse Sidebar</span>}
            </button>
          )}

          {appUser && (
            <div className={`rounded-xl bg-[#172133] border border-[#223047] p-2.5 flex items-center gap-2.5 ${collapsed ? 'justify-center' : ''}`}>
              <button
                type="button"
                onClick={() => navigate('profile')}
                className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
              >
                <Avatar src={appUser.avatarUrl} name={appUser.fullName || appUser.email} size="sm" />
                {!collapsed && (
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-white truncate">
                      {appUser.fullName || appUser.email}
                    </p>
                    <p className="text-[11px] text-slate-400 truncate">
                      {ROLE_LABELS[appUser.role]}
                    </p>
                  </div>
                )}
              </button>
              {!collapsed && (
                <button
                  onClick={() => void logOut()}
                  aria-label="Sign out"
                  title="Sign out"
                  className="h-8 w-8 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 flex items-center justify-center transition-colors shrink-0"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  // Exact 5 requested mobile bottom navigation tabs: Home, Attendance, Chat, Communities, Profile
  const attendanceBottomTarget: NavId = isSelfServiceRole(appUser?.role)
    ? 'self_portal'
    : isAttendanceOfficerRole(appUser?.role)
      ? 'scanner'
      : 'dashboard';

  const mobileBottomTabs: Array<{ id: NavId; label: string; icon: typeof Home; badge?: number }> = [
    { id: 'social_feed', label: 'Home', icon: Home },
    { id: attendanceBottomTarget, label: 'Attendance', icon: isSelfServiceRole(appUser?.role) ? QrCode : ScanLine },
    { id: 'chat', label: 'Chat', icon: MessageSquare, badge: unreadMessages },
    { id: 'communities', label: 'Communities', icon: Users },
    { id: 'profile', label: 'Profile', icon: UserCircle2 },
  ];

  return (
    <div className="min-h-screen bg-[#F5F7FB] dark:bg-[#0B1120] text-[#101828] dark:text-slate-100 flex">
      {/* Desktop Collapsible Midnight Navy Sidebar */}
      <aside
        className={`no-print hidden lg:block shrink-0 sticky top-0 h-screen transition-[width] duration-200 ease-out ${
          sidebarCollapsed ? 'w-[76px]' : 'w-[258px]'
        }`}
      >
        {renderSidebar(false)}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#101828]/70 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-[276px] max-w-[84vw] h-full z-10 shadow-2xl">
            {renderSidebar(true)}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {gmpQuotaExceeded && (
          <div className="no-print sticky top-0 z-50 border-b border-[#F5A623]/40 bg-amber-50 dark:bg-amber-950/90 px-4 py-2 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between gap-4">
            <span>
              Google Maps quota or authorization limit reached. Map tiles or search suggestions may be temporarily unavailable.{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold underline hover:opacity-80"
              >
                Learn how to resolve this
              </a>
            </span>
            <button onClick={() => setGmpQuotaExceeded(false)} className="font-semibold underline shrink-0">
              Dismiss
            </button>
          </div>
        )}

        {/* Clean Glass Header */}
        <header className="no-print sticky top-0 z-30 h-16 glass-surface border-b border-slate-200/80 dark:border-[#223047] px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden h-10 w-10 rounded-xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#172133] flex items-center justify-center text-slate-700 dark:text-slate-200 shrink-0"
              aria-label="Open menu"
            >
              <Menu className="h-4.5 w-4.5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="truncate hidden sm:inline">{activeOrg?.name ?? 'SAMS'}</span>
                <span className="hidden sm:inline text-slate-300 dark:text-slate-600">/</span>
                <span className="font-display text-sm font-bold text-[#101828] dark:text-white truncate">
                  {activeEntry?.label ?? 'Home Feed'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {organizations.length > 1 && isSuperAdminRole(appUser?.role) && (
              <select
                value={activeOrgId ?? ''}
                onChange={(e) => handleSelectOrg(Number(e.target.value))}
                aria-label="Switch organization"
                className="hidden sm:block px-3 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#172133] text-[#101828] dark:text-slate-100 max-w-[200px] truncate"
              >
                {organizations.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            )}

            <PWAInstallButton compact />

            {visibleNavItems.some((n) => n.id === 'notifications') && (
              <button
                onClick={() => navigate('notifications')}
                aria-label="View notifications"
                className="relative h-10 w-10 rounded-xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#172133] flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#1e2b42] transition-colors"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 h-4.5 min-w-[18px] px-1 rounded-full bg-[#E5484D] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>
            )}

            <button
              onClick={() => setDarkMode((d) => !d)}
              aria-label="Toggle light and dark theme"
              className="h-10 w-10 rounded-xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#172133] flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#1e2b42] transition-colors"
            >
              {darkMode ? <Sun className="h-4 w-4 text-[#F5A623]" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 lg:pb-8">
          {maintenanceBanner && !isSuperAdminRole(appUser?.role) && (
            <div className="no-print mb-5 rounded-xl border border-[#F5A623]/40 bg-[#F5A623]/15 px-4 py-3 text-sm text-[#925e04] dark:text-[#F5A623]">
              {maintenanceBanner}
            </div>
          )}

          {errorBanner && (
            <div className="no-print mb-5 rounded-xl border border-[#E5484D]/30 bg-[#E5484D]/10 px-4 py-3 text-sm text-[#E5484D] dark:text-red-300 flex items-center justify-between gap-4">
              <span>{errorBanner}</span>
              <button onClick={() => setErrorBanner(null)} className="text-xs font-semibold underline shrink-0">
                Dismiss
              </button>
            </div>
          )}

          <div key={activeNav} className="animate-page-enter">
            {activeNav === 'social_feed' && appUser && (
              <SocialFeedView
                orgId={activeOrgId}
                organization={activeOrg}
                currentUser={appUser}
                realtimeTick={realtimeTick}
                onOpenChat={() => navigate('chat')}
                onOpenCommunities={() => navigate('communities')}
                onToast={pushToast}
              />
            )}

            {activeNav === 'chat' && appUser && (
              <ChatView
                orgId={activeOrgId}
                currentUser={appUser}
                onlineUserIds={onlineUserIds}
                initialConversationId={initialChatConvId}
                realtimeTick={realtimeTick}
                wsConnected={wsConnected}
                onToast={pushToast}
              />
            )}

            {activeNav === 'communities' && appUser && (
              <CommunitiesView
                orgId={activeOrgId}
                organization={activeOrg}
                currentUser={appUser}
                realtimeTick={realtimeTick}
                onOpenConversation={(convId) => {
                  setInitialChatConvId(convId);
                  navigate('chat');
                }}
                onToast={pushToast}
              />
            )}

            {activeNav === 'profile' && appUser && (
              <ProfileView
                currentUser={appUser}
                organization={activeOrg}
                darkMode={darkMode}
                onToggleTheme={() => setDarkMode((d) => !d)}
                onOpenSelfPortal={() => navigate('self_portal')}
                onProfileUpdated={() => void loadProfile(activeOrgId ?? undefined)}
                onToast={pushToast}
              />
            )}

            {activeNav === 'moderation' && appUser && (
              <ModerationView
                orgId={activeOrgId}
                currentUser={appUser}
                onUpdated={() => {
                  if (activeOrgId) void loadSocialBootstrap(activeOrgId);
                }}
                onToast={pushToast}
              />
            )}

            {activeNav === 'self_portal' && appUser && (
              <SelfServiceView onToast={pushToast} />
            )}

            {activeNav === 'super_admin' && isSuperAdminRole(appUser?.role) && (
              <SuperAdminView
                onSelectOrg={(id) => {
                  handleSelectOrg(id);
                  setActiveNav('dashboard');
                }}
                onRefreshWorkspace={() => {
                  void loadProfile(activeOrgId ?? undefined);
                  void loadWorkspace();
                }}
                onToast={pushToast}
              />
            )}

            {activeNav === 'security' && appUser && (
              <SecurityCentreView
                orgId={activeOrgId}
                userRole={appUser.role}
                onRefreshProfile={() => void loadProfile(activeOrgId ?? undefined)}
                onToast={pushToast}
              />
            )}

            {activeNav === 'mobile' && (
              <MobileWorkspaceView
                orgId={activeOrgId}
                darkMode={darkMode}
                onToggleTheme={() => setDarkMode((d) => !d)}
                onOpenScanner={() => navigate('scanner')}
                onToast={pushToast}
              />
            )}

            {activeNav === 'dashboard' && appUser && (
              <DashboardView
                orgId={activeOrgId}
                user={appUser}
                userRole={appUser.role}
                assignedDeptName={assignedDeptName}
                people={people}
                summary={summary}
                loading={loading}
                selectedDate={selectedDate}
                onChangeDate={setSelectedDate}
                onNavigate={navigate}
                onRefresh={() => void loadWorkspace()}
                autoRefresh={autoRefresh}
                onToggleAutoRefresh={() => setAutoRefresh((v) => !v)}
                darkMode={darkMode}
                onToast={pushToast}
              />
            )}

            {activeNav === 'scanner' && activeOrg && appUser && (
              <ScannerView
                orgId={activeOrg.id}
                organization={activeOrg}
                people={people}
                recentScans={summary?.recentScans ?? []}
                userRole={appUser.role}
                onScanComplete={() => void loadWorkspace(true)}
                onToast={pushToast}
              />
            )}

            {(activeNav === 'students' || activeNav === 'employees') && activeOrg && appUser && (
              <DirectoryView
                key={activeNav}
                orgId={activeOrg.id}
                people={people}
                departments={departments}
                categoryTypes={categoryTypes}
                schedules={schedules}
                userRole={appUser.role}
                defaultTab={activeNav === 'students' ? 'student' : 'employee'}
                onRefresh={() => void loadWorkspace()}
                onOpenIdCard={(person) => {
                  setSelectedCardId(person.id);
                  setActiveNav('cards');
                }}
                onManageCategories={() => setActiveNav('departments')}
                onToast={pushToast}
              />
            )}

            {activeNav === 'cards' && activeOrg && appUser && (
              <IdCardsView
                organization={activeOrg}
                people={people}
                departments={departments}
                categoryTypes={categoryTypes}
                templates={idTemplates}
                initialSelectedId={selectedCardId}
                userRole={appUser.role}
                onRefresh={() => {
                  void loadProfile(activeOrg.id);
                  void loadWorkspace();
                }}
                onToast={pushToast}
              />
            )}

            {(activeNav === 'records' || activeNav === 'reports') && activeOrg && (
              <ReportsView
                key={activeNav}
                orgId={activeOrg.id}
                organization={activeOrg}
                departments={departments}
                people={people}
                mode={activeNav === 'records' ? 'records' : 'analytics'}
                darkMode={darkMode}
                onToast={pushToast}
              />
            )}

            {activeNav === 'leave' && activeOrg && appUser && (
              <RequestsView
                orgId={activeOrg.id}
                organization={activeOrg}
                people={people}
                requests={requests}
                userRole={appUser.role}
                onRefresh={() => void loadWorkspace()}
                onToast={pushToast}
              />
            )}

            {isSettingsNav && activeOrg && appUser && (
              <SettingsView
                organization={activeOrg}
                organizations={organizations}
                categoryTypes={categoryTypes}
                departments={departments}
                schedules={schedules}
                holidays={holidays}
                notifications={notifications}
                people={people}
                currentUser={appUser}
                activeTab={settingsTabForNav(activeNav)}
                onTabChange={(nextTab) => {
                  const navMap: Record<SettingsTab, NavId> = {
                    organization: 'settings',
                    departments: 'departments',
                    schedules: 'schedules',
                    notifications: 'notifications',
                    users: 'users',
                    audit: 'settings',
                  };
                  setActiveNav(navMap[nextTab]);
                }}
                onRefresh={() => {
                  void loadProfile(activeOrg.id);
                  void loadWorkspace();
                }}
                onSelectOrg={handleSelectOrg}
                onToast={pushToast}
              />
            )}
          </div>
          <SamsFooter compact />
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (5 Core Tabs) */}
      <nav
        aria-label="Mobile navigation"
        className="no-print lg:hidden fixed bottom-0 inset-x-0 z-30 h-16 glass-surface border-t border-slate-200 dark:border-[#223047] grid grid-cols-5 items-center px-1"
      >
        {mobileBottomTabs.map((item) => {
          const Icon = item.icon;
          const active = activeNav === item.id;
          return (
            <button
              key={item.id}
              onClick={() => navigate(item.id)}
              className={`relative flex flex-col items-center justify-center gap-1 h-12 rounded-xl transition-colors ${
                active ? 'text-[#356DF3]' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <div className="relative">
                <Icon className="h-5 w-5" />
                {Boolean(item.badge && item.badge > 0) && (
                  <span className="absolute -top-1.5 -right-2 h-4 min-w-[16px] px-1 rounded-full bg-[#E5484D] text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                    {item.badge}
                  </span>
                )}
              </div>
              <span className="text-[10px] font-medium truncate max-w-[68px]">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <OfflineIndicator />
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
