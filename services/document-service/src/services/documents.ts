import { pool, withTransaction, type Db, type ResultSetHeader, type RowDataPacket } from '@eoffice/shared/db.ts';
import { APPROVAL_DENIED, OVERSIGHT_DENIED, OWN_LETTER_DENIED, canReadAllApproved, isApprover, requireDivision } from '@eoffice/shared/rbac.ts';
import { conflict, errno, forbidden, notFound, unprocessable } from '@eoffice/shared/errors.ts';
import { letterText, type LetterDoc } from '@eoffice/shared/letterContent.ts';
import type { DocumentStatus, SessionUser } from '@eoffice/shared/types.ts';
import {
  allocateNumber,
  formatLetterNumber,
  markNumberUsed,
  releaseNumber,
} from './archiveNumber.ts';
import { clearReminders, notifyDecision } from './notifications.ts';
import { createOfficialPdf, officialPdfExists, readOfficialPdf } from './officialPdf.ts';
import type { PrintedLetter } from './letterPdf.ts';

const EDITABLE: DocumentStatus[] = ['DRAFT', 'REVISION_REQUESTED', 'REJECTED'];
const CANCELLABLE: DocumentStatus[] = ['DRAFT', 'SUBMITTED', 'REVISION_REQUESTED', 'REJECTED'];

/** A document row as the API returns it (columns of DOCUMENT_COLUMNS, plus content). */
export type DocumentRow = RowDataPacket;

/** The columns access checks need, from any query on documents. */
interface AccessFields {
  division_id: number;
  created_by: number;
  status: DocumentStatus;
  is_recipient?: number | boolean;
}

type LockedDocument = RowDataPacket & AccessFields & { id: number; archive_number: string | null };

export type LogAction =
  | 'CREATE' | 'UPDATE' | 'SUBMIT' | 'RESUBMIT' | 'REQUEST_REVISION'
  | 'REJECT' | 'CANCEL' | 'APPROVE' | 'SEND_KORIN' | 'PROCESS' | 'UNPROCESS';

export const inactiveDestination = (name: string) =>
  `Divisi tujuan ${name} sudah tidak aktif, sehingga surat tidak dapat dikirim. Kembalikan surat untuk revisi agar pembuatnya memilih divisi lain.`;

/** Timeline note of an approval: the letter goes on to Kepala Kemahasiswaan by itself. */
export const FORWARDED_NOTE = 'Diteruskan otomatis ke Kepala Kemahasiswaan';

export const DOCUMENT_COLUMNS = `
  d.id, d.division_id, dv.code AS division_code, dv.name AS division_name,
  d.category_id, c.name AS category_name, d.created_by, u.name AS created_by_name,
  d.recipient_division_id, rd.name AS recipient_division_name,
  d.template_id, d.letter_title, d.form_code, d.attachment,
  d.title, d.status, d.revision_no, d.archive_number, d.archive_code,
  d.submitted_at, d.processed_at, pu.name AS processed_by_name, d.created_at, d.updated_at`;

export const DOCUMENT_FROM = `
  FROM documents d
  JOIN divisions dv ON dv.id = d.division_id
  JOIN document_categories c ON c.id = d.category_id
  JOIN users u ON u.id = d.created_by
  LEFT JOIN divisions rd ON rd.id = d.recipient_division_id
  LEFT JOIN users pu ON pu.id = d.processed_by`;

// Drafts are private to their author; everything else is visible to the whole division.
const OWN_WORKSPACE = `(d.division_id = ? AND (d.status <> 'DRAFT' OR d.created_by = ?))`;

export const OUTSIDE_WORKSPACE = 'Akses Ditolak: Dokumen ini berada di luar ruang kerja divisi Anda';
const PRIVATE_DRAFT = 'Akses Ditolak: Draf ini hanya dapat dibuka oleh pembuatnya';

// FR-10: an existing document the user may not open is refused with 403 (a missing one is 404).
// allowRecipients is true for reading only: KORIN recipients and Kepala Kemahasiswaan (every
// approved letter) may open a letter of another division but never change it.
export function assertWorkspaceAccess(user: SessionUser, doc: AccessFields, { allowRecipients }: { allowRecipients: boolean }): void {
  if (doc.division_id === user.division_id) {
    if (doc.status === 'DRAFT' && doc.created_by !== user.id) throw forbidden(PRIVATE_DRAFT);
    return;
  }
  if (allowRecipients && doc.status !== 'DRAFT' && doc.is_recipient) return;
  if (allowRecipients && doc.status === 'APPROVED' && canReadAllApproved(user)) return;
  throw forbidden(OUTSIDE_WORKSPACE);
}

