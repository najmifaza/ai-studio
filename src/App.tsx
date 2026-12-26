import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  FolderKanban,
  LayoutDashboard,
  Settings,
  LogOut,
  Moon,
  Sun,
  Menu,
  X,
  Plus,
  Columns3,
  ChevronRight,
  Radio,
} from 'lucide-react';
import { apiRequest, ApiError, PRIORITY_LABELS, ROLE_LABELS } from './lib/api.ts';
import type {
  BoardColumn,
  ProjectDetail,
  ProjectLabel,
  ProjectMember,
  ProjectSummary,
  TaskFilters,
  TaskItem,
  TaskPriority,
  User,
} from './types.ts';
import { AuthPage } from './components/AuthPage.tsx';
import { ProjectsPage } from './components/ProjectsPage.tsx';
import { KanbanBoard } from './components/KanbanBoard.tsx';
import { ProjectDashboard } from './components/ProjectDashboard.tsx';
import { ProjectSettings } from './components/ProjectSettings.tsx';
import { TaskDetailDrawer } from './components/TaskDetailDrawer.tsx';
import { Avatar } from './components/Avatar.tsx';
import { ToastStack, type ToastMessage, type ToastType } from './components/Toast.tsx';

type ProjectTab = 'board' | 'dashboard' | 'settings';

