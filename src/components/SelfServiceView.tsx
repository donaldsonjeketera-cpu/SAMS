import { useCallback, useEffect, useState, type FormEvent } from 'react';
import QRCode from 'qrcode';
import {
  CheckCircle2,
  Clock,
  AlertTriangle,
  QrCode,
  Send,
  Calendar,
  MapPin,
  ShieldCheck,
  UserCircle2,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { SelfPortalData } from '../types.ts';
import { Avatar } from './Avatar.tsx';
import type { ToastTone } from './Toast.tsx';

interface SelfServiceViewProps {
  onToast: (title: string, message?: string, tone?: ToastTone) => void;
}

export function SelfServiceView({ onToast }: SelfServiceViewProps) {
  const [data, setData] = useState<SelfPortalData | null>(null);
  const [loading, setLoading] = useState(true);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  const [requestType, setRequestType] = useState<'correction' | 'leave'>('correction');
  const [targetDate, setTargetDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState('');
  const [requestedClockIn, setRequestedClockIn] = useState('');
  const [requestedClockOut, setRequestedClockOut] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadPortal = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/self/portal');
      if (!res.ok) {
        onToast('Could not load your portal', undefined, 'error');
        return;
      }
      const d = (await res.json()) as SelfPortalData;
      setData(d);
      if (d.person?.qrToken) {
        const url = await QRCode.toDataURL(d.person.qrToken, {
          width: 240,
          margin: 2,
          color: { dark: '#101828', light: '#FFFFFF' },
        });
        setQrDataUrl(url);
      } else {
        setQrDataUrl(null);
      }
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadPortal();
  }, [loadPortal]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) return;
    setSubmitting(true);
    try {
      const res = await authFetch('/api/self/correction', {
        method: 'POST',
        body: JSON.stringify({
          requestType,
          targetDate,
          endDate: requestType === 'leave' && endDate ? endDate : null,
          requestedClockIn: requestType === 'correction' && requestedClockIn ? requestedClockIn : null,
          requestedClockOut: requestType === 'correction' && requestedClockOut ? requestedClockOut : null,
          reason: reason.trim(),
        }),
      });
      const body = await res.json();
      if (!res.ok) {
        onToast('Could not submit request', body.error, 'error');
        return;
      }
      onToast('Request submitted', 'Your administrator will review it shortly.', 'success');
      setReason('');
      setRequestedClockIn('');
      setRequestedClockOut('');
      setEndDate('');
      await loadPortal();
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="rounded-3xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] p-8 text-center text-sm text-slate-500">
        Loading your personal attendance portal...
      </div>
    );
  }

  if (!data?.person) {
    return (
      <div className="max-w-2xl mx-auto rounded-3xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] p-8 text-center space-y-4">
        <div className="mx-auto h-14 w-14 rounded-2xl bg-[#356DF3]/10 text-[#356DF3] flex items-center justify-center">
          <UserCircle2 className="h-7 w-7" />
        </div>
        <h1 className="font-display text-xl font-bold text-[#101828] dark:text-white">
          Your Attendance Profile Is Not Linked Yet
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          Ask your school or HR administrator to link your account email to your student or employee record inside{' '}
          <strong>User Management</strong>. Once linked, your private QR badge and personal attendance history will appear here.
        </p>
        {data?.organization?.isFreeSchool && (
          <p className="text-xs font-semibold text-[#16A36A]">
            Free School Access Active · Your school account has zero fees.
          </p>
        )}
      </div>
    );
  }

  const { person, organization, stats, records, requests } = data;

  return (
    <div className="space-y-6">
      {/* Header Banner + Digital QR Badge */}
      <div className="grid lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-8 rounded-3xl bg-[#101828] text-white p-6 border border-[#223047] flex flex-col justify-between gap-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <Avatar src={person.photoUrl} name={person.fullName} size="lg" />
              <div>
                <p className="text-xs text-[#22C7E8] font-medium">
                  {organization?.name ?? 'SAMS'}
                  {organization?.isFreeSchool ? ' · Free School Access' : ''}
                </p>
                <h1 className="font-display text-2xl font-bold">{person.fullName}</h1>
                <p className="text-xs text-slate-300 mt-0.5 tabular-nums">
                  {person.personCode} · {person.classOrGrade || person.jobTitle || person.departmentName || person.personType}
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs text-emerald-300">
              <ShieldCheck className="h-4 w-4" />
              Private Attendance View
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-white/10">
            {[
              { label: 'Attendance Rate', value: `${stats.rate}%`, icon: CheckCircle2, tone: 'text-[#22C7E8]' },
              { label: 'Present Days', value: stats.presentDays, icon: Calendar, tone: 'text-emerald-400' },
              { label: 'Late Arrivals', value: stats.lateDays, icon: Clock, tone: 'text-[#F5A623]' },
              { label: 'Absent Days', value: stats.absentDays, icon: AlertTriangle, tone: 'text-[#E5484D]' },
            ].map((stat) => {
              const Icon = stat.icon;
              return (
                <div key={stat.label} className="rounded-2xl bg-white/5 border border-white/10 p-3.5">
                  <div className="flex items-center justify-between text-xs text-slate-300">
                    <span>{stat.label}</span>
                    <Icon className={`h-4 w-4 ${stat.tone}`} />
                  </div>
                  <p className={`font-display text-2xl font-bold tabular-nums mt-1.5 ${stat.tone}`}>
                    {stat.value}
                  </p>
                </div>
              );
            })}
          </div>
        </div>

        {/* Personal QR Badge Card */}
        <div className="lg:col-span-4 rounded-3xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] p-6 flex flex-col items-center justify-center text-center gap-3">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#356DF3] dark:text-[#22C7E8]">
            <QrCode className="h-4 w-4" />
            <span>Personal Check-In QR</span>
          </div>
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt={`QR code for ${person.fullName}`}
              className="h-44 w-44 rounded-2xl border border-slate-200 dark:border-[#223047] bg-white p-2"
            />
          ) : (
            <div className="h-44 w-44 rounded-2xl bg-[#F5F7FB] dark:bg-[#172133] flex items-center justify-center text-xs text-slate-500">
              QR unavailable
            </div>
          )}
          <p className="font-mono text-xs font-semibold text-[#101828] dark:text-white tabular-nums">
            {person.personCode}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Show this badge at the gate or scanner for fast attendance check-in.
          </p>
        </div>
      </div>

      {/* History + Correction / Leave Form */}
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-3xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] p-6 space-y-4">
          <h2 className="font-display text-base font-bold text-[#101828] dark:text-white">
            My Attendance History
          </h2>
          {records.length === 0 ? (
            <p className="text-sm text-slate-500 py-4">No attendance entries recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-[#223047]">
                    <th className="py-2.5 pr-4 font-semibold">Date</th>
                    <th className="py-2.5 pr-4 font-semibold">In</th>
                    <th className="py-2.5 pr-4 font-semibold">Out</th>
                    <th className="py-2.5 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1f2c42]">
                  {records.map((r) => (
                    <tr key={r.id}>
                      <td className="py-3 pr-4 font-mono text-xs tabular-nums">{r.date}</td>
                      <td className="py-3 pr-4 font-mono text-xs tabular-nums">
                        {r.clockInAt ? new Date(r.clockInAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}
                      </td>
                      <td className="py-3 pr-4 font-mono text-xs tabular-nums">
                        {r.clockOutAt ? new Date(r.clockOutAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}
                      </td>
                      <td className="py-3 text-xs">
                        <span className={
                          r.status === 'present'
                            ? 'font-semibold text-[#16A36A]'
                            : r.status === 'late'
                              ? 'font-semibold text-[#b87609] dark:text-[#F5A623]'
                              : r.status === 'on_leave'
                                ? 'font-semibold text-[#356DF3] dark:text-[#22C7E8]'
                                : 'font-semibold text-[#E5484D]'
                        }>
                          {r.status.replace('_', ' ')}
                          {r.lateMinutes > 0 ? ` (+${r.lateMinutes}m)` : ''}
                        </span>
                        {r.isOutOfZone && (
                          <span className="ml-2 inline-flex items-center gap-0.5 text-[11px] text-[#b87609] dark:text-[#F5A623]">
                            <MapPin className="h-3 w-3" /> Out of zone
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 space-y-6">
          <form
            onSubmit={handleSubmit}
            className="rounded-3xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] p-6 space-y-4"
          >
            <h2 className="font-display text-base font-bold text-[#101828] dark:text-white">
              Submit Correction or Leave Request
            </h2>
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#F5F7FB] dark:bg-[#172133] rounded-xl">
              {(['correction', 'leave'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setRequestType(t)}
                  className={`py-2 text-xs font-semibold rounded-lg transition-colors ${
                    requestType === t
                      ? 'bg-[#356DF3] text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {t === 'correction' ? 'Attendance Correction' : 'Leave Request'}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  {requestType === 'leave' ? 'Start Date' : 'Date'}
                </label>
                <input
                  type="date"
                  required
                  value={targetDate}
                  onChange={(e) => setTargetDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs"
                />
              </div>
              {requestType === 'leave' ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    End Date
                  </label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Clock-In Time
                  </label>
                  <input
                    type="time"
                    value={requestedClockIn}
                    onChange={(e) => setRequestedClockIn(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs"
                  />
                </div>
              )}
            </div>
            {requestType === 'correction' && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Clock-Out Time (optional)
                </label>
                <input
                  type="time"
                  value={requestedClockOut}
                  onChange={(e) => setRequestedClockOut(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs"
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Reason *
              </label>
              <textarea
                required
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Explain briefly why you need this update..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <Send className="h-3.5 w-3.5" />
              {submitting ? 'Submitting...' : 'Submit Request'}
            </button>
          </form>

          <div className="rounded-3xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] p-6 space-y-3">
            <h2 className="font-display text-base font-bold text-[#101828] dark:text-white">
              My Requests ({requests.length})
            </h2>
            {requests.length === 0 ? (
              <p className="text-xs text-slate-500">No submitted requests yet.</p>
            ) : (
              <div className="space-y-2.5 max-h-60 overflow-y-auto">
                {requests.map((req) => (
                  <div
                    key={req.id}
                    className="rounded-xl bg-[#F5F7FB] dark:bg-[#172133] p-3 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#101828] dark:text-white capitalize">
                        {req.requestType} · {req.targetDate}
                      </span>
                      <span
                        className={
                          req.status === 'approved'
                            ? 'font-semibold text-[#16A36A] capitalize'
                            : req.status === 'rejected'
                              ? 'font-semibold text-[#E5484D] capitalize'
                              : 'font-semibold text-[#b87609] dark:text-[#F5A623] capitalize'
                        }
                      >
                        {req.status}
                      </span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300">{req.reason}</p>
                    {req.reviewNote && (
                      <p className="text-[11px] text-slate-500">Admin note: {req.reviewNote}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
