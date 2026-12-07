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
      const [rows] = await pool.query<RowDataPacket[]>(`SELECT id, code, name FROM divisions WHERE is_active = TRUE ORDER BY name`);
      res.json({ data: rows });
    });
  });
}
