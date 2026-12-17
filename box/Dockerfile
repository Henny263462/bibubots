# syntax=docker/dockerfile:1.7
# BibuBots box image: one unprivileged container per person (Xvfb screens, Chromium, harness CLIs, box-agent).
# Build context is the repository root:
#   docker build -f box/Dockerfile -t bibubots-box:latest .
# (deploy/docker-compose.yml does the same via `docker compose --profile build build box-image`.)

ARG NODE_VERSION=24
ARG PNPM_VERSION=11.4.0

# ---------------------------------------------------------------------------
# 1) Bundle the box-agent (TypeScript + workspace packages -> dist/main.js)
# ---------------------------------------------------------------------------
FROM node:${NODE_VERSION}-bookworm-slim AS builder
ARG PNPM_VERSION
# Dev builds while pnpm-lock.yaml lags behind a package.json: --build-arg PNPM_INSTALL_FLAGS=--no-frozen-lockfile
ARG PNPM_INSTALL_FLAGS=--frozen-lockfile
RUN npm install -g pnpm@${PNPM_VERSION} && pnpm --version
WORKDIR /src
COPY . .
# Only the box-agent, its workspace deps and the root devDependencies (tsx/esbuild).
# No install scripts: nothing native runs here, the runtime deps are installed in stage 2.
RUN pnpm install ${PNPM_INSTALL_FLAGS} --ignore-scripts --filter "bibubots" --filter "@bibubots/box-agent..." \
 && pnpm --filter @bibubots/box-agent run build
# Connector container parts (same image, other entrypoint): connector-agent and the Proton MCP server.
RUN pnpm install ${PNPM_INSTALL_FLAGS} --ignore-scripts --filter "bibubots" --filter "@bibubots/box-agent..." \
      --filter "@bibubots/connector-agent..." --filter "@bibubots/proton-mcp..." \
 && pnpm --filter @bibubots/connector-agent run build \
 && pnpm --filter @bibubots/proton-mcp run build

# ---------------------------------------------------------------------------
# 2) Runtime node_modules of the bundle (node-pty is compiled here: no Linux prebuilds)
# ---------------------------------------------------------------------------
FROM node:${NODE_VERSION}-bookworm AS deps
WORKDIR /opt/box-agent
COPY --from=builder /src/apps/box-agent/dist/ ./
RUN npm install --omit=dev --no-audit --no-fund \
 && npm cache clean --force \
 && test -f node_modules/node-pty/build/Release/pty.node

# 2b) Runtime node_modules of proton-mcp (node-pty for `proton-mcp login`)
FROM node:${NODE_VERSION}-bookworm AS proton-deps
WORKDIR /opt/proton-mcp
COPY --from=builder /src/apps/proton-mcp/dist/ ./
RUN npm install --omit=dev --no-audit --no-fund \
 && npm cache clean --force \
 && test -f node_modules/node-pty/build/Release/pty.node

# ---------------------------------------------------------------------------
# 3) Runtime image
# ---------------------------------------------------------------------------
FROM node:${NODE_VERSION}-bookworm-slim AS runtime
ARG CODEX_VERSION=latest

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      tini ca-certificates curl git python3 ripgrep jq less procps unzip openssh-client \
      locales tzdata \
      xvfb openbox x11vnc websockify xdotool x11-apps x11-utils imagemagick \
      chromium \
      fonts-dejavu-core fonts-liberation2 fonts-noto-core fonts-noto-color-emoji \
 && sed -i 's/^# *de_DE.UTF-8/de_DE.UTF-8/; s/^# *en_US.UTF-8/en_US.UTF-8/' /etc/locale.gen \
 && locale-gen \
 && rm -rf /var/lib/apt/lists/*

# ---- Box page: persistent XFCE desktop on display :0 (box-agent boxspace/desktop.ts) ------------
# Minimal XFCE without recommends (~60 MB layer, GTK comes with Chromium already). Dark defaults live in
# /etc/xdg (system xfconf defaults), so the panel never asks for a first-start layout and per-person
# changes persist in ~/.config/xfce4 on the home volume. German translations only for these packages
# (the slim base image drops /usr/share/locale).
RUN printf "path-include /usr/share/locale/de/*\n" > /etc/dpkg/dpkg.cfg.d/zz-bibu-locale-de \
 && apt-get update \
 && apt-get install -y --no-install-recommends \
      xfce4-session xfwm4 xfce4-panel xfdesktop4 xfce4-settings xfconf thunar xfce4-terminal \
      dbus-x11 adwaita-icon-theme \
 && rm -rf /var/lib/apt/lists/*
COPY box/desktop/xsettings.xml box/desktop/xfwm4.xml box/desktop/xfce4-panel.xml box/desktop/xfce4-desktop.xml \
     box/desktop/xfce4-session.xml box/desktop/xfce4-terminal.xml /etc/xdg/xfce4/xfconf/xfce-perchannel-xml/
COPY box/desktop/xfce4-panel.xml /etc/xdg/xfce4/panel/default.xml
COPY box/desktop/chromium-flags /etc/chromium.d/bibu
RUN chmod 644 /etc/xdg/xfce4/xfconf/xfce-perchannel-xml/*.xml /etc/xdg/xfce4/panel/default.xml /etc/chromium.d/bibu \
 && sed -i "s/\r$//" /etc/chromium.d/bibu
# ---- end box page desktop -----------------------------------------------------------------------

# The node image ships user "node" with uid 1000; the box user is bibu (uid/gid 1000).
RUN userdel -r node 2>/dev/null || true; groupdel node 2>/dev/null || true; \
    groupadd -g 1000 bibu \
 && useradd -m -u 1000 -g 1000 -s /bin/bash -d /home/bibu bibu \
 && mkdir -p /tmp/.X11-unix && chmod 1777 /tmp/.X11-unix

# box-agent bundle + its runtime node_modules
COPY --from=deps /opt/box-agent /opt/box-agent

# Harness CLIs: Codex from npm, Claude Code = the native binary that ships with the Agent SDK
# (same version the SDK drives, so `claude auth login` and turns always agree).
RUN npm install -g @openai/codex@${CODEX_VERSION} --no-audit --no-fund \
 && npm cache clean --force \
 && claude_bin="$(ls -d /opt/box-agent/node_modules/@anthropic-ai/claude-agent-sdk-linux-*/claude | grep -v musl | head -n1)" \
 && test -x "$claude_bin" \
 && ln -s "$claude_bin" /usr/local/bin/claude \
 && claude --version && codex --version

