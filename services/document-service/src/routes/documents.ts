import { Router, type Request, type RequestHandler } from 'express';
import { notFound } from '@eoffice/shared/errors.ts';
import { listArchive } from '../services/archive.ts';
import * as documents from '../services/documents.ts';
import * as korin from '../services/korin.ts';
import { requireApprover } from '@eoffice/shared/rbac.ts';
import { letterDoc } from '@eoffice/shared/letterContent.ts';
import { DOCUMENT_STATUSES } from '@eoffice/shared/types.ts';
import { absent, id, paging, parse, z } from '@eoffice/shared/validation.ts';

function documentId(req: Request): number {
  const value = Number(req.params.id);
  if (!Number.isSafeInteger(value) || value <= 0) throw notFound();
  return value;
}

const string = (field: string, max?: number) => {
  const base = z.string({ error: (iss) => (iss.input == null ? `${field} wajib diisi` : `${field} tidak valid`) });
  return max ? base.max(max, `${field} maksimal ${max} karakter`) : base;
};

const required = (field: string, max?: number) => string(field, max).refine((v) => v.trim() !== '', `${field} tidak valid`);

// recipient_division_id: a positive id, null to clear it, or absent to leave it unchanged.
const recipient = id('recipient_division_id').nullable().optional();

const listQuery = paging.extend({
  status: z.enum(DOCUMENT_STATUSES, { error: 'status tidak valid' }).optional(),
});

// attachment ("Lampiran"): text, '' or null clears it.
const attachment = z.string({ error: 'attachment tidak valid' }).trim().max(255, 'attachment maksimal 255 karakter')
  .transform((v) => v || null).nullable().optional();

// The letter body: a TipTap JSON document (see letterContent.ts).
const content = absent(letterDoc('content'));

const createBody = z.object({
  title: required('title', 255),
  content,
  category_id: id('category_id'),
  template_id: id('template_id').nullish(),
  recipient_division_id: recipient,
  attachment,
});

const updateBody = z.object({
  title: absent(string('title', 255)),
  content,
  category_id: absent(id('category_id')),
  recipient_division_id: recipient,
  attachment,
});

const noteBody = z.object({ note: required('note') });
const optionalNoteBody = z.object({ note: absent(string('note')) });

// FR-11: division_id is the receiving division ('' or null means "not chosen yet",
// answered by the service with its own message); note is the disposition note.
const korinBody = z.object({
  division_id: z.preprocess((v) => (v === '' ? null : v), id('division_id').nullish()),
  note: absent(string('note', 2000)),
});

export const documentsRouter = Router();

documentsRouter.get('/', async (req, res) => {
  const { status, limit, offset } = parse(listQuery, req.query);
  res.json({ data: await documents.listDocuments(req.user, { status, limit, offset }) });
});

// Kepala Kemahasiswaan: approved letters of all divisions (403 for everyone else).
// processed=1 lists the history (letters already processed) instead of the inbox.
const approvedQuery = paging.extend({
  division_id: z.coerce.number().int().positive().optional().catch(undefined),
  processed: z.enum(['0', '1', 'true', 'false']).optional().catch(undefined).transform((v) => v === '1' || v === 'true'),
});
documentsRouter.get('/approved', async (req, res) => {
  const { division_id: divisionId, processed, limit, offset } = parse(approvedQuery, req.query);
  res.json(await documents.listApprovedDocuments(req.user, { divisionId, processed, limit, offset }));
});

// FR-08: archive of approved letters (own division and received KORIN), searchable.
// Query strings: an empty value means "no filter".
const filter = <T extends z.ZodType>(schema: T) => z.preprocess((v) => (v === '' ? undefined : v), schema.optional());
const day = (field: string) => filter(z.iso.date(`${field} tidak valid`));
const archiveQuery = paging.extend({
  q: filter(z.string('q tidak valid').trim().max(255, 'q maksimal 255 karakter')),
  category_id: filter(z.coerce.number('category_id tidak valid').int('category_id tidak valid').positive('category_id tidak valid')),
  date_from: day('date_from'),
  date_to: day('date_to'),
}).refine((v) => !v.date_from || !v.date_to || v.date_from <= v.date_to, 'Tanggal awal tidak boleh setelah tanggal akhir');
documentsRouter.get('/archive', async (req, res) => {
  const { q, category_id: categoryId, date_from: dateFrom, date_to: dateTo, limit, offset } = parse(archiveQuery, req.query);
  res.json(await listArchive(req.user, { q, categoryId, dateFrom, dateTo, limit, offset }));
});

