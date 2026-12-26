import { Router } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import multer from 'multer';
import { eq, and, asc, desc, inArray, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  tasks,
  columns,
  labels,
  taskLabels,
  comments,
  attachments,
  activities,
  memberships,
  users,
} from '../../db/schema.ts';
import { AppError, isUuid, sendError } from '../errors.ts';
import {
  requireAuth,
  requireProjectRole,
  getTaskWithRole,
  type AuthedRequest,
} from '../middleware.ts';
import {
  createTaskSchema,
  updateTaskSchema,
  moveTaskSchema,
  createCommentSchema,
  parseDueDate,
} from '../validation.ts';
import {
  detectMagicFileType,
  sanitizeOriginalFilename,
  safeResolveUploadPath,
} from '../security.ts';
import { eventHub } from '../events.ts';
import { logActivity } from './projects.ts';

export const tasksRouter = Router();
tasksRouter.use(requireAuth);

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB strict limit
const UPLOAD_BASE_DIR = path.resolve(process.env['UPLOAD_DIR'] || './storage/uploads');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 1,
  },
});

async function ensureUploadDir() {
  await fs.mkdir(UPLOAD_BASE_DIR, { recursive: true });
}

async function fetchEnrichedTask(taskId: string) {
  const [task] = await db.select().from(tasks).where(eq(tasks.id, taskId)).limit(1);
  if (!task) return null;

  const [lblRows, commentCountRows, attachCountRows, colRows] = await Promise.all([
    db.select({ labelId: taskLabels.labelId }).from(taskLabels).where(eq(taskLabels.taskId, taskId)),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(comments)
      .where(eq(comments.taskId, taskId)),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(attachments)
      .where(eq(attachments.taskId, taskId)),
    db.select({ nama: columns.nama }).from(columns).where(eq(columns.id, task.columnId)).limit(1),
  ]);

  const isDone = (colRows[0]?.nama ?? '').trim().toLowerCase() === 'selesai';
  const isOverdue = Boolean(task.dueDate && task.dueDate.getTime() < Date.now() && !isDone);

  return {
    ...task,
    labelIds: lblRows.map((l) => l.labelId),
    commentCount: commentCountRows[0]?.count ?? 0,
    attachmentCount: attachCountRows[0]?.count ?? 0,
    isOverdue,
  };
}

