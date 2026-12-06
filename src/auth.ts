import bcrypt from 'bcryptjs';
import type { RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import { config } from './config.ts';
import { pool, type RowDataPacket } from './db.ts';
import { HttpError } from './errors.ts';
import type { SessionUser } from './types.ts';

const USER_COLUMNS = `u.id, u.name, u.email, u.role, u.is_admin, u.division_id, d.code AS division_code, d.name AS division_name`;

export interface Session {
  token: string;
  user: SessionUser;
}

export async function login(email: string, password: string): Promise<Session> {
  const [[user]] = await pool.query<RowDataPacket[]>(
    `SELECT ${USER_COLUMNS}, u.password_hash
     FROM users u JOIN divisions d ON d.id = u.division_id
     WHERE u.email = ? AND u.is_active = TRUE AND d.is_active = TRUE`,
    [email],
  );
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    throw new HttpError(401, 'Email atau kata sandi salah');
  }
  delete user.password_hash;
  return issueSession(user);
}

// MySQL returns BOOLEAN columns as 0/1.
const toUser = (row: RowDataPacket): SessionUser => ({ ...(row as SessionUser), is_admin: Boolean(row.is_admin) });

function issueSession(row: RowDataPacket): Session {
  const user = toUser(row);
  const token = jwt.sign({ sub: String(user.id) }, config.jwtSecret, { expiresIn: config.jwtExpiresIn });
  return { token, user };
}

// Google sign-in: the Google account must match an existing, active user by email.
// Accounts are not created automatically because every user needs a division and role.
export async function loginWithEmail(email: string): Promise<Session> {
  const [[user]] = await pool.query<RowDataPacket[]>(
    `SELECT ${USER_COLUMNS}
     FROM users u JOIN divisions d ON d.id = u.division_id
     WHERE u.email = ? AND u.is_active = TRUE AND d.is_active = TRUE`,
    [email],
  );
  if (!user) throw new HttpError(403, 'Akun Google ini belum terdaftar di E-Office. Hubungi admin divisi Anda.');
  return issueSession(user);
}

// Loads the user fresh on every request so division moves and deactivation apply immediately.
export const authenticate: RequestHandler = async (req, _res, next) => {
  const header = req.get('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) throw new HttpError(401, 'Silakan login terlebih dahulu');

  let payload: jwt.JwtPayload | string;
  try {
    payload = jwt.verify(token, config.jwtSecret);
  } catch {
    throw new HttpError(401, 'Sesi tidak valid atau telah berakhir');
  }

  const [[user]] = await pool.query<RowDataPacket[]>(
    `SELECT ${USER_COLUMNS}
     FROM users u JOIN divisions d ON d.id = u.division_id
     WHERE u.id = ? AND u.is_active = TRUE AND d.is_active = TRUE`,
    [typeof payload === 'string' ? null : payload.sub],
  );
  if (!user) throw new HttpError(401, 'Sesi tidak valid atau telah berakhir');
  req.user = toUser(user);
  next();
};

export const requireAdmin: RequestHandler = (req, _res, next) => {
  if (!req.user?.is_admin) throw new HttpError(403, 'Hanya admin yang dapat mengakses halaman ini');
  next();
};
