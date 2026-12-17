import type { ConnectStart, LoginState, ToolResult } from "@bibubots/shared";
import { auth } from "@modelcontextprotocol/sdk/client/auth.js";
import { and, eq, lt } from "drizzle-orm";
import { extensionAccounts, extensions, oauthFlows } from "../../db/schema.js";
import { newId, randomToken } from "../../ids.js";
import { errorMessage, HttpError, logger, notFound } from "../../util.js";
import type { ServerSpec } from "./connector-port.js";
import { callTool, connect, listAllTools, type CachedTool, type ElicitHandler, type Endpoint } from "./mcp-client.js";
import { callbackUrl, googleAccessToken, googleAuthUrl, googleExchange, NeedsAuthError, pkcePair, StoredOAuthProvider, type AccountSecret, type FlowSecret } from "./oauth.js";
import type { AccRow, ExtensionService, ExtRow } from "./service.js";

const log = logger("ext-accounts");
const FLOW_TTL_MS = 15 * 60_000;

const isAuthError = (e: unknown) => e instanceof NeedsAuthError || /\b401\b|unauthori[sz]ed|invalid_token/i.test(errorMessage(e));

/** Accounts of installed servers: connecting (OAuth, API key, connector login), endpoints, tool calls. */
export class Accounts {
  /** Pending connector logins: loginId → where the account goes. */
  private logins = new Map<string, { userId: string; extensionId: string; accountId: string }>();
  /** Started stdio servers: serverId → spec fingerprint. */
  private started = new Map<string, string>();

  constructor(private svc: ExtensionService) {}

  private get core() {
    return this.svc.core;
  }

  async insert(ext: ExtRow, o: { label: string; secret: AccountSecret; id?: string }): Promise<AccRow> {
    const existing = await this.svc.accountRows([ext.id]);
    const same = existing.find((a) => a.id === o.id) ?? existing.find((a) => a.label === o.label);
    if (same) {
      const [u] = await this.core.db
        .update(extensionAccounts)
        .set({ label: o.label, status: "ok", error: null, secret: this.svc.secrets.seal(o.secret), updatedAt: new Date() })
        .where(eq(extensionAccounts.id, same.id))
        .returning();
      return u!;
    }
    const [row] = await this.core.db
      .insert(extensionAccounts)
      .values({
        id: o.id ?? newId("eac"),
        userId: ext.userId,
        extensionId: ext.id,
        label: o.label,
        isDefault: !existing.some((a) => a.isDefault),
        secret: this.svc.secrets.seal(o.secret),
      })
      .returning();
    return row!;
  }

  private async account(userId: string, extensionId: string, accountId: string): Promise<AccRow> {
    const [a] = await this.core.db
      .select()
      .from(extensionAccounts)
      .where(and(eq(extensionAccounts.id, accountId), eq(extensionAccounts.extensionId, extensionId), eq(extensionAccounts.userId, userId)));
    if (!a) throw notFound("Konto");
    return a;
  }

  private secretOf(a: AccRow): AccountSecret {
    return this.svc.secrets.open<AccountSecret>(a.secret) ?? {};
  }

  private async saveSecret(a: AccRow, s: AccountSecret) {
    await this.core.db.update(extensionAccounts).set({ secret: this.svc.secrets.seal(s), updatedAt: new Date() }).where(eq(extensionAccounts.id, a.id));
  }

  async markFailure(ext: ExtRow, a: AccRow, e: unknown) {
    log.debug(`${ext.name}: ${errorMessage(e)}`);
    if (isAuthError(e)) {
      await this.core.db.update(extensionAccounts).set({ status: "expired", error: new NeedsAuthError().message }).where(eq(extensionAccounts.id, a.id));
    } else {
      await this.core.db.update(extensions).set({ error: errorMessage(e).slice(0, 500) }).where(eq(extensions.id, ext.id));
    }
  }

  private serverId = (ext: ExtRow, a: AccRow) => `${ext.id}.${a.id}`.toLowerCase();

