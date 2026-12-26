import type { ProjectRole, TaskItem, TaskPriority } from '../types.ts';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly latestTask?: TaskItem;
  readonly retryAfterSeconds?: number;

  constructor(
    status: number,
    code: string,
    message: string,
    extra?: { latestTask?: TaskItem; retryAfterSeconds?: number },
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.latestTask = extra?.latestTask;
    this.retryAfterSeconds = extra?.retryAfterSeconds;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (typeof options.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...options,
    headers,
    credentials: 'include',
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : null;

  if (!res.ok) {
    const errObj = data?.error;
    throw new ApiError(
      res.status,
      errObj?.code || 'ERROR',
      errObj?.message || `Permintaan gagal (HTTP ${res.status}).`,
      {
        latestTask: errObj?.latestTask,
        retryAfterSeconds: errObj?.retryAfterSeconds,
      },
    );
  }

  return data as T;
}

export const ROLE_LABELS: Record<ProjectRole, string> = {
  OWNER: 'Owner',
  MEMBER: 'Member',
  VIEWER: 'Viewer',
};

export const PRIORITY_LABELS: Record<TaskPriority, string> = {
  URGENT: 'Mendesak',
  HIGH: 'Tinggi',
  MEDIUM: 'Sedang',
  LOW: 'Rendah',
};

export const PRIORITY_STYLES: Record<
  TaskPriority,
  { text: string; dot: string; bar: string }
> = {
  URGENT: {
    text: 'text-red-700 dark:text-red-400',
    dot: 'bg-red-600 dark:bg-red-500',
    bar: 'bg-red-600 dark:bg-red-500',
  },
  HIGH: {
    text: 'text-amber-700 dark:text-amber-400',
    dot: 'bg-amber-600 dark:bg-amber-500',
    bar: 'bg-amber-500 dark:bg-amber-400',
  },
  MEDIUM: {
    text: 'text-blue-700 dark:text-blue-400',
    dot: 'bg-blue-600 dark:bg-blue-500',
    bar: 'bg-blue-600 dark:bg-blue-500',
  },
  LOW: {
    text: 'text-slate-600 dark:text-slate-400',
    dot: 'bg-slate-400 dark:bg-slate-500',
    bar: 'bg-slate-400 dark:bg-slate-500',
  },
};

export function formatDateId(iso: string | null | undefined): string {
  if (!iso) return 'Tanpa tenggat';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function formatShortDateId(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
  }).format(d);
}

export function formatRelativeTimeId(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return 'baru saja';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} mnt lalu`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} jam lalu`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 7) return `${diffDay} hari lalu`;
  return formatShortDateId(iso);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function toDateInputValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}
