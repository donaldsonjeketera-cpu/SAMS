import { useEffect, useState, type FormEvent } from 'react';
import {
  ShieldCheck,
  BarChart3,
  Clock,
  Moon,
  Sun,
  ArrowRight,
  Lock,
  Mail,
  QrCode,
  Building2,
  Eye,
  EyeOff,
  CheckCircle2,
  KeyRound,
  GraduationCap,
  Download,
  Smartphone,
  Monitor,
  MessageSquare,
  Users,
} from 'lucide-react';
import {
  registerWithEmail,
  resetPassword,
  signInWithEmail,
  signInWithGoogle,
} from '../lib/firebase.ts';
import { SAMS_BRAND } from '../lib/brand.ts';
import { SamsAppIcon, SamsFooter, SamsLogo } from './SamsBrand.tsx';
import { PWAInstallButton } from './PWAInstallButton.tsx';

export interface PendingInviteInfo {
  organizationName: string;
  organizationType: string;
  isFreeSchool: boolean;
  role: string;
  roleLabel: string;
  emailMasked: string;
}

interface SignInViewProps {
  darkMode: boolean;
  onToggleTheme: () => void;
  pendingInviteInfo?: PendingInviteInfo | null;
}

interface PublicPolicyData {
  policy: {
    title: string;
    headline: string;
    message: string;
    guarantees: string[];
    stats: {
      schools: number;
      businesses: number;
      activeOrgs: number;
    };
  };
}

type AuthMode = 'signin' | 'register' | 'reset';
type LandingTab = 'signin' | 'schools' | 'downloads';

