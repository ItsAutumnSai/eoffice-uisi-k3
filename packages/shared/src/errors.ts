export class HttpError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const notFound = (message = 'Dokumen tidak ditemukan') => new HttpError(404, message);
export const forbidden = (message = 'Akses ditolak') => new HttpError(403, message);
export const conflict = (message: string) => new HttpError(409, message);
export const unprocessable = (message: string) => new HttpError(422, message);

/** MySQL driver errors carry the server error number. */
export const errno = (err: unknown): number | undefined => (err as { errno?: number } | null)?.errno;
