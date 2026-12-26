import { Router } from 'express';
import { eq, and, asc, desc, sql, isNull } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  projects,
  memberships,
  columns,
  tasks,
  labels,
  users,
  activities,
} from '../../db/schema.ts';
import { AppError, isUuid, sendError } from '../errors.ts';
import {
  requireAuth,
  requireProjectRole,
  countProjectOwners,
  type AuthedRequest,
} from '../middleware.ts';
import {
  createProjectSchema,
  updateProjectSchema,
  addMemberSchema,
  updateMemberSchema,
  createColumnSchema,
  updateColumnSchema,
  createLabelSchema,
} from '../validation.ts';
import { canRemoveOrDemoteOwner } from '../permissions.ts';
import { eventHub } from '../events.ts';

export const projectsRouter = Router();

projectsRouter.use(requireAuth);

const DEFAULT_COLUMNS = ['Todo', 'Dikerjakan', 'Review', 'Selesai'];
const DEFAULT_LABELS = [
  { nama: 'Backend', warna: '#2563EB' },
  { nama: 'Frontend', warna: '#0D9488' },
  { nama: 'Bug', warna: '#DC2626' },
  { nama: 'QA', warna: '#D97706' },
];

export async function logActivity(params: {
  projectId: string;
  taskId?: string | null;
  userId: string;
  aksi: string;
  detail: string;
}) {
  const [inserted] = await db
    .insert(activities)
    .values({
      projectId: params.projectId,
      taskId: params.taskId ?? null,
      userId: params.userId,
      aksi: params.aksi,
      detail: params.detail,
    })
    .returning();
  return inserted;
}

// GET /api/projects
projectsRouter.get('/', async (req: AuthedRequest, res) => {
  try {
    const userId = req.user!.id;
    const includeArchived = req.query['archived'] === 'true';

    const rows = await db
      .select({
        id: projects.id,
        nama: projects.nama,
        deskripsi: projects.deskripsi,
        archivedAt: projects.archivedAt,
        createdAt: projects.createdAt,
        updatedAt: projects.updatedAt,
        role: memberships.role,
      })
      .from(memberships)
      .innerJoin(projects, eq(memberships.projectId, projects.id))
      .where(
        includeArchived
          ? eq(memberships.userId, userId)
          : and(eq(memberships.userId, userId), isNull(projects.archivedAt)),
      )
      .orderBy(desc(projects.updatedAt));

    if (rows.length === 0) {
      res.json({ projects: [] });
      return;
    }

    const projectIds = rows.map((r) => r.id);

    const [memberCounts, doneCols, allTasksForCounts] = await Promise.all([
      db
        .select({
          projectId: memberships.projectId,
          total: sql<number>`count(*)::int`,
        })
        .from(memberships)
        .groupBy(memberships.projectId),
      db
        .select({ id: columns.id, projectId: columns.projectId })
        .from(columns)
        .where(sql`lower(${columns.nama}) = 'selesai'`),
      db
        .select({
          projectId: tasks.projectId,
          columnId: tasks.columnId,
          dueDate: tasks.dueDate,
        })
        .from(tasks),
    ]);

    const projectIdSet = new Set(projectIds);
    const doneColSet = new Set(doneCols.map((c) => c.id));
    const now = Date.now();
    const taskCountMap = new Map<string, { total: number; overdue: number }>();
    for (const t of allTasksForCounts) {
      if (!projectIdSet.has(t.projectId)) continue;
      const cur = taskCountMap.get(t.projectId) ?? { total: 0, overdue: 0 };
      cur.total += 1;
      if (t.dueDate && t.dueDate.getTime() < now && !doneColSet.has(t.columnId)) {
        cur.overdue += 1;
      }
      taskCountMap.set(t.projectId, cur);
    }

    const memberMap = new Map<string, number>();
    for (const m of memberCounts) {
      if (projectIdSet.has(m.projectId)) memberMap.set(m.projectId, m.total);
    }

    res.json({
      projects: rows.map((r) => ({
        ...r,
        taskCount: taskCountMap.get(r.id)?.total ?? 0,
        overdueCount: taskCountMap.get(r.id)?.overdue ?? 0,
        memberCount: memberMap.get(r.id) ?? 1,
      })),
    });
  } catch (err) {
    sendError(res, err);
  }
});

