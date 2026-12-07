// The Express setup every service starts from: JSON bodies, a health probe, and one error
// format ({ error }) for the whole API.
import express, { type ErrorRequestHandler, type Express } from 'express';
import { pool } from './db.ts';
import { HttpError } from './errors.ts';

export function createService(name: string, mount: (app: Express) => void): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '5mb' }));

  // Liveness/readiness probe for Docker or a load balancer.
  app.get('/healthz', async (_req, res) => {
    await pool.query('SELECT 1');
    res.json({ ok: true, service: name });
  });

  mount(app);

  app.use((_req, _res, next) => next(new HttpError(404, 'Endpoint tidak ditemukan')));

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof HttpError) return void res.status(err.status).json({ error: err.message });
    if (err?.type === 'entity.parse.failed') return void res.status(400).json({ error: 'Body JSON tidak valid' });
    console.error(`[${name}]`, err);
    res.status(500).json({ error: 'Terjadi kesalahan pada server' });
  };
  app.use(onError);
  return app;
}
