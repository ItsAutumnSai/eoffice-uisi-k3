// FR-12 / FR-08: the signed official PDF. The API part WIPES the database (see documents.test.ts).
import { PASSPHRASE, dir, makeP12 } from './signing.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import forge from 'node-forge';
import { config } from '@eoffice/shared/config.ts';
import type { LetterDoc } from '@eoffice/shared/letterContent.ts';
import { letter, startStack, type ApiResult, type Json, type Stack, type TestPool } from './helpers.ts';

const canReset = config.db.database.endsWith('_test') || process.env.ALLOW_DB_RESET === '1';
const FAILED = 'Pengesahan sertifikat digital gagal, sehingga status surat tidak berubah. Silakan coba lagi atau hubungi Administrator.';
const MISSING = 'File arsip tidak ditemukan, hubungi Administrator';

/** Checks the signature like a PDF reader: hash over the byte ranges, then the RSA signature. */
function verifySignature(pdf: Buffer): { valid: boolean; signer: string; coversAll: boolean } {
  const [, a, b, c, d] = pdf.toString('latin1').match(/\/ByteRange \[(\d+) (\d+) (\d+) (\d+)\]/)!.map(Number) as [number, number, number, number, number];
  const hex = pdf.subarray(a + b + 1, c - 1).toString('latin1');
  const der = Buffer.from(hex, 'hex').toString('binary');
  const p7 = forge.pkcs7.messageFromAsn1(forge.asn1.fromDer(der, { parseAllBytes: false } as never)) as Json;
  const { authenticatedAttributes, signature } = p7.rawCapture;
  const digest = createHash('sha256').update(pdf.subarray(a, a + b)).update(pdf.subarray(c, c + d)).digest('binary');
  const messageDigest = authenticatedAttributes
    .find((attr: Json) => forge.asn1.derToOid(attr.value[0].value) === forge.pki.oids.messageDigest).value[1].value[0].value;
  const set = forge.asn1.create(forge.asn1.Class.UNIVERSAL, forge.asn1.Type.SET, true, authenticatedAttributes);
  const md = forge.md.sha256.create().update(forge.asn1.toDer(set).getBytes());
  const cert = p7.certificates[0];
  let rsa = false;
  try { rsa = cert.publicKey.verify(md.digest().getBytes(), signature); } catch { /* invalid */ }
  return { valid: rsa && messageDigest === digest, signer: cert.subject.getField('CN').value, coversAll: a === 0 && c + d === pdf.length };
}

const printed = (content: LetterDoc, title = 'Undangan') => ({
  title, letter_title: null, form_code: 'F-01', category_name: 'Surat Undangan', archive_number: '001/KI/UND/12.26',
  division_name: 'Kantor Internasional', recipient_division_name: null, attachment: null,
  submitted_at: new Date(), signer_name: 'Kepala KI', content,
});

test('renders every kind of formatting, over several pages', async () => {
  const { renderLetterPdf } = await import('../services/document-service/src/services/letterPdf.ts');
  const p = (text: string) => ({ type: 'paragraph' as const, content: [{ type: 'text' as const, text }] });
  const pdf = (await renderLetterPdf(printed({
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: 'Agenda' }] },
      { type: 'paragraph', content: [
        { type: 'text', text: 'tebal ', marks: [{ type: 'bold' }] }, { type: 'text', text: 'miring', marks: [{ type: 'italic' }, { type: 'underline' }] },
        { type: 'hardBreak' }, { type: 'text', text: 'baris “dua” — é ş' }] },
      { type: 'paragraph' },
      { type: 'bulletList', content: [{ type: 'listItem', content: [p('satu'), { type: 'orderedList', attrs: { start: 3, type: 'a' }, content: [{ type: 'listItem', content: [p('tiga')] }] }] }] },
      { type: 'blockquote', content: [p('kutipan')] },
      ...Array.from({ length: 60 }, (_, i) => p(`Paragraf ${i}`)),
    ],
  }))).toString('latin1');
  assert.match(pdf, /^%PDF-/);
  assert.ok((pdf.match(/\/Type \/Page\b/g) ?? []).length >= 2);
  assert.match(pdf, /\/TransformMethod \/DocMDP/, 'locked against changes');
});

