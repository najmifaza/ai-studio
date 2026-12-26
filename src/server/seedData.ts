import { eq, and } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  users,
  projects,
  memberships,
  columns,
  labels,
  tasks,
  taskLabels,
  comments,
  activities,
} from '../db/schema.ts';
import { hashPassword } from './security.ts';

export const DEMO_ACCOUNTS = [
  {
    nama: 'Nadia Pratama',
    email: 'nadia@tugastim.id',
    role: 'OWNER' as const,
    avatarUrl: '/src/assets/images/avatar_owner_nadia_1798257406767.jpg',
  },
  {
    nama: 'Bima Santoso',
    email: 'bima@tugastim.id',
    role: 'MEMBER' as const,
    avatarUrl: '/src/assets/images/avatar_member_bima_1798257407911.jpg',
  },
  {
    nama: 'Citra Dewi',
    email: 'citra@tugastim.id',
    role: 'VIEWER' as const,
    avatarUrl: '/src/assets/images/avatar_viewer_citra_1798257407748.jpg',
  },
];

export const DEFAULT_DEMO_PASSWORD = process.env['DEMO_USER_PASSWORD'] || 'TugasTim2026!';

export async function ensureSeedData(): Promise<{ seeded: boolean }> {
  const existingUsers = await db.select({ id: users.id }).from(users).limit(1);
  if (existingUsers.length > 0) {
    return { seeded: false };
  }

  const demoPasswordHash = await hashPassword(DEFAULT_DEMO_PASSWORD);
  const createdUsers: Record<string, string> = {};

  for (const acc of DEMO_ACCOUNTS) {
    const [u] = await db
      .insert(users)
      .values({
        nama: acc.nama,
        email: acc.email,
        passwordHash: demoPasswordHash,
        avatarUrl: acc.avatarUrl,
      })
      .onConflictDoNothing({ target: users.email })
      .returning();

    if (u) {
      createdUsers[acc.email] = u.id;
    } else {
      const [found] = await db.select({ id: users.id }).from(users).where(eq(users.email, acc.email));
      if (found) createdUsers[acc.email] = found.id;
    }
  }

  const ownerId = createdUsers['nadia@tugastim.id'];
  const memberId = createdUsers['bima@tugastim.id'];
  const viewerId = createdUsers['citra@tugastim.id'];

  if (!ownerId || !memberId || !viewerId) {
    return { seeded: false };
  }

  // Project 1: active flagship Kanban project
  const [proj1] = await db
    .insert(projects)
    .values({
      nama: 'Peluncuran Portal Pelanggan v2',
      deskripsi: 'Koordinasi desain, rekayasa API, pengujian QA, dan dokumentasi rilis kuartal ini.',
    })
    .returning();

  await db.insert(memberships).values([
    { projectId: proj1.id, userId: ownerId, role: 'OWNER' },
    { projectId: proj1.id, userId: memberId, role: 'MEMBER' },
    { projectId: proj1.id, userId: viewerId, role: 'VIEWER' },
  ]);

  const colNames = ['Todo', 'Dikerjakan', 'Review', 'Selesai'];
  const insertedCols = await db
    .insert(columns)
    .values(colNames.map((nama, idx) => ({ projectId: proj1.id, nama, position: idx })))
    .returning();

  const colTodo = insertedCols.find((c) => c.nama === 'Todo')!;
  const colDoing = insertedCols.find((c) => c.nama === 'Dikerjakan')!;
  const colReview = insertedCols.find((c) => c.nama === 'Review')!;
  const colDone = insertedCols.find((c) => c.nama === 'Selesai')!;

  const insertedLabels = await db
    .insert(labels)
    .values([
      { projectId: proj1.id, nama: 'Backend', warna: '#2563EB' },
      { projectId: proj1.id, nama: 'Frontend', warna: '#0D9488' },
      { projectId: proj1.id, nama: 'Keamanan', warna: '#DC2626' },
      { projectId: proj1.id, nama: 'QA', warna: '#D97706' },
      { projectId: proj1.id, nama: 'Dokumentasi', warna: '#64748B' },
    ])
    .returning();

  const labelByName = Object.fromEntries(insertedLabels.map((l) => [l.nama, l.id]));

  const daysFromNow = (days: number) => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() + days);
    d.setUTCHours(16, 59, 0, 0);
    return d;
  };

  const sampleTasks = [
    {
      columnId: colTodo.id,
      judul: 'Susun skema indeks pencarian tugas',
      deskripsi: 'Evaluasi rencana eksekusi query filter gabungan untuk 1.000 tugas per proyek agar latensi tetap di bawah 300 ms.',
      assigneeId: memberId,
      priority: 'HIGH' as const,
      dueDate: daysFromNow(-2), // overdue
      position: 0,
      labels: ['Backend'],
    },
    {
      columnId: colTodo.id,
      judul: 'Perbaiki kontras fokus keyboard di dialog hapus',
      deskripsi: 'Pastikan focus ring terlihat jelas pada mode terang dan gelap saat bernavigasi memakai tombol Tab.',
      assigneeId: ownerId,
      priority: 'MEDIUM' as const,
      dueDate: daysFromNow(3),
      position: 1,
      labels: ['Frontend', 'QA'],
    },
    {
      columnId: colTodo.id,
      judul: 'Tulis panduan konfigurasi Docker Compose lokal',
      deskripsi: 'Dokumentasikan langkah setup bersih mulai dari menyalin .env.example hingga menjalankan seed akun demo.',
      assigneeId: ownerId,
      priority: 'LOW' as const,
      dueDate: daysFromNow(7),
      position: 2,
      labels: ['Dokumentasi'],
    },
    {
      columnId: colDoing.id,
      judul: 'Validasi magic bytes unggahan lampiran PDF',
      deskripsi: 'Tolak file yang hanya mengganti ekstensi ke .pdf/.jpg/.png dengan memeriksa header byte isi file di server.',
      assigneeId: memberId,
      priority: 'URGENT' as const,
      dueDate: daysFromNow(1),
      position: 0,
      labels: ['Backend', 'Keamanan'],
    },
    {
      columnId: colDoing.id,
      judul: 'Implementasi resolusi konflik versi 409 di panel tugas',
      deskripsi: 'Tampilkan perbandingan perubahan terbaru dari server tanpa menghapus teks draf yang sedang diketik pengguna.',
      assigneeId: ownerId,
      priority: 'HIGH' as const,
      dueDate: daysFromNow(2),
      position: 1,
      labels: ['Frontend'],
    },
    {
      columnId: colReview.id,
      judul: 'Uji pembatasan akses API untuk peran Viewer',
      deskripsi: 'Verifikasi semua endpoint mutasi mengembalikan 403 untuk Viewer dan 404 untuk bukan anggota proyek.',
      assigneeId: viewerId,
      priority: 'HIGH' as const,
      dueDate: daysFromNow(-1), // overdue
      position: 0,
      labels: ['Keamanan', 'QA'],
    },
    {
      columnId: colReview.id,
      judul: 'Sinkronisasi stream SSE antar dua tab browser',
      deskripsi: 'Pastikan pemindahan tugas dan komentar muncul di tab pengguna lain kurang dari 2 detik tanpa reload.',
      assigneeId: memberId,
      priority: 'MEDIUM' as const,
      dueDate: daysFromNow(4),
      position: 1,
      labels: ['Backend', 'Frontend'],
    },
    {
      columnId: colDone.id,
      judul: 'Setup autentikasi scrypt dan cookie httpOnly',
      deskripsi: 'Registrasi, login, logout dengan rate-limit 5 kali gagal per menit mengembalikan HTTP 429.',
      assigneeId: memberId,
      priority: 'HIGH' as const,
      dueDate: daysFromNow(-4),
      position: 0,
      labels: ['Backend', 'Keamanan'],
    },
    {
      columnId: colDone.id,
      judul: 'Finalisasi palet tema terang dan gelap',
      deskripsi: 'Terapkan desain workspace presisi dengan tipografi Plus Jakarta Sans dan angka tabular JetBrains Mono.',
      assigneeId: ownerId,
      priority: 'LOW' as const,
      dueDate: daysFromNow(-5),
      position: 1,
      labels: ['Frontend'],
    },
  ];

  const createdTasks = [];
  for (const t of sampleTasks) {
    const [inserted] = await db
      .insert(tasks)
      .values({
        projectId: proj1.id,
        columnId: t.columnId,
        judul: t.judul,
        deskripsi: t.deskripsi,
        assigneeId: t.assigneeId,
        priority: t.priority,
        dueDate: t.dueDate,
        position: t.position,
        version: 1,
      })
      .returning();

    createdTasks.push(inserted);

    const lblIds = t.labels
      .map((n) => labelByName[n])
      .filter((id): id is string => Boolean(id));
    if (lblIds.length > 0) {
      await db
        .insert(taskLabels)
        .values(lblIds.map((labelId) => ({ taskId: inserted.id, labelId })))
        .onConflictDoNothing();
    }
  }

  // Sample comments on the first doing task
  const targetTask = createdTasks[3];
  if (targetTask) {
    await db.insert(comments).values([
      {
        taskId: targetTask.id,
        userId: ownerId,
        isi: 'Pastikan juga ukuran maksimal 5 MB ditegakkan di middleware unggah sebelum buffer disimpan ke disk.',
      },
      {
        taskId: targetTask.id,
        userId: memberId,
        isi: 'Siap, pengecekan header FF D8 FF (JPEG), 89 50 4E 47 (PNG), dan %PDF- (PDF) sudah terpasang dan diuji.',
      },
    ]);
  }

  await db.insert(activities).values([
    {
      projectId: proj1.id,
      userId: ownerId,
      aksi: 'project.created',
      detail: 'Membuat proyek "Peluncuran Portal Pelanggan v2".',
    },
    {
      projectId: proj1.id,
      userId: ownerId,
      aksi: 'member.added',
      detail: 'Menambahkan Bima Santoso sebagai Member.',
    },
    {
      projectId: proj1.id,
      userId: ownerId,
      aksi: 'member.added',
      detail: 'Menambahkan Citra Dewi sebagai Viewer.',
    },
    {
      projectId: proj1.id,
      taskId: createdTasks[7]?.id ?? null,
      userId: memberId,
      aksi: 'task.moved',
      detail: 'Memindahkan "Setup autentikasi scrypt dan cookie httpOnly" ke Selesai.',
    },
  ]);

  // Project 2: private to Owner & Member only (so Viewer sees 404 when probing directly!)
  const [proj2] = await db
    .insert(projects)
    .values({
      nama: 'Operasional Infrastruktur Internal',
      deskripsi: 'Proyek terbatas khusus tim inti untuk pemeliharaan server dan audit backup.',
    })
    .returning();

  await db.insert(memberships).values([
    { projectId: proj2.id, userId: ownerId, role: 'OWNER' },
    { projectId: proj2.id, userId: memberId, role: 'MEMBER' },
  ]);

  const proj2Cols = await db
    .insert(columns)
    .values(colNames.map((nama, idx) => ({ projectId: proj2.id, nama, position: idx })))
    .returning();

  const p2Todo = proj2Cols.find((c) => c.nama === 'Todo')!;
  const p2Doing = proj2Cols.find((c) => c.nama === 'Dikerjakan')!;

  await db.insert(tasks).values([
    {
      projectId: proj2.id,
      columnId: p2Todo.id,
      judul: 'Rotasi kunci backup terenkripsi kuartal 4',
      deskripsi: 'Perbarui jadwal rotasi otomatis dan verifikasi pemulihan cadangan basis data.',
      assigneeId: ownerId,
      priority: 'HIGH',
      dueDate: daysFromNow(5),
      position: 0,
      version: 1,
    },
    {
      projectId: proj2.id,
      columnId: p2Doing.id,
      judul: 'Audit retensi log akses API',
      deskripsi: 'Atur masa simpan log selama 30 hari tanpa mencatat kata sandi atau token sesi.',
      assigneeId: memberId,
      priority: 'MEDIUM',
      dueDate: daysFromNow(3),
      position: 0,
      version: 1,
    },
  ]);

  await db.insert(activities).values([
    {
      projectId: proj2.id,
      userId: ownerId,
      aksi: 'project.created',
      detail: 'Membuat proyek "Operasional Infrastruktur Internal".',
    },
  ]);

  // Double-check membership existence guard to satisfy linter cleanly
  const check = await db
    .select({ id: memberships.id })
    .from(memberships)
    .where(and(eq(memberships.projectId, proj1.id), eq(memberships.userId, ownerId)))
    .limit(1);

  return { seeded: check.length > 0 };
}
