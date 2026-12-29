import { useEffect, useMemo, useState } from 'react';
import {
  Printer,
  FileDown,
  RefreshCw,
  CheckSquare,
  Square,
  RotateCcw,
  Palette,
  Save,
  SlidersHorizontal,
  IdCard,
  Building2,
  Calendar,
  Phone,
  Mail,
  Globe,
  MapPin,
  User,
  ShieldCheck,
  Heart,
  Award,
  Star,
  BookmarkPlus,
  Trash2,
  Layers,
  X,
} from 'lucide-react';
import type {
  BlueprintTemplate,
  CategoryType,
  Department,
  IdCardTemplate,
  Organization,
  Person,
  UserRole,
} from '../types.ts';
import { BarcodeSvg, QrCodeImage } from './QrBarcode.tsx';
import { exportIdCardsPDF } from '../lib/exportUtils.ts';
import { authFetch } from '../lib/firebase.ts';
import { ConfirmDialog, type ToastTone } from './Toast.tsx';

interface PalettePreset {
  label: string;
  primary: string;
  secondary: string;
  accentText: string;
  cardBg: string;
}

const PALETTE_PRESETS: PalettePreset[] = [
  { label: 'Royal Academy', primary: '#0B3B8C', secondary: '#2563EB', accentText: '#7DD3FC', cardBg: '#FFFFFF' },
  { label: 'Midnight Corp', primary: '#101828', secondary: '#356DF3', accentText: '#22C7E8', cardBg: '#FFFFFF' },
  { label: 'Emerald Health', primary: '#0B6B53', secondary: '#14B8A6', accentText: '#99F6E4', cardBg: '#FFFFFF' },
  { label: 'Crimson Scholar', primary: '#7F1D1D', secondary: '#DC2626', accentText: '#FCA5A5', cardBg: '#FFFDFB' },
  { label: 'Indigo Tech', primary: '#312E81', secondary: '#6366F1', accentText: '#C7D2FE', cardBg: '#FFFFFF' },
  { label: 'Heritage Gold', primary: '#1E293B', secondary: '#D97706', accentText: '#FDE68A', cardBg: '#FFFDF7' },
];

function normalizeTemplate(raw?: string | null): BlueprintTemplate {
  if (raw === 'split-wave' || raw === 'classic-navy') return 'split-wave';
  if (raw === 'centered-crest' || raw === 'vertical-badge') return 'centered-crest';
  if (raw === 'minimal-wave' || raw === 'modern-clean') return 'minimal-wave';
  return 'split-wave';
}

function parseValues(raw?: string | null): string[] {
  const parts = (raw || 'Trust · Integrity · Care · Excellence')
    .split(/[·,|/]/)
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.slice(0, 4);
}