/**
 * Kepala Kemahasiswaan: approved letters of every division (approval forwards them), with
 * who approved them. processed=false is the inbox (newest approval first), processed=true
 * the history (newest processing first). Optionally one division only. pending is the
 * number of letters not processed yet, of all divisions.
 */
export async function listApprovedDocuments(
  user: SessionUser,
  { divisionId, processed = false, limit = 50, offset = 0 }:
    { divisionId?: number; processed?: boolean; limit?: number; offset?: number } = {},
): Promise<{ data: RowDataPacket[]; pending: number }> {
  if (!canReadAllApproved(user)) throw forbidden(OVERSIGHT_DENIED);
  const params: number[] = [];
  let where = `d.status = 'APPROVED' AND d.processed_at IS ${processed ? 'NOT NULL' : 'NULL'}`;
  if (divisionId) {
    where += ' AND d.division_id = ?';
    params.push(divisionId);
  }
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT ${DOCUMENT_COLUMNS}, a.created_at AS approved_at, au.name AS approved_by_name
     ${DOCUMENT_FROM}
     LEFT JOIN document_logs a ON a.id = (
       SELECT MAX(l.id) FROM document_logs l WHERE l.document_id = d.id AND l.action_type = 'APPROVE')
     LEFT JOIN users au ON au.id = a.user_id
     WHERE ${where}
     ORDER BY ${processed ? 'd.processed_at DESC,' : ''} a.created_at DESC, d.id DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset],
  );
  const [[{ pending }]] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS pending FROM documents WHERE status = 'APPROVED' AND processed_at IS NULL`,
  );
  return { data: rows, pending };
}

/**
 * Kepala Kemahasiswaan marks a forwarded letter as processed (it leaves the inbox for the
 * history) or, with processed=false, puts it back. Both are recorded in the letter's history.
 */
export async function setProcessed(
  user: SessionUser,
  id: number,
  { processed, note = null }: { processed: boolean; note?: string | null },
): Promise<DocumentRow> {
  if (!canReadAllApproved(user)) throw forbidden('Hanya Kepala Kemahasiswaan yang dapat menandai surat sebagai diproses');
  return withTransaction(async (conn) => {
    const [[doc]] = await conn.query<RowDataPacket[]>(`SELECT * FROM documents WHERE id = ? FOR UPDATE`, [id]);
    if (!doc) throw notFound();
    if (doc.status !== 'APPROVED') throw forbidden(OUTSIDE_WORKSPACE);
    if (processed === (doc.processed_at !== null)) {
      throw conflict(processed ? 'Surat ini sudah ditandai diproses' : 'Surat ini belum ditandai diproses');
    }
    await conn.query(
      processed
        ? `UPDATE documents SET processed_at = UTC_TIMESTAMP(), processed_by = ? WHERE id = ?`
        : `UPDATE documents SET processed_at = NULL, processed_by = NULL WHERE id = ?`,
      processed ? [user.id, id] : [id],
    );
    await logAction(conn, {
      documentId: id, userId: user.id, action: processed ? 'PROCESS' : 'UNPROCESS',
      from: 'APPROVED', to: 'APPROVED', archiveNumber: doc.archive_number, note,
    });
    return getDocument(user, id, conn);
  });
}

// FR-10: the workspace list only ever shows the logged-in user's division.
export async function listDocuments(
  user: SessionUser,
  { status, limit = 50, offset = 0 }: { status?: DocumentStatus; limit?: number; offset?: number } = {},
): Promise<DocumentRow[]> {
  const params: (string | number)[] = [requireDivision(user), user.id];
  let where = OWN_WORKSPACE;
  if (status) {
    where += ' AND d.status = ?';
    params.push(status);
  }
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT ${DOCUMENT_COLUMNS} ${DOCUMENT_FROM}
     WHERE ${where}
     ORDER BY d.updated_at DESC, d.id DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset],
  );
  return rows;
}

// FR-10: a document of another division is only reachable with a KORIN grant
// (document_recipients); otherwise the request is refused with 403.
export async function getDocument(user: SessionUser, id: number, conn: Db = pool): Promise<DocumentRow> {
  const [[doc]] = await conn.query<RowDataPacket[]>(
    `SELECT ${DOCUMENT_COLUMNS}, d.content, d.pdf_path,
            -- Printed in the signature block: whoever approved it, otherwise the current head.
            COALESCE(
              (SELECT au.name FROM document_logs al JOIN users au ON au.id = al.user_id
               WHERE al.document_id = d.id AND al.action_type = 'APPROVE' ORDER BY al.id DESC LIMIT 1),
              (SELECT h.name FROM users h
               WHERE h.division_id = d.division_id AND h.role = 'HEAD' AND h.is_active = TRUE ORDER BY h.id LIMIT 1)
            ) AS signer_name,
            EXISTS (SELECT 1 FROM document_recipients r
                    WHERE r.document_id = d.id AND (r.user_id = ? OR r.division_id = ?)) AS is_recipient
     ${DOCUMENT_FROM}
     WHERE d.id = ?`,
    [user.id, user.division_id, id],
  );
  if (!doc) throw notFound();
  assertWorkspaceAccess(user, doc as AccessFields, { allowRecipients: true });
  delete doc.is_recipient;
  // FR-08: whether the official PDF can be downloaded. Where it is stored stays on the server.
  doc.pdf_available = doc.status === 'APPROVED' && await officialPdfExists(doc.pdf_path);
  delete doc.pdf_path;
  return doc;
}

// Locks a document of the user's own division for a state change. Only the document: locking
// the division too would deadlock two divisions approving letters addressed to each other.
async function lockOwnDocument(conn: Db, user: SessionUser, id: number): Promise<LockedDocument> {
  const [[doc]] = await conn.query<RowDataPacket[]>(
    `SELECT d.*, dv.code AS division_code
     FROM documents d JOIN divisions dv ON dv.id = d.division_id
     WHERE d.id = ?
     FOR UPDATE OF d`,
    [id],
  );
  if (!doc) throw notFound();
  assertWorkspaceAccess(user, doc as AccessFields, { allowRecipients: false });
  return doc as LockedDocument;
}

export async function logAction(conn: Db, { documentId, userId, action, from, to, archiveNumber = null, note = null }: {
  documentId: number;
  userId: number;
  action: LogAction;
  from: DocumentStatus | null;
  to: DocumentStatus;
  archiveNumber?: string | null;
  note?: string | null;
}): Promise<void> {
  await conn.query(
    `INSERT INTO document_logs
       (document_id, user_id, action_type, status_from, status_to, archive_number, note)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [documentId, userId, action, from, to, archiveNumber, note],
  );
}

