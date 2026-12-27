// FR-04: in-app notifications. A periodic check reminds the Kepala Divisi of letters that wait
// too long for a decision; an approval or rejection tells the author.
import { config } from '@eoffice/shared/config.ts';
import { pool, withTransaction, type Db, type ResultSetHeader, type RowDataPacket } from '@eoffice/shared/db.ts';
import { notFound } from '@eoffice/shared/errors.ts';
import { APPROVER_ROLES } from '@eoffice/shared/rbac.ts';
import type { SessionUser } from '@eoffice/shared/types.ts';

/**
 * Reminds the active head(s) of each division of every letter still waiting for approval
 * after `hours`, except their own letters, which they cannot approve. One reminder per head and submission: running it again, or in several copies
 * of the service at once, adds nothing (unique key). Returns how many were sent.
 */
export async function sendPendingReminders({ hours = config.reminder.afterHours, now = new Date() } = {}): Promise<number> {
  const overdueSince = new Date(now.getTime() - hours * 3_600_000);
  return withTransaction(async (conn) => {
    // INSERT ... SELECT share-locks the letters it reads, so a letter that is being decided
    // right now is only looked at after that decision is saved.
    const [result] = await conn.query<ResultSetHeader>(
      `INSERT IGNORE INTO notifications (user_id, type, document_id, status, archive_number, reminder_for)
       SELECT u.id, 'PENDING_REMINDER', d.id, d.status, d.archive_number, d.submitted_at
       FROM documents d
       JOIN users u ON u.division_id = d.division_id AND u.role IN (?) AND u.is_active = TRUE AND u.id <> d.created_by
       WHERE d.status = 'SUBMITTED' AND d.submitted_at < ?
         AND NOT EXISTS (SELECT 1 FROM notifications n
                         WHERE n.user_id = u.id AND n.document_id = d.id AND n.reminder_for = d.submitted_at)`,
      [APPROVER_ROLES, overdueSince],
    );
    return result.affectedRows;
  });
}

/** Runs the reminder check now and then every REMINDER_CHECK_MINUTES. Returns a stop function. */
export function startReminderSchedule({ minutes = config.reminder.checkMinutes } = {}): () => void {
  const check = async () => {
    try {
      const sent = await sendPendingReminders();
      if (sent) console.log(`[reminder] ${sent} reminder(s) sent`);
    } catch (err) {
      console.error('[reminder] check failed, trying again at the next interval', err);
    }
  };
  void check();
  const timer = setInterval(check, minutes * 60_000);
  return () => clearInterval(timer);
}

/**
 * A letter left the approval queue: its reminders no longer apply. The caller has locked the
 * letter, so no new ones can appear. They are deleted by id: a DELETE that searches by letter
 * also locks the gap where other letters' notifications go, and decisions made at the same
 * moment would deadlock.
 */
export async function clearReminders(conn: Db, documentId: number): Promise<void> {
  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT id FROM notifications WHERE document_id = ? AND type = 'PENDING_REMINDER'`, [documentId],
  );
  if (rows.length) await conn.query(`DELETE FROM notifications WHERE id IN (?)`, [rows.map((r) => r.id)]);
}

/** Tells the author about a decision, unless they made it themselves. */
export async function notifyDecision(
  conn: Db,
  doc: { id: number; created_by: number; archive_number: string | null },
  { status, decidedBy }: { status: 'APPROVED' | 'REJECTED'; decidedBy: number },
): Promise<void> {
  if (doc.created_by === decidedBy) return;
  await conn.query(
    `INSERT INTO notifications (user_id, type, document_id, status, archive_number) VALUES (?, 'DECISION', ?, ?, ?)`,
    [doc.created_by, doc.id, status, doc.archive_number],
  );
}

// Someone who moved to another division or is no longer head must not keep seeing the letters
// of the old one (FR-10), so the letter's division and the role are checked again.
const VISIBLE = `FROM notifications n JOIN documents d ON d.id = n.document_id
  JOIN users u ON u.id = n.user_id
  WHERE n.user_id = ? AND d.division_id = u.division_id AND (n.type <> 'PENDING_REMINDER' OR u.role IN (?))`;

/** Newest first; `unread` counts all unread notifications, not only this page. */
export async function listNotifications(
  user: SessionUser,
  { limit = 50, offset = 0 }: { limit?: number; offset?: number } = {},
): Promise<{ data: RowDataPacket[]; unread: number }> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT n.id, n.type, n.document_id, d.title, n.archive_number, n.status, n.reminder_for AS submitted_at,
            n.created_at, n.read_at
     ${VISIBLE}
     ORDER BY n.created_at DESC, n.id DESC
     LIMIT ? OFFSET ?`,
    [user.id, APPROVER_ROLES, limit, offset],
  );
  const [[{ unread }]] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS unread ${VISIBLE} AND n.read_at IS NULL`, [user.id, APPROVER_ROLES],
  );
  return { data: rows, unread };
}

export async function markNotificationRead(user: SessionUser, id: number): Promise<void> {
  const [[row]] = await pool.query<RowDataPacket[]>(`SELECT id FROM notifications WHERE id = ? AND user_id = ?`, [id, user.id]);
  if (!row) throw notFound('Notifikasi tidak ditemukan');
  await pool.query(`UPDATE notifications SET read_at = UTC_TIMESTAMP() WHERE id = ? AND read_at IS NULL`, [id]);
}

export async function markAllNotificationsRead(user: SessionUser): Promise<void> {
  await pool.query(`UPDATE notifications SET read_at = UTC_TIMESTAMP() WHERE user_id = ? AND read_at IS NULL`, [user.id]);
}
