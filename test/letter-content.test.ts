// The letter body format: the API validator, and the conversion of bodies saved as HTML
// before content was stored as JSON (db/migrations/009_content_as_json.ts).
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, test } from 'node:test';
import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { htmlToLetterDoc, letterDoc, letterText } from '@eoffice/shared/letterContent.ts';

// The editor's schema (web/src/lib/letterEditor.ts): converted bodies must load in it.
const schema = getSchema([StarterKit.configure({
  heading: { levels: [3] }, code: false, codeBlock: false, strike: false, horizontalRule: false, link: false,
})]);

function convert(html: string) {
  const doc = htmlToLetterDoc(html)!;
  schema.nodeFromJSON(doc).check();
  assert.ok(letterDoc('content').safeParse(doc).success, 'accepted by the API');
  return doc;
}

const p = (...content: unknown[]) => (content.length ? { type: 'paragraph', content } : { type: 'paragraph' });
const t = (text: string, ...marks: string[]) => (marks.length ? { type: 'text', text, marks: marks.map((type) => ({ type })) } : { type: 'text', text });

describe('letter content', () => {
  test('converts what the editor used to save', () => {
    assert.deepEqual(
      convert('<h3>Undangan</h3><p>Dengan <strong>hormat</strong>,<br>kami <em><u>mengundang</u></em></p>'
        + '<ul><li><p>satu</p></li><li><p>dua &amp; tiga</p></li></ul><ol><li><p>a</p></li></ol>'
        + '<blockquote><p>kutipan</p></blockquote><p></p>').content,
      [
        { type: 'heading', attrs: { level: 3 }, content: [t('Undangan')] },
        p(t('Dengan '), t('hormat', 'bold'), t(','), { type: 'hardBreak' }, t('kami '), t('mengundang', 'italic', 'underline')),
        { type: 'bulletList', content: [{ type: 'listItem', content: [p(t('satu'))] }, { type: 'listItem', content: [p(t('dua & tiga'))] }] },
        { type: 'orderedList', attrs: { start: 1, type: null }, content: [{ type: 'listItem', content: [p(t('a'))] }] },
        { type: 'blockquote', content: [p(t('kutipan'))] },
        p(),
      ],
    );
  });

  test('handles loose and unexpected markup', () => {
    assert.deepEqual(convert('teks <b>lepas</b>').content, [p(t('teks '), t('lepas', 'bold'))]);
    assert.deepEqual(convert('<div>baris</div><h2>Judul</h2>').content, [p(t('baris')), { type: 'heading', attrs: { level: 3 }, content: [t('Judul')] }]);
    assert.deepEqual(convert('<p>a<script>alert(1)</script><span style="x">b</span></p>').content, [p(t('ab'))]);
    assert.deepEqual(convert('<p>  banyak \n  spasi&nbsp;</p>').content, [p(t('banyak spasi '))]);
    assert.deepEqual(convert('<ul><li>tanpa p</li><li></li></ul>').content, [{
      type: 'bulletList', content: [{ type: 'listItem', content: [p(t('tanpa p'))] }, { type: 'listItem', content: [p()] }],
    }]);
    assert.deepEqual(convert('<p><br></p><p>a<br></p>').content, [p(), p(t('a'))]);
    assert.deepEqual(convert('').content, [p()]);
    assert.equal(htmlToLetterDoc(null), null);
  });

  test('converts the KORIN starter template', async () => {
    const sql = await readFile(new URL('../db/migrations/006_letter_templates.sql', import.meta.url), 'utf8');
    const html = [...sql.matchAll(/^\s*'(<.*>)',?$/gm)].map((m) => m[1]).join('');
    const doc = convert(html);
    assert.equal(doc.content.length, 5);
    assert.equal(doc.content[2]!.type, 'orderedList');
    assert.match(letterText(doc), /^Dengan hormat, Sehubungan dengan/);
  });

  test('letterText ignores formatting and finds empty letters', () => {
    assert.equal(letterText(htmlToLetterDoc('<p><br></p><p> </p>')), '');
    assert.equal(letterText(htmlToLetterDoc('<p>a</p><ul><li><p>b</p></li></ul>')), 'a b');
    assert.equal(letterText(null), '');
  });
});
