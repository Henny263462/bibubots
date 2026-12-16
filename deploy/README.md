# BibuBots auf mc1 betreiben

Diese Anleitung installiert BibuBots auf einem Linux-Server (Ziel: **mc1**, 16 GB RAM) mit Docker.
Alle Befehle laufen im Ordner `deploy/` des Repositorys.

## Was läuft wo?

| Dienst | Aufgabe |
| --- | --- |
| `gateway` (Caddy) | Einziger Eingang. `/api/*`, `/mcp*`, `/box/*` → core:4000 (inkl. WebSockets), alles andere → web:3000 |
| `core` (Container `bibubots-core`) | API, WebSockets, MCP-Gateway, Zeitpläne, startet die Boxen |
| `web` | Web-App (Next.js) |
| `postgres` | Datenbank (Postgres 17) |
| `docker-proxy` | Schmaler Zugang zur Docker-API für core (nur Container, Images, Netzwerke, Volumes) |
| `cloudflared` | Optional: Cloudflare Tunnel nach außen (Profil `tunnel`) |
| `box-image` | Nur zum Bauen des Box-Images (Profil `build`), läuft nie |
| Boxen | **Ein Container pro Person** (`bibubots-box-…`), von core erzeugt, jede in ihrem eigenen Netz `bibubots-box-<boxId>`. Darin: Box-Agent, Claude Code, Codex, Bildschirme (Xvfb + Chromium + VNC) |

Die Boxen laufen ohne Rechte (`cap_drop: ALL`, `no-new-privileges`, Speichergrenze) als Benutzer `bibu` (uid 1000).
Das Home-Verzeichnis jeder Person ist ein eigenes Docker-Volume (`bibubots-home-<user>`).
Zugangsdaten für Dienste (Mail usw.) bleiben in core; in die Box kommen nur kurzlebige MCP-Tokens.

**Netzwerk-Trennung:** Jede Box hängt allein in ihrem eigenen Bridge-Netz `bibubots-box-<boxId>`. core verbindet
seinen Container (`bibubots-core`, Name fest über `CORE_CONTAINER_NAME`) selbst mit jedem dieser Netze. Boxen
erreichen also nur core und das Internet, aber weder andere Boxen (deren Bildschirme/VNC) noch postgres, web
oder den docker-proxy. Den Containernamen `bibubots-core` daher nicht ändern.

## 1. Voraussetzungen

- Linux mit Docker Engine ≥ 24 und dem Compose-Plugin (`docker compose version`)
- 16 GB RAM, ≥ 30 GB freier Speicher (Box-Image ~2–3 GB, dazu Daten)
- Git

```bash
git clone <repo-url> bibubots
cd bibubots/deploy
```

## 2. Konfiguration

```bash
cp .env.example .env
openssl rand -hex 32   # → BETTER_AUTH_SECRET
openssl rand -hex 24   # → POSTGRES_PASSWORD (auch in DATABASE_URL eintragen!)
nano .env
```

Wichtig:
- `APP_URL` = die Adresse, die später im Browser steht (z. B. `https://bibu.example.de`).
- `DATABASE_URL` muss Benutzer, Passwort und Datenbank aus `POSTGRES_*` enthalten.
- `.env` nie einchecken oder weitergeben.

## 3. Box-Image bauen

Das Box-Image enthält Chromium, Xvfb, VNC, Claude Code, Codex und den Box-Agent. Der erste Bau dauert einige Minuten.

```bash
docker compose build box-image
docker image ls bibubots-box   # → bibubots-box:latest
```

Neue Codex-Version erzwingen: `docker compose build --no-cache box-image`
(oder gezielt: `--build-arg CODEX_VERSION=<version>` beim direkten `docker build -f box/Dockerfile .` aus dem Repo-Wurzelordner).
Claude Code kommt in der Version, die zum Agent SDK passt; die Selbstaktualisierung ist abgeschaltet.

## 4. Starten

```bash
docker compose up -d --build
docker compose ps
docker compose logs -f core
```

Test lokal auf dem Server: `curl http://127.0.0.1:8080/api/health`.

## 5. Erster Admin

