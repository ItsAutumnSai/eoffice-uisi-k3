// Dummy reference data for development: divisions, users and the archive-code catalog.
// Every dummy user has the password "password123".
import bcrypt from 'bcryptjs';
import mysql, { type RowDataPacket } from 'mysql2/promise';
import { config } from '@eoffice/shared/config.ts';

export const DUMMY_PASSWORD = 'password123';

const divisions = [
  { code: 'KI', name: 'Kantor Internasional' },
  { code: 'KEU', name: 'Keuangan' },
  { code: 'SDM', name: 'Sumber Daya Manusia' },
];

// FR-05 dummy archive-code catalog. "Memo Internal" is deliberately left without
// a code to exercise the "Kode arsip kategori belum terdaftar" error.
const categories = [
  { name: 'Surat Undangan', archive_code: 'UND' },
  { name: 'Surat Keputusan', archive_code: 'SK' },
  { name: 'Surat Tugas', archive_code: 'ST' },
  { name: 'Nota Dinas', archive_code: 'ND' },
  { name: 'Memo Internal', archive_code: null },
];

export async function seed({ log = console.log }: { log?: (msg: string) => void } = {}): Promise<void> {
  const conn = await mysql.createConnection(config.db);
  try {
    const hash = await bcrypt.hash(DUMMY_PASSWORD, 10);
    for (const d of divisions) {
      await conn.query(
        `INSERT INTO divisions (code, name) VALUES (?, ?) ON DUPLICATE KEY UPDATE name = VALUES(name)`,
        [d.code, d.name],
      );
      const [[{ id }]] = await conn.query<RowDataPacket[]>('SELECT id FROM divisions WHERE code = ?', [d.code]);
      const slug = d.code.toLowerCase();
      for (const [role, label] of [['HEAD', 'Kepala'], ['STAFF', 'Staf'], ['STAFF', 'Staf 2']]) {
        const email = `${slug}.${label.toLowerCase().replace(' ', '')}@uisi.test`;
        await conn.query(
          `INSERT INTO users (division_id, name, email, password_hash, role)
           VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE email = email`,
          [id, `${label} ${d.name}`, email, hash, role],
        );
      }
    }
    // Dummy admin for the admin page (manages users and divisions), placed in KI.
    await conn.query(
      `INSERT INTO users (division_id, name, email, password_hash, role, is_admin)
       SELECT id, 'Admin E-Office', 'admin@uisi.test', ?, 'STAFF', TRUE FROM divisions WHERE code = 'KI'
       ON DUPLICATE KEY UPDATE is_admin = TRUE`,
      [hash],
    );
    // Dummy Kepala Kemahasiswaan: reads approved letters of every division.
    await conn.query(
      `INSERT INTO users (division_id, name, email, password_hash, role)
       SELECT id, 'Kepala Kemahasiswaan', 'kemahasiswaan@uisi.test', ?, 'STUDENT_AFFAIRS_HEAD' FROM divisions WHERE code = 'SDM'
       ON DUPLICATE KEY UPDATE role = 'STUDENT_AFFAIRS_HEAD'`,
      [hash],
    );
    for (const c of categories) {
      await conn.query(
        `INSERT INTO document_categories (name, archive_code) VALUES (?, ?)
         ON DUPLICATE KEY UPDATE archive_code = VALUES(archive_code)`,
        [c.name, c.archive_code],
      );
    }
    log(`Seeded ${divisions.length} divisions, ${divisions.length * 3 + 2} users, ${categories.length} categories`);
  } finally {
    await conn.end();
  }
}

if (import.meta.main) {
  await seed();
}
