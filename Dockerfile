# syntax=docker/dockerfile:1.7

# -----------------------------------------------------------------------------
# Stage 1: Base Node.js 22 + pnpm (Corepack)
# Note: Node 22 ships built-in `node:sqlite` (with FTS5), so no native C++
# compiler toolchain is required.
# -----------------------------------------------------------------------------
FROM node:22-bookworm-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable && corepack prepare pnpm@12.28.0 --activate
WORKDIR /app

# -----------------------------------------------------------------------------
# Stage 2: Build Backend (TypeScript -> dist/)
# -----------------------------------------------------------------------------
FROM base AS build-backend
COPY package.json pnpm-lock.yaml tsconfig.json ./
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY src ./src
RUN pnpm run build

# -----------------------------------------------------------------------------
# Stage 3: Build Frontend SPA (React + Vite + Tailwind v4 -> web/dist/)
# -----------------------------------------------------------------------------
FROM base AS build-frontend
COPY web/package.json web/pnpm-lock.yaml ./web/
RUN pnpm --dir web install --frozen-lockfile
COPY web ./web
RUN pnpm --dir web build

# -----------------------------------------------------------------------------
# Stage 4: Production Dependencies Only
# -----------------------------------------------------------------------------
FROM base AS prod-deps
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --prod --frozen-lockfile --ignore-scripts

# -----------------------------------------------------------------------------
# Stage 5A: Runtime Lite (Default — Ideal for Cloudflare Containers / R2 / D1)
# Fast startup, low memory footprint; Open-Access HTTP downloads + PDF uploads
# work out of the box without bundling headless Chromium.
# -----------------------------------------------------------------------------
FROM node:22-bookworm-slim AS runtime-lite
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl \
    && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    WEB_HOST=0.0.0.0 \
    WEB_PORT=8080 \
    WEB_PLAYWRIGHT_ENABLED=false \
    STORAGE_DB_DRIVER=sqlite \
    STORAGE_OBJECT_DRIVER=local

COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build-backend /app/dist ./dist
COPY --from=build-frontend /app/web/dist ./web/dist
COPY package.json ./

RUN mkdir -p /app/data /app/storage /app/auth \
    && chown -R node:node /app

USER node
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD curl -fsS http://127.0.0.1:${WEB_PORT}/api/health || exit 1

CMD ["node", "dist/server/index.js"]

# -----------------------------------------------------------------------------
# Stage 5B: Runtime Full (Includes Playwright Chromium for CUHK EZproxy)
# Build with: docker build --target runtime-full -t human-hub:full .
# -----------------------------------------------------------------------------
FROM runtime-lite AS runtime-full
USER root
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    WEB_PLAYWRIGHT_ENABLED=true

RUN ./node_modules/.bin/playwright install --with-deps chromium \
    && chown -R node:node /ms-playwright

USER node
