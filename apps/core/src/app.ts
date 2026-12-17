import { Hono } from "hono";
import { cors } from "hono/cors";
import type { Core } from "./core.js";
import { registerApiRoutes } from "./routes/api.js";
import { registerExtensionRoutes } from "./routes/extensions.js";
import { registerBoxSpaceRoutes } from "./routes/box-space.js";
import { registerFileRoutes } from "./routes/files.js";
import { registerMeRoutes } from "./routes/me.js";
import { registerStorageRoutes } from "./routes/storage.js";
import type { AppEnv } from "./routes/helpers.js";
import { registerWsRoutes } from "./routes/ws.js";
import { errorMessage, HttpError, logger } from "./util.js";

const log = logger("http");

export function createApp(core: Core) {
  const app = new Hono<AppEnv>();

  app.use(
    "/api/*",
    cors({
      origin: (origin) => (origin && core.config.trustedOrigins.includes(origin) ? origin : null),
      credentials: true,
      allowHeaders: ["content-type", "authorization", "expo-origin"],
      exposeHeaders: ["set-auth-token"],
      allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    }),
  );

  app.on(["GET", "POST"], "/api/auth/*", (c) => {
    // The Expo app has no Origin header; it sends `expo-origin: bibubots://` instead.
    const expoOrigin = c.req.header("expo-origin");
    if (expoOrigin && !c.req.header("origin") && /^(bibubots|exp):\/\//.test(expoOrigin)) {
      const headers = new Headers(c.req.raw.headers);
      headers.set("origin", expoOrigin);
      return core.auth.handler(new Request(c.req.raw, { headers }));
    }
    return core.auth.handler(c.req.raw);
  });

  registerWsRoutes(app, core);
  registerFileRoutes(app, core);
  registerExtensionRoutes(app, core);
  registerApiRoutes(app, core);
  registerMeRoutes(app, core);
  // Box page: files, desktop, terminals of the person's own box.
  registerBoxSpaceRoutes(app, core);
  registerStorageRoutes(app, core);

  app.all("/mcp", (c) => core.gateway.handle(c.req.raw));
  app.all("/mcp/*", (c) => core.gateway.handle(c.req.raw));

  app.notFound((c) => c.json({ error: "Nicht gefunden." }, 404));

  app.onError((err, c) => {
    if (err instanceof HttpError) return c.json({ error: err.message }, err.status);
    const status = (err as { statusCode?: number; status?: number }).statusCode;
    if (typeof status === "number" && status >= 400 && status < 500) {
      return c.json({ error: errorMessage(err) }, status as 400);
    }
    log.error(`${c.req.method} ${c.req.path} failed`, err);
    return c.json({ error: "Interner Fehler. Bitte später erneut versuchen." }, 500);
  });

  return app;
}
