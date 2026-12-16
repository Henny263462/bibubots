# BibuBots – Spezifikation

BibuBots ist ein selbst gehostetes Team aus KI-Bots für die Familie, angelehnt an Grok Bot. Jeder Bot hat Namen, Rolle, Aussehen, Gedächtnis, Routinen und einen eigenen Bildschirm. Die eigentliche Arbeit machen vorhandene Agent-Harnesses (Claude Code, Codex, ACP-Agents) mit dem Abo der jeweiligen Person. BibuBots liefert Oberfläche, Orchestrierung, Freigaben, Boxen und eigene MCP-Werkzeuge.

Hauptzweck für den ersten Nutzer: Ein Vater, der den ganzen Tag in Calls ist, bekommt Hilfe gegen die Mail-Flut (sortieren, zusammenfassen, Antwortentwürfe zur Freigabe). Die Firma nutzt Google Workspace und überlegt einen Wechsel zu Proton.

Sprache der Oberfläche: Deutsch. Code, Bezeichner und Commits: Englisch.

---

## 1. Grundbegriffe

| Begriff | Bedeutung |
| --- | --- |
| Instanz | Eine Installation auf einem Server (mc1, Linux, 16 GB RAM). |
| Person / User | Ein Mensch mit eigenem Login. Der erste User wird Admin. Admins legen weitere User an. |
| Bot | Ein dauerhafter, benannter Agent einer Person. Gehört genau einer Person. |
| Harness | Das Programm, das die Arbeit macht: `claude` (Agent SDK), `codex` (App Server), oder ein ACP-Agent (Gemini, Grok, OpenCode, …). |
| Box | Docker-Container auf mc1 mit Dateien, Terminal, Browsern und virtuellen Bildschirmen. Standard: eine Box pro Person. |
| Haupt-Sitzung | Die Harness-Sitzung, die den Chat eines Bots bedient. |
| Auftrag (Task) | Eine eigene Harness-Instanz, die ein Bot für längere Arbeit startet. Beliebiger Harness, beliebiges Modell. |
| Freigabe (Approval) | Rückfrage an den Menschen vor einer kritischen Aktion. |
| Routine | Zeitgesteuerte Aufgabe eines Bots (Cron). |
| Skill | Wiederverwendbarer Ablauf im `SKILL.md`-Format. |

---

## 2. Features (V1)

### Bots
- Bot erstellen per Formular oder per Beschreibung im Chat („Mach mir einen Bot für meine Rechnungen“).
- Name, Beschreibung, Rolle/Anweisungen, Aussehen (2D-Figur), Harness, Modell, Effort, freigeschaltete Werkzeuge.
- Vorlagen für typische Rollen (Postfach, Recherche, Termine, Chef/Koordination, Allrounder).
- Es gibt keinen Chef-Bot-Typ. „Chef“ ist nur eine Rolle mit der Anweisung, Arbeit an andere Bots zu verteilen.
- Bots dürfen sich selbst verwalten: Beschreibung, Name, Aussehen, Routinen, Skills, Gedächtnis ändern (ohne Freigabe, mit Hinweis und „Rückgängig“). Eigene Anweisungen ändern braucht Freigabe (mit Vorher/Nachher). Eigene Rechte, Werkzeuge, Harness ändern: nie selbst.
- Bots dürfen neue Bots erstellen. Der neue Bot bekommt höchstens die Rechte seines Erstellers. Höchstzahl Bots pro Person (Instanz-Einstellung).

### Chat (Variante A, wie WhatsApp)
- Pro Bot genau ein fortlaufender Direkt-Chat mit der Person.
- Gruppenchats mit einer Person und 2 bis 6 Bots (und optional weiteren Bots). Bots lesen mit und entscheiden selbst, ob sie antworten, reagieren (👍 usw.) oder still bleiben.
- Bots schreiben sich jederzeit gegenseitig (Direktnachricht an anderen Bot derselben Person).
- Live-Ausgabe (Text-Stream), Werkzeug-Schritte eingeklappt sichtbar, Anhänge (Bilder, Dateien), Reaktionen, Antworten auf eine Nachricht (Zitat).
- Aufträge erscheinen im Chat als Karte („🔄 Mails sortieren · Codex · 2 min“). Tippen öffnet den Verlauf des Auftrags.
- Freigaben erscheinen als Karte im Chat und als Push.