// POST /api/projects
projectsRouter.post('/', async (req: AuthedRequest, res) => {
  try {
    const parsed = createProjectSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(
        400,
        'BAD_REQUEST',
        parsed.error.issues[0]?.message || 'Data proyek tidak valid.',
      );
    }
    const userId = req.user!.id;

    const result = await db.transaction(async (tx) => {
      const [proj] = await tx
        .insert(projects)
        .values({
          nama: parsed.data.nama,
          deskripsi: parsed.data.deskripsi,
        })
        .returning();

      await tx.insert(memberships).values({
        projectId: proj.id,
        userId,
        role: 'OWNER',
      });

      const cols = await tx
        .insert(columns)
        .values(DEFAULT_COLUMNS.map((nama, idx) => ({ projectId: proj.id, nama, position: idx })))
        .returning();

      const lbls = await tx
        .insert(labels)
        .values(DEFAULT_LABELS.map((l) => ({ projectId: proj.id, nama: l.nama, warna: l.warna })))
        .returning();

      await tx.insert(activities).values({
        projectId: proj.id,
        userId,
        aksi: 'project.created',
        detail: `Membuat proyek "${proj.nama}".`,
      });

      return { project: proj, columns: cols, labels: lbls };
    });

    res.status(201).json({
      project: { ...result.project, role: 'OWNER' },
      columns: result.columns,
      labels: result.labels,
    });
  } catch (err) {
    sendError(res, err);
  }
});

// GET /api/projects/:id
projectsRouter.get('/:id', async (req: AuthedRequest, res) => {
  try {
    const projectId = req.params['id'] || '';
    const role = await requireProjectRole(projectId, req.user!.id, 'view');

    const [proj] = await db.select().from(projects).where(eq(projects.id, projectId)).limit(1);
    if (!proj) {
      throw new AppError(404, 'NOT_FOUND', 'Proyek tidak ditemukan.');
    }

    const [projCols, projMembers, projLabels] = await Promise.all([
      db
        .select()
        .from(columns)
        .where(eq(columns.projectId, projectId))
        .orderBy(asc(columns.position)),
      db
        .select({
          userId: users.id,
          nama: users.nama,
          email: users.email,
          avatarUrl: users.avatarUrl,
          role: memberships.role,
          joinedAt: memberships.createdAt,
        })
        .from(memberships)
        .innerJoin(users, eq(memberships.userId, users.id))
        .where(eq(memberships.projectId, projectId))
        .orderBy(asc(memberships.createdAt)),
      db.select().from(labels).where(eq(labels.projectId, projectId)).orderBy(asc(labels.nama)),
    ]);

    res.json({
      project: { ...proj, role },
      columns: projCols,
      members: projMembers,
      labels: projLabels,
    });
  } catch (err) {
    sendError(res, err);
  }
});

