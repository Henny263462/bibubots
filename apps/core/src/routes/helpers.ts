import { API, type ApiRoutes, type RouteKey, type RouteOutput } from "@bibubots/shared";
import type { Context, Hono } from "hono";
import { z } from "zod";
import type { AuthUser } from "../auth.js";
import type { Core } from "../core.js";
import { HttpError } from "../util.js";

export type AppEnv = { Variables: { user: AuthUser } };
export type Ctx = Context<AppEnv>;

type BodyOf<K extends RouteKey> = ApiRoutes[K] extends { body: z.ZodTypeAny } ? z.output<ApiRoutes[K]["body"]> : undefined;
type QueryOf<K extends RouteKey> = ApiRoutes[K] extends { query: z.ZodTypeAny } ? z.output<ApiRoutes[K]["query"]> : undefined;

export interface RouteInput<K extends RouteKey> {
  user: AuthUser;
  params: Record<string, string>;
  body: BodyOf<K>;
  query: QueryOf<K>;
  /** Raw JSON body (to detect which keys a PATCH actually sent). */
  raw: unknown;
}

export function zodMessage(e: z.ZodError): string {
  const first = e.issues.slice(0, 3).map((i) => `${i.path.join(".") || "Eingabe"}: ${i.message}`);
  return `Ungültige Eingabe (${first.join("; ")})`;
}

/**
 * Register one contract route: auth, zod-validated query/body, typed output.
 * `admin`: role admin only. `public`: no auth.
 */
export function defineRoute<K extends RouteKey>(
  app: Hono<AppEnv>,
  core: Core,
  key: K,
  handler: (input: RouteInput<K>, c: Ctx) => Promise<RouteOutput<K>>,
  opts: { admin?: boolean; public?: boolean } = {},
) {
  const space = key.indexOf(" ");
  const method = key.slice(0, space).toLowerCase() as "get" | "post" | "patch" | "delete";
  const path = key.slice(space + 1);
  const def = API[key] as { query?: z.ZodTypeAny; body?: z.ZodTypeAny };
  app[method](path, async (c) => {
    let user = c.get("user") as AuthUser | undefined;
    if (!opts.public) {
      user = (await core.resolveUser(c.req.raw.headers)) ?? undefined;
      if (!user) throw new HttpError(401, "Bitte melde dich an.");
      if (opts.admin && user.role !== "admin") throw new HttpError(403, "Nur für Admins.");
      c.set("user", user);
    }
    let raw: unknown;
    let body: unknown;
    if (def.body) {
      raw = await c.req.json().catch(() => undefined);
      const parsed = def.body.safeParse(raw ?? {});
      if (!parsed.success) throw new HttpError(400, zodMessage(parsed.error));
      body = parsed.data;
    }
    let query: unknown;
    if (def.query) {
      const parsed = def.query.safeParse(c.req.query());
      if (!parsed.success) throw new HttpError(400, zodMessage(parsed.error));
      query = parsed.data;
    }
    const out = await handler({ user: user!, params: c.req.param() as Record<string, string>, body: body as BodyOf<K>, query: query as QueryOf<K>, raw }, c);
    return c.json(out as object);
  });
}