test('refuses characters the PDF font cannot print', async () => {
  const { renderLetterPdf } = await import('../services/document-service/src/services/letterPdf.ts');
  await assert.rejects(renderLetterPdf(printed(letter('Selamat 🎉') as LetterDoc)), /tidak dapat dicetak pada PDF: "🎉"/);
  await assert.rejects(renderLetterPdf(printed(letter('isi') as LetterDoc, '会议')), /tidak dapat dicetak/);
});

describe('official PDF (FR-12, FR-08)', { skip: !canReset && 'set DB_NAME=*_test or ALLOW_DB_RESET=1' }, () => {
  let stack: Stack;
  let pool: TestPool;
  const tokens: Record<string, string> = {};
  const users: Record<string, Json> = {};

  async function api(who: string | null, method: string, path: string, body?: unknown): Promise<ApiResult> {
    const res = await fetch(stack.url(path), {
      method,
      headers: { 'content-type': 'application/json', ...(who && { authorization: `Bearer ${tokens[who]}` }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  }
  const download = async (who: string, id: number) => {
    const res = await fetch(stack.url(`/api/documents/${id}/pdf`), { headers: { authorization: `Bearer ${tokens[who]}` } });
    return { status: res.status, headers: res.headers, file: Buffer.from(await res.arrayBuffer()) };
  };
  const errorOf = (r: { file: Buffer }) => JSON.parse(r.file.toString()).error;
  async function submitted(who = 'kiStaff', title = 'Undangan rapat', content = letter('Isi surat')) {
    const { body } = await api(who, 'POST', '/api/documents', { title, content, category_id: 1 });
    const res = await api(who, 'POST', `/api/documents/${body.data.id}/submit`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body.data;
  }
  async function approved(title?: string) {
    const doc = await submitted('kiStaff', title);
    const res = await api('kiHead', 'POST', `/api/documents/${doc.id}/approve`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body.data;
  }
  const row = async (id: number) => (await pool.query('SELECT * FROM documents WHERE id = ?', [id]))[0][0];
  const storedFiles = async () => (await readdir(config.pdf.storageDir, { recursive: true }).catch(() => [])).filter((f) => f.endsWith('.pdf')).length;
  const downloads = async (id: number) => (await pool.query('SELECT user_id, downloaded_at FROM document_downloads WHERE document_id = ? ORDER BY id', [id]))[0];

  before(async () => {
    const { migrate } = await import('../scripts/migrate.ts');
    const { seed, DUMMY_PASSWORD } = await import('../scripts/seed.ts');
    await migrate({ fresh: true, log: () => {} });
    await seed({ log: () => {} });
    pool = (await import('@eoffice/shared/db.ts')).pool as unknown as TestPool;
    stack = await startStack();
    for (const [key, email] of Object.entries({
      kiHead: 'ki.kepala@uisi.test', kiStaff: 'ki.staf@uisi.test', kiStaff2: 'ki.staf2@uisi.test',
      keuStaff: 'keu.staf@uisi.test', sdmStaff: 'sdm.staf@uisi.test', kmhs: 'kemahasiswaan@uisi.test',
    })) {
      const { body } = await api(null, 'POST', '/api/auth/login', { email, password: DUMMY_PASSWORD });
      tokens[key] = body.token;
      users[key] = body.user;
    }
  });

  after(async () => {
    await stack?.close();
    await pool?.end();
  });

  test('approval stores a validly signed PDF, and the download is exactly that file', async () => {
    const doc = await approved();
    assert.equal(doc.pdf_available, true);
    assert.ok(!('pdf_path' in doc) && !('pdf_sha256' in doc), 'the location stays on the server');

    const res = await download('kiStaff', doc.id);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'application/pdf');
    assert.equal(res.headers.get('content-disposition'), `attachment; filename="${doc.archive_number.replaceAll('/', '-')}.pdf"`);
    assert.match(res.headers.get('cache-control')!, /no-store/);

    const { pdf_path: stored, pdf_sha256: hash } = await row(doc.id);
    assert.ok(res.file.equals(await readFile(path.join(config.pdf.storageDir, stored))));
    assert.equal(createHash('sha256').update(res.file).digest('hex'), hash);
    assert.deepEqual(verifySignature(res.file), { valid: true, signer: 'E-Office UISI (uji)', coversAll: true });

    const forged = Buffer.from(res.file);
    forged[forged.length - 3000]! ^= 1; // in the signed content, not in the signature itself
    assert.equal(verifySignature(forged).valid, false, 'any change breaks the signature');
  });

  test('records who downloaded and when, and only successful downloads', async () => {
    const doc = await approved();
    await download('kiStaff', doc.id);
    await download('kiHead', doc.id);
    await download('sdmStaff', doc.id);
    const rows = await downloads(doc.id);
    assert.deepEqual(rows.map((r: Json) => r.user_id), [users.kiStaff.id, users.kiHead.id]);
    assert.ok(rows.every((r: Json) => Math.abs(Date.now() - r.downloaded_at) < 60_000));
  });

  test('only those who may open the letter can download it', async () => {
    const doc = await approved();
    assert.equal((await download('kiStaff2', doc.id)).status, 200);
    assert.equal((await download('kmhs', doc.id)).status, 200);
    assert.equal((await download('keuStaff', doc.id)).status, 403);
    assert.equal((await api('kiStaff', 'POST', `/api/documents/${doc.id}/korin`, { division_id: users.keuStaff.division_id })).status, 201);
    assert.equal((await download('keuStaff', doc.id)).status, 200, 'after receiving it as KORIN');
    assert.equal((await download('sdmStaff', doc.id)).status, 403);
    assert.equal((await api(null, 'GET', `/api/documents/${doc.id}/pdf`)).status, 401);
    assert.equal((await download('kiStaff', 999_999)).status, 404);
  });

  test('a letter that is not approved has no PDF', async () => {
    const doc = await submitted();
    assert.equal(doc.pdf_available, false);
    const res = await download('kiStaff', doc.id);
    assert.equal(res.status, 409);
    assert.equal(errorOf(res), 'PDF resmi hanya tersedia untuk surat yang sudah disetujui');
  });

  test('a missing file gives the required message and turns the button off', async () => {
    const doc = await approved();
    const { pdf_path: stored } = await row(doc.id);
    await rm(path.join(config.pdf.storageDir, stored));
    const old = await approved();
    await pool.query('UPDATE documents SET pdf_path = NULL, pdf_sha256 = NULL WHERE id = ?', [old.id]); // approved before this feature
    for (const { id } of [doc, old]) {
      const res = await download('kiStaff', id);
      assert.equal(res.status, 404);
      assert.equal(errorOf(res), MISSING);
      assert.equal((await api('kiStaff', 'GET', `/api/documents/${id}`)).body.data.pdf_available, false);
      assert.equal((await downloads(id)).length, 0);
    }
  });

  test('a file changed on disk is not handed out', async () => {
    const doc = await approved();
    const file = path.join(config.pdf.storageDir, (await row(doc.id)).pdf_path);
    await writeFile(file, Buffer.concat([await readFile(file), Buffer.from('x')]));
    const res = await download('kiStaff', doc.id);
    assert.equal(res.status, 500);
    assert.equal(errorOf(res), 'File arsip tidak sama dengan dokumen yang disahkan, hubungi Administrator');
    assert.equal((await downloads(doc.id)).length, 0);
  });

  test('when signing or storing fails nothing changes, and approving again works', async (t) => {
    t.mock.method(console, 'error', () => {}); // the cause is logged on the server
    const good = { ...config.pdf };
    const day = 86_400_000;
    const blocker = path.join(dir, 'not-a-folder');
    await writeFile(blocker, '');
    const broken: [string, Partial<typeof config.pdf>][] = [
      ['no certificate set', { p12Path: '' }],
      ['certificate file missing', { p12Path: path.join(dir, 'none.p12') }],
      ['wrong passphrase', { passphrase: `${PASSPHRASE}!` }],
      ['expired certificate', { p12Path: makeP12('expired', { from: new Date(Date.now() - 2 * day), to: new Date(Date.now() - day) }) }],
      ['storage not writable', { storageDir: path.join(blocker, 'letters') }],
    ];
    const doc = await submitted();
    const [[keu]] = await pool.query("SELECT id FROM divisions WHERE code = 'KEU'");
    await pool.query('UPDATE documents SET recipient_division_id = ? WHERE id = ?', [keu.id, doc.id]);
    const sent = async () => (await pool.query('SELECT id FROM document_recipients WHERE document_id = ?', [doc.id]))[0].length;
    const files = await storedFiles();
    for (const [why, settings] of broken) {
      Object.assign(config.pdf, settings);
      try {
        const res = await api('kiHead', 'POST', `/api/documents/${doc.id}/approve`);
        assert.equal(res.status, 503, why);
        assert.equal(res.body.error, FAILED);
      } finally {
        Object.assign(config.pdf, good);
      }
      const after = await row(doc.id);
      assert.equal(after.status, 'SUBMITTED', why);
      assert.equal(after.pdf_path, null);
      const [[number]] = await pool.query('SELECT status FROM letter_numbers WHERE id = ?', [after.letter_number_id]);
      assert.equal(number.status, 'RESERVED');
      assert.equal(await sent(), 0, 'not sent to the destination division');
      const [logs] = await pool.query(`SELECT id FROM document_logs WHERE document_id = ? AND action_type IN ('APPROVE', 'SEND_KORIN')`, [doc.id]);
      const [notes] = await pool.query('SELECT id FROM notifications WHERE document_id = ?', [doc.id]);
      assert.equal(logs.length + notes.length, 0, 'no history or notification of an approval that did not happen');
    }
    assert.equal(await storedFiles(), files, 'no files left behind');
    assert.equal((await api('kiHead', 'POST', `/api/documents/${doc.id}/approve`)).status, 200);
    assert.equal(await sent(), 1);
  });

  test('a letter with an unprintable character is refused with the reason', async () => {
    const doc = await submitted('kiStaff', 'Pesta', letter('Selamat 🎉'));
    const res = await api('kiHead', 'POST', `/api/documents/${doc.id}/approve`);
    assert.equal(res.status, 422);
    assert.match(res.body.error, /🎉/);
    assert.equal((await row(doc.id)).status, 'SUBMITTED');
  });

  test('the approved letter is locked', async () => {
    const doc = await approved();
    assert.equal((await api('kiStaff', 'PATCH', `/api/documents/${doc.id}`, { title: 'Diubah' })).status, 409);
    assert.equal((await api('kiStaff', 'POST', `/api/documents/${doc.id}/cancel`)).status, 409);
    assert.equal((await api('kiHead', 'POST', `/api/documents/${doc.id}/approve`)).status, 409, 'no second PDF');
  });

  test('a head cannot approve their own letter and is not reminded of it', async () => {
    const doc = await submitted('kiHead', 'Surat kepala');
    const res = await api('kiHead', 'POST', `/api/documents/${doc.id}/approve`);
    assert.equal(res.status, 403);
    assert.equal(res.body.error, 'Wewenang ditolak: Anda tidak dapat menyetujui surat yang Anda buat sendiri');
    assert.equal((await row(doc.id)).status, 'SUBMITTED');
    await pool.query('UPDATE documents SET submitted_at = UTC_TIMESTAMP() - INTERVAL 30 HOUR WHERE id = ?', [doc.id]);
    const { sendPendingReminders } = await import('../services/document-service/src/services/notifications.ts');
    await sendPendingReminders();
    const { data } = (await api('kiHead', 'GET', '/api/notifications')).body;
    assert.ok(!data.some((n: Json) => n.document_id === doc.id));
  });

  test('the certificate and the storage folder are not reachable over HTTP', async () => {
    const { pdf_path: stored } = await row((await approved()).id);
    for (const url of [`/api/documents/${stored}`, '/api/documents/sign.p12', '/api/documents/..%2F..%2Fsign.p12/pdf']) {
      assert.equal((await api('kiStaff', 'GET', url)).status, 404, url);
    }
  });
});