// PATCH /api/projects/:id
projectsRouter.patch('/:id', async (req: AuthedRequest, res) => {
  try {
    const projectId = req.params['id'] || '';
    await requireProjectRole(projectId, req.user!.id, 'manageProject');

    const parsed = updateProjectSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(
        400,
        'BAD_REQUEST',
        parsed.error.issues[0]?.message || 'Data pembaruan proyek tidak valid.',
      );
    }

    const updates: Partial<typeof projects.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (parsed.data.nama !== undefined) updates.nama = parsed.data.nama;
    if (parsed.data.deskripsi !== undefined) updates.deskripsi = parsed.data.deskripsi;
    if (parsed.data.archived !== undefined) {
      updates.archivedAt = parsed.data.archived ? new Date() : null;
    }

    const [updated] = await db
      .update(projects)
      .set(updates)
      .where(eq(projects.id, projectId))
      .returning();

    if (!updated) throw new AppError(404, 'NOT_FOUND', 'Proyek tidak ditemukan.');

    await logActivity({
      projectId,
      userId: req.user!.id,
      aksi: parsed.data.archived !== undefined ? (parsed.data.archived ? 'project.archived' : 'project.restored') : 'project.updated',
      detail:
        parsed.data.archived !== undefined
          ? parsed.data.archived
            ? `Mengarsipkan proyek "${updated.nama}".`
            : `Memulihkan proyek "${updated.nama}".`
          : `Memperbarui detail proyek "${updated.nama}".`,
    });

    eventHub.broadcast(projectId, 'project:updated', { project: updated });
    res.json({ project: { ...updated, role: 'OWNER' } });
  } catch (err) {
    sendError(res, err);
  }
});

// DELETE /api/projects/:id
projectsRouter.delete('/:id', async (req: AuthedRequest, res) => {
  try {
    const projectId = req.params['id'] || '';
    await requireProjectRole(projectId, req.user!.id, 'manageProject');

    const [deleted] = await db
      .delete(projects)
      .where(eq(projects.id, projectId))
      .returning({ id: projects.id });

    if (!deleted) throw new AppError(404, 'NOT_FOUND', 'Proyek tidak ditemukan.');

    eventHub.broadcast(projectId, 'project:deleted', { projectId });
    res.json({ ok: true, id: deleted.id });
  } catch (err) {
    sendError(res, err);
  }
});

// POST /api/projects/:id/members
projectsRouter.post('/:id/members', async (req: AuthedRequest, res) => {
  try {
    const projectId = req.params['id'] || '';
    await requireProjectRole(projectId, req.user!.id, 'manageMembers');

    const parsed = addMemberSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(400, 'BAD_REQUEST', parsed.error.issues[0]?.message || 'Data anggota tidak valid.');
    }

    const [targetUser] = await db
      .select({
        id: users.id,
        nama: users.nama,
        email: users.email,
        avatarUrl: users.avatarUrl,
      })
      .from(users)
      .where(eq(users.email, parsed.data.email))
      .limit(1);

    if (!targetUser) {
      throw new AppError(404, 'NOT_FOUND', 'Pengguna dengan email tersebut belum terdaftar.');
    }

    const existing = await db
      .select({ id: memberships.id })
      .from(memberships)
      .where(and(eq(memberships.projectId, projectId), eq(memberships.userId, targetUser.id)))
      .limit(1);

    if (existing.length > 0) {
      throw new AppError(409, 'CONFLICT', 'Pengguna tersebut sudah menjadi anggota proyek.');
    }

    await db.insert(memberships).values({
      projectId,
      userId: targetUser.id,
      role: parsed.data.role,
    });

    const act = await logActivity({
      projectId,
      userId: req.user!.id,
      aksi: 'member.added',
      detail: `Menambahkan ${targetUser.nama} sebagai ${parsed.data.role}.`,
    });

    eventHub.broadcast(projectId, 'member:updated', {
      action: 'added',
      member: { ...targetUser, userId: targetUser.id, role: parsed.data.role },
      activity: act,
    });

    res.status(201).json({
      member: { ...targetUser, userId: targetUser.id, role: parsed.data.role },
    });
  } catch (err) {
    sendError(res, err);
  }
});

