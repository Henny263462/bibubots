# Regeln für Agents in BibuBots

- **Dateigröße:** Eine Quelldatei hat höchstens etwa 300–400 Zeilen. Wird eine Datei, die du anfasst, länger, teile sie nach Zuständigkeit auf (eigene Komponenten, Hooks, Services, Helfer). Ältere Dateien über 400 Zeilen teilst du auf, sobald du sie ohnehin größer änderst. Generierte Dateien (Drizzle-Migrationen und Snapshots, Lockfiles) sind ausgenommen.
- **Sprache:** Oberfläche und Bot-Texte auf Deutsch. Code, Bezeichner und Kommentare auf Englisch.
- **Design:** Schwarz-weiß mit Light- und Darkmode. Animationen schnell (meist 120–200 ms) und flüssig (Springs oder ease-out, keine linearen Übergänge), respektiert `prefers-reduced-motion`. Keine Standard-Kontextmenüs des Browsers.
- **Verträge:** Gemeinsame Typen und API-Verträge liegen in `packages/shared` (Zod). Clients und Core halten sich daran.
- **Sicherheit:** Zugangsdaten der Harnesses kommen nie in Logs, Nachrichten oder Bot-Kontext. Login-Codes gehen nur an stdin des Login-Prozesses.
- **Prüfen:** Vor dem Abschluss Typecheck und Tests des betroffenen Pakets ausführen.
