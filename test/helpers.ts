// Shared types for the integration tests. Response bodies and query rows are loosely
// typed on purpose: the assertions check their shape.
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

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

export async function listen(server: Server): Promise<string> {
  await new Promise((r) => server.once('listening', r));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
