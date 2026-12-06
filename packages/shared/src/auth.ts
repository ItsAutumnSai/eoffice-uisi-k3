// Session check shared by every service. Only auth-service issues tokens; every other
// service verifies the same JWT and reloads the user, so division isolation (FR-10) and
// role checks (FR-06) hold everywhere.
import type { RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import { config } from './config.ts';
import { pool, type RowDataPacket } from './db.ts';
import { HttpError } from './errors.ts';
import type { SessionUser } from './types.ts';

export const USER_COLUMNS = `u.id, u.name, u.email, u.role, u.is_admin, u.division_id, d.code AS division_code, d.name AS division_name`;
/** FROM clause for USER_COLUMNS. Kepala Kemahasiswaan has no division. */
export const USER_FROM = 'FROM users u LEFT JOIN divisions d ON d.id = u.division_id';
/** An active account whose division (if any) is active. */
export const ACTIVE_USER = 'u.is_active = TRUE AND (u.division_id IS NULL OR d.is_active = TRUE)';

// MySQL returns BOOLEAN columns as 0/1.
export const toUser = (row: RowDataPacket): SessionUser => ({ ...(row as SessionUser), is_admin: Boolean(row.is_admin) });

export function signToken(user: Pick<SessionUser, 'id'>): string {
  return jwt.sign({ sub: String(user.id) }, config.jwtSecret, { expiresIn: config.jwtExpiresIn });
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
    `SELECT ${USER_COLUMNS} ${USER_FROM} WHERE u.id = ? AND ${ACTIVE_USER}`,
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