// PATCH /api/projects/:id/members
projectsRouter.patch('/:id/members', async (req: AuthedRequest, res) => {
  try {
    const projectId = req.params['id'] || '';
    await requireProjectRole(projectId, req.user!.id, 'manageMembers');

    const parsed = updateMemberSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(400, 'BAD_REQUEST', parsed.error.issues[0]?.message || 'Data perubahan peran tidak valid.');
    }

    const [targetMembership] = await db
      .select({
        id: memberships.id,
        role: memberships.role,
        userId: memberships.userId,
        nama: users.nama,
      })
      .from(memberships)
      .innerJoin(users, eq(memberships.userId, users.id))
      .where(and(eq(memberships.projectId, projectId), eq(memberships.userId, parsed.data.userId)))
      .limit(1);

    if (!targetMembership) {
      throw new AppError(404, 'NOT_FOUND', 'Anggota tidak ditemukan pada proyek ini.');
    }

    const ownerCount = await countProjectOwners(projectId);
    if (
      !canRemoveOrDemoteOwner({
        targetCurrentRole: targetMembership.role,
        targetNextRole: parsed.data.role,
        totalOwnersInProject: ownerCount,
      })
    ) {
      throw new AppError(
        409,
        'CONFLICT',
        'Owner terakhir tidak dapat diturunkan perannya. Tambahkan Owner lain terlebih dahulu.',
      );
    }

    await db
      .update(memberships)
      .set({ role: parsed.data.role })
      .where(eq(memberships.id, targetMembership.id));

    const act = await logActivity({
      projectId,
      userId: req.user!.id,
      aksi: 'member.role_updated',
      detail: `Mengubah peran ${targetMembership.nama} menjadi ${parsed.data.role}.`,
    });

    eventHub.broadcast(projectId, 'member:updated', {
      action: 'updated',
      userId: targetMembership.userId,
      role: parsed.data.role,
      activity: act,
    });

    res.json({ ok: true, userId: targetMembership.userId, role: parsed.data.role });
  } catch (err) {
    sendError(res, err);
  }
});

// DELETE /api/projects/:id/members (supports body.userId or ?userId= or /:userId)
async function handleRemoveMember(req: AuthedRequest, res: import('express').Response) {
  try {
    const projectId = req.params['id'] || '';
    await requireProjectRole(projectId, req.user!.id, 'manageMembers');

    const targetUserId =
      req.params['userId'] ||
      (typeof req.body?.userId === 'string' ? req.body.userId : '') ||
      (typeof req.query['userId'] === 'string' ? req.query['userId'] : '');

    if (!isUuid(targetUserId)) {
      throw new AppError(400, 'BAD_REQUEST', 'ID anggota tidak valid.');
    }

    const [targetMembership] = await db
      .select({
        id: memberships.id,
        role: memberships.role,
        nama: users.nama,
      })
      .from(memberships)
      .innerJoin(users, eq(memberships.userId, users.id))
      .where(and(eq(memberships.projectId, projectId), eq(memberships.userId, targetUserId)))
      .limit(1);

    if (!targetMembership) {
      throw new AppError(404, 'NOT_FOUND', 'Anggota tidak ditemukan pada proyek ini.');
    }

    const ownerCount = await countProjectOwners(projectId);
    if (
      !canRemoveOrDemoteOwner({
        targetCurrentRole: targetMembership.role,
        targetNextRole: null,
        totalOwnersInProject: ownerCount,
      })
    ) {
      throw new AppError(
        409,
        'CONFLICT',
        'Owner terakhir tidak dapat dikeluarkan dari proyek.',
      );
    }

    await db.transaction(async (tx) => {
      await tx.delete(memberships).where(eq(memberships.id, targetMembership.id));
      // Unassign tasks in this project held by removed user
      await tx
        .update(tasks)
        .set({ assigneeId: null })
        .where(and(eq(tasks.projectId, projectId), eq(tasks.assigneeId, targetUserId)));
    });

    const act = await logActivity({
      projectId,
      userId: req.user!.id,
      aksi: 'member.removed',
      detail: `Mengeluarkan ${targetMembership.nama} dari proyek.`,
    });

    eventHub.broadcast(projectId, 'member:updated', {
      action: 'removed',
      userId: targetUserId,
      activity: act,
    });

    res.json({ ok: true, userId: targetUserId });
  } catch (err) {
    sendError(res, err);
  }
}