Öffne `APP_URL` im Browser und registriere dich. **Die erste Registrierung wird Admin**, danach ist die
freie Registrierung geschlossen; weitere Personen legt der Admin in der App an.
Websuche (Firecrawl) und Push-Schlüssel (VAPID) übernimmt core beim Start aus `.env`
(`FIRECRAWL_MODE`, `FIRECRAWL_URL`, `FIRECRAWL_API_KEY`, `VAPID_*`) als Startwerte; im Admin-Bereich
(Einstellungen) lassen sie sich danach ändern. Ohne `VAPID_*` erzeugt core die Schlüssel selbst.

## 6. Von außen erreichbar machen (Cloudflare Tunnel)

1. Cloudflare Dashboard → Zero Trust → Networks → Tunnels → *Create a tunnel* (Typ *Cloudflared*), Token kopieren.
2. Token in `.env` als `TUNNEL_TOKEN=` eintragen.
3. Im Tunnel einen *Public Hostname* anlegen:

   | Feld | Wert |
   | --- | --- |
   | Hostname | `bibu.example.de` (= `APP_URL`) |
   | Service | `http://gateway:80` |

   Als Konfigurationsdatei (falls lokal verwaltet) sieht das so aus:

   ```yaml
   ingress:
     - hostname: bibu.example.de
       service: http://gateway:80
     - service: http_status:404
   ```

   WebSockets funktionieren über den Tunnel ohne weitere Einstellungen.
4. Starten: `docker compose --profile tunnel up -d`

Ohne Tunnel: `GATEWAY_BIND=0.0.0.0` setzen und einen eigenen Reverse-Proxy mit TLS davorstellen.
Caddy macht hier bewusst kein HTTPS.

## 7. Harness-Anmeldung (Claude Code / Codex)

Jede Person meldet ihre Harnesses selbst in der App an (Harness-Einstellungen → *Anmelden*):

- **Claude Code**: Die App zeigt einen Link. Dort mit dem Claude-Konto (Pro/Max) anmelden, den angezeigten
  Code kopieren und in der App einfügen.
- **Codex**: Die App zeigt einen Link und einen Gerätecode (z. B. `ABCD-12345`). Link öffnen, mit ChatGPT anmelden, Code eingeben.

Die Anmeldung läuft in der Box der Person. Eingegebene Codes werden nur an das Anmeldeprogramm weitergereicht
und nirgends gespeichert oder protokolliert. Die Anmeldedaten liegen danach im Home-Volume der Person
(`/home/bibu/.harness/claude` bzw. `/home/bibu/.harness/codex`).

API-Schlüssel statt Abo sind möglich, aber nicht der Normalfall: Dafür müsste die Box mit
`CLAUDE_AUTH_METHOD=api_key` / `CODEX_AUTH_METHOD=api_key` und dem Schlüssel in ihrer Umgebung laufen.
Ohne diese Einstellung reicht der Box-Agent `ANTHROPIC_API_KEY`/`OPENAI_API_KEY` nie an die Harnesses weiter.

## 8. RAM-Planung (16 GB)

| Verbraucher | ungefähr |
| --- | --- |
| postgres + core + web + gateway | 0,8–1,5 GB |
| Box im Leerlauf (nur Box-Agent) | ~0,1 GB |
| je laufender Harness-Prozess (Claude Code / Codex) | 0,3–0,6 GB |
| je offenem Bildschirm (Xvfb + Chromium + VNC) | 0,5–1,5 GB |

`BOX_MEMORY_MB` (Standard 4096) begrenzt jede Box. Beispiel: 4 Personen mit je einem Bildschirm und einem laufenden
Bot ≈ 4 × (1 + 0,5) GB + 1,5 GB ≈ 7,5 GB. Ungenutzte Bildschirme in der App schließen spart am meisten.
`/dev/shm` jeder Box ist 1 GB groß (für Chromium) und zählt zum Speicher, solange er belegt ist.

## 9. Backups

Wichtige Daten:
- Datenbank (Volume `bibubots_pgdata`)
- Dateien/Anhänge von core (Volume `bibubots_coredata`)
- Home-Volumes der Personen (`bibubots-home-*`: Dateien der Bots, Browser-Profile, Harness-Anmeldungen)

