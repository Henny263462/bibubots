import { z } from "zod";
import { Risk, Skill } from "./entities";

/**
 * Extensions: MCP servers (remote over HTTP or local over stdio in the person's connector
 * container), skills and agent plugins (bundles of skills + MCP servers).
 * Credentials (OAuth tokens, API keys, login sessions) live only in core / the connector
 * container – never in a box, a message or the bot context.
 */

export const ExtensionKind = z.enum(["mcp", "skill", "plugin"]);
export type ExtensionKind = z.infer<typeof ExtensionKind>;

/** Where a catalog entry comes from. */
export const ExtensionSource = z.enum(["curated", "registry", "github", "custom"]);
export type ExtensionSource = z.infer<typeof ExtensionSource>;

export const McpTransport = z.enum(["http", "stdio"]);
export type McpTransport = z.infer<typeof McpTransport>;

/**
 * How an account is connected:
 * - none: no credentials
 * - oauth: OAuth 2.1 login in a popup (MCP auth discovery, client metadata document, dynamic registration or a fixed client)
 * - apiKey: a secret sent as header (http) or env var (stdio)
 * - login: interactive login inside the connector container (e.g. Proton: user, password, 2FA go to stdin only)
 */
export const ExtensionAuth = z.enum(["none", "oauth", "apiKey", "login"]);
export type ExtensionAuth = z.infer<typeof ExtensionAuth>;

/** Per-tool gate: allow = run without asking, ask = approval card, off = hidden from bots. */
export const ToolPolicy = z.enum(["allow", "ask", "off"]);
export type ToolPolicy = z.infer<typeof ToolPolicy>;

export const McpServerConfig = z.object({
  transport: McpTransport,
  /** http: server URL. */
  url: z.string().optional(),
  /** stdio: command + args, run in the connector container (e.g. "proton-mcp", or "npx" ["-y", "pkg@1.2.3"]). */
  command: z.string().optional(),
  args: z.array(z.string()).default([]),
  /** stdio: non-secret env vars. */
  env: z.record(z.string(), z.string()).default({}),
  auth: ExtensionAuth.default("none"),
  /** oauth: "google" uses the instance's Google OAuth client (Admin → Google); "mcp" uses MCP auth discovery. */
  oauthProvider: z.enum(["mcp", "google"]).optional(),
  scopes: z.array(z.string()).default([]),
  /** apiKey: header name (http, default Authorization with "Bearer ") or env var name (stdio). */
  apiKeyName: z.string().optional(),
  /** Short tool prefix for bots, e.g. "gmail" → gmail__search_threads. */
  prefix: z.string().regex(/^[a-z][a-z0-9]{1,15}$/),
  /** Default policies by tool name (curated entries); everything else is derived from MCP annotations. */
  toolPolicies: z.record(z.string(), ToolPolicy).default({}),
});
export type McpServerConfig = z.infer<typeof McpServerConfig>;

export const CatalogEntry = z.object({
  /** "curated:google-gmail", "registry:<server name>", "github:owner/repo/path" */
  id: z.string(),
  kind: ExtensionKind,
  source: ExtensionSource,
  name: z.string(),
  description: z.string(),
  publisher: z.string().default(""),
  /** Logo key from logos.ts ("google", "proton", …) or an https URL. */
  icon: z.string().nullable().default(null),
  homepage: z.string().nullable().default(null),
  verified: z.boolean().default(false),
  tags: z.array(z.string()).default([]),
  mcp: McpServerConfig.optional(),
  /** skill/plugin: GitHub location. */
  repo: z.object({ owner: z.string(), name: z.string(), path: z.string().default(""), ref: z.string().default("HEAD") }).optional(),
  /** True if the person already installed it. */
  installed: z.boolean().default(false),
});
export type CatalogEntry = z.infer<typeof CatalogEntry>;

export const ExtensionAccount = z.object({
  id: z.string(),
  /** Shown name, e.g. the e-mail address. */
  label: z.string(),
  status: z.enum(["ok", "expired", "error"]),
  error: z.string().nullable(),
  isDefault: z.boolean(),
  createdAt: z.string(),
});
export type ExtensionAccount = z.infer<typeof ExtensionAccount>;

export const ExtensionTool = z.object({
  /** Name on the MCP server. Bots see `${prefix}__${name}`. */
  name: z.string(),
  title: z.string().nullable(),
  description: z.string(),
  risk: Risk,
  policy: ToolPolicy,
});
export type ExtensionTool = z.infer<typeof ExtensionTool>;

export const ExtensionStatus = z.enum(["ok", "needs_auth", "error", "disabled"]);
export type ExtensionStatus = z.infer<typeof ExtensionStatus>;

