# One Dockerfile, one target per container (see docker-compose.yml):
#   web               nginx serving the built Vue app
#   auth-service      sign-in, users, divisions
#   document-service  letters, numbering, approval, signed PDFs, KORIN (also runs migrations)
#   standalone        every service + the small gateway in one container, no Traefik

# ---- Web app: built once into static files ----
FROM node:24-alpine AS web-build
WORKDIR /app
COPY package.json package-lock.json ./
COPY web/package.json ./web/
RUN npm ci -w @eoffice/web --include-workspace-root=false
COPY web ./web
RUN npm run build -w @eoffice/web

FROM nginx:1.29-alpine AS web
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=web-build /app/web/dist /usr/share/nginx/html
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --start-interval=2s --retries=3 CMD wget -qO- http://127.0.0.1/ >/dev/null || exit 1

# ---- Node services: TypeScript runs directly (type stripping), no build step ----
FROM node:24-alpine AS node-base
ENV NODE_ENV=production PORT=3000
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/
COPY services/auth-service/package.json ./services/auth-service/
COPY services/document-service/package.json ./services/document-service/
RUN npm ci --omit=dev -w @eoffice/shared -w @eoffice/auth-service -w @eoffice/document-service --include-workspace-root \
  && npm cache clean --force
COPY tsconfig.json ./
COPY packages ./packages
COPY db ./db
COPY scripts/migrate.ts scripts/seed.ts scripts/make-admin.ts scripts/start.ts ./scripts/
RUN mkdir -p /data/letters && chown node:node /data/letters
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=30s --start-interval=2s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT}/healthz >/dev/null || exit 1

FROM node-base AS auth-service
COPY services/auth-service ./services/auth-service
CMD ["node", "services/auth-service/src/server.ts"]

FROM node-base AS document-service
COPY services/document-service ./services/document-service
CMD ["node", "services/document-service/src/server.ts"]

FROM node-base AS standalone
COPY services ./services
COPY --from=web-build /app/web/dist ./web/dist
CMD ["node", "scripts/start.ts"]
