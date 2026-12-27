// Shared helpers for the integration tests. Response bodies and query rows are loosely
// typed on purpose: the assertions check their shape.
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { SERVICES, serviceFor, type ServiceName } from '@eoffice/shared/routes.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Json = any;

export interface ApiResult {
  status: number;
  body: Json;
}

/** The parts of the mysql2 pool the tests use, with untyped rows. */
export interface TestPool {
  query(sql: string, params?: unknown[]): Promise<Json>;
  end(): Promise<void>;
}

export interface Stack {
  /** Full URL of an /api path on the service that owns it, like the gateway routes it. */
  url(path: string): string;
  close(): Promise<void>;
}

async function listen(server: Server): Promise<string> {
  await new Promise((r) => server.once('listening', r));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

/** Starts every service in this process on a free port. */
export async function startStack(): Promise<Stack> {
  const apps = {
    'auth-service': (await import('../services/auth-service/src/app.ts')).createApp,
    'document-service': (await import('../services/document-service/src/app.ts')).createApp,
  } satisfies Record<ServiceName, unknown>;
  const servers = SERVICES.map((name) => apps[name]().listen(0));
  const bases = Object.fromEntries(await Promise.all(SERVICES.map(async (name, i) => [name, await listen(servers[i]!)])));
  return {
    url(path) {
      const service = serviceFor(path);
      if (!service) throw new Error(`No service answers ${path}`);
      return `${bases[service]}${path}`;
    },
    async close() {
      await Promise.all(servers.map((s) => new Promise((r) => s.close(r))));
    },
  };
}

/** A letter body (TipTap JSON) with one paragraph per argument; '' is an empty paragraph. */
export const letter = (...paragraphs: string[]) => ({
  type: 'doc',
  content: paragraphs.map((text) => (text ? { type: 'paragraph', content: [{ type: 'text', text }] } : { type: 'paragraph' })),
});
