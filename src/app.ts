import path from 'node:path';
import express from 'express';
import { authenticate } from '@eoffice/shared/auth.ts';
import { pool, type RowDataPacket } from '@eoffice/shared/db.ts';
import { HttpError } from '@eoffice/shared/errors.ts';
import { createService } from '@eoffice/shared/http.ts';
import { login } from './auth.ts';
import { googleEnabled, googleRouter } from './google.ts';
import { adminRouter } from './routes/admin.ts';
import { documentsRouter } from './routes/documents.ts';
import { listInbox } from './services/korin.ts';

// The Vue web app, built by `npm run build` into web/dist.
const WEB_DIR = path.resolve(import.meta.dirname, process.env.WEB_DIST ?? '../web/dist');

export function createApp() {
  return createService('eoffice', (app) => {
    app.use(express.static(WEB_DIR));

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
    app.use('/api/documents', documentsRouter);
    app.use('/api/admin', adminRouter);

    // FR-11: Kotak Masuk KORIN of the user's division.
    app.get('/api/korin/inbox', async (req, res) => {
      const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
      const offset = Math.max(Number(req.query.offset) || 0, 0);
      res.json(await listInbox(req.user, { limit, offset }));
    });

    // FR-09: choices for "Divisi/Penerima Tujuan" in the letter form.
    app.get('/api/divisions', async (_req, res) => {
      const [rows] = await pool.query<RowDataPacket[]>(`SELECT id, code, name FROM divisions WHERE is_active = TRUE ORDER BY name`);
      res.json({ data: rows });
    });

    app.get('/api/categories', async (_req, res) => {
      const [rows] = await pool.query<RowDataPacket[]>(
        `SELECT id, name, archive_code FROM document_categories WHERE is_active = TRUE ORDER BY name`,
      );
      res.json({ data: rows });
    });
  });
}
