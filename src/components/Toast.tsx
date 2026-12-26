import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

export type ToastType = 'success' | 'error' | 'info';

export interface ToastMessage {
  id: number;
  type: ToastType;
  message: string;
}

interface ToastStackProps {
  toasts: ToastMessage[];
  onDismiss: (id: number) => void;
}

export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-[calc(100vw-2rem)] sm:max-w-sm"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          role={t.type === 'error' ? 'alert' : 'status'}
          className={`flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg border text-sm shadow-sm transition-all ${
            t.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-900 dark:bg-red-950/90 dark:border-red-900 dark:text-red-100'
              : t.type === 'success'
                ? 'bg-white border-slate-200 text-slate-900 dark:bg-[#111827] dark:border-slate-700 dark:text-slate-100'
                : 'bg-white border-slate-200 text-slate-800 dark:bg-[#111827] dark:border-slate-700 dark:text-slate-100'
          }`}
        >
          {t.type === 'success' && (
            <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          )}
          {t.type === 'error' && (
            <AlertCircle className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
          )}
          {t.type === 'info' && (
            <Info className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
          )}
          <span className="flex-1 leading-snug">{t.message}</span>
          <button
            type="button"
            onClick={() => onDismiss(t.id)}
            aria-label="Tutup pemberitahuan"
            className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-0.5 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
