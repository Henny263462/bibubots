import { botDir, type MessagePart } from "@bibubots/shared";
import { and, desc, eq, isNull, ne } from "drizzle-orm";
import type { Core } from "../../core.js";
import { harnessSessions, messages } from "../../db/schema.js";
import { errorMessage, logger, shortRef } from "../../util.js";
import { buildContextPack, formatMessageLine } from "../prompt.js";
import { textOf, type ConversationRow } from "../serialize.js";
import { copyAttachment, harnessSessionRow, memoryExcerpt, nameMessages, newMessagesFor } from "./context.js";
import type { LaunchOpts } from "./launch.js";
import type { MainSession, Run } from "./types.js";

const log = logger("orchestrator");

export interface TurnHost {
  readonly core: Core;
  launch(opts: LaunchOpts): Promise<Run | null>;
  pump(s: MainSession): Promise<void>;
}

export async function postSystem(core: Core, conv: ConversationRow, text: string) {
  await core.chat.createMessage({
    conversationId: conv.id,
    userId: conv.userId,
    author: { kind: "system", id: null },
    parts: [{ type: "text", text }],
  });
}

/** Collect new messages + system inputs of a main session and start a harness turn for them. */
export async function startMainTurn(host: TurnHost, s: MainSession): Promise<Run | undefined> {
  const { core } = host;
  const drop = () => {
    s.pendingWake = false;
    s.systemInputs = [];
  };
  if (await core.settings.killed(s.userId)) return void drop();
  const bot = await core.bots.byId(s.botId);
  const conv = await core.chat.conversationById(s.conversationId);
  if (!bot || bot.archivedAt || !conv || conv.deletedAt) return void drop();
  const harness = await core.settings.harness(bot.harness);
  if (!harness || !harness.enabled) {
    drop();
    await postSystem(core, conv, `${bot.name} kann gerade nicht arbeiten: Harness „${bot.harness}“ ist nicht verfügbar.`);
    return;
  }
  const box = await core.boxes.boxForBot(bot);
  try {
    await core.boxes.ensureOnline(box, core.config.boxWaitMs);
  } catch {
    if (!s.offlineNotified) {
      s.offlineNotified = true;
      await postSystem(core, conv, `Die Box von ${bot.name} ist gerade nicht erreichbar. Ich mache weiter, sobald sie wieder online ist.`);
    }
    return; // keep pendingWake; retried on box online
  }

  // Harness session: resume or start fresh with a context pack.
  const hs = await harnessSessionRow(core, bot.id, conv.id, harness.id);
  const otherRows = await core.db
    .select()
    .from(harnessSessions)
    .where(and(eq(harnessSessions.botId, bot.id), eq(harnessSessions.sessionKey, conv.id)));
  const stale = hs ? otherRows.some((r) => r.harness !== harness.id && r.updatedAt > hs.updatedAt) : false;
  let cursor: string | null = hs?.lastSyncedMessageId ?? null;
  if (!hs) {
    const synced = otherRows.map((r) => r.lastSyncedMessageId).filter((x): x is string => Boolean(x)).sort();
    cursor = synced[synced.length - 1] ?? null;
    if (!cursor) {
      const [lastOwn] = await core.db
        .select({ id: messages.id })
        .from(messages)
        .where(and(eq(messages.conversationId, conv.id), eq(messages.authorKind, "bot"), eq(messages.authorId, bot.id), isNull(messages.taskId)))
        .orderBy(desc(messages.id))
        .limit(1);
      cursor = lastOwn?.id ?? null;
    }
  }
  const fresh = s.pendingWake ? await newMessagesFor(core, s, cursor, stale) : [];
  const sys = s.systemInputs.splice(0);
  s.pendingWake = false;
  if (fresh.length === 0 && sys.length === 0) return;

  const named = await nameMessages(core, s.userId, fresh);
  const promptLines: string[] = [];
  if (named.length === 1 && named[0]!.row.authorKind === "user" && conv.kind === "direct" && sys.length === 0) {
    const m = named[0]!;
    promptLines.push(`(Nachricht ${shortRef(m.row.id)} von ${m.authorName}${m.row.replyToId ? `, Antwort auf ${shortRef(m.row.replyToId)}` : ""})`);
    promptLines.push(textOf(m.row.parts as MessagePart[]) || "(ohne Text)");
    for (const p of m.row.parts as MessagePart[]) if (p.type === "attachment") promptLines.push(`[Anhang: ${p.name}]`);
  } else if (named.length) {
    promptLines.push(conv.kind === "group" ? `Neue Nachrichten in der Gruppe „${conv.title}“:` : "Neue Nachrichten:");
    for (const m of named) promptLines.push(formatMessageLine(m));
  }
  for (const t of sys) promptLines.push(`[System] ${t}`);

  // Quote the waking message when it is ambiguous what the answer refers to.
  const fromOthers = fresh.filter((m) => (m.authorKind === "user" || m.authorKind === "bot") && !(m.authorKind === "bot" && m.authorId === bot.id));
  const trigger = fromOthers[fromOthers.length - 1];
  const replyTrigger = trigger ? { id: trigger.id, force: conv.kind === "group" || fromOthers.length > 1 } : null;

  // Attachments → box inbox.
  const images: string[] = [];
  const files: string[] = [];
  for (const m of fresh) {
    for (const p of m.parts as MessagePart[]) {
      if (p.type !== "attachment") continue;
      try {
        const target = await copyAttachment(core, box.id, bot.id, p.attachmentId, s.userId);
        if (!target) continue;
        (p.mime.startsWith("image/") ? images : files).push(target);
      } catch (e) {
        log.warn(`attachment copy failed: ${errorMessage(e)}`);
      }
    }
  }
  if (files.length) promptLines.push(`Dateien liegen hier: ${files.join(", ")}`);

  let contextPack: string | undefined;
  if (!hs?.nativeSessionId) {
    const before = await core.db
      .select()
      .from(messages)
      .where(and(eq(messages.conversationId, conv.id), isNull(messages.taskId), ...(fresh[0] ? [ne(messages.id, fresh[0].id)] : [])))
      .orderBy(desc(messages.id))
      .limit(21);
    const history = before.reverse().filter((m) => !fresh.some((f) => f.id === m.id)).slice(-20);
    if (history.length || conv.summary) {
      let fileList: string[] = [];
      try {
        const res = await core.boxes.call(box.id, "files.list", { path: botDir(bot.id) }, 5_000);
        fileList = res.entries.filter((e) => e.name !== "tasks").map((e) => (e.dir ? `${e.name}/` : e.name));
      } catch {
        // optional
      }
      contextPack = buildContextPack({
        summary: conv.summary,
        history: await nameMessages(core, s.userId, history),
        memories: await memoryExcerpt(core, s.userId, bot.id, 20),
        files: fileList,
      });
    }
  }

  const run = await host.launch({
    kind: "main",
    bot,
    harness,
    boxId: box.id,
    conversationId: conv.id,
    taskId: null,
    sessionKey: conv.id,
    cwd: botDir(bot.id),
    prompt: { text: promptLines.join("\n"), images, files },
    resumeSessionId: hs?.nativeSessionId ?? undefined,
    contextPack,
    conversation: conv,
    syncedUpTo: fresh.length ? fresh[fresh.length - 1]!.id : cursor,
    replyTrigger,
  });
  if (!run) return;
  s.runId = run.runId;
  s.offlineNotified = false;
  void run.done.promise.then(() => {
    if (s.runId !== run.runId) return;
    s.runId = null;
    void host.pump(s);
  });
  return run;
}