projectsRouter.delete('/:id/members', handleRemoveMember);
projectsRouter.delete('/:id/members/:userId', handleRemoveMember);

// Columns CRUD
projectsRouter.post('/:id/columns', async (req: AuthedRequest, res) => {
  try {
    const projectId = req.params['id'] || '';
    await requireProjectRole(projectId, req.user!.id, 'manageColumns');

    const parsed = createColumnSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(400, 'BAD_REQUEST', parsed.error.issues[0]?.message || 'Nama kolom tidak valid.');
    }

    const existing = await db
      .select({ position: columns.position })
      .from(columns)
      .where(eq(columns.projectId, projectId))
      .orderBy(desc(columns.position))
      .limit(1);

    const nextPos = existing[0] ? existing[0].position + 1 : 0;
    const [col] = await db
      .insert(columns)
      .values({
        projectId,
        nama: parsed.data.nama,
        position: nextPos,
      })
      .returning();

    const act = await logActivity({
      projectId,
      userId: req.user!.id,
      aksi: 'column.created',
      detail: `Menambahkan kolom "${col.nama}".`,
    });

    eventHub.broadcast(projectId, 'column:updated', { action: 'created', column: col, activity: act });
    res.status(201).json({ column: col });
  } catch (err) {
    sendError(res, err);
  }
});

projectsRouter.patch('/:id/columns', async (req: AuthedRequest, res) => {
  try {
    const projectId = req.params['id'] || '';
    await requireProjectRole(projectId, req.user!.id, 'manageColumns');

    const parsed = updateColumnSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(400, 'BAD_REQUEST', parsed.error.issues[0]?.message || 'Data kolom tidak valid.');
    }

    const [col] = await db
      .select()
      .from(columns)
      .where(and(eq(columns.id, parsed.data.columnId), eq(columns.projectId, projectId)))
      .limit(1);

    if (!col) throw new AppError(404, 'NOT_FOUND', 'Kolom tidak ditemukan.');

    const updates: Partial<typeof columns.$inferInsert> = {};
    if (parsed.data.nama !== undefined) updates.nama = parsed.data.nama;
    if (parsed.data.position !== undefined) updates.position = parsed.data.position;

    const [updated] = await db
      .update(columns)
      .set(updates)
      .where(eq(columns.id, col.id))
      .returning();

    const act = await logActivity({
      projectId,
      userId: req.user!.id,
      aksi: 'column.updated',
      detail: `Mengubah kolom "${col.nama}" menjadi "${updated.nama}".`,
    });

    eventHub.broadcast(projectId, 'column:updated', { action: 'updated', column: updated, activity: act });
    res.json({ column: updated });
  } catch (err) {
    sendError(res, err);
  }
});

projectsRouter.delete('/:id/columns', async (req: AuthedRequest, res) => {
  try {
    const projectId = req.params['id'] || '';
    await requireProjectRole(projectId, req.user!.id, 'manageColumns');

    const columnId =
      (typeof req.body?.columnId === 'string' ? req.body.columnId : '') ||
      (typeof req.query['columnId'] === 'string' ? req.query['columnId'] : '');

    if (!isUuid(columnId)) {
      throw new AppError(400, 'BAD_REQUEST', 'ID kolom tidak valid.');
    }

    const allCols = await db
      .select()
      .from(columns)
      .where(eq(columns.projectId, projectId))
      .orderBy(asc(columns.position));

    if (allCols.length <= 1) {
      throw new AppError(400, 'BAD_REQUEST', 'Proyek harus memiliki minimal 1 kolom.');
    }

    const target = allCols.find((c) => c.id === columnId);
    if (!target) throw new AppError(404, 'NOT_FOUND', 'Kolom tidak ditemukan.');

    const remainingTasks = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(tasks)
      .where(eq(tasks.columnId, columnId));

    if ((remainingTasks[0]?.count ?? 0) > 0) {
      throw new AppError(
        409,
        'CONFLICT',
        'Kolom masih berisi tugas. Pindahkan atau hapus tugas terlebih dahulu sebelum menghapus kolom.',
      );
    }

    await db.transaction(async (tx) => {
      await tx.delete(columns).where(eq(columns.id, columnId));
      const kept = allCols.filter((c) => c.id !== columnId);
      for (let i = 0; i < kept.length; i++) {
        if (kept[i].position !== i) {
          await tx.update(columns).set({ position: i }).where(eq(columns.id, kept[i].id));
        }
      }
    });

    const act = await logActivity({
      projectId,
      userId: req.user!.id,
      aksi: 'column.deleted',
      detail: `Menghapus kolom "${target.nama}".`,
    });

    eventHub.broadcast(projectId, 'column:updated', { action: 'deleted', columnId, activity: act });
    res.json({ ok: true, columnId });
  } catch (err) {
    sendError(res, err);
  }
});

