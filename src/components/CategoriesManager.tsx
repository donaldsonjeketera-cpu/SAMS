import { useMemo, useState } from 'react';
import {
  Plus,
  Edit2,
  Trash2,
  FolderKanban,
  Search,
  Tags,
  Users,
  X,
  Check,
} from 'lucide-react';
import type { CategoryType, Department } from '../types.ts';
import { authFetch } from '../lib/firebase.ts';
import { ConfirmDialog, type ToastTone } from './Toast.tsx';

const COLOR_OPTIONS = ['#356DF3', '#16A36A', '#F5A623', '#E5484D', '#8B5CF6', '#0EA5E9', '#EC4899', '#101828'];

interface CategoriesManagerProps {
  orgId: number;
  categoryTypes: CategoryType[];
  departments: Department[];
  canManage: boolean;
  onRefresh: () => void;
  onToast?: (title: string, message?: string, tone?: ToastTone) => void;
}

export function CategoriesManager({
  orgId,
  categoryTypes,
  departments,
  canManage,
  onRefresh,
  onToast,
}: CategoriesManagerProps) {
  const [activeKind, setActiveKind] = useState<string>('all');
  const [search, setSearch] = useState('');

  // Add / Edit entry form
  const [editingEntry, setEditingEntry] = useState<Department | null>(null);
  const [entryName, setEntryName] = useState('');
  const [entryCode, setEntryCode] = useState('');
  const [entryKind, setEntryKind] = useState<string>(categoryTypes[0]?.slug ?? 'department');
  const [entryLead, setEntryLead] = useState('');
  const [entryDesc, setEntryDesc] = useState('');
  const [entryColor, setEntryColor] = useState('#356DF3');
  const [savingEntry, setSavingEntry] = useState(false);

  // Manage Category Types modal
  const [showTypesModal, setShowTypesModal] = useState(false);
  const [newTypeLabel, setNewTypeLabel] = useState('');
  const [newTypePlural, setNewTypePlural] = useState('');
  const [newTypeColor, setNewTypeColor] = useState('#0EA5E9');
  const [editingTypeId, setEditingTypeId] = useState<number | null>(null);
  const [editTypeLabel, setEditTypeLabel] = useState('');
  const [editTypePlural, setEditTypePlural] = useState('');
  const [editTypeColor, setEditTypeColor] = useState('#356DF3');

  // Delete confirm
  const [deleteTarget, setDeleteTarget] = useState<
    { scope: 'entry'; item: Department } | { scope: 'type'; item: CategoryType } | null
  >(null);

  const typeMap = useMemo(() => new Map(categoryTypes.map((c) => [c.slug, c])), [categoryTypes]);

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return departments.filter((d) => {
      if (activeKind !== 'all' && d.kind !== activeKind) return false;
      if (q) {
        const hay = `${d.name} ${d.code} ${d.leadName ?? ''} ${d.description ?? ''} ${d.kind}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [departments, activeKind, search]);

  const resetEntryForm = () => {
    setEditingEntry(null);
    setEntryName('');
    setEntryCode('');
    const nextKind = activeKind !== 'all' ? activeKind : categoryTypes[0]?.slug ?? 'department';
    setEntryKind(nextKind);
    setEntryLead('');
    setEntryDesc('');
    setEntryColor(typeMap.get(nextKind)?.color ?? '#356DF3');
  };

  const startEditEntry = (entry: Department) => {
    setEditingEntry(entry);
    setEntryName(entry.name);
    setEntryCode(entry.code);
    setEntryKind(entry.kind);
    setEntryLead(entry.leadName ?? '');
    setEntryDesc(entry.description ?? '');
    setEntryColor(entry.color || typeMap.get(entry.kind)?.color || '#356DF3');
  };

  const handleSaveEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!entryName.trim() || !entryCode.trim()) return;
    setSavingEntry(true);
    try {
      const url = editingEntry ? `/api/departments/${editingEntry.id}` : '/api/departments';
      const method = editingEntry ? 'PATCH' : 'POST';
      const res = await authFetch(url, {
        method,
        body: JSON.stringify({
          organizationId: orgId,
          name: entryName.trim(),
          code: entryCode.trim().toUpperCase(),
          kind: entryKind,
          leadName: entryLead.trim() || null,
          description: entryDesc.trim() || null,
          color: entryColor,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        onToast?.(
          editingEntry ? 'Category updated' : 'Category created',
          `"${entryName.trim()}" saved successfully.`,
          'success',
        );
        resetEntryForm();
        onRefresh();
      } else {
        onToast?.('Save failed', data.error || 'Please check the entered fields.', 'error');
      }
    } finally {
      setSavingEntry(false);
    }
  };

  const handleAddType = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTypeLabel.trim()) return;
    const res = await authFetch('/api/category-types', {
      method: 'POST',
      body: JSON.stringify({
        organizationId: orgId,
        label: newTypeLabel.trim(),
        pluralLabel: newTypePlural.trim() || undefined,
        color: newTypeColor,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setNewTypeLabel('');
      setNewTypePlural('');
      onToast?.('Category type added', `"${data.categoryType.pluralLabel}" is now available.`, 'success');
      onRefresh();
    } else {
      onToast?.('Could not add type', data.error || 'Try a different category name.', 'error');
    }
  };

  const handleSaveTypeEdit = async (id: number) => {
    const res = await authFetch(`/api/category-types/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        organizationId: orgId,
        label: editTypeLabel.trim(),
        pluralLabel: editTypePlural.trim(),
        color: editTypeColor,
      }),
    });
    if (res.ok) {
      setEditingTypeId(null);
      onToast?.('Category type updated', 'Changes saved across your workspace.', 'success');
      onRefresh();
    }
  };

  const executeDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    if (target.scope === 'entry') {
      const res = await authFetch(`/api/departments/${target.item.id}?orgId=${orgId}`, { method: 'DELETE' });
      if (res.ok) {
        if (editingEntry?.id === target.item.id) resetEntryForm();
        onToast?.('Entry removed', `"${target.item.name}" has been deleted.`, 'info');
        onRefresh();
      }
    } else {
      const res = await authFetch(`/api/category-types/${target.item.id}?orgId=${orgId}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        if (activeKind === target.item.slug) setActiveKind('all');
        onToast?.('Category type removed', `"${target.item.label}" deleted.`, 'info');
        onRefresh();
      } else {
        onToast?.('Cannot delete yet', data.error || 'Move entries out of this category first.', 'warning');
      }
    }
  };

  return (
    <div className="space-y-5">
      {/* Category Type Tabs + Actions */}
      <div className="rounded-2xl border border-slate-200/90 dark:border-[#223047] bg-white dark:bg-[#101828] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => setActiveKind('all')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 ${
              activeKind === 'all'
                ? 'bg-[#356DF3] text-white shadow-sm'
                : 'bg-[#F5F7FB] dark:bg-[#172133] text-slate-600 dark:text-slate-300 hover:text-[#101828] dark:hover:text-white'
            }`}
          >
            All ({departments.length})
          </button>
          {categoryTypes.map((ct) => {
            const count = departments.filter((d) => d.kind === ct.slug).length;
            const active = activeKind === ct.slug;
            return (
              <button
                key={ct.id}
                onClick={() => {
                  setActiveKind(ct.slug);
                  if (!editingEntry) {
                    setEntryKind(ct.slug);
                    setEntryColor(ct.color);
                  }
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#101828] dark:bg-[#356DF3] text-white shadow-sm'
                    : 'bg-[#F5F7FB] dark:bg-[#172133] text-slate-600 dark:text-slate-300 hover:text-[#101828] dark:hover:text-white'
                }`}
              >
                <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: ct.color }} />
                <span>
                  {ct.pluralLabel} ({count})
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:flex-none sm:w-56">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search entries..."
              className="w-full pl-8 pr-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
            />
          </div>
          {canManage && (
            <button
              type="button"
              onClick={() => setShowTypesModal(true)}
              className="px-3.5 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-[#223047] hover:bg-slate-50 dark:hover:bg-[#172133] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Tags className="h-3.5 w-3.5 text-[#356DF3]" />
              <span>Manage Category Types</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Grid: List + Add/Edit Form */}
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-2xl border border-slate-200/90 dark:border-[#223047] bg-white dark:bg-[#101828] overflow-hidden">
          {filteredEntries.length === 0 ? (
            <div className="p-12 text-center">
              <FolderKanban className="h-8 w-8 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-semibold text-[#101828] dark:text-white">No categories found</p>
              <p className="text-xs text-slate-500 mt-1">
                Create a department, class, group, or custom category option using the form.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-[#1f2c42] text-left text-xs font-semibold text-slate-500">
                    <th className="py-3.5 px-5">Entry</th>
                    <th className="py-3.5 px-3">Code</th>
                    <th className="py-3.5 px-3">Category</th>
                    <th className="py-3.5 px-3">Members</th>
                    <th className="py-3.5 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1f2c42]">
                  {filteredEntries.map((d) => {
                    const typeMeta = typeMap.get(d.kind);
                    const dotColor = d.color || typeMeta?.color || '#356DF3';
                    const isEditing = editingEntry?.id === d.id;
                    return (
                      <tr
                        key={d.id}
                        className={`transition-colors ${
                          isEditing
                            ? 'bg-[#356DF3]/[0.06] dark:bg-[#356DF3]/15'
                            : 'hover:bg-[#F5F7FB] dark:hover:bg-[#172133]/65'
                        }`}
                      >
                        <td className="py-3 px-5">
                          <div className="flex items-start gap-2.5">
                            <span
                              className="mt-1.5 h-2.5 w-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: dotColor }}
                            />
                            <div className="min-w-0">
                              <p className="font-semibold text-[#101828] dark:text-slate-100 leading-tight">{d.name}</p>
                              <p className="text-xs text-slate-500 truncate mt-0.5">
                                {d.leadName ? `Lead: ${d.leadName}` : d.description || '—'}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3 font-mono text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {d.code}
                        </td>
                        <td className="py-3 px-3 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {typeMeta?.label ?? d.kind}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1 text-xs font-mono font-medium text-slate-700 dark:text-slate-300 tabular-nums">
                            <Users className="h-3 w-3 text-slate-400" />
                            {d.memberCount ?? 0}
                          </span>
                        </td>
                        <td className="py-3 px-5 text-right whitespace-nowrap">
                          {canManage && (
                            <div className="inline-flex items-center gap-1">
                              <button
                                onClick={() => startEditEntry(d)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-[#356DF3] hover:bg-[#356DF3]/10 transition-colors"
                                aria-label={`Edit ${d.name}`}
                                title="Modify entry"
                              >
                                <Edit2 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                onClick={() => setDeleteTarget({ scope: 'entry', item: d })}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-[#E5484D] hover:bg-[#E5484D]/10 transition-colors"
                                aria-label={`Delete ${d.name}`}
                                title="Delete entry"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Add / Edit Entry Form */}
        {canManage && (
          <form
            onSubmit={handleSaveEntry}
            className="lg:col-span-5 rounded-2xl border border-slate-200/90 dark:border-[#223047] bg-white dark:bg-[#101828] p-5 space-y-3.5 h-fit"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold text-[#101828] dark:text-white">
                {editingEntry ? `Modify "${editingEntry.name}"` : 'Add New Category Entry'}
              </h2>
              {editingEntry && (
                <button
                  type="button"
                  onClick={resetEntryForm}
                  className="text-xs font-medium text-slate-500 hover:text-[#101828] dark:hover:text-white"
                >
                  Cancel Edit
                </button>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">Name *</label>
              <input
                required
                placeholder="e.g. Grade 10A, Engineering, Robotics Club"
                value={entryName}
                onChange={(e) => setEntryName(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">Code *</label>
                <input
                  required
                  maxLength={16}
                  placeholder="e.g. G10A"
                  value={entryCode}
                  onChange={(e) => setEntryCode(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] uppercase"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">Category Type</label>
                <select
                  value={entryKind}
                  onChange={(e) => {
                    const slug = e.target.value;
                    setEntryKind(slug);
                    const meta = typeMap.get(slug);
                    if (meta && !editingEntry) setEntryColor(meta.color);
                  }}
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
                >
                  {categoryTypes.map((ct) => (
                    <option key={ct.id} value={ct.slug}>
                      {ct.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">Lead / Teacher / Manager</label>
              <input
                placeholder="Optional lead name"
                value={entryLead}
                onChange={(e) => setEntryLead(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">Description / Notes</label>
              <input
                placeholder="e.g. Morning cohort, Wing B, Room 204"
                value={entryDesc}
                onChange={(e) => setEntryDesc(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1.5">Color Tag</label>
              <div className="flex flex-wrap items-center gap-2">
                {COLOR_OPTIONS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setEntryColor(hex)}
                    className={`h-6 w-6 rounded-full border-2 transition-transform hover:scale-110 ${
                      entryColor.toLowerCase() === hex.toLowerCase()
                        ? 'border-[#356DF3] ring-2 ring-[#356DF3]/30 scale-110'
                        : 'border-white dark:border-[#101828]'
                    }`}
                    style={{ backgroundColor: hex }}
                    aria-label={`Select tag color ${hex}`}
                  />
                ))}
                <input
                  type="color"
                  value={entryColor}
                  onChange={(e) => setEntryColor(e.target.value)}
                  className="h-6 w-8 rounded border border-slate-200 dark:border-[#223047] bg-transparent cursor-pointer"
                  aria-label="Custom tag color"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={savingEntry}
              className="w-full py-2.5 rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
            >
              {editingEntry ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              <span>{savingEntry ? 'Saving...' : editingEntry ? 'Save Changes' : 'Add Entry'}</span>
            </button>
          </form>
        )}
      </div>

      {/* Manage Category Types Modal */}
      {showTypesModal && (
        <div className="fixed inset-0 z-50 bg-[#101828]/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="animate-toast-in w-full max-w-lg rounded-3xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#101828] p-6 space-y-5 shadow-2xl max-h-[88vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#1f2c42] pb-3">
              <div>
                <h2 className="font-display text-lg font-bold text-[#101828] dark:text-white">
                  Manage Category Types
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Create custom groupings like Houses, Faculties, Shifts, or Teams
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowTypesModal(false);
                  setEditingTypeId(null);
                }}
                className="text-slate-400 hover:text-[#101828] dark:hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-[#1f2c42]">
              {categoryTypes.map((ct) => {
                const isEditing = editingTypeId === ct.id;
                const usedCount = departments.filter((d) => d.kind === ct.slug).length;
                return (
                  <div key={ct.id} className="py-3 flex items-center justify-between gap-3">
                    {isEditing ? (
                      <div className="flex-1 flex flex-wrap items-center gap-2">
                        <input
                          value={editTypeLabel}
                          onChange={(e) => setEditTypeLabel(e.target.value)}
                          placeholder="Singular"
                          className="w-32 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
                        />
                        <input
                          value={editTypePlural}
                          onChange={(e) => setEditTypePlural(e.target.value)}
                          placeholder="Plural"
                          className="w-36 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
                        />
                        <input
                          type="color"
                          value={editTypeColor}
                          onChange={(e) => setEditTypeColor(e.target.value)}
                          className="h-7 w-8 rounded border border-slate-200 dark:border-[#223047] bg-transparent cursor-pointer"
                        />
                        <button
                          type="button"
                          onClick={() => void handleSaveTypeEdit(ct.id)}
                          className="px-2.5 py-1.5 rounded-lg bg-[#356DF3] text-white text-xs font-semibold"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingTypeId(null)}
                          className="text-xs text-slate-500"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="h-3 w-3 rounded-full shrink-0" style={{ backgroundColor: ct.color }} />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[#101828] dark:text-white truncate">
                              {ct.pluralLabel}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              Label: {ct.label} · {usedCount} entries
                              {ct.isSystem ? ' · Core' : ''}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTypeId(ct.id);
                              setEditTypeLabel(ct.label);
                              setEditTypePlural(ct.pluralLabel);
                              setEditTypeColor(ct.color);
                            }}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-[#356DF3]"
                            title="Rename or recolor"
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </button>
                          {!ct.isSystem && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget({ scope: 'type', item: ct })}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-[#E5484D]"
                              title="Delete category type"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>

            <form onSubmit={handleAddType} className="pt-4 border-t border-slate-100 dark:border-[#1f2c42] space-y-3">
              <p className="text-xs font-bold text-[#101828] dark:text-white">Add Custom Category Type</p>
              <div className="grid sm:grid-cols-2 gap-2.5">
                <input
                  required
                  maxLength={40}
                  value={newTypeLabel}
                  onChange={(e) => setNewTypeLabel(e.target.value)}
                  placeholder="Singular (e.g. House)"
                  className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
                />
                <input
                  maxLength={50}
                  value={newTypePlural}
                  onChange={(e) => setNewTypePlural(e.target.value)}
                  placeholder="Plural (e.g. School Houses)"
                  className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
                />
              </div>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <span>Color</span>
                  <input
                    type="color"
                    value={newTypeColor}
                    onChange={(e) => setNewTypeColor(e.target.value)}
                    className="h-7 w-9 rounded border border-slate-200 dark:border-[#223047] bg-transparent cursor-pointer"
                  />
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Category Type
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={deleteTarget?.scope === 'type' ? 'Delete category type?' : 'Delete category entry?'}
        message={
          deleteTarget?.scope === 'type'
            ? `Remove the custom category type "${deleteTarget.item.pluralLabel}".`
            : `Delete "${deleteTarget?.item.name ?? ''}"? Assigned profiles will remain active and become unassigned.`
        }
        confirmLabel="Delete"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void executeDelete()}
      />
    </div>
  );
}
