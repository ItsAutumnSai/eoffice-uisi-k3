// Letter and template bodies move from HTML text to the TipTap (ProseMirror) JSON document
// the editor works with, in MySQL JSON columns. Existing HTML bodies are converted here,
// which is why this migration is TypeScript rather than SQL.
import type { Connection, RowDataPacket } from 'mysql2/promise';
import { htmlToLetterDoc } from '@eoffice/shared/letterContent.ts';

const COMMENT = 'Letter body: TipTap (ProseMirror) JSON document';

async function convert(conn: Connection, table: string, nullable: boolean): Promise<void> {
  await conn.query(`ALTER TABLE ${table} ADD COLUMN content_json JSON NULL AFTER content`);
  const [rows] = await conn.query<RowDataPacket[]>(`SELECT id, content FROM ${table}`);
  for (const { id, content } of rows) {
    const doc = htmlToLetterDoc(content);
    await conn.query(`UPDATE ${table} SET content_json = ? WHERE id = ?`, [doc && JSON.stringify(doc), id]);
  }
  await conn.query(
    `ALTER TABLE ${table}
       DROP COLUMN content,
       CHANGE COLUMN content_json content JSON ${nullable ? 'NULL' : 'NOT NULL'} COMMENT '${COMMENT}'`,
  );
}

export async function up(conn: Connection): Promise<void> {
  await convert(conn, 'documents', true);
  await convert(conn, 'letter_templates', false);
}
