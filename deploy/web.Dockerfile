# syntax=docker/dockerfile:1.7
# BibuBots web app (Next.js standalone). Build context = repository root:
#   docker build -f deploy/web.Dockerfile -t bibubots-web:latest .

ARG NODE_VERSION=24
ARG PNPM_VERSION=11.4.0

FROM node:${NODE_VERSION}-bookworm-slim AS builder
ARG PNPM_VERSION
RUN npm install -g pnpm@${PNPM_VERSION}
WORKDIR /app
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1 \
    CORE_URL=http://core:4000
RUN pnpm install --frozen-lockfile --ignore-scripts --filter "bibubots" --filter "@bibubots/web..." \
 && pnpm --filter @bibubots/web build

FROM node:${NODE_VERSION}-bookworm-slim AS runtime
RUN apt-get update \
 && apt-get install -y --no-install-recommends tini \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    CORE_URL=http://core:4000
# outputFileTracingRoot is the repo root, so the standalone tree mirrors the monorepo layout.
COPY --from=builder --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=builder --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder --chown=node:node /app/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "apps/web/server.js"]
