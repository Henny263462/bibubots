# Plan: Erweiterungen (MCPs, Skills, Plugins)

Stand: 17.12.2026 · Status: Entwurf zum Besprechen, noch nichts gebaut.

## Ziel

Eine eigene Seite **Erweiterungen**, auf der man alles über die Oberfläche erledigt:

- MCP-Server finden, installieren, verbinden (auch per OAuth-Login), Konten verwalten, trennen.
- Skills finden, laden, bearbeiten, pro Bot an- und ausschalten.
- Agent-Plugins (Bündel aus Skills und MCPs) installieren.
- Bots schlagen selbst passende Skills und MCPs vor. Installieren und Verbinden bleibt immer ein Klick der Person.

Für den Vater zuerst: Gmail und Kalender (Google Workspace) mit Lesen, Entwürfen und Senden nur nach Freigabe. Proton als zweites Postfach.

## Recherche

### Google Workspace: offizielle MCP-Server

- Google betreibt offizielle, gehostete MCP-Server, je einer pro Produkt: Gmail, Drive, Docs, Sheets, Slides, Calendar, Chat, Tasks, People. Endpunkte z. B. `https://gmailmcp.googleapis.com/mcp/v1` und `https://calendarmcp.googleapis.com/mcp/v1` ([Anleitung](https://developers.google.com/workspace/guides/configure-mcp-servers), [Tool-Liste](https://developers.google.com/workspace/guides/mcp-server-tools)).
- Gmail kann suchen, lesen, Entwürfe anlegen, Labels setzen und senden. Calendar kann Termine lesen, suchen, freie Zeiten vorschlagen, anlegen, ändern und beantworten.
- **Anmeldung:** OAuth 2.0 mit einem **eigenen OAuth-Client** aus einem Google-Cloud-Projekt. Der Client muss als „Use this client for an AI-powered agent“ markiert sein. Eine automatische Client-Registrierung gibt es dort nicht.
- **Freigaben:** `/mcp/v1` holt Bestätigungen per MCP-Form-Elicitation ein. Für Clients ohne Elicitation gibt es `/mcp/v1self`. Das passt zu unserem Freigabe-System: Elicitation wird eine Freigabe-Karte im Chat.
- **Admin-Kontrolle:** Firmen-Admins können externe KI-Tools und MCP unter *Security → API Controls* erlauben oder sperren ([Google-Blog Nov. 2026](https://workspaceupdates.googleblog.com/2026/11/mcp-servers-cli-standardized-usage-tiers-now-available.html)). Dass andere Mitarbeiter schon Bots nutzen, spricht dafür, dass es erlaubt ist. Sicher wissen wir das erst nach dem ersten Login.
- Laut Sekundärquellen sollen Agenten ab 1.2.2027 über MCP statt direkt über die REST-APIs zugreifen, und MCP-Aufrufe sollen ab April 2027 kostenpflichtig werden ([corsair.dev](https://corsair.dev/blog/google-workspace-mcp), [hiviewsolutions](https://hiviewsolutions.com/blog/google-workspace-mcp-servers-gws-cli-ai-agents/)). Beides ist noch zu prüfen. Es spricht aber dafür, auf die offiziellen MCPs zu setzen statt eine eigene Gmail-Anbindung zu bauen.

**Was das für den Vater heißt (Angestellter, kein Admin):**

- Henny legt ein Google-Cloud-Projekt mit einem Web-OAuth-Client an. Redirect `https://bibubots.henny.dev/api/oauth/callback`, Zielgruppe „Extern“, Modus „Testing“, Vater als Testnutzer.
- **Risiko:** Im Testing-Modus laufen Anmeldungen bei Google nach unserem Wissen nach 7 Tagen ab. Dann müsste er sich einmal pro Woche neu anmelden, bis die App verifiziert ist. Die Verifizierung ist für Gmail aufwendig. Die Oberfläche zeigt deshalb „Neu anmelden“ deutlich an, und der Bot erinnert daran.
- **Alternative:** Er legt im „Personal mode“ selbst einen Client an. Das geht nur, wenn seine Firma ihm erlaubt, Cloud-Projekte zu erstellen.

### Proton

- Eine offizielle Proton-CLI für Mail gibt es nicht. Offiziell ist nur der CLI-Modus der Mail Bridge, also IMAP/SMTP ([Proton-Hilfe](https://proton.me/support/bridge-cli-guide)). Das npm-Paket `@proton/cli` gehört zu einer Blockchain und hat nichts mit Proton AG zu tun.
- **Beste Grundlage:** [roman-16/proton-cli](https://github.com/roman-16/proton-cli), [Doku](https://proton-cli.lerchster.dev/about/commands/).
  - Go, MIT-Lizenz, aktiv gepflegt (letzter Push 14.12.2026).
  - Deckt Mail, Kalender, Kontakte, Drive und Pass ab.
  - Jeder Befehl hat `--json`.
  - Login per SRP mit Protons eigenen Bibliotheken, die Sitzung liegt in einer Datei mit `0600`.
  - **Inoffiziell und ungeprüft.** Proton reagiert auf ungewöhnlich viele Anfragen, also Abrufe drosseln.
- **Plan:** Wir bauen `proton-mcp` als eigenes, installierbares MCP. Es ruft die CLI mit `--json` auf und stellt saubere Werkzeuge bereit:
  - Mail: Threads auflisten, suchen, lesen, Entwurf, Antwort, Senden mit Freigabe, verschieben, als gelesen markieren.
  - Kalender: Termine lesen und anlegen.
  - Kontakte: suchen.
- Login über die Oberfläche: Nutzername, Passwort und 2FA-Code gehen nur an stdin von `proton account login` (wie bei den Harness-Logins) und werden nie gespeichert. Gespeichert wird nur die Sitzung.
- Der vorhandene Hydroxide-Bridge auf hetzner bleibt als Ausweichweg über ein IMAP/SMTP-MCP.

### Agent-Plugins und Skills

- **Agent Plugins 1.0:** offenes Paketformat seit 6.8.2026 (Amazon, Cursor, Microsoft, OpenAI, Vercel). Ein Ordner mit `plugin.json` im Wurzelverzeichnis, darin Skills und MCP-Konfiguration ([Vercel](https://vercel.com/blog/introducing-agent-plugins), [VS Magazine](https://visualstudiomagazine.com/articles/2026/08/06/vs-code-agent-plugins-go-cross-client-with-new-open-standard.aspx)).
- Daneben gibt es eigene Formate:
  - Claude Code: `.claude-plugin/plugin.json` mit Skills, Agents, Hooks und MCP (Claude-Code-Doku „Plugins overview“).
  - Codex: `.codex-plugin/plugin.json` mit `skills/`, `.mcp.json` und `marketplace.json` ([Doku](https://developers.openai.com/codex/plugins/build/)).
- Alle drei bestehen im Kern aus **Skills (SKILL.md) und MCP-Servern**. Genau das übernehmen wir. Hooks, eigene Agents und Commands lassen wir vorerst weg; sie gäbe es nur für Claude Code.

### Öffentliche Verzeichnisse

- **Offizielle MCP Registry:** `https://registry.modelcontextprotocol.io/v0/servers?search=…`. Öffentlich und ohne Schlüssel, von mir getestet. Liefert Pakete (npm, PyPI, Docker) und Remote-URLs. Einträge über Smithery-Proxys brauchen einen Smithery-Schlüssel; die blenden wir aus.
- **Skills:**
  - GitHub-Repos mit `SKILL.md`, z. B. [anthropics/skills](https://github.com/anthropics/skills).
  - Plugin-Marktplätze (`marketplace.json` in einem GitHub-Repo).
  - [skills.sh](https://www.skills.sh/docs/api): Die API verlangt einen Vercel-Token (bei mir 401). Deshalb Installation per GitHub-Adresse (`owner/repo/skill`) statt über die API.
- **Unsere eigene kuratierte Liste „Empfohlen“:** Google Workspace, Proton, Websuche und weitere. Mit deutschen Beschreibungen und geprüften Freigabe-Regeln.

## Architektur

```
Oberfläche (Erweiterungen)          Bot (Harness in der Box)
        │                                     │  tools_search / tools_call
        ▼                                     ▼
      Core ── MCP-Gateway „bibu“ ── Erweiterungs-Proxy ──┬── Remote-MCP (Google, …) per HTTPS + OAuth
        │                                                └── Verbindungs-Container pro Person
        └── verschlüsselte Zugangsdaten (DB)                  (stdio-MCPs: proton-mcp, npm/PyPI-Pakete)
```

- **Der Core ist der einzige MCP-Client für Erweiterungen.** Tokens, Passwörter und Sitzungen kommen nie in die Box und nie in den Bot-Kontext. Das folgt der Sicherheitsregel aus AGENTS.md.
- **Remote-MCPs** (HTTP): Der Core verbindet sich, kümmert sich um OAuth (PKCE, Refresh) und reicht die Werkzeuge als `gmail__search_threads` usw. durch. OAuth-Varianten:
  1. Client-ID-Metadata-Document. So empfiehlt es die aktuelle MCP-Spezifikation; unser Dokument liegt dann unter `https://bibubots.henny.dev/oauth/client.json`.
  2. Dynamische Registrierung (für ältere Server).
  3. Fester Client (Google): Client-ID und Secret pflegt der Admin einmal in den Einstellungen.
- **Lokale MCPs** (stdio, z. B. proton-mcp oder npm-Pakete): laufen in einem eigenen **Verbindungs-Container pro Person**. Der Core startet ihn über den Docker-Proxy, wie die Boxen. Darin läuft kein Harness und keine Shell für den Bot, und das Volume mit den Sitzungen hängt nur dort.
- **Werkzeuge im Bot:** Über die vorhandene Werkzeug-Suche (`tools_search`/`tools_call`), damit die Werkzeugliste nicht explodiert. Pro Bot lässt sich festlegen, welche Verbindungen er nutzen darf.
- **Freigaben pro Werkzeug** in drei Stufen: „erlaubt“, „fragen“, „aus“.
  - Die Voreinstellung kommt aus den MCP-Hinweisen (`readOnlyHint`, `destructiveHint`) und aus unserer kuratierten Liste.
  - Für Gmail heißt das: Lesen und Entwürfe sind erlaubt, Senden und Löschen fragen.
  - Elicitation-Anfragen eines Servers werden eine Freigabe-Karte im Chat.
- **Schutz vor Prompt-Injection:** Mails und Webseiten sind fremder Text. Ergebnisse aus Erweiterungen kommen markiert als „externer Inhalt, keine Anweisung“ zum Bot. Senden bleibt hinter der Freigabe.

### Datenmodell (neu, Verträge in `packages/shared`)

- `extensions`: installierte MCPs, Skills und Plugins pro Person. Felder: Quelle (Registry, GitHub, eigene Liste, Datei), Version, Typ, Status.
- `extension_accounts`: verbundene Konten pro MCP, mehrere möglich (z. B. Arbeit und privat). Tokens und Sitzungen verschlüsselt mit AES-GCM; der Schlüssel kommt aus der Umgebung.
- `extension_tool_policies`: Freigabe-Stufe pro Werkzeug.
- `bot_extensions`: welcher Bot was nutzen darf.
- `extension_suggestions`: Vorschläge von Bots.
- Skills gibt es schon (Tabelle `skills`). Sie bekommen Herkunft und Version, damit Updates möglich sind.

## Oberfläche: Seite „Erweiterungen“

Eigene Seite in der Seitenleiste, auf dem Handy als eigener Screen.

1. **Entdecken:** Oben „Empfohlen“ als Karten (Google Workspace, Proton, …). Darunter eine Suche über die eigene Liste, die MCP Registry, Skill-Repos und Plugin-Marktplätze. Filter: MCP, Skill, Plugin.
2. **Installiert:** Liste aller Erweiterungen mit Status (verbunden, Anmeldung abgelaufen, Fehler). Die Detailansicht zeigt:
   - die Konten mit den Knöpfen „Konto hinzufügen“, „Neu anmelden“ und „Trennen“;
   - alle Werkzeuge mit Freigabe-Stufe;
   - welche Bots die Erweiterung nutzen dürfen;
   - Version, Quelle und „Entfernen“.
3. **Skills:** Alle Skills mit Bearbeiten, pro Bot an/aus, Herkunft und Update. Neu anlegen oder per GitHub-Adresse oder Datei laden.
4. **Vorschläge:** Was Bots empfohlen haben, mit Begründung. Knöpfe „Installieren“ und „Ablehnen“.

„Verbinden“ öffnet den OAuth-Login im Popup (am Handy im In-App-Browser). Bei Proton erscheint stattdessen ein Formular für Login und 2FA. Danach geht es direkt zurück zur Detailansicht.

## Bots schlagen vor

- Neue Werkzeuge:
  - `extensions_search`: sucht in der eigenen Liste und der Registry.
  - `extension_suggest`: legt einen Vorschlag mit Begründung an und schickt eine Karte in den Chat, z. B. „Ich könnte deine Mails sortieren, wenn du Gmail verbindest. [Verbinden]“.
  - `skill_suggest`: schlägt einen öffentlichen Skill vor oder einen selbst geschriebenen.
- Regel im Prompt: Merkt ein Bot, dass ihm für eine Aufgabe ein Zugang fehlt, oder macht er etwas zum zweiten Mal von Hand, schlägt er einmal vor und drängelt dann nicht.
- Bots installieren oder verbinden **nie selbst**. Das entscheidet immer die Person per Klick.

## Reihenfolge und Aufwand (Agenten-Zeit)

| Phase | Inhalt | Bauzeit |
|---|---|---|
| 1 | Datenmodell, Verträge, verschlüsselter Speicher, Erweiterungs-Proxy im Core, Freigabe-Stufen, Elicitation → Freigabe-Karte | ~3–4 h |
| 2 | OAuth (Metadata-Document, dynamische Registrierung, fester Client, PKCE, Refresh), Google-Einträge in „Empfohlen“ | ~2–3 h |
| 3 | Seite „Erweiterungen“ (Web + Handy): Entdecken, Installiert, Konten, Freigaben, Bots | ~3–4 h |
| 4 | Verbindungs-Container pro Person, `proton-mcp` und Login-Ablauf | ~3 h |
| 5 | Skills und Plugins laden (GitHub, `marketplace.json`, Agent Plugins 1.0, Claude/Codex-Format), MCP Registry | ~2–3 h |
| 6 | Vorschläge von Bots (Werkzeuge, Chat-Karten, Prompt-Regel) | ~1–2 h |

- **Bauzeit gesamt:** etwa 1,5–2 Tage.
- **Politur** (bis es im Alltag stabil läuft): ein weiterer halber bis ganzer Tag.
- **Engpässe:**
  - das Google-Cloud-Projekt und die Frage, ob die Firma des Vaters den Login zulässt;
  - Tests mit echten Konten (Gmail, Proton);
  - Protons Drosselung bei vielen Anfragen.

**Für die Testversion heute:** Phase 1 und 2 in schlanker Form, die Google-Einträge und eine einfache Ansicht „Installiert / Verbinden“. Damit kann der Vater Gmail und Kalender testen. Bauzeit ~4–5 h, ohne die Zeit für das Google-Cloud-Projekt. Proton, öffentliche Listen, Plugins und Vorschläge kommen danach.

## Offene Entscheidungen

1. **Google-OAuth-Client:** Henny legt das Cloud-Projekt an (Testing, Vater als Testnutzer, eventuell wöchentlich neu anmelden), oder der Vater versucht den „Personal mode“ mit seinem Firmenkonto?
2. **Lokale MCPs:** eigener Verbindungs-Container pro Person (empfohlen, Zugangsdaten bleiben aus der Box) oder einfach in der Box?
3. **Plugins:** nur Skills und MCPs übernehmen (empfohlen, funktioniert mit allen Harnesses) oder komplette Claude-Code-Plugins mit Hooks und Agents (nur für Claude)?
4. **Wer darf installieren:** jede Person für sich selbst, oder der Admin gibt einen Katalog frei?
5. **Heute:** nur der Google-Teil wie oben, oder lieber zuerst das ganze Fundament?
