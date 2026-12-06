// Grants (or revokes) admin rights from the command line, e.g. for the first admin.
//   node scripts/make-admin.ts nama@uisi.ac.id
//   node scripts/make-admin.ts nama@uisi.ac.id --revoke
import mysql, { type ResultSetHeader } from 'mysql2/promise';
import { config } from '@eoffice/shared/config.ts';

const email = process.argv[2]?.trim().toLowerCase();
if (!email) {
  console.error('Usage: node scripts/make-admin.ts <email> [--revoke]');
  process.exit(1);
}
const admin = !process.argv.includes('--revoke');
const conn = await mysql.createConnection(config.db);
try {
  const [res] = await conn.query<ResultSetHeader>('UPDATE users SET is_admin = ? WHERE email = ?', [admin, email]);
  if (!res.affectedRows) {
    console.error(`No user with email ${email}`);
    process.exitCode = 1;
  } else {
    console.log(`${email} is ${admin ? 'now an admin' : 'no longer an admin'}`);
  }
} finally {
  await conn.end();
}