/** An installed MCP server of one person. */
export const Extension = z.object({
  id: z.string(),
  catalogId: z.string().nullable(),
  /** Plugin this server came with (installed together, removed together). */
  pluginId: z.string().nullable(),
  source: ExtensionSource,
  name: z.string(),
  description: z.string(),
  icon: z.string().nullable(),
  config: McpServerConfig,
  status: ExtensionStatus,
  error: z.string().nullable(),
  enabled: z.boolean(),
  /** null = all bots of the person; otherwise only these bots see the tools. */
  botIds: z.array(z.string()).nullable(),
  accounts: z.array(ExtensionAccount),
  tools: z.array(ExtensionTool),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Extension = z.infer<typeof Extension>;

/** An installed plugin (bundle). Its skills and servers are listed separately and point back via pluginId / source. */
export const Plugin = z.object({
  id: z.string(),
  catalogId: z.string().nullable(),
  name: z.string(),
  description: z.string(),
  version: z.string().nullable(),
  /** "github:owner/repo/path@ref" */
  origin: z.string(),
  extensionIds: z.array(z.string()),
  skillIds: z.array(z.string()),
  createdAt: z.string(),
});
export type Plugin = z.infer<typeof Plugin>;

export const ExtensionSuggestion = z.object({
  id: z.string(),
  botId: z.string(),
  kind: ExtensionKind,
  catalogId: z.string(),
  name: z.string(),
  reason: z.string(),
  status: z.enum(["open", "accepted", "dismissed"]),
  createdAt: z.string(),
});
export type ExtensionSuggestion = z.infer<typeof ExtensionSuggestion>;

/** Result of starting an account connection. */
export const ConnectStart = z.discriminatedUnion("kind", [
  /** Open this URL in a popup / in-app browser; the callback page posts {type:"bibubots:oauth", ok} to window.opener and closes. */
  z.object({ kind: z.literal("redirect"), url: z.string() }),
  /** Interactive login (connector container): answer prompts via POST /api/extensions/login/:loginId/input. */
  z.object({ kind: z.literal("login"), loginId: z.string() }),
  z.object({ kind: z.literal("done"), extension: Extension }),
]);
export type ConnectStart = z.infer<typeof ConnectStart>;

export const LoginState = z.object({
  loginId: z.string(),
  state: z.enum(["running", "input", "done", "error", "cancelled"]),
  /** What the login asks for next (German), e.g. "E-Mail-Adresse", "Passwort", "2FA-Code". */
  prompt: z.string().nullable(),
  /** The next answer is secret (password field). */
  secret: z.boolean(),
  error: z.string().nullable(),
});
export type LoginState = z.infer<typeof LoginState>;

export const CustomMcpInput = z.object({
  name: z.string().min(1).max(60),
  transport: McpTransport,
  url: z.string().url().optional(),
  command: z.string().optional(),
  args: z.array(z.string()).default([]),
  env: z.record(z.string(), z.string()).default({}),
  auth: ExtensionAuth.default("none"),
  apiKeyName: z.string().optional(),
});
export type CustomMcpInput = z.infer<typeof CustomMcpInput>;

export const InstallInput = z.union([
  z.object({ catalogId: z.string() }),
  z.object({ custom: CustomMcpInput }),
  /** GitHub URL or "owner/repo[/path]" of a skill, plugin or marketplace entry. */
  z.object({ github: z.string().min(3) }),
]);
export type InstallInput = z.infer<typeof InstallInput>;

export const InstallResult = z.object({
  extensions: z.array(Extension),
  skills: z.array(Skill),
  plugin: Plugin.nullable(),
});
export type InstallResult = z.infer<typeof InstallResult>;

const Ok = z.object({ ok: z.literal(true) });
const r = <T extends { query?: z.ZodTypeAny; body?: z.ZodTypeAny; output: z.ZodTypeAny }>(d: T) => d;

export const ExtensionsApi = {
  "GET /api/extensions": r({ output: z.object({ extensions: z.array(Extension), plugins: z.array(Plugin) }) }),
  "GET /api/extensions/catalog": r({
    query: z.object({ q: z.string().optional(), kind: ExtensionKind.optional(), source: z.enum(["all", "curated", "registry", "github"]).default("all") }),
    output: z.array(CatalogEntry),
  }),
  "POST /api/extensions": r({ body: InstallInput, output: InstallResult }),
  "PATCH /api/extensions/:id": r({
    body: z.object({
      name: z.string().min(1).max(60).optional(),
      enabled: z.boolean().optional(),
      botIds: z.array(z.string()).nullable().optional(),
      toolPolicies: z.record(z.string(), ToolPolicy).optional(),
    }),
    output: Extension,
  }),
  "DELETE /api/extensions/:id": r({ output: Ok }),
  "POST /api/extensions/:id/refresh": r({ output: Extension }),
  "POST /api/extensions/:id/accounts": r({
    body: z.object({
      apiKey: z.string().max(8192).optional(),
      /** Reconnect this (expired) account instead of adding a new one. */
      accountId: z.string().optional(),
      /** App deep link (bibubots:// or exp://): the OAuth callback redirects there instead of closing a popup. */
      returnTo: z.string().regex(/^(bibubots|exp):\/\//).max(500).optional(),
    }),
    output: ConnectStart,
  }),
  "DELETE /api/extensions/:id/accounts/:accountId": r({ output: Extension }),
  "POST /api/extensions/:id/accounts/:accountId/default": r({ output: Extension }),
  "GET /api/extensions/login/:loginId": r({ output: LoginState }),
  "POST /api/extensions/login/:loginId/input": r({ body: z.object({ text: z.string().max(4096) }), output: LoginState }),
  "POST /api/extensions/login/:loginId/cancel": r({ output: Ok }),
  "DELETE /api/plugins/:id": r({ output: Ok }),
  "GET /api/extensions/suggestions": r({ output: z.array(ExtensionSuggestion) }),
  "POST /api/extensions/suggestions/:id/dismiss": r({ output: Ok }),
  "POST /api/skills/:id/update": r({ output: Skill }),
} as const;

/*
 * Non-JSON extension endpoints:
 * - GET /api/extensions/oauth/callback     OAuth redirect target; renders a tiny page that notifies window.opener and closes
 * - GET /api/extensions/oauth/client.json  OAuth Client ID Metadata Document (client_id = this URL)
 */
