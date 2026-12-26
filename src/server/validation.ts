import { z } from 'zod';

export const registerSchema = z.object({
  nama: z.string().trim().min(2, 'Nama minimal 2 karakter').max(100, 'Nama maksimal 100 karakter'),
  email: z.string().trim().email('Format email tidak valid').max(160).toLowerCase(),
  password: z
    .string()
    .min(8, 'Kata sandi minimal 8 karakter')
    .max(128, 'Kata sandi maksimal 128 karakter'),
});

export const loginSchema = z.object({
  email: z.string().trim().email('Format email tidak valid').max(160).toLowerCase(),
  password: z.string().min(1, 'Kata sandi wajib diisi').max(128),
});

export const createProjectSchema = z.object({
  nama: z
    .string()
    .trim()
    .min(2, 'Nama proyek minimal 2 karakter')
    .max(120, 'Nama proyek maksimal 120 karakter'),
  deskripsi: z.string().trim().max(1000, 'Deskripsi maksimal 1000 karakter').optional().default(''),
});

export const updateProjectSchema = z.object({
  nama: z
    .string()
    .trim()
    .min(2, 'Nama proyek minimal 2 karakter')
    .max(120, 'Nama proyek maksimal 120 karakter')
    .optional(),
  deskripsi: z.string().trim().max(1000, 'Deskripsi maksimal 1000 karakter').optional(),
  archived: z.boolean().optional(),
});

export const roleSchema = z.enum(['OWNER', 'MEMBER', 'VIEWER']);
export const prioritySchema = z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']);

export const addMemberSchema = z.object({
  email: z.string().trim().email('Format email tidak valid').max(160).toLowerCase(),
  role: roleSchema,
});

export const updateMemberSchema = z.object({
  userId: z.string().uuid('ID pengguna tidak valid'),
  role: roleSchema,
});

export const createColumnSchema = z.object({
  nama: z
    .string()
    .trim()
    .min(1, 'Nama kolom wajib diisi')
    .max(60, 'Nama kolom maksimal 60 karakter'),
});

export const updateColumnSchema = z.object({
  columnId: z.string().uuid('ID kolom tidak valid'),
  nama: z
    .string()
    .trim()
    .min(1, 'Nama kolom wajib diisi')
    .max(60, 'Nama kolom maksimal 60 karakter')
    .optional(),
  position: z.number().int().min(0).optional(),
});

export const createLabelSchema = z.object({
  nama: z
    .string()
    .trim()
    .min(1, 'Nama label wajib diisi')
    .max(40, 'Nama label maksimal 40 karakter'),
  warna: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Warna harus format hex (#RRGGBB)'),
});

const dueDateSchema = z
  .string()
  .refine(
    (val) => /^\d{4}-\d{2}-\d{2}$/.test(val) || !Number.isNaN(Date.parse(val)),
    'Format tanggal tenggat tidak valid',
  )
  .nullable()
  .optional();

export const createTaskSchema = z.object({
  columnId: z.string().uuid('ID kolom tidak valid'),
  judul: z
    .string()
    .trim()
    .min(1, 'Judul tugas wajib diisi')
    .max(120, 'Judul tugas maksimal 120 karakter'),
  deskripsi: z.string().max(4000, 'Deskripsi maksimal 4000 karakter').optional().default(''),
  assigneeId: z.string().uuid('Penanggung jawab tidak valid').nullable().optional(),
  priority: prioritySchema.optional().default('MEDIUM'),
  dueDate: dueDateSchema,
  labelIds: z.array(z.string().uuid()).max(20).optional().default([]),
});

export const updateTaskSchema = z.object({
  version: z.number().int().min(1, 'Nomor versi tugas wajib disertakan'),
  judul: z
    .string()
    .trim()
    .min(1, 'Judul tugas wajib diisi')
    .max(120, 'Judul tugas maksimal 120 karakter')
    .optional(),
  deskripsi: z.string().max(4000, 'Deskripsi maksimal 4000 karakter').optional(),
  assigneeId: z.string().uuid('Penanggung jawab tidak valid').nullable().optional(),
  priority: prioritySchema.optional(),
  dueDate: dueDateSchema,
  labelIds: z.array(z.string().uuid()).max(20).optional(),
});

export const moveTaskSchema = z.object({
  columnId: z.string().uuid('ID kolom tujuan tidak valid'),
  position: z.number().int().min(0, 'Posisi minimal 0'),
  version: z.number().int().min(1).optional(),
});

export const createCommentSchema = z.object({
  isi: z
    .string()
    .trim()
    .min(1, 'Isi komentar tidak boleh kosong')
    .max(2000, 'Komentar maksimal 2000 karakter'),
});

export function parseDueDate(value: string | null | undefined): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return new Date(`${value}T23:59:59.000Z`);
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}
