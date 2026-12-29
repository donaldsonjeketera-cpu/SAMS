import { useCallback, useEffect, useState } from 'react';
import {
  Home,
  ScanLine,
  Users,
  Bell,
  Clock,
  AlertTriangle,
  CheckCircle2,
  UserX,
  RefreshCw,
  ArrowRight,
  Moon,
  Sun,
  History,
  FileEdit,
  X,
  Send,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { SAMS_BRAND } from '../lib/brand.ts';
import type { MobileHistoryItem, MobileHomeData } from '../types.ts';
import { SamsAppIcon } from './SamsBrand.tsx';
import { Avatar } from './Avatar.tsx';
import type { ToastTone } from './Toast.tsx';

interface MobileWorkspaceViewProps {
  orgId: number | null;
  darkMode: boolean;
  onToggleTheme: () => void;
  onOpenScanner: () => void;
  onToast: (title: string, message?: string, tone?: ToastTone) => void;
}

type MobileTab = 'home' | 'roster' | 'history' | 'correct' | 'alerts';

export function MobileWorkspaceView({
  orgId,
  darkMode,
  onToggleTheme,
  onOpenScanner,
  onToast,
}: MobileWorkspaceViewProps) {
  const [tab, setTab] = useState<MobileTab>('home');
  const [data, setData] = useState<MobileHomeData | null>(null);
  const [history, setHistory] = useState<MobileHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [clock, setClock] = useState(() => new Date());
  const [search, setSearch] = useState('');
  const [selectedPerson, setSelectedPerson] = useState<MobileHomeData['roster'][number] | null>(null);

  // Quick correction form state
  const [corrPersonId, setCorrPersonId] = useState('');
  const [corrDate, setCorrDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [corrIn, setCorrIn] = useState('');
  const [corrOut, setCorrOut] = useState('');
  const [corrReason, setCorrReason] = useState('');
  const [submittingCorr, setSubmittingCorr] = useState(false);

  useEffect(() => {
    const id = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const loadHome = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    try {
      const [homeRes, histRes] = await Promise.all([
        authFetch(`/api/mobile/home?orgId=${orgId}`),
        authFetch(`/api/mobile/history?orgId=${orgId}`),
      ]);
      if (homeRes.ok) {
        setData(await homeRes.json());
      } else {
        onToast('Could not load mobile view', undefined, 'error');
      }
      if (histRes.ok) {
        const hd = await histRes.json();
        setHistory(hd.history ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [orgId, onToast]);

  useEffect(() => {
    void loadHome();
  }, [loadHome]);

  const handleSubmitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId || !corrPersonId || !corrReason.trim()) return;
    setSubmittingCorr(true);
    try {
      const res = await authFetch('/api/mobile/correction', {
        method: 'POST',
        body: JSON.stringify({
          organizationId: orgId,
          personId: Number(corrPersonId),
          targetDate: corrDate,
          requestedClockIn: corrIn || null,
          requestedClockOut: corrOut || null,
          reason: corrReason.trim(),
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        onToast('Correction failed', d.error, 'error');
        return;
      }
      onToast('Correction submitted', 'Administrators have been notified for review.', 'success');
      setCorrReason('');
      setCorrIn('');
      setCorrOut('');
      await loadHome();
      setTab('alerts');
    } finally {
      setSubmittingCorr(false);
    }
  };

  const filteredRoster = (data?.roster ?? []).filter((r) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return `${r.fullName} ${r.personCode} ${r.departmentName ?? ''} ${r.classOrGrade ?? ''} ${r.jobTitle ?? ''}`
      .toLowerCase()
      .includes(q);
  });

  const statusBadge = (status: string) => {
    if (status === 'present' || status === 'clocked_out')
      return 'bg-[#16A36A]/15 text-[#16A36A]';
    if (status === 'late')
      return 'bg-[#F5A623]/15 text-[#b87609] dark:text-[#F5A623]';
    if (status === 'on_leave')
      return 'bg-[#356DF3]/15 text-[#356DF3] dark:text-[#22C7E8]';
    return 'bg-[#E5484D]/15 text-[#E5484D]';
  };

  return (
    <div className="max-w-lg mx-auto space-y-4 pb-6">
      {/* Branded Mobile Header Frame */}
      <div className="rounded-3xl bg-[#101828] border border-[#223047] p-5 text-white shadow-xl shadow-[#101828]/15 relative overflow-hidden">
        <div className="pointer-events-none absolute -right-12 -top-12 h-40 w-40 rounded-full bg-[#356DF3]/30 blur-2xl" />
        <div className="relative flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <SamsAppIcon size="sm" className="ring-1 ring-white/15" />
            <div className="min-w-0">
              <p className="text-[10px] font-bold tracking-[0.12em] text-[#22C7E8] uppercase">
                {data?.isSchool ? 'Teacher Mobile' : 'Supervisor Mobile'}
              </p>
              <h1 className="font-display text-base font-bold truncate">
                {data?.assignedScopeName ?? 'Loading scope...'}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={onToggleTheme}
              aria-label="Toggle theme"
              className="h-9 w-9 rounded-xl bg-white/10 hover:bg-white/15 flex items-center justify-center"
            >
              {darkMode ? <Sun className="h-4 w-4 text-[#F5A623]" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              onClick={() => void loadHome()}
              aria-label="Refresh"
              className="h-9 w-9 rounded-xl bg-white/10 hover:bg-white/15 flex items-center justify-center"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <div className="relative mt-4 pt-4 border-t border-white/10 flex items-end justify-between gap-3">
          <div>
            <p className="font-mono text-2xl font-semibold tabular-nums">
              {clock.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </p>
            <p className="text-[11px] text-slate-300">{SAMS_BRAND.mobileTagline}</p>
          </div>
          <button
            onClick={onOpenScanner}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white text-xs font-semibold shadow-lg shadow-[#356DF3]/35"
          >
            <ScanLine className="h-4 w-4" />
            Quick Scan
          </button>
        </div>
      </div>

      {/* Inline Mobile App Navigation Tabs */}
      <div className="grid grid-cols-5 gap-1 rounded-2xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] p-1.5">
        {[
          { id: 'home' as const, label: 'Home', icon: Home },
          { id: 'roster' as const, label: data?.isSchool ? 'Students' : 'Team', icon: Users },
          { id: 'history' as const, label: 'History', icon: History },
          { id: 'correct' as const, label: 'Correct', icon: FileEdit },
          { id: 'alerts' as const, label: 'Alerts', icon: Bell },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`flex flex-col items-center justify-center gap-1 py-2 rounded-xl text-[10px] font-semibold transition-colors ${
                active ? 'bg-[#356DF3] text-white' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span className="truncate max-w-full px-0.5">{item.label}</span>
            </button>
          );
        })}
      </div>

      {tab === 'home' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            {[
              { label: 'Present Rate', value: `${data?.stats.rate ?? 0}%`, tone: 'text-[#356DF3] dark:text-[#22C7E8]', icon: CheckCircle2 },
              { label: 'Present Today', value: data?.stats.present ?? 0, tone: 'text-[#16A36A]', icon: Users },
              { label: 'Late Arrivals', value: data?.stats.late ?? 0, tone: 'text-[#F5A623]', icon: Clock },
              { label: 'Absent Today', value: data?.stats.absent ?? 0, tone: 'text-[#E5484D]', icon: UserX },
            ].map((stat) => {
              const Icon = stat.icon;
              return (
                <div
                  key={stat.label}
                  className="rounded-2xl bg-white dark:bg-[#101828] border border-slate-200/90 dark:border-[#223047] p-4"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      {stat.label}
                    </span>
                    <Icon className={`h-4 w-4 ${stat.tone}`} />
                  </div>
                  <p className={`font-display text-2xl font-bold tabular-nums mt-2 ${stat.tone}`}>
                    {stat.value}
                  </p>
                </div>
              );
            })}
          </div>

          {/* Absent list */}
          <section className="rounded-2xl bg-white dark:bg-[#101828] border border-slate-200/90 dark:border-[#223047] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold text-[#101828] dark:text-white flex items-center gap-2">
                <UserX className="h-4 w-4 text-[#E5484D]" />
                Absent {data?.isSchool ? 'Students' : 'Staff'} ({data?.absentList.length ?? 0})
              </h2>
              <button
                onClick={() => setTab('roster')}
                className="text-[11px] font-semibold text-[#356DF3] inline-flex items-center gap-0.5"
              >
                Full list <ArrowRight className="h-3 w-3" />
              </button>
            </div>
            {(data?.absentList ?? []).length === 0 ? (
              <p className="text-xs text-[#16A36A] py-2">Everyone in scope is accounted for today.</p>
            ) : (
              <div className="space-y-2">
                {(data?.absentList ?? []).slice(0, 6).map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-3 rounded-xl bg-[#F5F7FB] dark:bg-[#172133] px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#101828] dark:text-white truncate">
                        {p.fullName}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {p.personCode} · {p.classOrGrade || p.jobTitle || p.departmentName || 'General'}
                      </p>
                    </div>
                    {(p.guardianPhone || p.phone) && (
                      <span className="text-[10px] font-mono text-slate-500 shrink-0">
                        {p.guardianPhone || p.phone}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Late list */}
          <section className="rounded-2xl bg-white dark:bg-[#101828] border border-slate-200/90 dark:border-[#223047] p-4 space-y-3">
            <h2 className="font-display text-sm font-bold text-[#101828] dark:text-white flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-[#F5A623]" />
              Late Arrivals ({data?.lateList.length ?? 0})
            </h2>
            {(data?.lateList ?? []).length === 0 ? (
              <p className="text-xs text-slate-500 py-1">No late arrivals recorded today.</p>
            ) : (
              <div className="space-y-2">
                {(data?.lateList ?? []).map((l) => (
                  <div
                    key={l.id}
                    className="flex items-center justify-between rounded-xl bg-[#F5A623]/10 px-3 py-2.5"
                  >
                    <div>
                      <p className="text-xs font-semibold text-[#101828] dark:text-white">{l.fullName}</p>
                      <p className="text-[11px] text-slate-500">{l.departmentName || l.personCode}</p>
                    </div>
                    <span className="text-xs font-mono font-bold text-[#b87609] dark:text-[#F5A623]">
                      +{l.lateMinutes}m
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'roster' && (
        <div className="rounded-2xl bg-white dark:bg-[#101828] border border-slate-200/90 dark:border-[#223047] p-4 space-y-3">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Search ${data?.isSchool ? 'students' : 'team members'}...`}
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs"
          />
          <div className="space-y-2 max-h-[55vh] overflow-y-auto">
            {filteredRoster.map((person) => (
              <button
                type="button"
                key={person.id}
                onClick={() => setSelectedPerson(person)}
                className="w-full text-left flex items-center justify-between gap-3 rounded-xl bg-[#F5F7FB] dark:bg-[#172133] hover:bg-slate-200/60 dark:hover:bg-[#1f2c42] px-3 py-2.5 transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Avatar src={person.photoUrl} name={person.fullName} size="sm" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#101828] dark:text-white truncate">
                      {person.fullName}
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">
                      {person.personCode} · {person.classOrGrade || person.jobTitle || person.departmentName}
                    </p>
                  </div>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase shrink-0 ${statusBadge(person.todayStatus)}`}
                >
                  {person.todayStatus.replace('_', ' ')}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {tab === 'history' && (
        <div className="rounded-2xl bg-white dark:bg-[#101828] border border-slate-200/90 dark:border-[#223047] p-4 space-y-3">
          <h2 className="font-display text-sm font-bold text-[#101828] dark:text-white">
            Recent Attendance History
          </h2>
          {history.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">No recent attendance logs found in your scope.</p>
          ) : (
            <div className="space-y-2 max-h-[55vh] overflow-y-auto">
              {history.map((h) => (
                <div
                  key={h.id}
                  className="rounded-xl bg-[#F5F7FB] dark:bg-[#172133] px-3 py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#101828] dark:text-white truncate">
                      {h.fullName}
                    </p>
                    <p className="text-[11px] text-slate-500 font-mono">
                      {h.date} · {h.departmentName || h.personCode}
                    </p>
                    <p className="text-[10px] text-slate-400 font-mono mt-0.5">
                      In: {h.clockInAt ? new Date(h.clockInAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'} · Out: {h.clockOutAt ? new Date(h.clockOutAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}
                    </p>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase shrink-0 ${statusBadge(h.status)}`}
                  >
                    {h.status.replace('_', ' ')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'correct' && (
        <form
          onSubmit={handleSubmitCorrection}
          className="rounded-2xl bg-white dark:bg-[#101828] border border-slate-200/90 dark:border-[#223047] p-4 space-y-3"
        >
          <h2 className="font-display text-sm font-bold text-[#101828] dark:text-white">
            Submit Attendance Correction
          </h2>
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              {data?.isSchool ? 'Student' : 'Team Member'}
            </label>
            <select
              required
              value={corrPersonId}
              onChange={(e) => setCorrPersonId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs"
            >
              <option value="">Select a person...</option>
              {(data?.roster ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.fullName} ({p.personCode})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Date</label>
            <input
              required
              type="date"
              value={corrDate}
              onChange={(e) => setCorrDate(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs"
            />
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Requested In</label>
              <input
                type="time"
                value={corrIn}
                onChange={(e) => setCorrIn(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Requested Out</label>
              <input
                type="time"
                value={corrOut}
                onChange={(e) => setCorrOut(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs"
              />
            </div>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Reason</label>
            <textarea
              required
              rows={3}
              minLength={3}
              value={corrReason}
              onChange={(e) => setCorrReason(e.target.value)}
              placeholder="Briefly explain why this attendance record should be adjusted..."
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs resize-none"
            />
          </div>
          <button
            type="submit"
            disabled={submittingCorr}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white text-xs font-semibold disabled:opacity-60"
          >
            <Send className="h-3.5 w-3.5" />
            {submittingCorr ? 'Submitting...' : 'Submit Correction Request'}
          </button>
        </form>
      )}

      {tab === 'alerts' && (
        <div className="space-y-3">
          {(data?.pendingRequests ?? []).length > 0 && (
            <section className="rounded-2xl bg-white dark:bg-[#101828] border border-slate-200/90 dark:border-[#223047] p-4 space-y-2">
              <h2 className="font-display text-sm font-bold text-[#101828] dark:text-white">
                Pending Requests ({data?.pendingRequests.length})
              </h2>
              {data?.pendingRequests.map((r) => (
                <div key={r.id} className="rounded-xl bg-[#F5F7FB] dark:bg-[#172133] p-3 text-xs">
                  <p className="font-semibold text-[#101828] dark:text-white">
                    {r.fullName} · {r.requestType.toUpperCase()}
                  </p>
                  <p className="text-slate-500 mt-0.5">{r.reason}</p>
                </div>
              ))}
            </section>
          )}

          <section className="rounded-2xl bg-white dark:bg-[#101828] border border-slate-200/90 dark:border-[#223047] p-4 space-y-2">
            <h2 className="font-display text-sm font-bold text-[#101828] dark:text-white">
              Recent Notifications
            </h2>
            {(data?.notifications ?? []).length === 0 ? (
              <p className="text-xs text-slate-500">No recent notifications.</p>
            ) : (
              data?.notifications.map((n) => (
                <div key={n.id} className="rounded-xl bg-[#F5F7FB] dark:bg-[#172133] p-3 text-xs">
                  <p className="font-semibold text-[#101828] dark:text-white">{n.title}</p>
                  <p className="text-slate-500 mt-0.5">{n.message}</p>
                </div>
              ))
            )}
            <p className="text-[11px] text-slate-500 pt-2 border-t border-slate-100 dark:border-[#1f2c42]">
              In-app attendance notifications are always free for schools. Optional external SMS or WhatsApp carrier gateways, if connected by an organisation, are billed directly by that carrier.
            </p>
          </section>
        </div>
      )}

      {/* Profile Bottom-Sheet Modal */}
      {selectedPerson && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div
            className="fixed inset-0 bg-[#101828]/60 backdrop-blur-xs"
            onClick={() => setSelectedPerson(null)}
          />
          <div className="relative z-10 w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <Avatar src={selectedPerson.photoUrl} name={selectedPerson.fullName} size="lg" />
                <div className="min-w-0">
                  <h3 className="font-display text-base font-bold text-[#101828] dark:text-white truncate">
                    {selectedPerson.fullName}
                  </h3>
                  <p className="text-xs text-slate-500 font-mono">{selectedPerson.personCode}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPerson(null)}
                aria-label="Close profile"
                className="h-8 w-8 rounded-xl hover:bg-slate-100 dark:hover:bg-[#172133] flex items-center justify-center text-slate-500"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-xl bg-[#F5F7FB] dark:bg-[#172133] p-3">
                <p className="text-[10px] font-semibold uppercase text-slate-400">Status Today</p>
                <p className="font-bold capitalize text-[#101828] dark:text-white mt-0.5">
                  {selectedPerson.todayStatus.replace('_', ' ')}
                </p>
              </div>
              <div className="rounded-xl bg-[#F5F7FB] dark:bg-[#172133] p-3">
                <p className="text-[10px] font-semibold uppercase text-slate-400">Group / Role</p>
                <p className="font-bold text-[#101828] dark:text-white mt-0.5 truncate">
                  {selectedPerson.classOrGrade || selectedPerson.jobTitle || selectedPerson.departmentName || 'General'}
                </p>
              </div>
              <div className="rounded-xl bg-[#F5F7FB] dark:bg-[#172133] p-3">
                <p className="text-[10px] font-semibold uppercase text-slate-400">Clock In</p>
                <p className="font-mono font-semibold text-[#101828] dark:text-white mt-0.5">
                  {selectedPerson.clockInAt
                    ? new Date(selectedPerson.clockInAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                    : '—'}
                </p>
              </div>
              <div className="rounded-xl bg-[#F5F7FB] dark:bg-[#172133] p-3">
                <p className="text-[10px] font-semibold uppercase text-slate-400">Clock Out</p>
                <p className="font-mono font-semibold text-[#101828] dark:text-white mt-0.5">
                  {selectedPerson.clockOutAt
                    ? new Date(selectedPerson.clockOutAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                    : '—'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setCorrPersonId(String(selectedPerson.id));
                setSelectedPerson(null);
                setTab('correct');
              }}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white text-xs font-semibold"
            >
              <FileEdit className="h-3.5 w-3.5" />
              Submit Correction
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
