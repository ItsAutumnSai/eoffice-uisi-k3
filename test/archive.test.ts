// FR-08: archive search. Integration tests that WIPE the database (see documents.test.ts).
import './signing.ts';
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { config } from '@eoffice/shared/config.ts';
import { letter, startStack, type ApiResult, type Json, type Stack, type TestPool } from './helpers.ts';

const canReset = config.db.database.endsWith('_test') || process.env.ALLOW_DB_RESET === '1';

test('a day starts at midnight in the configured time zone', async () => {
  const { startOfDay } = await import('../services/document-service/src/services/archive.ts');
  assert.equal(startOfDay('2026-12-10', { timeZone: 'Asia/Jakarta' }).toISOString(), '2026-12-09T17:00:00.000Z');
  assert.equal(startOfDay('2026-12-31', { timeZone: 'Asia/Jakarta', addDays: 1 }).toISOString(), '2026-12-31T17:00:00.000Z');
  assert.equal(startOfDay('2026-12-10', { timeZone: 'America/New_York' }).toISOString(), '2026-12-10T05:00:00.000Z');
});

describe('archive (FR-08)', { skip: !canReset && 'set DB_NAME=*_test or ALLOW_DB_RESET=1' }, () => {
  let stack: Stack;
  let pool: TestPool;
  const tokens: Record<string, string> = {};
  const categories: Record<string, number> = {};
  const docs: Record<string, Json> = {};

  async function api(who: string | null, method: string, path: string, body?: unknown): Promise<ApiResult> {
    const res = await fetch(stack.url(path), {
      method,
      headers: { 'content-type': 'application/json', ...(who && { authorization: `Bearer ${tokens[who]}` }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  }

  /** Titles in the archive for a query, in the order returned. */
  async function titles(who: string, query: Record<string, string | number> = {}): Promise<string[]> {
    const res = await api(who, 'GET', `/api/documents/archive?${new URLSearchParams(query as Record<string, string>)}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body.data.map((d: Json) => d.title);
  }

  async function submitted(who: string, title: string, category = 'Surat Undangan') {
    const { body } = await api(who, 'POST', '/api/documents', { title, content: letter('isi'), category_id: categories[category] });
    const res = await api(who, 'POST', `/api/documents/${body.data.id}/submit`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body.data;
  }

  /** An approved letter; approvedAt (UTC) backdates the approval. */
  async function approved(staff: string, head: string, title: string, category: string, approvedAt: string) {
    const doc = await submitted(staff, title, category);
    const res = await api(head, 'POST', `/api/documents/${doc.id}/approve`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    await pool.query(`UPDATE document_logs SET created_at = ? WHERE document_id = ? AND action_type = 'APPROVE'`, [approvedAt, doc.id]);
    docs[title] = res.body.data;
  }

  before(async () => {
    const { migrate } = await import('../scripts/migrate.ts');
    const { seed, DUMMY_PASSWORD } = await import('../scripts/seed.ts');
    await migrate({ fresh: true, log: () => {} });
    await seed({ log: () => {} });
    pool = (await import('@eoffice/shared/db.ts')).pool as unknown as TestPool;
    stack = await startStack();
    for (const [key, email] of Object.entries({
      kiHead: 'ki.kepala@uisi.test', kiStaff: 'ki.staf@uisi.test', keuHead: 'keu.kepala@uisi.test',
      keuStaff: 'keu.staf@uisi.test', sdmStaff: 'sdm.staf@uisi.test', kmhs: 'kemahasiswaan@uisi.test',
    })) {
      tokens[key] = (await api(null, 'POST', '/api/auth/login', { email, password: DUMMY_PASSWORD })).body.token;
    }
    const [rows] = await pool.query('SELECT id, name FROM document_categories');
    for (const r of rows) categories[r.name] = r.id;

    await approved('kiStaff', 'kiHead', 'Undangan rapat 100%', 'Surat Undangan', '2026-11-05 03:00:00');
    // 17:30 UTC is already the next day (10 November) in Jakarta.
    await approved('kiStaff', 'kiHead', 'Tugas dinas', 'Surat Tugas', '2026-11-09 17:30:00');
    await approved('kiStaff', 'kiHead', 'Undangan wisuda', 'Surat Undangan', '2026-12-01 03:00:00');
    await approved('keuStaff', 'keuHead', 'Anggaran KEU', 'Nota Dinas', '2026-11-20 03:00:00');
    await submitted('kiStaff', 'Undangan menunggu');
    const rejected = await submitted('kiStaff', 'Undangan ditolak');
    await api('kiHead', 'POST', `/api/documents/${rejected.id}/reject`, { note: 'x' });
  });

  after(async () => {
    await stack?.close();
    await pool?.end();
  });

  test('lists only approved letters of the division, newest approval first', async () => {
    for (const who of ['kiStaff', 'kiHead']) {
      assert.deepEqual(await titles(who), ['Undangan wisuda', 'Tugas dinas', 'Undangan rapat 100%'], who);
    }
    assert.deepEqual(await titles('keuStaff'), ['Anggaran KEU']);
    assert.deepEqual(await titles('sdmStaff'), []);
    const { data } = (await api('kiStaff', 'GET', '/api/documents/archive')).body;
    assert.ok(data[0].approved_at);
    assert.equal(data[0].approved_by_name, 'Kepala Kantor Internasional');
  });

  test('a letter received as KORIN is in the archive of the receiving division', async () => {
    const res = await api('keuStaff', 'POST', `/api/documents/${docs['Anggaran KEU'].id}/korin`, { division_id: docs['Tugas dinas'].division_id });
    assert.equal(res.status, 201);
    assert.deepEqual(await titles('kiStaff', { q: 'anggaran' }), ['Anggaran KEU']);
    assert.deepEqual(await titles('sdmStaff', { q: 'anggaran' }), []);
  });

  test('searches the letter number and the subject, taking % and _ literally', async () => {
    assert.deepEqual(await titles('kiStaff', { q: '  UNDANGAN ' }), ['Undangan wisuda', 'Undangan rapat 100%']);
    assert.deepEqual(await titles('kiStaff', { q: docs['Tugas dinas'].archive_number }), ['Tugas dinas']);
    assert.deepEqual(await titles('kiStaff', { q: '100%' }), ['Undangan rapat 100%']);
    assert.deepEqual(await titles('kiStaff', { q: '_' }), []);
    assert.deepEqual(await titles('kiStaff', { q: 'tidak ada' }), []);
  });

  test('filters by category and by approval date in Jakarta time, both days included', async () => {
    assert.deepEqual(await titles('kiStaff', { category_id: categories['Surat Tugas']! }), ['Tugas dinas']);
    assert.deepEqual(await titles('kiStaff', { date_from: '2026-11-10', date_to: '2026-11-10' }), ['Tugas dinas']);
    assert.deepEqual(await titles('kiStaff', { date_to: '2026-11-09' }), ['Undangan rapat 100%']);
    assert.deepEqual(await titles('kiStaff', { date_from: '2026-12-01' }), ['Undangan wisuda']);
    assert.deepEqual(await titles('kiStaff', { q: 'undangan', category_id: categories['Surat Undangan']!, date_to: '2026-11-30' }), ['Undangan rapat 100%']);
    assert.deepEqual(await titles('kiStaff', { q: '', category_id: '', date_from: '', date_to: '' }).then((t) => t.length), 4);
  });

  test('pages through the matches and reports the total', async () => {
    const res = await api('kiStaff', 'GET', '/api/documents/archive?q=undangan&limit=1&offset=1');
    assert.deepEqual(res.body.data.map((d: Json) => d.title), ['Undangan rapat 100%']);
    assert.equal(res.body.total, 2);
  });

  test('refuses invalid filters', async () => {
    for (const [query, message] of [
      ['date_from=kemarin', 'date_from tidak valid'],
      ['date_to=2026-02-30', 'date_to tidak valid'],
      ['category_id=abc', 'category_id tidak valid'],
      ['date_from=2026-12-02&date_to=2026-12-01', 'Tanggal awal tidak boleh setelah tanggal akhir'],
    ]) {
      const res = await api('kiStaff', 'GET', `/api/documents/archive?${query}`);
      assert.equal(res.status, 400, query);
      assert.equal(res.body.error, message);
    }
  });

  test('needs a login and a division', async () => {
    assert.equal((await api(null, 'GET', '/api/documents/archive')).status, 401);
    assert.equal((await api('kmhs', 'GET', '/api/documents/archive')).status, 403);
  });
});
