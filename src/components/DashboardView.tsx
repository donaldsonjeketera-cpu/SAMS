import { useEffect, useRef, useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import {
  ScanLine,
  FileDown,
  FileSpreadsheet,
  FileText,
  ChevronDown,
  Users,
  GraduationCap,
  Briefcase,
  UserCheck,
  UserX,
  Clock,
  AlertTriangle,
  CheckCircle2,
  LogOut,
  ClipboardCheck,
  RefreshCw,
  ArrowUpRight,
  CalendarCheck2,
  Activity,
} from 'lucide-react';
import type { AppUser, AttendanceRecord, DashboardSummary, Person, UserRole } from '../types.ts';
import { ROLE_LABELS } from '../types.ts';
import { exportAttendanceCSV, exportAttendanceExcel, formatTimeShort } from '../lib/exportUtils.ts';
import { authFetch } from '../lib/firebase.ts';
import { Avatar } from './Avatar.tsx';
import { useAnimatedNumber, useLiveClock } from './LiveClock.tsx';
import { ConfirmDialog, type ToastTone } from './Toast.tsx';

interface DashboardViewProps {
  orgId: number | null;
  user: AppUser;
  userRole: UserRole;
  assignedDeptName?: string | null;
  people: Person[];
  summary: DashboardSummary | null;
  loading: boolean;
  selectedDate: string;
  onChangeDate: (date: string) => void;
  onNavigate: (tab: string) => void;
  onRefresh: () => void;
  autoRefresh: boolean;
  onToggleAutoRefresh: () => void;
  darkMode: boolean;
  onToast: (title: string, message?: string, tone?: ToastTone) => void;
}

function StatNumber({ value, suffix = '' }: { value: number; suffix?: string }) {
  const animated = useAnimatedNumber(value);
  return (
    <>
      {animated.toLocaleString()}
      {suffix}
    </>
  );
}

export function DashboardView({
  orgId,
  user,
  userRole,
  assignedDeptName,
  people,
  summary,
  loading,
  selectedDate,
  onChangeDate,
  onNavigate,
  onRefresh,
  autoRefresh,
  onToggleAutoRefresh,
  darkMode,
  onToast,
}: DashboardViewProps) {
  const [trendMode, setTrendMode] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [closingOut, setClosingOut] = useState(false);
  const [confirmCloseout, setConfirmCloseout] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<'csv' | 'excel' | null>(null);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const { timeString, dateString, greeting } = useLiveClock();

  const canCloseout = ['super_admin', 'admin', 'hr_management', 'teacher_supervisor'].includes(userRole);
  const firstName = (user.fullName || user.email).split(/[\s@]/)[0];

  useEffect(() => {
    if (!exportMenuOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [exportMenuOpen]);

  const handleQuickExport = async (format: 'csv' | 'excel') => {
    setExportMenuOpen(false);
    if (!orgId) return;
    setExportingFormat(format);
    try {
      const res = await authFetch(
        `/api/attendance?orgId=${orgId}&startDate=${selectedDate}&endDate=${selectedDate}`,
      );
      if (!res.ok) {
        onToast('Export failed', 'Could not fetch attendance records for this date.', 'error');
        return;
      }
      const data = (await res.json()) as { records?: AttendanceRecord[] };
      const records = data.records ?? [];
      if (records.length === 0) {
        onToast('No records to export', `No attendance entries recorded yet for ${selectedDate}.`, 'info');
        return;
      }
      const filename = `sams-attendance-summary-${selectedDate}`;
      if (format === 'csv') {
        exportAttendanceCSV(records, filename);
      } else {
        exportAttendanceExcel(records, filename);
      }
      onToast(
        `${format === 'csv' ? 'CSV' : 'Excel'} exported`,
        `Downloaded ${records.length} attendance records for ${selectedDate}.`,
        'success',
      );
    } catch {
      onToast('Export failed', 'Network error while preparing download.', 'error');
    } finally {
      setExportingFormat(null);
    }
  };

  const handleCloseout = async () => {
    setConfirmCloseout(false);
    if (!orgId) return;
    setClosingOut(true);
    try {
      const res = await authFetch('/api/attendance/closeout', {
        method: 'POST',
        body: JSON.stringify({ organizationId: orgId, date: selectedDate }),
      });
      const data = await res.json();
      if (!res.ok) {
        onToast('Closeout failed', data.error || 'Could not complete closeout.', 'error');
      } else if (data.skippedHoliday) {
        onToast('Closeout skipped', `${data.skippedHoliday} is configured as a public holiday.`, 'info');
      } else {
        onToast(
          `Closeout complete for ${data.date}`,
          `${data.markedAbsent} absent · ${data.markedIncomplete} incomplete · ${data.notificationsSent} alerts sent.`,
          'success',
        );
        onRefresh();
      }
    } catch {
      onToast('Network error', 'Could not reach the server to run closeout.', 'error');
    } finally {
      setClosingOut(false);
    }
  };

  if (loading && !summary) {
    return (
      <div className="space-y-6">
        <div className="h-32 rounded-3xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-28 rounded-2xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#101828] animate-pulse" />
          ))}
        </div>
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 h-80 rounded-2xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#101828] animate-pulse" />
          <div className="lg:col-span-4 h-80 rounded-2xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#101828] animate-pulse" />
        </div>
      </div>
    );
  }

  if (!summary) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#101828] p-12 text-center space-y-3">
        <div className="h-12 w-12 rounded-2xl bg-[#356DF3]/10 text-[#356DF3] flex items-center justify-center mx-auto">
          <Activity className="h-6 w-6" />
        </div>
        <h2 className="font-display text-lg font-bold text-[#101828] dark:text-white">No attendance metrics yet</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
          Open the Smart Scanner to capture your first clock-in, or register students and employees to begin tracking.
        </p>
        <button
          onClick={() => onNavigate('scanner')}
          className="mt-2 px-5 py-2.5 rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white text-sm font-semibold transition-colors"
        >
          Open Scanner
        </button>
      </div>
    );
  }

  const chartData =
    trendMode === 'daily'
      ? summary.dailyTrend.map((d) => ({ name: d.label, Present: d.present, Late: d.late, Absent: d.absent, Rate: d.rate }))
      : trendMode === 'weekly'
        ? summary.weeklyTrend.map((w) => ({ name: w.week, Present: w.present, Late: w.late, Absent: w.absent, Rate: w.rate }))
        : summary.monthlyTrend.map((m) => ({ name: m.month, Present: m.present, Late: m.late, Absent: m.absent, Rate: m.rate }));

  const compositionData = [
    { name: 'Present', value: summary.currentlyPresent, color: '#16A36A' },
    { name: 'Clocked Out', value: summary.clockedOutCount, color: '#356DF3' },
    { name: 'Late', value: summary.lateCount, color: '#F5A623' },
    { name: 'Absent', value: summary.absentCount, color: '#E5484D' },
    { name: 'On Leave', value: summary.onLeaveCount, color: '#22C7E8' },
  ].filter((d) => d.value > 0);

  const axisColor = darkMode ? '#94a3b8' : '#64748b';
  const gridColor = darkMode ? '#1f2c42' : '#e6ebf2';

  const photoByCode = new Map(people.map((p) => [p.personCode, p.photoUrl]));

  const primaryStats = [
    {
      label: 'Total Students',
      value: summary.totalStudents,
      sub: 'Registered active profiles',
      icon: GraduationCap,
      iconBg: 'bg-[#356DF3]/10 text-[#356DF3] dark:bg-[#356DF3]/20 dark:text-[#6694ff]',
      accent: 'from-[#356DF3]/[0.06] to-transparent',
    },
    {
      label: 'Total Employees',
      value: summary.totalEmployees,
      sub: 'Active staff & faculty',
      icon: Briefcase,
      iconBg: 'bg-[#22C7E8]/12 text-[#0ea5c6] dark:bg-[#22C7E8]/15 dark:text-[#22C7E8]',
      accent: 'from-[#22C7E8]/[0.06] to-transparent',
    },
    {
      label: 'Present Today',
      value: summary.currentlyPresent,
      sub: `${summary.clockedOutCount} clocked out today`,
      icon: UserCheck,
      iconBg: 'bg-[#16A36A]/12 text-[#16A36A]',
      accent: 'from-[#16A36A]/[0.06] to-transparent',
    },
    {
      label: 'Absent Today',
      value: summary.absentCount,
      sub: `${summary.onLeaveCount} on approved leave`,
      icon: UserX,
      iconBg: 'bg-[#E5484D]/12 text-[#E5484D]',
      accent: 'from-[#E5484D]/[0.06] to-transparent',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Executive Welcome Hero Banner */}
      <section className="relative z-20 rounded-3xl bg-[#101828] text-white p-6 sm:p-7 border border-[#223047]">
        {/* Subtle ambient gradient glows clipped cleanly inside the card bounds */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-3xl">
          <div className="absolute -top-24 -right-16 h-72 w-72 rounded-full bg-[#356DF3]/25 blur-3xl" />
          <div className="absolute -bottom-24 left-1/3 h-64 w-64 rounded-full bg-[#22C7E8]/15 blur-3xl" />
        </div>

        <div className="relative flex flex-col xl:flex-row xl:items-center justify-between gap-6">
          <div className="flex items-start sm:items-center gap-4 min-w-0">
            <Avatar
              src={user.avatarUrl}
              name={user.fullName || user.email}
              size="lg"
              className="border-white/20"
            />
            <div className="min-w-0">
              <p className="text-xs font-medium text-[#22C7E8]">
                {ROLE_LABELS[userRole]}
                {assignedDeptName ? ` · ${assignedDeptName}` : ''}
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white mt-0.5 truncate">
                {greeting}, {firstName}
              </h1>
              <p className="text-xs sm:text-sm text-slate-300 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                <span>{dateString}</span>
                <span aria-hidden="true" className="text-slate-500">·</span>
                <span className="font-mono text-white font-semibold">{timeString}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => onChangeDate(e.target.value)}
              aria-label="Select dashboard date"
              className="px-3.5 py-2.5 text-xs font-medium rounded-xl border border-white/15 bg-white/10 text-white hover:bg-white/15 transition-colors tabular-nums [color-scheme:dark]"
            />
            <button
              onClick={onToggleAutoRefresh}
              className={`px-3.5 py-2.5 text-xs font-medium rounded-xl border flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                autoRefresh
                  ? 'border-[#16A36A]/45 bg-[#16A36A]/15 text-[#7de0b6]'
                  : 'border-white/15 bg-white/10 text-slate-300 hover:bg-white/15'
              }`}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${autoRefresh ? 'animate-spin' : ''}`}
                style={{ animationDuration: '6s' }}
              />
              <span>{autoRefresh ? 'Live Sync On' : 'Live Sync Off'}</span>
            </button>
            {canCloseout && (
              <button
                onClick={() => setConfirmCloseout(true)}
                disabled={closingOut}
                className="px-3.5 py-2.5 text-xs font-medium rounded-xl border border-white/15 bg-white/10 hover:bg-white/15 text-white flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                <ClipboardCheck className="h-3.5 w-3.5" />
                <span>{closingOut ? 'Closing...' : 'End-of-Day Closeout'}</span>
              </button>
            )}
            <div className="relative" ref={exportMenuRef}>
              <button
                type="button"
                onClick={() => setExportMenuOpen((v) => !v)}
                disabled={exportingFormat !== null || !orgId}
                aria-expanded={exportMenuOpen}
                aria-haspopup="menu"
                className="px-3.5 py-2.5 text-xs font-medium rounded-xl border border-white/15 bg-white/10 hover:bg-white/15 text-white flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                <FileDown className="h-3.5 w-3.5 text-[#22C7E8]" />
                <span>{exportingFormat ? 'Exporting...' : 'Export Summary'}</span>
                <ChevronDown className={`h-3.5 w-3.5 text-slate-300 transition-transform ${exportMenuOpen ? 'rotate-180' : ''}`} />
              </button>

              {exportMenuOpen && (
                <div
                  role="menu"
                  className="animate-toast-in absolute right-0 mt-2 w-52 rounded-2xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#172133] shadow-xl shadow-slate-950/20 p-1.5 z-40"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void handleQuickExport('csv')}
                    className="w-full px-3 py-2.5 rounded-xl text-left text-xs font-semibold text-[#101828] dark:text-slate-100 hover:bg-[#F5F7FB] dark:hover:bg-[#1f2c42] flex items-center gap-2.5 transition-colors"
                  >
                    <FileText className="h-4 w-4 text-[#356DF3] shrink-0" />
                    <div>
                      <p>Download as CSV</p>
                      <p className="text-[10px] font-normal text-slate-500 dark:text-slate-400">
                        Summary for {selectedDate}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void handleQuickExport('excel')}
                    className="w-full px-3 py-2.5 rounded-xl text-left text-xs font-semibold text-[#101828] dark:text-slate-100 hover:bg-[#F5F7FB] dark:hover:bg-[#1f2c42] flex items-center gap-2.5 transition-colors"
                  >
                    <FileSpreadsheet className="h-4 w-4 text-[#16A36A] shrink-0" />
                    <div>
                      <p>Download as Excel</p>
                      <p className="text-[10px] font-normal text-slate-500 dark:text-slate-400">
                        .xlsx workbook for {selectedDate}
                      </p>
                    </div>
                  </button>
                </div>
              )}
            </div>
            <button
              onClick={() => onNavigate('scanner')}
              className="px-4 py-2.5 text-xs font-semibold rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 shadow-lg shadow-[#356DF3]/30"
            >
              <ScanLine className="h-4 w-4" />
              <span>Scan Attendance</span>
            </button>
          </div>
        </div>

        {/* Clean integrated KPI strip inside hero */}
        <div className="relative mt-6 pt-5 border-t border-white/10 grid grid-cols-2 sm:grid-cols-4 gap-5">
          <div>
            <p className="text-xs text-slate-400">Attendance Rate</p>
            <p className="font-display text-2xl sm:text-3xl font-bold text-white tabular-nums mt-0.5">
              <StatNumber value={summary.attendancePercentage} suffix="%" />
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-400">Late Arrivals</p>
            <p className="font-display text-2xl sm:text-3xl font-bold text-[#F5A623] tabular-nums mt-0.5">
              <StatNumber value={summary.lateCount} />
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-400">Clocked Out</p>
            <p className="font-display text-2xl sm:text-3xl font-bold text-[#22C7E8] tabular-nums mt-0.5">
              <StatNumber value={summary.clockedOutCount} />
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-400">Incomplete Logs</p>
            <p className="font-display text-2xl sm:text-3xl font-bold text-slate-200 tabular-nums mt-0.5">
              <StatNumber value={summary.incompleteCount} />
            </p>
          </div>
        </div>
      </section>

      {/* Primary 4 Stat Cards with subtle gradients */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {primaryStats.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className={`rounded-2xl border border-slate-200/90 dark:border-[#223047] bg-white dark:bg-[#101828] bg-gradient-to-br ${card.accent} p-5 transition-all duration-150 hover:shadow-md hover:shadow-slate-900/[0.04] hover:-translate-y-0.5`}
            >
              <div className="flex items-start justify-between gap-3">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{card.label}</p>
                <div className={`h-9 w-9 rounded-xl flex items-center justify-center shrink-0 ${card.iconBg}`}>
                  <Icon className="h-4.5 w-4.5" />
                </div>
              </div>
              <p className="mt-3 font-display text-3xl font-bold tracking-tight text-[#101828] dark:text-white tabular-nums">
                <StatNumber value={card.value} />
              </p>
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">{card.sub}</p>
            </div>
          );
        })}
      </div>

      {/* Interactive Analytics Grid */}
      <div className="grid lg:grid-cols-12 gap-6 items-stretch">
        {/* Main Trend Chart */}
        <div className="lg:col-span-8 rounded-2xl border border-slate-200/90 dark:border-[#223047] bg-white dark:bg-[#101828] p-5 sm:p-6 flex flex-col">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
            <div>
              <h2 className="font-display text-base font-bold text-[#101828] dark:text-white">
                Attendance Activity Trend
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                On-time, late arrivals, and absent counts across time
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F5F7FB] dark:bg-[#172133] border border-slate-200/70 dark:border-[#223047] self-start">
              {(['daily', 'weekly', 'monthly'] as const).map((mode) => (
                <button
                  key={mode}
                  onClick={() => setTrendMode(mode)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg capitalize transition-colors whitespace-nowrap shrink-0 ${
                    trendMode === mode
                      ? 'bg-[#356DF3] text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-[#101828] dark:hover:text-white'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 min-h-[260px]">
            <ResponsiveContainer width="100%" height={275}>
              {trendMode === 'daily' ? (
                <AreaChart data={chartData} margin={{ top: 10, right: 8, left: -16, bottom: 0 }}>
                  <defs>
                    <linearGradient id="samsPresentFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#356DF3" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#356DF3" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="samsLateFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#22C7E8" stopOpacity={0.24} />
                      <stop offset="95%" stopColor="#22C7E8" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                  <XAxis dataKey="name" tick={{ fill: axisColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fill: axisColor, fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: darkMode ? '#172133' : '#FFFFFF',
                      borderColor: gridColor,
                      borderRadius: 12,
                      fontSize: 12,
                      boxShadow: '0 10px 25px rgba(16,24,40,0.12)',
                    }}
                  />
                  <Area type="monotone" dataKey="Present" stroke="#356DF3" strokeWidth={2.5} fill="url(#samsPresentFill)" />
                  <Area type="monotone" dataKey="Late" stroke="#F5A623" strokeWidth={2} fill="url(#samsLateFill)" />
                  <Area type="monotone" dataKey="Absent" stroke="#E5484D" strokeWidth={1.75} fill="none" strokeDasharray="4 3" />
                </AreaChart>
              ) : (
                <BarChart data={chartData} margin={{ top: 10, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                  <XAxis dataKey="name" tick={{ fill: axisColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fill: axisColor, fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: darkMode ? '#172133' : '#FFFFFF',
                      borderColor: gridColor,
                      borderRadius: 12,
                      fontSize: 12,
                      boxShadow: '0 10px 25px rgba(16,24,40,0.12)',
                    }}
                  />
                  <Bar dataKey="Present" fill="#356DF3" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="Late" fill="#F5A623" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="Absent" fill="#E5484D" radius={[6, 6, 0, 0]} />
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>
          <div className="mt-3 pt-3 border-t border-slate-100 dark:border-[#1f2c42] flex flex-wrap items-center gap-5 text-xs text-slate-600 dark:text-slate-400">
            <span className="inline-flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#356DF3]" />
              Present
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#F5A623]" />
              Late Arrivals
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#E5484D]" />
              Absent
            </span>
          </div>
        </div>

        {/* Today's Composition Donut */}
        <div className="lg:col-span-4 rounded-2xl border border-slate-200/90 dark:border-[#223047] bg-white dark:bg-[#101828] p-5 sm:p-6 flex flex-col">
          <div className="flex items-center justify-between mb-2">
            <div>
              <h2 className="font-display text-base font-bold text-[#101828] dark:text-white">
                Today&apos;s Status Mix
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Live breakdown of {summary.totalActive} active profiles
              </p>
            </div>
            <CalendarCheck2 className="h-4.5 w-4.5 text-[#356DF3]" />
          </div>

          <div className="relative flex-1 min-h-[195px] flex items-center justify-center">
            {compositionData.length === 0 ? (
              <p className="text-xs text-slate-500">No entries recorded yet for {selectedDate}.</p>
            ) : (
              <ResponsiveContainer width="100%" height={200}>
                <PieChart>
                  <Pie
                    data={compositionData}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={56}
                    outerRadius={80}
                    paddingAngle={3}
                    strokeWidth={0}
                  >
                    {compositionData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: darkMode ? '#172133' : '#FFFFFF',
                      borderColor: gridColor,
                      borderRadius: 10,
                      fontSize: 12,
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            )}
            {compositionData.length > 0 && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="font-display text-2xl font-bold text-[#101828] dark:text-white tabular-nums">
                  {summary.attendancePercentage}%
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">Rate</span>
              </div>
            )}
          </div>

          <div className="mt-2 pt-3 border-t border-slate-100 dark:border-[#1f2c42] grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
            {compositionData.map((item) => (
              <div key={item.name} className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-400 truncate">
                  <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: item.color }} />
                  {item.name}
                </span>
                <span className="font-mono font-semibold text-[#101828] dark:text-slate-100 tabular-nums">
                  {item.value}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Department Breakdown + Live Activity Feed */}
      <div className="grid lg:grid-cols-12 gap-6 items-stretch">
        {/* Live Recent Scan Feed */}
        <div className="lg:col-span-8 rounded-2xl border border-slate-200/90 dark:border-[#223047] bg-white dark:bg-[#101828] overflow-hidden flex flex-col">
          <div className="px-5 sm:px-6 py-4 border-b border-slate-100 dark:border-[#1f2c42] flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-[#101828] dark:text-white">
                Live Attendance Feed
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Recent server-verified scans and gate activity
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => onNavigate('reports')}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#223047] text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#172133] inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <FileDown className="h-3.5 w-3.5" />
                <span>Reports</span>
              </button>
              <button
                onClick={() => onNavigate('scanner')}
                className="text-xs font-semibold text-[#356DF3] hover:text-[#2558D9] inline-flex items-center gap-1 whitespace-nowrap"
              >
                <span>Open Scanner</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="overflow-x-auto flex-1">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 dark:border-[#1f2c42] text-left text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-5 sm:px-6">Person</th>
                  <th className="py-3 px-4">ID Number</th>
                  <th className="py-3 px-4">Department</th>
                  <th className="py-3 px-4">Event</th>
                  <th className="py-3 px-5 sm:px-6 text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#1f2c42]">
                {summary.recentScans.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
                      No scan activity recorded yet. Open Scan Attendance to capture your first clock-in.
                    </td>
                  </tr>
                ) : (
                  summary.recentScans.slice(0, 8).map((ev) => {
                    const photo = ev.personCode ? photoByCode.get(ev.personCode) ?? null : null;
                    return (
                      <tr key={ev.id} className="hover:bg-[#F5F7FB] dark:hover:bg-[#172133]/70 transition-colors">
                        <td className="py-3 px-5 sm:px-6">
                          <div className="flex items-center gap-3">
                            <Avatar src={photo} name={ev.fullName ?? 'Unknown'} size="xs" />
                            <div className="min-w-0">
                              <p className="font-semibold text-[#101828] dark:text-slate-100 text-xs sm:text-sm truncate">
                                {ev.fullName ?? 'Unrecognized Token'}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[200px]">
                                {ev.message}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">
                          {ev.personCode ?? ev.tokenScanned.slice(0, 12)}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {ev.departmentName ?? '—'}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                              ev.action === 'clock_in'
                                ? 'text-[#16A36A]'
                                : ev.action === 'clock_out'
                                  ? 'text-[#356DF3]'
                                  : ev.resultStatus === 'warning'
                                    ? 'text-[#F5A623]'
                                    : 'text-[#E5484D]'
                            }`}
                          >
                            {ev.action === 'clock_in' && <CheckCircle2 className="h-3.5 w-3.5" />}
                            {ev.action === 'clock_out' && <LogOut className="h-3.5 w-3.5" />}
                            {ev.resultStatus === 'warning' && <Clock className="h-3.5 w-3.5" />}
                            {ev.resultStatus === 'error' && <AlertTriangle className="h-3.5 w-3.5" />}
                            <span>{ev.action.replace('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase())}</span>
                          </span>
                        </td>
                        <td className="py-3 px-5 sm:px-6 text-right font-mono text-xs text-slate-600 dark:text-slate-400 tabular-nums whitespace-nowrap">
                          {formatTimeShort(ev.serverRecordedAt)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Department & Class Performance */}
        <div className="lg:col-span-4 rounded-2xl border border-slate-200/90 dark:border-[#223047] bg-white dark:bg-[#101828] p-5 sm:p-6 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display text-base font-bold text-[#101828] dark:text-white">
                By Department & Class
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Attendance rate snapshot</p>
            </div>
            <Users className="h-4.5 w-4.5 text-slate-400" />
          </div>

          <div className="space-y-4 flex-1">
            {summary.departmentBreakdown.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">No departments or classes configured yet.</p>
            ) : (
              summary.departmentBreakdown.map((dept) => {
                const barColor =
                  dept.rate >= 85
                    ? 'from-[#16A36A] to-[#22C7E8]'
                    : dept.rate >= 65
                      ? 'from-[#356DF3] to-[#22C7E8]'
                      : 'from-[#F5A623] to-[#E5484D]';
                return (
                  <div key={dept.id}>
                    <div className="flex items-baseline justify-between gap-2 text-xs mb-1.5">
                      <span className="font-semibold text-[#101828] dark:text-slate-200 truncate">{dept.name}</span>
                      <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                        {dept.present + dept.late}/{dept.total} · {dept.rate}%
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-[#172133] overflow-hidden">
                      <div
                        className={`h-full rounded-full bg-gradient-to-r ${barColor} transition-all duration-300`}
                        style={{ width: `${Math.min(100, Math.max(dept.rate > 0 ? 4 : 0, dept.rate))}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmCloseout}
        title="Run End-of-Day Closeout?"
        message={`This will mark unrecorded active profiles as Absent and flag missing clock-outs as Incomplete for ${selectedDate}. Configured public holidays are skipped automatically.`}
        confirmLabel="Run Closeout"
        onCancel={() => setConfirmCloseout(false)}
        onConfirm={() => void handleCloseout()}
      />
    </div>
  );
}