// GET /api/projects/:id/tasks
tasksRouter.get('/projects/:id/tasks', async (req: AuthedRequest, res) => {
  try {
    const projectId = req.params['id'] || '';
    await requireProjectRole(projectId, req.user!.id, 'view');

    const q = typeof req.query['q'] === 'string' ? req.query['q'].trim().toLowerCase() : '';
    const assigneeId =
      typeof req.query['assigneeId'] === 'string' ? req.query['assigneeId'].trim() : '';
    const priority = typeof req.query['priority'] === 'string' ? req.query['priority'].trim() : '';
    const labelId = typeof req.query['labelId'] === 'string' ? req.query['labelId'].trim() : '';
    const due = typeof req.query['due'] === 'string' ? req.query['due'].trim() : '';

    const pageRaw = Number(req.query['page'] ?? 1);
    const limitRaw = Number(req.query['limit'] ?? 500);
    const page = Number.isFinite(pageRaw) ? Math.max(1, Math.floor(pageRaw)) : 1;
    const limit = Number.isFinite(limitRaw) ? Math.min(1000, Math.max(1, Math.floor(limitRaw))) : 500;

    const [projCols, allTasks, allCommentCounts, allAttachCounts] = await Promise.all([
      db.select().from(columns).where(eq(columns.projectId, projectId)),
      db
        .select()
        .from(tasks)
        .where(eq(tasks.projectId, projectId))
        .orderBy(asc(tasks.columnId), asc(tasks.position), asc(tasks.createdAt)),
      db
        .select({
          taskId: comments.taskId,
          count: sql<number>`count(*)::int`,
        })
        .from(comments)
        .innerJoin(tasks, eq(comments.taskId, tasks.id))
        .where(eq(tasks.projectId, projectId))
        .groupBy(comments.taskId),
      db
        .select({
          taskId: attachments.taskId,
          count: sql<number>`count(*)::int`,
        })
        .from(attachments)
        .innerJoin(tasks, eq(attachments.taskId, tasks.id))
        .where(eq(tasks.projectId, projectId))
        .groupBy(attachments.taskId),
    ]);

    const taskIds = allTasks.map((t) => t.id);
    const allLabelLinks =
      taskIds.length > 0
        ? await db
            .select({ taskId: taskLabels.taskId, labelId: taskLabels.labelId })
            .from(taskLabels)
            .where(inArray(taskLabels.taskId, taskIds))
        : [];

    const labelsByTask = new Map<string, string[]>();
    for (const link of allLabelLinks) {
      const list = labelsByTask.get(link.taskId) ?? [];
      list.push(link.labelId);
      labelsByTask.set(link.taskId, list);
    }

    const commentMap = new Map(allCommentCounts.map((c) => [c.taskId, c.count]));
    const attachMap = new Map(allAttachCounts.map((a) => [a.taskId, a.count]));
    const doneColIds = new Set(
      projCols.filter((c) => c.nama.trim().toLowerCase() === 'selesai').map((c) => c.id),
    );

    const now = new Date();
    const startOfToday = new Date(now);
    startOfToday.setUTCHours(0, 0, 0, 0);
    const endOfToday = new Date(now);
    endOfToday.setUTCHours(23, 59, 59, 999);
    const endOfWeek = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

    let enriched = allTasks.map((t) => {
      const isDone = doneColIds.has(t.columnId);
      const isOverdue = Boolean(t.dueDate && t.dueDate.getTime() < now.getTime() && !isDone);
      return {
        ...t,
        labelIds: labelsByTask.get(t.id) ?? [],
        commentCount: commentMap.get(t.id) ?? 0,
        attachmentCount: attachMap.get(t.id) ?? 0,
        isOverdue,
      };
    });

    if (q) {
      enriched = enriched.filter(
        (t) =>
          t.judul.toLowerCase().includes(q) || t.deskripsi.toLowerCase().includes(q),
      );
    }
    if (assigneeId) {
      if (assigneeId === 'unassigned') {
        enriched = enriched.filter((t) => !t.assigneeId);
      } else {
        enriched = enriched.filter((t) => t.assigneeId === assigneeId);
      }
    }
    if (priority && ['LOW', 'MEDIUM', 'HIGH', 'URGENT'].includes(priority)) {
      enriched = enriched.filter((t) => t.priority === priority);
    }
    if (labelId) {
      enriched = enriched.filter((t) => t.labelIds.includes(labelId));
    }
    if (due) {
      if (due === 'overdue') {
        enriched = enriched.filter((t) => t.isOverdue);
      } else if (due === 'today') {
        enriched = enriched.filter(
          (t) =>
            t.dueDate &&
            t.dueDate.getTime() >= startOfToday.getTime() &&
            t.dueDate.getTime() <= endOfToday.getTime(),
        );
      } else if (due === 'week') {
        enriched = enriched.filter(
          (t) =>
            t.dueDate &&
            t.dueDate.getTime() >= now.getTime() &&
            t.dueDate.getTime() <= endOfWeek.getTime(),
        );
      } else if (due === 'none') {
        enriched = enriched.filter((t) => !t.dueDate);
      }
    }

    const total = enriched.length;
    const offset = (page - 1) * limit;
    const paged = enriched.slice(offset, offset + limit);

    res.json({
      tasks: paged,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    });
  } catch (err) {
    sendError(res, err);
  }
});

