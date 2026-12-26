import { useMemo, useState, type DragEvent, type FormEvent } from 'react';
import {
  Plus,
  Search,
  AlertTriangle,
  MessageSquare,
  Paperclip,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  Pencil,
  Trash2,
  X,
  RotateCcw,
} from 'lucide-react';
import {
  apiRequest,
  ApiError,
  formatShortDateId,
  PRIORITY_LABELS,
  PRIORITY_STYLES,
} from '../lib/api.ts';
import type {
  BoardColumn,
  ProjectLabel,
  ProjectMember,
  ProjectRole,
  TaskFilters,
  TaskItem,
  TaskPriority,
} from '../types.ts';
import { Avatar } from './Avatar.tsx';

interface KanbanBoardProps {
  projectId: string;
  role: ProjectRole;
  columns: BoardColumn[];
  tasks: TaskItem[];
  members: ProjectMember[];
  labels: ProjectLabel[];
  filters: TaskFilters;
  loading: boolean;
  onFiltersChange: (next: TaskFilters) => void;
  onOpenTask: (taskId: string) => void;
  onTasksChange: (updater: (prev: TaskItem[]) => TaskItem[]) => void;
  onColumnsChange: (updater: (prev: BoardColumn[]) => BoardColumn[]) => void;
  onRefresh: () => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function KanbanBoard({
  projectId,
  role,
  columns,
  tasks,
  members,
  labels,
  filters,
  loading,
  onFiltersChange,
  onOpenTask,
  onTasksChange,
  onColumnsChange,
  onRefresh,
  onToast,
}: KanbanBoardProps) {
  const canEdit = role === 'OWNER' || role === 'MEMBER';

  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dragOverColId, setDragOverColId] = useState<string | null>(null);

