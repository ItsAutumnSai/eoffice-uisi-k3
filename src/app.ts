import path from 'node:path';
import express, { type ErrorRequestHandler } from 'express';
import { authenticate, login } from './auth.ts';
import { pool, type RowDataPacket } from './db.ts';
import { HttpError } from './errors.ts';
import { adminRouter } from './routes/admin.ts';
import { listInbox } from './services/korin.ts';
import { documentsRouter } from './routes/documents.ts';
import { googleEnabled, googleRouter } from './google.ts';

// The Vue web app, built by `npm run build` into web/dist.
const WEB_DIR = path.resolve(import.meta.dirname, process.env.WEB_DIST ?? '../web/dist');

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '5mb' }));

  app.use(express.static(WEB_DIR));

  // Liveness/readiness probe for Docker or a load balancer.
  app.get('/healthz', async (_req, res) => {
    await pool.query('SELECT 1');
    res.json({ ok: true });
  });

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

  app.use((_req, _res, next) => next(new HttpError(404, 'Endpoint tidak ditemukan')));

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof HttpError) return void res.status(err.status).json({ error: err.message });
    if (err?.type === 'entity.parse.failed') return void res.status(400).json({ error: 'Body JSON tidak valid' });
    console.error(err);
    res.status(500).json({ error: 'Terjadi kesalahan pada server' });
  };
  app.use(onError);

  return app;
}