// POST /api/projects/:id/tasks
tasksRouter.post('/projects/:id/tasks', async (req: AuthedRequest, res) => {
  try {
    const projectId = req.params['id'] || '';
    await requireProjectRole(projectId, req.user!.id, 'editTask');

    const parsed = createTaskSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(
        400,
        'BAD_REQUEST',
        parsed.error.issues[0]?.message || 'Data tugas tidak valid.',
      );
    }

    const { columnId, judul, deskripsi, assigneeId, priority, dueDate, labelIds } = parsed.data;

    const [col] = await db
      .select()
      .from(columns)
      .where(and(eq(columns.id, columnId), eq(columns.projectId, projectId)))
      .limit(1);
    if (!col) {
      throw new AppError(400, 'BAD_REQUEST', 'Kolom tujuan tidak valid untuk proyek ini.');
    }

    if (assigneeId) {
      const [member] = await db
        .select({ id: memberships.id })
        .from(memberships)
        .where(and(eq(memberships.projectId, projectId), eq(memberships.userId, assigneeId)))
        .limit(1);
      if (!member) {
        throw new AppError(400, 'BAD_REQUEST', 'Penanggung jawab bukan anggota proyek ini.');
      }
    }

    let validLabelIds: string[] = [];
    if (labelIds && labelIds.length > 0) {
      const found = await db
        .select({ id: labels.id })
        .from(labels)
        .where(and(eq(labels.projectId, projectId), inArray(labels.id, labelIds)));
      validLabelIds = found.map((l) => l.id);
    }

    const parsedDue = parseDueDate(dueDate) ?? null;

    const createdId = await db.transaction(async (tx) => {
      const lastTask = await tx
        .select({ position: tasks.position })
        .from(tasks)
        .where(eq(tasks.columnId, columnId))
        .orderBy(desc(tasks.position))
        .limit(1);

      const nextPos = lastTask[0] ? lastTask[0].position + 1 : 0;

      const [inserted] = await tx
        .insert(tasks)
        .values({
          projectId,
          columnId,
          judul,
          deskripsi,
          assigneeId: assigneeId ?? null,
          priority,
          dueDate: parsedDue,
          position: nextPos,
          version: 1,
        })
        .returning({ id: tasks.id });

      if (validLabelIds.length > 0) {
        await tx
          .insert(taskLabels)
          .values(validLabelIds.map((lId) => ({ taskId: inserted.id, labelId: lId })))
          .onConflictDoNothing();
      }

      return inserted.id;
    });

    const act = await logActivity({
      projectId,
      taskId: createdId,
      userId: req.user!.id,
      aksi: 'task.created',
      detail: `Membuat tugas "${judul}" di kolom ${col.nama}.`,
    });

    const enriched = await fetchEnrichedTask(createdId);
    eventHub.broadcast(projectId, 'task:created', { task: enriched, activity: act });
    res.status(201).json({ task: enriched });
  } catch (err) {
    sendError(res, err);
  }
});

// GET /api/tasks/:id (Full task detail with comments, attachments, activities)
tasksRouter.get('/tasks/:id', async (req: AuthedRequest, res) => {
  try {
    const taskId = req.params['id'] || '';
    await getTaskWithRole(taskId, req.user!.id, 'view');

    const [enriched, taskComments, taskAttachments, taskActivities] = await Promise.all([
      fetchEnrichedTask(taskId),
      db
        .select({
          id: comments.id,
          isi: comments.isi,
          createdAt: comments.createdAt,
          userId: comments.userId,
          userNama: users.nama,
          userAvatarUrl: users.avatarUrl,
        })
        .from(comments)
        .innerJoin(users, eq(comments.userId, users.id))
        .where(eq(comments.taskId, taskId))
        .orderBy(asc(comments.createdAt)),
      db
        .select({
          id: attachments.id,
          namaFile: attachments.namaFile,
          mime: attachments.mime,
          ukuran: attachments.ukuran,
          createdAt: attachments.createdAt,
          uploadedByNama: users.nama,
        })
        .from(attachments)
        .leftJoin(users, eq(attachments.uploadedById, users.id))
        .where(eq(attachments.taskId, taskId))
        .orderBy(desc(attachments.createdAt)),
      db
        .select({
          id: activities.id,
          aksi: activities.aksi,
          detail: activities.detail,
          createdAt: activities.createdAt,
          actorNama: users.nama,
        })
        .from(activities)
        .leftJoin(users, eq(activities.userId, users.id))
        .where(eq(activities.taskId, taskId))
        .orderBy(desc(activities.createdAt))
        .limit(30),
    ]);

    res.json({
      task: enriched,
      comments: taskComments,
      attachments: taskAttachments,
      activities: taskActivities,
    });
  } catch (err) {
    sendError(res, err);
  }
});

