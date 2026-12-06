function required(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === '') {
    throw new Error(`Missing required environment variable ${name}`);
  }
  return value;
}

export const config = {
  port: Number(process.env.PORT ?? 3000),
  // Time zone used to decide which month a number belongs to.
  timeZone: process.env.APP_TZ ?? 'Asia/Jakarta',
  jwtSecret: required('JWT_SECRET'),
  jwtExpiresIn: (process.env.JWT_EXPIRES_IN ?? '8h') as `${number}h` | `${number}m` | `${number}d`,
  // Worker processes. 0 = one per CPU core; 1 = single process (development).
  workers: Number(process.env.WEB_CONCURRENCY ?? 1),
  // Connections per worker. Keep workers * dbPoolSize below MySQL max_connections (default 151).
  dbPoolSize: Number(process.env.DB_POOL_SIZE ?? 10),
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