const EMPTY_FILTERS: TaskFilters = {
  q: '',
  assigneeId: '',
  priority: '',
  labelId: '',
  due: '',
};

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window === 'undefined') return 'light';
    return window.localStorage.getItem('tugastim_theme') === 'dark' ? 'dark' : 'light';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    window.localStorage.setItem('tugastim_theme', theme);
  }, [theme]);

  const [authChecking, setAuthChecking] = useState(true);
  const [user, setUser] = useState<User | null>(null);

  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [projectsLoading, setProjectsLoading] = useState(false);

  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ProjectTab>('board');
  const [projectDetail, setProjectDetail] = useState<ProjectDetail | null>(null);
  const [columns, setColumns] = useState<BoardColumn[]>([]);
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [labels, setLabels] = useState<ProjectLabel[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [filters, setFilters] = useState<TaskFilters>(EMPTY_FILTERS);
  const [boardLoading, setBoardLoading] = useState(false);
  const [boardError, setBoardError] = useState<string | null>(null);

  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [externalTaskUpdate, setExternalTaskUpdate] = useState<TaskItem | null>(null);
  const [statsRefreshToken, setStatsRefreshToken] = useState(0);

  const [sseConnected, setSseConnected] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Full Create Task modal
  const [createTaskOpen, setCreateTaskOpen] = useState(false);
  const [ctTitle, setCtTitle] = useState('');
  const [ctDesc, setCtDesc] = useState('');
  const [ctColId, setCtColId] = useState('');
  const [ctAssigneeId, setCtAssigneeId] = useState('');
  const [ctPriority, setCtPriority] = useState<TaskPriority>('MEDIUM');
  const [ctDue, setCtDue] = useState('');
  const [ctLabelIds, setCtLabelIds] = useState<string[]>([]);
  const [ctSubmitting, setCtSubmitting] = useState(false);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const toastCounter = useRef(0);

  const pushToast = useCallback((type: ToastType, message: string) => {
    const id = ++toastCounter.current;
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Check initial session
  useEffect(() => {
    let active = true;
    apiRequest<{ user: User }>('/api/auth/me')
      .then((res) => {
        if (active) setUser(res.user);
      })
      .catch(() => {
        if (active) setUser(null);
      })
      .finally(() => {
        if (active) setAuthChecking(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const loadProjects = useCallback(async () => {
    if (!user) return;
    setProjectsLoading(true);
    try {
      const qs = includeArchived ? '?archived=true' : '';
      const res = await apiRequest<{ projects: ProjectSummary[] }>(`/api/projects${qs}`);
      setProjects(res.projects);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setUser(null);
        return;
      }
      pushToast('error', err instanceof ApiError ? err.message : 'Gagal memuat daftar proyek.');
    } finally {
      setProjectsLoading(false);
    }
  }, [user, includeArchived, pushToast]);

  useEffect(() => {
    if (user) {
      void loadProjects();
    }
  }, [user, loadProjects]);

  const loadProjectDetail = useCallback(
    async (projectId: string) => {
      setBoardLoading(true);
      setBoardError(null);
      try {
        const res = await apiRequest<{
          project: ProjectDetail;
          columns: BoardColumn[];
          members: ProjectMember[];
          labels: ProjectLabel[];
        }>(`/api/projects/${projectId}`);
        setProjectDetail(res.project);
        setColumns(res.columns);
        setMembers(res.members);
        setLabels(res.labels);
        setCtColId((prev) => prev || res.columns[0]?.id || '');
      } catch (err) {
        const msg = err instanceof ApiError ? err.message : 'Gagal memuat proyek.';
        setBoardError(msg);
        setProjectDetail(null);
      } finally {
        setBoardLoading(false);
      }
    },
    [],
  );

  const loadTasks = useCallback(
    async (projectId: string, activeFilters: TaskFilters) => {
      const params = new URLSearchParams();
      if (activeFilters.q.trim()) params.set('q', activeFilters.q.trim());
      if (activeFilters.assigneeId) params.set('assigneeId', activeFilters.assigneeId);
      if (activeFilters.priority) params.set('priority', activeFilters.priority);
      if (activeFilters.labelId) params.set('labelId', activeFilters.labelId);
      if (activeFilters.due) params.set('due', activeFilters.due);
      params.set('limit', '1000');

      try {
        const res = await apiRequest<{ tasks: TaskItem[] }>(
          `/api/projects/${projectId}/tasks?${params.toString()}`,
        );
        setTasks(res.tasks);
      } catch (err) {
        pushToast('error', err instanceof ApiError ? err.message : 'Gagal memuat tugas.');
      }
    },
    [pushToast],
  );

  useEffect(() => {
    if (!user || !activeProjectId) return;
    void loadProjectDetail(activeProjectId);
  }, [user, activeProjectId, loadProjectDetail]);

  useEffect(() => {
    if (!user || !activeProjectId) return;
    const handle = window.setTimeout(() => {
      void loadTasks(activeProjectId, filters);
    }, filters.q ? 180 : 0);
    return () => window.clearTimeout(handle);
  }, [user, activeProjectId, filters, loadTasks]);

  // Realtime SSE subscription per active project
  useEffect(() => {
    if (!user || !activeProjectId) {
      setSseConnected(false);
      return;
    }

    const source = new EventSource(`/api/projects/${activeProjectId}/events`, {
      withCredentials: true,
    });

    const bumpStats = () => setStatsRefreshToken((n) => n + 1);

    source.addEventListener('connected', () => {
      setSseConnected(true);
    });

    source.onerror = () => {
      setSseConnected(false);
    };

    source.addEventListener('task:created', (e) => {
      const data = JSON.parse((e as MessageEvent).data) as { task?: TaskItem };
      if (!data.task) return;
      setTasks((prev) => (prev.some((t) => t.id === data.task!.id) ? prev : [...prev, data.task!]));
      bumpStats();
    });

    source.addEventListener('task:updated', (e) => {
      const data = JSON.parse((e as MessageEvent).data) as { task?: TaskItem };
      if (!data.task) return;
      setTasks((prev) => prev.map((t) => (t.id === data.task!.id ? data.task! : t)));
      setExternalTaskUpdate(data.task);
      bumpStats();
    });

    source.addEventListener('task:moved', (e) => {
      const data = JSON.parse((e as MessageEvent).data) as {
        task?: TaskItem;
        positions?: Array<{ id: string; columnId: string; position: number }>;
      };
      if (data.task || data.positions) {
        const posMap = new Map((data.positions ?? []).map((p) => [p.id, p]));
        setTasks((prev) =>
          prev.map((t) => {
            if (data.task && t.id === data.task.id) return data.task;
            const pos = posMap.get(t.id);
            return pos ? { ...t, columnId: pos.columnId, position: pos.position } : t;
          }),
        );
        if (data.task) setExternalTaskUpdate(data.task);
      }
      bumpStats();
    });

    source.addEventListener('task:deleted', (e) => {
      const data = JSON.parse((e as MessageEvent).data) as { taskId?: string };
      if (!data.taskId) return;
      setTasks((prev) => prev.filter((t) => t.id !== data.taskId));
      setSelectedTaskId((cur) => (cur === data.taskId ? null : cur));
      bumpStats();
    });

    source.addEventListener('comment:created', (e) => {
      const data = JSON.parse((e as MessageEvent).data) as { taskId?: string };
      if (!data.taskId) return;
      setTasks((prev) =>
        prev.map((t) =>
          t.id === data.taskId ? { ...t, commentCount: t.commentCount + 1 } : t,
        ),
      );
    });

    source.addEventListener('attachment:created', (e) => {
      const data = JSON.parse((e as MessageEvent).data) as { taskId?: string };
      if (!data.taskId) return;
      setTasks((prev) =>
        prev.map((t) =>
          t.id === data.taskId ? { ...t, attachmentCount: t.attachmentCount + 1 } : t,
        ),
      );
    });

    source.addEventListener('attachment:deleted', (e) => {
      const data = JSON.parse((e as MessageEvent).data) as { taskId?: string };
      if (!data.taskId) return;
      setTasks((prev) =>
        prev.map((t) =>
          t.id === data.taskId
            ? { ...t, attachmentCount: Math.max(0, t.attachmentCount - 1) }
            : t,
        ),
      );
    });

    source.addEventListener('column:updated', () => {
      void loadProjectDetail(activeProjectId);
      bumpStats();
    });

    source.addEventListener('member:updated', () => {
      void loadProjectDetail(activeProjectId);
      bumpStats();
    });

    source.addEventListener('label:updated', () => {
      void loadProjectDetail(activeProjectId);
    });

    source.addEventListener('project:updated', (e) => {
      const data = JSON.parse((e as MessageEvent).data) as { project?: Partial<ProjectDetail> };
      if (data.project) {
        setProjectDetail((prev) => (prev ? { ...prev, ...data.project } : prev));
        void loadProjects();
      }
    });

    source.addEventListener('project:deleted', () => {
      pushToast('info', 'Proyek ini telah dihapus oleh Owner.');
      setActiveProjectId(null);
      setProjectDetail(null);
      void loadProjects();
    });

    return () => {
      source.close();
      setSseConnected(false);
    };
  }, [user, activeProjectId, loadProjectDetail, loadProjects, pushToast]);

  async function handleLogout() {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // clear client state regardless
    }
    setUser(null);
    setProjects([]);
    setActiveProjectId(null);
    setProjectDetail(null);
    setTasks([]);
  }

  function openProject(id: string) {
    setActiveProjectId(id);
    setActiveTab('board');
    setFilters(EMPTY_FILTERS);
    setSelectedTaskId(null);
    setMobileMenuOpen(false);
  }

  async function handleCreateFullTask(e: FormEvent) {
    e.preventDefault();
    if (!activeProjectId || !ctTitle.trim() || !ctColId) return;
    setCtSubmitting(true);
    try {
      const res = await apiRequest<{ task: TaskItem }>(
        `/api/projects/${activeProjectId}/tasks`,
        {
          method: 'POST',
          body: JSON.stringify({
            columnId: ctColId,
            judul: ctTitle.trim(),
            deskripsi: ctDesc,
            assigneeId: ctAssigneeId || null,
            priority: ctPriority,
            dueDate: ctDue || null,
            labelIds: ctLabelIds,
          }),
        },
      );
      setTasks((prev) => (prev.some((t) => t.id === res.task.id) ? prev : [...prev, res.task]));
      setCreateTaskOpen(false);
      setCtTitle('');
      setCtDesc('');
      setCtAssigneeId('');
      setCtPriority('MEDIUM');
      setCtDue('');
      setCtLabelIds([]);
      setStatsRefreshToken((n) => n + 1);
      pushToast('success', 'Tugas baru berhasil dibuat.');
    } catch (err) {
      pushToast('error', err instanceof ApiError ? err.message : 'Gagal membuat tugas.');
    } finally {
      setCtSubmitting(false);
    }
  }

  if (authChecking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#0B0F17] text-slate-500 dark:text-slate-400 text-sm">
        Memuat ruang kerja...
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <AuthPage
          theme={theme}
          onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          onAuthenticated={(authedUser) => {
            setUser(authedUser);
            pushToast('success', `Selamat datang, ${authedUser.nama}.`);
          }}
        />
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  const canCreateTask =
    projectDetail && (projectDetail.role === 'OWNER' || projectDetail.role === 'MEMBER');

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white dark:bg-[#0F1520] border-r border-slate-200 dark:border-slate-800">
      <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
        <button
          type="button"
          onClick={() => {
            setActiveProjectId(null);
            setMobileMenuOpen(false);
          }}
          className="text-base font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap"
        >
          TugasTim
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Tutup navigasi"
          className="lg:hidden p-1 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav aria-label="Navigasi ruang kerja" className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        <div>
          <button
            type="button"
            onClick={() => {
              setActiveProjectId(null);
              setMobileMenuOpen(false);
            }}
            className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
              !activeProjectId
                ? 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-white'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <FolderKanban className="h-4 w-4 shrink-0" />
            <span className="truncate">Semua proyek</span>
          </button>
        </div>

        <div className="space-y-1">
          <div className="px-2.5 text-[11px] font-medium text-slate-400 dark:text-slate-500">
            Daftar proyek
          </div>
          {projects.length === 0 ? (
            <p className="px-2.5 py-1.5 text-xs text-slate-400">Belum ada proyek.</p>
          ) : (
            projects.map((p) => {
              const active = p.id === activeProjectId;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => openProject(p.id)}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs transition-colors ${
                    active
                      ? 'bg-blue-50 text-blue-700 font-semibold dark:bg-blue-950/60 dark:text-blue-300'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span className="truncate">{p.nama}</span>
                  <span className="text-[11px] font-mono tabular-nums opacity-70 shrink-0">
                    {p.taskCount}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </nav>

      {/* Bottom user & theme controls */}
      <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5 shrink-0">
        <button
          type="button"
          onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          <span className="inline-flex items-center gap-2">
            {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            {theme === 'dark' ? 'Mode terang' : 'Mode gelap'}
          </span>
        </button>

        <div className="flex items-center justify-between gap-2 px-2 py-1.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <Avatar name={user.nama} src={user.avatarUrl} size="md" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                {user.nama}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {user.email}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleLogout()}
            aria-label="Keluar dari akun"
            className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 shrink-0"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="h-screen flex bg-slate-50 text-slate-900 dark:bg-[#0B0F17] dark:text-slate-100 overflow-hidden">
      {/* Desktop sidebar */}
      <aside className="hidden lg:block w-[248px] shrink-0 h-full">{sidebarContent}</aside>

      {/* Mobile sidebar drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex bg-slate-950/40"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <aside className="w-[260px] max-w-[82vw] h-full shadow-xl">{sidebarContent}</aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Top bar (clean 3-zone contract) */}
        <header className="h-14 px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1520] flex items-center justify-between gap-4 shrink-0">
          {/* Zone 1: Mobile toggle + Breadcrumb */}
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Buka menu navigasi"
              className="lg:hidden p-1.5 -ml-1 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
            >
              <Menu className="h-4 w-4" />
            </button>

            <div className="flex items-center gap-1.5 text-sm min-w-0">
              <button
                type="button"
                onClick={() => setActiveProjectId(null)}
                className="font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white whitespace-nowrap shrink-0"
              >
                Proyek
              </button>
              {projectDetail && (
                <>
                  <ChevronRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                  <span className="font-semibold text-slate-900 dark:text-white truncate">
                    {projectDetail.nama}
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Zone 2: Segmented view navigation inside project */}
          {projectDetail && (
            <nav
              aria-label="Tampilan proyek"
              className="hidden sm:flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 shrink-0"
            >
              {(
                [
                  { id: 'board', label: 'Papan', icon: Columns3 },
                  { id: 'dashboard', label: 'Dasbor', icon: LayoutDashboard },
                  { id: 'settings', label: 'Pengaturan', icon: Settings },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === id
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-[#1E293B] dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </nav>
          )}

          {/* Zone 3: Single primary CTA (+ live SSE indicator when inside project) */}
          <div className="flex items-center gap-3 shrink-0">
            {projectDetail && (
              <span
                title={
                  sseConnected
                    ? 'Terhubung realtime ke server (SSE)'
                    : 'Menghubungkan kembali ke server realtime...'
                }
                className={`hidden md:inline-flex items-center gap-1.5 text-xs whitespace-nowrap shrink-0 ${
                  sseConnected
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-slate-400 dark:text-slate-500'
                }`}
              >
                <Radio className="h-3.5 w-3.5" />
                <span>{ROLE_LABELS[projectDetail.role]}</span>
              </span>
            )}
            {canCreateTask && (
              <button
                type="button"
                onClick={() => {
                  setCtColId(columns[0]?.id || '');
                  setCreateTaskOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-blue-500"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Tugas baru</span>
              </button>
            )}
          </div>
        </header>

        {/* Mobile sub-tabs inside project (<= 360px friendly) */}
        {projectDetail && (
          <nav
            aria-label="Tampilan proyek mobile"
            className="sm:hidden flex items-center gap-1 px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1520] shrink-0"
          >
            {(
              [
                { id: 'board', label: 'Papan' },
                { id: 'dashboard', label: 'Dasbor' },
                { id: 'settings', label: 'Pengaturan' },
              ] as const
            ).map(({ id, label }) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  activeTab === id
                    ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>
        )}

        {/* Active View */}
        <main className="flex-1 min-h-0 overflow-hidden">
          {!activeProjectId ? (
            <div className="h-full overflow-y-auto">
              <ProjectsPage
                projects={projects}
                loading={projectsLoading}
                includeArchived={includeArchived}
                onToggleArchived={setIncludeArchived}
                onOpenProject={openProject}
                onProjectCreated={(newId) => {
                  void loadProjects();
                  openProject(newId);
                }}
                onToast={pushToast}
              />
            </div>
          ) : boardError ? (
            <div className="p-8 max-w-lg mx-auto text-center space-y-3">
              <p className="text-sm font-semibold text-red-700 dark:text-red-400">{boardError}</p>
              <button
                type="button"
                onClick={() => setActiveProjectId(null)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Kembali ke daftar proyek
              </button>
            </div>
          ) : activeTab === 'board' ? (
            <KanbanBoard
              projectId={activeProjectId}
              role={projectDetail?.role ?? 'VIEWER'}
              columns={columns}
              tasks={tasks}
              members={members}
              labels={labels}
              filters={filters}
              loading={boardLoading && !projectDetail}
              onFiltersChange={setFilters}
              onOpenTask={setSelectedTaskId}
              onTasksChange={setTasks}
              onColumnsChange={setColumns}
              onRefresh={() => {
                void loadProjectDetail(activeProjectId);
                void loadTasks(activeProjectId, filters);
              }}
              onToast={pushToast}
            />
          ) : activeTab === 'dashboard' ? (
            <ProjectDashboard
              projectId={activeProjectId}
              refreshToken={statsRefreshToken}
              onOpenTask={(tid) => setSelectedTaskId(tid)}
            />
          ) : projectDetail ? (
            <ProjectSettings
              project={projectDetail}
              members={members}
              labels={labels}
              onProjectUpdated={(updated) => {
                setProjectDetail(updated);
                void loadProjects();
              }}
              onProjectDeleted={() => {
                setActiveProjectId(null);
                setProjectDetail(null);
                void loadProjects();
              }}
              onMembersRefresh={() => void loadProjectDetail(activeProjectId)}
              onLabelsRefresh={() => void loadProjectDetail(activeProjectId)}
              onToast={pushToast}
            />
          ) : null}
        </main>
      </div>

      {/* Task Detail Drawer */}
      {selectedTaskId && projectDetail && (
        <TaskDetailDrawer
          taskId={selectedTaskId}
          role={projectDetail.role}
          columns={columns}
          members={members}
          labels={labels}
          externalUpdate={externalTaskUpdate}
          onClose={() => setSelectedTaskId(null)}
          onTaskUpdated={(updated) => {
            setTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
            setStatsRefreshToken((n) => n + 1);
          }}
          onTaskMoved={(moved) => {
            setTasks((prev) => prev.map((t) => (t.id === moved.id ? moved : t)));
            if (activeProjectId) void loadTasks(activeProjectId, filters);
            setStatsRefreshToken((n) => n + 1);
          }}
          onTaskDeleted={(deletedId) => {
            setTasks((prev) => prev.filter((t) => t.id !== deletedId));
            setStatsRefreshToken((n) => n + 1);
          }}
          onToast={pushToast}
        />
      )}

      {/* Full Create Task Modal */}
      {createTaskOpen && projectDetail && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/40 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-task-modal-title"
        >
          <div className="w-full max-w-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl shadow-lg p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h2
                id="create-task-modal-title"
                className="text-base font-semibold text-slate-900 dark:text-white"
              >
                Buat tugas baru
              </h2>
              <button
                type="button"
                onClick={() => setCreateTaskOpen(false)}
                aria-label="Tutup dialog"
                className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleCreateFullTask(e)} className="space-y-4">
              <div>
                <label
                  htmlFor="ct-judul"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Judul tugas (wajib, maks. 120 karakter)
                </label>
                <input
                  id="ct-judul"
                  type="text"
                  required
                  autoFocus
                  maxLength={120}
                  value={ctTitle}
                  onChange={(e) => setCtTitle(e.target.value)}
                  placeholder="Apa yang perlu dikerjakan?"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label
                  htmlFor="ct-desc"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                >
                  Deskripsi
                </label>
                <textarea
                  id="ct-desc"
                  rows={3}
                  maxLength={4000}
                  value={ctDesc}
                  onChange={(e) => setCtDesc(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="ct-col"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Kolom
                  </label>
                  <select
                    id="ct-col"
                    value={ctColId}
                    onChange={(e) => setCtColId(e.target.value)}
                    className="w-full px-2.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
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
                    htmlFor="ct-assignee"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Penanggung jawab
                  </label>
                  <select
                    id="ct-assignee"
                    value={ctAssigneeId}
                    onChange={(e) => setCtAssigneeId(e.target.value)}
                    className="w-full px-2.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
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
                    htmlFor="ct-priority"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Prioritas
                  </label>
                  <select
                    id="ct-priority"
                    value={ctPriority}
                    onChange={(e) => setCtPriority(e.target.value as TaskPriority)}
                    className="w-full px-2.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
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
                    htmlFor="ct-due"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Tenggat waktu
                  </label>
                  <input
                    id="ct-due"
                    type="date"
                    value={ctDue}
                    onChange={(e) => setCtDue(e.target.value)}
                    className="w-full px-2.5 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              {labels.length > 0 && (
                <div className="space-y-1.5">
                  <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Label
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {labels.map((lbl) => {
                      const active = ctLabelIds.includes(lbl.id);
                      return (
                        <button
                          key={lbl.id}
                          type="button"
                          onClick={() =>
                            setCtLabelIds((prev) =>
                              active ? prev.filter((id) => id !== lbl.id) : [...prev, lbl.id],
                            )
                          }
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-md border ${
                            active
                              ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white'
                              : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: lbl.warna }}
                          />
                          {lbl.nama}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateTaskOpen(false)}
                  className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={ctSubmitting || !ctTitle.trim()}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white"
                >
                  {ctSubmitting ? 'Menyimpan...' : 'Buat Tugas'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