/**
 * FR-11: puts a letter in another division's KORIN inbox and records it in the history.
 * Returns false when that division already has the letter; nothing changes then.
 */
export async function deliverKorin(conn: Db, { doc, target, userId, note = null, logNote }: {
  doc: Pick<LockedDocument, 'id' | 'division_id' | 'status' | 'archive_number'>;
  target: { id: number };
  userId: number;
  note?: string | null;
  logNote: string;
}): Promise<boolean> {
  try {
    await conn.query(
      `INSERT INTO document_recipients (document_id, division_id, sender_division_id, sent_by, note)
       VALUES (?, ?, ?, ?, ?)`,
      [doc.id, target.id, doc.division_id, userId, note],
    );
  } catch (err) {
    if (errno(err) === 1062) return false;
    throw err;
  }
  await logAction(conn, {
    documentId: doc.id, userId, action: 'SEND_KORIN', from: doc.status, to: doc.status,
    archiveNumber: doc.archive_number, note: logNote,
  });
  return true;
}

/** An approved letter goes to the destination division its author chose, if any. */
async function deliverToDestination(conn: Db, user: SessionUser, doc: LockedDocument): Promise<void> {
  // A letter addressed to its own division is already in that workspace.
  if (!doc.recipient_division_id || doc.recipient_division_id === doc.division_id) return;
  const [[target]] = await conn.query<RowDataPacket[]>(
    `SELECT id, name, is_active FROM divisions WHERE id = ?`, [doc.recipient_division_id],
  );
  if (!target!.is_active) throw unprocessable(inactiveDestination(target!.name));
  await deliverKorin(conn, {
    doc: { ...doc, status: 'APPROVED' }, target: { id: target!.id }, userId: user.id,
    logNote: `Kepada Divisi ${target!.name} (otomatis setelah disetujui)`,
  });
}

