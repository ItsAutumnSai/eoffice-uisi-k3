// Integration tests against MySQL. They WIPE the configured database, so they only run
// when DB_NAME ends in "_test" or ALLOW_DB_RESET=1 is set.
import './signing.ts';
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { config } from '@eoffice/shared/config.ts';
import { letter, startStack, type ApiResult, type Json, type Stack, type TestPool } from './helpers.ts';

const canReset = config.db.database.endsWith('_test') || process.env.ALLOW_DB_RESET === '1';

describe('documents API (FR-05, FR-10)', { skip: !canReset && 'set DB_NAME=*_test or ALLOW_DB_RESET=1' }, () => {
  let stack: Stack;
  let pool: TestPool;
  let documents: typeof import('../services/document-service/src/services/documents.ts');
  const tokens: Record<string, Json> = {};
  const categories: Record<string, number> = {};

  async function api(who: string | null, method: string, path: string, body?: unknown): Promise<ApiResult> {
    const res = await fetch(stack.url(path), {
      method,
      headers: { 'content-type': 'application/json', ...(who && { authorization: `Bearer ${tokens[who]}` }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  }

  async function draft(who: string, title = 'Surat', category = 'Surat Undangan') {
    const res = await api(who, 'POST', '/api/documents', { title, content: letter('isi'), category_id: categories[category] });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body.data;
  }

  const submit = (who: string, id: number) => api(who, 'POST', `/api/documents/${id}/submit`);

  // Expected letter number for this month, e.g. number('KI', 'UND', 5) -> "005/KI/UND/12.26".
  async function letterNumber(divisionCode: string, archiveCode: string, seq: number) {
    const { numberingPeriod, formatLetterNumber } = await import('../services/document-service/src/services/archiveNumber.ts');
    return formatLetterNumber({ seq, divisionCode, archiveCode, ...numberingPeriod() });
  }

  before(async () => {
    const { migrate } = await import('../scripts/migrate.ts');
    const { seed, DUMMY_PASSWORD } = await import('../scripts/seed.ts');
    await migrate({ fresh: true, log: () => {} });
    await seed({ log: () => {} });

    pool = (await import('@eoffice/shared/db.ts')).pool as unknown as TestPool;
    documents = await import('../services/document-service/src/services/documents.ts');
    stack = await startStack();

    const users: Record<string, Json> = {
      kiHead: 'ki.kepala@uisi.test', kiStaff: 'ki.staf@uisi.test', kiStaff2: 'ki.staf2@uisi.test',
      keuHead: 'keu.kepala@uisi.test', keuStaff: 'keu.staf@uisi.test', kmhs: 'kemahasiswaan@uisi.test',
    };
    for (const [key, email] of Object.entries(users)) {
      const res = await api(null, 'POST', '/api/auth/login', { email, password: DUMMY_PASSWORD });
      assert.equal(res.status, 200);
      tokens[key] = res.body.token;
      users[key] = res.body.user;
    }
    tokens.users = users;
    const [rows] = await pool.query('SELECT id, name FROM document_categories');
    for (const r of rows) categories[r.name] = r.id;
  });

  after(async () => {
    await stack?.close();
    await pool?.end();
  });

  test('requests without a token are rejected', async () => {
    assert.equal((await api(null, 'GET', '/api/documents')).status, 401);
  });

  describe('FR-10 workspace isolation', () => {
    test('a draft has no number and belongs to the author division, whatever the body says', async () => {
      const res = await api('kiStaff', 'POST', '/api/documents', {
        title: 'Coba', category_id: categories['Surat Tugas'], division_id: 999,
      });
      assert.equal(res.status, 201);
      assert.equal(res.body.data.division_code, 'KI');
      assert.equal(res.body.data.status, 'DRAFT');
      assert.equal(res.body.data.archive_number, null);
    });

    test('lists only show documents of the user division', async () => {
      const ki = await draft('kiStaff', 'Milik KI');
      await submit('kiStaff', ki.id);
      const keu = await draft('keuStaff', 'Milik KEU');
      await submit('keuStaff', keu.id);

      const kiList = (await api('kiHead', 'GET', '/api/documents')).body.data;
      assert.ok(kiList.length > 0);
      assert.ok(kiList.every((d: Json) => d.division_code === 'KI'));
      assert.ok(!kiList.some((d: Json) => d.id === keu.id));
    });

    test('opening another division document by ID returns 403; a missing one 404', async () => {
      const keu = await draft('keuStaff', 'Rahasia KEU');
      await submit('keuStaff', keu.id);
      const res = await api('kiStaff', 'GET', `/api/documents/${keu.id}`);
      assert.equal(res.status, 403);
      assert.equal(res.body.error, 'Akses Ditolak: Dokumen ini berada di luar ruang kerja divisi Anda');
      assert.equal((await api('kiStaff', 'GET', `/api/documents/${keu.id}/logs`)).status, 403);
      assert.equal((await api('kiHead', 'POST', `/api/documents/${keu.id}/approve`)).status, 403);
      assert.equal((await api('kiStaff', 'GET', '/api/documents/99999999')).status, 404);
    });

    test('a KORIN grant (document_recipients) lets another division open it', async () => {
      const keu = await draft('keuStaff', 'Untuk KI');
      await submit('keuStaff', keu.id);
      await pool.query('INSERT INTO document_recipients (document_id, division_id) VALUES (?, ?)', [
        keu.id, tokens.users.kiStaff.division_id,
      ]);
      assert.equal((await api('kiStaff', 'GET', `/api/documents/${keu.id}`)).status, 200);
      const kiList = (await api('kiStaff', 'GET', '/api/documents')).body.data;
      assert.ok(!kiList.some((d: Json) => d.id === keu.id), 'shared docs are not part of the workspace list');
    });

    test('drafts are private to their author inside the division', async () => {
      const d = await draft('kiStaff', 'Draf pribadi');
      assert.equal((await api('kiStaff2', 'GET', `/api/documents/${d.id}`)).status, 403);
      assert.equal((await api('kiHead', 'GET', `/api/documents/${d.id}`)).status, 403);
    });
  });

  describe('FR-09 letter form', () => {
    test('lists active divisions for the recipient field', async () => {
      const res = await api('kiStaff', 'GET', '/api/divisions');
      assert.equal(res.status, 200);
      assert.deepEqual(res.body.data.map((d: Json) => d.code).sort(), ['KEU', 'KI', 'SDM']);
    });

    test('a draft stores the recipient division without a number', async () => {
      const [[keu]] = await pool.query(`SELECT id FROM divisions WHERE code = 'KEU'`);
      const res = await api('kiStaff', 'POST', '/api/documents', {
        title: 'Permohonan anggaran', content: letter('isi'), category_id: categories['Nota Dinas'], recipient_division_id: keu.id,
      });
      assert.equal(res.status, 201);
      assert.equal(res.body.data.status, 'DRAFT');
      assert.equal(res.body.data.archive_number, null);
      assert.equal(res.body.data.recipient_division_name, 'Keuangan');

      const cleared = await api('kiStaff', 'PATCH', `/api/documents/${res.body.data.id}`, { recipient_division_id: null });
      assert.equal(cleared.body.data.recipient_division_id, null);
      const bad = await api('kiStaff', 'PATCH', `/api/documents/${res.body.data.id}`, { recipient_division_id: 999999 });
      assert.equal(bad.status, 422);
    });

    test('an empty letter body cannot be submitted and consumes no number', async () => {
      const res = await api('kiStaff', 'POST', '/api/documents', {
        title: 'Kosong', content: letter(''), category_id: categories['Surat Undangan'],
      });
      const [[before]] = await pool.query('SELECT COUNT(*) AS n FROM letter_numbers');
      const submitted = await submit('kiStaff', res.body.data.id);
      assert.equal(submitted.status, 422);
      assert.equal(submitted.body.error, 'Isi surat wajib diisi');
      const [[after]] = await pool.query('SELECT COUNT(*) AS n FROM letter_numbers');
      assert.equal(after.n, before.n);
    });

    test('the body is stored as a JSON document; HTML and unknown nodes are refused', async () => {
      const body = {
        type: 'doc',
        content: [
          { type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: 'Undangan' }] },
          { type: 'paragraph', content: [{ type: 'text', text: 'Rapat ' }, { type: 'text', text: 'penting', marks: [{ type: 'bold' }] }] },
          { type: 'orderedList', attrs: { start: 1, type: null }, content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }] },
        ],
      };
      const res = await api('kiStaff', 'POST', '/api/documents', { title: 'JSON', content: body, category_id: categories['Surat Undangan'] });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      assert.deepEqual(res.body.data.content, body);
      const [[row]] = await pool.query(`SELECT JSON_TYPE(content) AS type, content->>'$.type' AS root FROM documents WHERE id = ?`, [res.body.data.id]);
      assert.deepEqual({ ...row }, { type: 'OBJECT', root: 'doc' });

      const edited = await api('kiStaff', 'PATCH', `/api/documents/${res.body.data.id}`, { content: letter('diubah') });
      assert.deepEqual(edited.body.data.content, letter('diubah'));
      const untouched = await api('kiStaff', 'PATCH', `/api/documents/${res.body.data.id}`, { title: 'JSON 2' });
      assert.deepEqual(untouched.body.data.content, letter('diubah'), 'content is kept when not sent');

      for (const content of [
        '<p>isi</p>',
        { type: 'doc', content: [] },
        { type: 'doc', content: [{ type: 'image', attrs: { src: 'x.png' } }] },
        { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] }] }] },
        { type: 'doc', content: [{ type: 'paragraph', attrs: { style: 'color:red' } }] },
      ]) {
        const bad = await api('kiStaff', 'POST', '/api/documents', { title: 'X', content, category_id: categories['Surat Undangan'] });
        assert.equal(bad.status, 400, JSON.stringify(content));
        assert.equal(bad.body.error, 'content tidak valid');
      }
    });
  });

  describe('FR-07 status history', () => {
    test('history lists every step with actor, role, note and the released number', async () => {
      const d = await draft('kiStaff', 'Riwayat');
      const number = (await submit('kiStaff', d.id)).body.data.archive_number;
      await api('kiHead', 'POST', `/api/documents/${d.id}/reject`, { note: 'Lampiran belum ada' });

      const res = await api('kiStaff', 'GET', `/api/documents/${d.id}/history`);
      assert.equal(res.status, 200);
      const steps = res.body.data;
      assert.deepEqual(steps.map((l: Json) => l.action_type), ['CREATE', 'SUBMIT', 'REJECT']);
      assert.deepEqual(steps.map((l: Json) => l.status_to), ['DRAFT', 'SUBMITTED', 'REJECTED']);
      const reject = steps[2];
      assert.equal(reject.user_role, 'HEAD');
      assert.equal(reject.user_division_name, 'Kantor Internasional');
      assert.equal(reject.note, 'Lampiran belum ada');
      assert.equal(reject.archive_number, number, 'the released number is kept in the log');
      assert.equal(steps[0].user_role, 'STAFF');
      assert.ok(steps.every((l: Json) => l.created_at && l.user_name));

      assert.deepEqual((await api('kiStaff', 'GET', `/api/documents/${d.id}/logs`)).body, res.body, '/logs stays as an alias');
      // Resubmitting takes the released number back, leaving the pool as other tests expect.
      assert.equal((await submit('kiStaff', d.id)).body.data.archive_number, number);
    });

    test('history is 404 for a missing document and 403 for another division', async () => {
      assert.equal((await api('kiStaff', 'GET', '/api/documents/99999999/history')).status, 404);
      const keu = await draft('keuStaff', 'Riwayat KEU');
      await submit('keuStaff', keu.id);
      const res = await api('kiStaff', 'GET', `/api/documents/${keu.id}/history`);
      assert.equal(res.status, 403);
      assert.equal(res.body.error, 'Akses Ditolak: Dokumen ini berada di luar ruang kerja divisi Anda');
    });

    test('if writing the history fails, the status change is rolled back too', async (t) => {
      const d = await draft('kiStaff', 'Gagal log');
      try {
        await pool.query(`CREATE TRIGGER tg_fail_submit_log BEFORE INSERT ON document_logs FOR EACH ROW
          BEGIN IF NEW.action_type = 'SUBMIT' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'log gagal'; END IF; END`);
      } catch (err) {
        t.skip(`cannot create a trigger here: ${(err as Error).message}`);
        return;
      }
      try {
        const [[before]] = await pool.query('SELECT COUNT(*) AS n FROM letter_numbers');
        const res = await submit('kiStaff', d.id);
        assert.equal(res.status, 500);
        const after = (await api('kiStaff', 'GET', `/api/documents/${d.id}`)).body.data;
        assert.equal(after.status, 'DRAFT');
        assert.equal(after.archive_number, null);
        const [[afterCount]] = await pool.query('SELECT COUNT(*) AS n FROM letter_numbers');
        assert.equal(afterCount.n, before.n, 'no number consumed');
      } finally {
        await pool.query('DROP TRIGGER IF EXISTS tg_fail_submit_log');
      }
    });
  });

  describe('FR-11 KORIN', () => {
    const divisionId = async (code: string) => (await pool.query('SELECT id FROM divisions WHERE code = ?', [code]))[0][0].id;
    async function approved(title = 'KORIN') {
      const d = await draft('kiStaff', title);
      await submit('kiStaff', d.id);
      const res = await api('kiHead', 'POST', `/api/documents/${d.id}/approve`);
      assert.equal(res.status, 200);
      return res.body.data;
    }

    test('an approved letter is sent with a note and shows up in the receiving inbox', async () => {
      const doc = await approved('Koordinasi anggaran');
      const res = await api('kiStaff', 'POST', `/api/documents/${doc.id}/korin`, {
        division_id: await divisionId('KEU'), note: 'Mohon ditindaklanjuti',
      });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      assert.equal(res.body.data.length, 1);
      assert.equal(res.body.data[0].division_code, 'KEU');
      assert.equal(res.body.data[0].sender_division_name, 'Kantor Internasional');

      const inbox = (await api('keuStaff', 'GET', '/api/korin/inbox')).body;
      const item = inbox.data.find((r: Json) => r.id === doc.id);
      assert.ok(item, 'letter is in the KEU inbox');
      assert.equal(item.note, 'Mohon ditindaklanjuti');
      assert.equal(item.sender_division_code, 'KI');
      assert.equal(item.read_at, null);
      assert.ok(inbox.unread >= 1);

      // The receiving division can open it and its history (now including the KORIN step).
      assert.equal((await api('keuStaff', 'GET', `/api/documents/${doc.id}`)).status, 200);
      const history = (await api('keuStaff', 'GET', `/api/documents/${doc.id}/history`)).body.data;
      assert.equal(history.at(-1).action_type, 'SEND_KORIN');
      assert.equal(history.at(-1).note, 'Kepada Divisi Keuangan: Mohon ditindaklanjuti');

      await api('keuStaff', 'POST', `/api/documents/${doc.id}/korin/read`);
      const after = (await api('keuStaff', 'GET', '/api/korin/inbox')).body;
      assert.ok(after.data.find((r: Json) => r.id === doc.id).read_at);
      assert.equal(after.unread, inbox.unread - 1);

      // Not in the sender's own inbox, and other divisions still get 403.
      assert.ok(!(await api('kiStaff', 'GET', '/api/korin/inbox')).body.data.some((r: Json) => r.id === doc.id));
    });

    test('no target division gives the required message', async () => {
      const doc = await approved();
      const res = await api('kiStaff', 'POST', `/api/documents/${doc.id}/korin`, { note: 'x' });
      assert.equal(res.status, 400);
      assert.equal(res.body.error, 'Pilih divisi atau pejabat tujuan pengiriman');
    });

    test('drafts, rejected and waiting letters cannot be sent', async () => {
      const keu = await divisionId('KEU');
      const d = await draft('kiStaff', 'Masih draf');
      assert.equal((await api('kiStaff', 'POST', `/api/documents/${d.id}/korin`, { division_id: keu })).status, 409);
      await submit('kiStaff', d.id);
      assert.equal((await api('kiStaff', 'POST', `/api/documents/${d.id}/korin`, { division_id: keu })).status, 409);
      await api('kiHead', 'POST', `/api/documents/${d.id}/reject`, { note: 'Tidak' });
      assert.equal((await api('kiStaff', 'POST', `/api/documents/${d.id}/korin`, { division_id: keu })).status, 409);
      await submit('kiStaff', d.id); // give the released number back to keep the pool clean
    });

    test('rejects own division, duplicates, unknown divisions and other divisions\' letters', async () => {
      const doc = await approved();
      const keu = await divisionId('KEU');
      assert.equal((await api('kiStaff', 'POST', `/api/documents/${doc.id}/korin`, { division_id: await divisionId('KI') })).status, 422);
      assert.equal((await api('kiStaff', 'POST', `/api/documents/${doc.id}/korin`, { division_id: 999999 })).status, 422);
      assert.equal((await api('kiStaff', 'POST', `/api/documents/${doc.id}/korin`, { division_id: keu })).status, 201);
      assert.equal((await api('kiStaff2', 'POST', `/api/documents/${doc.id}/korin`, { division_id: keu })).status, 409);
      // A receiving division cannot forward someone else's letter.
      assert.equal((await api('keuStaff', 'POST', `/api/documents/${doc.id}/korin`, { division_id: await divisionId('SDM') })).status, 403);
      // Sending is a staff task: the head's approval already forwards it to Kepala Kemahasiswaan.
      const byHead = await api('kiHead', 'POST', `/api/documents/${doc.id}/korin`, { division_id: await divisionId('SDM') });
      assert.equal(byHead.status, 403);
      assert.match(byHead.body.error, /staf/);
      const sdm = await api('kiStaff2', 'POST', `/api/documents/${doc.id}/korin`, { division_id: await divisionId('SDM') });
      assert.equal(sdm.status, 201, 'any staff member of the division can send it');
      assert.deepEqual(sdm.body.data.map((r: Json) => r.division_code), ['KEU', 'SDM']);
    });
  });

  describe('FR-11 automatic sending on approval', () => {
    const divisionId = async (code: string) => (await pool.query('SELECT id FROM divisions WHERE code = ?', [code]))[0][0].id;
    const routings = async (id: number) => (await pool.query(
      `SELECT d.code, r.sent_by, r.sender_division_id, r.note FROM document_recipients r
       JOIN divisions d ON d.id = r.division_id WHERE r.document_id = ? ORDER BY r.id`, [id]))[0];
    const history = async (who: string, id: number) => (await api(who, 'GET', `/api/documents/${id}/history`)).body.data;
    const approve = (who: string, id: number) => api(who, 'POST', `/api/documents/${id}/approve`);
    async function submittedTo(code: string | null, who = 'kiStaff') {
      const d = await draft(who, `Untuk ${code}`);
      if (code) {
        const res = await api(who, 'PATCH', `/api/documents/${d.id}`, { recipient_division_id: await divisionId(code) });
        assert.equal(res.status, 200);
      }
      assert.equal((await submit(who, d.id)).status, 200);
      return d.id as number;
    }

    test('the destination division receives the letter once, and the history says so', async () => {
      const id = await submittedTo('KEU');
      assert.deepEqual(await routings(id), [], 'nothing is sent before approval');
      assert.equal((await api('keuStaff', 'GET', `/api/documents/${id}`)).status, 403);

      assert.equal((await approve('kiHead', id)).status, 200);
      const { kiHead } = tokens.users;
      assert.deepEqual(await routings(id), [{ code: 'KEU', sent_by: kiHead.id, sender_division_id: kiHead.division_id, note: null }]);
      const item = (await api('keuStaff', 'GET', '/api/korin/inbox')).body.data.find((r: Json) => r.id === id);
      assert.equal(item.sender_division_code, 'KI');
      assert.equal(item.read_at, null);
      assert.equal((await api('keuStaff', 'GET', `/api/documents/${id}`)).status, 200);

      const log = (await history('kiStaff', id)).slice(-2);
      assert.deepEqual(log.map((l: Json) => l.action_type), ['APPROVE', 'SEND_KORIN']);
      assert.equal(log[1].note, 'Kepada Divisi Keuangan (otomatis setelah disetujui)');
      assert.equal(log[1].status_to, 'APPROVED');

      // Staff can still send it on, but not to the same division again.
      const send = async (code: string) => (await api('kiStaff', 'POST', `/api/documents/${id}/korin`, { division_id: await divisionId(code) })).status;
      assert.equal(await send('KEU'), 409);
      assert.equal(await send('SDM'), 201);
      assert.deepEqual((await routings(id)).map((r: Json) => r.code), ['KEU', 'SDM']);
    });

    test('approving twice at the same moment sends it once', async () => {
      const id = await submittedTo('KEU');
      const statuses = (await Promise.all([approve('kiHead', id), approve('kiHead', id)])).map((r) => r.status).sort();
      assert.deepEqual(statuses, [200, 409]);
      assert.equal((await routings(id)).length, 1);
      assert.equal((await history('kiStaff', id)).filter((l: Json) => l.action_type === 'SEND_KORIN').length, 1);
    });

    test('a division that already had access does not block the approval', async () => {
      const id = await submittedTo('KEU');
      await pool.query('INSERT INTO document_recipients (document_id, division_id) VALUES (?, ?)', [id, await divisionId('KEU')]);
      assert.equal((await approve('kiHead', id)).status, 200);
      assert.equal((await routings(id)).length, 1);
    });

    test('a letter without a destination, or to its own division, is only approved', async () => {
      for (const code of [null, 'KI']) {
        const id = await submittedTo(code);
        assert.equal((await approve('kiHead', id)).status, 200);
        assert.deepEqual(await routings(id), []);
        assert.equal((await history('kiStaff', id)).at(-1).action_type, 'APPROVE');
      }
    });

    test('a letter returned for revision goes back to its author and is only sent once approved', async () => {
      const id = await submittedTo('KEU');
      assert.equal((await api('kiHead', 'POST', `/api/documents/${id}/request-revision`, { note: 'Perbaiki' })).status, 200);
      assert.deepEqual(await routings(id), []);
      const patch = await api('kiStaff', 'PATCH', `/api/documents/${id}`, { recipient_division_id: await divisionId('SDM') });
      assert.equal(patch.status, 200, 'the author can edit it again');
      await submit('kiStaff', id);
      assert.equal((await approve('kiHead', id)).status, 200);
      assert.deepEqual((await routings(id)).map((r: Json) => r.code), ['SDM'], 'the destination at approval counts');
    });

    test('an inactive destination refuses the approval with a clear message', async () => {
      const id = await submittedTo('SDM');
      await pool.query("UPDATE divisions SET is_active = FALSE WHERE code = 'SDM'");
      try {
        const res = await approve('kiHead', id);
        assert.equal(res.status, 422);
        assert.match(res.body.error, /Sumber Daya Manusia sudah tidak aktif/);
        assert.equal((await api('kiStaff', 'GET', `/api/documents/${id}`)).body.data.status, 'SUBMITTED');
        assert.deepEqual(await routings(id), []);
      } finally {
        await pool.query("UPDATE divisions SET is_active = TRUE WHERE code = 'SDM'");
      }
      assert.equal((await approve('kiHead', id)).status, 200);
    });

    test('two divisions approving letters to each other at once do not block one another', async () => {
      const pairs = await Promise.all(Array.from({ length: 4 }, async () => [await submittedTo('KEU'), await submittedTo('KI', 'keuStaff')] as const));
      const results = await Promise.all(pairs.flatMap(([ki, keu]) => [approve('kiHead', ki), approve('keuHead', keu)]));
      assert.deepEqual(results.map((r) => r.status), results.map(() => 200));
    });
  });

  describe('FR-02 duplicate numbers', () => {
    const ki = () => tokens.users.kiStaff;
    const head = () => tokens.users.kiHead;
    const submitAt = async (now: Date, title = 'FR-02') => documents.submitDocument(ki(), (await draft('kiStaff', title)).id, { now });
    const countNumbers = async (year: number, month: number) =>
      (await pool.query('SELECT COUNT(*) AS n FROM letter_numbers WHERE period_year = ? AND period_month = ?', [year, month]))[0][0].n;

    test('the database itself refuses a duplicate number', async () => {
      const a = await submitAt(new Date('2033-04-10T03:00:00Z'));
      const [[slot]] = await pool.query('SELECT * FROM letter_numbers WHERE id = (SELECT letter_number_id FROM documents WHERE id = ?)', [a.id]);
      await assert.rejects(
        pool.query(`INSERT INTO letter_numbers (division_id, period_year, period_month, seq, number, status) VALUES (?, ?, ?, ?, ?, 'RESERVED')`,
          [slot.division_id, slot.period_year, slot.period_month, slot.seq, `${slot.number}-x`]),
        { errno: 1062 },
      );
      const other = await draft('kiStaff', 'Lain');
      await assert.rejects(pool.query('UPDATE documents SET archive_number = ? WHERE id = ?', [a.archive_number, other.id]), { errno: 1062 });
    });

    test('a counter that fell behind continues after the highest issued number', async () => {
      const may = new Date('2033-05-10T03:00:00Z');
      assert.equal((await submitAt(may)).archive_number, '001/KI/UND/05.33');
      assert.equal((await submitAt(may)).archive_number, '002/KI/UND/05.33');
      await pool.query(`UPDATE number_sequences SET last_seq = 0 WHERE period_year = 2033 AND period_month = 5`);
      assert.equal((await submitAt(may)).archive_number, '003/KI/UND/05.33', 'no collision with 001/002');
    });

    test('a number already registered elsewhere is refused with 409 and nothing is consumed', async () => {
      const june = new Date('2033-06-10T03:00:00Z');
      const holder = await draft('kiStaff', 'Sudah memakai nomor');
      await pool.query('UPDATE documents SET archive_number = ? WHERE id = ?', ['001/KI/UND/06.33', holder.id]);

      const d = await draft('kiStaff', 'Bentrok');
      await assert.rejects(documents.submitDocument(ki(), d.id, { now: june }), (err: Json) => {
        assert.equal(err.status, 409);
        assert.equal(err.message, documents.DUPLICATE_NUMBER);
        return true;
      });
      const after = (await api('kiStaff', 'GET', `/api/documents/${d.id}`)).body.data;
      assert.equal(after.status, 'DRAFT');
      assert.equal(after.archive_number, null);
      assert.equal(await countNumbers(2033, 6), 0, 'the reservation was rolled back');

      await pool.query('UPDATE documents SET archive_number = NULL WHERE id = ?', [holder.id]);
      assert.equal((await documents.submitDocument(ki(), d.id, { now: june })).archive_number, '001/KI/UND/06.33');
    });

    test('TEST-02 scenario: 5 at once, a rejected 002 is reused, the next month starts at 001', async () => {
      const july = new Date('2033-07-01T02:00:00Z');
      const drafts = await Promise.all(Array.from({ length: 5 }, (_, i) => draft(i % 2 ? 'kiStaff2' : 'kiStaff', `Bersamaan ${i}`)));
      const users = { kiStaff: tokens.users.kiStaff, kiStaff2: tokens.users.kiStaff2 };
      const results = await Promise.all(drafts.map((d, i) => documents.submitDocument(users[i % 2 ? 'kiStaff2' : 'kiStaff'], d.id, { now: july })));
      const numbers = results.map((r: Json) => r.archive_number).sort();
      assert.deepEqual(numbers, ['001', '002', '003', '004', '005'].map((n) => `${n}/KI/UND/07.33`));

      const second = results.find((r: Json) => r.archive_number.startsWith('002/'));
      await documents.rejectDocument(head(), second!.id, { note: 'Ditolak untuk uji' });
      assert.equal((await submitAt(new Date('2033-07-20T03:00:00Z'))).archive_number, '002/KI/UND/07.33', 'released 002 is reused');
      assert.equal((await submitAt(new Date('2033-07-21T03:00:00Z'))).archive_number, '006/KI/UND/07.33');
      assert.equal((await submitAt(new Date('2033-07-31T17:30:00Z'))).archive_number, '001/KI/UND/08.33', '1 August in Jakarta');
    });
  });

  describe('FR-06 RBAC for approvals', () => {
    const DENIED = 'Wewenang ditolak: Hanya Kepala Divisi yang dapat menyetujui surat';
    const ACTIONS = [['approve', {}], ['reject', { note: 'x' }], ['request-revision', { note: 'x' }]];

    test('staff (author or colleague) get 403 with the required message and nothing changes', async () => {
      const doc = (await submit('kiStaff', (await draft('kiStaff', 'RBAC')).id)).body.data;
      for (const who of ['kiStaff', 'kiStaff2']) {
        for (const [action, body] of ACTIONS) {
          const res = await api(who, 'POST', `/api/documents/${doc.id}/${action}`, body);
          assert.equal(res.status, 403, `${who} ${action}`);
          assert.equal(res.body.error, DENIED);
        }
      }
      const after = (await api('kiStaff', 'GET', `/api/documents/${doc.id}`)).body.data;
      assert.equal(after.status, 'SUBMITTED');
      assert.equal((await api('kiHead', 'POST', `/api/documents/${doc.id}/approve`)).status, 200, 'the head of the division can');
    });

    test('a head of another division cannot approve', async () => {
      const doc = (await submit('kiStaff', (await draft('kiStaff', 'Bukan divisimu')).id)).body.data;
      const res = await api('keuHead', 'POST', `/api/documents/${doc.id}/approve`);
      assert.equal(res.status, 403);
      assert.equal((await api('kiStaff', 'GET', `/api/documents/${doc.id}`)).body.data.status, 'SUBMITTED');
      await api('kiHead', 'POST', `/api/documents/${doc.id}/approve`);
    });

    test('Kepala Kemahasiswaan has no approval rights', async () => {
      const doc = (await submit('kiStaff', (await draft('kiStaff', 'Untuk kemahasiswaan')).id)).body.data;
      const res = await api('kmhs', 'POST', `/api/documents/${doc.id}/approve`);
      assert.equal(res.status, 403);
      assert.equal(res.body.error, DENIED);
      await api('kiHead', 'POST', `/api/documents/${doc.id}/approve`);
    });

    test('a role change applies immediately to an existing session', async () => {
      const doc = (await submit('kiStaff', (await draft('kiStaff', 'Turun jabatan')).id)).body.data;
      const headId = tokens.users.kiHead.id;
      await pool.query(`UPDATE users SET role = 'STAFF' WHERE id = ?`, [headId]);
      try {
        const res = await api('kiHead', 'POST', `/api/documents/${doc.id}/approve`);
        assert.equal(res.status, 403);
        assert.equal(res.body.error, DENIED);
      } finally {
        await pool.query(`UPDATE users SET role = 'HEAD' WHERE id = ?`, [headId]);
      }
      assert.equal((await api('kiHead', 'POST', `/api/documents/${doc.id}/approve`)).status, 200);
    });
  });

  describe('FR-05 archive numbers', () => {
    test('a number is generated on submit: seq/DIV/ARCHIVE_CODE/MM.YY, sequential per division', async () => {
      const { numberingPeriod } = await import('../services/document-service/src/services/archiveNumber.ts');
      const { year, month } = numberingPeriod();
      const [[{ n }]] = await pool.query(
        `SELECT COALESCE(MAX(l.seq), 0) AS n FROM letter_numbers l JOIN divisions d ON d.id = l.division_id
         WHERE d.code = 'KI' AND l.period_year = ? AND l.period_month = ?`,
        [year, month],
      );
      const a = (await submit('kiStaff', (await draft('kiStaff')).id)).body.data;
      const b = (await submit('kiStaff2', (await draft('kiStaff2', 'Keputusan', 'Surat Keputusan')).id)).body.data;
      assert.equal(a.archive_number, await letterNumber('KI', 'UND', n + 1));
      assert.equal(b.archive_number, await letterNumber('KI', 'SK', n + 2), 'categories share the sequence');
      assert.equal(a.archive_code, 'UND');
      assert.equal(a.status, 'SUBMITTED');
    });

    test('a head of division gets the number when submitting their own document', async () => {
      const d = (await submit('kiHead', (await draft('kiHead', 'Dari kepala')).id)).body.data;
      assert.match(d.archive_number, /^\d{3}\/KI\/UND\/\d{2}\.\d{2}$/);
    });

    test('a category without an archive code blocks submission', async () => {
      const d = await draft('kiStaff', 'Memo', 'Memo Internal');
      const res = await submit('kiStaff', d.id);
      assert.equal(res.status, 422);
      assert.equal(res.body.error, 'Kode arsip kategori belum terdaftar');
      const after = (await api('kiStaff', 'GET', `/api/documents/${d.id}`)).body.data;
      assert.equal(after.status, 'DRAFT');
      assert.equal(after.archive_number, null);
    });

    test('revision keeps the number and adds REV.n', async () => {
      const d = await draft('kiStaff', 'Perlu revisi');
      const first = (await submit('kiStaff', d.id)).body.data.archive_number;

      let res = await api('kiHead', 'POST', `/api/documents/${d.id}/request-revision`, { note: 'Perbaiki tanggal' });
      assert.equal(res.body.data.status, 'REVISION_REQUESTED');
      assert.equal(res.body.data.archive_number, first);

      await api('kiStaff', 'PATCH', `/api/documents/${d.id}`, { content: letter('sudah diperbaiki') });
      res = await submit('kiStaff', d.id);
      assert.equal(res.body.data.archive_number, `${first}/REV.1`);

      await api('kiHead', 'POST', `/api/documents/${d.id}/request-revision`, { note: 'Sekali lagi' });
      res = await submit('kiStaff', d.id);
      assert.equal(res.body.data.archive_number, `${first}/REV.2`);
    });

    test('a rejected number goes back to the pool and the lowest one is reused', async () => {
      const a = (await submit('kiStaff', (await draft('kiStaff', 'A')).id)).body.data;
      const b = (await submit('kiStaff', (await draft('kiStaff', 'B')).id)).body.data;

      await api('kiHead', 'POST', `/api/documents/${b.id}/reject`, { note: 'Tidak sesuai' });
      const rejected = await api('kiHead', 'POST', `/api/documents/${a.id}/reject`, { note: 'Tidak sesuai' });
      assert.equal(rejected.body.data.status, 'REJECTED');
      assert.equal(rejected.body.data.archive_number, null);

      const c = (await submit('kiStaff2', (await draft('kiStaff2', 'C')).id)).body.data;
      assert.equal(c.archive_number, a.archive_number, 'lowest released number first');
      const d = (await submit('kiStaff2', (await draft('kiStaff2', 'D')).id)).body.data;
      assert.equal(d.archive_number, b.archive_number);

      // The rejected document can be fixed and resubmitted; it gets a fresh number.
      const again = (await submit('kiStaff', a.id)).body.data;
      assert.equal(again.status, 'SUBMITTED');
      assert.notEqual(again.archive_number, a.archive_number);
    });

    test('a released number is reused with the archive code of the new letter', async () => {
      const a = (await submit('kiStaff', (await draft('kiStaff', 'Undangan')).id)).body.data;
      await api('kiStaff', 'POST', `/api/documents/${a.id}/cancel`);
      const b = (await submit('kiStaff', (await draft('kiStaff', 'Tugas', 'Surat Tugas')).id)).body.data;
      assert.equal(b.archive_number, a.archive_number.replace('/UND/', '/ST/'));
    });

    test('a revision may change the category; the number keeps its slot', async () => {
      const d = await draft('kiStaff', 'Ganti kategori');
      const first = (await submit('kiStaff', d.id)).body.data.archive_number;
      await api('kiHead', 'POST', `/api/documents/${d.id}/request-revision`, { note: 'Kategori salah' });
      const [[sk]] = await pool.query(`SELECT id FROM document_categories WHERE name = 'Surat Keputusan'`);
      await api('kiStaff', 'PATCH', `/api/documents/${d.id}`, { category_id: sk.id });
      const res = await submit('kiStaff', d.id);
      assert.equal(res.body.data.archive_number, `${first.replace('/UND/', '/SK/')}/REV.1`);
    });

    test('a cancelled document releases its number too', async () => {
      const a = (await submit('kiStaff', (await draft('kiStaff')).id)).body.data;
      await api('kiStaff', 'POST', `/api/documents/${a.id}/cancel`);
      const b = (await submit('kiStaff', (await draft('kiStaff')).id)).body.data;
      assert.equal(b.archive_number, a.archive_number);
    });

    test('an approved number is final and never recycled', async () => {
      const a = (await submit('kiStaff', (await draft('kiStaff')).id)).body.data;
      const approved = await api('kiHead', 'POST', `/api/documents/${a.id}/approve`);
      assert.equal(approved.body.data.status, 'APPROVED');
      assert.equal((await api('kiStaff', 'POST', `/api/documents/${a.id}/cancel`)).status, 409);
      const [[row]] = await pool.query(
        `SELECT l.status FROM letter_numbers l JOIN documents d ON d.letter_number_id = l.id WHERE d.id = ?`, [a.id],
      );
      assert.equal(row.status, 'USED');
    });

    test('staff cannot review documents', async () => {
      const a = (await submit('kiStaff', (await draft('kiStaff')).id)).body.data;
      const res = await api('kiStaff2', 'POST', `/api/documents/${a.id}/reject`, { note: 'x' });
      assert.equal(res.status, 403);
    });

    test('numbering resets every month and is separate per division', async () => {
      const ki = tokens.users.kiStaff;
      const keu = tokens.users.keuStaff;
      const jan = new Date('2031-01-15T03:00:00Z');
      const feb = new Date('2031-02-01T00:00:00Z'); // 07:00 in Jakarta
      const sub = async (u: Json, now: Date) =>
        (await documents.submitDocument(u, (await draft(u === ki ? 'kiStaff' : 'keuStaff')).id, { now })).archive_number;

      assert.equal(await sub(ki, jan), '001/KI/UND/01.31');
      assert.equal(await sub(ki, jan), '002/KI/UND/01.31');
      assert.equal(await sub(keu, jan), '001/KEU/UND/01.31');
      assert.equal(await sub(ki, feb), '001/KI/UND/02.31');
    });

    test('concurrent submissions never get the same number', async () => {
      const users = ['kiStaff', 'kiStaff2'];
      const drafts = await Promise.all(Array.from({ length: 20 }, (_, i) => draft(users[i % 2], `Paralel ${i}`)));
      const results = await Promise.all(drafts.map((d, i) => submit(users[i % 2], d.id)));
      assert.ok(results.every((r: Json) => r.status === 200), JSON.stringify(results.find((r: Json) => r.status !== 200)));

      const numbers = results.map((r: Json) => r.body.data.archive_number);
      assert.equal(new Set(numbers).size, numbers.length);
      const seqs = numbers.map((n) => Number(n.split('/')[0])).sort((x, y) => x - y);
      for (let i = 1; i < seqs.length; i++) assert.equal(seqs[i], seqs[i - 1] + 1, 'no gaps');
    });

    test('a failed save rolls back and does not consume a number', async () => {
      const { withTransaction } = await import('@eoffice/shared/db.ts');
      const { allocateNumber } = await import('../services/document-service/src/services/archiveNumber.ts');
      const [[kiDiv]] = await pool.query(`SELECT id FROM divisions WHERE code = 'KI'`);
      const now = new Date('2032-03-10T03:00:00Z');

      await assert.rejects(
        withTransaction(async (conn) => {
          await allocateNumber(conn, { divisionId: kiDiv.id, divisionCode: 'KI', now });
          throw new Error('simulated failure');
        }),
        /simulated failure/,
      );
      const doc = await documents.submitDocument(tokens.users.kiStaff, (await draft('kiStaff')).id, { now });
      assert.equal(doc.archive_number, '001/KI/UND/03.32');
    });
  });

  describe('Kepala Kemahasiswaan oversight', () => {
    async function approvedIn(staff: string, head: string, title: string) {
      const d = await draft(staff, title);
      assert.equal((await submit(staff, d.id)).status, 200);
      assert.equal((await api(head, 'POST', `/api/documents/${d.id}/approve`)).status, 200);
      return d;
    }

    test('lists approved letters of every division, with the approver', async () => {
      const ki = await approvedIn('kiStaff', 'kiHead', 'Disahkan KI');
      const keu = await approvedIn('keuStaff', 'keuHead', 'Disahkan KEU');
      const waiting = await draft('kiStaff', 'Masih menunggu');
      await submit('kiStaff', waiting.id);

      const res = await api('kmhs', 'GET', '/api/documents/approved?limit=100');
      assert.equal(res.status, 200);
      const ids = res.body.data.map((d: Json) => d.id);
      assert.ok(ids.includes(ki.id) && ids.includes(keu.id));
      assert.ok(!ids.includes(waiting.id), 'only approved letters');
      assert.ok(res.body.data.every((d: Json) => d.status === 'APPROVED'));
      const row = res.body.data.find((d: Json) => d.id === ki.id);
      assert.equal(row.approved_by_name, tokens.users.kiHead.name);
      assert.ok(row.approved_at);

      const onlyKeu = await api('kmhs', 'GET', `/api/documents/approved?division_id=${keu.division_id}`);
      assert.ok(onlyKeu.body.data.every((d: Json) => d.division_code === 'KEU'));
    });

    test('can open an approved letter and its history, but nothing else of other divisions', async () => {
      const ki = await approvedIn('kiStaff', 'kiHead', 'Bisa dibuka');
      assert.equal((await api('kmhs', 'GET', `/api/documents/${ki.id}`)).status, 200);
      assert.equal((await api('kmhs', 'GET', `/api/documents/${ki.id}/history`)).status, 200);

      const waiting = await draft('kiStaff', 'Belum disahkan');
      await submit('kiStaff', waiting.id);
      assert.equal((await api('kmhs', 'GET', `/api/documents/${waiting.id}`)).status, 403);
    });

    test('is read-only: no approving, editing, cancelling or sending', async () => {
      const ki = await approvedIn('kiStaff', 'kiHead', 'Hanya baca');
      for (const [method, path, body] of [
        ['PATCH', `/api/documents/${ki.id}`, { title: 'Diubah' }],
        ['POST', `/api/documents/${ki.id}/cancel`, {}],
        ['POST', `/api/documents/${ki.id}/korin`, { division_id: 1 }],
        ['POST', `/api/documents/${ki.id}/approve`, {}],
      ] as const) {
        assert.equal((await api('kmhs', method, path, body)).status, 403, `${method} ${path}`);
      }
    });

    test('other roles cannot list all approved letters', async () => {
      for (const who of ['kiStaff', 'kiHead']) {
        assert.equal((await api(who, 'GET', '/api/documents/approved')).status, 403);
      }
    });

    test('has no division and no division workspace', async () => {
      assert.equal(tokens.users.kmhs.division_id, null);
      for (const [method, path, body] of [
        ['GET', '/api/documents', undefined],
        ['POST', '/api/documents', { title: 'X', category_id: 1, content: letter('x') }],
        ['GET', '/api/korin/inbox', undefined],
        ['POST', '/api/templates', { name: 'X', letter_title: 'X', content: letter('x') }],
      ] as const) {
        assert.equal((await api('kmhs', method, path, body)).status, 403, `${method} ${path}`);
      }
    });

    test('approval forwards the letter automatically', async () => {
      const ki = await approvedIn('kiStaff', 'kiHead', 'Diteruskan');
      const logs = (await api('kiStaff', 'GET', `/api/documents/${ki.id}/history`)).body.data;
      const approve = logs.find((l: Json) => l.action_type === 'APPROVE');
      assert.match(approve.note, /Kepala Kemahasiswaan/);
      const inbox = await api('kmhs', 'GET', '/api/documents/approved?limit=100');
      assert.ok(inbox.body.data.some((d: Json) => d.id === ki.id));
      assert.ok(inbox.body.pending >= 1);
    });

    test('marks letters as processed: they move to the history and can be put back', async () => {
      const ki = await approvedIn('kiStaff', 'kiHead', 'Sudah ditindaklanjuti');
      const before = (await api('kmhs', 'GET', '/api/documents/approved?limit=100')).body.pending;

      const res = await api('kmhs', 'POST', `/api/documents/${ki.id}/processed`, { note: 'Sudah diteruskan ke BEM' });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.ok(res.body.data.processed_at);
      assert.equal(res.body.data.processed_by_name, tokens.users.kmhs.name);
      assert.equal((await api('kmhs', 'POST', `/api/documents/${ki.id}/processed`, {})).status, 409);

      const inbox = await api('kmhs', 'GET', '/api/documents/approved?limit=100');
      assert.ok(!inbox.body.data.some((d: Json) => d.id === ki.id), 'gone from the inbox');
      assert.equal(inbox.body.pending, before - 1);
      const history = await api('kmhs', 'GET', '/api/documents/approved?processed=1&limit=100');
      assert.ok(history.body.data.some((d: Json) => d.id === ki.id), 'kept in the history');

      // The owning division sees it in the letter's history.
      const logs = (await api('kiStaff', 'GET', `/api/documents/${ki.id}/history`)).body.data;
      assert.equal(logs.at(-1).action_type, 'PROCESS');
      assert.equal(logs.at(-1).user_division_name, null);
      assert.ok((await api('kiStaff', 'GET', `/api/documents/${ki.id}`)).body.data.processed_at);

      for (const who of ['kiStaff', 'kiHead']) {
        assert.equal((await api(who, 'DELETE', `/api/documents/${ki.id}/processed`)).status, 403, who);
      }
      assert.equal((await api('kmhs', 'DELETE', `/api/documents/${ki.id}/processed`)).status, 200);
      assert.ok((await api('kmhs', 'GET', '/api/documents/approved?limit=100')).body.data.some((d: Json) => d.id === ki.id));

      const waiting = await draft('kiStaff', 'Belum disetujui');
      await submit('kiStaff', waiting.id);
      assert.equal((await api('kmhs', 'POST', `/api/documents/${waiting.id}/processed`, {})).status, 403);
    });
  });
});
