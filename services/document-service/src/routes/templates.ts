import { Router, type Request } from 'express';
import { notFound } from '@eoffice/shared/errors.ts';
import { absent, id, parse, text, z } from '@eoffice/shared/validation.ts';
import * as templates from '../services/templates.ts';

function templateId(req: Request): number {
  const value = Number(req.params.id);
  if (!Number.isSafeInteger(value) || value <= 0) throw notFound('Template tidak ditemukan');
  return value;
}

const content = z.string({ error: 'Isi template tidak valid' }).max(200_000, 'Isi template terlalu panjang');
const formCode = z.string({ error: 'Kode formulir tidak valid' }).trim().max(50, 'Kode formulir maksimal 50 karakter')
  .transform((v) => v || null);
const category = id('category_id').nullable();

const createBody = z.object({
  name: text('Nama template', 150),
  letter_title: text('Judul surat', 150),
  form_code: formCode.nullish(),
  category_id: category.optional(),
  content: content.refine((v) => v.replace(/<[^>]*>/g, '').trim() !== '', 'Isi template wajib diisi'),
  shared: z.boolean({ error: 'shared tidak valid' }).optional(),
});

const updateBody = z.object({
  name: absent(text('Nama template', 150)),
  letter_title: absent(text('Judul surat', 150)),
  form_code: formCode.nullish(),
  category_id: category.optional(),
  content: absent(content),
});

export const templatesRouter = Router();

templatesRouter.get('/', async (req, res) => {
  res.json({ data: await templates.listTemplates(req.user) });
});

templatesRouter.get('/:id', async (req, res) => {
  res.json({ data: await templates.getTemplate(req.user, templateId(req)) });
});

templatesRouter.post('/', async (req, res) => {
  const body = parse(createBody, req.body);
  const data = await templates.createTemplate(req.user, {
    name: body.name, letterTitle: body.letter_title, formCode: body.form_code,
    categoryId: body.category_id, content: body.content, shared: body.shared,
  });
  res.status(201).json({ data });
});

templatesRouter.patch('/:id', async (req, res) => {
  const body = parse(updateBody, req.body);
  const data = await templates.updateTemplate(req.user, templateId(req), {
    name: body.name, letterTitle: body.letter_title, formCode: body.form_code,
    categoryId: body.category_id, content: body.content,
  });
  res.json({ data });
});

templatesRouter.delete('/:id', async (req, res) => {
  await templates.removeTemplate(req.user, templateId(req));
  res.json({ ok: true });
});
