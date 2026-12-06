// FR-05 / FR-02: centralized archive numbering.
//
// Letter number: {seq}/{DIVISION_CODE}/{ARCHIVE_CODE}/{MM}.{YY}   e.g. 005/KI/UND/12.26
//   seq           monthly sequence of the division, 3 digits (001, 002, ...)
//   ARCHIVE_CODE  Yayasan archive code of the letter category (document_categories)
// After a revision request and resubmission:                 e.g. 005/KI/UND/12.26/REV.1
//
// The sequence is per division per calendar month (so it resets to 001 every month),
// shared by all categories: letter_numbers reserves the slot ({seq}/{DIV}/{MM}.{YY}),
// and the category code is added when the number is written on the document.
// A number released by a reject/cancel goes back to the pool and the lowest
// available one is reused first, within the same division and month.
import { config } from '@eoffice/shared/config.ts';
import type { Db, ResultSetHeader, RowDataPacket } from '@eoffice/shared/db.ts';

export interface Period {
  year: number;
  month: number;
}

export interface NumberSlot extends Period {
  id: number;
  seq: number;
}

export function numberingPeriod(date = new Date(), timeZone = config.timeZone): Period {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'numeric' })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  return { year: Number(parts.year), month: Number(parts.month) };
}

const pad = (n: number, width: number) => String(n).padStart(width, '0');
const period = (year: number, month: number) => `${pad(month, 2)}.${pad(year % 100, 2)}`;

/** The division-level slot kept in letter_numbers.number, e.g. 005/KI/12.26. */
export function formatBaseNumber({ seq, divisionCode, year, month }: { seq: number; divisionCode: string } & Period): string {
  return `${pad(seq, 3)}/${divisionCode}/${period(year, month)}`;
}

/** The number written on the letter, e.g. 005/KI/UND/12.26 or 005/KI/UND/12.26/REV.1. */
export function formatLetterNumber({
  seq, divisionCode, archiveCode, year, month, revisionNo = 0,
}: { seq: number; divisionCode: string; archiveCode: string; revisionNo?: number } & Period): string {
  const number = `${pad(seq, 3)}/${divisionCode}/${archiveCode}/${period(year, month)}`;
  return revisionNo > 0 ? `${number}/REV.${revisionNo}` : number;
}

/**
 * Reserves a number for a division in the month of `now`. Must run inside a transaction.
 * The FOR UPDATE lock on the division's number_sequences row queues concurrent
 * submissions, so each gets a distinct number.
 */
export async function allocateNumber(
  conn: Db,
  { divisionId, divisionCode, now = new Date() }: { divisionId: number; divisionCode: string; now?: Date },
): Promise<NumberSlot> {
  const { year, month } = numberingPeriod(now);

  await conn.query(
    `INSERT INTO number_sequences (division_id, period_year, period_month, last_seq)
     VALUES (?, ?, ?, 0)
     ON DUPLICATE KEY UPDATE id = id`,
    [divisionId, year, month],
  );
  const [[sequence]] = await conn.query<RowDataPacket[]>(
    `SELECT id, last_seq FROM number_sequences
     WHERE division_id = ? AND period_year = ? AND period_month = ?
     FOR UPDATE`,
    [divisionId, year, month],
  );

  const [[recycled]] = await conn.query<RowDataPacket[]>(
    `SELECT id, seq FROM letter_numbers
     WHERE division_id = ? AND period_year = ? AND period_month = ? AND status = 'AVAILABLE'
     ORDER BY seq
     LIMIT 1
     FOR UPDATE`,
    [divisionId, year, month],
  );
  if (recycled) {
    await conn.query(`UPDATE letter_numbers SET status = 'RESERVED' WHERE id = ?`, [recycled.id]);
    return { id: recycled.id, seq: recycled.seq, year, month };
  }

  // FR-02: never hand out a sequence that already exists. last_seq is the counter, but if it
  // ever falls behind the issued numbers (manual edit, restore), continue after the highest
  // issued one instead of colliding with it. Safe because every insert holds the lock above.
  const [[{ maxSeq }]] = await conn.query<RowDataPacket[]>(
    `SELECT COALESCE(MAX(seq), 0) AS maxSeq FROM letter_numbers
     WHERE division_id = ? AND period_year = ? AND period_month = ?`,
    [divisionId, year, month],
  );
  const seq = Math.max(sequence.last_seq, maxSeq) + 1;
  const number = formatBaseNumber({ seq, divisionCode, year, month });
  await conn.query(`UPDATE number_sequences SET last_seq = ? WHERE id = ?`, [seq, sequence.id]);
  const [inserted] = await conn.query<ResultSetHeader>(
    `INSERT INTO letter_numbers (division_id, period_year, period_month, seq, number, status)
     VALUES (?, ?, ?, ?, ?, 'RESERVED')`,
    [divisionId, year, month, seq, number],
  );
  return { id: inserted.insertId, seq, year, month };
}

/** Puts a reserved number back into the pool (reject / cancel before signing). */
export async function releaseNumber(conn: Db, letterNumberId: number): Promise<void> {
  await conn.query(
    `UPDATE letter_numbers SET status = 'AVAILABLE' WHERE id = ? AND status = 'RESERVED'`,
    [letterNumberId],
  );
}

/** Marks a number as final; it is never recycled after this. */
export async function markNumberUsed(conn: Db, letterNumberId: number): Promise<void> {
  await conn.query(`UPDATE letter_numbers SET status = 'USED' WHERE id = ?`, [letterNumberId]);
}