// PATCH /api/tasks/:id (Requires version -> atomic optimistic locking returning 409 on stale version)
tasksRouter.patch('/tasks/:id', async (req: AuthedRequest, res) => {
  try {
    const taskId = req.params['id'] || '';
    const { task: existing } = await getTaskWithRole(taskId, req.user!.id, 'editTask');

    const parsed = updateTaskSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(
        400,
        'BAD_REQUEST',
        parsed.error.issues[0]?.message || 'Data pembaruan tugas tidak valid (pastikan field version dikirim).',
      );
    }

    const { version, judul, deskripsi, assigneeId, priority, dueDate, labelIds } = parsed.data;

    if (assigneeId !== undefined && assigneeId !== null) {
      const [member] = await db
        .select({ id: memberships.id })
        .from(memberships)
        .where(
          and(
            eq(memberships.projectId, existing.projectId),
            eq(memberships.userId, assigneeId),
          ),
        )
        .limit(1);
      if (!member) {
        throw new AppError(400, 'BAD_REQUEST', 'Penanggung jawab bukan anggota proyek ini.');
      }
    }

    let validLabelIds: string[] | undefined;
    if (labelIds !== undefined) {
      if (labelIds.length === 0) {
        validLabelIds = [];
      } else {
        const found = await db
          .select({ id: labels.id })
          .from(labels)
          .where(and(eq(labels.projectId, existing.projectId), inArray(labels.id, labelIds)));
        validLabelIds = found.map((l) => l.id);
      }
    }

    const updates: Partial<typeof tasks.$inferInsert> = {
      updatedAt: new Date(),
      version: existing.version + 1,
    };
    const changedFields: string[] = [];

    if (judul !== undefined) {
      updates.judul = judul;
      if (judul !== existing.judul) changedFields.push('judul');
    }
    if (deskripsi !== undefined) {
      updates.deskripsi = deskripsi;
      if (deskripsi !== existing.deskripsi) changedFields.push('deskripsi');
    }
    if (assigneeId !== undefined) {
      updates.assigneeId = assigneeId;
      if (assigneeId !== existing.assigneeId) changedFields.push('penanggung jawab');
    }
    if (priority !== undefined) {
      updates.priority = priority;
      if (priority !== existing.priority) changedFields.push('prioritas');
    }
    if (dueDate !== undefined) {
      updates.dueDate = parseDueDate(dueDate) ?? null;
      changedFields.push('tenggat');
    }

    const updatedRow = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(tasks)
        .set({
          ...updates,
          version: sql`${tasks.version} + 1`,
        })
        .where(and(eq(tasks.id, taskId), eq(tasks.version, version)))
        .returning();

      if (!row) {
        return null;
      }

      if (validLabelIds !== undefined) {
        await tx.delete(taskLabels).where(eq(taskLabels.taskId, taskId));
        if (validLabelIds.length > 0) {
          await tx
            .insert(taskLabels)
            .values(validLabelIds.map((lId) => ({ taskId, labelId: lId })))
            .onConflictDoNothing();
        }
        changedFields.push('label');
      }

      return row;
    });

    if (!updatedRow) {
      const latestTask = await fetchEnrichedTask(taskId);
      throw new AppError(
        409,
        'CONFLICT',
        'Tugas ini telah diperbarui oleh anggota lain. Muat versi terbaru tanpa kehilangan ketikan Anda.',
        { latestTask },
      );
    }

    const detail =
      changedFields.length > 0
        ? `Memperbarui ${changedFields.join(', ')} pada tugas "${updatedRow.judul}" (v${updatedRow.version}).`
        : `Menyimpan pembaruan pada tugas "${updatedRow.judul}" (v${updatedRow.version}).`;

    const act = await logActivity({
      projectId: existing.projectId,
      taskId,
      userId: req.user!.id,
      aksi: 'task.updated',
      detail,
    });

    const enriched = await fetchEnrichedTask(taskId);
    eventHub.broadcast(existing.projectId, 'task:updated', { task: enriched, activity: act });
    res.json({ task: enriched });
  } catch (err) {
    sendError(res, err);
  }
});