```bash
# Datenbank (konsistent, im laufenden Betrieb)
docker compose exec -T postgres pg_dump -U bibu -d bibubots -Fc > backup-$(date +%F).dump

# core-Daten und Home-Volumes als tar
for v in bibubots_coredata $(docker volume ls -q --filter name=bibubots-home-); do
  docker run --rm -v "$v":/v:ro -v "$PWD":/backup debian:bookworm-slim \
    tar czf "/backup/$v-$(date +%F).tgz" -C /v .
done
```

Wiederherstellen der Datenbank: `docker compose exec -T postgres pg_restore -U bibu -d bibubots --clean < backup-….dump`.
Die Backups enthalten Harness-Anmeldungen und private Dateien – sicher aufbewahren.

## 10. Aktualisieren

```bash
cd bibubots && git pull
cd deploy
docker compose build box-image   # neues Box-Image
docker compose up -d --build                     # core, web, gateway neu
```

core führt Datenbank-Migrationen beim Start automatisch aus. Laufende Boxen behalten ihr altes Image, bis sie
neu erzeugt werden; zum sofortigen Wechsel die Box-Container entfernen (die Home-Volumes bleiben erhalten):

```bash
docker ps -q --filter label=bibubots.box | xargs -r docker rm -f
```

core legt sie beim nächsten Bedarf mit dem neuen Image wieder an.

## Fehlersuche

- `docker compose logs -f core` – Box-Verbindungen, Läufe, Fehler
- `docker logs -f bibubots-box-…` – Box-Agent (JSON-Zeilen)
- `docker network ls --filter name=bibubots-box-` – Netze der Boxen; `docker network inspect bibubots-box-…`
  muss genau die Box und `bibubots-core` zeigen. Verbindet sich eine Box nicht: Läuft core unter dem Namen `bibubots-core`?
- `docker compose exec core curl -s http://docker-proxy:2375/version` – Docker-Zugriff von core
- Box-Image fehlt → Schritt 3. Box startet nicht → `BOX_MEMORY_MB` und freien RAM prüfen.

## Dokploy (aufgeteilt in mehrere Services)

Statt einer großen Compose-Datei kann BibuBots in Dokploy als vier Compose-Services laufen (`deploy/dokploy/`). So baut ein Push nur das neu, was sich geändert hat:

| Service | Datei | Watch Paths | Domain |
| --- | --- | --- | --- |
| DB | `deploy/dokploy/db.yml` | `deploy/dokploy/db.yml` | – |
| Core | `deploy/dokploy/core.yml` | `apps/core/**`, `packages/**`, `deploy/core.Dockerfile*`, `deploy/dokploy/core.yml`, `pnpm-lock.yaml` | `<host>` Pfad `/api` → `core:4000` |
| Web | `deploy/dokploy/web.yml` | `apps/web/**`, `packages/**`, `deploy/web.Dockerfile*`, `deploy/dokploy/web.yml`, `pnpm-lock.yaml` | `<host>` Pfad `/` → `web:3000` |
| Box-Image | `deploy/dokploy/box-image.yml` | `box/**`, `apps/box-agent/**`, `packages/shared/**`, `deploy/dokploy/box-image.yml`, `pnpm-lock.yaml` | – |

- Reihenfolge beim ersten Mal: DB (legt das Netz `bibubots` an), Box-Image, Core, Web.
- Traefik leitet `/api` (REST, WebSockets, Login) direkt an den Core, alles andere an die Web-App; Caddy wird hier nicht gebraucht. `/box` und `/mcp` sind von außen nicht erreichbar.
- Umgebung: DB braucht `POSTGRES_*`; Core braucht alles aus `.env.example`, mit `DATABASE_URL=postgres://bibu:…@bibubots-postgres:5432/bibubots`. Web braucht nichts.
- Die Volumes sind `external` (Standard: `bibubots-lnuent_pgdata`, `bibubots-lnuent_coredata`, änderbar über `PGDATA_VOLUME` / `COREDATA_VOLUME`) und überleben das Löschen eines Services. Vorher einmal anlegen: `docker volume create <name>`.
- Ein neues Box-Image wirkt erst, wenn die Box einer Person neu erstellt wird.
