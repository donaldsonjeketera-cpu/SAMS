import { useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Upload,
  Download,
  X,
  History,
  Edit2,
  Archive,
  CheckCircle2,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  IdCard,
  Users,
  FolderKanban,
  Sparkles,
  Loader2,
} from 'lucide-react';
import type {
  AttendanceRecord,
  CategoryType,
  Department,
  Person,
  PersonType,
  UserRole,
  WorkSchedule,
} from '../types.ts';
import { Avatar } from './Avatar.tsx';
import { authFetch } from '../lib/firebase.ts';
import { downloadBulkTemplateCSV, formatDuration, formatTimeShort, parseBulkUploadFile } from '../lib/exportUtils.ts';
import { ConfirmDialog, type ToastTone } from './Toast.tsx';

interface DirectoryViewProps {
  orgId: number;
  people: Person[];
  departments: Department[];
  categoryTypes: CategoryType[];
  schedules: WorkSchedule[];
  userRole: UserRole;
  defaultTab?: 'all' | PersonType;
  onRefresh: () => void;
  onOpenIdCard: (person: Person) => void;
  onManageCategories?: () => void;
  onToast?: (title: string, message?: string, tone?: ToastTone) => void;
}

type SortKey = 'fullName' | 'personCode' | 'departmentName' | 'status';

