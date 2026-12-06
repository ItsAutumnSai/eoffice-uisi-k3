import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatBaseNumber, formatLetterNumber, numberingPeriod } from '../services/document-service/src/services/archiveNumber.ts';

test('the reserved slot is seq/DIV/MM.YY with a 3-digit sequence', () => {
  assert.equal(formatBaseNumber({ seq: 5, divisionCode: 'KI', year: 2026, month: 12 }), '005/KI/12.26');
  assert.equal(formatBaseNumber({ seq: 12, divisionCode: 'KEU', year: 2027, month: 1 }), '012/KEU/01.27');
  assert.equal(formatBaseNumber({ seq: 1234, divisionCode: 'KI', year: 2026, month: 12 }), '1234/KI/12.26');
});

test('the letter number adds the Yayasan archive code of the category', () => {
  const n = { seq: 5, divisionCode: 'KI', archiveCode: 'UND', year: 2026, month: 12 };
  assert.equal(formatLetterNumber(n), '005/KI/UND/12.26');
  assert.equal(formatLetterNumber({ ...n, archiveCode: 'SK', seq: 1 }), '001/KI/SK/12.26');
});

test('appends REV.n only for revisions', () => {
  const n = { seq: 5, divisionCode: 'KI', archiveCode: 'UND', year: 2026, month: 12 };
  assert.equal(formatLetterNumber({ ...n, revisionNo: 0 }), '005/KI/UND/12.26');
  assert.equal(formatLetterNumber({ ...n, revisionNo: 1 }), '005/KI/UND/12.26/REV.1');
  assert.equal(formatLetterNumber({ ...n, revisionNo: 2 }), '005/KI/UND/12.26/REV.2');
});

test('the numbering period follows Jakarta time, not UTC', () => {
  // 2026-11-30 18:30 UTC is already 1 December 01:30 in Jakarta.
  assert.deepEqual(numberingPeriod(new Date('2026-11-30T18:30:00Z'), 'Asia/Jakarta'), { year: 2026, month: 12 });
  assert.deepEqual(numberingPeriod(new Date('2026-12-31T17:00:00Z'), 'Asia/Jakarta'), { year: 2027, month: 1 });
});