  private spec(ext: ExtRow, accountId: string, secret: AccountSecret): ServerSpec {
    const cfg = this.svc.configOf(ext);
    const env = { ...cfg.env, ...(cfg.command === "proton-mcp" ? { PROTON_PROFILE: accountId.toLowerCase() } : {}) };
    const secretEnv = secret.apiKey && cfg.apiKeyName ? { [cfg.apiKeyName]: secret.apiKey } : {};
    return { command: cfg.command ?? "", args: cfg.args, env, secretEnv };
  }

  /** How core reaches the server for this account (starts stdio servers in the connector container). */
  async endpoint(ext: ExtRow, a: AccRow): Promise<Endpoint> {
    const cfg = this.svc.configOf(ext);
    const secret = this.secretOf(a);
    if (cfg.transport === "stdio") {
      const conn = this.svc.connector;
      if (!conn) throw new HttpError(503, "Der Verbindungs-Container ist auf diesem Server nicht verfügbar.");
      const id = this.serverId(ext, a);
      const spec = this.spec(ext, a.id, secret);
      const fp = JSON.stringify(spec);
      if (this.started.get(id) !== fp) {
        await conn.putServer(ext.userId, id, spec);
        this.started.set(id, fp);
      }
      return conn.mcpEndpoint(ext.userId, id);
    }
    const url = cfg.url!;
    if (cfg.auth === "apiKey") {
      if (!secret.apiKey) throw new NeedsAuthError();
      const name = cfg.apiKeyName ?? "Authorization";
      return { url, headers: { [name]: name.toLowerCase() === "authorization" ? `Bearer ${secret.apiKey}` : secret.apiKey } };
    }
    if (cfg.auth === "oauth" && cfg.oauthProvider === "google") {
      const g = (await this.core.settings.instance()).google;
      const { token, changed } = await googleAccessToken(secret, g);
      if (changed) await this.saveSecret(a, secret);
      return { url, headers: { Authorization: `Bearer ${token}` } };
    }
    if (cfg.auth === "oauth") {
      const data = { account: secret };
      const provider = new StoredOAuthProvider(this.core.config.appUrl, data, { interactive: false, scope: cfg.scopes.join(" ") || undefined });
      // Persist refreshed tokens after the call (the SDK refreshes on 401).
      const save = provider.saveTokens.bind(provider);
      provider.saveTokens = (t) => {
        save(t);
        void this.saveSecret(a, data.account);
      };
      return { url, headers: {}, authProvider: provider };
    }
    return { url, headers: {} };
  }

  async listTools(ext: ExtRow, a: AccRow): Promise<CachedTool[]> {
    const client = await connect(await this.endpoint(ext, a));
    try {
      return await listAllTools(client);
    } finally {
      void client.close().catch(() => {});
    }
  }

  async call(ext: ExtRow, a: AccRow, tool: string, args: Record<string, unknown>, onElicit: ElicitHandler): Promise<ToolResult> {
    let client;
    try {
      client = await connect(await this.endpoint(ext, a), onElicit);
      return await callTool(client, tool, args, ext.name);
    } catch (e) {
      // A restarted connector forgets its servers: start again once.
      if (this.svc.configOf(ext).transport === "stdio" && !isAuthError(e) && this.started.delete(this.serverId(ext, a))) {
        return this.call(ext, a, tool, args, onElicit);
      }
      await this.markFailure(ext, a, e);
      throw e;
    } finally {
      void client?.close().catch(() => {});
    }
  }

  async dropServer(ext: ExtRow, a: AccRow) {
    if (this.svc.configOf(ext).transport !== "stdio" || !this.svc.connector) return;
    const id = this.serverId(ext, a);
    this.started.delete(id);
    await this.svc.connector.deleteServer(ext.userId, id);
  }

  // ------------------------------------------------------------------ connect