  const [addingInColId, setAddingInColId] = useState<string | null>(null);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskPriority, setNewTaskPriority] = useState<TaskPriority>('MEDIUM');
  const [creatingTask, setCreatingTask] = useState(false);

  const [addingColumn, setAddingColumn] = useState(false);
  const [newColumnName, setNewColumnName] = useState('');
  const [editingColId, setEditingColId] = useState<string | null>(null);
  const [editingColName, setEditingColName] = useState('');

  const memberMap = useMemo(() => new Map(members.map((m) => [m.userId, m])), [members]);
  const labelMap = useMemo(() => new Map(labels.map((l) => [l.id, l])), [labels]);

  const tasksByColumn = useMemo(() => {
    const map = new Map<string, TaskItem[]>();
    for (const c of columns) map.set(c.id, []);
    for (const t of tasks) {
      const list = map.get(t.columnId);
      if (list) list.push(t);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.position - b.position);
    }
    return map;
  }, [columns, tasks]);

  const hasActiveFilters = Boolean(
    filters.q || filters.assigneeId || filters.priority || filters.labelId || filters.due,
  );

  async function moveTask(taskId: string, targetColumnId: string, targetPosition: number) {
    if (!canEdit) return;
    try {
      const res = await apiRequest<{
        task: TaskItem;
        positions: Array<{ id: string; columnId: string; position: number }>;
      }>(`/api/tasks/${taskId}/move`, {
        method: 'PATCH',
        body: JSON.stringify({ columnId: targetColumnId, position: targetPosition }),
      });

      const posMap = new Map(res.positions.map((p) => [p.id, p]));
      onTasksChange((prev) =>
        prev.map((t) => {
          if (t.id === res.task.id) return res.task;
          const updatedPos = posMap.get(t.id);
          return updatedPos
            ? { ...t, columnId: updatedPos.columnId, position: updatedPos.position }
            : t;
        }),
      );
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal memindahkan tugas.');
      onRefresh();
    }
  }

  function handleDragStart(e: DragEvent<HTMLDivElement>, taskId: string) {
    if (!canEdit) return;
    setDraggedTaskId(taskId);
    e.dataTransfer.setData('text/plain', taskId);
    e.dataTransfer.effectAllowed = 'move';
  }

  function handleColumnDrop(e: DragEvent<HTMLElement>, colId: string) {
    e.preventDefault();
    const taskId = draggedTaskId || e.dataTransfer.getData('text/plain');
    setDraggedTaskId(null);
    setDragOverColId(null);
    if (!taskId || !canEdit) return;
    const colTasks = tasksByColumn.get(colId) ?? [];
    void moveTask(taskId, colId, colTasks.length);
  }

  async function handleQuickCreateTask(e: FormEvent, columnId: string) {
    e.preventDefault();
    if (!newTaskTitle.trim() || !canEdit) return;
    setCreatingTask(true);
    try {
      const res = await apiRequest<{ task: TaskItem }>(`/api/projects/${projectId}/tasks`, {
        method: 'POST',
        body: JSON.stringify({
          columnId,
          judul: newTaskTitle.trim(),
          priority: newTaskPriority,
        }),
      });
      onTasksChange((prev) => (prev.some((t) => t.id === res.task.id) ? prev : [...prev, res.task]));
      setNewTaskTitle('');
      setNewTaskPriority('MEDIUM');
      setAddingInColId(null);
      onToast('success', 'Tugas baru ditambahkan.');
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal membuat tugas.');
    } finally {
      setCreatingTask(false);
    }
  }

  async function handleAddColumn(e: FormEvent) {
    e.preventDefault();
    if (!newColumnName.trim()) return;
    try {
      const res = await apiRequest<{ column: BoardColumn }>(
        `/api/projects/${projectId}/columns`,
        {
          method: 'POST',
          body: JSON.stringify({ nama: newColumnName.trim() }),
        },
      );
      onColumnsChange((prev) =>
        prev.some((c) => c.id === res.column.id) ? prev : [...prev, res.column],
      );
      setNewColumnName('');
      setAddingColumn(false);
      onToast('success', `Kolom "${res.column.nama}" ditambahkan.`);
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal menambah kolom.');
    }
  }

  async function handleRenameColumn(e: FormEvent, columnId: string) {
    e.preventDefault();
    if (!editingColName.trim()) return;
    try {
      const res = await apiRequest<{ column: BoardColumn }>(
        `/api/projects/${projectId}/columns`,
        {
          method: 'PATCH',
          body: JSON.stringify({ columnId, nama: editingColName.trim() }),
        },
      );
      onColumnsChange((prev) => prev.map((c) => (c.id === columnId ? res.column : c)));
      setEditingColId(null);
      onToast('success', 'Nama kolom diperbarui.');
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal mengganti nama kolom.');
    }
  }

  async function handleDeleteColumn(columnId: string, nama: string) {
    try {
      await apiRequest(`/api/projects/${projectId}/columns?columnId=${encodeURIComponent(columnId)}`, {
        method: 'DELETE',
      });
      onColumnsChange((prev) => prev.filter((c) => c.id !== columnId));
      onToast('success', `Kolom "${nama}" dihapus.`);
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal menghapus kolom.');
    }
  }

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Combined filter toolbar */}
      <div className="px-4 sm:px-6 py-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1520] shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[180px] max-w-xs">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="Cari tugas"
              value={filters.q}
              onChange={(e) => onFiltersChange({ ...filters, q: e.target.value })}
              placeholder="Cari judul atau deskripsi..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <select
            aria-label="Filter penanggung jawab"
            value={filters.assigneeId}
            onChange={(e) => onFiltersChange({ ...filters, assigneeId: e.target.value })}
            className="px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="">Semua anggota</option>
            <option value="unassigned">Belum ditugaskan</option>
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.nama}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter prioritas"
            value={filters.priority}
            onChange={(e) => onFiltersChange({ ...filters, priority: e.target.value })}
            className="px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="">Semua prioritas</option>
            {(Object.keys(PRIORITY_LABELS) as TaskPriority[]).map((p) => (
              <option key={p} value={p}>
                {PRIORITY_LABELS[p]}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter label"
            value={filters.labelId}
            onChange={(e) => onFiltersChange({ ...filters, labelId: e.target.value })}
            className="px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="">Semua label</option>
            {labels.map((l) => (
              <option key={l.id} value={l.id}>
                {l.nama}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter tenggat waktu"
            value={filters.due}
            onChange={(e) => onFiltersChange({ ...filters, due: e.target.value })}
            className="px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="">Semua tenggat</option>
            <option value="overdue">Lewat tenggat</option>
            <option value="today">Hari ini</option>
            <option value="week">7 hari ke depan</option>
            <option value="none">Tanpa tenggat</option>
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() =>
                onFiltersChange({ q: '', assigneeId: '', priority: '', labelId: '', due: '' })
              }
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <RotateCcw className="h-3 w-3" />
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Kanban canvas */}
      <div className="flex-1 overflow-x-auto overflow-y-hidden px-4 sm:px-6 py-5">
        {loading ? (
          <div className="flex gap-4 h-full">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="w-[292px] shrink-0 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/50 p-3 space-y-3 animate-pulse"
              >
                <div className="h-4 w-24 bg-slate-200 dark:bg-slate-800 rounded" />
                <div className="h-24 bg-white dark:bg-slate-800/60 rounded-lg" />
                <div className="h-20 bg-white dark:bg-slate-800/60 rounded-lg" />
              </div>
            ))}
          </div>
        ) : (
          <div className="flex items-start gap-4 h-full pb-2">
            {columns.map((col, colIndex) => {
              const colTasks = tasksByColumn.get(col.id) ?? [];
              const isDropTarget = dragOverColId === col.id;
              return (
                <section
                  key={col.id}
                  aria-label={`Kolom ${col.nama}, ${colTasks.length} tugas`}
                  onDragOver={(e) => {
                    if (!canEdit) return;
                    e.preventDefault();
                    setDragOverColId(col.id);
                  }}
                  onDragLeave={() => {
                    if (dragOverColId === col.id) setDragOverColId(null);
                  }}
                  onDrop={(e) => handleColumnDrop(e, col.id)}
                  className={`w-[288px] sm:w-[300px] shrink-0 max-h-full flex flex-col rounded-xl border transition-colors ${
                    isDropTarget
                      ? 'border-blue-500 bg-blue-50/50 dark:bg-blue-950/20'
                      : 'border-slate-200/90 dark:border-slate-800 bg-slate-100/70 dark:bg-[#0E141F]'
                  }`}
                >
                  {/* Column Header */}
                  <div className="px-3 py-2.5 flex items-center justify-between gap-2 shrink-0">
                    {editingColId === col.id ? (
                      <form
                        onSubmit={(e) => void handleRenameColumn(e, col.id)}
                        className="flex-1 flex items-center gap-1"
                      >
                        <input
                          type="text"
                          autoFocus
                          required
                          maxLength={60}
                          value={editingColName}
                          onChange={(e) => setEditingColName(e.target.value)}
                          className="flex-1 min-w-0 px-2 py-1 text-xs font-semibold rounded border border-blue-500 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-white focus:outline-none"
                        />
                        <button
                          type="submit"
                          className="px-2 py-1 text-xs font-medium rounded bg-blue-600 text-white"
                        >
                          Simpan
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingColId(null)}
                          aria-label="Batal ubah nama kolom"
                          className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </form>
                    ) : (
                      <>
                        <div className="flex items-center gap-2 min-w-0">
                          <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {col.nama}
                          </h2>
                          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {colTasks.length}
                          </span>
                        </div>

                        {canEdit && (
                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingColId(col.id);
                                setEditingColName(col.nama);
                              }}
                              aria-label={`Ubah nama kolom ${col.nama}`}
                              className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                            {columns.length > 1 && colTasks.length === 0 && (
                              <button
                                type="button"
                                onClick={() => void handleDeleteColumn(col.id, col.nama)}
                                aria-label={`Hapus kolom ${col.nama}`}
                                className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setAddingInColId(col.id);
                                setNewTaskTitle('');
                              }}
                              aria-label={`Tambah tugas di ${col.nama}`}
                              className="p-1 rounded text-slate-400 hover:text-blue-600 hover:bg-slate-200/70 dark:hover:bg-slate-800"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  {/* Task List */}
                  <div className="flex-1 overflow-y-auto px-2.5 pb-2.5 space-y-2 min-h-[60px]">
                    {colTasks.length === 0 && addingInColId !== col.id && (
                      <div className="py-6 px-3 text-center text-xs text-slate-400 dark:text-slate-500">
                        {hasActiveFilters ? 'Tidak ada tugas cocok filter.' : 'Belum ada tugas.'}
                      </div>
                    )}

                    {colTasks.map((task, idx) => {
                      const assignee = task.assigneeId ? memberMap.get(task.assigneeId) : undefined;
                      const taskLbls = task.labelIds
                        .map((id) => labelMap.get(id))
                        .filter((l): l is ProjectLabel => Boolean(l));
                      const pStyle = PRIORITY_STYLES[task.priority];

                      return (
                        <div
                          key={task.id}
                          draggable={canEdit}
                          onDragStart={(e) => handleDragStart(e, task.id)}
                          onDragEnd={() => {
                            setDraggedTaskId(null);
                            setDragOverColId(null);
                          }}
                          className={`group rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141C2B] p-3 transition-colors hover:border-slate-300 dark:hover:border-slate-700 ${
                            draggedTaskId === task.id ? 'opacity-40' : ''
                          } ${canEdit ? 'cursor-grab active:cursor-grabbing' : ''}`}
                        >
                          <button
                            type="button"
                            onClick={() => onOpenTask(task.id)}
                            className="w-full text-left space-y-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded"
                          >
                            {/* Clean title first (no badge sandwich) */}
                            <p className="text-[13px] font-medium leading-snug text-slate-900 dark:text-slate-100 break-words">
                              {task.judul}
                            </p>

                            {/* Unboxed metadata row with · separators */}
                            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                              <span className={`inline-flex items-center gap-1 font-medium ${pStyle.text}`}>
                                <span
                                  className={`h-1.5 w-1.5 rounded-full ${pStyle.dot}`}
                                  aria-hidden="true"
                                />
                                {PRIORITY_LABELS[task.priority]}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono">v{task.version}</span>
                              {taskLbls.map((lbl) => (
                                <span key={lbl.id} className="inline-flex items-center gap-1">
                                  <span aria-hidden="true">·</span>
                                  <span
                                    className="h-1.5 w-1.5 rounded-full shrink-0"
                                    style={{ backgroundColor: lbl.warna }}
                                    aria-hidden="true"
                                  />
                                  <span>{lbl.nama}</span>
                                </span>
                              ))}
                            </div>

                            {/* Bottom row: due date / overdue / counters + avatar */}
                            <div className="flex items-center justify-between gap-2 pt-1">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                {task.dueDate && (
                                  <span
                                    className={`inline-flex items-center gap-1 ${
                                      task.isOverdue
                                        ? 'text-red-700 dark:text-red-400 font-semibold'
                                        : ''
                                    }`}
                                  >
                                    {task.isOverdue && <AlertTriangle className="h-3 w-3" />}
                                    {task.isOverdue ? 'Lewat · ' : ''}
                                    {formatShortDateId(task.dueDate)}
                                  </span>
                                )}
                                {task.commentCount > 0 && (
                                  <span className="inline-flex items-center gap-0.5">
                                    <MessageSquare className="h-3 w-3" />
                                    {task.commentCount}
                                  </span>
                                )}
                                {task.attachmentCount > 0 && (
                                  <span className="inline-flex items-center gap-0.5">
                                    <Paperclip className="h-3 w-3" />
                                    {task.attachmentCount}
                                  </span>
                                )}
                              </div>

                              {assignee && (
                                <Avatar name={assignee.nama} src={assignee.avatarUrl} size="xs" />
                              )}
                            </div>
                          </button>

                          {/* Keyboard-accessible move controls (always reachable via Tab!) */}
                          {canEdit && (
                            <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-1 opacity-70 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                              <span className="text-[10px] text-slate-400">Pindah:</span>
                              <div className="flex items-center gap-0.5">
                                <button
                                  type="button"
                                  disabled={colIndex === 0}
                                  aria-label={`Pindahkan "${task.judul}" ke kolom kiri`}
                                  onClick={() => {
                                    const prevCol = columns[colIndex - 1];
                                    if (prevCol) {
                                      const destLen = (tasksByColumn.get(prevCol.id) ?? []).length;
                                      void moveTask(task.id, prevCol.id, destLen);
                                    }
                                  }}
                                  className="p-1 rounded text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                                >
                                  <ArrowLeft className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  aria-label={`Geser "${task.judul}" ke atas`}
                                  onClick={() => void moveTask(task.id, col.id, idx - 1)}
                                  className="p-1 rounded text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                                >
                                  <ArrowUp className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === colTasks.length - 1}
                                  aria-label={`Geser "${task.judul}" ke bawah`}
                                  onClick={() => void moveTask(task.id, col.id, idx + 1)}
                                  className="p-1 rounded text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                                >
                                  <ArrowDown className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  disabled={colIndex === columns.length - 1}
                                  aria-label={`Pindahkan "${task.judul}" ke kolom kanan`}
                                  onClick={() => {
                                    const nextCol = columns[colIndex + 1];
                                    if (nextCol) {
                                      const destLen = (tasksByColumn.get(nextCol.id) ?? []).length;
                                      void moveTask(task.id, nextCol.id, destLen);
                                    }
                                  }}
                                  className="p-1 rounded text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                                >
                                  <ArrowRight className="h-3 w-3" />
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {/* Inline Quick Add Form */}
                    {canEdit && addingInColId === col.id && (
                      <form
                        onSubmit={(e) => void handleQuickCreateTask(e, col.id)}
                        className="rounded-lg border border-blue-400 bg-white dark:bg-[#141C2B] p-2.5 space-y-2"
                      >
                        <input
                          type="text"
                          autoFocus
                          required
                          maxLength={120}
                          value={newTaskTitle}
                          onChange={(e) => setNewTaskTitle(e.target.value)}
                          placeholder="Judul tugas (maks. 120 karakter)..."
                          className="w-full px-2 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                        <div className="flex items-center justify-between gap-2">
                          <select
                            value={newTaskPriority}
                            onChange={(e) => setNewTaskPriority(e.target.value as TaskPriority)}
                            aria-label="Prioritas tugas baru"
                            className="px-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-700 dark:text-slate-200"
                          >
                            {(Object.keys(PRIORITY_LABELS) as TaskPriority[]).map((p) => (
                              <option key={p} value={p}>
                                {PRIORITY_LABELS[p]}
                              </option>
                            ))}
                          </select>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setAddingInColId(null)}
                              className="px-2 py-1 text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                            >
                              Batal
                            </button>
                            <button
                              type="submit"
                              disabled={creatingTask || !newTaskTitle.trim()}
                              className="px-2.5 py-1 text-xs font-semibold rounded bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white"
                            >
                              Tambah
                            </button>
                          </div>
                        </div>
                      </form>
                    )}
                  </div>

                  {/* Column Footer quick trigger */}
                  {canEdit && addingInColId !== col.id && (
                    <button
                      type="button"
                      onClick={() => {
                        setAddingInColId(col.id);
                        setNewTaskTitle('');
                      }}
                      className="mx-2.5 mb-2.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800/70 flex items-center gap-1.5 transition-colors shrink-0"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Tambah tugas</span>
                    </button>
                  )}
                </section>
              );
            })}

            {/* Add new column control */}
            {canEdit && (
              <div className="w-[260px] shrink-0">
                {addingColumn ? (
                  <form
                    onSubmit={(e) => void handleAddColumn(e)}
                    className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] p-3 space-y-2.5"
                  >
                    <input
                      type="text"
                      autoFocus
                      required
                      maxLength={60}
                      value={newColumnName}
                      onChange={(e) => setNewColumnName(e.target.value)}
                      placeholder="Nama kolom baru..."
                      className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setAddingColumn(false);
                          setNewColumnName('');
                        }}
                        className="px-2.5 py-1 text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                      >
                        Batal
                      </button>
                      <button
                        type="submit"
                        className="px-3 py-1 text-xs font-semibold rounded-md bg-blue-600 hover:bg-blue-700 text-white"
                      >
                        Simpan kolom
                      </button>
                    </div>
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => setAddingColumn(true)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:border-slate-400 dark:hover:border-slate-500 flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Kolom baru</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
