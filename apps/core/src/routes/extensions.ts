import type { Hono } from "hono";
import type { Core } from "../core.js";
import { clientMetadata } from "../services/extensions/oauth.js";
import { defineRoute, type AppEnv } from "./helpers.js";

const ok = { ok: true as const };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Tiny page after the OAuth redirect: tells the opener and closes (falls back to a link). */
function callbackPage(appUrl: string, error: string | null): string {
  const payload = JSON.stringify({ type: "bibubots:oauth", ok: !error, error });
  const title = error ? "Verbindung fehlgeschlagen" : "Verbunden";
  const text = error ? esc(error) : "Du kannst dieses Fenster schließen.";
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><style>
:root{color-scheme:light dark}body{margin:0;min-height:100vh;display:grid;place-items:center;font:15px/1.5 system-ui,sans-serif;background:Canvas;color:CanvasText}
main{max-width:360px;padding:24px;text-align:center}h1{font-size:18px;margin:0 0 8px}a{color:inherit}
</style></head><body><main><h1>${title}</h1><p>${text}</p><p><a href="${esc(appUrl)}/">Zurück zu BibuBots</a></p></main>
<script>try{if(window.opener){window.opener.postMessage(${payload.replace(/</g, "\\u003c")},${JSON.stringify(appUrl)});${error ? "" : "setTimeout(function(){window.close()},400);"}}}catch(e){}</script>
</body></html>`;
}

export function registerExtensionRoutes(app: Hono<AppEnv>, core: Core) {
  const route = <K extends Parameters<typeof defineRoute>[2]>(key: K, handler: Parameters<typeof defineRoute<K>>[3]) =>
    defineRoute(app, core, key, handler);
  const ext = core.extensions;

  // Non-JSON endpoints first (before /api/extensions/:id patterns).
  app.get("/api/extensions/oauth/callback", async (c) => {
    const q = c.req.query();
    const { error, returnTo } = await ext.accounts.oauthCallback({ state: q.state, code: q.code, error: q.error });
    if (returnTo) {
      const target = new URL(returnTo);
      target.searchParams.set("ok", error ? "0" : "1");
      if (error) target.searchParams.set("error", error);
      return c.redirect(target.toString(), 302);
    }
    return c.html(callbackPage(core.config.appUrl, error), error ? 400 : 200);
  });

  // OAuth Client ID Metadata Document: the URL itself is the client_id.
  app.get("/api/extensions/oauth/client.json", (c) =>
    c.json({ client_id: `${core.config.appUrl}/api/extensions/oauth/client.json`, ...clientMetadata(core.config.appUrl) }),
  );

  route("GET /api/extensions", async ({ user }) => ext.list(user.id));
  route("GET /api/extensions/catalog", async ({ user, query }) => ext.catalog(user.id, query));
  route("GET /api/extensions/suggestions", async ({ user }) => ext.suggestions.list(user.id));
  route("POST /api/extensions/suggestions/:id/dismiss", async ({ user, params }) => {
    await ext.suggestions.dismiss(user.id, params.id!);
    return ok;
  });
  route("POST /api/extensions", async ({ user, body }) => ext.install(user.id, body));
  route("PATCH /api/extensions/:id", async ({ user, params, body }) => ext.patch(user.id, params.id!, body));
  route("DELETE /api/extensions/:id", async ({ user, params }) => {
    await ext.remove(user.id, params.id!);
    return ok;
  });
  route("POST /api/extensions/:id/refresh", async ({ user, params }) => ext.refresh(user.id, params.id!));

  route("POST /api/extensions/:id/accounts", async ({ user, params, body }) => ext.accounts.connectStart(user.id, params.id!, body));
  route("DELETE /api/extensions/:id/accounts/:accountId", async ({ user, params }) => ext.accounts.remove(user.id, params.id!, params.accountId!));
  route("POST /api/extensions/:id/accounts/:accountId/default", async ({ user, params }) =>
    ext.accounts.setDefault(user.id, params.id!, params.accountId!),
  );

  route("GET /api/extensions/login/:loginId", async ({ user, params }) => ext.accounts.getLogin(user.id, params.loginId!));
  route("POST /api/extensions/login/:loginId/input", async ({ user, params, body }) => ext.accounts.loginInput(user.id, params.loginId!, body.text));
  route("POST /api/extensions/login/:loginId/cancel", async ({ user, params }) => {
    await ext.accounts.cancelLogin(user.id, params.loginId!);
    return ok;
  });

  route("DELETE /api/plugins/:id", async ({ user, params }) => {
    await ext.removePlugin(user.id, params.id!);
    return ok;
  });
  route("POST /api/skills/:id/update", async ({ user, params }) => ext.updateSkillFromSource(user.id, params.id!));
}
