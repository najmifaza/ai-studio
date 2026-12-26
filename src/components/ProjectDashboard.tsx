import { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import {
  apiRequest,
  ApiError,
  formatDateId,
  PRIORITY_LABELS,
  PRIORITY_STYLES,
  ROLE_LABELS,
} from '../lib/api.ts';
import type { ProjectStats, TaskPriority } from '../types.ts';
import { Avatar } from './Avatar.tsx';

interface ProjectDashboardProps {
  projectId: string;
  refreshToken: number;
  onOpenTask: (taskId: string) => void;
}

export function ProjectDashboard({
  projectId,
  refreshToken,
  onOpenTask,
}: ProjectDashboardProps) {
  const [stats, setStats] = useState<ProjectStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    apiRequest<{ stats: ProjectStats }>(`/api/projects/${projectId}/stats`)
      .then((res) => {
        if (active) setStats(res.stats);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof ApiError ? err.message : 'Gagal memuat statistik proyek.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [projectId, refreshToken]);

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6 animate-pulse">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 rounded-xl bg-slate-200/70 dark:bg-slate-800/60" />
          ))}
        </div>
        <div className="h-56 rounded-xl bg-slate-200/70 dark:bg-slate-800/60" />
      </div>
    );
  }

  if (error || !stats) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
        <div
          role="alert"
          className="p-4 rounded-lg border border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200 text-sm"
        >
          {error || 'Statistik tidak tersedia.'}
        </div>
      </div>
    );
  }

  const maxColCount = Math.max(1, ...stats.byColumn.map((c) => c.count));
  const completionPct =
    stats.totalTasks > 0 ? Math.round((stats.completedCount / stats.totalTasks) * 100) : 0;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-8 overflow-y-auto h-full">
      {/* 4-column summary strip (single-elevation hairline) */}
      <section className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-[#111827] divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 overflow-hidden">
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total tugas</p>
          <p className="mt-2 text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {stats.totalTasks}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {stats.unassignedCount} belum ditugaskan
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Selesai</p>
          <p className="mt-2 text-3xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            {stats.completedCount}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {completionPct}% dari seluruh tugas
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Lewat tenggat</p>
          <p className="mt-2 text-3xl font-bold font-mono tabular-nums text-red-700 dark:text-red-400">
            {stats.overdueCount}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {stats.overdueCount > 0 ? 'Perlu perhatian segera' : 'Seluruh jadwal aman'}
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Anggota aktif</p>
          <p className="mt-2 text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {stats.workloadByMember.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Tersebar di {stats.byColumn.length} kolom
          </p>
        </div>
      </section>

      {/* Distribution grids */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-[#111827] p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Jumlah tugas per status
          </h2>
          <div className="space-y-3.5">
            {stats.byColumn.map((col) => {
              const pct = Math.round((col.count / maxColCount) * 100);
              return (
                <div key={col.columnId} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700 dark:text-slate-300">{col.nama}</span>
                    <span className="font-mono tabular-nums text-slate-900 dark:text-white font-semibold">
                      {col.count}
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-blue-600 dark:bg-blue-500 transition-all"
                      style={{ width: `${Math.max(col.count > 0 ? 4 : 0, pct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="lg:col-span-5 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-[#111827] p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Distribusi prioritas
          </h2>
          <div className="space-y-3.5">
            {(['URGENT', 'HIGH', 'MEDIUM', 'LOW'] as TaskPriority[]).map((p) => {
              const count = stats.byPriority[p];
              const pct = stats.totalTasks > 0 ? Math.round((count / stats.totalTasks) * 100) : 0;
              return (
                <div key={p} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className={`font-medium ${PRIORITY_STYLES[p].text}`}>
                      {PRIORITY_LABELS[p]}
                    </span>
                    <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {count} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${PRIORITY_STYLES[p].bar}`}
                      style={{ width: `${Math.max(count > 0 ? 4 : 0, pct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Workload per member table */}
      <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-[#111827] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Beban kerja per anggota
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                <th className="text-left font-medium px-5 py-2.5">Anggota</th>
                <th className="text-left font-medium px-4 py-2.5">Peran</th>
                <th className="text-right font-medium px-4 py-2.5">Aktif</th>
                <th className="text-right font-medium px-4 py-2.5">Selesai</th>
                <th className="text-right font-medium px-4 py-2.5">Terlambat</th>
                <th className="text-right font-medium px-5 py-2.5">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {stats.workloadByMember.map((m) => (
                <tr key={m.userId} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-2.5">
                      <Avatar name={m.nama} src={m.avatarUrl} size="sm" />
                      <span className="font-medium text-slate-900 dark:text-white text-xs sm:text-sm">
                        {m.nama}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                    {ROLE_LABELS[m.role]}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-xs sm:text-sm text-slate-900 dark:text-slate-100">
                    {m.active}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-xs sm:text-sm text-emerald-700 dark:text-emerald-400">
                    {m.done}
                  </td>
                  <td
                    className={`px-4 py-3 text-right font-mono tabular-nums text-xs sm:text-sm ${
                      m.overdue > 0
                        ? 'text-red-700 dark:text-red-400 font-semibold'
                        : 'text-slate-400'
                    }`}
                  >
                    {m.overdue}
                  </td>
                  <td className="px-5 py-3 text-right font-mono tabular-nums text-xs sm:text-sm font-semibold text-slate-900 dark:text-white">
                    {m.total}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Overdue tasks list */}
      <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-[#111827] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 text-red-600 dark:text-red-400" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Daftar tugas terlambat ({stats.overdueCount})
          </h2>
        </div>

        {stats.overdueTasks.length === 0 ? (
          <p className="px-5 py-6 text-xs text-slate-500 dark:text-slate-400">
            Tidak ada tugas yang melewati tenggat waktu.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
            {stats.overdueTasks.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onOpenTask(t.id)}
                className="w-full px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                    {t.judul}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {t.columnNama} · {PRIORITY_LABELS[t.priority]}
                  </p>
                </div>
                <span className="text-xs font-mono tabular-nums font-medium text-red-700 dark:text-red-400 shrink-0 whitespace-nowrap">
                  {formatDateId(t.dueDate)}
                </span>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
