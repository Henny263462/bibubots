import type { HarnessDef, TurnStartParams } from "@bibubots/shared";
import type { Core } from "../../core.js";
import { newId } from "../../ids.js";
import { deferred, errorMessage } from "../../util.js";
import { buildSystemPrompt } from "../prompt.js";
import type { BotRow, ConversationRow } from "../serialize.js";
import { memoryExcerpt, userName } from "./context.js";
import { MAIN_IDLE_TIMEOUT_MS, newBubble, type Run } from "./types.js";

export interface LaunchHost {
  readonly core: Core;
  readonly runs: Map<string, Run>;
  fail(run: Run, message: string): void;
  interruptRun(run: Run): Promise<void>;
}

export interface LaunchOpts {
  kind: "main" | "task";
  bot: BotRow;
  harness: HarnessDef;
  model?: string;
  effort?: string | null;
  boxId: string;
  conversationId: string;
  taskId: string | null;
  sessionKey: string;
  cwd: string;
  prompt: { text: string; images: string[]; files: string[] };
  resumeSessionId?: string;
  contextPack?: string;
  conversation?: ConversationRow;
  budgetSeconds?: number;
  /** Prompt cursor; set before turn.start so a fast turn.end persists it. */
  syncedUpTo?: string | null;
  replyTrigger?: { id: string; force: boolean } | null;
}

type RunBase = Pick<Run, "kind" | "userId" | "botId" | "boxId" | "harness" | "model" | "conversationId" | "taskId" | "sessionKey">;

export function registerRun(host: LaunchHost, r: RunBase): Run {
  const bubble = newBubble();
  const run: Run = {
    ...r,
    runId: newId("run"),
    syncedUpTo: null,
    bubble,
    bubbles: [bubble],
    sent: [],
    toolCalls: new Map(),
    splitCarry: new Map(),
    rawText: new Map(),
    notes: new Map(),
    replyTrigger: null,
    finalText: null,
    error: null,
    interrupted: false,
    ended: false,
    lastEventAt: Date.now(),
    chain: Promise.resolve(),
    done: deferred(),
    watchdog: null,
  };
  if (r.kind === "main") {
    run.watchdog = setInterval(() => {
      if (Date.now() - run.lastEventAt > MAIN_IDLE_TIMEOUT_MS) host.fail(run, "Zeitüberschreitung: keine Rückmeldung vom Harness.");
    }, 60_000);
    run.watchdog.unref?.();
  }
  host.runs.set(run.runId, run);
  return run;
}

