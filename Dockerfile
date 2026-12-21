# Two images are built from this file:
#   default (target "run"): the web app and the weekly export job
#   target "migrate": the database setup job run before each deployment
FROM node:22-alpine AS deps
WORKDIR /app
# npm ci runs "prisma generate", which needs the schema and config. The address
# below is a placeholder that satisfies the config; nothing connects to it.
ENV DATABASE_URL=postgresql://build@localhost:5432/build
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
RUN npm ci

FROM node:22-alpine AS build
WORKDIR /app
ENV DATABASE_URL=postgresql://build@localhost:5432/build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx prisma generate && npm run build && npm run build:jobs

# Database setup job: applies migrations and permissions (see ops/migrate.mjs).
# Production dependencies only (they include the Prisma CLI); it never serves traffic.
FROM node:22-alpine AS migrate-deps
WORKDIR /app
ENV DATABASE_URL=postgresql://build@localhost:5432/build
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
RUN npm ci --omit=dev

FROM node:22-alpine AS migrate
WORKDIR /app
ENV NODE_ENV=production
RUN apk add --no-cache openssl
COPY --from=migrate-deps /app/node_modules ./node_modules
COPY package.json prisma.config.ts ./
COPY prisma ./prisma
COPY ops/migrate.mjs ./migrate.mjs
USER node
CMD ["node", "migrate.mjs"]

# Web app and weekly export job (the default target, so it stays last).
FROM node:22-alpine AS run
WORKDIR /app
ARG BUILD_SHA=dev
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 BUILD_SHA=$BUILD_SHA
RUN addgroup -S app && adduser -S app -G app
COPY --from=build --chown=app:app /app/.next/standalone ./
COPY --from=build --chown=app:app /app/.next/static ./.next/static
COPY --from=build --chown=app:app /app/public ./public
COPY --from=build --chown=app:app /app/prisma ./prisma
# Weekly SharePoint export job, run with: node export-job.mjs
COPY --from=build --chown=app:app /app/dist/export-job.mjs ./export-job.mjs
USER app
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
CMD ["node", "server.js"]
