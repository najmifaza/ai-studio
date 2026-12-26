import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  X,
  AlertTriangle,
  Paperclip,
  Download,
  Trash2,
  Send,
  History,
  Save,
  RefreshCw,
  FileText,
  Image as ImageIcon,
  MessageSquare,
} from 'lucide-react';
import {
  apiRequest,
  ApiError,
  formatBytes,
  formatDateId,
  formatRelativeTimeId,
  PRIORITY_LABELS,
  toDateInputValue,
} from '../lib/api.ts';
import type {
  ActivityItem,
  BoardColumn,
  ProjectLabel,
  ProjectMember,
  ProjectRole,
  TaskAttachment,
  TaskComment,
  TaskItem,
  TaskPriority,
} from '../types.ts';
import { Avatar } from './Avatar.tsx';

interface TaskDetailDrawerProps {
  taskId: string;
  role: ProjectRole;
  columns: BoardColumn[];
  members: ProjectMember[];
  labels: ProjectLabel[];
  externalUpdate?: TaskItem | null;
  onClose: () => void;
  onTaskUpdated: (task: TaskItem) => void;
  onTaskMoved: (task: TaskItem) => void;
  onTaskDeleted: (taskId: string) => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

interface DraftState {
  judul: string;
  deskripsi: string;
  assigneeId: string;
  priority: TaskPriority;
  dueDate: string;
  labelIds: string[];
}

export function TaskDetailDrawer({
  taskId,
  role,
  columns,
  members,
  labels,
  externalUpdate,
  onClose,
  onTaskUpdated,
  onTaskMoved,
  onTaskDeleted,
  onToast,
}: TaskDetailDrawerProps) {
  const canEdit = role === 'OWNER' || role === 'MEMBER';

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [serverTask, setServerTask] = useState<TaskItem | null>(null);
  const [draft, setDraft] = useState<DraftState | null>(null);
  const [baseVersion, setBaseVersion] = useState<number>(1);
  const [dirty, setDirty] = useState(false);

  // Optimistic conflict state (HTTP 409 or concurrent remote edit while dirty)
  const [conflictTask, setConflictTask] = useState<TaskItem | null>(null);
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);

  const [comments, setComments] = useState<TaskComment[]>([]);
  const [attachments, setAttachments] = useState<TaskAttachment[]>([]);
  const [activities, setActivities] = useState<ActivityItem[]>([]);

