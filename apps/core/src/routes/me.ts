import type { User } from "@bibubots/shared";
import { eq } from "drizzle-orm";
import type { Hono } from "hono";
import type { Core } from "../core.js";
import { users } from "../db/schema.js";
import { toUser } from "../services/serialize.js";
import { answerUiAction } from "../services/ui-actions.js";
import { HttpError } from "../util.js";
import { defineRoute, type AppEnv } from "./helpers.js";

const ok = { ok: true as const };

/** Own profile (name, password) and answers to interactive cards. */
export function registerMeRoutes(app: Hono<AppEnv>, core: Core) {
  defineRoute(app, core, "PATCH /api/me", async ({ user, body }) => {
    const ctx = await core.auth.$context;
    await ctx.internalAdapter.updateUser(user.id, { name: body.name });
    const [row] = await core.db.select().from(users).where(eq(users.id, user.id));
    const out = toUser(row!) satisfies User;
    core.hub.publish(user.id, { type: "user.updated", user: out });
    return out;
  });

  defineRoute(app, core, "GET /api/me/password", async ({ user }) => {
    const ctx = await core.auth.$context;
    const acc = await ctx.internalAdapter.findCredentialAccount(user.id);
    return { set: Boolean(acc?.password) };
  });

  defineRoute(app, core, "POST /api/me/password", async ({ user, body }) => {
    const ctx = await core.auth.$context;
    const acc = await ctx.internalAdapter.findCredentialAccount(user.id);
    if (acc?.password) {
      if (!body.current) throw new HttpError(400, "Bitte das aktuelle Passwort eingeben.");
      const valid = await ctx.password.verify({ hash: acc.password, password: body.current });
      if (!valid) throw new HttpError(400, "Das aktuelle Passwort stimmt nicht.");
    }
    const hash = await ctx.password.hash(body.next);
    if (acc) await ctx.internalAdapter.updatePassword(user.id, hash);
    else await ctx.internalAdapter.createAccount({ userId: user.id, providerId: "credential", accountId: user.id, password: hash });
    return ok;
  });

  defineRoute(app, core, "POST /api/messages/:id/ui-action", async ({ user, params, body }) => {
    const row = await answerUiAction(core, user.id, params.id!, body.action, body.values ?? {});
    return core.chat.serializeMessage(row);
  });
}
