import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../../..');

function required(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === '') {
    throw new Error(`Missing required environment variable ${name}`);
  }
  return value;
}

function positive(name: string, fallback: number): number {
  const value = Number(process.env[name] || fallback);
  if (!(value > 0)) throw new Error(`${name} must be a positive number`);
  return value;
}

export const config = {
  port: Number(process.env.PORT ?? 3000),
  // Time zone used to decide which month a number belongs to.
  timeZone: process.env.APP_TZ ?? 'Asia/Jakarta',
  jwtSecret: required('JWT_SECRET'),
  jwtExpiresIn: (process.env.JWT_EXPIRES_IN ?? '8h') as `${number}h` | `${number}m` | `${number}d`,
  // Connections per service process. Keep (all replicas) * dbPoolSize below MySQL max_connections.
  dbPoolSize: Number(process.env.DB_POOL_SIZE ?? 10),
  // FR-04: remind the Kepala Divisi of letters waiting longer than this, checked at this interval.
  reminder: {
    afterHours: positive('REMINDER_AFTER_HOURS', 24),
    checkMinutes: positive('REMINDER_CHECK_MINUTES', 15),
  },
  // FR-12: official PDFs. Relative paths start at the repository root. Without a certificate
  // letters cannot be approved.
  pdf: {
    storageDir: path.resolve(ROOT, process.env.PDF_STORAGE_DIR || 'storage/letters'),
    p12Path: process.env.PDF_SIGN_P12_PATH ? path.resolve(ROOT, process.env.PDF_SIGN_P12_PATH) : '',
    passphrase: process.env.PDF_SIGN_P12_PASSPHRASE ?? '',
  },
  // Google sign-in (optional). Enabled when client id, secret and redirect URI are all set.
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID ?? '',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? '',
    redirectUri: process.env.GOOGLE_REDIRECT_URI ?? '',
    // Comma-separated email domains allowed to sign in, e.g. "uisi.ac.id,student.uisi.ac.id". Empty = any verified Google account.
    allowedDomains: (process.env.GOOGLE_ALLOWED_DOMAINS ?? '')
      .split(',').map((d) => d.trim().toLowerCase()).filter(Boolean),
  },
  db: {
    host: process.env.DB_HOST ?? '127.0.0.1',
    port: Number(process.env.DB_PORT ?? 3306),
    user: required('DB_USER'),
    password: process.env.DB_PASSWORD ?? '',
    database: required('DB_NAME'),
  },
};
