// Runs the whole app on one machine without Docker: every service as its own process,
// plus a small gateway on PORT that does what Traefik does in Docker. It serves the
// built web app (web/dist) and forwards each /api path to its service (packages/shared/src/routes.ts).
//   node scripts/start.ts          production-like
//   node scripts/start.ts --watch  restart a service when its code changes
import { fork, type ChildProcess } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { config } from '@eoffice/shared/config.ts';
import { SERVICES, serviceFor, type ServiceName } from '@eoffice/shared/routes.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const WEB_DIR = path.resolve(ROOT, process.env.WEB_DIST ?? 'web/dist');
const watch = process.argv.includes('--watch');

// Each service listens on an internal port next to the gateway: 3001, 3002, ...
const ports = Object.fromEntries(SERVICES.map((name, i) => [name, config.port + 1 + i])) as Record<ServiceName, number>;

const children: ChildProcess[] = SERVICES.map((name) => fork(path.join(ROOT, 'services', name, 'src/server.ts'), {
  env: { ...process.env, PORT: String(ports[name]) },
  execArgv: watch ? ['--watch'] : [],
}));
const stop = () => {
  for (const child of children) child.kill();
  process.exit();
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const child of children) child.on('exit', (code) => { if (!watch && code) stop(); });

const gateway = express();
gateway.disable('x-powered-by');
gateway.use('/api', (req, res) => {
  const service = serviceFor(req.originalUrl);
  if (!service) return void res.status(404).json({ error: 'Endpoint tidak ditemukan' });
  const upstream = http.request(
    { host: '127.0.0.1', port: ports[service], method: req.method, path: req.originalUrl, headers: req.headers },
    (reply) => {
      res.writeHead(reply.statusCode ?? 502, reply.headers);
      reply.pipe(res);
    },
  );
  upstream.on('error', () => {
    if (!res.headersSent) res.status(502).json({ error: `Layanan ${service} belum siap. Coba lagi sebentar.` });
  });
  req.pipe(upstream);
});
gateway.use(express.static(WEB_DIR));

const server = gateway.listen(config.port, (err?: Error) => {
  if (err) return; // reported by the 'error' handler below
  console.log(`E-Office gateway on http://localhost:${config.port} → ${SERVICES.map((s) => `${s}:${ports[s]}`).join(', ')}`);
});
// Without this, a port that is already taken (e.g. an older server still running) fails
// silently and the old process keeps answering.
server.on('error', (err: NodeJS.ErrnoException) => {
  console.error(err.code === 'EADDRINUSE'
    ? `Port ${config.port} is already in use. Stop the process on it (ss -ltnp | grep ':${config.port} ') and start again.`
    : err);
  for (const child of children) child.kill();
  process.exit(1);
});
