import { useState } from 'react';

interface AvatarProps {
  src?: string | null;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES = {
  xs: 'h-7 w-7 text-[11px] rounded-lg',
  sm: 'h-9 w-9 text-xs rounded-xl',
  md: 'h-10 w-10 text-sm rounded-xl',
  lg: 'h-14 w-14 text-base rounded-2xl',
  xl: 'h-20 w-20 text-xl rounded-2xl',
};

const PALETTE = [
  'bg-gradient-to-br from-[#101828] to-[#243b63] text-white',
  'bg-gradient-to-br from-[#356DF3] to-[#2558D9] text-white',
  'bg-gradient-to-br from-[#0F4C81] to-[#22C7E8] text-white',
  'bg-gradient-to-br from-[#0B6B53] to-[#16A36A] text-white',
  'bg-gradient-to-br from-[#312E81] to-[#356DF3] text-white',
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'ID';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function Avatar({ src, name, size = 'md', className = '' }: AvatarProps) {
  const [failed, setFailed] = useState(false);
  const toneIdx = name.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0) % PALETTE.length;

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${SIZE_CLASSES[size]} shrink-0 object-cover border border-slate-200/80 dark:border-[#223047] bg-slate-100 dark:bg-[#172133] ${className}`}
      />
    );
  }

  return (
    <div
      aria-label={name}
      className={`${SIZE_CLASSES[size]} ${PALETTE[toneIdx]} shrink-0 font-display font-semibold flex items-center justify-center select-none ${className}`}
    >
      {getInitials(name)}
    </div>
  );
}
