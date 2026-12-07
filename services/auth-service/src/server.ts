import { config } from '@eoffice/shared/config.ts';
import { createApp } from './app.ts';

createApp().listen(config.port, () => {
  console.log(`auth-service listening on :${config.port} (pid ${process.pid})`);
});
