export type ProjectRole = 'OWNER' | 'MEMBER' | 'VIEWER';
export type TaskPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';

export interface User {
  id: string;
  nama: string;
  email: string;
  avatarUrl: string | null;
}

export interface DemoAccount {
  nama: string;
  email: string;
  role: ProjectRole;
  avatarUrl: string | null;
}

export interface ProjectSummary {
  id: string;
  nama: string;
  deskripsi: string;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  role: ProjectRole;
  taskCount: number;
  overdueCount: number;
  memberCount: number;
}

export interface ProjectDetail {
  id: string;
  nama: string;
  deskripsi: string;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  role: ProjectRole;
}

export interface ProjectMember {
  userId: string;
  nama: string;
  email: string;
  avatarUrl: string | null;
  role: ProjectRole;
  joinedAt?: string;
}

export interface BoardColumn {
  id: string;
  projectId: string;
  nama: string;
  position: number;
}

export interface ProjectLabel {
  id: string;
  projectId: string;
  nama: string;
  warna: string;
}

export interface TaskItem {
  id: string;
  projectId: string;
  columnId: string;
  judul: string;
  deskripsi: string;
  assigneeId: string | null;
  priority: TaskPriority;
  dueDate: string | null;
  position: number;
  version: number;
  createdAt: string;
  updatedAt: string;
  labelIds: string[];
  commentCount: number;
  attachmentCount: number;
  isOverdue: boolean;
}

export interface TaskComment {
  id: string;
  isi: string;
  createdAt: string;
  userId: string;
  userNama: string;
  userAvatarUrl: string | null;
}

export interface TaskAttachment {
  id: string;
  namaFile: string;
  mime: string;
  ukuran: number;
  createdAt: string;
  uploadedByNama: string | null;
}

export interface ActivityItem {
  id: string;
  taskId?: string | null;
  aksi: string;
  detail: string;
  createdAt: string;
  actorNama: string | null;
  actorAvatarUrl?: string | null;
}

export interface ProjectStats {
  totalTasks: number;
  completedCount: number;
  overdueCount: number;
  unassignedCount: number;
  byColumn: Array<{ columnId: string; nama: string; count: number }>;
  byPriority: Record<TaskPriority, number>;
  overdueTasks: Array<{
    id: string;
    judul: string;
    columnNama: string;
    priority: TaskPriority;
    dueDate: string;
    assigneeId: string | null;
  }>;
  workloadByMember: Array<{
    userId: string;
    nama: string;
    avatarUrl: string | null;
    role: ProjectRole;
    total: number;
    active: number;
    done: number;
    overdue: number;
  }>;
}

export interface TaskFilters {
  q: string;
  assigneeId: string;
  priority: string;
  labelId: string;
  due: string;
}
