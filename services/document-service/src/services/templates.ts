// Letter templates for "Buat Dokumen Baru". Shared templates (division_id NULL) are
// available to every division and only admins manage them; a division's own templates are
// made by its members and can be changed by their creator, the division head or an admin.
// Removing a template only hides it, so letters written with it keep their reference.
import { pool, type ResultSetHeader, type RowDataPacket } from '@eoffice/shared/db.ts';
import { HttpError, forbidden, notFound, unprocessable } from '@eoffice/shared/errors.ts';
import { requireDivision } from '@eoffice/shared/rbac.ts';
import type { LetterDoc } from '@eoffice/shared/letterContent.ts';
import type { SessionUser } from '@eoffice/shared/types.ts';

export interface TemplateInput {
  name?: string;
  letterTitle?: string;
  formCode?: string | null;
  categoryId?: number | null;
  /** TipTap JSON document, stored in a JSON column. */
  content?: LetterDoc;
}

const COLUMNS = `
  t.id, t.division_id, dv.name AS division_name, t.name, t.letter_title, t.form_code,
  t.category_id, c.name AS category_name, t.content, t.created_by, u.name AS created_by_name,
  t.created_at, t.updated_at`;

const FROM = `
  FROM letter_templates t
  LEFT JOIN divisions dv ON dv.id = t.division_id
  LEFT JOIN document_categories c ON c.id = t.category_id
  LEFT JOIN users u ON u.id = t.created_by`;

/** Whether the user may change or remove this template. */
export function canManage(user: SessionUser, t: { division_id: number | null; created_by: number | null }): boolean {
  if (user.is_admin) return true;
  if (t.division_id === null || t.division_id !== user.division_id) return false;
  return t.created_by === user.id || user.role === 'HEAD';
}

const withFlags = (user: SessionUser, row: RowDataPacket) => ({
  ...row,
  shared: row.division_id === null,
  can_edit: canManage(user, row as { division_id: number | null; created_by: number | null }),
});

/** Shared templates first, then the division's own, by name. */
export async function listTemplates(user: SessionUser) {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT ${COLUMNS} ${FROM}
     WHERE t.is_active = TRUE AND (t.division_id IS NULL OR t.division_id = ?)
     ORDER BY t.division_id IS NOT NULL, t.name, t.id`,
    [user.division_id],
  );
  return rows.map((r) => withFlags(user, r));
}

/** A template the user can use: active, and shared or of their own division. */
export async function getTemplate(user: SessionUser, id: number) {
  const [[row]] = await pool.query<RowDataPacket[]>(`SELECT ${COLUMNS} ${FROM} WHERE t.id = ? AND t.is_active = TRUE`, [id]);
  if (!row || (row.division_id !== null && row.division_id !== user.division_id)) throw notFound('Template tidak ditemukan');
  return withFlags(user, row);
}

async function assertCategory(categoryId: number | null | undefined) {
  if (!categoryId) return;
  const [[row]] = await pool.query<RowDataPacket[]>(`SELECT id FROM document_categories WHERE id = ? AND is_active = TRUE`, [categoryId]);
  if (!row) throw unprocessable('Kategori surat tidak valid');
}

export async function createTemplate(
  user: SessionUser,
  input: Required<Pick<TemplateInput, 'name' | 'letterTitle' | 'content'>> & TemplateInput & { shared?: boolean },
) {
  if (input.shared && !user.is_admin) throw forbidden('Hanya admin yang dapat membuat template untuk semua divisi');
  const divisionId = input.shared ? null : requireDivision(user);
  await assertCategory(input.categoryId);
  const [result] = await pool.query<ResultSetHeader>(
    `INSERT INTO letter_templates (division_id, name, letter_title, form_code, category_id, content, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [divisionId, input.name, input.letterTitle, input.formCode ?? null,
      input.categoryId ?? null, JSON.stringify(input.content), user.id],
  );
  return getTemplate(user, result.insertId);
}

async function manageable(user: SessionUser, id: number) {
  const template = await getTemplate(user, id);
  if (!template.can_edit) {
    throw forbidden(template.shared
      ? 'Template bawaan hanya dapat diubah oleh admin'
      : 'Template ini hanya dapat diubah oleh pembuatnya atau Kepala Divisi');
  }
  return template;
}

export async function updateTemplate(user: SessionUser, id: number, input: TemplateInput) {
  await manageable(user, id);
  await assertCategory(input.categoryId);
  const fields = Object.entries({
    name: input.name,
    letter_title: input.letterTitle,
    form_code: input.formCode,
    category_id: input.categoryId,
    content: input.content && JSON.stringify(input.content),
  }).filter(([, v]) => v !== undefined);
  if (!fields.length) throw new HttpError(400, 'Tidak ada perubahan');
  await pool.query(
    `UPDATE letter_templates SET ${fields.map(([k]) => `${k} = ?`).join(', ')} WHERE id = ?`,
    [...fields.map(([, v]) => v), id],
  );
  return getTemplate(user, id);
}

export async function removeTemplate(user: SessionUser, id: number): Promise<void> {
  await manageable(user, id);
  await pool.query(`UPDATE letter_templates SET is_active = FALSE WHERE id = ?`, [id]);
}
