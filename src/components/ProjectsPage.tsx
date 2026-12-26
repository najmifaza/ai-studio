import { useState, type FormEvent } from 'react';
import { Plus, Archive, FolderKanban, AlertTriangle, ArrowRight, X } from 'lucide-react';
import { apiRequest, ApiError, formatRelativeTimeId, ROLE_LABELS } from '../lib/api.ts';
import type { ProjectSummary } from '../types.ts';

interface ProjectsPageProps {
  projects: ProjectSummary[];
  loading: boolean;
  includeArchived: boolean;
  onToggleArchived: (next: boolean) => void;
  onOpenProject: (projectId: string) => void;
  onProjectCreated: (projectId: string) => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function ProjectsPage({
  projects,
  loading,
  includeArchived,
  onToggleArchived,
  onOpenProject,
  onProjectCreated,
  onToast,
}: ProjectsPageProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [nama, setNama] = useState('');
  const [deskripsi, setDeskripsi] = useState('');
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    setCreating(true);
    try {
      const res = await apiRequest<{ project: { id: string } }>('/api/projects', {
        method: 'POST',
        body: JSON.stringify({ nama, deskripsi }),
      });
      setNama('');
      setDeskripsi('');
      setModalOpen(false);
      onToast('success', 'Proyek baru berhasil dibuat.');
      onProjectCreated(res.project.id);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Gagal membuat proyek.');
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-8 py-8 sm:py-10 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Proyek Tim
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Pilih proyek untuk membuka papan kanban, dasbor metrik, atau pengaturan anggota.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800/80">
            <button
              type="button"
              onClick={() => onToggleArchived(false)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                !includeArchived
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-[#1E293B] dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              Aktif
            </button>
            <button
              type="button"
              onClick={() => onToggleArchived(true)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                includeArchived
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-[#1E293B] dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              Semua &amp; Arsip
            </button>
          </div>

          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-blue-500"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Proyek baru</span>
          </button>
        </div>
      </div>

      {loading ? (
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-[#111827]">
          {[1, 2, 3].map((i) => (
            <div key={i} className="p-5 animate-pulse flex items-center justify-between gap-4">
              <div className="space-y-2 flex-1">
                <div className="h-4 w-56 bg-slate-200 dark:bg-slate-800 rounded" />
                <div className="h-3 w-80 max-w-full bg-slate-100 dark:bg-slate-800/60 rounded" />
              </div>
              <div className="h-4 w-24 bg-slate-100 dark:bg-slate-800/60 rounded" />
            </div>
          ))}
        </div>
      ) : projects.length === 0 ? (
        <div className="border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-10 text-center bg-white dark:bg-[#111827]">
          <FolderKanban className="h-8 w-8 mx-auto text-slate-400 mb-3" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Belum ada proyek
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm mx-auto">
            Buat proyek pertama Anda untuk mulai menyusun kolom kanban dan mengundang anggota tim.
          </p>
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Buat proyek pertama</span>
          </button>
        </div>
      ) : (
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
          {projects.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => onOpenProject(p.id)}
              className="w-full text-left px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {p.nama}
                  </span>
                  {p.archivedAt && (
                    <span className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                      <Archive className="h-3 w-3" />
                      Diarsipkan
                    </span>
                  )}
                </div>
                {p.deskripsi && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1">
                    {p.deskripsi}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  <span className="font-medium text-slate-700 dark:text-slate-300">
                    {ROLE_LABELS[p.role]}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{p.taskCount} tugas</span>
                  <span aria-hidden="true">·</span>
                  <span>{p.memberCount} anggota</span>
                  {p.overdueCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 text-red-700 dark:text-red-400 font-medium">
                        <AlertTriangle className="h-3 w-3" />
                        {p.overdueCount} lewat tenggat
                      </span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span>Diperbarui {formatRelativeTimeId(p.updatedAt)}</span>
                </div>
              </div>

              <span className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 dark:text-blue-400 shrink-0 whitespace-nowrap">
                Buka papan
                <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Modal buat proyek baru */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/40 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-project-title"
        >
          <div className="w-full max-w-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl shadow-lg p-6">
            <div className="flex items-center justify-between mb-4">
              <h2
                id="create-project-title"
                className="text-base font-semibold text-slate-900 dark:text-white"
              >
                Buat proyek baru
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Tutup dialog"
                className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {formError && (
              <div
                role="alert"
                className="mb-4 p-2.5 rounded-lg border border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200 text-xs"
              >
                {formError}
              </div>
            )}

            <form onSubmit={handleCreate} className="space-y-4">
              <div>
                <label
                  htmlFor="proj-nama"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Nama proyek
                </label>
                <input
                  id="proj-nama"
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  autoFocus
                  value={nama}
                  onChange={(e) => setNama(e.target.value)}
                  placeholder="Contoh: Aplikasi Mobile Pelanggan"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label
                  htmlFor="proj-desc"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Deskripsi singkat
                </label>
                <textarea
                  id="proj-desc"
                  rows={3}
                  maxLength={1000}
                  value={deskripsi}
                  onChange={(e) => setDeskripsi(e.target.value)}
                  placeholder="Tujuan proyek dan ruang lingkup pekerjaan..."
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
                />
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Kolom bawaan Todo, Dikerjakan, Review, dan Selesai akan dibuat otomatis. Anda menjadi Owner proyek ini.
              </p>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white"
                >
                  {creating ? 'Menyimpan...' : 'Buat Proyek'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
