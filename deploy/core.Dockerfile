# syntax=docker/dockerfile:1.7
# BibuBots core (API, WebSockets, MCP gateway, scheduler). Build context = repository root:
#   docker build -f deploy/core.Dockerfile -t bibubots-core:latest .

ARG NODE_VERSION=24
ARG PNPM_VERSION=11.4.0

FROM node:${NODE_VERSION}-bookworm-slim AS base
ARG PNPM_VERSION
RUN npm install -g pnpm@${PNPM_VERSION} && npm cache clean --force

# --- install workspace deps (+ root devDependencies: tsx runs the TypeScript sources).
# The repo uses nodeLinker=hoisted, which installs the whole lockfile despite --filter; the isolated
# linker keeps this image to core's dependency graph. --ignore-scripts skips native builds core does not
# need (esbuild and pglite work from their prebuilt packages).
FROM base AS builder
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile --ignore-scripts --config.node-linker=isolated --filter "bibubots" --filter "@bibubots/core..." \
 && rm -rf apps/web apps/mobile apps/desktop apps/box-agent box

# --- runtime
FROM node:${NODE_VERSION}-bookworm-slim AS runtime
RUN apt-get update \
 && apt-get install -y --no-install-recommends tini ca-certificates curl \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=builder --chown=node:node /app /app
RUN mkdir -p /data && chown node:node /data

ENV NODE_ENV=production \
    PORT=4000 \
    DATA_DIR=/data \
    TZ=Europe/Berlin
USER node
WORKDIR /app/apps/core
EXPOSE 4000
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD curl -fsS http://127.0.0.1:4000/api/health >/dev/null || exit 1
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "--enable-source-maps", "--import", "tsx", "src/main.ts"]
