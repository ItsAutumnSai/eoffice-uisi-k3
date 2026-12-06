// Admin page API: manage divisions and users, reset passwords. Every route needs is_admin.
// Admin rights themselves are never granted here: only `npm run admin:grant` on the server can.
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router, type Request } from 'express';
import { requireAdmin } from '../auth.ts';
import { pool, type ResultSetHeader, type RowDataPacket } from '../db.ts';
import { HttpError, conflict, errno, notFound } from '../errors.ts';
import { ROLES, type Role } from '../types.ts';

type Body = Record<string, unknown> | undefined;
const MIN_PASSWORD = 8;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE_RE = /^[A-Z0-9]{1,10}$/;

const badRequest = (message: string) => new HttpError(400, message);

function idParam(req: Request): number {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) throw notFound('Data tidak ditemukan');
  return id;
}

function text(body: Body, key: string, label: string, { required = false, max }: { required?: boolean; max: number }): string | undefined {
  const value = body?.[key];
  if (value === undefined || value === null) {
    if (required) throw badRequest(`${label} wajib diisi`);
    return undefined;
  }
  if (typeof value !== 'string') throw badRequest(`${label} tidak valid`);
  const trimmed = value.trim();
  if (!trimmed) throw badRequest(`${label} wajib diisi`);
  if (trimmed.length > max) throw badRequest(`${label} maksimal ${max} karakter`);
  return trimmed;
}

function bool(body: Body, key: string, label: string): boolean | undefined {
  const value = body?.[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') throw badRequest(`${label} tidak valid`);
  return value;
}

function divisionCode(body: Body, required: boolean): string | undefined {
  const code = text(body, 'code', 'Kode divisi', { required, max: 10 })?.toUpperCase();
  if (code !== undefined && !CODE_RE.test(code)) {
    throw badRequest('Kode divisi hanya boleh huruf dan angka, maksimal 10 karakter');
  }
  return code;
}

function email(body: Body, required: boolean): string | undefined {
  const value = text(body, 'email', 'Email', { required, max: 190 })?.toLowerCase();
  if (value !== undefined && !EMAIL_RE.test(value)) throw badRequest('Format email tidak valid');
  return value;
}

function role(body: Body): Role | undefined {
  const value = body?.role as Role | undefined;
  if (value === undefined) return undefined;
  if (!ROLES.includes(value)) throw badRequest(`Peran harus salah satu dari: ${ROLES.join(', ')}`);
  return value;
}

async function divisionId(body: Body, required: boolean): Promise<number | undefined> {
  const value = body?.division_id;
  if (value === undefined || value === null) {
    if (required) throw badRequest('Divisi wajib dipilih');
    return undefined;
  }
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) throw badRequest('Divisi tidak valid');
  const [[row]] = await pool.query<RowDataPacket[]>('SELECT id FROM divisions WHERE id = ?', [value]);
  if (!row) throw badRequest('Divisi tidak ditemukan');
  return value;
}

// Optional admin-chosen password; without one a random temporary password is generated
// and returned once, so the admin can pass it on.
function passwordOrGenerated(body: Body): { password: string; generated: boolean } {
  const value = body?.password;
  if (value === undefined || value === null || value === '') {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
    const bytes = crypto.randomBytes(12);
    return { password: [...bytes].map((b) => alphabet[b % alphabet.length]).join(''), generated: true };
  }
  if (typeof value !== 'string' || value.length < MIN_PASSWORD) {
    throw badRequest(`Kata sandi minimal ${MIN_PASSWORD} karakter`);
  }
  if (value.length > 72) throw badRequest('Kata sandi maksimal 72 karakter');
  return { password: value, generated: false };
}

function rejectAdminFlag(body: Body): void {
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
  FROM users u JOIN divisions d ON d.id = u.division_id`;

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
  const code = divisionCode(req.body, true);
  const name = text(req.body, 'name', 'Nama divisi', { required: true, max: 150 });
  const [result] = await pool
    .query<ResultSetHeader>('INSERT INTO divisions (code, name) VALUES (?, ?)', [code, name])
    .catch((err) => duplicate(err, `Kode divisi ${code} sudah dipakai`));
  res.status(201).json({ data: await getDivision(result.insertId) });
});

adminRouter.patch('/divisions/:id', async (req, res) => {
  const id = idParam(req);
  await getDivision(id);
  const code = divisionCode(req.body, false);
  const isActive = bool(req.body, 'is_active', 'Status divisi');
  if (isActive === false && id === req.user.division_id) {
    throw badRequest('Anda tidak dapat menonaktifkan divisi Anda sendiri');
  }
  const { sql, values } = setClause({
    code,
    name: text(req.body, 'name', 'Nama divisi', { max: 150 }),
    is_active: isActive,
  });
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
  const name = text(req.body, 'name', 'Nama', { required: true, max: 150 });
  const userEmail = email(req.body, true);
  const division = await divisionId(req.body, true);
  const userRole = role(req.body) ?? 'STAFF';
  const { password, generated } = passwordOrGenerated(req.body);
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
  await getUser(id);
  const isActive = bool(req.body, 'is_active', 'Status akun');
  if (id === req.user.id && isActive === false) {
    throw badRequest('Anda tidak dapat menonaktifkan akun Anda sendiri');
  }
  const userEmail = email(req.body, false);
  const { sql, values } = setClause({
    name: text(req.body, 'name', 'Nama', { max: 150 }),
    email: userEmail,
    division_id: await divisionId(req.body, false),
    role: role(req.body),
    is_active: isActive,
  });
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
  const { password, generated } = passwordOrGenerated(req.body);
  await pool.query('UPDATE users SET password_hash = ? WHERE id = ?', [await bcrypt.hash(password, 10), id]);
  res.json({ ok: true, ...(generated && { temporary_password: password }) });
});
