import cluster from 'node:cluster';
import os from 'node:os';
import { createApp } from './app.ts';
import { config } from '@eoffice/shared/config.ts';

const workers = config.workers > 0 ? config.workers : os.availableParallelism();

if (workers > 1 && cluster.isPrimary) {
  // Requests are stateless (JWT), so any worker can serve any request.
  console.log(`E-Office primary ${process.pid}: starting ${workers} workers`);
  for (let i = 0; i < workers; i++) cluster.fork();
  cluster.on('exit', (worker, code, signal) => {
    console.error(`Worker ${worker.process.pid} exited (${signal ?? code}), restarting`);
    cluster.fork();
  });
} else {
  createApp().listen(config.port, () => {
    console.log(`E-Office listening on http://localhost:${config.port} (pid ${process.pid})`);
  });
}
