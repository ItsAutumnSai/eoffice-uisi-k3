// Admin page API: manage divisions and users, reset passwords. Every route needs is_admin.
// Admin rights themselves are never granted here: only `npm run admin:grant` on the server can.
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router, type Request } from 'express';
import { requireAdmin } from '@eoffice/shared/auth.ts';
import { pool, type ResultSetHeader, type RowDataPacket } from '@eoffice/shared/db.ts';
import { HttpError, conflict, errno, notFound } from '@eoffice/shared/errors.ts';
import { ROLES, type Role } from '@eoffice/shared/types.ts';
import { absent, id, parse, text, z } from '@eoffice/shared/validation.ts';

const MIN_PASSWORD = 8;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE_RE = /^[A-Z0-9]{1,10}$/;

const badRequest = (message: string) => new HttpError(400, message);

function idParam(req: Request): number {
  const value = Number(req.params.id);
  if (!Number.isSafeInteger(value) || value <= 0) throw notFound('Data tidak ditemukan');
  return value;
}

const divisionCode = text('Kode divisi', 10)
  .toUpperCase()
  .regex(CODE_RE, 'Kode divisi hanya boleh huruf dan angka, maksimal 10 karakter');
const email = text('Email', 190).toLowerCase().regex(EMAIL_RE, 'Format email tidak valid');
const role = z.enum(ROLES, { error: `Peran harus salah satu dari: ${ROLES.join(', ')}` });
const division = id('division_id', { missingMessage: 'Divisi wajib dipilih', invalidMessage: 'Divisi tidak valid' });
const flag = (label: string) => z.boolean({ error: `${label} tidak valid` }).optional();

// Optional admin-chosen password; empty means "generate one".
const password = z.preprocess(
  (v) => (v === '' || v === null ? undefined : v),
  z.string({ error: `Kata sandi minimal ${MIN_PASSWORD} karakter` })
    .min(MIN_PASSWORD, `Kata sandi minimal ${MIN_PASSWORD} karakter`)
    .max(72, 'Kata sandi maksimal 72 karakter')
    .optional(),
);

const createDivisionBody = z.object({ code: divisionCode, name: text('Nama divisi', 150) });
const updateDivisionBody = z.object({
  code: absent(divisionCode),
  name: absent(text('Nama divisi', 150)),
  is_active: flag('Status divisi'),
});
const createUserBody = z.object({
  name: text('Nama', 150),
  email,
  // Required for staff and heads; Kepala Kemahasiswaan has none (ignored if sent).
  division_id: division.nullish(),
  role: role.optional(),
  password,
});
const updateUserBody = z.object({
  name: absent(text('Nama', 150)),
  email: absent(email),
  division_id: division.nullish(),
  role: role.optional(),
  is_active: flag('Status akun'),
});
const resetPasswordBody = z.object({ password });

// Kepala Kemahasiswaan stands above the divisions; every other role needs one.
function divisionForRole(userRole: Role, divisionId: number | null | undefined): number | null {
  if (userRole === 'STUDENT_AFFAIRS_HEAD') return null;
  if (!divisionId) throw badRequest('Divisi wajib dipilih');
  return divisionId;
}

async function assertDivisionExists(value: number | null | undefined): Promise<void> {
  if (value == null) return;
  const [[row]] = await pool.query<RowDataPacket[]>('SELECT id FROM divisions WHERE id = ?', [value]);
  if (!row) throw badRequest('Divisi tidak ditemukan');
}

// Without a chosen password a random temporary one is generated and returned once,
// so the admin can pass it on.
function passwordOrGenerated(chosen: string | undefined): { password: string; generated: boolean } {
  if (chosen) return { password: chosen, generated: false };
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(12);
  return { password: [...bytes].map((b) => alphabet[b % alphabet.length]).join(''), generated: true };
}

function rejectAdminFlag(body: { is_admin?: unknown } | undefined): void {
  if (body?.is_admin !== undefined) {
    throw new HttpError(403, 'Hak admin tidak dapat diberikan atau dicabut dari halaman admin');
  }
}

function duplicate(err: unknown, message: string): never {
  if (errno(err) === 1062) throw conflict(message);
  throw err;
}

function setClause(fields: Record<string, unknown>): { sql: string; values: unknown[] } {
  const entries = Object.entries(fields).filter(([, v]) => v !== undefined);
  if (!entries.length) throw badRequest('Tidak ada perubahan');
  return { sql: entries.map(([k]) => `${k} = ?`).join(', '), values: entries.map(([, v]) => v) };
}

const DIVISION_SELECT = `
  SELECT d.id, d.code, d.name, d.is_active = 1 AS is_active, d.created_at,
         COUNT(u.id) AS user_count
  FROM divisions d LEFT JOIN users u ON u.division_id = d.id AND u.is_active = TRUE`;

const USER_SELECT = `
  SELECT u.id, u.name, u.email, u.role, u.is_admin = 1 AS is_admin, u.is_active = 1 AS is_active,
         u.division_id, d.code AS division_code, d.name AS division_name, u.created_at
  FROM users u LEFT JOIN divisions d ON d.id = u.division_id`;

const bools = (row: RowDataPacket, ...keys: string[]) => {
  for (const k of keys) row[k] = Boolean(row[k]);
  return row;
};

async function getDivision(id: number) {
  const [[row]] = await pool.query<RowDataPacket[]>(`${DIVISION_SELECT} WHERE d.id = ? GROUP BY d.id`, [id]);
  if (!row) throw notFound('Divisi tidak ditemukan');
  return bools(row, 'is_active');
}