### Ablauf einer Nachricht
1. Nachricht kommt an. Der Bot läuft mit seinem gewählten Harness + Modell (Haupt-Sitzung).
2. Der Bot entscheidet selbst: direkt antworten oder Auftrag starten (`task_start`). Faustregel in den System-Anweisungen: Alles, was länger als etwa eine Minute dauert oder viele Werkzeuge braucht, wird ein Auftrag.
3. Aufträge laufen parallel. Wenn ein Auftrag fertig ist, kommt das Ergebnis als System-Ereignis in die Haupt-Sitzung, und der Bot schreibt das Ergebnis in den Chat.
4. Kommt eine neue Nachricht, während die Haupt-Sitzung läuft: Warteschlange (FIFO). Wenn der Harness das kann (Codex), wird sie als Steering in die laufende Runde gegeben.

### Gruppen: Wann wird ein Bot geweckt?
- Standard: wenn er erwähnt wird (`@Name`), direkt angesprochen wird (Antwort auf seine Nachricht) oder die Gruppe „alle lesen alles“ eingestellt hat.
- Schutz vor Endlosschleifen: höchstens N Bot-Nachrichten pro Minute pro Gruppe (Standard 6) und höchstens M aufeinanderfolgende Bot-Nachrichten ohne Menschen (Standard 8). Danach wartet die Gruppe, bis ein Mensch schreibt.
- Antwortet ein Bot mit leerem Text oder genau `[[silent]]`, wird nichts gepostet.

### Aufträge (Tasks)
- Eigene Harness-Instanz in der Box der Person, eigener Arbeitsordner `/home/bibu/bots/<botId>/tasks/<taskId>`.
- Werkzeuge: `task_options`, `task_start`, `task_status`, `task_list`, `task_message`, `task_cancel`.
- Höchstzahl gleichzeitiger Aufträge pro Person (Standard 3), Budget pro Auftrag (max. Laufzeit), Tiefe max. 1 (Aufträge dürfen keine weiteren Aufträge starten).
- Überstehen einen Neustart: Status in der DB, Harness-Sitzung wird fortgesetzt (resume), wenn möglich.

### Box und Bildschirme
- Eine Box pro Person (Standard). Einstellbar pro Instanz: `per_user` oder `per_bot`. Einzelne Bots können „isoliert“ werden (eigene Box).
- In der Box: Debian, Node 24, `claude`, `codex`, Chromium, Xvfb, Openbox, x11vnc, websockify, xdotool, git, python3.
- Jeder Bot hat einen festen Bildschirm (`:N`) mit eigenem Chromium-Profil (eigene Logins) und CDP-Port.
- Browser-Werkzeuge laufen über CDP (Playwright `connectOverCDP`): mehrere Aufträge parallel in eigenen Tabs, ohne Konflikt.
- Computer Use (Screenshot, Maus, Tastatur über xdotool) braucht den Bildschirm exklusiv:
  - Auftrag fordert an (`screen_request`). Frei → sofort vergeben.
  - Belegt → Konflikt-Ereignis an die Haupt-Sitzung des Bots. Der Bot entscheidet: `screen_assign` (vorherigen pausieren), `screen_queue` (warten), `screen_open_extra` (Zusatzbildschirm mit Kopie des Browser-Profils, solange Limit erlaubt).
  - Keine Bot-Entscheidung innerhalb von 30 s → Standard: warten.
  - Kein Lebenszeichen des Halters für 120 s → automatische Freigabe.
  - Mensch übernimmt (Live-Ansicht in der App, „Übernehmen“) → hat immer Vorrang, alle Aufträge pausieren; „Zurückgeben“ gibt den Bildschirm dem vorherigen Halter zurück.
- Live-Ansicht in der App über noVNC (WebSocket durch den core).
- Limits: max. Bildschirme pro Person (Standard 3, inklusive Zusatzbildschirme).
- Zugangsdaten (Mail-Tokens, API-Keys) kommen nie in die Box. Sie liegen nur im core und werden nur über MCP-Werkzeuge benutzt.

