# Web app: built once into static files.
FROM node:24-alpine AS web
WORKDIR /app
COPY package.json package-lock.json ./
COPY web/package.json ./web/
RUN npm ci --workspace @eoffice/web --include-workspace-root=false
COPY web ./web
RUN npm run build -w @eoffice/web

# API: runs the TypeScript sources directly (Node type stripping).
FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/
COPY services/auth-service/package.json ./services/auth-service/
COPY services/document-service/package.json ./services/document-service/
RUN npm ci --omit=dev -w @eoffice/shared -w @eoffice/auth-service -w @eoffice/document-service --include-workspace-root \
  && npm cache clean --force
COPY tsconfig.json ./
COPY packages ./packages
COPY services ./services
COPY db ./db
COPY scripts/migrate.ts scripts/seed.ts scripts/make-admin.ts scripts/start.ts ./scripts/
COPY --from=web /app/web/dist ./web/dist
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT:-3000}/healthz || exit 1
# Every service plus the local gateway in one container; see docker-compose.yml.
CMD ["node", "scripts/start.ts"]
