import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import { FileDown, FileSpreadsheet, Printer, Filter, Search, ChevronLeft, ChevronRight, Sparkles, Loader2, MapPin } from 'lucide-react';
import type { AttendanceRecord, Department, Organization, Person } from '../types.ts';
import { authFetch } from '../lib/firebase.ts';
import { formatDistanceLabel } from '../lib/geo.ts';
import {
  exportAttendanceCSV,
  exportAttendanceExcel,
  exportAttendancePDF,
  formatDuration,
  formatTimeShort,
} from '../lib/exportUtils.ts';
import { Avatar } from './Avatar.tsx';
import type { ToastTone } from './Toast.tsx';

type ReportPreset =
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'late'
  | 'absent'
  | 'early'
  | 'department'
  | 'individual';

interface ReportsViewProps {
  orgId: number;
  organization: Organization | null;
  departments: Department[];
  people: Person[];
  mode?: 'records' | 'analytics';
  darkMode?: boolean;
  onToast?: (title: string, message?: string, tone?: ToastTone) => void;
}

function addDaysYmd(base: string, days: number): string {
  const d = new Date(`${base}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const PRESETS: Array<{ id: ReportPreset; label: string }> = [
  { id: 'daily', label: 'Daily Register' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'late', label: 'Late Arrivals' },
  { id: 'absent', label: 'Absentees' },
  { id: 'early', label: 'Early Exits' },
  { id: 'department', label: 'By Department' },
  { id: 'individual', label: 'Individual' },
];

export function ReportsView({
  orgId,
  organization,
  departments,
  people,
  mode = 'analytics',
  darkMode = false,
  onToast,
}: ReportsViewProps) {
  const today = new Date().toISOString().slice(0, 10);
  const [preset, setPreset] = useState<ReportPreset>(mode === 'records' ? 'daily' : 'weekly');
  const [startDate, setStartDate] = useState(() => (mode === 'records' ? today : addDaysYmd(today, -6)));
  const [endDate, setEndDate] = useState(today);
  const [departmentId, setDepartmentId] = useState('all');
  const [personType, setPersonType] = useState('all');
  const [personId, setPersonId] = useState('all');
  const [status, setStatus] = useState('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 15;

  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchMode, setSearchMode] = useState<'instant' | 'smart'>('instant');
  const [smartLoading, setSmartLoading] = useState(false);
  const [smartError, setSmartError] = useState<string | null>(null);
  const [smartScores, setSmartScores] = useState<Record<number, number> | null>(null);

  const runSmartAttendanceSearch = async (queryText: string) => {
    const q = queryText.trim();
    if (q.length < 2) {
      setSmartScores(null);
      setSmartError(null);
      return;
    }
    setSmartLoading(true);
    setSmartError(null);
    try {
      const res = await authFetch('/api/smart-search/attendance', {
        method: 'POST',
        body: JSON.stringify({
          organizationId: orgId,
          query: q,
          startDate,
          endDate,
          departmentId: departmentId !== 'all' ? Number(departmentId) : null,
          personType: personType as 'all' | 'student' | 'employee',
          status,
          limit: 80,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSmartScores(null);
        setSmartError(data.error || 'Smart search failed.');
        return;
      }
      const map: Record<number, number> = {};
      for (const m of data.matches ?? []) {
        map[m.id] = m.score;
      }
      setSmartScores(map);
      setPage(1);
    } catch {
      setSmartError('Could not reach semantic search service.');
    } finally {
      setSmartLoading(false);
    }
  };

  const applyPreset = (next: ReportPreset) => {
    setPreset(next);
    setPage(1);
    if (next === 'daily') {
      setStartDate(today);
      setEndDate(today);
      setStatus('all');
    } else if (next === 'weekly') {
      setStartDate(addDaysYmd(today, -6));
      setEndDate(today);
      setStatus('all');
    } else if (next === 'monthly') {
      setStartDate(addDaysYmd(today, -29));
      setEndDate(today);
      setStatus('all');
    } else if (next === 'late') {
      setStatus('late');
    } else if (next === 'absent') {
      setStatus('absent');
    } else if (next === 'early') {
      setStatus('early_departure');
    } else {
      setStatus('all');
    }
  };

  const fetchReport = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        orgId: String(orgId),
        startDate,
        endDate,
      });
      if (departmentId !== 'all') params.set('departmentId', departmentId);
      if (personType !== 'all') params.set('personType', personType);
      if (personId !== 'all') params.set('personId', personId);
      if (status !== 'all') params.set('status', status);
      const res = await authFetch(`/api/attendance?${params.toString()}`);
      const data = await res.json();
      setRecords(data.records ?? []);
    } finally {
      setLoading(false);
    }
  }, [orgId, startDate, endDate, departmentId, personType, personId, status]);

  useEffect(() => {
    void fetchReport();
  }, [fetchReport]);

  const filteredRecords = useMemo(() => {
    if (searchMode === 'smart' && smartScores) {
      return records
        .filter((r) => smartScores[r.id] !== undefined && smartScores[r.id] > 0.25)
        .sort((a, b) => (smartScores[b.id] ?? 0) - (smartScores[a.id] ?? 0));
    }
    if (!search.trim() || searchMode === 'smart') return records;
    const q = search.trim().toLowerCase();
    return records.filter((r) =>
      `${r.fullName} ${r.personCode} ${r.departmentName ?? ''} ${r.status} ${r.isOutOfZone ? 'out of zone geofence' : ''}`.toLowerCase().includes(q),
    );
  }, [records, search, searchMode, smartScores]);

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginated = filteredRecords.slice((safePage - 1) * pageSize, safePage * pageSize);

  const chartByDate = useMemo(() => {
    const map = new Map<string, { date: string; Present: number; Late: number; Absent: number }>();
    for (const r of filteredRecords) {
      const entry = map.get(r.date) ?? { date: r.date.slice(5), Present: 0, Late: 0, Absent: 0 };
      if (r.status === 'present') entry.Present += 1;
      else if (r.status === 'late') entry.Late += 1;
      else if (r.status === 'absent') entry.Absent += 1;
      map.set(r.date, entry);
    }
    return Array.from(map.values()).slice(-14);
  }, [filteredRecords]);

  const title =
    mode === 'records'
      ? 'Attendance Records'
      : PRESETS.find((p) => p.id === preset)?.label ?? 'Reports & Analytics';
  const subtitle = `${startDate} to ${endDate}`;
  const slug = `sams-${preset}-${startDate}-to-${endDate}`;

  const totalLate = filteredRecords.filter((r) => r.status === 'late').length;
  const totalAbsent = filteredRecords.filter((r) => r.status === 'absent').length;
  const totalPresent = filteredRecords.filter((r) => r.status === 'present').length;
  const totalIncomplete = filteredRecords.filter((r) => r.status === 'incomplete').length;

  const axisColor = darkMode ? '#94a3b8' : '#64748b';
  const gridColor = darkMode ? '#1f2c42' : '#e6ebf2';

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#101828] dark:text-white">
            {mode === 'records' ? 'Attendance Records' : 'Reports & Analytics'}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {filteredRecords.length} records · {subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => {
              exportAttendanceCSV(filteredRecords, slug);
              onToast?.('CSV downloaded', `${filteredRecords.length} rows exported.`, 'success');
            }}
            className="px-3.5 py-2.5 text-xs font-semibold rounded-xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#101828] hover:bg-slate-50 dark:hover:bg-[#172133] whitespace-nowrap"
          >
            CSV
          </button>
          <button
            onClick={() => {
              exportAttendanceExcel(filteredRecords, slug);
              onToast?.('Excel downloaded', `${filteredRecords.length} rows exported.`, 'success');
            }}
            className="px-3.5 py-2.5 text-xs font-semibold rounded-xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#101828] hover:bg-slate-50 dark:hover:bg-[#172133] inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Excel
          </button>
          <button
            onClick={() => window.print()}
            className="px-3.5 py-2.5 text-xs font-semibold rounded-xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#101828] hover:bg-slate-50 dark:hover:bg-[#172133] inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5" />
            Print
          </button>
          <button
            onClick={() => {
              void exportAttendancePDF(filteredRecords, organization, title, subtitle);
              onToast?.('PDF exported', `${title} saved.`, 'success');
            }}
            className="px-4 py-2.5 text-xs font-semibold rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white inline-flex items-center gap-1.5 whitespace-nowrap shadow-sm shadow-[#356DF3]/25"
          >
            <FileDown className="h-3.5 w-3.5" />
            Export PDF
          </button>
        </div>
      </div>

      {/* Presets */}
      <div className="no-print flex flex-wrap gap-1.5">
        {PRESETS.map((p) => (
          <button
            key={p.id}
            onClick={() => applyPreset(p.id)}
            className={`px-3.5 py-2 text-xs font-semibold rounded-xl border transition-colors whitespace-nowrap shrink-0 ${
              preset === p.id
                ? 'bg-[#101828] dark:bg-[#356DF3] text-white border-transparent'
                : 'bg-white dark:bg-[#101828] border-slate-200 dark:border-[#223047] text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#172133]'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* Filters */}
      <div className="no-print rounded-2xl border border-slate-200/90 dark:border-[#223047] bg-white dark:bg-[#101828] p-4 grid sm:grid-cols-2 lg:grid-cols-7 gap-3 items-end">
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Start Date</label>
          <input type="date" value={startDate} onChange={(e) => { setStartDate(e.target.value); setPage(1); }} className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] tabular-nums" />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">End Date</label>
          <input type="date" value={endDate} onChange={(e) => { setEndDate(e.target.value); setPage(1); }} className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] tabular-nums" />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Department</label>
          <select value={departmentId} onChange={(e) => { setDepartmentId(e.target.value); setPage(1); }} className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]">
            <option value="all">All</option>
            {departments.map((d) => (
              <option key={d.id} value={String(d.id)}>{d.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Type</label>
          <select value={personType} onChange={(e) => { setPersonType(e.target.value); setPage(1); }} className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]">
            <option value="all">All Types</option>
            <option value="student">Students</option>
            <option value="employee">Employees</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Person</label>
          <select value={personId} onChange={(e) => { setPersonId(e.target.value); setPage(1); }} className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]">
            <option value="all">Everyone</option>
            {people.map((p) => (
              <option key={p.id} value={String(p.id)}>{p.fullName}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Status</label>
          <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]">
            <option value="all">All Statuses</option>
            <option value="present">Present</option>
            <option value="late">Late</option>
            <option value="early_departure">Early Departure</option>
            <option value="absent">Absent</option>
            <option value="incomplete">Incomplete</option>
            <option value="on_leave">On Leave</option>
          </select>
        </div>
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <label className="block text-xs font-medium text-slate-500">Search</label>
            <button
              type="button"
              onClick={() => {
                setSearchMode((m) => (m === 'instant' ? 'smart' : 'instant'));
                setSmartScores(null);
                setSmartError(null);
              }}
              className={`text-[10px] font-bold inline-flex items-center gap-0.5 ${
                searchMode === 'smart' ? 'text-[#356DF3]' : 'text-slate-400 hover:text-[#356DF3]'
              }`}
            >
              <Sparkles className="h-3 w-3" />
              {searchMode === 'smart' ? 'Smart On' : 'Smart'}
            </button>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (searchMode === 'smart') void runSmartAttendanceSearch(search);
            }}
            className="flex items-center gap-1"
          >
            <div className="relative flex-1">
              {smartLoading ? (
                <Loader2 className="h-3.5 w-3.5 text-[#356DF3] animate-spin absolute left-2.5 top-1/2 -translate-y-1/2" />
              ) : searchMode === 'smart' ? (
                <Sparkles className="h-3.5 w-3.5 text-[#356DF3] absolute left-2.5 top-1/2 -translate-y-1/2" />
              ) : (
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              )}
              <input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  if (!e.target.value.trim()) {
                    setSmartScores(null);
                    setSmartError(null);
                  }
                  setPage(1);
                }}
                placeholder={searchMode === 'smart' ? 'late out of zone...' : 'Name or ID...'}
                className="w-full pl-8 pr-2.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
              />
            </div>
            {searchMode === 'smart' && (
              <button
                type="submit"
                disabled={smartLoading || search.trim().length < 2}
                className="px-2.5 py-2 rounded-xl bg-[#356DF3] text-white text-[11px] font-semibold disabled:opacity-50"
              >
                Go
              </button>
            )}
          </form>
          {smartError && <p className="text-[10px] text-[#E5484D]">{smartError}</p>}
        </div>
      </div>

      {/* Summary KPI Row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-slate-200/90 dark:border-[#223047] bg-white dark:bg-[#101828] p-4">
          <p className="text-xs text-slate-500">On Time</p>
          <p className="font-display text-2xl font-bold text-[#16A36A] tabular-nums mt-1">{totalPresent}</p>
        </div>
        <div className="rounded-2xl border border-slate-200/90 dark:border-[#223047] bg-white dark:bg-[#101828] p-4">
          <p className="text-xs text-slate-500">Late Arrivals</p>
          <p className="font-display text-2xl font-bold text-[#F5A623] tabular-nums mt-1">{totalLate}</p>
        </div>
        <div className="rounded-2xl border border-slate-200/90 dark:border-[#223047] bg-white dark:bg-[#101828] p-4">
          <p className="text-xs text-slate-500">Absences</p>
          <p className="font-display text-2xl font-bold text-[#E5484D] tabular-nums mt-1">{totalAbsent}</p>
        </div>
        <div className="rounded-2xl border border-slate-200/90 dark:border-[#223047] bg-white dark:bg-[#101828] p-4">
          <p className="text-xs text-slate-500">Incomplete Logs</p>
          <p className="font-display text-2xl font-bold text-[#101828] dark:text-slate-100 tabular-nums mt-1">{totalIncomplete}</p>
        </div>
      </div>

      {/* Interactive Chart in Analytics mode */}
      {mode === 'analytics' && chartByDate.length > 0 && (
        <div className="no-print rounded-2xl border border-slate-200/90 dark:border-[#223047] bg-white dark:bg-[#101828] p-5">
          <h2 className="font-display text-sm font-bold text-[#101828] dark:text-white mb-4">
            Filtered Period Distribution
          </h2>
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={chartByDate} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
              <XAxis dataKey="date" tick={{ fill: axisColor, fontSize: 11 }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fill: axisColor, fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
              <Tooltip
                contentStyle={{
                  backgroundColor: darkMode ? '#172133' : '#FFFFFF',
                  borderColor: gridColor,
                  borderRadius: 12,
                  fontSize: 12,
                }}
              />
              <Bar dataKey="Present" fill="#356DF3" radius={[5, 5, 0, 0]} />
              <Bar dataKey="Late" fill="#F5A623" radius={[5, 5, 0, 0]} />
              <Bar dataKey="Absent" fill="#E5484D" radius={[5, 5, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* Records Table */}
      <div className="rounded-2xl border border-slate-200/90 dark:border-[#223047] bg-white dark:bg-[#101828] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100 dark:border-[#1f2c42] text-left text-xs font-semibold text-slate-500 dark:text-slate-400">
                <th className="py-3.5 px-5">Person</th>
                <th className="py-3.5 px-4">ID Number</th>
                <th className="py-3.5 px-4">Date</th>
                <th className="py-3.5 px-4">Dept / Class</th>
                <th className="py-3.5 px-4">Clock In</th>
                <th className="py-3.5 px-4">Clock Out</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-5 text-right">Duration</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#1f2c42]">
              {loading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={8} className="px-5 py-3">
                      <div className="h-6 rounded-lg bg-slate-100 dark:bg-[#172133] animate-pulse" />
                    </td>
                  </tr>
                ))
              ) : paginated.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-500">
                    <Filter className="h-5 w-5 mx-auto mb-2 opacity-40" />
                    No attendance records match the selected filters.
                  </td>
                </tr>
              ) : (
                paginated.map((r) => (
                  <tr key={r.id} className="hover:bg-[#F5F7FB] dark:hover:bg-[#172133]/65 transition-colors">
                    <td className="py-3 px-5">
                      <div className="flex items-center gap-2.5">
                        <Avatar src={r.photoUrl} name={r.fullName} size="xs" />
                        <span className="font-semibold text-[#101828] dark:text-slate-100 whitespace-nowrap">{r.fullName}</span>
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      {r.personCode}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs tabular-nums whitespace-nowrap">{r.date}</td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {r.departmentName ?? r.classOrGrade ?? '—'}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs tabular-nums whitespace-nowrap">
                      {formatTimeShort(r.clockInAt)}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs tabular-nums whitespace-nowrap">
                      {formatTimeShort(r.clockOutAt)}
                    </td>
                    <td className="py-3 px-4 text-xs font-semibold whitespace-nowrap capitalize">
                      <div className="flex flex-col gap-1">
                        <span
                          className={
                            r.status === 'present'
                              ? 'text-[#16A36A]'
                              : r.status === 'late' || r.status === 'early_departure' || r.status === 'incomplete'
                                ? 'text-[#F5A623]'
                                : r.status === 'absent'
                                  ? 'text-[#E5484D]'
                                  : 'text-[#356DF3]'
                          }
                        >
                          {r.status.replace('_', ' ')}
                          {r.lateMinutes > 0 ? ` (+${r.lateMinutes}m)` : ''}
                        </span>
                        {r.isOutOfZone && (
                          <span className="inline-flex w-fit items-center gap-1 px-1.5 py-0.5 rounded-full bg-[#F5A623]/15 text-[#9c6508] dark:text-[#F5A623] text-[10px] font-bold">
                            <MapPin className="h-2.5 w-2.5" />
                            Out of Zone ({formatDistanceLabel(r.distanceFromCampusMeters)})
                          </span>
                        )}
                        {searchMode === 'smart' && smartScores && smartScores[r.id] !== undefined && (
                          <span className="text-[10px] font-mono text-[#356DF3] dark:text-[#22C7E8]">
                            {Math.round(smartScores[r.id] * 100)}% match
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-5 font-mono text-xs text-right tabular-nums whitespace-nowrap">
                      {formatDuration(r.workMinutes)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="no-print px-5 py-3.5 border-t border-slate-100 dark:border-[#1f2c42] flex items-center justify-between text-xs text-slate-500">
          <span className="tabular-nums">
            Showing {filteredRecords.length === 0 ? 0 : (safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, filteredRecords.length)} of {filteredRecords.length}
          </span>
          <div className="flex items-center gap-1.5">
            <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={safePage <= 1} className="p-1.5 rounded-lg border border-slate-200 dark:border-[#223047] disabled:opacity-40" aria-label="Previous page">
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="px-2 font-mono tabular-nums text-[#101828] dark:text-slate-200">{safePage} / {totalPages}</span>
            <button onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={safePage >= totalPages} className="p-1.5 rounded-lg border border-slate-200 dark:border-[#223047] disabled:opacity-40" aria-label="Next page">
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