// PATCH /api/tasks/:id/move
tasksRouter.patch('/tasks/:id/move', async (req: AuthedRequest, res) => {
  try {
    const taskId = req.params['id'] || '';
    const { task: existing } = await getTaskWithRole(taskId, req.user!.id, 'editTask');

    const parsed = moveTaskSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(
        400,
        'BAD_REQUEST',
        parsed.error.issues[0]?.message || 'Data pemindahan tugas tidak valid.',
      );
    }

    const { columnId: targetColId, position: requestedPos, version } = parsed.data;

    if (version !== undefined && version !== existing.version) {
      const latestTask = await fetchEnrichedTask(taskId);
      throw new AppError(
        409,
        'CONFLICT',
        'Posisi atau isi tugas sudah berubah di pengguna lain. Silakan sinkronkan ulang.',
        { latestTask },
      );
    }

    const [targetCol] = await db
      .select()
      .from(columns)
      .where(and(eq(columns.id, targetColId), eq(columns.projectId, existing.projectId)))
      .limit(1);

    if (!targetCol) {
      throw new AppError(400, 'BAD_REQUEST', 'Kolom tujuan tidak ditemukan pada proyek ini.');
    }

    const [sourceCol] = await db
      .select()
      .from(columns)
      .where(eq(columns.id, existing.columnId))
      .limit(1);

    const movedChanges = await db.transaction(async (tx) => {
      const destTasks = await tx
        .select({ id: tasks.id, position: tasks.position })
        .from(tasks)
        .where(eq(tasks.columnId, targetColId))
        .orderBy(asc(tasks.position), asc(tasks.createdAt));

      const filteredDest = destTasks.filter((t) => t.id !== taskId);
      const insertIndex = Math.max(0, Math.min(requestedPos, filteredDest.length));
      filteredDest.splice(insertIndex, 0, { id: taskId, position: insertIndex });

      // Update source column if moved across columns
      const updates: Array<{ id: string; columnId: string; position: number }> = [];
      if (existing.columnId !== targetColId) {
        const srcTasks = await tx
          .select({ id: tasks.id, position: tasks.position })
          .from(tasks)
          .where(eq(tasks.columnId, existing.columnId))
          .orderBy(asc(tasks.position), asc(tasks.createdAt));

        const remainingSrc = srcTasks.filter((t) => t.id !== taskId);
        for (let i = 0; i < remainingSrc.length; i++) {
          if (remainingSrc[i].position !== i) {
            await tx.update(tasks).set({ position: i }).where(eq(tasks.id, remainingSrc[i].id));
          }
          updates.push({ id: remainingSrc[i].id, columnId: existing.columnId, position: i });
        }
      }

      for (let i = 0; i < filteredDest.length; i++) {
        const item = filteredDest[i];
        if (item.id === taskId) {
          await tx
            .update(tasks)
            .set({
              columnId: targetColId,
              position: i,
              version: sql`${tasks.version} + 1`,
              updatedAt: new Date(),
            })
            .where(eq(tasks.id, taskId));
        } else if (item.position !== i) {
          await tx.update(tasks).set({ position: i }).where(eq(tasks.id, item.id));
        }
        updates.push({ id: item.id, columnId: targetColId, position: i });
      }

      return updates;
    });

    const movedLabel =
      sourceCol && sourceCol.id !== targetCol.id
        ? `Memindahkan "${existing.judul}" dari ${sourceCol.nama} ke ${targetCol.nama}.`
        : `Mengurutkan ulang "${existing.judul}" di kolom ${targetCol.nama}.`;

    const act = await logActivity({
      projectId: existing.projectId,
      taskId,
      userId: req.user!.id,
      aksi: 'task.moved',
      detail: movedLabel,
    });

    const enriched = await fetchEnrichedTask(taskId);
    eventHub.broadcast(existing.projectId, 'task:moved', {
      task: enriched,
      positions: movedChanges,
      activity: act,
    });

    res.json({ task: enriched, positions: movedChanges });
  } catch (err) {
    sendError(res, err);
  }
});

// DELETE /api/tasks/:id
tasksRouter.delete('/tasks/:id', async (req: AuthedRequest, res) => {
  try {
    const taskId = req.params['id'] || '';
    const { task: existing } = await getTaskWithRole(taskId, req.user!.id, 'editTask');

    // Clean up attachment files after deleting DB rows
    const attachRows = await db
      .select({ storageKey: attachments.storageKey })
      .from(attachments)
      .where(eq(attachments.taskId, taskId));

    await db.transaction(async (tx) => {
      await tx.delete(tasks).where(eq(tasks.id, taskId));
      const remaining = await tx
        .select({ id: tasks.id, position: tasks.position })
        .from(tasks)
        .where(eq(tasks.columnId, existing.columnId))
        .orderBy(asc(tasks.position), asc(tasks.createdAt));
      for (let i = 0; i < remaining.length; i++) {
        if (remaining[i].position !== i) {
          await tx.update(tasks).set({ position: i }).where(eq(tasks.id, remaining[i].id));
        }
      }
    });

    for (const a of attachRows) {
      try {
        const fullPath = safeResolveUploadPath(UPLOAD_BASE_DIR, a.storageKey);
        await fs.unlink(fullPath);
      } catch {
        // Ignore missing file on disk
      }
    }

    const act = await logActivity({
      projectId: existing.projectId,
      taskId: null,
      userId: req.user!.id,
      aksi: 'task.deleted',
      detail: `Menghapus tugas "${existing.judul}".`,
    });

    eventHub.broadcast(existing.projectId, 'task:deleted', {
      taskId,
      columnId: existing.columnId,
      activity: act,
    });

    res.json({ ok: true, id: taskId });
  } catch (err) {
    sendError(res, err);
  }
});

