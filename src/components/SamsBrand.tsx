import { SAMS_BRAND } from '../lib/brand.ts';

interface SamsLogoProps {
  variant?: 'full' | 'compact' | 'light-bar';
  className?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

export function SamsLogo({ variant = 'full', className = '', size = 'md' }: SamsLogoProps) {
  if (variant === 'compact') {
    const dim =
      size === 'sm' ? 'h-8 w-8' : size === 'lg' ? 'h-12 w-12' : size === 'xl' ? 'h-16 w-16' : 'h-10 w-10';
    return (
      <img
        src={SAMS_BRAND.assets.appIcon}
        alt="SAMS – Smart Attendance Management System"
        className={`${dim} rounded-xl object-contain shrink-0 shadow-sm ${className}`}
      />
    );
  }

  if (variant === 'light-bar') {
    return (
      <div className={`inline-flex items-center gap-2.5 min-w-0 ${className}`}>
        <img
          src={SAMS_BRAND.assets.shieldMark}
          alt="SAMS Shield Emblem"
          className="h-9 w-9 rounded-xl object-contain bg-[#101828] border border-white/10 shrink-0"
        />
        <div className="min-w-0 leading-none">
          <div className="font-display text-base font-extrabold tracking-[0.08em] text-white">
            S<span className="text-[#22C7E8]">A</span>MS
          </div>
          <div className="text-[9px] font-semibold tracking-[0.09em] text-slate-400 truncate mt-1">
            SMART ATTENDANCE
          </div>
        </div>
      </div>
    );
  }

  const heightClass =
    size === 'sm'
      ? 'h-12'
      : size === 'lg'
        ? 'h-24 sm:h-28'
        : size === 'xl'
          ? 'h-32 sm:h-36'
          : 'h-16 sm:h-20';

  return (
    <div className={`inline-flex items-center justify-center rounded-2xl bg-white p-2 ${className}`}>
      <img
        src={SAMS_BRAND.assets.fullLogo}
        alt="SAMS – Smart Attendance Management System"
        className={`${heightClass} w-auto max-w-full object-contain`}
      />
    </div>
  );
}

interface SamsAppIconProps {
  className?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
}

export function SamsAppIcon({ className = '', size = 'md' }: SamsAppIconProps) {
  const dim =
    size === 'xs'
      ? 'h-7 w-7 rounded-lg'
      : size === 'sm'
        ? 'h-9 w-9 rounded-xl'
        : size === 'lg'
          ? 'h-16 w-16 rounded-2xl'
          : size === 'xl'
            ? 'h-24 w-24 rounded-3xl'
            : 'h-12 w-12 rounded-2xl';
  return (
    <img
      src={SAMS_BRAND.assets.appIcon}
      alt="SAMS App Icon"
      className={`${dim} object-cover shrink-0 shadow-md shadow-[#101828]/20 ${className}`}
    />
  );
}

export function SamsSplashScreen({ message = 'Preparing your secure SAMS workspace...' }: { message?: string }) {
  return (
    <div className="min-h-screen bg-[#101828] text-white flex flex-col items-center justify-center px-6 relative overflow-hidden">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_30%,rgba(53,109,243,0.28),transparent_55%),radial-gradient(circle_at_75%_80%,rgba(34,199,232,0.18),transparent_45%)]" />
      <div className="relative z-10 flex flex-col items-center text-center max-w-sm">
        <div className="relative mb-6">
          <div className="absolute -inset-3 rounded-[2rem] bg-gradient-to-tr from-[#356DF3]/40 to-[#22C7E8]/40 blur-xl animate-pulse" />
          <SamsAppIcon size="xl" className="relative ring-2 ring-white/15" />
        </div>
        <h1 className="font-display text-2xl font-extrabold tracking-[0.1em] text-white">
          S<span className="text-[#22C7E8]">A</span>MS
        </h1>
        <p className="mt-1 text-[11px] font-semibold tracking-[0.14em] text-[#22C7E8] uppercase">
          {SAMS_BRAND.fullName}
        </p>
        <p className="mt-2 text-xs text-slate-400 tracking-wide">
          {SAMS_BRAND.mobileTagline}
        </p>
        <div className="mt-7 w-48 h-1 rounded-full bg-white/10 overflow-hidden">
          <div className="h-full w-1/2 rounded-full bg-gradient-to-r from-[#356DF3] to-[#22C7E8] animate-pulse" />
        </div>
        <p className="mt-3 text-xs text-slate-400">{message}</p>
      </div>
    </div>
  );
}

export function SamsFooter({ compact = false }: { compact?: boolean }) {
  return (
    <footer
      className={`no-print border-t border-slate-200/80 dark:border-[#223047] flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400 ${
        compact ? 'pt-4 mt-6' : 'pt-6 mt-10'
      }`}
    >
      <div className="flex items-center gap-2.5">
        <SamsAppIcon size="xs" />
        <div className="leading-tight">
          <span className="font-display font-bold text-[#101828] dark:text-white tracking-wide">SAMS</span>
          <span className="mx-1.5 text-slate-300 dark:text-slate-600">·</span>
          <span>{SAMS_BRAND.fullName}</span>
        </div>
      </div>
      <span className="text-[11px] tracking-[0.06em] font-medium text-[#356DF3] dark:text-[#22C7E8] text-center">
        {SAMS_BRAND.tagline}
      </span>
    </footer>
  );
}