/** Create the run, MCP token and call turn.start. A rejected start ends the run with an error. */
export async function launchRun(host: LaunchHost, opts: LaunchOpts): Promise<Run> {
  const { core } = host;
  const { bot, harness } = opts;
  const userId = bot.userId;
  const mode = harness.nativeToolSearch ? "native" : "meta";
  const token = await core.gateway.issueToken({
    userId,
    botId: bot.id,
    sessionKey: opts.sessionKey,
    conversationId: opts.conversationId,
    taskId: opts.taskId,
    mode,
  });
  const colleagues = await core.bots.list(userId);
  const settings = await core.settings.user(userId);
  const extensions = await core.extensions.tools.connected(userId, bot.id).catch(() => []);
  const systemPrompt = buildSystemPrompt({
    bot,
    userName: await userName(core, userId),
    about: settings.about,
    extensions,
    colleagues,
    memories: await memoryExcerpt(core, userId, bot.id),
    kind: opts.kind,
    metaTools: mode === "meta",
    conversation: opts.conversation ? { kind: opts.conversation.kind, title: opts.conversation.title } : null,
  });
  // Every bot may use the browser and the screen.
  const display = (await core.screens.ensureMain(bot).catch(() => null))?.display;
  const skills = await core.skills.forBot(bot);
  const run = registerRun(host, {
    kind: opts.kind,
    userId,
    botId: bot.id,
    boxId: opts.boxId,
    harness,
    model: opts.model ?? bot.model,
    conversationId: opts.conversationId,
    taskId: opts.taskId,
    sessionKey: opts.sessionKey,
  });
  run.syncedUpTo = opts.syncedUpTo ?? null;
  run.replyTrigger = opts.replyTrigger ?? null;
  const effort = opts.effort ?? bot.effort;
  const params: TurnStartParams = {
    runId: run.runId,
    botId: bot.id,
    sessionKey: opts.sessionKey,
    harness,
    model: opts.model ?? bot.model,
    ...(effort ? { effort: effort as TurnStartParams["effort"] } : {}),
    cwd: opts.cwd,
    systemPrompt,
    ...(opts.contextPack ? { contextPack: opts.contextPack } : {}),
    prompt: opts.prompt,
    ...(opts.resumeSessionId ? { resumeSessionId: opts.resumeSessionId } : {}),
    mcp: { url: `${core.config.coreInternalUrl}/mcp`, token, mode },
    skills,
    ...(display !== undefined ? { display } : {}),
    permission: "ask",
    ...(opts.budgetSeconds ? { budgetSeconds: opts.budgetSeconds } : {}),
  };
  if (opts.kind === "main" && opts.conversationId) {
    await core.bots.setStatus(bot, "thinking");
    core.hub.publish(userId, { type: "bot.activity", conversationId: opts.conversationId, botId: bot.id, activity: "thinking" });
  }
  try {
    const res = await core.boxes.call(opts.boxId, "turn.start", params, 60_000);
    if (!res.accepted) throw new Error("Die Box hat die Runde abgelehnt.");
  } catch (e) {
    host.fail(run, errorMessage(e));
  }
  return run;
}

/** One-off turn without a bot (drafts, summaries). Returns the final text. */
export async function oneShotRun(
  host: LaunchHost,
  opts: { userId: string; systemPrompt: string; prompt: string; timeoutMs: number; harnessId?: string; model?: string; botId?: string },
): Promise<string> {
  const { core } = host;
  const settings = await core.settings.instance();
  const harness = settings.harnesses.find((h) => h.id === (opts.harnessId ?? settings.defaultHarness) && h.enabled);
  if (!harness) throw new Error("Kein Harness verfügbar.");
  const box = await core.boxes.boxRow(opts.userId, null);
  await core.boxes.ensureOnline(box, 10_000);
  const sessionKey = `oneshot_${newId("run").slice(4)}`;
  const token = await core.gateway.issueToken({ userId: opts.userId, botId: null, sessionKey, conversationId: null, taskId: null, mode: "meta" });
  const run = registerRun(host, {
    kind: "oneshot",
    userId: opts.userId,
    botId: null,
    boxId: box.id,
    harness,
    model: opts.model ?? "default",
    conversationId: null,
    taskId: null,
    sessionKey,
  });
  const timer = setTimeout(() => {
    if (!run.ended) void host.interruptRun(run);
  }, opts.timeoutMs);
  timer.unref?.();
  try {
    const res = await core.boxes.call(
      box.id,
      "turn.start",
      {
        runId: run.runId,
        botId: opts.botId ?? "oneshot",
        sessionKey,
        harness,
        model: opts.model ?? "default",
        cwd: "/home/bibu/oneshot",
        systemPrompt: opts.systemPrompt,
        prompt: { text: opts.prompt, images: [], files: [] },
        mcp: { url: `${core.config.coreInternalUrl}/mcp`, token, mode: "meta" },
        skills: [],
        permission: "ask",
      },
      30_000,
    );
    if (!res.accepted) throw new Error("abgelehnt");
  } catch (e) {
    host.fail(run, errorMessage(e));
  }
  const result = await run.done.promise;
  clearTimeout(timer);
  if (result.error && !result.text) throw new Error(result.error);
  return result.text;
}
