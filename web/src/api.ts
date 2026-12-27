import { useSession } from './stores/session';

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

let onUnauthorized = () => {};
/** Called when the server answers 401 (expired or revoked session). */
export function setUnauthorizedHandler(fn: () => void) {
  onUnauthorized = fn;
}

interface RequestOptions { method?: string; body?: unknown }

async function request(path: string, { method = 'GET', body }: RequestOptions = {}): Promise<Response> {
  const session = useSession();
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (session.token) headers.Authorization = `Bearer ${session.token}`;

  let res: Response;
  try {
    res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, 'Tidak dapat terhubung ke server. Periksa koneksi Anda.');
  }
  if (res.ok) return res;
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/api/auth/login') {
    session.clear();
    onUnauthorized();
    throw new ApiError(401, data.error || 'Sesi berakhir, silakan masuk kembali.');
  }
  throw new ApiError(res.status, data.error || `Terjadi kesalahan (${res.status})`);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function api<T = any>(path: string, options?: RequestOptions): Promise<T> {
  const res = await request(path, options);
  return await res.json().catch(() => ({})) as T;
}

/** Fetches a file with the session token and saves it under the name the server gives. */
export async function download(path: string): Promise<void> {
  const res = await request(path);
  const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'surat.pdf';
  const url = URL.createObjectURL(await res.blob());
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const isUnauthorized = (err: unknown) => err instanceof ApiError && err.status === 401;
export const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));
