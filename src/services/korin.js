// FR-11: sending approved letters to another division (KORIN) and the receiving inbox.
import { pool, withTransaction } from '../db.js';
import { HttpError, conflict, notFound, unprocessable } from '../errors.js';
import { assertWorkspaceAccess, getDocument, logAction } from './documents.js';

export const NO_TARGET = 'Pilih divisi atau pejabat tujuan pengiriman';

/**
 * Sends an approved letter of the user's own division to another division, with an
 * optional disposition note. Any member of the owning division may send it.
 */
export async function sendKorin(user, id, { divisionId, note = null }) {
  if (!divisionId) throw new HttpError(400, NO_TARGET);
  return withTransaction(async (conn) => {
    const [[doc]] = await conn.query(`SELECT * FROM documents WHERE id = ? FOR UPDATE`, [id]);
    if (!doc) throw notFound();
    assertWorkspaceAccess(user, doc, { allowRecipients: false });
    if (doc.status !== 'APPROVED') {
      throw conflict('Hanya surat yang sudah disetujui yang dapat dikirim sebagai KORIN');
    }
    if (divisionId === doc.division_id) throw unprocessable('Surat tidak dapat dikirim ke divisi pemiliknya sendiri');
    const [[target]] = await conn.query(
      `SELECT id, name FROM divisions WHERE id = ? AND is_active = TRUE`, [divisionId],
    );
    if (!target) throw unprocessable('Divisi tujuan tidak valid');

    try {
      await conn.query(
        `INSERT INTO document_recipients (document_id, division_id, sender_division_id, sent_by, note)
         VALUES (?, ?, ?, ?, ?)`,
        [id, divisionId, doc.division_id, user.id, note],
      );
    } catch (err) {
      if (err.errno === 1062) throw conflict(`Surat ini sudah dikirim ke Divisi ${target.name}`);
      throw err;
    }
    await logAction(conn, {
      documentId: id, userId: user.id, action: 'SEND_KORIN', from: doc.status, to: doc.status,
      archiveNumber: doc.archive_number, note: note ? `Kepada Divisi ${target.name}: ${note}` : `Kepada Divisi ${target.name}`,
    });
    return listRoutings(user, id, conn);
  });
}

/** Where a letter has been sent. Visible to everyone who can open the letter. */
export async function listRoutings(user, id, conn = pool) {
  await getDocument(user, id, conn);
  const [rows] = await conn.query(
    `SELECT r.id, r.division_id, d.code AS division_code, d.name AS division_name,
            r.sender_division_id, sd.name AS sender_division_name,
            r.sent_by, u.name AS sent_by_name, r.note, r.created_at AS sent_at, r.read_at
     FROM document_recipients r
     JOIN divisions d ON d.id = r.division_id
     LEFT JOIN divisions sd ON sd.id = r.sender_division_id
     LEFT JOIN users u ON u.id = r.sent_by
     WHERE r.document_id = ? AND r.division_id IS NOT NULL
     ORDER BY r.created_at, r.id`,
    [id],
  );
  return rows;
}

/** Kotak Masuk KORIN: letters other divisions sent to the user's division. */
export async function listInbox(user, { limit = 50, offset = 0 } = {}) {
  const [rows] = await pool.query(
    `SELECT doc.id, doc.title, doc.archive_number, doc.status, c.name AS category_name,
            r.id AS routing_id, sd.name AS sender_division_name, sd.code AS sender_division_code,
            u.name AS sent_by_name, r.note, r.created_at AS sent_at, r.read_at
     FROM document_recipients r
     JOIN documents doc ON doc.id = r.document_id
     JOIN document_categories c ON c.id = doc.category_id
     LEFT JOIN divisions sd ON sd.id = r.sender_division_id
     LEFT JOIN users u ON u.id = r.sent_by
     WHERE r.division_id = ?
     ORDER BY r.created_at DESC, r.id DESC
     LIMIT ? OFFSET ?`,
    [user.division_id, limit, offset],
  );
  const [[{ unread }]] = await pool.query(
    `SELECT COUNT(*) AS unread FROM document_recipients WHERE division_id = ? AND read_at IS NULL`,
    [user.division_id],
  );
  return { data: rows, unread };
}

/** Marks a received letter as read for the user's division (first open). */
export async function markRead(user, id) {
  await pool.query(
    `UPDATE document_recipients SET read_at = UTC_TIMESTAMP()
     WHERE document_id = ? AND division_id = ? AND read_at IS NULL`,
    [id, user.division_id],
  );
}
