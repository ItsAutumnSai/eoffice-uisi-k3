// The Zod schemas must keep the API's Indonesian error messages (no database needed).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HttpError } from '@eoffice/shared/errors.ts';
import { absent, id, paging, parse, text, z } from '@eoffice/shared/validation.ts';

const message = (fn: () => unknown) => {
  try {
    fn();
  } catch (err) {
    assert.ok(err instanceof HttpError);
    assert.equal(err.status, 400);
    return err.message;
  }
  assert.fail('expected a 400');
};

test('ids: missing vs invalid', () => {
  const schema = z.object({ category_id: id('category_id') });
  assert.equal(message(() => parse(schema, {})), 'category_id wajib diisi');
  assert.equal(message(() => parse(schema, { category_id: '3' })), 'category_id tidak valid');
  assert.equal(message(() => parse(schema, { category_id: 1.5 })), 'category_id tidak valid');
  assert.equal(message(() => parse(schema, { category_id: -1 })), 'category_id tidak valid');
  assert.deepEqual(parse(schema, { category_id: 3 }), { category_id: 3 });
});

test('text is trimmed and bounded', () => {
  const schema = z.object({ name: text('Nama', 5), note: absent(text('Catatan', 10)) });
  assert.equal(message(() => parse(schema, { name: '   ' })), 'Nama wajib diisi');
  assert.equal(message(() => parse(schema, { name: 'panjang sekali' })), 'Nama maksimal 5 karakter');
  assert.equal(message(() => parse(schema, { name: 5 })), 'Nama tidak valid');
  assert.deepEqual(parse(schema, { name: ' Ani ', note: null }), { name: 'Ani', note: undefined });
});

test('paging falls back to defaults and clamps', () => {
  assert.deepEqual(parse(paging, {}), { limit: 50, offset: 0 });
  assert.deepEqual(parse(paging, { limit: '500', offset: '-3' }), { limit: 100, offset: 0 });
  assert.deepEqual(parse(paging, { limit: 'x', offset: '20' }), { limit: 50, offset: 20 });
});

test('a missing body counts as an empty object', () => {
  assert.equal(message(() => parse(z.object({ note: text('Catatan', 10) }), undefined)), 'Catatan wajib diisi');
});
