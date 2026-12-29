import { useState, type ChangeEvent, type FormEvent } from 'react';
import { GraduationCap, Building2, CheckCircle2, Upload, X, ShieldCheck } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { Organization } from '../types.ts';
import type { ToastTone } from './Toast.tsx';

interface FreeSchoolRegisterModalProps {
  open?: boolean;
  embedded?: boolean;
  initialMode?: 'school' | 'business';
  defaultEmail?: string;
  defaultName?: string;
  onClose?: () => void;
  onSuccess: (org: Organization) => void;
  onToast: (title: string, message?: string, tone?: ToastTone) => void;
}

export function FreeSchoolRegisterModal({
  open = true,
  embedded = false,
  initialMode = 'school',
  defaultEmail = '',
  defaultName = '',
  onClose,
  onSuccess,
  onToast,
}: FreeSchoolRegisterModalProps) {
  const [mode, setMode] = useState<'school' | 'business'>(initialMode);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // School state
  const [schoolName, setSchoolName] = useState('');
  const [schoolType, setSchoolType] = useState<'school' | 'college' | 'university'>('school');
  const [schoolSubtype, setSchoolSubtype] = useState<'primary' | 'secondary' | 'combined' | 'college' | 'university'>('combined');
  const [schoolCode, setSchoolCode] = useState('');
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [schoolAddress, setSchoolAddress] = useState('');
  const [schoolRegNo, setSchoolRegNo] = useState('');
  const [principalName, setPrincipalName] = useState('');
  const [adminName, setAdminName] = useState(defaultName);
  const [schoolEmail, setSchoolEmail] = useState(defaultEmail);
  const [schoolPhone, setSchoolPhone] = useState('');
  const [schoolWebsite, setSchoolWebsite] = useState('');
  const [schoolOpen, setSchoolOpen] = useState('07:30');
  const [schoolClose, setSchoolClose] = useState('15:30');
  const [schoolColor, setSchoolColor] = useState('#356DF3');
  const [starterClasses, setStarterClasses] = useState('Grade 1, Grade 2, Grade 3, Teaching Staff, Administration');

  // Business state
  const [businessName, setBusinessName] = useState('');
  const [businessCode, setBusinessCode] = useState('');
  const [industry, setIndustry] = useState('');
  const [bizRegNo, setBizRegNo] = useState('');
  const [bizAddress, setBizAddress] = useState('');
  const [ownerName, setOwnerName] = useState(defaultName);
  const [bizEmail, setBizEmail] = useState(defaultEmail);
  const [bizPhone, setBizPhone] = useState('');
  const [bizOpen, setBizOpen] = useState('08:00');
  const [bizClose, setBizClose] = useState('17:00');
  const [bizColor, setBizColor] = useState('#101828');

  if (!embedded && !open) return null;

  const handleLogoFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Select a PNG, JPEG, or WebP image for the logo.');
      return;
    }
    if (file.size > 500 * 1024) {
      setError('Logo image must be 500 KB or smaller.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setLogoUrl(String(reader.result));
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const endpoint = mode === 'school' ? '/api/public/register-school' : '/api/public/register-business';
      const payload =
        mode === 'school'
          ? {
              schoolName,
              schoolType,
              schoolSubtype,
              schoolCode,
              logoUrl,
              address: schoolAddress,
              registrationNumber: schoolRegNo || null,
              principalName,
              adminName,
              officialEmail: schoolEmail,
              contactPhone: schoolPhone,
              website: schoolWebsite || null,
              openingTime: schoolOpen,
              closingTime: schoolClose,
              primaryColor: schoolColor,
              starterClasses: starterClasses
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean)
                .slice(0, 12),
            }
          : {
              businessName,
              businessCode,
              industry: industry || null,
              registrationNumber: bizRegNo || null,
              address: bizAddress,
              ownerName,
              officialEmail: bizEmail,
              contactPhone: bizPhone,
              openingTime: bizOpen,
              closingTime: bizClose,
              primaryColor: bizColor,
            };

      const res = await authFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not complete registration.');
        return;
      }
      onToast(
        mode === 'school' ? 'Free school activated' : 'Business workspace activated',
        data.message,
        'success',
      );
      onSuccess(data.organization);
    } catch {
      setError('Network error while creating workspace.');
    } finally {
      setSubmitting(false);
    }
  };

  const inputClass =
    'w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-sm text-[#101828] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#356DF3]/40';
  const labelClass = 'block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1';

  const cardBody = (
    <div className="bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] rounded-3xl overflow-hidden shadow-xl shadow-[#101828]/8">
      <div className="bg-[#101828] px-6 py-5 text-white flex items-center justify-between gap-4 border-b border-[#223047]">
        <div>
          <h2 className="font-display text-lg font-bold">
            {mode === 'school' ? 'Register Your School — Free Forever' : 'Register a Business Workspace'}
          </h2>
          <p className="text-xs text-[#22C7E8] mt-0.5">
            {mode === 'school'
              ? 'No payment details, no subscription fees, unlimited students and teachers.'
              : 'Separate multi-user workspace for workforce attendance and team communities.'}
          </p>
        </div>
        {!embedded && onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close registration"
            className="h-9 w-9 rounded-xl bg-white/10 hover:bg-white/15 flex items-center justify-center shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="p-6 space-y-5">
        {/* Track switcher */}
        <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#F5F7FB] dark:bg-[#172133] rounded-xl">
          <button
            type="button"
            onClick={() => {
              setMode('school');
              setError(null);
            }}
            className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              mode === 'school'
                ? 'bg-[#356DF3] text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-[#101828] dark:hover:text-white'
            }`}
          >
            <GraduationCap className="h-4 w-4 shrink-0" />
            <span>School (Free)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('business');
              setError(null);
            }}
            className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              mode === 'business'
                ? 'bg-[#101828] text-white shadow-sm dark:bg-white dark:text-[#101828]'
                : 'text-slate-600 dark:text-slate-300 hover:text-[#101828] dark:hover:text-white'
            }`}
          >
            <Building2 className="h-4 w-4 shrink-0" />
            <span>Business</span>
          </button>
        </div>

        {mode === 'school' && (
          <div className="rounded-2xl bg-[#16A36A]/10 border border-[#16A36A]/25 px-4 py-3 text-xs text-[#0f6b46] dark:text-emerald-300 flex items-start gap-2.5">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-[#16A36A]" />
            <span>
              <strong>FREE TO DOWNLOAD. FREE TO REGISTER. FREE TO USE.</strong> Unlimited students, teachers, QR ID cards, attendance scanning, messaging, and ad-free reports.
            </span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'school' ? (
            <>
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className={labelClass}>School Name *</label>
                  <input required value={schoolName} onChange={(e) => setSchoolName(e.target.value)} placeholder="e.g. Oakridge High School" className={inputClass} />
                </div>
                <div>
                  <label className={labelClass}>School Code (optional)</label>
                  <input value={schoolCode} onChange={(e) => setSchoolCode(e.target.value.toUpperCase())} placeholder="e.g. OHS26" maxLength={10} className={inputClass} />
                </div>
                <div>
                  <label className={labelClass}>Institution Type</label>
                  <select value={schoolType} onChange={(e) => setSchoolType(e.target.value as 'school' | 'college' | 'university')} className={inputClass}>
                    <option value="school">School</option>
                    <option value="college">College</option>
                    <option value="university">University</option>
                  </select>
                </div>
                <div>
                  <label className={labelClass}>Level / Subtype</label>
                  <select value={schoolSubtype} onChange={(e) => setSchoolSubtype(e.target.value as typeof schoolSubtype)} className={inputClass}>
                    <option value="primary">Primary School</option>
                    <option value="secondary">Secondary / High School</option>
                    <option value="combined">Combined Campus</option>
                    <option value="college">College</option>
                    <option value="university">University</option>
                  </select>
                </div>
                <div>
                  <label className={labelClass}>Principal Name *</label>
                  <input required value={principalName} onChange={(e) => setPrincipalName(e.target.value)} placeholder="Full name" className={inputClass} />
                </div>
                <div>
                  <label className={labelClass}>Administrator Name *</label>
                  <input required value={adminName} onChange={(e) => setAdminName(e.target.value)} placeholder="Your full name" className={inputClass} />
                </div>
                <div>
                  <label className={labelClass}>Official Email *</label>
                  <input required type="email" value={schoolEmail} onChange={(e) => setSchoolEmail(e.target.value)} placeholder="admin@school.edu" className={inputClass} />
                </div>
                <div>
                  <label className={labelClass}>Contact Phone *</label>
                  <input required value={schoolPhone} onChange={(e) => setSchoolPhone(e.target.value)} placeholder="+1 555 0100" className={inputClass} />
                </div>
                <div className="sm:col-span-2">
                  <label className={labelClass}>Campus Address *</label>
                  <input required value={schoolAddress} onChange={(e) => setSchoolAddress(e.target.value)} placeholder="Street address, city" className={inputClass} />
                </div>
                <div>
                  <label className={labelClass}>Registration Number</label>
                  <input value={schoolRegNo} onChange={(e) => setSchoolRegNo(e.target.value)} placeholder="Optional ministry ID" className={inputClass} />
                </div>
                <div>
                  <label className={labelClass}>Website</label>
                  <input value={schoolWebsite} onChange={(e) => setSchoolWebsite(e.target.value)} placeholder="https://school.edu" className={inputClass} />
                </div>
                <div>
                  <label className={labelClass}>Opening Time</label>
                  <input type="time" value={schoolOpen} onChange={(e) => setSchoolOpen(e.target.value)} className={inputClass} />
                </div>
                <div>
                  <label className={labelClass}>Closing Time</label>
                  <input type="time" value={schoolClose} onChange={(e) => setSchoolClose(e.target.value)} className={inputClass} />
                </div>
                <div className="sm:col-span-2">
                  <label className={labelClass}>Starter Classes & Departments (comma-separated)</label>
                  <input value={starterClasses} onChange={(e) => setStarterClasses(e.target.value)} className={inputClass} />
                </div>
                <div>
                  <label className={labelClass}>School Brand Color</label>
                  <div className="flex items-center gap-2.5">
                    <input type="color" value={schoolColor} onChange={(e) => setSchoolColor(e.target.value)} className="h-10 w-12 rounded-lg border border-slate-200 dark:border-[#223047] bg-transparent cursor-pointer" />
                    <span className="text-xs font-mono text-slate-500">{schoolColor}</span>
                  </div>
                </div>
                <div>
                  <label className={labelClass}>School Logo (PNG/JPG, max 500 KB)</label>
                  <label className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border border-dashed border-slate-300 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer hover:border-[#356DF3]">
                    <Upload className="h-4 w-4" />
                    <span>{logoUrl ? 'Logo selected' : 'Upload logo'}</span>
                    <input type="file" accept="image/*" onChange={handleLogoFile} className="hidden" />
                  </label>
                </div>
              </div>
            </>
          ) : (
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>Business Name *</label>
                <input required value={businessName} onChange={(e) => setBusinessName(e.target.value)} placeholder="e.g. Horizon Logistics" className={inputClass} />
              </div>
              <div>
                <label className={labelClass}>Organisation Code (optional)</label>
                <input value={businessCode} onChange={(e) => setBusinessCode(e.target.value.toUpperCase())} placeholder="e.g. HZL26" maxLength={10} className={inputClass} />
              </div>
              <div>
                <label className={labelClass}>Industry</label>
                <input value={industry} onChange={(e) => setIndustry(e.target.value)} placeholder="e.g. Healthcare, Retail, Tech" className={inputClass} />
              </div>
              <div>
                <label className={labelClass}>Registration Number</label>
                <input value={bizRegNo} onChange={(e) => setBizRegNo(e.target.value)} placeholder="Optional company ID" className={inputClass} />
              </div>
              <div>
                <label className={labelClass}>Owner / Director Name *</label>
                <input required value={ownerName} onChange={(e) => setOwnerName(e.target.value)} placeholder="Full name" className={inputClass} />
              </div>
              <div>
                <label className={labelClass}>Official Email *</label>
                <input required type="email" value={bizEmail} onChange={(e) => setBizEmail(e.target.value)} placeholder="ops@company.com" className={inputClass} />
              </div>
              <div>
                <label className={labelClass}>Contact Phone *</label>
                <input required value={bizPhone} onChange={(e) => setBizPhone(e.target.value)} placeholder="+1 555 0199" className={inputClass} />
              </div>
              <div>
                <label className={labelClass}>Brand Color</label>
                <div className="flex items-center gap-2.5">
                  <input type="color" value={bizColor} onChange={(e) => setBizColor(e.target.value)} className="h-10 w-12 rounded-lg border border-slate-200 dark:border-[#223047] bg-transparent cursor-pointer" />
                  <span className="text-xs font-mono text-slate-500">{bizColor}</span>
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className={labelClass}>Physical Address *</label>
                <input required value={bizAddress} onChange={(e) => setBizAddress(e.target.value)} placeholder="Street address, city" className={inputClass} />
              </div>
              <div>
                <label className={labelClass}>Opening Time</label>
                <input type="time" value={bizOpen} onChange={(e) => setBizOpen(e.target.value)} className={inputClass} />
              </div>
              <div>
                <label className={labelClass}>Closing Time</label>
                <input type="time" value={bizClose} onChange={(e) => setBizClose(e.target.value)} className={inputClass} />
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-[#E5484D]/30 bg-[#E5484D]/10 px-4 py-3 text-xs text-[#E5484D] dark:text-red-300">
              {error}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              <ShieldCheck className="h-4 w-4 text-[#16A36A]" />
              Isolated tenant workspace · Instant activation
            </span>
            <button
              type="submit"
              disabled={submitting}
              className="px-6 py-2.5 rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white text-sm font-semibold shadow-lg shadow-[#356DF3]/25 disabled:opacity-60 whitespace-nowrap"
            >
              {submitting
                ? 'Creating workspace...'
                : mode === 'school'
                  ? 'Activate Free School'
                  : 'Create Business Workspace'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );

  if (embedded) return cardBody;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#101828]/70 backdrop-blur-xs overflow-y-auto">
      <div className="w-full max-w-2xl my-auto">{cardBody}</div>
    </div>
  );
}
