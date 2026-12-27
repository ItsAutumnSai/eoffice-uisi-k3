// FR-08: the archive of finished (approved) letters the user's division may open: its own
// letters and those other divisions sent to it as KORIN.
import { config } from '@eoffice/shared/config.ts';
import { pool, type RowDataPacket } from '@eoffice/shared/db.ts';
import { requireDivision } from '@eoffice/shared/rbac.ts';
import type { SessionUser } from '@eoffice/shared/types.ts';
import { DOCUMENT_COLUMNS, DOCUMENT_FROM } from './documents.ts';

export interface ArchiveFilter {
  /** Part of the letter number or subject. */
  q?: string;
  categoryId?: number;
  /** Approval date (YYYY-MM-DD, in APP_TZ), both ends included. */
  dateFrom?: string;
  dateTo?: string;
  limit?: number;
  offset?: number;
}

/** The moment a calendar day (YYYY-MM-DD) starts in a time zone, plus `addDays` days. */
export function startOfDay(day: string, { addDays = 0, timeZone = config.timeZone } = {}): Date {
  const wall = Date.parse(`${day}T00:00:00Z`) + addDays * 86_400_000;
  // What the clock in that zone shows at an instant, written as if it were UTC.
  const clock = (at: number) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
    }).formatToParts(new Date(at)).map(({ type, value }) => [type, Number(value)])) as Record<string, number>;
    return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!);
  };
  return new Date(wall - (clock(wall) - wall));
}

const likePattern = (text: string) => `%${text.replace(/[!%_]/g, '!$&')}%`;

/** Newest approval first; `total` counts every match, not only this page. */
export async function listArchive(
  user: SessionUser,
  { q, categoryId, dateFrom, dateTo, limit = 50, offset = 0 }: ArchiveFilter = {},
): Promise<{ data: RowDataPacket[]; total: number }> {
  const divisionId = requireDivision(user);
  let where = `d.status = 'APPROVED' AND (d.division_id = ? OR EXISTS (
    SELECT 1 FROM document_recipients r WHERE r.document_id = d.id AND (r.user_id = ? OR r.division_id = ?)))`;
  const params: (string | number | Date)[] = [divisionId, user.id, divisionId];
  if (q) {
    where += ` AND (d.archive_number LIKE ? ESCAPE '!' OR d.title LIKE ? ESCAPE '!')`;
    params.push(likePattern(q), likePattern(q));
  }
  if (categoryId) {
    where += ' AND d.category_id = ?';
    params.push(categoryId);
  }
  if (dateFrom) {
    where += ' AND a.created_at >= ?';
    params.push(startOfDay(dateFrom));
  }
  if (dateTo) {
    where += ' AND a.created_at < ?';
    params.push(startOfDay(dateTo, { addDays: 1 }));
  }
  const from = `${DOCUMENT_FROM}
     JOIN document_logs a ON a.id = (
       SELECT MAX(l.id) FROM document_logs l WHERE l.document_id = d.id AND l.action_type = 'APPROVE')
     JOIN users au ON au.id = a.user_id
     WHERE ${where}`;
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT ${DOCUMENT_COLUMNS}, a.created_at AS approved_at, au.name AS approved_by_name
     ${from}
     ORDER BY a.created_at DESC, d.id DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset],
  );
  const [[{ total }]] = await pool.query<RowDataPacket[]>(`SELECT COUNT(*) AS total ${from}`, params);
  return { data: rows, total };
}
