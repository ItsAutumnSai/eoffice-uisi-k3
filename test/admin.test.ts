// Integration tests for the admin API. They WIPE the configured database, so they only run
// when DB_NAME ends in "_test" or ALLOW_DB_RESET=1 is set.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { config } from '@eoffice/shared/config.ts';
import { letter, startStack, type ApiResult, type Json, type Stack, type TestPool } from './helpers.ts';

const canReset = config.db.database.endsWith('_test') || process.env.ALLOW_DB_RESET === '1';

describe('admin API', { skip: !canReset && 'set DB_NAME=*_test or ALLOW_DB_RESET=1' }, () => {
  let stack: Stack;
  let pool: TestPool;
  const tokens: Record<string, Json> = {};
  const ids: Record<string, Json> = {};

  async function api(who: string | null, method: string, path: string, body?: unknown): Promise<ApiResult> {
    const res = await fetch(stack.url(path), {
      method,
      headers: { 'content-type': 'application/json', ...(who && { authorization: `Bearer ${tokens[who]}` }) },
      body: body && method !== 'GET' ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() };
  }

  const login = (email: string, password: string) => api(null, 'POST', '/api/auth/login', { email, password });

  before(async () => {
    const { migrate } = await import('../scripts/migrate.ts');
    const { seed, DUMMY_PASSWORD } = await import('../scripts/seed.ts');
    await migrate({ fresh: true, log: () => {} });
    await seed({ log: () => {} });

    pool = (await import('@eoffice/shared/db.ts')).pool as unknown as TestPool;
    stack = await startStack();

    for (const [key, email] of Object.entries({ admin: 'admin@uisi.test', staff: 'ki.staf@uisi.test' })) {
      const res = await login(email, DUMMY_PASSWORD);
      assert.equal(res.status, 200);
      tokens[key] = res.body.token;
      ids[key] = res.body.user;
    }
  });

  after(async () => {
    await stack?.close();
    await pool?.end();
  });

  test('login and /me expose is_admin as a boolean', async () => {
    assert.equal(ids.admin.is_admin, true);
    assert.equal(ids.staff.is_admin, false);
    const me = await api('admin', 'GET', '/api/auth/me');
    assert.equal(me.body.user.is_admin, true);
  });

  test('non-admins get 403 on every admin route', async () => {
    for (const [method, path] of [
      ['GET', '/api/admin/users'], ['POST', '/api/admin/users'], ['GET', '/api/admin/divisions'],
      ['POST', '/api/admin/divisions'], ['POST', `/api/admin/users/${ids.admin.id}/reset-password`],
    ]) {
      const res = await api('staff', method, path, {});
      assert.equal(res.status, 403, `${method} ${path}`);
    }
    assert.equal((await api(null, 'GET', '/api/admin/users')).status, 401);
  });

  test('creates a division with an uppercased code and rejects duplicates', async () => {
    const res = await api('admin', 'POST', '/api/admin/divisions', { code: 'baak', name: 'Biro Akademik' });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.data.code, 'BAAK');
    assert.equal(res.body.data.is_active, true);
    ids.baak = res.body.data.id;

    const dup = await api('admin', 'POST', '/api/admin/divisions', { code: 'BAAK', name: 'Lain' });
    assert.equal(dup.status, 409);
    const bad = await api('admin', 'POST', '/api/admin/divisions', { code: 'B-1', name: 'X' });
    assert.equal(bad.status, 400);
  });

  test('edits a division and blocks deactivating your own', async () => {
    const res = await api('admin', 'PATCH', `/api/admin/divisions/${ids.baak}`, { name: 'Biro Administrasi Akademik' });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.name, 'Biro Administrasi Akademik');
    const own = await api('admin', 'PATCH', `/api/admin/divisions/${ids.admin.division_id}`, { is_active: false });
    assert.equal(own.status, 400);
  });

  test('creates a user with a generated password that works for login', async () => {
    const res = await api('admin', 'POST', '/api/admin/users', {
      name: 'Dosen Baru', email: 'Dosen.Baru@UISI.ac.id', division_id: ids.baak, role: 'HEAD',
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.data.email, 'dosen.baru@uisi.ac.id');
    assert.equal(res.body.data.division_code, 'BAAK');
    assert.ok(res.body.temporary_password?.length >= 12);
    ids.newUser = res.body.data.id;

    const ok = await login('dosen.baru@uisi.ac.id', res.body.temporary_password);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.user.role, 'HEAD');

    const dup = await api('admin', 'POST', '/api/admin/users', {
      name: 'X', email: 'dosen.baru@uisi.ac.id', division_id: ids.baak, password: 'password123',
    });
    assert.equal(dup.status, 409);
    const short = await api('admin', 'POST', '/api/admin/users', {
      name: 'X', email: 'x@uisi.ac.id', division_id: ids.baak, password: 'short',
    });
    assert.equal(short.status, 400);
  });

  test('resets a password to a chosen value', async () => {
    const res = await api('admin', 'POST', `/api/admin/users/${ids.newUser}/reset-password`, { password: 'rahasia-baru' });
    assert.equal(res.status, 200);
    assert.equal(res.body.temporary_password, undefined);
    assert.equal((await login('dosen.baru@uisi.ac.id', 'rahasia-baru')).status, 200);
  });

  test('creates a Kepala Kemahasiswaan without a division and rejects unknown roles', async () => {
    const res = await api('admin', 'POST', '/api/admin/users', {
      name: 'Kepala Kemahasiswaan', email: 'kemahasiswaan@uisi.ac.id', division_id: ids.baak,
      role: 'STUDENT_AFFAIRS_HEAD', password: 'password123',
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.data.role, 'STUDENT_AFFAIRS_HEAD');
    assert.equal(res.body.data.division_id, null, 'Kepala Kemahasiswaan stands above the divisions');
    const session = await login('kemahasiswaan@uisi.ac.id', 'password123');
    assert.equal(session.status, 200);
    assert.equal(session.body.user.division_id, null);

    // Back to staff needs a division again; promoting a staff member drops theirs.
    const kmhs = res.body.data.id;
    assert.equal((await api('admin', 'PATCH', `/api/admin/users/${kmhs}`, { role: 'STAFF' })).status, 400);
    const staff = await api('admin', 'PATCH', `/api/admin/users/${kmhs}`, { role: 'STAFF', division_id: ids.baak });
    assert.equal(staff.body.data.division_id, ids.baak);
    const back = await api('admin', 'PATCH', `/api/admin/users/${kmhs}`, { role: 'STUDENT_AFFAIRS_HEAD' });
    assert.equal(back.body.data.division_id, null);

    const noDivision = await api('admin', 'POST', '/api/admin/users', { name: 'X', email: 'z@uisi.ac.id', password: 'password123' });
    assert.equal(noDivision.status, 400);
    const bad = await api('admin', 'POST', '/api/admin/users', {
      name: 'X', email: 'y@uisi.ac.id', division_id: ids.baak, role: 'DEKAN', password: 'password123',
    });
    assert.equal(bad.status, 400);
  });

  test('deactivating a user blocks login; admins cannot lock themselves out', async () => {
    const off = await api('admin', 'PATCH', `/api/admin/users/${ids.newUser}`, { is_active: false });
    assert.equal(off.status, 200);
    assert.equal(off.body.data.is_active, false);
    assert.equal((await login('dosen.baru@uisi.ac.id', 'rahasia-baru')).status, 401);

    assert.equal((await api('admin', 'PATCH', `/api/admin/users/${ids.admin.id}`, { is_active: false })).status, 400);
  });

  test('deletes users without history; refuses self, admins and users with documents', async () => {
    const res = await api('admin', 'POST', '/api/admin/users', {
      name: 'Salah Input', email: 'salah.input@uisi.ac.id', division_id: ids.baak, password: 'password123',
    });
    const del = await api('admin', 'DELETE', `/api/admin/users/${res.body.data.id}`);
    assert.equal(del.status, 200);
    assert.equal((await login('salah.input@uisi.ac.id', 'password123')).status, 401);
    assert.equal((await api('admin', 'DELETE', `/api/admin/users/${res.body.data.id}`)).status, 404);

    assert.equal((await api('admin', 'DELETE', `/api/admin/users/${ids.admin.id}`)).status, 400);
    assert.equal((await api('staff', 'DELETE', `/api/admin/users/${ids.newUser}`)).status, 403);

    const [[cat]] = await pool.query('SELECT id FROM document_categories LIMIT 1');
    const doc = await api('staff', 'POST', '/api/documents', { title: 'Surat', content: letter('x'), category_id: cat.id });
    assert.equal(doc.status, 201);
    assert.equal((await api('admin', 'DELETE', `/api/admin/users/${ids.staff.id}`)).status, 409);
  });

  test('admin rights can never be granted or revoked through the API', async () => {
    const grant = await api('admin', 'PATCH', `/api/admin/users/${ids.staff.id}`, { is_admin: true });
    assert.equal(grant.status, 403);
    const create = await api('admin', 'POST', '/api/admin/users', {
      name: 'X', email: 'calon.admin@uisi.ac.id', division_id: ids.baak, password: 'password123', is_admin: true,
    });
    assert.equal(create.status, 403);
    const revoke = await api('admin', 'PATCH', `/api/admin/users/${ids.admin.id}`, { is_admin: false });
    assert.equal(revoke.status, 403);
    assert.equal((await api('staff', 'GET', '/api/admin/users')).status, 403);
  });
});
