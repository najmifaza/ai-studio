import { useEffect, useState, type FormEvent } from 'react';
import {
  Archive,
  Trash2,
  UserPlus,
  Tag,
  History,
  Save,
  RotateCcw,
} from 'lucide-react';
import {
  apiRequest,
  ApiError,
  formatRelativeTimeId,
  ROLE_LABELS,
} from '../lib/api.ts';
import type {
  ActivityItem,
  ProjectDetail,
  ProjectLabel,
  ProjectMember,
  ProjectRole,
} from '../types.ts';
import { Avatar } from './Avatar.tsx';

interface ProjectSettingsProps {
  project: ProjectDetail;
  members: ProjectMember[];
  labels: ProjectLabel[];
  onProjectUpdated: (project: ProjectDetail) => void;
  onProjectDeleted: () => void;
  onMembersRefresh: () => void;
  onLabelsRefresh: () => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

const LABEL_COLORS = ['#2563EB', '#0D9488', '#DC2626', '#D97706', '#4F46E5', '#64748B'];

export function ProjectSettings({
  project,
  members,
  labels,
  onProjectUpdated,
  onProjectDeleted,
  onMembersRefresh,
  onLabelsRefresh,
  onToast,
}: ProjectSettingsProps) {
  const isOwner = project.role === 'OWNER';
  const canEditLabels = project.role === 'OWNER' || project.role === 'MEMBER';

  const [nama, setNama] = useState(project.nama);
  const [deskripsi, setDeskripsi] = useState(project.deskripsi);
  const [savingMeta, setSavingMeta] = useState(false);

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<ProjectRole>('MEMBER');
  const [inviting, setInviting] = useState(false);

  const [labelName, setLabelName] = useState('');
  const [labelColor, setLabelColor] = useState(LABEL_COLORS[0]);

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [activities, setActivities] = useState<ActivityItem[]>([]);
  const [loadingActs, setLoadingActs] = useState(true);

  useEffect(() => {
    setNama(project.nama);
    setDeskripsi(project.deskripsi);
  }, [project.nama, project.deskripsi]);

  useEffect(() => {
    let active = true;
    setLoadingActs(true);
    apiRequest<{ activities: ActivityItem[] }>(`/api/projects/${project.id}/activities?limit=30`)
      .then((res) => {
        if (active) setActivities(res.activities);
      })
      .catch(() => {
        // ignore silently
      })
      .finally(() => {
        if (active) setLoadingActs(false);
      });
    return () => {
      active = false;
    };
  }, [project.id, members.length, labels.length]);

  async function handleSaveProject(e: FormEvent) {
    e.preventDefault();
    if (!isOwner) return;
    setSavingMeta(true);
    try {
      const res = await apiRequest<{ project: ProjectDetail }>(`/api/projects/${project.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ nama: nama.trim(), deskripsi }),
      });
      onProjectUpdated(res.project);
      onToast('success', 'Detail proyek disimpan.');
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal memperbarui proyek.');
    } finally {
      setSavingMeta(false);
    }
  }

  async function handleToggleArchive() {
    if (!isOwner) return;
    const nextArchived = !project.archivedAt;
    try {
      const res = await apiRequest<{ project: ProjectDetail }>(`/api/projects/${project.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ archived: nextArchived }),
      });
      onProjectUpdated(res.project);
      onToast('success', nextArchived ? 'Proyek diarsipkan.' : 'Proyek dipulihkan.');
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal mengubah status arsip.');
    }
  }

  async function handleDeleteProject() {
    if (!isOwner) return;
    try {
      await apiRequest(`/api/projects/${project.id}`, { method: 'DELETE' });
      onToast('success', 'Proyek berhasil dihapus.');
      onProjectDeleted();
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal menghapus proyek.');
    }
  }

  async function handleInvite(e: FormEvent) {
    e.preventDefault();
    if (!isOwner || !inviteEmail.trim()) return;
    setInviting(true);
    try {
      await apiRequest(`/api/projects/${project.id}/members`, {
        method: 'POST',
        body: JSON.stringify({ email: inviteEmail.trim(), role: inviteRole }),
      });
      setInviteEmail('');
      onMembersRefresh();
      onToast('success', 'Anggota ditambahkan ke proyek.');
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal menambahkan anggota.');
    } finally {
      setInviting(false);
    }
  }

  async function handleChangeRole(userId: string, nextRole: ProjectRole) {
    if (!isOwner) return;
    try {
      await apiRequest(`/api/projects/${project.id}/members`, {
        method: 'PATCH',
        body: JSON.stringify({ userId, role: nextRole }),
      });
      onMembersRefresh();
      onToast('success', 'Peran anggota diperbarui.');
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal mengubah peran.');
    }
  }

  async function handleRemoveMember(userId: string, memberNama: string) {
    if (!isOwner) return;
    try {
      await apiRequest(`/api/projects/${project.id}/members/${userId}`, {
        method: 'DELETE',
      });
      onMembersRefresh();
      onToast('success', `${memberNama} dikeluarkan dari proyek.`);
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal mengeluarkan anggota.');
    }
  }

  async function handleAddLabel(e: FormEvent) {
    e.preventDefault();
    if (!canEditLabels || !labelName.trim()) return;
    try {
      await apiRequest(`/api/projects/${project.id}/labels`, {
        method: 'POST',
        body: JSON.stringify({ nama: labelName.trim(), warna: labelColor }),
      });
      setLabelName('');
      onLabelsRefresh();
      onToast('success', 'Label baru ditambahkan.');
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal menambah label.');
    }
  }

  async function handleDeleteLabel(labelId: string) {
    if (!canEditLabels) return;
    try {
      await apiRequest(`/api/projects/${project.id}/labels/${labelId}`, {
        method: 'DELETE',
      });
      onLabelsRefresh();
      onToast('success', 'Label dihapus.');
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal menghapus label.');
    }
  }

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-8 overflow-y-auto h-full">
      {/* Project Metadata */}
      <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-[#111827] p-5 sm:p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Informasi proyek
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {isOwner
                ? 'Hanya Owner yang dapat mengubah detail, mengarsipkan, atau menghapus proyek.'
                : `Peran Anda saat ini: ${ROLE_LABELS[project.role]} (hanya baca untuk pengaturan proyek).`}
            </p>
          </div>
        </div>

        <form onSubmit={(e) => void handleSaveProject(e)} className="space-y-3.5">
          <div>
            <label
              htmlFor="set-proj-nama"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              Nama proyek
            </label>
            <input
              id="set-proj-nama"
              type="text"
              required
              minLength={2}
              maxLength={120}
              disabled={!isOwner}
              value={nama}
              onChange={(e) => setNama(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-70"
            />
          </div>
          <div>
            <label
              htmlFor="set-proj-desc"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              Deskripsi
            </label>
            <textarea
              id="set-proj-desc"
              rows={3}
              disabled={!isOwner}
              maxLength={1000}
              value={deskripsi}
              onChange={(e) => setDeskripsi(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-70"
            />
          </div>

          {isOwner && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleToggleArchive()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  {project.archivedAt ? (
                    <>
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Pulihkan proyek</span>
                    </>
                  ) : (
                    <>
                      <Archive className="h-3.5 w-3.5" />
                      <span>Arsipkan proyek</span>
                    </>
                  )}
                </button>

                {!confirmDelete ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-red-200 dark:border-red-900 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Hapus</span>
                  </button>
                ) : (
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleDeleteProject()}
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-red-600 hover:bg-red-700 text-white"
                    >
                      Konfirmasi hapus permanen
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                    >
                      Batal
                    </button>
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={savingMeta}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{savingMeta ? 'Menyimpan...' : 'Simpan'}</span>
              </button>
            </div>
          )}
        </form>
      </section>

      {/* Members & RBAC */}
      <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-[#111827] overflow-hidden">
        <div className="p-5 sm:p-6 border-b border-slate-200 dark:border-slate-800 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Anggota proyek ({members.length})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Peran berlaku per proyek dan ditegakkan di server. Owner terakhir tidak dapat dikeluarkan atau diturunkan.
            </p>
          </div>

          {isOwner && (
            <form onSubmit={(e) => void handleInvite(e)} className="flex flex-col sm:flex-row gap-2">
              <input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="Email pengguna terdaftar..."
                aria-label="Email anggota baru"
                className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as ProjectRole)}
                aria-label="Peran anggota baru"
                className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
              >
                <option value="OWNER">Owner</option>
                <option value="MEMBER">Member</option>
                <option value="VIEWER">Viewer</option>
              </select>
              <button
                type="submit"
                disabled={inviting}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white whitespace-nowrap"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>{inviting ? 'Mengundang...' : 'Undang'}</span>
              </button>
            </form>
          )}
        </div>

        <ul className="divide-y divide-slate-100 dark:divide-slate-800/70">
          {members.map((m) => (
            <li
              key={m.userId}
              className="px-5 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Avatar name={m.nama} src={m.avatarUrl} size="md" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                    {m.nama}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{m.email}</p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {isOwner ? (
                  <>
                    <select
                      aria-label={`Ubah peran ${m.nama}`}
                      value={m.role}
                      onChange={(e) => void handleChangeRole(m.userId, e.target.value as ProjectRole)}
                      className="px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                    >
                      <option value="OWNER">Owner</option>
                      <option value="MEMBER">Member</option>
                      <option value="VIEWER">Viewer</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => void handleRemoveMember(m.userId, m.nama)}
                      aria-label={`Keluarkan ${m.nama}`}
                      className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </>
                ) : (
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    {ROLE_LABELS[m.role]}
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      </section>

      {/* Labels Manager */}
      <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-[#111827] p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Tag className="h-4 w-4 text-slate-400" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Label proyek ({labels.length})
          </h2>
        </div>

        <div className="flex flex-wrap gap-2">
          {labels.map((l) => (
            <div
              key={l.id}
              className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-200"
            >
              <span
                className="h-2.5 w-2.5 rounded-full shrink-0"
                style={{ backgroundColor: l.warna }}
              />
              <span>{l.nama}</span>
              {canEditLabels && (
                <button
                  type="button"
                  onClick={() => void handleDeleteLabel(l.id)}
                  aria-label={`Hapus label ${l.nama}`}
                  className="text-slate-400 hover:text-red-600"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              )}
            </div>
          ))}
        </div>

        {canEditLabels && (
          <form onSubmit={(e) => void handleAddLabel(e)} className="flex flex-wrap items-center gap-2 pt-2">
            <input
              type="text"
              required
              maxLength={40}
              value={labelName}
              onChange={(e) => setLabelName(e.target.value)}
              placeholder="Nama label baru..."
              aria-label="Nama label baru"
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <div className="flex items-center gap-1.5">
              {LABEL_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  aria-label={`Pilih warna ${hex}`}
                  aria-pressed={labelColor === hex}
                  onClick={() => setLabelColor(hex)}
                  className={`h-6 w-6 rounded-full border-2 transition-transform ${
                    labelColor === hex
                      ? 'border-slate-900 dark:border-white scale-110'
                      : 'border-transparent'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
            <button
              type="submit"
              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900"
            >
              Tambah label
            </button>
          </form>
        )}
      </section>

      {/* Project Activity Log */}
      <section className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-[#111827] overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
          <History className="h-4 w-4 text-slate-400" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Log aktivitas proyek
          </h2>
        </div>

        {loadingActs ? (
          <div className="p-5 space-y-2 animate-pulse">
            <div className="h-4 w-2/3 bg-slate-100 dark:bg-slate-800 rounded" />
            <div className="h-4 w-1/2 bg-slate-100 dark:bg-slate-800 rounded" />
          </div>
        ) : activities.length === 0 ? (
          <p className="px-5 py-6 text-xs text-slate-500 dark:text-slate-400">
            Belum ada aktivitas tercatat.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800/70">
            {activities.map((a) => (
              <li
                key={a.id}
                className="px-5 sm:px-6 py-3 flex items-start justify-between gap-4 text-xs"
              >
                <p className="text-slate-700 dark:text-slate-300">
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {a.actorNama || 'Pengguna'}
                  </span>{' '}
                  {a.detail}
                </p>
                <span className="text-slate-400 shrink-0 tabular-nums whitespace-nowrap">
                  {formatRelativeTimeId(a.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
