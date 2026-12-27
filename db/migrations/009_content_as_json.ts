// Letter and template bodies move from HTML text to the TipTap (ProseMirror) JSON document
// the editor works with, in MySQL JSON columns. Existing HTML bodies are converted here,
// which is why this migration is TypeScript rather than SQL.
import type { Connection, RowDataPacket } from 'mysql2/promise';
import { htmlToLetterDoc, letterDoc, type LetterDoc } from '@eoffice/shared/letterContent.ts';

const COMMENT = 'Letter body: TipTap (ProseMirror) JSON document';

const validDoc = letterDoc('content');

/** The letter document stored as JSON text, or null when the text is not one. */
function parseDoc(text: string | undefined): LetterDoc | null {
  if (!text?.trimStart().startsWith('{')) return null;
  try {
    const result = validDoc.safeParse(JSON.parse(text));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

/** The text of a document that is one paragraph holding one plain text node. */
function soleText(doc: LetterDoc): string | undefined {
  const [block] = doc.content;
  if (doc.content.length !== 1 || block?.type !== 'paragraph' || block.content?.length !== 1) return undefined;
  const [inline] = block.content;
  return inline?.type === 'text' && !inline.marks?.length ? inline.text : undefined;
}

/**
 * The JSON document for a stored body. Bodies saved by the new app before this migration ran
 * are already JSON text and are kept. If such a body was then opened in the editor, the JSON
 * was shown as text and saved inside a paragraph: that wrapping is removed.
 */
function toDoc(content: string | null): LetterDoc | null {
  let doc = parseDoc(content ?? undefined);
  if (!doc) return htmlToLetterDoc(content);
  for (let inner = parseDoc(soleText(doc)); inner; inner = parseDoc(soleText(doc))) doc = inner;
  return doc;
}

async function convert(conn: Connection, table: string, nullable: boolean): Promise<void> {
  await conn.query(`ALTER TABLE ${table} ADD COLUMN content_json JSON NULL AFTER content`);
  const [rows] = await conn.query<RowDataPacket[]>(`SELECT id, content FROM ${table}`);
  for (const { id, content } of rows) {
    const doc = toDoc(content);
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
