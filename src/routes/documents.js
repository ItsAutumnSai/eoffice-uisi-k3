import { Router } from 'express';
import { HttpError, notFound } from '../errors.js';
import * as documents from '../services/documents.js';
import * as korin from '../services/korin.js';
import { requireApprover } from '../rbac.js';

const STATUSES = ['DRAFT', 'SUBMITTED', 'REVISION_REQUESTED', 'APPROVED', 'REJECTED', 'CANCELLED'];

function badRequest(message) {
  return new HttpError(400, message);
}

function documentId(req) {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) throw notFound();
  return id;
}

function optionalString(body, key, { required = false, max } = {}) {
  const value = body?.[key];
  if (value === undefined || value === null) {
    if (required) throw badRequest(`${key} wajib diisi`);
    return undefined;
  }
  if (typeof value !== 'string' || (required && value.trim() === '')) throw badRequest(`${key} tidak valid`);
  if (max && value.length > max) throw badRequest(`${key} maksimal ${max} karakter`);
  return value;
}

function optionalId(body, key, { required = false } = {}) {
  const value = body?.[key];
  if (value === undefined || value === null) {
    if (required) throw badRequest(`${key} wajib diisi`);
    return undefined;
  }
  if (!Number.isSafeInteger(value) || value <= 0) throw badRequest(`${key} tidak valid`);
  return value;
}

// recipient_division_id: a positive id, null to clear it, or absent to leave it unchanged.
function recipientDivision(body) {
  if (!body || !('recipient_division_id' in body)) return undefined;
  if (body.recipient_division_id === null) return null;
  return optionalId(body, 'recipient_division_id');
}

export const documentsRouter = Router();

documentsRouter.get('/', async (req, res) => {
  const { status } = req.query;
  if (status !== undefined && !STATUSES.includes(status)) throw badRequest('status tidak valid');
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  res.json({ data: await documents.listDocuments(req.user, { status, limit, offset }) });
});

documentsRouter.post('/', async (req, res) => {
  const doc = await documents.createDocument(req.user, {
    title: optionalString(req.body, 'title', { required: true, max: 255 }),
    content: optionalString(req.body, 'content'),
    categoryId: optionalId(req.body, 'category_id', { required: true }),
    recipientDivisionId: recipientDivision(req.body) ?? null,
  });
  res.status(201).json({ data: doc });
});

documentsRouter.get('/:id', async (req, res) => {
  res.json({ data: await documents.getDocument(req.user, documentId(req)) });
});

// FR-07: /history is the name used in the backlog; /logs is kept for existing clients.
const history = async (req, res) => {
  res.json({ data: await documents.listDocumentLogs(req.user, documentId(req)) });
};
documentsRouter.get('/:id/history', history);
documentsRouter.get('/:id/logs', history);

documentsRouter.patch('/:id', async (req, res) => {
  const doc = await documents.updateDocument(req.user, documentId(req), {
    title: optionalString(req.body, 'title', { max: 255 }),
    content: optionalString(req.body, 'content'),
    categoryId: optionalId(req.body, 'category_id'),
    recipientDivisionId: recipientDivision(req.body),
  });
  res.json({ data: doc });
});

// FR-11: KORIN. division_id is the receiving division; note is the disposition note.
documentsRouter.post('/:id/korin', async (req, res) => {
  const divisionId = req.body?.division_id;
  if (divisionId !== undefined && divisionId !== null && divisionId !== '' && (!Number.isSafeInteger(divisionId) || divisionId <= 0)) {
    throw badRequest('division_id tidak valid');
  }
  const data = await korin.sendKorin(req.user, documentId(req), {
    divisionId: divisionId || null,
    note: optionalString(req.body, 'note', { max: 2000 })?.trim() || null,
  });
  res.status(201).json({ data });
});

documentsRouter.get('/:id/korin', async (req, res) => {
  res.json({ data: await korin.listRoutings(req.user, documentId(req)) });
});

documentsRouter.post('/:id/korin/read', async (req, res) => {
  await korin.markRead(req.user, documentId(req));
  res.json({ ok: true });
});

documentsRouter.post('/:id/submit', async (req, res) => {
  res.json({ data: await documents.submitDocument(req.user, documentId(req)) });
});

documentsRouter.post('/:id/request-revision', requireApprover, async (req, res) => {
  const note = optionalString(req.body, 'note', { required: true });
  res.json({ data: await documents.requestRevision(req.user, documentId(req), { note }) });
});

documentsRouter.post('/:id/reject', requireApprover, async (req, res) => {
  const note = optionalString(req.body, 'note', { required: true });
  res.json({ data: await documents.rejectDocument(req.user, documentId(req), { note }) });
});

documentsRouter.post('/:id/cancel', async (req, res) => {
  const note = optionalString(req.body, 'note');
  res.json({ data: await documents.cancelDocument(req.user, documentId(req), { note }) });
});

documentsRouter.post('/:id/approve', requireApprover, async (req, res) => {
  res.json({ data: await documents.approveDocument(req.user, documentId(req)) });
});
