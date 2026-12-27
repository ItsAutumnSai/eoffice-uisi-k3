import { config } from '@eoffice/shared/config.ts';
import { createApp } from './app.ts';
import { startReminderSchedule } from './services/notifications.ts';

createApp().listen(config.port, () => {
  console.log(`document-service listening on :${config.port} (pid ${process.pid})`);
  startReminderSchedule();
});