export function DirectoryView({
  orgId,
  people,
  departments,
  categoryTypes,
  schedules,
  userRole,
  defaultTab = 'all',
  onRefresh,
  onOpenIdCard,
  onManageCategories,
  onToast,
}: DirectoryViewProps) {
  const [tab, setTab] = useState<'all' | PersonType>(defaultTab);
  const [statusFilter, setStatusFilter] = useState<'active' | 'inactive' | 'archived' | 'all'>('active');
  const [deptFilter, setDeptFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('fullName');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [searchMode, setSearchMode] = useState<'instant' | 'smart'>('instant');
  const [smartLoading, setSmartLoading] = useState(false);
  const [smartError, setSmartError] = useState<string | null>(null);
  const [smartScores, setSmartScores] = useState<Record<number, number> | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Person | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<Person | null>(null);

  const [showBulk, setShowBulk] = useState(false);
  const [bulkStatus, setBulkStatus] = useState<string | null>(null);

  const [historyPerson, setHistoryPerson] = useState<Person | null>(null);
  const [historyRecords, setHistoryRecords] = useState<AttendanceRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  // Registration form fields
  const [formType, setFormType] = useState<PersonType>(defaultTab === 'employee' ? 'employee' : 'student');
  const [fullName, setFullName] = useState('');
  const [gender, setGender] = useState('Female');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [departmentId, setDepartmentId] = useState<string>('');
  const [scheduleId, setScheduleId] = useState<string>('');
  const [classOrGrade, setClassOrGrade] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [supervisorName, setSupervisorName] = useState('');
  const [guardianName, setGuardianName] = useState('');
  const [guardianPhone, setGuardianPhone] = useState('');
  const [guardianEmail, setGuardianEmail] = useState('');
  const [emergencyContact, setEmergencyContact] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');

  const canEdit = ['super_admin', 'org_owner', 'school_owner', 'business_owner', 'admin', 'school_admin', 'hr_management'].includes(userRole);

  const runSmartPeopleSearch = async (queryText: string) => {
    const q = queryText.trim();
    if (q.length < 2) {
      setSmartScores(null);
      setSmartError(null);
      return;
    }
    setSmartLoading(true);
    setSmartError(null);
    try {
      const res = await authFetch('/api/smart-search/people', {
        method: 'POST',
        body: JSON.stringify({
          organizationId: orgId,
          query: q,
          personType: tab,
          status: statusFilter,
          departmentId: deptFilter !== 'all' ? Number(deptFilter) : null,
          limit: 50,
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

  const openCreate = (type: PersonType) => {
    setEditing(null);
    setFormType(type);
    setFullName('');
    setGender('Female');
    setDateOfBirth('');
    setDepartmentId(departments[0]?.id ? String(departments[0].id) : '');
    setScheduleId(schedules.find((s) => s.isDefault)?.id ? String(schedules.find((s) => s.isDefault)!.id) : '');
    setClassOrGrade('');
    setJobTitle('');
    setSupervisorName('');
    setGuardianName('');
    setGuardianPhone('');
    setGuardianEmail('');
    setEmergencyContact('');
    setPhone('');
    setEmail('');
    setPhotoUrl('');
    setFormError(null);
    setShowForm(true);
  };

  const openEdit = (p: Person) => {
    setEditing(p);
    setFormType(p.personType);
    setFullName(p.fullName);
    setGender(p.gender ?? 'Female');
    setDateOfBirth(p.dateOfBirth ?? '');
    setDepartmentId(p.departmentId ? String(p.departmentId) : '');
    setScheduleId(p.scheduleId ? String(p.scheduleId) : '');
    setClassOrGrade(p.classOrGrade ?? '');
    setJobTitle(p.jobTitle ?? '');
    setSupervisorName(p.supervisorName ?? '');
    setGuardianName(p.guardianName ?? '');
    setGuardianPhone(p.guardianPhone ?? '');
    setGuardianEmail(p.guardianEmail ?? '');
    setEmergencyContact(p.emergencyContact ?? '');
    setPhone(p.phone ?? '');
    setEmail(p.email ?? '');
    setPhotoUrl(p.photoUrl ?? '');
    setFormError(null);
    setShowForm(true);
  };

  const handlePhotoUpload = (file: File) => {
    if (file.size > 800000) {
      setFormError('Profile photograph must be smaller than 800 KB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setPhotoUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim()) {
      setFormError('Full legal name is required.');
      return;
    }
    setFormError(null);
    setSaving(true);
    const payload = {
      organizationId: orgId,
      personType: formType,
      fullName: fullName.trim(),
      gender,
      dateOfBirth: dateOfBirth || null,
      departmentId: departmentId ? Number(departmentId) : null,
      scheduleId: scheduleId ? Number(scheduleId) : null,
      classOrGrade: classOrGrade || null,
      jobTitle: jobTitle || null,
      supervisorName: supervisorName || null,
      guardianName: guardianName || null,
      guardianPhone: guardianPhone || null,
      guardianEmail: guardianEmail || null,
      emergencyContact: emergencyContact || null,
      phone: phone || null,
      email: email || null,
      photoUrl: photoUrl || null,
    };

    try {
      const res = await authFetch(editing ? `/api/people/${editing.id}` : '/api/people', {
        method: editing ? 'PATCH' : 'POST',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || 'Could not save record.');
      } else {
        setShowForm(false);
        onToast?.(
          editing ? 'Profile updated' : 'Profile registered',
          editing ? `${fullName.trim()} saved successfully.` : `ID & encrypted QR token generated for ${fullName.trim()}.`,
          'success',
        );
        onRefresh();
      }
    } catch {
      setFormError('Network error while saving record.');
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (person: Person, status: 'active' | 'inactive' | 'archived') => {
    const res = await authFetch(`/api/people/${person.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ organizationId: orgId, status }),
    });
    if (res.ok) {
      onToast?.(
        status === 'archived' ? 'Record archived' : 'Profile restored',
        `${person.fullName} is now ${status}.`,
        status === 'archived' ? 'info' : 'success',
      );
      onRefresh();
    }
    setArchiveTarget(null);
  };

  const openHistory = async (person: Person) => {
    setHistoryPerson(person);
    setHistoryLoading(true);
    try {
      const res = await authFetch(`/api/attendance?orgId=${orgId}&personId=${person.id}`);
      const data = await res.json();
      setHistoryRecords(data.records ?? []);
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleBulkFile = async (file: File) => {
    setBulkStatus('Parsing spreadsheet...');
    try {
      const rows = await parseBulkUploadFile(file);
      const res = await authFetch('/api/people/bulk', {
        method: 'POST',
        body: JSON.stringify({ organizationId: orgId, rows }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBulkStatus(data.error || 'Bulk upload failed.');
        onToast?.('Import failed', data.error || 'Check CSV/XLSX formatting.', 'error');
      } else {
        setBulkStatus(`Imported ${data.imported} records successfully (${data.skipped} skipped).`);
        onToast?.('Bulk import complete', `${data.imported} new profiles registered.`, 'success');
        onRefresh();
      }
    } catch {
      setBulkStatus('Could not parse file. Upload a valid CSV or Excel (.xlsx) file.');
    }
  };

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
    setPage(1);
  };

  const deptById = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);
  const groupedCategories = useMemo(() => {
    const groups = new Map<string, { label: string; items: Department[] }>();
    const typeMap = new Map(categoryTypes.map((c) => [c.slug, c]));
    for (const d of departments) {
      const label = typeMap.get(d.kind)?.pluralLabel || `${d.kind.charAt(0).toUpperCase()}${d.kind.slice(1)}s`;
      const existing = groups.get(d.kind) ?? { label, items: [] };
      existing.items.push(d);
      groups.set(d.kind, existing);
    }
    return Array.from(groups.values());
  }, [departments, categoryTypes]);

  const filtered = useMemo(() => {
    const base = people.filter((p) => {
      if (tab !== 'all' && p.personType !== tab) return false;
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (deptFilter !== 'all' && String(p.departmentId ?? '') !== deptFilter) return false;
      if (searchMode === 'smart' && smartScores) {
        return smartScores[p.id] !== undefined && smartScores[p.id] > 0.25;
      }
      if (searchMode === 'instant' && search.trim()) {
        const q = search.trim().toLowerCase();
        const hay = `${p.fullName} ${p.personCode} ${p.departmentName ?? ''} ${p.classOrGrade ?? ''} ${p.jobTitle ?? ''} ${p.email ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (searchMode === 'smart' && smartScores) {
      return base.sort((a, b) => (smartScores[b.id] ?? 0) - (smartScores[a.id] ?? 0));
    }

    return base.sort((a, b) => {
      const av = String(a[sortKey] ?? '').toLowerCase();
      const bv = String(b[sortKey] ?? '').toLowerCase();
      const cmp = av.localeCompare(bv);
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [people, tab, statusFilter, deptFilter, search, searchMode, smartScores, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginated = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const headingTitle =
    tab === 'student' ? 'Students Directory' : tab === 'employee' ? 'Employees Directory' : 'Students & Employees';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#101828] dark:text-white">
            {headingTitle}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {people.filter((p) => p.personType === 'student' && p.status === 'active').length} students ·{' '}
            {people.filter((p) => p.personType === 'employee' && p.status === 'active').length} employees active
          </p>
        </div>

        {canEdit && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => {
                setBulkStatus(null);
                setShowBulk(true);
              }}
              className="px-3.5 py-2.5 text-xs font-semibold rounded-xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#101828] hover:bg-slate-50 dark:hover:bg-[#172133] flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
            >
              <Upload className="h-4 w-4" />
              <span>Bulk Import</span>
            </button>
            <button
              onClick={() => openCreate('employee')}
              className="px-3.5 py-2.5 text-xs font-semibold rounded-xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#101828] hover:bg-slate-50 dark:hover:bg-[#172133] flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
            >
              <Plus className="h-4 w-4" />
              <span>Add Employee</span>
            </button>
            <button
              onClick={() => openCreate('student')}
              className="px-4 py-2.5 text-xs font-semibold rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white flex items-center gap-2 whitespace-nowrap shrink-0 shadow-sm shadow-[#356DF3]/25 transition-colors"
            >
              <Plus className="h-4 w-4" />
              <span>Add Student</span>
            </button>
          </div>
        )}
      </div>

      {/* Filters toolbar */}
      <div className="rounded-2xl border border-slate-200/90 dark:border-[#223047] bg-white dark:bg-[#101828] p-4 flex flex-col lg:flex-row gap-3 lg:items-center justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F5F7FB] dark:bg-[#172133] border border-slate-200/70 dark:border-[#223047]">
            {([
              ['all', 'All'],
              ['student', 'Students'],
              ['employee', 'Employees'],
            ] as const).map(([v, label]) => (
              <button
                key={v}
                onClick={() => {
                  setTab(v);
                  setPage(1);
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  tab === v
                    ? 'bg-[#356DF3] text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-[#101828] dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <select
            value={deptFilter}
            onChange={(e) => {
              setDeptFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by department, class, or group"
            className="px-3 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
          >
            <option value="all">All Categories & Groups</option>
            {groupedCategories.map((g) => (
              <optgroup key={g.label} label={g.label}>
                {g.items.map((d) => (
                  <option key={d.id} value={String(d.id)}>
                    {d.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>

          {canEdit && onManageCategories && (
            <button
              type="button"
              onClick={onManageCategories}
              className="px-3 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-[#223047] hover:border-[#356DF3]/40 hover:text-[#356DF3] inline-flex items-center gap-1.5 transition-colors"
            >
              <FolderKanban className="h-3.5 w-3.5" />
              <span>Manage Categories</span>
            </button>
          )}

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as typeof statusFilter);
              setPage(1);
            }}
            aria-label="Filter by account status"
            className="px-3 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
          >
            <option value="active">Active Only</option>
            <option value="inactive">Inactive</option>
            <option value="archived">Archived</option>
            <option value="all">All Statuses</option>
          </select>
        </div>

        <div className="flex flex-col gap-1.5 w-full lg:w-auto">
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-0.5 p-0.5 rounded-xl bg-[#F5F7FB] dark:bg-[#172133] border border-slate-200/70 dark:border-[#223047] shrink-0">
              <button
                type="button"
                onClick={() => {
                  setSearchMode('instant');
                  setSmartScores(null);
                  setSmartError(null);
                }}
                className={`px-2.5 py-1.5 text-[11px] font-semibold rounded-lg transition-colors ${
                  searchMode === 'instant'
                    ? 'bg-white dark:bg-[#101828] text-[#101828] dark:text-white shadow-xs'
                    : 'text-slate-500'
                }`}
              >
                Instant
              </button>
              <button
                type="button"
                onClick={() => setSearchMode('smart')}
                className={`px-2.5 py-1.5 text-[11px] font-semibold rounded-lg inline-flex items-center gap-1 transition-colors ${
                  searchMode === 'smart'
                    ? 'bg-[#356DF3] text-white shadow-xs'
                    : 'text-slate-500 hover:text-[#356DF3]'
                }`}
              >
                <Sparkles className="h-3 w-3" />
                Smart
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (searchMode === 'smart') void runSmartPeopleSearch(search);
              }}
              className="relative flex-1 lg:w-72 flex items-center gap-1.5"
            >
              <div className="relative flex-1">
                {smartLoading ? (
                  <Loader2 className="h-4 w-4 text-[#356DF3] animate-spin absolute left-3 top-1/2 -translate-y-1/2" />
                ) : searchMode === 'smart' ? (
                  <Sparkles className="h-4 w-4 text-[#356DF3] absolute left-3 top-1/2 -translate-y-1/2" />
                ) : (
                  <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                )}
                <input
                  type="text"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    if (!e.target.value.trim()) {
                      setSmartScores(null);
                      setSmartError(null);
                    }
                    setPage(1);
                  }}
                  placeholder={
                    searchMode === 'smart'
                      ? 'e.g. Grade 12 science student...'
                      : 'Search name, ID, class, email...'
                  }
                  className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
                />
              </div>
              {searchMode === 'smart' && (
                <button
                  type="submit"
                  disabled={smartLoading || search.trim().length < 2}
                  className="px-3 py-2 rounded-xl bg-[#356DF3] text-white text-xs font-semibold disabled:opacity-50 shrink-0"
                >
                  Find
                </button>
              )}
            </form>
          </div>
          {smartError && <p className="text-[11px] text-[#E5484D] text-right">{smartError}</p>}
        </div>
      </div>

      {/* Directory Table */}
      <div className="rounded-2xl border border-slate-200/90 dark:border-[#223047] bg-white dark:bg-[#101828] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100 dark:border-[#1f2c42] text-left text-xs font-semibold text-slate-500 dark:text-slate-400">
                <th className="py-3.5 px-5">
                  <button onClick={() => toggleSort('fullName')} className="inline-flex items-center gap-1 hover:text-[#101828] dark:hover:text-white">
                    Person <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-3.5 px-4">
                  <button onClick={() => toggleSort('personCode')} className="inline-flex items-center gap-1 hover:text-[#101828] dark:hover:text-white">
                    ID Number <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-3.5 px-4">Type</th>
                <th className="py-3.5 px-4">
                  <button onClick={() => toggleSort('departmentName')} className="inline-flex items-center gap-1 hover:text-[#101828] dark:hover:text-white">
                    Department / Class <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-3.5 px-4">Contact / Guardian</th>
                <th className="py-3.5 px-4">
                  <button onClick={() => toggleSort('status')} className="inline-flex items-center gap-1 hover:text-[#101828] dark:hover:text-white">
                    Status <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-3.5 px-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#1f2c42]">
              {paginated.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-14 text-center">
                    <div className="h-11 w-11 rounded-2xl bg-[#356DF3]/10 text-[#356DF3] flex items-center justify-center mx-auto mb-3">
                      <Users className="h-5 w-5" />
                    </div>
                    <p className="text-sm font-semibold text-[#101828] dark:text-white">No matching profiles found</p>
                    <p className="text-xs text-slate-500 mt-1">Adjust your search filters or register a new student or employee.</p>
                  </td>
                </tr>
              ) : (
                paginated.map((p) => (
                  <tr key={p.id} className="hover:bg-[#F5F7FB] dark:hover:bg-[#172133]/65 transition-colors">
                    <td className="py-3 px-5">
                      <div className="flex items-center gap-3">
                        <Avatar src={p.photoUrl} name={p.fullName} size="sm" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="font-semibold text-[#101828] dark:text-slate-100 whitespace-nowrap">{p.fullName}</p>
                            {searchMode === 'smart' && smartScores && smartScores[p.id] !== undefined && (
                              <span className="px-1.5 py-0.5 rounded-full bg-[#356DF3]/10 text-[#356DF3] dark:text-[#22C7E8] text-[10px] font-mono font-bold tabular-nums">
                                {Math.round(smartScores[p.id] * 100)}% match
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            {p.personType === 'student' ? p.classOrGrade ?? 'Student' : p.jobTitle ?? 'Staff'}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums whitespace-nowrap">
                      {p.personCode}
                    </td>
                    <td className="py-3 px-4 text-xs capitalize text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {p.personType}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {p.departmentId && deptById.get(p.departmentId) ? (
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            className="h-2 w-2 rounded-full shrink-0"
                            style={{ backgroundColor: deptById.get(p.departmentId)?.color || '#356DF3' }}
                          />
                          <span>{p.departmentName}</span>
                        </span>
                      ) : (
                        p.departmentName ?? '—'
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {p.personType === 'student'
                        ? p.guardianName
                          ? `${p.guardianName} · ${p.guardianPhone ?? ''}`
                          : p.guardianPhone ?? '—'
                        : p.email ?? p.phone ?? '—'}
                    </td>
                    <td className="py-3 px-4 text-xs font-semibold whitespace-nowrap">
                      <span
                        className={
                          p.status === 'active'
                            ? 'text-[#16A36A]'
                            : p.status === 'inactive'
                              ? 'text-[#F5A623]'
                              : 'text-slate-500 dark:text-slate-400'
                        }
                      >
                        {p.status.charAt(0).toUpperCase() + p.status.slice(1)}
                      </span>
                    </td>
                    <td className="py-3 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          onClick={() => onOpenIdCard(p)}
                          className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-[#223047] hover:border-[#356DF3]/40 hover:text-[#356DF3] inline-flex items-center gap-1 transition-colors"
                        >
                          <IdCard className="h-3.5 w-3.5" />
                          <span>ID</span>
                        </button>
                        <button
                          onClick={() => void openHistory(p)}
                          aria-label={`View history for ${p.fullName}`}
                          title="Attendance History"
                          className="p-1.5 rounded-lg border border-slate-200 dark:border-[#223047] hover:bg-slate-100 dark:hover:bg-[#172133] text-slate-600 dark:text-slate-300 transition-colors"
                        >
                          <History className="h-3.5 w-3.5" />
                        </button>
                        {canEdit && (
                          <>
                            <button
                              onClick={() => openEdit(p)}
                              aria-label={`Edit ${p.fullName}`}
                              title="Edit Profile"
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-[#223047] hover:bg-slate-100 dark:hover:bg-[#172133] text-slate-600 dark:text-slate-300 transition-colors"
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                            </button>
                            {p.status === 'active' ? (
                              <button
                                onClick={() => setArchiveTarget(p)}
                                title="Archive record"
                                aria-label={`Archive ${p.fullName}`}
                                className="p-1.5 rounded-lg border border-slate-200 dark:border-[#223047] hover:bg-[#E5484D]/10 text-slate-500 hover:text-[#E5484D] transition-colors"
                              >
                                <Archive className="h-3.5 w-3.5" />
                              </button>
                            ) : (
                              <button
                                onClick={() => void handleStatusChange(p, 'active')}
                                title="Restore active status"
                                aria-label={`Activate ${p.fullName}`}
                                className="p-1.5 rounded-lg border border-[#16A36A]/35 hover:bg-[#16A36A]/10 text-[#16A36A] transition-colors"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="px-5 py-3.5 border-t border-slate-100 dark:border-[#1f2c42] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-3 tabular-nums">
            <span>
              Showing {filtered.length === 0 ? 0 : (safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, filtered.length)} of {filtered.length}
            </span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              aria-label="Rows per page"
              className="px-2 py-1 rounded-lg border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
            >
              <option value={10}>10 / page</option>
              <option value={25}>25 / page</option>
              <option value={50}>50 / page</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={safePage <= 1}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-[#223047] hover:bg-slate-50 dark:hover:bg-[#172133] disabled:opacity-40"
              aria-label="Previous page"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="px-2 font-mono tabular-nums text-[#101828] dark:text-slate-200">
              {safePage} / {totalPages}
            </span>
            <button
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={safePage >= totalPages}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-[#223047] hover:bg-slate-50 dark:hover:bg-[#172133] disabled:opacity-40"
              aria-label="Next page"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Add / Edit Modal */}
      {showForm && (
        <div className="fixed inset-0 z-50 bg-[#101828]/65 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSave}
            className="animate-toast-in w-full max-w-2xl rounded-3xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#101828] p-6 sm:p-7 space-y-5 my-8 max-h-[90vh] overflow-y-auto shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#1f2c42] pb-4">
              <div>
                <h2 className="font-display text-lg font-bold text-[#101828] dark:text-white">
                  {editing
                    ? `Edit ${editing.personType === 'student' ? 'Student' : 'Employee'}`
                    : `Register New ${formType === 'student' ? 'Student' : 'Employee'}`}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  A unique ID number and encrypted QR token are issued automatically.
                </p>
              </div>
              <button type="button" onClick={() => setShowForm(false)} className="h-9 w-9 rounded-xl hover:bg-slate-100 dark:hover:bg-[#172133] flex items-center justify-center text-slate-400">
                <X className="h-5 w-5" />
              </button>
            </div>

            {formError && (
              <div className="rounded-xl bg-[#E5484D]/10 border border-[#E5484D]/30 px-4 py-2.5 text-sm text-[#E5484D]">
                {formError}
              </div>
            )}

            <div className="flex items-center gap-4">
              <Avatar src={photoUrl || null} name={fullName || 'New User'} size="xl" />
              <div>
                <label className="inline-block px-3.5 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-[#223047] hover:bg-slate-50 dark:hover:bg-[#172133] cursor-pointer transition-colors">
                  Upload Photograph
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handlePhotoUpload(f);
                    }}
                  />
                </label>
                <p className="text-xs text-slate-500 mt-1.5">Displayed on digital profile & printable ID cards (max 800 KB).</p>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Full Name *</label>
                <input
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Enter full legal name"
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Gender</label>
                <select
                  value={gender}
                  onChange={(e) => setGender(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
                >
                  <option>Female</option>
                  <option>Male</option>
                  <option>Other</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Department / Class
                </label>
                <select
                  value={departmentId}
                  onChange={(e) => setDepartmentId(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
                >
                  <option value="">Unassigned</option>
                  {groupedCategories.map((g) => (
                    <optgroup key={g.label} label={g.label}>
                      {g.items.map((d) => (
                        <option key={d.id} value={String(d.id)}>
                          {d.name} ({d.code})
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Work Schedule / Timetable
                </label>
                <select
                  value={scheduleId}
                  onChange={(e) => setScheduleId(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
                >
                  <option value="">Organization Default</option>
                  {schedules.map((s) => (
                    <option key={s.id} value={String(s.id)}>
                      {s.name} ({s.startTime}–{s.endTime})
                    </option>
                  ))}
                </select>
              </div>

              {formType === 'student' ? (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Date of Birth</label>
                    <input
                      type="date"
                      value={dateOfBirth}
                      onChange={(e) => setDateOfBirth(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Class or Grade</label>
                    <input
                      value={classOrGrade}
                      onChange={(e) => setClassOrGrade(e.target.value)}
                      placeholder="e.g. Grade 12A"
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Parent / Guardian Name</label>
                    <input
                      value={guardianName}
                      onChange={(e) => setGuardianName(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Guardian Phone</label>
                    <input
                      value={guardianPhone}
                      onChange={(e) => setGuardianPhone(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Guardian Email</label>
                    <input
                      type="email"
                      value={guardianEmail}
                      onChange={(e) => setGuardianEmail(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Emergency Contact</label>
                    <input
                      value={emergencyContact}
                      onChange={(e) => setEmergencyContact(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
                    />
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Job Title</label>
                    <input
                      value={jobTitle}
                      onChange={(e) => setJobTitle(e.target.value)}
                      placeholder="e.g. Senior Teacher"
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Supervisor / Manager</label>
                    <input
                      value={supervisorName}
                      onChange={(e) => setSupervisorName(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Contact Number</label>
                    <input
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">Email Address</label>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
                    />
                  </div>
                </>
              )}
            </div>

            <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100 dark:border-[#1f2c42]">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="px-4 py-2.5 text-sm font-medium rounded-xl border border-slate-200 dark:border-[#223047] hover:bg-slate-50 dark:hover:bg-[#172133]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2.5 text-sm font-semibold rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white disabled:opacity-60 transition-colors"
              >
                {saving ? 'Saving...' : editing ? 'Save Changes' : 'Register & Generate QR'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Bulk CSV/Excel Import Modal */}
      {showBulk && (
        <div className="fixed inset-0 z-50 bg-[#101828]/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="animate-toast-in w-full max-w-lg rounded-3xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#101828] p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-[#101828] dark:text-white">Bulk Registration Upload</h2>
              <button onClick={() => setShowBulk(false)} className="text-slate-400 hover:text-[#101828] dark:hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Upload a CSV or Excel (.xlsx) spreadsheet to register multiple students or employees at once. Unique ID numbers and encrypted QR tokens are issued automatically.
            </p>
            <button
              onClick={downloadBulkTemplateCSV}
              className="inline-flex items-center gap-2 text-xs font-semibold text-[#356DF3] hover:underline"
            >
              <Download className="h-3.5 w-3.5" />
              Download CSV Template
            </button>
            <label className="block border-2 border-dashed border-slate-300 dark:border-[#223047] rounded-2xl p-8 text-center cursor-pointer hover:border-[#356DF3] hover:bg-[#356DF3]/[0.03] transition-colors">
              <Upload className="h-7 w-7 mx-auto text-[#356DF3] mb-2" />
              <span className="text-sm font-semibold text-[#101828] dark:text-slate-200">
                Choose .csv or .xlsx file
              </span>
              <input
                type="file"
                accept=".csv,.xlsx,.xls"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleBulkFile(f);
                  e.target.value = '';
                }}
              />
            </label>
            {bulkStatus && <p className="text-sm font-medium text-[#16A36A]">{bulkStatus}</p>}
            <div className="flex justify-end">
              <button
                onClick={() => setShowBulk(false)}
                className="px-4 py-2 text-sm font-semibold rounded-xl border border-slate-200 dark:border-[#223047]"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Individual Attendance History Drawer */}
      {historyPerson && (
        <div className="fixed inset-0 z-50 bg-[#101828]/60 backdrop-blur-xs flex justify-end">
          <div className="w-full max-w-xl bg-white dark:bg-[#101828] border-l border-slate-200 dark:border-[#223047] h-full overflow-y-auto p-6 space-y-5 shadow-2xl">
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 dark:border-[#1f2c42] pb-4">
              <div className="flex items-center gap-3.5">
                <Avatar src={historyPerson.photoUrl} name={historyPerson.fullName} size="lg" />
                <div>
                  <h2 className="font-display text-lg font-bold text-[#101828] dark:text-white">{historyPerson.fullName}</h2>
                  <p className="font-mono text-xs text-slate-500 mt-0.5">
                    {historyPerson.personCode} · {historyPerson.departmentName ?? historyPerson.classOrGrade ?? historyPerson.personType}
                  </p>
                </div>
              </div>
              <button onClick={() => setHistoryPerson(null)} className="h-9 w-9 rounded-xl hover:bg-slate-100 dark:hover:bg-[#172133] flex items-center justify-center text-slate-400">
                <X className="h-5 w-5" />
              </button>
            </div>

            {historyLoading ? (
              <div className="space-y-2.5">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="h-10 rounded-xl bg-slate-100 dark:bg-[#172133] animate-pulse" />
                ))}
              </div>
            ) : historyRecords.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">No attendance logs recorded for this profile yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 dark:border-[#1f2c42] text-left text-xs text-slate-500">
                      <th className="py-2.5 pr-3">Date</th>
                      <th className="py-2.5 pr-3">In</th>
                      <th className="py-2.5 pr-3">Out</th>
                      <th className="py-2.5 pr-3">Status</th>
                      <th className="py-2.5 text-right">Duration</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#1f2c42]">
                    {historyRecords.map((r) => (
                      <tr key={r.id}>
                        <td className="py-2.5 pr-3 font-mono text-xs tabular-nums">{r.date}</td>
                        <td className="py-2.5 pr-3 font-mono text-xs tabular-nums">{formatTimeShort(r.clockInAt)}</td>
                        <td className="py-2.5 pr-3 font-mono text-xs tabular-nums">{formatTimeShort(r.clockOutAt)}</td>
                        <td className="py-2.5 pr-3 text-xs capitalize font-medium">{r.status.replace('_', ' ')}</td>
                        <td className="py-2.5 font-mono text-xs text-right tabular-nums">{formatDuration(r.workMinutes)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        title="Archive this profile?"
        message={`Archiving ${archiveTarget?.fullName ?? 'this person'} will deactivate their QR badge immediately while preserving historical attendance logs.`}
        confirmLabel="Archive Profile"
        destructive
        onCancel={() => setArchiveTarget(null)}
        onConfirm={() => {
          if (archiveTarget) void handleStatusChange(archiveTarget, 'archived');
        }}
      />
    </div>
  );
}