### Harnesses
- Claude: eigener Adapter über `@anthropic-ai/claude-agent-sdk`, das unveränderte `claude`-Programm. Anmeldung nur über Anthropics eigenen Ablauf: `claude auth login --claudeai` in einem Pseudo-Terminal in der Box; der Einmal-Code wird von der App nur an stdin durchgereicht, nie gespeichert oder geloggt. Alternativ API-Key (Instanz- oder Personen-Einstellung).
- Codex: eigener Adapter über den Codex App Server (`codex app-server`, JSON-RPC über stdio). Anmeldung per `codex login --device-auth` (Gerätecode) oder API-Key.
- Alle anderen: generischer ACP-Adapter (Agent Client Protocol v1, JSON-RPC über stdio). Ein Harness ist ein Eintrag mit Startbefehl, z. B. `gemini --acp`, `opencode acp`, `grok agent stdio`, `cursor-agent acp`, `kimi acp`, `hermes acp`.
- Jede Person hat eigene Harness-Daten (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`) in ihrer Box. Jeder meldet sich mit seinem eigenen Abo an. Nie das Abo einer Person für eine andere.
- Harness-Wechsel pro Bot jederzeit zwischen zwei Runden. Der Verlauf gehört uns (DB). Beim Wechsel startet der neue Harness mit einem Kontext-Paket (siehe 5.4). Kein automatischer Wechsel bei Limit in V1.
- Verbrauch und Limits anzeigen, soweit der Harness sie meldet.

### Werkzeuge (MCP) und Tool Search
- Unser MCP-Gateway läuft im core (Streamable HTTP, `/mcp`), pro Harness-Sitzung mit eigenem Token (identifiziert Person, Bot, Sitzung/Auftrag).
- Kern-Werkzeuge werden immer geladen (`_meta["anthropic/alwaysLoad"] = true`): `chat_react`, `chat_send`, `task_start`, `task_status`, `memory_search`.
- Alles andere wird erst bei Bedarf geladen. Claude Code und Codex haben Tool Search eingebaut. Für ACP-Agents ohne Tool Search bietet das Gateway auf Wunsch nur zwei Werkzeuge an: `tools_search(query)` und `tools_call(name, args)` (Modus `meta`).
- Jeder MCP-Server/jede Werkzeug-Gruppe hat eine kurze Beschreibung mit Suchwörtern am Anfang.
- Ein Bot sieht nur die Werkzeug-Gruppen, die für ihn freigeschaltet sind.
- Externe MCPs (Google Workspace, Proton über Bridge) kommen später. V1: eigene Werkzeuge + Firecrawl (selbst gehostet oder Cloud, einstellbar).

### Freigaben (ein System für alle Harnesses)
- Zentrale Regel-Prüfung im core. Quellen: Claude `canUseTool`, Codex-Freigabe-Anfragen, ACP `session/request_permission`, und jeder Aufruf eines Gateway-Werkzeugs.
- Entscheidung: `allow`, `ask`, `deny`. `deny` gewinnt immer über `allow`.
- Antworten des Menschen: einmal erlauben, ablehnen, immer erlauben (legt Regel an).
- Pflicht-Rückfrage für: Senden (Mail, Nachrichten nach außen), Bezahlen, Löschen, Veröffentlichen, Rechte ändern, eigene Anweisungen ändern.
- Budget/Not-Aus: Instanz- und Personen-Not-Aus stoppt alle Runden und Aufträge. Protokoll aller Werkzeug-Aufrufe (Audit-Log).

### Gedächtnis, Skills, Routinen
- Gedächtnis pro Bot und gemeinsam pro Person; in der App ansehbar, bearbeitbar, löschbar.
- Skills als `SKILL.md`; werden in die Box geschrieben (`.claude/skills/<name>/SKILL.md` und `.agents/skills/<name>/SKILL.md` im Bot-Ordner).
- Routinen: Cron-Ausdruck + Aufgabe + Ziel-Bot. Bots legen sie selbst an (z. B. Tageszusammenfassung). Ereignis-Auslöser (neue Mail, Webhook) kommen in V2.
- Nachhaken: Bots dürfen über Routinen liegengebliebene Dinge anstoßen.

### Benachrichtigungen
- Push: Expo Push (Handy), Web Push (Web/Electron), mit Aktionen „Erlauben/Ablehnen“ bei Freigaben.
- Ereignisse: Bot braucht dich (Freigabe, Frage, Übernahme), Auftrag fertig, neue Bot-Nachricht während App im Hintergrund.

### Nutzer und Admin
- Eigene Logins pro Person (E-Mail + Passwort). Erster User wird Admin. Admin legt User an, setzt Limits, sieht Instanz-Status. Kein Teilen von Bots zwischen Personen in V1.
- Admin sieht keine Chats anderer Personen.

### Nicht in V1
Einfacher Modus, „Vormachen und zuschauen“, automatischer Harness-Wechsel bei Limit, Ereignis-Routinen, externe MCPs (außer Firecrawl), Teilen von Bots, Electron-Bots auf dem lokalen PC.

---

## 3. Architektur

```
Clients: Web (Next.js) · Desktop (Electron, lädt die Web-App) · Handy (Expo)
        │ HTTPS + WebSocket (über cloudflared-Tunnel → gateway)
mc1 (Linux, Docker Compose)
├── gateway     Caddy: /api/*, /mcp*, /box/* → core:4000, alles andere → web:3000
├── web         Next.js (nur Oberfläche)
├── core        Hono (Node 24): REST, Client-WebSocket, Box-WebSocket, Orchestrator,
│               Freigaben, Scheduler, MCP-Gateway, Push, VNC-Proxy
├── postgres    Daten
├── docker-proxy  Docker-API nur für Container-Verwaltung (tecnativa/docker-socket-proxy)
└── box-<user>  pro Person: box-agent + Harnesses + Bildschirme + Browser
```

- `core` startet und überwacht Boxen über die Docker-API (dockerode → docker-proxy).
- `box-agent` verbindet sich selbst per WebSocket zu `core` (`/box/ws`, Token `BOX_TOKEN` pro Box). Keine eingehenden Ports in der Box außer zum core-Netz (VNC-websockify, CDP nur intern in der Box).
- Harness-Adapter laufen im `box-agent`. Der core kennt nur unsere neutralen Ereignisse (`packages/shared/src/box.ts`, `events.ts`).
- Die MCP-Werkzeuge laufen im core. Werkzeuge, die die Box brauchen (Browser, Bildschirm), leitet der core an den box-agent weiter.
- Datenbank: Postgres mit Drizzle. Für Entwicklung und Tests ohne Docker: PGlite (`DATABASE_URL=pglite://./data/dev`).
- Scheduler: eigener Scheduler im core (croner + DB-Tabelle), funktioniert auch mit PGlite.

### Monorepo

```
apps/core        Hono-Backend
apps/box-agent   Agent in der Box (Adapter, Bildschirme, Browser, PTY-Logins)
apps/web         Next.js-Oberfläche
apps/desktop     Electron-Hülle
apps/mobile      Expo-App
packages/shared  Zod-Schemas, Typen, Protokolle (Single Source of Truth)
packages/api-client  Typisierter REST- und WebSocket-Client (Web + Mobile)
packages/avatar  2D-Bot-Figuren: Datenmodell + plattformneutrale Geometrie
box/             Dockerfile der Box
deploy/          docker-compose.yml, Caddyfile, .env.example, Anleitung
docs/            Spezifikation, Entscheidungen
```

pnpm-Workspace mit `node-linker=hoisted` (wegen Expo und Electron). TypeScript strict überall. ESM.

---

## 4. Stack

| Bereich | Wahl |
| --- | --- |
| Backend | Node 24, Hono, `@hono/node-server`, `@hono/node-ws` |
| DB | Postgres 17 + Drizzle ORM; PGlite für Dev/Tests |
| Auth | Better Auth (E-Mail/Passwort, Admin-Plugin, Bearer-Plugin für Expo/Electron) |
| Validierung | Zod |
| Scheduler | croner + Tabelle `jobs` |
| MCP | `@modelcontextprotocol/sdk` (Streamable HTTP) |
| Claude | `@anthropic-ai/claude-agent-sdk` |
| Codex | `codex app-server` (JSON-RPC stdio) |
| ACP | `@agentclientprotocol/sdk` (Client-Seite) |
| Browser | `playwright-core` `connectOverCDP` |
| PTY | `node-pty` (für Logins) |
| Web | Next.js (App Router), React 19, Tailwind CSS 4, Radix UI Primitives, `motion` (Framer Motion), `lucide-react`, Geist Sans/Mono |
| Desktop | Electron (lädt Server-URL), electron-builder |
| Mobile | Expo (SDK aktuell), Expo Router, Reanimated, react-native-svg, expo-notifications, expo-secure-store |
| Push | Expo Push API, Web Push (VAPID, `web-push`) |
| Websuche | Firecrawl (self-hosted URL oder Cloud, einstellbar) |

---

## 5. Kernabläufe

### 5.1 Nachricht vom Menschen
1. Client `POST /api/conversations/:id/messages` (oder WS `message.send`).
2. core speichert, sendet `message.created` an alle Clients der Person.
3. Orchestrator bestimmt, welche Bots geweckt werden (Direkt-Chat: der Bot; Gruppe: Weck-Regeln).
4. Pro Bot: Haupt-Sitzung frei → `turn.start` an box-agent; belegt → Warteschlange.
5. box-agent streamt `BotEvent`s. core baut daraus die Bot-Nachricht (Text-Stream + Werkzeug-Schritte), speichert sie und leitet Ereignisse an die Clients weiter.
6. Ende der Runde → nächste Nachricht aus der Warteschlange.

### 5.2 Auftrag
1. Bot ruft `task_start` (Gateway). Freigabe-Prüfung. Limits prüfen.
2. core legt Task an, sendet `task.start` an box-agent (Harness, Modell, Arbeitsordner, Prompt, MCP-Token).
3. Ereignisse des Auftrags gehen in den Task-Verlauf (eigene Nachrichten mit `taskId`). Im Chat erscheint eine Task-Karte.
4. Ende → core legt das Ergebnis als System-Nachricht an die Haupt-Sitzung des Bots (neue Runde mit Ergebnis). Der Bot berichtet im Chat.

### 5.3 Freigabe
1. Adapter oder Gateway fragt `approval.request` (Werkzeug, Argumente, Zusammenfassung, Risiko).
2. Regel-Prüfung → `allow`/`deny` sofort, oder `ask`: Approval anlegen, Karte im Chat, Push.
3. Antwort des Menschen → an Adapter/Gateway zurück. „Immer erlauben“ legt Regel an.
4. Timeout (Standard 24 h) → ablehnen.

### 5.4 Harness-Wechsel und Kontext-Paket
- Tabelle `harness_sessions(botId, conversationId, taskId?, harness, nativeSessionId, lastSyncedMessageId)`.
- Laufende Zusammenfassung pro Unterhaltung (`conversations.summary`), aktualisiert alle 20 Nachrichten durch einen kurzen Auftrag des Bots selbst oder beim Wechsel.
- Wechsel zu Harness X ohne Sitzung: neue Sitzung mit Kontext-Paket = Bot-Anweisungen + Gedächtnis-Auszug + Zusammenfassung + letzte 20 Nachrichten (Werkzeug-Ausgaben gekürzt) + Liste der Dateien im Bot-Ordner.
- Zurück zu einem Harness mit bestehender Sitzung: `resume` + Nachtrag aller Nachrichten nach `lastSyncedMessageId`.

### 5.5 Anmeldung eines Harness
- `POST /api/harness/:harness/login` → core → box-agent startet PTY (`claude auth login --claudeai` bzw. `codex login --device-auth`).
- box-agent streamt Ausgabe; erkannte URL/Code gehen als `harness.login.prompt` an den Client.
- Client zeigt „Im Browser öffnen“ und ein Eingabefeld für den Code. `POST /api/harness/:harness/login/input` → box-agent schreibt nur in stdin.
- Status über `claude auth status` / `codex login status`.

---

## 6. Datenmodell (Drizzle, Postgres)

Alle IDs sind Text (`ulid` mit Präfix, z. B. `bot_…`). Zeitstempel `timestamptz`.

- `users`, `sessions`, `accounts`, `verifications` (Better Auth, Rolle `admin|user`)
- `instance_settings` (key/value JSON): `boxMode`, `limits`, `firecrawl`, `defaultHarness`, `apiKeys` (verschlüsselt)
- `user_settings` (userId, JSON): Theme, Push, Harness-Präferenzen
- `bots`: id, userId, name, description, instructions, role, appearance (JSON), harness, model, effort, toolGroups (text[]), isolated (bool), createdByBotId, archivedAt
- `conversations`: id, userId, kind (`direct|group`), title, botId (bei direct), settings (JSON: wakeMode `mention|all`), summary, summaryUpToMessageId
- `conversation_members`: conversationId, memberKind (`user|bot`), memberId
- `messages`: id, conversationId, taskId?, authorKind (`user|bot|system`), authorId, replyToId?, parts (JSON: Text, Anhang, Werkzeug-Schritt, Task-Karte, Approval-Karte, Notice), status (`streaming|done|error`), createdAt
- `reactions`: messageId, actorKind, actorId, emoji
- `attachments`: id, userId, name, mime, size, path
- `tasks`: id, userId, botId, conversationId, parentMessageId, title, prompt, harness, model, status (`queued|running|waiting|done|error|cancelled`), result, startedAt, endedAt, budgetSeconds
- `harness_sessions` (siehe 5.4)
- `approvals`: id, userId, botId, taskId?, source (`harness|tool`), tool, input (JSON), summary, risk, status (`pending|allowed|denied|expired`), decidedBy, decidedAt
- `policy_rules`: id, userId (null = Instanz), botId?, toolPattern, decision (`allow|ask|deny`), createdFrom
- `memories`: id, userId, botId (null = gemeinsam), content, tags, createdAt, updatedAt
- `skills`: id, userId, botId?, name, description, body
- `routines`: id, userId, botId, name, cron, prompt, enabled, lastRunAt, nextRunAt
- `jobs`: id, kind, runAt, payload, lockedUntil, attempts
- `boxes`: id, userId, botId?, containerId, status, token(hash), lastSeenAt
- `screens`: id, boxId, botId, display, kind (`main|extra`), holderKind (`none|task|session|human`), holderId, queue (JSON)
- `push_subscriptions`: id, userId, kind (`expo|web`), token/endpoint, keys
- `audit_log`: id, userId, botId?, taskId?, kind, tool, input, outcome, createdAt

---

## 7. Protokolle

Alle Typen stehen in `packages/shared`. Diese Datei ist verbindlich; Änderungen dort zuerst.

- `events.ts`: `BotEvent` (neutral, von allen Adaptern erzeugt): `text.delta`, `text.done`, `thinking.delta`, `tool.start`, `tool.update`, `tool.end`, `plan`, `file.change`, `approval.request`, `usage`, `turn.end`, `error`.
- `box.ts`: Nachrichten core ↔ box-agent.
- `ws.ts`: Nachrichten core ↔ Clients.
- `api.ts`: REST-Routen (Methode, Pfad, Eingabe, Ausgabe) als Vertrag; `packages/api-client` baut darauf auf.
- `tools.ts`: Katalog aller Gateway-Werkzeuge mit Gruppe, Risiko, `alwaysLoad`.

---

## 8. Design

Stil angelehnt an Grok Bot, aber eigene Marke (Name BibuBots, Bibu-Logo, keine fremden Logos oder Assets).

- **Farben:** Schwarz-Weiß. Light: Hintergrund `#FFFFFF`, Flächen `#F7F7F7`/`#EFEFEF`, Text `#0A0A0A`, gedämpft `#6B6B6B`, Linien `#E6E6E6`. Dark: Hintergrund `#0A0A0A`, Flächen `#141414`/`#1C1C1C`, Text `#FAFAFA`, gedämpft `#8F8F8F`, Linien `#262626`. Akzent ist Schwarz bzw. Weiß (invertiert). Farbe nur sparsam für Status: Erfolg, Warnung, Fehler, und in den Bot-Figuren.
- **Schrift:** Geist Sans, Geist Mono für Code. Ruhige Größen (14 px Basis Desktop, 16 px Mobile).
- **Formen:** große Radien (Composer 24 px, Karten 16 px, Buttons voll rund), feine 1-px-Linien, kaum Schatten (nur Popover/Dialog, weich).
- **Theme:** Light, Dark, System. Wechsel ohne Aufblitzen.
- **Animationen:** schnell und dezent. Dauer 120–220 ms, Ease-out oder Feder mit hoher Dämpfung (kein Nachfedern). Erlaubt: Einblenden + 4–8 px Verschieben neuer Nachrichten, weiches Ausklappen von Werkzeug-Schritten, Morph von Senden zu Stopp, Hover-Hervorhebung, Layout-Animation bei Listen, Reaktionen „ploppen“ kurz (Scale 0.8 → 1). Nicht erlaubt: lange Übergänge, Dauer-Animationen außer Status-Indikatoren, Bewegung beim Tippen. `prefers-reduced-motion` respektieren.
- **Keine Browser-Rechtsklicks:** Das native Kontextmenü ist überall unterdrückt. Wo sinnvoll gibt es eigene Kontextmenüs (Nachricht: Kopieren, Antworten, Reagieren, Löschen; Bot in der Liste: Öffnen, Bearbeiten, Stummschalten, Archivieren). In Eingabefeldern bleibt das native Menü (Einfügen). Kein Ziehen von Bildern/Links, keine Text-Auswahl in Bedienelementen (in Nachrichten-Text erlaubt).
- **Composer:** wächst mit (max. ~40 % Höhe), runde Form, Anhänge als Chips (Drag & Drop, Einfügen aus Zwischenablage), `@`-Erwähnung mit Vorschlagsliste in Gruppen, Harness-/Modell-Chip des Bots, Senden-Knopf verwandelt sich während einer Runde in Stopp, Enter sendet, Shift+Enter neue Zeile, Entwurf pro Chat bleibt erhalten.
- **Layout Web/Desktop:** links Seitenleiste (Bots und Gruppen wie WhatsApp: Figur, Name, letzte Nachricht, Status-Punkt, ungelesen), Mitte Chat, rechts ausklappbares Panel (Bot-Profil, Bildschirm live, Aufträge, Gedächtnis, Routinen).
- **Mobile:** Chat-Liste → Chat → Bot-Profil; Freigaben als eigener Tab; Push mit Aktionen.

### 2D-Bots (`packages/avatar`)
- Basis ist die Bibu-Figur: runder Körper, zwei abgerundete eckige Augen, die nach oben rechts schauen.
- Baukasten (`BotAppearance`): Körperform (`round|squircle|blob|capsule`), Körperfarbe (Palette, Standard Graustufen + wenige Farben), Augenform (`square|round|wide|sleepy`), Mund (`none|smile|flat|o`), Accessoire (`none|glasses|headset|cap|bow|antenna|crown`), Muster (`none|dots|stripe`), Blickrichtung.
- Zustände mit Ausdruck: `idle` (gelegentliches Blinzeln), `thinking` (Augen nach oben, kleine Punkte), `working` (Augen hin und her), `waiting` (Fragezeichen, wartet auf Freigabe), `done` (kurzes Hüpfen), `error` (X-Augen), `sleeping` (Augen zu).
- `packages/avatar` liefert ein plattformneutrales Knoten-Array (Kreis, Rechteck, Pfad mit Attributen); Web rendert mit React DOM SVG, Mobile mit react-native-svg.

---

## 9. Sicherheit

- Zugangsdaten nie in die Box; Gateway-Werkzeuge nutzen sie im core.
- Box ohne `--privileged`, `cap_drop: ALL`, eigenes Netz, nur Verbindung zum core; ausgehender Internetzugang für Harnesses erlaubt (Anthropic/OpenAI/Web).
- Jede Box hat ihr eigenes Docker-Netz (`bibubots-box-<boxId>`); nur der core tritt jedem Box-Netz bei. Boxen erreichen sich gegenseitig nicht (sonst könnte eine Box den VNC-Bildschirm einer anderen Person öffnen).
- `BOX_TOKEN` wird dem box-agent beim Start einmal übergeben und aus der Umgebung entfernt; das Gateway sperrt `/box/*` für öffentliche Clients.
- Ein Bot bekommt nie mehr Rechte als sein Ersteller; ein Bot ändert nie seine eigenen Rechte.
- Alle Gateway-Aufrufe ins Audit-Log. Freigaben mit klarer Zusammenfassung von Ziel und Wirkung.
- Harness-Login-Codes nur an stdin durchreichen, nie speichern oder loggen.
- MCP-Token pro Sitzung, kurzlebig, an Person + Bot + Sitzung gebunden.

---

## 10. Meilensteine

1. **Fundament:** Monorepo, shared-Verträge, core mit DB, Auth, REST, WebSocket; Web-Login und Chat-Grundgerüst.
2. **Harnesses:** box-agent mit Claude-, Codex- und ACP-Adapter, Login-Flows, Box-Image, Box-Verwaltung im core.
3. **Bots:** Bots, Direkt-Chats, Streaming, Freigaben, Aufträge, Gateway mit Kern-Werkzeugen und Tool Search.
4. **Bildschirme:** Bildschirm-Verwalter, Browser-Werkzeuge, Computer Use, Live-Ansicht, Übernahme.
5. **Gruppen und Selbstverwaltung:** Gruppenchats, Reaktionen, Bot-zu-Bot, Bots erstellen Bots, Gedächtnis, Skills, Routinen.
6. **Clients:** Electron-Hülle, Expo-App, Push.
7. **Politur:** Tests mit echten Abos und echten Webseiten, Animationen, Fehlerfälle.
