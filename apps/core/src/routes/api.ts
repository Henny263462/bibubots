import path from "node:path/posix";
import { botDir, InstanceSettings, type MessagePart, type PublicInstance, type Role, type User } from "@bibubots/shared";
import { and, asc, count, desc, eq, inArray, isNull, lt, or } from "drizzle-orm";
import type { Hono } from "hono";
import type { Core } from "../core.js";
import { approvals, attachments, boxes, conversations, messages, policyRules, screens, tasks, users } from "../db/schema.js";
import { newId } from "../ids.js";
import { toApproval, toBot, toMemory, toPolicyRule, toRoutine, toSkill, toTask, toUser } from "../services/serialize.js";
import { normalizeHarnesses } from "../services/settings.js";
import { HttpError, notFound, pickPresent } from "../util.js";
import { defineRoute, type AppEnv } from "./helpers.js";

const ok = { ok: true as const };

export function registerApiRoutes(app: Hono<AppEnv>, core: Core) {
  const route = <K extends Parameters<typeof defineRoute>[2]>(
    key: K,
    handler: Parameters<typeof defineRoute<K>>[3],
    opts?: { admin?: boolean; public?: boolean },
  ) => defineRoute(app, core, key, handler, opts);

  const publicInstance = async (): Promise<PublicInstance> => {
    const s = await core.settings.instance();
    return {
      harnesses: s.harnesses.filter((h) => h.enabled),
      defaultHarness: s.defaultHarness,
      limits: s.limits,
      boxMode: s.boxMode,
      version: core.config.version,
    };
  };

  // ------------------------------------------------------------ misc
  route(
    "GET /api/health",
    async () => {
      const [n] = await core.db.select({ n: count() }).from(users);
      // Sign-up is open while there is no user yet.
      return { ok: true, version: core.config.version, needsSetup: Number(n?.n ?? 0) === 0 };
    },
    { public: true },
  );

  route("GET /api/bootstrap", async ({ user }) => {
    const [row] = await core.db.select().from(users).where(eq(users.id, user.id));
    if (!row) throw new HttpError(401, "Bitte melde dich an.");
    const pending = await core.db
      .select()
      .from(approvals)
      .where(and(eq(approvals.userId, user.id), eq(approvals.status, "pending")))
      .orderBy(desc(approvals.createdAt));
    void core.harness.refresh(user.id).catch(() => {});
    return {
      user: toUser(row),
      settings: await core.settings.user(user.id),
      bots: (await core.bots.list(user.id)).map(toBot),
      conversations: await core.chat.listConversations(user.id),
      pendingApprovals: pending.map(toApproval),
      harnessAuth: core.harness.cached(user.id),
      instance: await publicInstance(),
    };
  });

  route("PATCH /api/me/settings", async ({ user, body, raw }) => {
    const patch = pickPresent(body, raw);
    delete (patch as { killSwitch?: boolean }).killSwitch;
    return core.settings.updateUser(user.id, patch);
  });

  route("POST /api/me/kill-switch", async ({ user, body }) => {
    const s = await core.settings.updateUser(user.id, { killSwitch: body.on });
    if (body.on) {
      await core.orchestrator.killAll(user.id);
      core.hub.publish(user.id, { type: "toast", level: "warning", text: "Not-Aus aktiv: Alle Bots und Aufträge sind gestoppt." });
    }
    return s;
  });

  route("POST /api/undo/:token", async ({ user, params }) => {
    await core.undo.apply(user.id, params.token!);
    return ok;
  });

  route("GET /api/push/vapid-key", async () => ({ publicKey: (await core.push.vapidKeys()).publicKey }));

  route("POST /api/push/subscribe", async ({ user, body }) => {
    await core.push.subscribe(user.id, body);
    return ok;
  });

  // ------------------------------------------------------------ bots
  route("GET /api/bots", async ({ user }) => (await core.bots.list(user.id)).map(toBot));
  route("GET /api/bot-templates", async () => core.bots.templates());
  route("POST /api/bots", async ({ user, body }) => {
    const { bot, conversation } = await core.bots.create(user.id, body);
    return { bot: toBot(bot), conversation };
  });
  route("POST /api/bots/draft", async ({ user, body }) => core.bots.draft(user.id, body.description));
  route("GET /api/bots/:id", async ({ user, params }) => toBot(await core.bots.get(user.id, params.id!)));
  route("PATCH /api/bots/:id", async ({ user, params, body, raw }) => toBot(await core.bots.update(user.id, params.id!, pickPresent(body, raw))));
  route("DELETE /api/bots/:id", async ({ user, params }) => {
    await core.bots.archive(user.id, params.id!);
    return ok;
  });
  route("GET /api/bots/:id/screens", async ({ user, params }) => {
    const bot = await core.bots.get(user.id, params.id!);
    return core.screens.list(user.id, bot);
  });
  route("GET /api/bots/:id/files", async ({ user, params, query }) => {
    const bot = await core.bots.get(user.id, params.id!);
    const rel = path.normalize(`/${query.path ?? ""}`);
    if (rel.split("/").includes("..")) throw new HttpError(400, "Ungültiger Pfad.");
    const full = rel === "/" ? botDir(bot.id) : `${botDir(bot.id)}${rel}`;
    return core.boxes.callForBot(bot, "files.list", { path: full }, 15_000);
  });

  // ------------------------------------------------------------ conversations
  route("GET /api/conversations", async ({ user }) => core.chat.listConversations(user.id));

  route("POST /api/conversations", async ({ user, body }) => {
    const row = await core.chat.createGroup(user.id, body.title, body.botIds, body.wakeMode);
    const conv = await core.chat.serializeConversation(row);
    core.hub.publish(user.id, { type: "conversation.updated", conversation: conv });
    return conv;
  });

  route("PATCH /api/conversations/:id", async ({ user, params, body }) => {
    const conv = await core.chat.conversationRow(user.id, params.id!);
    const set: Record<string, unknown> = {};
    if (body.title !== undefined) set.title = body.title;
    if (body.archived !== undefined) set.archivedAt = body.archived ? (conv.archivedAt ?? new Date()) : null;
    if (body.pinned !== undefined) set.pinnedAt = body.pinned ? (conv.pinnedAt ?? new Date()) : null;
    if (body.archived === true) set.pinnedAt = null;
    if (body.settings) {
      const cur = (conv.settings ?? {}) as Record<string, unknown>;
      set.settings = {
        ...cur,
        ...(body.settings.wakeMode !== undefined ? { wakeMode: body.settings.wakeMode } : {}),
        ...(body.settings.muted !== undefined ? { muted: body.settings.muted } : {}),
      };
    }
    if (Object.keys(set).length) {
      await core.db.update(conversations).set(set).where(eq(conversations.id, conv.id));
    }
    if (body.botIds) {
      if (conv.kind !== "group") throw new HttpError(400, "Nur in Gruppen können Bots geändert werden.");
      if (body.botIds.length < 1) throw new HttpError(400, "Eine Gruppe braucht mindestens einen Bot.");
      await core.chat.setBotMembers(conv, body.botIds);
    }
    const fresh = await core.chat.conversationRow(user.id, conv.id);
    const out = await core.chat.serializeConversation(fresh);
    core.hub.publish(user.id, { type: "conversation.updated", conversation: out });
    return out;
  });

  route("DELETE /api/conversations/:id", async ({ user, params }) => {
    const conv = await core.chat.conversationRow(user.id, params.id!);
    if (conv.kind === "direct") throw new HttpError(400, "Direkt-Chats gehören zum Bot. Lösche stattdessen den Bot.");
    await core.orchestrator.stopConversation(conv.id);
    await core.db.update(conversations).set({ deletedAt: new Date() }).where(eq(conversations.id, conv.id));
    core.hub.publish(user.id, { type: "conversation.deleted", conversationId: conv.id });
    return ok;
  });

  route("GET /api/conversations/:id/messages", async ({ user, params, query }) => {
    const conv = await core.chat.conversationRow(user.id, params.id!);
    const conds = [eq(messages.conversationId, conv.id), query.taskId ? eq(messages.taskId, query.taskId) : isNull(messages.taskId)];
    if (query.before) conds.push(lt(messages.id, query.before));
    const rows = await core.db
      .select()
      .from(messages)
      .where(and(...conds))
      .orderBy(desc(messages.id))
      .limit(query.limit + 1);
    const hasMore = rows.length > query.limit;
    const page = rows.slice(0, query.limit).reverse();
    return { messages: await core.chat.serializeMessages(page), hasMore };
  });

  route("POST /api/conversations/:id/messages", async ({ user, params, body }) => {
    const conv = await core.chat.conversationRow(user.id, params.id!);
    const parts: MessagePart[] = [];
    if (body.text.trim()) parts.push({ type: "text", text: body.text });
    if (body.attachmentIds.length) {
      const rows = await core.db
        .select()
        .from(attachments)
        .where(and(eq(attachments.userId, user.id), inArray(attachments.id, body.attachmentIds)));
      if (rows.length !== new Set(body.attachmentIds).size) throw new HttpError(400, "Anhang nicht gefunden.");
      for (const id of body.attachmentIds) {
        const a = rows.find((r) => r.id === id)!;
        parts.push({ type: "attachment", attachmentId: a.id, name: a.name, mime: a.mime, size: a.size });
      }
    }
    if (parts.length === 0) throw new HttpError(400, "Die Nachricht ist leer.");
    if (body.replyToId) {
      const r = await core.chat.messageRow(body.replyToId);
      if (!r || r.conversationId !== conv.id) throw new HttpError(400, "Die zitierte Nachricht gibt es nicht.");
    }
    const msg = await core.chat.createMessage({
      conversationId: conv.id,
      userId: user.id,
      author: { kind: "user", id: user.id },
      replyToId: body.replyToId ?? null,
      parts,
    });
    await core.chat.markRead(user.id, conv.id, msg.id);
    if (await core.settings.killed(user.id)) {
      core.hub.publish(user.id, { type: "toast", level: "warning", text: "Not-Aus ist aktiv: Die Bots antworten nicht." });
    } else {
      await core.orchestrator.onNewMessage(conv, msg, body.mentions);
    }
    return core.chat.serializeMessage(msg);
  });

  route("POST /api/conversations/:id/stop", async ({ user, params }) => {
    const conv = await core.chat.conversationRow(user.id, params.id!);
    await core.orchestrator.stopConversation(conv.id);
    return ok;
  });

  route("POST /api/conversations/:id/read", async ({ user, params, body }) => {
    await core.chat.markRead(user.id, params.id!, body.messageId);
    return ok;
  });

  route("POST /api/messages/:id/reactions", async ({ user, params, body }) => {
    const msg = await core.chat.messageRow(params.id!);
    if (!msg) throw notFound("Nachricht");
    await core.chat.conversationRow(user.id, msg.conversationId);
    const list = await core.chat.toggleReaction(msg, { kind: "user", id: user.id }, body.emoji, user.id);
    const added = list.some((r) => r.emoji === body.emoji && r.actor.kind === "user" && r.actor.id === user.id);
    if (added) core.orchestrator.onUserReaction(user.id, msg, body.emoji);
    return list;
  });

  route("DELETE /api/messages/:id", async ({ user, params }) => {
    const msg = await core.chat.messageRow(params.id!);
    if (!msg) throw notFound("Nachricht");
    await core.chat.conversationRow(user.id, msg.conversationId);
    await core.chat.deleteMessage(msg, user.id);
    return ok;
  });

  // ------------------------------------------------------------ tasks
  route("GET /api/tasks", async ({ user, query }) => (await core.tasks.list(user.id, { botId: query.botId, status: query.status })).map(toTask));
  route("GET /api/tasks/:id", async ({ user, params }) => {
    const task = await core.tasks.get(user.id, params.id!);
    const rows = await core.db.select().from(messages).where(eq(messages.taskId, task.id)).orderBy(asc(messages.id)).limit(500);
    return { task: toTask(task), messages: await core.chat.serializeMessages(rows) };
  });
  route("POST /api/tasks/:id/cancel", async ({ user, params }) => toTask(await core.tasks.cancel(user.id, params.id!, "Von dir abgebrochen.")));
  route("POST /api/tasks/:id/message", async ({ user, params, body }) => {
    await core.tasks.message(user.id, params.id!, body.text);
    return ok;
  });

  // ------------------------------------------------------------ approvals & policy
  route("GET /api/approvals", async ({ user, query }) => {
    const conds = [eq(approvals.userId, user.id)];
    if (query.status === "pending") conds.push(eq(approvals.status, "pending"));
    const rows = await core.db
      .select()
      .from(approvals)
      .where(and(...conds))
      .orderBy(desc(approvals.createdAt))
      .limit(200);
    return rows.map(toApproval);
  });
  route("GET /api/approvals/:id", async ({ user, params }) => {
    const [row] = await core.db.select().from(approvals).where(and(eq(approvals.id, params.id!), eq(approvals.userId, user.id)));
    if (!row) throw notFound("Freigabe");
    return toApproval(row);
  });
  route("POST /api/approvals/:id/answer", async ({ user, params, body }) => toApproval(await core.approvals.answer(user.id, params.id!, body.answer)));

  route("GET /api/policy-rules", async ({ user }) => {
    const rows = await core.db
      .select()
      .from(policyRules)
      .where(or(isNull(policyRules.userId), eq(policyRules.userId, user.id)))
      .orderBy(asc(policyRules.createdAt));
    return rows.map(toPolicyRule);
  });
  route("POST /api/policy-rules", async ({ user, body }) => {
    if (body.botId) await core.bots.get(user.id, body.botId);
    const [row] = await core.db
      .insert(policyRules)
      .values({ id: newId("pol"), userId: user.id, botId: body.botId, toolPattern: body.toolPattern, decision: body.decision, createdFrom: "user" })
      .returning();
    return toPolicyRule(row!);
  });
  route("DELETE /api/policy-rules/:id", async ({ user, params }) => {
    const [row] = await core.db.select().from(policyRules).where(eq(policyRules.id, params.id!));
    if (!row) throw notFound("Regel");
    if (row.userId !== user.id && !(row.userId === null && user.role === "admin")) throw notFound("Regel");
    await core.db.delete(policyRules).where(eq(policyRules.id, row.id));
    return ok;
  });

  // ------------------------------------------------------------ memory, skills, routines
  route("GET /api/memories", async ({ user, query }) => (await core.memory.list(user.id, { botId: query.botId, q: query.q })).map(toMemory));
  route("POST /api/memories", async ({ user, body }) => toMemory(await core.memory.create(user.id, body.botId, body.content, body.tags)));
  route("PATCH /api/memories/:id", async ({ user, params, body }) => toMemory(await core.memory.update(user.id, params.id!, body)));
  route("DELETE /api/memories/:id", async ({ user, params }) => {
    await core.memory.delete(user.id, params.id!);
    return ok;
  });

  route("GET /api/skills", async ({ user, query }) => (await core.skills.list(user.id, query.botId)).map(toSkill));
  route("POST /api/skills", async ({ user, body }) => toSkill(await core.skills.create(user.id, body.botId, body.name, body.description, body.body)));
  route("PATCH /api/skills/:id", async ({ user, params, body }) => toSkill(await core.skills.update(user.id, params.id!, body)));
  route("DELETE /api/skills/:id", async ({ user, params }) => {
    await core.skills.delete(user.id, params.id!);
    return ok;
  });

  route("GET /api/routines", async ({ user, query }) => (await core.routines.list(user.id, query.botId)).map(toRoutine));
  route("POST /api/routines", async ({ user, body }) => toRoutine(await core.routines.create(user.id, body)));
  route("PATCH /api/routines/:id", async ({ user, params, body, raw }) => toRoutine(await core.routines.update(user.id, params.id!, pickPresent(body, raw))));
  route("DELETE /api/routines/:id", async ({ user, params }) => {
    await core.routines.delete(user.id, params.id!);
    return ok;
  });
  route("POST /api/routines/:id/run", async ({ user, params }) => {
    const r = await core.routines.get(user.id, params.id!);
    await core.scheduler.enqueue("routine.run", { routineId: r.id });
    void core.scheduler.tick();
    return ok;
  });

  // ------------------------------------------------------------ screens
  route("POST /api/screens/:id/takeover", async ({ user, params }) => core.screens.takeover(user.id, params.id!));
  route("POST /api/screens/:id/release", async ({ user, params }) => core.screens.humanRelease(user.id, params.id!));

  // ------------------------------------------------------------ harness
  route("GET /api/harness", async ({ user }) => core.harness.status(user.id));
  route("GET /api/harness/:id/models", async ({ user, params }) => core.harness.listModels(user.id, params.id!));
  route("POST /api/harness/:id/login", async ({ user, params }) => ({ loginId: await core.harness.login(user.id, params.id!) }));
  route("POST /api/harness/login/:loginId/input", async ({ user, params, body }) => {
    await core.harness.input(user.id, params.loginId!, body.text);
    return ok;
  });
  route("POST /api/harness/login/:loginId/cancel", async ({ user, params }) => {
    await core.harness.cancel(user.id, params.loginId!);
    return ok;
  });
  route("POST /api/harness/:id/logout", async ({ user, params }) => {
    await core.harness.logout(user.id, params.id!);
    return ok;
  });

  // ------------------------------------------------------------ admin
  const adminOnly = { admin: true };

  route("GET /api/admin/users", async () => (await core.db.select().from(users).orderBy(asc(users.createdAt))).map(toUser), adminOnly);

  route(
    "POST /api/admin/users",
    async ({ body }) => {
      try {
        const res = await core.auth.api.createUser({ body: { email: body.email, password: body.password, name: body.name, role: body.role } });
        const [row] = await core.db.select().from(users).where(eq(users.id, res.user.id));
        return toUser(row!);
      } catch (e) {
        const msg = (e as { body?: { code?: string; message?: string }; message?: string }).body?.code ?? "";
        if (/EXIST/i.test(msg)) throw new HttpError(409, "Diese E-Mail-Adresse wird bereits verwendet.");
        throw new HttpError(400, `Benutzer konnte nicht angelegt werden: ${(e as Error).message}`);
      }
    },
    adminOnly,
  );

  route(
    "PATCH /api/admin/users/:id",
    async ({ user, params, body }) => {
      const ctx = await core.auth.$context;
      const target = await ctx.internalAdapter.findUserById(params.id!);
      if (!target) throw notFound("Benutzer");
      if (body.role && body.role !== "admin" && (target as { role?: string }).role === "admin") {
        const admins = await core.db.select({ id: users.id }).from(users).where(eq(users.role, "admin"));
        if (admins.length <= 1) throw new HttpError(409, "Es muss mindestens einen Admin geben.");
        if (target.id === user.id) throw new HttpError(409, "Du kannst dir selbst die Admin-Rolle nicht nehmen.");
      }
      const set: Record<string, unknown> = {};
      if (body.name !== undefined) set.name = body.name;
      if (body.role !== undefined) set.role = body.role satisfies Role;
      if (Object.keys(set).length) await ctx.internalAdapter.updateUser(target.id, set);
      if (body.password) {
        const hash = await ctx.password.hash(body.password);
        if (await ctx.internalAdapter.findCredentialAccount(target.id)) await ctx.internalAdapter.updatePassword(target.id, hash);
        else await ctx.internalAdapter.createAccount({ userId: target.id, providerId: "credential", accountId: target.id, password: hash });
      }
      const [row] = await core.db.select().from(users).where(eq(users.id, target.id));
      return toUser(row!) satisfies User;
    },
    adminOnly,
  );

  route(
    "DELETE /api/admin/users/:id",
    async ({ user, params }) => {
      if (params.id === user.id) throw new HttpError(409, "Du kannst dich nicht selbst löschen.");
      const ctx = await core.auth.$context;
      const target = await ctx.internalAdapter.findUserById(params.id!);
      if (!target) throw notFound("Benutzer");
      await core.orchestrator.killAll(target.id);
      await core.boxes.removeUserBoxes(target.id);
      await ctx.internalAdapter.deleteUserSessions(target.id);
      await ctx.internalAdapter.deleteUser(target.id);
      core.hub.disconnectUser(target.id);
      return ok;
    },
    adminOnly,
  );

  route("GET /api/admin/settings", async () => core.settings.redact(await core.settings.instance()), adminOnly);

  route(
    "PATCH /api/admin/settings",
    async ({ body, raw }) => {
      const cur = await core.settings.instance();
      const r = (raw ?? {}) as Record<string, Record<string, unknown> | undefined>;
      const patch = pickPresent(body, raw) as Partial<InstanceSettings>;
      if (patch.limits) patch.limits = { ...cur.limits, ...pickPresent(patch.limits, r.limits) };
      if (patch.firecrawl) {
        const f = pickPresent(patch.firecrawl, r.firecrawl);
        const key = r.firecrawl?.apiKey;
        patch.firecrawl = {
          ...cur.firecrawl,
          ...f,
          apiKey: key === undefined || key === "set" ? cur.firecrawl.apiKey : String(key),
        };
      }
      if (patch.google) {
        const sec = r.google?.clientSecret;
        patch.google = {
          clientId: String(r.google?.clientId ?? cur.google.clientId).trim(),
          clientSecret: sec === undefined || sec === "set" ? cur.google.clientSecret : String(sec).trim(),
        };
      }
      if (patch.harnesses) patch.harnesses = normalizeHarnesses(r.harnesses);
      const next = await core.settings.updateInstance(patch);
      if (patch.killSwitch === true && !cur.killSwitch) await core.orchestrator.killAll(null);
      return core.settings.redact(InstanceSettings.parse(next));
    },
    adminOnly,
  );

  route(
    "GET /api/admin/status",
    async () => {
      const rows = await core.db.select({ box: boxes, userName: users.name }).from(boxes).innerJoin(users, eq(users.id, boxes.userId));
      const screenCounts = await core.db.select({ userId: screens.userId, n: count() }).from(screens).groupBy(screens.userId);
      const taskCounts = await core.db
        .select({ userId: tasks.userId, n: count() })
        .from(tasks)
        .where(inArray(tasks.status, ["queued", "running", "waiting"]))
        .groupBy(tasks.userId);
      const out = rows.map(({ box, userName }) => {
        const online = core.boxes.isOnline(box.id);
        const token = core.boxes.devToken(box.id);
        return {
          userId: box.userId,
          userName,
          botId: box.botId,
          boxId: box.id,
          // BOX_RUNTIME=external (dev): run the box-agent by hand with this token.
          devToken: token ?? null,
          status: (online ? "online" : box.status === "starting" || box.status === "error" ? box.status : "offline") as "online" | "offline" | "starting" | "error",
          lastSeenAt: box.lastSeenAt?.toISOString() ?? null,
          screens: Number(screenCounts.find((s) => s.userId === box.userId)?.n ?? 0),
          runningTasks: Number(taskCounts.find((t) => t.userId === box.userId)?.n ?? 0),
        };
      });
      const running = taskCounts.reduce((n, t) => n + Number(t.n), 0);
      return { version: core.config.version, boxes: out, runningTasks: running };
    },
    adminOnly,
  );
}
