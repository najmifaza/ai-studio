import 'dotenv/config';
import { ensureSeedData } from '../server/seedData.ts';

async function main() {
  const result = await ensureSeedData();
  if (result.seeded) {
    console.log('Seed selesai: 3 akun demo dan 2 proyek contoh berhasil dibuat.');
  } else {
    console.log('Seed dilewati: data pengguna sudah tersedia.');
  }
  process.exit(0);
}

main().catch((err) => {
  console.error('Seed gagal:', err);
  process.exit(1);
});
