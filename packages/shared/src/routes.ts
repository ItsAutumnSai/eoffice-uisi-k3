// Which service answers which /api path. The gateway (Traefik in Docker, scripts/start.ts
// locally) and the tests route requests with this table.
export const SERVICE_ROUTES = {
  'auth-service': ['/api/auth', '/api/admin', '/api/divisions'],
  'document-service': ['/api/documents', '/api/korin', '/api/categories', '/api/templates', '/api/notifications'],
} as const;

export type ServiceName = keyof typeof SERVICE_ROUTES;
export const SERVICES = Object.keys(SERVICE_ROUTES) as ServiceName[];

export function serviceFor(path: string): ServiceName | null {
  for (const name of SERVICES) {
    if (SERVICE_ROUTES[name].some((prefix) => path === prefix || path.startsWith(`${prefix}/`) || path.startsWith(`${prefix}?`))) return name;
  }
  return null;
}