export function SignInView({ darkMode, onToggleTheme, pendingInviteInfo }: SignInViewProps) {
  const [tab, setTab] = useState<LandingTab>('signin');
  const [mode, setMode] = useState<AuthMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [policyData, setPolicyData] = useState<PublicPolicyData | null>(null);

  useEffect(() => {
    fetch('/api/public/policy')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.policy) setPolicyData(d);
      })
      .catch(() => {
        // non-blocking
      });
  }, []);

  const handleGoogleSignIn = async () => {
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to sign in right now.';
      setError(msg.replace(/^Firebase:\s*/i, ''));
    } finally {
      setLoading(false);
    }
  };

  const handleEmailSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    if (!email.trim()) {
      setError('Enter your email address.');
      return;
    }
    setLoading(true);
    try {
      if (mode === 'reset') {
        await resetPassword(email);
        setInfo('Password reset link sent if an account exists for this email.');
      } else if (mode === 'register') {
        if (password.length < 6) {
          setError('Password must be at least 6 characters.');
          setLoading(false);
          return;
        }
        await registerWithEmail(email, password);
      } else {
        await signInWithEmail(email, password);
      }
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'Authentication failed.';
      setError(
        raw
          .replace(/^Firebase:\s*/i, '')
          .replace(/\(auth\/operation-not-allowed\)/i, '— Email/Password sign-in is disabled in Firebase Console. Use Google sign-in or enable Email/Password.')
          .replace(/\(auth\/invalid-credential\)/i, '— Incorrect email or password.'),
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F7FB] dark:bg-[#0B1120] text-[#101828] dark:text-slate-100 flex flex-col">
      <div className="h-1 w-full bg-gradient-to-r from-[#101828] via-[#356DF3] to-[#22C7E8]" />

      {/* Clean 3-zone Header */}
      <header className="w-full max-w-[1440px] mx-auto px-5 sm:px-6 lg:px-10 h-20 flex items-center justify-between gap-8">
        <a href="/" className="flex items-center gap-3 whitespace-nowrap shrink-0">
          <SamsAppIcon size="sm" />
          <span className="font-display text-lg font-extrabold tracking-[0.08em] text-[#101828] dark:text-white">
            S<span className="text-[#356DF3] dark:text-[#22C7E8]">A</span>MS
          </span>
        </a>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
          <button
            type="button"
            onClick={() => setTab('signin')}
            className={`whitespace-nowrap shrink-0 pb-1 border-b-2 transition-colors ${
              tab === 'signin'
                ? 'border-[#356DF3] text-[#101828] dark:text-white font-semibold'
                : 'border-transparent hover:text-[#101828] dark:hover:text-white'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => setTab('schools')}
            className={`whitespace-nowrap shrink-0 pb-1 border-b-2 transition-colors ${
              tab === 'schools'
                ? 'border-[#356DF3] text-[#101828] dark:text-white font-semibold'
                : 'border-transparent hover:text-[#101828] dark:hover:text-white'
            }`}
          >
            Free for Schools
          </button>
          <button
            type="button"
            onClick={() => setTab('downloads')}
            className={`whitespace-nowrap shrink-0 pb-1 border-b-2 transition-colors ${
              tab === 'downloads'
                ? 'border-[#356DF3] text-[#101828] dark:text-white font-semibold'
                : 'border-transparent hover:text-[#101828] dark:hover:text-white'
            }`}
          >
            Download Apps
          </button>
        </nav>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="Toggle color theme"
            className="h-10 w-10 rounded-xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#101828] flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#172133] transition-colors"
          >
            {darkMode ? <Sun className="h-4 w-4 text-[#F5A623]" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Mobile Tab Switcher */}
      <div className="md:hidden px-5 pb-3 flex items-center gap-1.5">
        {([
          { id: 'signin', label: 'Sign In' },
          { id: 'schools', label: 'Free Schools' },
          { id: 'downloads', label: 'Downloads' },
        ] as const).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`flex-1 py-2 px-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors ${
              tab === item.id
                ? 'bg-[#356DF3] text-white'
                : 'bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] text-slate-600 dark:text-slate-300'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Invite Banner if opened via ?invite=TOKEN */}
      {pendingInviteInfo && (
        <div className="w-full max-w-[1440px] mx-auto px-5 sm:px-6 lg:px-10 mb-2">
          <div className="rounded-2xl bg-[#356DF3]/10 border border-[#356DF3]/30 px-5 py-3.5 text-sm text-[#101828] dark:text-white flex flex-wrap items-center justify-between gap-3">
            <span>
              You have been invited to join <strong>{pendingInviteInfo.organizationName}</strong> as{' '}
              <strong>{pendingInviteInfo.roleLabel}</strong> ({pendingInviteInfo.emailMasked}). Sign in with that email to accept.
            </span>
            {pendingInviteInfo.isFreeSchool && (
              <span className="text-xs font-semibold text-[#16A36A]">Free School Access</span>
            )}
          </div>
        </div>
      )}

      {tab === 'schools' && (
        <main className="flex-1 w-full max-w-[1200px] mx-auto px-5 sm:px-6 lg:px-10 py-8 space-y-8">
          <div className="rounded-3xl bg-[#101828] text-white p-8 sm:p-10 border border-[#223047] space-y-5">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#22C7E8]">
              <GraduationCap className="h-4 w-4" />
              <span>FREE TO DOWNLOAD. FREE TO REGISTER. FREE TO USE.</span>
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-balance">
              FREE FOR SCHOOLS
            </h1>
            <p className="text-base text-slate-200 max-w-3xl leading-relaxed">
              Empowering schools through technology. SAMS provides free digital attendance management for schools, teachers and students. Register your school, create your accounts and start managing attendance without subscription fees.
            </p>
            <div className="flex flex-wrap items-center gap-4 pt-2">
              <button
                type="button"
                onClick={() => {
                  setTab('signin');
                  setMode('register');
                }}
                className="px-6 py-3 rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white text-sm font-semibold inline-flex items-center gap-2 shadow-lg shadow-[#356DF3]/30"
              >
                <span>Register Your School Free</span>
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setTab('downloads')}
                className="px-6 py-3 rounded-xl bg-white/10 hover:bg-white/15 text-white text-sm font-semibold inline-flex items-center gap-2"
              >
                <Download className="h-4 w-4" />
                <span>Download Free Apps</span>
              </button>
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-4">
            <div className="rounded-2xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] p-6">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Free Schools Onboarded</p>
              <p className="font-display text-3xl font-bold tabular-nums text-[#356DF3] dark:text-[#22C7E8] mt-1">
                {policyData?.policy.stats.schools ?? '—'}
              </p>
            </div>
            <div className="rounded-2xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] p-6">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Subscription Fee for Schools</p>
              <p className="font-display text-3xl font-bold tabular-nums text-[#16A36A] mt-1">$0</p>
            </div>
            <div className="rounded-2xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] p-6">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Active Workspaces</p>
              <p className="font-display text-3xl font-bold tabular-nums text-[#101828] dark:text-white mt-1">
                {policyData?.policy.stats.activeOrgs ?? '—'}
              </p>
            </div>
          </div>

          <div className="rounded-3xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] p-6 sm:p-8 space-y-5">
            <h2 className="font-display text-xl font-bold text-[#101828] dark:text-white">
              Included Free Forever for Schools
            </h2>
            <div className="grid sm:grid-cols-2 gap-3.5 text-sm text-slate-700 dark:text-slate-200">
              {(policyData?.policy.guarantees ?? [
                'Free registration with no payment details or credit card required',
                'Unlimited students, teachers, and administrator accounts',
                'Free QR code generation, ID cards, scanning, and report downloads',
                'Free school social community, messaging, class groups, and announcements',
                'Free in-app notifications (optional SMS/WhatsApp require third-party provider billing)',
                'Ad-free school management environment permanently',
              ]).map((g) => (
                <div key={g} className="flex items-start gap-2.5">
                  <CheckCircle2 className="h-4.5 w-4.5 text-[#16A36A] shrink-0 mt-0.5" />
                  <span>{g}</span>
                </div>
              ))}
            </div>
          </div>
        </main>
      )}

      {tab === 'downloads' && (
        <main className="flex-1 w-full max-w-[1200px] mx-auto px-5 sm:px-6 lg:px-10 py-8 space-y-8">
          <div className="rounded-3xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] p-8 flex flex-wrap items-center justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <h1 className="font-display text-3xl font-extrabold text-[#101828] dark:text-white">
                Download & Install SAMS Free
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                SAMS runs as a fast, installable Progressive Web App across phones, tablets, and desktop computers — with offline-ready attendance scanning and real-time messaging.
              </p>
            </div>
            <PWAInstallButton />
          </div>

          <div className="grid md:grid-cols-3 gap-6">
            <div className="rounded-3xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] p-6 space-y-3">
              <div className="h-11 w-11 rounded-2xl bg-[#16A36A]/10 text-[#16A36A] flex items-center justify-center">
                <Smartphone className="h-5 w-5" />
              </div>
              <h2 className="font-display text-base font-bold text-[#101828] dark:text-white">
                Android (Chrome / Play-Ready)
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Open this app in Google Chrome on Android, tap the menu icon (⋮), and choose <strong>Install app</strong> or <strong>Add to Home screen</strong>. Play Store packaging is ready from the built-in Web App Manifest.
              </p>
            </div>

            <div className="rounded-3xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] p-6 space-y-3">
              <div className="h-11 w-11 rounded-2xl bg-[#356DF3]/10 text-[#356DF3] flex items-center justify-center">
                <Smartphone className="h-5 w-5" />
              </div>
              <h2 className="font-display text-base font-bold text-[#101828] dark:text-white">
                iPhone & iPad (iOS Safari)
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Open this site in Safari, tap the <strong>Share</strong> icon, and select <strong>Add to Home Screen</strong> for a full-screen mobile app icon and instant launch.
              </p>
            </div>

            <div className="rounded-3xl bg-white dark:bg-[#101828] border border-slate-200 dark:border-[#223047] p-6 space-y-3">
              <div className="h-11 w-11 rounded-2xl bg-[#101828]/10 dark:bg-white/10 text-[#101828] dark:text-white flex items-center justify-center">
                <Monitor className="h-5 w-5" />
              </div>
              <h2 className="font-display text-base font-bold text-[#101828] dark:text-white">
                Windows & Mac Desktop
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Use SAMS directly in Chrome, Edge, or Safari, or click the install icon in your browser address bar to launch SAMS in its own dedicated desktop window.
              </p>
            </div>
          </div>
        </main>
      )}

      {tab === 'signin' && (
        <main className="flex-1 w-full max-w-[1440px] mx-auto px-5 sm:px-6 lg:px-10 py-6 lg:py-10 grid lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          {/* Left: Official SAMS Brand Showcase */}
          <div className="lg:col-span-6 flex flex-col justify-center items-start">
            <SamsLogo
              variant="full"
              size="xl"
              className="shadow-xl shadow-[#101828]/8 border border-slate-200/80 mb-6 p-4 sm:p-5"
            />

            <p className="text-sm font-bold tracking-[0.06em] text-[#356DF3] dark:text-[#22C7E8] mb-2">
              {SAMS_BRAND.tagline}
            </p>
            <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl mb-6">
              Smart attendance, private messaging, moderated school & workplace communities, QR ID cards, and safety controls — completely <strong>free forever for schools</strong>.
            </p>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 w-full max-w-xl mb-6">
              {[
                { icon: QrCode, label: 'Scan', sub: 'QR & Barcode' },
                { icon: MessageSquare, label: 'Chat', sub: 'Live Messaging' },
                { icon: Users, label: 'Community', sub: 'Safe Groups' },
                { icon: BarChart3, label: 'Report', sub: 'PDF & Excel' },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.label}
                    className="rounded-2xl bg-white dark:bg-[#101828] border border-slate-200/80 dark:border-[#223047] p-3.5 text-center shadow-xs"
                  >
                    <div className="mx-auto mb-2 h-9 w-9 rounded-xl bg-[#356DF3]/10 dark:bg-[#22C7E8]/15 text-[#356DF3] dark:text-[#22C7E8] flex items-center justify-center">
                      <Icon className="h-4.5 w-4.5" />
                    </div>
                    <p className="font-display text-xs font-bold text-[#101828] dark:text-white">
                      {item.label}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{item.sub}</p>
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setTab('schools')}
              className="inline-flex items-center gap-2 text-xs font-semibold text-[#16A36A] hover:underline"
            >
              <GraduationCap className="h-4 w-4" />
              <span>Free for Schools — Read our permanent zero-fee policy</span>
            </button>
          </div>

          {/* Right: Secure Authentication Card */}
          <div className="lg:col-span-6 flex justify-center lg:justify-end">
            <div className="w-full max-w-md rounded-3xl bg-white dark:bg-[#101828] border border-slate-200/90 dark:border-[#223047] shadow-2xl shadow-[#101828]/10 overflow-hidden">
              <div className="bg-[#101828] px-7 py-5 border-b border-[#223047] flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <SamsAppIcon size="sm" className="ring-1 ring-white/15" />
                  <div>
                    <h1 className="font-display text-base font-bold text-white">
                      {mode === 'signin'
                        ? 'Secure Portal Sign In'
                        : mode === 'register'
                          ? 'Create SAMS Account'
                          : 'Reset Account Password'}
                    </h1>
                    <p className="text-[11px] text-[#22C7E8]">
                      {mode === 'reset'
                        ? 'Send a recovery link to your email'
                        : 'Attendance · Messaging · Communities'}
                    </p>
                  </div>
                </div>
                <ShieldCheck className="h-5 w-5 text-[#16A36A] shrink-0" />
              </div>

              <div className="p-7 space-y-5">
                {mode !== 'reset' && (
                  <>
                    <button
                      type="button"
                      onClick={handleGoogleSignIn}
                      disabled={loading}
                      className="group w-full py-3.5 px-5 rounded-xl bg-[#356DF3] hover:bg-[#2558D9] text-white font-semibold text-sm flex items-center justify-center gap-2.5 transition-all shadow-lg shadow-[#356DF3]/25 disabled:opacity-60"
                    >
                      <span>{loading ? 'Connecting securely...' : 'Continue with Google Account'}</span>
                      <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                    </button>

                    <div className="relative flex items-center">
                      <div className="flex-1 border-t border-slate-200 dark:border-[#223047]" />
                      <span className="px-3 text-[11px] font-medium text-slate-400">
                        or use email
                      </span>
                      <div className="flex-1 border-t border-slate-200 dark:border-[#223047]" />
                    </div>
                  </>
                )}

                <form onSubmit={handleEmailSubmit} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Email Address
                    </label>
                    <div className="relative">
                      <Mail className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        required
                        autoComplete="email"
                        placeholder="name@school-or-company.com"
                        className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-sm text-[#101828] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#356DF3]/40"
                      />
                    </div>
                  </div>

                  {mode !== 'reset' && (
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Password
                        </label>
                        {mode === 'signin' && (
                          <button
                            type="button"
                            onClick={() => {
                              setMode('reset');
                              setError(null);
                              setInfo(null);
                            }}
                            className="text-xs font-medium text-[#356DF3] dark:text-[#22C7E8] hover:underline"
                          >
                            Forgot password?
                          </button>
                        )}
                      </div>
                      <div className="relative">
                        <Lock className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type={showPassword ? 'text' : 'password'}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          required
                          autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                          placeholder="Enter password"
                          className="w-full pl-10 pr-11 py-2.5 rounded-xl border border-slate-200 dark:border-[#223047] bg-[#F5F7FB] dark:bg-[#172133] text-sm text-[#101828] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#356DF3]/40"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                        >
                          {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>
                  )}

                  {error && (
                    <div className="rounded-xl border border-[#E5484D]/30 bg-[#E5484D]/10 px-4 py-3 text-xs text-[#E5484D] dark:text-red-300 leading-relaxed">
                      {error}
                    </div>
                  )}

                  {info && (
                    <div className="rounded-xl border border-[#16A36A]/30 bg-[#16A36A]/10 px-4 py-3 text-xs text-[#16A36A] dark:text-emerald-300 flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>{info}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3 px-5 rounded-xl bg-[#101828] hover:bg-[#172133] dark:bg-white dark:hover:bg-slate-100 text-white dark:text-[#101828] font-semibold text-sm transition-colors disabled:opacity-60"
                  >
                    {loading
                      ? 'Verifying...'
                      : mode === 'signin'
                        ? 'Secure Sign In'
                        : mode === 'register'
                          ? 'Create Account'
                          : 'Send Reset Link'}
                  </button>
                </form>

                <div className="text-center text-xs text-slate-500 dark:text-slate-400">
                  {mode === 'signin' ? (
                    <span>
                      New school or business?{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setMode('register');
                          setError(null);
                          setInfo(null);
                        }}
                        className="font-semibold text-[#356DF3] dark:text-[#22C7E8] hover:underline"
                      >
                        Register free account
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setMode('signin');
                        setError(null);
                        setInfo(null);
                      }}
                      className="font-semibold text-[#356DF3] dark:text-[#22C7E8] hover:underline"
                    >
                      Back to Sign In
                    </button>
                  )}
                </div>

                <div className="rounded-xl bg-[#F5F7FB] dark:bg-[#172133] border border-slate-200/80 dark:border-[#223047] p-3.5 flex items-start gap-2.5 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                  <KeyRound className="h-4 w-4 text-[#356DF3] dark:text-[#22C7E8] shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold text-[#101828] dark:text-white">
                      Private & Safeguarding-First.
                    </span>{' '}
                    Strict school isolation, minor privacy defaults, MFA verification, and moderated communities built in.
                  </div>
                </div>

                <div className="flex items-center justify-center gap-4 text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                  <span className="inline-flex items-center gap-1">
                    <Building2 className="h-3.5 w-3.5 text-[#356DF3]" />
                    Multi-Tenant SaaS
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5 text-[#16A36A]" />
                    Real-Time Sync
                  </span>
                </div>
              </div>
            </div>
          </div>
        </main>
      )}

      <div className="w-full max-w-[1440px] mx-auto px-5 sm:px-6 lg:px-10 pb-8">
        <SamsFooter />
      </div>
    </div>
  );
}
