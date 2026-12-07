// Unit tests for the Google sign-in domain allowlist (no database needed).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { domainAllowed } from '../services/auth-service/src/google.ts';

const UISI = ['uisi.ac.id'];

test('accepts the domain itself and its subdomains', () => {
  assert.equal(domainAllowed('dosen@uisi.ac.id', UISI), true);
  assert.equal(domainAllowed('mhs@student.uisi.ac.id', UISI), true);
  assert.equal(domainAllowed('MHS@Student.UISI.ac.id', UISI), true);
});

test('rejects other and look-alike domains', () => {
  assert.equal(domainAllowed('x@gmail.com', UISI), false);
  assert.equal(domainAllowed('x@fakeuisi.ac.id', UISI), false);
  assert.equal(domainAllowed('x@uisi.ac.id.evil.com', UISI), false);
  assert.equal(domainAllowed('x@ac.id', UISI), false);
  assert.equal(domainAllowed('no-at-sign', UISI), false);
});

test('an empty allowlist accepts any verified account', () => {
  assert.equal(domainAllowed('x@gmail.com', []), true);
});

test('supports several domains', () => {
  assert.equal(domainAllowed('x@partner.org', ['uisi.ac.id', 'partner.org']), true);
});
