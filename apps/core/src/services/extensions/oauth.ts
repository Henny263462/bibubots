import { createHash, randomBytes } from "node:crypto";
import type { OAuthClientProvider } from "@modelcontextprotocol/sdk/client/auth.js";
import type { OAuthClientInformationMixed, OAuthClientMetadata, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";
import { HttpError } from "../../util.js";

/** What we keep (encrypted) per connected account. */
export interface AccountSecret {
  /** OAuth tokens; expiresAt in ms. */
  tokens?: { accessToken: string; refreshToken?: string; expiresAt?: number; scope?: string };
  /** MCP OAuth: registered / metadata-document client. */
  client?: OAuthClientInformationMixed;
  /** MCP OAuth: raw tokens as the SDK saved them. */
  sdkTokens?: OAuthTokens;
  apiKey?: string;
}

/** Pending login (sealed in oauth_flows). */
export interface FlowSecret {
  verifier: string;
  client?: OAuthClientInformationMixed;
  /** App deep link to return to after the callback. */
  returnTo?: string;
}

export const callbackUrl = (appUrl: string) => `${appUrl}/api/extensions/oauth/callback`;
export const clientMetadataUrl = (appUrl: string) => (appUrl.startsWith("https://") ? `${appUrl}/api/extensions/oauth/client.json` : undefined);

export function clientMetadata(appUrl: string, scope?: string): OAuthClientMetadata {
  return {
    client_name: "BibuBots",
    client_uri: appUrl,
    redirect_uris: [callbackUrl(appUrl)],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
    ...(scope ? { scope } : {}),
  };
}

/** Thrown when a background call would need a browser login. */
export class NeedsAuthError extends Error {
  constructor() {
    super("Anmeldung abgelaufen. Bitte in den Erweiterungen neu verbinden.");
  }
}

/**
 * OAuthClientProvider for the MCP SDK, backed by plain objects that the caller persists.
 * interactive: redirectToAuthorization captures the URL (login start); otherwise it throws NeedsAuthError.
 */
export class StoredOAuthProvider implements OAuthClientProvider {
  authorizationUrl: URL | null = null;
  readonly clientMetadataUrl: string | undefined;

  constructor(
    private appUrl: string,
    readonly data: { account: AccountSecret; flow?: FlowSecret; state?: string },
    private opts: { interactive: boolean; scope?: string },
  ) {
    this.clientMetadataUrl = clientMetadataUrl(appUrl);
  }

  get redirectUrl() {
    return callbackUrl(this.appUrl);
  }
  get clientMetadata() {
    return clientMetadata(this.appUrl, this.opts.scope);
  }
  state() {
    return this.data.state ?? randomBytes(16).toString("hex");
  }
  clientInformation() {
    return this.data.flow?.client ?? this.data.account.client;
  }
  saveClientInformation(info: OAuthClientInformationMixed) {
    this.data.account.client = info;
    if (this.data.flow) this.data.flow.client = info;
  }
  tokens() {
    return this.data.account.sdkTokens;
  }
  saveTokens(tokens: OAuthTokens) {
    this.data.account.sdkTokens = tokens;
  }
  redirectToAuthorization(url: URL) {
    if (!this.opts.interactive) throw new NeedsAuthError();
    this.authorizationUrl = url;
  }
  saveCodeVerifier(v: string) {
    this.data.flow = { ...(this.data.flow ?? {}), verifier: v };
  }
  codeVerifier() {
    const v = this.data.flow?.verifier;
    if (!v) throw new HttpError(400, "Anmeldung abgelaufen, bitte erneut verbinden.");
    return v;
  }
  invalidateCredentials(scope: "all" | "client" | "tokens" | "verifier" | "discovery") {
    if (scope === "all" || scope === "tokens") delete this.data.account.sdkTokens;
    if (scope === "all" || scope === "client") delete this.data.account.client;
  }
}

// ------------------------------------------------------------------ Google (fixed client)

const GOOGLE_AUTH = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";

export const pkcePair = () => {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
};

export function googleAuthUrl(o: { clientId: string; redirectUri: string; scopes: string[]; state: string; challenge: string; loginHint?: string }) {
  const p = new URLSearchParams({
    client_id: o.clientId,
    redirect_uri: o.redirectUri,
    response_type: "code",
    scope: o.scopes.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state: o.state,
    code_challenge: o.challenge,
    code_challenge_method: "S256",
  });
  if (o.loginHint) p.set("login_hint", o.loginHint);
  return `${GOOGLE_AUTH}?${p}`;
}

interface GoogleTokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  id_token?: string;
  error?: string;
  error_description?: string;
}

async function googleToken(body: Record<string, string>): Promise<GoogleTokenResponse> {
  const res = await fetch(GOOGLE_TOKEN, { method: "POST", body: new URLSearchParams(body), signal: AbortSignal.timeout(15_000) });
  const json = (await res.json().catch(() => ({}))) as GoogleTokenResponse;
  if (!res.ok || !json.access_token) {
    if (json.error === "invalid_grant") throw new NeedsAuthError();
    throw new HttpError(502, `Google-Anmeldung fehlgeschlagen: ${json.error_description ?? json.error ?? res.status}`);
  }
  return json;
}

/** E-mail from an id_token (fresh from Google's token endpoint over TLS, so no signature check needed). */
function emailOf(idToken?: string): string | null {
  try {
    const payload = JSON.parse(Buffer.from(idToken!.split(".")[1]!, "base64url").toString("utf8")) as { email?: string };
    return payload.email ?? null;
  } catch {
    return null;
  }
}

export async function googleExchange(o: { clientId: string; clientSecret: string; redirectUri: string; code: string; verifier: string }) {
  const t = await googleToken({
    grant_type: "authorization_code",
    code: o.code,
    client_id: o.clientId,
    client_secret: o.clientSecret,
    redirect_uri: o.redirectUri,
    code_verifier: o.verifier,
  });
  return {
    email: emailOf(t.id_token),
    tokens: {
      accessToken: t.access_token,
      ...(t.refresh_token ? { refreshToken: t.refresh_token } : {}),
      expiresAt: Date.now() + (t.expires_in ?? 3600) * 1000,
      ...(t.scope ? { scope: t.scope } : {}),
    },
  };
}

/** Valid access token; refreshes 2 minutes before expiry. Mutates `secret` (caller persists if `changed`). */
export async function googleAccessToken(secret: AccountSecret, client: { clientId: string; clientSecret: string }): Promise<{ token: string; changed: boolean }> {
  const t = secret.tokens;
  if (!t) throw new NeedsAuthError();
  if (t.expiresAt && t.expiresAt - Date.now() > 120_000) return { token: t.accessToken, changed: false };
  if (!t.refreshToken) throw new NeedsAuthError();
  const r = await googleToken({ grant_type: "refresh_token", refresh_token: t.refreshToken, client_id: client.clientId, client_secret: client.clientSecret });
  secret.tokens = { ...t, accessToken: r.access_token, expiresAt: Date.now() + (r.expires_in ?? 3600) * 1000, ...(r.refresh_token ? { refreshToken: r.refresh_token } : {}) };
  return { token: r.access_token, changed: true };
}
