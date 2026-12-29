import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Users,
  Calendar,
  MapPin,
  Plus,
  MessageSquare,
  Lock,
  Globe,
  X,
  Search,
  UserPlus,
  Clock,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { isModeratorRole } from '../lib/socialPolicy.ts';
import { isSchoolOrgType } from '../lib/rbac.ts';
import type { AppUser, Organization, SocialEventItem, SocialGroup, SocialMember } from '../types.ts';
import { ROLE_LABELS } from '../types.ts';
import { Avatar } from './Avatar.tsx';
import type { ToastTone } from './Toast.tsx';

interface CommunitiesViewProps {
  orgId: number | null;
  organization: Organization | null;
  currentUser: AppUser;
  realtimeTick: number;
  onOpenConversation: (conversationId: number) => void;
  onToast: (title: string, message?: string, tone?: ToastTone) => void;
}

export function CommunitiesView({
  orgId,
  organization,
  currentUser,
  realtimeTick,
  onOpenConversation,
  onToast,
}: CommunitiesViewProps) {
  const isMod = isModeratorRole(currentUser.role);
  const isSchool = isSchoolOrgType(organization?.type);

  const [tab, setTab] = useState<'groups' | 'events' | 'members'>('groups');
  const [groups, setGroups] = useState<SocialGroup[]>([]);
  const [events, setEvents] = useState<SocialEventItem[]>([]);
  const [members, setMembers] = useState<SocialMember[]>([]);
  const [search, setSearch] = useState('');

  // Create group modal
  const [groupModal, setGroupModal] = useState(false);
  const [gName, setGName] = useState('');
  const [gType, setGType] = useState<string>(isSchool ? 'class' : 'department');
  const [gDesc, setGDesc] = useState('');
  const [gColor, setGColor] = useState('#356DF3');
  const [gPrivate, setGPrivate] = useState(false);
  const [gApproval, setGApproval] = useState(false);

  // Create event modal
  const [eventModal, setEventModal] = useState(false);
  const [eTitle, setETitle] = useState('');
  const [eDesc, setEDesc] = useState('');
  const [eDate, setEDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [eTime, setETime] = useState('09:00');
  const [eLoc, setELoc] = useState('');
  const [eCat, setECat] = useState(isSchool ? 'academic' : 'company');

  const loadAll = useCallback(async () => {
    if (!orgId) return;
    const [gRes, eRes, mRes] = await Promise.all([
      authFetch(`/api/social/groups?orgId=${orgId}`),
      authFetch(`/api/social/events?orgId=${orgId}`),
      authFetch(`/api/social/members?orgId=${orgId}`),
    ]);
    if (gRes.ok) setGroups((await gRes.json()).groups ?? []);
    if (eRes.ok) setEvents((await eRes.json()).events ?? []);
    if (mRes.ok) setMembers((await mRes.json()).members ?? []);
  }, [orgId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll, realtimeTick]);

  const handleCreateGroup = async (e: FormEvent) => {
    e.preventDefault();
    const res = await authFetch(`/api/social/groups?orgId=${orgId}`, {
      method: 'POST',
      body: JSON.stringify({
        name: gName,
        groupType: gType,
        description: gDesc,
        iconColor: gColor,
        isPrivate: gPrivate,
        requiresApproval: gApproval,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      onToast('Could not create group', d.error, 'error');
      return;
    }
    onToast('Community created', gName, 'success');
    setGroupModal(false);
    setGName('');
    setGDesc('');
    await loadAll();
  };

  const handleJoinGroup = async (group: SocialGroup) => {
    const res = await authFetch(`/api/social/groups/${group.id}/join?orgId=${orgId}`, { method: 'POST' });
    const d = await res.json();
    if (res.ok) {
      onToast(
        d.status === 'pending' ? 'Join request sent' : `Joined ${group.name}`,
        undefined,
        'success',
      );
      await loadAll();
    }
  };

  const handleCreateEvent = async (e: FormEvent) => {
    e.preventDefault();
    const res = await authFetch(`/api/social/events?orgId=${orgId}`, {
      method: 'POST',
      body: JSON.stringify({
        title: eTitle,
        description: eDesc,
        eventDate: eDate,
        eventTime: eTime,
        location: eLoc,
        category: eCat,
      }),
    });
    const d = await res.json();
    if (!res.ok) {
      onToast('Could not publish event', d.error, 'error');
      return;
    }
    onToast('Event published', eTitle, 'success');
    setEventModal(false);
    setETitle('');
    setEDesc('');
    setELoc('');
    await loadAll();
  };

  const startDirectWithMember = async (member: SocialMember) => {
    const res = await authFetch(`/api/social/conversations/direct?orgId=${orgId}`, {
      method: 'POST',
      body: JSON.stringify({ recipientUserId: member.id }),
    });
    const d = await res.json();
    if (!res.ok) {
      onToast('Messaging restricted', d.error, 'error');
      return;
    }
    onOpenConversation(d.conversationId);
  };

  const q = search.trim().toLowerCase();

  return (
    <div className="space-y-6">
      <div className="rounded-3xl bg-[#101828] border border-[#223047] p-6 text-white flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#22C7E8]">
            {isSchool ? 'Private School Social Environment' : 'Private Workplace Community'}
          </p>
          <h1 className="font-display text-2xl font-bold mt-0.5">
            {isSchool ? 'School Communities & Events' : 'Workplace Groups & Events'}
          </h1>
          <p className="text-xs text-slate-300 mt-1">
            {isSchool
              ? 'Noticeboard, classes, clubs, sports, academic groups, and teacher spaces.'
              : 'Departments, teams, projects, company announcements, and celebrations.'}
          </p>
        </div>

        {isMod && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setEventModal(true)}
              className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Calendar className="h-4 w-4" />
              <span>Add Event</span>
            </button>
            <button
              type="button"
              onClick={() => setGroupModal(true)}
              className="px-4 py-2.5 rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Plus className="h-4 w-4" />
              <span>Create Group</span>
            </button>
          </div>
        )}
      </div>

      {/* Tabs + Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] rounded-xl">
          {[
            { id: 'groups' as const, label: 'Groups', icon: Users },
            { id: 'events' as const, label: 'Events', icon: Calendar },
            { id: 'members' as const, label: 'Members', icon: UserPlus },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                  tab === t.id
                    ? 'bg-[#356DF3] text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Search ${tab}...`}
            className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#101828] text-xs"
          />
        </div>
      </div>

      {tab === 'groups' && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {groups
            .filter((g) => !q || `${g.name} ${g.description ?? ''} ${g.groupType}`.toLowerCase().includes(q))
            .map((g) => (
              <div
                key={g.id}
                className="rounded-3xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div
                      className="h-11 w-11 rounded-2xl text-white font-display text-sm font-bold flex items-center justify-center shrink-0"
                      style={{ backgroundColor: g.iconColor || '#356DF3' }}
                    >
                      {g.name.slice(0, 2).toUpperCase()}
                    </div>
                    <span className="text-[11px] text-slate-500 inline-flex items-center gap-1">
                      {g.isPrivate ? <Lock className="h-3 w-3" /> : <Globe className="h-3 w-3" />}
                      {g.isPrivate ? 'Private' : 'Open'}
                    </span>
                  </div>
                  <div>
                    <h3 className="font-display text-base font-bold text-[#101828] dark:text-white">
                      {g.name}
                    </h3>
                    <p className="text-xs text-slate-500 capitalize">
                      {g.groupType.replace('_', ' ')} · {g.memberCount} member{g.memberCount === 1 ? '' : 's'}
                    </p>
                  </div>
                  {g.description && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {g.description}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-[#1f2c42]">
                  {g.myStatus === 'active' ? (
                    g.conversationId && (
                      <button
                        type="button"
                        onClick={() => onOpenConversation(g.conversationId!)}
                        className="flex-1 py-2 px-3 rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                      >
                        <MessageSquare className="h-3.5 w-3.5" />
                        <span>Open Chat</span>
                      </button>
                    )
                  ) : g.myStatus === 'pending' ? (
                    <span className="flex-1 py-2 text-center text-xs font-semibold text-[#b87609] dark:text-[#F5A623]">
                      Approval Pending
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleJoinGroup(g)}
                      className="flex-1 py-2 px-3 rounded-xl bg-[#F5F7FB] dark:bg-[#172133] hover:bg-[#356DF3]/10 text-[#356DF3] dark:text-[#22C7E8] text-xs font-semibold"
                    >
                      {g.requiresApproval ? 'Request to Join' : 'Join Group'}
                    </button>
                  )}
                </div>
              </div>
            ))}
        </div>
      )}

      {tab === 'events' && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {events.length === 0 ? (
            <div className="sm:col-span-2 lg:col-span-3 rounded-3xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] p-10 text-center text-sm text-slate-500">
              No upcoming events scheduled yet.
            </div>
          ) : (
            events
              .filter((e) => !q || `${e.title} ${e.location ?? ''} ${e.category}`.toLowerCase().includes(q))
              .map((ev) => (
                <div
                  key={ev.id}
                  className="rounded-3xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] p-5 space-y-3"
                >
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span className="capitalize font-medium text-[#356DF3] dark:text-[#22C7E8]">
                      {ev.category}
                    </span>
                    <span className="font-mono tabular-nums">{ev.eventDate}</span>
                  </div>
                  <h3 className="font-display text-base font-bold text-[#101828] dark:text-white">
                    {ev.title}
                  </h3>
                  {ev.description && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {ev.description}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 pt-1">
                    {ev.eventTime && (
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5" /> {ev.eventTime}
                      </span>
                    )}
                    {ev.location && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5" /> {ev.location}
                      </span>
                    )}
                  </div>
                </div>
              ))
          )}
        </div>
      )}

      {tab === 'members' && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {members
            .filter((m) => !q || `${m.displayName} ${m.departmentName ?? ''} ${m.role}`.toLowerCase().includes(q))
            .map((m) => (
              <div
                key={m.id}
                className="rounded-3xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] p-5 flex flex-col justify-between gap-4"
              >
                <div className="flex items-center gap-3">
                  <Avatar src={m.avatarUrl} name={m.displayName} size="md" />
                  <div className="min-w-0">
                    <p className="font-display text-sm font-bold text-[#101828] dark:text-white truncate">
                      {m.displayName}
                    </p>
                    <p className="text-xs text-slate-500 truncate">
                      {ROLE_LABELS[m.role]}
                      {m.departmentName ? ` · ${m.departmentName}` : ''}
                    </p>
                    {m.isOnline && <p className="text-[11px] font-medium text-[#16A36A]">Online</p>}
                  </div>
                </div>
                {m.bio && <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">{m.bio}</p>}
                {!m.isSelf && (
                  <button
                    type="button"
                    onClick={() => void startDirectWithMember(m)}
                    className="w-full py-2 rounded-xl bg-[#F5F7FB] dark:bg-[#172133] hover:bg-[#356DF3]/10 text-[#356DF3] dark:text-[#22C7E8] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    <span>Message</span>
                  </button>
                )}
              </div>
            ))}
        </div>
      )}

      {/* Create Group Modal */}
      {groupModal && (
        <div className="fixed inset-0 z-50 bg-[#101828]/70 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateGroup}
            className="w-full max-w-md rounded-3xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-[#101828] dark:text-white">
                Create Community Group
              </h3>
              <button type="button" onClick={() => setGroupModal(false)} className="text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <input required value={gName} onChange={(e) => setGName(e.target.value)} placeholder="Group name" className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-sm" />
            <div className="grid grid-cols-2 gap-3">
              <select value={gType} onChange={(e) => setGType(e.target.value)} className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs">
                <option value="class">Class</option>
                <option value="department">Department</option>
                <option value="teachers">Teachers</option>
                <option value="students">Students</option>
                <option value="sports">Sports Team</option>
                <option value="club">Club / Society</option>
                <option value="project">Project</option>
                <option value="team">Workplace Team</option>
                <option value="school_management">School Management</option>
                <option value="company_management">Company Management</option>
              </select>
              <input type="color" value={gColor} onChange={(e) => setGColor(e.target.value)} className="h-10 w-full rounded-xl border border-slate-200 dark:border-[#223047] bg-transparent cursor-pointer" />
            </div>
            <textarea rows={2} value={gDesc} onChange={(e) => setGDesc(e.target.value)} placeholder="Short group description" className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs" />
            <div className="flex flex-wrap gap-4 text-xs">
              <label className="inline-flex items-center gap-2">
                <input type="checkbox" checked={gPrivate} onChange={(e) => setGPrivate(e.target.checked)} />
                <span>Private group</span>
              </label>
              <label className="inline-flex items-center gap-2">
                <input type="checkbox" checked={gApproval} onChange={(e) => setGApproval(e.target.checked)} />
                <span>Require approval</span>
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setGroupModal(false)} className="px-4 py-2 text-xs text-slate-500">Cancel</button>
              <button type="submit" className="px-5 py-2 rounded-xl bg-[#356DF3] text-white text-xs font-semibold">Create</button>
            </div>
          </form>
        </div>
      )}

      {/* Create Event Modal */}
      {eventModal && (
        <div className="fixed inset-0 z-50 bg-[#101828]/70 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateEvent}
            className="w-full max-w-md rounded-3xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-[#101828] dark:text-white">
                Publish Event
              </h3>
              <button type="button" onClick={() => setEventModal(false)} className="text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <input required value={eTitle} onChange={(e) => setETitle(e.target.value)} placeholder="Event title" className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-sm" />
            <div className="grid grid-cols-2 gap-3">
              <input required type="date" value={eDate} onChange={(e) => setEDate(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs" />
              <input type="time" value={eTime} onChange={(e) => setETime(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <select value={eCat} onChange={(e) => setECat(e.target.value)} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs">
                <option value="academic">Academic</option>
                <option value="sports">Sports</option>
                <option value="club">Club / Activity</option>
                <option value="company">Workplace Event</option>
                <option value="meeting">Meeting</option>
                <option value="holiday">Holiday</option>
              </select>
              <input value={eLoc} onChange={(e) => setELoc(e.target.value)} placeholder="Venue / Location" className="px-3 py-2 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs" />
            </div>
            <textarea rows={2} value={eDesc} onChange={(e) => setEDesc(e.target.value)} placeholder="Event details" className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEventModal(false)} className="px-4 py-2 text-xs text-slate-500">Cancel</button>
              <button type="submit" className="px-5 py-2 rounded-xl bg-[#356DF3] text-white text-xs font-semibold">Publish</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