# ---- Connector container: same image, entrypoint `node /opt/connector-agent/main.js` -----------
# proton CLI (github.com/roman-16/proton-cli, MIT), pinned static Go binary, checksum from the
# release's checksums.txt. `npx` (for npm-based MCP servers) ships with the node base image.
ARG TARGETARCH
ARG PROTON_CLI_VERSION=5.8.1
ARG PROTON_CLI_SHA256_AMD64=84f208e5c978e30bb2c39f1bd4d5a350615cedfd37f16bc466eb66c340c3c3aa
ARG PROTON_CLI_SHA256_ARM64=ac1845b83df0a08c7cf1b6d4598df492a64cc99bf591b3d119748e4b91693fef
RUN arch="${TARGETARCH:-$(dpkg --print-architecture)}" \
 && case "$arch" in \
      amd64) sum="$PROTON_CLI_SHA256_AMD64" ;; \
      arm64) sum="$PROTON_CLI_SHA256_ARM64" ;; \
      *) echo "unsupported architecture: $arch" >&2; exit 1 ;; \
    esac \
 && curl -fsSL -o /usr/local/bin/proton "https://github.com/roman-16/proton-cli/releases/download/v${PROTON_CLI_VERSION}/proton-cli_linux_${arch}" \
 && echo "${sum}  /usr/local/bin/proton" | sha256sum -c - \
 && chmod 755 /usr/local/bin/proton \
 && PROTON_NO_UPDATE_CHECK=1 PROTON_NO_LOG=1 proton version
COPY --from=builder /src/apps/connector-agent/dist/ /opt/connector-agent/
COPY --from=proton-deps /opt/proton-mcp /opt/proton-mcp
# /data: the connector's per-person volume; a fresh volume takes over this (bibu-owned) directory.
RUN chmod 755 /opt/proton-mcp/main.js \
 && ln -s /opt/proton-mcp/main.js /usr/local/bin/proton-mcp \
 && mkdir -p /data && chown 1000:1000 /data \
 && proton-mcp --version && npx --version
# ---- end connector container ----------------------------------------------------------------------

# Entrypoint: hides BOX_TOKEN from /proc/<pid>/environ, then execs tini.
COPY box/entrypoint.sh /usr/local/bin/bibu-entrypoint
RUN sed -i 's/\r$//' /usr/local/bin/bibu-entrypoint && chmod 755 /usr/local/bin/bibu-entrypoint

# Home is a per-person Docker volume; a fresh volume is seeded from this (bibu-owned) directory.
RUN mkdir -p /home/bibu/.harness/claude /home/bibu/.harness/codex /home/bibu/.bibu /home/bibu/shared /home/bibu/bots \
 && chown -R bibu:bibu /home/bibu

ENV NODE_ENV=production \
    HOME=/home/bibu \
    BOX_HOME=/home/bibu \
    LANG=de_DE.UTF-8 \
    LC_ALL=de_DE.UTF-8 \
    TZ=Europe/Berlin \
    CHROMIUM_BIN=/usr/bin/chromium \
    CLAUDE_CODE_EXECUTABLE=/usr/local/bin/claude \
    CLAUDE_CONFIG_DIR=/home/bibu/.harness/claude \
    CODEX_HOME=/home/bibu/.harness/codex \
    DISABLE_AUTOUPDATER=1 \
    BROWSER=true

USER bibu
WORKDIR /home/bibu

# websockify ports for screens (display N -> 6080+N), reachable only on the box network.
# 6080 = the person's desktop (display :0, box page).
EXPOSE 6080-6099

# tini (exec'd by the entrypoint) reaps X11/Chromium/harness children; no root at runtime (cap_drop: ALL).
ENTRYPOINT ["/usr/local/bin/bibu-entrypoint"]
CMD ["node", "--enable-source-maps", "/opt/box-agent/main.js"]
