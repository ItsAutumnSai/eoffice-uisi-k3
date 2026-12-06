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

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function api<T = any>(path: string, { method = 'GET', body }: { method?: string; body?: unknown } = {}): Promise<T> {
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
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/api/auth/login') {
    session.clear();
    onUnauthorized();
    throw new ApiError(401, data.error || 'Sesi berakhir, silakan masuk kembali.');
  }
  if (!res.ok) throw new ApiError(res.status, data.error || `Terjadi kesalahan (${res.status})`);
  return data as T;
}

export const isUnauthorized = (err: unknown) => err instanceof ApiError && err.status === 401;
export const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));
