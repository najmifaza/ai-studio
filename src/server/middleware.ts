import { eq, and, gt, sql } from 'drizzle-orm';
import type { Request, Response, NextFunction } from 'express';
import { db } from '../db/index.ts';
import { sessions, users, memberships, projects, tasks, type ProjectRole } from '../db/schema.ts';
import { AppError, isUuid, sendError } from './errors.ts';
import { hashToken, isAllowedOrigin } from './security.ts';
import {
  canViewProject,
  canEditTasks,
  canCommentAndAttach,
  canManageColumns,
  canManageMembers,
  canManageProject,
} from './permissions.ts';

export const SESSION_COOKIE_NAME = 'tugastim_session';
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export interface SessionUser {
  id: string;
  nama: string;
  email: string;
  avatarUrl: string | null;
}

export interface AuthedRequest extends Request {
  user?: SessionUser;
  sessionId?: string;
  projectRole?: ProjectRole;
  projectId?: string;
}

export function getCookieOptions() {
  const isProdHttps =
    process.env['COOKIE_SECURE'] === 'false'
      ? false
      : true;
  const sameSiteEnv = (process.env['COOKIE_SAMESITE'] || 'none').toLowerCase();
  const sameSite: 'none' | 'lax' | 'strict' =
    sameSiteEnv === 'lax' ? 'lax' : sameSiteEnv === 'strict' ? 'strict' : 'none';

  const opts: {
    httpOnly: boolean;
    secure: boolean;
    sameSite: 'none' | 'lax' | 'strict';
    path: string;
    maxAge: number;
    partitioned?: boolean;
  } = {
    httpOnly: true,
    secure: sameSite === 'none' ? true : isProdHttps,
    sameSite,
    path: '/',
    maxAge: SESSION_TTL_MS,
  };
  if (sameSite === 'none') {
    opts.partitioned = true;
  }
  return opts;
}

export function csrfProtection(req: Request, res: Response, next: NextFunction) {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }

  // Only enforce strict Origin verification when cookie is present
  const hasSessionCookie = Boolean(req.cookies?.[SESSION_COOKIE_NAME]);
  if (!hasSessionCookie) {
    next();
    return;
  }

  const ok = isAllowedOrigin(
    req.get('origin'),
    req.get('x-forwarded-host'),
    req.get('host'),
    process.env['APP_URL'],
    req.get('x-requested-with'),
  );

  if (!ok) {
    sendError(
      res,
      new AppError(403, 'FORBIDDEN', 'Permintaan ditolak oleh perlindungan CSRF (Origin tidak cocok).'),
    );
    return;
  }
  next();
}

export async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const rawToken = req.cookies?.[SESSION_COOKIE_NAME];
    if (!rawToken || typeof rawToken !== 'string') {
      throw new AppError(401, 'UNAUTHORIZED', 'Silakan masuk terlebih dahulu.');
    }

    const tokenHash = hashToken(rawToken);
    const now = new Date();
    const rows = await db
      .select({
        sessionId: sessions.id,
        userId: users.id,
        nama: users.nama,
        email: users.email,
        avatarUrl: users.avatarUrl,
      })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now)))
      .limit(1);

    const row = rows[0];
    if (!row) {
      throw new AppError(401, 'UNAUTHORIZED', 'Sesi tidak valid atau sudah berakhir.');
    }

    req.user = {
      id: row.userId,
      nama: row.nama,
      email: row.email,
      avatarUrl: row.avatarUrl,
    };
    req.sessionId = row.sessionId;
    next();
  } catch (err) {
    sendError(res, err);
  }
}

export async function getProjectMembershipRole(
  projectId: string,
  userId: string,
): Promise<ProjectRole | null> {
  if (!isUuid(projectId)) return null;
  const rows = await db
    .select({ role: memberships.role })
    .from(memberships)
    .innerJoin(projects, eq(memberships.projectId, projects.id))
    .where(and(eq(memberships.projectId, projectId), eq(memberships.userId, userId)))
    .limit(1);
  return rows[0]?.role ?? null;
}

export async function requireProjectRole(
  projectId: string,
  userId: string,
  action: 'view' | 'editTask' | 'commentAttach' | 'manageColumns' | 'manageMembers' | 'manageProject',
): Promise<ProjectRole> {
  const role = await getProjectMembershipRole(projectId, userId);
  if (!role || !canViewProject(role)) {
    // PRD rule: non-members MUST receive 404 (not 403) so project existence is never leaked
    throw new AppError(404, 'NOT_FOUND', 'Proyek tidak ditemukan.');
  }

  let allowed = false;
  switch (action) {
    case 'view':
      allowed = canViewProject(role);
      break;
    case 'editTask':
      allowed = canEditTasks(role);
      break;
    case 'commentAttach':
      allowed = canCommentAndAttach(role);
      break;
    case 'manageColumns':
      allowed = canManageColumns(role);
      break;
    case 'manageMembers':
      allowed = canManageMembers(role);
      break;
    case 'manageProject':
      allowed = canManageProject(role);
      break;
  }

  if (!allowed) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Peran Anda pada proyek ini tidak memiliki izin untuk melakukan tindakan tersebut.',
    );
  }

  return role;
}

export async function getTaskWithRole(
  taskId: string,
  userId: string,
  action: 'view' | 'editTask' | 'commentAttach',
) {
  if (!isUuid(taskId)) {
    throw new AppError(404, 'NOT_FOUND', 'Tugas tidak ditemukan.');
  }
  const rows = await db
    .select({
      task: tasks,
      role: memberships.role,
    })
    .from(tasks)
    .leftJoin(
      memberships,
      and(eq(memberships.projectId, tasks.projectId), eq(memberships.userId, userId)),
    )
    .where(eq(tasks.id, taskId))
    .limit(1);

  const row = rows[0];
  if (!row || !row.role) {
    // Non-members always get 404
    throw new AppError(404, 'NOT_FOUND', 'Tugas tidak ditemukan.');
  }

  const allowed =
    action === 'view'
      ? canViewProject(row.role)
      : action === 'editTask'
        ? canEditTasks(row.role)
        : canCommentAndAttach(row.role);

  if (!allowed) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Peran Anda pada proyek ini tidak memiliki izin untuk melakukan tindakan tersebut.',
    );
  }

  return { task: row.task, role: row.role };
}

export async function countProjectOwners(projectId: string): Promise<number> {
  const result = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(memberships)
    .where(and(eq(memberships.projectId, projectId), eq(memberships.role, 'OWNER')));
  return result[0]?.count ?? 0;
}