// Labels CRUD
projectsRouter.post('/:id/labels', async (req: AuthedRequest, res) => {
  try {
    const projectId = req.params['id'] || '';
    await requireProjectRole(projectId, req.user!.id, 'editTask');

    const parsed = createLabelSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(400, 'BAD_REQUEST', parsed.error.issues[0]?.message || 'Data label tidak valid.');
    }

    const [created] = await db
      .insert(labels)
      .values({
        projectId,
        nama: parsed.data.nama,
        warna: parsed.data.warna,
      })
      .returning();

    eventHub.broadcast(projectId, 'label:updated', { action: 'created', label: created });
    res.status(201).json({ label: created });
  } catch (err: unknown) {
    if (
      typeof err === 'object' &&
      err !== null &&
      'code' in err &&
      (err as { code?: string }).code === '23505'
    ) {
      sendError(res, new AppError(409, 'CONFLICT', 'Label dengan nama tersebut sudah ada di proyek ini.'));
      return;
    }
    sendError(res, err);
  }
});

projectsRouter.delete('/:id/labels/:labelId', async (req: AuthedRequest, res) => {
  try {
    const projectId = req.params['id'] || '';
    const labelId = req.params['labelId'] || '';
    await requireProjectRole(projectId, req.user!.id, 'editTask');

    if (!isUuid(labelId)) throw new AppError(404, 'NOT_FOUND', 'Label tidak ditemukan.');

    const [deleted] = await db
      .delete(labels)
      .where(and(eq(labels.id, labelId), eq(labels.projectId, projectId)))
      .returning({ id: labels.id });

    if (!deleted) throw new AppError(404, 'NOT_FOUND', 'Label tidak ditemukan.');

    eventHub.broadcast(projectId, 'label:updated', { action: 'deleted', labelId });
    res.json({ ok: true, labelId });
  } catch (err) {
    sendError(res, err);
  }
});

// GET /api/projects/:id/events (SSE Realtime Stream)
projectsRouter.get('/:id/events', async (req: AuthedRequest, res) => {
  try {
    const projectId = req.params['id'] || '';
    await requireProjectRole(projectId, req.user!.id, 'view');

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const unsubscribe = eventHub.subscribe(projectId, req.user!.id, res);

    req.on('close', () => {
      unsubscribe();
    });
  } catch (err) {
    sendError(res, err);
  }
});