documentsRouter.post('/', async (req, res) => {
  const body = parse(createBody, req.body);
  const doc = await documents.createDocument(req.user, {
    title: body.title,
    content: body.content,
    categoryId: body.category_id,
    templateId: body.template_id ?? null,
    recipientDivisionId: body.recipient_division_id ?? null,
    attachment: body.attachment ?? null,
  });
  res.status(201).json({ data: doc });
});

documentsRouter.get('/:id', async (req, res) => {
  res.json({ data: await documents.getDocument(req.user, documentId(req)) });
});

// FR-08/FR-12: the signed official PDF. private + no-store: every download reaches the server.
documentsRouter.get('/:id/pdf', async (req, res) => {
  const { filename, file } = await documents.downloadOfficialPdf(req.user, documentId(req));
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename="${filename}"`,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  }).send(file);
});

// FR-07: /history is the name used in the backlog; /logs is kept for existing clients.
const history: RequestHandler = async (req, res) => {
  res.json({ data: await documents.listDocumentLogs(req.user, documentId(req)) });
};
documentsRouter.get('/:id/history', history);
documentsRouter.get('/:id/logs', history);

documentsRouter.patch('/:id', async (req, res) => {
  const body = parse(updateBody, req.body);
  const doc = await documents.updateDocument(req.user, documentId(req), {
    title: body.title,
    content: body.content,
    categoryId: body.category_id,
    recipientDivisionId: body.recipient_division_id,
    attachment: body.attachment,
  });
  res.json({ data: doc });
});

documentsRouter.post('/:id/korin', async (req, res) => {
  const body = parse(korinBody, req.body);
  const data = await korin.sendKorin(req.user, documentId(req), {
    divisionId: body.division_id ?? null,
    note: body.note?.trim() || null,
  });
  res.status(201).json({ data });
});

documentsRouter.get('/:id/korin', async (req, res) => {
  res.json({ data: await korin.listRoutings(req.user, documentId(req)) });
});

// Kepala Kemahasiswaan: mark a forwarded letter as processed (POST) or not (DELETE).
documentsRouter.post('/:id/processed', async (req, res) => {
  const { note } = parse(optionalNoteBody, req.body ?? {});
  res.json({ data: await documents.setProcessed(req.user, documentId(req), { processed: true, note: note?.trim() || null }) });
});

documentsRouter.delete('/:id/processed', async (req, res) => {
  res.json({ data: await documents.setProcessed(req.user, documentId(req), { processed: false }) });
});

documentsRouter.post('/:id/korin/read', async (req, res) => {
  await korin.markRead(req.user, documentId(req));
  res.json({ ok: true });
});

documentsRouter.post('/:id/submit', async (req, res) => {
  res.json({ data: await documents.submitDocument(req.user, documentId(req)) });
});

documentsRouter.post('/:id/request-revision', requireApprover, async (req, res) => {
  const { note } = parse(noteBody, req.body);
  res.json({ data: await documents.requestRevision(req.user, documentId(req), { note }) });
});

documentsRouter.post('/:id/reject', requireApprover, async (req, res) => {
  const { note } = parse(noteBody, req.body);
  res.json({ data: await documents.rejectDocument(req.user, documentId(req), { note }) });
});

documentsRouter.post('/:id/cancel', async (req, res) => {
  const { note } = parse(optionalNoteBody, req.body);
  res.json({ data: await documents.cancelDocument(req.user, documentId(req), { note }) });
});

documentsRouter.post('/:id/approve', requireApprover, async (req, res) => {
  res.json({ data: await documents.approveDocument(req.user, documentId(req)) });
});
