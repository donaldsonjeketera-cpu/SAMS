import { useEffect } from 'react';
import { CheckCircle2, AlertTriangle, XCircle, Info, X } from 'lucide-react';

export type ToastTone = 'success' | 'error' | 'warning' | 'info';

export interface ToastItem {
  id: string;
  title: string;
  message?: string;
  tone: ToastTone;
}

export function ToastContainer({
  toasts,
  onDismiss,
}: {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;

  return (
    <div
      className="no-print fixed bottom-20 lg:bottom-6 right-4 sm:right-6 z-[70] flex flex-col gap-2.5 w-[min(360px,calc(100vw-2rem))] pointer-events-none"
      aria-live="polite"
    >
      {toasts.map((t) => (
        <ToastRow key={t.id} toast={t} onDismiss={onDismiss} />
      ))}
    </div>
  );
}

function ToastRow({ toast, onDismiss }: { toast: ToastItem; onDismiss: (id: string) => void }) {
  useEffect(() => {
    const timer = setTimeout(() => onDismiss(toast.id), 4200);
    return () => clearTimeout(timer);
  }, [toast.id, onDismiss]);

  const styles: Record<ToastTone, { border: string; icon: typeof CheckCircle2; iconCls: string }> = {
    success: {
      border: 'border-[#16A36A]/30 bg-white dark:bg-[#172133]',
      icon: CheckCircle2,
      iconCls: 'text-[#16A36A]',
    },
    error: {
      border: 'border-[#E5484D]/30 bg-white dark:bg-[#172133]',
      icon: XCircle,
      iconCls: 'text-[#E5484D]',
    },
    warning: {
      border: 'border-[#F5A623]/35 bg-white dark:bg-[#172133]',
      icon: AlertTriangle,
      iconCls: 'text-[#F5A623]',
    },
    info: {
      border: 'border-[#356DF3]/30 bg-white dark:bg-[#172133]',
      icon: Info,
      iconCls: 'text-[#356DF3]',
    },
  };

  const cfg = styles[toast.tone];
  const Icon = cfg.icon;

  return (
    <div
      className={`pointer-events-auto animate-toast-in rounded-xl border ${cfg.border} px-4 py-3 shadow-lg shadow-slate-900/10 dark:shadow-black/30 flex items-start gap-3`}
    >
      <Icon className={`h-4.5 w-4.5 mt-0.5 shrink-0 ${cfg.iconCls}`} />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-[#101828] dark:text-slate-100 leading-snug">{toast.title}</p>
        {toast.message && (
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">{toast.message}</p>
        )}
      </div>
      <button
        onClick={() => onDismiss(toast.id)}
        aria-label="Dismiss notification"
        className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors shrink-0"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  destructive = false,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  destructive?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  if (!open) return null;

  return (
    <div className="no-print fixed inset-0 z-[80] bg-[#101828]/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        className="animate-toast-in w-full max-w-md rounded-2xl border border-slate-200 dark:border-[#223047] bg-white dark:bg-[#101828] p-6 shadow-2xl shadow-slate-950/20"
      >
        <h3 className="font-display text-lg font-bold text-[#101828] dark:text-white">{title}</h3>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-2 leading-relaxed">{message}</p>
        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 text-sm font-medium rounded-xl border border-slate-200 dark:border-[#223047] text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#172133] transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`px-4 py-2 text-sm font-medium rounded-xl text-white transition-colors ${
              destructive ? 'bg-[#E5484D] hover:bg-[#d13a3f]' : 'bg-[#356DF3] hover:bg-[#2558D9]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
