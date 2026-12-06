import bcrypt from 'bcryptjs';
import { USER_COLUMNS, signToken, toUser } from '@eoffice/shared/auth.ts';
import { pool, type RowDataPacket } from '@eoffice/shared/db.ts';
import { HttpError } from '@eoffice/shared/errors.ts';
import type { SessionUser } from '@eoffice/shared/types.ts';

export interface Session {
  token: string;
  user: SessionUser;
}

function issueSession(row: RowDataPacket): Session {
  const user = toUser(row);
  return { token: signToken(user), user };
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
