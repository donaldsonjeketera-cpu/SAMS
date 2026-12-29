import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Camera,
  ShieldCheck,
  Lock,
  Bell,
  Sun,
  Moon,
  LogOut,
  QrCode,
  Ban,
  Check,
  Calendar,
  Building2,
  Save,
} from 'lucide-react';
import { authFetch, logOut } from '../lib/firebase.ts';
import { isSelfServiceRole } from '../lib/rbac.ts';
import { isStudentRole } from '../lib/socialPolicy.ts';
import type { AppUser, Organization, SocialProfile } from '../types.ts';
import { ROLE_LABELS } from '../types.ts';
import { Avatar } from './Avatar.tsx';
import type { ToastTone } from './Toast.tsx';

interface ProfileViewProps {
  currentUser: AppUser;
  organization: Organization | null;
  darkMode: boolean;
  onToggleTheme: () => void;
  onOpenSelfPortal?: () => void;
  onProfileUpdated?: () => void;
  onToast: (title: string, message?: string, tone?: ToastTone) => void;
}

interface BlockedUserItem {
  id: number;
  blockedUserId: number;
  reason: string | null;
  createdAt: string;
  fullName: string | null;
  role: string;
}

const COVER_COLORS = [
  '#101828',
  '#356DF3',
  '#0F766E',
  '#1E3A8A',
  '#047857',
  '#334155',
  '#1D4ED8',
  '#0E7490',
];

