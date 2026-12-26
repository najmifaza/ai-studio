import { test, expect } from '@playwright/test';

test('alur lengkap: daftar, buat proyek, buat tugas, pindahkan dan bertahan setelah reload', async ({
  page,
}) => {
  const uniqueEmail = `uji.${Date.now()}@tugastim.id`;
  await page.goto('/');

  // Daftar akun baru
  await page.getByRole('tab', { name: 'Daftar' }).click();
  await page.getByLabel('Nama lengkap').fill('Penguji Otomatis');
  await page.getByLabel('Email').fill(uniqueEmail);
  await page.getByLabel('Kata sandi').fill('KataSandiAman123!');
  await page.getByRole('button', { name: 'Buat Akun' }).click();

  await expect(page.getByRole('heading', { name: 'Proyek Tim' })).toBeVisible();

  // Buat proyek baru
  await page.getByRole('button', { name: 'Proyek baru' }).click();
  const projectName = `Proyek E2E ${Date.now()}`;
  await page.getByLabel('Nama proyek').fill(projectName);
  await page.getByLabel('Deskripsi singkat').fill('Pengujian end-to-end otomatis');
  await page.getByRole('button', { name: 'Buat Proyek' }).click();

  await expect(page.getByText(projectName)).toBeVisible();

  // Buat tugas di kolom Todo
  const taskTitle = 'Verifikasi persistensi urutan kanban';
  await page.getByRole('button', { name: 'Tugas baru' }).click();
  await page.getByLabel('Judul tugas (wajib, maks. 120 karakter)').fill(taskTitle);
  await page.getByRole('button', { name: 'Buat Tugas' }).click();

  await expect(page.getByText(taskTitle)).toBeVisible();

  // Pindahkan tugas ke kolom kanan (Dikerjakan) memakai kontrol keyboard/aksesibilitas
  await page.getByRole('button', { name: `Pindahkan "${taskTitle}" ke kolom kanan` }).click();

  const doingColumn = page.locator('section[aria-label^="Kolom Dikerjakan"]');
  await expect(doingColumn.getByText(taskTitle)).toBeVisible();

  // Reload halaman dan pastikan tugas tetap berada di kolom Dikerjakan
  await page.reload();
  await page.getByText(projectName).first().click();
  await expect(page.locator('section[aria-label^="Kolom Dikerjakan"]').getByText(taskTitle)).toBeVisible();
});
