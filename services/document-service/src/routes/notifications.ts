import { Router } from 'express';
import { notFound } from '@eoffice/shared/errors.ts';
import { paging, parse } from '@eoffice/shared/validation.ts';
import * as notifications from '../services/notifications.ts';

// FR-04: the logged-in user's own notifications.
export const notificationsRouter = Router();

notificationsRouter.get('/', async (req, res) => {
  res.json(await notifications.listNotifications(req.user, parse(paging, req.query)));
});

notificationsRouter.post('/read-all', async (req, res) => {
  await notifications.markAllNotificationsRead(req.user);
  res.json({ ok: true });
});

notificationsRouter.post('/:id/read', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) throw notFound('Notifikasi tidak ditemukan');
  await notifications.markNotificationRead(req.user, id);
  res.json({ ok: true });
});