async function findActiveCategory(conn: Db, categoryId: number): Promise<RowDataPacket> {
  const [[category]] = await conn.query<RowDataPacket[]>(
    `SELECT id, archive_code FROM document_categories WHERE id = ? AND is_active = TRUE`,
    [categoryId],
  );
  if (!category) throw unprocessable('Kategori surat tidak valid');
  return category;
}

async function findUsableTemplate(conn: Db, user: SessionUser, templateId: number): Promise<RowDataPacket> {
  const [[template]] = await conn.query<RowDataPacket[]>(
    `SELECT id, letter_title, form_code FROM letter_templates
     WHERE id = ? AND is_active = TRUE AND (division_id IS NULL OR division_id = ?)`,
    [templateId, user.division_id],
  );
  if (!template) throw unprocessable('Template surat tidak valid');
  return template;
}

async function findActiveDivision(conn: Db, divisionId: number): Promise<void> {
  const [[division]] = await conn.query<RowDataPacket[]>(`SELECT id FROM divisions WHERE id = ? AND is_active = TRUE`, [divisionId]);
  if (!division) throw unprocessable('Divisi tujuan tidak valid');
}

function requireAuthor(user: SessionUser, doc: AccessFields): void {
  if (doc.created_by !== user.id) {
    throw forbidden('Akses ditolak: hanya pembuat dokumen yang dapat melakukan aksi ini');
  }
}

// Second line of defence behind the route middleware (also covers direct service calls).
function requireHead(user: SessionUser): void {
  if (!isApprover(user)) throw forbidden(APPROVAL_DENIED);
}

function requireStatus(doc: AccessFields, allowed: DocumentStatus[]): void {
  if (!allowed.includes(doc.status)) {
    throw conflict(`Aksi tidak dapat dilakukan pada dokumen berstatus ${doc.status}`);
  }
}

export interface DocumentInput {
  title?: string;
  /** TipTap JSON document, stored in a JSON column. */
  content?: LetterDoc | null;
  categoryId?: number;
  /** null clears it; undefined leaves it unchanged. */
  recipientDivisionId?: number | null;
  /** The "Lampiran" line; null clears it. */
  attachment?: string | null;
}