  async connectStart(userId: string, extensionId: string, body: { apiKey?: string; accountId?: string; returnTo?: string }): Promise<ConnectStart> {
    const ext = await this.svc.row(userId, extensionId);
    const cfg = this.svc.configOf(ext);
    const again = body.accountId ? await this.account(userId, ext.id, body.accountId) : null;
    const accountId = again?.id ?? newId("eac");
    const done = async (label: string, secret: AccountSecret): Promise<ConnectStart> => {
      await this.insert(ext, { label: again?.label ?? label, secret, id: accountId });
      await this.svc.refresh(userId, ext.id).catch(() => {});
      return { kind: "done", extension: await this.svc.serialize(userId, ext.id) };
    };
    if (cfg.auth === "none") return done("Standard", {});
    if (cfg.auth === "apiKey") {
      if (!body.apiKey?.trim()) throw new HttpError(400, "Bitte den Schlüssel eingeben.");
      const n = (await this.svc.accountRows([ext.id])).length;
      return done(n ? `Schlüssel ${n + 1}` : "Schlüssel", { apiKey: body.apiKey.trim() });
    }
    if (cfg.auth === "login") {
      if (!this.svc.connector) throw new HttpError(503, "Der Verbindungs-Container ist auf diesem Server nicht verfügbar.");
      const serverId = `${ext.id}.${accountId}`.toLowerCase();
      const loginId = await this.svc.connector.startLogin(userId, { ...this.spec(ext, accountId, {}), args: [...cfg.args, "login"], serverId });
      this.logins.set(loginId, { userId, extensionId: ext.id, accountId });
      return { kind: "login", loginId };
    }
    // OAuth
    await this.core.db.delete(oauthFlows).where(lt(oauthFlows.expiresAt, new Date()));
    const state = randomToken(24);
    const redirectUri = callbackUrl(this.core.config.appUrl);
    if (cfg.oauthProvider === "google") {
      const g = (await this.core.settings.instance()).google;
      if (!g.clientId || !g.clientSecret) {
        throw new HttpError(409, "Für Google fehlt noch der OAuth-Client. Ein Admin trägt ihn unter Einstellungen → Verwaltung → Google Workspace ein.");
      }
      const pk = pkcePair();
      await this.saveFlow(state, userId, ext.id, accountId, { verifier: pk.verifier, ...(body.returnTo ? { returnTo: body.returnTo } : {}) });
      return { kind: "redirect", url: googleAuthUrl({ clientId: g.clientId, redirectUri, scopes: cfg.scopes, state, challenge: pk.challenge }) };
    }
    // Generic MCP OAuth. Servers without auth simply work.
    try {
      await connect({ url: cfg.url!, headers: {} }).then((c) => c.close());
      return done("Standard", {});
    } catch (e) {
      if (!isAuthError(e)) log.debug(`anonymous connect failed: ${errorMessage(e)}`);
    }
    const data: { account: AccountSecret; flow?: FlowSecret; state: string } = { account: {}, state };
    const provider = new StoredOAuthProvider(this.core.config.appUrl, data, { interactive: true, scope: cfg.scopes.join(" ") || undefined });
    const res = await auth(provider, { serverUrl: cfg.url! });
    if (res === "AUTHORIZED") return done("Standard", data.account);
    if (!provider.authorizationUrl || !data.flow) throw new HttpError(502, "Der Server bietet keine Anmeldung an.");
    await this.saveFlow(state, userId, ext.id, accountId, { ...data.flow, ...(body.returnTo ? { returnTo: body.returnTo } : {}) });
    return { kind: "redirect", url: provider.authorizationUrl.toString() };
  }

  private async saveFlow(state: string, userId: string, extensionId: string, accountId: string, flow: FlowSecret) {
    await this.core.db.insert(oauthFlows).values({
      id: state,
      userId,
      extensionId,
      accountId,
      secret: this.svc.secrets.seal(flow),
      expiresAt: new Date(Date.now() + FLOW_TTL_MS),
    });
  }

