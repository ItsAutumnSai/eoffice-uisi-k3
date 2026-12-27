// FR-04: reminders and decision notifications. Integration tests that WIPE the database
// (see documents.test.ts).
import './signing.ts';
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { config } from '@eoffice/shared/config.ts';
import { letter, startStack, type ApiResult, type Json, type Stack, type TestPool } from './helpers.ts';

const canReset = config.db.database.endsWith('_test') || process.env.ALLOW_DB_RESET === '1';

describe('notifications (FR-04)', { skip: !canReset && 'set DB_NAME=*_test or ALLOW_DB_RESET=1' }, () => {
  let stack: Stack;
  let pool: TestPool;
  let sendPendingReminders: typeof import('../services/document-service/src/services/notifications.ts').sendPendingReminders;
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
  const act = async (who: string, id: number, action: string, body = {}) => {
    const res = await api(who, 'POST', `/api/documents/${id}/${action}`, body);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body.data;
  };
  const inbox = async (who: string) => (await api(who, 'GET', '/api/notifications')).body;

  /** A letter submitted `hours` ago. */
  async function waiting(who: string, title: string, hours: number) {
    const { body } = await api(who, 'POST', '/api/documents', { title, content: letter('isi'), category_id: 1 });
    const doc = await act(who, body.data.id, 'submit');
    await pool.query('UPDATE documents SET submitted_at = UTC_TIMESTAMP() - INTERVAL ? MINUTE WHERE id = ?', [hours * 60, doc.id]);
    return doc;
  }

  before(async () => {
    const { migrate } = await import('../scripts/migrate.ts');
    const { seed, DUMMY_PASSWORD } = await import('../scripts/seed.ts');
    await migrate({ fresh: true, log: () => {} });
    await seed({ log: () => {} });
    pool = (await import('@eoffice/shared/db.ts')).pool as unknown as TestPool;
    ({ sendPendingReminders } = await import('../services/document-service/src/services/notifications.ts'));
    stack = await startStack();
    for (const [key, email] of Object.entries({
      kiHead: 'ki.kepala@uisi.test', kiStaff: 'ki.staf@uisi.test', kiStaff2: 'ki.staf2@uisi.test', keuHead: 'keu.kepala@uisi.test',
    })) {
      const { body } = await api(null, 'POST', '/api/auth/login', { email, password: DUMMY_PASSWORD });
      tokens[key] = body.token;
      users[key] = body.user;
    }
    await pool.query('UPDATE document_categories SET archive_code = ? WHERE id = 1', ['UND']);
  });

  beforeEach(async () => {
    await pool.query('DELETE FROM notifications');
    await pool.query(`UPDATE documents SET status = 'CANCELLED' WHERE status = 'SUBMITTED'`);
  });

  after(async () => {
    await stack?.close();
    await pool?.end();
  });

  test('reminds only the head of the division, only after 24 hours', async () => {
    const late = await waiting('kiStaff', 'Lewat', 24.1);
    await waiting('kiStaff', 'Belum lewat', 23.9);
    assert.equal(await sendPendingReminders(), 1);

    const { data, unread } = await inbox('kiHead');
    assert.equal(unread, 1);
    assert.equal(data.length, 1);
    assert.equal(data[0].type, 'PENDING_REMINDER');
    assert.equal(data[0].document_id, late.id);
    assert.equal(data[0].title, 'Lewat');
    assert.equal(data[0].archive_number, late.archive_number);
    assert.ok(data[0].submitted_at);
    for (const who of ['kiStaff', 'keuHead']) assert.equal((await inbox(who)).data.length, 0, who);
  });

  test('sends one reminder per submission, also when checks overlap or it was read', async () => {
    const doc = await waiting('kiStaff', 'Sekali saja', 30);
    const sent = await Promise.all([1, 2, 3].map(() => sendPendingReminders()));
    assert.equal(sent.reduce((a, b) => a + b), 1);
    await api('kiHead', 'POST', '/api/notifications/read-all');
    assert.equal(await sendPendingReminders(), 0);

    // Resubmitted after a revision and left waiting again: a new reminder.
    await act('kiHead', doc.id, 'request-revision', { note: 'x' });
    await act('kiStaff', doc.id, 'submit');
    assert.equal(await sendPendingReminders(), 0);
    await pool.query('UPDATE documents SET submitted_at = UTC_TIMESTAMP() - INTERVAL 25 HOUR WHERE id = ?', [doc.id]);
    assert.equal(await sendPendingReminders(), 1);
  });

  test('sends none for a letter decided earlier, and drops the reminder once decided', async () => {
    const decisions: [string, string, object][] = [
      ['kiHead', 'approve', {}], ['kiHead', 'reject', { note: 'x' }],
      ['kiHead', 'request-revision', { note: 'x' }], ['kiStaff', 'cancel', {}],
    ];
    for (const [who, action, body] of decisions) {
      const before = await waiting('kiStaff', `Sudah ${action}`, 30);
      await act(who, before.id, action, body);
      assert.equal(await sendPendingReminders(), 0, action);

      const after = await waiting('kiStaff', `Nanti ${action}`, 30);
      assert.equal(await sendPendingReminders(), 1);
      await act(who, after.id, action, body);
      assert.deepEqual(await inbox('kiHead'), { data: [], unread: 0 }, action);
    }
  });

  test('an inactive or former head gets nothing', async () => {
    await waiting('kiStaff', 'Tanpa kepala', 30);
    await pool.query('UPDATE users SET is_active = FALSE WHERE id = ?', [users.kiHead.id]);
    try {
      assert.equal(await sendPendingReminders(), 0);
    } finally {
      await pool.query('UPDATE users SET is_active = TRUE WHERE id = ?', [users.kiHead.id]);
    }
    assert.equal(await sendPendingReminders(), 1);
    await pool.query(`UPDATE users SET role = 'STAFF' WHERE id = ?`, [users.kiHead.id]);
    try {
      assert.deepEqual(await inbox('kiHead'), { data: [], unread: 0 });
    } finally {
      await pool.query(`UPDATE users SET role = 'HEAD' WHERE id = ?`, [users.kiHead.id]);
    }
  });

  test('the author is told about an approval and a rejection, with the number it had', async () => {
    const yes = await waiting('kiStaff', 'Disetujui', 1);
    await act('kiHead', yes.id, 'approve');
    const no = await waiting('kiStaff', 'Ditolak', 1);
    await act('kiHead', no.id, 'reject', { note: 'Salah tujuan' });

    const { data, unread } = await inbox('kiStaff');
    assert.equal(unread, 2);
    assert.deepEqual(
      data.map((n: Json) => [n.type, n.document_id, n.title, n.status, n.archive_number]),
      [['DECISION', no.id, 'Ditolak', 'REJECTED', no.archive_number], ['DECISION', yes.id, 'Disetujui', 'APPROVED', yes.archive_number]],
    );
    assert.equal((await inbox('kiStaff2')).data.length, 0, 'not to colleagues');
  });

  test('notifications disappear when the user moves to another division', async () => {
    const doc = await waiting('kiStaff', 'Pindah', 1);
    await act('kiHead', doc.id, 'approve');
    await pool.query('UPDATE users SET division_id = ? WHERE id = ?', [users.keuHead.division_id, users.kiStaff.id]);
    try {
      assert.deepEqual(await inbox('kiStaff'), { data: [], unread: 0 });
    } finally {
      await pool.query('UPDATE users SET division_id = ? WHERE id = ?', [users.kiStaff.division_id, users.kiStaff.id]);
    }
  });

  test('marks one or all as read, never those of someone else', async () => {
    for (const title of ['A', 'B', 'C']) await act('kiHead', (await waiting('kiStaff', title, 1)).id, 'approve');
    const [first] = (await inbox('kiStaff')).data;
    assert.equal((await api('kiHead', 'POST', `/api/notifications/${first.id}/read`)).status, 404);
    assert.equal((await api('kiStaff', 'POST', '/api/notifications/abc/read')).status, 404);
    assert.equal((await inbox('kiStaff')).unread, 3);
    assert.equal((await api('kiStaff', 'POST', `/api/notifications/${first.id}/read`)).status, 200);
    const after = await inbox('kiStaff');
    assert.equal(after.unread, 2);
    assert.ok(after.data[0].read_at);
    assert.equal((await api('kiStaff', 'POST', '/api/notifications/read-all')).status, 200);
    assert.equal((await inbox('kiStaff')).unread, 0);
    assert.equal((await api(null, 'GET', '/api/notifications')).status, 401);
  });
});
