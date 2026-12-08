// Integration tests for letter templates. They WIPE the configured database, so they only
// run when DB_NAME ends in "_test" or ALLOW_DB_RESET=1 is set.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { config } from '@eoffice/shared/config.ts';
import { letter, startStack, type ApiResult, type Json, type Stack, type TestPool } from './helpers.ts';

const canReset = config.db.database.endsWith('_test') || process.env.ALLOW_DB_RESET === '1';

describe('letter templates', { skip: !canReset && 'set DB_NAME=*_test or ALLOW_DB_RESET=1' }, () => {
  let stack: Stack;
  let pool: TestPool;
  const tokens: Record<string, string> = {};
  const users: Record<string, Json> = {};
  let category: number;

  async function api(who: string, method: string, path: string, body?: unknown): Promise<ApiResult> {
    const res = await fetch(stack.url(path), {
      method,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${tokens[who]}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  }

  const create = (who: string, extra: Record<string, unknown> = {}) => api(who, 'POST', '/api/templates', {
    name: 'Undangan Rapat', letter_title: 'SURAT UNDANGAN', form_code: 'FR/01-01', content: letter('Dengan hormat,'), ...extra,
  });

  before(async () => {
    const { migrate } = await import('../scripts/migrate.ts');
    const { seed, DUMMY_PASSWORD } = await import('../scripts/seed.ts');
    await migrate({ fresh: true, log: () => {} });
    await seed({ log: () => {} });
    pool = (await import('@eoffice/shared/db.ts')).pool as unknown as TestPool;
    stack = await startStack();
    for (const [key, email] of Object.entries({
      kiStaff: 'ki.staf@uisi.test', kiStaff2: 'ki.staf2@uisi.test', kiHead: 'ki.kepala@uisi.test',
      keuStaff: 'keu.staf@uisi.test', admin: 'admin@uisi.test',
    })) {
      const res = await fetch(stack.url('/api/auth/login'), {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: DUMMY_PASSWORD }),
      });
      const body: Json = await res.json();
      tokens[key] = body.token;
      users[key] = body.user;
    }
    [[{ id: category }]] = await pool.query(`SELECT id FROM document_categories WHERE archive_code = 'UND'`);
  });

  after(async () => {
    await stack?.close();
    await pool?.end();
  });

  test('every division starts with the shared Korespondensi Intern template', async () => {
    for (const who of ['kiStaff', 'keuStaff']) {
      const res = await api(who, 'GET', '/api/templates');
      assert.equal(res.status, 200);
      const starter = res.body.data.find((t: Json) => t.letter_title === 'KORESPONDENSI INTERN');
      assert.ok(starter, who);
      assert.equal(starter.form_code, null, 'printed without the form-code box');
      assert.equal(starter.shared, true);
      assert.equal(starter.can_edit, false);
      assert.equal(starter.content.type, 'doc', 'the starter body was converted to JSON');
      assert.match(JSON.stringify(starter.content), /Dengan hormat/);
    }
    const asAdmin = (await api('admin', 'GET', '/api/templates')).body.data.find((t: Json) => t.shared);
    assert.equal(asAdmin.can_edit, true);
  });

  test('staff make templates for their own division only', async () => {
    const res = await create('kiStaff', { category_id: category });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.data.shared, false);
    assert.equal(res.body.data.division_id, users.kiStaff.division_id);
    assert.equal(res.body.data.category_id, category);
    const id = res.body.data.id;

    assert.ok((await api('kiStaff2', 'GET', '/api/templates')).body.data.some((t: Json) => t.id === id));
    assert.ok(!(await api('keuStaff', 'GET', '/api/templates')).body.data.some((t: Json) => t.id === id));
    assert.equal((await api('keuStaff', 'GET', `/api/templates/${id}`)).status, 404);

    assert.equal((await create('kiStaff', { shared: true })).status, 403);
    assert.equal((await create('kiStaff', { name: '  ' })).status, 400);
    assert.equal((await create('kiStaff', { content: letter(' ') })).status, 400);
    assert.equal((await create('kiStaff', { content: '<p>Dengan hormat,</p>' })).status, 400);
  });

  test('the creator, the division head and admins can change a template; others cannot', async () => {
    const { id } = (await create('kiStaff')).body.data;
    assert.equal((await api('kiStaff', 'PATCH', `/api/templates/${id}`, { name: 'Undangan Rapat Bulanan' })).status, 200);
    assert.equal((await api('kiHead', 'PATCH', `/api/templates/${id}`, { form_code: '' })).body.data.form_code, null);
    assert.equal((await api('kiStaff2', 'PATCH', `/api/templates/${id}`, { name: 'X' })).status, 403);
    assert.equal((await api('keuStaff', 'PATCH', `/api/templates/${id}`, { name: 'X' })).status, 404);
    assert.equal((await api('admin', 'PATCH', `/api/templates/${id}`, { letter_title: 'UNDANGAN' })).status, 200);

    const [starter] = (await api('kiStaff', 'GET', '/api/templates')).body.data;
    assert.equal((await api('kiHead', 'PATCH', `/api/templates/${starter.id}`, { name: 'X' })).status, 403);
  });

  test('admins can share a template with every division', async () => {
    const res = await create('admin', { name: 'Nota Dinas', letter_title: 'NOTA DINAS', shared: true });
    assert.equal(res.status, 201);
    assert.equal(res.body.data.shared, true);
    assert.ok((await api('keuStaff', 'GET', '/api/templates')).body.data.some((t: Json) => t.id === res.body.data.id));
  });

  test('a letter keeps its template title, form code and Lampiran', async () => {
    const [starter] = (await api('kiStaff', 'GET', '/api/templates')).body.data;
    const res = await api('kiStaff', 'POST', '/api/documents', {
      title: 'Permohonan Souvenir', category_id: category, template_id: starter.id,
      content: starter.content, attachment: '1 berkas',
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const doc = res.body.data;
    assert.equal(doc.template_id, starter.id);
    assert.equal(doc.letter_title, 'KORESPONDENSI INTERN');
    assert.equal(doc.form_code, null);
    assert.equal(doc.attachment, '1 berkas');
    assert.equal(doc.signer_name, users.kiHead.name, 'the head signs until someone approves');

    const cleared = await api('kiStaff', 'PATCH', `/api/documents/${doc.id}`, { attachment: '' });
    assert.equal(cleared.body.data.attachment, null);

    const mine = (await create('kiStaff', { letter_title: 'JUDUL LAMA' })).body.data;
    const fromMine = (await api('kiStaff', 'POST', '/api/documents', { title: 'X', category_id: category, template_id: mine.id })).body.data;
    await api('kiStaff', 'PATCH', `/api/templates/${mine.id}`, { letter_title: 'JUDUL BARU' });
    assert.equal((await api('kiStaff', 'GET', `/api/documents/${fromMine.id}`)).body.data.letter_title, 'JUDUL LAMA');
  });

  test('a template of another division or a removed one cannot be used', async () => {
    const keuTemplate = (await create('keuStaff')).body.data;
    const res = await api('kiStaff', 'POST', '/api/documents', { title: 'X', category_id: category, template_id: keuTemplate.id });
    assert.equal(res.status, 422);

    const mine = (await create('kiStaff')).body.data;
    assert.equal((await api('kiStaff2', 'DELETE', `/api/templates/${mine.id}`)).status, 403);
    assert.equal((await api('kiStaff', 'DELETE', `/api/templates/${mine.id}`)).status, 200);
    assert.ok(!(await api('kiStaff', 'GET', '/api/templates')).body.data.some((t: Json) => t.id === mine.id));
    assert.equal((await api('kiStaff', 'POST', '/api/documents', { title: 'X', category_id: category, template_id: mine.id })).status, 422);
  });
});
