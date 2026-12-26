# TugasTim

Aplikasi web manajemen tugas tim bergaya papan kanban fullstack (**React + Vite + Express + TypeScript + PostgreSQL + Drizzle ORM**) dengan autentikasi email/kata sandi berbasis cookie `httpOnly`, hak akses per proyek (Owner, Member, Viewer), pembaruan realtime via Server-Sent Events (SSE), deteksi konflik versi (`409`), unggah lampiran tervalidasi *magic bytes*, serta dasbor proyek.

## Catatan Arsitektur

- Lingkungan AI Studio berjalan dengan **React + Vite + Express + Cloud SQL PostgreSQL (Drizzle ORM)** (bukan Next.js + Prisma), sementara seluruh kontrak API, aturan hak akses, model data, dan rubrik F1–F7 dipertahankan lengkap.
- Seluruh format error seragam: `{ "error": { "code": "...", "message": "..." } }` dengan status HTTP `400`, `401`, `403`, `404`, `409`, dan `429`.

## Fitur Utama (F1–F7)

- **F1 Autentikasi**: Daftar, masuk, keluar menggunakan email & kata sandi (min. 8 karakter) yang di-hash dengan `scrypt` + salt unik, sesi cookie `httpOnly`, penolakan email ganda (`409`), dan pembatasan 5 kali gagal login dalam 1 menit (`429` dengan header `Retry-After`).
- **F2 Proyek & Anggota**: Buat, ubah, arsipkan/pulihkan, hapus proyek. Pembuat otomatis menjadi Owner. Non-anggota selalu menerima `404`. Owner terakhir tidak dapat dikeluarkan atau diturunkan perannya (`409`).
- **F3 Papan Kanban**: Kolom bawaan `Todo`, `Dikerjakan`, `Review`, `Selesai`; bisa ditambah, diganti nama, dan dihapus (jika kosong). Mendukung drag-and-drop dan pemindahan penuh lewat keyboard dengan posisi dinormalisasi di transaksi database.
- **F4 Tugas**: Judul (maks. 120 karakter), deskripsi, penanggung jawab, prioritas, label warna kustom, tenggat waktu (penanda lewat tenggat), pencarian, serta filter gabungan.
- **F5 Komentar, Lampiran & Riwayat**: Diskusi komentar per tugas, unggah lampiran JPG/PNG/PDF maks. 5 MB dengan pengecekan *magic bytes* (`FF D8 FF`, `89 50 4E 47`, `%PDF-`) — bukan hanya ekstensi — disimpan di luar folder publik dan hanya bisa diunduh oleh anggota proyek. Log aktivitas merekam perubahan penting.
- **F6 Realtime & Konflik Edit**: Stream SSE per proyek (`GET /api/projects/:id/events`) mendorong pembaruan instan antar pengguna. Setiap tugas memiliki nomor `version`; edit dengan versi usang ditolak (`409`) sambil menampilkan perbandingan isi terbaru server tanpa menghapus ketikan draf pengguna.
- **F7 Dasbor Proyek**: Statistik total, selesai, lewat tenggat, belum ditugaskan, distribusi per kolom & prioritas, beban kerja per anggota, serta daftar tugas terlambat.

## Akun Contoh (Seed)

Tiga akun berbeda peran dibuat otomatis saat seed dijalankan:

| Peran | Nama | Email | Kata Sandi Demo |
| :--- | :--- | :--- | :--- |
| Owner | Nadia Pratama | `nadia@tugastim.id` | `TugasTim2026!` (atau `DEMO_USER_PASSWORD`) |
| Member | Bima Santoso | `bima@tugastim.id` | `TugasTim2026!` |
| Viewer | Citra Dewi | `citra@tugastim.id` | `TugasTim2026!` |

Proyek kedua (*Operasional Infrastruktur Internal*) sengaja hanya beranggotakan Nadia & Bima sehingga akses dari akun Citra (Viewer) langsung mengembalikan `404`.

## Menjalankan dengan Docker Compose

1. Salin `.env.example` menjadi `.env` dan sesuaikan nilainya jika diperlukan.
2. Jalankan:
   ```bash
   docker compose up --build
   ```
3. Buka `http://localhost:3000`. Migrasi skema dan data contoh dijalankan otomatis saat kontainer dimulai.

## Menjalankan di Lingkungan Lokal (Tanpa Docker)

```bash
npm install
cp .env.example .env
# Pastikan PostgreSQL berjalan dan variabel SQL_* terisi
npx drizzle-kit push --config=src/db/drizzle.config.ts --force
npm run db:seed
npm run dev
```

Untuk HTTP lokal (`http://localhost:3000`), atur `COOKIE_SECURE=false` dan `COOKIE_SAMESITE=lax` di `.env`. Pada deployment HTTPS (seperti Cloud Run / AI Studio iframe), biarkan `COOKIE_SECURE=true` dan `COOKIE_SAMESITE=none`.

## Pengujian

- **Unit test (Vitest)** — aturan hak akses RBAC, proteksi Owner terakhir, konflik versi, rate-limit login, hash `scrypt`, validasi *magic bytes*, path traversal, dan CSRF:
  ```bash
  npm test
  ```
- **End-to-end (Playwright)** — daftar, buat proyek, buat tugas, pindahkan ke kolom kanan, reload memastikan urutan tetap sama:
  ```bash
  npx playwright install
  npx playwright test
  ```
- **Type-check & build**:
  ```bash
  npm run lint && npm run build
  ```

## Keamanan & Aksesibilitas

- Query PostgreSQL sepenuhnya berparameter melalui Drizzle ORM (perlindungan SQL injection).
- Output UI memakai text binding React tanpa `dangerouslySetInnerHTML` (perlindungan XSS).
- Validasi header `Origin` pada mutasi ber-cookie untuk pencegahan CSRF.
- Path file lampiran dinormalisasi ketat di dalam `UPLOAD_DIR` di luar folder statis.
- Seluruh aksi (termasuk memindahkan tugas antar kolom dan mengurutkan ulang) dapat dioperasikan menggunakan keyboard, responsif mulai lebar `360px`, serta mendukung mode terang (default) dan mode gelap.
