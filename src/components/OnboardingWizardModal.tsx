import { useState } from 'react';
import {
  Building2,
  GraduationCap,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  X,
  Sparkles,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { Organization } from '../types.ts';
import { SamsAppIcon } from './SamsBrand.tsx';

interface OnboardingWizardModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: (org: Organization, note: string) => void;
}

const COLOR_PRESETS = ['#101828', '#356DF3', '#0B3B8C', '#16A36A', '#7C3AED', '#EA580C'];

export function OnboardingWizardModal({ open, onClose, onSuccess }: OnboardingWizardModalProps) {
  const [step, setStep] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [type, setType] = useState<'school' | 'college' | 'business' | 'organization'>('school');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [industry, setIndustry] = useState('');
  const [academicYear, setAcademicYear] = useState(`${new Date().getFullYear()}`);
  const [primaryColor, setPrimaryColor] = useState('#356DF3');
  const [tagline, setTagline] = useState('');

  const [openingTime, setOpeningTime] = useState('08:00');
  const [closingTime, setClosingTime] = useState('16:00');
  const [timezone, setTimezone] = useState('UTC');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [website, setWebsite] = useState('');
  const [planTier, setPlanTier] = useState<'starter' | 'growth' | 'enterprise'>('starter');

  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [expectedStudents, setExpectedStudents] = useState('250');
  const [expectedStaff, setExpectedStaff] = useState('35');
  const [categoriesText, setCategoriesText] = useState('Grade 10, Grade 11, Grade 12, Teaching Faculty, Administration');

  if (!open) return null;

  const isSchool = type === 'school' || type === 'college';

  const selectType = (next: typeof type) => {
    setType(next);
    if (next === 'school' || next === 'college') {
      setCategoriesText('Grade 10, Grade 11, Grade 12, Teaching Faculty, Administration');
      setOpeningTime('08:00');
      setClosingTime('15:30');
    } else {
      setCategoriesText('Operations, Engineering, Human Resources, Finance, Sales');
      setOpeningTime('08:30');
      setClosingTime('17:00');
    }
  };

  const canAdvanceStep1 = name.trim().length >= 2 && code.trim().length >= 2;
  const canAdvanceStep2 = /^\d{2}:\d{2}$/.test(openingTime) && /^\d{2}:\d{2}$/.test(closingTime);

  const handleSubmit = async () => {
    setError(null);
    if (ownerName.trim().length < 2 || !ownerEmail.includes('@')) {
      setError('Enter the administrator full name and valid email address.');
      return;
    }
    setSubmitting(true);
    try {
      const starterCategories = categoriesText
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length >= 2)
        .slice(0, 8);

      const res = await authFetch('/api/platform/organizations/onboard', {
        method: 'POST',
        body: JSON.stringify({
          type,
          name: name.trim(),
          code: code.trim().toUpperCase(),
          registrationNumber: registrationNumber.trim() || null,
          industry: industry.trim() || null,
          academicYear: isSchool ? academicYear.trim() || null : null,
          tagline: tagline.trim() || null,
          primaryColor,
          timezone,
          address: address.trim() || null,
          phone: phone.trim() || null,
          email: email.trim() || null,
          website: website.trim() || null,
          openingTime,
          closingTime,
          ownerName: ownerName.trim(),
          ownerEmail: ownerEmail.trim(),
          ownerPhone: ownerPhone.trim() || null,
          expectedStudents: isSchool ? Number.parseInt(expectedStudents, 10) || 0 : 0,
          expectedStaff: Number.parseInt(expectedStaff, 10) || 10,
          planTier,
          starterCategories,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not register organisation.');
        return;
      }
      onSuccess(data.organization, data.statusNote || 'Workspace provisioned.');
      setStep(1);
      onClose();
    } catch {
      setError('Network error while provisioning workspace.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#101828]/70 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="w-full max-w-2xl rounded-3xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] shadow-2xl overflow-hidden my-6">
        {/* Branded header */}
        <div className="bg-[#101828] px-6 py-5 border-b border-[#223047] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <SamsAppIcon size="sm" />
            <div>
              <h2 className="font-display text-base font-bold text-white">
                Register School or Business Workspace
              </h2>
              <p className="text-xs text-[#22C7E8]">
                Step {step} of 3 · Isolated multi-tenant setup with default schedules & ID template
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="h-9 w-9 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 flex items-center justify-center"
            aria-label="Close wizard"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        {/* Stepper */}
        <div className="px-6 pt-5 pb-2 grid grid-cols-3 gap-2">
          {[
            { n: 1, label: 'Organisation Profile' },
            { n: 2, label: 'Hours & Plan' },
            { n: 3, label: 'Owner & Structure' },
          ].map((s) => (
            <div key={s.n} className="space-y-1.5">
              <div
                className={`h-1.5 rounded-full transition-colors ${
                  step >= s.n ? 'bg-[#356DF3]' : 'bg-slate-200 dark:bg-[#223047]'
                }`}
              />
              <p
                className={`text-[11px] font-semibold truncate ${
                  step === s.n ? 'text-[#356DF3] dark:text-[#22C7E8]' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {s.n}. {s.label}
              </p>
            </div>
          ))}
        </div>

        <div className="p-6 space-y-5 max-h-[65vh] overflow-y-auto">
          {step === 1 && (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                  Organisation Type
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {[
                    { id: 'school' as const, label: 'School', icon: GraduationCap },
                    { id: 'college' as const, label: 'College / Uni', icon: GraduationCap },
                    { id: 'business' as const, label: 'Business', icon: Building2 },
                    { id: 'organization' as const, label: 'Organisation', icon: Building2 },
                  ].map((opt) => {
                    const Icon = opt.icon;
                    const active = type === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => selectType(opt.id)}
                        className={`p-3 rounded-xl border text-left transition-all ${
                          active
                            ? 'border-[#356DF3] bg-[#356DF3]/8 text-[#356DF3] dark:text-[#22C7E8]'
                            : 'border-slate-200 dark:border-[#223047] hover:bg-slate-50 dark:hover:bg-[#172133]'
                        }`}
                      >
                        <Icon className="h-4.5 w-4.5 mb-1.5" />
                        <p className="text-xs font-semibold">{opt.label}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    {isSchool ? 'School / Institution Name' : 'Company / Organisation Name'} *
                  </label>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={isSchool ? 'e.g. St. Mary High School' : 'e.g. Apex Medical Clinic'}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Short Code *
                  </label>
                  <input
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/[^A-Za-z0-9_-]/g, '').toUpperCase().slice(0, 8))}
                    placeholder="e.g. SMHS"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-sm font-mono uppercase"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Registration / License No.
                  </label>
                  <input
                    value={registrationNumber}
                    onChange={(e) => setRegistrationNumber(e.target.value)}
                    placeholder="Optional official ID"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    {isSchool ? 'Academic Year' : 'Industry / Sector'}
                  </label>
                  <input
                    value={isSchool ? academicYear : industry}
                    onChange={(e) => (isSchool ? setAcademicYear(e.target.value) : setIndustry(e.target.value))}
                    placeholder={isSchool ? '2026 / 2027' : 'Healthcare, Logistics, Retail...'}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-sm"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Tagline / Motto
                  </label>
                  <input
                    value={tagline}
                    onChange={(e) => setTagline(e.target.value)}
                    placeholder="Displayed on ID cards & headers"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Primary Brand Colour
                  </label>
                  <div className="flex items-center gap-2">
                    {COLOR_PRESETS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setPrimaryColor(c)}
                        style={{ backgroundColor: c }}
                        className={`h-8 w-8 rounded-lg border-2 transition-transform ${
                          primaryColor === c ? 'border-[#22C7E8] scale-110' : 'border-transparent'
                        }`}
                        aria-label={`Select color ${c}`}
                      />
                    ))}
                    <input
                      type="color"
                      value={primaryColor}
                      onChange={(e) => setPrimaryColor(e.target.value)}
                      className="h-8 w-9 rounded-lg border border-slate-200 cursor-pointer"
                    />
                  </div>
                </div>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <div className="grid sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Opening Time
                  </label>
                  <input
                    type="time"
                    value={openingTime}
                    onChange={(e) => setOpeningTime(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Closing Time
                  </label>
                  <input
                    type="time"
                    value={closingTime}
                    onChange={(e) => setClosingTime(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Timezone
                  </label>
                  <input
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    placeholder="UTC / Africa/Harare"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-sm"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Organisation Phone
                  </label>
                  <input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+44 20 7946 0000"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Organisation Email
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@organisation.com"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-sm"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Website URL
                  </label>
                  <input
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                    placeholder="www.organisation.com"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Physical Address
                  </label>
                  <input
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Street, City"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                  Subscription Tier
                </label>
                <div className="grid grid-cols-3 gap-3">
                  {[
                    { id: 'starter' as const, title: 'Starter', seats: 'Up to 500 seats' },
                    { id: 'growth' as const, title: 'Growth', seats: 'Up to 2,000 seats' },
                    { id: 'enterprise' as const, title: 'Enterprise', seats: 'Up to 10,000 seats' },
                  ].map((tier) => (
                    <button
                      key={tier.id}
                      type="button"
                      onClick={() => setPlanTier(tier.id)}
                      className={`p-3 rounded-xl border text-left transition-all ${
                        planTier === tier.id
                          ? 'border-[#356DF3] bg-[#356DF3]/8'
                          : 'border-slate-200 dark:border-[#223047]'
                      }`}
                    >
                      <p className="text-xs font-bold text-[#101828] dark:text-white">{tier.title}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{tier.seats}</p>
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Primary Administrator Name *
                  </label>
                  <input
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    placeholder="Full name"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Administrator Email *
                  </label>
                  <input
                    type="email"
                    value={ownerEmail}
                    onChange={(e) => setOwnerEmail(e.target.value)}
                    placeholder="principal@school.edu"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-sm"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Admin Phone (OTP/Alerts)
                  </label>
                  <input
                    value={ownerPhone}
                    onChange={(e) => setOwnerPhone(e.target.value)}
                    placeholder="+44 7700 900000"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-sm"
                  />
                </div>
                {isSchool && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Expected Students
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={expectedStudents}
                      onChange={(e) => setExpectedStudents(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-sm"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Expected Staff
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={expectedStaff}
                    onChange={(e) => setExpectedStaff(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Starter {isSchool ? 'Classes & Departments' : 'Departments & Teams'} (comma separated)
                </label>
                <textarea
                  rows={3}
                  value={categoriesText}
                  onChange={(e) => setCategoriesText(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-sm"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-1">
                  <Sparkles className="h-3 w-3 text-[#22C7E8]" />
                  Automatically provisions default work schedule, category types, and reusable ID card template.
                </p>
              </div>
            </>
          )}

          {error && (
            <div className="rounded-xl border border-[#E5484D]/30 bg-[#E5484D]/10 px-4 py-3 text-xs text-[#E5484D] dark:text-red-300">
              {error}
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => (step > 1 ? setStep((s) => s - 1) : onClose())}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#101828] text-xs font-semibold text-slate-700 dark:text-slate-200"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            {step > 1 ? 'Back' : 'Cancel'}
          </button>

          {step < 3 ? (
            <button
              type="button"
              disabled={(step === 1 && !canAdvanceStep1) || (step === 2 && !canAdvanceStep2)}
              onClick={() => setStep((s) => s + 1)}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white text-xs font-semibold disabled:opacity-50"
            >
              Continue
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSubmit()}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#16A36A] hover:bg-[#128a58] text-white text-xs font-semibold disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              {submitting ? 'Provisioning...' : 'Create Workspace'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
