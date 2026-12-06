function required(name) {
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
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '8h',
  // Worker processes. 0 = one per CPU core; 1 = single process (development).
  workers: Number(process.env.WEB_CONCURRENCY ?? 1),
  // Connections per worker. Keep workers * dbPoolSize below MySQL max_connections (default 151).
  dbPoolSize: Number(process.env.DB_POOL_SIZE ?? 10),
  db: {
    host: process.env.DB_HOST ?? '127.0.0.1',
    port: Number(process.env.DB_PORT ?? 3306),
    user: required('DB_USER'),
    password: process.env.DB_PASSWORD ?? '',
    database: required('DB_NAME'),
  },
};