  /** OAuth redirect target: German error text or null on success, plus the app link to return to. */
  async oauthCallback(q: { state?: string; code?: string; error?: string }): Promise<{ error: string | null; returnTo?: string }> {
    const expired = { error: "Die Anmeldung ist abgelaufen. Bitte erneut verbinden." };
    const [flow] = q.state ? await this.core.db.select().from(oauthFlows).where(eq(oauthFlows.id, q.state)) : [];
    if (flow) await this.core.db.delete(oauthFlows).where(eq(oauthFlows.id, flow.id));
    const fs = flow && flow.expiresAt >= new Date() ? this.svc.secrets.open<FlowSecret>(flow.secret) : null;
    const back = fs?.returnTo ? { returnTo: fs.returnTo } : {};
    if (q.error) return { error: q.error === "access_denied" ? "Anmeldung abgebrochen." : `Anmeldung fehlgeschlagen: ${q.error}`, ...back };
    if (!q.code) return { error: "Ungültige Antwort vom Anmeldedienst.", ...back };
    if (!flow || !fs) return expired;
    try {
      const ext = await this.svc.row(flow.userId, flow.extensionId);
      const cfg = this.svc.configOf(ext);
      if (cfg.oauthProvider === "google") {
        const g = (await this.core.settings.instance()).google;
        const r = await googleExchange({ ...g, redirectUri: callbackUrl(this.core.config.appUrl), code: q.code, verifier: fs.verifier });
        await this.insert(ext, { id: flow.accountId, label: r.email ?? "Google-Konto", secret: { tokens: r.tokens } });
      } else {
        const data = { account: {} as AccountSecret, flow: fs, state: flow.id };
        const provider = new StoredOAuthProvider(this.core.config.appUrl, data, { interactive: false, scope: cfg.scopes.join(" ") || undefined });
        await auth(provider, { serverUrl: cfg.url!, authorizationCode: q.code });
        const accs = await this.svc.accountRows([ext.id]);
        const label = accs.find((x) => x.id === flow.accountId)?.label ?? (accs.length ? `Konto ${accs.length + 1}` : "Konto");
        await this.insert(ext, { id: flow.accountId, label, secret: data.account });
      }
      await this.svc.refresh(flow.userId, ext.id).catch(() => {});
      return { error: null, ...back };
    } catch (e) {
      log.warn(`oauth callback failed: ${errorMessage(e)}`);
      return { error: `Anmeldung fehlgeschlagen: ${errorMessage(e)}`, ...back };
    }
  }

  // ------------------------------------------------------------------ connector logins

  private owned(userId: string, loginId: string) {
    const l = this.logins.get(loginId);
    if (!l || l.userId !== userId || !this.svc.connector) throw notFound("Anmeldung");
    return l;
  }

  private async mapLogin(userId: string, s: Awaited<ReturnType<NonNullable<ExtensionService["connector"]>["getLogin"]>>): Promise<LoginState> {
    const l = this.logins.get(s.loginId);
    if (s.state === "done" && l) {
      this.logins.delete(s.loginId);
      const ext = await this.svc.row(userId, l.extensionId);
      await this.insert(ext, { id: l.accountId, label: s.label ?? "Konto", secret: {} });
      await this.svc.refresh(userId, ext.id).catch(() => {});
    }
    if (s.state === "error" || s.state === "cancelled") this.logins.delete(s.loginId);
    return { loginId: s.loginId, state: s.state, prompt: s.prompt, secret: s.secret, error: s.error };
  }

  async getLogin(userId: string, loginId: string) {
    this.owned(userId, loginId);
    return this.mapLogin(userId, await this.svc.connector!.getLogin(userId, loginId));
  }

  async loginInput(userId: string, loginId: string, text: string) {
    this.owned(userId, loginId);
    return this.mapLogin(userId, await this.svc.connector!.loginInput(userId, loginId, text));
  }

  async cancelLogin(userId: string, loginId: string) {
    this.owned(userId, loginId);
    this.logins.delete(loginId);
    await this.svc.connector!.cancelLogin(userId, loginId);
  }

  // ------------------------------------------------------------------ manage

  async remove(userId: string, extensionId: string, accountId: string) {
    const ext = await this.svc.row(userId, extensionId);
    const a = await this.account(userId, extensionId, accountId);
    await this.dropServer(ext, a).catch(() => {});
    await this.core.db.delete(extensionAccounts).where(eq(extensionAccounts.id, a.id));
    if (a.isDefault) {
      const [next] = await this.svc.accountRows([ext.id]);
      if (next) await this.core.db.update(extensionAccounts).set({ isDefault: true }).where(eq(extensionAccounts.id, next.id));
    }
    return this.svc.serialize(userId, extensionId);
  }

  async setDefault(userId: string, extensionId: string, accountId: string) {
    await this.account(userId, extensionId, accountId);
    await this.core.db.update(extensionAccounts).set({ isDefault: false }).where(eq(extensionAccounts.extensionId, extensionId));
    await this.core.db.update(extensionAccounts).set({ isDefault: true }).where(eq(extensionAccounts.id, accountId));
    return this.svc.serialize(userId, extensionId);
  }
}