export async function createDocument(
  user: SessionUser,
  { title, content = null, categoryId, recipientDivisionId = null, attachment = null, templateId = null }:
    DocumentInput & { title: string; categoryId: number; templateId?: number | null },
): Promise<DocumentRow> {
  const divisionId = requireDivision(user);
  return withTransaction(async (conn) => {
    await findActiveCategory(conn, categoryId);
    if (recipientDivisionId) await findActiveDivision(conn, recipientDivisionId);
    // The letter keeps its template's title and form code from now on.
    const template = templateId ? await findUsableTemplate(conn, user, templateId) : null;
    // division_id always comes from the session, never from the request body.
    const [result] = await conn.query<ResultSetHeader>(
      `INSERT INTO documents
         (division_id, category_id, template_id, letter_title, form_code, recipient_division_id, attachment, created_by, title, content)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [divisionId, categoryId, template?.id ?? null, template?.letter_title ?? null, template?.form_code ?? null,
        recipientDivisionId, attachment, user.id, title, content && JSON.stringify(content)],
    );
    await logAction(conn, { documentId: result.insertId, userId: user.id, action: 'CREATE', from: null, to: 'DRAFT' });
    return getDocument(user, result.insertId, conn);
  });
}

export async function updateDocument(
  user: SessionUser,
  id: number,
  { title, content, categoryId, recipientDivisionId, attachment }: DocumentInput,
): Promise<DocumentRow> {
  return withTransaction(async (conn) => {
    const doc = await lockOwnDocument(conn, user, id);
    requireAuthor(user, doc);
    requireStatus(doc, EDITABLE);
    if (categoryId !== undefined) await findActiveCategory(conn, categoryId);
    if (recipientDivisionId) await findActiveDivision(conn, recipientDivisionId);
    if (recipientDivisionId !== undefined) {
      await conn.query(`UPDATE documents SET recipient_division_id = ? WHERE id = ?`, [recipientDivisionId, id]);
    }
    if (attachment !== undefined) {
      await conn.query(`UPDATE documents SET attachment = ? WHERE id = ?`, [attachment, id]);
    }
    await conn.query(
      `UPDATE documents
       SET title = COALESCE(?, title), content = COALESCE(?, content), category_id = COALESCE(?, category_id)
       WHERE id = ?`,
      [title ?? null, content ? JSON.stringify(content) : null, categoryId ?? null, id],
    );
    await logAction(conn, { documentId: id, userId: user.id, action: 'UPDATE', from: doc.status, to: doc.status });
    return getDocument(user, id, conn);
  });
}

/**
 * Submits a document for approval/signing. This is the only point where an archive
 * number is generated, whether the author is a staff member or the head of division.
 * Resubmitting after a revision request keeps the number and adds /REV.n.
 */
export const DUPLICATE_NUMBER = 'Nomor surat sudah terdaftar di sistem. Pengajuan dibatalkan, silakan ajukan ulang.';

export async function submitDocument(user: SessionUser, id: number, { now = new Date() } = {}): Promise<DocumentRow> {
  // FR-02: the unique keys on letter_numbers and documents.archive_number are the last line
  // of defence. If one fires, the whole submission rolls back (no number is consumed) and
  // the user gets a clear 409 instead of a server error.
  return submitInTransaction(user, id, now).catch((err) => {
    if (errno(err) === 1062) throw conflict(DUPLICATE_NUMBER);
    throw err;
  });
}

function submitInTransaction(user: SessionUser, id: number, now: Date): Promise<DocumentRow> {
  return withTransaction(async (conn) => {
    const doc = await lockOwnDocument(conn, user, id);
    requireAuthor(user, doc);
    requireStatus(doc, EDITABLE);

    if (!doc.title?.trim()) throw unprocessable('Perihal surat wajib diisi');
    if (!letterText(doc.content)) throw unprocessable('Isi surat wajib diisi');
    const category = await findActiveCategory(conn, doc.category_id);
    if (!category.archive_code) throw unprocessable('Kode arsip kategori belum terdaftar');

    // A resubmission after a revision request keeps its slot; otherwise a slot is allocated.
    let slot: RowDataPacket;
    let revisionNo: number;
    let action: LogAction;
    if (doc.status === 'REVISION_REQUESTED' && doc.letter_number_id) {
      const [[row]] = await conn.query<RowDataPacket[]>(
        `SELECT id, seq, period_year AS year, period_month AS month FROM letter_numbers WHERE id = ?`,
        [doc.letter_number_id],
      );
      slot = row;
      revisionNo = doc.revision_no + 1;
      action = 'RESUBMIT';
    } else {
      slot = (await allocateNumber(conn, { divisionId: doc.division_id, divisionCode: doc.division_code, now })) as RowDataPacket;
      revisionNo = 0;
      action = 'SUBMIT';
    }
    const letterNumberId = slot.id;
    const archiveNumber = formatLetterNumber({
      seq: slot.seq, divisionCode: doc.division_code, archiveCode: category.archive_code,
      year: slot.year, month: slot.month, revisionNo,
    });

    await conn.query(
      `UPDATE documents
       SET status = 'SUBMITTED', letter_number_id = ?, revision_no = ?, archive_number = ?,
           archive_code = ?, submitted_at = UTC_TIMESTAMP()
       WHERE id = ?`,
      [letterNumberId, revisionNo, archiveNumber, category.archive_code, id],
    );
    await logAction(conn, { documentId: id, userId: user.id, action, from: doc.status, to: 'SUBMITTED', archiveNumber });
    return getDocument(user, id, conn);
  });
}

export async function requestRevision(user: SessionUser, id: number, { note }: { note: string }): Promise<DocumentRow> {
  return withTransaction(async (conn) => {
    requireHead(user);
    const doc = await lockOwnDocument(conn, user, id);
    requireStatus(doc, ['SUBMITTED']);
    await conn.query(`UPDATE documents SET status = 'REVISION_REQUESTED' WHERE id = ?`, [id]);
    await clearReminders(conn, id);
    await logAction(conn, {
      documentId: id, userId: user.id, action: 'REQUEST_REVISION',
      from: doc.status, to: 'REVISION_REQUESTED', archiveNumber: doc.archive_number, note,
    });
    return getDocument(user, id, conn);
  });
}

// Reject and cancel both return the number to the pool and clear it from the document.
async function closeAndRelease(
  conn: Db,
  user: SessionUser,
  doc: LockedDocument,
  { status, action, note = null }: { status: DocumentStatus; action: LogAction; note?: string | null },
): Promise<void> {
  if (doc.letter_number_id) await releaseNumber(conn, doc.letter_number_id);
  await conn.query(
    `UPDATE documents
     SET status = ?, letter_number_id = NULL, archive_number = NULL, revision_no = 0
     WHERE id = ?`,
    [status, doc.id],
  );
  await clearReminders(conn, doc.id);
  await logAction(conn, {
    documentId: doc.id, userId: user.id, action,
    from: doc.status, to: status, archiveNumber: doc.archive_number, note,
  });
}

export async function rejectDocument(user: SessionUser, id: number, { note }: { note: string }): Promise<DocumentRow> {
  return withTransaction(async (conn) => {
    requireHead(user);
    const doc = await lockOwnDocument(conn, user, id);
    requireStatus(doc, ['SUBMITTED']);
    await closeAndRelease(conn, user, doc, { status: 'REJECTED', action: 'REJECT', note });
    await notifyDecision(conn, doc, { status: 'REJECTED', decidedBy: user.id });
    return getDocument(user, id, conn);
  });
}

export async function cancelDocument(
  user: SessionUser,
  id: number,
  { note = null }: { note?: string | null } = {},
): Promise<DocumentRow> {
  return withTransaction(async (conn) => {
    const doc = await lockOwnDocument(conn, user, id);
    requireAuthor(user, doc);
    requireStatus(doc, CANCELLABLE);
    await closeAndRelease(conn, user, doc, { status: 'CANCELLED', action: 'CANCEL', note });
    return getDocument(user, id, conn);
  });
}

/**
 * Approves a letter: the number becomes final, the destination division receives it as KORIN
 * (FR-11) and the signed PDF is made (FR-12). All in one transaction, so when any of it fails
 * the letter keeps waiting for approval and can be retried.
 */
export async function approveDocument(user: SessionUser, id: number): Promise<DocumentRow> {
  return withTransaction(async (conn) => {
    requireHead(user);
    const doc = await lockOwnDocument(conn, user, id);
    if (doc.created_by === user.id) throw forbidden(OWN_LETTER_DENIED);
    requireStatus(doc, ['SUBMITTED']);
    await markNumberUsed(conn, doc.letter_number_id);
    await conn.query(`UPDATE documents SET status = 'APPROVED' WHERE id = ?`, [id]);
    await logAction(conn, {
      documentId: id, userId: user.id, action: 'APPROVE',
      from: doc.status, to: 'APPROVED', archiveNumber: doc.archive_number, note: FORWARDED_NOTE,
    });
    await deliverToDestination(conn, user, doc);
    await clearReminders(conn, id);
    await notifyDecision(conn, doc, { status: 'APPROVED', decidedBy: user.id });
    await createOfficialPdf(conn, id, await getDocument(user, id, conn) as unknown as PrintedLetter);
    return getDocument(user, id, conn);
  });
}

/** FR-08: the official PDF for whoever may open the letter. Every download is recorded. */
export async function downloadOfficialPdf(user: SessionUser, id: number): Promise<{ filename: string; file: Buffer }> {
  const doc = await getDocument(user, id);
  if (doc.status !== 'APPROVED') throw conflict('PDF resmi hanya tersedia untuk surat yang sudah disetujui');
  const [[stored]] = await pool.query<RowDataPacket[]>(`SELECT id, pdf_path, pdf_sha256 FROM documents WHERE id = ?`, [id]);
  const file = await readOfficialPdf(stored as RowDataPacket & { id: number; pdf_path: string | null; pdf_sha256: string | null });
  await pool.query(`INSERT INTO document_downloads (document_id, user_id) VALUES (?, ?)`, [id, user.id]);
  return { filename: `${String(doc.archive_number).replace(/[^\w.-]+/g, '-')}.pdf`, file };
}

// FR-07: status history of a document the user can open (same access rule as getDocument:
// 404 if it does not exist, 403 outside the workspace). Each row names the actor and their
// role (jabatan); reject/cancel rows keep the number that was released.
export async function listDocumentLogs(user: SessionUser, id: number): Promise<RowDataPacket[]> {
  await getDocument(user, id);
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT l.id, l.action_type, l.status_from, l.status_to, l.archive_number, l.note, l.created_at,
            u.name AS user_name, u.role AS user_role, ud.name AS user_division_name
     FROM document_logs l
     JOIN users u ON u.id = l.user_id
     LEFT JOIN divisions ud ON ud.id = u.division_id
     WHERE l.document_id = ?
     ORDER BY l.created_at, l.id`,
    [id],
  );
  return rows;
}