  const [saving, setSaving] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [commentSaving, setCommentSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [activeSection, setActiveSection] = useState<'diskusi' | 'aktivitas'>('diskusi');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  function toDraft(t: TaskItem): DraftState {
    return {
      judul: t.judul,
      deskripsi: t.deskripsi,
      assigneeId: t.assigneeId || '',
      priority: t.priority,
      dueDate: toDateInputValue(t.dueDate),
      labelIds: t.labelIds,
    };
  }

  async function fetchDetail() {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await apiRequest<{
        task: TaskItem;
        comments: TaskComment[];
        attachments: TaskAttachment[];
        activities: ActivityItem[];
      }>(`/api/tasks/${taskId}`);
      setServerTask(res.task);
      setDraft(toDraft(res.task));
      setBaseVersion(res.task.version);
      setDirty(false);
      setConflictTask(null);
      setConflictMessage(null);
      setComments(res.comments);
      setAttachments(res.attachments);
      setActivities(res.activities);
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : 'Gagal memuat detail tugas.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void fetchDetail();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskId]);

  // Listen to SSE external updates while drawer is open
  useEffect(() => {
    if (!externalUpdate || externalUpdate.id !== taskId || !serverTask) return;
    if (externalUpdate.version <= serverTask.version) return;

    if (!dirty) {
      setServerTask(externalUpdate);
      setDraft(toDraft(externalUpdate));
      setBaseVersion(externalUpdate.version);
    } else {
      // Preserve user's draft and notify of newer server version!
      setConflictTask(externalUpdate);
      setConflictMessage(
        `Tugas diperbarui menjadi v${externalUpdate.version} oleh anggota lain. Ketikan Anda tetap aman di form.`,
      );
    }
  }, [externalUpdate, taskId, dirty, serverTask]);

  // Escape key closes drawer
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  function updateDraftField<K extends keyof DraftState>(key: K, value: DraftState[K]) {
    setDraft((prev) => (prev ? { ...prev, [key]: value } : prev));
    setDirty(true);
  }

  function toggleLabel(labelId: string) {
    if (!canEdit || !draft) return;
    const exists = draft.labelIds.includes(labelId);
    const next = exists
      ? draft.labelIds.filter((id) => id !== labelId)
      : [...draft.labelIds, labelId];
    updateDraftField('labelIds', next);
  }

  async function handleSave(e?: FormEvent, versionOverride?: number) {
    e?.preventDefault();
    if (!canEdit || !draft || !serverTask) return;
    setSaving(true);
    try {
      const res = await apiRequest<{ task: TaskItem }>(`/api/tasks/${serverTask.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          version: versionOverride ?? baseVersion,
          judul: draft.judul.trim(),
          deskripsi: draft.deskripsi,
          assigneeId: draft.assigneeId || null,
          priority: draft.priority,
          dueDate: draft.dueDate || null,
          labelIds: draft.labelIds,
        }),
      });
      setServerTask(res.task);
      setDraft(toDraft(res.task));
      setBaseVersion(res.task.version);
      setDirty(false);
      setConflictTask(null);
      setConflictMessage(null);
      onTaskUpdated(res.task);
      onToast('success', `Perubahan disimpan (v${res.task.version}).`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setConflictTask(err.latestTask ?? null);
        setConflictMessage(
          err.message ||
            'Konflik versi: tugas sudah diubah pengguna lain. Ketikan Anda tetap dipertahankan.',
        );
        onToast('error', 'Konflik versi terdeteksi (409). Periksa perubahan terbaru di atas form.');
      } else {
        onToast('error', err instanceof ApiError ? err.message : 'Gagal menyimpan tugas.');
      }
    } finally {
      setSaving(false);
    }
  }

  function handleLoadLatestKeepDraft() {
    if (!conflictTask) return;
    setServerTask(conflictTask);
    setBaseVersion(conflictTask.version);
    setConflictTask(null);
    setConflictMessage(null);
    setDirty(true);
    onTaskUpdated(conflictTask);
    onToast(
      'info',
      `Versi acuan diperbarui ke v${conflictTask.version}. Draf ketikan Anda tetap dipertahankan — klik Simpan untuk menimpa.`,
    );
  }

  function handleAcceptServerVersion() {
    if (!conflictTask) return;
    setServerTask(conflictTask);
    setDraft(toDraft(conflictTask));
    setBaseVersion(conflictTask.version);
    setDirty(false);
    setConflictTask(null);
    setConflictMessage(null);
    onTaskUpdated(conflictTask);
    onToast('info', `Memuat isi terbaru dari server (v${conflictTask.version}).`);
  }

  async function handleMoveColumn(newColumnId: string) {
    if (!canEdit || !serverTask || newColumnId === serverTask.columnId) return;
    try {
      const res = await apiRequest<{ task: TaskItem }>(`/api/tasks/${serverTask.id}/move`, {
        method: 'PATCH',
        body: JSON.stringify({
          columnId: newColumnId,
          position: 0,
        }),
      });
      setServerTask(res.task);
      setBaseVersion(res.task.version);
      onTaskMoved(res.task);
      onToast('success', 'Tugas dipindahkan.');
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal memindahkan tugas.');
    }
  }

  async function handleDeleteTask() {
    if (!canEdit || !serverTask) return;
    try {
      await apiRequest(`/api/tasks/${serverTask.id}`, { method: 'DELETE' });
      onTaskDeleted(serverTask.id);
      onToast('success', 'Tugas dihapus.');
      onClose();
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal menghapus tugas.');
    }
  }

  async function handleAddComment(e: FormEvent) {
    e.preventDefault();
    if (!canEdit || !commentText.trim() || !serverTask) return;
    setCommentSaving(true);
    try {
      const res = await apiRequest<{ comment: TaskComment }>(
        `/api/tasks/${serverTask.id}/comments`,
        {
          method: 'POST',
          body: JSON.stringify({ isi: commentText.trim() }),
        },
      );
      setComments((prev) =>
        prev.some((c) => c.id === res.comment.id) ? prev : [...prev, res.comment],
      );
      setCommentText('');
      onToast('success', 'Komentar ditambahkan.');
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal menambah komentar.');
    } finally {
      setCommentSaving(false);
    }
  }

  async function handleUploadFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !serverTask) return;
    setUploadError(null);

    if (file.size > 5 * 1024 * 1024) {
      setUploadError('Ukuran file melebihi batas maksimal 5 MB.');
      e.target.value = '';
      return;
    }

    const formData = new FormData();
    formData.append('file', file);
    setUploading(true);
    try {
      const res = await apiRequest<{ attachment: TaskAttachment }>(
        `/api/tasks/${serverTask.id}/attachments`,
        {
          method: 'POST',
          body: formData,
        },
      );
      setAttachments((prev) => [res.attachment, ...prev]);
      onToast('success', `Lampiran "${res.attachment.namaFile}" diunggah.`);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal mengunggah lampiran.';
      setUploadError(msg);
      onToast('error', msg);
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  }

  async function handleDeleteAttachment(attachmentId: string) {
    try {
      await apiRequest(`/api/attachments/${attachmentId}`, { method: 'DELETE' });
      setAttachments((prev) => prev.filter((a) => a.id !== attachmentId));
      onToast('success', 'Lampiran dihapus.');
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal menghapus lampiran.');
    }
  }

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-slate-950/35 backdrop-blur-[1px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Detail tugas"
    >
      <aside className="w-full max-w-2xl h-full bg-white dark:bg-[#0F1520] border-l border-slate-200 dark:border-slate-800 flex flex-col shadow-xl">
        {/* Drawer header */}
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2 min-w-0 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-mono tabular-nums font-medium text-slate-700 dark:text-slate-300">
              v{baseVersion}
            </span>
            {serverTask?.isOverdue && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 text-red-700 dark:text-red-400 font-medium">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Lewat tenggat
                </span>
              </>
            )}
            {dirty && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-700 dark:text-amber-400 font-medium">
                  Belum disimpan
                </span>
              </>
            )}
            {!canEdit && (
              <>
                <span aria-hidden="true">·</span>
                <span>Hanya baca (Viewer)</span>
              </>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {canEdit && serverTask && !confirmDelete && (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                aria-label="Hapus tugas"
                className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
            {confirmDelete && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleDeleteTask}
                  className="px-2.5 py-1 text-xs font-semibold rounded bg-red-600 hover:bg-red-700 text-white"
                >
                  Ya, hapus
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                >
                  Batal
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup panel tugas"
              className="p-1.5 rounded-md text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-6">
          {loading ? (
            <div className="space-y-4 animate-pulse">
              <div className="h-7 w-3/4 bg-slate-200 dark:bg-slate-800 rounded" />
              <div className="h-24 w-full bg-slate-100 dark:bg-slate-800/60 rounded" />
              <div className="grid grid-cols-2 gap-3">
                <div className="h-10 bg-slate-100 dark:bg-slate-800/60 rounded" />
                <div className="h-10 bg-slate-100 dark:bg-slate-800/60 rounded" />
              </div>
            </div>
          ) : loadError || !draft || !serverTask ? (
            <div className="p-4 rounded-lg border border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200 text-sm">
              {loadError || 'Tugas tidak ditemukan.'}
            </div>
          ) : (
            <>
              {/* Optimistic Conflict Banner (HTTP 409) */}
              {conflictMessage && (
                <div
                  role="alert"
                  className="p-4 rounded-lg border border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/40 space-y-3"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="h-4 w-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div className="space-y-1 text-xs text-amber-900 dark:text-amber-100">
                      <p className="font-semibold">Konflik versi terdeteksi</p>
                      <p>{conflictMessage}</p>
                    </div>
                  </div>

                  {conflictTask && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs pt-2 border-t border-amber-200 dark:border-amber-800/70">
                      <div className="p-2.5 rounded bg-white/80 dark:bg-[#0B0F17] border border-amber-200/80 dark:border-amber-900/60 space-y-1">
                        <div className="font-semibold text-slate-700 dark:text-slate-300">
                          Versi terbaru server (v{conflictTask.version})
                        </div>
                        <p className="font-medium text-slate-900 dark:text-white">
                          {conflictTask.judul}
                        </p>
                        <p className="text-slate-600 dark:text-slate-400 line-clamp-3 whitespace-pre-wrap">
                          {conflictTask.deskripsi || '(Tanpa deskripsi)'}
                        </p>
                      </div>
                      <div className="p-2.5 rounded bg-white/80 dark:bg-[#0B0F17] border border-amber-200/80 dark:border-amber-900/60 space-y-1">
                        <div className="font-semibold text-slate-700 dark:text-slate-300">
                          Draf Anda saat ini
                        </div>
                        <p className="font-medium text-slate-900 dark:text-white">{draft.judul}</p>
                        <p className="text-slate-600 dark:text-slate-400 line-clamp-3 whitespace-pre-wrap">
                          {draft.deskripsi || '(Tanpa deskripsi)'}
                        </p>
                      </div>
                    </div>
                  )}

                  {conflictTask && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={handleLoadLatestKeepDraft}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-amber-700 hover:bg-amber-800 text-white"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>Muat versi v{conflictTask.version} &amp; simpan draf saya</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleAcceptServerVersion}
                        className="px-3 py-1.5 text-xs font-medium rounded-md border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-100 hover:bg-amber-100/60 dark:hover:bg-amber-900/40"
                      >
                        Pakai versi server
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Task Edit Form */}
              <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
                <div>
                  <label htmlFor="task-title-input" className="sr-only">
                    Judul tugas
                  </label>
                  <input
                    id="task-title-input"
                    type="text"
                    required
                    maxLength={120}
                    disabled={!canEdit}
                    value={draft.judul}
                    onChange={(e) => updateDraftField('judul', e.target.value)}
                    className="w-full text-lg font-semibold bg-transparent border border-transparent hover:border-slate-200 dark:hover:border-slate-700 focus:border-blue-500 rounded-lg px-2 py-1.5 -mx-2 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/30 disabled:opacity-80"
                  />
                  <div className="text-[11px] font-mono tabular-nums text-slate-400 mt-0.5 text-right">
                    {draft.judul.length}/120
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
                  <div>
                    <label
                      htmlFor="task-col-select"
                      className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1"
                    >
                      Status / Kolom
                    </label>
                    <select
                      id="task-col-select"
                      disabled={!canEdit}
                      value={serverTask.columnId}
                      onChange={(e) => void handleMoveColumn(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-75"
                    >
                      {columns.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nama}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="task-assignee-select"
                      className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1"
                    >
                      Penanggung jawab
                    </label>
                    <select
                      id="task-assignee-select"
                      disabled={!canEdit}
                      value={draft.assigneeId}
                      onChange={(e) => updateDraftField('assigneeId', e.target.value)}
                      className="w-full px-2.5 py-1.5 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-75"
                    >
                      <option value="">Belum ditugaskan</option>
                      {members.map((m) => (
                        <option key={m.userId} value={m.userId}>
                          {m.nama}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="task-priority-select"
                      className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1"
                    >
                      Prioritas
                    </label>
                    <select
                      id="task-priority-select"
                      disabled={!canEdit}
                      value={draft.priority}
                      onChange={(e) => updateDraftField('priority', e.target.value as TaskPriority)}
                      className="w-full px-2.5 py-1.5 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-75"
                    >
                      {(Object.keys(PRIORITY_LABELS) as TaskPriority[]).map((p) => (
                        <option key={p} value={p}>
                          {PRIORITY_LABELS[p]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="task-due-input"
                      className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1"
                    >
                      Tenggat waktu
                    </label>
                    <input
                      id="task-due-input"
                      type="date"
                      disabled={!canEdit}
                      value={draft.dueDate}
                      onChange={(e) => updateDraftField('dueDate', e.target.value)}
                      className="w-full px-2.5 py-1.5 text-sm font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-75"
                    />
                  </div>
                </div>

                {/* Labels */}
                {labels.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                      Label
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {labels.map((lbl) => {
                        const selected = draft.labelIds.includes(lbl.id);
                        return (
                          <button
                            key={lbl.id}
                            type="button"
                            disabled={!canEdit}
                            aria-pressed={selected}
                            onClick={() => toggleLabel(lbl.id)}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-md border transition-colors ${
                              selected
                                ? 'border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-900 font-medium'
                                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                            } disabled:opacity-70`}
                          >
                            <span
                              className="h-2 w-2 rounded-full shrink-0"
                              style={{ backgroundColor: lbl.warna }}
                              aria-hidden="true"
                            />
                            {lbl.nama}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Description */}
                <div>
                  <label
                    htmlFor="task-desc-input"
                    className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5"
                  >
                    Deskripsi
                  </label>
                  <textarea
                    id="task-desc-input"
                    rows={5}
                    disabled={!canEdit}
                    maxLength={4000}
                    value={draft.deskripsi}
                    onChange={(e) => updateDraftField('deskripsi', e.target.value)}
                    placeholder="Tambahkan konteks, kriteria diterima, atau tautan referensi..."
                    className="w-full px-3 py-2 text-sm leading-relaxed rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-80"
                  />
                </div>

                {canEdit && (
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-xs text-slate-400 tabular-nums">
                      Diperbarui {formatDateId(serverTask.updatedAt)}
                    </span>
                    <button
                      type="submit"
                      disabled={saving || !dirty}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-blue-500"
                    >
                      <Save className="h-3.5 w-3.5" />
                      <span>{saving ? 'Menyimpan...' : 'Simpan perubahan'}</span>
                    </button>
                  </div>
                )}
              </form>

              {/* Attachments */}
              <section className="pt-5 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                    <Paperclip className="h-3.5 w-3.5 text-slate-400" />
                    Lampiran ({attachments.length})
                  </h3>
                  {canEdit && (
                    <>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                        onChange={(e) => void handleUploadFile(e)}
                        className="sr-only"
                        id="task-file-upload"
                      />
                      <button
                        type="button"
                        disabled={uploading}
                        onClick={() => fileInputRef.current?.click()}
                        className="px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                      >
                        {uploading ? 'Mengunggah...' : 'Unggah JPG / PNG / PDF'}
                      </button>
                    </>
                  )}
                </div>

                {uploadError && (
                  <p role="alert" className="text-xs text-red-700 dark:text-red-400">
                    {uploadError}
                  </p>
                )}

                {attachments.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Belum ada lampiran. Maksimal 5 MB, isi file diverifikasi sebagai JPG, PNG, atau PDF asli.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                    {attachments.map((att) => (
                      <li
                        key={att.id}
                        className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {att.mime === 'application/pdf' ? (
                            <FileText className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0" />
                          ) : (
                            <ImageIcon className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
                          )}
                          <div className="min-w-0">
                            <p className="font-medium text-slate-900 dark:text-slate-100 truncate">
                              {att.namaFile}
                            </p>
                            <p className="text-slate-500 dark:text-slate-400 tabular-nums">
                              {att.mime} · {formatBytes(att.ukuran)}
                              {att.uploadedByNama ? ` · ${att.uploadedByNama}` : ''}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <a
                            href={`/api/attachments/${att.id}`}
                            download={att.namaFile}
                            className="p-1.5 rounded text-slate-500 hover:text-blue-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                            aria-label={`Unduh ${att.namaFile}`}
                          >
                            <Download className="h-3.5 w-3.5" />
                          </a>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteAttachment(att.id)}
                              className="p-1.5 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                              aria-label={`Hapus ${att.namaFile}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* Comments & Activity Tabs */}
              <section className="pt-5 border-t border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex items-center gap-4 border-b border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setActiveSection('diskusi')}
                    className={`pb-2 text-xs font-semibold inline-flex items-center gap-1.5 border-b-2 transition-colors ${
                      activeSection === 'diskusi'
                        ? 'border-blue-600 text-slate-900 dark:text-white'
                        : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    Komentar ({comments.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveSection('aktivitas')}
                    className={`pb-2 text-xs font-semibold inline-flex items-center gap-1.5 border-b-2 transition-colors ${
                      activeSection === 'aktivitas'
                        ? 'border-blue-600 text-slate-900 dark:text-white'
                        : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <History className="h-3.5 w-3.5" />
                    Riwayat ({activities.length})
                  </button>
                </div>

                {activeSection === 'diskusi' ? (
                  <div className="space-y-4">
                    {comments.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Belum ada komentar pada tugas ini.
                      </p>
                    ) : (
                      <div className="space-y-3.5">
                        {comments.map((c) => (
                          <div key={c.id} className="flex gap-2.5">
                            <Avatar name={c.userNama} src={c.userAvatarUrl} size="sm" />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-baseline gap-2 text-xs">
                                <span className="font-semibold text-slate-900 dark:text-white">
                                  {c.userNama}
                                </span>
                                <span className="text-slate-400 tabular-nums">
                                  {formatRelativeTimeId(c.createdAt)}
                                </span>
                              </div>
                              <p className="text-sm text-slate-700 dark:text-slate-300 mt-0.5 whitespace-pre-wrap break-words">
                                {c.isi}
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {canEdit && (
                      <form onSubmit={(e) => void handleAddComment(e)} className="flex gap-2 pt-2">
                        <input
                          type="text"
                          value={commentText}
                          onChange={(e) => setCommentText(e.target.value)}
                          placeholder="Tulis komentar..."
                          maxLength={2000}
                          className="flex-1 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                        <button
                          type="submit"
                          disabled={commentSaving || !commentText.trim()}
                          aria-label="Kirim komentar"
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-50"
                        >
                          <Send className="h-3.5 w-3.5" />
                          <span>Kirim</span>
                        </button>
                      </form>
                    )}
                  </div>
                ) : activities.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Belum ada catatan aktivitas untuk tugas ini.
                  </p>
                ) : (
                  <ol className="space-y-2.5 text-xs">
                    {activities.map((a) => (
                      <li
                        key={a.id}
                        className="flex items-start justify-between gap-3 py-1.5 border-b border-slate-100 dark:border-slate-800/70 last:border-b-0"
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
                  </ol>
                )}
              </section>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
