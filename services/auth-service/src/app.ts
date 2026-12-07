// auth-service: sign-in (password and Google), the session profile, and the admin API for
// users and divisions. It is the only service that issues tokens.
import { authenticate } from '@eoffice/shared/auth.ts';
import { pool, type RowDataPacket } from '@eoffice/shared/db.ts';
import { HttpError } from '@eoffice/shared/errors.ts';
import { createService } from '@eoffice/shared/http.ts';
import { googleEnabled, googleRouter } from './google.ts';
import { login } from './login.ts';
import { adminRouter } from './routes/admin.ts';

export function createApp() {
  return createService('auth-service', (app) => {
    app.post('/api/auth/login', async (req, res) => {
      const { email, password } = req.body ?? {};
      if (typeof email !== 'string' || typeof password !== 'string') {
        throw new HttpError(400, 'email dan password wajib diisi');
      }
      res.json(await login(email, password));
    });

    // Public: tells the login page which sign-in options to show.
    app.get('/api/auth/providers', (_req, res) => res.json({ google: googleEnabled }));
    app.use('/api/auth/google', googleRouter);

    app.use('/api', authenticate);
    app.get('/api/auth/me', (req, res) => res.json({ user: req.user }));
    app.use('/api/admin', adminRouter);

    // FR-09: choices for "Divisi/Penerima Tujuan" in the letter form.
    app.get('/api/divisions', async (_req, res) => {
      // head_name: printed in the signature block of a letter that is not approved yet.
      const [rows] = await pool.query<RowDataPacket[]>(
        `SELECT d.id, d.code, d.name,
                (SELECT h.name FROM users h WHERE h.division_id = d.id AND h.role = 'HEAD' AND h.is_active = TRUE ORDER BY h.id LIMIT 1) AS head_name
         FROM divisions d WHERE d.is_active = TRUE ORDER BY d.name`,
      );
      res.json({ data: rows });
    });
  });
}
