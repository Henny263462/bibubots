<img src="assets/icon.svg" width="64" height="64" alt="">

# BibuBots

Ein selbst gehostetes Team aus KI-Bots. Jeder Bot hat einen eigenen Chat, ein eigenes Aussehen und einen eigenen Bildschirm, arbeitet mit Claude Code, Codex oder anderen ACP-Harnesses und fragt vor heiklen Aktionen nach.

- **Bots & Chats:** ein durchgehender Chat pro Bot, Gruppenchats, Bots reden miteinander.
- **Aufträge:** Bots starten längere Aufgaben mit beliebigem Harness und Modell.
- **Bildschirme:** jeder Bot hat einen Browser-Bildschirm in seiner Box; du kannst jederzeit übernehmen.
- **Freigaben:** ein zentrales System für alle Harnesses, auch per Push am Handy.
- **Selbstverwaltung:** Bots pflegen Gedächtnis, Skills, Routinen und legen neue Bots an.
- **Eigene Anmeldung:** jede Person meldet sich mit ihrem eigenen Claude- oder ChatGPT-Abo an.

## Aufbau

| Ordner | Inhalt |
| --- | --- |
| `apps/core` | Backend (Hono, Drizzle/Postgres, Better Auth, MCP-Gateway, Orchestrator) |
| `apps/box-agent` | Läuft in der Box jeder Person: Harness-Adapter, Bildschirme, Browser |
| `apps/web` | Web-App (Next.js) |
| `apps/mobile` | App für iOS/Android (Expo) |
| `apps/desktop` | Desktop-App (Electron, lädt die Web-App) |
| `packages/*` | Gemeinsame Verträge, API-Client, 2D-Avatare |
| `box/` | Docker-Image der Box |
| `deploy/` | docker compose, Caddy, Anleitung |
| `docs/spec.md` | Spezifikation |

## Starten

Server: siehe [deploy/README.md](deploy/README.md).

Entwicklung:

```bash
pnpm install
DATABASE_URL=pglite://./data/dev BOX_RUNTIME=external pnpm dev:core   # Backend auf :4000
pnpm dev:web                                                          # Web auf :3000
cd apps/mobile && EXPO_PUBLIC_DEFAULT_SERVER=https://dein-server npx expo start
```
