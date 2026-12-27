// document-service: letters from draft to approval (FR-01/02/05/06/07/09/10), letter
// templates, KORIN routing between divisions (FR-11) and notifications (FR-04).
import { authenticate } from '@eoffice/shared/auth.ts';
import { pool, type RowDataPacket } from '@eoffice/shared/db.ts';
import { createService } from '@eoffice/shared/http.ts';
import { paging, parse } from '@eoffice/shared/validation.ts';
import { documentsRouter } from './routes/documents.ts';
import { notificationsRouter } from './routes/notifications.ts';
import { templatesRouter } from './routes/templates.ts';
import { listInbox } from './services/korin.ts';

export function createApp() {
  return createService('document-service', (app) => {
    app.use('/api', authenticate);
    app.use('/api/documents', documentsRouter);
    app.use('/api/templates', templatesRouter);
    app.use('/api/notifications', notificationsRouter);

    // FR-11: Kotak Masuk KORIN of the user's division.
    app.get('/api/korin/inbox', async (req, res) => {
      res.json(await listInbox(req.user, parse(paging, req.query)));
    });

    app.get('/api/categories', async (_req, res) => {
      const [rows] = await pool.query<RowDataPacket[]>(
        `SELECT id, name, archive_code FROM document_categories WHERE is_active = TRUE ORDER BY name`,
      );
      res.json({ data: rows });
    });
  });
}
