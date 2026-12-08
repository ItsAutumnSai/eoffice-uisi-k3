// Applies db/migrations in order and records them in schema_migrations. A migration is a
// .sql file, or a .ts file exporting up(conn) for changes SQL cannot make on its own.
//   node scripts/migrate.ts          apply pending migrations
//   node scripts/migrate.ts --fresh  DROP ALL TABLES first (development/testing only)
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import mysql, { type RowDataPacket } from 'mysql2/promise';
import { config } from '@eoffice/shared/config.ts';

const MIGRATIONS_DIR = path.resolve(import.meta.dirname, '../db/migrations');

export async function migrate({ fresh = false, log = console.log }: { fresh?: boolean; log?: (msg: string) => void } = {}): Promise<void> {
  const conn = await mysql.createConnection({ ...config.db, multipleStatements: true });
  try {
    if (fresh) {
      const [tables] = await conn.query<RowDataPacket[]>(
        `SELECT table_name AS name FROM information_schema.tables WHERE table_schema = ?`,
        [config.db.database],
      );
      await conn.query('SET FOREIGN_KEY_CHECKS = 0');
      for (const { name } of tables) await conn.query(`DROP TABLE \`${name}\``);
      await conn.query('SET FOREIGN_KEY_CHECKS = 1');
      log(`Dropped ${tables.length} table(s) from ${config.db.database}`);
    }

    await conn.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name VARCHAR(255) NOT NULL PRIMARY KEY,
      applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`);
    const [applied] = await conn.query<RowDataPacket[]>('SELECT name FROM schema_migrations');
    const done = new Set(applied.map((r) => r.name));

    const files = (await readdir(MIGRATIONS_DIR)).filter((f) => /\.(sql|ts)$/.test(f)).sort();
    for (const file of files) {
      if (done.has(file)) continue;
      // MySQL DDL auto-commits, so a failed migration must be fixed by hand.
      const full = path.join(MIGRATIONS_DIR, file);
      if (file.endsWith('.ts')) {
        const { up } = await import(pathToFileURL(full).href) as { up: (conn: mysql.Connection) => Promise<void> };
        await up(conn);
      } else {
        await conn.query(await readFile(full, 'utf8'));
      }
      await conn.query('INSERT INTO schema_migrations (name) VALUES (?)', [file]);
      log(`Applied ${file}`);
    }
  } finally {
    await conn.end();
  }
}

if (import.meta.main) {
  await migrate({ fresh: process.argv.includes('--fresh') });
}
