import { CatalogEntry } from "@bibubots/shared";

/**
 * Hand-picked extensions with German texts and checked defaults ("Empfohlen").
 * Google: official remote MCP servers (developers.google.com/workspace/guides/configure-mcp-servers),
 * login with the instance's Google OAuth client (Verwaltung → Google Workspace).
 */

const GOOGLE_ICON = (product: string) => `https://www.gstatic.com/images/branding/product/2x/${product}_2020q4_48dp.png`;

const google = (o: { id: string; name: string; host: string; prefix: string; product: string | null; description: string; scopes: string[]; ask: string[] }) =>
  CatalogEntry.parse({
    id: `curated:${o.id}`,
    kind: "mcp",
    source: "curated",
    name: o.name,
    description: o.description,
    publisher: "Google",
    icon: o.product ? GOOGLE_ICON(o.product) : null,
    homepage: "https://developers.google.com/workspace/guides/configure-mcp-servers",
    verified: true,
    tags: ["google", "workspace"],
    mcp: {
      transport: "http",
      url: `https://${o.host}/mcp/v1`,
      auth: "oauth",
      oauthProvider: "google",
      scopes: ["openid", "email", ...o.scopes],
      prefix: o.prefix,
      toolPolicies: Object.fromEntries(o.ask.map((t) => [t, "ask"])),
    },
  });

export const CURATED: CatalogEntry[] = [
  google({
    id: "google-gmail",
    name: "Gmail",
    host: "gmailmcp.googleapis.com",
    prefix: "gmail",
    product: "gmail",
    description: "Mails suchen, lesen und sortieren, Entwürfe in dein Postfach legen. Senden nur nach deiner Freigabe.",
    scopes: [
      "https://www.googleapis.com/auth/gmail.readonly",
      "https://www.googleapis.com/auth/gmail.compose",
      "https://www.googleapis.com/auth/gmail.modify",
    ],
    ask: [],
  }),
  google({
    id: "google-calendar",
    name: "Google Kalender",
    host: "calendarmcp.googleapis.com",
    prefix: "gcal",
    product: "calendar",
    description: "Termine ansehen, freie Zeiten finden, Termine vorschlagen und eintragen.",
    scopes: [
      "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
      "https://www.googleapis.com/auth/calendar.events.freebusy",
      "https://www.googleapis.com/auth/calendar.events.readonly",
      "https://www.googleapis.com/auth/calendar.events",
    ],
    ask: [],
  }),
  google({
    id: "google-drive",
    name: "Google Drive",
    host: "drivemcp.googleapis.com",
    prefix: "gdrive",
    product: "drive",
    description: "Dateien in Drive finden und lesen, neue Dateien ablegen.",
    scopes: ["https://www.googleapis.com/auth/drive.readonly", "https://www.googleapis.com/auth/drive.file"],
    ask: [],
  }),
  google({
    id: "google-docs",
    name: "Google Docs",
    host: "docsmcp.googleapis.com",
    prefix: "gdocs",
    product: "docs",
    description: "Dokumente lesen, anlegen und bearbeiten.",
    scopes: [
      "https://www.googleapis.com/auth/drive.readonly",
      "https://www.googleapis.com/auth/drive.file",
      "https://www.googleapis.com/auth/documents.readonly",
      "https://www.googleapis.com/auth/documents",
    ],
    ask: [],
  }),
  google({
    id: "google-sheets",
    name: "Google Tabellen",
    host: "sheetsmcp.googleapis.com",
    prefix: "gsheets",
    product: "sheets",
    description: "Tabellen lesen, auswerten und bearbeiten.",
    scopes: [
      "https://www.googleapis.com/auth/drive.readonly",
      "https://www.googleapis.com/auth/drive.file",
      "https://www.googleapis.com/auth/spreadsheets.readonly",
      "https://www.googleapis.com/auth/spreadsheets",
    ],
    ask: [],
  }),
  google({
    id: "google-tasks",
    name: "Google Tasks",
    host: "tasksmcp.googleapis.com",
    prefix: "gtasks",
    product: null,
    description: "Aufgabenlisten lesen und Aufgaben anlegen oder abhaken.",
    scopes: ["https://www.googleapis.com/auth/tasks.readonly", "https://www.googleapis.com/auth/tasks"],
    ask: [],
  }),
  google({
    id: "google-contacts",
    name: "Google Kontakte",
    host: "people.googleapis.com",
    prefix: "gcontacts",
    product: null,
    description: "Kontakte und Firmenverzeichnis durchsuchen, z. B. für Mail-Adressen.",
    scopes: [
      "https://www.googleapis.com/auth/directory.readonly",
      "https://www.googleapis.com/auth/userinfo.profile",
      "https://www.googleapis.com/auth/contacts.readonly",
    ],
    ask: [],
  }),
  CatalogEntry.parse({
    id: "curated:proton",
    kind: "mcp",
    source: "curated",
    name: "Proton Mail",
    description: "Proton Mail, Kalender und Kontakte: Mails lesen, Entwürfe anlegen, Termine ansehen. Senden nur nach Freigabe. Inoffizielle Anbindung über proton-cli.",
    publisher: "BibuBots",
    icon: null,
    homepage: "https://github.com/roman-16/proton-cli",
    verified: true,
    tags: ["proton", "mail"],
    mcp: { transport: "stdio", command: "proton-mcp", args: [], auth: "login", prefix: "proton", toolPolicies: { mail_send: "ask" } },
  }),
];

/** Skill repositories listed under "Entdecken" (directories containing SKILL.md). */
export const SKILL_SOURCES = [{ owner: "anthropics", name: "skills", path: "skills", publisher: "Anthropic" }];

export const curatedById = (id: string) => CURATED.find((c) => c.id === id);