async function getUser(id: number) {
  const [[row]] = await pool.query<RowDataPacket[]>(`${USER_SELECT} WHERE u.id = ?`, [id]);
  if (!row) throw notFound('Pengguna tidak ditemukan');
  return bools(row, 'is_admin', 'is_active');
}

export const adminRouter = Router();
adminRouter.use(requireAdmin);

// ---------- Divisions ----------
adminRouter.get('/divisions', async (_req, res) => {
  const [rows] = await pool.query<RowDataPacket[]>(`${DIVISION_SELECT} GROUP BY d.id ORDER BY d.name`);
  res.json({ data: rows.map((r) => bools(r, 'is_active')) });
});

adminRouter.post('/divisions', async (req, res) => {
  const { code, name } = parse(createDivisionBody, req.body);
  const [result] = await pool
    .query<ResultSetHeader>('INSERT INTO divisions (code, name) VALUES (?, ?)', [code, name])
    .catch((err) => duplicate(err, `Kode divisi ${code} sudah dipakai`));
  res.status(201).json({ data: await getDivision(result.insertId) });
});

adminRouter.patch('/divisions/:id', async (req, res) => {
  const id = idParam(req);
  await getDivision(id);
  const { code, name, is_active: isActive } = parse(updateDivisionBody, req.body);
  if (isActive === false && id === req.user.division_id) {
    throw badRequest('Anda tidak dapat menonaktifkan divisi Anda sendiri');
  }
  const { sql, values } = setClause({ code, name, is_active: isActive });
  await pool
    .query(`UPDATE divisions SET ${sql} WHERE id = ?`, [...values, id])
    .catch((err) => duplicate(err, `Kode divisi ${code} sudah dipakai`));
  res.json({ data: await getDivision(id) });
});

// ---------- Users ----------
adminRouter.get('/users', async (_req, res) => {
  const [rows] = await pool.query<RowDataPacket[]>(`${USER_SELECT} ORDER BY d.name, FIELD(u.role, 'HEAD', 'STUDENT_AFFAIRS_HEAD', 'STAFF'), u.name`);
  res.json({ data: rows.map((r) => bools(r, 'is_admin', 'is_active')) });
});

adminRouter.post('/users', async (req, res) => {
  rejectAdminFlag(req.body);
  const body = parse(createUserBody, req.body);
  const { name, email: userEmail } = body;
  const userRole = body.role ?? 'STAFF';
  const division = divisionForRole(userRole, body.division_id);
  await assertDivisionExists(division);
  const { password, generated } = passwordOrGenerated(body.password);
  const hash = await bcrypt.hash(password, 10);
  const [result] = await pool
    .query<ResultSetHeader>(
      `INSERT INTO users (division_id, name, email, password_hash, role) VALUES (?, ?, ?, ?, ?)`,
      [division, name, userEmail, hash, userRole],
    )
    .catch((err) => duplicate(err, `Email ${userEmail} sudah terdaftar`));
  res.status(201).json({
    data: await getUser(result.insertId),
    ...(generated && { temporary_password: password }),
  });
});

adminRouter.patch('/users/:id', async (req, res) => {
  const id = idParam(req);
  rejectAdminFlag(req.body);
  const current = await getUser(id);
  const body = parse(updateUserBody, req.body);
  if (id === req.user.id && body.is_active === false) {
    throw badRequest('Anda tidak dapat menonaktifkan akun Anda sendiri');
  }
  const division = divisionForRole(body.role ?? current.role, body.division_id !== undefined ? body.division_id : current.division_id);
  await assertDivisionExists(division);
  const userEmail = body.email;
  const { sql, values } = setClause({ ...body, division_id: division === current.division_id ? undefined : division });
  await pool
    .query(`UPDATE users SET ${sql} WHERE id = ?`, [...values, id])
    .catch((err) => duplicate(err, `Email ${userEmail} sudah terdaftar`));
  res.json({ data: await getUser(id) });
});

// Permanent delete, only for accounts without documents or history: those rows keep the
// audit trail (FK RESTRICT), so such accounts must be deactivated instead.
adminRouter.delete('/users/:id', async (req, res) => {
  const id = idParam(req);
  const user = await getUser(id);
  if (id === req.user.id) throw badRequest('Anda tidak dapat menghapus akun Anda sendiri');
  if (user.is_admin) {
    throw new HttpError(403, 'Akun admin tidak dapat dihapus dari halaman admin. Cabut hak adminnya di server terlebih dahulu.');
  }
  try {
    await pool.query('DELETE FROM users WHERE id = ?', [id]);
  } catch (err) {
    if (errno(err) === 1451) {
      throw conflict('Pengguna ini sudah memiliki dokumen atau riwayat, sehingga tidak dapat dihapus. Nonaktifkan akunnya sebagai gantinya.');
    }
    throw err;
  }
  res.json({ ok: true });
});

adminRouter.post('/users/:id/reset-password', async (req, res) => {
  const id = idParam(req);
  await getUser(id);
  const { password, generated } = passwordOrGenerated(parse(resetPasswordBody, req.body).password);
  await pool.query('UPDATE users SET password_hash = ? WHERE id = ?', [await bcrypt.hash(password, 10), id]);
  res.json({ ok: true, ...(generated && { temporary_password: password }) });
});