export function ProfileView({
  currentUser,
  organization,
  darkMode,
  onToggleTheme,
  onOpenSelfPortal,
  onProfileUpdated,
  onToast,
}: ProfileViewProps) {
  const [profile, setProfile] = useState<SocialProfile | null>(null);
  const [departmentName, setDepartmentName] = useState<string | null>(null);
  const [memberSince, setMemberSince] = useState<string | null>(null);
  const [blocks, setBlocks] = useState<BlockedUserItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Editable fields
  const [displayName, setDisplayName] = useState(currentUser.fullName || '');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(currentUser.avatarUrl ?? null);
  const [coverColor, setCoverColor] = useState('#101828');
  const [bio, setBio] = useState('');
  const [interests, setInterests] = useState('');
  const [allowDirectMessages, setAllowDirectMessages] = useState(true);
  const [showOnlineStatus, setShowOnlineStatus] = useState(true);
  const [showReadReceipts, setShowReadReceipts] = useState(true);
  const [isPrivateProfile, setIsPrivateProfile] = useState(false);
  const [notifyMessages, setNotifyMessages] = useState(true);
  const [notifySocial, setNotifySocial] = useState(true);
  const [notifyAnnouncements, setNotifyAnnouncements] = useState(true);
  const [notifyEvents, setNotifyEvents] = useState(true);

  const isMinorLocked = Boolean(profile?.isMinor || isStudentRole(currentUser.role));

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [pRes, bRes] = await Promise.all([
        authFetch('/api/social/profile'),
        organization ? authFetch(`/api/social/blocks?orgId=${organization.id}`) : Promise.resolve(null),
      ]);
      if (pRes.ok) {
        const d = await pRes.json();
        const prof = d.profile as SocialProfile | null;
        if (prof) {
          setProfile(prof);
          setDisplayName(prof.displayName || currentUser.fullName || '');
          setAvatarUrl(prof.avatarUrl ?? null);
          setCoverColor(prof.coverColor || '#101828');
          setBio(prof.bio ?? '');
          setInterests(prof.interests ?? '');
          setAllowDirectMessages(prof.allowDirectMessages);
          setShowOnlineStatus(prof.showOnlineStatus);
          setShowReadReceipts(prof.showReadReceipts);
          setIsPrivateProfile(prof.isPrivateProfile);
          setNotifyMessages(prof.notifyMessages);
          setNotifySocial(prof.notifySocial);
          setNotifyAnnouncements(prof.notifyAnnouncements);
          setNotifyEvents(prof.notifyEvents);
        }
        setDepartmentName(d.departmentName ?? null);
        setMemberSince(d.memberSince ?? currentUser.createdAt ?? null);
      }
      if (bRes && bRes.ok) {
        const bd = await bRes.json();
        setBlocks(bd.blocks ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [currentUser.fullName, currentUser.createdAt, organization]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleAvatarUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onToast('Unsupported file', 'Choose a PNG, JPEG, or WebP photo.', 'warning');
      return;
    }
    if (file.size > 500 * 1024) {
      onToast('Photo too large', 'Profile photos must be 500 KB or smaller.', 'warning');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setAvatarUrl(reader.result);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (displayName.trim().length < 2) {
      onToast('Name required', 'Enter at least 2 characters for your display name.', 'warning');
      return;
    }
    setSaving(true);
    try {
      const res = await authFetch('/api/social/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          displayName: displayName.trim(),
          avatarUrl,
          coverColor,
          bio: bio.trim() || null,
          interests: interests.trim() || null,
          allowDirectMessages,
          showOnlineStatus,
          showReadReceipts,
          isPrivateProfile: isMinorLocked ? true : isPrivateProfile,
          notifyMessages,
          notifySocial,
          notifyAnnouncements,
          notifyEvents,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        onToast('Could not save profile', d.error, 'error');
        return;
      }
      if (d.profile) setProfile(d.profile);
      onToast('Profile saved', 'Your preferences and privacy controls are up to date.', 'success');
      onProfileUpdated?.();
    } finally {
      setSaving(false);
    }
  };

  const handleUnblock = async (blockedUserId: number, name: string | null) => {
    const res = await authFetch(`/api/social/blocks/${blockedUserId}`, { method: 'DELETE' });
    if (res.ok) {
      setBlocks((prev) => prev.filter((b) => b.blockedUserId !== blockedUserId));
      onToast('User unblocked', name ? `${name} has been unblocked.` : undefined, 'info');
    } else {
      onToast('Could not unblock user', undefined, 'error');
    }
  };

  if (loading && !profile) {
    return (
      <div className="rounded-3xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] p-8 text-center text-sm text-slate-500">
        Loading your SAMS profile...
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Identity Header Card */}
      <section className="rounded-3xl bg-white dark:bg-[#101828] border border-slate-200/90 dark:border-[#223047] overflow-hidden shadow-sm">
        <div
          className="h-32 sm:h-36 relative transition-colors"
          style={{ backgroundColor: coverColor }}
        >
          <div className="absolute inset-0 bg-gradient-to-t from-[#101828]/60 via-transparent to-transparent" />
          <div className="absolute bottom-3 right-4 flex items-center gap-1.5">
            {COVER_COLORS.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => setCoverColor(hex)}
                aria-label={`Choose cover color ${hex}`}
                className={`h-6 w-6 rounded-full border-2 transition-transform hover:scale-110 flex items-center justify-center ${
                  coverColor === hex ? 'border-white scale-110' : 'border-white/40'
                }`}
                style={{ backgroundColor: hex }}
              >
                {coverColor === hex && <Check className="h-3 w-3 text-white" />}
              </button>
            ))}
          </div>
        </div>

        <div className="px-6 pb-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 -mt-12 relative">
            <div className="flex items-end gap-4">
              <div className="relative shrink-0">
                <div className="rounded-full p-1 bg-white dark:bg-[#101828] shadow-md">
                  <Avatar src={avatarUrl} name={displayName || currentUser.email} size="xl" />
                </div>
                <label
                  title="Upload profile photo"
                  className="absolute bottom-0 right-0 h-8 w-8 rounded-full bg-[#356DF3] hover:bg-[#2558D9] text-white flex items-center justify-center shadow-md cursor-pointer transition-colors"
                >
                  <Camera className="h-4 w-4" />
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={handleAvatarUpload}
                  />
                </label>
              </div>
              <div className="pb-1 min-w-0">
                <h1 className="font-display text-xl sm:text-2xl font-bold text-[#101828] dark:text-white truncate">
                  {displayName || currentUser.fullName || currentUser.email}
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {ROLE_LABELS[currentUser.role]}
                  {departmentName ? ` · ${departmentName}` : ''}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isSelfServiceRole(currentUser.role) && onOpenSelfPortal && (
                <button
                  type="button"
                  onClick={onOpenSelfPortal}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white text-xs font-semibold transition-colors"
                >
                  <QrCode className="h-3.5 w-3.5" />
                  My QR Badge
                </button>
              )}
              <button
                type="button"
                onClick={onToggleTheme}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-[#223047] hover:bg-slate-50 dark:hover:bg-[#172133] text-xs font-semibold text-[#101828] dark:text-slate-200 transition-colors"
              >
                {darkMode ? <Sun className="h-3.5 w-3.5 text-[#F5A623]" /> : <Moon className="h-3.5 w-3.5" />}
                {darkMode ? 'Light Mode' : 'Dark Mode'}
              </button>
              <button
                type="button"
                onClick={() => void logOut()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E5484D]/30 text-[#E5484D] hover:bg-[#E5484D]/10 text-xs font-semibold transition-colors"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-[#1f2c42] pt-4">
            <span className="inline-flex items-center gap-1.5">
              <Building2 className="h-3.5 w-3.5 text-[#356DF3]" />
              {organization?.name ?? 'No organisation linked yet'}
            </span>
            {memberSince && (
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-[#22C7E8]" />
                Member since {new Date(memberSince).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}
              </span>
            )}
            {isMinorLocked && (
              <span className="inline-flex items-center gap-1.5 text-[#16A36A] font-medium">
                <ShieldCheck className="h-3.5 w-3.5" />
                Student safeguarding privacy active
              </span>
            )}
          </div>
        </div>
      </section>

      <form onSubmit={handleSave} className="grid lg:grid-cols-12 gap-6">
        {/* Profile Details */}
        <section className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#101828] border border-slate-200/90 dark:border-[#223047] p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold text-[#101828] dark:text-white">
              Profile Information
            </h2>
            {avatarUrl && (
              <button
                type="button"
                onClick={() => setAvatarUrl(null)}
                className="text-xs font-medium text-[#E5484D] hover:underline"
              >
                Remove photo
              </button>
            )}
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">
                Display Name
              </label>
              <input
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                required
                minLength={2}
                maxLength={80}
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">
                Email Address
              </label>
              <input
                value={currentUser.email}
                disabled
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-slate-100 dark:bg-[#0f1729] text-slate-500 cursor-not-allowed"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">
                Short Bio
              </label>
              <textarea
                rows={3}
                maxLength={300}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Share a brief introduction with your school or workplace community..."
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] resize-none"
              />
              <p className="text-[11px] text-slate-400 text-right mt-0.5 tabular-nums">{bio.length}/300</p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">
                Subjects, Clubs or Interests
              </label>
              <input
                maxLength={240}
                value={interests}
                onChange={(e) => setInterests(e.target.value)}
                placeholder="e.g. Science Club, Robotics, Athletics, Design"
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
              />
            </div>
          </div>

          <div className="pt-2">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white text-sm font-semibold shadow-sm shadow-[#356DF3]/25 transition-colors disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Saving...' : 'Save Profile & Preferences'}
            </button>
          </div>
        </section>

        {/* Privacy & Notification Toggles */}
        <div className="lg:col-span-5 space-y-5">
          <section className="rounded-2xl bg-white dark:bg-[#101828] border border-slate-200/90 dark:border-[#223047] p-5 space-y-3.5">
            <div className="flex items-center gap-2">
              <Lock className="h-4 w-4 text-[#356DF3]" />
              <h2 className="font-display text-sm font-bold text-[#101828] dark:text-white">
                Privacy & Messaging
              </h2>
            </div>

            {[
              {
                label: 'Allow direct messages',
                desc: 'Let authorised members start 1:1 chats (subject to org safeguarding policy).',
                checked: allowDirectMessages,
                onChange: setAllowDirectMessages,
                locked: false,
              },
              {
                label: 'Show online status',
                desc: 'Display active presence dot inside chat and member lists.',
                checked: showOnlineStatus,
                onChange: setShowOnlineStatus,
                locked: false,
              },
              {
                label: 'Show read receipts',
                desc: 'Show double-check marks when you read messages.',
                checked: showReadReceipts,
                onChange: setShowReadReceipts,
                locked: false,
              },
              {
                label: 'Private profile',
                desc: isMinorLocked
                  ? 'Locked on automatically for student safeguarding.'
                  : 'Hide bio and interests from peers outside your groups.',
                checked: isMinorLocked ? true : isPrivateProfile,
                onChange: setIsPrivateProfile,
                locked: isMinorLocked,
              },
            ].map((item) => (
              <div key={item.label} className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#101828] dark:text-slate-100">{item.label}</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{item.desc}</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={item.checked}
                  disabled={item.locked}
                  onClick={() => item.onChange(!item.checked)}
                  className={`relative h-6 w-11 rounded-full transition-colors shrink-0 disabled:opacity-60 ${
                    item.checked ? 'bg-[#356DF3]' : 'bg-slate-200 dark:bg-[#223047]'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                      item.checked ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            ))}
          </section>

          <section className="rounded-2xl bg-white dark:bg-[#101828] border border-slate-200/90 dark:border-[#223047] p-5 space-y-3.5">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-[#22C7E8]" />
              <h2 className="font-display text-sm font-bold text-[#101828] dark:text-white">
                In-App Notifications
              </h2>
            </div>

            {[
              { label: 'Direct & group messages', checked: notifyMessages, onChange: setNotifyMessages },
              { label: 'Likes, reactions & comments', checked: notifySocial, onChange: setNotifySocial },
              { label: 'Official announcements', checked: notifyAnnouncements, onChange: setNotifyAnnouncements },
              { label: 'Events & reminders', checked: notifyEvents, onChange: setNotifyEvents },
            ].map((item) => (
              <div key={item.label} className="flex items-center justify-between gap-3">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{item.label}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={item.checked}
                  onClick={() => item.onChange(!item.checked)}
                  className={`relative h-6 w-11 rounded-full transition-colors shrink-0 ${
                    item.checked ? 'bg-[#356DF3]' : 'bg-slate-200 dark:bg-[#223047]'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                      item.checked ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            ))}
          </section>
        </div>
      </form>

      {/* Blocked Users */}
      {organization && (
        <section className="rounded-2xl bg-white dark:bg-[#101828] border border-slate-200/90 dark:border-[#223047] p-6 space-y-3">
          <div className="flex items-center gap-2">
            <Ban className="h-4 w-4 text-[#E5484D]" />
            <h2 className="font-display text-base font-bold text-[#101828] dark:text-white">
              Blocked Members ({blocks.length})
            </h2>
          </div>
          {blocks.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              You have not blocked anyone in {organization.name}. You can block or report members directly inside any conversation.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1f2c42]">
              {blocks.map((b) => (
                <div key={b.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-[#101828] dark:text-white">
                      {b.fullName || 'Member'}
                    </p>
                    <p className="text-xs text-slate-500 capitalize">
                      {b.role.replace(/_/g, ' ')}
                      {b.reason ? ` · ${b.reason}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleUnblock(b.blockedUserId, b.fullName)}
                    className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-[#223047] hover:bg-slate-50 dark:hover:bg-[#172133] text-xs font-semibold"
                  >
                    Unblock
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