// GET /api/projects/:id/stats (Dashboard)
projectsRouter.get('/:id/stats', async (req: AuthedRequest, res) => {
  try {
    const projectId = req.params['id'] || '';
    await requireProjectRole(projectId, req.user!.id, 'view');

    const [projCols, projMembers, projTasks] = await Promise.all([
      db.select().from(columns).where(eq(columns.projectId, projectId)).orderBy(asc(columns.position)),
      db
        .select({
          userId: users.id,
          nama: users.nama,
          email: users.email,
          avatarUrl: users.avatarUrl,
          role: memberships.role,
        })
        .from(memberships)
        .innerJoin(users, eq(memberships.userId, users.id))
        .where(eq(memberships.projectId, projectId)),
      db
        .select({
          id: tasks.id,
          judul: tasks.judul,
          columnId: tasks.columnId,
          assigneeId: tasks.assigneeId,
          priority: tasks.priority,
          dueDate: tasks.dueDate,
        })
        .from(tasks)
        .where(eq(tasks.projectId, projectId)),
    ]);

    const colMap = new Map(projCols.map((c) => [c.id, c]));
    const doneColIds = new Set(
      projCols.filter((c) => c.nama.trim().toLowerCase() === 'selesai').map((c) => c.id),
    );
    const now = Date.now();

    const byColumn = projCols.map((c) => ({
      columnId: c.id,
      nama: c.nama,
      count: projTasks.filter((t) => t.columnId === c.id).length,
    }));

    const overdueTasks = projTasks
      .filter((t) => t.dueDate && t.dueDate.getTime() < now && !doneColIds.has(t.columnId))
      .sort((a, b) => (a.dueDate!.getTime() - b.dueDate!.getTime()))
      .map((t) => ({
        id: t.id,
        judul: t.judul,
        columnNama: colMap.get(t.columnId)?.nama ?? '',
        priority: t.priority,
        dueDate: t.dueDate,
        assigneeId: t.assigneeId,
      }));

    const byPriority = {
      URGENT: projTasks.filter((t) => t.priority === 'URGENT').length,
      HIGH: projTasks.filter((t) => t.priority === 'HIGH').length,
      MEDIUM: projTasks.filter((t) => t.priority === 'MEDIUM').length,
      LOW: projTasks.filter((t) => t.priority === 'LOW').length,
    };

    const workloadByMember = projMembers.map((m) => {
      const assigned = projTasks.filter((t) => t.assigneeId === m.userId);
      const active = assigned.filter((t) => !doneColIds.has(t.columnId)).length;
      const done = assigned.length - active;
      const overdue = assigned.filter(
        (t) => t.dueDate && t.dueDate.getTime() < now && !doneColIds.has(t.columnId),
      ).length;
      return {
        userId: m.userId,
        nama: m.nama,
        avatarUrl: m.avatarUrl,
        role: m.role,
        total: assigned.length,
        active,
        done,
        overdue,
      };
    });

    const unassignedCount = projTasks.filter((t) => !t.assigneeId).length;
    const completedCount = projTasks.filter((t) => doneColIds.has(t.columnId)).length;

    res.json({
      stats: {
        totalTasks: projTasks.length,
        completedCount,
        overdueCount: overdueTasks.length,
        unassignedCount,
        byColumn,
        byPriority,
        overdueTasks: overdueTasks.slice(0, 20),
        workloadByMember,
      },
    });
  } catch (err) {
    sendError(res, err);
  }
});

// GET /api/projects/:id/activities
projectsRouter.get('/:id/activities', async (req: AuthedRequest, res) => {
  try {
    const projectId = req.params['id'] || '';
    await requireProjectRole(projectId, req.user!.id, 'view');

    const limitRaw = Number(req.query['limit'] ?? 40);
    const limit = Number.isFinite(limitRaw) ? Math.min(100, Math.max(1, Math.floor(limitRaw))) : 40;

    const rows = await db
      .select({
        id: activities.id,
        taskId: activities.taskId,
        aksi: activities.aksi,
        detail: activities.detail,
        createdAt: activities.createdAt,
        actorNama: users.nama,
        actorAvatarUrl: users.avatarUrl,
      })
      .from(activities)
      .leftJoin(users, eq(activities.userId, users.id))
      .where(eq(activities.projectId, projectId))
      .orderBy(desc(activities.createdAt))
      .limit(limit);

    res.json({ activities: rows });
  } catch (err) {
    sendError(res, err);
  }
});