function shadeHex(hex: string, factor: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return '#1D4ED8';
  const r = Math.min(255, Math.max(0, Math.round(parseInt(clean.slice(0, 2), 16) * factor)));
  const g = Math.min(255, Math.max(0, Math.round(parseInt(clean.slice(2, 4), 16) * factor)));
  const b = Math.min(255, Math.max(0, Math.round(parseInt(clean.slice(4, 6), 16) * factor)));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

function formatShortJoinDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function initialsOf(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((s) => s[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'ID'
  );
}

const VALUE_ICONS = [Heart, ShieldCheck, Award, Star];

function OrgLogoMark({ org, size = 34, colorOverride }: { org: Organization; size?: number; colorOverride?: string }) {
  const borderCol = colorOverride || org.primaryColor || '#0B3B8C';
  if (org.logoUrl) {
    return (
      <img
        src={org.logoUrl}
        alt={org.name}
        style={{ width: size, height: size }}
        className="object-contain rounded-lg shrink-0"
      />
    );
  }
  return (
    <div
      style={{ width: size, height: size, borderColor: borderCol, color: borderCol }}
      className="rounded-full border-2 flex items-center justify-center font-display font-bold text-[11px] bg-white shrink-0"
    >
      {org.code.slice(0, 3)}
    </div>
  );
}

function PortraitImage({ person, className }: { person: Person; className: string }) {
  const [failed, setFailed] = useState(false);
  if (person.photoUrl && !failed) {
    return (
      <img
        src={person.photoUrl}
        alt={person.fullName}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={className}
      />
    );
  }
  return (
    <div
      className={`${className} bg-gradient-to-br from-slate-200 to-slate-300 text-[#101828] flex items-center justify-center font-display font-bold text-2xl select-none`}
    >
      {initialsOf(person.fullName)}
    </div>
  );
}

interface IdCardsViewProps {
  organization: Organization;
  people: Person[];
  departments: Department[];
  categoryTypes: CategoryType[];
  templates: IdCardTemplate[];
  initialSelectedId?: number | null;
  userRole: UserRole;
  onRefresh: () => void;
  onToast?: (title: string, message?: string, tone?: ToastTone) => void;
}

export function IdCardsView({
  organization,
  people,
  departments,
  categoryTypes,
  templates,
  initialSelectedId,
  userRole,
  onRefresh,
  onToast,
}: IdCardsViewProps) {
  const activePeople = people.filter((p) => p.status === 'active');

  const [activeTemplateId, setActiveTemplateId] = useState<number | null>(null);
  const [template, setTemplate] = useState<BlueprintTemplate>(normalizeTemplate(organization.idCardTemplate));
  const [primaryColor, setPrimaryColor] = useState<string>(organization.primaryColor || '#0B3B8C');
  const [secondaryColor, setSecondaryColor] = useState<string>(
    organization.primaryColor === '#101828' ? '#2563EB' : shadeHex(organization.primaryColor || '#0B3B8C', 1.38),
  );
  const [accentTextColor, setAccentTextColor] = useState<string>('#7DD3FC');
  const [cardBgColor, setCardBgColor] = useState<string>('#FFFFFF');

  const [typeFilter, setTypeFilter] = useState<'all' | 'student' | 'employee'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [selectedIds, setSelectedIds] = useState<number[]>(
    initialSelectedId ? [initialSelectedId] : activePeople.slice(0, 6).map((p) => p.id),
  );
  const [cardSide, setCardSide] = useState<'front' | 'back'>('front');
  const [includeBacks, setIncludeBacks] = useState(true);
  const [showQr, setShowQr] = useState(true);
  const [showBarcode, setShowBarcode] = useState(true);
  const [showValues, setShowValues] = useState(true);
  const [showCustomizer, setShowCustomizer] = useState(true);

  const [replacingId, setReplacingId] = useState<number | null>(null);
  const [confirmReplace, setConfirmReplace] = useState<Person | null>(null);
  const [confirmDeleteTemplate, setConfirmDeleteTemplate] = useState<IdCardTemplate | null>(null);
  const [exporting, setExporting] = useState(false);
  const [savingStyle, setSavingStyle] = useState(false);

  // Save As Reusable Template Modal
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [newTemplateName, setNewTemplateName] = useState('');
  const [newTemplateAudience, setNewTemplateAudience] = useState<'all' | 'student' | 'employee'>('all');
  const [newTemplateDefault, setNewTemplateDefault] = useState(false);

  const canManageTemplates = ['super_admin', 'admin', 'hr_management'].includes(userRole);
  const canReplace = ['super_admin', 'admin', 'hr_management'].includes(userRole);

  const applySavedTemplate = (tpl: IdCardTemplate) => {
    setActiveTemplateId(tpl.id);
    setTemplate(normalizeTemplate(tpl.baseBlueprint));
    setPrimaryColor(tpl.primaryColor);
    setSecondaryColor(tpl.secondaryColor);
    setAccentTextColor(tpl.accentTextColor);
    setCardBgColor(tpl.cardBgColor);
    setShowQr(tpl.showQr);
    setShowBarcode(tpl.showBarcode);
    setShowValues(tpl.showValues);
    setIncludeBacks(tpl.includeBacks);
    if (tpl.targetAudience) setTypeFilter(tpl.targetAudience);
  };

  // Load org's default saved template once available or when organization changes
  useEffect(() => {
    const def = templates.find((t) => t.isDefault) ?? templates[0];
    if (def && activeTemplateId === null) {
      applySavedTemplate(def);
    } else if (!def) {
      setTemplate(normalizeTemplate(organization.idCardTemplate));
      setPrimaryColor(organization.primaryColor || '#0B3B8C');
      setSecondaryColor(
        organization.primaryColor === '#101828' ? '#2563EB' : shadeHex(organization.primaryColor || '#0B3B8C', 1.38),
      );
      setAccentTextColor('#7DD3FC');
      setCardBgColor('#FFFFFF');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organization.id, templates.length]);

  const groupedCategories = useMemo(() => {
    const groups = new Map<string, { label: string; items: Department[] }>();
    const typeMap = new Map(categoryTypes.map((c) => [c.slug, c]));
    for (const d of departments) {
      const typeMeta = typeMap.get(d.kind);
      const label = typeMeta?.pluralLabel || `${d.kind.charAt(0).toUpperCase()}${d.kind.slice(1)}s`;
      const existing = groups.get(d.kind) ?? { label, items: [] };
      existing.items.push(d);
      groups.set(d.kind, existing);
    }
    return Array.from(groups.values());
  }, [departments, categoryTypes]);

  const visiblePeople = activePeople.filter((p) => {
    if (typeFilter !== 'all' && p.personType !== typeFilter) return false;
    if (categoryFilter !== 'all' && String(p.departmentId ?? '') !== categoryFilter) return false;
    return true;
  });

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const selectAllVisible = () => setSelectedIds(visiblePeople.map((p) => p.id));
  const clearSelection = () => setSelectedIds([]);

  const cardsToOutput =
    selectedIds.length > 0 ? activePeople.filter((p) => selectedIds.includes(p.id)) : visiblePeople;

  const activeTemplateObj = templates.find((t) => t.id === activeTemplateId) ?? null;

  const darkWave = shadeHex(primaryColor, 0.78);
  const lightWave = secondaryColor || shadeHex(primaryColor, 1.38);
  const coreValues = parseValues(organization.coreValues);
  const mission =
    organization.missionStatement || 'Delivering excellence through integrity, accountability, and presence.';
  const orgWithColor = { ...organization, primaryColor, idCardTemplate: template };

  const handleExportPdf = async () => {
    if (cardsToOutput.length === 0) return;
    setExporting(true);
    try {
      await exportIdCardsPDF(cardsToOutput, orgWithColor, {
        includeBacks,
        template,
        showQr,
        showBarcode,
        showValues,
        secondaryColor,
        accentTextColor,
        cardBgColor,
      });
      onToast?.(
        'PDF exported',
        `${cardsToOutput.length} ${activeTemplateObj ? `"${activeTemplateObj.name}"` : template.replace('-', ' ')} cards generated${includeBacks ? ' with duplex backs' : ''}.`,
        'success',
      );
    } catch {
      onToast?.('PDF export failed', 'Could not generate ID cards PDF.', 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleSaveNewTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newTemplateName.trim().length < 2) return;
    setSavingStyle(true);
    try {
      const res = await authFetch('/api/id-templates', {
        method: 'POST',
        body: JSON.stringify({
          organizationId: organization.id,
          name: newTemplateName.trim(),
          baseBlueprint: template,
          primaryColor,
          secondaryColor,
          accentTextColor,
          cardBgColor,
          showQr,
          showBarcode,
          showValues,
          includeBacks,
          targetAudience: newTemplateAudience,
          isDefault: newTemplateDefault,
        }),
      });
      const data = await res.json();
      if (res.ok && data.template) {
        setActiveTemplateId(data.template.id);
        setShowSaveModal(false);
        setNewTemplateName('');
        onToast?.('Template saved', `"${data.template.name}" is now reusable for future batches.`, 'success');
        onRefresh();
      } else {
        onToast?.('Could not save', data.error || 'Please check template settings.', 'error');
      }
    } finally {
      setSavingStyle(false);
    }
  };

  const handleUpdateCurrentTemplate = async () => {
    if (!activeTemplateObj) return;
    setSavingStyle(true);
    try {
      const res = await authFetch(`/api/id-templates/${activeTemplateObj.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          organizationId: organization.id,
          baseBlueprint: template,
          primaryColor,
          secondaryColor,
          accentTextColor,
          cardBgColor,
          showQr,
          showBarcode,
          showValues,
          includeBacks,
          targetAudience: typeFilter,
        }),
      });
      if (res.ok) {
        onToast?.('Template updated', `Changes saved to "${activeTemplateObj.name}".`, 'success');
        onRefresh();
      } else {
        onToast?.('Update failed', 'Could not update template.', 'error');
      }
    } finally {
      setSavingStyle(false);
    }
  };

  const handleSetDefaultTemplate = async (tpl: IdCardTemplate) => {
    const res = await authFetch(`/api/id-templates/${tpl.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ organizationId: organization.id, isDefault: true }),
    });
    if (res.ok) {
      onToast?.('Default updated', `"${tpl.name}" is now the organization default.`, 'success');
      onRefresh();
    }
  };

  const handleDeleteTemplate = async (tpl: IdCardTemplate) => {
    setConfirmDeleteTemplate(null);
    const res = await authFetch(`/api/id-templates/${tpl.id}?orgId=${organization.id}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      if (activeTemplateId === tpl.id) setActiveTemplateId(null);
      onToast?.('Template deleted', `"${tpl.name}" has been removed.`, 'info');
      onRefresh();
    }
  };

  const handleReplaceCard = async (person: Person) => {
    setConfirmReplace(null);
    setReplacingId(person.id);
    try {
      const res = await authFetch(`/api/people/${person.id}/replace-card`, {
        method: 'POST',
        body: JSON.stringify({ organizationId: organization.id }),
      });
      if (res.ok) {
        onToast?.('Card replaced', `Previous QR token for ${person.fullName} has been permanently revoked.`, 'success');
        onRefresh();
      }
    } finally {
      setReplacingId(null);
    }
  };

  const renderSplitWaveFront = (person: Person) => (
    <div
      className="relative w-full aspect-[54/85.6] rounded-[18px] text-[#101828] overflow-hidden flex flex-col justify-between select-none"
      style={{ backgroundColor: cardBgColor }}
    >
      <div className="absolute top-2.5 left-1/2 -translate-x-1/2 w-12 h-2.5 rounded-full bg-slate-200/90 border border-slate-300/80 z-30 shadow-inner" />

      <div className="relative flex-1 pt-7 px-4 flex items-end justify-between">
        <div className="relative z-20 self-start pt-4 w-[48%] flex flex-col items-center text-center">
          <OrgLogoMark org={orgWithColor} size={44} colorOverride={darkWave} />
          <p
            className="font-display text-[11px] font-extrabold leading-tight uppercase tracking-tight mt-2 line-clamp-2"
            style={{ color: darkWave }}
          >
            {organization.name}
          </p>
          {organization.tagline && (
            <p className="text-[8px] italic text-slate-600 leading-tight mt-0.5 line-clamp-2">
              &ldquo;{organization.tagline}&rdquo;
            </p>
          )}
        </div>

        <div className="relative z-10 w-[56%] h-[88%] -mr-2 mb-[-18px] rounded-t-2xl overflow-hidden">
          <PortraitImage person={person} className="w-full h-full object-cover object-top" />
        </div>
      </div>

      <div className="relative z-20 -mt-12">
        <svg viewBox="0 0 320 72" preserveAspectRatio="none" className="w-full h-14 block">
          <path d="M0,10 C95,62 215,18 320,56 L320,72 L0,72 Z" fill={lightWave} />
          <path d="M0,26 C105,72 220,30 320,66 L320,72 L0,72 Z" fill={darkWave} />
        </svg>

        <div
          className="px-4 pb-3 pt-1 text-white"
          style={{ background: `linear-gradient(180deg, ${darkWave} 0%, ${shadeHex(darkWave, 0.55)} 100%)` }}
        >
          <p className="font-display text-[14px] font-extrabold tracking-wide uppercase text-center leading-tight truncate">
            {person.fullName}
          </p>
          <p className="text-[10px] font-medium text-center truncate mt-0.5" style={{ color: accentTextColor }}>
            {person.personType === 'student'
              ? person.classOrGrade || person.departmentName || 'Student'
              : person.jobTitle || person.departmentName || 'Staff Member'}
          </p>

          <div className="mt-3 space-y-1.5 text-[9.5px]">
            <div className="flex items-center gap-2">
              <IdCard className="h-3 w-3 shrink-0" style={{ color: accentTextColor }} />
              <span className="text-slate-300 w-14 shrink-0">ID NO:</span>
              <span className="font-mono font-semibold tabular-nums truncate">{person.personCode}</span>
            </div>
            <div className="flex items-center gap-2">
              <Building2 className="h-3 w-3 shrink-0" style={{ color: accentTextColor }} />
              <span className="text-slate-300 w-14 shrink-0">Group:</span>
              <span className="font-medium truncate">{person.departmentName || person.classOrGrade || 'General'}</span>
            </div>
            <div className="flex items-center gap-2">
              <Calendar className="h-3 w-3 shrink-0" style={{ color: accentTextColor }} />
              <span className="text-slate-300 w-14 shrink-0">Joined:</span>
              <span className="font-mono tabular-nums truncate">{formatShortJoinDate(person.enrolledDate)}</span>
            </div>
          </div>

          {showValues && coreValues.length > 0 && (
            <div className="mt-3 pt-2 border-t border-white/15 text-[7.5px] font-bold tracking-[0.12em] uppercase text-center truncate text-white/90">
              {coreValues.slice(0, 3).join('  ·  ')}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  const renderSplitWaveBack = (person: Person) => (
    <div
      className="relative w-full aspect-[54/85.6] rounded-[18px] text-[#101828] overflow-hidden flex flex-col justify-between select-none"
      style={{ backgroundColor: cardBgColor }}
    >
      <svg viewBox="0 0 320 120" preserveAspectRatio="none" className="absolute top-0 left-0 w-full h-24 pointer-events-none">
        <path d="M0,0 L125,0 C82,55 38,85 0,115 Z" fill={lightWave} />
        <path d="M0,0 L92,0 C60,44 26,68 0,92 Z" fill={darkWave} />
      </svg>

      <div className="absolute top-2.5 left-1/2 -translate-x-1/2 w-12 h-2.5 rounded-full bg-slate-200/90 border border-slate-300/80 z-30 shadow-inner" />

      <div className="relative z-10 flex-1 flex flex-col items-center px-5 pt-9 pb-2 text-center">
        <p className="font-display text-[12px] font-extrabold uppercase tracking-tight leading-tight line-clamp-1" style={{ color: darkWave }}>
          {organization.name}
        </p>
        {organization.tagline && (
          <p className="text-[8px] italic text-slate-600 mt-0.5 line-clamp-1">&ldquo;{organization.tagline}&rdquo;</p>
        )}

        <div className="w-full mt-5">
          <p className="text-[9px] font-semibold text-slate-600">
            {person.personType === 'student' ? 'Student Signature' : 'Employee Signature'}
          </p>
          <div className="h-6 border-b border-slate-800/70 flex items-end justify-center pb-0.5">
            <span className="text-[10px] italic text-slate-400 font-serif">{person.fullName}</span>
          </div>
        </div>

        <div className="w-full mt-4 text-left space-y-1.5">
          <p className="text-[9px] font-bold text-slate-700 text-center">Emergency Contact</p>
          <div className="flex items-center gap-2 text-[9px] text-slate-800 pl-3">
            <span className="h-4 w-4 rounded-full text-white flex items-center justify-center shrink-0" style={{ backgroundColor: darkWave }}>
              <Phone className="h-2.5 w-2.5" />
            </span>
            <span className="font-mono font-semibold tabular-nums truncate">
              {person.emergencyContact || person.guardianPhone || organization.phone || '—'}
            </span>
          </div>
          <div className="flex items-center gap-2 text-[9px] text-slate-800 pl-3">
            <span className="h-4 w-4 rounded-full text-white flex items-center justify-center shrink-0" style={{ backgroundColor: darkWave }}>
              <User className="h-2.5 w-2.5" />
            </span>
            <span className="truncate">
              {person.personType === 'student'
                ? person.guardianName || 'Parent / Guardian'
                : person.supervisorName || 'HR / Administration'}
            </span>
          </div>
        </div>

        {showQr && (
          <div className="mt-4 p-1.5 rounded-xl border border-slate-300 bg-white shadow-sm">
            <QrCodeImage value={person.qrToken} size={86} className="border-0" />
          </div>
        )}
      </div>

      <div className="relative z-10">
        <svg viewBox="0 0 320 44" preserveAspectRatio="none" className="w-full h-9 block">
          <path d="M0,18 C115,48 220,38 320,4 L320,44 L0,44 Z" fill={lightWave} />
          <path d="M0,26 C125,52 230,42 320,16 L320,44 L0,44 Z" fill={darkWave} />
        </svg>
        <div
          className="px-4 pb-3 pt-0.5 text-[7.5px] leading-snug text-white/95"
          style={{ background: `linear-gradient(180deg, ${darkWave} 0%, ${shadeHex(darkWave, 0.55)} 100%)` }}
        >
          <p>
            This ID is the property of <strong className="font-bold">{organization.name.toUpperCase()}</strong>.
          </p>
          <p className="text-white/80">
            If found, please return to {organization.address || organization.phone || 'administration desk'}.
          </p>
        </div>
      </div>
    </div>
  );

  const renderCenteredCrestFront = (person: Person) => (
    <div
      className="relative w-full aspect-[54/85.6] rounded-[18px] text-[#101828] overflow-hidden flex flex-col justify-between select-none"
      style={{ backgroundColor: cardBgColor }}
    >
      <svg viewBox="0 0 320 110" preserveAspectRatio="none" className="absolute top-0 left-0 w-full h-24 pointer-events-none">
        <path d="M0,0 L132,0 C82,22 36,52 0,92 Z" fill={lightWave} />
        <path d="M0,0 L102,0 C60,18 24,42 0,68 Z" fill={darkWave} />
      </svg>

      <div className="absolute top-2.5 left-1/2 -translate-x-1/2 w-12 h-2.5 rounded-full bg-slate-200/90 border border-slate-300/80 z-30 shadow-inner" />

      <div className="relative z-10 flex-1 flex flex-col items-center px-4 pt-8 text-center">
        <OrgLogoMark org={orgWithColor} size={46} colorOverride={darkWave} />
        <p className="font-display text-[12px] font-extrabold uppercase tracking-tight mt-1.5 leading-tight line-clamp-1" style={{ color: darkWave }}>
          {organization.name}
        </p>
        {organization.tagline && (
          <p className="text-[8px] font-medium mt-0.5 line-clamp-1" style={{ color: primaryColor }}>
            {organization.tagline}
          </p>
        )}

        <div className="relative w-full flex items-center justify-center my-3">
          <svg viewBox="0 0 280 40" className="absolute inset-x-0 w-full h-10 opacity-35 pointer-events-none" fill="none">
            <path d="M0,20 L65,20 L74,10 L82,30 L90,20 L190,20 L198,8 L206,32 L214,20 L280,20" stroke={lightWave} strokeWidth="2" />
          </svg>
          <div className="relative h-24 w-24 rounded-full overflow-hidden border-[3px] border-white shadow-md ring-2 ring-slate-200">
            <PortraitImage person={person} className="w-full h-full object-cover object-top" />
          </div>
        </div>

        <p className="font-display text-[14px] font-extrabold uppercase tracking-tight leading-tight truncate max-w-full" style={{ color: darkWave }}>
          {person.fullName}
        </p>
        <p className="text-[9.5px] font-bold uppercase tracking-wider text-slate-600 truncate max-w-full mt-0.5">
          {person.personType === 'student' ? person.classOrGrade || 'Student' : person.jobTitle || 'Staff Member'}
        </p>

        <div className="w-full h-px bg-slate-200/90 my-2.5" />

        <div className="w-full space-y-1 text-[9px] text-left px-2">
          <div className="flex items-center gap-2">
            <IdCard className="h-3 w-3 shrink-0" style={{ color: primaryColor }} />
            <span className="text-slate-500 w-12 shrink-0">ID No.</span>
            <span className="font-mono font-semibold text-[#101828] tabular-nums truncate">: {person.personCode}</span>
          </div>
          <div className="flex items-center gap-2">
            <Building2 className="h-3 w-3 shrink-0" style={{ color: primaryColor }} />
            <span className="text-slate-500 w-12 shrink-0">Group</span>
            <span className="font-medium text-[#101828] truncate">: {person.departmentName || person.classOrGrade || 'General'}</span>
          </div>
          <div className="flex items-center gap-2">
            <Calendar className="h-3 w-3 shrink-0" style={{ color: primaryColor }} />
            <span className="text-slate-500 w-12 shrink-0">Joined</span>
            <span className="font-mono text-[#101828] tabular-nums truncate">: {formatShortJoinDate(person.enrolledDate)}</span>
          </div>
        </div>

        <div className="mt-2.5 flex flex-col items-center">
          <div className="h-6 flex items-end justify-center">
            {organization.authorizedSignatureUrl ? (
              <img src={organization.authorizedSignatureUrl} alt="Authorized signature" className="max-h-6 object-contain" />
            ) : (
              <span className="text-[10px] italic text-slate-400 font-serif">Authorized</span>
            )}
          </div>
          <div className="w-24 border-t border-slate-400 pt-0.5 text-[7.5px] font-semibold text-slate-500">
            Authorized Signature
          </div>
        </div>
      </div>

      <svg viewBox="0 0 320 40" preserveAspectRatio="none" className="w-full h-9 block shrink-0">
        <path d="M0,26 C115,44 215,6 320,18 L320,40 L0,40 Z" fill={lightWave} />
        <path d="M0,32 C125,46 230,18 320,24 L320,40 L0,40 Z" fill={darkWave} />
      </svg>
    </div>
  );

  const renderCenteredCrestBack = (person: Person) => (
    <div
      className="relative w-full aspect-[54/85.6] rounded-[18px] text-[#101828] overflow-hidden flex flex-col justify-between select-none"
      style={{ backgroundColor: cardBgColor }}
    >
      <div className="absolute top-2.5 left-1/2 -translate-x-1/2 w-12 h-2.5 rounded-full bg-slate-200/90 border border-slate-300/80 z-30 shadow-inner" />

      <div className="relative z-10 flex-1 flex flex-col items-center px-4 pt-8 text-center">
        <OrgLogoMark org={orgWithColor} size={42} colorOverride={darkWave} />

        <div
          className="mt-3 px-4 py-1 rounded-full text-white text-[9.5px] font-bold tracking-wide"
          style={{ backgroundColor: lightWave }}
        >
          Our Mission
        </div>
        <p className="text-[8.5px] text-slate-700 leading-relaxed mt-2 line-clamp-3 px-1">{mission}</p>

        {showValues && coreValues.length > 0 && (
          <div className="w-full grid grid-cols-4 gap-1 mt-3.5">
            {coreValues.slice(0, 4).map((val, idx) => {
              const Icon = VALUE_ICONS[idx % VALUE_ICONS.length];
              return (
                <div key={val} className="flex flex-col items-center gap-1">
                  <div
                    className="h-6 w-6 rounded-full text-white flex items-center justify-center"
                    style={{ backgroundColor: darkWave }}
                  >
                    <Icon className="h-3 w-3" />
                  </div>
                  <span className="text-[7px] font-semibold text-slate-700 truncate max-w-full">{val}</span>
                </div>
              );
            })}
          </div>
        )}

        <div className="mt-3 flex items-center justify-center gap-2.5">
          {showQr && <QrCodeImage value={person.qrToken} size={46} className="border-slate-200" />}
          {showBarcode && (
            <div className="flex flex-col items-center">
              <BarcodeSvg value={person.personCode} height={22} className="w-24" />
              <span className="font-mono text-[7.5px] text-slate-600 tabular-nums mt-0.5">{person.personCode}</span>
            </div>
          )}
        </div>
      </div>

      <div className="relative z-10">
        <svg viewBox="0 0 320 34" preserveAspectRatio="none" className="w-full h-7 block">
          <path d="M0,18 C95,38 210,-2 320,16 L320,34 L0,34 Z" fill={lightWave} />
          <path d="M0,26 C110,42 225,8 320,24 L320,34 L0,34 Z" fill={darkWave} />
        </svg>
        <div
          className="px-4 pb-3 pt-0.5 text-white space-y-1 text-[8px]"
          style={{ background: `linear-gradient(180deg, ${darkWave} 0%, ${shadeHex(darkWave, 0.55)} 100%)` }}
        >
          <div className="flex items-center gap-2 truncate">
            <Phone className="h-2.5 w-2.5 shrink-0" style={{ color: accentTextColor }} />
            <span className="truncate font-mono tabular-nums">{organization.phone || '—'}</span>
          </div>
          <div className="flex items-center gap-2 truncate">
            <Mail className="h-2.5 w-2.5 shrink-0" style={{ color: accentTextColor }} />
            <span className="truncate">{organization.email || '—'}</span>
          </div>
          <div className="flex items-center gap-2 truncate">
            <Globe className="h-2.5 w-2.5 shrink-0" style={{ color: accentTextColor }} />
            <span className="truncate">{organization.website || '—'}</span>
          </div>
          <div className="flex items-center gap-2 truncate">
            <MapPin className="h-2.5 w-2.5 shrink-0" style={{ color: accentTextColor }} />
            <span className="truncate">{organization.address || organization.name}</span>
          </div>
        </div>
      </div>
    </div>
  );

  const renderMinimalWaveFront = (person: Person) => (
    <div
      className="relative w-full aspect-[54/85.6] rounded-[18px] text-[#101828] overflow-hidden flex flex-col justify-between select-none"
      style={{ backgroundColor: cardBgColor }}
    >
      <svg viewBox="0 0 320 42" preserveAspectRatio="none" className="w-full h-9 block shrink-0">
        <path d="M0,0 L320,0 L320,26 C210,44 105,6 0,30 Z" fill={darkWave} />
        <path d="M0,0 L320,0 L320,16 C210,32 110,2 0,20 Z" fill={lightWave} />
      </svg>

      <div className="absolute top-2 left-1/2 -translate-x-1/2 w-12 h-2 rounded-full bg-white/80 z-30" />

      <div className="flex-1 flex flex-col items-center px-4 py-2 text-center justify-between">
        <div className="flex items-center gap-2 justify-center">
          <OrgLogoMark org={orgWithColor} size={28} colorOverride={darkWave} />
          <div className="text-left min-w-0">
            <p className="font-display text-[10px] font-bold truncate max-w-[140px]" style={{ color: darkWave }}>
              {organization.name}
            </p>
            <p className="text-[7.5px] uppercase tracking-wider text-slate-500">
              {person.personType === 'student' ? 'Student Badge' : 'Staff Badge'}
            </p>
          </div>
        </div>

        <div className="h-24 w-24 rounded-2xl overflow-hidden border border-slate-200 shadow-sm">
          <PortraitImage person={person} className="w-full h-full object-cover object-top" />
        </div>

        <div className="w-full">
          <p className="font-display text-[13px] font-bold text-[#101828] truncate">{person.fullName}</p>
          <p className="text-[9.5px] text-slate-600 truncate">
            {person.departmentName || person.classOrGrade || person.jobTitle || organization.type}
          </p>
          <p className="font-mono text-[10px] font-bold tabular-nums mt-1" style={{ color: primaryColor }}>
            {person.personCode}
          </p>
        </div>

        {showQr && <QrCodeImage value={person.qrToken} size={66} className="border-slate-200" />}
        {showBarcode && <BarcodeSvg value={person.personCode} height={16} className="w-32" />}
      </div>

      <svg viewBox="0 0 320 18" preserveAspectRatio="none" className="w-full h-4 block shrink-0">
        <path d="M0,10 C110,18 220,0 320,10 L320,18 L0,18 Z" fill={darkWave} />
      </svg>
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#101828] dark:text-white">
            ID Card Generator
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Personalize brand palettes, save reusable card templates, and batch-export by department, class, or group
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setShowCustomizer((v) => !v)}
            className="px-3.5 py-2.5 text-xs font-semibold rounded-xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#101828] hover:bg-slate-50 dark:hover:bg-[#172133] flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal className="h-4 w-4" />
            <span>{showCustomizer ? 'Hide Studio' : 'Customize'}</span>
          </button>
          <button
            onClick={() => window.print()}
            className="px-3.5 py-2.5 text-xs font-semibold rounded-xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#101828] hover:bg-slate-50 dark:hover:bg-[#172133] flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <Printer className="h-4 w-4" />
            <span>Print ({cardsToOutput.length})</span>
          </button>
          <button
            onClick={() => void handleExportPdf()}
            disabled={exporting || cardsToOutput.length === 0}
            className="px-4 py-2.5 text-xs font-semibold rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white flex items-center gap-2 whitespace-nowrap shrink-0 shadow-sm shadow-[#356DF3]/25 disabled:opacity-60"
          >
            <FileDown className="h-4 w-4" />
            <span>{exporting ? 'Generating PDF...' : 'Download Duplex PDF'}</span>
          </button>
        </div>
      </div>

      {/* Saved Reusable Templates Library */}
      {showCustomizer && (
        <div className="no-print rounded-2xl border border-slate-200/90 dark:border-[#223047] bg-white dark:bg-[#101828] p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-[#356DF3]" />
              <h2 className="font-display text-sm font-bold text-[#101828] dark:text-white">
                Saved Reusable Templates
              </h2>
              <span className="text-xs text-slate-500 font-mono tabular-nums">({templates.length})</span>
            </div>

            {canManageTemplates && (
              <div className="flex flex-wrap items-center gap-2">
                {activeTemplateObj && (
                  <button
                    onClick={() => void handleUpdateCurrentTemplate()}
                    disabled={savingStyle}
                    className="px-3 py-1.5 text-xs font-semibold rounded-xl border border-[#356DF3]/35 text-[#356DF3] hover:bg-[#356DF3]/10 inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>Save Changes to &ldquo;{activeTemplateObj.name}&rdquo;</span>
                  </button>
                )}
                <button
                  onClick={() => {
                    setNewTemplateName(`${organization.code} Custom`);
                    setNewTemplateAudience(typeFilter);
                    setNewTemplateDefault(templates.length === 0);
                    setShowSaveModal(true);
                  }}
                  className="px-3 py-1.5 text-xs font-semibold rounded-xl bg-[#101828] dark:bg-[#356DF3] text-white hover:opacity-90 inline-flex items-center gap-1.5 transition-opacity"
                >
                  <BookmarkPlus className="h-3.5 w-3.5" />
                  <span>Save as New Template</span>
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-2.5">
            {templates.map((tpl) => {
              const isActive = tpl.id === activeTemplateId;
              return (
                <div
                  key={tpl.id}
                  className={`group flex items-center gap-2.5 pl-2.5 pr-2 py-2 rounded-xl border transition-all ${
                    isActive
                      ? 'border-[#356DF3] bg-[#356DF3]/[0.07] dark:bg-[#356DF3]/15 ring-1 ring-[#356DF3]/20'
                      : 'border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] hover:border-slate-300 dark:hover:border-slate-600'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => applySavedTemplate(tpl)}
                    className="flex items-center gap-2.5 text-left"
                  >
                    <span className="flex items-center -space-x-1 shrink-0">
                      <span
                        className="h-4.5 w-4.5 rounded-full border border-white dark:border-[#101828]"
                        style={{ backgroundColor: tpl.primaryColor }}
                      />
                      <span
                        className="h-4.5 w-4.5 rounded-full border border-white dark:border-[#101828]"
                        style={{ backgroundColor: tpl.secondaryColor }}
                      />
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#101828] dark:text-white leading-tight flex items-center gap-1">
                        <span>{tpl.name}</span>
                        {tpl.isDefault && <Star className="h-3 w-3 fill-[#F5A623] text-[#F5A623] shrink-0" />}
                      </p>
                      <p className="text-[10px] text-slate-500 capitalize mt-0.5">
                        {tpl.baseBlueprint.replace('-', ' ')} · {tpl.targetAudience}
                      </p>
                    </div>
                  </button>

                  {canManageTemplates && (
                    <div className="flex items-center gap-0.5 pl-1 border-l border-slate-200 dark:border-[#223047]">
                      {!tpl.isDefault && (
                        <button
                          type="button"
                          onClick={() => void handleSetDefaultTemplate(tpl)}
                          title="Set as default template"
                          className="p-1 rounded-lg text-slate-400 hover:text-[#F5A623] transition-colors"
                        >
                          <Star className="h-3 w-3" />
                        </button>
                      )}
                      {templates.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteTemplate(tpl)}
                          title="Delete template"
                          className="p-1 rounded-lg text-slate-400 hover:text-[#E5484D] transition-colors"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Layout & Filter Bar */}
          <div className="pt-4 border-t border-slate-100 dark:border-[#1f2c42] flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#F5F7FB] dark:bg-[#172133] border border-slate-200/70 dark:border-[#223047]">
              {([
                ['split-wave', 'Split Wave'],
                ['centered-crest', 'Centered Crest'],
                ['minimal-wave', 'Minimal Wave'],
              ] as const).map(([val, label]) => (
                <button
                  key={val}
                  onClick={() => setTemplate(val)}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                    template === val
                      ? 'bg-[#356DF3] text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-[#101828] dark:hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F5F7FB] dark:bg-[#172133] border border-slate-200/70 dark:border-[#223047]">
                {(['all', 'student', 'employee'] as const).map((val) => (
                  <button
                    key={val}
                    onClick={() => setTypeFilter(val)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg capitalize transition-colors whitespace-nowrap shrink-0 ${
                      typeFilter === val
                        ? 'bg-[#101828] dark:bg-[#356DF3] text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {val}
                  </button>
                ))}
              </div>

              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                aria-label="Filter cards by department, class, or group"
                className="px-3 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
              >
                <option value="all">All Categories & Groups</option>
                {groupedCategories.map((g) => (
                  <optgroup key={g.label} label={g.label}>
                    {g.items.map((item) => (
                      <option key={item.id} value={String(item.id)}>
                        {item.name} ({item.code})
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>

              <button
                onClick={() => setCardSide((s) => (s === 'front' ? 'back' : 'front'))}
                className="px-3.5 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-[#223047] hover:bg-slate-50 dark:hover:bg-[#172133] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>{cardSide === 'front' ? 'Preview Back Side' : 'Preview Front Side'}</span>
              </button>
            </div>
          </div>

          {/* 4-Color Branding Personalizer + Presets */}
          <div className="pt-4 border-t border-slate-100 dark:border-[#1f2c42] grid lg:grid-cols-12 gap-4 items-center">
            <div className="lg:col-span-7 flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400">
                <Palette className="h-3.5 w-3.5" />
                Brand Palette
              </span>

              {([
                ['Primary', primaryColor, setPrimaryColor],
                ['Wave', secondaryColor, setSecondaryColor],
                ['Highlight', accentTextColor, setAccentTextColor],
                ['Card BG', cardBgColor, setCardBgColor],
              ] as const).map(([label, val, setter]) => (
                <label key={label} className="inline-flex items-center gap-1.5 cursor-pointer text-xs text-slate-600 dark:text-slate-300">
                  <input
                    type="color"
                    value={val}
                    onChange={(e) => setter(e.target.value)}
                    aria-label={`${label} color`}
                    className="h-7 w-7 rounded-lg border border-slate-200 dark:border-[#223047] cursor-pointer bg-transparent p-0.5"
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>

            <div className="lg:col-span-5 flex flex-wrap items-center lg:justify-end gap-1.5">
              {PALETTE_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  title={preset.label}
                  onClick={() => {
                    setPrimaryColor(preset.primary);
                    setSecondaryColor(preset.secondary);
                    setAccentTextColor(preset.accentText);
                    setCardBgColor(preset.cardBg);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-[#223047] hover:border-[#356DF3]/50 bg-[#F5F7FB] dark:bg-[#172133] transition-colors"
                >
                  <span className="h-3.5 w-3.5 rounded-full" style={{ backgroundColor: preset.primary }} />
                  <span className="h-3.5 w-3.5 rounded-full -ml-1.5 ring-1 ring-white dark:ring-[#172133]" style={{ backgroundColor: preset.secondary }} />
                  <span className="text-[10px] font-medium text-slate-600 dark:text-slate-300 hidden xl:inline">
                    {preset.label.split(' ')[0]}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-[#1f2c42] flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-300">
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={showQr} onChange={(e) => setShowQr(e.target.checked)} className="h-3.5 w-3.5 accent-[#356DF3]" />
                QR Code
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={showBarcode} onChange={(e) => setShowBarcode(e.target.checked)} className="h-3.5 w-3.5 accent-[#356DF3]" />
                Barcode
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={showValues} onChange={(e) => setShowValues(e.target.checked)} className="h-3.5 w-3.5 accent-[#356DF3]" />
                Core Values
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={includeBacks} onChange={(e) => setIncludeBacks(e.target.checked)} className="h-3.5 w-3.5 accent-[#356DF3]" />
                Duplex Backs
              </label>
            </div>
            <div className="flex items-center gap-3">
              <button onClick={selectAllVisible} className="font-semibold text-[#356DF3] hover:underline">
                Select Visible ({visiblePeople.length})
              </button>
              <button onClick={clearSelection} className="text-slate-500 hover:text-[#101828] dark:hover:text-white">
                Clear ({selectedIds.length})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Vertical CR80 Card Grid */}
      {visiblePeople.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#101828] p-12 text-center">
          <IdCard className="h-8 w-8 text-slate-300 mx-auto mb-2" />
          <p className="text-sm font-semibold text-[#101828] dark:text-white">No active profiles match this filter</p>
          <p className="text-xs text-slate-500 mt-1">Select another department, class, group, or audience tab.</p>
        </div>
      ) : (
        <div className="print-card-grid grid gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {visiblePeople.map((person) => {
            const isSelected = selectedIds.includes(person.id);
            return (
              <div key={person.id} className="print-break-inside-avoid flex flex-col gap-2.5 max-w-[300px] w-full mx-auto">
                <div
                  className={`rounded-[20px] p-0.5 transition-all shadow-md shadow-slate-900/10 ${
                    isSelected
                      ? 'bg-gradient-to-br from-[#356DF3] to-[#22C7E8] ring-2 ring-[#356DF3]/20'
                      : 'bg-slate-200/80 dark:bg-[#223047]'
                  }`}
                >
                  {cardSide === 'back'
                    ? template === 'split-wave'
                      ? renderSplitWaveBack(person)
                      : renderCenteredCrestBack(person)
                    : template === 'split-wave'
                      ? renderSplitWaveFront(person)
                      : template === 'centered-crest'
                        ? renderCenteredCrestFront(person)
                        : renderMinimalWaveFront(person)}
                </div>

                <div className="no-print flex items-center justify-between px-1 text-xs">
                  <button
                    onClick={() => toggleSelect(person.id)}
                    className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-400 hover:text-[#101828] dark:hover:text-white"
                  >
                    {isSelected ? <CheckSquare className="h-3.5 w-3.5 text-[#356DF3]" /> : <Square className="h-3.5 w-3.5" />}
                    <span>{isSelected ? 'Selected' : 'Select'}</span>
                  </button>
                  {canReplace && (
                    <button
                      onClick={() => setConfirmReplace(person)}
                      disabled={replacingId === person.id}
                      className="inline-flex items-center gap-1 text-[#b8760b] dark:text-[#F5A623] hover:underline disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3 w-3 ${replacingId === person.id ? 'animate-spin' : ''}`} />
                      <span>Replace Lost Card</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Save As Reusable Template Modal */}
      {showSaveModal && (
        <div className="fixed inset-0 z-50 bg-[#101828]/65 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveNewTemplate}
            className="animate-toast-in w-full max-w-md rounded-3xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#101828] p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-[#101828] dark:text-white">
                Save Reusable Template
              </h2>
              <button type="button" onClick={() => setShowSaveModal(false)} className="text-slate-400 hover:text-[#101828] dark:hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Live palette swatch strip */}
            <div className="rounded-xl p-3 border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] flex items-center justify-between">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300 capitalize">
                {template.replace('-', ' ')} blueprint
              </span>
              <div className="flex items-center gap-1.5">
                {[primaryColor, secondaryColor, accentTextColor, cardBgColor].map((c, idx) => (
                  <span
                    key={idx}
                    className="h-5 w-5 rounded-md border border-slate-300/70"
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Template Name *
              </label>
              <input
                required
                maxLength={60}
                value={newTemplateName}
                onChange={(e) => setNewTemplateName(e.target.value)}
                placeholder="e.g. Faculty Teal Badge or Grade 12 Gold"
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Intended Audience
              </label>
              <select
                value={newTemplateAudience}
                onChange={(e) => setNewTemplateAudience(e.target.value as 'all' | 'student' | 'employee')}
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133]"
              >
                <option value="all">All (Students & Employees)</option>
                <option value="student">Students Only</option>
                <option value="employee">Employees Only</option>
              </select>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={newTemplateDefault}
                onChange={(e) => setNewTemplateDefault(e.target.checked)}
                className="h-4 w-4 accent-[#356DF3]"
              />
              <span>Set as default template for {organization.name}</span>
            </label>

            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowSaveModal(false)}
                className="px-4 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-[#223047]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingStyle}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white disabled:opacity-60"
              >
                {savingStyle ? 'Saving...' : 'Save Template'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmReplace)}
        title="Replace lost or damaged ID card?"
        message={`A new encrypted QR token will be issued for ${confirmReplace?.fullName ?? 'this profile'}. Their previous card will stop working immediately.`}
        confirmLabel="Issue New Card"
        destructive
        onCancel={() => setConfirmReplace(null)}
        onConfirm={() => {
          if (confirmReplace) void handleReplaceCard(confirmReplace);
        }}
      />

      <ConfirmDialog
        open={Boolean(confirmDeleteTemplate)}
        title="Delete saved template?"
        message={`"${confirmDeleteTemplate?.name ?? ''}" will be removed from your template library.`}
        confirmLabel="Delete Template"
        destructive
        onCancel={() => setConfirmDeleteTemplate(null)}
        onConfirm={() => {
          if (confirmDeleteTemplate) void handleDeleteTemplate(confirmDeleteTemplate);
        }}
      />
    </div>
  );
}