// POST /api/tasks/:id/comments
tasksRouter.post('/tasks/:id/comments', async (req: AuthedRequest, res) => {
  try {
    const taskId = req.params['id'] || '';
    const { task: existing } = await getTaskWithRole(taskId, req.user!.id, 'commentAttach');

    const parsed = createCommentSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(
        400,
        'BAD_REQUEST',
        parsed.error.issues[0]?.message || 'Isi komentar tidak valid.',
      );
    }

    const [created] = await db
      .insert(comments)
      .values({
        taskId,
        userId: req.user!.id,
        isi: parsed.data.isi,
      })
      .returning();

    const payload = {
      id: created.id,
      isi: created.isi,
      createdAt: created.createdAt,
      userId: req.user!.id,
      userNama: req.user!.nama,
      userAvatarUrl: req.user!.avatarUrl,
    };

    const act = await logActivity({
      projectId: existing.projectId,
      taskId,
      userId: req.user!.id,
      aksi: 'comment.created',
      detail: `Menambahkan komentar pada tugas "${existing.judul}".`,
    });

    eventHub.broadcast(existing.projectId, 'comment:created', {
      taskId,
      comment: payload,
      activity: act,
    });

    res.status(201).json({ comment: payload });
  } catch (err) {
    sendError(res, err);
  }
});

// POST /api/tasks/:id/attachments (Magic byte validation, 5MB limit, private storage)
tasksRouter.post(
  '/tasks/:id/attachments',
  (req: AuthedRequest, res, next) => {
    upload.single('file')(req, res, (err: unknown) => {
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          sendError(
            res,
            new AppError(400, 'PAYLOAD_TOO_LARGE', 'Ukuran lampiran maksimal 5 MB.'),
          );
          return;
        }
        sendError(res, new AppError(400, 'BAD_REQUEST', `Gagal mengunggah file: ${err.message}`));
        return;
      }
      if (err) {
        sendError(res, err);
        return;
      }
      next();
    });
  },
  async (req: AuthedRequest, res) => {
    try {
      const taskId = req.params['id'] || '';
      const { task: existing } = await getTaskWithRole(taskId, req.user!.id, 'commentAttach');

      const file = req.file;
      if (!file || !file.buffer || file.buffer.length === 0) {
        throw new AppError(400, 'BAD_REQUEST', 'File lampiran wajib dipilih.');
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        throw new AppError(400, 'PAYLOAD_TOO_LARGE', 'Ukuran lampiran maksimal 5 MB.');
      }

      // Inspect ACTUAL file bytes, NOT extension or Content-Type header
      const detected = detectMagicFileType(file.buffer);
      if (!detected) {
        throw new AppError(
          400,
          'UNSUPPORTED_MEDIA_TYPE',
          'Format file tidak valid. Hanya isi file JPG, PNG, atau PDF asli yang diizinkan.',
        );
      }

      await ensureUploadDir();
      const storageKey = `${crypto.randomUUID()}${detected.ext}`;
      const targetPath = safeResolveUploadPath(UPLOAD_BASE_DIR, storageKey);
      await fs.writeFile(targetPath, file.buffer, { flag: 'wx' });

      const safeDisplayName = sanitizeOriginalFilename(file.originalname);

      const [created] = await db
        .insert(attachments)
        .values({
          taskId,
          uploadedById: req.user!.id,
          namaFile: safeDisplayName,
          mime: detected.mime,
          ukuran: file.size,
          storageKey,
        })
        .returning({
          id: attachments.id,
          namaFile: attachments.namaFile,
          mime: attachments.mime,
          ukuran: attachments.ukuran,
          createdAt: attachments.createdAt,
        });

      const payload = {
        ...created,
        uploadedByNama: req.user!.nama,
      };

      const act = await logActivity({
        projectId: existing.projectId,
        taskId,
        userId: req.user!.id,
        aksi: 'attachment.created',
        detail: `Mengunggah lampiran "${safeDisplayName}" pada tugas "${existing.judul}".`,
      });

      eventHub.broadcast(existing.projectId, 'attachment:created', {
        taskId,
        attachment: payload,
        activity: act,
      });

      res.status(201).json({ attachment: payload });
    } catch (err) {
      sendError(res, err);
    }
  },
);

