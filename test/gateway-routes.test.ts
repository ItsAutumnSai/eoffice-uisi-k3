// Traefik (docker-compose.yml) and the local gateway / tests (routes.ts) must send each
// /api prefix to the same service.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { SERVICE_ROUTES, serviceFor } from '@eoffice/shared/routes.ts';

const COMPOSE = path.resolve(import.meta.dirname, '../docker-compose.yml');

test('docker-compose router rules match routes.ts', async () => {
  const compose = await readFile(COMPOSE, 'utf8');
  for (const [service, prefixes] of Object.entries(SERVICE_ROUTES)) {
    const block = compose.split(/\n  (?=[\w-]+:\n)/).find((b) => b.startsWith(`${service}:`));
    assert.ok(block, `${service} is in docker-compose.yml`);
    const rule = block.match(/routers\.\w+\.rule=(.*)/)?.[1] ?? '';
    const inCompose = [...rule.matchAll(/PathPrefix\(`([^`]+)`\)/g)].map((m) => m[1]).sort();
    assert.deepEqual(inCompose, [...prefixes].sort(), service);
  }
});

test('serviceFor matches whole path segments only', () => {
  assert.equal(serviceFor('/api/documents/5/korin'), 'document-service');
  assert.equal(serviceFor('/api/korin/inbox?limit=1'), 'document-service');
  assert.equal(serviceFor('/api/auth/google/callback?code=x'), 'auth-service');
  assert.equal(serviceFor('/api/divisions'), 'auth-service');
  assert.equal(serviceFor('/api/documentsx'), null);
  assert.equal(serviceFor('/api/unknown'), null);
});
