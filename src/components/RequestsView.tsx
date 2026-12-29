import { useState } from 'react';
import { Plus, Check, X as XIcon, CalendarOff, Route, ExternalLink, Loader2, MapPin } from 'lucide-react';
import type { CorrectionRequestItem, Organization, Person, UserRole } from '../types.ts';
import { authFetch } from '../lib/firebase.ts';
import type { ToastTone } from './Toast.tsx';

interface CommuteLookupResult {
  summary: string;
  origin: string;
  destination: string;
  places: Array<{ name?: string; url: string }>;
  checkedAt: string;
}

interface RequestsViewProps {
  orgId: number;
  organization?: Organization | null;
  people: Person[];
  requests: CorrectionRequestItem[];
  userRole: UserRole;
  onRefresh: () => void;
  onToast?: (title: string, message?: string, tone?: ToastTone) => void;
}

export function RequestsView({ orgId, organization, people, requests, userRole, onRefresh, onToast }: RequestsViewProps) {
  const [filter, setFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [showNew, setShowNew] = useState(false);
  const [personId, setPersonId] = useState<number>(people[0]?.id ?? 0);
  const [requestType, setRequestType] = useState<'correction' | 'leave'>('leave');
  const [targetDate, setTargetDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState('');
  const [leaveCategory, setLeaveCategory] = useState('sick');
  const [requestedClockIn, setRequestedClockIn] = useState('08:00');
  const [requestedClockOut, setRequestedClockOut] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [commuteOpenId, setCommuteOpenId] = useState<number | null>(null);
  const [commuteOrigin, setCommuteOrigin] = useState('');
  const [commuteLoading, setCommuteLoading] = useState(false);
  const [commuteError, setCommuteError] = useState<string | null>(null);
  const [commuteResults, setCommuteResults] = useState<Record<number, CommuteLookupResult>>({});

  const canReview = ['super_admin', 'org_owner', 'school_owner', 'business_owner', 'admin', 'school_admin', 'hr_management'].includes(userRole);
  const canCheckCommute = [...['super_admin', 'org_owner', 'school_owner', 'business_owner', 'admin', 'school_admin', 'hr_management', 'teacher_supervisor', 'teacher', 'work_supervisor']].includes(userRole);

  const checkCommuteDelay = async (reqItem: CorrectionRequestItem) => {
    const origin = commuteOrigin.trim();
    if (origin.length < 2) {
      setCommuteError('Enter an origin neighborhood, station, or road name.');
      return;
    }
    setCommuteLoading(true);
    setCommuteError(null);
    try {
      const res = await authFetch('/api/maps/commute-delay', {
        method: 'POST',
        body: JSON.stringify({
          organizationId: orgId,
          origin,
          reason: reqItem.reason,
          targetDate: reqItem.targetDate,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setCommuteError(data.error || 'Could not retrieve commute details.');
        return;
      }
      setCommuteResults((prev) => ({ ...prev, [reqItem.id]: data as CommuteLookupResult }));
    } catch {
      setCommuteError('Unable to reach commute lookup service.');
    } finally {
      setCommuteLoading(false);
    }
  };

  const pendingCount = requests.filter((r) => r.status === 'pending').length;
  const approvedCount = requests.filter((r) => r.status === 'approved').length;
  const rejectedCount = requests.filter((r) => r.status === 'rejected').length;

  const visible = requests.filter((r) => filter === 'all' || r.status === filter);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!personId || !reason.trim()) return;
    setSubmitting(true);
    try {
      const res = await authFetch('/api/corrections', {
        method: 'POST',
        body: JSON.stringify({
          organizationId: orgId,
          personId,
          requestType,
          targetDate,
          endDate: requestType === 'leave' && endDate ? endDate : null,
          leaveCategory: requestType === 'leave' ? leaveCategory : null,
          requestedClockIn: requestType === 'correction' ? requestedClockIn || null : null,
          requestedClockOut: requestType === 'correction' ? requestedClockOut || null : null,
          reason: reason.trim(),
        }),
      });
      if (res.ok) {
        setShowNew(false);
        setReason('');
        onToast?.('Request submitted', 'Added to review queue.', 'success');
        onRefresh();
      } else {
        onToast?.('Submission failed', 'Could not save request.', 'error');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleReview = async (id: number, status: 'approved' | 'rejected') => {
    const res = await authFetch(`/api/corrections/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        organizationId: orgId,
        status,
        reviewNote: status === 'approved' ? 'Approved and applied to attendance register.' : 'Declined by management.',
      }),
    });
    if (res.ok) {
      onToast?.(
        status === 'approved' ? 'Request approved' : 'Request declined',
        status === 'approved' ? 'Attendance register updated automatically.' : 'Marked as declined.',
        status === 'approved' ? 'success' : 'info',
      );
      onRefresh();
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#101828] dark:text-white">
            Leave Management
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Review leave requests and time corrections with full audit history
          </p>
        </div>
        <button
          onClick={() => {
            setPersonId(people[0]?.id ?? 0);
            setShowNew((v) => !v);
          }}
          className="px-4 py-2.5 text-xs font-semibold rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white inline-flex items-center gap-2 whitespace-nowrap shrink-0 shadow-sm shadow-[#356DF3]/25 transition-colors"
        >
          <Plus className="h-4 w-4" />
          <span>New Request</span>
        </button>
      </div>

      {/* Summary strip */}
      <div className="grid grid-cols-3 gap-4">
        <div className="rounded-2xl border border-slate-200/90 dark:border-[#223047] bg-white dark:bg-[#101828] p-4">
          <p className="text-xs text-slate-500">Pending Review</p>
          <p className="font-display text-2xl font-bold text-[#F5A623] tabular-nums mt-1">{pendingCount}</p>
        </div>
        <div className="rounded-2xl border border-slate-200/90 dark:border-[#223047] bg-white dark:bg-[#101828] p-4">
          <p className="text-xs text-slate-500">Approved</p>
          <p className="font-display text-2xl font-bold text-[#16A36A] tabular-nums mt-1">{approvedCount}</p>
        </div>
        <div className="rounded-2xl border border-slate-200/90 dark:border-[#223047] bg-white dark:bg-[#101828] p-4">
          <p className="text-xs text-slate-500">Declined</p>
          <p className="font-display text-2xl font-bold text-[#E5484D] tabular-nums mt-1">{rejectedCount}</p>
        </div>
      </div>

      {showNew && (
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#101828] p-5 sm:p-6 space-y-4"
        >
          <h2 className="font-display text-base font-bold text-[#101828] dark:text-white">Submit Leave or Correction</h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Person</label>
              <select value={personId} onChange={(e) => setPersonId(Number(e.target.value))} className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]">
                {people.map((p) => (
                  <option key={p.id} value={p.id}>{p.fullName} ({p.personCode})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Request Type</label>
              <select value={requestType} onChange={(e) => setRequestType(e.target.value as 'correction' | 'leave')} className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]">
                <option value="leave">Leave / Approved Absence</option>
                <option value="correction">Attendance Time Correction</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Target Date</label>
              <input type="date" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]" />
            </div>
            {requestType === 'leave' ? (
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Leave Category</label>
                <select value={leaveCategory} onChange={(e) => setLeaveCategory(e.target.value)} className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]">
                  <option value="sick">Medical / Sick</option>
                  <option value="annual">Annual Leave</option>
                  <option value="excused">Excused Absence</option>
                  <option value="emergency">Emergency</option>
                </select>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Corrected Clock In</label>
                <input type="time" value={requestedClockIn} onChange={(e) => setRequestedClockIn(e.target.value)} className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]" />
              </div>
            )}
          </div>
          {requestType === 'leave' ? (
            <div className="max-w-xs">
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">End Date (optional)</label>
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]" />
            </div>
          ) : (
            <div className="max-w-xs">
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Corrected Clock Out (optional)</label>
              <input type="time" value={requestedClockOut} onChange={(e) => setRequestedClockOut(e.target.value)} className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]" />
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Reason *</label>
            <input required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Provide supporting context" className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowNew(false)} className="px-4 py-2 text-sm rounded-xl border border-slate-200 dark:border-[#223047]">Cancel</button>
            <button type="submit" disabled={submitting} className="px-5 py-2 text-sm font-semibold rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white">
              {submitting ? 'Submitting...' : 'Submit Request'}
            </button>
          </div>
        </form>
      )}

      {/* Filter segmented tabs */}
      <div className="flex items-center gap-1 p-1 rounded-xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] w-fit">
        {(['all', 'pending', 'approved', 'rejected'] as const).map((status) => (
          <button
            key={status}
            onClick={() => setFilter(status)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg capitalize transition-colors whitespace-nowrap shrink-0 ${
              filter === status ? 'bg-[#356DF3] text-white shadow-sm' : 'text-slate-600 dark:text-slate-400 hover:text-[#101828] dark:hover:text-white'
            }`}
          >
            {status}
          </button>
        ))}
      </div>

      <div className="rounded-2xl border border-slate-200/90 dark:border-[#223047] bg-white dark:bg-[#101828] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100 dark:border-[#1f2c42] text-left text-xs font-semibold text-slate-500">
                <th className="py-3.5 px-5">Person</th>
                <th className="py-3.5 px-4">Type</th>
                <th className="py-3.5 px-4">Date</th>
                <th className="py-3.5 px-4">Details</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#1f2c42]">
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-500">
                    <CalendarOff className="h-6 w-6 mx-auto mb-2 opacity-40" />
                    No leave or correction requests in this view.
                  </td>
                </tr>
              ) : (
                visible.map((r) => (
                  <tr key={r.id} className="hover:bg-[#F5F7FB] dark:hover:bg-[#172133]/65 transition-colors">
                    <td className="py-3 px-5">
                      <p className="font-semibold text-[#101828] dark:text-slate-100">{r.fullName}</p>
                      <p className="font-mono text-xs text-slate-500">{r.personCode}</p>
                    </td>
                    <td className="py-3 px-4 text-xs capitalize text-slate-700 dark:text-slate-300">
                      {r.requestType}
                      {r.leaveCategory ? ` · ${r.leaveCategory}` : ''}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs tabular-nums whitespace-nowrap">
                      {r.targetDate}
                      {r.endDate ? ` → ${r.endDate}` : ''}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 max-w-xs">
                      <p>{r.reason}</p>
                      {(r.requestedClockIn || r.requestedClockOut) && (
                        <p className="font-mono mt-0.5 text-slate-500">
                          Requested: {r.requestedClockIn || '—'} / {r.requestedClockOut || '—'}
                        </p>
                      )}
                      {canCheckCommute && r.requestType === 'correction' && (
                        <button
                          type="button"
                          onClick={() => {
                            if (commuteOpenId === r.id) {
                              setCommuteOpenId(null);
                            } else {
                              setCommuteOpenId(r.id);
                              setCommuteError(null);
                              setCommuteOrigin('');
                            }
                          }}
                          className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-[#356DF3] hover:underline"
                        >
                          <Route className="h-3 w-3" />
                          {commuteOpenId === r.id ? 'Hide commute check' : 'Check commute delay'}
                        </button>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs font-semibold capitalize">
                      <span
                        className={
                          r.status === 'approved'
                            ? 'text-[#16A36A]'
                            : r.status === 'rejected'
                              ? 'text-[#E5484D]'
                              : 'text-[#F5A623]'
                        }
                      >
                        {r.status}
                      </span>
                    </td>
                    <td className="py-3 px-5 text-right whitespace-nowrap">
                      {canReview && r.status === 'pending' ? (
                        <div className="inline-flex gap-1.5">
                          <button
                            onClick={() => void handleReview(r.id, 'approved')}
                            className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#16A36A] text-white hover:opacity-90 inline-flex items-center gap-1"
                          >
                            <Check className="h-3 w-3" />
                            Approve
                          </button>
                          <button
                            onClick={() => void handleReview(r.id, 'rejected')}
                            className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#223047] text-[#E5484D] hover:bg-[#E5484D]/10 inline-flex items-center gap-1"
                          >
                            <XIcon className="h-3 w-3" />
                            Decline
                          </button>
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {commuteOpenId !== null && (() => {
          const targetReq = visible.find((x) => x.id === commuteOpenId);
          if (!targetReq) return null;
          const result = commuteResults[targetReq.id];
          return (
            <div className="border-t border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]/70 p-5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <MapPin className="h-4 w-4 text-[#356DF3]" />
                  <h3 className="text-sm font-bold text-[#101828] dark:text-white">
                    Commute Delay Check · {targetReq.fullName} ({targetReq.targetDate})
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setCommuteOpenId(null)}
                  className="text-xs font-semibold text-slate-500 hover:text-[#101828] dark:hover:text-white"
                >
                  Close
                </button>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Destination: {organization?.campusPlaceLabel || organization?.address || organization?.name || 'Campus'}
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void checkCommuteDelay(targetReq);
                }}
                className="flex flex-col sm:flex-row gap-2"
              >
                <input
                  type="text"
                  value={commuteOrigin}
                  onChange={(e) => setCommuteOrigin(e.target.value)}
                  placeholder="Enter origin area, suburb, transit hub, or highway..."
                  className="flex-1 px-3.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#101828]"
                />
                <button
                  type="submit"
                  disabled={commuteLoading}
                  className="px-4 py-2 rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-60 shrink-0"
                >
                  {commuteLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Route className="h-3.5 w-3.5" />}
                  {commuteLoading ? 'Checking Maps...' : 'Lookup Route'}
                </button>
              </form>
              {commuteError && <p className="text-xs text-[#E5484D]">{commuteError}</p>}
              {result && (
                <div className="rounded-xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#101828] p-4 space-y-3">
                  <div className="space-y-1.5 text-xs text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                    {result.summary}
                  </div>
                  {result.places.length > 0 && (
                    <div className="pt-2 border-t border-slate-100 dark:border-[#1f2c42] flex flex-wrap gap-2">
                      {result.places.map((p) => (
                        <a
                          key={p.url}
                          href={p.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#356DF3]/10 text-[#356DF3] dark:text-[#22C7E8] text-[11px] font-semibold hover:opacity-80"
                        >
                          <ExternalLink className="h-3 w-3" />
                          {p.name || 'View on Google Maps'}
                        </a>
                      ))}
                    </div>
                  )}
                  <p className="text-[10px] text-slate-400">
                    Powered by Google Maps grounding · Checked {new Date(result.checkedAt).toLocaleTimeString()}
                  </p>
                </div>
              )}
            </div>
          );
        })()}
      </div>
    </div>
  );
}