// GET /api/attachments/:attachmentId (Strictly project-member only; non-members get 404)
tasksRouter.get('/attachments/:attachmentId', async (req: AuthedRequest, res) => {
  try {
    const attachmentId = req.params['attachmentId'] || '';
    if (!isUuid(attachmentId)) {
      throw new AppError(404, 'NOT_FOUND', 'Lampiran tidak ditemukan.');
    }

    const rows = await db
      .select({
        attachment: attachments,
        projectId: tasks.projectId,
        role: memberships.role,
      })
      .from(attachments)
      .innerJoin(tasks, eq(attachments.taskId, tasks.id))
      .leftJoin(
        memberships,
        and(eq(memberships.projectId, tasks.projectId), eq(memberships.userId, req.user!.id)),
      )
      .where(eq(attachments.id, attachmentId))
      .limit(1);

    const row = rows[0];
    if (!row || !row.role) {
      throw new AppError(404, 'NOT_FOUND', 'Lampiran tidak ditemukan.');
    }

    const filePath = safeResolveUploadPath(UPLOAD_BASE_DIR, row.attachment.storageKey);
    const data = await fs.readFile(filePath).catch(() => null);
    if (!data) {
      throw new AppError(404, 'NOT_FOUND', 'File lampiran tidak tersedia di penyimpanan.');
    }

    res.setHeader('Content-Type', row.attachment.mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${row.attachment.namaFile.replace(/"/g, '')}"`,
    );
    res.send(data);
  } catch (err) {
    sendError(res, err);
  }
});

// DELETE /api/attachments/:attachmentId
tasksRouter.delete('/attachments/:attachmentId', async (req: AuthedRequest, res) => {
  try {
    const attachmentId = req.params['attachmentId'] || '';
    if (!isUuid(attachmentId)) {
      throw new AppError(404, 'NOT_FOUND', 'Lampiran tidak ditemukan.');
    }

    const rows = await db
      .select({
        attachment: attachments,
        taskJudul: tasks.judul,
        projectId: tasks.projectId,
        role: memberships.role,
      })
      .from(attachments)
      .innerJoin(tasks, eq(attachments.taskId, tasks.id))
      .leftJoin(
        memberships,
        and(eq(memberships.projectId, tasks.projectId), eq(memberships.userId, req.user!.id)),
      )
      .where(eq(attachments.id, attachmentId))
      .limit(1);

    const row = rows[0];
    if (!row || !row.role) {
      throw new AppError(404, 'NOT_FOUND', 'Lampiran tidak ditemukan.');
    }
    if (row.role === 'VIEWER') {
      throw new AppError(403, 'FORBIDDEN', 'Viewer tidak dapat menghapus lampiran.');
    }

    await db.delete(attachments).where(eq(attachments.id, attachmentId));
    try {
      const fullPath = safeResolveUploadPath(UPLOAD_BASE_DIR, row.attachment.storageKey);
      await fs.unlink(fullPath);
    } catch {
      // ignore missing file
    }

    const act = await logActivity({
      projectId: row.projectId,
      taskId: row.attachment.taskId,
      userId: req.user!.id,
      aksi: 'attachment.deleted',
      detail: `Menghapus lampiran "${row.attachment.namaFile}" dari tugas "${row.taskJudul}".`,
    });

    eventHub.broadcast(row.projectId, 'attachment:deleted', {
      taskId: row.attachment.taskId,
      attachmentId,
      activity: act,
    });

    res.json({ ok: true, id: attachmentId });
  } catch (err) {
    sendError(res, err);
  }
});
